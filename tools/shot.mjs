#!/usr/bin/env node
// 截图助手（人工用，不参与 qa-all 断言）
// 用法: node tools/shot.mjs <html文件> <输出png> [宽] [高] [等待ms] [注入表达式]
//   例：node tools/shot.mjs voyage.html /tmp/a.png 375 667
//   例：node tools/shot.mjs voyage.html /tmp/b.png 375 667 800 "__DBG.pause(true);__DBG.setDist(2700);__DBG.tick(2)"
// 需要"可复现"的证据截图不要用本脚本，走 qa-voyage.mjs（那里有 seed + freeze）。
import { launchBrowser, collectErrors } from './cdp.mjs';
import path from 'node:path';

const [file, out, w = '1280', h = '800', wait = '320', expr = ''] = process.argv.slice(2);
if (!file || !out) { console.error('用法: node tools/shot.mjs <html> <out.png> [w] [h] [waitMs] [expr]'); process.exit(1); }

const sleep = ms => new Promise(r => setTimeout(r, ms));
const b = await launchBrowser();
const errors = collectErrors(b);
try {
  await b.send('Emulation.setDeviceMetricsOverride', {
    width: +w, height: +h, deviceScaleFactor: 2, mobile: +w < 500
  });
  await b.goto('file:///' + path.resolve(file).replace(/\\/g, '/'));
  await b.eval('dispatchEvent(new Event("resize"))');
  await sleep(200);
  if (expr) { try { await b.eval(expr); } catch (e) { console.log('注入失败:', e.message); } }
  await sleep(+wait || 320);
  await b.eval('dispatchEvent(new Event("resize"))');
  await sleep(120);
  await b.screenshot(out);
  console.log(`saved ${out} (${w}x${h}) errors=${errors.length}`);
  if (errors.length) console.log(errors.slice(0, 3).join('\n'));
} finally { await b.close(); }
