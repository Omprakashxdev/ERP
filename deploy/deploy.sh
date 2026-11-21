#!/usr/bin/env bash
# SAEC ERP — guarded deploy. Refuses to run if uploads would land in a
# build-owned (.next/) directory, aborts on stray untracked uploads in
# standalone, and backs up DB + uploads before touching anything.
# Usage (from repo root on the app server):  bash deploy/deploy.sh
set -euo pipefail

REPO_ROOT="$(cd "$(dirname "$0")/.." && pwd)"
cd "$REPO_ROOT"

PM2_APP="${PM2_APP:-erp-adelphos}"
BACKUP_DIR="${BACKUP_DIR:-/var/backups/saec-erp/pre-deploy}"
SITE_URL="${SITE_URL:-https://erp.adelphostech.com}"
TS="$(date +%Y%m%d_%H%M%S)"

echo "==> Loading .env"
[[ -f .env ]] || { echo "ABORT: .env missing in $REPO_ROOT"; exit 1; }
set -a; source .env; set +a

# ── Resolve storage roots (mirrors src/lib/app-root.ts) ────────────────
APP_ROOT="${ERP_APP_ROOT:-$REPO_ROOT}"
PUB="${PUBLIC_UPLOADS_DIR:-$APP_ROOT/public/uploads}"
PRIV="${PRIVATE_UPLOADS_DIR:-$APP_ROOT/private_uploads}"
PHOTOS="${PROGRESS_PHOTO_DIR:-$PRIV/progress-photos}"

for d in "$PUB" "$PRIV" "$PHOTOS"; do
  case "$d" in
    /*) ;;
    *) echo "ABORT: storage dir not absolute: $d"; exit 1 ;;
  esac
  case "$d" in
    */.next/*|*/.next) echo "ABORT: storage dir inside .next/: $d"; exit 1 ;;
  esac
done
echo "==> Storage roots OK: PUB=$PUB PRIV=$PRIV"

# ── Stray-file safety gate ──────────────────────────────────────────────
stray=0
for pair in ".next/standalone/private_uploads:$PRIV" ".next/standalone/public/uploads:$PUB"; do
  src="${pair%%:*}"; dst="${pair##*:}"
  [[ -d "$src" ]] || continue
  while IFS= read -r -d '' f; do
    rel="${f#$src/}"
    [[ -f "$dst/$rel" ]] || { echo "STRAY: $f (not in $dst)"; stray=1; }
  done < <(find "$src" -type f -print0)
done
[[ "$stray" -eq 0 ]] || { echo "ABORT: stray uploads found inside .next/standalone — move them to the persistent dirs above before building."; exit 1; }
echo "==> No stray uploads in standalone dirs"

# ── Pre-deploy backup (DB + uploads) ───────────────────────────────────
mkdir -p "$BACKUP_DIR"
[[ -n "${DATABASE_URL:-}" ]] || { echo "ABORT: DATABASE_URL unset"; exit 1; }
echo "==> Backing up database"
PG_URL="$(printf '%s' "$DATABASE_URL" | sed -E -e 's/([?&])schema=[^&]*&/\1/' -e 's/[?&]schema=[^&]*$//')"
pg_dump "$PG_URL" -Fc -f "$BACKUP_DIR/saec_erp_${TS}.dump"
echo "==> Backing up uploads"
tar -czf "$BACKUP_DIR/uploads_${TS}.tar.gz" \
  -C "$(dirname "$PUB")" "$(basename "$PUB")" \
  -C "$(dirname "$PRIV")" "$(basename "$PRIV")" \
  || { echo "ABORT: uploads backup failed"; exit 1; }
ls -lh "$BACKUP_DIR"/*"${TS}"*

# ── Migrate + build ────────────────────────────────────────────────────
echo "==> prisma migrate deploy"
npx prisma migrate deploy
npx prisma generate

echo "==> Build (webpack — Turbopack does not emit standalone server.js)"
npx next build --webpack
[[ -f .next/standalone/server.js ]] || { echo "ABORT: standalone server.js missing after build"; exit 1; }

# ── Sync static + public into standalone — EXCLUDING public/uploads ────
rm -rf .next/standalone/.next/static
cp -r .next/static .next/standalone/.next/
mkdir -p .next/standalone/public
( cd public && tar cf - --exclude='./uploads' --exclude='uploads' . ) | ( cd .next/standalone/public && tar xf - )
# uploads stay reachable via the /uploads/[...path] route reading $PUB —
# never copied into the build tree.

# ── Restart ERP only + smoke check ─────────────────────────────────────
pm2 restart "$PM2_APP" --update-env
sleep 8
code="$(curl -s -o /dev/null -w '%{http_code}' "$SITE_URL/login")"
echo "==> /login => $code"
[[ "$code" == "200" ]] || { echo "WARN: /login returned $code — check pm2 logs $PM2_APP"; exit 1; }
echo "==> Deploy complete"
