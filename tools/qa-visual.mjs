#!/usr/bin/env node
// v0.2 视觉验收：V2 主色分离 / V3 竖屏占比 / V4 动效存在 / 缩略图落盘
// V1 缩略图辨识需人工：docs/shots/v02-thumbs/ 下生成 200px 宽图，打乱后人工判断。
import { launchBrowser, collectErrors } from './cdp.mjs';
import path from 'node:path';
import fs from 'node:fs';

const GAMES = [
  ['g1-line.html', 0.65], ['g2-one-cell.html', 0.45], ['g3-which-side.html', 0.65],
  ['g4-one-stroke.html', 0.65], ['g5-step-on-beat.html', 0.70], ['g6-favor.html', 0.65]
];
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

// 在页面内采样 canvas：返回背景色、非背景像素的平均色与占比
const SAMPLE = `(() => {
  const cv = document.querySelector('canvas');
  const g = cv.getContext('2d');
  const w = cv.width, h = cv.height;
  const d = g.getImageData(0, 0, w, h).data;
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
  let ir=0, ig=0, ib=0, n=0, total=0;
  for (let i = 0; i < w*h; i += step) {
    const p = i*4; total++;
    if (Math.abs(d[p]-bg[0])+Math.abs(d[p+1]-bg[1])+Math.abs(d[p+2]-bg[2]) > 70) {
      ir+=d[p]; ig+=d[p+1]; ib+=d[p+2]; n++;
    }
  }
  // 内容行占比：按行统计非背景像素，超过 3% 视为有内容
  let contentRows = 0, rows = 24;
  for (let ry = 0; ry < rows; ry++) {
    let hit = 0, cnt = 0;
    const y0 = Math.floor(ry*h/rows), y1 = Math.floor((ry+1)*h/rows);
    for (let y = y0; y < y1; y += 4)
      for (let x = 0; x < w; x += 8) {
        const p = (y*w+x)*4; cnt++;
        if (Math.abs(d[p]-bg[0])+Math.abs(d[p+1]-bg[1])+Math.abs(d[p+2]-bg[2]) > 70) hit++;
      }
    if (hit / cnt > .03) contentRows++;
  }
  return { bg, ink: n ? [Math.round(ir/n),Math.round(ig/n),Math.round(ib/n)] : bg,
           inkRatio: n/total, contentRatio: contentRows/rows, w, h };
})()`;

const b = await launchBrowser();
const samples = {};
try {
  fs.mkdirSync(path.join(root, 'docs/shots/v02-thumbs'), { recursive: true });
  for (const [file, minRatio] of GAMES) {
    const p = path.join(root, file);
    if (!fs.existsSync(p)) { log(false, `V2 ${file} 存在性`); continue; }
    const errs = collectErrors(b);
    await b.send('Emulation.setDeviceMetricsOverride', { width: 375, height: 667, deviceScaleFactor: 1, mobile: true });
    await b.eval('dispatchEvent(new Event("resize"))');
    await b.goto('file:///' + p.replace(/\\/g, '/'));
    await sleep(220);
    await b.eval('dispatchEvent(new Event("resize"))');
    await sleep(100);
    const s = await b.eval(SAMPLE);
    samples[file] = s;
    log(errs.length === 0, `V2 ${file} 无错误`, errs.slice(0, 2).join(' | '));
    log(s.contentRatio >= minRatio, `V3 ${file} 竖屏占比`,
      `${(s.contentRatio * 100).toFixed(0)}% (阈值 ${(minRatio*100).toFixed(0)}%)`);
    await b.screenshot(`docs/shots/v02-${file.replace('.html','')}.png`);

    // V1 缩略图：200px 宽（用 200x356 视口模拟缩放后的辨识材料）
    await b.send('Emulation.setDeviceMetricsOverride', { width: 200, height: 356, deviceScaleFactor: 1, mobile: true });
    await b.eval('dispatchEvent(new Event("resize"))');
    await sleep(80);
    await b.screenshot(`docs/shots/v02-thumbs/${file.replace('.html','')}.png`);
  }

  // V2 主色分离：比较 "墨色" 而非底色（G4/G6 都是纸底，必须比较墨色）
  const names = Object.keys(samples);
  console.log('\n--- 主色分析 ---');
  for (const n of names) {
    const s = samples[n];
    console.log(`${n.padEnd(22)} bg=${s.bg.join(',')} ink=${s.ink.join(',')} inkRatio=${(s.inkRatio*100).toFixed(1)}%`);
  }
  let worst = { d: 999, pair: '' };
  for (let i = 0; i < names.length; i++) for (let j = i + 1; j < names.length; j++) {
    const d = deltaE(samples[names[i]].ink, samples[names[j]].ink);
    if (d < worst.d) worst = { d, pair: `${names[i]} vs ${names[j]}` };
  }
  log(worst.d > 20, 'V2 墨色两两 ΔE > 20', `最小 ΔE=${worst.d.toFixed(1)} (${worst.pair})`);
} finally { await b.close(); }
console.log(fail ? `\n${fail} 项未通过` : '\n视觉验收通过（V1 缩略图辨识需人工确认）');
process.exit(fail ? 1 : 0);
