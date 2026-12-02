# 验收矩阵与调试钩子

## v0.2 视觉与玩法检查（V1–V8）

| # | 检查项 | 判据 | 工具 |
|---|---|---|---|
| V1 | 缩略图辨识 | 200px 宽、去文字、打乱顺序后 6/6 认对 | `tools/qa-visual.mjs` 生成 + 人工 |
| V2 | 墨色分离 | 六作品非背景像素平均色两两 ΔE > 20（比较墨色，不是底色） | `tools/qa-visual.mjs` |
| V3 | 竖屏占比 | 主体内容行 / 24 行 ≥ 0.65（G2 ≥0.45、G5 ≥0.70） | `tools/qa-visual.mjs` |
| V4 | 动效存在 | 注入事件后连续 3 帧像素差 > 阈值 | 人工 + CDP |
| V5 | 新玩法断言 | G1 nearMiss / G2 星级 / G3 hold / G4 导出 / G5 hold / G6 回礼 | `tools/qa-mechanics.mjs` 扩展 |
| V6 | 机制回归 | v1.0 原有断言全部不回归 | `tools/qa-mechanics.mjs` |
| V7 | 关卡回归 | 8 关全 PASS，禁用借力后不可达 | `tools/verify-levels.mjs` |
| V8 | 性能 | `?debug=1` 面板单帧 ≤8ms | 人工读数 |

`docs/shots/v02-thumbs/` 存放 V1 用的 200px 缩略图；`v02-*.png` 为 375×667 验收图。

## 通用检查（A1–A8）

| # | 检查项 | 判据 | 工具 |
|---|---|---|---|
| A1 | 加载无错误 | console error = 0，pageerror = 0 | `tools/qa.mjs` + CDP |
| A2 | 零外部请求 | 无 `http(s)://` 的 `src`/`href`、`@import`、`url(http)` | `tools/preflight.mjs` |
| A3 | 3 秒内可交互 | `<3s` 内 `window.__DBG.ready === true` | `tools/qa.mjs` |
| A4 | 触摸不滚动 | 模拟 touch 序列后 `scrollY` 不变 | `tools/qa.mjs` |
| A5 | 机制成立 | 见下方各作品判据 | CDP 注入 + `__DBG` 断言 |
| A6 | 结束与重开 | 触发结束 → 结束页可见 → 点「再来一局」→ 状态归零 | CDP |
| A7 | 响应式 | 375×667 与 1280×800 两视口无溢出，按钮 ≥44px | CDP 截图 |
| A8 | 体积 | 单文件 <120 KB（G4 <200 KB） | `tools/preflight.mjs` |
| A9 | 关卡可解性 | `node tools/verify-levels.mjs` 全绿 | 仅 G2 |
| A10 | 持久化 | 刷新后状态保留 | 仅 G6 |

## 调试钩子契约

每个文件必须暴露 `window.__DBG`，至少包含 `ready: true`、`snapshot()`、`reset()`，以及下列专属方法：

| 作品 | 专属钩子 | 关键断言 |
|---|---|---|
| G1 | `setHolding(bool)`、`kill()` | 松手后 `gap` 先减后增（过冲）；`kill()` 后结束页显示秒数 |
| G2 | `loadLevel(n)`、`teleport(x,y)`、`setInput({left,right,jump})` | 直接跳失败；箱子路线通关；`verify-levels.mjs` 全绿 |
| G3 | `forceSwitch()`、`spawn(side,ttl)` | 冻结侧 TTL 不推进；超时 backlog +1；到 8 结束 |
| G4 | `injectStroke(points)`、`lastLabel()`、`strokeCount()` | 快而抖/慢而长/快后骤停三类笔迹得到不同标签 |
| G5 | `judgeAt(dt)` | `dt=0` PERFECT，`dt=0.12` GOOD，`dt=0.3` 无判定；红点误触扣命 |
| G6 | `choose(choice)`、`forceTurn(pid)`、`resetAll()` | 帮后刷新 favor 减少；cd 到 3 触发转折且刷新仍在 |

## 运行方式

```bash
cd C:/Users/TEST2/Documents/PriRea4AcaRes/Web/webgame
node tools/preflight.mjs
node tools/verify-levels.mjs
node tools/qa.mjs                    # 通用 A1–A4 + 双视口截图
node tools/qa.mjs g1-line.html       # 单文件
```

依赖：Node 22+（全局 `WebSocket` / `fetch`）、本机 Chrome 或 Edge。无需 npm install。

## 证据

截图落盘于 `docs/shots/<文件名>.png` 与 `docs/shots/<文件名>-mobile.png`，随仓库提交。
