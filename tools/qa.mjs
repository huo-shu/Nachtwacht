#!/usr/bin/env node
// 自动化验收：A1 无错误 / A2 零外链 / A3 3秒可交互 / A4 触摸不滚动 / A7 双视口截图
// 用法: node tools/qa.mjs [g1-line.html ...]
import { launchBrowser, collectErrors } from './cdp.mjs';
import { gamePath, shotName } from './paths.mjs';

// 截图落盘是显式动作：默认不写，避免每次验收都脏工作区。
// 归档证据时用 `SHOTS=1 sh tools/qa-all.sh`。
const SHOTS = process.env.SHOTS === '1';
import path from 'node:path';
import fs from 'node:fs';

const ALL = ['g1-line.html','g2-one-cell.html','g3-which-side.html',
             'g4-one-stroke.html','g5-step-on-beat.html','g6-favor.html','index.html'];
const targets = process.argv.slice(2).length ? process.argv.slice(2) : ALL;
const root = process.cwd();
let fail = 0;

function log(ok, name, detail = '') {
  console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${detail ? '  ' + detail : ''}`);
  if (!ok) fail++;
}

const b = await launchBrowser();
try {
  // A2 静态外链检查
  for (const t of targets) {
    const p = gamePath(root, t);
    if (!fs.existsSync(p)) { log(false, `A2 ${t}`, '文件不存在'); continue; }
    const src = fs.readFileSync(p, 'utf8').replace(/<!--[\s\S]*?-->/g, '');
    const ext = [...src.matchAll(/(?:src|href)\s*=\s*["'](?:https?:)?\/\/[^"']+/gi)];
    log(ext.length === 0, `A2 ${t}`, ext.length ? ext.map(m => m[0]).join(', ') : '');
  }

  for (const t of targets) {
    const errors = collectErrors(b);
    const url = 'file:///' + gamePath(root, t).replace(/\\/g, '/');
    await b.goto(url);

    // A1
    await new Promise(r => setTimeout(r, 250));
    log(errors.length === 0, `A1 ${t}`, errors.slice(0, 2).join(' | '));

    // A3
    const t0 = Date.now();
    let ready = false;
    for (let i = 0; i < 60; i++) {
      ready = !!(await b.eval('!!(window.__DBG && window.__DBG.ready)'));
      if (ready || t === 'index.html') break;
      await new Promise(r => setTimeout(r, 50));
    }
    log(ready || t === 'index.html', `A3 ${t}`, `${Date.now() - t0}ms`);

    // A4 触摸不滚动
    if (t !== 'index.html') {
      await b.send('Emulation.setDeviceMetricsOverride', { width: 375, height: 667, deviceScaleFactor: 2, mobile: true });
      // CDP 改视口不保证触发 resize；显式派发，避免截图仍是桌面尺寸而被裁切
      await b.eval('dispatchEvent(new Event("resize"))');
      await new Promise(r => setTimeout(r, 120));
      const y0 = await b.eval('scrollY');
      await b.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: 180, y: 340 }] });
      for (let i = 0; i < 5; i++)
        await b.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: 180, y: 340 - i * 40 }] });
      await b.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
      const y1 = await b.eval('scrollY');
      log(y0 === y1, `A4 ${t}`, `scrollY ${y0} -> ${y1}`);
      // 触摸测试会按住画布导致 G1 结束；先复位再截图，保证证据是游戏态
      await b.eval('if (window.__DBG && __DBG.reset) __DBG.reset()');
      await new Promise(r => setTimeout(r, 80));
      if (SHOTS) await b.screenshot(`docs/shots/${shotName(t)}-mobile.png`);
      await b.send('Emulation.clearDeviceMetricsOverride');
    }

    await b.eval('if (window.__DBG && __DBG.reset) __DBG.reset()');
    await new Promise(r => setTimeout(r, 80));
    if (SHOTS) await b.screenshot(`docs/shots/${shotName(t)}.png`);
  }
} finally {
  await b.close();
}
console.log(fail ? `\n${fail} 项未通过` : '\n通用验收全部通过');
process.exit(fail ? 1 : 0);
