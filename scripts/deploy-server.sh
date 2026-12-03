#!/usr/bin/env bash
# 服务器端部署脚本（在服务器上跑，不要在 Mac 上跑）。
#
# 典型流程（Mac 侧，推荐）：
#   bash scripts/deploy.sh            # git push 到 /www/repos/onefootball.git，hook 检出后调用本脚本
#
# 应急（服务器上没有 git 时）才用 rsync，且必须先 --dry-run 预览：
#   rsync -azn --itemize-changes --delete --exclude node_modules --exclude .next --exclude .data --exclude .git \
#     -e "ssh -i <key>" /绝对路径/项目根/ root@<prod-server-ip>:/www/wwwroot/onefootball/
#   rsync -az  ...（确认预览无误后再去掉 -n）
#
# ⚠️ 2026-11-23 事故：在错误的工作目录里执行 `rsync ./`，把上层目录内容同步上来并 --delete
#    删掉了服务器源码，靠残留副本恢复。教训：rsync 的源必须写绝对路径，先 -n 预览。
#
# 这个脚本做四件事：
#   1) 清理 nginx 页面微缓存（否则用户会拿到引用旧 JS chunk 的旧 HTML → 白屏）
#   2) 构建（必须 --max-old-space-size，1.8G 内存的机器默认堆不够）
#   3) 重启 pm2 并等它真的起来
#   4) 冒烟：首页 / API / 健康检查
set -uo pipefail

cd "$(dirname "$0")/.." || exit 1
export PATH=/usr/local/node24/bin:$PATH
export NODE_OPTIONS=--max-old-space-size=1400

CACHE_DIR=/www/server/nginx/proxy_cache_dir/of_html
NGINX=/www/server/nginx/sbin/nginx

step() { printf '\n== %s\n' "$*"; }

step "1/4 清理页面缓存"
if [ -d "$CACHE_DIR" ]; then
  rm -rf "${CACHE_DIR:?}"/* 2>/dev/null || true
  echo "cleared $CACHE_DIR"
else
  echo "no page cache dir ($CACHE_DIR)"
fi

step "1.5/4 依赖（package.json 变过才装）"
if [ -f package.json ]; then
  if [ ! -d node_modules ] || [ package.json -nt node_modules/.package-lock.json ]; then
    echo "package.json changed → npm install"
    if ! npm install --no-audit --no-fund --cache /tmp/npm-cache > /tmp/npm-install.log 2>&1; then
      echo "npm install FAILED — tail:"
      tail -20 /tmp/npm-install.log
      exit 1
    fi
    echo "npm install ok"
  else
    echo "deps up to date"
  fi
fi

step "1.8/4 预检目录完整性"
MISSING=""
for p in app components lib public package.json next.config.ts; do
  [ -e "$p" ] || MISSING="$MISSING $p"
done
if [ -n "$MISSING" ]; then
  echo "❌ 应用目录缺少:$MISSING —— 拒绝构建（多半是同步方式出错，先检查 /www/wwwroot/onefootball）"
  echo "   最近恢复办法：bash scripts/backup-server.sh 的备份在 _backups/ 下；或从 git 裸仓库重新检出："
  echo "   git --git-dir=/www/repos/onefootball.git --work-tree=$PWD checkout -f"
  exit 1
fi
OLD_BUILD_ID=$(cat .next/BUILD_ID 2>/dev/null || echo 'none')
echo "旧 BUILD_ID=$OLD_BUILD_ID"

step "2/4 构建"
if ! npm run build > /tmp/build.log 2>&1; then
  echo "BUILD FAILED — tail of /tmp/build.log:"
  tail -30 /tmp/build.log
  exit 1
fi
NEW_BUILD_ID=$(cat .next/BUILD_ID 2>/dev/null || echo '?')
echo "build ok, BUILD_ID=$NEW_BUILD_ID"
if [ "$NEW_BUILD_ID" = "$OLD_BUILD_ID" ] || [ "$NEW_BUILD_ID" = "?" ]; then
  echo "⚠️  BUILD_ID 没变化（$OLD_BUILD_ID → $NEW_BUILD_ID）——可能构建缓存命中，仍继续"
fi
[ -s /tmp/build.log ] || { echo "❌ /tmp/build.log 为空，构建可能没有真正执行"; exit 1; }

step "3/4 重启 pm2"
pm2 startOrReload ecosystem.config.cjs --update-env >/dev/null 2>&1 || pm2 restart onefootball >/dev/null 2>&1
for i in $(seq 1 20); do
  sleep 1
  code=$(curl -s -o /dev/null -m 5 -w '%{http_code}' http://127.0.0.1:3100/ || true)
  if [ "$code" = "200" ]; then
    echo "app up after ${i}s"
    break
  fi
  if [ "$i" = "20" ]; then
    echo "app did not come up (last code=$code) — pm2 logs onefootball"
    pm2 logs onefootball --lines 30 --nostream
    exit 1
  fi
done

step "4/4 冒烟"
curl -s -o /dev/null -m 10 -w 'home       %{http_code} %{time_total}s\n' http://127.0.0.1:3100/
curl -s -o /dev/null -m 10 -w 'matches    %{http_code} %{time_total}s\n' http://127.0.0.1:3100/api/fm/data/matches?date="$(date +%Y%m%d)"
curl -s -o /dev/null -m 10 -w 'sources    %{http_code} %{time_total}s\n' http://127.0.0.1:3100/api/health/sources
curl -s -o /dev/null -m 10 -w 'upstream   %{http_code} %{time_total}s\n' http://127.0.0.1:3100/api/health/upstream
echo "nginx reload (cache dir 清理后无需 reload，仅确认配置没坏)"
$NGINX -t >/dev/null 2>&1 && echo "nginx config ok" || echo "nginx config BROKEN"
echo
echo "deploy done."
