#!/bin/bash
# 历史赛季夜间回填：串行 curl 本机 /api/db/seed-history，直到 done:true。
#
# 用法（服务器上；前提：3100 端口的 Next.js 已在跑）：
#   setsid nohup ./scripts/seed-history-night.sh >/dev/null 2>&1 &
#   看进度：tail -f .data/seed-history.log
#
# 为什么串行 + 1 req/s：fotmob 的 CloudFront 对服务器出口 IP 限速，1 req/s 是实测
# 安全速率；并发抓会 403 反而更慢。flock 防止重复启动两个循环同时写 SQLite。
#
# 环境变量（都有默认值；正式全量用默认即可）：
#   BASE=http://127.0.0.1:3100  Next 服务地址
#   LEAGUES=100                 只回填按赛程数排序的前 N 个联赛（0 = 全部 318 个）
#   MAX_SEASONS=20              每个联赛回填几个已完赛赛季（从近到远）
#   LIMIT=2                     每次 HTTP 调用最多抓几个赛季（接口内部还有 1s 间隔）
#
# 100 联赛 × 20 赛季 ≈ 2000 个赛季：按 1 req/s 间隔 + 单请求 0.6-0.8s 延迟，
# 实测约 1.7-1.8s/赛季 ≈ 55-65 分钟；全部 318 个联赛（约 6300 个赛季）≈ 3 小时。
# 若被 CloudFront 限流，脚本每 5 分钟重试同一季，总时长另加等待（等满 2 小时放弃）。
set -u
cd "$(dirname "$0")/.." || exit 1
mkdir -p .data

exec 9>.data/seed-history.lock
if ! flock -n 9; then
  echo "already running" >> .data/seed-history.log
  exit 1
fi

BASE="${BASE:-http://127.0.0.1:3100}"
LEAGUES="${LEAGUES:-100}"
MAX_SEASONS="${MAX_SEASONS:-20}"
LIMIT="${LIMIT:-2}"
LOG=.data/seed-history.log
cursor=0
blocked=0
started=$(date +%s)

echo "=== $(date '+%F %T') 开始 cursor=$cursor leagues=$LEAGUES maxSeasons=$MAX_SEASONS ===" >> "$LOG"

for _ in $(seq 1 20000); do
  out=$(curl -s -m 280 "$BASE/api/db/seed-history?cursor=$cursor&limit=$LIMIT&maxSeasons=$MAX_SEASONS&leagues=$LEAGUES")
  ts=$(date '+%F %T')

  if [ -z "$out" ]; then
    echo "$ts empty response cursor=$cursor (sleep 20)" >> "$LOG"
    sleep 20
    continue
  fi

  echo "$ts $out" >> "$LOG"

  if echo "$out" | grep -q '"done":true'; then
    elapsed=$(( $(date +%s) - started ))
    echo "$ts ALL-DONE cursor=$cursor elapsed=${elapsed}s" >> "$LOG"
    break
  fi

  # 顶层错误（401/403/502 等）：退避后重试同一个 cursor。
  # 必须锚定行首，否则失败的赛季也会出现在 failures[].error 里，被误判成顶层错误。
  if echo "$out" | grep -q '^{"error"'; then
    echo "$ts TOP-ERROR cursor=$cursor (sleep 30)" >> "$LOG"
    sleep 30
    continue
  fi

  # 上游把我们限流了（403/429/5xx）：cursor 没动，歇 5 分钟再试同一季。
  # 连等 2 小时还是被限就放弃，避免整夜空转；明晚再跑会从同一 cursor 继续。
  if echo "$out" | grep -q '"blocked":true'; then
    blocked=$((blocked + 1))
    echo "$ts BLOCKED cursor=$cursor (wait 300s, n=$blocked)" >> "$LOG"
    if [ "$blocked" -ge 24 ]; then
      echo "$ts BLOCKED-GIVEUP cursor=$cursor (2h, retry next night)" >> "$LOG"
      break
    fi
    sleep 300
    continue
  fi
  blocked=0

  next=$(echo "$out" | sed -n 's/.*"cursor":\([0-9]*\).*/\1/p')
  case "$next" in
    '' | *[!0-9]*) next="" ;;
  esac
  if [ -n "$next" ] && [ "$next" -ge "$cursor" ]; then
    cursor=$next
  fi

  # 本轮有永久失败赛季（404/该赛季上游没有）就多等一会儿，别让上游觉得我们在硬刷。
  if ! echo "$out" | grep -q '"failures":\[\]'; then
    sleep 15
  fi
done

echo "=== $(date '+%F %T') 结束 cursor=$cursor ===" >> "$LOG"
