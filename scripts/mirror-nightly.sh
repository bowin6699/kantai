#!/usr/bin/env bash
# 夜间镜像刷新（在服务器上由 cron 调用）。
#
#   每天 04:10  当季联赛榜单：60 个联赛 × 1 个赛季 ≈ 60 个 CDN 请求（data.fotmob.com）
#   每周六 03:00 球员生涯：top5 联赛 ≈ 2 100 人，1 req/s 约 85 分钟
#
# 为什么放在夜里：镜像只是兜底，白天刷新会和真实用户抢上游额度、也占 CPU。
# 为什么可以直接跑脚本：这两条链路都走 data.fotmob.com 静态 CDN（不是 api/data/*），
# 按 1 req/s 限速长期实测无 403；令牌桶只作用在 Next 的 BFF 上。
#
# 用法：
#   ./scripts/mirror-nightly.sh leaders     # 只刷当季榜单
#   ./scripts/mirror-nightly.sh careers     # 只刷球员生涯
#   ./scripts/mirror-nightly.sh both
#
# 日志：.data/mirror-nightly.log
set -uo pipefail

cd "$(dirname "$0")/.." || exit 1
export PATH=/usr/local/node24/bin:$PATH
export NODE_OPTIONS=--max-old-space-size=1024

MODE="${1:-leaders}"
LOG=".data/mirror-nightly.log"
LOCKPID=".data/.mirror-nightly.pid"

mkdir -p .data

# 单实例锁（PID 文件 + 存活检测）。
# 不用 flock：flock 的 fd 会被子进程（curl/sleep）继承，父进程退出后锁还被
# 某个 sleep 持有，导致「明明没在跑却一直 skip」。PID 文件没有这个坑，
# 进程被杀后残留的文件也能靠 kill -0 判定为失效。
if [ -f "$LOCKPID" ]; then
  OTHER=$(cat "$LOCKPID" 2>/dev/null || true)
  if [ -n "$OTHER" ] && kill -0 "$OTHER" 2>/dev/null; then
    echo "[$(date '+%F %T')] another mirror job (pid $OTHER) is running, skip ($MODE)" >>"$LOG"
    exit 0
  fi
fi
echo $$ >"$LOCKPID"
trap 'rm -f "$LOCKPID"' EXIT

log() {
  echo "[$(date '+%F %T')] $*" >>"$LOG"
}

# 解析 seed-leaders 响应：输出「done nextCursor blocked」，解析失败输出「err 0 0」
# blocked=true 表示上游在限流（403/429），这时 cursor 不会前进，必须等一会儿再试，
# 不能当成「卡住」——夜里跑的时候上游偶尔会给一两下 429。
parse_progress() {
  python3 -c 'import sys, json
raw = sys.stdin.read()
try:
    data = json.loads(raw)
except Exception:
    print("err 0 0")
    raise SystemExit
done = "1" if data.get("done") else "0"
blocked = "1" if data.get("blocked") else "0"
try:
    nxt = int(data.get("nextCursor") or 0)
except Exception:
    nxt = 0
print(done, nxt, blocked)'
}

run_leaders() {
  log "leaders: start"
  local cursor=0 tries=0 blocked_tries=0 resp done_flag next blocked body
  while :; do
    # 连续被拦 3 次后切到 forceSkip：把当前项记为失败并继续推进，
    # 避免一个被上游限流的资源卡死整晚任务（失败项下次夜间任务会重扫）。
    local skip_flag=""
    if [ "$blocked_tries" -ge 3 ]; then skip_flag="&forceSkip=1"; fi
    resp=$(curl -s -m 900 "http://127.0.0.1:3100/api/db/seed-leaders?cursor=${cursor}&limit=10&maxSeasons=1&refresh=1${skip_flag}" 2>/dev/null || true)
    body=$(printf '%s' "$resp" | head -c 200)
    read -r done_flag next blocked < <(printf '%s' "$resp" | parse_progress)

    if [ "$done_flag" = "err" ]; then
      tries=$((tries + 1))
      log "leaders: bad response (try $tries): $body"
      # 部署重启会打断在途请求，连续空响应也可能只是服务在重启；给足重试
      if [ "$tries" -ge 6 ]; then
        log "leaders: giving up after $tries bad responses"
        return 1
      fi
      sleep 45
      continue
    fi

    if [ "$blocked" = "1" ]; then
      blocked_tries=$((blocked_tries + 1))
      # 第一次被拦歇 2 分钟就够（CDN 的突发窗口很短）；连续被拦才逐步拉长。
      local nap=120
      if [ "$blocked_tries" -ge 3 ]; then nap=300; fi
      log "leaders: upstream blocked at cursor=$cursor (try $blocked_tries), sleep ${nap}s"
      if [ "$blocked_tries" -ge 8 ]; then
        log "leaders: giving up — upstream keeps blocking"
        return 1
      fi
      sleep "$nap"
      continue
    fi

    if [ "$done_flag" = "1" ]; then
      log "leaders: done — $body"
      return 0
    fi

    if [ "$next" = "$cursor" ]; then
      # 没 blocked 但 cursor 不前进：多半是本批里所有联赛都「没有这个赛季」，
      # 路由会自己跳过并返回同一个 cursor；正确做法是等路由内部推进，这里只重试几次。
      tries=$((tries + 1))
      log "leaders: cursor stuck at $cursor (try $tries): $body"
      if [ "$tries" -ge 5 ]; then
        log "leaders: giving up at cursor=$cursor"
        return 1
      fi
      sleep 30
      continue
    fi

    cursor="$next"
    tries=0
    if [ -n "$skip_flag" ]; then
      log "leaders: forceSkip advanced cursor to $cursor"
      blocked_tries=0
    fi
    blocked_tries=0
    log "leaders: progress cursor=$cursor"
    sleep 4
  done
}

run_careers() {
  log "careers: start"
  if ! /usr/local/node24/bin/node scripts/seed-careers.mjs --onlyTop=5 --gap=1000 >>"$LOG" 2>&1; then
    log "careers: script failed (see above)"
    return 1
  fi
  log "careers: done"
}

case "$MODE" in
  leaders) run_leaders ;;
  careers) run_careers ;;
  both)
    run_leaders
    run_careers
    ;;
  *)
    echo "usage: $0 [leaders|careers|both]" >&2
    exit 2
    ;;
esac
