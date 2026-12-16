#!/usr/bin/env node
/**
 * Writes the database copy of the product kinds in src/lib/productKinds.ts.
 *
 * After adding or changing a kind there, run:
 *   node scripts/generate-product-kind-migration.mjs
 * It writes a new migration that replaces private.store_product_kind_definitions(),
 * so the server checks the same fields and required flags as the form.
 * `--print` prints the SQL instead of writing a file.
 */
import { readFile, writeFile } from "node:fs/promises";
import ts from "typescript";

const root = new URL("../", import.meta.url);

export async function loadProductKinds() {
  const source = await readFile(new URL("src/lib/productKinds.ts", root), "utf8");
  const { outputText } = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 },
  });
  return import(`data:text/javascript;base64,${Buffer.from(outputText).toString("base64")}`);
}

export const BEGIN = "-- product-kind-definitions:begin";
export const END = "-- product-kind-definitions:end";

export function definitionsSql(definitions) {
  const json = JSON.stringify(definitions, null, 2);
  return `${BEGIN}
-- Generated from src/lib/productKinds.ts by scripts/generate-product-kind-migration.mjs.
-- Do not edit by hand: change productKinds.ts and run the script again.
create or replace function private.store_product_kind_definitions()
returns jsonb
language sql
immutable
set search_path = pg_catalog, pg_temp
as $kinds$
select $json$${json}$json$::jsonb
$kinds$;
revoke all on function private.store_product_kind_definitions() from public, anon;
-- The check trigger calls this as whoever writes the row, so server jobs
-- (service_role) need it too, or their product inserts would be refused.
grant execute on function private.store_product_kind_definitions() to authenticated, service_role;
${END}
`;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const kinds = await loadProductKinds();
  const sql = definitionsSql(kinds.productKindServerDefinitions());
  if (process.argv.includes("--print")) {
    process.stdout.write(sql);
  } else {
    const stamp = new Date().toISOString().replace(/\D/g, "").slice(0, 14);
    const file = new URL(`supabase/migrations/${stamp}_product_kind_definitions.sql`, root);
    await writeFile(file, sql);
    console.log(`Wrote ${file.pathname}`);
  }
}
