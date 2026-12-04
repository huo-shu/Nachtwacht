#!/usr/bin/env node
// 掌舵决策探针：只测 steering，打印决策 vs 礁石，定位转向缺陷（调试用，可用 __DBG 写状态）
import { launchBrowser } from './cdp.mjs';
const sleep = ms => new Promise(r => setTimeout(r, ms));
const HALF_W = 3.918;
const toPx = m => 187 + m / HALF_W * 187;

const b = await launchBrowser();
const ev = e => b.eval(e);
await b.goto('file:///' + process.cwd().replace(/\\/g, '/') + '/voyage.html');
await b.send('Emulation.setDeviceMetricsOverride', { width: 375, height: 667, deviceScaleFactor: 2, mobile: true });
await ev('dispatchEvent(new Event("resize"))');
await sleep(500);
await ev('__DBG.reset(); __DBG.start(); __DBG.guideSkip(); __DBG.guideOn(false); __DBG.setRes({hull:999})');
await ev('__DBG.pirateOff()');
const keyDown = (code, vk) => b.send('Input.dispatchKeyEvent',
  { type: 'keyDown', code, key: code.slice(3), windowsVirtualKeyCode: vk, nativeVirtualKeyCode: vk });
const keyUp = (code, vk) => b.send('Input.dispatchKeyEvent',
  { type: 'keyUp', code, key: code.slice(3), windowsVirtualKeyCode: vk, nativeVirtualKeyCode: vk });
await keyDown('KeyW', 87);                       // 常驻油门（探针里没有 clearKeys 心跳问题）

let steerKey = 0, hull = 999, wreckLog = [], recent = [];
const t0 = Date.now();
while (Date.now() - t0 < 30000) {
  const s = JSON.parse(await ev('JSON.stringify(__DBG.snapshot())'));
  if (s.hull < hull) { wreckLog.push({ d: s.dist.toFixed(0), recent: recent.slice(-6) }); hull = s.hull; }
  if (s.state !== 'playing') { await sleep(80); continue; }
  const reefs = JSON.parse(await ev('JSON.stringify(__DBG.reefInfo())'));
  const shipX = s.x;
  const SAMPLES = [];
  for (let x = 30; x <= 345; x += 21) SAMPLES.push(x);
  const blocked = [];
  for (const r of reefs) {
    if (r.decor || r.passed) continue;
    const rel = r.s - s.dist;
    if (rel <= 1 || rel > 30) continue;
    blocked.push({ lo: toPx(r.X - r.hw) - 26, hi: toPx(r.X + r.hw) + 26, rel, X: r.X, hw: r.hw });
  }
  blocked.sort((a, b2) => a.rel - b2.rel);
  const first = blocked[0];
  let target = shipX, key = 0;
  if (first && shipX >= first.lo && shipX <= first.hi) {
    const left = SAMPLES.filter(c => c < first.lo).sort((a, b2) => b2 - a);
    const right = SAMPLES.filter(c => c > first.hi).sort((a, b2) => a - b2);
    const goLeft = (shipX - first.lo) <= (first.hi - shipX);
    target = (goLeft ? (left[0] ?? right[0]) : (right[0] ?? left[0])) ?? shipX;
  }
  if (target < shipX - 8) key = 1; else if (target > shipX + 8) key = 2;
  if (key !== steerKey) {
    if (steerKey === 1) await keyUp('KeyA', 65);
    if (steerKey === 2) await keyUp('KeyD', 68);
    if (key === 1) await keyDown('KeyA', 65);
    if (key === 2) await keyDown('KeyD', 68);
    steerKey = key;
  }
  recent.push({ d: +s.dist.toFixed(1), x: +shipX.toFixed(0), tgt: +target.toFixed(0), k: key,
    hit: first ? `rel${first.rel.toFixed(0)} X${first.X.toFixed(1)} hw${first.hw.toFixed(1)} [${first.lo.toFixed(0)},${first.hi.toFixed(0)}]` : '-',
    nb: blocked.length, spd: +s.speed.toFixed(1) });
  if (recent.length > 40) recent.shift();
  await sleep(100);
}
await keyUp('KeyW', 87);
console.log('最终 hull=' + hull + ' dist≈' + recent[recent.length - 1]?.d);
console.log('撞礁时刻决策轨迹:');
for (const w of wreckLog) {
  console.log(`  wreck @${w.d}m:`);
  for (const r of w.recent) console.log(`    d=${r.d} x=${r.x} tgt=${r.tgt} key=${r.k} spd=${r.spd} hit=${r.hit} nb=${r.nb}`);
}
await b.close();
