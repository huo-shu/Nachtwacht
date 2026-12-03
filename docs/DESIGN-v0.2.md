# v0.2 设计规范（实现者唯一真源）

> **归档说明（2026-12-03）**：本文对应的六个原型已移入 `archive/`，内容冻结于 v0.2。文中提到的 `g1-line.html` 等文件名，现在实际路径是 `archive/g1-line.html`。


> 完整方案见 `C:/Users/TEST2/.workbuddy-ai/plans/webgame-v0.2-full.md`。本文件是执行期速查表。
> **核心原则：一个作品 = 一种材质。** 只复用工具函数，禁止复用按钮/卡片/结束页样式。

---

## 1. 色板总表

| 作品 | 底 | 主色 | 强调 | 危险 | 字体 |
|---|---|---|---|---|---|
| G1 | `#07080B` | `#F5C542` 警戒黄 | `#39414F` 钢灰 | `#FF3B4E` | `ui-monospace,"SF Mono",Consolas,monospace` |
| G2 | `#0B1A2E` | `#3E6E9E` 工程蓝 | `#38D39F` 目标绿 | `#FFB02E` 琥珀 | `"Segoe UI",system-ui` + `letter-spacing:.08em` |
| G3 | `#06070A` | `#FFB02E` 暖 / `#4AA8FF` 冷 | `#38D39F` OSD 绿 | `#FF3B4E` | `ui-monospace` + 全大写角标 |
| G4 | `#F2ECE0` 宣纸 | `#14161A` 墨 | `#B3402F` 朱印 | — | `"Songti SC","SimSun","Noto Serif SC",serif` |
| G5 | `#08080C` | `#FF2E88` 霓虹粉 | `#22D3EE` 青 | `#FF3B4E` | `"Arial Black","PingFang SC",sans-serif;900` |
| G6 | `#EFE6D2` 账本纸 | `#1F3A5F` 墨蓝 | `#B3402F` 红章 | `#B3402F` | `"Songti SC","SimSun",serif` + 数字等宽 |

其他色值：G1 地面 `#12151C`、文字 `#E6E9F0`；G2 网格 `#17304D`、可行面 `#12324F`、文字 `#DCE8F5`；G3 噪点白 3%；G4 纸纹 `#E4DACA`、淡墨 `#4A4E57`、辅助灰 `#8A8578`；G5 轨道 `#15151E`；G6 横格 `#C9BC9E`、铅笔灰 `#6B6353`、高亮 `#E8D9B5`。

---

## 2. 排版 token

字号阶梯：`11 / 13 / 15 / 19 / 28 / 56`
- 11 角标/单位/时间码；13 副指标；15 正文/按钮；19 小标题；28 区块标题；56 结算主数字

间距：只用 4 的倍数（4/8/12/16/24/32/48）。

圆角四档：`0`（工业/图纸）、`2`（纸/账本）、`6`（屏幕/面板）、`14`（仅主按钮）。

---

## 3. 动效 token

| 用途 | 时长 | 曲线 |
|---|---|---|
| 按钮按下 | 80ms | ease-out |
| 状态切换 | 180ms | `cubic-bezier(.2,.8,.2,1)` |
| 面板入场 | 260ms | `cubic-bezier(.16,1,.3,1)` |
| 盖章/强调 | 420ms | `cubic-bezier(.34,1.56,.64,1)` |

反馈三档：
- 轻：60–80ms，抖动 2px
- 中：120ms，震动 3px + 白闪 6%
- 重：220ms，震动 6px + 白闪 14% + hit-stop 60ms

**动效时钟必须由固定步长 `DT` 推进，禁止读 rAF 间隔。**

---

## 4. FX 工具（各文件内联一份，≤90 行）

```js
const FX = {
  easeOutCubic: t => 1 - Math.pow(1-t, 3),
  easeInOutQuad: t => t < .5 ? 2*t*t : 1 - Math.pow(-2*t+2, 2)/2,
  clamp: (v,a,b) => v < a ? a : v > b ? b : v,
  lerp: (a,b,t) => a + (b-a)*t,
  tween(obj,key,to,ms){ /* 由 frame 推进 */ },
  shake(mag,ms){ /* 衰减正弦，返回 [dx,dy] */ },
  flash(a,ms){ /* render 末尾叠加 */ },
  burst(x,y,n,opts){ /* 池上限 24 */ },
  haptic(ms){ if (navigator.vibrate) navigator.vibrate(ms); }
};
```

---

## 5. 文案表（每作品 ≤8 句，每句 ≤12 字）

| 作品 | 开局 | 过程 | 结束 |
|---|---|---|---|
| G1 | 按住靠近 | 松手会冲过头 | 接触报告 / 提前 26 u 松手 |
| G2 | 目标在右边 | 差 12 px | 你 3 跳 / 最优 2 跳 |
| G3 | 只有一半是活的 | 那边在积压 | 顾此失彼 |
| G4 | 画一笔 | 依据：快 · 抖 | 这三笔都在赶 |
| G5 | 绿点踩，红点别碰 | 红点来了 | 评级 S / 你按了 3 次不该按的 |
| G6 | 人情账 · 第 12 轮 | 因为室友的事 | 谁还在，谁走了 |

---

## 6. 存档键（统一前缀 `webgame.v1.`）

| 键 | 内容 |
|---|---|
| `webgame.v1.line.best` | `{survival, nearRate, maxMult, nearMiss}` |
| `webgame.v1.onecell.stars` | 8 个整数数组 |
| `webgame.v1.onecell.last` | 上次关卡号 |
| `webgame.v1.stroke.style` | 0/1/2 |
| `webgame.v1.beat.bpm` | 100/120/140 |
| `webgame.v1.beat.offset` | 延迟补偿 ms |
| `renqing.v1` | G6 既有，不改 |

读写封装：try/catch + JSON 容错 + 非法值钳制。

---

## 7. 三条不变式（验收必查）

| 作品 | 不变式 |
|---|---|
| G1 | 主指标存活秒数；`gap<3` 结束；按住/松开两相方程 |
| G2 | `PHYS={VX:256,VY0:-560,G:1792,DT:1/120,PW:24,PH:24}`；射程 160px；无 coyote/无 buffer |
| G3 | 积压上限 8；TTL 只在活跃侧推进；1 残留 = 1 积压 |
| G4 | 四特征 + 12 条规则；标签 ≤4 字；不评判不打分 |
| G5 | 判定窗 ±180/±90ms；红点按时间窗判误触；默认静音 |
| G6 | 转折条件 `cd>=3 || favor<=0`；跨刷新持久化 |

---

## 8. 性能与兼容

- 单帧 ≤8ms；粒子池 ≤24；dpr ≤2；`?lite=1` 降 dpr 到 1；
- `prefers-reduced-motion` 关闭震动/粒子/扫描线；
- 只渲染可见窗口（G5 `|t-now|<3s`，G3 活跃侧）；
- HUD 值变化才写 DOM；静态层离屏缓存；
- iOS：AudioContext 在手势内 resume；高度用 `100%` 不用 `100vh`。

---

## 9. 文件所有权

| 文件 | 所有者 |
|---|---|
| `g4-one-stroke.html`、`g6-favor.html` | `ink` |
| `g1-line.html`、`g5-step-on-beat.html` | `physicist` |
| `g2-one-cell.html`、`g3-which-side.html` | `levelsmith` |
| `index.html`、`docs/*`、`tools/*`、`README.md` | `lead` |

实现者不执行 git 命令。所有自检通过 `node tools/shot.mjs <file> <out.png> [w] [h]` 截图后自行目视。
