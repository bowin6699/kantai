#!/usr/bin/env bash
# 服务器端备份（在服务器上跑）：源码 + 数据库 + 邮件配置 + nginx vhost + crontab
# 用法：bash scripts/backup-server.sh [保留份数，默认 2]
# 2026-11-28：默认保留份数 7 → 2（40G 磁盘，7 份源码+数据库备份约 2.1G，曾加速磁盘耗尽）
set -euo pipefail

APP=/www/wwwroot/onefootball
DEST=$APP/_backups
KEEP=${1:-2}
TS=$(date +%Y%m%d-%H%M)
OUT=$DEST/$TS
mkdir -p "$OUT"

cd "$APP"

# 1) 源码（只打部署需要的目录/文件，不含 node_modules/.next/.data）
tar -czf "$OUT/source.tar.gz" \
  app components lib scripts public db \
  package.json package-lock.json next.config.ts tsconfig.json \
  ecosystem.config.cjs components.json eslint.config.mjs components.json \
  AGENTS.md HANDOFF.md docs 2>/dev/null || true

# 2) 数据库（用 sqlite3 在线备份，避免拷到半写状态）
sqlite3 .data/onefootball.db ".backup '$OUT/onefootball.db'"

# 3) 配置与数据
cp -a .data/mail.json "$OUT/mail.json" 2>/dev/null || true
cp -a ecosystem.config.cjs "$OUT/ecosystem.config.cjs" 2>/dev/null || true
cp -a /www/server/panel/vhost/nginx/kantai.bwin369.fun.conf "$OUT/nginx-vhost.conf" 2>/dev/null || true
crontab -l > "$OUT/crontab.txt" 2>/dev/null || true
ls -la "$OUT" > "$OUT/MANIFEST.txt"
sha1sum "$OUT"/* >> "$OUT/MANIFEST.txt" 2>/dev/null || true

# 4) 第二份（独立目录，避免和 _backups 一起被误删）
SECOND=/root/onefootball-backups
mkdir -p "$SECOND"
tar -czf "$SECOND/$TS.tar.gz" -C "$DEST" "$TS"

# 5) 轮转：保留最近 KEEP 份
ls -1dt "$DEST"/*/ 2>/dev/null | tail -n +$((KEEP + 1)) | xargs -r rm -rf
ls -1t "$SECOND"/*.tar.gz 2>/dev/null | tail -n +$((KEEP + 1)) | xargs -r rm -f

echo "backup ok: $OUT ($(du -sh "$OUT" | cut -f1)) + $SECOND/$TS.tar.gz"
