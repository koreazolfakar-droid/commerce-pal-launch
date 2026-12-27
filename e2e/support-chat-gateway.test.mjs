// The chat gateway against the real migrations on PGlite: the database must never hold readable
// text or an openable key, and every access rule must survive the detour through the Worker.
import assert from "node:assert/strict";
import { after, beforeEach, test } from "node:test";
import { handleSupportChatGateway } from "../src/security/support-chat-gateway.server.ts";
import { masterKeyId, newMasterKey, parseMasterKey } from "../src/lib/supportSeal.ts";
import {
  admin,
  createSupportChatDb,
  customer,
  editor,
  file,
  CARE_MIGRATION,
  GATEWAY_MIGRATION,
  id,
  other,
  product,
  token,
} from "./helpers/support-chat-db.mjs";

const chat = await createSupportChatDb();
const { db, master, fingerprint, env, calls, as, gateway, send, open, thread, rows } = chat;
const { enable, enableOnly } = chat;
after(() => db.close());
beforeEach(chat.reset);

test("nothing changes until an admin turns sealing on with a matching backup", async () => {
  await as(customer, "select public.send_store_support_message($1,'customer','Plain')", [customer]);
  assert.equal((await thread(admin))[0].body, "Plain");
  assert.equal((await send(customer, "Also plain")).status, 200);
  assert.equal((await rows("private.support_chat_keys")).length, 0);
  assert.equal((await gateway(editor, { action: "status" })).status, 403);
  assert.equal(
    (await gateway(customer, { action: "enable", enabled: true, fingerprint })).status,
    403,
  );
  const wrong = await gateway(admin, {
    action: "enable",
    enabled: true,
    fingerprint: "0".repeat(16),
  });
  assert.equal(wrong.code, "SEAL_BACKUP");
  const missing = await gateway(
    admin,
    { action: "enable", enabled: true, fingerprint },
    { ...env, SUPPORT_CHAT_MASTER_KEY: "" },
  );
  assert.equal(missing.code, "SEAL_NO_KEY");
  assert.equal((await enable()).status, 200);
  const status = await gateway(admin, { action: "status" });
  assert.equal(status.enabled, true);
  // Turning on seals the older messages at once.
  assert.equal(status.waiting, 0);
  assert.equal(status.worker_key, fingerprint);
});

test("the database gets no readable text, no product and no openable key", async () => {
  await enable();
  const saved = await send(customer, "My secret question", { product });
  assert.equal(saved.status, 200);
  await send(admin, "Secret answer");
  const everything = JSON.stringify([
    calls,
    (
      await db.query(
        "select encode(body_ciphertext,'escape') b, encode(context_ciphertext,'escape') c from public.store_support_messages",
      )
    ).rows,
    await rows("private.support_chat_keys"),
  ]);
  // The product data itself comes from the public catalog, not from the message.
  for (const secret of ["My secret question", "Secret answer", master, master.slice(0, 20)])
    assert.ok(!everything.includes(secret), secret);
  const vault = (await rows("vault.secrets"))[0].decrypted_secret;
  await assert.rejects(
    db.query(
      "select extensions.pgp_sym_decrypt(body_ciphertext,$1) from public.store_support_messages",
      [vault],
    ),
  );

  const page = await thread(customer);
  assert.deepEqual(
    page.map((m) => [m.body, m.product_context]),
    [
      [null, null],
      [null, null],
    ],
  );
  const opened = await open(
    customer,
    page.map((m) => m.id),
  );
  const first = opened.messages.find((m) => m.id === saved.id);
  assert.equal(first.body, "My secret question");
  assert.equal(first.context.title, "Secret phone");
  assert.equal(first.context.price, 499);
});

test("a customer opens only their own chat, and a blocked one opens nothing", async () => {
  await enable();
  const { id: message } = await send(customer, "Mine");
  assert.deepEqual((await open(other, [message])).messages, []);
  assert.deepEqual((await open(other, [], { latest: [customer] })).messages, []);
  assert.equal((await gateway(null, { action: "open", messages: [message] })).status, 401);
  assert.equal((await send(other, "Forged", { customer })).status, 403);
  assert.equal((await send(customer, "Forged", { sender: "support" })).status, 403);
  assert.equal((await send(customer, "Forged", { viewer: other })).status, 403);
  await assert.rejects(as(other, "select * from private.support_chat_keys"), /permission denied/);

  await as(admin, "select public.support_conversation_lifecycle($1,'block')", [customer]);
  assert.deepEqual((await open(customer, [message])).messages, []);
  assert.equal((await open(admin, [message])).messages[0].body, "Mine");
  assert.notEqual((await send(customer, "Still here")).status, 200);
});

test("once sealing is on, pages cannot store readable text", async () => {
  await enable();
  for (const query of [
    "select public.send_store_support_message($1,'customer','Plain')",
    `select public.send_store_support_product($1,'customer','Plain','${product}')`,
    `select public.send_store_support_thread_message($1,'customer','Plain',$1,gen_random_uuid())`,
  ])
    await assert.rejects(as(customer, query, [customer]), /Sealed support chat required/);
  await send(customer, "Hi");
  await assert.rejects(
    as(admin, "select public.support_inbox_action($1,'note','Plain')", [customer]),
    /Sealed support chat required/,
  );
  await as(admin, "select public.support_inbox_action($1,'pin','true')", [customer]);
});

test("sealing refuses to start when a reader was restored from an older file", async () => {
  const [{ definition }] = (
    await db.query(
      "select pg_get_functiondef('private.support_inbox_v2_impl(integer,text,text)'::regprocedure) as definition",
    )
  ).rows;
  await db.exec(
    definition.replaceAll("private.support_message_text(", "extensions.pgp_sym_decrypt("),
  );
  const refused = await enable();
  assert.match(refused.message, /readers are outdated/);
  assert.equal((await gateway(admin, { action: "status" })).enabled, false);
  await db.exec(definition);
  assert.equal((await enable()).status, 200);
});

test("a repeated request returns the first message and never replaces it", async () => {
  await enable();
  const request = crypto.randomUUID();
  const first = await send(customer, "Original", { request });
  const second = await send(customer, "Changed", { request });
  assert.equal(second.id, first.id);
  assert.equal((await open(admin, [first.id])).messages[0].body, "Original");
  assert.equal((await rows("public.store_support_messages")).length, 1);
});

test("sealed values moved or changed inside the database do not open, and others still do", async () => {
  await enable();
  const a = await send(customer, "Refund approved?");
  const b = await send(customer, "Second");
  const c = await send(admin, "No refund");
  await db.query(
    `update public.store_support_messages set body_ciphertext = (select body_ciphertext from public.store_support_messages where id = $2) where id = $1`,
    [c.id, a.id],
  );
  const result = (await open(admin, [a.id, b.id, c.id])).messages;
  assert.equal(result.find((m) => m.id === c.id).failed, true);
  assert.equal(result.find((m) => m.id === a.id).body, "Refund approved?");
  assert.equal(result.find((m) => m.id === b.id).body, "Second");
});

test("the writer's own rules still apply", async () => {
  await enable();
  assert.match((await send(admin, "First", {})).message, /customer conversation not found/);
  assert.equal((await send(customer, "   ")).status, 400);
  assert.equal((await send(customer, "x".repeat(2001))).status, 400);
  const missing = await send(customer, "About", { product: id(8) });
  assert.equal(missing.code, "22023");
  assert.match(missing.message, /Product or variant unavailable/);
  for (let n = 0; n < 8; n++) assert.equal((await send(customer, `m${n}`)).status, 200);
  assert.match((await send(customer, "Too many")).message, /Too many messages/);
  assert.equal((await send(customer, "😀".repeat(10), { customer: other })).status, 403);
});

test("older messages are sealed in batches, unchanged, and a broken chat does not stop the rest", async () => {
  for (const text of ["قديمة ١", "Old 2"])
    await as(customer, "select public.send_store_support_message($1,'customer',$2)", [
      customer,
      text,
    ]);
  await as(
    customer,
    `select public.send_store_support_product($1,'customer','Old product','${product}')`,
    [customer],
  );
  await as(other, "select public.send_store_support_message($1,'customer','Other old')", [other]);
  const before = await thread(admin);
  await enableOnly();
  // A chat whose key was damaged gets a new one.
  await send(other, "New", { customer: other });
  await db.exec("update private.support_chat_keys set wrapped = decode(repeat('01',61),'hex')");
  assert.equal((await gateway(editor, { action: "upkeep" })).status, 403);
  const run = await gateway(admin, { action: "upkeep" });
  assert.deepEqual([run.saved, run.skipped], [4, []]);
  assert.equal((await gateway(admin, { action: "upkeep" })).saved, 0);
  assert.equal((await gateway(admin, { action: "status" })).waiting, 0);

  const page = await thread(admin);
  assert.ok(page.every((m) => m.body === null));
  const opened = (
    await open(
      admin,
      page.map((m) => m.id),
    )
  ).messages;
  for (const old of before) {
    const now = opened.find((m) => m.id === old.id);
    assert.equal(now.body, old.body);
    assert.deepEqual(now.context, old.product_context);
  }
  assert.deepEqual(
    page.map((m) => m.created_at),
    before.map((m) => m.created_at),
  );
});

test("a new master key takes over the chats, and the old one can then be removed", async () => {
  await enable();
  const { id: message } = await send(customer, "Before");
  const next = newMasterKey();
  const nextId = await masterKeyId(parseMasterKey(next));
  const both = { ...env, SUPPORT_CHAT_MASTER_KEY: next, SUPPORT_CHAT_MASTER_KEY_PREVIOUS: master };
  // Between changing the secret and confirming it, everything keeps working.
  assert.equal((await open(admin, [message], {}, both)).messages[0].body, "Before");
  assert.equal((await send(customer, "Between", {}, both)).status, 200);
  const status = await gateway(
    admin,
    { action: "enable", enabled: true, fingerprint: nextId },
    both,
  );
  assert.equal(status.status, 200);
  // Confirming the new key moves the chats at once.
  assert.equal((await gateway(admin, { action: "status" }, both)).old_keys, 0);
  const only = { ...env, SUPPORT_CHAT_MASTER_KEY: next };
  assert.equal((await open(admin, [message], {}, only)).messages[0].body, "Before");
  // Without the right key nothing opens and nothing is overwritten.
  const lost = { ...env, SUPPORT_CHAT_MASTER_KEY: newMasterKey() };
  assert.equal((await open(admin, [message], {}, lost)).messages[0].failed, true);
  assert.equal((await send(customer, "Lost", {}, lost)).code, "SEAL_NO_KEY");
});

test("a chat gets a new key after 30 days, not sooner, and older messages stay readable", async () => {
  await enable();
  const a = await send(customer, "Old key");
  await db.exec("update private.support_chat_keys set created_at = now() - interval '29 days'");
  await send(customer, "Same key");
  assert.equal((await rows("private.support_chat_keys")).length, 1);
  await db.exec("update private.support_chat_keys set created_at = now() - interval '31 days'");
  const b = await send(admin, "New key");
  assert.deepEqual((await rows("private.support_chat_keys")).map((k) => k.version).sort(), [1, 2]);
  assert.deepEqual((await open(customer, [a.id, b.id])).messages.map((m) => m.body).sort(), [
    "New key",
    "Old key",
  ]);
});

test("staff reads are recorded, customer reads are not, and only admins see the record", async () => {
  await enable();
  const { id: message } = await send(customer, "Hello");
  await open(customer, [message]);
  assert.equal((await rows("private.support_access_log")).length, 0);
  await open(editor, [message]);
  await open(editor, [message]);
  await open(editor, [], { latest: [customer] });
  await open(admin, [message], { purpose: "search" });
  const log = (await as(admin, "select public.support_access_log($1) as log", [customer]))[0].log;
  assert.deepEqual(log.map((entry) => [entry.who, entry.purpose, entry.messages]).sort(), [
    ["admin@example.test", "search", 1],
    ["editor@example.test", "open", 2],
    ["editor@example.test", "preview", 1],
  ]);
  await assert.rejects(as(editor, "select public.support_access_log($1)", [customer]), /admin/i);
  await assert.rejects(as(customer, "select public.support_access_log($1)", [customer]), /admin/i);
});

test("staff notes are sealed and customers cannot reach them", async () => {
  await enable();
  await send(customer, "Hi");
  assert.equal(
    (await gateway(admin, { action: "note", customer, note: "Difficult client" })).status,
    200,
  );
  const pref = (await rows("private.support_inbox_preferences"))[0];
  assert.equal(pref.note_ciphertext[0], 1);
  assert.equal((await gateway(editor, { action: "note", customer })).note, "Difficult client");
  assert.equal((await gateway(customer, { action: "note", customer })).status, 403);
  await gateway(admin, { action: "note", customer, note: " " });
  assert.equal((await gateway(admin, { action: "note", customer })).note, "");
});

test("the inbox finds customers by sealed content that the page matched", async () => {
  await enable();
  await send(customer, "battery");
  await send(other, "screen", { customer: other });
  const ids = await as(admin, "select * from public.support_sealed_search_ids()");
  assert.equal(ids.length, 2);
  await assert.rejects(as(customer, "select * from public.support_sealed_search_ids()"), /staff/);
  const find = (matched, filter = "all") =>
    as(admin, "select customer_id, body from public.support_inbox_v3(0,$1,'battery',$2)", [
      filter,
      matched,
    ]);
  assert.deepEqual(await find([customer]), [{ customer_id: customer, body: null }]);
  assert.deepEqual(await find([]), []);
  await as(admin, "select public.support_conversation_lifecycle($1,'block')", [customer]);
  assert.deepEqual(await find([customer], "blocked"), [{ customer_id: customer, body: null }]);
  await assert.rejects(
    as(customer, "select * from public.support_inbox_v3(0,'all','',null)"),
    /staff/,
  );
});

test("deleting a chat deletes its keys, and an account can still be removed", async () => {
  await enable();
  await send(customer, "Delete me");
  await as(admin, "select public.support_conversation_lifecycle($1,'block_delete')", [customer]);
  assert.equal((await rows("private.support_chat_keys")).length, 0);
  const gone = id(7);
  await db.query("insert into auth.users(id,email) values ($1,'gone@example.test')", [gone]);
  await send(gone, "x", { customer: gone, sender: "customer" });
  await gateway(admin, { action: "note", customer: gone, note: "n" });
  await db.query("delete from auth.users where id = $1", [gone]);
  assert.equal((await rows("private.support_chat_keys")).length, 0);
});

test("sealing can be turned off again and sealed messages stay readable", async () => {
  await enable();
  const { id: message } = await send(customer, "Sealed");
  assert.equal((await gateway(admin, { action: "enable", enabled: false })).status, 200);
  await as(customer, "select public.send_store_support_message($1,'customer','Plain again')", [
    customer,
  ]);
  assert.equal((await open(customer, [message])).messages[0].body, "Sealed");
});

test("the gateway refuses malformed requests and never explains internal failures", async () => {
  for (const input of [
    { action: "open", messages: [] },
    { action: "open", messages: ["x"] },
    { action: "open", messages: Array(201).fill(customer) },
    { action: "nothing" },
    [],
  ])
    assert.equal((await gateway(customer, input)).status, 400);
  const get = await handleSupportChatGateway(
    new Request("https://shop.test/api/support-chat"),
    env,
    { send: chat.postgrest, limit: async () => ({ allowed: true, retryAfter: 0 }) },
  );
  assert.equal(get.status, 405);
  const down = await handleSupportChatGateway(
    new Request("https://shop.test/api/support-chat", {
      method: "POST",
      headers: { authorization: token(customer) },
      body: JSON.stringify({ action: "open", messages: [customer] }),
    }),
    env,
    {
      limit: async () => ({ allowed: true, retryAfter: 0 }),
      send: async () => {
        throw new Error("connect ECONNREFUSED secret-host");
      },
    },
  );
  assert.equal(down.status, 503);
  assert.ok(!(await down.text()).includes("secret-host"));
});

test("the migration rolls back while nothing is sealed, and refuses afterwards", async () => {
  const down = await file("rollbacks/20261226150000_support_chat_sealed.down.sql");
  await enable();
  await send(customer, "Sealed");
  await assert.rejects(db.exec(down), /Sealed messages exist/);
  await db.exec("rollback");
  await db.exec("delete from public.store_support_messages");
  await gateway(admin, { action: "enable", enabled: false });
  for (const name of [CARE_MIGRATION, GATEWAY_MIGRATION])
    await db.exec(await file(`rollbacks/${name}.down.sql`));
  await db.exec(down);
  const left = await db.query(
    "select proname from pg_proc where proname like '%sealed%' or prosrc like '%support_message_text%' or prosrc like '%support_chat_keys%' or prosrc like '%chat_key_id%'",
  );
  assert.deepEqual(left.rows, []);
  await as(customer, "select public.send_store_support_message($1,'customer','Plain')", [customer]);
  assert.equal((await thread(admin))[0].body, "Plain");
  for (const name of ["20261226150000_support_chat_sealed", GATEWAY_MIGRATION, CARE_MIGRATION])
    await db.exec("begin;" + (await file(`migrations/${name}.sql`)) + "commit;");
  assert.equal((await thread(admin))[0].body, "Plain");
});
