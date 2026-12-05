# 验收矩阵与调试钩子

> **范围说明**：第 1–5 节是 v0.2 六作的验收记录。六作已冻结，其脚本（`qa.mjs` /
> `qa-visual.mjs` / `verify-levels.mjs` 等）已移入本地 `history/tools/`，不随仓库分发；
> 这些内容保留为历史口径。当前随仓库维护的是 **《夜航》验收**（第 6 节起，74 条）。

## v0.2 视觉与玩法检查（V1–V8）

| # | 检查项 | 判据 | 工具 |
|---|---|---|---|
| V1 | 缩略图辨识 | 200px 宽、打乱顺序后 6/6 认对 | `tools/qa-visual.mjs` 生成 + 人工 |
| V2 | 皮肤指纹 | 任意两作不得"底色 ΔE<12 且 强调色 ΔE<12"（见下） | `tools/qa-visual.mjs` |
| V3 | 竖屏无空白带 | 非平坦行包围盒 / 48 行 ≥ 0.70 | `tools/qa-visual.mjs` |
| V4 | 动效存在 | 注入事件后全画布稀疏像素差分 > 0.02% | `tools/qa-motion.mjs` |
| V5 | 新玩法断言 | G1 nearMiss / G2 星级 / G3 hold / G4 导出 / G5 hold / G6 回礼 | `tools/qa-v02.mjs` |
| V6 | 机制回归 | v1.0 原有断言全部不回归 | `tools/qa-mechanics.mjs` |
| V7 | 关卡回归 | 8 关全 PASS，禁用借力后不可达 | `tools/verify-levels.mjs` |
| V8 | 性能 | `?debug=1` 面板单帧 ≤8ms | 人工读数 |

`docs/shots/v02-thumbs/` 存放 V1 用的 200px 缩略图；`v02-*.png` 为 375×667 验收图。

### 方案一致性审计（`tools/qa-spec.mjs`）

V1–V8 只断言"新玩法存在"，不保证方案 `webgame-v0.2-full.md` 各节"验收点"的**判据本身**成立。
`qa-spec.mjs` 逐条对齐方案里的 28 条验收点（G1 5 / G2 4 / G3 4 / G4 5 / G5 5 / G6 5），
其中 27 项由脚本断言；其余由 `verify-levels`（G2 八关）、`qa-visual`（G2/G5 竖屏占比）、
`qa-motion`（G3 切边转场）覆盖，最后 8 项为纯画面判据，用截图逐一确认。

已自动化并纳入 `qa-all.sh`：

| 作品 | 断言 |
|---|---|
| G1 | 阶段切换 A/f 连续（相对跳变 <0.5%）、三段振幅递增、倍率档位合法、近失手受控 +1、硬模式 `hard=true` 且振幅 ×1.25 |
| G2 | 失败后给出 `差 N px`（pred.land=false 时 diff>0）、三星存档刷新保留 |
| G3 | 长按阈值 0.35s、长按成功清除不进积压、0.2s 松手转积压、喘息窗口 spawnTimer 冻结 |
| G4 | 三档笔触对同一笔迹给出相同标签、导出 PNG 尺寸 800×1400 |
| G5 | 长按提前 0.2s 松手 = MISS、准时松手 = 命中、练习模式红点数 0、普通模式 >0 |
| G6 | 关联转折使关联者 cd +1 且不叠加、转折刷新后仍在、回礼不减少人情 |

仅能人眼判定的 8 项，已用截图逐一确认：
- G1 缩略图"黄黑警戒带 + 红电弧"；`gap<25` 泛红（实测红通道 +25、红色主导像素 17%→52%）。
- G3 活跃侧三重编码（更亮底色 + 扫掠扫描带 + REC/LIVE）。
- G4 纸感、竖排宋体标签、朱红印章；G6 6 行账目一屏可见。


### 两处判据的修订理由

**V2 从"平均色两两 ΔE>20"改为"皮肤指纹"。** 原判据取"非背景像素的平均色"，会把每作的
强调色平均掉：G2 是青蓝网格 + 琥珀标注，G5 是青色轨道 + 品红标题，两者的均值都塌成深蓝
（实测 ΔE 仅 10.8），于是把两套肉眼明显不同的皮判成雷同。现改为分离度量——底色与
"去灰后的彩色像素均值"必须至少有一项拉开，只有两者同时接近才算共用一套皮。

**V3 从"非背景像素行占比"改为"非平坦行包围盒"。** 原判据把"背景色"当空白，而 G4 的宣纸
与 G6 的纸底本身就是满幅内容，G5 的轨道又极暗，于是 G4/G5 被误判为 17%/8%。新判据按行统计
"该行是否只含单一量化色"，纯色带（信箱边、死黑）才算出局，再取首末内容行的包围盒占屏高。
这样度量的正是原始缺陷本身——"画面被挤成横带、上下留大片空白"。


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
| A8 | 体积 | 单文件 <180 KB（G4 <200 KB） | `tools/preflight.mjs` |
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
cd <仓库根目录>
node tools/preflight.mjs
node tools/verify-levels.mjs
node tools/qa.mjs                    # 通用 A1–A4 + 双视口截图
node tools/qa.mjs g1-line.html       # 单文件
```

依赖：Node 22+（全局 `WebSocket` / `fetch`）、本机 Chrome 或 Edge。无需 npm install。

## 证据

截图落盘于 `docs/shots/<文件名>.png` 与 `docs/shots/<文件名>-mobile.png`，随仓库提交。

落盘是显式动作：验收脚本默认只跑断言、不写文件（`SHOTS` 未置位时跳过），
需要重新归档证据时执行 `SHOTS=1 sh tools/qa-all.sh`。
`voyage-*` 固定种子与 `freeze` 时间；实测 25 张中 24 张连跑两次逐字节一致，
`voyage-big-wave-warn.png` 可能落在浪峰动画的相邻两帧之一（已知，允许 1 帧差）。

---

## 《夜航》验收（`tools/qa-voyage.mjs`，74 条）

六作的验收口径见上；《夜航》是独立作品，断言单独成文件，全部纳入 `qa-all.sh`。

### 自动化断言

| 组 | 断言 | 判据 |
|---|---|---|
| A0 | `__DBG` 就绪 / 零外链 / 无 JS 错误 | 加载 500 ms 后可用；源码无 `src\|href="//`；`Runtime.exceptionThrown` 为空 |
| V1 | 0 m 只有掌舵有效 | 航道区点击不改变 `speed`（误差 <1e-6） |
| V2 | 300 m 解锁划桨（调试入口） | `__DBG.normalPaddle(true)` 后点击改变 `speed` |
| V2b | 按住加速越巡航并耗水 | 1 s 后 `speed>12` 且 `water<100` |
| V2c | 礁石是世界固定站位 | 1 s 后同一礁石 `s` 不变、相对距离缩小 |
| V3 | 1100 m 解锁压舱 | 大浪亮起按压后 `pitch` 改变 |
| V4 | 1900 m 解锁瞭望 | 左右点击分别得到 `lookSide = L / R` |
| V5 | 淡水归零 30 s 失败 | `result` 含"漂流" |
| V6 | 船体归零立即失败 | 单帧内进入 `result`，含"沉没" |
| V7 | 满舱上限 60 | `waterMax = 100 − 5×8` |
| V8 | 五段 BPM | `84/96/108/120/132` |
| V9 | 划桨判定窗（调试入口） | 拍上 +1.2 / 反拍 −0.5 / 62.5 ms 近拍 +1.2 |
| V10 | 大浪抬艏用速度换安全 | 大浪来时抬艏 20 s 剩余船体 > 不抬艏 |
| V11 | 张力收绳 | 挂钩后指针留在绿区，货物 +1 |
| V12 | 护盾先承伤 | 撞礁后盾 −1、心不变；再撞心 −1 |
| V13 | 暂停冻结航程 | `paused=true` 且 1 s 后 `dist` 不变 |
| V14 | 开局 S1 引导可跳过 | 引导存在且跳过立即消失 |
| V15 | 按钮逐步出现 | S2 无 / S3 压舱 / S4 瞭望 |
| V16 | 六种海山网格可用 | 6 个网格 count>0、包围盒有限 |
| V17 | 点亮光点生成货箱 | `lookHits=1` 且 `crates=1` |
| V18 | 六种海山随机分布 | 一次航行内障碍与远山各出现 ≥5 种 `variant` |
| V19 | 150 m 弹加速引导 | 越过 150 m 时 `guide.key='throttle'` |
| V20 | 货箱引导先于首箱 | 420–470 m 之间弹 `crate`，首箱站位 ≥470 m |
| V21 | 船区短按划桨、长按不误触（调试入口） | 短按水 −0.08；320 ms 长按水不变 |
| V22 | 划桨非常驻、低速触发 | 速度 12 跑 2 s 无事件；降到 5 跑 2.7 s 后进入 `state=paddle` |
| V23 | 四种四轨谱面可用 | 强制 `tap/hold/slide/double` 均能弹出 |
| V24 | 划桨完成收起并冷却 | 命中 4 个音符后回到 playing、`speed≈12`、`paddleCool>0` |
| V25 | Hold 长条完成 | 按住到尾并补足音符后收起、速度回巡航 |
| V26 | 海盗交货放行 | 复仇题选交 2 货：`cargo 3→1`、有结果文本、2 s 后回到 playing |
| V27 | 海盗拒绝上 debuff | 选项带 debuff 时 `debuffs` 出现 30 s 计时 |
| V28 | debuff 到期清除 | `tick(0.2)` 后 `fog=0` |
| V29 | 小浪无效、大浪预警可抬艏 | 小浪 `ballastT=0`；大浪 `waveWarn>0` 且按键后 `ballastT=0.7` |
| V30 | 大浪漏按进水 | 大浪浪峰未抬艏，`hull 5→4` |
| V31 | 本地背景乐与音效总线 | `<audio>` 指向 `assets/pirates-march.mp3`；音效总线增益低于主输出 |
| V31b | 终点亮灯灯塔建模 | 灯塔网格存在、站位在 3000 m 之后，临近终点光晕点亮 |
| V31c | 速度越快背景乐越响 | 8 m/s 音量 < 12 m/s < 17 m/s（约 0.39 / 0.46 / 0.64） |
| V31d | 划桨四型洗牌轮询 | 教学 `tap/hold/slide/double` 各一次；之后每轮四种齐全，且相邻两次不同型 |
| V32 | 撞礁降速并强制补桨 | 速度 ×0.55，`slowT>0`，下一帧弹出划桨事件 |
| V33 | 划桨与海盗不叠弹 | `state=paddle` 期间 `openPirate()` 被拒绝 |
| V34 | 海盗题库扩充且随机 | 题库 20 题，12 次抽样至少 3 种不同题面/选项序 |
| V35 | 资源不足置灰且不扣 | 只有 1 货时“交 2 货”不可用，点选后资源不变 |
| V36 | Double 两连音 | 相邻音符间隔 0.3 s，且无同时双押 |
| V37 | 划桨失败降速 | 失败后 `slowT>0` 且速度 <8 m/s |
| V38 | 漏光不扣血、左侧起雾 | 漏掉左光点后 `hull` 不变、`fogL>0` |
| V39 | 点亮减雾 | 点亮左侧后总雾 −0.25、左侧雾 −1.0 |
| V40 | 划桨模态冻结航行 | 进入 `state=paddle` 后 `tick(2)`，`dist` 不变 |
| V41 | HJKL 四键可完成 | 真实键盘事件命中四条轨道，完成后回巡航 |
| V42 | 鼠标四列命中且不误收绳 | 触摸四列完成；划桨时点货箱不触发 `reel` |
| V43 | Hold 提前松手失败 | 长条判 `miss`，结束后 `slowT>0` |
| V44 | Slide / Double 可完成 | 相邻两列、两连音均能命中 4 个并回巡航 |
| V45 | 恢复缓冲 | 成功后 `resumeInvuln≈1.2 s` 且速度回 12 |
| V46 | 浓雾可驱散 | debuff 期间瞭望仍减雾 ≥0.2；debuff 结束后自然清到 0 |
| V47 | 货物容量与密度 | 容量 5；海面同时未挂钩货箱 ≤2 |
| V48 | 全程引导序列 | 一次连续航行中 `steer→throttle→paddle→crate→ballast→pirate→look→all` 八张按序弹出；压舱卡在离港后（>1100 m）、海盗卡在遭遇前 120 m |
| V70 | `?seed=N` 入口生效 | 带 `?seed=11` 加载并开局后 `snapshot().urlSeed=11`，随机源不再混入 `Date.now()` |
| V70b | 同种子礁石序列一致 | 两次独立加载 `?seed=11`、`setDist(900)+tick(2.5)` 后 `reefInfo()` 逐项相同（当前 13 座） |
| V70c | 同种子货箱序列一致 | 两次独立加载后推进到约 609 m，`crateInfo()` 逐项相同（首箱 `s=670`） |
| P1 | 60 s 连续航行 | 无崩溃，`dist > 0` |
| P2 | 1100 m 港口触发 | `state = port` |
| P3 | 3000 m 到港结算 | `result = 抵达` |
| P4 | 真实触摸 | 拖拽掌舵 `x` 位移 >50 px；"再出航"按钮命中 |
| §9.2 | 五段天色可辨 | 天光带两两 CIEDE2000 距离 **ΔE > 20**（当前 26.7） |
| §9.2 | 五段主体占比 | 非平坦行包围盒 / 画高 **≥ 0.65**（当前 1.00） |
| §9.2 | 截图落盘 | 五段 + 标题 + 手势 + 游戏态 + 段内游玩态 + 压舱排水 + 瞭望光束 + 四轨划桨四型 + 大浪预警 + 海盗问答 + 迷雾 + 港口/结算 + 拼图，共 25 张，24 张逐字节可复现；大浪预警图允许相邻动画帧差异 |
| §9.3 | 单帧 P95 | 逻辑帧 **< 8 ms**（当前 0.10 ms） |
| §4.2 | 对象池上限 | parts ≤ 200、reefs ≤ 24、lights ≤ 12 |
| F1 | WebGL2 缺失时不报错 | 文档创建前劫持 `getContext`，webgl/webgl2 返回 `null` 后重载，`__DBG` 仍就绪且新增异常 0 |
| F2 | 回退路径可玩 | 同一无 WebGL2 页面里 `start + tick` 后 `state = playing`、`dist > 0`（能玩，不只是能显示） |
| A1 | 全程无 JS 错误 | 结束时异常列表为空（含回退页） |

### 三维渲染专项（人工 + 脚本）

| 项 | 判据 | 证据 |
|---|---|---|
| WebGL2 可用 | 无头 SwiftShader 下 `getContext('webgl2')` 非空 | `--disable-gpu` 启动仍可用 |
| 2D 回退 | 禁用 `getContext('webgl2')` 后零错误且可玩 | 自动断言 F1/F2 + `docs/shots/voyage-fallback2d.png` |
| 五段可辨 | 见 `voyage-contact.png` 横向对比 | 暖橙 / 蓝夜 / 月华 / 雾灰 / 风暴黑 |
| 渲染耗时 | headless 纯 CPU 光栅化 p50 17.3 ms；真机 GPU 远低于此 | 另加 0.62–1.0 自适应降采样兜底 |
| 坐标一致 | 屏幕坐标反投影后与碰撞判定同位 | `screenToWater()` 与相机投影严格互逆 |

### 证据

`docs/shots/voyage-*.png` 共 25 张，**全部由 `qa-voyage.mjs` 生成**（24 张逐字节可复现，`big-wave-warn` 允许 1 帧动画差异）：
`S1`–`S5` 为确定性天色帧（暂停 + 清实体），`*-play` 为含礁石/光点的真实游戏态，
`contact` 为五段横向对比（由 S1–S5 现场合成），`ballast-drain`/`look-beam` 为动效 6/8 的抓帧证据，
`paddle-tap`/`paddle-hold`/`paddle-slide`/`paddle-double` 为 v3.4 四轨模态抓帧（`paddle-event` 为 Tap 兼容名），
`big-wave-warn`/`pirate`/`fog` 为 v3.2–v3.3 机制的抓帧证据，`fallback2d` 为无 WebGL2 的回退画面，
`title`/`hint`/`port`/`result` 为各界面。

> 截图的随机世界必须由 `seed()` 决定，而 `setDist()` 在 `title` 态会调 `startRun()`
> 用 `Date.now()` 重新播种——因此固定种子的正确顺序是 **`reset(); start(); seed(n); setDist(m)`**。
> 漏掉 `start()` 会让港口/结算两张图每轮都不一样（该缺陷已修，见 `docs/WORKLOG.md`）。

### §9.4 固定种子入口（`?seed=N`）

- 入口：启动时读 `new URLSearchParams(location.search).get('seed')`；存在则 `startRun()` 用它播种，
  不再混入 `Date.now()`；缺省行为完全不变。只替换随机源，不改任何玩法数值。
- 边界：固定种子保证**世界序列一致**（礁石、货箱、海盗题），不保证录制逐帧一致——真实时间步进与
  真实输入的事件时序不受种子控制，也不应为此改写主循环。
- 录制侧：`node tools/record-voyage-demo-hq.mjs <输出> --seed=11` 只把参数拼到 URL，机器人逻辑零改动。
- 调试钩子 `__DBG.seed(n)` 仍属写状态，演示录制禁用；`snapshot()` 暴露只读的 `seed` / `urlSeed` 供断言。
