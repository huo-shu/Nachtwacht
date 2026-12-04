#!/usr/bin/env node
// 静态自检：外链 / viewport / touch-action / 体积 / ES Module
// 用法: node tools/preflight.mjs [目录]
import fs from 'node:fs';
import { gamePath } from './paths.mjs';
import path from 'node:path';

const argv = process.argv.slice(2);
const explicit = argv.filter(a => !a.startsWith('--'));
const root = process.cwd();
const games = explicit.length ? explicit : ['g1-line.html','g2-one-cell.html','g3-which-side.html',
               'g4-one-stroke.html','g5-step-on-beat.html','g6-favor.html',
               'voyage.html','index.html'];
const LIMITS = { 'g4-one-stroke.html': 200 * 1024 };
// v3 加入 6 种海山、五段引导、货箱收绳与仪表盘 HUD，单文件上限从 120 KB 调到 160 KB；
// v3.3 加入统一事件调度、20 题海盗题库与漏光迷雾，再调到 180 KB。
// 仍是零依赖单文件，双击即玩的目标不变。
const DEFAULT_LIMIT = 180 * 1024;
let failures = 0;

function check(file) {
  const p = gamePath(root, file);
  if (!fs.existsSync(p)) { console.log(`FAIL ${file}: 文件不存在`); failures++; return; }
  const src = fs.readFileSync(p, 'utf8');
  const errs = [];

  // 外部资源引用（排除注释中的说明文字）
  const code = src.replace(/<!--[\s\S]*?-->/g, '').replace(/\/\*[\s\S]*?\*\//g, '');
  const ext = [...code.matchAll(/(?:src|href)\s*=\s*["'](https?:)?\/\/[^"']+/gi)].map(m => m[0]);
  const ext2 = [...code.matchAll(/@import\s+[^;]+|url\(\s*["']?https?:\/\//gi)].map(m => m[0]);
  if (ext.length || ext2.length) errs.push(`外部引用: ${[...ext, ...ext2].slice(0,3).join(', ')}`);

  if (!/<meta\s+name=["']viewport["'][^>]*user-scalable=no/i.test(src))
    errs.push('缺少 user-scalable=no 的 viewport meta');
  if (!/touch-action\s*:\s*none/.test(src))
    errs.push('缺少 touch-action: none');
  if (/<script[^>]+type=["']module["']/i.test(src))
    errs.push('禁止 type="module"（file:// 下 CORS 会失败）');

  const size = Buffer.byteLength(src, 'utf8');
  const limit = LIMITS[file] || DEFAULT_LIMIT;
  if (size > limit) errs.push(`体积 ${(size/1024).toFixed(1)} KB > ${(limit/1024).toFixed(0)} KB`);

  if (errs.length) { failures++; console.log(`FAIL ${file}`); errs.forEach(e => console.log('     - ' + e)); }
  else console.log(`PASS ${file}  ${(size/1024).toFixed(1)} KB`);
}

games.forEach(check);
if (failures) { console.error(`\n${failures} 项未通过`); process.exit(1); }
console.log('\n全部通过');
