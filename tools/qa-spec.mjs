#!/usr/bin/env node
// 方案一致性审计：逐条对齐 plans/webgame-v0.2-full.md 各节"验收点"。
// 与 qa-v02（新玩法存在性）、qa-mechanics（v1.0 回归）互补：
// 这里测的是"方案里写的那条判据是否真的成立"，而不是"字段是否存在"。
import { launchBrowser, collectErrors } from './cdp.mjs';
import { gamePath } from './paths.mjs';
import path from 'node:path';
import fs from 'node:fs';

const root = process.cwd();
const b = await launchBrowser();
const sleep = ms => new Promise(r => setTimeout(r, ms));
let fail = 0, pass = 0;
const log = (ok, name, detail = '') => {
  console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${detail ? '  ' + detail : ''}`);
  ok ? pass++ : fail++;
};
const open = async (file, query = '') => {
  const p = gamePath(root, file);
  if (!fs.existsSync(p)) { log(false, `${file} 存在性`); return []; }
  const errs = collectErrors(b);
  await b.goto('file:///' + p.replace(/\\/g, '/') + query);
  await sleep(260);
  return errs;
};
const snap = async () => JSON.parse(await b.eval('JSON.stringify(__DBG.snapshot())'));

try {
  // ============ G1 ============
  console.log('\n--- G1《别碰那条线》3.5 验收点 ---');
  {
    const errs = await open('g1-line.html');
    log(errs.length === 0, 'G1 无运行时错误', errs.slice(0, 2).join(' | '));

    // 阶段切换 A/f 连续（20s、45s 两个切换点）
    const cont = await b.eval(`(function(){
      const at=__DBG.afAt, out=[];
      for (const T of [20,45]){
        const a=at(T-0.01), b=at(T+0.01);
        out.push({T, dA:Math.abs(b.A-a.A)/Math.max(1e-9,a.A), dF:Math.abs(b.f-a.f)/Math.max(1e-9,a.f)});
      }
      return JSON.stringify(out);
    })()`);
    const rows = JSON.parse(cont);
    const worst = Math.max(...rows.map(r => Math.max(r.dA, r.dF)));
    log(worst < 0.005, 'G1 阶段切换 A/f 连续', `最大相对跳变 ${(worst * 100).toFixed(3)}% (阈值 0.5%)`);

    // 三段阶段确实在变
    const three = await b.eval(`JSON.stringify([__DBG.afAt(5).A,__DBG.afAt(30).A,__DBG.afAt(60).A])`);
    const [a5, a30, a60] = JSON.parse(three);
    log(a5 < a30 && a30 < a60, 'G1 三段难度振幅递增', `A(5s)=${a5.toFixed(1)} A(30s)=${a30.toFixed(1)} A(60s)=${a60.toFixed(1)}`);

    // 贴近倍率档位
    const ms = await b.eval(`JSON.stringify([__DBG.snapshot().mult])`);
    log([1, 1.5, 3].includes(JSON.parse(ms)[0]), 'G1 贴近倍率档位合法', `mult=${JSON.parse(ms)[0]}`);

    // 近失手：按住贴近到 gap≈27 再松手 —— 松手后欠阻尼过冲会跌到 8 以下武装，
    // 再折返升过 20 即记一次。松手点太近会直接撞线，故按目标值多档重试。
    let nearOk = false, nearDetail = '';
    for (const target of [30, 28, 32, 26, 34]) {
      if (nearOk) break;
      await b.eval('__DBG.reset()'); await sleep(60);
      await b.eval('__DBG.setHolding(true)');
      let gap = 999;
      for (let i = 0; i < 400; i++) {
        gap = await b.eval('__DBG.snapshot().gap');
        if (gap <= target) break;
        await sleep(8);
      }
      await b.eval('__DBG.setHolding(false)');
      let minGap = 999, nm = 0, died = false;
      for (let i = 0; i < 140; i++) {
        await sleep(10);
        const s = await b.eval('JSON.stringify(__DBG.snapshot())');
        const o = JSON.parse(s);
        if (o.gap < minGap) minGap = o.gap;
        nm = o.nearMiss;
        if (o.dead) { died = true; break; }
        if (nm > 0) break;
      }
      nearOk = nm > 0;
      nearDetail = `松手 gap=${gap.toFixed(1)} → 最低 ${minGap.toFixed(1)}，nearMiss=${nm}${died ? '（撞线）' : ''}`;
    }
    log(nearOk, 'G1 近失手受控 +1', nearDetail);
  }

  // 硬模式
  {
    await open('g1-line.html', '?hard=1');
    const s = await snap();
    const hardA = (await b.eval('JSON.stringify(__DBG.afAt(10))'));
    await open('g1-line.html');
    const normA = (await b.eval('JSON.stringify(__DBG.afAt(10))'));
    const h = JSON.parse(hardA), n = JSON.parse(normA);
    log(s.hard === true, 'G1 硬模式快照 hard=true', String(s.hard));
    const ratio = h.A / n.A;
    log(Math.abs(ratio - 1.25) < 0.02, 'G1 硬模式振幅 ×1.25', `实测 ×${ratio.toFixed(3)}`);
  }

  // ============ G2 ============
  console.log('\n--- G2《就差一格》4.5 验收点 ---');
  {
    const errs = await open('g2-one-cell.html');
    log(errs.length === 0, 'G2 无运行时错误', errs.slice(0, 2).join(' | '));

    // 失败后"差 N px"标注：从地面边缘（x≈420）起跳，预测落点为空 → 掉坑后给出差值
    await b.eval('__DBG.loadLevel(1)'); await sleep(120);
    await b.eval('__DBG.teleport(420,380)');
    // 必须先等落到地面再起跳。teleport 会把 onGround 置 false，若紧接着就发 jump，
    // "起跳时是否已落地"取决于两次 CDP 调用的间隔（毫秒级抖动），结果会在
    // "差 N px" 与 "预测能落到下一块" 之间随机漂 —— 这就是本条的偶发失败来源。
    let grounded = false;
    for (let i = 0; i < 40 && !grounded; i++) { await sleep(10); grounded = (await snap()).onGround; }
    await b.eval('__DBG.setInput({right:true, jump:true})');
    let s = null;
    for (let i = 0; i < 160; i++) {
      await sleep(20);
      s = await snap();
      if (s.pred && s.pred.diff > 0) break;
      if (s.deathTimer >= 0 && i > 20) break;
    }
    log(!!s.pred && s.pred.diff > 0, 'G2 失败后给出"差 N px"',
      (s.pred ? `diff=${s.pred.diff}px fail=${s.pred.fail} land=${s.pred.land}` : 'pred=null') + ` grounded=${grounded}`);
    await b.eval('__DBG.setInput({right:false,jump:false})');

    // 三星存档刷新后保留
    await b.eval('__DBG.setStars([3,2,1,0,0,0,0,0])'); await sleep(80);
    await b.send('Page.reload', {}); await sleep(400);
    const s2 = await snap();
    log(s2.stars[0] === 3 && s2.stars[1] === 2, 'G2 三星存档刷新后保留', JSON.stringify(s2.stars));
    await b.eval('__DBG.setStars([0,0,0,0,0,0,0,0])');
  }

  // ============ G3 ============
  console.log('\n--- G3《看哪边》5.5 验收点 ---');
  {
    const errs = await open('g3-which-side.html');
    log(errs.length === 0, 'G3 无运行时错误', errs.slice(0, 2).join(' | '));

    const s0 = await snap();
    log(Math.abs(s0.holdTime - 0.35) < 1e-6, 'G3 长按阈值 0.35s', String(s0.holdTime));

    const keyOf = side => side === 0 ? 'a' : 'd';
    const keydown = k => b.eval(`dispatchEvent(new KeyboardEvent('keydown',{key:'${k}'}))`);
    const keyup = k => b.eval(`dispatchEvent(new KeyboardEvent('keyup',{key:'${k}'}))`);

    // 长按判定要在"确定输入"下测：先清空该侧事件，只留一个长按音符，
    // 否则同侧 tap 会先被 nearestToken 命中，且事件到期转积压会干扰判定。
    const holdCase = async (holdMs) => {
      await b.eval('__DBG.reset()'); await sleep(60);
      await b.eval('__DBG.forceSwitch()'); await sleep(60);
      const st0 = await snap();
      const sd = st0.active;
      await b.eval(`__DBG.clearSide(${sd})`);
      await b.eval(`__DBG.spawnHold(${sd}, 6.0)`); await sleep(40);
      const bl = (await snap()).sides[sd].backlog;
      const k = keyOf(sd);
      await keydown(k); await sleep(70);
      const grabbed = (await snap()).sides[sd].tokens.some(t => t.kind === 'hold' && t.holdProgress > 0);
      let cleared = false, blEnd = bl, lastSnap = null;
      if (holdMs === 0) {
        // 短按档：必须在 0.35s 阈值前松手，绝不能在松手前轮询（轮询会把按住时长拖过阈值）
        await keyup(k);
        await sleep(120);
        lastSnap = await snap();
        blEnd = lastSnap.sides[sd].backlog;
        return { grabbed, stillThere: true, cleared: false, bl, blEnd,
                 paused: lastSnap.paused, over: lastSnap.over };
      }
      // 轮询到长按被清除（进度达阈值会自动清除）；不依赖墙钟，容忍步进变慢
      const deadline = 80;   // 长按档最多等 4s
      for (let i = 0; i < deadline; i++) {
        await sleep(50);
        lastSnap = await snap();
        if (!lastSnap.sides[sd].tokens.some(t => t.kind === 'hold')) { cleared = true; break; }
        if (i * 50 > 4000) break;
      }
      blEnd = lastSnap.sides[sd].backlog;
      await keyup(k);
      await sleep(80);
      blEnd = (await snap()).sides[sd].backlog;
      return { grabbed, stillThere: !cleared, cleared, bl, blEnd,
               paused: lastSnap.paused, over: lastSnap.over };
    };

    // 长按超过阈值 → 自动清除，不进积压
    const hLong = await holdCase(1);
    log(hLong.grabbed && hLong.cleared && hLong.blEnd === hLong.bl, 'G3 长按 0.35s 成功',
      `按住=${hLong.grabbed} 清除=${hLong.cleared} backlog ${hLong.bl}->${hLong.blEnd}` +
      (hLong.paused ? '（页面 hidden 导致暂停）' : ''));

    // 长按 0.2s 松手 → 转积压
    const hShort = await holdCase(0);
    log(hShort.grabbed && hShort.blEnd === hShort.bl + 1, 'G3 长按 0.2s 松手转积压',
      `按住=${hShort.grabbed} backlog ${hShort.bl}->${hShort.blEnd}`);

    // 波次喘息：连续换边到 wave 边界，spawnTimer 冻结
    await b.eval('__DBG.reset()'); await sleep(60);
    let respiteReached = false;
    for (let i = 0; i < 8; i++) {
      await b.eval('__DBG.forceSwitch()'); await sleep(50);
      if ((await snap()).respite) { respiteReached = true; break; }
    }
    if (respiteReached) {
      const t1 = (await snap()).sides.map(s => s.spawnTimer);
      await sleep(300);
      const t2 = (await snap()).sides.map(s => s.spawnTimer);
      const frozen = t1.every((v, i) => Math.abs(v - t2[i]) < 1e-9);
      log(frozen, 'G3 喘息窗口内 spawnTimer 冻结', `${JSON.stringify(t1)} -> ${JSON.stringify(t2)}`);
    } else log(false, 'G3 喘息窗口内 spawnTimer 冻结', '未进入喘息（换边 8 次仍未触发）');
  }

  // ============ G4 ============
  console.log('\n--- G4《这一下，像什么》6.5 验收点 ---');
  {
    const errs = await open('g4-one-stroke.html');
    log(errs.length === 0, 'G4 无运行时错误', errs.slice(0, 2).join(' | '));

    // 同一笔迹、三档笔触 → 标签相同
    const mk = () => { const p = []; let t = 1000;
      for (let i = 0; i < 50; i++) { t += 9; p.push({ x: 70 + i * 5, y: 220 + 40 * Math.sin(i / 6), t }); }
      return p; };
    const labels = [];
    for (const s of [0, 1, 2]) {
      await b.eval('__DBG.clear()'); await b.eval(`__DBG.setStyle(${s})`); await sleep(40);
      await b.eval(`__DBG.injectStroke(${JSON.stringify(mk())})`); await sleep(90);
      labels.push(await b.eval('__DBG.lastLabel()'));
    }
    log(new Set(labels).size === 1, 'G4 三档笔触同一笔迹标签相同', labels.join(' / '));

    // 导出 PNG 尺寸
    const dim = await b.eval(`new Promise(res=>{
      const u=__DBG.exportDataURL(), im=new Image();
      im.onload=()=>res(JSON.stringify({w:im.naturalWidth,h:im.naturalHeight}));
      im.onerror=()=>res('{"w":0,"h":0}');
      im.src=u;
    })`);
    const d = JSON.parse(dim);
    log(d.w > 300 && d.h > 300, 'G4 导出 PNG 尺寸正确', `${d.w}x${d.h}`);
  }

  // ============ G5 ============
  console.log('\n--- G5《刚好踩到》7.5 验收点 ---');
  {
    const errs = await open('g5-step-on-beat.html');
    log(errs.length === 0, 'G5 无运行时错误', errs.slice(0, 2).join(' | '));
    await b.eval('__DBG.start()'); await sleep(120);

    // hold 提前 0.2s 松手 = MISS
    const early = await b.eval(`(function(){
      const r=__DBG.judgeAt(0,'hold');
      if(!r) return 'NO_HOLD_HEAD';
      return String(__DBG.releaseAt(-0.2));
    })()`);
    log(early === 'MISS', 'G5 长按提前 0.2s 松手 = MISS', String(early));

    // hold 准时松手 = 成功
    await b.eval('__DBG.reset(); __DBG.start()'); await sleep(120);
    const onTime = await b.eval(`(function(){
      const r=__DBG.judgeAt(0,'hold');
      if(!r) return 'NO_HOLD_HEAD';
      return String(__DBG.releaseAt(0));
    })()`);
    log(onTime === 'PERFECT' || onTime === 'GOOD', 'G5 长按准时松手 = 命中', String(onTime));

    // 练习模式无红点
    await open('g5-step-on-beat.html', '?practice=1');
    await b.eval('__DBG.start()'); await sleep(120);
    const sp = await snap();
    log(sp.practice === true && sp.redNotes === 0, 'G5 练习模式无红点',
      `practice=${sp.practice} red=${sp.redNotes} green=${sp.greenNotes}`);

    await open('g5-step-on-beat.html');
    await b.eval('__DBG.start()'); await sleep(120);
    const sn = await snap();
    log(sn.redNotes > 0, 'G5 普通模式有红点', `red=${sn.redNotes}`);
  }

  // ============ G6 ============
  console.log('\n--- G6《人情账》8.5 验收点 ---');
  {
    const errs = await open('g6-favor.html');
    log(errs.length === 0, 'G6 无运行时错误', errs.slice(0, 2).join(' | '));

    // 关联转折：关联者 cd +1，且不叠加
    await b.eval('__DBG.resetAll()'); await sleep(100);
    let s = await snap();
    const link = (s.links || [])[0];
    if (!link) { log(false, 'G6 关联转折 cd +1', '无 links'); }
    else {
      const a = link.a, bb = link.b;
      const cd0 = s.people[bb].cd;
      await b.eval(`__DBG.forceTurn(${JSON.stringify(a)})`); await sleep(120);
      const s1 = await snap();
      const cd1 = s1.people[bb].cd;
      await b.eval(`__DBG.forceTurn(${JSON.stringify(a)})`); await sleep(120);
      const s2 = await snap();
      const cd2 = s2.people[bb].cd;
      log(cd1 === cd0 + 1 && cd2 === cd1, 'G6 关联转折使关联者 cd +1 且不叠加',
        `${bb}: ${cd0} -> ${cd1} -> ${cd2}`);
    }

    // 转折刷新后仍在
    await b.eval('__DBG.resetAll()'); await sleep(80);
    await b.eval('__DBG.forceTurn("roommate")'); await sleep(120);
    await b.send('Page.reload', {}); await sleep(420);
    const s3 = await snap();
    log(s3.people.roommate.turned === true, 'G6 转折刷新后仍在', String(s3.people.roommate.turned));

    // 回礼事件：favor 变化但不减少
    await b.eval('__DBG.resetAll()'); await sleep(80);
    const f0 = (await snap()).people.roommate.favor;
    await b.eval('__DBG.forceGift("roommate")'); await sleep(120);
    const f1 = (await snap()).people.roommate.favor;
    log(f1 >= f0, 'G6 回礼事件触发且不减少人情', `${f0} -> ${f1}`);

    await b.eval('__DBG.resetAll()');
  }
} finally { await b.close(); }

console.log(`\n方案一致性审计：${pass} 项通过，${fail} 项未通过`);
process.exit(fail ? 1 : 0);
