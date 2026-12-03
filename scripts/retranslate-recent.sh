#!/usr/bin/env bash
# 用智谱主力通道重译数据库里最新的 15–20 篇新闻（本机/服务器运行；只读线上库以外
# 的唯一副作用是覆写 articles.title_zh / body_zh，因此 DRY=1 可先看对照）。
#
# 用法：
#   bash scripts/retranslate-recent.sh              # 默认重译 20 篇
#   LIMIT=15 bash scripts/retranslate-recent.sh     # 自定义篇数
#   DRY=1 LIMIT=5 bash scripts/retranslate-recent.sh  # 只看新旧对照，不写库
#   KEY=<完整 sha1 key> bash scripts/retranslate-recent.sh  # 只重译单篇（?key= 复核）
#
# 说明：
#  - 必须在部署新代码并重启之后运行，否则跑的还是旧 prompt 逻辑。
#  - 新增的译名一致性检查会让失败篇目重试一次（单篇最长约 2×60s），因此 chunk=4、
#    curl 超时 600s，避免整批被 300s 超时打断。
#  - 单篇 key 可从数据库取：select key from articles order by fetched_at desc limit 5;
#
# 前置：站点在 127.0.0.1:3100 运行、`.env.local` 已配置 ZHIPU_API_KEY。
# 输出：/tmp/retranslate-<时间>.json（新旧标题对照 + provider 统计）
set -euo pipefail

BASE="${BASE:-http://127.0.0.1:3100}"
LIMIT="${LIMIT:-20}"
DRY="${DRY:-0}"
KEY="${KEY:-}"
CHUNK=4
OUT="/tmp/retranslate-$(date +%Y%m%d-%H%M%S).json"

echo "[]" > "$OUT"

# ── 单篇复核模式（?key= 精确匹配完整 key）─────────────────────────────
if [ -n "$KEY" ]; then
  url="${BASE}/api/news/retranslate?key=${KEY}"
  if [ "$DRY" = "1" ]; then url="${url}&dry=1"; fi
  echo "→ GET ${url}"
  body=$(curl -s -m 600 "$url")
  echo "$body" | python3 -m json.tool 2>/dev/null || echo "$body"
  echo "完整响应已打印；标题对照见上方 items[0].titleBefore / titleAfter"
  exit 0
fi

offset=0
sum_provider_zhipu=0
sum_provider_index=0
sum_failed=0
sum_changed=0

while [ "$offset" -lt "$LIMIT" ]; do
  url="${BASE}/api/news/retranslate?limit=${CHUNK}&offset=${offset}"
  if [ "$DRY" = "1" ]; then url="${url}&dry=1"; fi
  echo "→ GET ${url}"
  body=$(curl -s -m 600 "$url")
  echo "$body" | head -c 400
  echo

  # 累加统计（用 python 解析，容器里一定有 python3；没有就用 grep 兜底）
  python3 - "$OUT" "$body" <<'PY'
import json, sys
out, body = sys.argv[1], sys.argv[2]
try:
    data = json.loads(body)
except Exception:
    print("  ! 响应不是 JSON，跳过", file=sys.stderr); sys.exit(0)
try:
    with open(out) as f:
        acc = json.load(f)
except Exception:
    acc = []
acc.append(data)
with open(out, "w") as f:
    json.dump(acc, f, ensure_ascii=False, indent=1)
PY

  z=$(echo "$body" | grep -o '"provider":"zhipu"' | wc -l | tr -d ' ')
  i=$(echo "$body" | grep -o '"provider":"index"' | wc -l | tr -d ' ')
  f=$(echo "$body" | grep -o '"failed":[0-9]*' | head -1 | cut -d: -f2)
  c=$(echo "$body" | grep -o '"changed":true' | wc -l | tr -d ' ')
  sum_provider_zhipu=$((sum_provider_zhipu + z))
  sum_provider_index=$((sum_provider_index + i))
  sum_failed=$((sum_failed + ${f:-0}))
  sum_changed=$((sum_changed + c))

  offset=$((offset + CHUNK))
  done_flag=$(echo "$body" | grep -o '"done":true' | head -1)
  if [ -n "$done_flag" ]; then break; fi
done

echo "---------------------------------------------"
echo "重译完成：智谱 ${sum_provider_zhipu} 条 / B站降级 ${sum_provider_index} 条 / 失败 ${sum_failed} / 标题变化 ${sum_changed}"
echo "完整对照：${OUT}"
