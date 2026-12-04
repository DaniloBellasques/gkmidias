#!/usr/bin/env bash
# Postgres persistente para a simulação ponta a ponta (porta 54330)
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
PGBIN=/usr/lib/postgresql/16/bin
DATA=/tmp/gk-e2e-db
# para o banco anterior e espera ele sair de verdade antes de recriar
[ -f $DATA/postmaster.pid ] && runuser -u postgres -- $PGBIN/pg_ctl -D $DATA -m fast -w stop >/dev/null 2>&1 || true
pkill -f "gk-e2e-db" 2>/dev/null || true
for i in $(seq 1 20); do [ -S /tmp/.s.PGSQL.54330 ] || break; sleep 0.5; done
rm -rf $DATA /tmp/gk-storage; mkdir -p $DATA; chown postgres $DATA
runuser -u postgres -- $PGBIN/initdb -D $DATA -U postgres -A trust -E UTF8 --locale=C >/dev/null
runuser -u postgres -- $PGBIN/pg_ctl -D $DATA -o "-p 54330 -k /tmp -c timezone=UTC" -l $DATA/log -w start >/dev/null
P="psql -h /tmp -p 54330 -U postgres -v ON_ERROR_STOP=1 -q"
$P -c "create database gk"
$P -d gk -f $ROOT/supabase/tests/supabase_stub.sql >/dev/null
for f in $ROOT/supabase/migrations/*.sql; do $P -d gk -f $f >/dev/null; done
$P -d gk <<'SQL'
insert into auth.users (id, email) values ('aaaaaaaa-0000-4000-8000-000000000001', 'kaique@gk.teste');
insert into auth.users (id, email) values ('aaaaaaaa-0000-4000-8000-000000000002', 'ana@gk.teste'), ('aaaaaaaa-0000-4000-8000-000000000009', 'visitante@teste.com');
insert into public.staff (id, user_id, name, role, active) values ('bbbbbbbb-0000-4000-8000-000000000001', 'aaaaaaaa-0000-4000-8000-000000000001', 'Kaique', 'owner', true),
  ('bbbbbbbb-0000-4000-8000-000000000002', 'aaaaaaaa-0000-4000-8000-000000000002', 'Ana Clara', 'operator', true);
update public.settings set pix_key_type = 'phone', pix_key = '+5511932191997', pix_receiver_name = 'GK MIDIAS', pix_city = 'SAO PAULO';
SQL
echo "banco pronto"
