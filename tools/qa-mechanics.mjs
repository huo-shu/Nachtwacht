#!/usr/bin/env node
// A5/A6/A9/A10 机制断言：依赖各文件暴露的 window.__DBG
const SHOTS = process.env.SHOTS === '1';   // 默认不落盘，见 qa.mjs 说明
import { launchBrowser, collectErrors } from './cdp.mjs';
import { gamePath } from './paths.mjs';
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
  const p = gamePath(root, name);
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
    // v0.2 把结算页改成"接触报告"，存活秒数在 #eT 里（单位"秒"），不再带"存活"字样。
    // 断言改为直接校验该数值，而不是匹配旧文案。
    const shown = await b.eval('(function(){const e=document.getElementById("end"),v=document.getElementById("eT");return JSON.stringify({vis:!!e&&e.classList.contains("show"),v:v?v.textContent:null});})()');
    const st = JSON.parse(shown);
    log(st.vis === true && isFinite(Number(st.v)) && Number(st.v) >= 0,
      'G1 结束页显示存活秒数', `面板=${st.vis} 秒数=${st.v}`);
    if (SHOTS) await b.screenshot('docs/shots/g1-end.png');
  });

  await run('g3-which-side.html', async () => {
    await b.eval('__DBG.reset()');
    const before = await b.eval('JSON.stringify(__DBG.snapshot())');
    await b.eval('__DBG.forceSwitch()');
    const after = await b.eval('JSON.stringify(__DBG.snapshot())');
    log(before !== after, 'G3 强制换边改变状态');
    // 注意：TTL 只在活跃侧推进，必须把事件投到当前活跃侧
    const active = await b.eval('__DBG.snapshot().active');
    const b0 = await b.eval('__DBG.snapshot().sides.map(s=>s.backlog)');
    await b.eval(`__DBG.spawn(${active}, 0.01)`);
    await sleep(200);
    const b1 = await b.eval('__DBG.snapshot().sides.map(s=>s.backlog)');
    log(JSON.stringify(b0) !== JSON.stringify(b1), 'G3 事件超时转积压', `active=${active} ${b0} -> ${b1}`);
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
    if (SHOTS) await b.screenshot('docs/shots/g4-strokes.png');
  });

  await run('g5-step-on-beat.html', async () => {
    log(await b.eval('typeof __DBG.judgeAt') === 'function', 'G5 暴露 judgeAt');
    await b.eval('__DBG.start()');
    await sleep(60);
    const p0 = await b.eval('__DBG.snapshot().perfect + __DBG.snapshot().good + __DBG.snapshot().missTaps');
    const r0 = await b.eval('__DBG.judgeAt(0, "green")');
    const p1 = await b.eval('__DBG.snapshot().perfect + __DBG.snapshot().good + __DBG.snapshot().missTaps');
    log(r0 === 'PERFECT' && p1 === p0 + 1, 'G5 dt=0 判定 PERFECT', `返回=${r0} 计数 ${p0}->${p1}`);
    const r1 = await b.eval('__DBG.judgeAt(0.12, "green")');
    const r2 = await b.eval('__DBG.judgeAt(0.3, "green")');
    log(r1 === 'GOOD' && r2 === null, 'G5 ±180ms 窗口边界', `0.12=${r1} 0.3=${r2}`);
    if (SHOTS) await b.screenshot('docs/shots/g5-play.png');
  });

  await run('g6-favor.html', async () => {
    await b.eval('__DBG.resetAll && __DBG.resetAll()');
    await b.eval('__DBG.startRound && __DBG.startRound()');
    await b.eval('__DBG.choose && __DBG.choose("help")');
    await sleep(80);
    // 只比对持久化字段；fps/steps/current.left 等运行时字段必然变化
    const s0 = await b.eval('JSON.stringify({people:__DBG.snapshot().people, round:__DBG.snapshot().round, log:__DBG.snapshot().log})');
    await b.goto('file:///' + gamePath(root, 'g6-favor.html').replace(/\\/g, '/'));
    await sleep(200);
    const s1 = await b.eval('JSON.stringify({people:__DBG.snapshot().people, round:__DBG.snapshot().round, log:__DBG.snapshot().log})');
    log(s0 === s1, 'G6 刷新后状态保留', s0 === s1 ? '一致' : `${s0.slice(0,100)} -> ${s1.slice(0,100)}`);
    if (SHOTS) await b.screenshot('docs/shots/g6-ledger.png');
  });
} finally { await b.close(); }
console.log(fail ? `\n${fail} 项未通过` : '\n机制验收全部通过');
process.exit(fail ? 1 : 0);
