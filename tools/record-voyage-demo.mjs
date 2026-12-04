#!/usr/bin/env node
// 《夜航》全程演示录制：真人式操作 + CDP 屏幕录制 → MP4
//
// 作弊边界（刻意遵守）：
//   - 所有游戏操作都是真实输入事件（Input.dispatchTouchEvent / dispatchKeyEvent）：
//     点标题起航、点屏幕跳引导、W 油门、A/D 掌舵、S 压舱、Q/E 瞭望、点货箱收绳、
//     HJKL 打节拍、1/2/3 答海盗、点"离港"。
//   - __DBG 只读钩子（snapshot / reefInfo / lightInfo / crateInfo / paddleNotes）
//     仅作为驾驶员的"视力"，等价于看屏幕，不改任何游戏状态。
//   - 不用 setDist / setRes / noReef / pause / seed / guideSkip 等任何写状态钩子。
//
// 用法：node tools/record-voyage-demo.mjs [输出.mp4]
import { launchBrowser } from './cdp.mjs';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const OUT = process.argv[2] || 'docs/demo/voyage-full-run.mp4';
const FPS = 20;
const URL = 'file:///' + path.resolve('voyage.html').replace(/\\/g, '/');
const sleep = ms => new Promise(r => setTimeout(r, ms));
const HALF_W = 3.918;
const HOLD_KEYS = ['KeyH', 'KeyJ', 'KeyK', 'KeyL'], HOLD_VK = [72, 74, 75, 76];

const b = await launchBrowser();
const ev = e => b.eval(e);
const snap = async () => JSON.parse(await ev('JSON.stringify(__DBG.snapshot())'));
const info = async hook => JSON.parse(await ev(`JSON.stringify(__DBG.${hook}())`));
// 一次往返取齐"驾驶员的视力"：决策周期取决于往返次数，分次取会把周期拖到 300ms+
const world = async () => JSON.parse(await ev(
  'JSON.stringify({s:__DBG.snapshot(),reefs:__DBG.reefInfo(),crates:__DBG.crateInfo(),lights:__DBG.lightInfo()})'));

/* ---------- 录屏 ---------- */
const framesDir = fs.mkdtempSync(path.join(os.tmpdir(), 'voyage-demo-'));
const manifestPath = path.join(framesDir, 'index.jsonl');
let fi = 0, t0 = 0, recording = false;
let lastFrameAt = 0, screencastRestarts = 0;
const SC_PARAMS = { format: 'jpeg', quality: 55, maxWidth: 600, maxHeight: 1080, everyFrame: true };
async function startScreencast() {
  await b.send('Page.startScreencast', SC_PARAMS);
  lastFrameAt = Date.now();
}
b.on('Page.screencastFrame', p => {
  b.send('Page.screencastFrameAck', { sessionId: p.sessionId }).catch(() => {});
  if (!recording) return;
  lastFrameAt = Date.now();
  const file = path.join(framesDir, `f_${String(fi).padStart(6, '0')}.jpg`);
  try {
    fs.writeFileSync(file, Buffer.from(p.data, 'base64'));
    fs.appendFileSync(manifestPath, JSON.stringify({ i: fi, t: Date.now() - t0, file }) + '\n');
    fi++;
  } catch (e) { /* 磁盘抖动丢帧可接受 */ }
});
// 看门狗：screencast 偶发停发帧（ack 会话失效/合成器停摆），3s 无帧就重启会话。
// unref：不阻止进程退出（此前计时器会把 Node 挂住不退出）。
const watchdog = setInterval(() => {
  if (recording && Date.now() - lastFrameAt > 3000) {
    screencastRestarts++;
    console.log(`[录屏] ${((Date.now() - t0) / 1000).toFixed(0)}s 无帧，重启 screencast（第 ${screencastRestarts} 次）`);
    b.send('Page.stopScreencast').catch(() => {});
    setTimeout(() => { if (recording) startScreencast().catch(() => {}); }, 300);
  }
}, 1500);
watchdog.unref();

/* ---------- 真实输入 ---------- */
// CDP touchEnd 的 touchPoints 语义是"事件后仍按住的点"：[] 释放全部，
// [p] 保留 p 按住。所以释放一律用 []（收绳中断可自愈：needle 回落后会重新按住），
// 并全部 catch，避免触摸点已不存在时 CDP 报错打断录制。
const tap = async (x, y) => {
  await b.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y, id: 60 }] });
  await sleep(45);
  await b.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] }).catch(() => {});
};
const keyDown = (code, vk, key) => b.send('Input.dispatchKeyEvent',
  { type: 'keyDown', code, key: key || code.slice(3), windowsVirtualKeyCode: vk, nativeVirtualKeyCode: vk });
const keyUp = (code, vk, key) => b.send('Input.dispatchKeyEvent',
  { type: 'keyUp', code, key: key || code.slice(3), windowsVirtualKeyCode: vk, nativeVirtualKeyCode: vk });

// 期望态 + 每帧按键调和。关键：换向/停航必须显式 keyUp 释放反向键，
// 否则游戏里 keySteerL/R 同时为真 → kx=0 → 船冻结在墙边等撞（v1 录制沉没的根因）。
// 同时 W/A/D 每帧重按：startGuide / startPaddleEvent / openPirate 都会 clearKeys()。
let steerKey = 0;                       // 0 松 / 1 A / 2 D
let throttle = false;
const held = { A: false, D: false };
const syncHeld = async () => {
  if (steerKey !== 1 && held.A) { await keyUp('KeyA', 65); held.A = false; }
  if (steerKey !== 2 && held.D) { await keyUp('KeyD', 68); held.D = false; }
  if (steerKey === 1) { await keyDown('KeyA', 65); held.A = true; }
  if (steerKey === 2) { await keyDown('KeyD', 68); held.D = true; }
  if (throttle) await keyDown('KeyW', 87);
};
const releaseAll = async () => {
  if (held.A) await keyUp('KeyA', 65);
  if (held.D) await keyUp('KeyD', 68);
  if (throttle) await keyUp('KeyW', 87);
  steerKey = 0; throttle = false; held.A = false; held.D = false;
};
const setSteer = d => { steerKey = d; };
const setThrottle = v => { throttle = v; };
const pressBallast = async () => {      // S 一下 = ballastPress()
  await keyDown('KeyS', 83); await sleep(35); await keyUp('KeyS', 83);
};
const pressEscape = async () => {      // Esc 恢复：headless 页面偶发 blur 自动暂停
  await keyDown('Escape', 27); await sleep(30); await keyUp('Escape', 27);
};
const lookSide = async side => {        // Q / E 瞭望
  if (side === 'L') { await keyDown('KeyQ', 81); await sleep(30); await keyUp('KeyQ', 81); }
  else { await keyDown('KeyE', 69); await sleep(30); await keyUp('KeyE', 69); }
};

/* ---------- 四轨节拍驱动 ---------- */
async function drivePaddle() {
  const deadline = Date.now() + 20000;   // 模态最长 20s：谱面 4-6s + 容错，防无限等待
  let hold = null, escAt = 0;
  const sent = new Set();
  while (Date.now() < deadline) {
    const s = await snap();
    if (s.state !== 'paddle') return;
    if (s.userPaused) {                  // blur 自动暂停：按 Esc 恢复（真实输入）
      if (Date.now() - escAt > 800) { escAt = Date.now(); await pressEscape(); }
      await sleep(150); continue;
    }
    const notes = await info('paddleNotes');
    const t = s.paddleEv ? s.paddleEv.t : 0;
    for (let i = 0; i < notes.length; i++) {
      const n = notes[i];
      if (n.state !== 'pending') continue;
      if (n.type === 'hold') {
        if (!hold && Math.abs(t - n.time) <= 0.16) {
          await keyDown(HOLD_KEYS[n.lane], HOLD_VK[n.lane]);
          hold = { lane: n.lane, endsAt: n.time + n.dur - 0.04 };
        }
      } else if (!sent.has(i) && t >= n.time - 0.01 && t <= n.time + 0.17) {
        sent.add(i);
        keyDown(HOLD_KEYS[n.lane], HOLD_VK[n.lane]);
        setTimeout(() => keyUp(HOLD_KEYS[n.lane], HOLD_VK[n.lane]), 40);
      }
    }
    if (hold && t >= hold.endsAt) { await keyUp(HOLD_KEYS[hold.lane], HOLD_VK[hold.lane]); hold = null; }
    await sleep(24);
  }
  console.log('[警告] 划桨模态 20s 未结束，强制返回');
}

/* ---------- 掌舵决策 ---------- */
const toPx = m => 187 + m / HALF_W * 187;
const pxToM = px => (px - 187) / 187 * HALF_W;
const clamp = (v, a, b2) => Math.max(a, Math.min(b2, v));
// 候选横移点只在可行驶范围 [30,345] 内采样（xMin=24 / xMax=351，留 6px 余量）
const SAMPLES = [];
for (let x = 30; x <= 345; x += 21) SAMPLES.push(x);
async function steerStep(s, reefs, corridorM, crateX) {
  const shipX = s.x;
  // 只看 30m（≈1.7s）反应窗；更远的礁石等它进入窗口再处理——
  // 到达时间不同的礁石不需要同时避开：逃远带可能正好穿过近带的到达窗口。
  const blocked = [];
  for (const r of reefs) {
    if (r.decor || r.passed) continue;
    const rel = r.s - s.dist;
    if (rel <= 1 || rel > 30) continue;
    // 碰撞判定 |ΔX|<hw+0.45 → 边缘约 21.5px；决策边距 26px 才有真实安全余量
    blocked.push({ lo: toPx(r.X - r.hw) - 26, hi: toPx(r.X + r.hw) + 26, rel });
  }
  blocked.sort((a, b2) => a.rel - b2.rel);
  let target = shipX;
  const first = blocked[0];              // 最早到达的礁石
  if (first && shipX >= first.lo && shipX <= first.hi) {
    // 只逃"最早到达且已包含船"的带：就近边缘（考虑左右墙），
    // 穿过更晚到达的礁石带没关系，它变成 first 时再逃（礁石纵向间距 ≥18m ≈ 1s，足够）。
    const left = SAMPLES.filter(c => c < first.lo).sort((a, b2) => b2 - a);
    const right = SAMPLES.filter(c => c > first.hi).sort((a, b2) => a - b2);
    const goLeft = (shipX - first.lo) <= (first.hi - shipX);
    target = (goLeft ? (left[0] ?? right[0]) : (right[0] ?? left[0])) ?? shipX;
  } else if (crateX != null) {
    // 顺路捞货：前方无紧迫礁石时向可挂钩的货箱靠拢（真人也会这么顺手捞一把）
    const approach = blocked.every(b2 => Math.abs(crateX - clamp(crateX, b2.lo, b2.hi)) > 26 ||
      b2.rel > 26);
    if (approach) target = clamp(crateX, 40, 341);
  }
  // 收绳中：横向被缆绳限制在挂钩点 ±1.9 m 内，除非马上撞礁才放开
  if (corridorM != null) {
    const cLo = toPx(corridorM - 1.9), cHi = toPx(corridorM + 1.9);
    const urgent = blocked.some(b2 => b2.rel < 16);
    if (!urgent) target = clamp(target, cLo, cHi);
  }
  if (target < shipX - 8) { await setSteer(1); return { target, key: 1 }; }
  else if (target > shipX + 8) { await setSteer(2); return { target, key: 2 }; }
  else { await setSteer(0); return { target, key: 0 }; }
}

/* ---------- 收绳 ---------- */
let reel = { active: false, released: false, Xm: null, x: 0, y: 0 };
const touchDown = (x, y, id) => b.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y, id }] });
const touchUp = () => b.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] }).catch(() => {});
async function crateStep(s, cs, reefs) {
  if (!reel.active) {
    if (s.cargo >= 5) return;
    const c = cs.find(c => !c.hooked && c.D > 4 && c.D <= 20 && c.x != null);
    if (!c) return;
    // 挂钩点附近 14 m 内有礁石就不收：绳比货贵
    const Xm = pxToM(c.x);
    const risk = reefs.some(r => !r.decor && !r.passed &&
      r.s - s.dist < 14 && Math.abs(r.X - Xm) < r.hw + 0.9);
    if (risk) return;
    reel = { active: true, released: false, Xm, x: c.x, y: Math.min(c.y + 4, 656) };
    await touchDown(reel.x, reel.y, 91);
    return;
  }
  const h = cs.find(c => c.hooked);
  if (!h) {                                  // 收完或绳断
    if (!reel.released) { await touchUp().catch(() => {}); }
    reel = { active: false, released: false, Xm: null, x: 0, y: 0 };
    return;
  }
  const release = h.needle >= h.bandPos + h.bandH * 0.18;
  reel.x = h.x; reel.y = Math.min(h.y + 4, 656);
  if (release && !reel.released) { await touchUp().catch(() => {}); reel.released = true; }
  else if (!release && reel.released) { await touchDown(reel.x, reel.y, 91); reel.released = false; }
}

/* ---------- 海盗应答 ---------- */
function pickPirate(opts) {
  const isPay = l => /交|给/.test(l);
  let i = opts.findIndex(o => o.on && !o.debuff && !isPay(o.label));
  if (i < 0) for (const ch of ['货', '盾', '水']) {
    i = opts.findIndex(o => o.on && !o.debuff && isPay(o.label) && o.label.includes(ch));
    if (i >= 0) return i;
  }
  if (i < 0) i = opts.findIndex(o => o.on);
  return i >= 0 ? i : 0;
}

/* ---------- 主循环 ---------- */
await b.goto(URL);
await b.send('Emulation.setDeviceMetricsOverride', { width: 375, height: 667, deviceScaleFactor: 2, mobile: true });
await ev('dispatchEvent(new Event("resize"))');
await sleep(700);

t0 = Date.now();
recording = true;
await startScreencast();

let lastHull = 5, wrecks = 0, lastLog = 0, lastGuideTap = -1, escAt = 0;
const blackbox = [];                    // 撞礁分析用：滚动保存最近决策
const started = Date.now();
let outcome = 'timeout';
try {
  for (let iter = 0; iter < 6000; iter++) {
    const w = await world();
    const s = w.s;
    const wall = Date.now() - started;
    if (s.hull < lastHull) {
      wrecks += lastHull - s.hull;
      console.log(`── 撞礁 @${s.dist.toFixed(0)}m（前 10 条决策）──`);
      for (const r of blackbox.slice(-10))
        console.log(`   +${(r.t / 1000).toFixed(2)}s d=${r.d} x=${r.x} tgt=${r.tgt} key=${r.key} spd=${r.spd} ` +
          `thr=${r.thr} first=${r.first} reel=${r.reel} st=${r.st} bw=${r.bw} ww=${r.ww} bt=${r.bt} bc=${r.bc}`);
      lastHull = s.hull;
    }
    if (wall - lastLog > 15000) {
      lastLog = wall;
      console.log(`[${(wall / 1000).toFixed(0)}s] ${s.state} dist=${s.dist.toFixed(0)} speed=${s.speed.toFixed(1)} ` +
        `水=${s.water.toFixed(0)} 心=${s.hull} 货=${s.cargo} 盾=${s.shield} 雾=${s.fogLevel.toFixed(2)}`);
    }
    if (s.state === 'title') { await tap(187, 400); await sleep(300); continue; }
    if (s.state === 'result') {
      await releaseAll();
      outcome = s.result;
      await sleep(3300);
      break;
    }
    if (s.guide) {
      if (s.guide.t > 0.5 && lastGuideTap !== s.guide.key) {
        lastGuideTap = s.guide.key; await tap(187, 330);
      }
      await sleep(110); continue;
    }
    lastGuideTap = -1;
    if (s.state === 'paddle') { await drivePaddle(); continue; }
    if (s.state === 'pirate') {
      if (s.pirate && !s.pirate.result) {
        const idx = pickPirate(s.pirate.opts);
        const code = 'Digit' + (idx + 1);
        await keyDown(code, 49 + idx, String(idx + 1));
        await sleep(35);
        await keyUp(code, 49 + idx, String(idx + 1));
      }
      await sleep(220); continue;
    }
    if (s.state === 'port') { await tap(187, 455); await sleep(320); continue; }
    if (s.state === 'playing') {
      // 油门：拉满；水见底才松（回 30 再补）
      if (s.paused) {                       // blur 自动暂停：按 Esc 恢复
        if (Date.now() - escAt > 800) { escAt = Date.now(); console.log('[Esc] 恢复暂停'); await pressEscape(); }
        await sleep(200); continue;
      }
      setThrottle(throttle ? s.water > 10 : s.water > 30);
      await syncHeld();
      await crateStep(s, w.crates, w.reefs);
      // 可挂钩的货箱横向位置（没有才为 null）：船优先躲礁，其次顺路捞货
      const hookC = s.cargo < 5
        ? w.crates.find(c => !c.hooked && c.D > 4 && c.D <= 20 && c.x != null)
        : null;
      const band = w.reefs.filter(r => !r.decor && !r.passed && r.s - s.dist > 1 && r.s - s.dist <= 30)
        .sort((a, b) => a.s - b.s)[0];
      const dec = await steerStep(s, w.reefs, reel.active ? reel.Xm : null,
        hookC ? hookC.x : null);
      blackbox.push({ t: wall, d: +s.dist.toFixed(0), x: +s.x.toFixed(0), tgt: +dec.target.toFixed(0),
        key: dec.key, spd: +s.speed.toFixed(1), thr: s.throttle ? 1 : 0,
        first: band ? `rel${(band.s - s.dist).toFixed(0)} X${band.X.toFixed(1)} hw${band.hw.toFixed(1)}` : '-',
        reel: reel.active ? 1 : 0, st: s.state,
        bw: s.bigWave ? 1 : 0, ww: s.waveWarn.toFixed(2), bt: s.ballastT.toFixed(2), bc: s.ballastCool.toFixed(1) });
      if (blackbox.length > 80) blackbox.shift();
      // 大浪压舱：进水判定窗是浪峰前后各 ~0.21s（waveSin>0.93），抬艏 0.7s 必须全窗覆盖
      // → 按压时点 ww ≤ 0.7-0.21 ≈ 0.45（ballastPress 会把倒计时重置回 0.9，浪峰时刻不受影响）。
      if (s.bigWave && s.waveWarn > 0 && s.waveWarn <= 0.45 && s.ballastCool <= 0) {
        console.log(`[压舱] t=${(wall / 1000).toFixed(2)} ww=${s.waveWarn.toFixed(2)} d=${s.dist.toFixed(0)}`);
        await pressBallast();
      }
      if (s.seg >= 3) {
        const L = w.lights.find(l => !l.lit && l.s - s.dist < 42 && l.s - s.dist > -2);
        if (L) await lookSide(L.side);
      }
    }
    await sleep(40);
    if (Date.now() - started > 480000) { outcome = '超时'; break; }
  }
} finally {
  recording = false;
  await b.send('Page.stopScreencast').catch(() => {});
  await releaseAll().catch(() => {});
  await sleep(400);
  await b.close();
}

console.log(`结果: ${outcome} · 撞礁${wrecks} 次 · 帧数 ${fi} · 帧目录 ${framesDir}`);
if (outcome !== '抵达' || fi < 60) {
  console.error('录制未达成目标，帧目录保留供排查');
  process.exit(1);
}

/* ---------- ffmpeg 合成 ---------- */
const lines = fs.readFileSync(manifestPath, 'utf8').trim().split(/\r?\n/).map(JSON.parse);
fs.mkdirSync(path.dirname(OUT), { recursive: true });
// 精确 CFR：按 20fps 槽位复制"当时最新帧"。concat demuxer 会被 mjpeg 默认
// 帧率拉长时间轴（实测 183.9s → 221.6s），序列复制法时长严格 = 帧数/20。
const seqDir = path.join(framesDir, 'seq');
fs.mkdirSync(seqDir);
const total = lines[lines.length - 1].t - lines[0].t;
const slots = Math.max(1, Math.floor(total / 1000 * FPS));
let li = 0, outI = 0;
for (let k = 0; k < slots; k++) {
  const tt = k * 1000 / FPS;
  while (li < lines.length - 1 && lines[li + 1].t <= tt) li++;
  fs.copyFileSync(lines[li].file, path.join(seqDir, `s_${String(outI++).padStart(6, '0')}.jpg`));
}
const dur = (total / 1000).toFixed(1);
console.log(`合成 ${dur}s 视频（${outI} 帧 @${FPS}fps）…`);
const r = spawnSync('ffmpeg', ['-y', '-framerate', String(FPS),
  '-i', path.join(seqDir, 's_%06d.jpg'),
  '-vf', 'crop=trunc(iw/2)*2:trunc(ih/2)*2,format=yuv420p',
  '-c:v', 'libx264', '-preset', 'slow', '-crf', '28', OUT],
  { stdio: ['ignore', 'ignore', 'pipe'] });
if (r.status !== 0) {
  console.error('ffmpeg 失败:\n' + r.stderr.toString().slice(-1500));
  console.error(`帧目录保留: ${framesDir}`);
  process.exit(1);
}
fs.rmSync(seqDir, { recursive: true, force: true });
const kb = (fs.statSync(OUT).size / 1024).toFixed(0);
console.log(`完成: ${OUT} (${dur}s, ${kb} KB, 撞礁 ${wrecks} 次)`);
