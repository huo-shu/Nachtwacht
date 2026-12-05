#!/usr/bin/env node
// 《夜航》全程演示录制 v2（高清 + 原声 + 可用的收绳机器人）
//
// 与 v1（tools/record-voyage-demo.mjs）的差异：
//   1. 画质：视口 750×1334 / dsf=1（2D 画布原生 750）、三维 RS=2、JPEG q90、30 fps、crf 26。
//      注意 screencast 按 CSS 像素出帧，maxWidth 只能限制、不能放大，所以放大必须靠视口。
//   2. 原声：注入音频旁路（AudioNode.connect 拦截 + <audio> 走 MediaElementSource + Gain
//      复刻元素音量），MediaRecorder 录 opus，结束时按起录偏移与视频合流为 AAC。
//      file:// 下 MediaElementSource 会被当作跨源而静音，必须带 --allow-file-access-from-files。
//   3. 收绳：v1 用"点货箱→松开→再点"控制张力，但游戏侧 pointerdown 在 reelCrate 存在时
//      不会把新指针置为 REEL，松开后再按永远不再产生 reelHold → 指针一路掉到 0 → 绳断。
//      本版改用 F 键（keyReel）做连续张力控制，并在挂钩前只走"已对准 + 无礁石"的货箱。
//
// 作弊边界不变：所有操作都是真实输入事件；__DBG 只读，不写任何状态。
//
// 用法：node tools/record-voyage-demo-hq.mjs [输出.mp4] [--test=秒] [--seed=N]
import { launchBrowser } from './cdp.mjs';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const argv = process.argv.slice(2);
const OUT = argv.find(a => !a.startsWith('--')) || 'docs/demo/voyage-full-run-v3.5-hq.mp4';
const TEST = (() => { const a = argv.find(x => x.startsWith('--test=')); return a ? +a.split('=')[1] : 0; })();
// --seed=N：拼到 URL 上固定世界序列（游戏侧只替换随机源，机器人逻辑不变）
const SEED = (() => { const a = argv.find(x => x.startsWith('--seed=')); return a ? (a.split('=')[1]||'').trim() : ''; })();
const FPS = 30;
const URL = 'file:///' + path.resolve('voyage.html').replace(/\\/g, '/')
  + (SEED ? '?seed=' + encodeURIComponent(SEED) : '');
const sleep = ms => new Promise(r => setTimeout(r, ms));
const HALF_W = 3.918;
const HOLD_KEYS = ['KeyH', 'KeyJ', 'KeyK', 'KeyL'], HOLD_VK = [72, 74, 75, 76];

const b = await launchBrowser({ gpu: true,
  args: ['--autoplay-policy=no-user-gesture-required', '--allow-file-access-from-files'] });
const ev = e => b.eval(e);
const snap = async () => JSON.parse(await ev('JSON.stringify(__DBG.snapshot())'));
const world = async () => JSON.parse(await ev(
  'JSON.stringify({s:__DBG.snapshot(),reefs:__DBG.reefInfo(),crates:__DBG.crateInfo(),lights:__DBG.lightInfo()})'));

/* ---------- 音频旁路注入 ----------
   在页面脚本之前执行：AudioContext 单例化 + 拦截 connect 到 destination 的节点，
   额外并联一个 MediaStreamAudioDestinationNode；<audio> 首次 play 时接入
   MediaElementSource（同样会被拦截），于是 BGM 与环境/音效共用一个录音流。 */
const AUDIO_TAP = `(() => {
  if (window.__CAP) return;
  const Orig = window.AudioContext || window.webkitAudioContext;
  if (!Orig) return;
  let ctx = null, dest = null;
  const hook = () => {
    const oc = AudioNode.prototype.connect;
    AudioNode.prototype.connect = function (t, ...rest) {
      const r = oc.call(this, t, ...rest);
      try { if (t === ctx.destination || t === dest) oc.call(this, dest); } catch (e) {}
      return r;
    };
  };
  const Ctor = function (...a) {
    if (!ctx) { ctx = new Orig(...a); dest = ctx.createMediaStreamDestination(); hook(); }
    return ctx;
  };
  Ctor.prototype = Orig.prototype;
  window.AudioContext = Ctor;
  if (window.webkitAudioContext) window.webkitAudioContext = Ctor;
  const op = HTMLMediaElement.prototype.play;
  HTMLMediaElement.prototype.play = function (...a) {
    try {
      if (!this.__capSrc && ctx && this.tagName === 'AUDIO') {
        const g = ctx.createGain();
        g.gain.value = this.muted ? 0 : this.volume;   // MediaElementSource 绕过元素音量，手动复刻
        this.__capSrc = ctx.createMediaElementSource(this);
        this.__capSrc.connect(g); g.connect(ctx.destination);
        this.__capGain = g;
      }
    } catch (e) {}
    return op.apply(this, a);
  };
  setInterval(() => {
    try {
      for (const el of document.querySelectorAll('audio')) {
        if (el.__capGain) el.__capGain.gain.value = el.muted ? 0 : el.volume;
      }
    } catch (e) {}
  }, 300);
  window.__CAP = {
    chunks: [], rec: null, armed: false, startedAt: 0, err: '',
    state() { return { ctx: ctx ? ctx.state : null, rec: !!this.rec,
      chunks: this.chunks.length, startedAt: this.startedAt, err: this.err }; },
    arm() { this.armed = true; },
    start() {
      if (!ctx || this.rec) return 0;
      try {
        const rec = new MediaRecorder(dest.stream,
          { mimeType: 'audio/webm;codecs=opus', audioBitsPerSecond: 128000 });
        rec.ondataavailable = e => { if (e.data && e.data.size) this.chunks.push(e.data); };
        rec.start(1000);
        this.rec = rec; this.startedAt = Date.now();
        return 1;
      } catch (e) { this.err = String(e); return 0; }
    },
    take() {
      if (!this.chunks.length) return Promise.resolve('');
      const blob = new Blob(this.chunks); this.chunks = [];
      return new Promise(res => {
        const fr = new FileReader();
        fr.onload = () => res(String(fr.result).split(',')[1] || '');
        fr.onerror = () => res('');
        fr.readAsDataURL(blob);
      });
    },
    stop() {
      return new Promise(res => {
        const r = this.rec; if (!r) return res(0);
        r.onstop = () => { this.rec = null; res(1); };
        try { r.stop(); } catch (e) { res(0); }
      });
    }
  };
})();`;

await b.send('Page.enable').catch(() => {});
await b.send('Page.addScriptToEvaluateOnNewDocument', { source: AUDIO_TAP });

/* ---------- 录屏 ---------- */
const framesDir = fs.mkdtempSync(path.join(os.tmpdir(), 'voyage-hq-'));
const audioPath = path.join(framesDir, 'audio.webm');
const manifestPath = path.join(framesDir, 'index.jsonl');
let fi = 0, t0 = 0, recording = false, audioOff = 0, audioBytes = 0;
let lastFrameAt = 0, lastAudioFlush = 0, screencastRestarts = 0;
// 原生分辨率：375×667 逻辑像素 × dsf2 = 750×1334；不限制 maxWidth 以免二次缩放
const SC_PARAMS = { format: 'jpeg', quality: 90, maxWidth: 750, maxHeight: 1334, everyFrame: true };
const SCALE = 2;   // 逻辑 375×667 → 视口 750×1334，所有输入坐标乘 2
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
const tap = async (x, y) => {
  await b.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: x * SCALE, y: y * SCALE, id: 60 }] });
  await sleep(45);
  await b.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] }).catch(() => {});
};
const keyDown = (code, vk, key) => b.send('Input.dispatchKeyEvent',
  { type: 'keyDown', code, key: key || code.slice(3), windowsVirtualKeyCode: vk, nativeVirtualKeyCode: vk });
const keyUp = (code, vk, key) => b.send('Input.dispatchKeyEvent',
  { type: 'keyUp', code, key: key || code.slice(3), windowsVirtualKeyCode: vk, nativeVirtualKeyCode: vk });

let steerKey = 0;                       // 0 松 / 1 A / 2 D
let throttle = false;
let reelWant = false;                   // F 键：收绳张力（按住=指针上升）
const held = { A: false, D: false, F: false };
const syncHeld = async () => {
  if (steerKey !== 1 && held.A) { await keyUp('KeyA', 65); held.A = false; }
  if (steerKey !== 2 && held.D) { await keyUp('KeyD', 68); held.D = false; }
  if (steerKey === 1) { await keyDown('KeyA', 65); held.A = true; }
  if (steerKey === 2) { await keyDown('KeyD', 68); held.D = true; }
  if (throttle) await keyDown('KeyW', 87);         // 心跳重按，抗 clearKeys
  if (reelWant && !held.F) { await keyDown('KeyF', 70); held.F = true; }
  else if (!reelWant && held.F) { await keyUp('KeyF', 70); held.F = false; }
};
const releaseAll = async () => {
  if (held.A) await keyUp('KeyA', 65);
  if (held.D) await keyUp('KeyD', 68);
  if (held.F) await keyUp('KeyF', 70);
  if (throttle) await keyUp('KeyW', 87);
  steerKey = 0; throttle = false; reelWant = false; held.A = held.D = held.F = false;
};
const setSteer = d => { steerKey = d; };
const setThrottle = v => { throttle = v; };
const pressBallast = async () => {
  await keyDown('KeyS', 83); await sleep(35); await keyUp('KeyS', 83);
};
const pressEscape = async () => {
  await keyDown('Escape', 27); await sleep(30); await keyUp('Escape', 27);
};
const lookSide = async side => {
  if (side === 'L') { await keyDown('KeyQ', 81); await sleep(30); await keyUp('KeyQ', 81); }
  else { await keyDown('KeyE', 69); await sleep(30); await keyUp('KeyE', 69); }
};

/* ---------- 四轨节拍驱动 ---------- */
async function drivePaddle() {
  const deadline = Date.now() + 20000;
  let hold = null, escAt = 0, kind = null, hits = 0, need = 0, lastEv = null;
  const sent = new Set();
  while (Date.now() < deadline) {
    const s = await snap();
    if (s.state !== 'paddle') {
      if (kind) {
        const ok = s.slowT === 0 && s.speed >= 12;     // 成功：速度回升且无失败减速
        console.log(`[划桨] ${kind} 结束 ${ok ? `通过（hits≥${need}）` : `失败（hits=${hits}/${need}）`}`);
      }
      return;
    }
    if (s.userPaused) {
      if (Date.now() - escAt > 800) { escAt = Date.now(); await pressEscape(); }
      await sleep(150); continue;
    }
    const evt = s.paddleEv;
    if (!evt) return;
    const notes = evt.notes, t = evt.t;
    if (kind !== evt.kind) { kind = evt.kind; need = evt.need; console.log(`[划桨] ${kind} 开始 need=${need} notes=${notes.length}`); }
    hits = evt.hits; lastEv = evt;
    for (let i = 0; i < notes.length; i++) {
      const n = notes[i];
      if (n.state !== 'pending') continue;
      if (n.type === 'hold') {
        if (!hold && Math.abs(t - n.time) <= 0.16) {
          await keyDown(HOLD_KEYS[n.lane], HOLD_VK[n.lane]);
          hold = { lane: n.lane, endsAt: n.time + n.dur - 0.04 };
        }
      } else if (!sent.has(i) && t >= n.time - 0.02 && t <= n.time + 0.17) {
        sent.add(i);
        console.log(`[划桨] 按 lane=${n.lane} note=${n.time.toFixed(3)} t=${t.toFixed(3)} err=${(t - n.time).toFixed(3)}`);
        await keyDown(HOLD_KEYS[n.lane], HOLD_VK[n.lane]);
        await sleep(30);
        await keyUp(HOLD_KEYS[n.lane], HOLD_VK[n.lane]);
        const s2 = await snap();                       // 立刻回读，避免结束时拿到过期 hits
        if (s2.paddleEv) { hits = s2.paddleEv.hits; lastEv = s2.paddleEv; }
      }
    }
    if (hold && t >= hold.endsAt) { await keyUp(HOLD_KEYS[hold.lane], HOLD_VK[hold.lane]); hold = null; }
    await sleep(22);
  }
  console.log('[警告] 划桨模态 20s 未结束，强制返回');
}

/* ---------- 掌舵决策 ---------- */
const toPx = m => 187 + m / HALF_W * 187;
const pxToM = px => (px - 187) / 187 * HALF_W;
const clamp = (v, a, b2) => Math.max(a, Math.min(b2, v));
const SAMPLES = [];
for (let x = 30; x <= 345; x += 21) SAMPLES.push(x);
async function steerStep(s, reefs, corridorM, crateX) {
  const shipX = s.x;
  const blocked = [];
  for (const r of reefs) {
    if (r.decor || r.passed) continue;
    const rel = r.s - s.dist;
    if (rel <= 1 || rel > 30) continue;
    blocked.push({ lo: toPx(r.X - r.hw) - 26, hi: toPx(r.X + r.hw) + 26, rel });
  }
  blocked.sort((a, b2) => a.rel - b2.rel);
  let target = shipX;
  const first = blocked[0];
  if (first && shipX >= first.lo && shipX <= first.hi) {
    const left = SAMPLES.filter(c => c < first.lo).sort((a, b2) => b2 - a);
    const right = SAMPLES.filter(c => c > first.hi).sort((a, b2) => a - b2);
    const goLeft = (shipX - first.lo) <= (first.hi - shipX);
    target = (goLeft ? (left[0] ?? right[0]) : (right[0] ?? left[0])) ?? shipX;
  } else if (crateX != null) {
    const approach = blocked.every(b2 => Math.abs(crateX - clamp(crateX, b2.lo, b2.hi)) > 26 ||
      b2.rel > 26);
    if (approach) target = clamp(crateX, 40, 341);
  }
  // 收绳中：缆绳允许 ±2.4m，留 1.0m 控制余量；马上撞礁才放开
  if (corridorM != null) {
    const cLo = toPx(corridorM - 1.0), cHi = toPx(corridorM + 1.0);
    const urgent = blocked.some(b2 => b2.rel < 16);
    if (!urgent) target = clamp(target, cLo, cHi);
  }
  if (target < shipX - 8) { await setSteer(1); return { target, key: 1 }; }
  else if (target > shipX + 8) { await setSteer(2); return { target, key: 2 }; }
  else { await setSteer(0); return { target, key: 0 }; }
}

/* ---------- 收绳（F 键张力控制） ----------
   游戏侧：按住 F → needle 以 rate 上升，松开 → 1.25×rate 下降；
   |needle - bandPos| < bandH/2 时累计 hold，达到 0.8–1.4s 收 1 货；
   needle ≤0.001 / ≥0.999 即绳断。
   控制律：按预测值（当前 needle + 一个往返周期的漂移）决定下一步，
   死区 ±0.05；并保留 0.90 / 0.08 的硬保护，避免观测抖动导致撞边。 */
let cargoPicked = 0, ropeDrops = 0, wasReeling = false, reelTargetX = null;
function reelControl(s, crates) {
  const h = crates.find(c => c.hooked);
  if (!h) {
    if (reelWant) reelWant = false;      // 无挂钩：松手，等下一次对准
    return;
  }
  const t = clamp(s.dist / 2600, 0, 1);
  const rate = 0.70 + (1.20 - 0.70) * t;
  const L = 0.075;                        // 观测 + 输入往返的等效时延（秒）
  const pred = h.needle + (reelWant ? rate : -rate * 1.25) * L;
  const dead = 0.05;
  let want;
  if (pred > h.bandPos + dead) want = false;
  else if (pred < h.bandPos - dead) want = true;
  else want = reelWant;
  if (h.needle > 0.90) want = false;
  if (h.needle < 0.08) want = true;
  reelWant = want;
}
function hookCandidate(s, crates, reefs) {
  if (s.cargo >= 5 || s.reel) return null;
  const shipXm = pxToM(s.x);
  const list = crates.filter(c => !c.hooked && c.D > 4 && c.D <= 20 && c.x != null)
    .sort((a, b) => a.D - b.D);
  for (const c of list) {
    if (Math.abs(c.X - shipXm) > 2.0) continue;
    // 挂钩点 14m 内有礁石就不收：绳比货贵
    const risk = reefs.some(r => !r.decor && !r.passed &&
      r.s - s.dist < 14 && Math.abs(r.X - c.X) < r.hw + 0.9);
    if (risk) continue;
    return c;
  }
  return null;
}

function approachCrate(s, crates, shipXm) {
  if (s.cargo >= 5 || s.reel) return null;
  const list = crates.filter(c => !c.hooked && c.D > 4 && c.D <= 34).sort((a, b) => a.D - b.D);
  for (const c of list) {
    if (Math.abs(c.X - shipXm) > 3.4) continue;      // 太斜就不追，避免横穿航道
    return c;
  }
  return null;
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
await b.send('Emulation.setDeviceMetricsOverride', { width: 375 * SCALE, height: 667 * SCALE, deviceScaleFactor: 1, mobile: true });
await ev('dispatchEvent(new Event("resize"))');
// 三维内部渲染分辨率拉到 2×（375×667 → 750×1334）；仅影响清晰度，不改玩法。
await ev('(()=>{try{__GLD.RS.scale=2;dispatchEvent(new Event("resize"));}catch(e){}})()');
await sleep(400);
await sleep(700);
await ev('window.__FPS={n:0,t:performance.now()};(function f(){__FPS.n++;requestAnimationFrame(f)})()');

t0 = Date.now();
recording = true;
await startScreencast();
let audioArmAt = 0;

let lastHull = 5, wrecks = 0, lastLog = 0, lastGuideTap = -1, escAt = 0, titleAt = 0;
const blackbox = [];
const started = Date.now();
let outcome = 'timeout';
try {
  for (let iter = 0; iter < 6000; iter++) {
    const w = await world();
    const s = w.s;
    const wall = Date.now() - started;

    // 音频：首次交互后页面才会建 AudioContext；每秒探一次，起录即记偏移
    if (!audioOff && wall - audioArmAt > 500) {
      audioArmAt = wall;
      const started2 = await ev('__CAP ? (__CAP.rec || __CAP.start(), __CAP.startedAt) : 0');
      if (started2) audioOff = started2 - t0;
    }
    if (recording && wall - lastAudioFlush > 10000) {
      lastAudioFlush = wall;
      const b64 = await ev('__CAP?__CAP.take():""').catch(() => '');
      if (b64) { fs.appendFileSync(audioPath, Buffer.from(b64, 'base64')); audioBytes += Buffer.from(b64, 'base64').length; }
    }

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
        `水=${s.water.toFixed(0)} 心=${s.hull} 货=${s.cargo} 盾=${s.shield} 雾=${s.fogLevel.toFixed(2)} ` +
        `audio=${audioBytes}B off=${audioOff}ms glrs=${await ev('__GLD?__GLD.RS.scale:0')} ` +
        `fps=${(await ev('(()=>{const f=__FPS;const d=(performance.now()-f.t)/1000;const v=f.n/d;f.n=0;f.t=performance.now();return v.toFixed(0);})()'))}`);
    }
    if (s.state === 'title') {
      // 开场在标题页停留 1.6s，避免成片第一秒就闪进引导卡
      if (!titleAt) titleAt = wall;
      if (wall - titleAt < 1600) { await sleep(200); continue; }
      await tap(187, 400); await sleep(300); continue;
    }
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
      if (s.paused) {
        if (Date.now() - escAt > 800) { escAt = Date.now(); console.log('[Esc] 恢复暂停'); await pressEscape(); }
        await sleep(200); continue;
      }
      setThrottle(throttle ? s.water > 10 : s.water > 30);
      if (wasReeling && !s.reel) ropeDrops++;   // 收成或绳断，收成在 cargo 计数里扣
      wasReeling = s.reel;

      // 收绳：先控制张力，再决定是否需要挂钩
      reelControl(s, w.crates);
      if (!s.reel) {
        const c = hookCandidate(s, w.crates, w.reefs);
        reelTargetX = c ? c.X : null;
        if (c) reelWant = true;            // inputStep 内自动 tryHookKey
      } else {
        const h = w.crates.find(x => x.hooked);
        reelTargetX = h ? h.X : null;
      }
      await syncHeld();

      // 可挂钩货箱的横向位置：优先躲礁，其次顺路捞货
      const hookC = hookCandidate(s, w.crates, w.reefs) || approachCrate(s, w.crates, pxToM(s.x)) ||
        (reelTargetX != null ? { x: toPx(reelTargetX) } : null);
      const band = w.reefs.filter(r => !r.decor && !r.passed && r.s - s.dist > 1 && r.s - s.dist <= 30)
        .sort((a, b) => a.s - b.s)[0];
      const dec = await steerStep(s, w.reefs, s.reel ? reelTargetX : null,
        hookC ? hookC.x : null);
      blackbox.push({ t: wall, d: +s.dist.toFixed(0), x: +s.x.toFixed(0), tgt: +dec.target.toFixed(0),
        key: dec.key, spd: +s.speed.toFixed(1), thr: s.throttle ? 1 : 0,
        first: band ? `rel${(band.s - s.dist).toFixed(0)} X${band.X.toFixed(1)} hw${band.hw.toFixed(1)}` : '-',
        reel: s.reel ? 1 : 0, st: s.state,
        bw: s.bigWave ? 1 : 0, ww: s.waveWarn.toFixed(2), bt: s.ballastT.toFixed(2), bc: s.ballastCool.toFixed(1) });
      if (blackbox.length > 80) blackbox.shift();
      if (s.bigWave && s.waveWarn > 0 && s.waveWarn <= 0.45 && s.ballastCool <= 0) {
        console.log(`[压舱] t=${(wall / 1000).toFixed(2)} ww=${s.waveWarn.toFixed(2)} d=${s.dist.toFixed(0)}`);
        await pressBallast();
      }
      if (s.seg >= 3) {
        const L = w.lights.find(l => !l.lit && l.s - s.dist < 42 && l.s - s.dist > -2);
        if (L) await lookSide(L.side);
      }
      if (s.cargo > cargoPicked) { cargoPicked = s.cargo; console.log(`[货物] +1 → ${s.cargo} @${s.dist.toFixed(0)}m`); }
    }
    await sleep(40);
    if (TEST && Date.now() - started > TEST * 1000) { outcome = '测试截断'; break; }
    if (Date.now() - started > 480000) { outcome = '超时'; break; }
  }
} finally {
  recording = false;
  await b.send('Page.stopScreencast').catch(() => {});
  await releaseAll().catch(() => {});
  // 收尾音频：停止录音并清空剩余 chunk
  try {
    await b.eval('__CAP && __CAP.rec ? __CAP.stop() : 0').catch(() => {});
    const b64 = await ev('__CAP?__CAP.take():""').catch(() => '');
    if (b64) { fs.appendFileSync(audioPath, Buffer.from(b64, 'base64')); audioBytes += Buffer.from(b64, 'base64').length; }
  } catch (e) {}
  await sleep(400);
  await b.close();
}

console.log(`结果: ${outcome} · 撞礁${wrecks} 次 · 货物${cargoPicked} · 收绳结束${ropeDrops} 次（其中绳断 ${Math.max(0, ropeDrops - cargoPicked)}）· 帧数 ${fi}`);
console.log(`音频: ${(audioBytes / 1024).toFixed(0)} KB · 起录偏移 ${audioOff} ms`);
if ((outcome !== '抵达' && !TEST) || fi < 60) {
  console.error('录制未达成目标，帧目录保留供排查');
  process.exit(1);
}
if (audioBytes < 40000 && !TEST) console.error('[警告] 音频数据偏少，可能是静音');

/* ---------- ffmpeg 合成 ---------- */
const lines = fs.readFileSync(manifestPath, 'utf8').trim().split(/\r?\n/).map(JSON.parse);
fs.mkdirSync(path.dirname(OUT), { recursive: true });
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
const videoTmp = path.join(framesDir, 'video-only.mp4');
console.log(`合成 ${dur}s 视频（${outI} 帧 @${FPS}fps，750×1334）…`);
const r = spawnSync('ffmpeg', ['-y', '-framerate', String(FPS),
  '-i', path.join(seqDir, 's_%06d.jpg'),
  '-vf', 'crop=trunc(iw/2)*2:trunc(ih/2)*2,format=yuv420p',
  '-c:v', 'libx264', '-preset', 'medium', '-crf', '26', '-profile:v', 'high',
  '-movflags', '+faststart', videoTmp],
  { stdio: ['ignore', 'ignore', 'pipe'] });
if (r.status !== 0) {
  console.error('ffmpeg 失败:\n' + r.stderr.toString().slice(-1500));
  console.error(`帧目录保留: ${framesDir}`);
  process.exit(1);
}
fs.rmSync(seqDir, { recursive: true, force: true });

let finalOut = videoTmp;
if (audioBytes > 40000) {
  const mux = spawnSync('ffmpeg', ['-y', '-i', videoTmp, '-i', audioPath,
    '-filter_complex', `[1:a]adelay=${Math.max(0, audioOff)}:all=1,apad[a]`,
    '-map', '0:v', '-map', '[a]',
    '-c:v', 'copy', '-c:a', 'aac', '-b:a', '160k', '-ar', '48000',
    '-shortest', '-movflags', '+faststart', OUT],
    { stdio: ['ignore', 'ignore', 'pipe'] });
  if (mux.status === 0) {
    finalOut = OUT;
    fs.rmSync(videoTmp, { force: true });
  } else {
    console.error('音频合流失败（保留无声视频）:\n' + mux.stderr.toString().slice(-1200));
    fs.renameSync(videoTmp, OUT);
  }
} else {
  fs.renameSync(videoTmp, OUT);
  console.error('[警告] 无音频数据，输出无声视频');
}
const kb = (fs.statSync(OUT).size / 1024).toFixed(0);
console.log(`完成: ${OUT} (${dur}s, ${kb} KB, 撞礁 ${wrecks} 次, 货 ${cargoPicked})`);
