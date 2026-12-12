// End-to-end tests of the customer-pii gateway handler against the PGlite
// replica of the production schema with the PII migration applied. Database
// calls run under the same Postgres roles as in production (authenticated with
// the caller's JWT claims, or service_role), so RLS and grants are real.

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { randomBytes, randomUUID } from "node:crypto";
import test, { after, before } from "node:test";
import { PGlite } from "@electric-sql/pglite";
import { pgcrypto } from "@electric-sql/pglite/contrib/pgcrypto";
import { uuid_ossp } from "@electric-sql/pglite/contrib/uuid_ossp";

import { createHandler } from "../supabase/functions/customer-pii/handler.ts";
import { decryptPii, isPiiEnvelope, loadPiiKeyring, phoneBlindIndex } from "../supabase/functions/_shared/piiCrypto.ts";
import { encryptOrderPayload } from "../supabase/functions/_shared/piiRecords.ts";

const FIXTURE = readFileSync(new URL("./fixtures/pii-live-schema.sql", import.meta.url), "utf8");
const MIGRATION = readFileSync(
  new URL("../supabase/migrations/20261212120000_customer_pii_encryption.sql", import.meta.url),
  "utf8",
);

const SECRETS = {
  PII_ENC_KEY_K1: randomBytes(32).toString("base64"),
  PII_INDEX_KEY: randomBytes(32).toString("base64"),
};
const env = (name) => SECRETS[name];
const keyring = () => loadPiiKeyring(env);

const A = randomUUID();
const B = randomUUID();
const STAFF = randomUUID();
const PRODUCT = randomUUID();
const VARIANT = randomUUID();
const A_PHONE = "+961 81 813 805";
const A_ADDRESS = "Hamra, Bliss Street, Rose Building";

let db;
let handler;
let orderId;
let rateLimited = false;
const logs = [];
const originalConsole = { error: console.error, warn: console.warn, log: console.log };

const b64url = (value) => Buffer.from(JSON.stringify(value)).toString("base64url");
const tokenFor = (sub, aal = "aal1") => `${b64url({ alg: "none" })}.${b64url({ sub, role: "authenticated", aal })}.sig`;
const claimsOf = (token) => JSON.parse(Buffer.from(token.split(".")[1], "base64url").toString());

async function withRole(token, fn) {
  await db.exec(`set role ${token ? "authenticated" : "service_role"}`);
  await db.query("select set_config('request.jwt.claims', $1, false)", [
    JSON.stringify(token ? claimsOf(token) : { role: "service_role" }),
  ]);
  try {
    return await fn();
  } finally {
    await db.exec("reset role");
  }
}

const SET_RETURNING = new Set(["support_customer_profiles", "consume_edge_rate_limit"]);
const param = (value) =>
  Array.isArray(value) && value.every((entry) => typeof entry === "string")
    ? value
    : value !== null && typeof value === "object"
      ? JSON.stringify(value)
      : value;

const pgliteDb = {
  async getUser(token) {
    const { sub } = claimsOf(token);
    const { rows } = await db.query(`select id, email, phone, raw_user_meta_data from auth.users where id = $1`, [sub]);
    if (!rows[0]) return null;
    return { id: rows[0].id, email: rows[0].email, phone: rows[0].phone, userMetadata: rows[0].raw_user_meta_data ?? {} };
  },
  async rpc(name, args, userToken) {
    if (name === "consume_edge_rate_limit") {
      return { data: [{ allowed: !rateLimited, remaining: 1, reset_at: new Date().toISOString() }], error: null };
    }
    try {
      return await withRole(userToken, async () => {
        const keys = Object.keys(args);
        const sql = `select * from public.${name}(${keys.map((key, index) => `${key} => $${index + 1}`).join(", ")}) as r`;
        const { rows } = await db.query(sql, keys.map((key) => param(args[key])));
        if (SET_RETURNING.has(name)) return { data: rows, error: null };
        const row = rows[0];
        return { data: row && Object.keys(row).length === 1 && "r" in row ? row.r : row ?? null, error: null };
      });
    } catch (error) {
      return { data: null, error: { message: error.message, code: error.code } };
    }
  },
  async select(table, columns, filters, options = {}) {
    const params = [];
    const where = filters.map((filter) => {
      params.push(filter.value);
      return filter.op === "in" ? `${filter.column} = any($${params.length})` : `${filter.column} = $${params.length}`;
    });
    const order = (options.order ?? []).map((entry) => `${entry.column} ${entry.ascending ? "asc" : "desc"}`);
    const sql = `select ${columns} from public.${table}${where.length ? ` where ${where.join(" and ")}` : ""}${order.length ? ` order by ${order.join(", ")}` : ""}${options.limit ? ` limit ${options.limit}` : ""}`;
    try {
      return await withRole(options.userToken, async () => ({ data: (await db.query(sql, params)).rows, error: null }));
    } catch (error) {
      return { data: null, error: { message: error.message, code: error.code } };
    }
  },
  async update(table, values, filters, returning) {
    const params = [];
    const sets = Object.entries(values).map(([column, value]) => {
      params.push(param(value));
      return `${column} = $${params.length}`;
    });
    const where = filters.map((filter) => {
      params.push(filter.value);
      return filter.op === "in" ? `${filter.column} = any($${params.length})` : `${filter.column} = $${params.length}`;
    });
    try {
      return await withRole(null, async () => ({
        data: (await db.query(`update public.${table} set ${sets.join(", ")} where ${where.join(" and ")} returning ${returning}`, params)).rows,
        error: null,
      }));
    } catch (error) {
      return { data: null, error: { message: error.message, code: error.code } };
    }
  },
  async insert(table, values, returning) {
    const columns = Object.keys(values);
    try {
      return await withRole(null, async () => ({
        data: (
          await db.query(
            `insert into public.${table} (${columns.join(", ")}) values (${columns.map((_, index) => `$${index + 1}`).join(", ")}) returning ${returning}`,
            columns.map((column) => param(values[column])),
          )
        ).rows,
        error: null,
      }));
    } catch (error) {
      return { data: null, error: { message: error.message, code: error.code } };
    }
  },
};

async function call(op, body = {}, { token = tokenFor(A), headers = {}, origin = "https://spacecallapp.store" } = {}) {
  const request = new Request("https://edge.test/functions/v1/customer-pii", {
    method: "POST",
    headers: {
      "content-type": "application/json",
      origin,
      ...(token ? { authorization: `Bearer ${token}` } : {}),
      ...headers,
    },
    body: JSON.stringify({ op, ...body }),
  });
  const response = await handler(request);
  return { status: response.status, body: await response.json() };
}

before(async () => {
  for (const level of ["error", "warn", "log"]) {
    console[level] = (...args) => logs.push(args.map(String).join(" "));
  }
  db = new PGlite({ extensions: { pgcrypto, uuid_ossp } });
  await db.exec(FIXTURE);
  await db.exec(MIGRATION);
  await db.query(
    `insert into auth.users (id, email, phone, phone_confirmed_at, raw_user_meta_data) values
     ($1, 'a@example.test', '96181813805', now(), '{"full_name":"Rami"}'), ($2, 'b@example.test', null, null, '{}'),
     ($3, 'staff@example.test', null, null, '{}')`,
    [A, B, STAFF],
  );
  await db.query(`insert into public.user_roles (user_id, role) values ($1, 'editor')`, [STAFF]);
  await db.query(`insert into public.cms_site_settings (key, value_text) values ('delivery_fee', '0')`);
  await db.query(`insert into public.store_products (id, title, handle, status) values ($1, 'Case', 'case', 'active')`, [PRODUCT]);
  await db.query(`insert into public.store_product_variants (id, product_id, price, stock_quantity) values ($1, $2, 10, 5)`, [VARIANT, PRODUCT]);
  await db.query(
    `insert into public.store_support_messages (customer_id, sender, body_ciphertext, key_version)
     values ($1, 'customer', extensions.pgp_sym_encrypt('hi', private.store_support_key(1)), 1)`,
    [A],
  );
  const payload = await encryptOrderPayload(await keyring(), {
    idempotency_key: `gateway-${randomUUID()}`,
    customer: { name: "Rami", phone: A_PHONE, city: "Beirut", address: A_ADDRESS, email: "a@example.test" },
    items: [{ product_id: PRODUCT, variant_id: VARIANT, quantity: 1 }],
    payment_method: "cash",
    expected_subtotal: 10,
    expected_delivery_fee: 0,
    delivery_location: { latitude: 33.89, longitude: 35.5, accuracy: 10 },
  });
  // Ciphertext is random base64url, so look for the whole number rather than a short digit run.
  const serialized = JSON.stringify(payload).replace(/\s/g, "");
  for (const plaintext of ["81813805", "+961", A_ADDRESS, "33.89", "35.5"]) {
    assert.equal(serialized.includes(plaintext), false, "no plaintext PII leaves create-order");
  }
  const created = await pgliteDb.rpc("create_store_order_for_customer_internal", { payload, p_customer_user_id: A });
  assert.equal(created.error, null);
  orderId = created.data.order_id;
  handler = createHandler({ db: pgliteDb, env });
});

after(() => Object.assign(console, originalConsole));

test("rejects bad origins, methods, content types and missing sessions", async () => {
  assert.equal((await call("profile.get", {}, { origin: "https://evil.example" })).status, 403);
  assert.equal((await call("profile.get", {}, { token: null })).status, 401);
  assert.equal((await call("nope")).body.error, "invalid_operation");
  const get = await handler(new Request("https://edge.test", { method: "GET", headers: { origin: "https://spacecallapp.store" } }));
  assert.equal(get.status, 405);
  const text = await handler(new Request("https://edge.test", { method: "POST", body: "{}", headers: { "content-type": "text/plain" } }));
  assert.equal(text.status, 415);
  const unconfigured = createHandler({ db: pgliteDb, env: () => undefined });
  const response = await unconfigured(new Request("https://edge.test", {
    method: "POST",
    headers: { "content-type": "application/json", authorization: `Bearer ${tokenFor(A)}` },
    body: JSON.stringify({ op: "profile.get" }),
  }));
  assert.equal(response.status, 503);
  assert.equal((await response.json()).error, "pii_not_configured");
});

test("profile.ensure and profile.update store only ciphertext", async () => {
  const ensured = await call("profile.ensure");
  assert.equal(ensured.status, 200);
  assert.equal(ensured.body.profile.phone, "96181813805");
  assert.equal(ensured.body.profile.full_name, "Rami");
  let [row] = (await db.query(`select * from public.store_customer_profiles where user_id = $1`, [A])).rows;
  assert.equal(row.phone, null);
  assert.ok(isPiiEnvelope(row.phone_enc));
  assert.equal(row.phone_matches_auth, true);

  const updated = await call("profile.update", { phone: A_PHONE });
  assert.equal(updated.body.profile.phone, A_PHONE);
  [row] = (await db.query(`select * from public.store_customer_profiles where user_id = $1`, [A])).rows;
  assert.equal(row.phone_bidx, await phoneBlindIndex(await keyring(), A_PHONE));
  assert.equal(row.phone_matches_auth, true);
  assert.equal((await call("profile.update", { phone: "not a phone" })).body.error, "invalid_phone");
  assert.equal((await call("profile.update", {}, { token: tokenFor(B) })).body.error, "empty_update");
});

test("saved addresses are encrypted on save and readable only by their owner", async () => {
  const draftRows = await pgliteDb.insert("store_customer_addresses", { user_id: A, is_draft: true, draft_step: 1 }, "id");
  const draftId = draftRows.data[0].id;
  const saved = await call("address.save_draft", {
    id: draftId,
    patch: {
      nickname: "Home",
      address_type: "apartment",
      area_street: "Hamra, Bliss Street",
      building_name: "Rose",
      phone: "81813805",
      latitude: 33.8938,
      longitude: 35.5018,
      photo_paths: [`${A}/${draftId}/photo.jpg`],
      draft_step: 3,
    },
  });
  assert.equal(saved.status, 200, JSON.stringify(saved.body));
  assert.equal(saved.body.address.area_street, "Hamra, Bliss Street");
  assert.equal(saved.body.address.address_details_enc, undefined, "ciphertext is never returned");
  const [row] = (await db.query(`select * from public.store_customer_addresses where id = $1`, [draftId])).rows;
  assert.equal(row.area_street, null);
  assert.equal(row.latitude, null);
  assert.equal(row.phone, null);
  assert.ok(isPiiEnvelope(row.address_details_enc) && isPiiEnvelope(row.location_enc) && isPiiEnvelope(row.phone_enc));

  // Another customer cannot read, edit or finalize it, and cannot point media at other users.
  assert.equal((await call("addresses.get", { id: draftId }, { token: tokenFor(B) })).body.address, null);
  assert.equal((await call("address.save_draft", { id: draftId, patch: { floor: "9" } }, { token: tokenFor(B) })).status, 404);
  assert.equal((await call("address.finalize", { id: draftId }, { token: tokenFor(B) })).status, 404);
  assert.equal((await call("address.save_draft", { id: draftId, patch: { photo_paths: [`${B}/x.jpg`] } })).body.error, "invalid_media_path");

  const finalized = await call("address.finalize", { id: draftId });
  assert.equal(finalized.status, 200, JSON.stringify(finalized.body));
  assert.equal(finalized.body.address.is_draft, false);
  const list = await call("addresses.list");
  assert.equal(list.body.addresses.length, 1);
  assert.equal(list.body.addresses[0].latitude, 33.8938);
  assert.equal(list.body.addresses[0].phone, "81813805");
  assert.equal((await call("addresses.list", {}, { token: tokenFor(B) })).body.addresses.length, 0);
});

test("finalize enforces the original content rules", async () => {
  const draftRows = await pgliteDb.insert("store_customer_addresses", { user_id: B, is_draft: true, nickname: "Work", address_type: "office" }, "id");
  const id = draftRows.data[0].id;
  await call("address.save_draft", { id, patch: { area_street: "Jounieh", latitude: 33.9, longitude: 35.6, phone: "03 1" } }, { token: tokenFor(B) });
  assert.equal((await call("address.finalize", { id }, { token: tokenFor(B) })).body.error, "address_phone_required");
});

test("staff operations require dashboard staff with AAL2 and are audited", async () => {
  const denied = await call("orders.decrypt", { ids: [orderId] });
  assert.equal(denied.status, 403);
  const aal1 = await call("orders.decrypt", { ids: [orderId] }, { token: tokenFor(STAFF, "aal1") });
  assert.equal(aal1.status, 403);
  const ok = await call("orders.decrypt", { ids: [orderId] }, { token: tokenFor(STAFF, "aal2") });
  assert.equal(ok.status, 200);
  assert.deepEqual(ok.body.records, [{
    id: orderId,
    customer_phone: A_PHONE,
    delivery_address: A_ADDRESS,
    delivery_location: { latitude: 33.89, longitude: 35.5, accuracy: 10 },
  }]);
  assert.equal((await call("orders.decrypt", { ids: Array.from({ length: 101 }, () => randomUUID()) }, { token: tokenFor(STAFF, "aal2") })).status, 400);
  assert.equal((await call("orders.decrypt", { ids: ["pii1.k1.x"] }, { token: tokenFor(STAFF, "aal2") })).status, 400);
  const log = (await db.query(`select actor_kind, operation, outcome, row_count from private.pii_access_log order by id`)).rows;
  assert.ok(log.some((entry) => entry.operation === "orders.decrypt" && entry.outcome === "denied"));
  assert.ok(log.some((entry) => entry.operation === "orders.decrypt" && entry.outcome === "ok" && entry.row_count === 1));
});

test("staff search tokens, CRM writes and support profiles", async () => {
  const staff = { token: tokenFor(STAFF, "aal2") };
  const token = await call("search.token", { phone: "961-81-813-805" }, staff);
  const [order] = (await db.query(`select customer_phone_bidx from public.store_orders where id = $1`, [orderId])).rows;
  assert.equal(token.body.token, order.customer_phone_bidx);
  assert.ok(token.body.tokens.includes(order.customer_phone_bidx));
  // Local and international spellings of the same number resolve to the stored token.
  const local = await call("search.token", { phone: "81 813 805" }, staff);
  assert.ok(local.body.tokens.includes(order.customer_phone_bidx));
  assert.equal(local.body.tokens.length, 3, "as typed, with trunk 0, with country code");
  assert.deepEqual((await call("search.token", { phone: "12" }, staff)).body.tokens, []);

  const created = await call("crm.create", { name: "Walk In", phone: "+961 70 123 456", default_address: "Verdun", tags: ["vip"] }, staff);
  assert.equal(created.status, 200, JSON.stringify(created.body));
  const [crm] = (await db.query(`select * from public.store_customers where id = $1`, [created.body.id])).rows;
  assert.equal(crm.phone, null);
  assert.equal(await decryptPii(await keyring(), "address", crm.default_address_enc), "Verdun");
  assert.equal((await call("crm.create", { name: "Again", phone: "+961 70 123 456" }, staff)).body.error, "customer_phone_exists");
  assert.equal((await call("crm.create", { name: "Nope", phone: "+961 70 999 456" })).status, 403);
  const updated = await call("crm.update", { customer_id: created.body.id, name: "Walk In", default_address: "Hamra" }, staff);
  assert.equal(updated.status, 200);
  const decrypted = await call("customers.decrypt", { ids: [created.body.id] }, staff);
  assert.deepEqual(decrypted.body.records, [{ id: created.body.id, phone: "+961 70 123 456", default_address: "Hamra" }]);

  const profiles = await call("support.profiles", { ids: [A, B] }, staff);
  assert.equal(profiles.status, 200);
  assert.equal(profiles.body.profiles.length, 1, "only customers with support threads are visible");
  assert.equal(profiles.body.profiles[0].phone, A_PHONE);
});

test("rate limits apply before any decryption", async () => {
  rateLimited = true;
  try {
    const limited = await call("addresses.list");
    assert.equal(limited.status, 429);
    assert.equal((await call("orders.decrypt", { ids: [orderId] }, { token: tokenFor(STAFF, "aal2") })).status, 429);
  } finally {
    rateLimited = false;
  }
});

test("maintenance requires a database-issued single-use token", async () => {
  const bad = await call("maintenance.status", {}, { token: null, headers: { "x-pii-maintenance-token": "f".repeat(64) } });
  assert.equal(bad.status, 401);
  const [{ token }] = (await db.query(`select private.issue_pii_maintenance_token('status') as token`)).rows;
  const status = await call("maintenance.status", {}, { token: null, headers: { "x-pii-maintenance-token": token } });
  assert.equal(status.status, 200);
  assert.equal(status.body.status.store_orders.total, 1);
  const reused = await call("maintenance.status", {}, { token: null, headers: { "x-pii-maintenance-token": token } });
  assert.equal(reused.status, 401);
  const [{ verify }] = (await db.query(`select private.issue_pii_maintenance_token('verify') as verify`)).rows;
  const verified = await call("maintenance.verify", {}, { token: null, headers: { "x-pii-maintenance-token": verify } });
  assert.equal(verified.status, 200);
  for (const report of Object.values(verified.body.report)) assert.equal(report.failed + report.mismatched, 0);
  assert.equal(JSON.stringify(verified.body).includes("813"), false, "maintenance responses carry counts only");
});

test("no plaintext PII, ciphertext or key material ever reaches logs", () => {
  const joined = logs.join("\n");
  for (const secret of [A_ADDRESS, "81813805", "813 805", "Bliss", SECRETS.PII_ENC_KEY_K1, SECRETS.PII_INDEX_KEY, "pii1.", "pb1."]) {
    assert.equal(joined.includes(secret), false, `log leaked ${secret.slice(0, 6)}…`);
  }
});
