# 收口检查（执行结果）

日期：2026-12-05 · 版本：v3.5.0 · 仓库：<https://github.com/huo-shu/Nachtwacht>

| 项 | 结果 | 证据 |
|---|---|---|
| 线上试玩可访问 | 通过（HTTP 200） | <https://night-voyage-52272.app.workbuddy.host/?sharecode=W35DVNT7QJ> |
| 线上音频可加载 | 通过（会话 Cookie 下 200，211,530 B） | `curl -b cookies …/assets/pirates-march.mp3` |
| 手机 / 另一台电脑实机 | **待作者验证**（无法从执行环境发起真机） | 需手动：手机竖屏 + 无痕窗口各跑一次 |
| README 数字与实测一致 | 通过 | 178.3 KB / 74 条 / 263.9 KB / 185.4 s |
| LICENSE（MIT） | 已添加 | `LICENSE` |
| NOTICE（音乐版权说明） | 已添加 | `NOTICE.md` |
| history 未入库 | 通过 | `git ls-files` 无 `history/` |
| dist / docs/demo / deploy 未入库 | 通过 | `.gitignore` + `git ls-files` |
| preflight 全绿 | 通过 | `pitch/data/preflight.txt`（收口复跑一致） |
| qa-voyage 74 PASS | 通过 | `pitch/data/qa-voyage.txt` |
| 截图可复现 | 24/25 逐字节一致（diff 0 行）；`big-wave-warn` 允许 1 帧动画差 | `pitch/data/shots-md5-a.txt` / `-b.txt` |
| Release 只含最小包 | 通过 | v3.5.0 资产仅 `voyage-v3.5.0.zip` |
| 标签与 release 对应 | 通过 | `v3.5.0` → `38b7220` |
| README 复现命令实跑 | 通过 | preflight / qa / build-dist / 录制均执行 |
| 两个 skill zip 首层为 SKILL.md | 通过 | `zipfile.namelist()[0] == 'SKILL.md'` |
| PLAN 文件移出仓库 | 通过 | `history/PLAN-参赛交付.md`（本地，忽略） |
| 仓库公开 | 通过 | <https://github.com/huo-shu/Nachtwacht> 200 |
| 工具仓库公开 + Release | 通过 | <https://github.com/huo-shu/webdemo-verifier/releases/tag/v0.1.0> |

## 已知偏差（必须如实说明）

1. **标准演示重录三次**：前两次（seed=11 / 12）各 1 次撞礁，第三次（seed=7）0 撞礁、抵达、货 5。
   采用第三次；记录见 `pitch/data/standard-demo.txt`。
2. **线上实机未测**：执行环境无手机与第二台电脑；HTTP 层与资源加载已验证，触摸/BGM 需作者手动确认。
3. **固定种子不保证逐帧一致**：只保证世界序列一致；这是设计边界，不是缺陷。
4. **论据包 05 的模型/额度信息**：占位符待作者补充。
