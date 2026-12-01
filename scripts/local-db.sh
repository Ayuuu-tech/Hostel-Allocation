#!/usr/bin/env bash
# Runs a user-owned PostgreSQL cluster in ./.localdb — no Docker or root needed.
# Uses the POSTGRES_* values from .env and listens on localhost:5433 (TCP only).
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
DATA="$ROOT/.localdb/data"
LOG="$ROOT/.localdb/postgres.log"
PORT=5433
set -a; [ -f "$ROOT/.env" ] && . "$ROOT/.env"; set +a
USER_NAME="${POSTGRES_USER:-haas}"; PASS="${POSTGRES_PASSWORD:-haas_dev_password}"; DB="${POSTGRES_DB:-haas}"

init() {
  mkdir -p "$ROOT/.localdb"
  local pw; pw="$(mktemp)"; printf '%s' "$PASS" > "$pw"
  initdb -D "$DATA" -U "$USER_NAME" --pwfile="$pw" --auth=scram-sha-256 -E UTF8 >/dev/null
  rm -f "$pw"
  cat >> "$DATA/postgresql.conf" <<CONF
port = $PORT
listen_addresses = 'localhost'
unix_socket_directories = ''
CONF
}

case "${1:-}" in
  start)
    [ -f "$DATA/PG_VERSION" ] || init
    pg_ctl -D "$DATA" status >/dev/null 2>&1 || pg_ctl -D "$DATA" -l "$LOG" -w start >/dev/null
    PGPASSWORD="$PASS" psql -h localhost -p $PORT -U "$USER_NAME" -d postgres -tAc \
      "SELECT 1 FROM pg_database WHERE datname='$DB'" | grep -q 1 \
      || PGPASSWORD="$PASS" createdb -h localhost -p $PORT -U "$USER_NAME" "$DB"
    echo "PostgreSQL running on localhost:$PORT (db: $DB)";;
  stop)   pg_ctl -D "$DATA" -w stop;;
  status) pg_ctl -D "$DATA" status;;
  destroy) pg_ctl -D "$DATA" -w stop 2>/dev/null || true; rm -rf "$ROOT/.localdb"; echo "Removed .localdb";;
  *) echo "usage: $0 {start|stop|status|destroy}"; exit 1;;
esac
