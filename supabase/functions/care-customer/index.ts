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

// Space Call Care customer portal: a signed-in customer's own repairs. It is
// the only caller of the customer database paths, which trust the user id
// they are given, so that id always comes from the verified token
// (auth.getUser), never from the request. Fails closed:
// - the gateway (verify_jwt) and this function both require a real session;
//   anonymous Supabase users are refused;
// - the database answers only while Care and the customer portal are on;
// - per-user limits before the body is read, plus per-user and per-IP limits
//   on submit and claim;
// - another customer's repair looks exactly like one that does not exist;
// - contact details and device identifiers are masked before they leave;
// - the tracking code is never returned, and nothing secret is logged.
// - files the shop shared come back as a 5-minute signed link to that one
//   object; the storage path and the link are never logged.

const EXTRA_ORIGINS = careExtraOrigins(Deno.env.get("CARE_PUBLIC_ALLOWED_ORIGINS"));

const SUBMIT_MAX_BYTES = 24 * 1024;
const OTHER_MAX_BYTES = 8 * 1024;
const USER_WINDOW_SECONDS = 10 * 60;
const USER_LIMIT = 120;
const HOUR = 60 * 60;
const SUBMIT_PER_USER = 5;
const SUBMIT_PER_IP = 10;
const CLAIM_PER_USER = 20;
const CLAIM_PER_IP = 30;
const PAGE_SIZE = 20;
const MAX_PAGE = 500;
const IDEMPOTENCY_KEY = /^[A-Za-z0-9_-]{32,128}$/;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const FILES_BUCKET = "repair-private";
const SIGNED_URL_SECONDS = 300;
const FILTERS = new Set(["all", "active", "awaiting_approval", "ready_for_pickup", "completed"]);

type AuthUser = { id: string; is_anonymous?: boolean };
type Db = CareRpcDb & {
  storage: {
    from(bucket: string): {
      createSignedUrl(
        path: string,
        expiresIn: number,
      ): PromiseLike<{ data: { signedUrl: string } | null; error: { message: string } | null }>;
    };
  };
  auth: {
    getUser(token: string): PromiseLike<{
      data: { user: AuthUser | null };
      error: { message: string } | null;
    }>;
  };
};

const json = (req: Request, status: number, body: Record<string, unknown>) =>
  careJson(req, EXTRA_ORIGINS, status, body);

const rateLimit = (req: Request, db: Db, key: string, windowSeconds: number, limit: number) =>
  careRateLimit(req, EXTRA_ORIGINS, db, "care-customer", key, windowSeconds, limit);

function bearerToken(req: Request) {
  const authorization = req.headers.get("authorization")?.trim() || "";
  if (!authorization.toLowerCase().startsWith("bearer ")) return "";
  return authorization.slice(7).trim();
}

const boundedText = (value: unknown, max: number): value is string =>
  typeof value === "string" && value.length >= 1 && value.length <= max;

function maskPhone(value: unknown) {
  if (typeof value !== "string" || !value.trim()) return null;
  return "•••" + value.replace(/\D/g, "").slice(-3);
}

function maskEmail(value: unknown) {
  if (typeof value !== "string" || !value.trim()) return null;
  const at = value.lastIndexOf("@");
  return at > 0 ? `${value[0]}•••${value.slice(at)}` : "•••";
}

function maskIdentifier(value: unknown) {
  if (typeof value !== "string" || !value.trim()) return null;
  return value.length <= 4 ? "•••" : "•••" + value.slice(-4);
}

/** The owner view, masked here so full contact details and identifiers never reach a browser. */
function maskedOwnerRepair(repair: Record<string, unknown>) {
  const contact = isPlainObject(repair.contact) ? repair.contact : {};
  const identifiers = isPlainObject(repair.device_identifiers) ? repair.device_identifiers : {};
  return {
    ...careWithoutRedundantName(repair),
    contact: {
      name: contact.name ?? null,
      phone: maskPhone(contact.phone),
      email: maskEmail(contact.email),
      preferred_channel: contact.preferred_channel ?? null,
    },
    device_identifiers: {
      serial_number: maskIdentifier(identifiers.serial_number),
      imei: maskIdentifier(identifiers.imei),
    },
  };
}

/** Database errors every action shares; null when the caller should map it. */
function commonError(req: Request, action: string, error: { message: string; code?: string }) {
  if (error.message === "care_disabled") return json(req, 404, { error: "not_available" });
  if (error.message === "care_authentication_required") {
    return json(req, 401, { error: "invalid_session" });
  }
  console.error(`care-customer ${action} failed`, error.code ?? "");
  return json(req, 503, { error: "temporarily_unavailable" });
}

Deno.serve(async (req: Request) => {
  const origin = req.headers.get("origin")?.trim() || "";
  if (!isCareOriginAllowed(origin, EXTRA_ORIGINS)) {
    console.warn("care-customer rejected origin");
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
  if (Number.isFinite(contentLength) && contentLength > SUBMIT_MAX_BYTES) {
    return json(req, 413, { error: "payload_too_large" });
  }

  const url = Deno.env.get("SUPABASE_URL")?.trim() || "";
  const secret = careServiceKey((name) => Deno.env.get(name));
  if (!url || !secret) return json(req, 500, { error: "server_not_configured" });

  const token = bearerToken(req);
  if (!token) return json(req, 401, { error: "authentication_required" });

  const db: Db = createClient(url, secret, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const { data: authData, error: authError } = await db.auth.getUser(token);
  const user = authData?.user;
  if (authError || !user) return json(req, 401, { error: "invalid_session" });
  if (user.is_anonymous === true) return json(req, 403, { error: "account_required" });

  const userLimited = await rateLimit(
    req,
    db,
    `care-customer:user:${user.id}`,
    USER_WINDOW_SECONDS,
    USER_LIMIT,
  );
  if (userLimited) return userLimited;

  let raw: string;
  let body: Record<string, unknown>;
  try {
    raw = await readBoundedText(req, SUBMIT_MAX_BYTES);
    const parsed = JSON.parse(raw);
    if (!isPlainObject(parsed)) return json(req, 400, { error: "invalid_request" });
    body = parsed;
  } catch (error) {
    if (error instanceof RequestBodyTooLargeError) {
      return json(req, 413, { error: "payload_too_large" });
    }
    return json(req, 400, { error: "invalid_json" });
  }
  if (body.action !== "submit" && new TextEncoder().encode(raw).length > OTHER_MAX_BYTES) {
    return json(req, 413, { error: "payload_too_large" });
  }

  if (body.action === "list") {
    const filter = body.filter ?? "all";
    const page = body.page ?? 0;
    if (
      typeof filter !== "string" ||
      !FILTERS.has(filter) ||
      typeof page !== "number" ||
      !Number.isInteger(page) ||
      page < 0 ||
      page > MAX_PAGE
    ) {
      return json(req, 400, { error: "invalid_request" });
    }
    const { data, error } = await db.rpc("care_customer_repairs_internal", {
      p_user_id: user.id,
      p_filter: filter,
      p_limit: PAGE_SIZE,
      p_offset: page * PAGE_SIZE,
    });
    if (error) return commonError(req, "list", error);
    if (!isPlainObject(data)) return json(req, 503, { error: "temporarily_unavailable" });
    const rows = Array.isArray(data.rows)
      ? data.rows.map((row) => (isPlainObject(row) ? careWithoutRedundantName(row) : row))
      : [];
    return json(req, 200, { ok: true, summary: data.summary ?? null, rows, page_size: PAGE_SIZE });
  }

  if (body.action === "get") {
    if (!boundedText(body.reference, 32)) return json(req, 400, { error: "invalid_request" });
    const { data, error } = await db.rpc("care_customer_repair_internal", {
      p_user_id: user.id,
      p_reference: body.reference,
    });
    if (error) return commonError(req, "get", error);
    // Not yours and does not exist look the same.
    if (!isPlainObject(data)) return json(req, 404, { error: "not_found" });
    return json(req, 200, { ok: true, repair: maskedOwnerRepair(data) });
  }

  if (body.action === "submit") {
    const { payload, idempotency_key: idempotencyKey } = body;
    if (
      !isPlainObject(payload) ||
      typeof idempotencyKey !== "string" ||
      !IDEMPOTENCY_KEY.test(idempotencyKey)
    ) {
      return json(req, 400, { error: "invalid_request" });
    }
    const ipFingerprint = await careIpFingerprint(careClientIp(req));
    const limited =
      (await rateLimit(req, db, `care-customer:submit:${user.id}`, HOUR, SUBMIT_PER_USER)) ??
      (await rateLimit(req, db, `care-customer:submit-ip:${ipFingerprint}`, HOUR, SUBMIT_PER_IP));
    if (limited) return limited;

    const { data, error } = await db.rpc("care_customer_submit_internal", {
      p_user_id: user.id,
      p_payload: payload,
      p_idempotency_key: idempotencyKey,
    });
    if (error) {
      if (error.message === "care_idempotency_conflict") {
        return json(req, 409, { error: "idempotency_conflict" });
      }
      if (CARE_SUBMIT_ERRORS.has(error.message)) {
        const field = careAttributeField(error);
        return json(req, 422, field ? { error: error.message, field } : { error: error.message });
      }
      return commonError(req, "submit", error);
    }
    if (!isPlainObject(data)) return json(req, 503, { error: "temporarily_unavailable" });
    // The customer follows the repair in the account: no tracking code here.
    return json(req, data.replayed === true ? 200 : 201, {
      ok: true,
      reference: data.reference,
      status: data.status,
      replayed: data.replayed === true,
    });
  }

  if (body.action === "claim") {
    if (!boundedText(body.reference, 32) || !boundedText(body.code, 64)) {
      return json(req, 400, { error: "invalid_request" });
    }
    const ipFingerprint = await careIpFingerprint(careClientIp(req));
    const limited =
      (await rateLimit(req, db, `care-customer:claim:${user.id}`, HOUR, CLAIM_PER_USER)) ??
      (await rateLimit(req, db, `care-customer:claim-ip:${ipFingerprint}`, HOUR, CLAIM_PER_IP));
    if (limited) return limited;

    const { data, error } = await db.rpc("care_claim_repair_internal", {
      p_user_id: user.id,
      p_reference: body.reference,
      p_secret: body.code,
    });
    if (error) return commonError(req, "claim", error);
    // Wrong code, unknown reference, someone else's repair, expired, revoked
    // and locked all look the same.
    if (!isPlainObject(data)) return json(req, 404, { error: "not_found" });
    return json(req, 200, {
      ok: true,
      reference: data.reference,
      claimed: data.claimed === true,
      already_owned: data.already_owned === true,
    });
  }

  if (body.action === "attachment") {
    const attachmentId = body.attachment_id;
    if (
      !boundedText(body.reference, 32) ||
      typeof attachmentId !== "string" ||
      !UUID.test(attachmentId)
    ) {
      return json(req, 400, { error: "invalid_request" });
    }
    const { data, error } = await db.rpc("care_customer_attachment_internal", {
      p_user_id: user.id,
      p_reference: body.reference,
      p_attachment_id: attachmentId,
    });
    if (error) return commonError(req, "attachment", error);
    // Not yours, not shared, archived and missing all look the same.
    if (data === null || data === undefined) return json(req, 404, { error: "not_found" });
    if (!isPlainObject(data) || typeof data.storage_path !== "string" || !data.storage_path) {
      console.error("care-customer attachment: unexpected answer");
      return json(req, 503, { error: "temporarily_unavailable" });
    }
    // A short-lived link to this one object. The signed URL contains the
    // object path (the owner's repair id and the file id, both already known
    // to them); the path is never returned or logged on its own.
    let signed: string | null = null;
    try {
      const result = await db.storage
        .from(FILES_BUCKET)
        .createSignedUrl(data.storage_path, SIGNED_URL_SECONDS);
      signed = result.error ? null : (result.data?.signedUrl ?? null);
    } catch {
      signed = null;
    }
    if (!signed) {
      console.error("care-customer attachment: signing failed");
      return json(req, 503, { error: "temporarily_unavailable" });
    }
    return json(req, 200, {
      ok: true,
      url: signed,
      expires_in: SIGNED_URL_SECONDS,
      mime_type: typeof data.mime_type === "string" ? data.mime_type : null,
    });
  }

  return json(req, 400, { error: "unknown_action" });
});
