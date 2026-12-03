#!/usr/bin/env node
// V4 动效存在性：注入输入后连续取帧，做全画布稀疏像素差分。
// 原先用 12x12 网格哈希，粒度过粗：G4 的墨迹晕开、G5 的窄轨音符都落在网格间隙里，
// 会把"在动"误判成"静止"。改为统计变化像素占比，阈值 0.02%。
import { launchBrowser } from './cdp.mjs';
import { gamePath } from './paths.mjs';
import path from 'node:path';

const GAMES = ['g1-line.html','g2-one-cell.html','g3-which-side.html',
               'g4-one-stroke.html','g5-step-on-beat.html','g6-favor.html'];
const root = process.cwd();
const b = await launchBrowser();
const sleep = ms => new Promise(r => setTimeout(r, ms));
let fail = 0;
const log = (ok, name, detail='') => { console.log(`${ok?'PASS':'FAIL'} ${name}${detail?'  '+detail:''}`); if(!ok) fail++; };

// 每 4 个像素取一个，保留 RGB 高 4 位；与上一帧比对，返回变化像素占比
const FRAME = `(function(prev){
  const cv=document.querySelector('canvas'), g=cv.getContext('2d');
  const d=g.getImageData(0,0,cv.width,cv.height).data;
  const cur=[];
  for(let i=0;i<d.length;i+=16) cur.push(d[i]>>4, d[i+1]>>4, d[i+2]>>4);
  let ch=0;
  if(prev && prev.length===cur.length) for(let i=0;i<cur.length;i++) if(cur[i]!==prev[i]) ch++;
  window.__PREV=cur;
  return prev && prev.length===cur.length ? ch/cur.length : -1;
})`;

const INPUT = {
  'g1-line.html': `__DBG.setHolding(true)`,
  'g2-one-cell.html': `__DBG.setInput({right:true})`,
  'g3-which-side.html': `__DBG.forceSwitch()`,
  'g4-one-stroke.html': `__DBG.injectStroke([{x:80,y:200,t:1000},{x:120,y:240,t:1030},{x:200,y:180,t:1080}])`,
  'g5-step-on-beat.html': `__DBG.start()`,
  'g6-favor.html': `__DBG.startRound && __DBG.startRound()`
};

try {
  for (const name of GAMES) {
    const p = gamePath(root, name);
    await b.goto('file:///' + p.replace(/\\/g,'/'));
    await sleep(220);
    await b.eval('window.__PREV=null');
    await b.eval(FRAME + '(null)');
    await b.eval(INPUT[name]);
    // G5 有 0.25s 时钟看门狗，需要多留时间
    await sleep(400);
    let maxPct = 0;
    for (let i = 0; i < 5; i++) {
      const pct = await b.eval(FRAME + '(window.__PREV)');
      if (pct > maxPct) maxPct = pct;
      await sleep(90);
    }
    log(maxPct > 0.0002, `V4 ${name} 有动效帧差`, `最大变化 ${(maxPct*100).toFixed(2)}%`);
  }
} finally { await b.close(); }
console.log(fail ? `\n${fail} 项未通过` : '\n动效验收全部通过');
process.exit(fail ? 1 : 0);
