#!/usr/bin/env sh
# v0.2 全量验收：静态 → 关卡 → 通用 → 机制 → 玩法 → 视觉 → 动效
set -e
cd "$(dirname "$0")/.."
echo "===== preflight ====="; node tools/preflight.mjs
echo "===== invariants ====="; node tools/check-invariants.mjs
echo "===== levels =====";    node tools/verify-levels.mjs
echo "===== generic =====";   node tools/qa.mjs
echo "===== mechanics ====="; node tools/qa-mechanics.mjs
echo "===== v0.2 play ====="; node tools/qa-v02.mjs
echo "===== spec audit ===="; node tools/qa-spec.mjs
echo "===== visual =====";    node tools/qa-visual.mjs
echo "===== motion =====";    node tools/qa-motion.mjs
echo "===== voyage (夜航) ====="; node tools/qa-voyage.mjs
echo "ALL QA DONE"
