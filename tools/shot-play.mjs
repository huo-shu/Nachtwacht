// 用法: node tools/shot-play.mjs <html> <out.png> <w> <h> <waitMs> <startExpr>
import { launchBrowser } from './cdp.mjs';
import path from 'node:path';
const [file, out, w, h, wait, expr] = process.argv.slice(2);
const b = await launchBrowser();
const sleep = ms => new Promise(r => setTimeout(r, ms));
await b.send('Emulation.setDeviceMetricsOverride', { width:+w, height:+h, deviceScaleFactor:1, mobile:true });
await b.goto('file:///' + path.join(process.cwd(), file).replace(/\\/g,'/'));
await sleep(300);
if (expr) { try { await b.eval(expr); } catch(e) { console.log('注入失败:', e.message); } }
await sleep(+wait || 1500);
await b.screenshot(out);
await b.close();
console.log('saved', out);
