#!/usr/bin/env node
// v0.2 新玩法断言（V5）+ v1.0 机制回归（V6）
import { launchBrowser, collectErrors } from './cdp.mjs';
import { gamePath } from './paths.mjs';
import path from 'node:path';
import fs from 'node:fs';

const root = process.cwd();
const b = await launchBrowser();
const sleep = ms => new Promise(r => setTimeout(r, ms));
let fail = 0;
const log = (ok, name, detail = '') => {
  console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${detail ? '  ' + detail : ''}`);
  if (!ok) fail++;
};
async function open(name) {
  const p = gamePath(root, name);
  if (!fs.existsSync(p)) { log(false, `${name} 存在性`); return false; }
  const errs = collectErrors(b);
  await b.goto('file:///' + p.replace(/\\/g, '/'));
  await sleep(220);
  log(await b.eval('!!(window.__DBG && window.__DBG.ready)'), `${name} __DBG.ready`);
  log(errs.length === 0, `${name} 无运行时错误`, errs.slice(0, 2).join(' | '));
  return true;
}
const snap = async () => await b.eval('JSON.stringify(__DBG.snapshot())');

try {
  // ---- G1 回归 + nearMiss ----
  console.log('\n--- G1 ---');
  if (await open('g1-line.html')) {
    await b.eval('__DBG.reset(); __DBG.setHolding(true)'); await sleep(300);
    const g0 = await b.eval('__DBG.snapshot().gap');
    await b.eval('__DBG.setHolding(false)');
    const s = []; for (let i = 0; i < 12; i++) { await sleep(40); s.push(await b.eval('__DBG.snapshot().gap')); }
    log(Math.min(...s) < g0 - 15, 'G1 过冲仍 ≥15u', `${g0.toFixed(1)} -> ${Math.min(...s).toFixed(1)}`);
    const hasPhase = await b.eval('"phase" in __DBG.snapshot()');
    log(hasPhase, 'G1 难度阶段字段存在');
    if (hasPhase) {
      const p = JSON.parse(await snap()).phase;
      log([0,1,2].includes(p), 'G1 阶段取值合法', `phase=${p}`);
      log(['巡航','增压','极限'].includes(await b.eval('document.getElementById("ePhase").textContent')), 'G1 阶段中文标签合法');
    }
    const hasNM = await b.eval('"nearMiss" in __DBG.snapshot()');
    log(hasNM, 'G1 nearMiss 计数可用');
  }

  // ---- G2 星级 ----
  console.log('\n--- G2 ---');
  if (await open('g2-one-cell.html')) {
    const d = JSON.parse(await b.eval('document.getElementById("levels").textContent'));
    log(d.length === 8, 'G2 关卡数 = 8', `实际 ${d.length}`);
    const hasStars = await b.eval('"stars" in __DBG.snapshot()');
    log(hasStars, 'G2 星级字段存在');
  }

  // ---- G3 长按事件 ----
  console.log('\n--- G3 ---');
  if (await open('g3-which-side.html')) {
    const hasHold = await b.eval('typeof __DBG.spawnHold === "function"');
    log(hasHold, 'G3 暴露 spawnHold');
    if (hasHold) {
      await b.eval('__DBG.reset()');
      const before = await b.eval('__DBG.snapshot().sides.map(s=>s.backlog)');
      await b.eval('__DBG.spawnHold(__DBG.snapshot().active, 2.0)');
      const s = JSON.parse(await snap());
      const holdCount = (s.sides || []).reduce((n, x) => n + (x.tokens || []).filter(t => t.kind === 'hold' || t.state === 'HOLD').length, 0);
      log(holdCount > 0, 'G3 长按事件已生成', `hold=${holdCount}`);
    }
    // 回归：冻结侧 TTL 不推进
    await b.eval('__DBG.reset(); __DBG.forceSwitch()');
    const active = await b.eval('__DBG.snapshot().active');
    const frozen = active === 0 ? 1 : 0;
    await b.eval(`__DBG.spawn(${frozen}, 2.0)`);
    const t1 = await b.eval(`__DBG.snapshot().sides[${frozen}].tokens[0]?.ttl`);
    await sleep(350);
    const t2 = await b.eval(`__DBG.snapshot().sides[${frozen}].tokens[0]?.ttl`);
    log(Math.abs(t1 - t2) < 0.02, 'G3 冻结侧 TTL 不推进', `${t1} -> ${t2}`);
  }

  // ---- G4 导出与摘要 ----
  console.log('\n--- G4 ---');
  if (await open('g4-one-stroke.html')) {
    log(await b.eval('typeof __DBG.exportDataURL === "function"'), 'G4 暴露 exportDataURL');
    if (await b.eval('typeof __DBG.exportDataURL === "function"')) {
      const url = await b.eval('__DBG.exportDataURL()');
      log(typeof url === 'string' && url.startsWith('data:image/png'), 'G4 导出 PNG 可用', String(url).slice(0, 24));
    }
    // 三类笔迹标签回归
    const mk = k => { const p=[]; let t=1000;
      if(k==='fast') for(let i=0;i<40;i++){t+=6;p.push({x:60+i*6,y:200+(i%2?60:-60),t});}
      if(k==='slow') for(let i=0;i<80;i++){t+=30;p.push({x:60+i*4,y:260+10*Math.sin(i/9),t});}
      if(k==='stop') for(let i=0;i<40;i++){t+=7;p.push({x:60+i*7,y:220,t});}
      return p; };
    const labels = [];
    for (const k of ['fast','slow','stop']) {
      await b.eval(`__DBG.injectStroke(${JSON.stringify(mk(k))})`); await sleep(100);
      labels.push(await b.eval('__DBG.lastLabel()'));
    }
    log(new Set(labels).size >= 2, 'G4 三类笔迹标签分化', labels.join(' / '));
  }

  // ---- G5 判定回归 + hold ----
  console.log('\n--- G5 ---');
  if (await open('g5-step-on-beat.html')) {
    await b.eval('__DBG.start()'); await sleep(60);
    log(await b.eval('__DBG.judgeAt(0,"green")') === 'PERFECT', 'G5 judgeAt(0)=PERFECT 回归');
    log(await b.eval('__DBG.judgeAt(0.12,"green")') === 'GOOD', 'G5 judgeAt(0.12)=GOOD 回归');
    log(await b.eval('__DBG.judgeAt(0.3,"green")') === null, 'G5 judgeAt(0.3)=null 回归');
    const s = JSON.parse(await snap());
    log(typeof s.rating !== 'undefined', 'G5 rating 字段存在', String(s.rating));
    log(typeof s.holdNotes !== 'undefined', 'G5 holdNotes 字段存在', String(s.holdNotes));
    const w = s.world.w, h = s.world.h;
    log(h > w, 'G5 世界已改竖版', `${w}x${h}`);
  }

  // ---- G6 回礼与关联 ----
  console.log('\n--- G6 ---');
  if (await open('g6-favor.html')) {
    const f0 = await b.eval('__DBG.snapshot().people.roommate.favor');
    log(await b.eval('typeof __DBG.forceGift === "function"'), 'G6 暴露 forceGift');
    if (await b.eval('typeof __DBG.forceGift === "function"')) {
      await b.eval('__DBG.resetAll(); __DBG.forceGift("roommate")'); await sleep(80);
      const f1 = await b.eval('__DBG.snapshot().people.roommate.favor');
      log(f1 >= f0, 'G6 回礼不减少人情', `${f0} -> ${f1}`);
    }
    const s = JSON.parse(await snap());
    log(typeof s.links !== 'undefined', 'G6 关系关联字段存在');
    const before = s.people.roommate.favor;
    await b.eval('__DBG.choose("help")'); await sleep(80);
    const after = await b.eval('__DBG.snapshot().people.roommate.favor');
    log(typeof after === 'number' && after <= 5, 'G6 账本数值合法', `${before} -> ${after}`);
  }
} finally { await b.close(); }
console.log(fail ? `\n${fail} 项未通过` : '\nv0.2 玩法与回归验收全部通过');
process.exit(fail ? 1 : 0);
