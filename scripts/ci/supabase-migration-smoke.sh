#!/usr/bin/env bash
set -euo pipefail

# These fixtures model schema/data that production already had before the
# corresponding historical migrations. They are applied only to the disposable
# local CI database, at the exact migration boundary; never to a remote project.
migration_dir="supabase/migrations"
legacy_fixture="e2e/fixtures/legacy-cms-baseline.sql"
category_fixture="e2e/fixtures/local-canonical-categories.sql"
category_rpc_fixture="e2e/fixtures/preexisting-category-spec-rpc.sql"
cms_target_version="20260914035830"
category_target_version="20260921112000"
category_rpc_target_version="20260927091500"
db_url="${DB_URL:-postgresql://postgres:postgres@127.0.0.1:54322/postgres}"

for fixture in "$legacy_fixture" "$category_fixture" "$category_rpc_fixture"; do
  if [[ ! -f "$fixture" ]]; then
    echo "Missing isolated baseline fixture: $fixture" >&2
    exit 1
  fi
done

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
category_rpc_fixture_applied=0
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

  if [[ "$version" == "$category_rpc_target_version" && "$category_rpc_fixture_applied" == "0" ]]; then
    echo "Applying verified pre-existing category-spec RPC baseline before $filename"
    psql "$db_url" -v ON_ERROR_STOP=1 --single-transaction -f "$category_rpc_fixture"
    category_rpc_fixture_applied=1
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

if [[ "$cms_fixture_applied" != "1" || "$category_fixture_applied" != "1" || "$category_rpc_fixture_applied" != "1" ]]; then
  echo "Expected historical baseline migration boundary was not found" >&2
  exit 1
fi

echo "Successfully applied $migration_count repository migrations with all verified isolated production baselines."
