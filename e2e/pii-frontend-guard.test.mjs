// Guards the browser bundle against reading encrypted customer PII columns
// directly. Phone numbers, addresses and precise locations must only reach the
// UI through the customer-pii gateway (src/lib/piiGateway.ts), which enforces
// RLS/staff roles, rate limits and audit logging.
import assert from "node:assert/strict";
import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import test from "node:test";

const ROOT = new URL("../", import.meta.url).pathname;
const PII_TABLES = [
  "store_orders",
  "store_customers",
  "store_sales",
  "store_customer_profiles",
  "store_customer_addresses",
];
const PII_COLUMNS = [
  "customer_phone",
  "delivery_address",
  "delivery_location",
  "default_address",
  "phone",
  "formatted_address",
  "area_street",
  "building_name",
  "building_number",
  "door_details",
  "delivery_instructions",
  "latitude",
  "longitude",
  "place_id",
];

async function sourceFiles(dir) {
  const entries = await readdir(dir, { withFileTypes: true });
  const files = [];
  for (const entry of entries) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) files.push(...(await sourceFiles(full)));
    else if (/\.(ts|tsx|mjs)$/.test(entry.name) && !full.endsWith("integrations/supabase/types.ts"))
      files.push(full);
  }
  return files;
}

const files = await Promise.all(
  (await sourceFiles(path.join(ROOT, "src"))).map(async (file) => ({
    file: path.relative(ROOT, file),
    source: await readFile(file, "utf8"),
  })),
);

test("no frontend query selects every column of a table holding customer PII", () => {
  const pattern = new RegExp(`from\\("(${PII_TABLES.join("|")})"\\)\\s*\\.select\\("\\*"`);
  const offenders = files.filter(({ source }) => pattern.test(source)).map(({ file }) => file);
  assert.deepEqual(offenders, []);
});

test("no frontend query selects or filters encrypted PII columns of those tables", () => {
  const offenders = [];
  for (const { file, source } of files) {
    for (const match of source.matchAll(
      new RegExp(`from\\("(${PII_TABLES.join("|")})"\\)([\\s\\S]{0,600}?);`, "g"),
    )) {
      const chain = match[2];
      for (const literal of chain.matchAll(/\.(select|or|eq|ilike|in)\(\s*[`"]([^`"]*)[`"]/g)) {
        const columns = literal[2].split(/[,(.]/).map((part) => part.trim());
        const leaked = PII_COLUMNS.filter((column) => columns.includes(column));
        if (leaked.length)
          offenders.push(`${file}: ${match[1]} ${literal[1]}(${leaked.join(",")})`);
      }
    }
  }
  assert.deepEqual(offenders, []);
});

test("phones are never substring-searched in the browser", () => {
  const offenders = files
    .filter(({ source }) => /\b(customer_)?phone\.ilike/.test(source))
    .map(({ file }) => file);
  assert.deepEqual(offenders, []);
});

test("staff and customer PII flows go through the audited gateway", () => {
  const byName = Object.fromEntries(files.map(({ file, source }) => [file, source]));
  const gateway = byName["src/lib/piiGateway.ts"];
  assert.match(gateway, /functions\.invoke<[^>]*>\(\s*"customer-pii"/);
  assert.doesNotMatch(
    gateway,
    /pii1\.|PII_ENC_KEY|PII_INDEX_KEY/,
    "no envelopes or key names in the bundle",
  );
  for (const op of [
    "profile.ensure",
    "profile.update",
    "addresses.list",
    "addresses.draft",
    "addresses.get",
    "address.save_draft",
    "address.finalize",
  ]) {
    assert.match(
      byName["src/lib/customerAccount.ts"],
      new RegExp(`"${op.replace(".", "\\.")}"`),
      op,
    );
  }
  assert.match(byName["src/dashboard/data/orders.ts"], /decryptOrderPii\(/);
  assert.match(byName["src/dashboard/data/sales.ts"], /decryptSalePii\(/);
  assert.match(byName["src/dashboard/data/customers.ts"], /decryptCustomerPii\(/);
  assert.match(byName["src/lib/supportChat.ts"], /"support\.profiles"/);
});

test("no frontend file contains key material or encryption secrets", () => {
  const offenders = files
    .filter(
      ({ file, source }) =>
        /PII_ENC_KEY_K\d|PII_INDEX_KEY|PII_ENC_ACTIVE_KEY_ID/.test(source) ||
        // SSR-only modules (*.server.ts) may read the service role from the worker environment.
        (!file.endsWith(".server.ts") && /SUPABASE_SERVICE_ROLE_KEY/.test(source)),
    )
    .map(({ file }) => file);
  assert.deepEqual(offenders, []);
});
