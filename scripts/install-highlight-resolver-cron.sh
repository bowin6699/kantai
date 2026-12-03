#!/usr/bin/env bash
# Round 46：安装 hoofoot 集锦流解析器的周期 cron（幂等，仅 root/服务器）。
#
#   bash scripts/install-highlight-resolver-cron.sh           # 安装/更新
#   bash scripts/install-highlight-resolver-cron.sh --remove  # 卸载
#
# 作用：每 20 分钟（5/25/45 分，避开整点 prefetch 高峰）用 node24 跑一次解析器，
# 把新出现/已失效的集锦流补进 match_highlight_streams。
# 脚本自身用 .data/hl-resolver.lck 目录锁互斥，不会叠加运行。
set -euo pipefail

APP_DIR="${APP_DIR:-/www/wwwroot/onefootball}"
NODE_BIN="${NODE_BIN:-/usr/local/node24/bin/node}"
LOG_FILE="${LOG_FILE:-/www/wwwlogs/hl-resolver.log}"
CRON_TAG="hl-resolver"
CRON_LINE="5,25,45 * * * * cd ${APP_DIR} && ${NODE_BIN} scripts/resolve-highlight-streams.mjs --limit 6 --stale-hours 6 >> ${LOG_FILE} 2>&1 # ${CRON_TAG}"

CURRENT="$(crontab -l 2>/dev/null || true)"

if [[ "${1:-}" == "--remove" ]]; then
  BACKUP="/tmp/crontab-backup-$(date +%Y%m%d-%H%M%S).txt"
  printf '%s\n' "${CURRENT}" > "${BACKUP}"
  printf '%s\n' "${CURRENT}" | grep -v "# ${CRON_TAG}" | sed '/^$/d' | crontab - || true
  echo "[hl-resolver] cron 已移除（备份: ${BACKUP}）"
  exit 0
fi

if [[ ! -x "${NODE_BIN}" ]]; then
  echo "[hl-resolver] 找不到 node: ${NODE_BIN}（可用 NODE_BIN= 覆盖）" >&2
  exit 1
fi
if [[ ! -f "${APP_DIR}/scripts/resolve-highlight-streams.mjs" ]]; then
  echo "[hl-resolver] 找不到脚本: ${APP_DIR}/scripts/resolve-highlight-streams.mjs" >&2
  exit 1
fi
mkdir -p "$(dirname "${LOG_FILE}")"

KEEP="$(printf '%s\n' "${CURRENT}" | grep -v "# ${CRON_TAG}" || true)"
{
  printf '%s\n' "${KEEP}"
  printf '%s\n' "${CRON_LINE}"
} | sed '/^$/d' | crontab -

echo "[hl-resolver] 已安装 cron："
crontab -l | grep "# ${CRON_TAG}"
echo "[hl-resolver] 日志：${LOG_FILE}"
