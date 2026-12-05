#!/usr/bin/env node
// 生成《夜航》背景乐：加勒比海盗进行曲主旋律的低音质网页版本。
// 旋律音级/时值保存在 pirate-notes.json；用方波 + 简单低音离线合成 11.025 kHz 单声道，
// 再由 ffmpeg 编码为 32 kbps MP3，交给 voyage.html 里的 <audio> 播放。
// 用法：node tools/build-bgm.mjs
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import os from 'node:os';

const root = process.cwd();
const notes = JSON.parse(fs.readFileSync(path.join(root, 'tools/pirate-notes.json'), 'utf8'));
const SR = 11025;
const SPEED = 1.5;
const totalMs = notes.durs.reduce((a, b) => a + b, 0) * SPEED;
const total = Math.ceil(totalMs / 1000 * SR);
const pcm = new Float32Array(total);
const BASS = [110.00, 87.31, 130.81, 98.00]; // A2 F2 C3 G2：进行曲低音循环

let cursor = 0;
for (let i = 0; i < notes.notes.length; i++) {
  const f = notes.notes[i] || 0;
  const len = Math.max(1, Math.round(notes.durs[i] * SPEED / 1000 * SR));
  const n = Math.min(len, total - cursor);
  const rootHz = BASS[Math.floor(i / 5) % BASS.length];
  for (let k = 0; k < n; k++) {
    const t = k / SR;
    const env = Math.min(1, k / (0.008 * SR)) * Math.exp(-k / (len * 0.8));
    let v = 0;
    if (f) {
      const sq = Math.sign(Math.sin(Math.PI * 2 * f * t));
      v += 0.20 * sq * env + 0.045 * Math.sign(Math.sin(Math.PI * 4 * f * t)) * env;
    } else if (k < 0.05 * SR) {
      v += 0.07 * (Math.random() * 2 - 1) * (1 - k / (0.05 * SR));
    }
    const benv = Math.min(1, k / (0.012 * SR)) * Math.exp(-k / (len * 1.2));
    v += 0.13 * Math.sin(Math.PI * 2 * rootHz * t) * benv;
    pcm[cursor + k] = Math.max(-1, Math.min(1, v));
  }
  cursor += n;
}

const wavPath = path.join(os.tmpdir(), 'voyage-bgm.wav');
const outPath = path.join(root, 'assets/pirates-march.mp3');
const buf = Buffer.alloc(44 + total * 2);
buf.write('RIFF', 0); buf.writeUInt32LE(36 + total * 2, 4); buf.write('WAVE', 8);
buf.write('fmt ', 12); buf.writeUInt32LE(16, 16); buf.writeUInt16LE(1, 20);
buf.writeUInt16LE(1, 22); buf.writeUInt32LE(SR, 24); buf.writeUInt32LE(SR * 2, 28);
buf.writeUInt16LE(2, 32); buf.writeUInt16LE(16, 34);
buf.write('data', 36); buf.writeUInt32LE(total * 2, 40);
for (let i = 0; i < total; i++) buf.writeInt16LE(Math.round(pcm[i] * 32767), 44 + i * 2);
fs.writeFileSync(wavPath, buf);

try {
  execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-i', wavPath,
    '-codec:a', 'libmp3lame', '-b:a', '32k', '-ar', '11025', '-ac', '1', outPath], { stdio: 'inherit' });
} catch (e) {
  console.error('FAIL: ffmpeg 编码失败', e.message);
  process.exit(1);
}
console.log(`assets/pirates-march.mp3  ${(fs.statSync(outPath).size / 1024).toFixed(1)} KB  ${(totalMs / 1000).toFixed(1)} s`);
