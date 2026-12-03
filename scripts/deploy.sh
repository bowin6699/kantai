#!/usr/bin/env bash
# 本地一键部署（推荐路径）：git push 到服务器裸仓库 → hook 检出到应用目录 → 远端构建并重启。
# 相比 rsync 的好处：只传输 git 跟踪的文件；不会因为工作目录/相对路径写错而误删服务器文件；
# 部署内容与某个 commit 一一对应（可 git log 追溯）。
#
# 用法：
#   bash scripts/deploy.sh                 # 要求工作区干净，push 当前 HEAD
#   bash scripts/deploy.sh --allow-dirty   # 允许未提交改动（只 push 已提交内容，给出警告）
#   bash scripts/deploy.sh --dry-run       # 只打印将要做的事，不 push、不构建
#   bash scripts/deploy.sh --local-build   # 本地已构建好 .next：push 源码后同步产物（服务器 1.8G 内存构建会 OOM）
set -euo pipefail

HOST=${DEPLOY_HOST:-root@<prod-server-ip>}
KEY=${DEPLOY_KEY:-/Users/<user>/Desktop/生产力/mac.pem}
SSH_OPTS=(-i "$KEY" -o StrictHostKeyChecking=no)
REMOTE=${DEPLOY_REMOTE:-deploy}
REMOTE_URL="ssh://${HOST}/www/repos/onefootball.git"
BRANCH=${DEPLOY_BRANCH:-main}

export GIT_SSH_COMMAND="ssh -i ${KEY} -o StrictHostKeyChecking=no"

DRY=0
ALLOW_DIRTY=0
LOCAL_BUILD=0
for arg in "$@"; do
  case "$arg" in
    --dry-run) DRY=1 ;;
    --allow-dirty) ALLOW_DIRTY=1 ;;
    --local-build) LOCAL_BUILD=1 ;;
    *) echo "未知参数: $arg" >&2; exit 2 ;;
  esac
done

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT"

echo "== 1/5 环境检查"
[ -f package.json ] && [ -d app ] && [ -d lib ] || { echo "❌ 当前目录不像项目根：$ROOT" >&2; exit 1; }
DIRTY=$(git status --porcelain | wc -l | tr -d ' ')
if [ "$DIRTY" != "0" ]; then
  if [ "$ALLOW_DIRTY" = "0" ]; then
    echo "❌ 工作区有 $DIRTY 处未提交改动，先 commit 或加 --allow-dirty" >&2
    git status --short | head -10 >&2
    exit 1
  fi
  echo "⚠️  工作区有 $DIRTY 处未提交改动，仅部署已提交内容"
fi
HEAD_SHA=$(git rev-parse --short HEAD)
echo "   仓库 $ROOT @ $HEAD_SHA"

echo "== 2/5 确保 remote 存在"
if ! git remote get-url "$REMOTE" >/dev/null 2>&1; then
  echo "   添加 remote $REMOTE -> $REMOTE_URL"
  [ "$DRY" = "1" ] || git remote add "$REMOTE" "$REMOTE_URL"
fi

echo "== 3/5 预演（服务器当前 commit vs 本次要部署的内容）"
git fetch -q "$REMOTE" "$BRANCH" 2>/dev/null || git ls-remote "$REMOTE" >/dev/null 2>&1 || true || true
echo "   将 push: HEAD ($HEAD_SHA) -> $REMOTE/$BRANCH"
if [ "$DRY" = "1" ]; then
  echo "   [dry-run] 不做 push、不构建。"
  exit 0
fi

echo "== 4/5 push 到服务器裸仓库（hook 自动检出，不删 .data/.next/node_modules）"
git push "$REMOTE" "HEAD:$BRANCH"

if [ "$LOCAL_BUILD" = "1" ]; then
  echo "== 5/5 同步本地构建产物 + 清缓存 + 重启 + 冒烟"
  [ -f .next/BUILD_ID ] || { echo "❌ 本地没有 .next/BUILD_ID，先跑 npm run build" >&2; exit 1; }
  LOCAL_ID=$(cat .next/BUILD_ID)
  echo "   本地 BUILD_ID=$LOCAL_ID（先 push 源码，保证产物与 commit 同源）"
  rsync -az --delete --exclude cache -e "ssh ${SSH_OPTS[*]}" .next/ "$HOST:/www/wwwroot/onefootball/.next/"
  ssh "${SSH_OPTS[@]}" "$HOST" "cd /www/wwwroot/onefootball && rm -rf /www/server/nginx/proxy_cache_dir/of_html/* 2>/dev/null || true; rm -rf .next/cache 2>/dev/null || true; pm2 restart onefootball --update-env >/dev/null && sleep 1 && curl -s -o /dev/null -w 'home=%{http_code}\n' http://127.0.0.1:3100/ && echo 'remote BUILD_ID=' \$(cat .next/BUILD_ID)"
else
  echo "== 5/5 服务器上构建 + 重启 + 冒烟"
  ssh "${SSH_OPTS[@]}" "$HOST" "cd /www/wwwroot/onefootball && bash scripts/deploy-server.sh"
fi

echo "✅ 部署完成：$HEAD_SHA"
