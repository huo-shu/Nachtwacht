# AGENTS.md

给在这个仓库里工作的编码 Agent（以及未来的我）的操作手册。
目标：**零依赖、双击可玩、每个结论都有可复现证据**。

## 1. 项目结构

```
index.html            入口页（标题 + 开始航行）
voyage.html           《夜航》全部实现（HTML + CSS + GLSL + JS 单文件）
assets/               背景乐（本地文件，唯一外部资产）
archive/              六个机制原型（v0.2 冻结，不再迭代）
docs/                 设计 / 技术 / 验收 / 工作记录 / 截图
tools/                零依赖 Node 脚本（CDP 验收、录制、发布包）
history/              历史归档，不入库（见 .gitignore）
```

## 2. 命令

```bash
node tools/preflight.mjs            # 静态自检：零外链 / viewport / touch-action / 体积
node tools/qa-voyage.mjs            # 74 条断言 + 归档截图（约 90 s）
SHOTS=1 node tools/qa-voyage.mjs    # 需要重写 docs/shots/voyage-*.png 时
node tools/build-dist.mjs v3.5.0    # 生成 dist/voyage-v3.5.0.zip（不入库）
node tools/record-voyage-demo-hq.mjs docs/demo/demo.mp4 --seed=11   # 标准演示录制
```

任何改动提交前至少跑 `preflight` 与 `qa-voyage`；失败不允许提交。

## 3. 架构要点

- **单一真源**：玩法数值在 `docs/DESIGN-voyage.md` §8；代码里的 `TUNE` 必须与之同步。
  验收判据在 `docs/ACCEPTANCE.md`。改数值 = 同时改三处（代码 / DESIGN / ACCEPTANCE）。
- **世界坐标**：礁石、光点、货箱存"世界站位（米）+ 横向 X"；船按 `G.dist` 前进。
  投影与碰撞共用 `SHIP_D=11.43`、`HALF_W=3.918`、`pxToX()`、`waterToScreen()`。
  **不要**把实体改回屏幕坐标 + 每帧下落，那是已被否定的"石头飞向船"。
- **固定步长**：物理 1/120 s 累加器；rAF 只提供时间戳。渲染自适应降采样 0.62–1.0。
- **渲染两条路径**：WebGL2 主路径 + Canvas2D 回退。新增视觉必须在两条路径都可读，
  且回退路径要"能玩"，不只是"能显示"。
- **弹窗仲裁**：所有引导 / 海盗 / 补桨 / 港口排队只经 `stepFlow()`；不要在别处直接开模态。
- **随机源**：`srand()` 是唯一随机源；`?seed=N` 只替换播种，不改玩法数值。
  `seed` / `urlSeed` 在 `snapshot()` 中只读暴露。

## 4. 约定

- 单文件、零依赖、零外链。新代码不得引入 npm 包、CDN、外链字体或图片。
- 新增玩法 → 先在 `ACCEPTANCE.md` 写判据，再在 `qa-voyage.mjs` 写断言，最后实现。
- 验收脚本只读不写：截图落盘必须显式 `SHOTS=1`。
- 截图必须可复现：`reset(); start(); seed(n); setDist(m)`，顺序不能反。
- 提交信息用 Conventional Commits（`feat(voyage): …` / `fix(voyage): …` / `docs: …`）。
- 文档里的数字必须与实测一致；改完跑一遍再抄数字。

## 5. 禁区

- 不改已发布 tag 指向的提交；不发"移动标签"式补丁。
- 不在演示录制路径里调用任何写状态的 `__DBG` 方法（`setDist` / `setRes` / `seed` / `tick` …）；
  录制只允许真实输入 + 只读查询。
- 不放宽划桨判定窗（±90 / ±180 ms）；不通过"加大容错"掩盖手感问题。
- 不删 `.workbuddy/`（本地记忆）；它已被 `.gitignore` 排除，不会入库。
- 不把 `history/`、`dist/`、`docs/demo/` 提交进仓库。
- 不为了让断言变绿而改断言判据；判据只能因设计变更而改，且要写进 WORKLOG。

## 6. 安全红线

- 不提交密钥、token、Cookie、个人路径（`C:\Users\...`）、邮箱或任何 PII。
- 文档中的命令一律用相对路径；截图不得包含用户名或桌面内容。
- 外部参考代码只允许"读思路、内联重写"，并在 `NOTICE.md` 标注来源与许可。

## 7. PR / 提交格式

```
<type>(voyage): <一句话结论>

- 为什么改（现象 / 判据）
- 改了什么（文件与关键常量）
- 怎么验证（命令 + 关键输出）
```

一个 PR 只做一件事；重构与行为变更分开提交。
