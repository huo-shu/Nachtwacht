#!/usr/bin/env node
// v0.2 不变式静态检查：防止视觉重构误改 v1.0 已验收的核心数值与规则
import fs from 'node:fs';
import { gamePath } from './paths.mjs';
import path from 'node:path';

const root = process.cwd();
let fail = 0;
function check(file, label, re, desc) {
  const p = gamePath(root, file);
  if (!fs.existsSync(p)) { console.log(`FAIL ${label}: 文件不存在`); fail++; return; }
  const src = fs.readFileSync(p, 'utf8');
  const ok = typeof re === 'function' ? re(src) : re.test(src);
  console.log(`${ok ? 'PASS' : 'FAIL'} ${label}  ${desc}`);
  if (!ok) fail++;
}

check('g1-line.html', 'G1 弹簧刚度', /K\s*:\s*8\b/, 'K=8');
check('g1-line.html', 'G1 碰撞阈值', /gapKill\s*:\s*3/, 'gap<3');
check('g1-line.html', 'G1 阻尼', /damp\s*:\s*0\.96/, '0.96 每 1/60s');
check('g1-line.html', 'G1 固定步长', /dt\s*:\s*1\/120/, '1/120');

check('g2-one-cell.html', 'G2 PHYS', /VX\s*:\s*256[\s\S]{0,120}VY0\s*:\s*-560[\s\S]{0,120}G\s*:\s*1792/,
  'VX256 VY0-560 G1792');
check('g2-one-cell.html', 'G2 关卡数据', src => {
  const m = src.match(/<script id="levels" type="application\/json">([\s\S]*?)<\/script>/i);
  if (!m) return false;
  try { return JSON.parse(m[1]).length === 8; } catch { return false; }
}, '8 关');

check('g3-which-side.html', 'G3 积压上限', /backlogMax\s*:\s*8/, '8');
check('g3-which-side.html', 'G3 换边下限', /min\s*:\s*2(\.0)?/, '2.0s');
check('g3-which-side.html', 'G3 TTL 仅活跃侧', src =>
  /sides\[activeSide\]/.test(src) && /tk\.ttl\s*-=\s*dt/.test(src), '只遍历 activeSide');

check('g4-one-stroke.html', 'G4 规则表', /RULES\s*=/, 'RULES 存在');
check('g4-one-stroke.html', 'G4 四特征', src =>
  ['vAvg','vVol','jitter','decisive'].every(k => src.includes(k)), '四特征');

check('g5-step-on-beat.html', 'G5 判定窗', /good\s*:\s*0\.18|GOOD\s*:\s*0\.18|0\.18/, '±180ms');
check('g5-step-on-beat.html', 'G5 完美窗', /perfect\s*:\s*0\.09|PERFECT\s*:\s*0\.09|0\.09/, '±90ms');
check('g5-step-on-beat.html', 'G5 主时钟', /AudioContext/, 'AudioContext');
check('g5-step-on-beat.html', 'G5 竖版世界', /w\s*:\s*480[\s\S]{0,40}h\s*:\s*800/, '480x800');

check('g6-favor.html', 'G6 转折条件', /cd\s*>=\s*TUNE\.cdMax[\s\S]{0,80}favor\s*<=\s*0|favor\s*<=\s*0[\s\S]{0,80}cd\s*>=\s*TUNE\.cdMax/, 'cd>=cdMax 或 favor<=0');
check('g6-favor.html', 'G6 存档键', /renqing\.v1/, 'renqing.v1');
check('g6-favor.html', 'G6 六人物', src => {
  const m = src.match(/DEFAULT_PEOPLE\s*=\s*\{([\s\S]*?)\n\};/);
  return m ? (m[1].match(/pool\s*:/g) || []).length === 6 : false;
}, '6 人');

console.log(fail ? `\n${fail} 项不变式被破坏` : '\n全部不变式通过');
process.exit(fail ? 1 : 0);
