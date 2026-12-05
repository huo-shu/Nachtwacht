# data · 证据原始输出

| 文件 | 生成命令 | 说明 |
|---|---|---|
| `preflight.txt` | `node tools/preflight.mjs` | 静态自检全绿，含各文件体积 |
| `build-dist.txt` | `node tools/build-dist.mjs v3.5.0` | 发布包生成日志 |
| `dist-manifest.txt` | `unzip -l dist/voyage-v3.5.0.zip` | 发布包内容清单 |
| `qa-voyage.txt` | `node tools/qa-voyage.mjs` | 74 条断言逐条结果 |
| `shots-md5-a.txt` / `shots-md5-b.txt` | `md5sum docs/shots/voyage-*.png` | 连跑两次的截图哈希 |
| `video-hq.txt` | `ffprobe … voyage-full-run-v3.5-hq.mp4` | 高清通关录像参数 |
| `video-v1.txt` | `ffprobe … voyage-full-run.mp4` | 旧版录像参数（对照） |
| `standard-demo.txt` | 录制脚本 stdout 摘要 | 固定种子标准演示的结果 |

数字口径：体积用 KB（1024 字节），视频码率用 Mbps，时长保留 1 位小数。
