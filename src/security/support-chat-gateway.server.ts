/**
 * The only place that opens and seals support chat content.
 *
 * The master key is a secret of this Worker; the database holds only sealed values and wrapped
 * chat keys. Every database call uses the caller's own token, so the database decides who may
 * read or write. Never log message text, tokens or keys here.
 */
import {
  fromBase64,
  masterKeyId,
  openText,
  parseMasterKey,
  sealText,
  toBase64,
  unwrapChatKey,
  wrapChatKey,
  type SealPlace,
} from "../lib/supportSeal.ts";

export const SUPPORT_CHAT_GATEWAY_PATH = "/api/support-chat";
const MAX_TEXT = 2000;
const MAX_NOTE = 1000;
const MAX_OPEN = 200;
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
type Keyring = { current: string; keys: Map<string, Uint8Array> };
type Database = <T>(name: string, args: Json) => Promise<T>;

class GatewayError extends Error {
  readonly status: number;
  readonly code: string;
  constructor(status: number, code: string, message: string) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

const invalid = (message = "Invalid support chat request") =>
  new GatewayError(400, "22023", message);

function setting(env: unknown, name: string): string {
  const value = env && typeof env === "object" ? (env as Json)[name] : undefined;
  if (typeof value === "string" && value.trim()) return value.trim();
  return (typeof process !== "undefined" ? process.env[name]?.trim() : "") || "";
}

async function loadKeyring(env: unknown): Promise<Keyring | null> {
  const current = setting(env, "SUPPORT_CHAT_MASTER_KEY");
  if (!current) return null;
  const keys = new Map<string, Uint8Array>();
  const master = parseMasterKey(current);
  const id = await masterKeyId(master);
  keys.set(id, master);
  const previous = setting(env, "SUPPORT_CHAT_MASTER_KEY_PREVIOUS");
  if (previous) {
    const old = parseMasterKey(previous);
    keys.set(await masterKeyId(old), old);
  }
  return { current: id, keys };
}

function database(env: unknown, authorization: string, send: typeof fetch): Database {
  const url = setting(env, "SUPABASE_URL");
  const key = setting(env, "SUPABASE_PUBLISHABLE_KEY") || setting(env, "SUPABASE_ANON_KEY");
  if (!url || !key) throw new GatewayError(503, "SEAL_CONFIG", "Support chat is not configured");
  return async <T>(name: string, args: Json) => {
    let response: Response;
    try {
      response = await send(`${url.replace(/\/$/, "")}/rest/v1/rpc/${name}`, {
        method: "POST",
        headers: { apikey: key, authorization, "content-type": "application/json" },
        body: JSON.stringify(args),
        signal: AbortSignal.timeout(10_000),
      });
    } catch {
      throw new GatewayError(503, "SEAL_DATABASE", "Support chat database is unavailable");
    }
    const text = await response.text();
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
  };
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

/** The chat's key for new content; adds one when there is none or it is 90 days old. */
async function writingKey(db: Database, keyring: Keyring | null, customer: string, sender: string) {
  const state = await db<{ enabled: boolean; master_id: string | null; key: WrappedKey | null }>(
    "support_sealed_key",
    { p_customer_id: customer, p_sender: sender },
  );
  if (!state.enabled) throw new GatewayError(409, "SEAL_OFF", "Sealed support chat is off");
  const ring = needKeys(keyring);
  let key = state.key;
  if (!key || key.old) {
    const master = ring.keys.get(state.master_id ?? "");
    if (!master) needKeys(null);
    const id = crypto.randomUUID();
    const fresh = crypto.getRandomValues(new Uint8Array(32));
    const wrapped = await wrapChatKey(master!, fresh, { customer, keyId: id });
    // Someone else may have added one first: use whichever key the database kept.
    key = await db<WrappedKey>("support_sealed_key_add", {
      p_customer_id: customer,
      p_sender: sender,
      p_id: id,
      p_wrapped: toBase64(wrapped),
      p_master_id: state.master_id,
    });
  }
  return { id: key.id, raw: await unwrap(ring, key, customer) };
}

async function openMessages(db: Database, keyring: Keyring | null, input: Json) {
  const messages = uuids(input.messages);
  const latest = uuids(input.latest);
  const purpose = input.purpose === "search" ? "search" : "open";
  const total = messages.length + latest.length;
  if (total < 1 || total > MAX_OPEN) throw invalid();
  const ring = needKeys(keyring);
  const found = await db<{ messages: SealedMessage[]; keys: WrappedKey[] }>("support_sealed_open", {
    p_message_ids: messages,
    p_latest_for: latest,
    p_purpose: purpose,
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

async function sendMessage(db: Database, keyring: Keyring | null, input: Json) {
  const customer = uuid(input.customer);
  const sender = input.sender;
  if (sender !== "customer" && sender !== "support") throw invalid();
  const viewer = uuid(input.viewer);
  const request = uuid(input.request);
  const reply = optionalUuid(input.reply);
  const product = optionalUuid(input.product);
  const variant = optionalUuid(input.variant);
  const body = typeof input.body === "string" ? input.body.trim() : "";
  if (!body || [...body].length > MAX_TEXT) throw invalid("Invalid support message length");
  if (variant && !product) throw invalid("Product or variant unavailable");

  const key = await writingKey(db, keyring, customer, sender);
  // Prices and stock come from the catalog, never from the page.
  const context = product
    ? await db<Json>("support_sealed_product", { p_product_id: product, p_variant_id: variant })
    : null;
  const place = { customer, sender, ref: request, keyId: key.id };
  return db<{ id: string; created_at: string }>("support_sealed_send", {
    p_customer_id: customer,
    p_sender: sender,
    p_viewer_id: viewer,
    p_request_id: request,
    p_reply_to_id: reply,
    p_key_id: key.id,
    p_body: toBase64(await sealText(key.raw, body, { ...place, field: "body" })),
    p_context: context
      ? toBase64(await sealText(key.raw, JSON.stringify(context), { ...place, field: "context" }))
      : null,
  });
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
    const key = await writingKey(db, keyring, customer, "support");
    await db("support_sealed_note", {
      p_customer_id: customer,
      p_write: true,
      p_note: text ? toBase64(await sealText(key.raw, text, place(key.id))) : null,
      p_key_id: text ? key.id : null,
    });
    return { note: text };
  }
  const saved = await db<{ note: string; key: WrappedKey } | null>("support_sealed_note", {
    p_customer_id: customer,
    p_write: false,
    p_note: null,
    p_key_id: null,
  });
  if (!saved) return { note: "" };
  const raw = await unwrap(needKeys(keyring), saved.key, customer);
  return { note: await openText(raw, fromBase64(saved.note), place(saved.key.id)) };
}

async function enable(db: Database, keyring: Keyring | null, input: Json) {
  if (input.enabled === false) {
    await db("support_sealed_enable", { p_enabled: false, p_master_id: null });
  } else {
    const ring = needKeys(keyring);
    // The page computed this from the owner's backup copy: it must be the key in use here.
    if (input.fingerprint !== ring.current)
      throw new GatewayError(409, "SEAL_BACKUP", "The backup copy does not match the key");
    await db("support_sealed_enable", { p_enabled: true, p_master_id: ring.current });
  }
  return { ok: true };
}

/** Seals one small batch of older messages, and moves keys to the current master key. */
async function upkeep(db: Database, keyring: Keyring | null, input: Json) {
  const ring = needKeys(keyring);
  const skip = uuids(input.skip);
  const work = await db<{
    messages: {
      id: string;
      customer: string;
      sender: string;
      ref: string;
      body: string;
      context: string | null;
    }[];
    keys: (WrappedKey & { customer: string })[];
  }>("support_sealed_upkeep", { p_skip: skip });
  const skipped = new Set<string>();
  const messages: Json[] = [];
  const keys: Json[] = [];

  const byCustomer = new Map<string, typeof work.messages>();
  for (const message of work.messages)
    byCustomer.set(message.customer, [...(byCustomer.get(message.customer) ?? []), message]);
  for (const [customer, list] of byCustomer) {
    try {
      const key = await writingKey(db, ring, customer, "support");
      const sealed = await Promise.all(
        list.map(async (message) => {
          const seal = async (text: string, field: SealPlace["field"]) => {
            const place = {
              customer,
              sender: message.sender,
              ref: message.ref,
              field,
              keyId: key.id,
            };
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
        }),
      );
      messages.push(...sealed);
    } catch (error) {
      if (error instanceof GatewayError && error.status >= 500) throw error;
      skipped.add(customer);
    }
  }

  const target = ring.keys.get(ring.current)!;
  for (const key of work.keys) {
    try {
      const place = { customer: key.customer, keyId: key.id };
      const wrapped = await wrapChatKey(target, await unwrap(ring, key, key.customer), place);
      keys.push({
        id: key.id,
        from: key.master_id,
        to: ring.current,
        wrapped: toBase64(wrapped),
      });
    } catch {
      skipped.add(key.customer);
    }
  }
  const saved =
    messages.length || keys.length
      ? await db<number>("support_sealed_upkeep_save", { p_messages: messages, p_keys: keys })
      : 0;
  return { saved, skipped: [...skipped] };
}

function reply(status: number, body: unknown) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" },
  });
}

export async function handleSupportChatGateway(
  request: Request,
  env: unknown,
  send: typeof fetch = fetch,
): Promise<Response> {
  try {
    if (request.method !== "POST") throw new GatewayError(405, "SEAL_METHOD", "Method not allowed");
    const authorization = request.headers.get("authorization") ?? "";
    if (!/^Bearer [\w-]+\.[\w-]+\.[\w-]+$/.test(authorization))
      throw new GatewayError(401, "42501", "Sign-in required");
    let input: Json;
    try {
      const parsed: unknown = await request.json();
      if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) throw invalid();
      input = parsed as Json;
    } catch {
      throw invalid();
    }
    const db = database(env, authorization, send);
    const keyring = await loadKeyring(env).catch(() => {
      throw new GatewayError(503, "SEAL_NO_KEY", "Support chat key is not valid");
    });
    switch (input.action) {
      case "open":
        return reply(200, await openMessages(db, keyring, input));
      case "send":
        return reply(200, await sendMessage(db, keyring, input));
      case "note":
        return reply(200, await chatNote(db, keyring, input));
      case "status":
        return reply(200, {
          ...(await db<Json>("support_sealed_status", {})),
          worker_key: keyring?.current ?? null,
        });
      case "enable":
        return reply(200, await enable(db, keyring, input));
      case "upkeep":
        return reply(200, await upkeep(db, keyring, input));
      default:
        throw invalid();
    }
  } catch (error) {
    if (error instanceof GatewayError)
      return reply(error.status, { code: error.code, message: error.message });
    // Only the kind of error: its message could contain sealed or opened content.
    console.error("[support-chat] request failed", error instanceof Error ? error.name : "unknown");
    return reply(500, { code: "SEAL_FAILED", message: "Support chat request failed" });
  }
}
