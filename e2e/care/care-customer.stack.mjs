// End-to-end: the real care-customer handler, the real supabase-js client, real
// customer sessions (JWTs) and the real Care RPCs on the LOCAL stack.
//   node e2e/helpers/prepare-commerce-stack.mjs && node --test e2e/care/care-customer.stack.mjs
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, test } from "node:test";
import { createClient } from "@supabase/supabase-js";
import { careCustomerSource, loadHandler, request } from "./edge-harness.mjs";
import { prefix, service, setSettings, signedInUser, sql, status } from "./stack.mjs";

const handler = loadHandler(careCustomerSource, {
  createClient,
  env: { SUPABASE_URL: status.API_URL, SUPABASE_SERVICE_ROLE_KEY: status.SERVICE_ROLE_KEY },
});

let ipCounter = 0;
const newIp = () => `198.51.100.${100 + ++ipCounter}`;
const tokenOf = async (client) => (await client.auth.getSession()).data.session.access_token;

async function call(token, body, ip = newIp()) {
  const response = await handler(
    request(
      body,
      { authorization: `Bearer ${token}`, "cf-connecting-ip": ip, origin: "http://localhost:3000" },
      "/functions/v1/care-customer",
    ),
  );
  return { status: response.status, body: await response.json() };
}
const key = () => randomUUID().replace(/-/g, "") + randomUUID().replace(/-/g, "");
let categoryId;
let alice;
let bob;

const payload = () => ({
  device: { category_id: categoryId, custom_name: "Washing machine" },
  contact: { name: "Customer", phone: "+961 70 123 456", email: "customer@example.test" },
  problem: { description: "Does not spin" },
  terms_accepted: true,
});

/** A guest repair with its tracking code, the way a WhatsApp link would carry it. */
async function guestRepair() {
  const { data, error } = await service.rpc("care_public_submit_internal", {
    p_payload: payload(),
    p_idempotency_key: key(),
  });
  if (error) throw new Error(error.message);
  return { reference: data.reference, code: data.tracking_secret };
}

const allOn = {
  care_enabled: true,
  customer_portal_enabled: true,
  guest_submissions_enabled: true,
  public_tracking_enabled: true,
};

before(async () => {
  await sql`delete from public.edge_rate_limits where key like 'care-%'`;
  [{ id: categoryId }] = await sql`
    insert into public.repair_device_categories (slug, name_en, name_ar)
    values (${`${prefix}-cust-laundry`}, 'Laundry', 'غسيل') returning id`;
  await setSettings(allOn);
  alice = await signedInUser("alice");
  bob = await signedInUser("bob");
  alice.token = await tokenOf(alice.client);
  bob.token = await tokenOf(bob.client);
});

after(async () => {
  await setSettings({
    care_enabled: false,
    customer_portal_enabled: false,
    guest_submissions_enabled: false,
    public_tracking_enabled: false,
  });
  await sql.end({ timeout: 5 });
});

test("submit creates an owned requested repair without a code and replays idempotently", async () => {
  const idempotency_key = key();
  const first = await call(alice.token, { action: "submit", payload: payload(), idempotency_key });
  assert.equal(first.status, 201, JSON.stringify(first.body));
  assert.deepEqual(Object.keys(first.body).sort(), ["ok", "reference", "replayed", "status"]);
  assert.equal(first.body.status, "requested");
  assert.equal(first.body.replayed, false);
  const [row] = await sql`
    select customer_user_id, source from public.repair_requests
    where reference = ${first.body.reference}`;
  assert.equal(row.customer_user_id, alice.user.id);
  assert.equal(row.source, "customer_portal");

  const again = await call(alice.token, { action: "submit", payload: payload(), idempotency_key });
  assert.equal(again.status, 200);
  assert.deepEqual(again.body, { ...first.body, replayed: true });
  const [{ count }] = await sql`
    select count(*)::int from public.repair_requests where reference = ${first.body.reference}`;
  assert.equal(count, 1);
});

test("a guest key reused by a signed-in submit is a 409", async () => {
  const idempotency_key = key();
  const { error } = await service.rpc("care_public_submit_internal", {
    p_payload: payload(),
    p_idempotency_key: idempotency_key,
  });
  assert.equal(error, null);
  const r = await call(alice.token, { action: "submit", payload: payload(), idempotency_key });
  assert.equal(r.status, 409);
  assert.deepEqual(r.body, { error: "idempotency_conflict" });
});

test("customers list and read only their own repairs", async () => {
  const mine = await call(alice.token, {
    action: "submit",
    payload: payload(),
    idempotency_key: key(),
  });
  const list = await call(alice.token, { action: "list", filter: "all", page: 0 });
  assert.equal(list.status, 200);
  assert.ok(list.body.rows.some((row) => row.reference === mine.body.reference));
  assert.ok(list.body.summary.total >= 1);
  const own = await call(alice.token, { action: "get", reference: mine.body.reference });
  assert.equal(own.status, 200);
  assert.equal(own.body.repair.reference, mine.body.reference);
  assert.equal(own.body.repair.contact.phone, "•••456");
  assert.equal(own.body.repair.contact.email, "c•••@example.test");
  assert.equal("purchase_date" in own.body.repair.device_identifiers, false);

  const bobList = await call(bob.token, { action: "list", filter: "all", page: 0 });
  assert.equal(
    bobList.body.rows.some((row) => row.reference === mine.body.reference),
    false,
  );
});

test("another customer gets not_found for the same reference and cannot link an owned repair", async () => {
  const repair = await guestRepair();
  const linked = await call(alice.token, { action: "claim", ...repair });
  assert.equal(linked.status, 200);
  assert.equal(linked.body.claimed, true);

  const read = await call(bob.token, { action: "get", reference: repair.reference });
  assert.deepEqual(read, { status: 404, body: { error: "not_found" } });
  const steal = await call(bob.token, { action: "claim", ...repair });
  assert.deepEqual(steal, { status: 404, body: { error: "not_found" } });
  const [row] = await sql`
    select customer_user_id from public.repair_requests where reference = ${repair.reference}`;
  assert.equal(row.customer_user_id, alice.user.id);
});

test("two customers linking the same repair at once: exactly one wins", async () => {
  const carol = await signedInUser("carol");
  const dave = await signedInUser("dave");
  const repair = await guestRepair();
  const results = await Promise.all([
    call(await tokenOf(carol.client), { action: "claim", ...repair }),
    call(await tokenOf(dave.client), { action: "claim", ...repair }),
  ]);
  const winners = results.filter((r) => r.status === 200 && r.body.claimed === true);
  const losers = results.filter((r) => r.status === 404 && r.body.error === "not_found");
  assert.equal(winners.length, 1, JSON.stringify(results));
  assert.equal(losers.length, 1, JSON.stringify(results));
});

test("linking makes the repair appear in the list; linking again is already_owned", async () => {
  const erin = await signedInUser("erin");
  const token = await tokenOf(erin.client);
  const repair = await guestRepair();
  const before = await call(token, { action: "list" });
  assert.equal(before.body.rows.length, 0);
  const linked = await call(token, { action: "claim", ...repair });
  assert.deepEqual(linked.body, {
    ok: true,
    reference: repair.reference,
    claimed: true,
    already_owned: false,
  });
  const listed = await call(token, { action: "list" });
  assert.deepEqual(
    listed.body.rows.map((row) => row.reference),
    [repair.reference],
  );
  const again = await call(token, { action: "claim", ...repair });
  assert.equal(again.status, 200);
  assert.equal(again.body.claimed, false);
  assert.equal(again.body.already_owned, true);
});

test("a wrong code fails, and ten failures lock linking", async () => {
  const frank = await signedInUser("frank");
  const token = await tokenOf(frank.client);
  const repair = await guestRepair();
  for (let i = 0; i < 10; i++) {
    const wrong = await call(token, {
      action: "claim",
      reference: repair.reference,
      code: `WRONG${i}`,
    });
    assert.deepEqual(wrong, { status: 404, body: { error: "not_found" } });
  }
  const right = await call(token, { action: "claim", ...repair });
  assert.deepEqual(right, { status: 404, body: { error: "not_found" } }, "locked after ten");
  const [row] = await sql`
    select customer_user_id from public.repair_requests where reference = ${repair.reference}`;
  assert.equal(row.customer_user_id, null);
});

test("banned users are refused", async () => {
  const gina = await signedInUser("gina");
  const token = await tokenOf(gina.client);
  const ok = await call(token, { action: "list" });
  assert.equal(ok.status, 200);
  const { error } = await service.auth.admin.updateUserById(gina.user.id, {
    ban_duration: "24h",
  });
  assert.equal(error, null);
  const r = await call(token, { action: "list" });
  assert.equal(r.status, 401);
  assert.equal(r.body.error, "invalid_session");
});

test("an expired or forged token is refused", async () => {
  const r = await call("not-a-real-jwt", { action: "list" });
  assert.deepEqual(r, { status: 401, body: { error: "invalid_session" } });
});

test("each flag off reads as not_available", async () => {
  // A fresh customer, so the per-user submit bucket used above is not a factor.
  const hana = await signedInUser("hana");
  const token = await tokenOf(hana.client);
  const repair = await guestRepair();
  for (const flag of ["care_enabled", "customer_portal_enabled"]) {
    await setSettings({ ...allOn, [flag]: false });
    for (const body of [
      { action: "list" },
      { action: "get", reference: repair.reference },
      { action: "submit", payload: payload(), idempotency_key: key() },
      { action: "claim", ...repair },
    ]) {
      const r = await call(token, body);
      assert.deepEqual(
        r,
        { status: 404, body: { error: "not_available" } },
        `${flag} ${body.action}`,
      );
    }
  }
  await setSettings(allOn);
});
