#!/usr/bin/env node
// 构建最小发布包：dist/ 只放"能双击就玩"的东西，不打 archive、不打 docs、不打工具。
// 产物：dist/voyage.html、dist/assets/pirates-march.mp3、dist/README.txt、dist/voyage-<版本>.zip
// 用法：node tools/build-dist.mjs [版本号]
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';

const VERSION = process.argv[2] || 'v0.2';
const root = process.cwd();
const dist = path.join(root, 'dist');
const src = path.join(root, 'voyage.html');

if (!fs.existsSync(src)) { console.error('FAIL: voyage.html 不存在'); process.exit(1); }

// 单文件必须零外链，否则"双击即玩"不成立
const html = fs.readFileSync(src, 'utf8').replace(/<!--[\s\S]*?-->/g, '');
const ext = [...html.matchAll(/(?:src|href)\s*=\s*["'](?:https?:)?\/\/[^"']+/gi)];
if (ext.length) {
  console.error('FAIL: 发现外链，拒绝打包 →', ext.map(m => m[0]).join(', '));
  process.exit(1);
}

fs.rmSync(dist, { recursive: true, force: true });
fs.mkdirSync(dist, { recursive: true });
fs.copyFileSync(src, path.join(dist, 'voyage.html'));
const assets = path.join(root, 'assets');
if (fs.existsSync(assets)) fs.cpSync(assets, path.join(dist, 'assets'), { recursive: true });

const readme = `夜航 ${VERSION}
====================================

双击 voyage.html 即可开始。无需服务器、无需联网、无需安装任何东西。
请保持 voyage.html 与 assets 目录在一起；背景乐放在 assets/pirates-march.mp3。
支持鼠标与触摸；竖屏 375x667 为设计基准，其它尺寸自适应。

玩法
----
一只手把一船货从内湾开进风暴，撑到灯塔（3000 m）。

  船区（画面下半）横向拖拽 ...... 掌舵（A D / ← →）
  划桨弹出时 ................... H J K L 或点四列（船暂停，只处理节拍）
  大浪按钮亮起时按一下 .......... 压舱抬艏（S / ↓），小浪无效
  Q / E 或点航道左右 ............ 瞭望，点亮漏光处的雾
  按住货箱或 F .................. 收绳，绿区松手
  按住表盘或 W / ↑ / Shift ...... 加速，额外消耗淡水

四个机制共享同一池淡水：它既是体力、也是货币、也是容错。
港口 1100 m 处三选一（补给 / 修船 / 护盾），分配稀缺资源。

技术
----
零依赖、零外链、不联网、不登录、不上传任何数据。
渲染为 WebGL2 三维；设备不支持时自动回退到 Canvas2D，功能不缺失。
存档只用 localStorage（最佳距离），可随时清除。
`;
fs.writeFileSync(path.join(dist, 'README.txt'), readme, 'utf8');

// 打包用 Windows 自带的 bsdtar（支持 -a 按扩展名生成 zip）。
// 注意不能用 PATH 里的 tar：Git Bash 带的是 GNU tar，会把 "C:" 当成远程主机。
const zip = path.join(dist, `voyage-${VERSION}.zip`);
const bsdtar = process.platform === 'win32' && fs.existsSync('C:/Windows/System32/tar.exe')
  ? 'C:/Windows/System32/tar.exe' : 'tar';
const entries = ['voyage.html', 'README.txt'];
if (fs.existsSync(path.join(dist, 'assets'))) entries.push('assets');
execFileSync(bsdtar, ['-a', '-c', '-f', zip, '-C', dist, ...entries], { stdio: 'inherit' });

const kb = p => (fs.statSync(p).size / 1024).toFixed(1) + ' KB';
console.log(`voyage.html  ${kb(path.join(dist, 'voyage.html'))}`);
console.log(`README.txt   ${kb(path.join(dist, 'README.txt'))}`);
console.log(`zip          ${kb(zip)}  → ${path.relative(root, zip)}`);
