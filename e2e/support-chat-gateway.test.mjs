// The chat gateway against the real migrations on PGlite: the database must never hold readable
// text or an openable key, and every access rule must survive the detour through the Worker.
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { after, before, beforeEach, test } from "node:test";
import { PGlite } from "@electric-sql/pglite";
import { pgcrypto } from "@electric-sql/pglite/contrib/pgcrypto";
import { handleSupportChatGateway } from "../src/security/support-chat-gateway.server.ts";
import { masterKeyId, newMasterKey, parseMasterKey } from "../src/lib/supportSeal.ts";

const file = (path) => readFile(new URL("../supabase/" + path, import.meta.url), "utf8");
const id = (n) => `00000000-0000-4000-8000-00000000000${n}`;
const [customer, other, admin, editor] = [id(1), id(2), id(3), id(4)];
const product = id(9);
const db = new PGlite({ extensions: { pgcrypto } });
const master = newMasterKey();
const fingerprint = await masterKeyId(parseMasterKey(master));
let env;

const token = (user) =>
  `Bearer h.${Buffer.from(JSON.stringify({ sub: user })).toString("base64url")}.s`;

async function as(user, query, params = []) {
  return db.transaction(async (tx) => {
    await tx.exec("set local role authenticated");
    await tx.query("select set_config('request.jwt.claims', $1, true)", [
      JSON.stringify({ sub: user }),
    ]);
    return (await tx.query(query, params)).rows;
  });
}

// PostgREST, reduced to what the gateway uses.
const calls = [];
async function postgrest(url, init) {
  const name = new URL(url).pathname.split("/").pop();
  const args = JSON.parse(init.body);
  calls.push({ name, args });
  const user = JSON.parse(Buffer.from(init.headers.authorization.split(".")[1], "base64url")).sub;
  const names = Object.keys(args);
  const values = names.map((key) =>
    args[key] !== null && typeof args[key] === "object" && !/_ids$|_for$|_skip$/.test(key)
      ? JSON.stringify(args[key])
      : args[key],
  );
  try {
    const rows = await as(
      user,
      `select to_jsonb(public.${name}(${names.map((key, i) => `${key} => $${i + 1}`)})) as result`,
      values,
    );
    return Response.json(rows[0]?.result ?? null);
  } catch (error) {
    return Response.json(
      { code: error.code, message: error.message },
      { status: error.code === "42501" ? 403 : 400 },
    );
  }
}

async function gateway(user, input, settings = env, headers = {}) {
  const response = await handleSupportChatGateway(
    new Request("https://shop.test/api/support-chat", {
      method: "POST",
      headers: { ...(user ? { authorization: token(user) } : {}), ...headers },
      body: JSON.stringify(input),
    }),
    settings,
    postgrest,
  );
  return { status: response.status, ...(await response.json()) };
}
const send = (user, body, more = {}, settings) =>
  gateway(
    user,
    {
      action: "send",
      customer,
      sender: user === customer || user === other ? "customer" : "support",
      viewer: user,
      request: crypto.randomUUID(),
      body,
      ...more,
    },
    settings,
  );
const open = (user, messages, more = {}, settings) =>
  gateway(user, { action: "open", messages, ...more }, settings);
const thread = async (user, target = customer) =>
  (await as(user, "select public.read_store_support_thread($1) as page", [target]))[0].page
    .messages;
const rows = async (table) => (await db.query(`select * from ${table}`)).rows;
const enable = () => gateway(admin, { action: "enable", enabled: true, fingerprint });

before(async () => {
  await db.exec(`
    create role anon; create role authenticated; create role service_role bypassrls;
    create schema auth; create schema private; create schema extensions; create schema vault;
    create table auth.users(id uuid primary key, email text, phone text, phone_confirmed_at timestamptz,
      raw_user_meta_data jsonb default '{}', created_at timestamptz default now());
    create table auth.identities(user_id uuid, provider text, identity_data jsonb, created_at timestamptz default now());
    create table public.store_customer_profiles(user_id uuid primary key, full_name text, phone text);
    create table public.store_orders(id uuid primary key, customer_user_id uuid, public_order_number text);
    create table public.cms_brands(id uuid, name text, is_visible boolean);
    create table public.store_categories(id uuid, name text, is_active boolean);
    create table public.store_products(id uuid primary key, handle text, title text, title_ar text, base_price numeric,
      compare_at_price numeric, currency text, track_inventory boolean, allow_backorder boolean, stock_quantity integer,
      brand_id uuid, category_id uuid, status text, published_at timestamptz);
    create table public.store_product_variants(id uuid, product_id uuid, title text, image_url text, price numeric,
      compare_at_price numeric, options jsonb, track_inventory boolean, allow_backorder boolean, stock_quantity integer,
      is_active boolean, sort_order integer);
    create table public.store_product_images(id uuid, product_id uuid, url text, is_primary boolean, sort_order integer);
    insert into public.store_products values ('${product}','phone','Secret phone','هاتف',499,null,'USD',false,false,0,null,null,'active',null);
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
      ('${admin}','admin@example.test'),('${editor}','editor@example.test');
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
    "20261226120000_support_block_deletes_chat",
  ])
    await db.exec(await file(`migrations/${name}.sql`));
  await db.exec("update private.support_thread_settings set enabled = true");
  await db.exec(
    "begin;" + (await file("migrations/20261226150000_support_chat_sealed.sql")) + "commit;",
  );
});
after(() => db.close());

beforeEach(async () => {
  calls.length = 0;
  env = {
    SUPABASE_URL: "https://db.test",
    SUPABASE_PUBLISHABLE_KEY: "public",
    SUPPORT_CHAT_MASTER_KEY: master,
  };
  await db.exec(`
    delete from public.store_support_messages; delete from private.support_conversation_state;
    delete from private.support_conversation_closures; delete from private.support_inbox_preferences;
    delete from private.support_chat_keys; delete from private.support_access_log;
    delete from public.store_support_signals;
    update private.support_sealed_settings set enabled = false, master_id = null;
  `);
});

test("nothing changes until an admin turns sealing on with a matching backup", async () => {
  await as(customer, "select public.send_store_support_message($1,'customer','Plain')", [customer]);
  assert.equal((await thread(admin))[0].body, "Plain");
  assert.equal((await send(customer, "x")).code, "SEAL_OFF");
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
  assert.equal(status.waiting, 1);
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
  await assert.rejects(
    as(other, "select public.support_sealed_key($1,'customer')", [customer]),
    /denied/,
  );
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
  await enable();
  // A customer can only spoil their own chat key.
  await as(other, "select public.support_sealed_key_add($1,'customer',gen_random_uuid(),$2,$3)", [
    other,
    Buffer.alloc(61, 1).toString("base64"),
    fingerprint,
  ]);
  assert.equal((await gateway(editor, { action: "upkeep" })).status, 403);
  const run = await gateway(admin, { action: "upkeep" });
  assert.equal(run.saved, 3);
  assert.deepEqual(run.skipped, [other]);
  assert.equal((await gateway(admin, { action: "upkeep", skip: run.skipped })).saved, 0);
  assert.equal((await gateway(admin, { action: "status" })).waiting, 1);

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
  assert.equal((await gateway(admin, { action: "status" }, both)).old_keys, 1);
  assert.equal((await gateway(admin, { action: "upkeep" }, both)).saved, 1);
  assert.equal((await gateway(admin, { action: "status" }, both)).old_keys, 0);
  const only = { ...env, SUPPORT_CHAT_MASTER_KEY: next };
  assert.equal((await open(admin, [message], {}, only)).messages[0].body, "Before");
  // Without the right key nothing opens and nothing is overwritten.
  const lost = { ...env, SUPPORT_CHAT_MASTER_KEY: newMasterKey() };
  assert.equal((await open(admin, [message], {}, lost)).messages[0].failed, true);
  assert.equal((await send(customer, "Lost", {}, lost)).code, "SEAL_NO_KEY");
});

test("a chat gets a new key after 90 days and older messages stay readable", async () => {
  await enable();
  const a = await send(customer, "Old key");
  await db.exec("update private.support_chat_keys set created_at = now() - interval '91 days'");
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
    postgrest,
  );
  assert.equal(get.status, 405);
  const down = await handleSupportChatGateway(
    new Request("https://shop.test/api/support-chat", {
      method: "POST",
      headers: { authorization: token(customer) },
      body: JSON.stringify({ action: "open", messages: [customer] }),
    }),
    env,
    async () => {
      throw new Error("connect ECONNREFUSED secret-host");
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
  await db.exec(down);
  const left = await db.query(
    "select proname from pg_proc where proname like '%sealed%' or prosrc like '%support_message_text%' or prosrc like '%support_chat_keys%' or prosrc like '%chat_key_id%'",
  );
  assert.deepEqual(left.rows, []);
  await as(customer, "select public.send_store_support_message($1,'customer','Plain')", [customer]);
  assert.equal((await thread(admin))[0].body, "Plain");
  await db.exec(
    "begin;" + (await file("migrations/20261226150000_support_chat_sealed.sql")) + "commit;",
  );
  assert.equal((await thread(admin))[0].body, "Plain");
});
