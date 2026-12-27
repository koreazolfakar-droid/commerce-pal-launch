/**
 * Every support chat message is sent through here, and only this opens and seals chat content.
 *
 * The master key is a secret of this Worker; the database holds only sealed values and wrapped
 * chat keys. Every database call uses the caller's own token, so the database decides who may
 * read or write, and carries this Worker's proof (support-gateway-proof.server.ts), so the same
 * account cannot make that call without the Worker. Never log message text, tokens or keys here.
 */
import {
  fromBase64,
  MASTER_KEY_SECRETS,
  masterKeyId,
  openText,
  parseMasterKey,
  sealText,
  toBase64,
  unwrapChatKey,
  wrapChatKey,
  type SealPlace,
} from "../lib/supportSeal.ts";
import { deriveProofKey, signProof } from "./support-gateway-proof.server.ts";

export const SUPPORT_CHAT_GATEWAY_PATH = "/api/support-chat";
const MAX_TEXT = 2000;
const MAX_NOTE = 1000;
const MAX_OPEN = 200;
/** Requests per address and minute: many customers of one mobile network share an address. */
const LIMITS = { read: 300, write: 120, admin: 240 };
/** Batches of older content that turning on, or changing the key, moves by itself. */
const ENABLE_ROUNDS = 3;
/** The database's words for an account without the right, not for a blocked customer. */
const NO_RIGHT = /access denied|(admin|staff) required/i;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

type Json = Record<string, unknown>;
type WrappedKey = { id: string; wrapped: string; master_id: string; old: boolean };
type SealedMessage = {
  id: string;
  customer: string;
  sender: string;
  created_at: string;
  ref: string;
  key: string;
  body: string;
  context: string | null;
};
/** The master keys at this Worker by fingerprint, and the secrets that hold them. */
type Keyring = { keys: Map<string, Uint8Array>; slots: { name: string; id: string }[] };
type Database = {
  /** A public function, as the page itself could call it. */
  rpc: <T>(name: string, args: Json) => Promise<T>;
  /** An operation that the database accepts only with this Worker's proof. */
  run: <T>(action: string, payload: Json) => Promise<T>;
};
type ChatKey = { id: string; raw: Uint8Array };
type Unsealed = {
  id: string;
  customer: string;
  sender: string;
  ref: string;
  body: string;
  context: string | null;
};
type Message = {
  customer: string;
  sender: "customer" | "support";
  viewer: string;
  request: string | null;
  reply: string | null;
  product: string | null;
  variant: string | null;
  body: string;
};
type Sent = { id: string | null; created_at: string | null };
export type SupportChatLimiter = (
  scope: string,
  limit: number,
) => Promise<{ allowed: boolean; retryAfter: number; unavailable?: boolean }>;

class GatewayError extends Error {
  readonly status: number;
  readonly code: string;
  readonly retryAfter?: number;
  constructor(status: number, code: string, message: string, retryAfter?: number) {
    super(message);
    this.status = status;
    this.code = code;
    this.retryAfter = retryAfter;
  }
}

const invalid = (message = "Invalid support chat request") =>
  new GatewayError(400, "22023", message);

function setting(env: unknown, name: string): string {
  const value = env && typeof env === "object" ? (env as Json)[name] : undefined;
  if (typeof value === "string" && value.trim()) return value.trim();
  return (typeof process !== "undefined" ? process.env[name]?.trim() : "") || "";
}

/**
 * Null when the Worker has no usable key: turning protection off must work then as well.
 * Which key is in use is the database's decision, so a new key can wait next to the old one.
 */
async function loadKeyring(env: unknown): Promise<Keyring | null> {
  const keys = new Map<string, Uint8Array>();
  const slots: Keyring["slots"] = [];
  for (const name of MASTER_KEY_SECRETS) {
    try {
      const master = parseMasterKey(setting(env, name));
      const id = await masterKeyId(master);
      keys.set(id, master);
      slots.push({ name, id });
    } catch {
      // Missing or not a key.
    }
  }
  return slots.length ? { keys, slots } : null;
}

/** The account in the token. The database verifies the signature; this only refuses early. */
function caller(authorization: string): string {
  try {
    const part = authorization.split(".")[1].replace(/-/g, "+").replace(/_/g, "/");
    const claims = JSON.parse(atob(part)) as Json;
    if (
      claims.role === "authenticated" &&
      claims.is_anonymous !== true &&
      typeof claims.exp === "number" &&
      claims.exp * 1000 > Date.now()
    )
      return uuid(claims.sub);
  } catch {
    // Refused below.
  }
  throw new GatewayError(401, "42501", "Sign-in required");
}

function database(env: unknown, authorization: string, user: string, send: typeof fetch): Database {
  const url = setting(env, "SUPABASE_URL").replace(/\/$/, "");
  const key = setting(env, "SUPABASE_PUBLISHABLE_KEY") || setting(env, "SUPABASE_ANON_KEY");
  const serviceKey = setting(env, "SUPABASE_SERVICE_ROLE_KEY");
  if (!url || !key) throw new GatewayError(503, "SEAL_CONFIG", "Support chat is not configured");

  async function post<T>(name: string, args: Json, headers: Record<string, string>): Promise<T> {
    let response: Response;
    let text: string;
    try {
      response = await send(`${url}/rest/v1/rpc/${name}`, {
        method: "POST",
        headers: { ...headers, "content-type": "application/json" },
        body: JSON.stringify(args),
        signal: AbortSignal.timeout(10_000),
      });
      text = await response.text();
    } catch {
      throw new GatewayError(503, "SEAL_DATABASE", "Support chat database is unavailable");
    }
    let data: unknown = null;
    try {
      data = text ? JSON.parse(text) : null;
    } catch {
      throw new GatewayError(502, "SEAL_DATABASE", "Unexpected database response");
    }
    if (!response.ok) {
      const error = (data ?? {}) as { code?: unknown; message?: unknown };
      throw new GatewayError(
        response.status,
        String(error.code ?? ""),
        String(error.message ?? "Database error"),
      );
    }
    return data as T;
  }

  const rpc = <T>(name: string, args: Json) => post<T>(name, args, { apikey: key, authorization });
  const untrusted = () =>
    new GatewayError(503, "SEAL_PROOF", "The database does not accept this server");

  async function run<T>(action: string, payload: Json): Promise<T> {
    if (!serviceKey) throw untrusted();
    const proofKey = await deriveProofKey(serviceKey);
    const attempt = async () =>
      rpc<T>("support_gateway", await signProof(proofKey, user, action, JSON.stringify(payload)));
    const refused = (error: unknown) => error instanceof GatewayError && error.code === "28000";
    try {
      return await attempt();
    } catch (error) {
      if (!refused(error)) throw error;
    }
    // First use, or the service key was changed: register this Worker's key, then try once more.
    try {
      await post(
        "support_gateway_register",
        { p_key: proofKey },
        {
          apikey: serviceKey,
          // Keys of the newer kind are not tokens.
          ...(serviceKey.startsWith("sb_") ? {} : { authorization: `Bearer ${serviceKey}` }),
        },
      );
    } catch (error) {
      // A wrong service key: the caller did nothing wrong and must not be asked to sign in.
      if (error instanceof GatewayError && [401, 403].includes(error.status)) throw untrusted();
      throw error;
    }
    try {
      return await attempt();
    } catch (error) {
      throw refused(error) ? untrusted() : error;
    }
  }
  return { rpc, run };
}

function uuid(value: unknown): string {
  if (typeof value !== "string" || !UUID.test(value)) throw invalid();
  return value.toLowerCase();
}
const optionalUuid = (value: unknown) => (value == null ? null : uuid(value));

function uuids(value: unknown): string[] {
  if (value == null) return [];
  if (!Array.isArray(value) || value.length > MAX_OPEN) throw invalid();
  return value.map(uuid);
}

function needKeys(keyring: Keyring | null): Keyring {
  if (!keyring) throw new GatewayError(503, "SEAL_NO_KEY", "Support chat key is not configured");
  return keyring;
}

async function unwrap(keyring: Keyring, key: WrappedKey, customer: string) {
  const master = keyring.keys.get(key.master_id);
  if (!master) throw new GatewayError(503, "SEAL_NO_KEY", "Support chat key is not configured");
  return unwrapChatKey(master, fromBase64(key.wrapped), { customer, keyId: key.id });
}

/**
 * The chat's key for new content, or null while protection is off. A new one is added when there
 * is none, when it is 30 days old, or when it does not open here. The last case is only for a
 * Worker that has the confirmed master key: a missing or wrong master key replaces nothing.
 */
async function writingKey(
  db: Database,
  keyring: Keyring | null,
  customer: string,
  sender: string,
  upkeep = false,
): Promise<ChatKey | null> {
  const state = await db.run<{
    enabled: boolean;
    master_id: string | null;
    key: WrappedKey | null;
  }>("key", { customer, sender, upkeep });
  if (!state.enabled) return null;
  const ring = needKeys(keyring);
  const latest = state.key;
  if (latest && !latest.old) {
    const raw = await unwrap(ring, latest, customer).catch(() => null);
    if (raw) return { id: latest.id, raw };
  }
  const master = ring.keys.get(state.master_id ?? "");
  if (!master) throw new GatewayError(503, "SEAL_NO_KEY", "Support chat key is not configured");
  const id = crypto.randomUUID();
  const fresh = crypto.getRandomValues(new Uint8Array(32));
  // Someone else may have added one first: use whichever key the database kept.
  const kept = await db.run<WrappedKey>("key_add", {
    customer,
    sender,
    id,
    wrapped: toBase64(await wrapChatKey(master, fresh, { customer, keyId: id })),
    master_id: state.master_id,
    replaces: latest?.id ?? null,
  });
  return { id: kept.id, raw: await unwrap(ring, kept, customer) };
}

/** Protection can be switched between asking for the key and saving: then ask again. */
async function withWritingKey<T>(
  db: Database,
  keyring: Keyring | null,
  customer: string,
  sender: string,
  write: (key: ChatKey | null) => Promise<T>,
): Promise<T> {
  for (let attempt = 1; ; attempt++) {
    try {
      return await write(await writingKey(db, keyring, customer, sender));
    } catch (error) {
      const switched =
        error instanceof GatewayError &&
        error.code === "55000" &&
        /^(Sealed support chat (required|is off)|Support chat master key mismatch)/.test(
          error.message,
        );
      if (!switched || attempt === 3) throw error;
    }
  }
}

/** The sealed form of a message that the database holds in its own encryption. */
async function sealStored(key: ChatKey, message: Unsealed) {
  const seal = async (text: string, field: SealPlace["field"]) => {
    const { customer, sender, ref } = message;
    const place = { customer, sender, ref, field, keyId: key.id };
    const value = await sealText(key.raw, text, place);
    // The old copy is replaced next, so prove first that the new one opens.
    if ((await openText(key.raw, value, place)) !== text) throw new Error("Seal mismatch");
    return toBase64(value);
  };
  return {
    id: message.id,
    key: key.id,
    body: await seal(message.body, "body"),
    context: message.context === null ? null : await seal(message.context, "context"),
  };
}

async function openMessages(db: Database, keyring: Keyring | null, input: Json) {
  const messages = uuids(input.messages);
  const latest = uuids(input.latest);
  const purpose = input.purpose === "search" ? "search" : "open";
  const total = messages.length + latest.length;
  if (total < 1 || total > MAX_OPEN) throw invalid();
  const ring = needKeys(keyring);
  const found = await db.run<{ messages: SealedMessage[]; keys: WrappedKey[] }>("open", {
    messages,
    latest,
    purpose,
  });
  const wrapped = new Map(found.keys.map((key) => [key.id, key]));
  const opened = new Map<string, Promise<Uint8Array>>();
  const chatKey = (message: SealedMessage) => {
    let raw = opened.get(message.key);
    if (!raw) {
      const key = wrapped.get(message.key);
      raw = key ? unwrap(ring, key, message.customer) : Promise.reject(new Error("Missing key"));
      opened.set(message.key, raw);
    }
    return raw;
  };
  return {
    messages: await Promise.all(
      found.messages.map(async (message) => {
        const { id, customer, created_at } = message;
        const place = (field: SealPlace["field"]): SealPlace => ({
          customer,
          sender: message.sender,
          ref: message.ref,
          field,
          keyId: message.key,
        });
        try {
          const raw = await chatKey(message);
          const body = await openText(raw, fromBase64(message.body), place("body"));
          const context = message.context
            ? JSON.parse(await openText(raw, fromBase64(message.context), place("context")))
            : null;
          return { id, customer, created_at, body, context };
        } catch {
          // One damaged message must not hide the others.
          return { id, customer, created_at, failed: true };
        }
      }),
    ),
  };
}

async function deliver(db: Database, keyring: Keyring | null, message: Message): Promise<Sent> {
  const { customer, sender, viewer, reply, product, variant, body } = message;
  const request = message.request ?? crypto.randomUUID();
  return withWritingKey(db, keyring, customer, sender, async (key) => {
    if (!key) {
      const text = { p_customer_id: customer, p_sender: sender, p_body: body };
      const item = { p_product_id: product, p_variant_id: variant };
      if (message.request)
        return db.rpc<Sent>("send_store_support_thread_message", {
          ...text,
          ...item,
          p_viewer_id: viewer,
          p_request_id: request,
          p_reply_to_id: reply,
        });
      if (product) await db.rpc("send_store_support_product", { ...text, ...item });
      else await db.rpc("send_store_support_message", text);
      return { id: null, created_at: null };
    }
    // Prices and stock come from the catalog, never from the page.
    const context = product ? await db.run<Json>("product", { product, variant }) : null;
    const place = { customer, sender, ref: request, keyId: key.id };
    return db.run<Sent>("send", {
      customer,
      sender,
      viewer,
      request,
      reply,
      key: key.id,
      body: toBase64(await sealText(key.raw, body, { ...place, field: "body" })),
      context: context
        ? toBase64(await sealText(key.raw, JSON.stringify(context), { ...place, field: "context" }))
        : null,
    });
  });
}

function sendMessage(db: Database, keyring: Keyring | null, input: Json) {
  const { sender } = input;
  if (sender !== "customer" && sender !== "support") throw invalid();
  const message: Message = {
    customer: uuid(input.customer),
    sender,
    viewer: uuid(input.viewer),
    request: optionalUuid(input.request),
    reply: optionalUuid(input.reply),
    product: optionalUuid(input.product),
    variant: optionalUuid(input.variant),
    body: typeof input.body === "string" ? input.body.trim() : "",
  };
  if (!message.body || [...message.body].length > MAX_TEXT)
    throw invalid("Invalid support message length");
  if (message.variant && !message.product) throw invalid("Product or variant unavailable");
  return deliver(db, keyring, message);
}

async function sendOrderStatus(db: Database, keyring: Keyring | null, user: string, input: Json) {
  const customer = uuid(input.customer);
  const body = await db.run<string>("order_text", {
    customer,
    number: typeof input.number === "string" ? input.number : "",
    ar: input.ar === true,
  });
  return deliver(db, keyring, {
    customer,
    sender: "support",
    viewer: user,
    request: null,
    reply: null,
    product: null,
    variant: null,
    body,
  });
}

/** An item request or a decision about one: an order change with a message about it. */
async function orderAddition(db: Database, keyring: Keyring | null, input: Json) {
  const { operation } = input;
  if (operation !== "request" && operation !== "approve" && operation !== "reject")
    throw invalid("Invalid addition action");
  const customer = uuid(input.customer);
  const sender = operation === "request" ? "customer" : "support";
  // Without a usable key this stops here, before the order is touched.
  let key = await writingKey(db, keyring, customer, sender);
  const { result, notice } = await db.run<{ result: Json; notice: Unsealed | null }>("addition", {
    customer,
    operation,
    id: uuid(input.id),
    order: optionalUuid(input.order),
    variant: optionalUuid(input.variant),
    quantity: input.quantity ?? null,
    price: input.price ?? null,
    total: input.total ?? null,
  });
  if (notice) {
    try {
      key ??= await writingKey(db, keyring, customer, sender);
      if (key)
        await db.run("notice_save", { customer, sender, message: await sealStored(key, notice) });
    } catch (error) {
      // The order has changed, so the page must hear that. The upkeep seals the notice later.
      console.error("[support-chat] notice left", error instanceof Error ? error.name : "unknown");
    }
  }
  return { result };
}

async function chatNote(db: Database, keyring: Keyring | null, input: Json) {
  const customer = uuid(input.customer);
  const place = (keyId: string): SealPlace => ({
    customer,
    sender: "support",
    ref: "note",
    field: "note",
    keyId,
  });
  if (input.note !== undefined) {
    if (typeof input.note !== "string" || [...input.note].length > MAX_NOTE)
      throw invalid("Invalid note");
    const text = input.note.trim() ? input.note : "";
    await withWritingKey(db, keyring, customer, "support", async (key) =>
      key
        ? db.run("note_write", {
            customer,
            note: text ? toBase64(await sealText(key.raw, text, place(key.id))) : null,
            key: text ? key.id : null,
          })
        : db.rpc("support_inbox_action", {
            p_customer_id: customer,
            p_action: "note",
            p_value: text,
          }),
    );
    return { note: text };
  }
  const saved = await db.run<{ note: string; key: WrappedKey } | null>("note_read", { customer });
  if (!saved) return { note: "" };
  const raw = await unwrap(needKeys(keyring), saved.key, customer);
  return { note: await openText(raw, fromBase64(saved.note), place(saved.key.id)) };
}

/** The database's state, and how many chat keys need a master key that is not here. */
async function chatStatus(db: Database, keyring: Keyring | null) {
  const { masters, ...status } = await db.run<
    Json & { master_id: string | null; masters: Record<string, number> }
  >("status", {});
  const missing = Object.entries(masters).filter(([master]) => !keyring?.keys.has(master));
  const inUse = status.master_id && keyring?.keys.has(status.master_id) ? status.master_id : null;
  return {
    ...status,
    worker_key: inUse ?? keyring?.slots[0].id ?? null,
    missing_keys: missing.reduce((sum, [, count]) => sum + count, 0),
    slots: (keyring?.slots ?? []).map((slot) => ({ ...slot, chats: masters[slot.id] ?? 0 })),
  };
}

async function enable(db: Database, keyring: Keyring | null, input: Json) {
  if (input.enabled === false) {
    await db.run("enable", { enabled: false, master_id: null });
    return { ok: true };
  }
  const ring = needKeys(keyring);
  // The page computed this from the owner's backup copy: it must be a key that is here.
  if (typeof input.fingerprint !== "string" || !ring.keys.has(input.fingerprint))
    throw new GatewayError(409, "SEAL_BACKUP", "The backup copy does not match the key");
  // Without the earlier key its messages stay closed, so that must be a decision.
  if (input.lost !== true && (await chatStatus(db, ring)).missing_keys)
    throw new GatewayError(409, "SEAL_PREVIOUS", "Protected messages need the previous key");
  await db.run("enable", { enabled: true, master_id: input.fingerprint });
  // Chats move to the confirmed key now. What is left, or fails, continues in the open page.
  try {
    for (let round = 0; round < ENABLE_ROUNDS; round++)
      if (!(await upkeep(db, ring, {})).saved) break;
  } catch {
    // Turning on has succeeded.
  }
  return { ok: true };
}

/** Seals one small batch of older messages, and moves keys to the current master key. */
async function upkeep(db: Database, keyring: Keyring | null, input: Json) {
  const ring = needKeys(keyring);
  const work = await db.run<{
    master?: string;
    messages: Unsealed[];
    keys: (WrappedKey & { customer: string })[];
  }>("upkeep", { skip: uuids(input.skip), masters: [...ring.keys.keys()] });
  const skipped = new Set<string>();
  const messages: Json[] = [];
  const keys: Json[] = [];

  const byCustomer = new Map<string, Unsealed[]>();
  for (const message of work.messages)
    byCustomer.set(message.customer, [...(byCustomer.get(message.customer) ?? []), message]);
  for (const [customer, list] of byCustomer) {
    try {
      const key = await writingKey(db, ring, customer, "support", true);
      if (!key) throw new GatewayError(409, "SEAL_OFF", "Sealed support chat is off");
      messages.push(...(await Promise.all(list.map((message) => sealStored(key, message)))));
    } catch (error) {
      if (error instanceof GatewayError && error.status >= 500) throw error;
      skipped.add(customer);
    }
  }

  // Databases before 20261227120000 do not name it; then there is only the first key.
  const current = work.master ?? ring.slots[0].id;
  const target = ring.keys.get(current);
  if (work.keys.length && !target)
    throw new GatewayError(503, "SEAL_NO_KEY", "Support chat key is not configured");
  for (const key of target ? work.keys : []) {
    try {
      const place = { customer: key.customer, keyId: key.id };
      const wrapped = await wrapChatKey(target!, await unwrap(ring, key, key.customer), place);
      keys.push({
        id: key.id,
        from: key.master_id,
        to: current,
        wrapped: toBase64(wrapped),
      });
    } catch {
      skipped.add(key.customer);
    }
  }
  const saved =
    messages.length || keys.length ? await db.run<number>("upkeep_save", { messages, keys }) : 0;
  return { saved, skipped: [...skipped] };
}

function reply(status: number, body: unknown, retryAfter?: number) {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      "content-type": "application/json; charset=utf-8",
      "cache-control": "no-store",
      ...(retryAfter ? { "retry-after": String(retryAfter) } : {}),
    },
  });
}

function kindOf(input: Json): keyof typeof LIMITS {
  if (input.action === "open" || (input.action === "note" && input.note === undefined))
    return "read";
  return ["send", "note", "order_status", "addition"].includes(String(input.action))
    ? "write"
    : "admin";
}

export async function handleSupportChatGateway(
  request: Request,
  env: unknown,
  { limit, send = fetch }: { limit: SupportChatLimiter; send?: typeof fetch },
): Promise<Response> {
  let report: ((action: string) => Promise<unknown>) | undefined;
  let action = "";
  try {
    if (request.method !== "POST") throw new GatewayError(405, "SEAL_METHOD", "Method not allowed");
    const authorization = request.headers.get("authorization") ?? "";
    if (!/^Bearer [\w-]+\.[\w-]+\.[\w-]+$/.test(authorization))
      throw new GatewayError(401, "42501", "Sign-in required");
    const user = caller(authorization);
    let input: Json;
    try {
      const parsed: unknown = await request.json();
      if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) throw invalid();
      input = parsed as Json;
    } catch {
      throw invalid();
    }
    const kind = kindOf(input);
    const rate = await limit(`support-chat-${kind}`, LIMITS[kind]);
    if (rate.unavailable)
      throw new GatewayError(503, "SEAL_DATABASE", "Support chat is unavailable", rate.retryAfter);
    if (!rate.allowed)
      throw new GatewayError(429, "SEAL_LIMIT", "Too many requests", rate.retryAfter);

    const db = database(env, authorization, user, send);
    report = (name) => db.run("refused", { action: name });
    action = String(input.action);
    const keyring = await loadKeyring(env);
    switch (input.action) {
      case "open":
        return reply(200, await openMessages(db, keyring, input));
      case "send":
        return reply(200, await sendMessage(db, keyring, input));
      case "order_status":
        return reply(200, await sendOrderStatus(db, keyring, user, input));
      case "addition":
        return reply(200, await orderAddition(db, keyring, input));
      case "note":
        return reply(200, await chatNote(db, keyring, input));
      case "status":
        return reply(200, await chatStatus(db, keyring));
      case "enable":
        return reply(200, await enable(db, keyring, input));
      case "upkeep":
        return reply(200, await upkeep(db, keyring, input));
      default:
        throw invalid();
    }
  } catch (error) {
    if (error instanceof GatewayError) {
      const { status, code, message, retryAfter } = error;
      // The database undid the refused call, so the attempt is recorded by a second one.
      if (code === "42501" && NO_RIGHT.test(message)) await report?.(action).catch(() => null);
      return reply(status, { code, message, retry_after: retryAfter }, retryAfter);
    }
    // Only the kind of error: its message could contain sealed or opened content.
    console.error("[support-chat] request failed", error instanceof Error ? error.name : "unknown");
    return reply(500, { code: "SEAL_FAILED", message: "Support chat request failed" });
  }
}
