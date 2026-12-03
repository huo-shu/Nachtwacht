#!/usr/bin/env node
// 截图助手：node tools/shot.mjs <html文件> <输出png> [宽] [高]
import { launchBrowser, collectErrors } from './cdp.mjs';
import path from 'node:path';

const [file, out, w = '1280', h = '800'] = process.argv.slice(2);
if (!file || !out) { console.error('用法: node tools/shot.mjs <html> <out.png> [w] [h]'); process.exit(1); }

const b = await launchBrowser();
const errors = collectErrors(b);
try {
  await b.send('Emulation.setDeviceMetricsOverride', {
    width: +w, height: +h, deviceScaleFactor: 2, mobile: +w < 500
  });
  await b.eval('dispatchEvent(new Event("resize"))');
  await b.goto('file:///' + path.resolve(file).replace(/\\/g, '/'));
  await new Promise(r => setTimeout(r, 320));
  await b.eval('dispatchEvent(new Event("resize"))');
  await new Promise(r => setTimeout(r, 120));
  await b.screenshot(out);
  console.log(`saved ${out} (${w}x${h}) errors=${errors.length}`);
  if (errors.length) console.log(errors.slice(0, 3).join('\n'));
} finally { await b.close(); }
