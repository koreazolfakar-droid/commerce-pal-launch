import {
  CARE_SUBMIT_ERRORS,
  careAttributeField,
  careClientIp,
  careExtraOrigins,
  careIpFingerprint,
  careJson,
  careRateLimit,
  careResponseHeaders,
  careServiceKey,
  careWithoutRedundantName,
  type CareRpcDb,
  isCareOriginAllowed,
  isPlainObject,
} from "../_shared/care.ts";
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

const EXTRA_ORIGINS = careExtraOrigins(Deno.env.get("CARE_PUBLIC_ALLOWED_ORIGINS"));

const MAX_BODY_BYTES = 24 * 1024;
const RATE_WINDOW_SECONDS = 10 * 60;
const RATE_LIMIT_PER_IP = 60;
const TRACK_LIMIT_PER_IP = 20;
const FEATURES_LIMIT_PER_IP = 300;
const SUBMIT_WINDOW_SECONDS = 60 * 60;
const SUBMIT_LIMIT_PER_IP = 5;
const TURNSTILE_VERIFY_URL = "https://challenges.cloudflare.com/turnstile/v0/siteverify";
const TURNSTILE_ACTION = "care_submit";
// Guest idempotency keys double as the right to re-issue a lost tracking
// secret, so they must be long random values (crypto.randomUUID() or better).
const IDEMPOTENCY_KEY = /^[A-Za-z0-9_-]{32,128}$/;
const FEATURE_FLAGS =
  "care_enabled, public_tracking_enabled, guest_submissions_enabled, customer_portal_enabled";

const json = (req: Request, status: number, body: Record<string, unknown>) =>
  careJson(req, EXTRA_ORIGINS, status, body);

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

// The only database surface this function uses: service-role RPCs, plus one
// read of the four customer-facing flags.
type FlagsResult = { data: Record<string, unknown> | null; error: { message: string } | null };
type Db = CareRpcDb & {
  from(table: "repair_settings"): {
    select(columns: typeof FEATURE_FLAGS): { maybeSingle(): PromiseLike<FlagsResult> };
  };
};

const rateLimit = (req: Request, db: Db, key: string, windowSeconds: number, limit: number) =>
  careRateLimit(req, EXTRA_ORIGINS, db, "care-public", key, windowSeconds, limit);

async function features(req: Request, db: Db) {
  const { data, error } = await db.from("repair_settings").select(FEATURE_FLAGS).maybeSingle();
  if (error || !data) {
    if (error) console.error("care-public features failed");
    return json(req, 200, {
      ok: true,
      features: { tracking: false, guest_requests: false, portal: false },
    });
  }
  const on = data.care_enabled === true;
  return json(req, 200, {
    ok: true,
    features: {
      tracking: on && data.public_tracking_enabled === true,
      guest_requests: on && data.guest_submissions_enabled === true,
      portal: on && data.customer_portal_enabled === true,
    },
  });
}

Deno.serve(async (req: Request) => {
  const origin = req.headers.get("origin")?.trim() || "";
  if (!isCareOriginAllowed(origin, EXTRA_ORIGINS)) {
    console.warn("care-public rejected origin");
    return json(req, 403, { error: "origin_not_allowed" });
  }
  if (req.method === "OPTIONS") {
    return new Response(null, { status: 204, headers: careResponseHeaders(req, EXTRA_ORIGINS) });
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
  const secret = careServiceKey((name) => Deno.env.get(name));
  if (!url || !secret) return json(req, 500, { error: "server_not_configured" });

  const db: Db = createClient(url, secret, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  const ip = careClientIp(req);
  const ipFingerprint = await careIpFingerprint(ip);

  // The store asks for the flags on page load: own bucket, no body read, so
  // it can never use up the tracking or general budget.
  if (new URL(req.url).pathname.split("/").filter(Boolean).pop() === "features") {
    const limited = await rateLimit(
      req,
      db,
      `care-public:features:${ipFingerprint}`,
      RATE_WINDOW_SECONDS,
      FEATURES_LIMIT_PER_IP,
    );
    return limited ?? features(req, db);
  }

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
    return json(req, 200, { ok: true, repair: careWithoutRedundantName(data) });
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
      if (CARE_SUBMIT_ERRORS.has(error.message)) {
        const field = careAttributeField(error);
        return json(req, 422, field ? { error: error.message, field } : { error: error.message });
      }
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
