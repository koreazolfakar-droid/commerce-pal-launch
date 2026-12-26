import assert from "node:assert/strict";
import test from "node:test";
import { existsSync, readdirSync, readFileSync } from "node:fs";

// SEC-13 / F8: old Lovable-era migrations that production superseded must never be applied
// again (one of them re-creates claim_admin). They live in supabase/migrations_archive/,
// which the Supabase CLI never reads, and come back only as local acceptance-stack fixtures
// under their original names so the local replay keeps the same order and content.
const root = new URL("../", import.meta.url);
const ARCHIVED = [
  "20260914025402_638b1b0b-44c0-4f90-82e7-68cedf08cc7a.sql",
  "20260914025419_a48f3676-ba5b-40cf-8bfe-94379bf33beb.sql",
  "20260914025459_bf008291-531f-42a8-b8e8-fbe7de044a99.sql",
  "20260914034000_security_scan_hardening.sql",
  "20260914040500_disable_admin_self_promotion.sql",
  "20260923221858_69bb4a02-53a1-4a64-8c01-6446cc744c58.sql",
  "20260924014746_a25421de-e73a-4d12-ae05-2af37ca06c5b.sql",
];
// Still needed by production history or read by other tests: these stay.
const KEPT = [
  "20260920033747_8a07e869-c61c-457e-bf06-ede50b727885.sql", // adds cms_brands.href
  "20260928113000_dashboard_scale_hardening.sql",
  "20261127070355_enforce_dashboard_sessions_and_order_ownership.sql",
];

const migrations = readdirSync(new URL("supabase/migrations/", root));
const stackScript = readFileSync(new URL("e2e/helpers/prepare-commerce-stack.mjs", root), "utf8");
const fixturesBlock = stackScript.match(/const fixtures = \{[\s\S]*?\n {2}\};/)?.[0] ?? "";

test("superseded migrations are archived, not in supabase/migrations", () => {
  for (const name of ARCHIVED) {
    assert.ok(!migrations.includes(name), name + " must not be in supabase/migrations");
    assert.ok(existsSync(new URL("supabase/migrations_archive/" + name, root)), name + " archived");
  }
  for (const name of KEPT) assert.ok(migrations.includes(name), name + " must stay");
  const readme = readFileSync(new URL("supabase/migrations_archive/README.md", root), "utf8");
  assert.match(readme, /never apply/i);
  assert.match(readme, /test fixtures/i);
});

test("the local acceptance stack still replays every archived file under its original name", () => {
  assert.ok(fixturesBlock, "fixtures map found");
  for (const name of ARCHIVED) {
    assert.ok(
      fixturesBlock.includes(`"${name}":\n      "supabase/migrations_archive/${name}"`) ||
        fixturesBlock.includes(`"${name}": "supabase/migrations_archive/${name}"`),
      name + " mapped to the archive in the fixtures map",
    );
  }
});
