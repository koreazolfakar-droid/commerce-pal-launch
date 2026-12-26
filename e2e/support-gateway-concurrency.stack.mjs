// The chat gateway against the LOCAL stack, where requests really run at the same time and the
// real API checks the tokens: races, replays, limits and direct calls with a signed-in account.
//   node e2e/helpers/prepare-commerce-stack.mjs && node --test e2e/support-gateway-concurrency.stack.mjs
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, beforeEach, test } from "node:test";
import { masterKeyId, newMasterKey, parseMasterKey } from "../src/lib/supportSeal.ts";
import { handleSupportChatGateway } from "../src/security/support-chat-gateway.server.ts";
import { deriveProofKey, signProof } from "../src/security/support-gateway-proof.server.ts";
import { dashboardRole, elevateToAal2, signedInUser, sql, status } from "./care/stack.mjs";

const master = newMasterKey();
const fingerprint = await masterKeyId(parseMasterKey(master));
const env = {
  SUPABASE_URL: status.API_URL,
  SUPABASE_PUBLISHABLE_KEY: status.ANON_KEY,
  SUPABASE_SERVICE_ROLE_KEY: status.SERVICE_ROLE_KEY,
  SUPPORT_CHAT_MASTER_KEY: master,
};
let admin, buyer, second;

const token = async (user) => (await user.client.auth.getSession()).data.session.access_token;
async function gateway(user, input, { settings = env, bearer, send } = {}) {
  const response = await handleSupportChatGateway(
    new Request("https://shop.test/api/support-chat", {
      method: "POST",
      headers: { authorization: `Bearer ${bearer ?? (await token(user))}` },
      body: JSON.stringify(input),
    }),
    settings,
    { send, limit: async () => ({ allowed: true, retryAfter: 0 }) },
  );
  return { status: response.status, ...(await response.json()) };
}
const say = (user, body, more = {}, options) =>
  gateway(
    user,
    {
      action: "send",
      customer: buyer.user.id,
      sender: user === admin ? "support" : "customer",
      viewer: user.user.id,
      request: randomUUID(),
      body,
      ...more,
    },
    options,
  );
async function enable() {
  const { status: code, message } = await gateway(admin, {
    action: "enable",
    enabled: true,
    fingerprint,
    lost: true,
  });
  // "Readers are outdated": the acceptance test restored older functions. Set the stack up again.
  assert.equal(code, 200, message);
}
const messages = () =>
  sql`select id, chat_key_id, created_at from public.store_support_messages where customer_id = ${buyer.user.id}`;
const keys = () =>
  sql`select version from private.support_chat_keys where customer_id = ${buyer.user.id}`;
const together = (count, run) => Promise.all(Array.from({ length: count }, (_, n) => run(n)));

before(async () => {
  await sql`update private.support_thread_settings set enabled = true`;
  admin = await signedInUser("gate-admin");
  await dashboardRole(admin.user.id, "admin");
  await elevateToAal2(admin.client);
  buyer = await signedInUser("gate-buyer");
  second = await signedInUser("gate-second");
});
async function clean() {
  await sql`delete from public.store_support_messages where customer_id in (${buyer.user.id}, ${second.user.id})`;
  await sql`delete from private.support_chat_keys where customer_id in (${buyer.user.id}, ${second.user.id})`;
  await sql`delete from public.edge_rate_limits`;
  await sql`update private.support_sealed_settings set enabled = false, master_id = null`;
}
beforeEach(clean);
after(async () => {
  await clean();
  await sql.end();
});

test("a token with a false signature is refused by the database API", async () => {
  const [head, claims] = (await token(buyer)).split(".");
  const forged = `${head}.${claims}.${"A".repeat(43)}`;
  const result = await say(buyer, "Forged", {}, { bearer: forged });
  assert.equal(result.status, 401);
  assert.equal((await messages()).length, 0);
});

test("ten servers starting at once agree on one proof key", async () => {
  await sql`delete from vault.secrets where name = 'space_call_support_gateway'`;
  const results = await together(10, () => gateway(admin, { action: "status" }));
  assert.deepEqual([...new Set(results.map((r) => r.status))], [200]);
  const saved =
    await sql`select decrypted_secret as key from vault.decrypted_secrets where name = 'space_call_support_gateway'`;
  assert.deepEqual(
    saved.map((row) => row.key),
    [await deriveProofKey(status.SERVICE_ROLE_KEY)],
  );
});

test("the same proof presented twenty times at once is accepted once", async () => {
  await enable();
  const proof = await signProof(
    await deriveProofKey(status.SERVICE_ROLE_KEY),
    buyer.user.id,
    "key",
    JSON.stringify({ customer: buyer.user.id, sender: "customer" }),
  );
  const results = await together(20, () => buyer.client.rpc("support_gateway", proof));
  assert.equal(results.filter((r) => !r.error).length, 1);
  assert.deepEqual(
    [...new Set(results.filter((r) => r.error).map((r) => `${r.status} ${r.error.code}`))],
    ["403 28000"],
  );
  assert.equal((await second.client.rpc("support_gateway", proof)).error.code, "28000");
});

test("signed-in accounts reach nothing sealed through the database API", async () => {
  await enable();
  assert.equal((await say(buyer, "Hello")).status, 200);
  const before = [await messages(), await keys()];
  const customer = buyer.user.id;
  for (const user of [buyer, second, admin])
    for (const [name, args] of [
      [
        "support_sealed_key_add",
        {
          p_customer_id: customer,
          p_sender: "customer",
          p_id: randomUUID(),
          p_wrapped: "AQ==",
          p_master_id: fingerprint,
        },
      ],
      ["support_sealed_enable", { p_enabled: true, p_master_id: "0".repeat(16) }],
      ["support_sealed_upkeep_save", { p_messages: [], p_keys: [] }],
      [
        "support_sealed_open",
        { p_message_ids: [before[0][0].id], p_latest_for: [], p_purpose: "open" },
      ],
      ["support_gateway_register", { p_key: "00".repeat(32) }],
      ["support_gateway_run", { p_action: "status", p: {} }],
      [
        "send_store_support_message",
        {
          p_customer_id: customer,
          p_sender: user === admin ? "support" : "customer",
          p_body: "Direct",
        },
      ],
      [
        "support_gateway",
        await signProof("00".repeat(32), user.user.id, "enable", '{"enabled":false}'),
      ],
    ]) {
      const { error, status: code } = await user.client.rpc(name, args);
      assert.ok(error && code >= 400, `${name} was accepted`);
    }
  assert.deepEqual([await messages(), await keys()], before);
  assert.equal((await gateway(admin, { action: "status" })).enabled, true);
});

test("both sides writing at once to a new chat get one key, and every message opens", async () => {
  await enable();
  const first = await together(6, (n) => say(buyer, `c${n}`));
  assert.deepEqual([...new Set(first.map((r) => r.status))], [200]);
  const replies = await together(12, (n) => say(admin, `s${n}`));
  assert.deepEqual([...new Set(replies.map((r) => r.status))], [200]);
  assert.equal((await keys()).length, 1);
  const { messages: opened } = await gateway(admin, {
    action: "open",
    messages: [...first, ...replies].map((r) => r.id),
  });
  assert.equal(opened.filter((m) => /^[cs]\d+$/.test(m.body)).length, 18);
});

test("one message sent ten times at once is saved once", async () => {
  await enable();
  const request = randomUUID();
  const results = await together(10, () => say(buyer, "Once", { request }));
  assert.equal(new Set(results.map((r) => r.id)).size, 1);
  assert.equal((await messages()).length, 1);
});

test("a damaged chat key is replaced by exactly one new key", async () => {
  await enable();
  await say(buyer, "Before");
  await sql`update private.support_chat_keys set wrapped = decode(repeat('01',61),'hex') where customer_id = ${buyer.user.id}`;
  const results = await together(6, (n) => say(buyer, `again ${n}`));
  assert.deepEqual([...new Set(results.map((r) => r.status))], [200]);
  assert.equal((await keys()).length, 2);
});

test("turning protection on and off while messages are sent loses and repeats none", async () => {
  await say(buyer, "Start");
  const sends = [];
  const switching = (async () => {
    for (const enabled of [true, false, true, false, true]) {
      await gateway(admin, { action: "enable", enabled, fingerprint, lost: true });
      await new Promise((resolve) => setTimeout(resolve, 120));
    }
  })();
  for (let n = 0; n < 28; n++) {
    sends.push(say(admin, `m${n}`));
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
  const results = await Promise.all(sends);
  await switching;
  assert.deepEqual([...new Set(results.map((r) => r.status))], [200]);
  assert.equal((await messages()).length, 29);
  // From here on nothing readable is added, and the upkeep seals what came before.
  assert.equal((await say(buyer, "Last")).status, 200);
  while ((await gateway(admin, { action: "upkeep" })).saved);
  assert.equal((await messages()).filter((m) => m.chat_key_id === null).length, 0);
  const { messages: opened } = await gateway(admin, {
    action: "open",
    messages: (await messages()).map((m) => m.id),
  });
  assert.equal(new Set(opened.map((m) => m.body)).size, 30);
});

test("an account's limit holds when all its requests come at once", async () => {
  await enable();
  const { id } = await say(buyer, "Hi");
  const results = await together(160, () => gateway(buyer, { action: "open", messages: [id] }));
  const count = (code) => results.filter((r) => r.status === code).length;
  assert.deepEqual([count(200), count(429)], [120, 40]);
  assert.equal((await say(buyer, "Still sending")).status, 200);
});
