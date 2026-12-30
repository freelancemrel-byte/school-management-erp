#!/usr/bin/env bash
# School Management ERP — PostgreSQL restore. DESTRUCTIVE: replaces the
# current database contents with the backup.
#
# Usage:
#   ./scripts/restore.sh backups/school-erp-YYYYMMDD-HHMMSS.dump
#   ./scripts/restore.sh backup.sql        # plain-SQL dump also accepted
#
# Modes (first match wins):
#   1. DATABASE_URL set and pg_restore/psql on PATH -> restore directly
#   2. Docker Compose "postgres" service            -> restore in container
#
# Stop the API first so nothing writes during restore:
#   docker compose stop api web
#   ./scripts/restore.sh <file>
#   docker compose start api web
set -euo pipefail
umask 077

cd "$(dirname "$0")/.."

FILE="${1:-}"
if [ -z "$FILE" ] || [ ! -f "$FILE" ]; then
  echo "Usage: $0 <backup.dump|backup.sql>" >&2
  exit 1
fi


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

# Verify integrity sidecar when present (created by backup.sh).
if [ -f "$FILE.sha256" ] && command -v sha256sum >/dev/null 2>&1; then
  echo "Verifying $FILE.sha256 ..."
  sha256sum -c "$FILE.sha256"
fi
# Only restore backups from trusted sources: a plain-SQL dump is executed
# with the database user's privileges. Decrypt .age/.gpg backups first.

echo "WARNING: this will REPLACE the contents of database '$POSTGRES_DB'"
echo "         with: $FILE"
read -r -p "Type 'restore' to continue: " CONFIRM
if [ "$CONFIRM" != "restore" ]; then
  echo "Aborted."
  exit 1
fi

case "$FILE" in
  *.sql|*.sql.gz) PLAIN=1 ;;
  *) PLAIN=0 ;;
esac

if [ -n "${DATABASE_URL:-}" ] && command -v pg_restore >/dev/null 2>&1; then
  echo "Restoring via DATABASE_URL ..."
  if [ "$PLAIN" = "1" ]; then
    if [[ "$FILE" == *.gz ]]; then
      gunzip -c "$FILE" | psql --set ON_ERROR_STOP=on "$DATABASE_URL"
    else
      psql --set ON_ERROR_STOP=on "$DATABASE_URL" < "$FILE"
    fi
  else
    pg_restore --clean --if-exists --no-owner --no-privileges \
      --dbname="$DATABASE_URL" "$FILE"
  fi
elif command -v docker >/dev/null 2>&1; then
  echo "Restoring via docker compose exec postgres ..."
  if [ "$PLAIN" = "1" ]; then
    if [[ "$FILE" == *.gz ]]; then
      gunzip -c "$FILE" | docker compose exec -T postgres \
        psql --set ON_ERROR_STOP=on -U "$POSTGRES_USER" -d "$POSTGRES_DB"
    else
      docker compose exec -T postgres \
        psql --set ON_ERROR_STOP=on -U "$POSTGRES_USER" -d "$POSTGRES_DB" < "$FILE"
    fi
  else
    docker compose exec -T postgres \
      pg_restore --clean --if-exists --no-owner --no-privileges \
        -U "$POSTGRES_USER" -d "$POSTGRES_DB" < "$FILE"
  fi
else
  echo "ERROR: need either DATABASE_URL + pg_restore/psql, or Docker Compose." >&2
  exit 1
fi

echo "Restore complete. Verify: curl http://localhost:4000/api/v1/health/ready"
echo "Then run migrations if the backup predates the current schema:"
echo "  docker compose exec api npx prisma migrate deploy"
