#!/usr/bin/env node
// A5/A6/A9/A10 机制断言：依赖各文件暴露的 window.__DBG
import { launchBrowser, collectErrors } from './cdp.mjs';
import path from 'node:path';
import fs from 'node:fs';

const root = process.cwd();
const b = await launchBrowser();
let fail = 0;
const sleep = ms => new Promise(r => setTimeout(r, ms));
function log(ok, name, detail = '') {
  console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${detail ? '  ' + detail : ''}`);
  if (!ok) fail++;
}
async function open(name) {
  const p = path.join(root, name);
  if (!fs.existsSync(p)) { log(false, `${name} 存在性`, '文件不存在'); return false; }
  const errs = collectErrors(b);
  await b.goto('file:///' + p.replace(/\\/g, '/'));
  await sleep(200);
  const ready = await b.eval('!!(window.__DBG && window.__DBG.ready)');
  log(ready, `${name} __DBG.ready`);
  log(errs.length === 0, `${name} 无运行时错误`, errs.slice(0, 2).join(' | '));
  return ready;
}
async function run(name, fn) {
  console.log(`\n--- ${name} ---`);
  if (!await open(name)) return;
  try { await fn(); } catch (e) { log(false, `${name} 断言执行`, e.message); }
}

try {
  await run('g1-line.html', async () => {
    await b.eval('__DBG.reset()');
    const g0 = await b.eval('__DBG.snapshot().gap');
    await b.eval('__DBG.setHolding(true)');
    await sleep(300);
    const g1 = await b.eval('__DBG.snapshot().gap');
    log(g1 < g0 - 15, 'G1 按住后靠近警戒线', `gap ${g0.toFixed(1)} -> ${g1.toFixed(1)}`);
    await b.eval('__DBG.setHolding(false)');
    const samples = [];
    for (let i = 0; i < 12; i++) { samples.push(await b.eval('__DBG.snapshot().gap')); await sleep(40); }
    const min = Math.min(...samples), idx = samples.indexOf(min);
    log(idx > 0 && idx < samples.length - 1 && samples.at(-1) > min + 2,
      'G1 松手后过冲再折返', `gap 序列最小 ${min.toFixed(1)} @${idx}，末值 ${samples.at(-1).toFixed(1)}`);
    await b.eval('__DBG.kill()');
    await sleep(120);
    const dead = await b.eval('__DBG.snapshot().dead');
    log(dead === true, 'G1 碰撞即结束');
    const txt = await b.eval('document.body.innerText');
    log(/存活\s*[\d.]+/.test(txt), 'G1 结束页显示存活秒数');
    await b.screenshot('docs/shots/g1-end.png');
  });

  await run('g3-which-side.html', async () => {
    await b.eval('__DBG.reset()');
    const before = await b.eval('JSON.stringify(__DBG.snapshot())');
    await b.eval('__DBG.forceSwitch()');
    const after = await b.eval('JSON.stringify(__DBG.snapshot())');
    log(before !== after, 'G3 强制换边改变状态');
    const b0 = await b.eval('__DBG.snapshot().sides.map(s=>s.backlog)');
    await b.eval('__DBG.spawn(0, 0.01)');
    await sleep(200);
    const b1 = await b.eval('__DBG.snapshot().sides.map(s=>s.backlog)');
    log(JSON.stringify(b0) !== JSON.stringify(b1), 'G3 事件超时转积压', `${b0} -> ${b1}`);
  });

  await run('g4-one-stroke.html', async () => {
    await b.eval('__DBG.clear && __DBG.clear()');
    const mk = (kind) => {
      const pts = []; let t = 1000;
      if (kind === 'fast') for (let i = 0; i < 40; i++) { t += 6; pts.push({ x: 60 + i * 6, y: 200 + (i % 2 ? 60 : -60), t }); }
      if (kind === 'slow') for (let i = 0; i < 80; i++) { t += 30; pts.push({ x: 60 + i * 4, y: 260 + 10 * Math.sin(i / 9), t }); }
      if (kind === 'stop') for (let i = 0; i < 40; i++) { t += 7; pts.push({ x: 60 + i * 7, y: 220, t }); }
      return pts;
    };
    const labels = [];
    for (const k of ['fast', 'slow', 'stop']) {
      await b.eval(`__DBG.injectStroke(${JSON.stringify(mk(k))})`);
      await sleep(120);
      labels.push(await b.eval('__DBG.lastLabel && __DBG.lastLabel()'));
    }
    log(labels.every(Boolean) && new Set(labels).size >= 2, 'G4 不同笔迹产生不同标签', labels.join(' / '));
    await b.screenshot('docs/shots/g4-strokes.png');
  });

  await run('g5-step-on-beat.html', async () => {
    log(typeof await b.eval('typeof __DBG.judgeAt') === 'function', 'G5 暴露 judgeAt');
    const s0 = await b.eval('JSON.stringify(__DBG.snapshot())');
    await b.eval('__DBG.judgeAt(0)');
    const s1 = await b.eval('JSON.stringify(__DBG.snapshot())');
    log(s0 !== s1, 'G5 注入判定改变状态');
    await b.screenshot('docs/shots/g5-play.png');
  });

  await run('g6-favor.html', async () => {
    await b.eval('__DBG.resetAll && __DBG.resetAll()');
    await b.eval('__DBG.choose && __DBG.choose("help")');
    const s0 = await b.eval('JSON.stringify(__DBG.snapshot())');
    await b.reload?.();
    await b.goto('file:///' + path.join(root, 'g6-favor.html').replace(/\\/g, '/'));
    await sleep(200);
    const s1 = await b.eval('JSON.stringify(__DBG.snapshot())');
    log(s0 === s1, 'G6 刷新后状态保留', s0 === s1 ? '一致' : `${s0.slice(0,80)} -> ${s1.slice(0,80)}`);
    await b.screenshot('docs/shots/g6-ledger.png');
  });
} finally { await b.close(); }
console.log(fail ? `\n${fail} 项未通过` : '\n机制验收全部通过');
process.exit(fail ? 1 : 0);
