// The real support chat migrations on PGlite, and the chat gateway in front of them. Tests act
// as a page would (`gateway`), or go around it with the same signed-in account (`as`, `direct`).
import { readFile } from "node:fs/promises";
import { PGlite } from "@electric-sql/pglite";
import { pgcrypto } from "@electric-sql/pglite/contrib/pgcrypto";
import { handleSupportChatGateway } from "../../src/security/support-chat-gateway.server.ts";
import { masterKeyId, newMasterKey, parseMasterKey } from "../../src/lib/supportSeal.ts";

export const file = (path) => readFile(new URL("../../supabase/" + path, import.meta.url), "utf8");
export const id = (n) => `00000000-0000-4000-8000-00000000000${n}`;
export const [customer, other, admin, editor] = [id(1), id(2), id(3), id(4)];
export const [variant, order, product] = [id(5), id(6), id(9)];
export const GATEWAY_MIGRATION = "20261226190000_support_chat_gateway_proof";
export const CARE_MIGRATION = "20261227120000_support_chat_key_care";
export const SERVICE_KEY = "sb_secret_only-the-worker-has-this";

export const token = (user) =>
  `Bearer h.${Buffer.from(JSON.stringify({ sub: user, role: "authenticated", exp: Math.floor(Date.now() / 1000) + 600 })).toString("base64url")}.s`;

export async function createSupportChatDb() {
  const db = new PGlite({ extensions: { pgcrypto } });
  const master = newMasterKey();
  const fingerprint = await masterKeyId(parseMasterKey(master));
  const env = {
    SUPABASE_URL: "https://db.test",
    SUPABASE_PUBLISHABLE_KEY: "public",
    SUPABASE_SERVICE_ROLE_KEY: SERVICE_KEY,
    SUPPORT_CHAT_MASTER_KEY: master,
  };
  const calls = [];
  const limits = [];

  async function role(name, claims, query, params = []) {
    return db.transaction(async (tx) => {
      await tx.exec(`set local role ${name}`);
      await tx.query("select set_config('request.jwt.claims', $1, true)", [JSON.stringify(claims)]);
      return (await tx.query(query, params)).rows;
    });
  }
  const as = (user, query, params) => role("authenticated", { sub: user }, query, params);

  // PostgREST, reduced to what the gateway uses.
  async function postgrest(url, init) {
    const name = new URL(url).pathname.split("/").pop();
    const args = JSON.parse(init.body);
    const headers = new Headers(init.headers);
    calls.push({ name, args, service: headers.get("apikey") === SERVICE_KEY });
    const names = Object.keys(args);
    const query = `select to_jsonb(public.${name}(${names.map((key, i) => `${key} => $${i + 1}`)})) as result`;
    try {
      const rows =
        headers.get("apikey") === SERVICE_KEY
          ? await role("service_role", { role: "service_role" }, query, Object.values(args))
          : await as(
              JSON.parse(Buffer.from(headers.get("authorization").split(".")[1], "base64url")).sub,
              query,
              Object.values(args),
            );
      return Response.json(rows[0]?.result ?? null);
    } catch (error) {
      const status =
        { 42501: 403, 28000: 403, PT429: 429 }[error.code] ??
        (/does not exist/.test(error.message) ? 404 : 400);
      return Response.json({ code: error.code, message: error.message }, { status });
    }
  }

  /** One request to the site's Worker. `options.send` replaces its connection to the database. */
  async function gateway(user, input, settings = env, options = {}) {
    const response = await handleSupportChatGateway(
      new Request("https://shop.test/api/support-chat", {
        method: "POST",
        headers: { ...(user ? { authorization: token(user) } : {}), ...options.headers },
        body: JSON.stringify(input),
      }),
      settings,
      {
        send: options.send ?? postgrest,
        limit:
          options.limit ??
          (async (scope, limit) => {
            limits.push({ scope, limit });
            return { allowed: true, retryAfter: 0 };
          }),
      },
    );
    return { status: response.status, ...(await response.json()) };
  }
  const send = (user, body, more = {}, settings, options) =>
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
      options,
    );
  const open = (user, messages, more = {}, settings) =>
    gateway(user, { action: "open", messages, ...more }, settings);
  const thread = async (user, target = customer) =>
    (await as(user, "select public.read_store_support_thread($1) as page", [target]))[0].page
      .messages;
  const rows = async (table) => (await db.query(`select * from ${table}`)).rows;
  const enable = (settings = env, more = {}, options) =>
    gateway(admin, { action: "enable", enabled: true, fingerprint, ...more }, settings, options);
  /** Turning on, or changing the key, while moving older content fails. */
  const enableOnly = (settings, more) =>
    enable(settings, more, {
      send: async (url, init) =>
        JSON.parse(init.body).p_action === "upkeep"
          ? Response.json({ message: "down" }, { status: 500 })
          : postgrest(url, init),
    });

  await db.exec(`
    create role anon; create role authenticated; create role service_role bypassrls;
    create schema auth; create schema private; create schema extensions; create schema vault;
    create table auth.users(id uuid primary key, email text, phone text, phone_confirmed_at timestamptz,
      raw_user_meta_data jsonb default '{}', created_at timestamptz default now());
    create table auth.identities(user_id uuid, provider text, identity_data jsonb, created_at timestamptz default now());
    create table public.store_customer_profiles(user_id uuid primary key, full_name text, phone text);
    create table public.store_orders(id uuid primary key, customer_user_id uuid, public_order_number text, status text default 'new',
      payment_status text default 'unpaid', currency text default 'USD', subtotal numeric default 0, shipping_total numeric default 0,
      discount_total numeric default 0, total numeric default 0, version integer default 1, created_at timestamptz default now());
    create table public.store_order_items(id uuid default gen_random_uuid(), order_id uuid, product_id uuid, variant_id uuid, title text,
      variant_title text, sku text, unit_price numeric, quantity integer, line_total numeric, options jsonb);
    create table public.store_order_audit_log(order_id uuid, action text, from_state jsonb, to_state jsonb, actor_user_id uuid, actor_kind text, request_key text);
    create table public.store_inventory_movements(reference_type text, reference_id text, movement_type text, quantity_delta integer);
    create table public.cms_brands(id uuid, name text, is_visible boolean);
    create table public.store_categories(id uuid, name text, is_active boolean);
    create table public.store_products(id uuid primary key, handle text, title text, title_ar text, base_price numeric,
      compare_at_price numeric, currency text, track_inventory boolean, allow_backorder boolean, stock_quantity integer,
      brand_id uuid, category_id uuid, status text, published_at timestamptz);
    create table public.store_product_variants(id uuid primary key, product_id uuid, title text, sku text, image_url text, price numeric,
      compare_at_price numeric, options jsonb, track_inventory boolean, allow_backorder boolean, stock_quantity integer,
      is_active boolean, sort_order integer);
    create table public.store_product_images(id uuid, product_id uuid, url text, is_primary boolean, sort_order integer);
    insert into public.store_products values ('${product}','phone','Secret phone','هاتف',499,null,'USD',false,false,0,null,null,'active',null);
    insert into public.store_product_variants values ('${variant}','${product}','Black','B1',null,499,null,'{}',false,false,0,true,1);
    create function auth.jwt() returns jsonb language sql stable as
      $$ select nullif(current_setting('request.jwt.claims', true), '')::jsonb $$;
    create function auth.uid() returns uuid language sql stable as $$ select (auth.jwt()->>'sub')::uuid $$;
    create table public.user_roles(user_id uuid, role text);
    insert into public.user_roles values ('${admin}','admin'),('${editor}','editor');
    create function private.is_dashboard_staff() returns boolean language sql stable as
      $$ select coalesce(auth.uid() in ('${admin}','${editor}'), false) $$;
    create function private.is_dashboard_admin() returns boolean language sql stable as
      $$ select coalesce(auth.uid() = '${admin}', false) $$;
    grant usage on schema auth, private to authenticated;
    create table vault.secrets(id uuid primary key default gen_random_uuid(), decrypted_secret text, name text unique);
    create view vault.decrypted_secrets as select * from vault.secrets;
    create function vault.create_secret(secret text, secret_name text, description text, key_id uuid)
      returns uuid language sql as $$
        insert into vault.secrets(decrypted_secret,name) values(secret,secret_name) returning id $$;
    create function vault.update_secret(secret_id uuid, new_secret text)
      returns void language sql as $$ update vault.secrets set decrypted_secret = new_secret where id = secret_id $$;
    insert into auth.users(id,email) values ('${customer}','customer@example.test'),('${other}','other@example.test'),
      ('${admin}','admin@example.test'),('${editor}','editor@example.test');
    create publication supabase_realtime;
  `);
  // Only the shared limiter from this file: its other statements belong to other features.
  const limiter = await file(
    "migrations/20260914035830_remove_legacy_cms_admin_token_and_add_ai_rate_limit.sql",
  );
  await db.exec(
    limiter.slice(limiter.indexOf("create table if not exists public.edge_rate_limits")),
  );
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
    "20261129210000_support_order_additions",
    "20261129220000_support_inbox_workspace",
    "20261130090701_support_chat_v2_thread",
    "20261130160000_support_order_message_links",
    "20261213190000_support_customer_unread",
    "20261226120000_support_block_deletes_chat",
  ])
    await db.exec(await file(`migrations/${name}.sql`));
  await db.exec("update private.support_thread_settings set enabled = true");
  for (const name of ["20261226150000_support_chat_sealed", GATEWAY_MIGRATION, CARE_MIGRATION])
    await db.exec("begin;" + (await file(`migrations/${name}.sql`)) + "commit;");

  async function reset() {
    calls.length = 0;
    limits.length = 0;
    await db.exec(`
      delete from private.support_order_additions; delete from public.store_orders; delete from public.store_order_items;
      delete from public.store_support_messages; delete from private.support_conversation_state;
      delete from private.support_conversation_closures; delete from private.support_inbox_preferences;
      delete from private.support_chat_keys; delete from private.support_access_log;
      delete from public.store_support_signals; delete from public.edge_rate_limits;
      delete from private.support_gateway_used; delete from vault.secrets where name = 'space_call_support_gateway';
      update private.support_sealed_settings set enabled = false, master_id = null;
      update private.support_sealed_settings set previous_id = null;
      delete from private.support_security_events; delete from private.support_security_seen;
      insert into public.store_orders(id,customer_user_id,public_order_number,subtotal,total) values ('${order}','${customer}','12345-67890',100,100);
    `);
  }
  return {
    db,
    master,
    fingerprint,
    env,
    calls,
    limits,
    as,
    role,
    postgrest,
    gateway,
    send,
    open,
    thread,
    rows,
    enable,
    enableOnly,
    reset,
  };
}
