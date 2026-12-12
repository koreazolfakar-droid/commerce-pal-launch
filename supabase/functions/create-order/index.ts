import { readBoundedText, RequestBodyTooLargeError } from "../_shared/requestBody.ts";
import { loadPiiKeyring, piiFingerprint, PiiCryptoError, type PiiKeyring } from "../_shared/piiCrypto.ts";
import { encryptOrderPayload } from "../_shared/piiRecords.ts";
import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2.116.0";

const PRODUCTION_ORIGINS = new Set([
  "https://spacecallapp.store",
  "https://www.spacecallapp.store",
  "https://app.spacecallapp.store",
]);

const NON_PRODUCTION_ORIGINS = new Set([
  "http://localhost:3000",
  "http://localhost:5173",
]);

const TRUSTED_PREVIEW_SUFFIXES = [
  ".lovable.app",
  ".lovableproject.com",
  ".lovableproject-dev.com",
  ".gpt-eng.com",
  ".gptengineer.run",
];

function allowNonProductionOrigins() {
  return Deno.env.get("ALLOW_NON_PRODUCTION_ORIGINS")?.trim().toLowerCase() === "true";
}

function isAllowedOrigin(origin: string) {
  if (!origin) return true;
  if (PRODUCTION_ORIGINS.has(origin)) return true;
  if (!allowNonProductionOrigins()) return false;
  if (NON_PRODUCTION_ORIGINS.has(origin)) return true;

  try {
    const url = new URL(origin);
    return (
      url.protocol === "https:" &&
      TRUSTED_PREVIEW_SUFFIXES.some((suffix) => url.hostname.endsWith(suffix))
    );
  } catch {
    return false;
  }
}
const MAX_BODY_BYTES = 64 * 1024;
const RATE_WINDOW_SECONDS = 10 * 60;
const RATE_LIMIT_PER_IP = 30;
const RATE_LIMIT_PER_USER = 10;
const RATE_LIMIT_PER_PHONE = 5;

function responseHeaders(req: Request) {
  const origin = req.headers.get("origin")?.trim() || "";
  return {
    ...(origin && isAllowedOrigin(origin)
      ? { "Access-Control-Allow-Origin": origin, Vary: "Origin" }
      : {}),
    "Access-Control-Allow-Headers": "content-type, apikey, authorization, x-client-info",
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store, max-age=0",
    "X-Content-Type-Options": "nosniff",
    "Referrer-Policy": "no-referrer",
  };
}

function authenticatedBearerToken(req: Request) {
  const authorization = req.headers.get("authorization")?.trim() || "";
  if (!authorization.toLowerCase().startsWith("bearer ")) return "";

  const token = authorization.slice(7).trim();
  const parts = token.split(".");
  if (parts.length !== 3) return "";

  try {
    const normalized = parts[1].replace(/-/g, "+").replace(/_/g, "/");
    const padded = normalized.padEnd(Math.ceil(normalized.length / 4) * 4, "=");
    const claims = JSON.parse(atob(padded)) as Record<string, unknown>;
    return claims.role === "authenticated" && typeof claims.sub === "string" ? token : "";
  } catch {
    return "";
  }
}

function serviceKey() {
  const raw = Deno.env.get("SUPABASE_SECRET_KEYS");
  if (raw) {
    try {
      const parsed = JSON.parse(raw) as Record<string, unknown>;
      const value = parsed.default ?? Object.values(parsed)[0];
      if (typeof value === "string" && value.trim()) return value.trim();
    } catch {
      // Fall back to the standard service-role secret below.
    }
  }
  return Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")?.trim() || "";
}

function json(req: Request, status: number, body: Record<string, unknown>, extra?: HeadersInit) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...responseHeaders(req), ...(extra ?? {}) },
  });
}

function isUuid(value: unknown): value is string {
  return (
    typeof value === "string" &&
    /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value)
  );
}

function isMoney(value: unknown, max: number) {
  return (
    typeof value === "number" &&
    Number.isFinite(value) &&
    value >= 0 &&
    value <= max &&
    Math.abs(value * 100 - Math.round(value * 100)) < 1e-7
  );
}

function validatePayload(value: unknown) {
  if (!value || typeof value !== "object" || Array.isArray(value)) return "invalid_payload";
  const payload = value as Record<string, unknown>;

  if (
    typeof payload.idempotency_key !== "string" ||
    payload.idempotency_key.trim().length < 16 ||
    payload.idempotency_key.trim().length > 128
  ) {
    return "idempotency_key_required";
  }

  const customer = payload.customer;
  if (!customer || typeof customer !== "object" || Array.isArray(customer)) {
    return "invalid_customer";
  }
  const customerRecord = customer as Record<string, unknown>;

  if (
    typeof customerRecord.name !== "string" ||
    customerRecord.name.trim().length < 2 ||
    customerRecord.name.trim().length > 120
  ) {
    return "customer_name_required";
  }

  if (
    typeof customerRecord.phone !== "string" ||
    customerRecord.phone.replace(/\D/g, "").length < 7 ||
    customerRecord.phone.length > 32
  ) {
    return "customer_phone_required";
  }

  if (
    typeof customerRecord.city !== "string" ||
    customerRecord.city.trim().length < 2 ||
    customerRecord.city.trim().length > 120
  ) {
    return "customer_city_required";
  }

  if (
    typeof customerRecord.address !== "string" ||
    customerRecord.address.trim().length < 2 ||
    customerRecord.address.trim().length > 500
  ) {
    return "customer_address_required";
  }

  if (!isMoney(payload.expected_subtotal, 1_000_000_000)) {
    return "invalid_expected_subtotal";
  }
  if (!isMoney(payload.expected_delivery_fee, 10_000)) {
    return "invalid_expected_delivery_fee";
  }

  if (
    payload.notes !== undefined &&
    (typeof payload.notes !== "string" || payload.notes.length > 1000)
  ) {
    return "invalid_notes";
  }

  if (
    payload.reference !== undefined &&
    (typeof payload.reference !== "string" || payload.reference.length > 120)
  ) {
    return "invalid_reference";
  }

  const items = payload.items;
  if (!Array.isArray(items) || items.length < 1 || items.length > 50) return "invalid_items";

  const variantIds = new Set<string>();
  for (const item of items) {
    if (!item || typeof item !== "object" || Array.isArray(item)) return "invalid_item";
    const record = item as Record<string, unknown>;
    if (!isUuid(record.product_id) || !isUuid(record.variant_id)) {
      return "invalid_item_identifier";
    }
    if (
      !Number.isInteger(record.quantity) ||
      Number(record.quantity) < 1 ||
      Number(record.quantity) > 99
    ) {
      return "invalid_quantity";
    }
    if (variantIds.has(record.variant_id)) return "duplicate_variant";
    variantIds.add(record.variant_id);
  }

  const location = payload.delivery_location;
  if (location !== undefined && location !== null) {
    if (!location || typeof location !== "object" || Array.isArray(location)) {
      return "invalid_delivery_location";
    }
    const point = location as Record<string, unknown>;
    if (
      typeof point.latitude !== "number" ||
      !Number.isFinite(point.latitude) ||
      point.latitude < -90 ||
      point.latitude > 90 ||
      typeof point.longitude !== "number" ||
      !Number.isFinite(point.longitude) ||
      point.longitude < -180 ||
      point.longitude > 180 ||
      (point.accuracy !== undefined &&
        (typeof point.accuracy !== "number" ||
          !Number.isFinite(point.accuracy) ||
          point.accuracy < 0 ||
          point.accuracy > 100_000))
    ) {
      return "invalid_delivery_location";
    }
  }

  const payment = payload.payment_method;
  if (payment !== undefined && payment !== "cash" && payment !== "whish") {
    return "invalid_payment_method";
  }

  return null;
}

async function sha256(value: string) {
  const bytes = new TextEncoder().encode(value);
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}

function publicError(message: string | undefined) {
  const known = [
    "invalid_payload",
    "invalid_items",
    "invalid_item_identifier",
    "invalid_quantity",
    "duplicate_variant",
    "idempotency_key_required",
    "idempotency_key_conflict",
    "invalid_delivery_location",
    "customer_name_required",
    "customer_phone_required",
    "customer_city_required",
    "customer_address_required",
    "invalid_expected_subtotal",
    "invalid_expected_delivery_fee",
    "invalid_expected_pricing",
    "invalid_notes",
    "invalid_reference",
    "invalid_payment_method",
    "product_or_variant_unavailable",
    "insufficient_stock",
    "mixed_currency_order",
    "pricing_changed",
    "order_account_conflict",
    "invalid_delivery_fee_config",
    "invalid_encrypted_customer_data",
    "encrypted_customer_data_required",
  ];
  return known.find((code) => message?.includes(code)) ?? "order_failed";
}

Deno.serve(async (req: Request) => {
  const origin = req.headers.get("origin")?.trim() || "";
  if (!isAllowedOrigin(origin)) {
    console.warn("create-order rejected origin", origin);
    return json(req, 403, { error: "origin_not_allowed" });
  }
  if (req.method === "OPTIONS") {
    return new Response(null, { status: 204, headers: responseHeaders(req) });
  }
  if (req.method !== "POST") return json(req, 405, { error: "method_not_allowed" });

  const contentType = req.headers.get("content-type")?.toLowerCase() || "";
  if (!contentType.includes("application/json")) {
    return json(req, 415, { error: "content_type_required" });
  }

  const contentLength = Number(req.headers.get("content-length") || "0");
  if (Number.isFinite(contentLength) && contentLength > MAX_BODY_BYTES) {
    return json(req, 413, { error: "payload_too_large" });
  }

  const url = Deno.env.get("SUPABASE_URL")?.trim() || "";
  const secret = serviceKey();
  if (!url || !secret) return json(req, 500, { error: "server_not_configured" });

  const db = createClient(url, secret, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  const userToken = authenticatedBearerToken(req);
  if (!userToken) {
    return json(req, 401, { error: "authentication_required" });
  }

  const { data: authData, error: authError } = await db.auth.getUser(userToken);
  if (authError || !authData.user) {
    return json(req, 401, { error: "invalid_session" });
  }

  const accountUserId = authData.user.id;
  const accountEmail = authData.user.email?.trim() || "";

  const enforceRateLimit = async (key: string, limit: number) => {
    const { data: rateRows, error: rateError } = await db.rpc("consume_edge_rate_limit", {
      _key: key,
      _window_seconds: RATE_WINDOW_SECONDS,
      _limit: limit,
    });

    if (rateError) {
      console.error("create-order rate limiter failed", rateError.message);
      return json(req, 503, { error: "temporarily_unavailable" });
    }

    const rate = Array.isArray(rateRows) ? rateRows[0] : rateRows;
    if (rate?.allowed) return null;

    const resetAt = typeof rate?.reset_at === "string" ? Date.parse(rate.reset_at) : NaN;
    const retryAfter = Number.isFinite(resetAt)
      ? Math.max(1, Math.ceil((resetAt - Date.now()) / 1000))
      : RATE_WINDOW_SECONDS;
    return json(
      req,
      429,
      { error: "rate_limited", retry_after: retryAfter },
      { "Retry-After": String(retryAfter) },
    );
  };

  const userFingerprint = await sha256(accountUserId);
  const userRateLimit = await enforceRateLimit(
    `create-order:user:${userFingerprint}`,
    RATE_LIMIT_PER_USER,
  );
  if (userRateLimit) return userRateLimit;

  // Only the gateway-set Cloudflare header is trusted. X-Real-IP and the first
  // X-Forwarded-For hop are client-controlled and would let a caller rotate
  // forged values to escape the per-IP bucket. Missing values share one bucket.
  const trustedIp = req.headers.get("cf-connecting-ip")?.trim() ?? "";
  const forwarded =
    trustedIp && trustedIp.length <= 64 && !trustedIp.includes(",") ? trustedIp : "unknown";
  const ipFingerprint = await sha256(forwarded);

  // Apply the IP bucket before reading/parsing the body so malformed requests
  // cannot bypass rate limiting and repeatedly consume edge CPU.
  const ipRateLimit = await enforceRateLimit(
    `create-order:ip:${ipFingerprint}`,
    RATE_LIMIT_PER_IP,
  );
  if (ipRateLimit) return ipRateLimit;

  let body: unknown;
  try {
    const text = await readBoundedText(req, MAX_BODY_BYTES);
    body = JSON.parse(text);
  } catch (error) {
    if (error instanceof RequestBodyTooLargeError) {
      return json(req, 413, { error: "payload_too_large" });
    }
    return json(req, 400, { error: "invalid_json" });
  }

  const validationError = validatePayload(body);
  if (validationError) return json(req, 400, { error: validationError });

  if (body && typeof body === "object" && !Array.isArray(body)) {
    const payload = body as Record<string, unknown>;
    const customer =
      payload.customer && typeof payload.customer === "object" && !Array.isArray(payload.customer)
        ? (payload.customer as Record<string, unknown>)
        : {};
    body = {
      ...payload,
      customer: {
        ...customer,
        ...(accountEmail ? { email: accountEmail } : {}),
      },
    };
  }

  // Fail closed: without the keys no customer data may be stored.
  let keyring: PiiKeyring;
  try {
    keyring = await loadPiiKeyring((name) => Deno.env.get(name));
  } catch (error) {
    console.error("create-order keyring unavailable", error instanceof PiiCryptoError ? error.code : "unknown");
    return json(req, 503, { error: "temporarily_unavailable" });
  }

  const customerPhone = (
    ((body as Record<string, unknown>).customer as Record<string, unknown>).phone as string
  )
    .replace(/\D/g, "")
    .slice(0, 32);
  // Keyed (HMAC) fingerprint: an unsalted hash of a phone number is reversible
  // by enumeration, so the limiter key never contains either.
  const phoneFingerprint = await piiFingerprint(keyring, "ratelimit-phone", customerPhone);

  const phoneRateLimit = await enforceRateLimit(
    `create-order:phone:${phoneFingerprint}`,
    RATE_LIMIT_PER_PHONE,
  );
  if (phoneRateLimit) return phoneRateLimit;

  let encryptedPayload: Record<string, unknown>;
  try {
    encryptedPayload = await encryptOrderPayload(keyring, body as Record<string, unknown>);
  } catch (error) {
    console.warn("create-order encryption rejected input", error instanceof PiiCryptoError ? error.code : "unknown");
    return json(req, 400, { error: "invalid_payload" });
  }

  const { data, error } = await db.rpc("create_store_order_for_customer_internal", {
    payload: encryptedPayload,
    p_customer_user_id: accountUserId,
  });
  if (error) {
    const code = publicError(error.message);
    console.warn("create-order rejected", code);
    const status =
      code === "insufficient_stock" ||
      code === "product_or_variant_unavailable" ||
      code === "idempotency_key_conflict" ||
      code === "pricing_changed" ||
      code === "order_account_conflict"
        ? 409
        : code === "invalid_delivery_fee_config"
          ? 503
          : 400;
    return json(req, status, { error: code });
  }

  let responseOrder = data;

  if (
    data &&
    typeof data === "object" &&
    isUuid((data as Record<string, unknown>).order_id)
  ) {
    const orderId = (data as Record<string, unknown>).order_id as string;

    const { data: publicNumberRow, error: publicNumberError } = await db
      .from("store_orders")
      .select("public_order_number")
      .eq("id", orderId)
      .maybeSingle();

    if (publicNumberError) {
      console.error("create-order public number lookup failed", publicNumberError.message);
    }

    responseOrder = {
      ...(data as Record<string, unknown>),
      public_order_number:
        publicNumberRow?.public_order_number ||
        String((data as Record<string, unknown>).order_number ?? ""),
    };
  }

  return json(req, 201, { ok: true, order: responseOrder });
});
