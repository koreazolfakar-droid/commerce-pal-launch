import { readBoundedText, RequestBodyTooLargeError } from "../_shared/requestBody.ts";
import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2.116.0";

// Space Call Care public gateway: anonymous repair tracking, the guest repair
// form and the device catalog that form needs. Everything here fails closed:
// - the database answers only while Care and the matching feature flag are on;
// - guest submissions need a Cloudflare Turnstile token verified server-side,
//   and with no secret configured the endpoint refuses instead of skipping it;
// - every request is rate limited per hashed client IP before the body is read;
// - responses never echo database errors, internal ids, or whether a
//   reference exists.

// Browser origins allowed to call this endpoint: exact matches only. No
// hosting suffix is trusted, because a suffix such as .lovable.app also
// matches every other app hosted there. A preview or staging host is added
// one at a time, as an exact https origin, through the comma-separated
// CARE_PUBLIC_ALLOWED_ORIGINS secret. Entries that are not a bare https
// origin (wildcards, paths, plain http) are ignored.
const ALLOWED_ORIGINS = new Set([
  "https://spacecallapp.store",
  "https://www.spacecallapp.store",
  "https://app.spacecallapp.store",
  "http://localhost:3000",
  "http://localhost:5173",
]);

function configuredOrigins(raw: string | undefined) {
  const origins = new Set<string>();
  for (const entry of (raw ?? "").split(",")) {
    const value = entry.trim().replace(/\/$/, "");
    try {
      const url = new URL(value);
      if (url.protocol === "https:" && url.origin === value) origins.add(value);
    } catch {
      // Not an origin: ignored.
    }
  }
  return origins;
}

const EXTRA_ORIGINS = configuredOrigins(Deno.env.get("CARE_PUBLIC_ALLOWED_ORIGINS"));

const MAX_BODY_BYTES = 24 * 1024;
const RATE_WINDOW_SECONDS = 10 * 60;
const RATE_LIMIT_PER_IP = 60;
const TRACK_LIMIT_PER_IP = 20;
const SUBMIT_WINDOW_SECONDS = 60 * 60;
const SUBMIT_LIMIT_PER_IP = 5;
const TURNSTILE_VERIFY_URL = "https://challenges.cloudflare.com/turnstile/v0/siteverify";
const TURNSTILE_ACTION = "care_submit";
// Guest idempotency keys double as the right to re-issue a lost tracking
// secret, so they must be long random values (crypto.randomUUID() or better).
const IDEMPOTENCY_KEY = /^[A-Za-z0-9_-]{32,128}$/;

// Validation outcomes a guest may see. Anything else is reported generically.
const SUBMIT_ERRORS = new Set([
  "care_payload_must_be_object",
  "care_payload_too_large",
  "care_terms_required",
  "care_contact_invalid",
  "care_contact_name_required",
  "care_contact_name_invalid",
  "care_contact_phone_required",
  "care_contact_phone_invalid",
  "care_contact_email_invalid",
  "care_contact_channel_invalid",
  "care_text_too_long",
  "care_problem_invalid",
  "care_problem_category_invalid",
  "care_problem_description_required",
  "care_problem_description_invalid",
  "care_problem_symptoms_invalid",
  "care_problem_started_on_invalid",
  "care_intake_invalid",
  "care_intake_condition_invalid",
  "care_intake_accessories_invalid",
  "care_customer_note_invalid",
  "care_service_mode_unavailable",
  "care_field_not_allowed",
  "care_device_required",
  "care_device_not_allowed",
  "care_device_category_invalid",
  "care_device_type_invalid",
  "care_device_type_category_mismatch",
  "care_device_brand_invalid",
  "care_device_model_invalid",
  "care_device_model_brand_mismatch",
  "care_device_model_type_mismatch",
  "care_device_name_required",
  "care_device_name_invalid",
  "care_device_description_invalid",
  "care_device_purchase_flag_invalid",
  "care_device_imei_invalid",
  "care_device_imei_required",
  "care_device_imei_not_applicable",
  "care_device_serial_invalid",
  "care_device_serial_required",
  "care_device_serial_not_applicable",
  "care_device_purchase_date_invalid",
  "care_attributes_must_be_object",
  "care_attributes_too_large",
  "care_attribute_unknown",
  "care_attribute_invalid",
  "care_attribute_too_long",
  "care_attribute_out_of_range",
  "care_attribute_required",
]);

function isAllowedOrigin(origin: string) {
  return !origin || ALLOWED_ORIGINS.has(origin) || EXTRA_ORIGINS.has(origin);
}

function serviceKey() {
  const raw = Deno.env.get("SUPABASE_SECRET_KEYS");
  if (raw) {
    try {
      const parsed = JSON.parse(raw) as Record<string, unknown>;
      const value = parsed.default ?? Object.values(parsed)[0];
      if (typeof value === "string" && value.trim()) return value.trim();
    } catch {
      // Fall back to the standard service-role secret.
    }
  }
  return Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")?.trim() || "";
}

function responseHeaders(req: Request) {
  const origin = req.headers.get("origin")?.trim() || "";
  return {
    ...(origin && isAllowedOrigin(origin)
      ? { "Access-Control-Allow-Origin": origin, Vary: "Origin" }
      : {}),
    "Access-Control-Allow-Headers": "content-type, apikey, authorization, x-client-info",
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "private, no-store, max-age=0",
    "X-Content-Type-Options": "nosniff",
    "Referrer-Policy": "no-referrer",
  };
}

function json(req: Request, status: number, body: Record<string, unknown>, extra?: HeadersInit) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...responseHeaders(req), ...(extra ?? {}) },
  });
}

function clientIp(req: Request) {
  // Only the gateway-set Cloudflare header is trusted; X-Forwarded-For and
  // X-Real-IP are client-controlled. Missing values share one bucket.
  const trustedIp = req.headers.get("cf-connecting-ip")?.trim() ?? "";
  return trustedIp && trustedIp.length <= 64 && !trustedIp.includes(",") ? trustedIp : "unknown";
}

async function sha256(value: string) {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value));
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join("");
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

async function verifyTurnstile(token: string, ip: string) {
  const secret = Deno.env.get("CARE_TURNSTILE_SECRET_KEY")?.trim() || "";
  if (!secret) return "unavailable" as const;
  const form = new FormData();
  form.append("secret", secret);
  form.append("response", token);
  if (ip !== "unknown") form.append("remoteip", ip);
  try {
    const response = await fetch(TURNSTILE_VERIFY_URL, {
      method: "POST",
      body: form,
      signal: AbortSignal.timeout(5000),
    });
    if (!response.ok) return "unavailable" as const;
    const result = (await response.json()) as Record<string, unknown>;
    // The action check stops tokens minted by other widgets (e.g. login) from
    // being replayed against this form.
    return result.success === true && result.action === TURNSTILE_ACTION
      ? ("passed" as const)
      : ("failed" as const);
  } catch {
    return "unavailable" as const;
  }
}

// The only database surface this function uses: service-role RPCs.
type RpcResult = { data: unknown; error: { message: string; code?: string } | null };
type Db = { rpc(fn: string, args?: Record<string, unknown>): PromiseLike<RpcResult> };
type RateRow = { allowed?: boolean; reset_at?: string } | null | undefined;

async function rateLimit(req: Request, db: Db, key: string, windowSeconds: number, limit: number) {
  const { data, error } = await db.rpc("consume_edge_rate_limit", {
    _key: key,
    _window_seconds: windowSeconds,
    _limit: limit,
  });
  if (error) {
    console.error("care-public rate limiter failed", error.message);
    return json(req, 503, { error: "temporarily_unavailable" });
  }
  const rate = (Array.isArray(data) ? data[0] : data) as RateRow;
  if (rate?.allowed) return null;
  const resetAt = typeof rate?.reset_at === "string" ? Date.parse(rate.reset_at) : NaN;
  const retryAfter = Number.isFinite(resetAt)
    ? Math.max(1, Math.ceil((resetAt - Date.now()) / 1000))
    : windowSeconds;
  return json(
    req,
    429,
    { error: "rate_limited", retry_after: retryAfter },
    { "Retry-After": String(retryAfter) },
  );
}

Deno.serve(async (req: Request) => {
  const origin = req.headers.get("origin")?.trim() || "";
  if (!isAllowedOrigin(origin)) {
    console.warn("care-public rejected origin");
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

  const db: Db = createClient(url, secret, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  const ip = clientIp(req);
  const ipFingerprint = await sha256(ip);
  const ipLimited = await rateLimit(
    req,
    db,
    `care-public:ip:${ipFingerprint}`,
    RATE_WINDOW_SECONDS,
    RATE_LIMIT_PER_IP,
  );
  if (ipLimited) return ipLimited;

  let body: Record<string, unknown>;
  try {
    const parsed = JSON.parse(await readBoundedText(req, MAX_BODY_BYTES));
    if (!isPlainObject(parsed)) return json(req, 400, { error: "invalid_payload" });
    body = parsed;
  } catch (error) {
    if (error instanceof RequestBodyTooLargeError) {
      return json(req, 413, { error: "payload_too_large" });
    }
    return json(req, 400, { error: "invalid_json" });
  }

  if (body.action === "catalog") {
    const { data, error } = await db.rpc("care_public_catalog_internal");
    if (error) {
      console.error("care-public catalog failed", error.code ?? "");
      return json(req, 503, { error: "temporarily_unavailable" });
    }
    if (!isPlainObject(data)) return json(req, 404, { error: "not_available" });
    return json(req, 200, { ok: true, catalog: data });
  }

  if (body.action === "track") {
    const { reference, secret: trackingSecret } = body;
    if (
      typeof reference !== "string" ||
      typeof trackingSecret !== "string" ||
      reference.length < 1 ||
      reference.length > 32 ||
      trackingSecret.length < 1 ||
      trackingSecret.length > 64
    ) {
      return json(req, 400, { error: "invalid_request" });
    }
    const limited = await rateLimit(
      req,
      db,
      `care-public:track:${ipFingerprint}`,
      RATE_WINDOW_SECONDS,
      TRACK_LIMIT_PER_IP,
    );
    if (limited) return limited;

    const { data, error } = await db.rpc("care_public_track_internal", {
      p_reference: reference,
      p_secret: trackingSecret,
    });
    if (error) {
      console.error("care-public track failed", error.code ?? "");
      return json(req, 503, { error: "temporarily_unavailable" });
    }
    // Wrong secret, unknown reference, expired, revoked, locked and disabled
    // all look the same to the caller.
    if (!isPlainObject(data)) return json(req, 404, { error: "not_found" });
    return json(req, 200, { ok: true, repair: data });
  }

  if (body.action === "submit") {
    const { payload, idempotency_key: idempotencyKey, turnstile_token: token } = body;
    if (
      !isPlainObject(payload) ||
      typeof idempotencyKey !== "string" ||
      !IDEMPOTENCY_KEY.test(idempotencyKey) ||
      typeof token !== "string" ||
      token.length < 1 ||
      token.length > 2048
    ) {
      return json(req, 400, { error: "invalid_request" });
    }
    const limited = await rateLimit(
      req,
      db,
      `care-public:submit:${ipFingerprint}`,
      SUBMIT_WINDOW_SECONDS,
      SUBMIT_LIMIT_PER_IP,
    );
    if (limited) return limited;

    const captcha = await verifyTurnstile(token, ip);
    if (captcha === "unavailable") return json(req, 503, { error: "captcha_unavailable" });
    if (captcha === "failed") return json(req, 403, { error: "captcha_failed" });

    const { data, error } = await db.rpc("care_public_submit_internal", {
      p_payload: payload,
      p_idempotency_key: idempotencyKey,
    });
    if (error) {
      if (error.message === "care_disabled") return json(req, 404, { error: "not_available" });
      if (error.message === "care_idempotency_conflict") {
        return json(req, 409, { error: "idempotency_conflict" });
      }
      if (SUBMIT_ERRORS.has(error.message)) return json(req, 422, { error: error.message });
      console.error("care-public submit failed", error.code ?? "");
      return json(req, 503, { error: "temporarily_unavailable" });
    }
    if (!isPlainObject(data)) return json(req, 503, { error: "temporarily_unavailable" });
    return json(req, data.replayed === true ? 200 : 201, {
      ok: true,
      reference: data.reference,
      tracking_secret: data.tracking_secret,
      status: data.status,
      replayed: data.replayed === true,
    });
  }

  return json(req, 400, { error: "unknown_action" });
});
