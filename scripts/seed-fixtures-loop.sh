#!/bin/bash
# 服务器端：分页回填所有联赛的赛程（fixtures）到本地 SQLite。
# 用法（任意目录）：nohup ./scripts/seed-fixtures-loop.sh &
cd "$(dirname "$0")/.." || exit 1
c=0
for i in $(seq 1 400); do
  out=$(curl -s -m 280 "http://127.0.0.1:3100/api/db/seed-all?refresh=1&fixturesOnly=1&limit=8&cursor=$c")
  echo "$(date +%H:%M:%S) cursor=$c $out" >> .data/seed-fixtures.log
  echo "$out" | grep -q "\"done\":true" && { echo "ALL-DONE" >> .data/seed-fixtures.log; break; }
  n=$(echo "$out" | sed -n 's/.*"nextCursor":\([0-9]*\).*/\1/p')
  [ -n "$n" ] && c=$n
  echo "$out" | grep -q "\"error\"" && sleep 20
  echo "$out" | grep -q '\\"matches\\":0' && sleep 5
done
