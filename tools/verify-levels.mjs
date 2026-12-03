#!/usr/bin/env node
// G2 关卡可解性验证器
// 从 g2-one-cell.html 抽取 PHYS 与 levels（单一真源），用同一套物理复刻模拟，
// 对每个起跳面按 2px 枚举起跳点，建可达图 BFS，判定目标可达性与"捷径"存在性。
import fs from 'node:fs';
import path from 'node:path';
import { gamePath } from './paths.mjs';

const file = gamePath(process.cwd(), 'g2-one-cell.html');
if (!fs.existsSync(file)) { console.error('FAIL: g2-one-cell.html 不存在'); process.exit(1); }
const src = fs.readFileSync(file, 'utf8');

// --- 抽取 PHYS ---
const physMatch = src.match(/const\s+PHYS\s*=\s*(\{[\s\S]*?\})\s*;/);
if (!physMatch) { console.error('FAIL: 未找到 const PHYS = {...};'); process.exit(1); }
let PHYS;
try { PHYS = new Function('return (' + physMatch[1] + ')')(); }
catch (e) { console.error('FAIL: PHYS 解析失败: ' + e.message); process.exit(1); }

const { VX, VY0, G, DT, PW, PH } = PHYS;
for (const [k, v] of Object.entries({ VX, VY0, G, DT, PW, PH }))
  if (typeof v !== 'number' || !isFinite(v)) { console.error(`FAIL: PHYS.${k} 非法`); process.exit(1); }

// --- 抽取 levels JSON ---
const lvMatch = src.match(/<script\s+id=["']levels["']\s+type=["']application\/json["']\s*>([\s\S]*?)<\/script>/i);
if (!lvMatch) { console.error('FAIL: 未找到 <script id="levels" type="application/json">'); process.exit(1); }
let LEVELS;
try { LEVELS = JSON.parse(lvMatch[1]); }
catch (e) { console.error('FAIL: levels JSON 解析失败: ' + e.message); process.exit(1); }

const R = VX * (2 * -VY0 / G);
const H = VY0 * VY0 / (2 * G);
console.log(`PHYS: VX=${VX} VY0=${VY0} G=${G} 射程R=${R.toFixed(1)}px 峰高H=${H.toFixed(1)}px\n`);

const HW = PW / 2;

function surfacesOf(lv) {
  const list = [];
  const add = (a, type) => list.push({ type, x: a[0], y: a[1], w: a[2], h: a[3] });
  lv.solids.forEach(a => add(a, 'solid'));
  (lv.boxes || []).forEach(a => add(a, 'box'));
  (lv.pedals || []).forEach(a => add(a, 'pedal'));
  add(lv.goal, 'goal');
  return list;
}

// 模拟一次跳跃：从 surface 上 x 处起跳，方向 dir
function simulate(lv, surf, x, dir) {
  let px = x, py = surf.y, vy = VY0, vx = VX * dir;
  let prevBottom = py;
  for (let i = 0; i < 600; i++) {                 // 最多 5s
    const beforeX = px;
    px += vx * DT;
    vy += G * DT;
    py += vy * DT;                                 // py = 底部 y
    const bottom = py, top = py - PH;

    // 侧面碰撞：向右时右缘撞到高于当前底部的物体左面 → 视为受阻
    if (vy <= 0) {
      for (const s of surfacesOf(lv)) {
        if (s === surf) continue;
        if (top >= s.y + s.h || bottom <= s.y) continue;
        if (dir > 0 && beforeX + HW <= s.x && px + HW > s.x) return { ok: false, why: 'wall' };
        if (dir < 0 && beforeX - HW >= s.x + s.w && px - HW < s.x + s.w) return { ok: false, why: 'wall' };
      }
    }

    // 扫掠落地判定
    if (vy >= 0) {
      for (const s of surfacesOf(lv)) {
        if (prevBottom > s.y + 0.5 || bottom < s.y - 0.5) continue;
        if (px + HW <= s.x || px - HW >= s.x + s.w) continue;
        return { ok: true, surf: s, x: px, y: s.y };
      }
    }
    prevBottom = bottom;
    if (py > 900) return { ok: false, why: 'pit' };
  }
  return { ok: false, why: 'timeout' };
}

function key(s, i) { return `${s.type}@${s.x},${s.y}`; }

function verify(lv, idx) {
  const surfs = surfacesOf(lv);
  const edges = new Map();                        // fromKey -> Set(toKey)
  const landings = [];
  for (let si = 0; si < surfs.length; si++) {
    const s = surfs[si];
    const k = key(s, si);
    edges.set(k, new Set());
    for (let x = s.x + HW; x <= s.x + s.w - HW; x += 2) {
      for (const dir of [-1, 1]) {
        const res = simulate(lv, s, x, dir);
        if (res.ok) {
          const tk = key(res.surf, surfs.indexOf(res.surf));
          edges.get(k).add(tk);
          landings.push({ from: k, to: tk, x: res.x });
        }
      }
    }
  }

  // 起点面：spawn 正下方的可站立面
  const spawnX = lv.spawn[0], spawnY = lv.spawn[1];
  const start = surfs.find(s => Math.abs(s.y - spawnY) < 2 && spawnX >= s.x && spawnX <= s.x + s.w);
  if (!start) return { ok: false, msg: `关卡 ${idx}: spawn 不在任何可站立面上` };

  const goalSurf = surfs.find(s => s.type === 'goal');
  if (!goalSurf) return { ok: false, msg: `关卡 ${idx}: 缺少 goal 表面` };
  const gk = key(goalSurf, surfs.indexOf(goalSurf));
  // BFS 全部可达
  const bfs = (blockHelpers) => {
    const seen = new Set([key(start, surfs.indexOf(start))]);
    const q = [{ k: key(start, surfs.indexOf(start)), d: 0 }];
    let goalDepth = -1;
    while (q.length) {
      const cur = q.shift();
      if (cur.k === gk) { goalDepth = cur.d; break; }
      for (const nk of edges.get(cur.k) || []) {
        if (seen.has(nk)) continue;
        if (blockHelpers) {
          const t = surfs.find(s => key(s, surfs.indexOf(s)) === nk);
          if (t && (t.type === 'box' || t.type === 'pedal')) continue;
        }
        seen.add(nk); q.push({ k: nk, d: cur.d + 1 });
      }
    }
    return { depth: goalDepth, seen };
  };

  const full = bfs(false), noHelp = bfs(true);
  const minJumps = full.depth, withoutHelpers = noHelp.depth;
  const directLandings = landings.filter(l => l.to === gk).length;
  const ok = minJumps > 0 && minJumps <= 4 && withoutHelpers === -1;
  console.log(`关卡 ${idx}: 目标最小跳数=${minJumps}  禁用箱子/踏板后=${withoutHelpers === -1 ? '不可达 ✓' : '可达 ✗'}  直接落到目标的起跳组合=${directLandings}  ${ok ? 'PASS' : 'FAIL'}`);
  console.log(`  实际可达面: ${[...full.seen].join(' | ')}`);
  if (!ok) console.log(`  全部起跳面: ${[...edges.keys()].join(' | ')}`);
  return { ok, minJumps, withoutHelpers, directLandings };
}

let allOk = true;
LEVELS.forEach((lv, i) => { if (!verify(lv, i + 1).ok) allOk = false; });
if (!allOk) { console.error('\n关卡验证未通过'); process.exit(1); }
console.log('\n全部关卡通过');
