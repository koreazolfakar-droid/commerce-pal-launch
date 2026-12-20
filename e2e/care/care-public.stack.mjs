// End-to-end: the real care-public handler, the real supabase-js client and
// the real Care RPCs on the LOCAL stack. Only Cloudflare Turnstile is stubbed.
//   node --test e2e/care/care-public.stack.mjs
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, test } from "node:test";
import { createClient } from "@supabase/supabase-js";
import { carePublicSource, loadHandler, request, turnstileStub } from "./edge-harness.mjs";
import { malformedGuestPayloads } from "./malformed-payloads.mjs";
import { prefix, service, setSettings, signedInUser, sql, status, anon } from "./stack.mjs";

const captcha = turnstileStub("pass");
const handler = loadHandler(carePublicSource, {
  createClient,
  env: {
    SUPABASE_URL: status.API_URL,
    SUPABASE_SERVICE_ROLE_KEY: status.SERVICE_ROLE_KEY,
    CARE_TURNSTILE_SECRET_KEY: "local-test-secret",
  },
  fetch: captcha.fetch,
});

let ipCounter = 0;
const newIp = () => `198.51.100.${++ipCounter}`;
async function call(body, ip = newIp()) {
  const response = await handler(
    request(body, { "cf-connecting-ip": ip, origin: "http://localhost:3000" }),
  );
  return { status: response.status, body: await response.json() };
}
const key = () => randomUUID().replace(/-/g, "") + randomUUID().replace(/-/g, "");
let categoryId;

const submit = (overrides = {}, ip) =>
  call(
    {
      action: "submit",
      idempotency_key: key(),
      turnstile_token: "token",
      payload: {
        device: { category_id: categoryId, custom_name: "Air conditioner" },
        contact: { name: "Guest", phone: "+961 76 555 444" },
        problem: { description: "Not cooling" },
        terms_accepted: true,
      },
      ...overrides,
    },
    ip,
  );

before(async () => {
  await sql`delete from public.edge_rate_limits where key like 'care-%'`;
  [{ id: categoryId }] = await sql`
    insert into public.repair_device_categories (slug, name_en, name_ar)
    values (${`${prefix}-edge-hvac`}, 'HVAC', 'تكييف') returning id`;
  await setSettings({
    care_enabled: false,
    public_tracking_enabled: false,
    guest_submissions_enabled: false,
    customer_portal_enabled: false,
  });
});

after(async () => {
  await sql.end({ timeout: 5 });
});

test("with Care switched off (the shipped default) every action is unavailable", async () => {
  assert.deepEqual(await call({ action: "catalog" }), {
    status: 404,
    body: { error: "not_available" },
  });
  assert.deepEqual(await submit(), { status: 404, body: { error: "not_available" } });
  assert.deepEqual(await call({ action: "track", reference: "RC-AAAA-BBBB", secret: "x" }), {
    status: 404,
    body: { error: "not_found" },
  });
});

test("guest submits, then tracks with the one-time secret", async () => {
  await setSettings({
    care_enabled: true,
    public_tracking_enabled: true,
    guest_submissions_enabled: true,
  });
  const catalog = await call({ action: "catalog" });
  assert.equal(catalog.status, 200);
  assert.ok(catalog.body.catalog.categories.some((c) => c.id === categoryId));

  const created = await submit();
  assert.equal(created.status, 201);
  assert.deepEqual(Object.keys(created.body).sort(), [
    "ok",
    "reference",
    "replayed",
    "status",
    "tracking_secret",
  ]);
  assert.equal(created.body.status, "requested");

  const tracked = await call({
    action: "track",
    reference: created.body.reference,
    secret: created.body.tracking_secret,
  });
  assert.equal(tracked.status, 200);
  assert.equal(tracked.body.repair.reference, created.body.reference);
  assert.ok(!JSON.stringify(tracked.body).includes("76 555 444"), "contact data is never public");

  const wrong = await call({
    action: "track",
    reference: created.body.reference,
    secret: "AAAAAA-AAAAAA-AAAAAA-AAAAAA",
  });
  assert.deepEqual(wrong, { status: 404, body: { error: "not_found" } });

  const [stored] =
    await sql`select contact_phone_normalized, source from public.repair_requests where reference = ${created.body.reference}`;
  assert.equal(stored.source, "customer_portal");
});

test("a retried submission returns the same repair with a fresh secret", async () => {
  const idempotencyKey = key();
  const first = await submit({ idempotency_key: idempotencyKey });
  const retry = await submit({ idempotency_key: idempotencyKey });
  assert.equal(first.status, 201);
  assert.equal(retry.status, 200);
  assert.equal(retry.body.replayed, true);
  assert.equal(retry.body.reference, first.body.reference);
  const old = await call({
    action: "track",
    reference: first.body.reference,
    secret: first.body.tracking_secret,
  });
  assert.equal(old.status, 404);
});

test("database validation reaches the guest as a stable code", async () => {
  const r = await submit({
    payload: {
      device: { category_id: categoryId, custom_name: "x" },
      contact: { name: "x" },
      problem: { description: "x" },
      terms_accepted: true,
    },
  });
  assert.deepEqual(r, { status: 422, body: { error: "care_contact_phone_required" } });
  const staffOnly = await submit({
    payload: {
      device: { category_id: categoryId, custom_name: "x" },
      contact: { name: "x", phone: "70000000" },
      problem: { description: "x" },
      terms_accepted: true,
      priority: "urgent",
    },
  });
  assert.deepEqual(staffOnly, { status: 422, body: { error: "care_field_not_allowed" } });
});

test("every malformed payload is a 422 with its exact code, never a 503", async () => {
  const [{ n: before }] = await sql`select count(*)::int as n from public.repair_requests`;
  for (const { name, payload, code } of malformedGuestPayloads(categoryId)) {
    // A fresh IP per case keeps the per-IP submit limit out of the way.
    assert.deepEqual(await submit({ payload }), { status: 422, body: { error: code } }, name);
  }
  const [{ n: after }] = await sql`select count(*)::int as n from public.repair_requests`;
  assert.equal(after, before);
});

test("the real rate limiter caps guest submissions per IP", async () => {
  const ip = newIp();
  const statuses = [];
  for (let i = 0; i < 6; i++) statuses.push((await submit({}, ip)).status);
  assert.deepEqual(statuses, [201, 201, 201, 201, 201, 429]);
  const [bucket] =
    await sql`select count from public.edge_rate_limits where key like 'care-public:submit:%' order by count desc limit 1`;
  assert.equal(bucket.count, 6);
  const keys = await sql`select key from public.edge_rate_limits where key like 'care-public:%'`;
  for (const { key: k } of keys) assert.ok(!k.includes(ip), "IPs are stored hashed only");
});

test("switching Care off again closes every path immediately", async () => {
  const created = await submit();
  await setSettings({ care_enabled: false });
  assert.equal(
    (
      await call({
        action: "track",
        reference: created.body.reference,
        secret: created.body.tracking_secret,
      })
    ).status,
    404,
  );
  assert.equal((await call({ action: "catalog" })).status, 404);
  assert.equal((await submit()).status, 404);
  // Leave the stack as Care ships: everything off.
  await setSettings({ public_tracking_enabled: false, guest_submissions_enabled: false });
  const [settings] =
    await sql`select care_enabled, public_tracking_enabled, guest_submissions_enabled from public.repair_settings`;
  assert.deepEqual(
    { ...settings },
    { care_enabled: false, public_tracking_enabled: false, guest_submissions_enabled: false },
  );
  assert.ok(service);
});

test("features follows each flag and the master switch", async () => {
  const features = async () => {
    const response = await handler(
      request(
        "",
        { "cf-connecting-ip": newIp(), origin: "http://localhost:3000" },
        "/functions/v1/care-public/features",
      ),
    );
    assert.equal(response.status, 200);
    return (await response.json()).features;
  };
  const off = { tracking: false, guest_requests: false, portal: false };
  const all = {
    public_tracking_enabled: true,
    guest_submissions_enabled: true,
    customer_portal_enabled: true,
  };
  await setSettings({ care_enabled: false, ...all });
  assert.deepEqual(await features(), off, "the master switch wins");
  await setSettings({ care_enabled: true, ...all });
  assert.deepEqual(await features(), { tracking: true, guest_requests: true, portal: true });
  for (const [flag, name] of [
    ["public_tracking_enabled", "tracking"],
    ["guest_submissions_enabled", "guest_requests"],
    ["customer_portal_enabled", "portal"],
  ]) {
    await setSettings({ care_enabled: true, ...all, [flag]: false });
    const result = await features();
    assert.equal(result[name], false, flag);
    assert.equal(Object.values(result).filter(Boolean).length, 2, flag);
  }
  await setSettings({ care_enabled: false, ...all });
});

test("anon and signed-in customers still cannot read repair_settings", async () => {
  const customer = await signedInUser("settings-reader");
  for (const client of [anon, customer.client]) {
    const { data, error } = await client.from("repair_settings").select("care_enabled");
    assert.ok(error || (Array.isArray(data) && data.length === 0), JSON.stringify({ data, error }));
  }
});
