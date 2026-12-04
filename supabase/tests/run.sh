#!/usr/bin/env bash
# Sobe um Postgres 16 temporário, aplica stub + migrações e roda os testes.
# Uso: bash supabase/tests/run.sh
set -euo pipefail
HERE="$(cd "$(dirname "$0")" && pwd)"
ROOT="$(cd "$HERE/../.." && pwd)"
PGBIN="${PGBIN:-/usr/lib/postgresql/16/bin}"
DATA="$(mktemp -d /tmp/gkpg.XXXXXX)"
PORT="${PGPORT_TEST:-54329}"
RUNAS=""
if [ "$(id -u)" = "0" ]; then chown postgres "$DATA"; RUNAS="runuser -u postgres --"; fi

$RUNAS "$PGBIN/initdb" -D "$DATA" -U postgres -A trust -E UTF8 --locale=C >/dev/null
$RUNAS "$PGBIN/pg_ctl" -D "$DATA" -o "-p $PORT -k /tmp -c timezone=UTC" -l "$DATA/log" start >/dev/null
trap '$RUNAS "$PGBIN/pg_ctl" -D "$DATA" stop -m fast >/dev/null' EXIT

PSQL=(psql -h /tmp -p "$PORT" -U postgres -v ON_ERROR_STOP=1 -q)
"${PSQL[@]}" -c "create database gk" >/dev/null
"${PSQL[@]}" -d gk -f "$HERE/supabase_stub.sql" >/dev/null
for f in "$ROOT"/supabase/migrations/*.sql; do
  echo "migração: $(basename "$f")"
  "${PSQL[@]}" -d gk -f "$f" >/dev/null
done
echo "--- testes"
"${PSQL[@]}" -d gk -f "$HERE/tests.sql"
echo "OK: todos os testes do banco passaram"
