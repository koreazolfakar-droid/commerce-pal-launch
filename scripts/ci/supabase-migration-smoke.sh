#!/usr/bin/env bash
set -euo pipefail

# Reproduce the legacy CMS objects that exist in production but predate the
# repository migration history. This fixture is intentionally applied only in
# the isolated CI database, immediately before the historical migration that
# first references those objects. No remote database is contacted.
migration_dir="supabase/migrations"
legacy_fixture="e2e/fixtures/legacy-cms-baseline.sql"
target_version="20260914035830"
db_url="${DB_URL:-postgresql://postgres:postgres@127.0.0.1:54322/postgres}"

if [[ ! -f "$legacy_fixture" ]]; then
  echo "Missing legacy schema fixture: $legacy_fixture" >&2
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

fixture_applied=0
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

  if [[ "$version" == "$target_version" && "$fixture_applied" == "0" ]]; then
    echo "Applying isolated production legacy-CMS baseline before $filename"
    psql "$db_url" -v ON_ERROR_STOP=1 --single-transaction -f "$legacy_fixture"
    fixture_applied=1
  fi

  echo "Applying migration $version ($name)"
  psql "$db_url" -v ON_ERROR_STOP=1 --single-transaction -f "$migration"
  psql "$db_url" -v ON_ERROR_STOP=1 \
    --set=version="$version" --set=name="$name" \
    -c "insert into supabase_migrations.schema_migrations(version, name)
        values (:'version', :'name')
        on conflict (version) do nothing"
  migration_count=$((migration_count + 1))
done

if [[ "$fixture_applied" != "1" ]]; then
  echo "Expected legacy CMS migration boundary $target_version was not found" >&2
  exit 1
fi

echo "Successfully applied $migration_count repository migrations with the isolated legacy CMS baseline."
