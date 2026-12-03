#!/usr/bin/env bash
# Round 34：Next.js 运行时缓存自动配额清理（防 ISR 缓存撑爆磁盘）
#
# 背景：2026-11-28 GPTBot/ClaudeBot 单日约 7 万次抓取 /match、/players 等 ISR 动态页，
# 使 .next/server/route-cache 涨到 14GB、.next/cache/fetch-cache 涨到 7.4GB，
# 40G 根分区 100% 满 → Nginx 缓存写盘 ENOSPC → 响应截断（约 138KB）／子页 0 字节。
#
# 规则：
#   1) route-cache 中超过 6 小时的文件删除；
#   2) fetch-cache 中超过 48 小时的文件删除；
#   3) 若 .next 总计 > 2GB，按文件修改时间从旧到新删除，直到 < 1.5GB；
#   4) 备份目录（项目 _backups、/root/onefootball-backups）只保留最新 2 份。
#
# 由 cron 每天 04:40 执行：见 crontab。
set -uo pipefail

APP=/www/wwwroot/onefootball
NEXT=$APP/.next
ROUTE=$NEXT/server/route-cache
FETCH=$NEXT/cache/fetch-cache
LOG=$APP/.data/cache-prune.log

log() { printf '[%s] %s\n' "$(date '+%F %T')" "$*"; }

KB2B=1024
du_kb() { du -sk "$1" 2>/dev/null | awk '{print $1}'; }

log "=== prune start ==="
log "before: .next=$(du -sh "$NEXT" 2>/dev/null | cut -f1) route=$(du -sh "$ROUTE" 2>/dev/null | cut -f1) fetch=$(du -sh "$FETCH" 2>/dev/null | cut -f1) disk=$(df -h / | awk 'NR==2{print $4" free "$5" used"}')"

# 1) route-cache：> 6 小时
if [ -d "$ROUTE" ]; then
  n=$(find "$ROUTE" -type f -mmin +360 2>/dev/null | wc -l)
  find "$ROUTE" -type f -mmin +360 -delete 2>/dev/null
  find "$ROUTE" -type d -empty -delete 2>/dev/null
  log "route-cache: removed files older than 6h (candidates=$n)"
fi

# 2) fetch-cache：> 48 小时
if [ -d "$FETCH" ]; then
  n=$(find "$FETCH" -type f -mmin +2880 2>/dev/null | wc -l)
  find "$FETCH" -type f -mmin +2880 -delete 2>/dev/null
  find "$FETCH" -type d -empty -delete 2>/dev/null
  log "fetch-cache: removed files older than 48h (candidates=$n)"
fi

# 3) 总量配额：> 2GB 时删最旧文件到 < 1.5GB
MAX_KB=$((2 * KB2B * KB2B))
TARGET_KB=$((1536 * KB2B))
total=$(du_kb "$NEXT")
if [ "${total:-0}" -gt "$MAX_KB" ]; then
  log "quota: .next=${total}KB > 2GB, trimming to < 1.5GB"
  # 旧文件优先；只碰运行时缓存目录，绝不触碰构建产物（chunks/static/server/app）
  find "$ROUTE" "$FETCH" -type f -printf '%T@ %p\n' 2>/dev/null \
    | sort -n | head -n 200000 | cut -d' ' -f2- \
    | while IFS= read -r f; do
        [ -f "$f" ] || continue
        rm -f "$f" 2>/dev/null
        cur=$(du_kb "$NEXT")
        [ "${cur:-0}" -le "$TARGET_KB" ] && break
      done
  log "quota: after trim .next=$(du -sh "$NEXT" 2>/dev/null | cut -f1)"
fi

# 4) 备份只保留最新 2 份（部署备份策略）
for dir in "$APP/_backups" /root/onefootball-backups; do
  [ -d "$dir" ] || continue
  if [ "$dir" = "$APP/_backups" ]; then
    ls -1dt "$dir"/*/ 2>/dev/null | tail -n +3 | xargs -r rm -rf
  else
    ls -1t "$dir"/*.tar.gz 2>/dev/null | tail -n +3 | xargs -r rm -f
  fi
  log "backups: $dir kept newest 2"
done

log "after: .next=$(du -sh "$NEXT" 2>/dev/null | cut -f1) disk=$(df -h / | awk 'NR==2{print $4" free "$5" used"}')"
log "=== prune done ==="
