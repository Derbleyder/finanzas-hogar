#!/bin/sh
# Uso: sh supabase/tests/run.sh   (requiere Postgres local, usuario postgres)
set -e
cd "$(dirname "$0")"
DB=finanzas_test
psql -q -c "drop database if exists $DB" >/dev/null
psql -q -c "drop role if exists anon" -c "drop role if exists authenticated" >/dev/null 2>&1 || true
psql -q -c "create database $DB"
psql -q -v ON_ERROR_STOP=1 -d $DB -f supabase_shim.sql
psql -q -v ON_ERROR_STOP=1 -d $DB -f ../migrations/001_schema.sql
psql -q -v ON_ERROR_STOP=1 -d $DB -f rls_test.sql
