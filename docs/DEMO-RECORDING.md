# 《夜航》全程通关演示录制：工作过程、技术方法与经验教训

> 本文是 2026-12-05「录一个完整通关视频」任务的完整技术记录。
> 对应交付：`docs/demo/voyage-full-run.mp4`（3:04，183.95 s，374×666 @20 fps，27 MB），
> 录制工具：`tools/record-voyage-demo.mjs`，辅助探针：`tools/probe-steer.mjs`。
>
> **v2 重录（同日，高清 + 原声 + 收绳修复）见 §11**：
> `docs/demo/voyage-full-run-v3.5-hq.mp4`（185.4 s，750×1334 @30 fps，124 MB，带音轨），
> 工具 `tools/record-voyage-demo-hq.mjs`。v1 交付与文档保留不动。
> v1 的录制脚本 `record-voyage-demo.mjs` 与探针 `probe-steer.mjs` 已移入本地
> `history/legacy/`（不随仓库分发）；文中 v1 命令仅作历史复现记录，现行入口是 v2。
> 游戏规则与版本的唯一真源仍是 `docs/DESIGN-voyage.md`；本文只记录录制任务本身。

---

## 0. 结论先行

| 项 | 结果 |
|---|---|
| 视频 | `docs/demo/voyage-full-run.mp4`，183.95 s / 27 MB / H.264 yuv420p / 20 fps |
| 内容 | 从点标题起航到 3000 m「抵达」结算画面（片尾可见"抵达 / 货物 0 / 淡水 67 / 再出航"） |
| 操作质量 | **零撞礁、满血 5 心**；油门全程拉满，主巡航 18 m/s，抵达时淡水 67/100 |
| 作弊边界 | 所有游戏操作均为真实触摸/键盘事件；`__DBG` 仅以只读方式充当"眼睛"，不改任何状态 |
| 复现 | `node tools/record-voyage-demo.mjs [输出.mp4]`，零 npm 依赖，需本机 Chrome/Edge 与 ffmpeg |
| 提交 | `81062ab`（工具 + 视频 + WORKLOG），未推送远端 |

录制期间，正式游戏代码（`voyage.html`）**未作任何修改**；本任务只新增工具和文档。

---

## 1. 任务目标与约束

1. 录制一段完整通关视频，**至少玩到遇见灯塔之后**（实际录到 3000 m 抵达结算画面）。
2. **尽可能拉满油门**以缩短视频时长（实际以 18 m/s 上限为主，全程约 3 分钟）。
3. **像真人真实操作一样，不可以作弊**：不得调用 `setDist`、`setRes`、`noReef`、`pause`、`seed`、`guideSkip` 等写状态钩子，不得给无敌/无限资源。
4. 视频要能直接用于功能演示：引导、划桨、压舱、瞭望、海盗、港口等机制都要真实触发。

约束 3 是本次实现的核心设计边界：机器人必须像玩家一样**看屏幕、做决策、发输入**，调试接口只用来读取"屏幕上本来就能看到的信息"。

---

## 2. 系统架构

```text
Chrome/Edge（真实游戏循环，60 Hz 固定步长）
   │
   ├── 真实输入层  Input.dispatchTouchEvent / Input.dispatchKeyEvent
   │                点标题 / 跳引导 / W / A·D / S / Q·E / 点货箱 / HJKL / 1·2·3 / 点离港 / Esc
   │
   ├── 只读"视力"  __DBG.snapshot / reefInfo / lightInfo / crateInfo / paddleNotes
   │                （仅读取，等价于看屏幕；不写状态、不推进模拟）
   │
   └── 录制层      Page.startScreencast → JPEG 帧 + 墙钟时间戳 → ffmpeg → MP4
```

三个关键点：

- **不调用 `__DBG.tick()`**：游戏由真实 rAF 驱动，模拟时间就是墙钟时间。
- **状态与输入分离**：机器人维护"期望按键状态"，每帧与真实输入调和（见 §5.1）。
- **决策与录制解耦**：机器人只管操作，录屏通过 CDP 独立取帧；两者都走同一个 CDP WebSocket。

浏览器由 `tools/cdp.mjs` 的 `launchBrowser()` 启动：headless-new、`--disable-gpu`（WebGL2 走 SwiftShader 软件渲染）、`--mute-audio`、375×667 移动视口、deviceScaleFactor=2。

---

## 3. 真实输入映射

| 游戏机制 | 真实输入 | 游戏侧处理 |
|---|---|---|
| 起航 | 点画布（id 60 触摸） | `pointerdown` → `startRun()` |
| 跳过引导 | 引导出现 0.5 s 后点任意处 | `endGuide()` |
| 油门拉满 | `KeyW` 按住（心跳重发） | `keyThrottle=true` → `speed` 推向 18 m/s，耗水 0.2/s |
| 掌舵 | `KeyA` / `KeyD` | `kx = 右-左`，260 px/s，船 x 限制在 [24,351] |
| 压舱抬艏 | `KeyS` 按一下 | `ballastPress()`：抬艏 0.7 s，冷却 1.2 s |
| 瞭望 | `KeyQ` / `KeyE` | `lookout('L'/'R')` |
| 收绳 | 点货箱按住/松开（id 91 触摸） | `tryHook()`（30 px 内、D≤22、横向差≤2.6 m）→ 指针留绿区累计 |
| 四轨划桨 | `KeyH/KeyJ/KeyK/KeyL` | 音符到判定线时按对应列；长条按住到尾 |
| 海盗问答 | `Digit1/2/3` | `pirateChoose(i)` |
| 离港 | 点 (187,455) | `portTap()` → `leavePort()` |
| 恢复暂停 | `Escape` | 页面 blur 自动暂停后由真人按 Esc 恢复 |

说明：机器人**没有**使用 `Space`、`KeyF` 或航道点击划桨——那些是旧版/调试路径；v3.4 起生产划桨是暂停式四轨模态，HJKL 是正解。

---

## 4. 只读"视力"接口

每帧只发**一次** `Runtime.evaluate`，把四项信息打包回来（分次取会把决策周期拖到 300–400 ms）：

```js
JSON.stringify({
  s: __DBG.snapshot(),      // dist/speed/water/hull/cargo/fog/bigWave/waveWarn/
                            // ballastCool/paddleEv/pirate.opts/result/paused...
  reefs: __DBG.reefInfo(),   // s(世界站位), X(米), hw, decor, passed
  crates: __DBG.crateInfo(), // s, X, D, x/y(屏幕), needle, bandPos, bandH, hooked
  lights: __DBG.lightInfo()  // s, side, lit
})
```

划桨模态内部另用 `__DBG.paddleNotes()` 读取 `{lane, time, type, dur, state}` 谱面。

这些信息全部是"屏幕上看得见的东西"：礁石位置与轮廓、货箱与张力指针、光点方向、节拍音符、海盗选项、资源数值。没有读取隐藏状态来走捷径，更没有写入。

---

## 5. 关键技术与算法

### 5.1 按键调和：心跳重按 + 反向键释放

两个独立陷阱叠加曾导致前两次录制沉没：

1. `startGuide()` / `startPaddleEvent()` / `openPirate()` 都会调用 `clearKeys()`。一次性的 `keyDown` 会被清掉，之后油门与掌舵全部失效。
2. 掌舵是 `kx = (右?1:0) - (左?1:0)`。只按新方向而不松开旧方向 → `kx=0`，船**冻结在墙边等撞**。

最终实现为"期望态 + 每帧调和"：

```js
const syncHeld = async () => {
  if (steerKey !== 1 && held.A) { await keyUp('KeyA', 65); held.A = false; }
  if (steerKey !== 2 && held.D) { await keyUp('KeyD', 68); held.D = false; }
  if (steerKey === 1) { await keyDown('KeyA', 65); held.A = true; }
  if (steerKey === 2) { await keyDown('KeyD', 68); held.D = true; }
  if (throttle) await keyDown('KeyW', 87);   // W 心跳重按，抗 clearKeys
};
```

### 5.2 掌舵决策：按到达顺序逐个避礁

坐标换算：横向米 → 像素 `toPx(m) = 187 + m / 3.918 * 187`；可行驶像素范围 [24,351]，候选采样点取 [30,345] 步长 21。

- 碰撞判定为 `|R.X - shipX_m| < R.hw + 0.45`，换算约 21.5 px；决策带留 26 px 边距。
- 只看 **30 m 内**（18 m/s 下约 1.7 s）的礁石；更远的等进入窗口再处理。
- 按 `rel = R.s - dist` 升序（即到达时间）排序；**只逃"最早到达且包含船"的那一条带**：就近边缘，靠墙时换另一侧。
- 若最早到达的带不包含船，即使后面某条带包含船也先保持——在后续带变成"最早"时再逃。礁石纵向间距 ≥18 m（约 1 s），足够两次变道。

这个"顺序逃生"是反复试错后的结论。曾尝试"同时避开 30 m 内所有带"与"只逃最近的带"，前者在多礁连排时无解而放弃转向，后者会在两条带间来回振荡撞礁；根因是**不同到达时间的礁石不需要同时避开**，提前横穿晚到的带是安全的。

收绳期间船横向被缆绳限制在挂钩点 ±1.9 m，决策目标被钳制在该走廊内；除非 16 m 内有礁石才放开限制（绳断不扣血，撞礁才扣血）。

### 5.3 收绳控制

挂上钩后，指针按住时上升、松开时下降，绿区 `|needle - bandPos| < bandH/2`。控制律沿用 QA 的 `reelBot`：

```text
needle >= bandPos + bandH*0.18  → 松手
needle <  bandPos + bandH*0.18  → 按住
```

在绿区累计 0.8–1.4 s 即 `+1 货`。机器人还会在无紧迫礁石时向可挂钩的货箱横向靠拢（真人也会顺手捞一把）。

### 5.4 大浪压舱：时序推导

这是本次最隐蔽的一个坑，值得完整推导。

游戏侧事实：

- 每 4 浪 1 大浪；预警 `waveWarn` 从 0.9 s 开始倒数。
- `ballastPress()`：`ballastT = 0.7`（抬艏持续 0.7 s）、`cool = 1.2`，并把 `waveWarn = 0`、`warned = false`。
- 因为 `warned` 被复位，下一帧预警**重新触发**，`waveWarn` 回到 0.9。因此 `waveWarn` 在按压后不再等于"到浪峰的时间"，但**浪峰绝对时刻不变**。
- 进水判定：`(seg===2 || seg===4) && waveSin > 0.93 && pitch < -15°`。`waveSin>0.93` 对应浪峰前后约 ±0.21 s。
- 大浪浪高 18°，抬艏 12°：抬艏期间 `pitch = 基础摇摆 ±6° - 18° + 12° ∈ [-12°,0]`，不会进水；抬艏结束后可能跌破 -15°。

因此，按压时点 `c` 必须满足：

```text
抬艏覆盖 [浪峰-0.21, 浪峰+0.21]
浪峰 ≈ 按压后 c + 0.21（判定窗右端）
c + 0.21 ≤ 0.7  →  c ≤ 0.49
```

取安全边界 **c ≤ 0.45**。实测黑匣子印证：`ww=0.27, bt=0.07` 时仍在浪峰前，0.1 s 后抬艏归零而进水；改为 0.45 后 S3/S5 全程 5 心无伤。

### 5.5 四轨划桨驱动

划桨模态中船冻结（`step()` 只推进 `stepPaddleEvent()`）。驱动逻辑：

- 轮询 `paddleNotes` 与事件时间 `t`；
- 非长条音符：`t ∈ [note.time-0.01, note.time+0.17]` 时按下对应列键，40 ms 后松开；
- 长条：`|t-note.time| ≤ 0.16` 时按下，`t ≥ note.time+dur-0.04` 时松开（留 0.04 s 防止提前松手判 miss）；
- 20 s 模态超时兜底；若页面 blur 自动暂停，用 `Escape` 恢复后继续。

### 5.6 海盗应答

按 `snapshot.pirate.opts` 的 `on`（资源是否够）与 `debuff` 字段评分：

1. 优先无代价选项（标签不含"交/给"且无 debuff）；
2. 其次按 货 → 盾 → 水 的顺序付得起就付；
3. 最后才选 debuff 选项。

用 `Digit1/2/3` 真实按键选择；两次遭遇（1500 m、约 2730 m）均正常放行。

### 5.7 主循环节奏与状态分发

```text
world() 批量取态 → 状态分发（title/guide/paddle/pirate/port/playing/result）
  playing: 油门调和 → 货箱 → 转向 → 压舱 → 瞭望
  result:  若 result==='抵达'，停留 3.3 s 再停录（保证片尾结算画面入镜）
  每轮 sleep 40 ms；全局 480 s 超时兜底
```

---

## 6. 录制与合成链路

### 6.1 取帧

```js
Page.startScreencast({ format:'jpeg', quality:55, maxWidth:600, maxHeight:1080, everyFrame:true })
```

每收到 `Page.screencastFrame`：立即 `Page.screencastFrameAck(sessionId)`，把 JPEG 写入临时目录，并记录 `{i, t: Date.now()-t0, file}` 到 manifest。实际帧尺寸由浏览器决定（本片 374×666）。

**看门狗**：screencast 偶发停止推帧（ack 会话失效/合成器停摆）。每 1.5 s 检查，若 3 s 无新帧则 `stopScreencast` → 300 ms 后 `startScreencast`。计时器必须 `.unref()`，否则 Node 进程在任务完成后仍被计时器挂住不退出（曾因此白等 18 分钟）。

### 6.2 合成：被推翻的方案与最终方案

**方案 A（失败）**：`ffmpeg -f concat -i list.ffconcat -r 20 ...`，用每帧 `duration` 描述墙钟间隔。manifest 跨度 183.9 s，但产物时长 **221.6 s**（1.205 倍慢放）——mjpeg concat 的默认帧率改写了时间轴。校验方式是 `ffprobe` 与片尾抽帧，而不是信任合成脚本打印的时长。

**方案 B（工具现用）**：精确 CFR 帧序列复制。按 20 fps 槽位 `k`，取 `t ≤ k*1000/20` 的最新一帧，复制成 `s_%06d.jpg`；再用 `ffmpeg -framerate 20 -i s_%06d.jpg -c:v libx264 -preset slow -crf 28` 编码。帧数 / 20 = 严格墙钟时长。

**本次交付的视频**在工具改为方案 B 之前录成，因此事后用 `setpts=PTS*0.82978`（=183.9/221.6）校正回实时速度，并以 crf 28 重编码，得到最终 183.95 s / 27 MB 的交付件。工具已改为方案 B，后续重录无需再校正。

### 6.3 交付校验

```bash
ffprobe -v error -show_entries format=duration,size:stream=width,height,r_frame_rate \
  -of default=noprint_wrappers=1 docs/demo/voyage-full-run.mp4
# duration=183.95  size=27988315  374x666  20/1
```

并逐段抽帧人工确认：40 s 为 S2 航行（18 m/s 表盘、5 心），219 s 为雾区，221 s 为「抵达」结算画面。**只看时长数字不足以证明视频正确**。

---

## 7. 调试过程：失败记录与根因

| # | 现象 | 证据 | 根因 | 修复 |
|---|---|---|---|---|
| 1 | 15 s 时速度掉到 9→3、水不降，288 m 沉没 | 日志 `speed=3.0 水=99` | 开局引导 `clearKeys()` 清掉一次性的 W/A/D | 每帧心跳重按 |
| 2 | 船钉在墙边不动，5 次撞礁，259 m 沉没 | 黑匣子 `x=351 tgt=219 key=1` 持续 1 s 不动 | 换向未 `keyUp` 反向键 → `kx=0` | 完整按键调和（先松反向，再按目标） |
| 3 | 每约 190 m 撞一次，877 m 沉没 | 黑匣子显示"同时安全点"无解、决策来回振荡 | 决策周期 300–400 ms + 同时避让全部礁石导致放弃转向 | 单次批量取态 + 到达序逐个避礁 |
| 4 | 只在 S3/S5 固定间隔掉心，2949 m 沉没 | 掉心位置均在礁石带外、压舱已按 | 按得太早（ww≈0.9），抬艏在浪峰前结束 | 改为 `ww ≤ 0.7` |
| 5 | 仍有 4 次掉心，位置同上 | 遥测 `ww=0.27 bt=0.07`，浪峰在窗口尾部 | `waveWarn` 重置导致浪峰落在按压后约 ww+0.21 s | 改为 `ww ≤ 0.45`，覆盖 ±0.21 s 判定窗 |
| 6 | CDP 异常 `Must send a TouchStart first` 中断录制 | 掉心后紧接着异常 | `touchEnd []` 释放全部触摸，把收绳点一起释放；后续定点抬指报错 | 释放统一 `[]` + catch，自愈重按 |
| 7 | 进程 18 分钟不退出 | "完成: …mp4" 已打印但进程仍在 | `drivePaddle()` 无超时 + blur 自动暂停；看门狗 `setInterval` 未 unref | 20 s 模态超时 + Esc 恢复 + `unref()` |
| 8 | 误判"片尾冻结" | 183 s 抽帧显示 2440 m | 实际是 concat 时间轴拉伸 1.205 倍，183 s 视频时间对应 152 s 墙钟 | 抽真正末尾（221 s）帧，确认抵达画面；改用精确 CFR 合成 |

最终一次完整运行：`结果: 抵达 · 撞礁0 次`，全程 5 心，日志在 180 s 时 `dist=2995`。

---

## 8. 可复用经验教训

### 8.1 真实输入型机器人

1. **按键是状态不是事件**：游戏内部会主动清键（`clearKeys`），一次性 keyDown 不可靠；维护期望态并每帧调和。
2. **多方向输入必须显式互斥**：只按不松会产生 `L && R` 的零向量，表现为"机器人失灵"而非"输入无效"。
3. **输入延迟要计入决策裕量**：CDP 往返 + 调和命令会吃掉 0.1–0.3 s；批量读取世界状态、减少每帧往返次数是提升决策频率最有效的手段。
4. **系统提示"按钮亮了"不等于"按早按晚都一样"**：有持续时间的增益技能，要按判定窗反推按压时刻，而不是见到提示就按。

### 8.2 CDP / 录屏

1. `Input.dispatchTouchEvent` 的 `touchEnd.touchPoints` 表示**事件后仍按住的点**；`[]` 释放全部。多指场景必须谨慎，所有释放都加 `catch`。
2. screencast 会停发帧且不一定报错：需要看门狗重启会话；看门狗计时器要 `unref()`。
3. `ffmpeg` concat demuxer 处理 JPEG 序列会改写时间轴；需要严格时长时用帧序列 + `-framerate` 复制。
4. 用 `ffprobe` 与**首尾抽帧**校验视频，不要只信脚本日志。

### 8.3 调试方法

1. **黑匣子优先于猜测**：每次决策写入滚动缓冲，掉心/撞礁时打印前 10 条。正是它区分了"撞礁"与"进水"，并暴露了钉墙不动与抬艏时序。
2. **单机制探针**：`tools/probe-steer.mjs` 把掌舵从完整机器人中剥离，用独立循环 + hull 放大验证算法，快速收敛到零撞礁。
3. **先隔离再合并**：油门、转向、压舱、节拍分别定位，比同时调多个参数有效得多。
4. **区分观测误差与系统故障**：所谓"片尾冻结"实际是时间轴拉伸；先核对时间戳映射再改代码。

### 8.4 作弊边界的工程化

把"只读视力"与"真实输入"分别封装成独立函数，并在脚本头部注释中写明禁用哪些写状态钩子。这样即使后续调参，也不会无意中滑向作弊（例如为了省事直接 `setDist` 跳段）。

---

## 9. 复现步骤与已知限制

### 9.1 复现

```bash
# 需要本机 Chrome/Edge、Node 22+、ffmpeg；无需 npm 安装
node tools/record-voyage-demo.mjs docs/demo/voyage-full-run.mp4

# 校验
ffprobe -v error -show_entries format=duration,size:stream=width,height,r_frame_rate \
  -of default=noprint_wrappers=1 docs/demo/voyage-full-run.mp4
```

普通一轮约 3–4 分钟游戏时间 + 1–2 分钟编码；临时帧目录在系统 temp 下，成功后自动删除，失败时保留供排查。

### 9.2 已知限制

- **货物 0**：机器人会尝试靠近并收绳，但张力控制不稳，最终视频里没有成功装箱（片尾显示"货物 0"）。不影响通关演示，但若需要"满载"画面需改进收绳控制。
- **随机世界**：每轮由 `Date.now()` 播种，礁石分布不同。当前策略在正常种子下可达到零撞礁，但不保证所有种子都完美。
- **无音频**：Chrome 以 `--mute-audio` 启动，MP4 只有画面；游戏 BGM 需在实机演示时另行播放。
- **工具专用**：机器人逻辑针对《夜航》v3.4.1 的按键与 HUD 布局，游戏按键或坐标改动后需同步更新工具。
- **工具已修正但未经再次全程重录**：合成链路改为精确 CFR 后只做了语法检查；交付视频是"事后校正实时速度"的版本，两者等效但实现路径不同。

### 9.3 后续可做的事

1. 用 `crateInfo.needle/bandPos` 加一个带滞回的收绳控制环，让演示出现 `+1货`；
2. 用固定种子录一版可复现的"标准演示"，并另录一版随机种子证明鲁棒性；
3. 加入浏览器音频采集或后期混入 BGM；
4. 把机器人决策抽象成可配置策略（保守/激进），便于演示不同打法。

---

## 10. 文件清单

| 路径 | 作用 |
|---|---|
| `docs/demo/voyage-full-run.mp4` | 交付视频：3:04，零撞礁满血抵达 |
| `tools/record-voyage-demo.mjs` | 一键录制：真实输入机器人 + screencast 录制 + ffmpeg 合成 |
| `tools/probe-steer.mjs` | 掌舵决策离线探针：决策轨迹 + 撞礁回放 |
| `docs/WORKLOG.md` | 2026-12-05 条目：交付摘要与四个技术坑 |
| `docs/DEMO-RECORDING.md` | 本文：完整工作过程、方法、失败记录与经验教训 |

---

## 11. v2 重录（2026-12-05）：高清、原声、收绳修复

### 11.1 交付与结果

| 项 | 结果 |
|---|---|
| 视频 | `docs/demo/voyage-full-run-v3.5-hq.mp4`，185.4 s / 124 MB / **750×1334 @30 fps** |
| 音轨 | AAC 160 kbps，48 kHz 立体声，含游戏 BGM 与全部 WebAudio 音效 |
| 内容 | 标题（停留 1.6 s）→ 五段 → 灯塔 → 「抵达」结算（货物 5 · 淡水 28） |
| 操作质量 | 零撞礁、满血 5 心；**货物 5/5、收绳 0 次绳断**；划桨通过 |
| 工具 | `tools/record-voyage-demo-hq.mjs`（v1 的 `record-voyage-demo.mjs` 保留不动） |
| 作弊边界 | 仍未使用任何写状态钩子；`__GLD.RS` 只调渲染分辨率，不影响玩法与判定 |

这一版针对 v1 的三个交付问题逐一处理：**没声音、画质糊、收绳必断**。

### 11.2 原声：三条路径都不通，最后走音频旁路

v1 用 `--mute-audio` 启动、`Page.startScreencast` 取帧——screencast **本身不含音轨**，
所以 MP4 只能无声。可行的采集点只有页面内部，实际试了三层：

1. **`<audio>.captureStream()`**：`SecurityError: Cannot capture from element with
   cross-origin data`。`file://` 页面里的 `file://` 媒体被当作唯一源，直接否掉。
2. **`MediaElementSource`**：能建节点，但录到的是 **−53 dB 的近似静音**；
   同一段 mp3 原文件是 −18 dB。根因同样是跨源：媒体元素进 WebAudio 后被置零。
   加 `--allow-file-access-from-files` 后电平立刻回到 −18.2 dB。
3. **WebAudio 音效总线**：`master → ac.destination`，需要在不改游戏代码的前提下旁路。

最终方案（`AUDIO_TAP` 注入，在页面脚本之前执行）：

```js
// AudioContext 单例化：游戏 new AudioContext() 拿到同一个 ctx
const Ctor = function(...a){ if(!ctx){ ctx=new Orig(...a); dest=ctx.createMediaStreamDestination(); hook(); } return ctx; };
// 拦截 connect：任何连到 ctx.destination 的节点，同时并联到 dest
AudioNode.prototype.connect = function(t, ...rest){
  const r = oc.call(this, t, ...rest);
  if (t === ctx.destination) oc.call(this, dest);
  return r;
};
// <audio>：首次 play 时接入 MediaElementSource，并用 Gain 复刻元素音量
HTMLMediaElement.prototype.play = function(){ /* src→gain(el.volume)→ctx.destination */ };
```

两个必须知道的细节：

- **`MediaElementSource` 绕过元素自身音量**（实测音量 1.0 与 0.36 录出来一样响），
  所以必须手动插一个 `GainNode` 跟随 `el.volume`，否则录到的 BGM 会比玩家听到的响 9 dB。
- **基于时间戳对齐**：录音在首次交互（页面才创建 AudioContext）时启动，
  `__CAP.startedAt` 与视频 `t0` 同为 `Date.now()`。本片起录偏移 **2347 ms**（开场标题停留 1.6 s + 首次点击），
  合成时用 `adelay=559:all=1,apad` + `-shortest` 补齐到视频长度。

`MediaRecorder` 以 `audio/webm;codecs=opus` / 128 kbps 分片（1 s），
每 10 s 取一次 base64 追加写盘；分片按顺序拼接即为合法 WebM。
最终 `-c:a aac -b:a 160k`。校验：`silencedetect` 只有开头 2.3 s（标题页）静音，全片无断档。

### 11.3 画质：分辨率不是编码问题，是取帧问题

v1 的糊来自三处叠加：

1. **screencast 按 CSS 像素出帧**。视口 375×667、`deviceScaleFactor=2` 时，
   `Page.startScreencast` 仍返回 **375×667**；把 `maxWidth` 设成 750 也不会放大
   （实测输出仍是 375）。所以“更高分辨率”只能靠把**视口本身**改成 750×1334。
2. **三维自适应分辨率在软件渲染下降到 0.62**。`adaptQuality()` 在帧耗时 >15 ms 时
   每 45 帧降 0.12，`--disable-gpu` 下 SwiftShader 很容易触发，3D 只剩 232×413 再拉伸。
3. **编码参数**：q55 JPEG + 20 fps + crf 28。

对应修法：

| 项 | v1 | v2 |
|---|---|---|
| 视口 | 375×667，dsf=2 | **750×1334，dsf=1**（2D 画布原生 750，文字锐利） |
| GPU | `--disable-gpu` | 启用（headless-new 可走真实 GPU） |
| 三维分辨率 | 自适应降到 0.62 | `__GLD.RS.scale=2` 后 `resize`，实测稳定在 2 |
| 帧率/质量 | JPEG q55 / 20 fps / crf 28 | JPEG **q90** / **30 fps** / **crf 26 / preset medium** |
| 结果 | 374×666，1.2 Mbps | **750×1334，5.3 Mbps** |

代价是体积从 27 MB 涨到 123 MB。这是 4 倍像素 + 保留水面高频细节的直接结果；
如需更小，优先降 crf 而不是降分辨率（分辨率决定“清不清”，crf 决定“脏不脏”）。

`--allow-file-access-from-files` 与 GPU 开关通过 `launchBrowser({ gpu, args })`
传入，`tools/cdp.mjs` 只做了向后兼容的扩展，不影响既有 QA 脚本。

### 11.4 收绳必断：不是控制环，是输入状态机

v1 的机器人确实每次都对准了货箱并挂上钩，但松手后再也拉不回来：

```js
// voyage.html pointerdown
if (tryHook(p.x,p.y,rec)) return;   // G.reelCrate 已存在时 tryHook 直接 return false
...
// inputStep
G.reelHold = !!(keyReel || [...pointers.values()].some(r=>r.state==='REEL'));
```

`tryHook` 在 `G.reelCrate` 存在时返回 `false`，新指针停在 `PENDING`，永远不会变成 `REEL`。
于是“松开 → 再按”之后 `reelHold` 恒为 false，指针一路掉到 0 → 绳断。
这不是张力控制调参能解决的问题，**必须换一种输入**。

v2 改用 **F 键（`keyReel`）**：按下抬指针、松开落指针，与指针状态机无关。
控制律：

```text
pred = needle + (按住 ? +rate : -1.25*rate) * 0.075   // 预测一个往返周期
pred > bandPos + 0.05 → 松手
pred < bandPos - 0.05 → 按住
needle > 0.90 → 强制松手；needle < 0.08 → 强制按住
```

另外两处配套修改让“挂上”本身更可靠：

- **提前对准**：货箱进入 34 m 就开始横向靠拢（原先 20 m 才动，留给横移的时间不足 1 s）；
- **风险门**：挂钩点 14 m 内有礁石就不收（绳比货贵），收绳期间横向限制收紧到 ±1.0 m。

结果：**5 次收绳、5 次成功、0 次绳断**，片尾「货物 5」。两次独立录制（不同随机世界）均为
0 撞礁 / 货 5 / 0 绳断，交付取第二次（开场多 1.6 s 标题停留）。

### 11.5 划桨：通过，但整局只有一次

第一次划桨（380 m，tap 教学，4 音取 3）三键全中，判定 `通过（hits≥3）`，速度回升 12 m/s。
随后直到抵达都没有第二次——原因是 `finishPaddleEvent()` 把
`G.paddleCool` 设为 `TUNE.paddleEvent.cooldownS = 300` 秒，整局 183 s 内不会归零。
这是当前版本的游戏行为（教学谱面 4 种、冷却 300 s），不是机器人缺陷；
录制日志里已把这一现象记下来，未改动游戏。

调试期间另有一个**假故障**值得记：结束日志曾显示 `hits=2/3`，看起来像漏了一拍。
实际是最后一击命中后立即 `finishPaddleEvent()`，随后读到的 `paddleEv` 已是过期快照。
改为“按完立刻回读 hits”并用 `slowT===0 && speed>=12` 判定成功后才看清真相。

### 11.6 复现

```bash
# 全程约 3 分钟游戏时间 + 6 分钟编码；需要 GPU 可用的 Chrome/Edge
node tools/record-voyage-demo-hq.mjs docs/demo/voyage-full-run-v3.5-hq.mp4

# 校验
ffprobe -v error -show_entries format=duration,size:stream=width,height,r_frame_rate,bit_rate \
  -of default=noprint_wrappers=1 docs/demo/voyage-full-run-v3.5-hq.mp4
```

已知限制：随机世界（每轮礁石不同）；音频依赖 `--allow-file-access-from-files`；
`__GLD.RS=2` 在算力不足的机器上会被游戏自适应降回，画面随之变软但玩法不受影响。
