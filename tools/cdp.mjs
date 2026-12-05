// 零依赖 Chrome DevTools Protocol 客户端（Node 22 全局 WebSocket / fetch）
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const CHROME_CANDIDATES = [
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  'C:/Program Files/Microsoft/Edge/Application/msedge.exe'
];

export async function launchBrowser(opts = {}) {
  const exe = CHROME_CANDIDATES.find(p => fs.existsSync(p));
  if (!exe) throw new Error('未找到 Chrome 或 Edge');
  const udir = fs.mkdtempSync(path.join(os.tmpdir(), 'wbqa-'));
  const args = [
    '--headless=new', '--no-first-run', '--no-default-browser-check',
    ...(opts.gpu ? [] : ['--disable-gpu']), '--disable-extensions', '--mute-audio',
    '--remote-debugging-port=0', `--user-data-dir=${udir}`,
    '--window-size=1280,800', ...(opts.args || []), 'about:blank'
  ];
  const proc = spawn(exe, args, { stdio: 'ignore' });
  const portFile = path.join(udir, 'DevToolsActivePort');
  let port = 0;
  for (let i = 0; i < 100; i++) {
    if (fs.existsSync(portFile)) {
      port = parseInt(fs.readFileSync(portFile, 'utf8').split('\n')[0], 10);
      if (port) break;
    }
    await new Promise(r => setTimeout(r, 100));
  }
  if (!port) { proc.kill(); throw new Error('DevTools 端口未就绪'); }
  const tabs = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json();
  const page = tabs.find(t => t.type === 'page');
  if (!page) { proc.kill(); throw new Error('未找到 page target'); }
  const ws = new WebSocket(page.webSocketDebuggerUrl);
  await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });
  return new CDP(ws, proc, udir);
}

export class CDP {
  constructor(ws, proc, udir) {
    this.ws = ws; this.proc = proc; this.udir = udir;
    this.seq = 0; this.pending = new Map(); this.listeners = new Map();
    ws.onmessage = (ev) => {
      const msg = JSON.parse(ev.data);
      if (msg.id && this.pending.has(msg.id)) {
        const { resolve, reject } = this.pending.get(msg.id);
        this.pending.delete(msg.id);
        msg.error ? reject(new Error(JSON.stringify(msg.error))) : resolve(msg.result);
      } else if (msg.method) {
        for (const cb of this.listeners.get(msg.method) || []) cb(msg.params);
      }
    };
  }
  on(method, cb) {
    if (!this.listeners.has(method)) this.listeners.set(method, []);
    this.listeners.get(method).push(cb);
  }
  send(method, params = {}) {
    const id = ++this.seq;
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
      this.ws.send(JSON.stringify({ id, method, params }));
      setTimeout(() => {
        if (this.pending.has(id)) { this.pending.delete(id); reject(new Error('CDP 超时: ' + method)); }
      }, 15000);
    });
  }
  async eval(expr) {
    const r = await this.send('Runtime.evaluate', {
      expression: expr, returnByValue: true, awaitPromise: true
    });
    if (r.exceptionDetails) throw new Error('JS 异常: ' + (r.exceptionDetails.exception?.description || '?'));
    return r.result.value;
  }
  async goto(fileUrl) {
    await this.send('Page.enable');
    await this.send('Runtime.enable');
    await this.send('Log.enable');
    await this.send('Page.navigate', { url: fileUrl });
    for (let i = 0; i < 100; i++) {
      const s = await this.eval('document.readyState');
      if (s === 'complete') break;
      await new Promise(r => setTimeout(r, 50));
    }
  }
  async screenshot(outFile) {
    const r = await this.send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: false });
    fs.mkdirSync(path.dirname(outFile), { recursive: true });
    fs.writeFileSync(outFile, Buffer.from(r.data, 'base64'));
  }
  async close() {
    try { this.ws.close(); } catch {}
    try { this.proc.kill(); } catch {}
    try { fs.rmSync(this.udir, { recursive: true, force: true }); } catch {}
  }
}

export function collectErrors(cdp) {
  const errors = [];
  cdp.on('Runtime.exceptionThrown', p => errors.push('exception: ' + (p.exceptionDetails.exception?.description || p.exceptionDetails.text)));
  cdp.on('Log.entryAdded', p => { if (p.entry.level === 'error') errors.push('log: ' + p.entry.text); });
  cdp.on('Runtime.consoleAPICalled', p => { if (p.type === 'error') errors.push('console: ' + p.args.map(a => a.value || a.description || '').join(' ')); });
  return errors;
}
