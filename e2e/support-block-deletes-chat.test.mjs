// Blocking a support chat, with or without deleting it. Runs the real migrations on PGlite.
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { after, before, beforeEach, test } from "node:test";
import { PGlite } from "@electric-sql/pglite";
import { pgcrypto } from "@electric-sql/pglite/contrib/pgcrypto";

const file = (path) => readFile(new URL("../supabase/" + path, import.meta.url), "utf8");
const customer = "00000000-0000-4000-8000-000000000001";
const other = "00000000-0000-4000-8000-000000000002";
const admin = "00000000-0000-4000-8000-000000000003";
const editor = "00000000-0000-4000-8000-000000000004";
const silent = "00000000-0000-4000-8000-000000000005";
const db = new PGlite({ extensions: { pgcrypto } });

async function as(user, query, params = []) {
  return db.transaction(async (tx) => {
    await tx.exec("set local role authenticated");
    await tx.query("select set_config('request.jwt.claims', $1, true)", [
      JSON.stringify({ sub: user }),
    ]);
    return (await tx.query(query, params)).rows;
  });
}
const lifecycle = async (user, action, target = customer) =>
  (
    await as(user, "select public.support_conversation_lifecycle($1,$2) as state", [target, action])
  )[0].state;
const say = (user, body, sender = "customer", target = customer) =>
  as(user, "select public.send_store_support_message($1,$2,$3)", [target, sender, body]);
const inbox = (filter = "all", search = "", user = admin) =>
  as(user, "select * from public.support_inbox_v2(0,$1,$2)", [filter, search]);
const history = (user, target = customer) =>
  as(user, "select body from public.read_store_support_messages_v2($1)", [target]);
const count = async (table, column = "customer_id", id = customer) =>
  Number((await db.query(`select count(*) n from ${table} where ${column} = $1`, [id])).rows[0].n);

before(async () => {
  await db.exec(`
    create role anon; create role authenticated; create role service_role bypassrls;
    create schema auth; create schema private; create schema extensions; create schema vault;
    create table auth.users(id uuid primary key, email text, phone text, phone_confirmed_at timestamptz,
      raw_user_meta_data jsonb default '{}', created_at timestamptz default now());
    create table auth.identities(user_id uuid, provider text, identity_data jsonb, created_at timestamptz default now());
    create table public.store_customer_profiles(user_id uuid primary key, full_name text, phone text);
    create table public.store_orders(id uuid primary key, customer_user_id uuid, public_order_number text);
    create function auth.jwt() returns jsonb language sql stable as
      $$ select nullif(current_setting('request.jwt.claims', true), '')::jsonb $$;
    create function auth.uid() returns uuid language sql stable as $$ select (auth.jwt()->>'sub')::uuid $$;
    create function private.is_dashboard_staff() returns boolean language sql stable as
      $$ select coalesce(auth.uid() in ('${admin}','${editor}'), false) $$;
    create function private.is_dashboard_admin() returns boolean language sql stable as
      $$ select coalesce(auth.uid() = '${admin}', false) $$;
    grant usage on schema auth, private to authenticated;
    create table vault.secrets(decrypted_secret text, name text primary key);
    create view vault.decrypted_secrets as select * from vault.secrets;
    create function vault.create_secret(secret text, secret_name text, description text, key_id uuid)
      returns uuid language sql as $$
        insert into vault.secrets values(secret,secret_name) returning gen_random_uuid() $$;
    insert into auth.users(id,email) values ('${customer}','customer@example.test'),('${other}','other@example.test'),
      ('${admin}','admin@example.test'),('${editor}','editor@example.test'),('${silent}','silent@example.test');
    insert into public.store_customer_profiles values ('${customer}','Blocked Buyer','70123456');
    insert into public.store_orders values (gen_random_uuid(),'${customer}','12345-67890');
    create publication supabase_realtime;
  `);
  await db.exec(
    (await file("migrations/20261129140000_store_support_chat.sql")).replace(
      "create extension if not exists supabase_vault with schema vault;",
      "",
    ),
  );
  for (const name of [
    "20261129150000_support_customer_profiles",
    "20261129160000_support_product_context",
    "20261129190200_support_conversation_lifecycle",
    "20261129220000_support_inbox_workspace",
    "20261130090701_support_chat_v2_thread",
    "20261213190000_support_customer_unread",
  ])
    await db.exec(await file(`migrations/${name}.sql`));
  await db.exec("update private.support_thread_settings set enabled = true");
  // Support media is installed in production only; its access check is replaced there.
  await db.exec(
    (await file("migrations/20261130182631_support_media_schema_disabled.sql")).match(
      /create function private\.support_media_allowed[\s\S]*?; \$\$;/,
    )[0],
  );
  await db.exec(await file("migrations/20261226120000_support_block_deletes_chat.sql"));
});
after(() => db.close());

beforeEach(async () => {
  await db.exec(`
    drop table if exists private.store_support_media;
    delete from public.store_support_messages;
    delete from private.support_conversation_state;
    delete from private.support_conversation_closures;
    delete from private.support_inbox_preferences;
    delete from public.store_support_signals;
  `);
  await say(customer, "Customer secret");
  await say(admin, "Support answer", "support");
  await say(other, "Other customer", "customer", other);
});

test("blocking deletes the chat for the customer and for staff, and nobody else's", async () => {
  await lifecycle(customer, "close");
  const { closure_id } = await lifecycle(customer, "read");
  await as(customer, "select public.support_conversation_lifecycle($1,'rate',$2,5)", [
    customer,
    closure_id,
  ]);
  await as(admin, "select public.support_inbox_action($1,'note','Private note')", [customer]);
  await as(admin, "select public.support_inbox_action($1,'note','Kept note')", [other]);

  const state = await lifecycle(admin, "block_delete");
  assert.deepEqual(state, {
    blocked: true,
    closure_id: null,
    closed_at: null,
    closed_by: null,
    rating: null,
  });
  assert.deepEqual(await history(customer), []);
  assert.deepEqual(await history(admin), []);
  assert.equal(await count("public.store_support_messages"), 0);
  assert.equal(await count("private.support_conversation_closures"), 0);
  assert.equal(await count("private.support_inbox_preferences"), 0);
  assert.equal((await history(other, other))[0].body, "Other customer");
  assert.equal(await count("private.support_inbox_preferences", "customer_id", other), 1);
  const { rows } = await db.query(
    "select blocked_by, blocked_at from private.support_conversation_state",
  );
  assert.equal(rows[0].blocked_by, admin);
  assert.ok(rows[0].blocked_at);
});

test("read receipts and published and pending attachments are deleted too", async () => {
  await db.exec(`create table private.store_support_media(id uuid primary key default gen_random_uuid(),
    customer_id uuid, message_id uuid references public.store_support_messages(id) on delete cascade)`);
  await db.query(
    `insert into private.store_support_media(customer_id,message_id)
     select customer_id,id from public.store_support_messages union all select $1::uuid,null union all select $2::uuid,null`,
    [customer, other],
  );
  await db.exec(`insert into private.support_message_receipts(message_id,delivered_at)
    select id, now() from public.store_support_messages`);
  await lifecycle(admin, "block_delete");
  assert.equal(await count("private.store_support_media"), 0);
  assert.equal(await count("private.store_support_media", "customer_id", other), 2);
  assert.equal((await db.query("select * from private.support_message_receipts")).rows.length, 1);
});

test("an open chat is told to refresh, and its typing and read markers are cleared", async () => {
  const signal = async () =>
    (await db.query("select * from public.store_support_signals where customer_id=$1", [customer]))
      .rows[0];
  const reply = await db.query(
    "select id from public.store_support_messages where customer_id=$1 and sender='support'",
    [customer],
  );
  await as(customer, "select public.update_support_signal($1,'customer',$2,true)", [
    customer,
    reply.rows[0].id,
  ]);
  const earlier = await signal();
  assert.ok(earlier.customer_read_id && earlier.customer_typing_until);
  await lifecycle(admin, "block_delete");
  const later = await signal();
  assert.ok(Number(later.revision) > Number(earlier.revision));
  assert.equal(later.customer_read_id, null);
  assert.equal(later.customer_read_at, null);
  assert.equal(later.customer_typing_until, null);
});

test("only an admin can block and delete; customers cannot block at all", async () => {
  for (const user of [customer, other, editor])
    await assert.rejects(lifecycle(user, "block_delete"), { code: "42501" });
  for (const user of [customer, other])
    await assert.rejects(lifecycle(user, "block"), { code: "42501" });
  assert.equal((await history(customer)).length, 2);
  assert.equal(await count("private.support_conversation_state"), 0);
});

test("a blocked customer cannot write, reopen or unblock", async () => {
  await lifecycle(admin, "block_delete");
  await assert.rejects(say(customer, "Hello?"), /Support conversation blocked/);
  await assert.rejects(lifecycle(customer, "unblock"), { code: "42501" });
  await assert.rejects(lifecycle(customer, "close"), /Support conversation blocked/);
  assert.equal((await lifecycle(customer, "read")).blocked, true);
});

test("the blocked customer is listed under Blocked only, by name, and can be searched", async () => {
  await lifecycle(admin, "block_delete");
  assert.deepEqual(
    (await inbox()).map((row) => row.customer_id),
    [other],
  );
  const [row, ...rest] = await inbox("blocked");
  assert.equal(rest.length, 0);
  assert.equal(row.customer_id, customer);
  assert.equal(row.body, "");
  assert.equal(row.blocked, true);
  assert.equal(Number(row.unread_count), 0);
  for (const term of ["buyer", "70123", "customer@", "12345-6"])
    assert.equal((await inbox("blocked", term)).length, 1, term);
  assert.equal((await inbox("blocked", "nobody")).length, 0);
  await assert.rejects(inbox("blocked", "", customer), { code: "42501" });
  await assert.rejects(inbox("nonsense"), { code: "22023" });
  const profiles = await as(admin, "select * from public.support_customer_profiles($1)", [
    [customer, silent],
  ]);
  assert.deepEqual(
    profiles.map((profile) => profile.full_name),
    ["Blocked Buyer"],
  );
});

test("unblocking restores nothing and the next message starts a new chat", async () => {
  await lifecycle(admin, "block_delete");
  assert.equal((await lifecycle(editor, "unblock")).blocked, false);
  assert.deepEqual(await inbox("blocked"), []);
  assert.deepEqual(await history(customer), []);
  await say(customer, "Fresh start");
  assert.deepEqual(
    (await history(admin)).map((row) => row.body),
    ["Fresh start"],
  );
});

test("blocking twice is harmless and a customer who never wrote cannot be blocked", async () => {
  await lifecycle(admin, "block_delete");
  const first = (await db.query("select blocked_at from private.support_conversation_state"))
    .rows[0];
  assert.equal((await lifecycle(admin, "block_delete")).blocked, true);
  assert.deepEqual(
    (await db.query("select blocked_at from private.support_conversation_state")).rows[0],
    first,
  );
  for (const action of ["block", "block_delete", "unblock"])
    await assert.rejects(lifecycle(admin, action, silent), /Customer conversation not found/);
  assert.equal(await count("private.support_conversation_state", "customer_id", silent), 0);
});

const thread = async (user, target = customer, direction = "latest", anchor = null) =>
  (
    await as(user, "select public.read_store_support_thread($1,$2,$3) as page", [
      target,
      direction,
      anchor,
    ])
  )[0].page;
const mediaAllowed = async (user, sender) => {
  const { rows } = await db.query(
    `select private.support_media_allowed($1,$2) as allowed
     from (select set_config('request.jwt.claims', $3, false)) claims`,
    [customer, sender, JSON.stringify({ sub: user })],
  );
  return rows[0].allowed;
};

test("blocking without deleting keeps every message for staff and hides them from the customer", async () => {
  const [first] = (await thread(customer)).messages;
  assert.equal(await mediaAllowed(customer, "customer"), true);
  assert.equal((await as(customer, "select public.support_customer_unread() n"))[0].n, 1);
  await as(admin, "select public.support_inbox_action($1,'note','Private note')", [customer]);

  assert.equal((await lifecycle(editor, "block")).blocked, true);
  assert.equal((await history(admin)).length, 2);
  assert.equal((await thread(admin)).messages.length, 2);
  assert.equal(await count("private.support_inbox_preferences"), 1);

  assert.deepEqual(await history(customer), []);
  assert.deepEqual(
    await as(customer, "select body from public.read_store_support_messages($1)", [customer]),
    [],
  );
  for (const page of [await thread(customer), await thread(customer, customer, "around", first.id)])
    assert.deepEqual(page, {
      messages: [],
      media_available: false,
      has_older: false,
      has_newer: false,
    });
  assert.equal((await as(customer, "select public.support_customer_unread() n"))[0].n, 0);
  assert.equal(await mediaAllowed(customer, "customer"), false);
  assert.equal(await mediaAllowed(admin, "support"), true);
  await assert.rejects(say(customer, "Hello?"), /Support conversation blocked/);
  // Nobody gains access to somebody else's chat, and other customers are not affected.
  await assert.rejects(history(other), { code: "42501" });
  await assert.rejects(thread(other), { code: "42501" });
  assert.equal((await history(other, other)).length, 1);
});

test("a chat blocked without deleting stays in the inbox and comes back after unblocking", async () => {
  await lifecycle(admin, "block");
  const everywhere = (await inbox()).find((row) => row.customer_id === customer);
  assert.equal(everywhere.blocked, true);
  const [row, ...rest] = await inbox("blocked");
  assert.equal(rest.length, 0);
  assert.equal(row.body, "Support answer");
  assert.equal(row.sender, "support");
  assert.equal(Number(row.unread_count), 1);
  assert.equal((await inbox("blocked", "secret")).length, 1, "found by an earlier message");
  await lifecycle(admin, "unblock");
  assert.deepEqual((await history(customer)).map((item) => item.body).sort(), [
    "Customer secret",
    "Support answer",
  ]);
});

test("a chat that is already blocked can still be deleted", async () => {
  await lifecycle(admin, "block");
  assert.equal((await lifecycle(admin, "block_delete")).blocked, true);
  assert.deepEqual(await history(admin), []);
  assert.equal((await inbox("blocked"))[0].body, "");
});

test("the rollback restores blocking without deletion", async () => {
  await db.exec(await file("rollbacks/20261226120000_support_block_deletes_chat.down.sql"));
  await assert.rejects(lifecycle(admin, "block_delete"), { code: "22023" });
  await lifecycle(admin, "block");
  assert.equal((await history(customer)).length, 2);
  assert.equal(await mediaAllowed(customer, "customer"), true);
  assert.equal((await inbox("blocked"))[0].body, "Support answer");
  await db.exec(await file("migrations/20261226120000_support_block_deletes_chat.sql"));
});
