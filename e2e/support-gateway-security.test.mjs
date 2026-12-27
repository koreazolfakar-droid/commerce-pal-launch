// Attempts to get around the site's Worker with a real signed-in account: each of them must fail
// and leave nothing behind. Recovery and ordinary use after such attempts are checked as well.
import assert from "node:assert/strict";
import { createHmac, randomUUID } from "node:crypto";
import { after, beforeEach, test } from "node:test";
import { masterKeyId, newMasterKey, parseMasterKey } from "../src/lib/supportSeal.ts";
import {
  admin,
  createSupportChatDb,
  customer,
  editor,
  file,
  CARE_MIGRATION,
  GATEWAY_MIGRATION,
  order,
  other,
  product,
  SERVICE_KEY,
  variant,
} from "./helpers/support-chat-db.mjs";

const chat = await createSupportChatDb();
const { db, master, fingerprint, env, calls, limits, as, role, gateway, send, open, rows, enable } =
  chat;
after(() => db.close());
beforeEach(chat.reset);

// Written out here on purpose: the tests must not trust the Worker's own helper.
const proofKey = (service = SERVICE_KEY) =>
  createHmac("sha256", service).update("space-call-chat|gateway-proof|v1").digest("hex");
const now = () => Math.floor(Date.now() / 1000);
function prove(user, action, payload, { key = proofKey(), at = now(), nonce = randomUUID() } = {}) {
  const text = JSON.stringify(payload);
  const mac = createHmac("sha256", Buffer.from(key, "hex"))
    .update(["space-call-chat|gateway|v1", action, user, at, nonce, text].join("\n"))
    .digest("hex");
  return [action, text, at, nonce, mac];
}
const present = (user, proof) =>
  as(user, "select public.support_gateway($1,$2,$3,$4,$5) as result", proof);
const refused = (promise) => assert.rejects(promise, (error) => error.code === "28000");
const messages = () => rows("public.store_support_messages");
const direct = (user, text, sender = "customer") =>
  as(user, "select public.send_store_support_message($1,$2,$3)", [customer, sender, text]);
const readable = async () => (await messages()).filter((m) => m.chat_key_id === null).length;
const badKey = (replaces = null) => ({
  customer,
  sender: "customer",
  id: randomUUID(),
  wrapped: Buffer.alloc(61, 1).toString("base64"),
  master_id: fingerprint,
  replaces,
});

// ------------------------------------------------------------------ going around the Worker

test("no account can reach the sealed operations without the Worker", async () => {
  await enable();
  await send(customer, "Hello");
  const attempts = [
    ["support_sealed_open", "'{}','{}','open'"],
    ["support_sealed_key", `'${customer}','customer'`],
    [
      "support_sealed_key_add",
      `'${customer}','customer',gen_random_uuid(),'AQ==','${fingerprint}'`,
    ],
    ["support_sealed_product", `'${product}',null`],
    [
      "support_sealed_send",
      `'${customer}','customer','${customer}',gen_random_uuid(),null,gen_random_uuid(),'AQ==',null`,
    ],
    ["support_sealed_note", `'${customer}',true,'AQ==',null`],
    ["support_sealed_status", ""],
    ["support_sealed_enable", "true,'0000000000000000'"],
    ["support_sealed_upkeep", "'{}'"],
    ["support_sealed_upkeep_save", "'[]','[]'"],
  ];
  for (const user of [customer, other, editor, admin])
    for (const [name, args] of attempts)
      await assert.rejects(as(user, `select public.${name}(${args})`), /does not exist/, name);
  // Whatever they are called: signed-in accounts can run nothing else of this feature.
  const allowed = await db.query(`select p.oid::regprocedure::text as name from pg_proc p
    where p.pronamespace in ('public'::regnamespace,'private'::regnamespace) and has_function_privilege('authenticated',p.oid,'execute')
      and p.proname ~ '^support_(sealed|gateway|chat_key|access_log|order_status)' order by 1`);
  assert.deepEqual(allowed.rows.map((row) => row.name).sort(), [
    "private.support_access_log_impl(uuid)",
    "private.support_gateway_impl(text,text,bigint,uuid,text)",
    "private.support_sealed_enabled()",
    "private.support_sealed_search_ids_impl()",
    "support_access_log(uuid)",
    "support_gateway(text,text,bigint,uuid,text)",
    "support_sealed_search_ids()",
  ]);
  await assert.rejects(
    as(admin, "select private.support_gateway_run('status','{}')"),
    /permission denied/,
  );
  for (const table of ["support_gateway_used", "support_chat_keys", "support_sealed_settings"])
    await assert.rejects(as(admin, `select * from private.${table}`), /permission denied/);
});

test("a call without the Worker's proof changes nothing, whoever signs in", async () => {
  await enable();
  await send(customer, "First");
  const before = [await rows("private.support_chat_keys"), await messages()];
  const latest = before[0][0].id;
  for (const user of [customer, other, editor, admin])
    for (const [action, payload] of [
      ["key_add", badKey(latest)],
      ["enable", { enabled: false }],
      ["enable", { enabled: true, master_id: "0".repeat(16) }],
      ["upkeep_save", { messages: [{ id: before[1][0].id, key: latest, body: "AQ==" }], keys: [] }],
      ["open", { messages: [before[1][0].id], latest: [], purpose: "open" }],
    ]) {
      await refused(present(user, prove(user, action, payload, { key: "00".repeat(32) })));
      await refused(present(user, [action, JSON.stringify(payload), now(), randomUUID(), ""]));
      await refused(present(user, [action, JSON.stringify(payload), now(), randomUUID(), null]));
    }
  assert.deepEqual([await rows("private.support_chat_keys"), await messages()], before);
  assert.equal((await rows("private.support_sealed_settings"))[0].enabled, true);
  assert.equal((await send(customer, "Still works")).status, 200);
});

test("a captured proof cannot be used again, by another account, later, or for other content", async () => {
  await enable();
  await send(customer, "Setup");
  const key = (await rows("private.support_chat_keys"))[0].id;
  const payload = (more = {}) => ({
    customer,
    sender: "customer",
    viewer: customer,
    request: randomUUID(),
    reply: null,
    key,
    body: Buffer.concat([Buffer.from([1]), Buffer.alloc(40)]).toString("base64"),
    context: null,
    ...more,
  });
  const count = async () => (await messages()).length;

  const good = prove(customer, "send", payload());
  assert.ok((await present(customer, good))[0].result.id);
  const sent = await count();
  await refused(present(customer, good));

  await refused(present(other, prove(customer, "send", payload())));
  await refused(present(admin, prove(customer, "send", payload())));
  for (const shift of [-3600, -130, 130, 3600])
    await refused(present(customer, prove(customer, "send", payload(), { at: now() + shift })));
  const changed = prove(customer, "send", payload());
  changed[1] = JSON.stringify(payload({ body: "AQID" }));
  await refused(present(customer, changed));
  const moved = prove(customer, "status", {});
  moved[0] = "upkeep";
  await refused(present(customer, moved));
  assert.equal(await count(), sent);
});

test("a valid proof does not give an account more than its own rights", async () => {
  await enable();
  await send(customer, "Private");
  const [message] = await messages();
  for (const [user, action, payload] of [
    [other, "key", { customer, sender: "customer" }],
    [customer, "key", { customer, sender: "support" }],
    [customer, "note_read", { customer }],
    [customer, "status", {}],
    [editor, "status", {}],
    [editor, "enable", { enabled: false }],
    [editor, "upkeep", { skip: [] }],
    [editor, "upkeep_save", { messages: [], keys: [] }],
    [customer, "order_text", { customer, number: "12345-67890", ar: false }],
  ])
    await assert.rejects(present(user, prove(user, action, payload)), (e) => e.code === "42501");
  const [{ result }] = await present(
    other,
    prove(other, "open", { messages: [message.id], latest: [customer], purpose: "open" }),
  );
  assert.deepEqual(result, { messages: [], keys: [] });
  await assert.rejects(present(admin, prove(admin, "drop", {})), (e) => e.code === "22023");
});

test("only the service role registers the proof key, and nobody signed in can read it", async () => {
  await enable();
  for (const user of [customer, editor, admin])
    await assert.rejects(
      as(user, "select public.support_gateway_register($1)", ["00".repeat(32)]),
      /permission denied/,
    );
  await assert.rejects(
    role("anon", {}, "select public.support_gateway_register($1)", ["00".repeat(32)]),
    /permission denied/,
  );
  await assert.rejects(
    role("anon", {}, "select public.support_gateway('status','{}',0,gen_random_uuid(),'')"),
    /permission denied/,
  );
  // The service role itself has no chat account to act for.
  await assert.rejects(
    role(
      "service_role",
      { role: "service_role" },
      "select public.support_gateway('status','{}',0,gen_random_uuid(),'')",
    ),
    /permission denied/,
  );
  await assert.rejects(
    role(
      "service_role",
      { role: "service_role" },
      "select public.support_gateway_register('short')",
    ),
    /Invalid/,
  );
  await assert.rejects(as(admin, "select * from vault.secrets"), /permission denied/);
});

test("neither the service key, the proof key nor the master key leaves the Worker for a page or a caller's request", async () => {
  const answers = [await enable(), await send(customer, "Hi")];
  answers.push(await gateway(admin, { action: "status" }));
  for (const secret of [SERVICE_KEY, proofKey(), master]) {
    assert.ok(!JSON.stringify(answers).includes(secret));
    assert.ok(!JSON.stringify(calls.filter((call) => !call.service)).includes(secret));
  }
  const registered = calls.filter((call) => call.service);
  assert.deepEqual(
    registered.map((call) => [call.name, call.args]),
    [["support_gateway_register", { p_key: proofKey() }]],
  );
});

test("changing the service key ends the old proofs, and the Worker continues by itself", async () => {
  await enable();
  const old = prove(admin, "status", {});
  const changed = { ...env, SUPABASE_SERVICE_ROLE_KEY: "sb_secret_next" };
  // The harness knows one service key: answer the registration as the database would.
  const register = async (url, init) => {
    if (!String(url).endsWith("support_gateway_register")) return chat.postgrest(url, init);
    await role(
      "service_role",
      { role: "service_role" },
      "select public.support_gateway_register($1)",
      [JSON.parse(init.body).p_key],
    );
    return Response.json(null);
  };
  assert.equal((await send(customer, "After", {}, changed, { send: register })).status, 200);
  await refused(present(admin, old));
  await refused(present(admin, prove(admin, "status", {})));
});

test("a Worker without its service key sends nothing and says why", async () => {
  await enable();
  const result = await send(customer, "Lost words", {}, { ...env, SUPABASE_SERVICE_ROLE_KEY: "" });
  assert.equal(result.status, 503);
  assert.equal(result.code, "SEAL_PROOF");
  assert.equal((await messages()).length, 0);
  assert.ok(!JSON.stringify(calls).includes("Lost words"));
});

test("a wrong service key is the server's fault, and never looks like a signed-out account", async () => {
  await enable();
  const wrong = "sb_secret_from-another-project";
  const result = await chat.gateway(
    customer,
    {
      action: "send",
      customer,
      sender: "customer",
      viewer: customer,
      request: randomUUID(),
      body: "x",
    },
    { ...env, SUPABASE_SERVICE_ROLE_KEY: wrong },
    {
      // As Supabase answers a key that is not the project's.
      send: async (url, init) =>
        new Headers(init.headers).get("apikey") === wrong
          ? Response.json({ message: "Invalid API key" }, { status: 401 })
          : chat.postgrest(url, init),
    },
  );
  assert.deepEqual([result.status, result.code], [503, "SEAL_PROOF"]);
  assert.equal((await messages()).length, 0);
});

test("right after a key change an account without permission is still told so", async () => {
  await db.exec("delete from vault.secrets where name = 'space_call_support_gateway'");
  const result = await chat.gateway(customer, { action: "status" });
  assert.deepEqual([result.status, result.code], [403, "42501"]);
});

// ------------------------------------------------------------------ every message through the Worker

test("with protection off the Worker sends the text itself, by the writer's own rules", async () => {
  const request = randomUUID();
  const first = await send(customer, "Plain", { request, product });
  assert.equal(first.status, 200);
  assert.equal((await send(customer, "Again", { request })).id, first.id);
  const [message] = await chat.thread(admin);
  assert.equal(message.body, "Plain");
  assert.equal(message.product_context.title, "Secret phone");
  assert.equal((await send(other, "Forged", { customer })).status, 403);
  assert.equal((await send(customer, "Forged", { viewer: other })).status, 403);
  assert.match(
    (await send(customer, "x", { product: randomUUID() })).message,
    /Product or variant/,
  );
  // Pages without the structured thread send no request id.
  assert.equal((await send(admin, "Reply", { request: undefined })).status, 200);
  assert.equal((await messages()).length, 2);
});

test("a message sent while protection is being turned on ends up sealed", async () => {
  let turned = false;
  const race = async (url, init) => {
    const response = await chat.postgrest(url, init);
    if (!turned && JSON.parse(init.body).p_action === "key") {
      turned = true;
      await enable();
    }
    return response;
  };
  const sent = await send(customer, "In between", {}, env, { send: race });
  assert.equal(sent.status, 200);
  assert.equal(await readable(), 0);
  assert.equal((await open(customer, [sent.id])).messages[0].body, "In between");
  assert.equal((await messages()).length, 1);
});

test("a message sent while protection is being turned off is still delivered once", async () => {
  await enable();
  await send(customer, "Setup");
  let turned = false;
  const race = async (url, init) => {
    const response = await chat.postgrest(url, init);
    if (!turned && JSON.parse(init.body).p_action === "key") {
      turned = true;
      await gateway(admin, { action: "enable", enabled: false });
    }
    return response;
  };
  assert.equal((await send(customer, "Between", {}, env, { send: race })).status, 200);
  assert.deepEqual(
    (await chat.thread(admin)).map((m) => m.body),
    [null, "Between"],
  );
});

test("once protection is on, no page can store readable text and the Worker never sends any", async () => {
  await enable();
  await send(customer, "Secret words", { product });
  await gateway(admin, { action: "note", customer, note: "Secret note" });
  const traffic = JSON.stringify(calls);
  for (const text of ["Secret words", "Secret note"]) assert.ok(!traffic.includes(text), text);
  const count = (await messages()).length;
  for (const [user, query] of [
    [customer, `select public.send_store_support_message('${customer}','customer','x')`],
    [
      customer,
      `select public.send_store_support_product('${customer}','customer','x','${product}')`,
    ],
    [
      customer,
      `select public.send_store_support_thread_message('${customer}','customer','x','${customer}',gen_random_uuid())`,
    ],
    [admin, `select public.support_inbox_action('${customer}','note','x')`],
    [admin, `select public.send_store_support_order_status('${customer}','12345-67890',false)`],
    [
      customer,
      `select public.support_order_additions('${customer}','request',gen_random_uuid(),'${order}','${variant}',1,499,100)`,
    ],
    [admin, `select public.support_order_additions('${customer}','approve',gen_random_uuid())`],
  ])
    await assert.rejects(as(user, query), /Sealed support chat required/, query);
  assert.equal((await messages()).length, count);
  // Reading requests and orders is not a message.
  assert.deepEqual(
    (await as(customer, `select public.support_order_additions('${customer}','list') as r`))[0].r,
    [],
  );
});

test("an order's status goes through the Worker, sealed or not", async () => {
  const share = (user, more = {}) =>
    gateway(user, { action: "order_status", customer, number: "12345-67890", ar: false, ...more });
  await send(customer, "Where is it?");
  assert.equal((await share(admin)).status, 200);
  assert.equal((await chat.thread(admin)).at(-1).body, "Order status 12345-67890: New");
  await enable();
  const sealed = await share(editor, { ar: true });
  assert.equal(sealed.status, 200);
  assert.equal(await readable(), 0);
  assert.equal(
    (await open(customer, [sealed.id])).messages[0].body,
    "حالة الطلب 12345-67890: جديد",
  );
  assert.equal((await share(customer)).status, 403);
  assert.equal((await share(admin, { customer: other })).status, 400);
  assert.equal((await share(admin, { number: "1" })).status, 400);
});

const addition = (user, operation, more = {}) =>
  gateway(user, {
    action: "addition",
    customer,
    operation,
    ...(operation === "request" ? { order, variant, quantity: 1, price: 499, total: 100 } : {}),
    ...more,
  });

test("requests to add an item go through the Worker, and their notices are sealed at once", async () => {
  await send(customer, "Can I add one?");
  await enable();
  const id = randomUUID();
  assert.deepEqual(await addition(customer, "request", { id }), {
    status: 200,
    result: { id, status: "pending" },
  });
  const approved = await addition(admin, "approve", { id });
  assert.deepEqual(approved, { status: 200, result: { id, status: "approved", new_total: 599 } });
  assert.equal(await readable(), 0);
  const sealed = (await messages()).filter((m) => m.chat_key_id !== null).map((m) => m.id);
  const texts = (await open(customer, sealed)).messages.map((m) => m.body).sort();
  assert.match(texts[0], /^Add item request · Order #12345-67890/);
  assert.equal(texts[1], "Can I add one?");
  assert.match(texts[2], /^Item added to order #12345-67890/);
  // The same request again returns the same answer and adds no message.
  assert.equal((await addition(admin, "approve", { id })).result.status, "approved");
  assert.equal((await messages()).length, 3);
  assert.equal((await rows("public.store_orders"))[0].total, "599.00");
});

test("adding an item keeps its own rules through the Worker", async () => {
  await send(customer, "Hi");
  const id = randomUUID();
  assert.equal((await addition(other, "request", { id })).status, 403);
  assert.equal((await addition(admin, "request", { id })).status, 403);
  assert.match((await addition(customer, "request", { id, price: 1 })).message, /price changed/);
  assert.equal((await addition(customer, "request", { id })).status, 200);
  assert.equal((await addition(customer, "approve", { id })).status, 403);
  assert.equal((await addition(admin, "list", { id })).status, 400);
  assert.equal((await rows("public.store_orders"))[0].total, "100");
});

test("an order change is not undone or repeated when its notice cannot be sealed", async () => {
  await send(customer, "Hi");
  await enable();
  const failing = async (url, init) =>
    JSON.parse(init.body).p_action === "notice_save"
      ? Response.json({ message: "down" }, { status: 500 })
      : chat.postgrest(url, init);
  const id = randomUUID();
  const result = await gateway(
    customer,
    {
      action: "addition",
      customer,
      operation: "request",
      id,
      order,
      variant,
      quantity: 1,
      price: 499,
      total: 100,
    },
    env,
    { send: failing },
  );
  assert.deepEqual(result, { status: 200, result: { id, status: "pending" } });
  assert.equal((await gateway(admin, { action: "upkeep" })).saved, 1);
  assert.equal(await readable(), 0);
});

// ------------------------------------------------------------------ limits

test("each account has its own limit in the database, also with valid proofs", async () => {
  await enable();
  const { id: message } = await send(customer, "Hi");
  const payload = { messages: [message], latest: [], purpose: "open" };
  let refusedAt = 0;
  for (let n = 1; n <= 200 && !refusedAt; n++)
    await present(customer, prove(customer, "open", payload)).catch((error) => {
      assert.equal(error.code, "PT429");
      refusedAt = n;
    });
  assert.equal(refusedAt, 121);
  assert.equal((await open(customer, [message])).status, 429);
  assert.equal((await open(admin, [message])).messages[0].body, "Hi");
  assert.equal((await send(customer, "Reading too much does not stop sending")).status, 200);
  await db.exec("update public.edge_rate_limits set window_start = now() - interval '61 seconds'");
  assert.equal((await open(customer, [message])).status, 200);
});

test("an address over its limit is stopped before anything reaches the database", async () => {
  await enable();
  calls.length = 0;
  const blocked = { limit: async () => ({ allowed: false, retryAfter: 17 }) };
  const result = await send(customer, "Hi", {}, env, blocked);
  assert.equal(result.status, 429);
  assert.equal(result.retry_after, 17);
  const down = { limit: async () => ({ allowed: false, retryAfter: 1, unavailable: true }) };
  assert.equal((await send(customer, "Hi", {}, env, down)).status, 503);
  assert.deepEqual(calls, []);
});

test("reading, writing and administration are limited separately", async () => {
  await enable();
  limits.length = 0;
  await send(customer, "Hi");
  await gateway(admin, { action: "note", customer });
  await open(customer, [randomUUID()]);
  await gateway(admin, { action: "status" });
  assert.deepEqual(
    limits.map((l) => l.scope),
    ["support-chat-write", "support-chat-read", "support-chat-read", "support-chat-admin"],
  );
});

test("a token that is expired or not an account costs no database call at all", async () => {
  const claims = (value) =>
    `Bearer h.${Buffer.from(JSON.stringify(value)).toString("base64url")}.s`;
  for (const bad of [
    "Bearer a.b.c",
    claims({ sub: customer, role: "authenticated", exp: now() - 60 }),
    claims({ sub: customer, role: "anon", exp: now() + 60 }),
    claims({ sub: "x", role: "authenticated", exp: now() + 60 }),
    claims({ sub: customer, role: "authenticated", is_anonymous: true, exp: now() + 60 }),
  ]) {
    const result = await gateway(null, { action: "open", messages: [customer] }, env, {
      headers: { authorization: bad },
    });
    assert.equal(result.status, 401, bad);
  }
  assert.deepEqual([calls, limits], [[], []]);
});

// ------------------------------------------------------------------ recovery

test("a missing or different key at the Worker stores nothing and replaces nothing", async () => {
  await enable();
  const { id: message } = await send(customer, "Before");
  const keys = await rows("private.support_chat_keys");
  for (const key of ["", newMasterKey(), "not a key"]) {
    const settings = { ...env, SUPPORT_CHAT_MASTER_KEY: key };
    const failed = await send(customer, "During", {}, settings);
    assert.equal(failed.status, 503);
    assert.equal(failed.code, "SEAL_NO_KEY");
  }
  assert.deepEqual(await rows("private.support_chat_keys"), keys);
  assert.equal((await messages()).length, 1);
  assert.ok(!JSON.stringify(calls).includes("During"));
  // The key is put back: everything works again without any other step.
  assert.equal((await open(customer, [message])).messages[0].body, "Before");
  assert.equal((await send(customer, "After")).status, 200);
});

test("protection can be turned off without the key, and chats go on", async () => {
  await enable();
  await send(customer, "Sealed");
  for (const key of ["", "not a key"]) {
    await enable();
    const without = { ...env, SUPPORT_CHAT_MASTER_KEY: key };
    assert.equal((await gateway(admin, { action: "status" }, without)).worker_key, null);
    assert.equal((await gateway(admin, { action: "enable", enabled: false }, without)).status, 200);
    assert.equal((await send(customer, "Readable", {}, without)).status, 200);
  }
});

test("when the key is lost for good, chats go on with a new one after a clear confirmation", async () => {
  await enable();
  const { id: message } = await send(customer, "Old");
  await gateway(admin, { action: "note", customer, note: "Old note" });
  const next = newMasterKey();
  const nextId = await masterKeyId(parseMasterKey(next));
  const lost = { ...env, SUPPORT_CHAT_MASTER_KEY: next };
  const status = await gateway(admin, { action: "status" }, lost);
  assert.equal(status.missing_keys, 1);
  const first = await enable(lost, { fingerprint: nextId });
  assert.equal(first.status, 409);
  assert.equal(first.code, "SEAL_PREVIOUS");
  assert.equal((await enable(lost, { fingerprint: nextId, lost: true })).status, 200);

  const fresh = await send(customer, "New", {}, lost);
  assert.equal(fresh.status, 200);
  assert.equal((await send(admin, "Reply", {}, lost)).status, 200);
  assert.equal(
    (await gateway(admin, { action: "note", customer, note: "New note" }, lost)).status,
    200,
  );
  const opened = (await open(customer, [message, fresh.id], {}, lost)).messages;
  assert.equal(opened.find((m) => m.id === message).failed, true);
  assert.equal(opened.find((m) => m.id === fresh.id).body, "New");
  assert.equal((await rows("private.support_chat_keys")).length, 2, "the old key is kept");

  // The old key turns up after all: nothing had been destroyed.
  const found = { ...lost, SUPPORT_CHAT_MASTER_KEY_PREVIOUS: master };
  assert.equal((await gateway(admin, { action: "upkeep" }, found)).saved, 1);
  assert.equal((await open(customer, [message], {}, lost)).messages[0].body, "Old");
  assert.equal((await gateway(admin, { action: "status" }, lost)).missing_keys, 0);
});

test("a chat key that is damaged in the database is replaced, and only that chat was affected", async () => {
  await enable();
  const { id: old } = await send(customer, "Old");
  const { id: mine } = await send(other, "Mine", { customer: other });
  await db.query(
    "update private.support_chat_keys set wrapped = decode($1,'hex') where customer_id = $2",
    ["01".repeat(61), customer],
  );
  const again = await send(customer, "Works");
  assert.equal(again.status, 200);
  const opened = (await open(admin, [old, mine, again.id])).messages;
  assert.equal(opened.find((m) => m.id === old).failed, true);
  assert.equal(opened.find((m) => m.id === mine).body, "Mine");
  assert.equal(opened.find((m) => m.id === again.id).body, "Works");
  // Normal chats do not collect keys.
  await send(customer, "Same key");
  assert.equal((await rows("private.support_chat_keys")).length, 3);
});

test("an unreachable database stores nothing, and the same request later is saved once", async () => {
  await enable();
  const request = randomUUID();
  const down = {
    send: async () => {
      throw new TypeError("fetch failed");
    },
  };
  assert.equal((await send(customer, "Once", { request }, env, down)).status, 503);
  // The answer to a saved message is lost on the way back.
  const lostAnswer = {
    send: async (url, init) => {
      const response = await chat.postgrest(url, init);
      if (JSON.parse(init.body).p_action === "send") throw new TypeError("socket closed");
      return response;
    },
  };
  assert.equal((await send(customer, "Once", { request }, env, lostAnswer)).status, 503);
  assert.equal((await send(customer, "Once", { request })).status, 200);
  assert.equal((await messages()).length, 1);
});

test("many sends at the same moment share one new chat key and lose no message", async () => {
  await enable();
  await send(customer, "First");
  await db.exec(
    "delete from public.store_support_messages where false; update private.support_chat_keys set created_at = now() - interval '91 days'",
  );
  const sent = await Promise.all([
    ...Array.from({ length: 6 }, (_, n) => send(customer, `c${n}`)),
    ...Array.from({ length: 6 }, (_, n) => send(admin, `s${n}`)),
  ]);
  assert.deepEqual([...new Set(sent.map((s) => s.status))], [200]);
  assert.equal((await rows("private.support_chat_keys")).length, 2);
  const opened = (
    await open(
      admin,
      sent.map((s) => s.id),
    )
  ).messages;
  assert.equal(opened.filter((m) => /^[cs]\d$/.test(m.body)).length, 12);
});

test("used proofs are forgotten once they could no longer be accepted", async () => {
  await enable();
  await db.exec("update private.support_gateway_used set used_at = now() - interval '11 minutes'");
  await send(customer, "Hi");
  const [{ old }] = (
    await db.query(
      "select count(*)::int as old from private.support_gateway_used where used_at < now() - interval '10 minutes'",
    )
  ).rows;
  assert.equal(old, 0);
});

test("the migration rolls back to the earlier one and can be applied again", async () => {
  for (const name of [CARE_MIGRATION, GATEWAY_MIGRATION])
    await db.exec(await file(`rollbacks/${name}.down.sql`));
  assert.equal((await as(admin, "select public.support_sealed_status() as s"))[0].s.enabled, false);
  await direct(customer, "Plain");
  await as(
    admin,
    `select public.send_store_support_order_status('${customer}','12345-67890',false)`,
  );
  const left = await db.query(
    "select proname from pg_proc where proname like 'support\\_gateway%'",
  );
  assert.deepEqual(left.rows, []);
  for (const name of [GATEWAY_MIGRATION, CARE_MIGRATION])
    await db.exec("begin;" + (await file(`migrations/${name}.sql`)) + "commit;");
  assert.equal((await enable()).status, 200);
});
