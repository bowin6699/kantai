#!/bin/bash
# 夜间数据回填：先补球队阵容，再补已完赛比赛事件。
# 用法（服务器上）：setsid nohup ./scripts/backfill-night.sh >/dev/null 2>&1 &
#
# 为什么要串行：两个脚本都写同一个 SQLite，并发写会互相锁；
# 另外 fotmob 对同一出口 IP 的并发抓取很敏感（2026-11-12 高并发被封约 5 分钟）。
set -u
cd "$(dirname "$0")/.." || exit 1
export PATH=/usr/local/node24/bin:$PATH
mkdir -p .data

exec 9>.data/backfill.lock
if ! flock -n 9; then
  echo "already running" >> .data/backfill.log
  exit 1
fi

echo "=== $(date '+%F %T') 阵容开始 ===" >> .data/backfill.log
nice -n 10 node scripts/seed-rosters-local.mjs --workers=3 >> .data/seed-rosters.log 2>&1
echo "=== $(date '+%F %T') 阵容结束 ===" >> .data/backfill.log

echo "=== $(date '+%F %T') 事件开始 ===" >> .data/backfill.log
nice -n 10 node scripts/seed-events-local.mjs --workers=3 >> .data/seed-events.log 2>&1
echo "=== $(date '+%F %T') 事件结束 ===" >> .data/backfill.log
