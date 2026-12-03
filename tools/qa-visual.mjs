#!/usr/bin/env node
// v0.2 视觉验收
// V1 缩略图辨识 —— 落盘 docs/shots/v02-thumbs/，需人工判断
// V2 皮肤指纹   —— 任意两作不得"底色与强调色同时接近"
// V3 竖屏占比   —— 非平坦行包围盒占屏高，度量"是否被挤成横带、上下留大片空白"
// V4 动效存在   —— 见 qa-motion.mjs
//
// 关于 V2：原判据是"非背景像素均值两两 ΔE>20"。该均值会把每作的强调色洗掉
// （G2 的琥珀标注 + 青蓝网格、G5 的品红标题 + 青色轨道，均值都塌成深蓝），
// 于是把两套明显不同的皮判成雷同。改为分离度量：底色 ΔE 与彩色像素均值 ΔE
// 必须至少有一项拉开，否则才算共用同一套皮。
const SHOTS = process.env.SHOTS === '1';   // 默认不落盘，见 qa.mjs 说明
import { launchBrowser, collectErrors } from './cdp.mjs';
import { gamePath } from './paths.mjs';
import path from 'node:path';
import fs from 'node:fs';

const GAMES = ['g1-line.html','g2-one-cell.html','g3-which-side.html',
               'g4-one-stroke.html','g5-step-on-beat.html','g6-favor.html'];
const MIN_FILL = 0.70;      // 非平坦行包围盒下限
const SAME_BG = 12;         // 底色 ΔE 低于此视为同底色
const SAME_ACCENT = 12;     // 强调色 ΔE 低于此视为同强调色

const root = process.cwd();
let fail = 0;
const log = (ok, name, detail = '') => {
  console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${detail ? '  ' + detail : ''}`);
  if (!ok) fail++;
};
const sleep = ms => new Promise(r => setTimeout(r, ms));

function rgb2lab([r, g, b]) {
  const f = v => { v /= 255; return v > .04045 ? Math.pow((v + .055) / 1.055, 2.4) : v / 12.92; };
  const [R, G, B] = [f(r), f(g), f(b)];
  let x = (R * .4124 + G * .3576 + B * .1805) / .95047;
  let y = (R * .2126 + G * .7152 + B * .0722);
  let z = (R * .0193 + G * .1192 + B * .9505) / 1.08883;
  const t = v => v > .008856 ? Math.pow(v, 1 / 3) : 7.787 * v + 16 / 116;
  [x, y, z] = [t(x), t(y), t(z)];
  return [116 * y - 16, 500 * (x - y), 200 * (y - z)];
}
const deltaE = (a, b) => Math.hypot(...rgb2lab(a).map((v, i) => v - rgb2lab(b)[i]));

// 取画布：底色（众数）、彩色像素均值（强调色）、非平坦行包围盒占比
const SAMPLE = `(() => {
  const cv = document.querySelector('canvas');
  const g = cv.getContext('2d');
  const w = cv.width, h = cv.height;
  const d = g.getImageData(0, 0, w, h).data;

  // 底色 = 量化后的众数
  const bins = new Map();
  const step = Math.max(1, Math.floor((w*h)/12000));
  for (let i = 0; i < w*h; i += step) {
    const p = i*4;
    const key = (d[p]>>4)+','+(d[p+1]>>4)+','+(d[p+2]>>4);
    bins.set(key, (bins.get(key)||0)+1);
  }
  let bgKey = '', bgN = 0;
  for (const [k,n] of bins) if (n > bgN) { bgN = n; bgKey = k; }
  const bg = bgKey.split(',').map(x => (parseInt(x,10)<<4)+8);

  // 强调色 = 去灰后（色度足够）像素的均值
  let ar=0, ag=0, ab=0, an=0;
  for (let i = 0; i < w*h; i += 7) {
    const p = i*4, R=d[p], G=d[p+1], B=d[p+2];
    const mx=Math.max(R,G,B), mn=Math.min(R,G,B);
    if (mx-mn >= 28 && mx >= 70){ ar+=R; ag+=G; ab+=B; an++; }
  }
  const accent = an ? [Math.round(ar/an),Math.round(ag/an),Math.round(ab/an)] : bg;

  // 非平坦行：该行采样点里出现 >1 种量化颜色即视为"有内容"，
  // 纯色带（信箱边/死黑）只有 1 种，会被排除，从而得到真实内容包围盒。
  const rows = 48;
  let top = -1, bot = -1;
  for (let ry = 0; ry < rows; ry++) {
    const y0 = Math.floor(ry*h/rows), y1 = Math.floor((ry+1)*h/rows);
    const set = new Set();
    for (let y = y0; y < y1; y += 3) for (let x = 0; x < w; x += 6) {
      const p = (y*w+x)*4;
      set.add((d[p]>>4)+','+(d[p+1]>>4)+','+(d[p+2]>>4));
    }
    if (set.size > 1) { if (top < 0) top = ry; bot = ry; }
  }
  return { bg, accent, fill: top < 0 ? 0 : (bot-top+1)/rows, w, h };
})()`;

const b = await launchBrowser();
const samples = {};
try {
  fs.mkdirSync(path.join(root, 'docs/shots/v02-thumbs'), { recursive: true });
  for (const file of GAMES) {
    const p = gamePath(root, file);
    if (!fs.existsSync(p)) { log(false, `V2 ${file} 存在性`); continue; }
    const errs = collectErrors(b);
    await b.send('Emulation.setDeviceMetricsOverride', { width: 375, height: 667, deviceScaleFactor: 1, mobile: true });
    await b.eval('dispatchEvent(new Event("resize"))');
    await b.goto('file:///' + p.replace(/\\/g, '/'));
    await sleep(260);
    await b.eval('dispatchEvent(new Event("resize"))');
    await sleep(120);
    const s = await b.eval(SAMPLE);
    samples[file] = s;
    log(errs.length === 0, `V2 ${file} 无错误`, errs.slice(0, 2).join(' | '));
    log(s.fill >= MIN_FILL, `V3 ${file} 竖屏无空白带`,
      `内容占比 ${(s.fill*100).toFixed(0)}% (下限 ${(MIN_FILL*100).toFixed(0)}%)`);
    if (SHOTS) await b.screenshot(`docs/shots/v02-${file.replace('.html','')}.png`);

    // V1 缩略图：200px 宽，模拟打乱后的辨识材料
    await b.send('Emulation.setDeviceMetricsOverride', { width: 200, height: 356, deviceScaleFactor: 1, mobile: true });
    await b.eval('dispatchEvent(new Event("resize"))');
    await sleep(90);
    if (SHOTS) await b.screenshot(`docs/shots/v02-thumbs/${file.replace('.html','')}.png`);
  }

  const names = Object.keys(samples);
  console.log('\n--- 皮肤指纹（底色 / 强调色） ---');
  for (const n of names) {
    const s = samples[n];
    console.log(`${n.padEnd(22)} bg=${s.bg.join(',')}  accent=${s.accent.join(',')}`);
  }
  let worst = { d: 999, pair: '' };
  for (let i = 0; i < names.length; i++) for (let j = i + 1; j < names.length; j++) {
    const a = samples[names[i]], c = samples[names[j]];
    const db = deltaE(a.bg, c.bg), da = deltaE(a.accent, c.accent);
    // 只有"底色和强调色都接近"才判定为同一套皮；任一维度拉开即视为不同皮
    const score = Math.max(db, da);
    if (score < worst.d) worst = { d: score, pair: `${names[i]} vs ${names[j]} (bgΔE=${db.toFixed(0)} accentΔE=${da.toFixed(0)})` };
  }
  log(worst.d > SAME_ACCENT, 'V2 六作皮肤互不雷同', `最弱一对 ${worst.d.toFixed(0)} — ${worst.pair}`);
} finally { await b.close(); }
console.log(fail ? `\n${fail} 项未通过` : '\n视觉验收通过（V1 缩略图辨识需人工确认）');
process.exit(fail ? 1 : 0);
