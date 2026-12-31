import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { createHmac, randomUUID } from "node:crypto";
import { closeSync, mkdirSync, openSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { setTimeout as pause } from "node:timers/promises";
import { createClient } from "@supabase/supabase-js";
import { chromium } from "@playwright/test";
import postgres from "postgres";

const root = fileURLToPath(new URL("../", import.meta.url));
const stackDir =
  process.env.SPACE_CALL_TEST_STACK_DIR || join(tmpdir(), "space-call-commerce-test");
const status = JSON.parse(readFileSync(join(stackDir, "status.json"), "utf8"));
const api = new URL(status.API_URL);
assert.ok(
  api.protocol === "http:" && ["localhost", "127.0.0.1", "[::1]"].includes(api.hostname),
  "Acceptance writes are allowed only to a local Supabase instance",
);
assert.ok(status.SERVICE_ROLE_KEY && status.ANON_KEY, "Local Supabase keys are required");
const prefix = `acceptance-${randomUUID().slice(0, 8)}`;
const options = { auth: { persistSession: false, autoRefreshToken: false } };
const admin = createClient(api.href, status.SERVICE_ROLE_KEY, options);
const staff = createClient(api.href, status.ANON_KEY, options);
const customer = createClient(api.href, status.ANON_KEY, options);
const editor = createClient(api.href, status.ANON_KEY, options);
const anonymous = createClient(api.href, status.ANON_KEY, options);
const children = [],
  checks = [],
  pageErrors = [];
let browser;
const checked = (name) => {
  checks.push(name);
  console.log(`PASS ${name}`);
};
function data(result, label) {
  if (result.error) throw new Error(`${label}: ${result.error.message}`);
  return result.data;
}
async function rpc(client, name, args = {}) {
  return data(await client.rpc(name, args), name);
}
async function row(table, id) {
  return data(await admin.from(table).select("*").eq("id", id).single(), table);
}
async function eventually(read, predicate, label) {
  for (let attempt = 0; attempt < 80; attempt++) {
    const value = await read();
    if (predicate(value)) return value;
    await pause(250);
  }
  throw new Error(`Timed out: ${label}`);
}
function totp(secret) {
  const bits = [...secret.toUpperCase().replace(/=+$/, "")]
    .map((c) => "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567".indexOf(c).toString(2).padStart(5, "0"))
    .join("");
  const key = Buffer.from(bits.match(/.{8}/g).map((b) => parseInt(b, 2)));
  const count = Buffer.alloc(8);
  count.writeBigUInt64BE(BigInt(Math.floor(Date.now() / 30_000)));
  const hash = createHmac("sha1", key).update(count).digest();
  return String((hash.readUInt32BE(hash.at(-1) & 15) & 0x7fffffff) % 1_000_000).padStart(6, "0");
}
async function user(client, name) {
  const email = `${prefix}-${name}@example.test`,
    password = `${randomUUID()}Aa1!`;
  const created = data(
    await admin.auth.admin.createUser({ email, password, email_confirm: true }),
    "create local test user",
  );
  data(await client.auth.signInWithPassword({ email, password }), "password sign-in");
  return created.user;
}
async function verifiedStaff(client, name, role) {
  const operator = await user(client, name);
  data(
    await admin.from("user_roles").upsert(
      {
        user_id: operator.id,
        role,
        mfa_required: true,
        mfa_enrolled_at: new Date().toISOString(),
      },
      { onConflict: "user_id,role" },
    ),
    "assign local staff role",
  );
  // The role alone must never bypass MFA.
  assert.equal(await rpc(client, "dashboard_staff_access_ready"), false);
  assert.equal(await rpc(client, "is_staff", { _user_id: operator.id }), false);
  assert.equal(await rpc(client, "has_role", { _user_id: operator.id, _role: role }), false);
  for (const inventoryRpc of ["dashboard_inventory_page", "dashboard_inventory_summary"]) {
    const { error } = await client.rpc(inventoryRpc);
    assert.match(error?.message ?? "", /dashboard authentication is required/);
  }
  const factor = data(
    await client.auth.mfa.enroll({ factorType: "totp", friendlyName: "Acceptance authenticator" }),
    "enroll TOTP",
  );
  const challenge = data(
    await client.auth.mfa.challenge({ factorId: factor.id }),
    "challenge TOTP",
  );
  data(
    await client.auth.mfa.verify({
      factorId: factor.id,
      challengeId: challenge.id,
      code: totp(factor.totp.secret),
    }),
    "verify TOTP",
  );
  return data(await client.auth.getSession(), "verified session").session;
}
function start(command, args, env, name) {
  const fd = openSync(join(stackDir, `${name}.log`), "w", 0o600);
  const child = spawn(command, args, {
    cwd: root,
    env: { ...process.env, ...env },
    detached: true,
    stdio: ["ignore", fd, fd],
  });
  closeSync(fd);
  children.push(child);
  return child;
}
async function ready(url, child) {
  for (let attempt = 0; attempt < 180; attempt++) {
    if (child.exitCode !== null)
      throw new Error(`Test service stopped: ${url}; inspect temporary service log`);
    try {
      if ((await fetch(url, { method: "OPTIONS" })).status < 500) return;
    } catch {
      /* service starting */
    }
    await pause(500);
  }
  throw new Error(`Service did not start: ${url}`);
}
const base = {
  p_product_id: null,
  p_title: `${prefix} Phone`,
  p_description: "Local acceptance fixture",
  p_brand_id: null,
  p_category_id: null,
  p_status: "active",
  p_price: 100,
  p_compare_at_price: null,
  p_sku: prefix,
  p_barcode: "",
  p_stock: 20,
  p_expected_stock: null,
  p_image_url: "",
  p_seo_title: "",
  p_seo_description: "",
  p_specifications: {},
  p_collection_ids: [],
};

try {
  mkdirSync(stackDir, { recursive: true });
  const buyer = await user(customer, "customer");
  const session = await verifiedStaff(staff, "staff", "admin");
  assert.equal(
    JSON.parse(Buffer.from(session.access_token.split(".")[1], "base64url")).aal,
    "aal2",
  );
  assert.equal(await rpc(staff, "dashboard_staff_access_ready"), true);
  assert.equal(await rpc(staff, "is_staff", { _user_id: session.user.id }), true);
  assert.equal(await rpc(staff, "has_role", { _user_id: session.user.id, _role: "admin" }), true);
  await rpc(staff, "dashboard_inventory_page");
  await rpc(staff, "dashboard_inventory_summary");
  checked("real password + TOTP staff authentication and database authorization");

  // Run real PostgREST requests against the isolated stack, never production.
  const secondCustomer = createClient(api.href, status.ANON_KEY, options);
  const otherBuyer = await user(secondCustomer, "support-other");
  const unverified = createClient(api.href, status.ANON_KEY, options);
  const unverifiedOperator = await user(unverified, "support-unverified-staff");
  data(await admin.from("user_roles").upsert({
    user_id: unverifiedOperator.id, role: "editor", mfa_required: true,
    mfa_enrolled_at: new Date().toISOString(),
  }, { onConflict: "user_id,role" }), "unverified support staff role");
  const chatBody = prefix + " support question";
  const message = (customerId, sender, body) => ({ p_customer_id: customerId, p_sender: sender, p_body: body });
  const sendChat = (actor, customerId, sender, body) => actor.rpc("send_store_support_message", message(customerId, sender, body));
  const readChat = (actor, customerId) => actor.rpc("read_store_support_messages", { p_customer_id: customerId });
  data(await sendChat(customer, buyer.id, "customer", chatBody), "customer support message");
  data(await customer.from("store_customer_profiles").upsert({ user_id: buyer.id, full_name: "Acceptance Support Customer", phone: "+96170123456" }, { onConflict: "user_id" }), "saved customer profile");
  const customerDetails = await rpc(staff, "support_customer_profiles", { p_customer_ids: [buyer.id, otherBuyer.id] });
  assert.equal(customerDetails.length, 1, "Only customers with support conversations are returned");
  assert.equal(customerDetails[0].full_name, "Acceptance Support Customer");
  assert.equal(customerDetails[0].phone, "+96170123456");
  assert.equal(customerDetails[0].phone_verified, false);
  for (const actor of [customer, anonymous, unverified]) {
    assert.ok((await actor.rpc("support_customer_profiles", { p_customer_ids: [buyer.id] })).error, "Staff MFA required for profile lookup");
  }
  const ownMessages = data(await readChat(customer, buyer.id), "read own messages");
  assert.equal(ownMessages.length, 1);
  assert.equal(ownMessages[0].body, chatBody);
  assert.ok((await readChat(secondCustomer, buyer.id)).error);
  assert.ok((await readChat(unverified, buyer.id)).error);
  assert.ok((await readChat(anonymous, buyer.id)).error);
  const stored = data(await admin.from("store_support_messages").select("id,body_ciphertext,key_version").eq("customer_id", buyer.id).single(), "raw encrypted message");
  assert.equal(stored.key_version, 1);
  assert.ok(typeof stored.body_ciphertext === "string" && stored.body_ciphertext.startsWith("\\x"));
  assert.ok(!Buffer.from(stored.body_ciphertext.slice(2), "hex").includes(Buffer.from(chatBody)));
  assert.ok((await admin.from("store_support_messages").select("body")).error, "No plaintext body column may exist");
  for (const attempt of [
    sendChat(anonymous, buyer.id, "customer", "Anonymous"),
    sendChat(secondCustomer, buyer.id, "customer", "Other customer"),
    sendChat(customer, buyer.id, "support", "Impersonation"),
    sendChat(unverified, buyer.id, "support", "Unverified staff"),
    customer.from("store_support_messages").insert({customer_id: buyer.id, sender: "customer", body_ciphertext: stored.body_ciphertext, created_at: "2000-01-01T00:00:00Z"}),
    sendChat(customer, buyer.id, "customer", "x".repeat(2001)),
    customer.from("store_support_messages").update({body_ciphertext:stored.body_ciphertext}).eq("id", ownMessages[0].id),
    customer.from("store_support_messages").delete().eq("id", ownMessages[0].id),
    customer.from("store_support_messages").select("body_ciphertext"),
    customer.rpc("list_store_support_inbox"),
    unverified.rpc("list_store_support_inbox"),
  ]) {
    assert.ok((await attempt).error, "Unauthorized or malformed support request must fail");
  }
  const inbox = await rpc(staff, "list_store_support_inbox");
  assert.ok(inbox.some((item) => item.customer_id === buyer.id && item.body === chatBody));
  data(await sendChat(staff, buyer.id, "support", "Verified support reply"), "verified staff reply");
  assert.equal(data(await readChat(customer, buyer.id), "customer receives reply").length, 2);
  for (let i = 0; i < 8; i++) {
    data(await sendChat(secondCustomer, otherBuyer.id, "customer", "Same text for encryption test"), "allowed rate-limited message");
  }
  const repeated = data(await admin.from("store_support_messages").select("body_ciphertext").eq("customer_id", otherBuyer.id), "randomized ciphertext");
  assert.equal(new Set(repeated.map((item) => item.body_ciphertext)).size, 8);
  assert.match((await sendChat(secondCustomer, otherBuyer.id, "customer", "Ninth message")).error?.message ?? "", /Too many messages/);
  checked("real encrypted support messaging: ciphertext at rest, randomized encryption, customer isolation, verified staff replies, no spoofing and rate limits");


  const product = await rpc(staff, "save_store_product_editor", base);
  const productId = product.id || product.product_id;
  assert.ok(productId, "Product editor returns its id");
  const variants = data(
    await admin.from("store_product_variants").select("*").eq("product_id", productId),
    "primary variant",
  );
  const variantId = variants[0].id;
  // Product messages exercise the actual isolated database and both authorization paths.
  const productMessage = { ...message(buyer.id, "customer", prefix + " product inquiry"), p_product_id: productId, p_variant_id: variantId };
  const sendProduct = (actor, params = productMessage) => actor.rpc("send_store_support_product", params);
  const readProduct = (actor, id = buyer.id) => actor.rpc("read_store_support_messages_v2", { p_customer_id: id });
  data(await sendProduct(customer), "send product inquiry");
  const productThread = data(await readProduct(customer), "read typed product inquiry");
  const inquiry = productThread.find(item => item.body === productMessage.p_body);
  assert.equal(inquiry.product_context.product_id, productId);
  assert.equal(inquiry.product_context.variant_id, variantId);
  assert.equal(Number(inquiry.product_context.price), Number(variants[0].price));
  assert.equal(inquiry.product_context.title, base.p_title);
  assert.equal(productThread.find(item => item.body === chatBody).product_context, null, "old text stays readable");
  const staffProductThread = data(await readProduct(staff), "staff product context");
  assert.deepEqual(staffProductThread.find(item => item.id === inquiry.id).product_context, inquiry.product_context);
  const encryptedContext = data(await admin.from("store_support_messages").select("context_ciphertext").eq("id", inquiry.id).single(), "encrypted product snapshot");
  assert.ok(encryptedContext.context_ciphertext.startsWith("\\x"));
  assert.ok(!Buffer.from(encryptedContext.context_ciphertext.slice(2), "hex").includes(Buffer.from(productId)));
  for (const actor of [secondCustomer, anonymous, unverified]) {
    assert.ok((await readProduct(actor)).error, "other user cannot read encrypted context");
    assert.ok((await sendProduct(actor)).error, "other user cannot create a product inquiry in this thread");
  }
  assert.ok((await sendProduct(customer, { ...productMessage, p_sender: "support" })).error);
  assert.ok((await sendProduct(customer, { ...productMessage, p_variant_id: "00000000-0000-0000-0000-000000000000" })).error);
  assert.ok((await sendProduct(customer, { ...productMessage, p_product_id: "00000000-0000-0000-0000-000000000000" })).error);
  assert.ok((await customer.from("store_support_messages").select("context_ciphertext")).error);
  assert.match((await sendProduct(secondCustomer, { ...productMessage, p_customer_id: otherBuyer.id })).error?.message ?? "", /Too many messages/);
  data(await sendProduct(staff, { ...productMessage, p_sender: "support", p_body: prefix + " staff product card" }), "verified staff product card");
  await secondCustomer.auth.signOut();
  await unverified.auth.signOut();
  checked("product context: real encryption, authoritative variant and price, customer/staff isolation, shared rate limits, legacy messages");

  const stock = async () => {
    const variant = await row("store_product_variants", variantId),
      summary = await row("store_products", productId);
    assert.equal(
      summary.stock_quantity,
      variant.stock_quantity,
      "Catalog stock summary follows variant stock",
    );
    return variant.stock_quantity;
  };
  const handle = (await row("store_products", productId)).handle;
  await rpc(staff, "save_store_product_editor", {
    ...base,
    p_product_id: productId,
    p_title: `${prefix} Renamed`,
    p_stock: 20,
    p_expected_stock: 20,
  });
  assert.equal((await row("store_products", productId)).handle, handle);
  checked("atomic product save preserves public handle and stock summaries");
  const draft = await rpc(staff, "save_store_product_editor", {
    ...base,
    p_title: `${prefix} Draft`,
    p_sku: `${prefix}-draft`,
    p_status: "draft",
    p_stock: 0,
    p_image_url: "https://example.test/acceptance.webp",
  });
  assert.equal(
    data(
      await staff.from("store_product_images").select("id").eq("product_id", draft.id),
      "draft media",
    ).length,
    1,
  );
  assert.equal(
    data(
      await customer.from("store_products").select("id").eq("id", draft.id),
      "customer draft isolation",
    ).length,
    0,
  );
  assert.equal(
    data(
      await anonymous.from("store_products").select("id").eq("id", draft.id),
      "anonymous draft isolation",
    ).length,
    0,
  );
  for (const reader of [customer, anonymous]) {
    assert.equal(
      data(
        await reader.from("store_product_images").select("id").eq("product_id", draft.id),
        "draft image isolation",
      ).length,
      0,
    );
  }
  checked(
    "verified staff can create draft media while customers and anonymous readers cannot see drafts",
  );

  const advancedEditor = {
    p_editor: {
      ...base,
      p_title: `${prefix} Serialized phone`,
      p_sku: `${prefix}-serial`,
      p_status: "draft",
      p_price: 0,
      p_stock: 0,
    },
    p_details: { tags: ["acceptance"] },
    p_catalog_details: {
      condition: "brand_new",
      warranty: { type: "store", duration: 6, unit: "months", start: "sale", provider: "Store", terms: "" },
    },
    p_expected_cost: 64,
    p_slug: `${prefix}-advanced-phone`,
    p_serial_tracking: true,
  };
  const advanced = await rpc(staff, "save_store_advanced_product", advancedEditor);
  assert.equal(Number((await row("store_products", advanced.id)).base_price), 0);
  assert.equal((await row("store_products", advanced.id)).serial_tracking, true);
  assert.equal(
    data(await staff.from("store_product_expected_costs").select("expected_cost").eq("product_id", advanced.id).single(), "staff cost").expected_cost,
    64,
  );
  assert.deepEqual(data(await customer.from("store_product_expected_costs").select("expected_cost").eq("product_id", advanced.id), "private cost"), []);
  assert.ok((await anonymous.from("store_product_expected_costs").select("expected_cost").eq("product_id", advanced.id)).error);
  assert.match((await customer.rpc("save_store_advanced_product", advancedEditor)).error?.message ?? "", /staff required/);
  const publishAdvanced = {
    ...advancedEditor,
    p_editor: { ...advancedEditor.p_editor, p_product_id: advanced.id, p_price: 85, p_status: "active" },
  };
  assert.match((await staff.rpc("save_store_advanced_product", publishAdvanced)).error?.message ?? "", /publication requires/);
  data(await admin.from("store_product_images").insert({
    product_id: advanced.id,
    url: "https://example.test/advanced-acceptance.webp",
    is_primary: true,
  }), "attach local fixture media");
  await rpc(staff, "save_store_advanced_product", publishAdvanced);
  const used = {
    p_title: "Refurbished 128 GB", p_price: 78, p_stock: 0, p_sort_order: 10, p_is_active: true,
    p_track_inventory: true, p_allow_backorder: false,
    p_options: { storage: "128 GB", condition: "refurbished" },
    details: { condition: "refurbished", grade: "A", batteryHealth: 95 },
    expectedCost: 55,
  };
  assert.equal((await rpc(staff, "save_store_advanced_variants", { p_product_id: advanced.id, p_batch: [used] }))[0].price, 78);
  assert.match((await staff.rpc("save_store_advanced_variants", {
    p_product_id: advanced.id, p_batch: [used],
  })).error?.message ?? "", /duplicate variant option combination/);
  assert.deepEqual(
    data(await anonymous.from("store_products").select("catalog_details").eq("id", advanced.id).single(), "public merchandising").catalog_details.condition,
    "brand_new",
  );
  for (const account of [customer, anonymous]) {
    assert.ok((await account.rpc("get_dashboard_order_serial_assignments", { p_order_id: randomUUID() })).error);
  }
  const chargerCsv = {
    row: 2, title: `${prefix} USB charger`, slug: `${prefix}-csv-charger`,
    description: "", sku: `${prefix}-csv`, barcode: "", price: 25, compareAt: 35,
    condition: "brand_new", options: {}, customSpecs: [{ name: "Power", value: "30 W" }],
  };
  assert.deepEqual(await rpc(staff, "check_store_product_csv_conflicts", { p_rows: [chargerCsv] }), []);
  assert.equal(await rpc(staff, "import_store_product_drafts", { p_rows: [chargerCsv] }), 1);
  assert.equal((await rpc(staff, "check_store_product_csv_conflicts", { p_rows: [chargerCsv] })).length, 2);
  assert.deepEqual(data(await anonymous.from("store_products").select("id").eq("handle", chargerCsv.slug), "import draft privacy"), []);
  checked("advanced editor, private costs, mixed conditions, serial assignment authorization and CSV run on isolated Supabase");

  const edge = start(
    "npx",
    [
      "--yes",
      "deno@2.9.6",
      "run",
      // Resolve the Edge Function's pinned imports independently of Bun's frontend SDK.
      "--node-modules-dir=none",
      "--no-lock",
      "--allow-env",
      "--allow-net",
      "--allow-read",
      "supabase/functions/create-order/index.ts",
    ],
    {
      SUPABASE_URL: api.href.replace(/\/$/, ""),
      SUPABASE_SERVICE_ROLE_KEY: status.SERVICE_ROLE_KEY,
      ALLOW_NON_PRODUCTION_ORIGINS: "true",
      DENO_DIR: join(stackDir, "deno-cache"),
      ...(process.env.CODEX_PROXY_CERT ? { DENO_CERT: process.env.CODEX_PROXY_CERT } : {}),
    },
    "create-order",
  );
  await ready("http://127.0.0.1:8000", edge);
  const customerSession = data(await customer.auth.getSession(), "customer session").session;
  const payload = {
    idempotency_key: randomUUID(),
    customer: {
      name: `${prefix} Customer`,
      phone: `+96171${String(parseInt(randomUUID().slice(0, 6), 16) % 1_000_000).padStart(6, "0")}`,
      address: "Local test address",
      city: "Beirut",
      email: buyer.email,
    },
    items: [{ product_id: productId, variant_id: variantId, quantity: 2 }],
    payment_method: "cash",
    expected_subtotal: 200,
    expected_delivery_fee: 2,
  };
  async function order(body, token = customerSession.access_token) {
    // Isolated loopback-only Auth/REST fixture; no remote credentials or production traffic.
    // nosemgrep: typescript.react.security.react-insecure-request.react-insecure-request
    const response = await fetch("http://127.0.0.1:8000", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        origin: "http://localhost:5173",
        ...(token ? { authorization: `Bearer ${token}` } : {}),
      },
      body: JSON.stringify(body),
    });
    return { status: response.status, body: await response.json() };
  }
  assert.equal((await order(payload, "")).status, 401);
  for (const changes of [{ expected_subtotal: 199 }, { expected_delivery_fee: 1 }]) {
    const declined = await admin.rpc("create_store_order_for_customer_internal", {
      payload: { ...payload, ...changes },
      p_customer_user_id: buyer.id,
    });
    assert.equal(declined.error?.message, "pricing_changed");
  }
  // Keep the historical guest separate from the buyer's CRM record.
  const historicalPayload = {
    ...payload,
    customer: { ...payload.customer, phone: payload.customer.phone.replace("+96171", "+96170") },
    idempotency_key: randomUUID(),
  };
  const historical = await rpc(admin, "create_store_order_internal", { payload: historicalPayload });
  const ownership = await admin.rpc("create_store_order_for_customer_internal", {
    payload: historicalPayload,
    p_customer_user_id: buyer.id,
  });
  assert.equal(ownership.error?.message, "order_account_conflict");
  const historicalRow = await row("store_orders", historical.order_id);
  assert.equal(historicalRow.customer_user_id, null);
  assert.match(historicalRow.public_order_number, /^\d{5}-\d{5}$/);

  const created = await order(payload);
  assert.equal(created.status, 201, JSON.stringify(created.body));
  const orderId = created.body.order.order_id;
  assert.match(created.body.order.public_order_number, /^\d{5}-\d{5}$/);
  assert.equal((await row("store_orders", orderId)).customer_user_id, buyer.id);
  const shareStatus = { p_customer_id: buyer.id, p_order_number: created.body.order.public_order_number, p_ar: false };
  for (const actor of [customer, anonymous]) {
    assert.ok((await actor.rpc("send_store_support_order_status", shareStatus)).error, "Only staff can share order status");
  }
  assert.ok((await staff.rpc("send_store_support_order_status", { ...shareStatus, p_order_number: historicalRow.public_order_number })).error, "Historical guest order cannot be shared with buyer");
  data(await staff.rpc("send_store_support_order_status", shareStatus), "share owned order status");
  assert.ok(data(await readProduct(customer), "read shared order status").some(item => item.body === "Order status " + shareStatus.p_order_number + ": New"));
  checked("account-bound order status sharing rejects non-staff and guest orders");
  assert.equal(await stock(), 20, "New orders reserve stock only when staff confirms");
  const otherOwner = await admin.rpc("create_store_order_for_customer_internal", {
    payload,
    p_customer_user_id: session.user.id,
  });
  assert.equal(otherOwner.error?.message, "order_account_conflict");
  const retry = await order(payload);
  assert.equal(retry.status, 201);
  assert.equal(retry.body.order.order_id, orderId);
  assert.equal(await stock(), 20);
  const conflict = await order({ ...payload, notes: "Changed retry" });
  assert.equal(conflict.status, 409);
  assert.equal(await stock(), 20);
  checked(
    "real create-order handler authenticates, links customer and rejects conflicting retries without premature stock changes",
  );

  const denied = await customer.rpc("update_store_order_status", {
    p_order_id: orderId,
    p_status: "confirmed",
    p_expected_version: 1,
  });
  assert.ok(denied.error);
  assert.equal((await row("store_orders", orderId)).status, "new");
  const anonOrders = await anonymous.from("store_orders").select("id");
  assert.ok(anonOrders.error || anonOrders.data.length === 0);
  checked(
    "customer and anonymous sessions cannot perform staff order actions or read order tables",
  );

  const frontend = start(
    process.execPath,
    ["e2e/helpers/commerce-dev-server.mjs"],
    {
      SPACE_CALL_TEST_STACK_DIR: stackDir,
      VITE_SUPABASE_URL: "http://localhost:5173/__test-supabase",
      SPACE_CALL_LOCAL_API_URL: api.href.replace(/\/$/, ""),
      VITE_SUPABASE_PUBLISHABLE_KEY: status.ANON_KEY,
      // Support chats go through the site's own server, which has these in production.
      SUPABASE_URL: api.href.replace(/\/$/, ""),
      SUPABASE_SERVICE_ROLE_KEY: status.SERVICE_ROLE_KEY,
    },
    "frontend",
  );
  await ready("http://localhost:5173/dashboard", frontend);
  browser = await chromium.launch({ headless: true, args: ["--use-fake-device-for-media-stream", "--use-fake-ui-for-media-stream"] });
  const context = await browser.newContext({ viewport: { width: 1440, height: 1000 } });
  await context.addInitScript(
    ({ session, key }) => {
      sessionStorage.setItem(key, JSON.stringify(session));
    },
    { session, key: "sb-localhost-auth-token" },
  );
  const page = await context.newPage();
  page.on("pageerror", (e) => pageErrors.push(e.message));
  page.on("response", async (response) => {
    if (response.status() >= 400 && response.url().includes("/__test-supabase/rest/"))
      console.error(
        "API rejection",
        response.request().postDataJSON(),
        response.url().split("/rest/v1/")[1]?.split("?")[0],
        (await response.text()).slice(0, 350),
      );
  });
  page.on("dialog", (dialog) => dialog.accept());
  const buyerSession = data(await customer.auth.getSession(), "customer browser session").session;
  const chatContext = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
  await chatContext.addInitScript(({ session: customerSession, key }) => {
    sessionStorage.setItem(key, JSON.stringify(customerSession));
    localStorage.setItem("space-cell-language", "en");
  }, { session: buyerSession, key: "sb-localhost-auth-token" });
  const chatPage = await chatContext.newPage();
  chatPage.on("pageerror", (e) => pageErrors.push(e.message));
  await chatPage.goto("http://localhost:5173/contact");
  const launcher = chatPage.locator('[data-testid="contact-support-chat"]');
  await launcher.click({ timeout: 60000 });
  await chatPage.locator("#store-support-chat").waitFor({ timeout: 15000 });
  const chatBounds = await chatPage.locator("#store-support-chat").boundingBox();
  assert.ok(chatBounds && chatBounds.width >= 389 && chatBounds.height >= 800, "Mobile support opens full-screen");
  await chatPage.getByTestId("support-date-divider").first().waitFor({ timeout: 15000 });
  assert.equal(await chatPage.locator("#store-support-chat").getByRole("button", { name: /^(Sign in|تسجيل الدخول)$/ }).count(), 0, "Isolated customer session must be restored before opening support");
  await chatPage.getByTestId("support-message-input").fill(prefix + " mobile chat", { timeout: 30000 });
  await chatPage.getByTestId("support-message-send").click();
  await chatPage.getByText(prefix + " mobile chat", { exact: true }).waitFor({ timeout: 20000 });
  await page.goto("http://localhost:5173/dashboard");
  await page.getByRole("navigation", { name: "Workspace navigation" }).getByRole("button", { name: "Messages", exact: true }).click({ timeout: 60000 });
  await page.waitForURL("**/dashboard/messages");
  await page.getByRole("button", { name: new RegExp(buyer.id.slice(0, 8)) }).click({ timeout: 60000 });
  await page.getByTestId("support-customer-profile").waitFor({ state: "hidden" });

  // Exercise the real Chromium Clipboard API and permission model against the
  // isolated local acceptance stack. No clipboard data leaves this browser.
  const clipboardOrigin = await page.evaluate(() => window.location.origin);
  const clipboardCdp = await context.newCDPSession(page);
  const setClipboardPermission = (name, setting) =>
    clipboardCdp.send("Browser.setPermission", {
      permission: { name },
      setting,
      origin: clipboardOrigin,
    });
  await context.grantPermissions(["clipboard-read", "clipboard-write"], { origin: clipboardOrigin });
  await setClipboardPermission("clipboard-read", "granted");
  await setClipboardPermission("clipboard-write", "granted");
  const copyTarget = page.locator("[data-support-message-id]").filter({ hasText: chatBody }).first();
  const copyButton = copyTarget.getByTestId("support-copy-message");
  await copyButton.waitFor({ state: "visible", timeout: 15000 });
  await copyButton.click();
  await page.getByRole("status").filter({ hasText: /Visible message text copied\.|تم نسخ نص الرسالة الظاهر\./ }).waitFor({ timeout: 10000 });
  assert.equal(await page.evaluate(() => navigator.clipboard.readText()), chatBody,
    "Clipboard must contain exactly the text presented by the message renderer");

  // Clear Playwright's context-wide grant, then ask Chromium to deny writes.
  // Some Chromium builds expose clipboard-write as "prompt" in the Permissions
  // API even after CDP denial. Assert the real user-triggered write failure and
  // the localized UI fallback instead of treating that descriptor as authority.
  await context.clearPermissions();
  // Keep read permission independently granted so the post-denial assertion can
  // inspect the unchanged clipboard without accidentally testing read denial.
  await context.grantPermissions(["clipboard-read"], { origin: clipboardOrigin });
  await setClipboardPermission("clipboard-write", "denied");
  const clipboardPermissionState = await page.evaluate(async () =>
    (await navigator.permissions.query({ name: "clipboard-write" })).state,
  );
  assert.ok(["denied", "prompt"].includes(clipboardPermissionState),
    "Clipboard permission must not be granted during the denial exercise");
  await copyButton.click();
  await page.getByRole("status").filter({ hasText: /This browser could not copy the message\.|تعذر نسخ الرسالة من هذا المتصفح\./ }).waitFor({ timeout: 10000 });
  await setClipboardPermission("clipboard-read", "granted");
  assert.equal(await page.evaluate(() => navigator.clipboard.readText()), chatBody,
    "A rejected clipboard write must not replace the previously copied message");

  // Re-grant through Playwright after clearPermissions(); a CDP-only reset
  // does not reliably restore the permission override used by this context.
  await context.grantPermissions(["clipboard-read", "clipboard-write"], { origin: clipboardOrigin });
  await setClipboardPermission("clipboard-read", "granted");
  await setClipboardPermission("clipboard-write", "granted");
  await copyButton.waitFor({ state: "visible" });
  await copyButton.focus();
  assert.equal(
    await copyButton.evaluate((button) => document.activeElement === button),
    true,
    "Copy action must retain keyboard focus before Enter activation",
  );
  await page.keyboard.press("Enter");
  await page.getByRole("status").filter({ hasText: /Visible message text copied\.|تم نسخ نص الرسالة الظاهر\./ }).waitFor({ timeout: 10000 });
  assert.equal(await page.evaluate(() => navigator.clipboard.readText()), chatBody,
    "Keyboard activation must invoke the same visible-text clipboard action");

  await page.getByRole("button", { name: new RegExp(otherBuyer.id.slice(0, 8)) }).click({ timeout: 15000 });
  assert.equal(await page.getByRole("status").filter({ hasText: /Visible message text copied\.|تم نسخ نص الرسالة الظاهر\./ }).count(), 0,
    "Copy success state must not leak into another customer's conversation");
  await page.getByRole("button", { name: new RegExp(buyer.id.slice(0, 8)) }).click({ timeout: 15000 });
  assert.equal(await page.getByRole("status").filter({ hasText: "Visible message text copied." }).count(), 0,
    "Returning to the original conversation must not restore stale copy status");
  await clipboardCdp.detach();
  checked("real Chromium clipboard: exact visible text, granted/denied permissions, keyboard activation and customer isolation");

  // Exercise the actual per-message Radix menu in Chromium, not source markers.
  // Use the authenticated customer conversation created by this acceptance test.
  const messageActions = copyTarget.getByTestId("support-message-actions");
  await page.setViewportSize({ width: 390, height: 844 });
  await messageActions.waitFor({ state: "visible", timeout: 15000 });
  await messageActions.click();
  const menuReply = page.getByTestId("support-message-menu-reply");
  await menuReply.waitFor({ state: "visible", timeout: 10000 });
  await menuReply.click();
  await page.getByTestId("support-reply-preview").waitFor({ state: "visible", timeout: 10000 });
  await page.getByTestId("support-reply-cancel").click();
  await page.getByTestId("support-reply-preview").waitFor({ state: "hidden", timeout: 10000 });

  await messageActions.click();
  const menuCopy = page.getByTestId("support-message-menu-copy");
  await menuCopy.waitFor({ state: "visible", timeout: 10000 });
  await menuCopy.click();
  await page.getByRole("status").filter({ hasText: /Visible message text copied\.|تم نسخ نص الرسالة الظاهر\./ }).waitFor({ timeout: 10000 });
  assert.equal(await page.evaluate(() => navigator.clipboard.readText()), chatBody,
    "Menu Copy must use the same visible message text as the direct copy action");

  await messageActions.focus();
  await page.keyboard.press("Enter");
  await menuReply.waitFor({ state: "visible", timeout: 10000 });
  await page.keyboard.press("Escape");
  await menuReply.waitFor({ state: "hidden", timeout: 10000 });
  await page.waitForFunction(() => {
    const trigger = document.querySelector('[data-testid="support-message-actions"]');
    return Boolean(trigger && document.activeElement === trigger);
  }, null, { timeout: 5000 });
  assert.equal(
    await messageActions.evaluate((button) => document.activeElement === button),
    true,
    "Escape must close the menu and restore focus to its trigger",
  );
  checked("real mobile-width message menu: Reply, Copy, Escape and focus restoration");


  await page.getByTestId("support-profile-toggle").click();
  await page.getByTestId("support-customer-profile").getByText("+96170123456", { exact: true }).waitFor({ timeout: 15000 });
  await page.getByTestId("support-customer-profile").getByText("Unverified", { exact: true }).waitFor({ timeout: 15000 });
  // Test the actual database RPCs, not only rendered inbox controls.
  const inboxAction = (actor, action, value = null) => actor.rpc("support_inbox_action", {p_customer_id: buyer.id,p_action:action,p_value:value});
  for (const actor of [customer,anonymous]) {
    assert.ok((await inboxAction(actor,"read")).error, "Internal notes must be staff-only");
    assert.ok((await inboxAction(actor,"mark_all_read")).error, "Read markers must be staff-only");
    assert.ok((await inboxAction(actor,"category","vip")).error, "VIP labels must be staff-only");
    assert.ok((await actor.rpc("support_inbox_v2",{p_offset:0,p_filter:"all",p_search:""})).error);
    assert.ok((await actor.rpc("support_inbox_unread")).error);
  }
  const searchSupportInbox = (filter, search = "") => rpc(staff,"support_inbox_v2",{p_offset:0,p_filter:filter,p_search:search});
  const initial = await searchSupportInbox("all");
  assert.ok(initial.some(item => item.customer_id === buyer.id));
  assert.ok((await searchSupportInbox("all",created.body.order.public_order_number)).some(item=>item.customer_id===buyer.id));
  assert.ok((await searchSupportInbox("all","Acceptance Support Customer")).some(item=>item.customer_id===buyer.id));
  data(await inboxAction(staff,"pin","true"),"pin conversation");
  assert.equal((await searchSupportInbox("all"))[0].customer_id,buyer.id);
  assert.ok((await searchSupportInbox("pinned")).some(item=>item.customer_id===buyer.id));
  data(await inboxAction(staff,"category","vip"),"categorize VIP conversation");
  assert.ok((await searchSupportInbox("vip")).some(item=>item.customer_id===buyer.id));
  assert.ok((await searchSupportInbox("all","vip")).some(item=>item.customer_id===buyer.id));
  data(await inboxAction(staff,"category","order"),"categorize conversation");
  assert.equal((await searchSupportInbox("all")).find(item=>item.customer_id===buyer.id).category,"order");
  data(await inboxAction(staff,"note","Private acceptance note"),"save encrypted note");
  assert.equal(data(await inboxAction(staff,"read"),"read note").note,"Private acceptance note");
  data(await inboxAction(staff,"archive","true"),"archive conversation");
  assert.ok(!(await searchSupportInbox("all")).some(item=>item.customer_id===buyer.id));
  assert.ok((await searchSupportInbox("archived")).some(item=>item.customer_id===buyer.id));
  data(await inboxAction(staff,"archive","false"),"restore conversation");
  const incoming = data(await readProduct(staff),"incoming messages for inbox marker").find(item=>item.sender==="customer");
  assert.ok(incoming?.id);
  data(await inboxAction(staff,"mark_all_read"),"mark all read");
  assert.equal(Number((await searchSupportInbox("all")).find(item=>item.customer_id===buyer.id).unread_count),0);
  data(await inboxAction(staff,"mark_unread"),"mark unread");
  assert.ok((await searchSupportInbox("unread")).some(item=>item.customer_id===buyer.id));
  assert.ok(Number(await rpc(staff,"support_inbox_unread"))>0);
  data(await inboxAction(staff,"pin","false"),"unpin conversation");
  assert.ok(!(await searchSupportInbox("pinned")).some(item=>item.customer_id===buyer.id));
  data(await inboxAction(staff,"note",""),"clear note");
  const profileOrders = page.getByTestId("support-account-orders");
  const accountOrder = profileOrders.getByTestId("support-account-order").filter({ hasText: created.body.order.public_order_number });
  await accountOrder.waitFor({ timeout: 15000 });
  const orderFilters = profileOrders.getByRole("group", { name: "Filter orders" });
  await orderFilters.getByRole("button", { name: "Active", exact: true }).click();
  await accountOrder.waitFor({ timeout: 15000 });
  await orderFilters.getByRole("button", { name: "Delivered", exact: true }).click();
  await profileOrders.getByText("No orders with this status.", { exact: true }).waitFor({ timeout: 15000 });
  await orderFilters.getByRole("button", { name: "All", exact: true }).click();
  await accountOrder.waitFor({ timeout: 15000 });
  assert.equal(await accountOrder.getByTestId("support-order-toggle").getAttribute("aria-expanded"), "false");
  assert.equal(await accountOrder.getByTestId("support-order-details").count(), 0, "Order details must remain collapsed");
  assert.equal(await profileOrders.getByTestId("support-account-order").filter({ hasText: historicalRow.public_order_number }).count(), 0, "Guest order must not appear in account history");
  assert.equal(await profileOrders.locator('[data-order-id="' + historicalRow.id + '"]').count(), 0, "Guest order ID must not appear in account history");
  const expectedProfileOrders = data(await admin.from("store_orders").select("id").eq("customer_user_id", buyer.id), "account-owned order fixture");
  const actualProfileOrders = await profileOrders.getByTestId("support-account-order").evaluateAll(cards => cards.map(card => card.getAttribute("data-order-id")).sort());
  assert.deepEqual(actualProfileOrders, expectedProfileOrders.map(item => item.id).sort(), "Profile must list exactly the account-owned order IDs");
  const profileUrl = page.url();
  await accountOrder.getByTestId("support-order-toggle").click();
  await accountOrder.getByTestId("support-order-details").waitFor({ timeout: 15000 });
  const expectedItems = data(await admin.from("store_order_items").select("id,title").eq("order_id", orderId), "profile order items");
  assert.equal(await accountOrder.getByTestId("support-order-item").count(), expectedItems.length);
  for (const item of expectedItems) await accountOrder.getByTestId("support-order-details").getByText(item.title, { exact: true }).first().waitFor();
  assert.equal(page.url(), profileUrl, "Order details stay inside the authenticated Messages screen");
  await accountOrder.getByTestId("support-order-toggle").click();
  assert.equal(await accountOrder.getByTestId("support-order-details").count(), 0);
  await accountOrder.getByTestId("support-order-toggle").click();
  await accountOrder.getByRole("button", { name: "Confirm order", exact: true }).click({ timeout: 15000 });
  await eventually(() => row("store_orders", orderId), (o) => o.status === "confirmed", "order confirmed from customer profile");
  await accountOrder.getByRole("button", { name: "Start processing", exact: true }).waitFor({ timeout: 15000 });
  await accountOrder.getByText("Confirmed", { exact: true }).waitFor({ timeout: 15000 });
  assert.equal(page.url(), profileUrl, "Status update must not navigate away from Messages");

  await page.getByTestId("support-profile-close").click();
  await page.getByTestId("support-customer-profile").waitFor({ state: "hidden" });
  // Mobile profile is a separate screen, not content below the conversation.
  await page.setViewportSize({ width: 390, height: 844 });
  await page.getByTestId("support-message-input").fill(prefix + " profile draft");
  await page.setViewportSize({ width: 390, height: 440 });
  await page.getByTestId("support-chat-header").waitFor({ state: "visible" });
  await page.waitForFunction(() => {
    const header = document.querySelector('[data-testid="support-chat-header"]')?.getBoundingClientRect();
    const input = document.querySelector('[data-testid="support-message-input"]')?.getBoundingClientRect();
    return header && input && header.top >= 0 && input.bottom <= window.innerHeight;
  });

  const mobileHeader = await page.getByTestId("support-chat-header").boundingBox();
  const mobileComposer = await page.getByTestId("support-message-input").boundingBox();
  assert.ok(mobileHeader && mobileHeader.y >= 0 && mobileHeader.y + mobileHeader.height <= 440, "Customer header stays within shortened viewport");
  assert.ok(mobileComposer && mobileComposer.y >= 0 && mobileComposer.y + mobileComposer.height <= 440, "Composer remains above simulated keyboard");
  await page.getByTestId("support-back-to-inbox").waitFor({ state: "visible" });
  await page.getByTestId("support-chat-header").getByText("Acceptance Support Customer", { exact: true }).waitFor({ timeout: 15000 });
  await page.setViewportSize({ width: 390, height: 844 });

  await page.getByTestId("support-profile-toggle").click();
  await page.getByTestId("support-customer-profile").waitFor({ state: "visible" });
  await page.getByTestId("support-message-input").waitFor({ state: "hidden" });
  await page.getByTestId("support-profile-close").click();
  await page.getByTestId("support-message-input").waitFor({ state: "visible" });
  assert.equal(await page.getByTestId("support-message-input").inputValue(), prefix + " profile draft");
  await page.getByTestId("support-back-to-inbox").click();
  await page.getByTestId("support-message-input").waitFor({ state: "hidden" });
  await page.waitForFunction(id => document.activeElement?.textContent?.includes(id), buyer.id.slice(0, 8));
  await page.getByRole("button", { name: new RegExp(buyer.id.slice(0, 8)) }).click({ timeout: 15000 });
  await page.getByTestId("support-message-input").waitFor({ state: "visible" });
  assert.equal(await page.getByTestId("support-message-input").inputValue(), prefix + " profile draft", "Returning to a staff conversation restores its unsent draft");
  await page.getByTestId("support-message-input").fill("");
  await page.setViewportSize({ width: 1440, height: 1000 });
  assert.equal(await page.getByTestId("support-tools-toggle").getAttribute("aria-expanded"), "false");
  await page.getByTestId("support-tools-toggle").click();
  await page.getByTestId("support-quick-replies").click();
  const quickArgs={p_action:"list",p_locale:"en"};
  assert.ok((await customer.rpc("support_quick_replies",quickArgs)).error);
  assert.ok((await unverified.rpc("support_quick_replies",quickArgs)).error);
  await page.getByRole("button",{name:"New saved reply",exact:true}).click({timeout:15000});
  await page.getByRole("textbox",{name:"Saved reply text"}).fill(prefix+" custom reply");
  await page.getByRole("button",{name:"Save reply",exact:true}).click();
  await page.getByRole("button",{name:prefix+" custom reply",exact:true}).click({timeout:15000});
  assert.equal(await page.getByTestId("support-message-input").inputValue(),prefix+" custom reply");
  const customReplies=data(await staff.rpc("support_quick_replies",quickArgs),"staff replies");
  assert.ok(customReplies.some(reply=>reply.body===prefix+" custom reply"));
  const custom=customReplies.find(reply=>reply.body===prefix+" custom reply");
  assert.ok((await secondCustomer.rpc("support_quick_replies",{p_action:"delete",p_id:custom.id,p_locale:"en"})).error);
  data(await staff.rpc("support_quick_replies",{p_action:"delete",p_id:custom.id,p_locale:"en"}),"delete own reply");
  await page.getByTestId("support-message-input").fill("");
  // Selecting a quick reply inserts a draft and closes the picker by design.
  // Reopen it before selecting a second reply, as a real user would.
  await page.getByRole("button", { name: "Welcome to Space Call! How can we help?", exact: true }).waitFor({state:"hidden"});
  await page.getByTestId("support-quick-replies").click();
  await page.getByRole("button", { name: "Welcome to Space Call! How can we help?", exact: true }).click();
  assert.equal(await page.getByTestId("support-message-input").inputValue(), "Welcome to Space Call! How can we help?");
  await page.getByTestId("support-message-input").fill(prefix + " browser reply");
  // Both browsers remain open: an incoming customer message must refresh the
  // staff thread AND inbox preview without a manual refresh or losing the draft.
  await chatPage.getByTestId("support-message-input").fill(prefix + " automatic update");
  await chatPage.getByTestId("support-message-send").click();
  await page.getByRole("log").getByText(prefix + " automatic update", { exact: true }).waitFor({ timeout: 15000 });
  await page.getByRole("button", { name: new RegExp(buyer.id.slice(0, 8)) }).getByText(prefix + " automatic update", { exact: true }).waitFor({ timeout: 15000 });
  const contextMessage = page.getByRole("log").getByText(prefix + " automatic update", { exact: true });
  const contextRow = contextMessage.locator("xpath=ancestor::*[@data-support-message-id][1]");
  await contextRow.locator('[class*="touch-pan-y"]').dispatchEvent("contextmenu", { bubbles: true, cancelable: true });
  const contextReplyAction = page.getByTestId("support-message-menu-reply");
  await contextReplyAction.waitFor({ timeout: 5000 });
  await page.keyboard.press("Escape");
  await contextReplyAction.waitFor({ state: "hidden" });
  assert.equal(await page.getByTestId("support-message-input").inputValue(), prefix + " browser reply");
  await page.getByTestId("support-message-send").click();
  await chatPage.getByText(prefix + " browser reply", { exact: true }).waitFor({ timeout: 20000 });
  await chatPage.getByRole("button", { name: "Close chat", exact: true }).click();
  await chatPage.locator("#store-support-chat").waitFor({ state: "detached" });
  await launcher.waitFor({ state: "visible" });
  const publicFixture = data(await anonymous.from("store_products").select("id,title,handle").eq("handle", handle).single(), "local public product fixture");
  assert.equal(publicFixture.id, productId);
  const productPageResponse = await chatPage.goto("http://localhost:5173/product/" + encodeURIComponent(handle));
  assert.equal(productPageResponse?.status(), 200, "Local product detail SSR must resolve the isolated catalog fixture");
  await chatPage.getByRole("heading", { name: publicFixture.title, exact: true }).first().waitFor({ timeout: 30000 });
  assert.equal(await chatPage.getByTestId("ask-product-button").count(), 0, "Product inquiry CTA must not appear outside chat");
  // The isolated checkout server does not serve the customer-orders edge function.
  // Supply only the buyer's real local database order fixture at that read boundary.
  // The existing product-context RPC and both chat views still use the live local DB.
  const boughtRows = data(await admin.from("store_order_items").select("*").eq("order_id", orderId), "purchased fixture items");
  const bought = boughtRows.find(item => item.product_id === productId && item.variant_id === variantId);
  assert.ok(bought, "Order contains the product variant");
  const boughtOrder = await row("store_orders", orderId);
  assert.equal(boughtOrder.customer_user_id, buyer.id);
  const olderOrderId = "00000000-0000-4000-8000-000000000010";
  let olderOrderRequests = 0;
  let summaryListRequests = 0;
  await chatPage.route("**/functions/v1/customer-orders", async route => {
    const request = route.request().postDataJSON();
    if (request.action === "list") {
      // The purchased-items picker asks for summaries only; the Account screen the
      // customer passes through on the way to chat loads its own order list.
      if (request.summary_only === true) summaryListRequests++;
      return route.fulfill({ json: { ok: true, orders: [{ ...boughtOrder, order_id: orderId }, { ...boughtOrder, order_id: olderOrderId, public_order_number: "00001-00002", status: "cancelled", created_at: "2026-01-01T00:00:00Z" }] } });
    }
    if (request.action === "items" && request.order_id === olderOrderId) {
      olderOrderRequests++;
      return route.fulfill({ status: 503, json: { error: "temporarily_unavailable" } });
    }
    if (request.action === "items" && request.order_id === orderId) {
      return route.fulfill({ json: { ok: true, items: boughtRows.map(item => ({ ...item, item_id: item.id })) } });
    }
    return route.fulfill({ status: 404, json: { error: "order_not_found" } });
  });
  // Mobile product pages have no chat entry of their own: the customer taps Account
  // in the bottom bar, then "Chat with us".
  await chatPage.locator('[data-testid="bottom-nav"] [data-nav-id="account"]').click();
  await chatPage.getByTestId("account-support-chat").click({ timeout: 30000 });
  const dialog = chatPage.locator("#store-support-chat[open]");
  const toolsToggle = dialog.getByTestId("support-tools-toggle");
  await toolsToggle.waitFor({ timeout: 15000 });
  assert.equal(await toolsToggle.getAttribute("aria-expanded"), "false");
  assert.equal(await dialog.getByTestId("support-purchased-toggle").count(), 0);
  await toolsToggle.click();
  assert.equal(await toolsToggle.getAttribute("aria-expanded"), "true");
  await dialog.getByTestId("support-purchased-toggle").click({ timeout: 15000 });
  await dialog.getByTestId("support-order-choice").filter({ hasText: "00001-00002" }).click();
  await dialog.getByText("Could not load order items", { exact: true }).waitFor({ timeout: 15000 });
  assert.equal(olderOrderRequests, 1);
  assert.ok(summaryListRequests >= 1, "The purchased-items picker must request order summaries only");
  await dialog.getByRole("button", { name: "Change order", exact: true }).click();
  await dialog.locator(`[data-testid="support-order-choice"][data-order-id="${orderId}"]`).click();
  await dialog.getByTestId("support-purchased-item").filter({ hasText: bought.title }).first().click();
  assert.equal(await toolsToggle.getAttribute("aria-expanded"), "false");
  const attached = dialog.getByTestId("support-purchased-draft");
  await attached.waitFor({ timeout: 15000 });
  await attached.getByRole("button", { name: "Is it still under warranty?", exact: true }).click();
  assert.equal(await chatPage.getByTestId("support-message-input").inputValue(), "Is it still under warranty?");
  const inquiryText = prefix + " browser product inquiry";
  await chatPage.getByTestId("support-message-input").fill(inquiryText);
  await chatPage.getByTestId("support-message-send").click();
  await chatPage.getByRole("log").getByText(inquiryText, { exact: false }).waitFor({ timeout: 20000 });
  await page.getByRole("log").getByText(inquiryText, { exact: false }).waitFor({ timeout: 20000 });
  await page.getByTestId("support-profile-toggle").click();
  await page.getByTestId("support-current-product").getByTestId("support-product-card").first().waitFor({ timeout: 15000 });
  await page.getByTestId("support-profile-close").click();
  const typedBrowserInquiry = data(await readProduct(customer), "browser purchased product context").find(item => item.body.endsWith(inquiryText));
  assert.ok(typedBrowserInquiry.body.includes(boughtOrder.public_order_number));
  assert.equal(typedBrowserInquiry.product_context.product_id, productId);
  assert.equal(typedBrowserInquiry.product_context.variant_id, variantId);
  const inquiryBubble=page.locator(`[data-support-message-id="${typedBrowserInquiry.id}"]`);
  await inquiryBubble.getByTestId("support-invite-add-item").click();
  assert.match(await page.getByTestId("support-message-input").inputValue(),/tap Add item to order/);
  await page.getByTestId("support-product-draft").waitFor();
  await page.getByTestId("support-message-input").fill("");
  await page.getByTestId("support-product-draft").getByRole("button",{name:"Remove",exact:true}).click();
  await page.getByTestId("support-reply-cancel").click();
  const lifecycle = (actor, action = "read", closureId = null, rating = null, customerId = buyer.id) => actor.rpc("support_conversation_lifecycle", { p_customer_id: customerId, p_action: action, p_closure_id: closureId, p_rating: rating });
  assert.ok((await lifecycle(secondCustomer)).error, "cross-account state read rejected");
  assert.ok((await lifecycle(customer, "block")).error, "customer cannot block");
  assert.ok((await lifecycle(unverified, "block")).error, "unverified staff cannot block");
  const chatOptions = dialog.getByTestId("support-conversation-options");
  const chatSearch = dialog.getByRole("button", { name: "Search messages", exact: true });
  await chatSearch.click();
  await dialog.getByRole("textbox", { name: "Search this message page" }).press("Escape");
  await dialog.getByRole("textbox", { name: "Search this message page" }).waitFor({ state: "hidden" });
  assert.equal(await chatSearch.evaluate(button => button === document.activeElement), true);
  await chatOptions.focus();
  await chatOptions.press("Enter");
  await dialog.getByRole("menu").waitFor();
  await dialog.getByRole("menu").press("Escape");
  await dialog.getByRole("menu").waitFor({ state: "hidden" });
  await chatPage.waitForFunction(() => document.activeElement?.getAttribute("data-testid") === "support-conversation-options");
  await chatOptions.click();
  await dialog.getByTestId("support-end-chat").click({ timeout: 15000 });
  await dialog.getByTestId("support-confirm-action").click();
  await dialog.getByTestId("support-post-chat-rating").waitFor({ timeout: 15000 });
  const closed = data(await lifecycle(customer), "read closed support conversation");
  assert.equal(closed.closed_by, "customer");
  assert.ok(closed.closure_id);
  assert.match((await sendChat(customer, buyer.id, "customer", "closed chat attempt")).error?.message ?? "", /Support conversation closed/);
  assert.ok((await lifecycle(staff, "rate", closed.closure_id, 5)).error, "staff cannot rate for customer");
  await dialog.getByRole("button", {name: "5 out of 5", exact: true}).click();
  await dialog.getByRole("button", {name: "Submit rating", exact: true}).click();
  await eventually(async () => data(await lifecycle(customer), "read rating"), value => value.rating === 5, "customer rating");
  assert.ok((await lifecycle(customer, "rate", closed.closure_id, 1)).error, "rating cannot be overwritten");
  await dialog.getByTestId("support-reopen-chat").click();
  await dialog.getByTestId("support-message-input").waitFor({ timeout: 15000 });
  // Block without deleting: hidden from the customer, kept for staff, back after unblocking.
  const buyerRow = page.locator(`[data-support-row="${buyer.id}"]`);
  const keptMessages = data(await readChat(staff, buyer.id), "history before block").length;
  assert.ok(keptMessages > 0);
  await page.getByTestId("support-conversation-options").click();
  await page.getByTestId("support-block-toggle").click({ timeout: 15000 });
  await page.getByTestId("support-confirm-action").click();
  await dialog.getByTestId("support-blocked-page").waitFor({ timeout: 15000 });
  await page.getByText("This customer is blocked and cannot see the chat.").waitFor({ timeout: 15000 });
  assert.equal(data(await readChat(customer, buyer.id), "hidden history").length, 0);
  assert.equal(data(await readProduct(customer), "hidden product history").length, 0);
  assert.equal(data(await customer.rpc("support_customer_unread"), "hidden unread count"), 0);
  assert.equal(data(await readChat(staff, buyer.id), "kept history").length, keptMessages);
  assert.ok(await page.locator("[data-support-message-id]").count() > 0, "staff keep the messages on screen");
  await page.getByTestId("support-unblock").click();
  await page.getByTestId("support-confirm-action").click();
  await dialog.locator("[data-support-message-id]").first().waitFor({ timeout: 15000 });
  assert.equal(data(await readChat(customer, buyer.id), "restored history").length, keptMessages);
  await buyerRow.click({ timeout: 15000 });
  // Block and delete.
  await page.getByTestId("support-conversation-options").click();
  await page.getByTestId("support-block-delete").click({ timeout: 15000 });
  await page.getByTestId("support-confirm-action").click();
  await dialog.getByTestId("support-blocked-page").waitFor({ timeout: 15000 });
  assert.equal(await dialog.getByRole("log").count(), 0, "a blocked customer sees no chat");
  assert.match((await sendChat(customer, buyer.id, "customer", "blocked chat attempt")).error?.message ?? "", /Support conversation blocked/);
  assert.match((await sendProduct(customer)).error?.message ?? "", /Support conversation blocked/);
  assert.ok((await lifecycle(customer, "unblock")).error, "customer cannot remove block");
  assert.equal(data(await readChat(customer, buyer.id), "blocked customer history").length, 0);
  assert.equal(data(await readChat(staff, buyer.id), "staff history after block").length, 0);
  assert.equal((await row("store_orders", orderId)).id, orderId, "orders survive the block");
  // The chat leaves the inbox; only the Blocked filter still names the customer.
  await buyerRow.waitFor({ state: "detached", timeout: 15000 });
  await page.getByTestId("support-inbox-more-filters").selectOption("blocked");
  await buyerRow.getByText("Chat deleted", { exact: true }).waitFor({ timeout: 15000 });
  await buyerRow.click();
  assert.equal(await page.locator("[data-support-message-id]").count(), 0, "staff see no deleted message");
  await page.getByTestId("support-unblock").click({ timeout: 15000 });
  await page.getByTestId("support-confirm-action").click();
  await buyerRow.waitFor({ state: "detached", timeout: 15000 });
  await dialog.getByTestId("support-message-input").waitFor({ timeout: 15000 });
  assert.equal(data(await lifecycle(customer), "read unblocked state").blocked, false);
  const freshStart = prefix + " fresh start";
  await dialog.getByTestId("support-message-input").fill(freshStart);
  await dialog.getByTestId("support-message-send").click();
  await dialog.getByRole("log").getByText(freshStart, { exact: true }).waitFor({ timeout: 15000 });
  await page.getByRole("button", { name: "All", exact: true }).click();
  await buyerRow.getByText(freshStart, { exact: true }).waitFor({ timeout: 15000 });
  assert.deepEqual(data(await readChat(staff, buyer.id), "new conversation").map(item => item.body), [freshStart]);
  await chatContext.close();
  checked("mobile storefront and staff dashboard exchange real chat messages with automatic refresh, closure, rating and chat-only moderation");

  const pendingDeliveryAdditionId = randomUUID();
  const beforeDelivery = await row("store_orders", orderId);
  const deliveryAddition = (actor, action, extra = {}) => actor.rpc("support_order_additions", {p_customer_id:buyer.id,p_action:action,...extra});
  const deliveryQuote = {p_id:pendingDeliveryAdditionId,p_order_id:orderId,p_variant_id:variantId,p_quantity:1,p_expected_price:100,p_expected_total:Number(beforeDelivery.total)};
  assert.equal(data(await deliveryAddition(customer,"request",deliveryQuote),"pending addition before delivery").status,"pending");

  await page.goto(`http://localhost:5173/dashboard/orders/${orderId}`);
  await page
    .getByRole("button", { name: "Start processing", exact: true })
    .waitFor({ timeout: 60000 });
  for (const [button, state] of [
    ["Start processing", "processing"],
    ["Mark ready", "ready"],
    ["Out for delivery", "out_for_delivery"],
    ["Mark delivered", "delivered"],
  ]) {
    await page.getByRole("button", { name: button, exact: true }).click();
    await eventually(
      () => row("store_orders", orderId),
      (o) => o.status === state,
      `order ${state}`,
    );
  }
  assert.equal(
    await page.getByRole("button", { name: "Mark DONE", exact: true }).isDisabled(),
    true,
  );
  assert.ok(!data(await deliveryAddition(customer,"orders"),"eligible orders after delivery").some(o=>o.order_id===orderId));
  const expiredAddition = data(await deliveryAddition(staff,"list"),"stale pending request after delivery").find(x=>x.id===pendingDeliveryAdditionId);
  assert.equal(expiredAddition.status,"expired");
  assert.equal(expiredAddition.order_status,"delivered");
  // Replaying the same idempotency key after delivery must project expiry
  // without mutating the request, order, stock, inventory ledger, or audit.
  const replayOrderBefore = await row("store_orders",orderId);
  const replayStockBefore = await stock();
  const replayMovementsBefore = await admin.from("store_inventory_movements").select("*",{count:"exact",head:true}).eq("reference_type","order").eq("reference_id",orderId);
  assert.equal(replayMovementsBefore.error,null);
  const replayAuditBefore = await admin.from("store_order_audit_log").select("*",{count:"exact",head:true}).eq("order_id",orderId);
  assert.equal(replayAuditBefore.error,null);
  const replayResult = data(await deliveryAddition(customer,"request",deliveryQuote),"expired idempotent addition replay");
  assert.equal(replayResult.id,pendingDeliveryAdditionId);
  assert.equal(replayResult.status,"expired");
  const replayOrderAfter = await row("store_orders",orderId);
  assert.equal(replayOrderAfter.version,replayOrderBefore.version);
  assert.equal(Number(replayOrderAfter.total),Number(replayOrderBefore.total));
  assert.equal(replayOrderAfter.status,replayOrderBefore.status);
  assert.equal(replayOrderAfter.payment_status,replayOrderBefore.payment_status);
  assert.equal(await stock(),replayStockBefore);
  const replayMovementsAfter = await admin.from("store_inventory_movements").select("*",{count:"exact",head:true}).eq("reference_type","order").eq("reference_id",orderId);
  assert.equal(replayMovementsAfter.error,null);
  assert.equal(replayMovementsAfter.count,replayMovementsBefore.count);
  const replayAuditAfter = await admin.from("store_order_audit_log").select("*",{count:"exact",head:true}).eq("order_id",orderId);
  assert.equal(replayAuditAfter.error,null);
  assert.equal(replayAuditAfter.count,replayAuditBefore.count);
  checked("expired idempotent replay returns the effective state without changing order, stock, inventory movements or audit");
  assert.match((await deliveryAddition(staff,"approve",{p_id:pendingDeliveryAdditionId})).error?.message??"",/Only new or confirmed unpaid orders can be amended/);
  assert.match((await deliveryAddition(customer,"request",{...deliveryQuote,p_id:randomUUID()})).error?.message??"",/Only new or confirmed unpaid orders can be amended/);
  assert.equal(Number((await row("store_orders",orderId)).total),Number(beforeDelivery.total));
  const current = await row("store_orders", orderId);
  assert.ok(
    (
      await staff.rpc("update_store_order_status", {
        p_order_id: orderId,
        p_status: "done",
        p_expected_version: current.version,
      })
    ).error,
  );
  assert.ok(
    (
      await staff.rpc("update_store_order_status", {
        p_order_id: orderId,
        p_status: "done",
        p_expected_version: 1,
      })
    ).error,
  );
  await page.getByLabel("Payment status", { exact: true }).selectOption("paid");
  await eventually(
    () => row("store_orders", orderId),
    (o) => o.payment_status === "paid",
    "payment paid",
  );
  await page.getByRole("button", { name: "Mark DONE", exact: true }).click();
  await eventually(
    () => row("store_orders", orderId),
    (o) => o.status === "done",
    "completed order",
  );
  const sales = data(
    await admin.from("store_sales").select("*").eq("order_id", orderId),
    "completed sale",
  );
  assert.equal(sales.length, 1);
  const completedOrder = await row("store_orders", orderId);
  const crm = data(
    await admin
      .from("store_customers")
      .select("id,total_orders,total_spent")
      .eq("phone_normalized", payload.customer.phone.replace(/\D/g, ""))
      .single(),
    "customer totals",
  );
  assert.equal(crm.total_orders, 1);
  assert.equal(Number(crm.total_spent), Number(completedOrder.total));
  await rpc(staff, "update_store_order_status", {
    p_order_id: orderId,
    p_status: "done",
    p_expected_version: completedOrder.version,
  });
  assert.equal(
    data(
      await admin.from("store_sales").select("id").eq("order_id", orderId),
      "idempotent completion",
    ).length,
    1,
  );
  assert.equal(await stock(), 18);
  checked(
    "staff browser → real API → database: all fulfillment stages, unpaid completion blocked, one sale",
  );
  // Brand sales must use the actual completed sale and the current brand assignment.
  const brandFixture = data(await staff.from("cms_brands").insert({
    name: prefix + " Brand", slug: prefix + "-brand", description: "Local acceptance brand",
    seo_title: "Acceptance SEO", seo_description: "Acceptance SEO description",
    is_visible: true, is_featured: false, sort_order: 9999,
  }).select("id").single(), "create local brand");
  data(await staff.from("store_products").update({ brand_id: brandFixture.id }).eq("id", productId), "assign acceptance product");
  assert.equal((await row("store_products", productId)).brand_id, brandFixture.id);
  await page.goto("http://localhost:5173/dashboard/brands");
  const brandSearch = page.getByPlaceholder("Search brands, products or SKU");
  await brandSearch.fill(prefix + " Brand");
  await page.locator("#brand-list").getByRole("button").filter({ hasText: prefix + " Brand" }).first().click();
  await page.locator("#brand-details").getByRole("heading", { name: prefix + " Brand", exact: true }).waitFor();
  const brandList = page.locator("#brand-list");
  const brandDetails = page.locator("#brand-details");
  await brandSearch.fill("no-brand-matches-" + prefix);
  await brandDetails.waitFor({ state: "hidden" });
  await brandSearch.fill(prefix + " Brand");
  await brandDetails.getByRole("heading", { name: prefix + " Brand", exact: true }).waitFor();
  const selectedBrand = brandList.getByRole("checkbox", { name: "Select " + prefix + " Brand", exact: true });
  await selectedBrand.check();
  const rejectBulk = async (route) => {
    if (route.request().method() !== "PATCH") return route.fallback();
    await route.fulfill({ status: 500, json: { message: "Synthetic brand bulk failure" } });
  };
  await page.route("**/rest/v1/cms_brands?*", rejectBulk);
  await brandList.getByRole("button", { name: "Hide", exact: true }).click();
  await page.getByText("Synthetic brand bulk failure", { exact: false }).first().waitFor();
  assert.equal(await selectedBrand.isChecked(), true, "Failed bulk operation retains the selection");
  await page.unroute("**/rest/v1/cms_brands?*", rejectBulk);
  assert.equal((await row("cms_brands", brandFixture.id)).is_visible, true);
  await brandSearch.fill("no-brand-matches-" + prefix);
  await brandSearch.fill(prefix + " Brand");
  await selectedBrand.waitFor();
  assert.equal(await selectedBrand.isChecked(), false, "Changing filters clears stale selection");
  await selectedBrand.check();
  await brandList.getByRole("button", { name: "Feature", exact: true }).click();
  await eventually(() => row("cms_brands", brandFixture.id), (brand) => brand.is_featured === true, "bulk feature");
  await eventually(() => selectedBrand.isChecked(), (checked) => !checked, "successful bulk clears selection");
  await selectedBrand.check();
  await brandList.getByRole("button", { name: "Unfeature", exact: true }).click();
  await eventually(() => row("cms_brands", brandFixture.id), (brand) => brand.is_featured === false, "bulk unfeature");
  await eventually(() => selectedBrand.isChecked(), (checked) => !checked, "second successful bulk clears selection");
  const quick = page.getByRole("navigation", { name: "Brand quick actions" });
  await brandList.getByRole("button", { name: "Grid", exact: true }).click();
  await brandList.getByRole("button", { name: "List", exact: true }).click();
  await brandList.getByRole("button", { name: "Actions for " + prefix + " Brand", exact: true }).click();
  await brandList.getByRole("menu").waitFor();
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("Escape");
  await brandList.getByRole("menu").waitFor({ state: "hidden" });
  for (const width of [390, 768, 1440]) {
    await page.setViewportSize({ width, height: 900 });
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1), false, "Brands viewport overflow at " + width);
  }
  await quick.getByRole("button", { name: "Edit & SEO", exact: true }).click();
  const brandEdit = page.getByRole("dialog", { name: "Edit brand", exact: true });
  await brandEdit.waitFor();
  assert.ok(await brandEdit.getByRole("switch").count() >= 2);
  await brandEdit.getByRole("button", { name: "Close brand form", exact: true }).click();
  await brandEdit.waitFor({ state: "hidden" });
  checked("brand filters, selection recovery, real bulk writes, keyboard menu, responsive viewport and accessible editor");
  await page.setViewportSize({ width: 1440, height: 1000 });
  await quick.getByRole("button", { name: "Sales", exact: true }).click();
  await page.locator("#brand-sales").getByRole("button").filter({ hasText: prefix + " Brand" }).waitFor({ timeout: 20000 });
  await page.locator("#brand-sales").getByLabel("Period", { exact: true }).selectOption("7D");
  await page.locator("#brand-sales").getByRole("button").filter({ hasText: prefix + " Brand" }).click();
  await page.locator("#brand-details").getByRole("heading", { name: prefix + " Brand", exact: true }).waitFor();
  checked("brand sales ranking and quick navigation use actual completed sale data");
  await page.goto(`http://localhost:5173/dashboard/orders/${orderId}`);
  await page.getByLabel("Payment status", { exact: true }).selectOption("refunded");
  await eventually(
    () => row("store_orders", orderId),
    (o) => o.payment_status === "refunded",
    "refund",
  );
  assert.equal(
    data(
      await admin.from("store_sales").select("payment_status").eq("order_id", orderId).single(),
      "refunded sale",
    ).payment_status,
    "refunded",
  );
  assert.equal(await stock(), 18, "A financial refund must not invent a physical stock return");
  assert.equal(Number((await row("store_customers", crm.id)).total_spent), 0);
  checked("refund keeps sales in sync and does not silently restock goods");

  const cancelOrder = await order({ ...payload, idempotency_key: randomUUID() });
  assert.equal(cancelOrder.status, 201, JSON.stringify(cancelOrder.body));
  const cancelId = cancelOrder.body.order.order_id;
  assert.equal(await stock(), 18);
  const pendingCancellation = await row("store_orders", cancelId);
  const confirmations = await Promise.all(
    [1, 2].map(() =>
      staff.rpc("update_store_order_status", {
        p_order_id: cancelId,
        p_status: "confirmed",
        p_expected_version: pendingCancellation.version,
      }),
    ),
  );
  assert.equal(confirmations.filter((r) => !r.error).length, 1);
  assert.match(confirmations.find((r) => r.error).error.message, /order_version_conflict/);
  assert.equal(await stock(), 16);
  let cancellation = await row("store_orders", cancelId);
  await rpc(staff, "update_store_order_status", {
    p_order_id: cancelId,
    p_status: "cancelled",
    p_expected_version: cancellation.version,
  });
  assert.equal(await stock(), 18);
  cancellation = await row("store_orders", cancelId);
  await rpc(staff, "update_store_order_status", {
    p_order_id: cancelId,
    p_status: "cancelled",
    p_expected_version: cancellation.version,
  });
  assert.equal(await stock(), 18);
  checked(
    "cancellation releases only reserved stock and repeated cancellation cannot duplicate it",
  );

  // Exercise the actual order amendment RPC on the isolated database.
  const amendOrder = await order({ ...payload, idempotency_key: randomUUID() });
  assert.equal(amendOrder.status, 201, JSON.stringify(amendOrder.body));
  const amendId = amendOrder.body.order.order_id;
  const amendBefore = await row("store_orders", amendId);
  let addId = randomUUID();
  const add = (actor, action, extra = {}) => actor.rpc("support_order_additions", {p_customer_id: buyer.id, p_action: action, ...extra});
  const request = {p_id:addId,p_order_id:amendId,p_variant_id:variantId,p_quantity:1,p_expected_price:100,p_expected_total:Number(amendBefore.total)};
  assert.ok((await add(secondCustomer, "orders")).error);
  assert.ok((await add(secondCustomer, "request", request)).error);
  assert.ok((await add(customer, "request", {...request,p_order_id:historical.order_id})).error);
  assert.ok((await add(customer, "request", {...request,p_expected_price:1})).error);
  assert.ok((await add(customer, "request", {...request,p_expected_total:1})).error);
  assert.ok(data(await add(customer,"orders"),"eligible orders").some(o=>o.order_id===amendId));
  // The block above deleted the earlier inquiry, so the customer asks again.
  data(await sendProduct(customer), "product inquiry in the new conversation");
  const freshInquiry = data(await readProduct(customer), "fresh inquiry").find(item => item.product_context?.variant_id === variantId);
  // Submit from the real mobile customer UI, not an RPC-only shortcut.
  const additionBrowser = await browser.newContext({viewport:{width:390,height:844},isMobile:true,hasTouch:true});
  await additionBrowser.addInitScript(session => {
    sessionStorage.setItem("sb-localhost-auth-token",JSON.stringify(session));
    localStorage.setItem("space-cell-language","en");
  },buyerSession);
  try {
    const customerPage = await additionBrowser.newPage();
    customerPage.on("pageerror",error=>pageErrors.push(error.message));
    await customerPage.goto("http://localhost:5173/contact");
    await customerPage.locator('[data-testid="contact-support-chat"]').click();
    await customerPage.getByTestId("support-tools-toggle").click();
    await customerPage.getByTestId("support-catalog-toggle").click();
    const catalog = customerPage.getByTestId("support-customer-catalog");
    await catalog.getByRole("textbox",{name:"Search catalog"}).fill(publicFixture.title);
    await catalog.getByRole("button",{name:"Search",exact:true}).click();
    await catalog.getByTestId("support-catalog-item").filter({hasText:publicFixture.title}).first().click({timeout:30000});
    await customerPage.getByTestId("support-add-item-toggle").click();
    await customerPage.getByTestId("support-add-item-order").filter({hasText:amendBefore.public_order_number}).waitFor();
    // A historical inquiry card is a second, direct entry point to the same authorized request.
    await customerPage.getByTestId("support-product-draft").getByRole("button",{name:"Remove",exact:true}).click();
    const source=customerPage.locator(`[data-support-message-id="${freshInquiry.id}"]`);
    await source.getByTestId("support-message-add-item").click();
    await source.getByTestId("support-add-item-order").filter({hasText:amendBefore.public_order_number}).click();
    await source.getByTestId("support-add-item-request").click();
    const card = customerPage.getByTestId("support-order-addition-card").filter({hasText:amendBefore.public_order_number});
    await card.getByText("Pending approval",{exact:true}).waitFor({timeout:20000});
    assert.equal(await card.evaluate(node=>{const r=node.getBoundingClientRect();return r.height>0 && r.top<innerHeight && r.bottom>0;}),true,"Pending request is on screen");
    const pendingRows = data(await add(customer,"list"),"browser addition");
    const saved = pendingRows.find(x=>x.order_id===amendId && x.status==="pending");
    assert.ok(saved,"Browser request must persist to the real database");
    assert.equal(saved.variant_id,variantId);
    assert.ok(saved.request_message_id,"Request must link to a real message");
    assert.equal(await card.evaluate(node=>node.closest("[data-support-message-id]")?.getAttribute("data-support-message-id")),saved.request_message_id);
    assert.ok((await secondCustomer.rpc("support_order_additions_for_messages",{p_customer_id:buyer.id,p_message_ids:[saved.request_message_id]})).error,"Cross-customer message lookup must fail");
    addId=saved.id;
    request.p_id=addId;
    await customerPage.reload();
    await customerPage.locator('[data-testid="contact-support-chat"]').click();
    await card.getByText("Pending approval",{exact:true}).waitFor({timeout:20000});
    checked("customer mobile Add Item submits a real request and its pending card survives reload");
  } finally { await additionBrowser.close(); }
  assert.equal(data(await add(customer,"request",request),"retry addition").status,"pending");
  assert.equal(Number((await row("store_orders",amendId)).total),Number(amendBefore.total));
  assert.equal(await stock(),18);
  assert.ok((await add(customer,"approve",{p_id:addId})).error);
  assert.ok((await add(unverified,"approve",{p_id:addId})).error);
  await page.setViewportSize({width:1440,height:900});
  await page.goto("http://localhost:5173/dashboard/messages");
  await page.getByRole("button", {name:new RegExp(buyer.id.slice(0,8))}).click({timeout:60000});
  const additionCard = page.getByTestId("support-order-addition-card").filter({hasText:amendBefore.public_order_number});
  await additionCard.waitFor({state:"visible",timeout:20000});
  await additionCard.getByTestId("support-add-item-approve").click();
  await additionCard.getByTestId("support-add-item-confirm").click();
  await additionCard.getByText("Approved ✓",{exact:true}).waitFor({timeout:20000});
  const linked = data(await add(staff,"list"),"linked approval").find(row=>row.id===addId);
  assert.ok(linked.request_message_id && linked.decision_message_id);
  assert.equal(await additionCard.evaluate(node=>node.closest("[data-support-message-id]")?.getAttribute("data-support-message-id")),linked.request_message_id);
  await page.locator(`[data-support-message-id="${linked.decision_message_id}"]`).waitFor({timeout:20000});
  assert.equal(await page.locator(`[data-support-message-id="${linked.request_message_id}"]`).evaluate((node,id)=>Boolean(node.compareDocumentPosition(document.querySelector(`[data-support-message-id="${id}"]`)) & Node.DOCUMENT_POSITION_FOLLOWING),linked.decision_message_id),true,"Request stays in chronological order before approval");
  const decisions = await Promise.all([add(staff,"approve",{p_id:addId}),add(staff,"approve",{p_id:addId})]);
  for (const result of decisions) assert.equal(data(result,"idempotent approval").status,"approved");
  const amended = await row("store_orders",amendId);
  assert.equal(Number(amended.total),Number(amendBefore.total)+100);
  assert.equal(amended.version,amendBefore.version+1);
  const amendedLines = data(await admin.from("store_order_items").select("quantity,line_total").eq("order_id",amendId),"amended order lines");
  assert.equal(amendedLines.length,1);
  assert.equal(amendedLines[0].quantity,3);
  assert.equal(Number(amendedLines[0].line_total),300);
  assert.equal(await stock(),18,"Approval keeps existing soft reservation behavior");
  assert.equal(data(await add(customer,"list"),"customer approval status").find(x=>x.id===addId).status,"approved");
  await additionCard.getByText("Approved ✓",{exact:true}).waitFor({timeout:20000});
  assert.equal(await additionCard.getByTestId("support-add-item-approve").count(),0);
  await page.reload();
  await page.getByRole("button", {name:new RegExp(buyer.id.slice(0,8))}).click({timeout:60000});
  await additionCard.getByText("Approved ✓",{exact:true}).waitFor({timeout:20000});
  await page.getByTestId("support-profile-toggle").click();
  const amendedProfileOrder = page.getByTestId("support-account-order").filter({hasText:amendBefore.public_order_number});
  await amendedProfileOrder.getByTestId("support-order-added-history").waitFor({timeout:20000});
  await amendedProfileOrder.getByTestId("support-order-toggle").click();
  await amendedProfileOrder.getByTestId("support-order-item-added").getByText("Added via chat · +1",{exact:true}).waitFor({timeout:20000});
  await rpc(staff,"update_store_order_status",{p_order_id:amendId,p_status:"confirmed",p_expected_version:amended.version});
  assert.equal(await stock(),15,"Confirmation deducts amended quantity exactly once");
  const confirmedAmend = await row("store_orders",amendId);
  assert.ok(data(await add(customer,"orders"),"confirmed eligible orders").some(o=>o.order_id===amendId && o.status==="confirmed"));
  const confirmedRequest={...request,p_id:randomUUID(),p_expected_total:Number(confirmedAmend.total)};
  assert.ok((await add(secondCustomer,"request",confirmedRequest)).error);
  assert.equal(data(await add(customer,"request",confirmedRequest),"confirmed addition request").status,"pending");
  assert.equal(await stock(),15,"Customer request must not reserve inventory before approval");
  assert.ok((await add(customer,"approve",{p_id:confirmedRequest.p_id})).error);
  const confirmedDecisions=await Promise.all([1,2].map(()=>add(staff,"approve",{p_id:confirmedRequest.p_id})));
  for(const result of confirmedDecisions)assert.equal(data(result,"confirmed idempotent approval").status,"approved");
  assert.equal(await stock(),14,"Confirmed amendment reserves only the added unit once");
  const afterConfirmed=await row("store_orders",amendId);
  assert.equal(afterConfirmed.status,"confirmed");
  assert.equal(Number(afterConfirmed.total),Number(confirmedAmend.total)+100);
  assert.equal(afterConfirmed.version,confirmedAmend.version+1);
  const confirmedItems=data(await admin.from("store_order_items").select("quantity,line_total").eq("order_id",amendId),"confirmed amended lines");
  assert.equal(confirmedItems.length,1);assert.equal(confirmedItems[0].quantity,4);
  assert.equal(Number(confirmedItems[0].line_total),400);
  await rpc(staff,"update_store_order_status",{p_order_id:amendId,p_status:"cancelled",p_expected_version:afterConfirmed.version});
  assert.equal(await stock(),18,"Cancellation releases original and added reservations exactly once");
  assert.ok((await add(customer,"request",{...confirmedRequest,p_id:randomUUID(),p_expected_total:Number(afterConfirmed.total)})).error);
  assert.ok(!data(await add(customer,"orders"),"cancelled ineligible").some(o=>o.order_id===amendId));
  checked("chat additions: ownership, quoted prices, staff approval, concurrency, totals and stock lifecycle");

  const supplier = data(
    await staff
      .from("store_suppliers")
      .insert({ name: `${prefix} Supplier`, code: prefix, is_active: true })
      .select("id")
      .single(),
    "supplier",
  );
  const location = data(
    await admin
      .from("store_procurement_locations")
      .select("id")
      .eq("is_active", true)
      .limit(1)
      .single(),
    "location",
  );
  const poId = await rpc(staff, "create_store_purchase_order_v2", {
    p_supplier_id: supplier.id,
    p_location_id: location.id,
    p_po_number: prefix,
    p_currency: "USD",
    p_expected_at: null,
    p_discount_amount: 0,
    p_tax_amount: 0,
    p_shipping_amount: 0,
    p_exchange_rate: 1,
    p_notes: "Local acceptance",
    p_items: [
      { product_id: productId, variant_id: variantId, expected_quantity: 5, unit_cost: 20 },
    ],
  });
  await page.goto(`http://localhost:5173/dashboard/purchase-orders/${poId}`);
  const draftPo = await row("store_purchase_orders", poId);
  for (const [button, state] of [
    ["Submit for approval", "pending_approval"],
    ["Approve PO", "approved"],
    ["Issue PO", "ordered"],
  ]) {
    await page.getByRole("button", { name: button, exact: true }).click();
    await eventually(
      () => row("store_purchase_orders", poId),
      (po) => po.status === state,
      `PO ${state}`,
    );
    if (state === "pending_approval") {
      const pending = await row("store_purchase_orders", poId);
      assert.match(
        (
          await staff.rpc("approve_store_purchase_order_v2", {
            p_purchase_order_id: poId,
            p_expected_updated_at: draftPo.updated_at,
          })
        ).error?.message || "",
        /procurement_version_conflict/,
      );
      await verifiedStaff(editor, "editor", "editor");
      assert.match(
        (
          await editor.rpc("approve_store_purchase_order_v2", {
            p_purchase_order_id: poId,
            p_expected_updated_at: pending.updated_at,
          })
        ).error?.message || "",
        /dashboard admin required/,
      );
      await staff.from("store_purchase_orders").update({ status: "approved" }).eq("id", poId);
      assert.equal(
        (await row("store_purchase_orders", poId)).status,
        "pending_approval",
        "Direct writes must not bypass the lifecycle RPC",
      );
      checked(
        "pending PO locks retain version checks, admin-only approval and draft-only direct writes",
      );
    }
  }
  const poItem = data(
    await admin
      .from("store_purchase_order_items")
      .select("id")
      .eq("purchase_order_id", poId)
      .single(),
    "PO line",
  );
  const receiptId = await rpc(staff, "create_store_receiving", {
    p_purchase_order_id: poId,
    p_invoice_number: `${prefix}-invoice`,
    p_receiving_employee_label: "Acceptance staff",
    p_notes: null,
    p_lines: [
      {
        purchase_order_item_id: poItem.id,
        received_quantity: 3,
        damaged_quantity: 1,
        unit_cost: 20,
        overage_confirmed: false,
        overage_reason: null,
      },
    ],
  });
  assert.equal(await stock(), 18, "Draft receiving must not change stock");
  await page.goto(`http://localhost:5173/dashboard/receivings/${receiptId}`);
  await page.getByRole("button", { name: "Approve receiving", exact: true }).click();
  await eventually(
    () => row("store_receivings", receiptId),
    (r) => r.status === "approved",
    "receiving approval",
  );
  assert.equal(await stock(), 21, "Only three usable units enter stock; damaged unit does not");
  const approved = await row("store_receivings", receiptId);
  await staff.rpc("approve_store_receiving_v2", {
    p_receiving_id: receiptId,
    p_expected_updated_at: approved.updated_at,
  });
  assert.equal(await stock(), 21);
  assert.equal((await row("store_purchase_orders", poId)).status, "partially_received");
  checked(
    "staff browser approves and issues PO, approves receiving, excludes damage and prevents duplicate stock",
  );

  {
    // Scan receiving on a real PostgreSQL server with parallel connections. The
    // count is cleared at the end, so the figures checked below do not change.
    const scanOnce = (requestId) =>
      staff.rpc("receiving_scan", {
        p_po_id: poId,
        p_request_id: requestId,
        p_po_item_id: poItem.id,
      });
    const scanLine = async () =>
      (await rpc(staff, "receiving_scan_state", { p_po_id: poId })).lines[0];
    const { remaining } = await scanLine();
    assert.ok(remaining > 0);
    const oneScan = randomUUID();
    const sameScan = await Promise.all([1, 2, 3, 4].map(() => scanOnce(oneScan)));
    assert.equal(new Set(sameScan.map((r) => r.data?.scanId)).size, 1);
    assert.equal((await scanLine()).counted, 1, "Parallel retries of one scan count once");
    const parallel = await Promise.all(
      Array.from({ length: remaining + 4 }, () => scanOnce(randomUUID())),
    );
    assert.equal(parallel.filter((r) => r.data?.result === "accepted").length, remaining - 1);
    assert.equal(parallel.filter((r) => r.data?.result === "exceeds_remaining").length, 5);
    assert.equal((await scanLine()).counted, remaining, "Parallel scanners never pass the order");
    for (const outsider of [customer, anonymous])
      assert.ok((await outsider.rpc("receiving_scan_state", { p_po_id: poId })).error);
    await rpc(staff, "receiving_scan_reset", { p_po_id: poId });
    assert.equal((await scanLine()).counted, 0);
    assert.equal(await stock(), 21, "Scanning alone never changes stock");
    checked("parallel scan receiving counts each scan once and never exceeds the order");
  }

  {
    // Gifts, the 2% limit and stock levels on a real server. The draft is voided
    // and the product archived, so the figures checked below do not change.
    const giftProduct = data(
      await admin
        .from("store_products")
        .insert({ title: `${prefix} Gift`, handle: `${prefix}-gift`, status: "active" })
        .select("id")
        .single(),
      "gift product",
    );
    const giftVariant = data(
      await admin
        .from("store_product_variants")
        .insert({ product_id: giftProduct.id, title: "Default", sku: `${prefix}-GIFT` })
        .select("id")
        .single(),
      "gift variant",
    );
    const draftId = await rpc(staff, "create_store_receiving", {
      p_purchase_order_id: poId,
      p_invoice_number: `${prefix}-invoice-gift`,
      p_receiving_employee_label: null,
      p_notes: null,
      p_lines: [
        {
          purchase_order_item_id: poItem.id,
          received_quantity: 1,
          damaged_quantity: 0,
          rejected_quantity: 1,
          rejection_reason: "Box open",
          unit_cost: 21,
          overage_confirmed: false,
          overage_reason: null,
        },
      ],
    });
    const requestId = randomUUID();
    const gift = { code: `${prefix}-GIFT`, quantity: 2, reason: "Promotion" };
    const sameGift = await Promise.all(
      [1, 2, 3, 4].map(() =>
        staff.rpc("add_receiving_gift", {
          p_receiving_id: draftId,
          p_request_id: requestId,
          p_input: gift,
        }),
      ),
    );
    assert.deepEqual(sameGift.map((r) => r.error), [null, null, null, null]);
    assert.equal(new Set(sameGift.map((r) => r.data.id)).size, 1);
    const saved = data(
      await staff.from("store_receiving_gifts").select("id,quantity").eq("receiving_id", draftId),
      "staff read gifts",
    );
    assert.deepEqual(saved, [{ id: sameGift[0].data.id, quantity: 2 }]);
    assert.ok(
      (
        await staff.from("store_receiving_gifts").update({ quantity: 9 }).eq("id", saved[0].id)
      ).error,
      "Gifts are written only through their RPCs",
    );
    for (const outsider of [customer, anonymous]) {
      assert.ok(
        (
          await outsider.rpc("add_receiving_gift", {
            p_receiving_id: draftId,
            p_request_id: randomUUID(),
            p_input: gift,
          })
        ).error,
      );
      assert.equal((await outsider.from("store_receiving_gifts").select("id")).data?.length ?? 0, 0);
      assert.equal((await outsider.from("store_stock_levels").select("*")).data?.length ?? 0, 0);
    }
    // "staff" is an admin in this suite; the limit is for the editor role.
    const refused = await editor.rpc("approve_store_receiving_v2", {
      p_receiving_id: draftId,
      p_expected_updated_at: (await row("store_receivings", draftId)).updated_at,
    });
    assert.match(refused.error?.message ?? "", /price difference above 2%/);
    assert.equal(await stock(), 21, "A refused approval changes no stock");
    await rpc(staff, "set_stock_level", { p_variant_id: giftVariant.id, p_min: 2, p_max: 9 });
    assert.ok(
      (await staff.rpc("set_stock_level", { p_variant_id: giftVariant.id, p_min: 9, p_max: 2 })).error,
    );
    await rpc(staff, "remove_receiving_gift", { p_gift_id: saved[0].id });
    await rpc(staff, "void_store_receiving_v2", {
      p_receiving_id: draftId,
      p_expected_updated_at: (await row("store_receivings", draftId)).updated_at,
      p_reason: "Acceptance only",
    });
    // The audit log keeps products from being deleted.
    data(
      await admin.from("store_products").update({ status: "archived" }).eq("id", giftProduct.id),
      "gift cleanup",
    );
    checked("gifts are added once, the 2% limit holds for editors, and outsiders see neither");
  }


  // Verify brand completeness, weighted cost, procurement relationships and collection creation
  // through the actual staff browser and local database (never production).
  await page.goto("http://localhost:5173/dashboard/brands");
  await page.getByPlaceholder("Search brands, products or SKU").fill(prefix + " Brand");
  await page.locator("#brand-list").getByRole("button").filter({ hasText: prefix + " Brand" }).first().click();
  await page.locator("#brand-details").getByRole("heading", { name: prefix + " Brand", exact: true }).waitFor();
  const brandQuick = page.getByRole("navigation", { name: "Brand quick actions" });
  await brandQuick.getByRole("button", { name: "Stock & health", exact: true }).click();
  const insights = page.locator("#brand-insights");
  await insights.getByRole("heading", { name: /Brand completeness.*67%/ }).waitFor();
  const inventoryProduct = await row("store_products", productId);
  assert.ok(Number(inventoryProduct.average_cost) > 0, "receiving produces a known cost");
  const stockValue = "$" + (Number(inventoryProduct.stock_quantity) * Number(inventoryProduct.average_cost)).toLocaleString("en-US", { maximumFractionDigits: 2 });
  await insights.getByText(stockValue, { exact: true }).waitFor({ timeout: 20000 });
  await brandQuick.getByRole("button", { name: "Collections & suppliers", exact: true }).click();
  const relationships = page.locator("#brand-relationships");
  await relationships.locator("details[open]").waitFor();
  await relationships.getByText(prefix + " Supplier", { exact: true }).waitFor({ timeout: 20000 });
  await relationships.getByRole("button", { name: "Create collection", exact: true }).click();
  const brandCollectionDialog = page.getByRole("dialog");
  await brandCollectionDialog.getByRole("button", { name: "Create collection", exact: true }).click();
  const createdCollection = await eventually(
    async () => data(await admin.from("store_collections").select("*").eq("handle", prefix + "-brand-collection").maybeSingle(), "brand collection"),
    (collection) => Boolean(collection?.id),
    "brand collection created",
  );
  assert.equal(createdCollection.is_active, false);
  const collectionMembers = await eventually(
    async () => data(await admin.from("store_collection_products").select("product_id").eq("collection_id", createdCollection.id), "brand collection membership"),
    (members) => members.some((member) => member.product_id === productId),
    "brand collection product membership",
  );
  assert.deepEqual(collectionMembers.map((member) => member.product_id), [productId]);
  await page.waitForURL("**/dashboard/collections/" + createdCollection.id);
  assert.equal((await row("store_products", productId)).brand_id, brandFixture.id);
  assert.equal(await stock(), 21, "brand tools do not change physical inventory");
  checked("brand health, weighted stock value, supplier mapping, quick actions and hidden collection creation use real local data");

  // Exercise the actual rotation candidate only on the disposable local stack.
  // Keep this at the end so the v1 regression suite remains unchanged.
  const rotateCustomer = createClient(api.href, status.ANON_KEY, options);
  const rotateBuyer = await user(rotateCustomer, "rotation");
  const rotationMessage = (body) => ({ ...message(rotateBuyer.id, "customer", body), p_product_id: productId, p_variant_id: variantId });
  const readRotation = async () => data(await readProduct(rotateCustomer, rotateBuyer.id), "rotation history");
  const v1Text = prefix + " rotation v1 text";
  const v1Product = prefix + " rotation v1 product";
  data(await sendChat(rotateCustomer, rotateBuyer.id, "customer", v1Text), "v1 text");
  data(await sendProduct(rotateCustomer, rotationMessage(v1Product)), "v1 product");
  const oldHistory = await readRotation();
  assert.equal(oldHistory.length, 2);
  assert.ok(oldHistory.find(m => m.body === v1Product).product_context);
  const dbUrl = new URL(status.DB_URL);
  assert.ok(["postgresql:", "postgres:"].includes(dbUrl.protocol));
  assert.ok(["localhost", "127.0.0.1", "[::1]"].includes(dbUrl.hostname), "Never rotate a remote database in acceptance");
  const sql = postgres(dbUrl.href, { max: 1 });
  try {
    // The rollout flag defaults off. Test the supported V2 flow against the
    // same isolated Auth, PostgREST and PostgreSQL used by the legacy suite.
    const v2Customer = createClient(api.href, status.ANON_KEY, options);
    const v2Buyer = await user(v2Customer, "support-v2");
    const originalText = prefix + " V2 product question";
    data(await sendProduct(v2Customer, {
      ...message(v2Buyer.id, "customer", originalText), p_product_id: productId, p_variant_id: variantId,
    }), "original encrypted product inquiry");
    const [original] = data(await readProduct(v2Customer, v2Buyer.id), "original message");
    const v2Session = data(await v2Customer.auth.getSession(), "V2 browser session").session;
    const v2Browser = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, reducedMotion: "reduce" });
    await v2Browser.addInitScript((session) => {
      sessionStorage.setItem("sb-localhost-auth-token", JSON.stringify(session));
      localStorage.setItem("space-cell-language", "en");
    }, v2Session);
    await sql`update private.support_thread_settings set enabled = true`;
    try {
      const threadPage = await v2Browser.newPage();
      threadPage.on("pageerror", (error) => pageErrors.push(error.message));
      await threadPage.goto("http://localhost:5173/contact");
      await threadPage.locator('[data-testid="contact-support-chat"]').click();
      const source = threadPage.locator(`[data-support-message-id="${original.id}"]`);
      const draft = threadPage.getByTestId("support-message-input");
      const replyText = prefix + " V2 offline reply";
      await draft.fill(replyText);
      await threadPage.locator('[data-testid="support-thread-sync"][data-state="live"]').waitFor({ state: "attached", timeout: 20000 });
      await source.getByTestId("support-reply-quote").click();
      await threadPage.getByTestId("support-reply-preview").getByText(new RegExp(originalText)).waitFor();
      await threadPage.getByTestId("support-reply-cancel").click();
      assert.equal(await draft.inputValue(), replyText, "Cancel reply preserves the draft");
      await source.getByTestId("support-reply-quote").click();
      await v2Browser.setOffline(true);
      await threadPage.getByText("Offline", { exact: true }).waitFor();
      await threadPage.getByTestId("support-message-send").click();
      await threadPage.getByTestId("support-outbox-message").getByText("Waiting for connection").waitFor();
      await v2Browser.setOffline(false);
      const readV2 = () => rpc(v2Customer, "read_store_support_thread", { p_customer_id: v2Buyer.id });
      const delivered = await eventually(readV2, (thread) => thread.messages.some((row) => row.body === replyText), "queued reply committed after reconnect");
      const storedReply = delivered.messages.find((row) => row.body === replyText);
      assert.equal(storedReply.reply_to_message_id, original.id);
      assert.equal(storedReply.reply_preview.body, originalText);
      assert.ok(storedReply.reply_preview.product_title);
      assert.equal(storedReply.read_at, null);
      assert.equal(storedReply.delivered_at, null);
      const replay = {
        ...message(v2Buyer.id, "customer", replyText), p_viewer_id: v2Buyer.id,
        p_request_id: storedReply.client_request_id, p_reply_to_id: original.id,
      };
      const replayed = await Promise.all(Array.from({ length: 2 }, () => rpc(v2Customer, "send_store_support_thread_message", replay)));
      assert.deepEqual(replayed.map((result) => result.id), [storedReply.id, storedReply.id]);
      assert.equal((await readV2()).messages.filter((row) => row.body === replyText).length, 1);
      assert.equal(data(await customer.auth.getUser(), "active unrelated customer").user.id, buyer.id);
      assert.equal((await customer.rpc("read_store_support_thread", { p_customer_id: v2Buyer.id })).error?.code, "42501");
      assert.deepEqual(data(await customer.from("store_support_signals").select("revision").eq("customer_id", v2Buyer.id), "isolated signal visibility"), []);
      const authorizedSignal = data(await v2Customer.from("store_support_signals").select("revision").eq("customer_id", v2Buyer.id).single(), "owner signal visibility");
      assert.ok(Number(authorizedSignal.revision) > 0);
      await threadPage.locator('[data-testid="support-thread-sync"][data-state="live"]').waitFor({ state: "attached", timeout: 20000 });

      // Move the original out of the loaded window without changing its ID.
      await sql`
        insert into public.store_support_messages(customer_id,sender,body_ciphertext,created_at)
        select a.customer_id,'customer',extensions.pgp_sym_encrypt('Synthetic history ' || n,private.store_support_key()),
          a.created_at + (b.created_at - a.created_at) * (n / 60.0)
        from public.store_support_messages a cross join public.store_support_messages b
        cross join generate_series(1,55) n
        where a.id = ${original.id} and b.id = ${storedReply.id}
      `;
      await threadPage.getByText("Synthetic history 55", { exact: true }).waitFor({ timeout: 8000, state: "attached" });
      assert.equal(await source.count(), 0, "The original must be outside the current keyset window");
      await threadPage.locator(`[data-support-message-id="${storedReply.id}"]`).getByTestId("support-reply-message").getByRole("button").click();
      await threadPage.locator(`[data-support-message-id="${original.id}"][data-support-highlight="true"]`).waitFor();
      assert.equal(await threadPage.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
      checked("V2 real mobile browser: product reply, draft preservation, offline retry, idempotency and older-message jump");

      // Browser-only voice exercise. The media migration/scanner is not installed
      // on this disposable stack. Override availability ONLY in this test, and
      // never call the upload/publish RPC. Use Chromium's synthetic mic stream.
      await v2Browser.grantPermissions(["microphone"], {origin: "http://localhost:5173"});
      await threadPage.route("**/rest/v1/rpc/support_media_available", route => route.fulfill({json:true}));
      let attemptedUpload = false;
      await threadPage.route("**/rest/v1/rpc/queue_support_media", route => { attemptedUpload = true; return route.abort(); });
      await threadPage.reload();
      await threadPage.locator('[data-testid="contact-support-chat"]').click();
      await threadPage.getByTestId("support-tools-toggle").click();
      // Exercise the native capture input and preview using a synthetic photo.
      // Desktop Chromium cannot open a physical Android camera in CI.
      const camera=threadPage.getByTestId("support-camera-capture");
      await camera.waitFor({timeout:20000});
      assert.equal(await threadPage.getByTestId("support-camera-input").getAttribute("capture"),"environment");
      const chooserPromise=threadPage.waitForEvent("filechooser");
      await camera.click();
      const chooser=await chooserPromise;
      await chooser.setFiles({name:"camera-test.png",mimeType:"image/png",buffer:Buffer.from("iVBORw0KGgoAAAANSUhEUgAAACAAAAAYCAIAAAAUMWhjAAAAJklEQVR4nGPUSFnFQEvARFPTRy0YtWDUglELRi0YtWDUglELqAYA5B8BZpNAabUAAAAASUVORK5CYII=","base64")});
      const captured=threadPage.getByTestId("support-photo-preview");
      try {
        await captured.waitFor({timeout:15000});
        await eventually(() => captured.evaluate(img=>img.complete&&img.naturalWidth===32&&img.naturalHeight===24),value=>value===true,"camera photo decoded at expected dimensions");
      } catch(error) {
        throw new Error("Camera preview failed: "+JSON.stringify(await threadPage.getByRole("status").allTextContents()),{cause:error});
      }
      assert.equal(attemptedUpload,false,"Capturing a photo must not upload it without explicit confirmation");
      await threadPage.getByRole("button",{name:"Remove attachment",exact:true}).click();
      await captured.waitFor({state:"detached"});
      const record = threadPage.getByRole("button", {name:"Voice note", exact:true});
      await record.click({timeout:20000});
      const recorder = threadPage.getByTestId("support-voice-recording");
      try { await recorder.waitFor({timeout:15000}); }
      catch (error) {
        const mic = await threadPage.evaluate(() => ({
          secure: isSecureContext,
          mediaDevices: Boolean(navigator.mediaDevices?.getUserMedia),
          mime: typeof MediaRecorder !== "undefined" && MediaRecorder.isTypeSupported("audio/webm;codecs=opus"),
          policy: document.featurePolicy?.allowsFeature("microphone") ?? null,
        }));
        const notices = await threadPage.getByRole("status").allTextContents();
        throw new Error("Voice recorder did not start: " + JSON.stringify({mic,notices}), {cause:error});
      }
      await eventually(() => recorder.getByRole("status").innerText(), value => /^0:0[1-9]$/.test(value), "voice recording elapsed time");
      await recorder.getByRole("button", {name:"Pause",exact:true}).click();
      const pausedTime = await recorder.getByRole("status").innerText();
      await recorder.getByRole("button", {name:"Resume",exact:true}).waitFor();
      await threadPage.waitForTimeout(1100);
      assert.equal(await recorder.getByRole("status").innerText(), pausedTime, "Paused voice timer must not advance");
      await recorder.getByRole("button", {name:"Resume",exact:true}).click();
      await eventually(() => recorder.getByRole("status").innerText(), value => value !== pausedTime, "voice recording resumes its timer");
      await threadPage.getByRole("button", {name:"Stop",exact:true}).click();
      const voice = threadPage.getByTestId("support-voice-player");
      await voice.waitFor();
      const audio = voice.locator("audio");
      await audio.evaluate(element => element.play());
      assert.equal(await audio.evaluate(element => element.paused),false,"Recorded audio must really play under CSP");
      for (const rate of [1.5,2,1]) {
        await voice.getByTestId("support-voice-speed").click();
        assert.equal(await audio.evaluate(element => element.playbackRate),rate);
      }
      await threadPage.getByRole("button",{name:"Remove attachment",exact:true}).click();
      await voice.waitFor({state:"detached"});
      await record.click();
      await recorder.waitFor();
      await recorder.getByRole("button",{name:"Pause",exact:true}).click();
      await recorder.getByRole("button",{name:"Cancel recording",exact:true}).click();
      await recorder.waitFor({state:"detached"});
      assert.equal(await voice.count(),0);
      assert.equal(attemptedUpload,false);
      checked("voice browser controls with synthetic microphone: duration, pause/resume, preview, playback speed and cancel; no scanner or upload claimed");
    } finally {
      await sql`update private.support_thread_settings set enabled = false`;
      await v2Browser.close();
      await v2Customer.auth.signOut();
    }

    // Use a separate customer identity for tray pagination. The primary buyer has
    // already exhausted the real create-order rate limit during lifecycle/idempotency
    // coverage above; do not weaken that production limit just to seed a UI fixture.
    const trayCustomer = createClient(api.href, status.ANON_KEY, options);
    const trayBuyer = await user(trayCustomer, "support-tray-pagination");
    data(await sendChat(trayCustomer, trayBuyer.id, "customer", prefix + " tray pagination conversation"), "tray customer conversation");
    const traySession = data(await trayCustomer.auth.getSession(), "tray customer session").session;
    const trayPayload = {
      ...payload,
      idempotency_key: randomUUID(),
      customer: { ...payload.customer, name: prefix + " Tray Customer", email: trayBuyer.email, phone: "+96172" + String(parseInt(randomUUID().slice(0, 6), 16) % 1_000_000).padStart(6, "0") },
    };
    const trayOrderResult = await order(trayPayload, traySession.access_token);
    assert.equal(trayOrderResult.status, 201, JSON.stringify(trayOrderResult.body));
    const trayOrderId = trayOrderResult.body.order.order_id;
    const trayOrderRow = await row("store_orders", trayOrderId);
    const fixtureIds = Array.from({length:6}, () => randomUUID());
    try {
      for (const id of fixtureIds) await sql`
        insert into private.support_order_additions(id,customer_id,order_id,product_id,variant_id,title,variant_title,currency,unit_price,quantity,order_version,previous_total)
        select ${id},${trayBuyer.id},${trayOrderId},product_id,variant_id,title,variant_title,currency,unit_price,quantity,${trayOrderRow.version},${trayOrderRow.total}
        from private.support_order_additions where id=${addId}
      `;
      await page.goto("http://localhost:5173/dashboard/messages");
      await page.getByRole("button",{name:new RegExp(trayBuyer.id.slice(0,8))}).click({timeout:60000});
      await page.getByRole("button",{name:"Pending additions",exact:true}).click();
      const tray = page.getByTestId("support-order-additions");
      await tray.waitFor({timeout:20000});
      assert.equal(await tray.getByTestId("support-order-addition-card").filter({hasText:"Pending approval"}).count(),5);
      assert.equal(await tray.getByTestId("support-order-addition-card").filter({hasText:"Approved ✓"}).count(),0);
      assert.equal(await tray.evaluate(node => Boolean(node.closest('[role="log"]'))),false,"Explicit pending actions are separate from chronological messages");
      await tray.getByTestId("support-additions-show-more").click();
      assert.equal(await tray.getByTestId("support-order-addition-card").filter({hasText:"Pending approval"}).count(),6);
      assert.equal(await tray.getByTestId("support-order-addition-card").filter({hasText:"Approved ✓"}).count(),0);
      assert.equal(await tray.getByTestId("support-additions-show-more").count(),0);
      checked("order addition tray pagination uses a separate eligible order and real authorized database rows");
    } finally {
      for (const id of fixtureIds) await sql`delete from private.support_order_additions where id=${id}`;
    }

    const candidate = readFileSync(join(root, "docs/support-chat-key-rotation-candidate.sql"), "utf8");
    await sql.unsafe(candidate).simple();
    assert.deepEqual(await readRotation(), oldHistory, "Legacy text and product context survive activation");
    const versions = async () => data(await admin.from("store_support_messages").select("id,key_version,body_ciphertext,context_ciphertext,created_at").eq("customer_id", rotateBuyer.id), "stored versions");
    assert.ok((await versions()).every(m => m.key_version === 1));
    const v2Text = prefix + " rotation v2 text";
    const v2Product = prefix + " rotation v2 product";
    data(await sendChat(rotateCustomer, rotateBuyer.id, "customer", v2Text), "v2 text");
    data(await sendProduct(rotateCustomer, rotationMessage(v2Product)), "v2 product");
    data(await sendChat(staff, rotateBuyer.id, "support", prefix + " rotation staff reply"), "v2 staff reply");
    const before = await readRotation();
    assert.equal(before.length, 5);
    assert.ok(before.some(m => m.body === v2Product && m.product_context?.product_id === productId));
    assert.deepEqual((await versions()).map(m => m.key_version).sort(), [1, 1, 2, 2, 2]);
    assert.ok((await rpc(staff, "list_store_support_inbox")).some(m => m.customer_id === rotateBuyer.id && m.sender === "support"));
    assert.ok((await readProduct(secondCustomer, rotateBuyer.id)).error);
    assert.ok((await readProduct(unverified, rotateBuyer.id)).error);
    assert.ok((await readProduct(anonymous, rotateBuyer.id)).error);
    assert.ok((await sendChat(secondCustomer, rotateBuyer.id, "customer", "cross-account")).error);
    assert.ok((await sendChat(rotateCustomer, rotateBuyer.id, "support", "spoofed")).error);
    assert.ok((await rotateCustomer.from("store_support_messages").select("body_ciphertext")).error);
    const permissions = await sql`select r.rolname, f.signature, has_function_privilege(r.rolname, f.signature, 'EXECUTE') as allowed from pg_roles r cross join (values ('private.store_support_key(integer)'), ('private.store_support_active_key_version()'), ('private.rotate_store_support_key()'), ('private.rekey_store_support_messages(integer)')) f(signature) where r.rolname in ('anon','authenticated','service_role')`;
    assert.equal(permissions.length, 12);
    assert.ok(permissions.every(p => !p.allowed));
    const [{ version }] = await sql`select private.rotate_store_support_key() as version`;
    assert.equal(version, 3);
    const v3Text = prefix + " rotation v3 text";
    data(await sendChat(rotateCustomer, rotateBuyer.id, "customer", v3Text), "v3 text");
    const expected = await readRotation();
    const rawBefore = await versions();
    assert.deepEqual(rawBefore.map(m => m.key_version).sort(), [1, 1, 2, 2, 2, 3]);
    await assert.rejects(sql`select private.rekey_store_support_messages(0)`);
    let processed = 0;
    for (let i = 0; i < 100; i++) {
      const [{ changed }] = await sql`select private.rekey_store_support_messages(2) as changed`;
      assert.ok(changed >= 0 && changed <= 2);
      processed += changed;
      if (changed === 0) break;
    }
    assert.ok(processed >= 5);
    const [{ remaining }] = await sql`select count(*)::int as remaining from public.store_support_messages where key_version <> 3`;
    assert.equal(remaining, 0);
    assert.deepEqual(await readRotation(), expected, "All versions round-trip after bounded rekey");
    const rawAfter = await versions();
    for (const original of rawBefore) {
      const updated = rawAfter.find(m => m.id === original.id);
      assert.equal(updated.created_at, original.created_at);
      assert.equal(updated.key_version, 3);
      if (original.key_version !== 3) {
        assert.notEqual(updated.body_ciphertext, original.body_ciphertext);
        if (original.context_ciphertext) assert.notEqual(updated.context_ciphertext, original.context_ciphertext);
      }
    }
    const [{ retained }] = await sql`select count(*)::int as retained from vault.secrets where name in ('space_call_support_chat_v1','space_call_support_chat_v2','space_call_support_chat_v3')`;
    assert.equal(retained, 3);
    checked("real local PostgreSQL + Vault: v1/v2/v3 message and product encryption, private ACLs, history preservation, and bounded rekey");

    await sql.unsafe(readFileSync(join(root, "docs/support-chat-service-role-hardening.sql"), "utf8")).simple();
    const directAccess = await sql`select r.rolname, has_table_privilege(r.rolname, 'public.store_support_messages', 'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER') as allowed from pg_roles r where r.rolname in ('anon','authenticated','service_role')`;
    assert.equal(directAccess.length, 3);
    assert.ok(directAccess.every(role => !role.allowed));
    assert.ok((await admin.from("store_support_messages").select("body_ciphertext")).error, "service role cannot export encrypted messages directly");
    assert.deepEqual(await readRotation(), expected, "Authorized RPC remains readable after service role restriction");
    data(await sendChat(staff, rotateBuyer.id, "support", prefix + " restricted service role"), "staff reply through existing RPC");
    assert.ok((await readRotation()).some(m => m.body === prefix + " restricted service role"));
    checked("service role cannot directly access message table; authenticated customer and staff RPCs still work");

    // Install only in this disposable database, AFTER versioned encryption.
    // The scanner verdict below exercises the service-role protocol, not malware detection.
    await sql.unsafe(readFileSync(join(root, "docs/support-media-migration-candidate.sql"), "utf8")).simple();
    await sql`notify pgrst, 'reload schema'`;
    const mediaCustomer = createClient(api.href,status.ANON_KEY,options);
    const mediaBuyer = await user(mediaCustomer,"support-media");
    const owner = mediaBuyer.id;
    const mediaCall = (actor,name,extra={}) => actor.rpc(name,{p_customer_id:owner,p_sender:"customer",...extra});
    const cleanPng = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jX1sAAAAASUVORK5CYII=","base64");
    const payloadMedia = {p_mime:"image/png",p_base64:cleanPng.toString("base64")};
    try {
      await eventually(() => mediaCustomer.rpc("support_media_available"), r => !r.error && r.data === false,"media API installed and disabled");
      assert.ok((await mediaCall(mediaCustomer,"queue_support_media",payloadMedia)).error);
      assert.ok((await mediaCustomer.rpc("support_media_scanner_heartbeat")).error);
      assert.ok((await mediaCustomer.rpc("list_pending_support_media")).error);
      await rpc(admin,"support_media_scanner_heartbeat");
      assert.equal(await rpc(mediaCustomer,"support_media_available"),false,"heartbeat cannot activate uploads");
      // Operator activation only in isolated acceptance, not production.
      await sql`update private.store_support_media_config set scanner_ready=true where singleton`;
      assert.equal(await rpc(mediaCustomer,"support_media_available"),true);
      assert.ok((await mediaCall(secondCustomer,"queue_support_media",payloadMedia)).error);
      assert.ok((await mediaCall(mediaCustomer,"queue_support_media",{...payloadMedia,p_base64:Buffer.from("not a PNG image").toString("base64")})).error);
      const queuedMedia = data(await mediaCall(mediaCustomer,"queue_support_media",payloadMedia),"queue image");
      assert.equal(data(await mediaCall(mediaCustomer,"resume_support_media"),"restore own queue"),queuedMedia);
      assert.ok((await mediaCall(secondCustomer,"resume_support_media")).error,"cannot restore another customer queue");
      assert.equal(data(await mediaCall(staff,"resume_support_media",{p_sender:"support"}),"staff separate queue"),null);
      const [rawMedia] = await sql`select key_version, encrypted_bytes, size_bytes from private.store_support_media where id=${queuedMedia}`;
      assert.equal(rawMedia.key_version,3);
      assert.equal(rawMedia.size_bytes,cleanPng.length);
      assert.notDeepEqual(rawMedia.encrypted_bytes,cleanPng);
      assert.ok((await mediaCall(mediaCustomer,"publish_support_media",{p_id:queuedMedia})).error,"pending item cannot publish");
      assert.ok((await mediaCustomer.rpc("finish_support_media_scan",{p_id:queuedMedia,p_clean:true})).error);
      assert.ok((await mediaCustomer.rpc("scan_support_media_item",{p_id:queuedMedia})).error);
      const scannerItem = await rpc(admin,"scan_support_media_item",{p_id:queuedMedia});
      assert.deepEqual(Buffer.from(scannerItem.base64,"base64"),cleanPng);
      const [{version:mediaVersion}] = await sql`select private.rotate_store_support_key() as version`;
      assert.equal(mediaVersion,4);
      await rpc(admin,"finish_support_media_scan",{p_id:queuedMedia,p_clean:true});
      const published = await Promise.all([1,2].map(()=>mediaCall(mediaCustomer,"publish_support_media",{p_id:queuedMedia})));
      const mediaId = data(published[0],"publish approved image");
      assert.equal(data(published[1],"idempotent publication"),mediaId);
      assert.equal(data(await mediaCall(mediaCustomer,"resume_support_media"),"published queue cleared"),null);
      const downloaded = data(await mediaCall(mediaCustomer,"read_support_media",{p_message_id:mediaId}),"read approved image");
      assert.deepEqual(Buffer.from(downloaded.base64,"base64"),cleanPng);
      assert.ok((await mediaCall(secondCustomer,"read_support_media",{p_message_id:mediaId})).error);
      assert.ok((await mediaCall(unverified,"read_support_media",{p_sender:"support",p_message_id:mediaId})).error);
      const [storedLabel] = await sql`select key_version from public.store_support_messages where id=${mediaId}`;
      assert.equal(storedLabel.key_version,4);
      const metadata = data(await mediaCall(staff,"list_support_media_metadata",{p_sender:"support",p_message_ids:[mediaId]}),"staff metadata");
      assert.equal(metadata[0].size_bytes,cleanPng.length);
      const staffRead = data(await mediaCall(staff,"read_support_media",{p_sender:"support",p_message_id:mediaId}),"staff read");
      assert.deepEqual(Buffer.from(staffRead.base64,"base64"),cleanPng);
      const rejectedId = data(await mediaCall(mediaCustomer,"queue_support_media",payloadMedia),"queue for reject");
      await rpc(admin,"finish_support_media_scan",{p_id:rejectedId,p_clean:false});
      assert.ok((await mediaCall(mediaCustomer,"publish_support_media",{p_id:rejectedId})).error);
      const [rejected] = await sql`select state, octet_length(encrypted_bytes)::int as bytes from private.store_support_media where id=${rejectedId}`;
      assert.deepEqual(rejected,{state:"rejected",bytes:0});
      await sql`update private.store_support_media_config set scanner_heartbeat_at=now()-interval '6 minutes' where singleton`;
      assert.equal(await rpc(mediaCustomer,"support_media_available"),false);
      assert.ok((await mediaCall(mediaCustomer,"queue_support_media",payloadMedia)).error);
      assert.equal(data(await mediaCall(mediaCustomer,"publish_support_media",{p_id:queuedMedia}),"retry already published during outage"),mediaId);
      checked("media versioned ciphertext, real database ACLs, quarantine, scanner-role protocol, key rotation, atomic publication and stale-heartbeat fail-closed (verdict simulated)");
    } finally {
      await sql`update private.store_support_media_config set scanner_ready=false where singleton`;
      await mediaCustomer.auth.signOut();
    }

  } finally {
    await sql.end();
    await rotateCustomer.auth.signOut();
  }

  assert.deepEqual(pageErrors, []);
  console.log(
    JSON.stringify({
      passed: checks,
      browserErrors: pageErrors,
      backend: "local Supabase Auth + PostgREST + PostgreSQL and production create-order handler",
      productionWrites: false,
    }),
  );
} finally {
  await browser?.close();
  for (const child of children.reverse()) {
    try {
      process.kill(-child.pid, "SIGTERM");
    } catch {
      /* service already stopped */
    }
  }
  await staff.auth.signOut();
  await editor.auth.signOut();
  await customer.auth.signOut();
}