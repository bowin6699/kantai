#!/usr/bin/env bash
# 标准发布流程：先同步 GitHub 镜像，再部署服务器（顺序不可颠倒）。
#
# 用法：
#   DEPLOY_KEY=<user-home>/.ssh/<ssh-key> bash scripts/release.sh --local-build
#   bash scripts/release.sh --dry-run          # 只演练（GitHub 同样 dry-run）
#   bash scripts/github-sync.sh                # 仅同步 GitHub（如文档类改动，不想部署）
#
# 约定：deploy.sh 仍可单独使用（应急/排障），但常规发布一律走本脚本，
#      保证「写提示词的 AI / 其他人」在 GitHub 上能看到每一轮的完整 diff。
set -euo pipefail
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT"

if [ -z "${DEPLOY_KEY:-}" ] && [ -f "$HOME/.ssh/<ssh-key>" ]; then
  export DEPLOY_KEY="$HOME/.ssh/<ssh-key>"
fi

echo "════ 1/2 同步 GitHub 镜像（<user>/kantai）════"
DRY_ARGS=()
for arg in "$@"; do [ "$arg" = "--dry-run" ] && DRY_ARGS+=(--dry-run); done
bash "$ROOT/scripts/github-sync.sh" ${DRY_ARGS[@]+"${DRY_ARGS[@]}"}

echo "════ 2/2 部署服务器 ════"
exec bash "$ROOT/scripts/deploy.sh" "$@"
