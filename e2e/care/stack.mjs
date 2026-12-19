// Shared helpers for Space Call Care tests. They run ONLY against the local
// Supabase stack created by e2e/helpers/prepare-commerce-stack.mjs.
import assert from "node:assert/strict";
import { createHmac, randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createClient } from "@supabase/supabase-js";
import postgres from "postgres";

const stackDir =
  process.env.SPACE_CALL_TEST_STACK_DIR || join(tmpdir(), "space-call-commerce-test");
export const status = JSON.parse(readFileSync(join(stackDir, "status.json"), "utf8"));
const api = new URL(status.API_URL);
assert.ok(
  api.protocol === "http:" && ["localhost", "127.0.0.1", "[::1]"].includes(api.hostname),
  "Care tests may only run against a local Supabase instance",
);
assert.ok(
  /@(127\.0\.0\.1|localhost):/.test(status.DB_URL),
  "Care tests may only use a local database",
);

export const prefix = `care-${randomUUID().slice(0, 8)}`;
const options = { auth: { persistSession: false, autoRefreshToken: false } };
export const service = createClient(api.href, status.SERVICE_ROLE_KEY, options);
export const anon = createClient(api.href, status.ANON_KEY, options);
export const sql = postgres(status.DB_URL, { max: 2, onnotice: () => {} });

export const newClient = () => createClient(api.href, status.ANON_KEY, options);

export function data(result, label) {
  if (result.error) throw new Error(`${label}: ${result.error.message}`);
  return result.data;
}

export async function rpc(client, name, args = {}) {
  return data(await client.rpc(name, args), name);
}

/** Asserts that an RPC fails and that the error message matches. */
export async function rejects(client, name, args, pattern) {
  const { error } = await client.rpc(name, args);
  assert.ok(error, `${name} should fail with ${pattern}`);
  assert.match(error.message, pattern, `${name}: ${error.message}`);
}

function totp(secret) {
  const bits = [...secret.toUpperCase().replace(/=+$/, "")]
    .map((c) => "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567".indexOf(c).toString(2).padStart(5, "0"))
    .join("");
  const key = Buffer.from(bits.match(/.{8}/g).map((b) => parseInt(b, 2)));
  const count = Buffer.alloc(8);
  count.writeBigUInt64BE(BigInt(Math.floor(Date.now() / 30_000)));
  const hash = createHmac("sha1", key).update(count).digest();
  return String((hash.readUInt32BE(hash.at(-1) & 15) & 0x7fffffff) % 1_000_000).padStart(6, "0");
}

/** Creates a confirmed user signed in on its own client (AAL1). */
export async function signedInUser(name) {
  const client = newClient();
  const email = `${prefix}-${name}@example.test`;
  const password = `${randomUUID()}Aa1!`;
  const created = data(
    await service.auth.admin.createUser({ email, password, email_confirm: true }),
    `create ${name}`,
  );
  data(await client.auth.signInWithPassword({ email, password }), `sign in ${name}`);
  return { client, user: created.user, email };
}

/** Raises the client's session to AAL2 with a real TOTP factor. */
export async function elevateToAal2(client) {
  const factor = data(
    await client.auth.mfa.enroll({ factorType: "totp", friendlyName: "Care test" }),
    "enroll TOTP",
  );
  const challenge = data(await client.auth.mfa.challenge({ factorId: factor.id }), "challenge");
  data(
    await client.auth.mfa.verify({
      factorId: factor.id,
      challengeId: challenge.id,
      code: totp(factor.totp.secret),
    }),
    "verify TOTP",
  );
}

export async function dashboardRole(userId, role) {
  await sql`
    insert into public.user_roles (user_id, role, mfa_required, mfa_enrolled_at)
    values (${userId}, ${role}, true, now())
    on conflict (user_id, role) do nothing`;
}

export const idem = () => `${randomUUID()}${randomUUID()}`.replace(/-/g, "").slice(0, 40);

export async function setSettings(values) {
  const current = await sql`select version from public.repair_settings where id`;
  const keys = Object.keys(values);
  await sql`update public.repair_settings set ${sql(values, keys)}, version = ${current[0].version + 1} where id`;
}
