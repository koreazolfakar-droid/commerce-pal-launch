import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { after, before, test } from "node:test";
import { PGlite } from "@electric-sql/pglite";
import { pgcrypto } from "@electric-sql/pglite/contrib/pgcrypto";

const migrations = new URL("../supabase/migrations/", import.meta.url);
const migration = (file) => readFile(new URL(file, migrations), "utf8");
const customer = "00000000-0000-4000-8000-000000000001";
const other = "00000000-0000-4000-8000-000000000002";
const staff = "00000000-0000-4000-8000-000000000003";
const request = "00000000-0000-4000-8000-000000000011";
const db = new PGlite({ extensions: { pgcrypto } });

async function as(user, query, params, mfa = false) {
  return db.transaction(async (tx) => {
    await tx.exec("set local role authenticated");
    await tx.query("select set_config('request.jwt.claims', $1, true)", [
      JSON.stringify({ sub: user, aal: mfa ? "aal2" : "aal1" }),
    ]);
    return (await tx.query(query, params)).rows;
  });
}

async function read(user, conversation = customer, direction = "latest", anchor = null, mfa = false) {
  const [{ thread }] = await as(user, "select public.read_store_support_thread($1,$2,$3) as thread", [conversation, direction, anchor], mfa);
  return thread;
}

async function send(user, body, { id = request, reply = null, conversation = customer, sender = "customer", mfa = false, actor = user } = {}) {
  const [{ message }] = await as(user, "select public.send_store_support_thread_message($1,$2,$3,$4,$5,$6) as message", [conversation, sender, body, actor, id, reply], mfa);
  return message;
}

before(async () => {
  // Supabase's managed auth and Vault interfaces, with synthetic local keys.
  // The message table, authorization boundary, cryptography and queries below
  // are the real migrations.
  await db.exec(`
    create role anon;
    create role authenticated;
    create role service_role bypassrls;
    create schema auth;
    create schema private;
    create schema extensions;
    create schema vault;
    create table auth.users(id uuid primary key);
    create function auth.jwt() returns jsonb language sql stable as
      $$ select nullif(current_setting('request.jwt.claims', true), '')::jsonb $$;
    create function auth.uid() returns uuid language sql stable as
      $$ select (auth.jwt()->>'sub')::uuid $$;
    create function private.is_dashboard_staff() returns boolean language sql stable as
      $$ select coalesce(auth.uid() = '${staff}' and auth.jwt()->>'aal' = 'aal2', false) $$;
    grant usage on schema auth, private to authenticated;
    create table vault.secrets(decrypted_secret text, name text primary key);
    create view vault.decrypted_secrets as select * from vault.secrets;
    create function vault.create_secret(secret text, secret_name text, description text, key_id uuid)
      returns uuid language sql as $$
        insert into vault.secrets values(secret,secret_name) returning gen_random_uuid()
      $$;
    insert into auth.users values ('${customer}'), ('${other}'), ('${staff}');
    create publication supabase_realtime;
  `);
  await db.exec((await migration("20261129140000_store_support_chat.sql"))
    .replace("create extension if not exists supabase_vault with schema vault;", ""));
  await db.exec(await migration("20261129160000_support_product_context.sql"));
  await db.exec(await migration("20261129190200_support_conversation_lifecycle.sql"));
  await as(customer, "select public.send_store_support_message($1,'customer','Original')", [customer]);
  await as(other, "select public.send_store_support_message($1,'customer','Private')", [other]);
  await db.exec(await migration("20261130090701_support_chat_v2_thread.sql"));
});

after(() => db.close());

test("the feature is opt-in and a legacy client retains its authorized history", async () => {
  assert.equal(await read(customer), null);
  await assert.rejects(send(customer, "Draft"), { code: "55000" });
  const [message] = await as(customer, "select * from public.read_store_support_messages_v2($1)", [customer]);
  assert.equal(message.body, "Original");
  await db.exec("update private.support_thread_settings set enabled = true");
});

test("replies use a same-thread foreign key; retries keep the original message", async () => {
  const original = (await read(customer)).messages[0];
  assert.equal(original.body, "Original");
  const first = await send(customer, "A reply", { reply: original.id });
  const retry = await send(customer, "A reply", { reply: original.id });
  assert.deepEqual(retry, first);
  const rows = (await read(customer)).messages;
  assert.equal(rows.length, 2);
  assert.equal(rows[1].id, first.id);
  assert.equal(rows[1].body, "A reply");
  assert.equal(rows[1].reply_to_message_id, original.id);
  assert.deepEqual(rows[1].reply_preview, { sender: "customer", body: "Original", product_title: null, product_title_ar: null });
  assert.equal(rows[1].client_request_id, request);
  assert.equal((await read(staff, customer, "latest", null, true)).messages[1].client_request_id, null);
});

test("conversation membership and current staff verification protect replies, sends and signals", async () => {
  const foreign = (await read(other, other)).messages[0].id;
  await assert.rejects(read(other), { code: "42501" });
  await assert.rejects(read(staff), { code: "42501" });
  await assert.rejects(send(other, "Text"), { code: "42501" });
  await assert.rejects(send(customer, "Text", { sender: "support" }), { code: "42501" });
  await assert.rejects(send(staff, "Text", { sender: "support", mfa: true, actor: customer }), { code: "42501" });
  await assert.rejects(send(customer, "Text", { id: "00000000-0000-4000-8000-000000000099", reply: foreign }), { code: "22023" });
  await assert.rejects(read(customer, customer, "around", foreign), { code: "22023" });
  assert.deepEqual(await as(other, "select customer_id from public.store_support_signals where customer_id=$1", [customer]), []);
  await assert.rejects(as(customer, "update public.store_support_signals set revision = 5"), { code: "42501" });
});

test("cursor windows locate originals beyond the newest page without gaps or duplicates", async () => {
  const original = (await read(customer)).messages[0];
  await db.query(`
    insert into public.store_support_messages(customer_id,sender,body_ciphertext,created_at)
    select $1, 'support', extensions.pgp_sym_encrypt('History ' || n,private.store_support_key()),
      now() + n * interval '1 sec' from generate_series(1, 65) n
  `, [customer]);
  const latest = await read(customer);
  assert.equal(latest.has_older, true);
  assert.equal(latest.has_newer, false);
  assert.equal(latest.messages.length, 50);
  const previous = await read(customer, customer, "older", latest.messages[0].id);
  assert.equal(previous.has_older, false);
  assert.equal(previous.has_newer, true);
  assert.equal(new Set([...previous.messages, ...latest.messages].map(m => m.id)).size, 67);
  const around = await read(customer, customer, "around", original.id);
  assert.equal(around.messages[0].id, original.id);
  assert.equal(around.messages[0].body, "Original");
  assert.equal(around.has_newer, true);
});

test("signals acknowledge only authorized opposite-party messages and advance monotonically", async () => {
  const latest = await read(customer);
  const messages = latest.messages;
  const newer = messages.at(-1);
  const older = messages.at(-2);
  await as(customer, "select public.update_support_signal($1,'customer',$2)", [customer, newer.id]);
  await as(customer, "select public.update_support_signal($1,'customer',$2)", [customer, older.id]);
  await assert.rejects(as(other, "select public.update_support_signal($1,'customer',$2)", [customer, newer.id]), { code: "42501" });
  const [signal] = await as(customer, "select revision,customer_read_id from public.store_support_signals where customer_id=$1", [customer]);
  assert.equal(Number(signal.revision), 66);
  assert.equal(signal.customer_read_id, newer.id);
  const { rows } = await db.query("select tablename from pg_publication_tables where pubname='supabase_realtime'");
  assert.deepEqual(rows, [{ tablename: "store_support_signals" }]);
});

test("rotated rows and pre-rotation ciphertext are readable through one thread", async () => {
  const rotation = await readFile(new URL("../docs/support-chat-key-rotation-candidate.sql", import.meta.url), "utf8");
  await db.exec(rotation);
  const created = await send(customer, "Versioned reply", {
    id: "00000000-0000-4000-8000-000000000015",
    reply: (await read(customer)).messages.at(-1).id,
  });
  const { rows } = await db.query("select key_version,body_ciphertext from public.store_support_messages where id=$1", [created.id]);
  assert.ok(Number(rows[0].key_version) > 1);
  assert.ok(!Buffer.from(rows[0].body_ciphertext).includes("Versioned reply"));
  const original = (await read(customer)).messages.at(-1);
  const around = await read(customer, customer, "around", created.id);
  assert.equal(around.messages.find(m => m.id === created.id).body, "Versioned reply");
  assert.equal(around.messages.find(m => m.id === created.id).reply_preview.body, original.body);
});

test("delivery and read confirmations apply only to the individual acknowledged messages", async () => {
  const [earlier, received] = (await read(customer)).messages.slice(-2);
  await as(customer, "select public.ack_support_messages($1,'customer',$2,false)", [customer, [received.id]]);
  let [earlierRow, receivedRow] = (await read(staff, customer, "latest", null, true)).messages.slice(-2);
  assert.equal(receivedRow.id, received.id);
  assert.ok(receivedRow.delivered_at);
  assert.equal(receivedRow.read_at, null);
  assert.equal(earlierRow.id, earlier.id);
  assert.equal(earlierRow.delivered_at, null);
  await as(customer, "select public.ack_support_messages($1,'customer',$2,true)", [customer, [received.id]]);
  [earlierRow, receivedRow] = (await read(staff, customer, "latest", null, true)).messages.slice(-2);
  assert.ok(receivedRow.read_at);
  assert.equal(earlierRow.read_at, null);
  await assert.rejects(as(other, "select public.ack_support_messages($1,'customer',$2,true)", [customer, [received.id]]), { code: "42501" });
  const foreign = (await read(other, other)).messages[0].id;
  await assert.rejects(as(customer, "select public.ack_support_messages($1,'customer',$2,true)", [customer, [earlier.id, foreign]]), { code: "22023" });
  assert.equal((await read(staff, customer, "latest", null, true)).messages.at(-2).read_at, null);
});
