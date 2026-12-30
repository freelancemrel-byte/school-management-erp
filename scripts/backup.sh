#!/usr/bin/env bash
# School Management ERP — PostgreSQL backup.
#
# Usage:
#   ./scripts/backup.sh [output-dir]          # default: ./backups
#
# Modes (first match wins):
#   1. DATABASE_URL set and pg_dump on PATH  -> dump that database directly
#   2. Docker Compose "postgres" service     -> pg_dump inside the container
#
# Note: no passwords are hardcoded here. DATABASE_URL (if used) is passed
# to pg_dump as an argument, briefly visible in `ps` to local users —
# prefer the Docker Compose mode or a ~/.pgpass file on shared hosts.
#
# Output: <output-dir>/school-erp-YYYYMMDD-HHMMSS.dump  (custom format,
# restorable with scripts/restore.sh / pg_restore). Old backups are NOT
# deleted automatically — schedule retention separately (see
# docs/BACKUP_AND_RECOVERY.md).
set -euo pipefail
umask 077 # backups contain the whole database: owner-only files

cd "$(dirname "$0")/.."

OUT_DIR="${1:-./backups}"
mkdir -p "$OUT_DIR"
STAMP="$(date +%Y%m%d-%H%M%S)"
OUT_FILE="$OUT_DIR/school-erp-${STAMP}.dump"


# Load ONLY the variables we need from .env, without sourcing it.
# Sourcing would execute arbitrary shell code from .env and would also
# override variables the caller already exported. Values already in the
# environment win. (Simple KEY=value lines only; no quoting support.)
read_env_file() {
  [ -f .env ] || return 0
  while IFS='=' read -r key value; do
    case "$key" in
      DATABASE_URL|POSTGRES_DB|POSTGRES_USER)
        if [ -z "${!key:-}" ]; then export "$key=$value"; fi ;;
    esac
  done <<EOF_ENV
$(grep -E '^(DATABASE_URL|POSTGRES_DB|POSTGRES_USER)=' .env || true)
EOF_ENV
}
read_env_file

POSTGRES_DB="${POSTGRES_DB:-school_erp}"
POSTGRES_USER="${POSTGRES_USER:-school_erp}"

if [ -n "${DATABASE_URL:-}" ] && command -v pg_dump >/dev/null 2>&1; then
  echo "Backing up via DATABASE_URL -> $OUT_FILE"
  pg_dump --format=custom --no-owner --no-privileges \
    --file="$OUT_FILE" "$DATABASE_URL"
elif command -v docker >/dev/null 2>&1; then
  echo "Backing up via docker compose exec postgres -> $OUT_FILE"
  docker compose exec -T postgres \
    pg_dump --format=custom --no-owner --no-privileges \
      -U "$POSTGRES_USER" -d "$POSTGRES_DB" > "$OUT_FILE"
else
  echo "ERROR: need either DATABASE_URL + pg_dump, or Docker Compose." >&2
  exit 1
fi

# Fail loudly on an empty/corrupt dump instead of keeping a useless file.
if [ ! -s "$OUT_FILE" ]; then
  echo "ERROR: backup file is empty: $OUT_FILE" >&2
  rm -f "$OUT_FILE"
  exit 1
fi

chmod 600 "$OUT_FILE" 2>/dev/null || true
# Integrity sidecar so a corrupted/truncated copy is detectable later.
if command -v sha256sum >/dev/null 2>&1; then
  sha256sum "$OUT_FILE" > "$OUT_FILE.sha256"
  chmod 600 "$OUT_FILE.sha256" 2>/dev/null || true
fi

echo "Backup complete: $OUT_FILE ($(du -h "$OUT_FILE" | cut -f1))"
echo "Copy it off-host (S3/rclone/rsync) — a backup on the same disk is not a backup."
echo "ENCRYPT before it leaves this host (it contains student/financial PII), e.g.:"
echo "  age -r <recipient-public-key> -o $OUT_FILE.age $OUT_FILE   # or: gpg -c $OUT_FILE"
echo "and delete the plaintext copy once the encrypted one is verified."
