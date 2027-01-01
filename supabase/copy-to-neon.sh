#!/usr/bin/env bash
# One-time move: copies everything from Supabase into an empty Neon branch. The old accounts come along without their passwords: nobody can sign in to them (login.ts). Only reads from Supabase.
#   supabase/copy-to-neon.sh <env file with the branch's DATABASE_URL_UNPOOLED>
# Asks for the Supabase connection string (Connect > Session pooler); it isn't shown or saved. Or set FROM.
set -euo pipefail
cd "$(dirname "$0")"
PG=${PG:-/opt/homebrew/opt/postgresql@17/bin} # at least Supabase's own version
TO=$(sed -n 's/^DATABASE_URL_UNPOOLED=//p' "$1" | tr -d "\"'")
[ -n "${FROM:-}" ] || { read -rsp 'Supabase connection string (hidden): ' FROM; echo; }
from() { PGOPTIONS='-c default_transaction_read_only=on' "$PG/psql" "$FROM" -v ON_ERROR_STOP=1 -qAt "$@"; }
to() { "$PG/psql" "$TO" -v ON_ERROR_STOP=1 -qAt "$@"; }
MIGRATION=20270101100000
[ "$(to -c "select count(*) from pg_tables where schemaname = 'public'")" = 0 ] || { echo 'The Neon branch already has tables; nothing copied.' >&2; exit 1; }
counts() { # every table and its rows
  "$1" -c "select format('select %L, count(*) from public.%I;', tablename, tablename) from pg_tables where schemaname = 'public' order by 1" | "$1"
}

tmp=$(mktemp -d)
trap 'rm -rf "${tmp:?}"' EXIT
"$PG/pg_dump" "$FROM" -Fc --no-owner --no-acl -n public -n supabase_migrations -f "$tmp/data"
from -c "copy (select id, email from auth.users) to stdout" > "$tmp/users"

# What the older migrations expect of Supabase, just long enough to load them.
to <<'SQL'
set client_min_messages = warning;
do $$ begin create role anon; exception when duplicate_object then null; end $$;
do $$ begin create role authenticated; exception when duplicate_object then null; end $$;
do $$ begin create role service_role; exception when duplicate_object then null; end $$;
drop schema if exists auth, supabase_migrations cascade; -- left by a try that stopped half way
create schema auth;
create table auth.users (id uuid primary key, email text);
create function auth.uid() returns uuid language sql stable as 'select null::uuid';
SQL
to -c "copy auth.users from stdin" < "$tmp/users"
"$PG/pg_restore" -l "$tmp/data" | grep -v ' SCHEMA - public ' > "$tmp/list" # Neon has that one
"$PG/pg_restore" -d "$TO" --no-owner --no-acl --exit-on-error -L "$tmp/list" "$tmp/data"
to -1 -c 'set client_min_messages = warning' -f "migrations/${MIGRATION}_neon_auth.sql" \
  -c "insert into supabase_migrations.schema_migrations (version, name) values ('$MIGRATION', 'neon_auth')" -c "drop schema auth cascade"

diff <(counts from) <(counts to | grep -v ^old_logins) && echo "Copied: every table has the same number of rows."
