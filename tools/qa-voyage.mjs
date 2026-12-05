#!/usr/bin/env node
// 《夜航》自动化验收 — 对齐 TECH-voyage.md §9.1 / §9.2 / §9.3
import { launchBrowser, collectErrors } from './cdp.mjs';
import path from 'node:path';
import fs from 'node:fs';

const url = 'file:///' + path.resolve('voyage.html').replace(/\\/g,'/');
const shotDir = 'docs/shots';
fs.mkdirSync(shotDir, { recursive:true });

let pass=0, fail=0;
function log(ok, name, detail=''){
  console.log(`${ok?'PASS':'FAIL'} ${name}${detail?'  '+detail:''}`);
  ok?pass++:fail++;
}
const sleep = ms => new Promise(r=>setTimeout(r,ms));

const b = await launchBrowser();
try {
  const errors = collectErrors(b);
  await b.goto(url);
  await sleep(500);

  // ---- A0 加载与静态 ----
  log(await b.eval('!!(window.__DBG && __DBG.ready)'), 'A0 __DBG ready');
  const src = fs.readFileSync('voyage.html','utf8').replace(/<!--[\s\S]*?-->/g,'');
  const ext = [...src.matchAll(/(?:src|href)\s*=\s*["'](?:https?:)?\/\/[^"']+/gi)];
  log(ext.length===0, 'A0 零外链', ext.map(m=>m[0]).join(', '));
  log(errors.length===0, 'A0 无 JS 错误', errors.slice(0,3).join(' | '));

  // 切到 375×667 视口
  await b.send('Emulation.setDeviceMetricsOverride',{width:375,height:667,deviceScaleFactor:2,mobile:true});
  await b.eval('dispatchEvent(new Event("resize"))');
  await sleep(200);

  // ---- §9.1 八条自动化断言 ----
  const ev = async expr => await b.eval(expr);
  await ev('__DBG.pause(true); __DBG.reset(); __DBG.setDist(100); __DBG.setRes({water:100,hull:5,cargo:0});');
  let s0 = JSON.parse(await ev('JSON.stringify(__DBG.snapshot())'));
  await ev('__DBG.injectTap("C")');
  let s1 = JSON.parse(await ev('JSON.stringify(__DBG.snapshot())'));
  log(Math.abs(s1.speed-s0.speed)<1e-6, 'V1 0m 只有掌舵有效（tap 不改速度）', `${s0.speed}->${s1.speed}`);
  await ev('__DBG.pause(false)');

  await ev('__DBG.reset(); __DBG.normalPaddle(true); __DBG.setDist(320); __DBG.setRes({water:100,hull:5,cargo:0});');
  s0 = JSON.parse(await ev('JSON.stringify(__DBG.snapshot())'));
  await ev('__DBG.injectTap("C"); __DBG.tick(1)');
  s1 = JSON.parse(await ev('JSON.stringify(__DBG.snapshot())'));
  log(Math.abs(s1.speed-s0.speed)>1e-6, 'V2 300m 解锁划桨（tap 改速度）', `${s0.speed.toFixed(2)}->${s1.speed.toFixed(2)}`);

  // V2b 加速踏板：按住 1s 越过巡航 12 m/s，并消耗淡水
  await ev('__DBG.reset(); __DBG.setDist(500); __DBG.setRes({water:100,hull:999}); __DBG.setSpeed(8); __DBG.throttle(true); __DBG.tick(1)');
  const acc = JSON.parse(await ev('JSON.stringify(__DBG.snapshot())'));
  await ev('__DBG.throttle(false)');
  log(acc.speed>12 && acc.water<100, 'V2b 按住加速越过巡航速度并耗水', `speed=${acc.speed.toFixed(2)} water=${acc.water.toFixed(1)}`);

  // V2c 礁石是世界固定站位：船前进 1 s，礁石站位不变、相对距离按航程缩小
  await ev('__DBG.pause(true); __DBG.reset(); __DBG.setDist(320); __DBG.setRes({hull:999,water:100}); __DBG.tick(0.1)');
  const r0 = JSON.parse(await ev('JSON.stringify(__DBG.reefInfo())')).filter(r=>!r.decor)[0];
  const d0 = JSON.parse(await ev('JSON.stringify(__DBG.snapshot())')).dist;
  await ev('__DBG.tick(1)');
  const r1 = JSON.parse(await ev('JSON.stringify(__DBG.reefInfo())')).find(r=>Math.abs(r.s-r0.s)<1e-6);
  const d1 = JSON.parse(await ev('JSON.stringify(__DBG.snapshot())')).dist;
  log(!!r1 && (r1.s-d1) < (r0.s-d0)-3,
    'V2c 礁石固定在世界坐标，船向前推进', `s=${r0.s} rel ${(r0.s-d0).toFixed(1)}->${(r1?r1.s-d1:NaN).toFixed(1)}`);
  await ev('__DBG.pause(false)');

  await ev('__DBG.reset(); __DBG.setDist(1200); __DBG.setRes({water:100,hull:5});');
  s0 = JSON.parse(await ev('JSON.stringify(__DBG.snapshot())'));
  await ev('__DBG.injectHold(400); __DBG.tick(0.1)');
  s1 = JSON.parse(await ev('JSON.stringify(__DBG.snapshot())'));
  log(Math.abs(s1.pitch-s0.pitch)>1e-6, 'V3 1100m 解锁压舱（hold 改 pitch）', `${s0.pitch.toFixed(2)}->${s1.pitch.toFixed(2)}`);

  await ev('__DBG.reset(); __DBG.setDist(2000); __DBG.setRes({water:100,hull:5});');
  await ev('__DBG.spawnLight("L"); __DBG.injectTap("L")');
  const lh = JSON.parse(await ev('JSON.stringify(__DBG.snapshot())'));
  await ev('__DBG.spawnLight("R"); __DBG.injectTap("R")');
  const rh = JSON.parse(await ev('JSON.stringify(__DBG.snapshot())'));
  log(lh.lookSide==='L' && rh.lookSide==='R', 'V4 1900m 解锁瞭望（左右分侧）', `${lh.lookSide}/${rh.lookSide}`);

  // 隔离：禁用瞭望/礁石伤害（把船体设大），只验证淡水计时器
  await ev('__DBG.reset(); __DBG.setDist(2000); __DBG.setRes({water:0,hull:999}); __DBG.tick(31)');
  let st = JSON.parse(await ev('JSON.stringify(__DBG.snapshot())'));
  log(st.state==='result' && st.result.includes('漂流'), 'V5 淡水归零 30s 失败', `${st.state} ${st.result}`);

  await ev('__DBG.reset(); __DBG.setDist(500); __DBG.setRes({water:100,hull:0}); __DBG.tick(0.05)');
  st = JSON.parse(await ev('JSON.stringify(__DBG.snapshot())'));
  log(st.state==='result' && st.result.includes('沉没'), 'V6 船体归零立即失败', `${st.state} ${st.result}`);

  await ev('__DBG.reset(); __DBG.setRes({cargo:5})');
  st = JSON.parse(await ev('JSON.stringify(__DBG.snapshot())'));
  log(st.waterMax===60, 'V7 满舱上限 60', `waterMax=${st.waterMax}`);

  const bpms=[];
  for (const [m,exp] of [[100,84],[500,96],[1200,108],[2000,120],[2700,132]]){
    await ev(`__DBG.reset(); __DBG.setDist(${m})`);
    const v = JSON.parse(await ev('JSON.stringify(__DBG.snapshot())')).bpm;
    bpms.push(v);
  }
  log(JSON.stringify(bpms)==='[84,96,108,120,132]', 'V8 五段 BPM', bpms.join('/'));

  // V9 判定窗：拍上 +1.2（PERFECT）、反拍 −0.5（miss）、近拍（62.5ms）仍判 PERFECT
  const judge = async phase => {
    await ev(`__DBG.pause(true); __DBG.reset(); __DBG.normalPaddle(true); __DBG.setDist(500); __DBG.setRes({water:100,hull:999,cargo:0}); __DBG.setSpeed(8); __DBG.setPhase(${phase})`);
    const a = JSON.parse(await ev('JSON.stringify(__DBG.snapshot())')).speed;
    await ev('__DBG.injectTap("C")');
    const c = JSON.parse(await ev('JSON.stringify(__DBG.snapshot())')).speed;
    return +(c-a).toFixed(2);
  };
  const dOn = await judge(0.0), dOff = await judge(0.5), dNear = await judge(0.1);
  log(dOn===1.2 && dOff===-0.5 && dNear===1.2, 'V9 划桨判定窗', `拍上=${dOn} 反拍=${dOff} 近拍=${dNear}`);
  await ev('__DBG.pause(false)');

  // V10 压舱保护：持续压舱 20s 剩余船体 > 不压舱
  const ballastRun = async hold => {
    await ev('__DBG.pause(false); __DBG.reset(); __DBG.setDist(1150); __DBG.setRes({water:100,hull:20}); __DBG.start(); __DBG.setDist(1150); __DBG.setRes({hull:20});');
    await ev(`__DBG.pinBallast(${hold})`);
    await ev('__DBG.tick(20)');
    const h = JSON.parse(await ev('JSON.stringify(__DBG.snapshot())')).hull;
    await ev('__DBG.pinBallast(false)');
    return h;
  };
  const hullNo = await ballastRun(false), hullYes = await ballastRun(true);
  log(hullYes>hullNo, 'V10 压舱用速度换安全', `不压=${hullNo} 压舱=${hullYes}`);

  // V11 张力收绳：挂钩 → 指针留在绿区 → +1 货
  await ev('__DBG.pause(true); __DBG.reset(); __DBG.setDist(500); __DBG.setRes({water:100,hull:999,cargo:0}); __DBG.clearEnt(); __DBG.spawnCrate(508,1.8,false); __DBG.hookNearest(); __DBG.reelBot(1.9)');
  const c1 = JSON.parse(await ev('JSON.stringify(__DBG.snapshot())')).cargo;
  log(c1===1, 'V11 张力收绳 +1 货', `货物 0->${c1}`);

  // V12 护盾先承伤
  await ev('__DBG.reset(); __DBG.setDist(500); __DBG.setRes({hull:5,shield:1}); __DBG.hit("撞礁")');
  let sh = JSON.parse(await ev('JSON.stringify(__DBG.snapshot())'));
  const absorbed = sh.shield===0 && sh.hull===5;
  await ev('__DBG.hit("撞礁")');
  sh = JSON.parse(await ev('JSON.stringify(__DBG.snapshot())'));
  log(absorbed && sh.hull===4, 'V12 护盾先承伤，碎后掉红心', `盾=${sh.shield} 心=${sh.hull}`);

  // V13 暂停冻结
  await ev('__DBG.reset(); __DBG.setDist(500); __DBG.setPause(true)');
  const pd0 = JSON.parse(await ev('JSON.stringify(__DBG.snapshot())')).dist;
  await ev('__DBG.tick(1)');
  const ps = JSON.parse(await ev('JSON.stringify(__DBG.snapshot())'));
  // 暂停菜单里的说明面板也要真的渲染一帧，避免只有手点时才发现色值错误
  await ev('__DBG.help(true)'); await sleep(100); await ev('__DBG.help(false)');
  await ev('__DBG.setPause(false)');
  log(ps.paused && Math.abs(ps.dist-pd0)<1e-6, 'V13 暂停冻结航程', `dist ${pd0.toFixed(2)}->${ps.dist.toFixed(2)}`);

  // V14 开局 S1 引导 + 跳过
  await ev('__DBG.reset(); __DBG.guideOn(true); __DBG.start()');
  const g0 = JSON.parse(await ev('JSON.stringify(__DBG.snapshot())')).guide;
  await ev('__DBG.guideSkip(); __DBG.tick(0.2)');
  const g1 = JSON.parse(await ev('JSON.stringify(__DBG.snapshot())')).guide;
  await ev('__DBG.guideOn(false)');
  log(!!g0 && g0.key==='steer' && !g1, 'V14 开局 S1 引导，可跳过', `guide=${g0?g0.key:'null'}`);

  // V15 压舱/瞭望按钮逐步出现
  await ev('__DBG.reset(); __DBG.setDist(500)');
  const b1 = JSON.parse(await ev('JSON.stringify(__DBG.snapshot())'));
  await ev('__DBG.setDist(1200)');
  const b2 = JSON.parse(await ev('JSON.stringify(__DBG.snapshot())'));
  await ev('__DBG.setDist(2000)');
  const b3 = JSON.parse(await ev('JSON.stringify(__DBG.snapshot())'));
  log(!b1.ballastBtn && !b1.lookBtn && b2.ballastBtn && !b2.lookBtn && b3.lookBtn,
      'V15 压舱/瞭望按钮逐步出现', `${b1.ballastBtn}/${b1.lookBtn} ${b2.ballastBtn}/${b2.lookBtn} ${b3.lookBtn}`);

  // V16 六种海山网格
  const counts = JSON.parse(await ev('JSON.stringify(__DBG.rockCounts())'));
  const rb = JSON.parse(await ev('JSON.stringify(__DBG.rockBounds(5))'));
  log(counts.length===6 && counts.every(n=>n>0) && rb.mn.every(Number.isFinite),
      'V16 六种海山网格可用', counts.join('/'));

  // V17 瞭望点亮 → 前方生成货箱
  await ev('__DBG.reset(); __DBG.setDist(2000); __DBG.clearEnt(); __DBG.spawnLight("L"); __DBG.injectTap("L")');
  const lk = JSON.parse(await ev('JSON.stringify(__DBG.snapshot())'));
  log(lk.lookHits===1 && lk.crates===1, 'V17 点亮光点生成货箱', `hits=${lk.lookHits} crates=${lk.crates}`);
  await ev('__DBG.pause(false)');

  // V18 六种海山在正式场景随机混用：障碍与远山都要能出到 5 种以上
  await ev('__DBG.reset(); __DBG.start(); __DBG.guideSkip(); __DBG.guideOn(false); __DBG.seed(424242); __DBG.setRes({hull:9999,water:9999}); __DBG.throttle(true)');
  const obSet = new Set(), dcSet = new Set();
  for (let i=0;i<34;i++){
    await ev('__DBG.tick(1.5)');
    for (const r of JSON.parse(await ev('JSON.stringify(__DBG.reefInfo())')))
      (r.decor ? dcSet : obSet).add(r.variant);
  }
  await ev('__DBG.throttle(false)');
  log(obSet.size>=5 && dcSet.size>=5, 'V18 六种海山随机分布（障碍/远山）',
      `障碍 ${[...obSet].sort().join('')} 远山 ${[...dcSet].sort().join('')}`);

  // V19 150 m 加速引导：航向之后必须再教一次油门
  await ev('__DBG.reset(); __DBG.guideOn(true); __DBG.setDist(146); __DBG.guideSkip(); __DBG.setSpeed(9); __DBG.tick(0.8)');
  const gt = JSON.parse(await ev('JSON.stringify(__DBG.snapshot())'));
  await ev('__DBG.guideOn(false); __DBG.guideSkip()');
  log(gt.guide && gt.guide.key==='throttle', 'V19 150m 弹加速引导',
      `dist=${gt.dist.toFixed(1)} guide=${gt.guide?gt.guide.key:'null'}`);

  // V20 货箱引导先于首只货箱，且货箱 300 m 后才出现
  // 必须从 0 开跑：setDist 会把 crateS 重置成"当时航程 + 470"，测不出 300m 规则
  await ev('__DBG.reset(); __DBG.guideOn(true); __DBG.start(); __DBG.guideSkip(); __DBG.setRes({hull:9999,water:9999}); __DBG.noReef(); __DBG.throttle(true)');
  let gc = null, dAtGuide = 0, cr = [];
  for (let i=0;i<40;i++){
    await ev('__DBG.tick(1)');
    const gs = JSON.parse(await ev('JSON.stringify(__DBG.snapshot())'));
    if (gs.guide && gs.guide.key==='crate'){
      gc = gs.guide; dAtGuide = gs.dist;
      cr = JSON.parse(await ev('JSON.stringify(__DBG.crateInfo())'));
      break;
    }
  }
  await ev('__DBG.guideSkip(); __DBG.throttle(false)');
  await ev('__DBG.guideOn(false)');
  log(!!gc && dAtGuide>=400 && dAtGuide<470 && cr.length>0 && cr[0].s>=470,
      'V20 货箱引导先于首箱，且 300m 后才出现',
      `guide@${dAtGuide.toFixed(0)}m s=${cr[0]?cr[0].s:'-'}`);

  // V21 船区短按 = 划桨（拇指可及）；长按仍是压舱，不误触划桨
  await ev('__DBG.reset(); __DBG.guideOn(false); __DBG.normalPaddle(true); __DBG.setDist(600); __DBG.setRes({hull:9999,water:100}); __DBG.setSpeed(6)');
  const q0 = JSON.parse(await ev('JSON.stringify(__DBG.snapshot())'));
  // 这里不能用后面的 tap() 辅助（TDZ），直接发一次真实触摸
  await b.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x:187,y:540,id:1}]});
  await b.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});
  const q1 = JSON.parse(await ev('JSON.stringify(__DBG.snapshot())'));
  await b.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x:187,y:540,id:1}]});
  await sleep(320);
  await b.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});
  const q2 = JSON.parse(await ev('JSON.stringify(__DBG.snapshot())'));
  log(q1.water < q0.water-0.05 && Math.abs(q2.water-q1.water)<1e-6,
      'V21 船区短按划桨、长按不误触（调试入口）',
      `水 ${q0.water.toFixed(2)}→${q1.water.toFixed(2)}→${q2.water.toFixed(2)}`);
  await ev('__DBG.normalPaddle(false)');

  // ---- v3.2 / v3.4 新机制 ----
  const boot = async (m=500) => await ev(`__DBG.reset(); __DBG.start(); __DBG.guideOn(false); __DBG.guideSkip(); __DBG.setDist(${m}); __DBG.setRes({hull:999,water:100});`);
  // 命中 n 个非 hold 音符：新模态是「列 + 时间」，不再有中心点输入
  const hitNotes = async n => {
    const ns = JSON.parse(await ev('JSON.stringify(__DBG.paddleNotes())'));
    for (const note of ns.filter(x=>x.type!=='hold').slice(0,n)){
      await ev(`__DBG.paddleSetTime(${note.time}); __DBG.paddleLane(${note.lane}); __DBG.paddleLaneUp(${note.lane})`);
    }
    await ev('__DBG.tick(0.05)');
  };
  // V22 划桨不再常驻：速度够时不弹；速度持续偏低才触发
  await boot(500);
  await ev('__DBG.armPaddle(); __DBG.setSpeed(12); __DBG.tick(2)');
  const idle = JSON.parse(await ev('JSON.stringify(__DBG.snapshot())'));
  await ev('__DBG.setSpeed(5); __DBG.tick(2.7)');
  const trig = JSON.parse(await ev('JSON.stringify(__DBG.snapshot())'));
  log(!idle.paddleEv && trig.state==='paddle' && !!trig.paddleEv,
      'V22 划桨非常驻：低速触发', `idle=${idle.paddleEv} trig=${trig.paddleEv?trig.paddleEv.kind:'-'} state=${trig.state}`);

  // V23 四种四轨谱面都可强制弹出
  const kinds=[];
  for (const k of ['tap','hold','slide','double']){
    await boot(500); await ev(`__DBG.setSpeed(12); __DBG.paddleEvent('${k}')`);
    const v = JSON.parse(await ev('JSON.stringify(__DBG.snapshot())'));
    kinds.push(v.paddleEv?v.paddleEv.kind:'-');
  }
  log(JSON.stringify(kinds)==='["tap","hold","slide","double"]', 'V23 四种谱面可用', kinds.join('/'));

  // V24 命中足够音符后事件收起、速度回巡航、进入冷却
  await boot(500); await ev('__DBG.setSpeed(6); __DBG.paddleEvent("tap")');
  await hitNotes(4);
  const done = JSON.parse(await ev('JSON.stringify(__DBG.snapshot())'));
  log(done.state==='playing' && !done.paddleEv && done.speed>=11.9 && done.paddleCool>0,
      'V24 划桨完成后收起并冷却', `state=${done.state} speed=${done.speed} cool=${done.paddleCool}`);

  // V25 Hold 型：长条按住到尾 + 补足剩余音符
  await boot(500); await ev('__DBG.setSpeed(6); __DBG.paddleEvent("hold")');
  const hn = JSON.parse(await ev('JSON.stringify(__DBG.paddleNotes())'));
  const hold = hn.find(n=>n.type==='hold');
  await ev(`__DBG.paddleSetTime(${hold.time}); __DBG.paddleLane(${hold.lane})`);
  await ev(`__DBG.tick(${(hold.dur+0.1).toFixed(3)})`);
  await ev(`__DBG.paddleLaneUp(${hold.lane})`);
  await hitNotes(3);
  const held = JSON.parse(await ev('JSON.stringify(__DBG.snapshot())'));
  log(held.state==='playing' && !held.paddleEv && held.speed>=11.9,
      'V25 Hold 长条完成', `state=${held.state} speed=${held.speed}`);

  // V26 海盗：首次遭遇可交货放行，资源即时扣减
  await boot(1500);
  await ev('__DBG.setRes({cargo:3}); __DBG.setGrudge(3); __DBG.pirate()');
  const pr0 = JSON.parse(await ev('JSON.stringify(__DBG.snapshot())'));
  const payIdx = pr0.pirate.opts.findIndex(o=>o.label.indexOf('交')>=0);
  await ev(`__DBG.pirateChoose(${Math.max(0,payIdx)})`);
  const pr1 = JSON.parse(await ev('JSON.stringify(__DBG.snapshot())'));
  await ev('__DBG.pirateTick(2)');
  const pr2 = JSON.parse(await ev('JSON.stringify(__DBG.snapshot())'));
  log(pr0.state==='pirate' && pr1.cargo===1 && !!pr1.pirate.result && pr2.state==='playing',
      'V26 海盗交货放行并扣货', `cargo 3→${pr1.cargo} state=${pr2.state}`);

  // V27 海盗另一类后果：拒绝上 debuff
  await boot(1500); await ev('__DBG.pirate()');
  const p0 = JSON.parse(await ev('JSON.stringify(__DBG.snapshot())'));
  const dpi = p0.pirate.opts.findIndex(o=>o.debuff);
  await ev(`__DBG.pirateChoose(${Math.max(0,dpi)}); __DBG.pirateTick(2)`);
  const deb = JSON.parse(await ev('JSON.stringify(__DBG.snapshot())'));
  log(Object.values(deb.debuffs).some(v=>v>0), 'V27 海盗拒绝上 debuff', JSON.stringify(deb.debuffs));

  // V28 debuff 到时自动清除
  await ev('__DBG.setDebuff("fog",0.1); __DBG.tick(0.2)');
  const debEnd = JSON.parse(await ev('JSON.stringify(__DBG.snapshot())'));
  log(debEnd.debuffs.fog===0, 'V28 debuff 到期清除', `fog=${debEnd.debuffs.fog}`);

  // V29 大浪预警：小浪不提示、不响应；大浪前 0.9s 亮起且按键生效
  await boot(1200); await ev('__DBG.setWave(0,1.2); __DBG.pressBallast()');
  const small = JSON.parse(await ev('JSON.stringify(__DBG.snapshot())'));
  await ev('__DBG.setWave(3,1.45); __DBG.tick(0.05)');
  const warn = JSON.parse(await ev('JSON.stringify(__DBG.snapshot())'));
  await ev('__DBG.pressBallast()');
  const pressed = JSON.parse(await ev('JSON.stringify(__DBG.snapshot())'));
  log(small.ballastT===0 && !small.bigWave && warn.bigWave && warn.waveWarn>0 && pressed.ballastT>0,
      'V29 小浪无效、大浪预警可抬艏',
      `small=${small.ballastT} warn=${warn.waveWarn.toFixed(2)} press=${pressed.ballastT.toFixed(2)}`);

  // V30 大浪漏按掉血：大浪浪峰且未抬艏 → 进水
  await boot(1200); await ev('__DBG.setRes({hull:5}); __DBG.setWave(3,1.55); __DBG.setTime(0); __DBG.tick(0.12)');
  const leak = JSON.parse(await ev('JSON.stringify(__DBG.snapshot())'));
  log(leak.hull<5, 'V30 大浪漏按进水', `hull=${leak.hull}`);

  // V31 背景乐走常规 <audio>：本地低音质 MP3，音效总线低于主输出
  await boot(100);
  const au = JSON.parse(await ev('JSON.stringify(__DBG.snapshot())')).audio;
  const sfxEffective = au.sfxGain*au.masterGain;
  log(au.bgm && au.local && au.volume>0 && sfxEffective<0.2,
      'V31 本地背景乐与音效总线', `volume=${au.volume} sfx=${sfxEffective.toFixed(3)} master=${au.masterGain}`);

  // V31b 终点灯塔：三维网格存在、站位在航线尽头、临近终点点亮
  await ev('__DBG.setDist(2890); __DBG.tick(0.05)');
  const lh0 = JSON.parse(await ev('JSON.stringify(__DBG.lighthouse())'));
  await ev('__DBG.setDist(2995); __DBG.tick(0.05)');
  const lh1 = JSON.parse(await ev('JSON.stringify(__DBG.lighthouse())'));
  log(lh0.mesh>0 && lh0.s>3000 && lh0.glow===0 && lh1.glow>0.9 && lh1.D<30,
      'V31b 终点亮灯灯塔建模', `mesh=${lh0.mesh} s=${lh0.s} glow ${lh0.glow}->${lh1.glow} D=${lh1.D}`);

  // V31c 背景乐音量随航速提升：低速 < 巡航 < 高速
  await ev('__DBG.setSpeed(8)');
  const vSlow = JSON.parse(await ev('JSON.stringify(__DBG.snapshot())')).audio.volume;
  await ev('__DBG.setSpeed(12)');
  const vCruise = JSON.parse(await ev('JSON.stringify(__DBG.snapshot())')).audio.volume;
  await ev('__DBG.setSpeed(17)');
  const vFast = JSON.parse(await ev('JSON.stringify(__DBG.snapshot())')).audio.volume;
  log(vSlow<vCruise && vCruise<vFast,
      'V31c 速度越快背景乐越响', `${vSlow} < ${vCruise} < ${vFast}`);

  // V31d 划桨四型：教学按序各一次，之后洗牌轮询，每轮四种齐全且不连着同种
  await ev('__DBG.reset(); __DBG.setDist(2000); __DBG.noPaddle(); __DBG.noReef(); __DBG.noLights(); __DBG.setRes({water:100,hull:999});');
  const teach=[];
  for (let i=0;i<4;i++){ teach.push(await ev('__DBG.paddleEvent()')); await ev('__DBG.paddleClear()'); }
  const cycKinds=[];
  for (let i=0;i<8;i++){ cycKinds.push(await ev('__DBG.paddleEvent()')); await ev('__DBG.paddleClear()'); }
  const roundOK=[0,4].every(s=>new Set(cycKinds.slice(s,s+4)).size===4);
  const noRepeat=cycKinds.every((k,i)=>i===0||k!==cycKinds[i-1]);
  log(JSON.stringify(teach)==='["tap","hold","slide","double"]' && roundOK && noRepeat,
      'V31d 划桨四型洗牌轮询', `教学=${teach.join('/')} 轮询=${cycKinds.join('/')}`);

  // ---- v3.3 调度与手感 ----
  // V32 撞礁降速并强制补桨
  await boot(600); await ev('__DBG.setSpeed(12); __DBG.hit("撞礁"); __DBG.tick(0.05)');
  const wr = JSON.parse(await ev('JSON.stringify(__DBG.snapshot())'));
  log(wr.speed<7 && wr.state==='paddle' && !!wr.paddleEv && wr.slowT>0,
      'V32 撞礁降速并强制弹划桨', `speed=${wr.speed.toFixed(2)} ev=${wr.paddleEv?wr.paddleEv.kind:'-'} slow=${wr.slowT}`);

  // V33 划桨模态期间海盗不叠弹
  await boot(1500); await ev('__DBG.paddleEvent("tap"); __DBG.pirate()');
  const noStack = JSON.parse(await ev('JSON.stringify(__DBG.snapshot())'));
  log(noStack.state==='paddle' && !noStack.pirate && !!noStack.paddleEv,
      'V33 划桨与海盗不叠弹', `state=${noStack.state} pirate=${!!noStack.pirate}`);

  // V34 海盗题库与随机化
  await boot(1500);
  const meta = JSON.parse(await ev('JSON.stringify(__DBG.snapshot())'));
  const samples = JSON.parse(await ev('JSON.stringify(__DBG.pirateSamples(12))'));
  log(meta.piratePool>=18 && new Set(samples).size>=3,
      'V34 海盗题库扩充且随机出题', `pool=${meta.piratePool} 12次样本=${new Set(samples).size}种`);

  // V35 买不起的选项置灰且不扣资源
  await boot(1500);
  await ev('__DBG.setRes({cargo:1}); __DBG.setGrudge(3); __DBG.pirate()');
  const poor = JSON.parse(await ev('JSON.stringify(__DBG.snapshot())'));
  const payOpt=poor.pirate.opts.findIndex(o=>o.label.indexOf('交')>=0);
  await ev(`__DBG.pirateChoose(${Math.max(0,payOpt)})`);
  const afterPoor = JSON.parse(await ev('JSON.stringify(__DBG.snapshot())'));
  log(!poor.pirate.opts[payOpt].on && afterPoor.cargo===1 && !afterPoor.pirate.result,
      'V35 资源不足选项置灰且不扣', `cargo=${afterPoor.cargo} on=${poor.pirate.opts[payOpt].on}`);

  // V36 Double 改两连音：0.3s 间隔且无同时双押
  await boot(500); await ev('__DBG.paddleEvent("double")');
  const dNotes = JSON.parse(await ev('JSON.stringify(__DBG.paddleNotes())'));
  const dGap = dNotes[1].time-dNotes[0].time;
  const simultaneous = dNotes.some((n,i)=>dNotes.some((m,j)=>j>i && Math.abs(n.time-m.time)<1e-6));
  log(dGap>=0.28 && dGap<=0.35 && !simultaneous, 'V36 Double 两连音无双押', `gap=${dGap.toFixed(3)}s`);

  // V37 划桨失败降速
  await boot(500); await ev('__DBG.paddleEvent("tap"); __DBG.paddleSetTime(99); __DBG.tick(0.05)');
  const failed = JSON.parse(await ev('JSON.stringify(__DBG.snapshot())'));
  log(failed.slowT>0 && failed.speed<8,
      'V37 划桨失败降速 3s', `speed=${failed.speed.toFixed(2)} slow=${failed.slowT}`);

  // V38 漏光不扣血，累积迷雾
  await boot(2000); await ev('__DBG.setRes({hull:5}); __DBG.clearEnt()');
  const miss = JSON.parse(await ev('JSON.stringify(__DBG.missLight("L"))'));
  const fogS = JSON.parse(await ev('JSON.stringify(__DBG.snapshot())'));
  log(miss.h0===miss.h1 && fogS.fogLevel>0 && fogS.fogL>0,
      'V38 漏光不扣血、左侧起雾', `hull ${miss.h0}→${miss.h1} fog=${fogS.fogLevel}`);

  // V39 点亮正确一侧可减雾
  await boot(2000); await ev('__DBG.setFog(0.6,2,0); __DBG.clearEnt(); __DBG.spawnLight("L"); __DBG.injectTap("L")');
  const clear = JSON.parse(await ev('JSON.stringify(__DBG.snapshot())'));
  log(clear.fogLevel<0.6 && clear.fogL<2,
      'V39 点亮减雾', `fog=${clear.fogLevel} L=${clear.fogL}`);

  // ---- v3.4 四轨模态 / 迷雾恢复 / 货物密度 ----
  // V40 模态冻结航程：进入 paddle 后 tick 2s，距离不变
  await boot(500); await ev('__DBG.paddleEvent("tap")');
  const f0 = JSON.parse(await ev('JSON.stringify(__DBG.snapshot())'));
  await ev('__DBG.tick(2)');
  const f1 = JSON.parse(await ev('JSON.stringify(__DBG.snapshot())'));
  log(f0.state==='paddle' && f1.state==='paddle' && Math.abs(f1.dist-f0.dist)<1e-6,
      'V40 划桨模态冻结航行', `dist ${f0.dist.toFixed(1)}→${f1.dist.toFixed(1)}`);

  // V41 HJKL 四个真实按键分别命中对应列
  await boot(500); await ev('__DBG.paddleEvent("tap")');
  const kn = JSON.parse(await ev('JSON.stringify(__DBG.paddleNotes())'));
  const KC=['KeyH','KeyJ','KeyK','KeyL'], VK=[72,74,75,76];
  for (const n of kn.slice(0,4)){
    await ev(`__DBG.paddleSetTime(${n.time})`);
    await b.send('Input.dispatchKeyEvent',{type:'keyDown',code:KC[n.lane],key:KC[n.lane].slice(3),windowsVirtualKeyCode:VK[n.lane]});
    await b.send('Input.dispatchKeyEvent',{type:'keyUp',code:KC[n.lane],key:KC[n.lane].slice(3),windowsVirtualKeyCode:VK[n.lane]});
  }
  await ev('__DBG.tick(0.05)');
  const kd = JSON.parse(await ev('JSON.stringify(__DBG.snapshot())'));
  log(kd.state==='playing' && !kd.paddleEv && kd.speed>=11.9,
      'V41 HJKL 四键完成四轨', `speed=${kd.speed.toFixed(2)}`);

  // V42 鼠标点列可完成，且划桨时点货箱不再收绳
  await boot(500); await ev('__DBG.spawnCrate(505,1.8,false); __DBG.paddleEvent("tap")');
  const mn = JSON.parse(await ev('JSON.stringify(__DBG.paddleNotes())'));
  const LX=[58,144,230,316];
  for (const n of mn.slice(0,4)){
    await ev(`__DBG.paddleSetTime(${n.time})`);
    await b.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x:LX[n.lane],y:500,id:1}]});
    await b.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});
  }
  await ev('__DBG.tick(0.05)');
  const md = JSON.parse(await ev('JSON.stringify(__DBG.snapshot())'));
  log(md.state==='playing' && !md.reel && md.speed>=11.8,
      'V42 鼠标四列命中且不误收绳', `state=${md.state} reel=${md.reel} speed=${md.speed.toFixed(2)}`);

  // V43 Hold 提前松手算 miss，并触发失败降速
  await boot(500); await ev('__DBG.paddleEvent("hold")');
  const hn2 = JSON.parse(await ev('JSON.stringify(__DBG.paddleNotes())'));
  const h2 = hn2.find(n=>n.type==='hold');
  await ev(`__DBG.paddleSetTime(${h2.time}); __DBG.paddleLane(${h2.lane}); __DBG.tick(0.3); __DBG.paddleLaneUp(${h2.lane})`);
  const early = JSON.parse(await ev('JSON.stringify(__DBG.paddleNotes())'));
  await ev('__DBG.paddleSetTime(99); __DBG.tick(0.05)');
  const earlyEnd = JSON.parse(await ev('JSON.stringify(__DBG.snapshot())'));
  log(early[0].state==='miss' && earlyEnd.state==='playing' && earlyEnd.slowT>0,
      'V43 Hold 提前松手失败', `note=${early[0].state} slow=${earlyEnd.slowT}`);

  // V44 Slide 相邻两列、Double 两连音均可完成
  const allKinds=[];
  for (const k of ['slide','double']){
    await boot(500); await ev(`__DBG.paddleEvent("${k}")`);
    await hitNotes(4);
    const v = JSON.parse(await ev('JSON.stringify(__DBG.snapshot())'));
    allKinds.push(v.state==='playing' && !v.paddleEv && v.speed>=11.9);
  }
  log(allKinds.every(Boolean), 'V44 Slide / Double 可完成', allKinds.join('/'));

  // V45 成功后有 1.2s 恢复缓冲，避免刚回航行就撞礁
  await boot(500); await ev('__DBG.paddleEvent("tap")'); await hitNotes(4);
  const rec = JSON.parse(await ev('JSON.stringify(__DBG.snapshot())'));
  log(rec.state==='playing' && rec.resumeInvuln>1 && rec.speed>=11.9,
      'V45 成功回巡航并给恢复缓冲', `invuln=${rec.resumeInvuln} speed=${rec.speed.toFixed(2)}`);

  // V46 浓雾 debuff 下瞭望仍能持续减雾，debuff 结束后自然清到 0
  await boot(2000); await ev('__DBG.noPaddle(); __DBG.setFog(0.55,0,0); __DBG.setDebuff("fog",30); __DBG.tick(0.5)');
  const fogA = JSON.parse(await ev('JSON.stringify(__DBG.snapshot())'));
  await ev('__DBG.clearEnt(); __DBG.spawnLight("L"); __DBG.injectTap("L")');
  const fogB = JSON.parse(await ev('JSON.stringify(__DBG.snapshot())'));
  await ev('__DBG.noLights(); __DBG.setDebuff("fog",0); __DBG.tick(30)');
  const fogC = JSON.parse(await ev('JSON.stringify(__DBG.snapshot())'));
  log(fogB.fogLevel < fogA.fogLevel-0.2 && fogC.fogLevel===0,
      'V46 浓雾可瞭望驱散、到期可清零', `${fogA.fogLevel}→${fogB.fogLevel}→${fogC.fogLevel}`);

  // V47 货物容量 5，同时漂浮未挂钩货箱不超过 2
  await boot(2000); await ev('__DBG.noPaddle(); __DBG.noLights(); __DBG.setRes({cargo:4}); __DBG.clearEnt(); __DBG.noReef(); __DBG.throttle(true)');
  let maxLive=0;
  for (const side of ['L','R','L']){
    await ev(`__DBG.spawnLight("${side}"); __DBG.injectTap("${side}")`);
    const v = JSON.parse(await ev('JSON.stringify(__DBG.snapshot())'));
    maxLive=Math.max(maxLive,v.liveCrates);
    await ev('__DBG.noLights(); __DBG.tick(6)');
  }
  await ev('__DBG.throttle(false)');
  const dc = JSON.parse(await ev('JSON.stringify(__DBG.snapshot())'));
  log(maxLive>=1 && maxLive<=2 && dc.lookHits===3,
      'V47 海面同时最多 2 个漂浮货箱', `maxLive=${maxLive} hits=${dc.lookHits}`);

  // V48 全程引导序列：八张引导必须按序弹出（回归 v3.4.1 段引导被 numeric 丢弃的缺陷）
  await ev('__DBG.reset(); __DBG.guideOn(true); __DBG.start(); __DBG.pirateOn(); __DBG.noPaddle(); __DBG.noReef(); __DBG.setRes({hull:9999,water:9999}); __DBG.throttle(true)');
  const seq=[];
  for (let i=0;i<120;i++){
    await ev('__DBG.tick(2)');
    const s = JSON.parse(await ev('JSON.stringify(__DBG.snapshot())'));
    if (s.guide && (!seq.length || seq[seq.length-1].k!==s.guide.key))
      seq.push({k:s.guide.key, d:Math.round(s.dist)});
    if (s.state==='port') await ev('__DBG.portLeave()');
    if (s.state==='pirate') await ev('__DBG.pirateOff()');
    if (s.state==='result' || s.dist>3050) break;
  }
  await ev('__DBG.throttle(false)');
  const seqKeys = seq.map(x=>x.k).join(',');
  const ballastD = (seq.find(x=>x.k==='ballast')||{}).d || 0;
  const pirateD = (seq.find(x=>x.k==='pirate')||{}).d || 0;
  log(seqKeys==='steer,throttle,paddle,crate,ballast,pirate,look,all' &&
      ballastD>1100 && pirateD>=1380 && pirateD<1500,
      'V48 八张引导按序触发（含离港压舱 / 海盗前 120m）',
      `${seqKeys} ballast@${ballastD} pirate@${pirateD}`);

  // ---- 玩法闭环补充 ----
  // 隔离：船体设大，避免 60s 无操作被礁石撞沉掩盖"引擎是否崩溃"的判断
  await ev('__DBG.reset(); __DBG.start(); __DBG.setRes({hull:999}); __DBG.tick(60)');
  st = JSON.parse(await ev('JSON.stringify(__DBG.snapshot())'));
  log(st.state==='playing' && st.dist>0, 'P1 60s 连续航行无崩溃', `dist=${st.dist.toFixed(0)}`);

  await ev('__DBG.reset(); __DBG.setDist(1090); __DBG.setRes({hull:999}); __DBG.tick(3)');
  st = JSON.parse(await ev('JSON.stringify(__DBG.snapshot())'));
  log(st.state==='port', 'P2 1100m 港口触发', `state=${st.state} dist=${st.dist.toFixed(0)}`);

  await ev('__DBG.reset(); __DBG.setDist(2999); __DBG.tick(1)');
  st = JSON.parse(await ev('JSON.stringify(__DBG.snapshot())'));
  log(st.state==='result' && st.result==='抵达', 'P3 3000m 到港结算', `${st.state} ${st.result}`);

  // P4 真实触摸输入：拖拽掌舵 + 结果页"再出航"按钮命中
  await b.send('Emulation.clearDeviceMetricsOverride');
  await b.send('Emulation.setDeviceMetricsOverride',{width:375,height:667,deviceScaleFactor:2,mobile:true});
  await b.eval('dispatchEvent(new Event("resize"))');
  await b.goto(url);
  await b.send('Emulation.setDeviceMetricsOverride',{width:375,height:667,deviceScaleFactor:2,mobile:true});
  await b.eval('dispatchEvent(new Event("resize"))');
  await sleep(150);
  const tap = async (x,y)=>{ await b.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x,y,id:1}]});
    await b.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]}); };
  await tap(187,372); await sleep(550);
  await tap(187,300); await sleep(100);   // 跳过 S1 引导（真实触摸）
  const x0 = JSON.parse(await ev('JSON.stringify(__DBG.snapshot())')).x;
  await b.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x:150,y:540,id:1}]});
  await b.send('Input.dispatchTouchEvent',{type:'touchMove',touchPoints:[{x:300,y:540,id:1}]});
  await b.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});
  await sleep(80);
  const x1 = JSON.parse(await ev('JSON.stringify(__DBG.snapshot())')).x;
  log(x1>x0+50, 'P4 触摸拖拽掌舵', `x ${x0.toFixed(0)}->${x1.toFixed(0)}`);
  await ev('__DBG.setDist(2999); __DBG.tick(1)');
  await tap(187,414); await sleep(100);
  const rs = JSON.parse(await ev('JSON.stringify(__DBG.snapshot())'));
  log(rs.state==='playing' && rs.dist<10, 'P4 再出航按钮命中', `${rs.state} dist=${rs.dist.toFixed(0)}`);

  // ---- §9.2 人眼截图判据 ----
  const segColors=[];
  for (const [m,name] of [[100,'S1'],[500,'S2'],[1200,'S3'],[2000,'S4'],[2700,'S5']]){
    // 确定性截图：暂停循环 + 清空随机实体，只留天色/海面/HUD，避免随机礁石污染色差
    await ev(`__DBG.pause(true); __DBG.reset(); __DBG.setDist(${m}); __DBG.clearEnt(); __DBG.mute(true)`);
    await sleep(120);
    const f = `${shotDir}/voyage-${name}.png`;
    await b.screenshot(f);
    segColors.push(f);
  }
  await ev('__DBG.pause(false)');
  log(segColors.every(f=>fs.statSync(f).size>1000), '§9.2 五段截图已生成');

  // 引导卡片：五段 + 两个段内里程碑（加速 150m / 货箱 340m）
  for (const [m,name,key] of [[0,'S1','steer'],[150,'accel','throttle'],[300,'S2','paddle'],
                              [340,'crate','crate'],[1100,'S3','ballast'],[1400,'pirate','pirate'],
                              [1900,'S4','look'],[2600,'S5','all']]){
    await ev(`__DBG.pause(true); __DBG.reset(); __DBG.setDist(${m}); __DBG.showGuide('${key}'); __DBG.tick(0.6)`);
    await sleep(120);
    await b.screenshot(`${shotDir}/voyage-guide-${name}.png`);
  }
  await ev('__DBG.guideSkip(); __DBG.pause(false)');

  // §9.2 五段天色可辨：截图顶部天光带两两 ΔE > 20
  const { execFileSync } = await import('node:child_process');
  try {
    const dEout = execFileSync('python', ['-c', `
from PIL import Image
import itertools, math, warnings
warnings.filterwarnings('ignore')
files=['docs/shots/voyage-S%d.png'%i for i in range(1,6)]
def avg(f):
 im=Image.open(f).convert('RGB').crop((0,110,750,400))
 p=list(im.getdata()); n=len(p)
 return tuple(sum(q[i] for q in p)/n for i in range(3))
def lab(c):
 r,g,b=[v/255 for v in c]
 f=lambda t:t/12.92 if t<=.04045 else ((t+.055)/1.055)**2.4
 r,g,b=f(r),f(g),f(b)
 x=(r*.4124+g*.3576+b*.1805)/.95047; y=r*.2126+g*.7152+b*.0722; z=(r*.0193+g*.1192+b*.9505)/1.08883
 q=lambda t:t**(1/3) if t>.008856 else 7.787*t+16/116
 return (116*q(y)-16,500*(q(x)-q(y)),200*(q(y)-q(z)))
L=[lab(avg(f)) for f in files]
m=min(math.dist(L[i],L[j]) for i,j in itertools.combinations(range(5),2))
print(round(m,1))
`], { encoding:'utf8' });
    const minDE = parseFloat(dEout.trim());
    log(minDE>20, '§9.2 五段天色两两 ΔE>20', `minΔE=${minDE}`);
  } catch(e){ log(false, '§9.2 五段天色两两 ΔE>20', String(e).slice(0,120)); }

  // 标题页 + 首屏手势图标（未 start，真实标题态）
  await b.goto(url);
  await b.send('Emulation.setDeviceMetricsOverride',{width:375,height:667,deviceScaleFactor:2,mobile:true});
  await b.eval('dispatchEvent(new Event("resize"))');
  // 冻结时间与随机种子：标题/手势截图必须逐字节可复现，否则每次验收都会脏工作区
  await ev('__DBG.freeze(0.8)');
  await sleep(160);
  await b.screenshot(`${shotDir}/voyage-title.png`);
  await ev('__DBG.pause(true); __DBG.reset(); __DBG.start(); __DBG.seed(11); __DBG.freeze(0); __DBG.tick(1.2)');
  await sleep(160);
  await b.screenshot(`${shotDir}/voyage-hint.png`);
  log(true, '§9.2 标题/手势截图已生成');

  // §9.2 主体占比：非平坦行包围盒 ≥ 0.65（用真实游戏态截图，含礁石/船/HUD）
  await ev('__DBG.pause(true); __DBG.reset(); __DBG.start(); __DBG.setRes({hull:999}); __DBG.seed(5); __DBG.freeze(0); __DBG.tick(3); __DBG.pause(true)');
  await sleep(120);
  await b.screenshot(`${shotDir}/voyage-gameplay.png`);
  await ev('__DBG.pause(false)');
  try {
    const ratioOut = execFileSync('python', ['-c', `
from PIL import Image
import warnings; warnings.filterwarnings('ignore')
im=Image.open('docs/shots/voyage-gameplay.png').convert('RGB')
w,h=im.size; px=im.load()
rows=[]
for y in range(0,h,4):
    colors=set()
    for x in range(0,w,8): colors.add(px[x,y])
    if len(colors)>3: rows.append(y)
span=(max(rows)-min(rows))/h if rows else 0
print(round(span,2))
`], { encoding:'utf8' });
    const ratio=parseFloat(ratioOut.trim());
    log(ratio>=0.65, '§9.2 五段主体占比 ≥0.65', `span=${ratio}`);
  } catch(e){ log(false, '§9.2 五段主体占比', String(e).slice(0,80)); }

  // ---- 归档截图：段内游玩态 / 港口 / 结算 / 五段拼图 ----
  // 全部走 seed + freeze：截图必须逐字节可复现，否则每次验收都会脏工作区。
  // 注意顺序——setDist 内部会 resetWorld() 消耗随机数，所以 seed 必须写在 setDist 之前。
  for (const [m, name, sd, sec] of [[520,'S2-play',7,2.6], [2050,'S4-lights',9,2.6], [2720,'S5-play',13,2.6]]){
    await ev(`__DBG.pause(true); __DBG.reset(); __DBG.start(); __DBG.seed(${sd}); __DBG.setDist(${m}); __DBG.setRes({hull:999,water:100}); __DBG.freeze(0); __DBG.tick(${sec}); __DBG.pause(true)`);
    await sleep(140);
    await b.screenshot(`${shotDir}/voyage-${name}.png`);
  }
  // 动效 6/8 只能靠"按住 / 点击后立刻抓帧"才看得到，单独出图留证
  await ev('__DBG.pause(true); __DBG.reset(); __DBG.start(); __DBG.seed(17); __DBG.setDist(1250); __DBG.setRes({hull:999,water:100}); __DBG.pinBallast(true); __DBG.freeze(0); __DBG.tick(1.2); __DBG.pause(true)');
  await sleep(140);
  await b.screenshot(`${shotDir}/voyage-ballast-drain.png`);
  await ev('__DBG.pinBallast(false)');
  await ev('__DBG.pause(true); __DBG.reset(); __DBG.start(); __DBG.seed(19); __DBG.setDist(2050); __DBG.setRes({hull:999,water:100}); __DBG.freeze(0); __DBG.tick(1.0); __DBG.injectTap("L"); __DBG.tick(0.12); __DBG.pause(true)');
  await sleep(140);
  await b.screenshot(`${shotDir}/voyage-look-beam.png`);
  // v3.4 四轨模态截图：Tap / Hold / Slide / Double
  for (const [kind,time] of [['tap',0.8],['hold',0.9],['slide',0.8],['double',0.8]]){
    await ev(`__DBG.pause(true); __DBG.reset(); __DBG.start(); __DBG.seed(23); __DBG.setDist(520); __DBG.setRes({hull:999,water:100}); __DBG.setSpeed(6); __DBG.paddleEvent("${kind}"); __DBG.tick(${time}); __DBG.freeze(${time}); __DBG.pause(true)`);
    await sleep(140);
    await b.screenshot(`${shotDir}/voyage-paddle-${kind}.png`);
  }
  // 兼容旧文档引用：paddle-event 保留为 Tap 四轨画面
  await b.screenshot(`${shotDir}/voyage-paddle-event.png`);
  await ev('__DBG.pause(true); __DBG.reset(); __DBG.start(); __DBG.seed(29); __DBG.setDist(1250); __DBG.setRes({hull:999,water:100}); __DBG.setWave(3,1.42); __DBG.tick(0.05); __DBG.freeze(0.05); __DBG.pause(true)');
  await sleep(140);
  await b.screenshot(`${shotDir}/voyage-big-wave-warn.png`);
  await ev('__DBG.pause(true); __DBG.reset(); __DBG.start(); __DBG.seed(31); __DBG.setDist(1500); __DBG.setRes({cargo:3,water:80,shield:1,hull:5}); __DBG.pirate(); __DBG.freeze(0.4); __DBG.pause(true)');
  await sleep(140);
  await b.screenshot(`${shotDir}/voyage-pirate.png`);
  await ev('__DBG.pause(true); __DBG.reset(); __DBG.start(); __DBG.seed(37); __DBG.setDist(2050); __DBG.setRes({hull:999,water:100}); __DBG.setFog(0.85,3,1); __DBG.freeze(0.4); __DBG.pause(true)');
  await sleep(140);
  await b.screenshot(`${shotDir}/voyage-fog.png`);
  // 港口三选一 / 到港结算：靠真实状态迁移触发，不直接改 G.state
  // 必须先 start() 再 seed()：setDist 在 title 态会调 startRun()，那会用 Date.now() 重播种，
  // 导致随机世界每轮不同（截图不可复现）。start() 之后 state 已是 playing，setDist 不再重播种。
  await ev('__DBG.pause(true); __DBG.reset(); __DBG.start(); __DBG.seed(11); __DBG.setDist(1090); __DBG.setRes({hull:3,water:50,cargo:4,shield:1}); __DBG.freeze(0); __DBG.tick(3); __DBG.pause(true)');
  await sleep(140);
  await b.screenshot(`${shotDir}/voyage-port.png`);
  await ev('__DBG.pause(true); __DBG.reset(); __DBG.start(); __DBG.seed(3); __DBG.setDist(2999); __DBG.setRes({hull:999,water:60,cargo:4}); __DBG.freeze(0); __DBG.tick(1); __DBG.pause(true)');
  await sleep(140);
  await b.screenshot(`${shotDir}/voyage-result.png`);
  // 六种海山同屏对比（?gallery=1），用于选型
  await b.goto(url+'?gallery=1');
  await sleep(500);
  await b.screenshot(`${shotDir}/voyage-rocks-gallery.png`);
  await b.goto(url);
  await sleep(300);
  // 五段拼图：从刚生成的 S1–S5 直接合成，保证与正文引用的是同一批画面
  try {
    execFileSync('python', ['-c', `
from PIL import Image, ImageDraw
import warnings; warnings.filterwarnings('ignore')
files=['docs/shots/voyage-S%d.png'%i for i in range(1,6)]
ims=[Image.open(f).convert('RGB') for f in files]
w=232; h=int(ims[0].height*w/ims[0].width); pad=8
sheet=Image.new('RGB',(len(ims)*w+(len(ims)+1)*pad, h+2*pad), '#0b0d12')
d=ImageDraw.Draw(sheet)
for i,im in enumerate(ims):
    x=pad+i*(w+pad)
    sheet.paste(im.resize((w,h)), (x, pad))
    d.text((x+6, h-4), 'S%d'%(i+1), fill='#d8d9de')
sheet.save('docs/shots/voyage-contact.png')
`]);
    const nm = ['S2-play','S4-lights','S5-play','ballast-drain','look-beam','paddle-event','paddle-tap','paddle-hold','paddle-slide','paddle-double','big-wave-warn','pirate','fog','port','result','contact','guide-S1','guide-accel','guide-S2','guide-crate','guide-S3','guide-pirate','guide-S4','guide-S5','rocks-gallery'];
    log(nm.every(n=>fs.statSync(`${shotDir}/voyage-${n}.png`).size>1000), '§9.2 归档截图已生成', nm.length+' 张 + 拼图');
  } catch(e){ log(false, '§9.2 归档截图已生成', String(e).slice(0,120)); }

  // ---- §9.3 性能：单帧 P95 ----
  await ev('__DBG.reset(); __DBG.setDist(2700); __DBG.mute(true)');
  const perf = await ev(`(()=>{const t=[];for(let i=0;i<120;i++){const a=performance.now();__DBG.tick(1/60);t.push(performance.now()-a);}t.sort((x,y)=>x-y);return JSON.stringify({p50:t[60],p95:t[114],max:t[119]});})()`);
  const p95=JSON.parse(perf).p95;
  log(p95<8, '§9.3 单帧 P95 < 8ms', `p95=${p95.toFixed(2)}ms`);

  // 粒子上限
  await ev('__DBG.reset(); __DBG.setDist(2700); __DBG.tick(30)');
  st = JSON.parse(await ev('JSON.stringify(__DBG.snapshot())'));
  log(st.parts<=200 && st.reefs<=24 && st.lights<=12, '§4.2 对象池上限', `parts=${st.parts} reefs=${st.reefs} lights=${st.lights}`);

  // ---- V70 固定种子：?seed=N 只替换随机源，世界序列可复现（ACCEPTANCE §9.4） ----
  const seedUrl = url + '?seed=11';
  const seedWorld = async () => {
    await b.goto(seedUrl); await sleep(400);
    const seeded = JSON.parse(await ev(`JSON.stringify((()=>{
      __DBG.reset(); __DBG.start(); __DBG.setDist(900); __DBG.setRes({hull:999,water:100});
      __DBG.tick(2.5);
      const s=__DBG.snapshot();
      return {urlSeed:s.urlSeed, reefs:__DBG.reefInfo()};
    })())`));
    const crated = JSON.parse(await ev(`JSON.stringify((()=>{
      __DBG.reset(); __DBG.start(); __DBG.setDist(200);
      __DBG.noReef(); __DBG.noLights(); __DBG.noPaddle();
      __DBG.setRes({hull:999,water:100});
      for (let i=0;i<25;i++){ __DBG.setSpeed(18); __DBG.tick(1); }
      return {dist:+__DBG.snapshot().dist.toFixed(1), crates:__DBG.crateInfo()};
    })())`));
    return { seeded, crated };
  };
  const w1 = await seedWorld(), w2 = await seedWorld();
  log(w1.seeded.urlSeed===11 && w2.seeded.urlSeed===11,
    'V70 ?seed=11 入口生效', `urlSeed=${w1.seeded.urlSeed}`);
  log(w1.seeded.reefs.length>0 && JSON.stringify(w1.seeded.reefs)===JSON.stringify(w2.seeded.reefs),
    'V70b 同种子礁石序列一致', `${w1.seeded.reefs.length} 座 / ${w2.seeded.reefs.length} 座`);
  log(w1.crated.crates.length>0 && JSON.stringify(w1.crated.crates)===JSON.stringify(w2.crated.crates),
    'V70c 同种子货箱序列一致', `${w1.crated.dist}m 首箱 s=${w1.crated.crates.map(c=>c.s).join(',')}`);

  // ---- 回退路径：WebGL2 不可用时必须"能玩"，而不只是"能显示" ----
  // 在文档创建前劫持 getContext，让 webgl/webgl2 一律返回 null，逼出 render2D 分支。
  await b.send('Page.addScriptToEvaluateOnNewDocument', { source: `
    (()=>{ const o = HTMLCanvasElement.prototype.getContext;
      HTMLCanvasElement.prototype.getContext = function(t, ...a){
        if (String(t).toLowerCase().indexOf('webgl') === 0) return null;
        return o.call(this, t, ...a); }; })();` });
  const errBefore = errors.length;
  await b.goto(url);
  await sleep(600);
  await b.eval('dispatchEvent(new Event("resize"))');
  await sleep(200);
  log(await b.eval('!!(window.__DBG && __DBG.ready)') && errors.length===errBefore,
      'F1 WebGL2 缺失时不报错', `新增错误 ${errors.length-errBefore}`);
  await ev('__DBG.pause(true); __DBG.reset(); __DBG.start(); __DBG.seed(21); __DBG.setDist(520); __DBG.setRes({hull:999,water:100}); __DBG.freeze(0); __DBG.tick(4); __DBG.pause(true)');
  await sleep(180);
  const fb = JSON.parse(await ev('JSON.stringify(__DBG.snapshot())'));
  log(fb.state==='playing' && fb.dist>0, 'F2 回退路径可玩', `${fb.state} dist=${fb.dist.toFixed(0)}`);
  await b.screenshot(`${shotDir}/voyage-fallback2d.png`);

  log(errors.length===0, 'A1 全程无 JS 错误', errors.slice(0,3).join(' | '));

  await b.send('Emulation.clearDeviceMetricsOverride');
} finally {
  await b.close();
}
console.log(`\n${pass} PASS / ${fail} FAIL`);
process.exit(fail?1:0);
