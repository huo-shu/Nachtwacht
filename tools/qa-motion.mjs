#!/usr/bin/env node
// V4 动效存在性：注入输入后连续取 3 帧 canvas 像素哈希，断言至少两帧不同
import { launchBrowser, collectErrors } from './cdp.mjs';
import path from 'node:path';

const GAMES = ['g1-line.html','g2-one-cell.html','g3-which-side.html',
               'g4-one-stroke.html','g5-step-on-beat.html','g6-favor.html'];
const root = process.cwd();
const b = await launchBrowser();
const sleep = ms => new Promise(r => setTimeout(r, ms));
let fail = 0;
const log = (ok, name, detail='') => { console.log(`${ok?'PASS':'FAIL'} ${name}${detail?'  '+detail:''}`); if(!ok) fail++; };

// 对 canvas 采样 12x12 网格，返回简单哈希串
const HASH = `(() => {
  const cv=document.querySelector('canvas'), g=cv.getContext('2d');
  const out=[];
  for(let ry=0;ry<12;ry++) for(let rx=0;rx<12;rx++){
    const x=Math.floor((rx+.5)*cv.width/12), y=Math.floor((ry+.5)*cv.height/12);
    const d=g.getImageData(x,y,1,1).data;
    out.push(((d[0]>>4)<<8)|((d[1]>>4)<<4)|(d[2]>>4));
  }
  return out.join('');
})()`;

const INPUT = {
  'g1-line.html': `__DBG.setHolding(true)`,
  'g2-one-cell.html': `__DBG.teleport(__DBG.snapshot().player?.x || 120, __DBG.snapshot().player?.y || 400)`,
  'g3-which-side.html': `__DBG.forceSwitch()`,
  'g4-one-stroke.html': `__DBG.injectStroke([{x:80,y:200,t:1000},{x:120,y:240,t:1030},{x:200,y:180,t:1080}])`,
  'g5-step-on-beat.html': `__DBG.start()`,
  'g6-favor.html': `__DBG.startRound && __DBG.startRound()`
};

try {
  for (const name of GAMES) {
    const p = path.join(root, name);
    await b.goto('file:///' + p.replace(/\\/g,'/'));
    await sleep(200);
    const h0 = await b.eval(HASH);
    await b.eval(INPUT[name]);
    await sleep(50);
    const h1 = await b.eval(HASH);
    await sleep(90);
    const h2 = await b.eval(HASH);
    const distinct = new Set([h0,h1,h2]).size;
    log(distinct >= 2, `V4 ${name} 有动效帧差`, `distinct=${distinct}/3`);
  }
} finally { await b.close(); }
console.log(fail ? `\n${fail} 项未通过` : '\n动效验收全部通过');
process.exit(fail ? 1 : 0);
