// Replacing the master key next to the old one, and the record of attempts and changes that
// admins see: 20261227120000 on PGlite, with the real gateway in front.
import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";
import {
  CARE_MIGRATION,
  admin,
  createSupportChatDb,
  customer,
  editor,
  file,
  other,
} from "./helpers/support-chat-db.mjs";
import { masterKeyId, newMasterKey, parseMasterKey } from "../src/lib/supportSeal.ts";

const chat = await createSupportChatDb();
const { db, fingerprint, env, calls, as, gateway, send, open, rows, enable, enableOnly } = chat;
beforeEach(chat.reset);

const log = async (seen = null, user = admin) =>
  (await as(user, "select public.support_security_log($1) as log", [seen]))[0].log;
const status = (settings) => gateway(admin, { action: "status" }, settings);
const kinds = async () => (await log()).events.map((event) => event.kind);
const fresh = async () => {
  const key = newMasterKey();
  return { key, id: await masterKeyId(parseMasterKey(key)) };
};

// ------------------------------------------------------------------ replacing the master key

test("a new key waits next to the old one, and nothing changes until its copy is confirmed", async () => {
  await enable();
  const { id: message } = await send(customer, "Before");
  const next = await fresh();
  const both = { ...env, A_CHAT_KEY: next.key };
  const waiting = await status(both);
  assert.equal(waiting.worker_key, fingerprint);
  assert.deepEqual(waiting.slots, [
    { name: "SUPPORT_CHAT_MASTER_KEY", id: fingerprint, chats: 1 },
    { name: "A_CHAT_KEY", id: next.id, chats: 0 },
  ]);
  assert.equal((await send(customer, "Between", {}, both)).status, 200);
  assert.equal((await gateway(admin, { action: "upkeep" }, both)).saved, 0);
  assert.equal((await rows("private.support_chat_keys"))[0].master_id, fingerprint);

  const wrong = await fresh();
  assert.equal((await enable(both, { fingerprint: wrong.id })).code, "SEAL_BACKUP");
  assert.equal((await enable(both, { fingerprint: next.id })).status, 200);
  const done = await status(both);
  assert.deepEqual(
    [done.worker_key, done.master_id, done.previous_id, done.old_keys],
    [next.id, next.id, fingerprint, 0],
  );
  assert.deepEqual(
    done.slots.map((slot) => slot.chats),
    [0, 1],
  );
  // The old secret is deleted: old and new messages open, and sending works.
  const only = { ...both, SUPPORT_CHAT_MASTER_KEY: "" };
  assert.equal((await open(customer, [message], {}, only)).messages[0].body, "Before");
  assert.equal((await send(customer, "After", {}, only)).status, 200);
  assert.equal((await status(only)).worker_key, next.id);
  // The old key alone opens nothing any more.
  assert.equal((await open(admin, [message])).messages[0].failed, true);
});

test("deleting the wrong key stores nothing readable, and putting it back repairs everything", async () => {
  await enable();
  const next = await fresh();
  const both = { ...env, A_CHAT_KEY: next.key };
  const { id: message } = await send(customer, "Kept", {}, both);
  await enable(both, { fingerprint: next.id });
  assert.equal((await send(customer, "Lost")).code, "SEAL_NO_KEY");
  assert.ok(!JSON.stringify(calls).includes("Lost"));
  const state = await status(env);
  assert.deepEqual([state.worker_key, state.missing_keys], [fingerprint, 1]);
  assert.equal((await open(customer, [message], {}, both)).messages[0].body, "Kept");
});

test("many chats move with one confirmation, in several batches", async () => {
  await enable();
  await db.exec(`insert into auth.users(id,email)
    select ('10000000-0000-4000-8000-' || lpad(n::text,12,'0'))::uuid, n || '@many.test' from generate_series(1,60) n`);
  for (const { id } of (await db.query("select id from auth.users where email like '%@many.test'"))
    .rows)
    await send(id, `Hi ${id}`, { customer: id, sender: "customer" });
  const next = await fresh();
  const both = { ...env, B_CHAT_KEY: next.key };
  assert.equal((await enable(both, { fingerprint: next.id })).status, 200);
  assert.equal((await status(both)).old_keys, 0);
  assert.equal((await rows("private.support_chat_keys")).length, 60);
  await db.exec("delete from auth.users where email like '%@many.test'");
});

test("a failure while chats move does not undo the change, and the page finishes it", async () => {
  await enable();
  const { id: message } = await send(customer, "Before");
  const next = await fresh();
  const both = { ...env, A_CHAT_KEY: next.key };
  const changed = await enableOnly(both, { fingerprint: next.id });
  assert.equal(changed.status, 200);
  assert.equal((await open(customer, [message], {}, both)).messages[0].body, "Before");
  assert.equal((await gateway(admin, { action: "upkeep" }, both)).saved, 1);
  assert.equal((await status(both)).old_keys, 0);
});

// ------------------------------------------------------------------ the record and the alerts

test("reading other chats gives nothing, is recorded once a day with a count, and alerts at three", async () => {
  await enable();
  const { id: theirs } = await send(customer, "Private");
  for (let n = 1; n <= 2; n++) assert.deepEqual((await open(other, [theirs])).messages, []);
  assert.equal((await status()).alerts, 0);
  // The last message of another chat, asked for by its customer.
  await gateway(other, { action: "open", latest: [customer] });
  const { events, alerts } = await log();
  assert.equal(alerts, 1);
  assert.deepEqual(
    [events[0].kind, events[0].who, events[0].attempts, events[0].alert],
    ["other_chat", "other@example.test", 3, true],
  );
  assert.equal((await status()).alerts, 1);
});

test("the customer, staff and unknown messages never count as an attempt", async () => {
  await enable();
  const { id: message } = await send(customer, "Mine");
  await open(customer, [message]);
  await gateway(customer, { action: "open", latest: [customer] });
  await open(customer, [crypto.randomUUID()]);
  await open(editor, [message]);
  // An editor may not administer, but the page may ask.
  assert.equal((await gateway(editor, { action: "status" })).status, 403);
  assert.deepEqual(await kinds(), ["turned_on"]);
});

test("a refused action is recorded by name only, and being blocked is not an attack", async () => {
  await enable();
  await send(customer, "Hi");
  assert.equal((await send(other, "SECRET text", { customer })).status, 403);
  assert.equal((await gateway(other, { action: "enable", enabled: false })).status, 403);
  assert.equal((await status()).enabled, true);
  const [event] = (await log()).events;
  assert.deepEqual([event.kind, event.attempts, event.who], ["refused", 2, "other@example.test"]);
  assert.ok(!JSON.stringify(await rows("private.support_security_events")).includes("SECRET"));

  await as(admin, "select public.support_conversation_lifecycle($1,'block')", [customer]);
  assert.equal((await send(customer, "Blocked")).status, 403);
  assert.equal((await log()).events.filter((e) => e.who === "customer@example.test").length, 0);
});

test("turning off and changing the key always alert, also when done inside the database", async () => {
  await enable();
  assert.deepEqual([(await log()).alerts, await kinds()], [0, ["turned_on"]]);
  await gateway(admin, { action: "enable", enabled: false });
  let now = await log();
  assert.deepEqual([now.alerts, now.events[0].kind], [1, "turned_off"]);
  assert.equal(now.events[0].who, "admin@example.test");

  // Seen: the alert ends, the line stays.
  now = await log(now.events[0].at);
  assert.deepEqual([now.alerts, now.events[0].alert, now.events.length], [0, false, 2]);
  await enable();
  const next = await fresh();
  await db.query("update private.support_sealed_settings set master_id = $1", [next.id]);
  now = await log();
  assert.deepEqual(
    [now.alerts, now.events[0].kind, now.events[0].account],
    [1, "master_changed", false],
  );
});

test("marking as seen never hides something newer than what was shown", async () => {
  await enable();
  await gateway(admin, { action: "enable", enabled: false });
  const { events } = await log();
  await enable();
  await gateway(admin, { action: "enable", enabled: false });
  assert.equal((await log(events[0].at)).alerts, 1);
  // A time in the future does not hide what is still to come.
  await log("2999-01-01T00:00:00Z");
  await enable();
  await gateway(admin, { action: "enable", enabled: false });
  assert.equal((await log()).alerts, 1);
});

test("key renewals are listed, and only admins see any of this", async () => {
  await enable();
  await send(customer, "One");
  assert.deepEqual((await log()).renewals, []);
  await db.exec("update private.support_chat_keys set created_at = now() - interval '31 days'");
  await send(customer, "Two");
  const [renewal] = (await log()).renewals;
  assert.deepEqual([renewal.chat, renewal.version], ["customer@example.test", 2]);

  for (const user of [customer, editor])
    await assert.rejects(log(null, user), (error) => error.code === "42501");
  for (const query of [
    "select * from private.support_security_events",
    "delete from private.support_security_events",
    "select private.support_security_note('turned_on')",
    "select private.support_security_alerts()",
  ])
    for (const user of [customer, admin])
      await assert.rejects(as(user, query), (error) => error.code === "42501");
});

test("the Worker works with the database before this change, and that site with this database", async () => {
  await enable();
  const { id: message } = await send(customer, "Sealed");
  const next = await fresh();
  await db.exec(await file(`rollbacks/${CARE_MIGRATION}.down.sql`));
  assert.equal((await status()).enabled, true);
  assert.equal((await open(other, [message])).status, 200);
  assert.equal((await send(other, "x", { customer })).status, 403);
  assert.equal((await send(customer, "Still works")).status, 200);
  assert.equal((await gateway(admin, { action: "upkeep" })).saved, 0);
  await db.exec("begin;" + (await file(`migrations/${CARE_MIGRATION}.sql`)) + "commit;");
  assert.deepEqual(await kinds(), ["turned_on"]);
  assert.equal((await open(customer, [message])).messages[0].body, "Sealed");
  assert.equal(
    (await enable({ ...env, A_CHAT_KEY: next.key }, { fingerprint: next.id })).status,
    200,
  );
});
