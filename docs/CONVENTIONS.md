# 六款单文件网页 MVP —— 运行时约定（团队唯一真源）

> **归档说明（2026-12-03）**：本文对应的六个原型已移入 `archive/`，内容冻结于 v0.2。文中提到的 `g1-line.html` 等文件名，现在实际路径是 `archive/g1-line.html`。


> 所有实现者开工前必须完整阅读本文件。第 1、2、3 节的代码**逐字复用**，不得自行发明等价实现。

> **适用范围**：本文件约束 `g1`–`g6` 六个独立 MVP 的运行时约定。《夜航》（`voyage.html`）是第七个作品，
> 玩法与数值见 `docs/DESIGN-voyage.md`，技术选型见 `docs/TECH-voyage.md`；渲染为 **WebGL2 三维 + Canvas2D 叠加层**，
> 因此不适用本文件第 2 节的 2D 骨架，也不适用第 1 节的角色文件所有权（由 `lead` 统一维护）。
> 但第 4 节起的通用约束——零外链、单文件、`file://` 可跑、`__DBG` 钩子、离线可用——同样适用。

---

## 1. 文件所有权（严格隔离，越界写文件视为缺陷）

| 文件 | 所有者 |
|---|---|
| `index.html`、`README.md`、`docs/*`、`tools/*` | `lead` |
| `g1-line.html`、`g5-step-on-beat.html` | `physicist` |
| `g2-one-cell.html` | `levelsmith` |
| `g3-which-side.html`、`g6-favor.html` | `attention` |
| `g4-one-stroke.html` | `ink` |
| `docs/shots/*` | `qa` |

**实现者不执行任何 git 命令**，所有 git 操作由 `lead` 统一执行。

---

## 2. 统一运行时骨架（逐字复用）

### 2.1 逻辑世界与适配

```js
// 逻辑世界固定尺寸 + 等比信箱适配：手感与设备无关的前提
const WORLD = { w: 400, h: 700 };          // G2 用 880x480，G5 用 880x300
const cv = document.getElementById('cv'), ctx = cv.getContext('2d', { alpha: false });
let scale = 1, ox = 0, oy = 0;
function resize(){
  const dpr = Math.min(devicePixelRatio || 1, 2);   // 上限 2，避免高分屏掉帧
  const cw = innerWidth, ch = innerHeight;
  cv.width = Math.round(cw * dpr); cv.height = Math.round(ch * dpr);
  cv.style.width = cw + 'px'; cv.style.height = ch + 'px';
  scale = Math.min(cw / WORLD.w, ch / WORLD.h);
  ox = (cw - WORLD.w * scale) / 2; oy = (ch - WORLD.h * scale) / 2;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
}
addEventListener('resize', resize); addEventListener('orientationchange', () => setTimeout(resize, 120));
```

### 2.2 指针坐标反算（唯一入口）

```js
function toWorld(e){
  const r = cv.getBoundingClientRect();
  return { x: (e.clientX - r.left - ox) / scale, y: (e.clientY - r.top - oy) / scale };
}
```

### 2.3 固定步长主循环（物理不读 rAF 间隔）

```js
const DT = 1/120, MAX_STEPS = 8;
let acc = 0, last = performance.now();
function frame(now){
  let ft = (now - last) / 1000; last = now;
  if (ft > 0.25) ft = 0.25;                 // 切后台/长卡顿钳制，防"暴冲穿墙"
  acc += ft;
  let n = 0;
  while (acc >= DT && n < MAX_STEPS) { step(DT); acc -= DT; n++; }
  if (n === MAX_STEPS) acc = 0;             // 丢弃积压，防死亡螺旋
  render(acc / DT);                          // 剩余比例用于渲染插值（可选）
  requestAnimationFrame(frame);
}
```

### 2.4 帧率无关的阻尼写法（勿写 per-step 乘法）

`0.96` 的语义锚定"每 1/60 秒"。写成 `v *= 0.96` 时 120Hz 每秒衰减 `0.96^120=0.0075`，60Hz 为 `0.087`，手感差 11 倍。

```js
const DAMP = 0.96;                                  // 每 1/60 s 保留比例
v *= Math.pow(DAMP, dt * 60);                       // 形式 A：显式衰减
const C = -60 * Math.log(DAMP);                     // 形式 B：折算阻尼系数 ≈ 2.4486
v += (-K * (y - home) - C * v) * dt;                //     与弹簧力合并，推荐
```

G1 用形式 B；其余作品若需指数衰减用形式 A。

### 2.5 页面可见性

`visibilitychange` hidden 时置 `paused = true`、清空 `acc`、记录时间戳。G1/G2/G3/G4/G6 回 visible 直接续；G5 走暂停遮罩并平移时间轴（见其规格）。

---

## 3. 强制约定清单

1. **单文件**：CSS/JS 全内联，零外部请求（`http(s)://`、`@import`、外部 `src/href` 一律禁止），无 ES Module（`file://` 下 CORS 会失败），用 IIFE。
2. **viewport**：`<meta name="viewport" content="width=device-width,initial-scale=1,maximum-scale=1,user-scalable=no,viewport-fit=cover">`
3. **触摸**：body/canvas `touch-action: none`；`touchstart/touchmove` 内 `preventDefault()`；`-webkit-tap-highlight-color: transparent`；`user-select: none`。`pointerup/pointercancel` 绑 `window`。
4. **3 秒可交互**：无加载动画、无教程弹窗。G5 例外：首次点击同时解锁 AudioContext 并开局。
5. **参数集中**：所有可调参数放文件顶部单一 `TUNE` 对象。
6. **调试面板**：`?debug=1` 时显示实时数据（gap/velocity/状态机/帧率/固定步数/规则命中）。
7. **验收钩子**：每个文件暴露 `window.__DBG`，至少含 `ready: true`、`snapshot()`、`reset()` 及各自规格中指定的注入点。
8. **字体**：`"PingFang SC","Microsoft YaHei","Noto Sans SC",system-ui,sans-serif`；canvas 绘制中文同样显式设置。
9. **视觉**：深底 `#0b0d12`；危险 `#ff3b4e`、正向 `#38d39f`、冷侧 `#4aa8ff`、暖侧 `#ffb02e`。
10. **HUD/结束页**：按钮和数值用 DOM 覆盖层，不用 canvas 画按钮。结束页结构：主数字 → 一行副指标 → 主按钮「再来一局」→ 次按钮「返回入口」。禁止长文案。
11. **尺寸**：单文件 < 120 KB（G4 放宽到 200 KB）。
12. **移动端**：CSS 高度用 `100%` 而非 `100vh`，用 `innerHeight` 驱动 `resize()`；按钮热区 ≥ 44 px。

---

## 4. 提交与协作

- 分支：`main` 常绿；作品分支 `feat/g1-line` … `feat/g6-favor`；`--no-ff` 合并。
- 提交前缀：`chore:` `docs:` `feat(gN):` `tune(gN):` `fix(gN):` `test(gN):` `merge:`。
- 每作品至少 3 次提交：`feat`（机制）→ `tune`（参数）→ `fix`（验收缺陷）。
- 禁止 `--amend`、`--force`、`--no-verify`。
- 缺陷单发 `SendMessage` 给文件所有者，格式：`[gN][严重度] 复现步骤 → 期望 / 实际 → 截图路径`。
