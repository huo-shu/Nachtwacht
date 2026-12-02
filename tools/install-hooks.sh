#!/usr/bin/env sh
# 安装 pre-commit 钩子：只检查暂存的 *.html，不跑浏览器，避免阻塞并行提交
set -e
HOOK="$(git rev-parse --git-dir)/hooks/pre-commit"
cat > "$HOOK" <<'EOF'
#!/usr/bin/env sh
set -e
FILES=$(git diff --cached --name-only --diff-filter=ACM | grep '\.html$' || true)
if [ -z "$FILES" ]; then exit 0; fi
node tools/preflight.mjs $FILES
EOF
chmod +x "$HOOK"
echo "installed: $HOOK"
