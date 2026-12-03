#!/usr/bin/env bash
# 把当前 HEAD 导出为「精简脱敏镜像」提交到 GitHub（<user>/kantai）。
#
# 定位：GitHub 是给其他 AI/人审阅用的只读镜像，不是完整历史仓库；
#       本地 the-stand/ 与服务器裸库才是完整历史。每一次发布（release.sh）都会先跑本脚本，
#       保证 GitHub main 与实际上线代码一致，且每轮一个提交、彼此能看到 diff。
#
# 用法：
#   bash scripts/github-sync.sh              # 同步当前 HEAD 到 GitHub
#   bash scripts/github-sync.sh --dry-run    # 只导出+检查+统计，不提交不推送
#   bash scripts/github-sync.sh --force      # 首次/历史不一致时强推（慎用）
#   GH_SEED_COUNT=9 bash scripts/github-sync.sh   # 镜像为空时，回填最近 N 个提交作为历史
#
# 环境变量：
#   GH_KANTAI_DIR  镜像仓库与部署密钥目录，默认 <repo>/../.gh-kantai
#   GH_REMOTE_NAME 镜像 remote 名，默认 github
#   GH_URL         GitHub 地址，默认 git@github.com:<user>/kantai.git
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
GH_DIR="${GH_KANTAI_DIR:-$ROOT/../.gh-kantai}"
MIRROR="$GH_DIR/mirror"
KEY="${GH_KANTAI_KEY:-$GH_DIR/kantai_deploy}"
REMOTE_NAME="${GH_REMOTE_NAME:-github}"
GH_URL="${GH_URL:-git@github.com:<user>/kantai.git}"
SEED_COUNT="${GH_SEED_COUNT:-9}"

DRY=0; FORCE=0
for arg in "$@"; do
  case "$arg" in
    --dry-run) DRY=1 ;;
    --force) FORCE=1 ;;
    *) echo "未知参数: $arg" >&2; exit 2 ;;
  esac
done

cd "$ROOT"
[ -d .git ] || { echo "❌ 当前目录不是 git 仓库: $ROOT" >&2; exit 1; }
[ -f "$KEY" ] || { echo "❌ 找不到 GitHub 部署密钥: $KEY" >&2; exit 1; }
chmod 600 "$KEY" 2>/dev/null || true
export GIT_SSH_COMMAND="ssh -i $(printf '%q' "$KEY") -o StrictHostKeyChecking=no -o UserKnownHostsFile=/dev/null -o LogLevel=ERROR"

HEAD_SHA="$(git rev-parse HEAD)"
HEAD_SHORT="$(git rev-parse --short HEAD)"
HEAD_SUBJECT="$(git log -1 --format=%s)"

# ── 导出 + 脱敏 ──────────────────────────────────────────────────────────────
EXPORT_DIR="$(mktemp -d /tmp/gh-kantai-export.XXXXXX)"
trap 'rm -rf "$EXPORT_DIR"' EXIT

export_tree() { # $1 = git rev ; $2 = 输出目录
  local rev="$1" out="$2"
  rm -rf "$out"; mkdir -p "$out"
  git archive "$rev" | tar -x -C "$out"
  # 1) 剔除本机日志与大体量截图（约 320MB）
  rm -rf "$out/logs"
  find "$out/docs" -type f \( -iname '*.png' -o -iname '*.jpg' -o -iname '*.jpeg' -o -iname '*.webp' -o -iname '*.gif' \) -delete 2>/dev/null || true
  # 2) 本机态文件：清空设备 ID（aha/TinyStorage）
  if [ -f "$out/aha/TinyStorage" ]; then
    printf '{"tiny_storage_data":{}}' > "$out/aha/TinyStorage"
  fi
  # 3) 文本脱敏（grep -I 跳过二进制）
  local files
  files="$(grep -rIl -e 'user@example.com' -e 'user2@example.com' -e '/Users/<user>' \
      -e '39\.96\.30\.141' -e '<ssh-key>' -e '<user-home>' -e '<prod-host>' \
      -e '<user>' "$out" 2>/dev/null || true)"
  if [ -n "$files" ]; then
    echo "$files" | while IFS= read -r f; do
      sed -i \
        -e 's#<user>@126\.com#user@example.com#g' \
        -e 's#<user>@163\.com#user2@example.com#g' \
        -e 's#/Users/<user>#/Users/<user>#g' \
        -e 's#<user-home>#<user-home>#g' \
        -e 's#39\.96\.30\.141#<prod-server-ip>#g' \
        -e 's#<prod-host>#<prod-host>#g' \
        -e 's#<ssh-key>#<ssh-key>#g' \
        -e 's#<user>#<user>#g' "$f"
    done
  fi
}

check_clean() { # 检查导出物里是否还残留敏感串
  local out="$1" hits
  hits="$(grep -rIn -e '<user>@' -e '/Users/<user>' -e '39\.96\.30\.141' \
      -e '<ssh-key>' -e '<user-home>' -e '<prod-host>' "$out" 2>/dev/null || true)"
  if [ -n "$hits" ]; then
    echo "❌ 脱敏检查未通过，仍残留敏感串：" >&2
    echo "$hits" | head -10 >&2
    exit 1
  fi
}

# ── 初始化镜像仓库 ───────────────────────────────────────────────────────────
mkdir -p "$GH_DIR"
if [ ! -d "$MIRROR/.git" ]; then
  echo "== 初始化 GitHub 镜像仓库: $MIRROR"
  [ "$DRY" = "1" ] || { mkdir -p "$MIRROR"; git -C "$MIRROR" init -q -b main; git -C "$MIRROR" remote add "$REMOTE_NAME" "$GH_URL" 2>/dev/null || git -C "$MIRROR" remote set-url "$REMOTE_NAME" "$GH_URL"; }
fi

commit_mirror() { # $1 = rev ; $2 = 提交信息（多行）
  local rev="$1" msg="$2" tmp
  tmp="$(mktemp -d /tmp/gh-kantai-tree.XXXXXX)"
  export_tree "$rev" "$tmp"
  check_clean "$tmp"
  # 镜像工作区 = 该提交的过滤树
  find "$MIRROR" -mindepth 1 -maxdepth 1 ! -name .git -exec rm -rf {} +
  ( cd "$tmp" && tar -cf - . ) | ( cd "$MIRROR" && tar -xf - )
  rm -rf "$tmp"
  git -C "$MIRROR" add -A
  if git -C "$MIRROR" diff --cached --quiet; then
    echo "   镜像内容无变化，跳过提交"
    return 1
  fi
  git -C "$MIRROR" -c user.name="kantai-mirror" -c user.email="mirror@stand.local" commit -q -m "$msg"
  return 0
}

# ── 首次：回填最近 N 个提交，建立可看 diff 的历史 ───────────────────────────
if [ ! "$(git -C "$MIRROR" rev-list --count --all 2>/dev/null || echo 0)" -gt 0 ] 2>/dev/null; then
  echo "== 镜像为空：回填最近 $SEED_COUNT 个提交作为历史"
  mapfile -t REVS < <(git rev-list --reverse "HEAD~$((SEED_COUNT-1))..HEAD" 2>/dev/null || git rev-list --reverse HEAD)
  for rev in "${REVS[@]}"; do
    subject="$(git log -1 --format=%s "$rev")"
    body="$(git log -1 --format=%b "$rev" | head -5)"
    msg="$subject"
    [ -n "$body" ] && msg="$msg

$body"
    msg="$msg

(synced from $(git rev-parse --short "$rev"))"
    echo "   + $rev  $subject"
    [ "$DRY" = "1" ] || commit_mirror "$rev" "$msg" || true
  done
else
  # 已同步过同一 HEAD 则跳过
  LAST_MSG="$(git -C "$MIRROR" log -1 --format=%B 2>/dev/null || true)"
  if echo "$LAST_MSG" | grep -q "synced from $HEAD_SHORT)"; then
    echo "== 镜像已包含当前 HEAD ($HEAD_SHORT)，跳过提交，直接检查推送"
  else
    MSG="$HEAD_SUBJECT

(synced from $HEAD_SHORT)"
    echo "== 同步 HEAD $HEAD_SHORT：$HEAD_SUBJECT"
    [ "$DRY" = "1" ] || commit_mirror "$HEAD_SHA" "$MSG" || exit 0
  fi
fi

if [ "$DRY" = "1" ]; then
  echo "== --dry-run：已导出并校验脱敏，未提交/未推送"
  echo "   镜像文件数: $(find "$MIRROR" -type f -not -path '*/.git/*' 2>/dev/null | wc -l | tr -d ' ')"
  exit 0
fi

# ── 推送 ─────────────────────────────────────────────────────────────────────
echo "== 推送到 GitHub"
PUSH_ARGS=(push "$REMOTE_NAME" main:main)
if [ "$FORCE" = "1" ]; then PUSH_ARGS+=(--force); fi
if ! git -C "$MIRROR" "${PUSH_ARGS[@]}" 2>&1 | tail -5; then
  echo "❌ 推送失败。若这是首次同步或远端历史与本镜像不同源，请加 --force 重试：" >&2
  echo "   bash scripts/github-sync.sh --force" >&2
  exit 1
fi
echo "✅ GitHub 已更新：$(git -C "$MIRROR" log -1 --format='%h %s')"
echo "   https://github.com/<user>/kantai"
