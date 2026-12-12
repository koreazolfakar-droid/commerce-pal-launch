import assert from "node:assert/strict";
import test from "node:test";
import { readFile } from "node:fs/promises";

const read = (path) => readFile(new URL(`../${path}`, import.meta.url), "utf8");

test("address media uploads are restricted to inert raster/audio formats", async () => {
  const migration = await read("supabase/migrations/20261212100000_security_audit_lockdown.sql");
  assert.match(migration, /where id = 'customer-address-media'/);
  const allowlist = migration.slice(migration.indexOf("allowed_mime_types = array["));
  assert.doesNotMatch(allowlist, /'image\/\*'|'audio\/\*'|svg/);
  const client = await read("src/lib/customerAccount.ts");
  assert.match(client, /isAllowedAddressMedia\(args\.file, args\.kind\)/);
  assert.doesNotMatch(client, /image\/svg/);
});

test("privileged CRM rebuild routine is not callable by API roles", async () => {
  const migration = await read("supabase/migrations/20261212100000_security_audit_lockdown.sql");
  assert.match(
    migration,
    /revoke all on function private\.rebuild_customer_from_phone\(text\) from public, anon, authenticated/,
  );
});

test("dashboard password change revokes every other session", async () => {
  const source = await read("supabase/functions/dashboard-update-password/index.ts");
  const update = source.indexOf("updateUserById(user.id");
  const revoke = source.indexOf('admin.auth.admin.signOut(token, "others")');
  assert.ok(update > 0 && revoke > update, "sessions are revoked after the password update");
});

test("response headers enforce long HSTS and safe policy links", async () => {
  const server = await read("src/server.ts");
  assert.match(server, /max-age=63072000; includeSubDomains/);
  assert.match(server, /X-Permitted-Cross-Domain-Policies", "none"/);
  const policy = await read("src/lib/policyHtml.ts");
  assert.match(policy, /rel: "noopener noreferrer nofollow"/);
  assert.doesNotMatch(policy, /allowedSchemes: \[[^\]]*"http"/);
});
