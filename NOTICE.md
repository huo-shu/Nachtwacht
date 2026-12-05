# NOTICE

本仓库包含第三方音乐与参考实现的说明。代码以 MIT 发布（见 `LICENSE`），
但下列内容的权利仍归原作者，**不在 MIT 授权范围内**。

## 背景音乐 `assets/pirates-march.mp3`

- 旋律来源：电影《加勒比海盗》主题曲 *He's a Pirate*（作曲：Klaus Badelt / Hans Zimmer，
  版权归原权利人所有）。
- 本仓库中的音频不是原录音，而是由 `tools/build-bgm.mjs` 依据 `tools/pirate-notes.json`
  的音符数据**离线合成**的低码率（11.025 kHz / 32 kbps 单声道） rendition。
- 用途：仅用于个人学习、研究与作品演示（非商业）。**不得**将本音频单独提取、再分发或用于
  商业用途。若权利人提出异议，将移除该文件并改为无音乐版本。
- 代码层面不依赖该文件：删除 `assets/pirates-march.mp3` 后游戏仍可完整运行，仅缺少背景乐。

## 形态参考（仅参考思路与参数，算法均内联重写，未引入任何外部资源）

- [SeedRock](https://github.com/reed-soul/SeedRock)（MIT）— 喀斯特海山造型
- [bamyazi/RockGenerator](https://github.com/bamyazi/RockGenerator)（MIT）— 柱状节理
- [MediaGeni/LowPolyRockGenerator](https://github.com/mediageni/LowPolyRockGenerator)（MIT）— 低多边形巨石
- three.js `Water.js` / `Sky.js`（MIT）— 菲涅尔与大气梯度思路

## 字体与图标

未引入外部字体或图标库；界面文字使用系统字体栈，图形全部由 Canvas / WebGL 绘制。

## 演示视频

`docs/demo/` 下的录制原片不随仓库分发（已在 `.gitignore` 中排除），仅作为讲解视频素材在本地保留。
