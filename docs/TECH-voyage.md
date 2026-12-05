# 《夜航》技术方案 v1.1

> 本文是技术选型与工程的唯一真源。玩法与数值见 `docs/DESIGN-voyage.md`。
> **每一项选型都标出处。凡标 `[原创]` 的，是没有现成方案、必须自己写的部分。**

> **⚠️ v1.1 修订导读（阅读前必看）**
>
> 本文正文保留 v1.0 的原始论证作为决策留痕，但其中**海面渲染**部分已在实现阶段被推翻：
> 平面描边海面改为 **WebGL2 真三维**（Gerstner 波 + 菲涅尔 + 距离雾）。
> 涉及被取代的段落：§0 表格第 19 行、§2 表格"海面"行、§4.3 标题与正文。
> 现行方案见 **§4.3 末的"实现修订 v1.1"块**；带 `~~删除线~~` 的行表示已废弃。
> 其余选型（LittleJS 逻辑内核、ZzFX、固定步长、对象池、Pointer Events、localStorage）仍然有效。

> **v3.2 实现补记**
> ① 划桨由常驻点击改为 `G.paddleEv` 事件状态机（Tap/Hold/Slide/Double 四种节拍型），判定窗仍 ±90/±180 ms；
> ② 压舱由 250 ms 长按改为 `G.bigWave` + `waveWarn` 触发的一次性 0.7 s 抬艏，见 §4.5 旧骨架已被取代；
> ③ 海盗问答复用 G6"请求→三选→后果→累积"骨架，以 `G.state='pirate'` 冻结航行；
> ④ 旋律层用 `MELODY` 音级数组 + ZzFX/振荡器合成，卡农主题为公有领域，hook 为原创级数，无音频文件与外链；
> ⑤ 验收由 41 条扩到 51 条，见 `docs/ACCEPTANCE.md`。

> **v3.3 实现补记**
> ① `stepFlow()` 是唯一的弹窗仲裁点，引导/海盗/撞礁补桨都排队，最小间隔 100 m 或 10 s；
> ② 撞礁直接降速并写 `G.flow.pendingPaddle='wreck'`，失败划桨写 `G.slowT` 限速；
> ③ 海盗题库 20 题、Fisher-Yates 洗选项、买不起置灰、加倍时动态显示真实扣量；
> ④ 漏光改为 `G.fogLevel/fogL/fogR`，3D 画布用 CSS `blur()`、UI 保持清晰；
> ⑤ 单文件上限随功能增长从 160 KB 调到 180 KB，仍零依赖；验收 59 条。

> **v3.4 实现补记**
> ① 划桨升级为 `G.state='paddle'` 独占模态：`step()` 只推进 `stepPaddleEvent()`，`stepWorld()` 不执行；
> ② 谱面是四轨 `{lane,time,type,dur}`，HJKL 与鼠标列共用 `paddleLaneDown/Up()` 判定，禁止同时双押；
> ③ 退出模态给 `resumeInvuln=1.2 s` 碰撞缓冲，旧清礁 hack 删除；失败仍 `slowT=3 s`；
> ④ 浓雾 debuff 改为一次性 `+0.35` 雾 + 放慢消散，无硬下限；瞭望即时 −0.25；
> ⑤ 货物容量 5，`liveCrateCount()<2` 且两次投放间隔 ≥60 m 才生成；验收 67 条。

> **v3.5 实现补记**
> ① 终点加入 `buildLighthouse()` 三维网格与常亮灯室，扫动光柱由 2D 叠加层绘制；回退路径用 `drawLighthouse2D()` 剪影；
> ② 背景乐改用 `<audio>` + 本地 `assets/pirates-march.mp3`（11.025 kHz / 32 kbps），`tools/build-bgm.mjs` 可再生成；
> ③ 音效接独立总线 `sfxBus=0.5`，实际幅度约为原设计的 55%；
> ④ 全量文案复核：划桨/瞭望引导、帮助键位、港口选项、海盗后果提示均与实际机制对齐；
> ⑤ 背景乐音量随航速联动（`syncMusicVolume()`）；
> ⑥ 划桨四型改为洗牌轮询，教学失败也推进类型，验收 71 条（v3.5.0 固定种子后为 74 条）。

> **v3.5.0 固定种子（交付补记）**
> `?seed=N` 在启动时替换 `startRun()` 的播种来源（不混入 `Date.now()`），只改随机源、不改玩法数值；
> `snapshot()` 只读暴露 `seed` / `urlSeed`；录制工具新增 `--seed=N`（只拼 URL）。
> 新增 V70 / V70b / V70c 三条断言（入口生效、礁石序列一致、货箱序列一致），验收 74 条。

---

## 0. 边界声明：什么能抄，什么不能抄

这是本文最重要的表。它决定了"技术方案"和"我的偏好"的区别。

| 类别 | 内容 | 来源 | 状态 |
|---|---|---|---|
| **直接采用** | LittleJS 引擎 | MIT，Frank Force | 改都不用改 |
| **直接采用** | ZzFX 音效合成 | MIT，<1KB | 引擎内置 |
| **已弃用** | ZzFXM 音乐渲染 | MIT，442B | v3.5 起改由网页 `<audio>` 播放本地 MP3 |
| **借鉴范式** | 固定步长 + 累加器 | Glenn Fiedler, 2004 | 引擎已实现 |
| **借鉴范式** | 对象池 / 池满丢弃 | Robert Nystrom | 自写 20 行 |
| ~~**借鉴范式**~~ | ~~离屏 canvas 缓存~~ → **Gerstner 波 + 解析法线** | ~~Canvas 2D 标准~~ → Tessendorf《GPU Gems 1》Ch.1 | 已废弃，见 §4.3 修订 |
| **借鉴范式** | PWA 离线缓存 | MDN | 配置 |
| **`[原创]`** | 五段海况调度 | 无 | 自写 |
| **`[原创]`** | 手势分区状态机 | 无 | 自写 |
| **`[原创]`** | 资源闭环与数值 | 无 | 自写 |
| **`[原创]`** | BPM 即难度 | 无（理念借自《节奏医生》关卡设计） | 自写 |

**结论**：渲染、粒子、音频、输入、存档、性能模式——全部用现成的。原创只集中在玩法层，这是参赛作品该有的分工。

---

## 1. 引擎选型

### 1.1 三条路线的真实对比

| | **LittleJS** | **Phaser 3** | **纯 Canvas 2D 自写** |
|---|---|---|---|
| 体积 | 165 KB gzip（全量）<br>29 KB（ESM 摇树后） | ~1.1 MB | 0 |
| 渲染 | WebGL2 批渲染 + Canvas2D 回退 | WebGL + Canvas | 自己写 |
| 内置 | 粒子、输入、**ZzFX**、存档、tween、tilemap、A* | 场景、物理、动画、音频、输入 | 无 |
| 逻辑步长 | **固定 60 Hz**（引擎保证） | 可配置 | 自己写累加器 |
| 学习成本 | 低（5 个全局函数） | 中（场景/组件体系） | 高（全部自己造） |
| 许可 | MIT | MIT | — |
| 出处 | [killedbyapixel.github.io/LittleJS](https://killedbyapixel.github.io/LittleJS/docs) | [phaser.io](https://phaser.io) | js13k 社区范式 |

### 1.2 为什么是 LittleJS

不是"我喜欢"，是逐条对上需求：

| 需求 | LittleJS 的对应能力 |
|---|---|
| 单屏、程序化绘制 | `drawRect` / `drawCircle` / `drawLine` / `drawTextScreen` |
| 粒子多（风暴 200 粒） | 内置粒子系统 + WebGL 批渲染 |
| 要音效但不能带文件 | **ZzFX 是作者写的，引擎内置** |
| 要固定步长 | `gameUpdate` 固定每秒 60 次 |
| 要触摸 | 内置触摸 + 可定制虚拟手柄 |
| 要存档 | 内置 `saveData` |

**不选 Phaser 的理由**：1.1 MB 换场景系统，而本作只有 4 个状态（title / playing / port / result），场景系统用不上。**不选自写的理由**：粒子、输入、存档、批渲染全部重造，正是上一版方案的问题。

### 1.3 唯一的引擎风险：多指

LittleJS 的输入以 `mousePos` 为核心（单指针）。本作需要**双指**（一指掌舵、一指划桨）。

**处置**：渲染、粒子、存档用引擎；**输入层完全自接管**原生 Pointer Events。这样双指可控，且不依赖引擎输入实现。

这是"用引擎但不被引擎限制"的标准做法，也是第 7 节必须第一天验证的第 2 项。

---

## 2. 技术栈清单

| 层 | 选型 | 出处 / 许可 | 用途 | 代价 |
|---|---|---|---|---|
| 引擎 | **LittleJS** | MIT，Frank Force | 渲染、粒子、存档 | 165 KB |
| 音效 | **ZzFX** | MIT，<1KB，引擎内置 | 12 个音效，零文件 | 8-bit 音色 |
| BGM | **ZzFXM** | MIT，442B + 歌曲 ~2KB | 5 段号子 | 需学 tracker 数组格式 |
| 逻辑步长 | **固定 60 Hz** | [Fix Your Timestep!](https://gafferongames.com/post/fix_your_timestep/) | 60/120 Hz 手感一致 | 无 |
| 对象池 | **预分配 + 池满丢弃** | [Game Programming Patterns](https://gameprogrammingpatterns.com/object-pool.html) | 粒子/礁石/光点 | 无 |
| 海面 | ~~**离屏 canvas + 正弦叠加**~~ → **WebGL2 Gerstner 波** | ~~Canvas 2D 标准~~ → GPU Gems 1 + three.js `Water.js` 菲涅尔（MIT） | 视锥梯形网格 112×74，顶点位移 + 解析法线 | 见 §4.3 修订 |
| 输入 | **原生 Pointer Events** | W3C Pointer Events | 双指分区 | 自写 ~80 行 |
| 存档 | **localStorage** | LittleJS `saveData` | 最佳距离、航行次数 | 5 MB 上限 |
| 部署 | **静态文件 + Service Worker** | MDN PWA | ECS / 离线 | 无 |
| 构建 | **Vite（仅交付前）** | MIT | 摇树到 29 KB | 多一步构建 |

### 2.1 为什么不引入的库

| 库 | 不用的理由 |
|---|---|
| Howler.js | 它解决的是"多格式音频兼容"，而本作**没有音频文件**，ZzFX 直接合成 |
| Tone.js | 它是音乐编排框架，本作只需要 12 个音效 + 1 段循环 BGM |
| Hammer.js | 手势库解决的是"识别 swipe/pinch"，本作只需要"分区 + 位移阈值"，80 行够 |
| GSAP | tween 需求只有 HUD 数字和港口图标，LittleJS 自带 `tween` |
| Box2D | 物理只有"船横向移动 + 正弦俯仰"，不需要刚体 |

**每引入一个库，就多一份体积和一份不确定性。** 这个项目的技术复杂度不在"缺库"，在"玩法调度"。

---

## 3. 架构

### 3.1 LittleJS 的五钩子（官方骨架）

```js
function gameInit(){}        // 启动一次
function gameUpdate(){}      // 固定 60 次/秒
function gameUpdatePost(){}  // 物理之后
function gameRender(){}      // 绘制对象前
function gameRenderPost(){}  // 绘制对象后（HUD 在这）
engineInit(gameInit, gameUpdate, gameUpdatePost, gameRender, gameRenderPost);
```

### 3.2 模块划分

| 模块 | 文件内分区 | 职责 | 行数估计 |
|---|---|---|---|
| `TUNE` | 顶部 | 全部数值（照抄 DESIGN 第 8 节） | 40 |
| `audio` | 第 2 段 | ZzFX + ZzFXM + 环境声 + 混音总线 | 120 |
| `input` | 第 3 段 | Pointer 状态机、双指、分区 | 90 |
| `world` | 第 4 段 | 距离、海况、生成器调度 | 110 |
| `ship` | 第 5 段 | x / pitch / roll / speed | 70 |
| `mech` | 第 6 段 | steer / paddle / ballast / lookout | 180 |
| `res` | 第 7 段 | 淡水 / 船体 / 货物 / 护盾 / 货箱张力 | 90 |
| `render` | 第 8 段 | 海面、船、礁石、雾、HUD | 220 |
| `fx` | 第 9 段 | 粒子池、震动、闪白 | 80 |
| `game` | 第 10 段 | 状态机 title/playing/port/result | 100 |
| `save` | 第 11 段 | localStorage 读写 | 40 |
| **合计** | | | **~1110 行** |

### 3.3 数据流

```
input.step()
   ↓ 产出 { steerDx, tapSide, ballastHeld }
mech.step(dt)
   ↓ 修改 ship.speed / ship.pitch / res.water / res.hull
world.step(dt)
   ↓ 推进 dist，按段切换海况，调度生成器
fx.step(dt)
   ↓ 消费事件（撞击/踩准/照亮），生成粒子
render()
   ↓ 只读，不修改状态
```

**单向数据流**：渲染层永远不写状态。这是"固定步长 + 渲染分离"的前提。

---

## 4. 关键技术点

### 4.1 固定步长：为什么不能直接用 rAF 间隔

> 出处：[Fix Your Timestep! — Glenn Fiedler, 2004](https://gafferongames.com/post/fix_your_timestep/)
> 核心论点：用每帧可变 dt 积分，物理结果随帧率漂移——高刷屏上"变快"，卡顿时"穿模"。

LittleJS 已实现（`gameUpdate` 固定 60 次/秒），**不需要自己写累加器**。

对判定窗的影响：±90 ms 在 60 Hz 下有 16.7 ms 量化误差，等效 ±73–107 ms。可接受——真人手感差异远大于此。**不要为了"更精确"改引擎步长**，那会引入新的不确定性。

### 4.2 对象池：粒子不能每帧 new

> 出处：[Game Programming Patterns · Object Pool](https://gameprogrammingpatterns.com/object-pool.html)
> 论点：频繁 new / GC 会造成帧尖峰，尤其在移动端。

```js
function pool(n){ return Array.from({length:n}, () => ({alive:false})); }
function spawn(p, o){
  for (let i=0;i<p.length;i++)
    if (!p[i].alive){ Object.assign(p[i], o, {alive:true}); return p[i]; }
  return null;                      // 池满丢弃，不扩容
}
```

池上限：粒子 200、礁石 24、光点 12、货箱 10。v3 另增 6 个海山网格（每类一份，运行时不同站位复用）。

**池满丢弃是设计决策不是 bug**：风暴时宁可少几粒木屑，也不能掉帧。

### 4.3 海面渲染：原始论证（"为什么不用 WebGL shader"，**已被推翻**）

> 本节以下三段是 v1.0 的原始判断，保留作为决策留痕。**结论已被实现推翻**，现行方案见本节末尾"实现修订 v1.1"。若只想了解现状，直接跳到该修订块。

三层正弦叠加 + 视差，画到离屏 canvas，每 3 帧更新一次：

```js
for (let layer = 0; layer < 3; layer++){
  const A = 4 + layer*3, k = 0.02 + layer*0.01, w = 0.8 + layer*0.4;
  ctx.beginPath();
  for (let x = 0; x <= W; x += 6)
    ctx.lineTo(x, baseY + A*Math.sin(k*x + w*t + layer));
  ctx.stroke();
}
```

**不用 GLSL 的理由**：竖屏 375 宽、视觉重心在船和 HUD，海面只是背景。GLSL 水面会增加约 200 行代码和 WebGL 兼容风险，视觉收益接近零。

**离屏缓存的理由**：海面每帧完全重画 = 每帧 3×63 次 `lineTo`；缓存后每 3 帧一次，其余帧只 `drawImage`。

> **实现修订 v1.1（本节结论已被推翻）**
>
> 原判断"视觉收益接近零"建立在一个错误前提上——"海面只是背景"。实际验收中该前提不成立：平面描边海面没有地平线、没有透视、没有光照，礁石退化成无体积的三角形色块，整屏被判为"不立体"。也就是说，海面不是背景，它是这个游戏唯一的空间参照。
>
> 现方案：**WebGL2 真三维**。
> - 相机：第三人称，高 8 m / 后距 11.5 m / 俯角 18.58° / FOV 55°，地平线固定在 y≈118、船吃水线固定在 y≈522。
> - 海面：5 组 Gerstner 波顶点位移 + 解析法线求导；视锥梯形网格（近密远疏），静态世界坐标不重建。
> - 着色：菲涅尔反射 + 日月镜面高光带 + 波峰泡沫 + 值噪声细浪 + 距离雾 + 大气透视。
> - 建模：船体放样（舷弧/龙骨/舷缘/尾板/舱室/桅杆/桅灯）、方帆 6×5 弧面网格（上窄下宽 + 弧形帆脚 + 三道缩帆带，靠轮廓而非贴图读出体积）、二十面体噪声礁石（`dFdx/dFdy` 面法线做低多边形硬转折）。
> - 开源参考（MIT，内联）：three.js `Water.js` 的菲涅尔与高光式、`Sky.js` 的大气梯度。
>
> 代价与验证：
> - 体积 39.7 KB → 71.6 KB，仍为零外链单文件。
> - 无头 SwiftShader 实测 WebGL2 可用（`--disable-gpu` 下亦然），截图验收不受阻。
> - 渲染耗时 headless p50 17.3 ms（软件光栅化，无 GPU）；真机 GPU 远低于此，另加 0.62–1.0 自适应降采样兜底。
> - 逻辑仍以 375×667 屏幕坐标为准，渲染层用 `screenToWater()` 反投影，保证"看到的位置"与"判定的位置"严格一致。
> - WebGL2 不可用时自动回退到本节描述的 2D 绘制路径。该路径已纳入自动验收：在文档创建前劫持 `getContext` 让 `webgl*` 返回 `null` 后重载，断言"零新增异常（F1）"且"能开船、`dist` 在涨（F2）"——判据是**能玩**，不只是能显示。


### 4.4 音频：必须处理的自动播放

```js
let ac = null;
function ensureAudio(){
  if (!ac) ac = new (window.AudioContext || window.webkitAudioContext)();
  if (ac.state === 'suspended') ac.resume();
}
addEventListener('pointerdown', ensureAudio, { once: true });
```

**必踩的坑**（G5 已踩过，此处记为硬约束）：

1. 无用户手势时 `AudioContext` 是 `suspended`，`currentTime` 恒为 0。
2. 若游戏时钟完全依赖 `ac.currentTime`，被挂起时**整局冻结**。
3. 处置：时钟以 `performance.now()` 为主，音频只做"播放"，不当时钟源。若必须音画同步，加看门狗——0.25 s 内 `currentTime` 未推进则退化墙钟。

### 4.5 输入：接管 Pointer Events

```js
const pointers = new Map();

addEventListener('pointerdown', e => {
  const p = { id: e.pointerId, x0: e.clientX, y0: e.clientY,
              t0: performance.now(), state: 'PENDING', dx: 0 };
  pointers.set(e.pointerId, p);
  if (isLane(e.clientY)) { tapLane(e.clientX); p.state = 'TAP'; }
});

addEventListener('pointermove', e => {
  const p = pointers.get(e.pointerId); if (!p) return;
  p.dx = e.clientX - p.x0;
  if (p.state === 'PENDING' && Math.abs(p.dx) > 2) p.state = 'STEER';
  if (p.state === 'STEER') steer(p.dx);
});

addEventListener('pointerup', e => {
  const p = pointers.get(e.pointerId); if (!p) return;
  if (p.state === 'PENDING' && performance.now() - p.t0 >= 250) ballastRelease();
  pointers.delete(e.pointerId);
});
```

**压舱的定时器（v1.0 骨架，已被 v3.2 取代）**：`PENDING` 持续 250 ms 后置 `BALLAST` 并锁定，需在 `gameUpdate` 里检查而非 `setTimeout`。v3.2 改为 `G.bigWave` 触发、`ballastPress()` 开启 0.7 s 抬艏窗口；仍坚持固定步长判定，不用 `setTimeout`。

**CSS 必须**：

```css
html, body { touch-action: none; overscroll-behavior: none; user-select: none; }
canvas { -webkit-tap-highlight-color: transparent; }
```

### 4.6 存档

```js
const KEY = 'voyage.v1.';
saveData.best     = 0;    // 最佳距离
saveData.runs     = 0;
```

前缀 `voyage.v1.` 与既有六作的 `webgame.v1.` 隔离，互不污染。

---

## 5. 体积预算

| 项 | 全量引入 | ESM 摇树 |
|---|---|---|
| littlejs | 165 KB gzip | 29 KB gzip |
| 游戏代码 | ~40 KB | ~40 KB |
| ZzFXM 歌曲 | ~2 KB | ~2 KB |
| **合计** | **~210 KB** | **~70 KB** |

**取舍**：

- 全量 = 单文件双击可跑、`file://` 无 CORS、ECS 传一个文件
- 摇树 = 体积小 3 倍，但要 Vite 构建，交付物是 `dist/`

**决定**：开发用全量（快），交付前用 Vite 摇树；同时保留一份全量单文件作为"离线版"。

---

## 6. 部署

```
/var/www/voyage/
├── index.html
├── assets/            # dist 产物
├── manifest.json      # PWA
└── sw.js              # 离线缓存
```

```nginx
location /voyage/ {
  root /var/www;
  try_files $uri $uri/ /voyage/index.html;
  add_header Cache-Control "public, max-age=31536000, immutable";
}
```

**PWA 的意义**：评委断网也能打开（"添加到主屏幕"后离线可玩）。这对参赛演示是加分项，不是技术炫技。

`manifest.json` 最小内容：

```json
{
  "name": "夜航",
  "short_name": "夜航",
  "start_url": "/voyage/",
  "display": "fullscreen",
  "orientation": "portrait",
  "background_color": "#050A14",
  "theme_color": "#050A14"
}
```

---

## 7. 验证清单：一天内必须证伪的五件事

技术方案不验证就是空话。这五项各 1 小时，任何一项不过都要改路线。

| # | 验证 | 方法 | 通过标准 | 不过的处置 |
|---|---|---|---|---|
| 1 | 200 粒子帧率 | LittleJS demo + 低端安卓 | ≥50 fps | 降到 120 粒 + 离屏合成 |
| 2 | **双指独立** | 两指同时 pointerdown | 两个 `pointerId` 独立，互不干扰 | 完全弃用引擎输入，只留渲染 |
| 3 | **iOS 音频解锁** | Safari 首次点击后读 `ac.state` | `running`，ZzFX 能发声 | 加"点击开始"遮罩（违反红线，需重新设计） |
| 4 | `file://` 可跑 | 双击全量单文件 | 无 CORS 报错 | 交付改用 `dist/` + 本地服务器 |
| 5 | 210 KB 加载 | 3G 模拟 | <3 s | 摇树到 70 KB |

**第 2 和第 3 项是真正的翻车点**，必须第一天做。第 2 项不过意味着整个双指设计要退回单指。

---

## 8. 实现顺序

| # | 内容 | 可验证产出 | 依赖 |
|---|---|---|---|
| 1 | LittleJS 骨架 + 输入状态机 | 能拖拽船，海面在动 | 验证 2 |
| 2 | S1 掌舵 + 礁石 + 船体 | 能躲、能撞、船体掉 | 1 |
| 3 | S2 划桨 + 鼓点 + 2 音效 | 踩点有反馈，速度变化 | 验证 3 |
| 4 | S3 压舱 + 浪 | 浪能掀翻，按住能救 | 3 |
| 5 | S4 瞭望 + 雾 | 两侧光点，能照亮 | 4 |
| 6 | S5 风暴 + 叠加 | 四机制同时跑不崩 | 5 |
| 7 | 资源 + 港口 | 淡水能归零，港口能选 | 6 |
| 8 | 结算 + 存档 + 重试 | 一局闭环 | 7 |
| 9 | 天色 + 动效打磨 | 五段视觉可辨 | 8 |
| 10 | BGM + 环境声 + 混音 | 听觉难度曲线成立 | 9 |
| 11 | 真机测试 + 性能 | 单帧 P95 <8 ms | 10 |

**第 6 步是分水岭**：四机制同时跑不崩，后面都是打磨；崩了，说明架构要重构。建议在这里停下来做一次性能审计。

---

## 9. 验收断言

### 9.1 可自动化（`__DBG` 钩子）

```js
window.__DBG = {
  ready: true,
  snapshot(){ return { dist, seg, water, hull, cargo, shield, speed, paused, guide, state }; },
  reset(){ /* 回到 title */ },
  setDist(m){ /* 跳段，用于测各段解锁 */ },
  injectTap(side){ /* 模拟点击 */ },
  injectHold(ms){ /* 模拟按住 */ },
  spawnCrate(s,X){ /* 世界站位生成货箱 */ },
  reelBot(sec){ /* 模拟完美收绳 */ },
  rockCounts(){ /* 六种海山顶点数 */ }
};
```

| 断言 | 判据 |
|---|---|
| 0 m 只有掌舵有效 | `setDist(100)` 后 `injectTap()` 不改变 `speed` |
| 300 m 解锁划桨 | `setDist(500)` 后 `injectTap()` 改变 `speed` |
| 收绳 / 护盾 / 暂停 / 引导 / 按钮 / 六海山 | v3 追加 V11–V17，见 `ACCEPTANCE.md` |
| 1100 m 解锁压舱 | `setDist(1200)` 后 `injectHold(300)` 改变 `pitch` |
| 1900 m 解锁瞭望 | `setDist(2000)` 后左右 `injectTap` 分别命中对应侧 |
| 淡水归零 30 s 失败 | `water=0` 后 30 s 内 `state==='result'` |
| 船体归零立即失败 | `hull=0` 后 1 帧内 `state==='result'` |
| 满舱上限 | `cargo=5` 时 `waterMax===60` |
| 五段 BPM | 各段 `snapshot().bpm` = 84/96/108/120/132 |

### 9.2 必须人眼

| 项 | 判据 |
|---|---|
| 五段天色可辨 | 截图两两 ΔE > 20 |
| 五段主体占比 | 非平坦行包围盒 ≥ 0.65 |
| 手势图标可读 | 首次进入 3 s 内能看到 |
| 无元素重叠 | 375×667 截图检查 |
| 界面无残留指示物 | 结算/标题页不得残留节拍线、风向箭头等操作参照物（遮罩半透明，会透出来） |

### 9.3 性能

| 项 | 判据 |
|---|---|
| 单帧耗时 | P95 < 8 ms（中端安卓） |
| 连续 3 局 | 无内存增长（Performance 面板） |
| 后台切回 | 不跳帧、不冻结（`visibilitychange` 处理） |
| 双指 | 同时操作 2 s 无丢帧 |

---

## 10. 已知风险与处置

| 风险 | 概率 | 影响 | 处置 |
|---|---|---|---|
| LittleJS 干扰 pointer 事件 | 中 | 双指失效 | 弃用引擎输入，只留渲染（已预留） |
| iOS 音频解锁失败 | 低 | 无声 | 加一次性"轻触开始"（需重新评估红线 1） |
| 满舱数值过严 | 中 | 玩家必死 | 调 `waterPaddle` 或 `cargoCost`，不改结构 |
| 6 分钟太长 | 中 | 留存低 | 加 1200 m 短航程模式（同一引擎改终点） |
| 165 KB 被嫌大 | 低 | 加载慢 | 摇树到 70 KB |
| 风暴四机制过载 | 中 | 挫败 | 只调 `gapMul`，不加新机制 |

---

## 11. 与既有六作的技术关系

| 项 | 旧（v1.1 六作） | 新（夜航） |
|---|---|---|
| 渲染 | 纯 Canvas 2D，自写 `resize` | LittleJS（WebGL 批 + Canvas 回退） |
| 步长 | 1/120 累加器 | 引擎固定 60 Hz |
| 音频 | G5 用 `AudioContext` 实时合成 | ZzFX + ZzFXM |
| 存档 | `webgame.v1.*` | `voyage.v1.*`（隔离） |
| 文件 | 6 个独立 HTML | 1 个 `index.html`（+ dist） |
| 体积 | 单个 <120 KB | 210 KB（全量）/ 70 KB（摇树） |

**复用**：G1 的二阶手感参数（K=8, damp=0.96）、G5 的判定窗（±90/±180 ms）、G3 的"受风侧"概念、G6 的"资源在港口分配、后果在航行中兑现"逻辑（v3 换成可见护盾）。
**不复用**：任何渲染与循环代码——那是 demo 级实现，不适合产品。

---

## 12. 一句话总结

**技术全部用现成的（LittleJS + ZzFX + 固定步长 + 对象池），原创只集中在五段调度、手势分区、资源闭环。** 这不是偷懒——把工程风险降到最低，才有余力把玩法打磨到能参赛。
