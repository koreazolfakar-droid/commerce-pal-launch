#!/usr/bin/env bash
set -euo pipefail

# Reproduce the legacy CMS objects that exist in production but predate the
# repository migration history. This fixture is intentionally applied only in
# the isolated CI database, immediately before the historical migration that
# first references those objects. No remote database is contacted.
migration_dir="supabase/migrations"
legacy_fixture="e2e/fixtures/legacy-cms-baseline.sql"
category_fixture="e2e/fixtures/local-canonical-categories.sql"
cms_target_version="20260914035830"
category_target_version="20260921112000"
db_url="${DB_URL:-postgresql://postgres:postgres@127.0.0.1:54322/postgres}"

if [[ ! -f "$legacy_fixture" || ! -f "$category_fixture" ]]; then
  echo "Missing isolated legacy schema/category fixture(s)." >&2
  exit 1
fi

psql "$db_url" -v ON_ERROR_STOP=1 <<'SQL'
create schema if not exists supabase_migrations;
create table if not exists supabase_migrations.schema_migrations (
  version text primary key,
  statements text[],
  name text
);
SQL

cms_fixture_applied=0
category_fixture_applied=0
migration_count=0
shopt -s nullglob
migrations=("$migration_dir"/*.sql)
if (( ${#migrations[@]} == 0 )); then
  echo "No migration files found in $migration_dir" >&2
  exit 1
fi

for migration in "${migrations[@]}"; do
  filename="$(basename "$migration")"
  version="${filename%%_*}"
  name="${filename#*_}"
  name="${name%.sql}"

  if [[ "$version" == "$cms_target_version" && "$cms_fixture_applied" == "0" ]]; then
    echo "Applying isolated production legacy-CMS baseline before $filename"
    psql "$db_url" -v ON_ERROR_STOP=1 --single-transaction -f "$legacy_fixture"
    cms_fixture_applied=1
  fi

  if [[ "$version" == "$category_target_version" && "$category_fixture_applied" == "0" ]]; then
    echo "Applying empty-database canonical category baseline before $filename"
    psql "$db_url" -v ON_ERROR_STOP=1 --single-transaction -f "$category_fixture"
    category_fixture_applied=1
  fi

  echo "Applying migration $version ($name)"
  psql "$db_url" -v ON_ERROR_STOP=1 --single-transaction -f "$migration"
  psql "$db_url" -v ON_ERROR_STOP=1 <<SQL
insert into supabase_migrations.schema_migrations(version, name)
values ('$version', '$name')
on conflict (version) do nothing;
SQL
  migration_count=$((migration_count + 1))
done

if [[ "$cms_fixture_applied" != "1" || "$category_fixture_applied" != "1" ]]; then
  echo "Expected historical baseline migration boundary was not found" >&2
  exit 1
fi

echo "Successfully applied $migration_count repository migrations with the isolated legacy CMS baseline."
