#!/usr/bin/env bash
# SAEC ERP — daily backup (cron-ready): pg_dump + uploads archive,
# 14-day retention, optional rclone off-server sync.
# Cron example: 0 2 * * * /var/www/erp.adelphostech.com/deploy/backup.sh >> /var/log/saec-erp-backup.log 2>&1
set -euo pipefail

REPO_ROOT="$(cd "$(dirname "$0")/.." && pwd)"
BACKUP_DIR="${BACKUP_DIR:-/var/backups/saec-erp/daily}"
RETENTION_DAYS="${RETENTION_DAYS:-14}"
TS="$(date +%Y%m%d)"

[[ -f "$REPO_ROOT/.env" ]] && { set -a; source "$REPO_ROOT/.env"; set +a; }
APP_ROOT="${ERP_APP_ROOT:-$REPO_ROOT}"
PUB="${PUBLIC_UPLOADS_DIR:-$APP_ROOT/public/uploads}"
PRIV="${PRIVATE_UPLOADS_DIR:-$APP_ROOT/private_uploads}"

mkdir -p "$BACKUP_DIR"
[[ -n "${DATABASE_URL:-}" ]] || { echo "ERROR: DATABASE_URL unset"; exit 1; }

echo "[$(date -Is)] pg_dump -> $BACKUP_DIR/saec_erp_${TS}.dump"
PG_URL="$(printf '%s' "$DATABASE_URL" | sed -E -e 's/([?&])schema=[^&]*&/\1/' -e 's/[?&]schema=[^&]*$//')"
pg_dump "$PG_URL" -Fc -f "$BACKUP_DIR/saec_erp_${TS}.dump"

echo "[$(date -Is)] uploads -> $BACKUP_DIR/uploads_${TS}.tar.gz"
tar -czf "$BACKUP_DIR/uploads_${TS}.tar.gz" \
  -C "$(dirname "$PUB")" "$(basename "$PUB")" \
  -C "$(dirname "$PRIV")" "$(basename "$PRIV")"

echo "[$(date -Is)] pruning backups older than ${RETENTION_DAYS}d"
find "$BACKUP_DIR" -type f -mtime "+${RETENTION_DAYS}" -delete

if [[ -n "${RCLONE_REMOTE:-}" ]]; then
  echo "[$(date -Is)] rclone sync -> $RCLONE_REMOTE"
  rclone sync "$BACKUP_DIR" "$RCLONE_REMOTE" --min-age 1s
fi
echo "[$(date -Is)] backup complete"
