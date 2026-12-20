// Shared by the Space Call Care Edge Functions (care-public, care-customer).
// No imports: the tests evaluate this file on its own.

// Browser origins allowed to call Care: exact matches only. No hosting suffix
// is trusted, because a suffix such as .lovable.app also matches every other
// app hosted there. A preview or staging host is added one at a time, as an
// exact https origin, through the comma-separated CARE_PUBLIC_ALLOWED_ORIGINS
// secret. Entries that are not a bare https origin (wildcards, paths, plain
// http) are ignored.
export const CARE_PRODUCTION_ORIGINS = new Set([
  "https://spacecallapp.store",
  "https://www.spacecallapp.store",
  "https://app.spacecallapp.store",
  "http://localhost:3000",
  "http://localhost:5173",
]);

export function careExtraOrigins(raw: string | undefined): Set<string> {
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

export function isCareOriginAllowed(origin: string, extra: Set<string>): boolean {
  return !origin || CARE_PRODUCTION_ORIGINS.has(origin) || extra.has(origin);
}

export function careResponseHeaders(req: Request, extra: Set<string>): Record<string, string> {
  const origin = req.headers.get("origin")?.trim() || "";
  return {
    ...(origin && isCareOriginAllowed(origin, extra)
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

export function careJson(
  req: Request,
  extra: Set<string>,
  status: number,
  body: Record<string, unknown>,
  headers?: Record<string, string>,
): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...careResponseHeaders(req, extra), ...(headers ?? {}) },
  });
}

export function careServiceKey(get: (name: string) => string | undefined): string {
  const raw = get("SUPABASE_SECRET_KEYS");
  if (raw) {
    try {
      const parsed = JSON.parse(raw) as Record<string, unknown>;
      const value = parsed.default ?? Object.values(parsed)[0];
      if (typeof value === "string" && value.trim()) return value.trim();
    } catch {
      // Fall back to the standard service-role secret.
    }
  }
  return get("SUPABASE_SERVICE_ROLE_KEY")?.trim() || "";
}

/**
 * Only the gateway-set Cloudflare header is trusted; X-Forwarded-For and
 * X-Real-IP are client-controlled. Missing values share one bucket.
 */
export function careClientIp(req: Request): string {
  const trustedIp = req.headers.get("cf-connecting-ip")?.trim() ?? "";
  return trustedIp && trustedIp.length <= 64 && !trustedIp.includes(",") ? trustedIp : "unknown";
}

export async function careIpFingerprint(ip: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(ip));
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join("");
}

export function isPlainObject(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

export type CareRpcResult = {
  data: unknown;
  error: { message: string; code?: string; details?: string | null } | null;
};
export type CareRpcDb = {
  rpc(fn: string, args?: Record<string, unknown>): PromiseLike<CareRpcResult>;
};
type RateRow = { allowed?: boolean; reset_at?: string } | null | undefined;

/** null when allowed; otherwise the 429 (or a fail-closed 503) to return. */
export async function careRateLimit(
  req: Request,
  extra: Set<string>,
  db: CareRpcDb,
  label: string,
  key: string,
  windowSeconds: number,
  limit: number,
): Promise<Response | null> {
  const { data, error } = await db.rpc("consume_edge_rate_limit", {
    _key: key,
    _window_seconds: windowSeconds,
    _limit: limit,
  });
  if (error) {
    console.error(`${label} rate limiter failed`, error.message);
    return careJson(req, extra, 503, { error: "temporarily_unavailable" });
  }
  const rate = (Array.isArray(data) ? data[0] : data) as RateRow;
  if (rate?.allowed) return null;
  const resetAt = typeof rate?.reset_at === "string" ? Date.parse(rate.reset_at) : NaN;
  const retryAfter = Number.isFinite(resetAt)
    ? Math.max(1, Math.ceil((resetAt - Date.now()) / 1000))
    : windowSeconds;
  return careJson(
    req,
    extra,
    429,
    { error: "rate_limited", retry_after: retryAfter },
    { "Retry-After": String(retryAfter) },
  );
}

// Validation outcomes a requester may see. Anything else is reported generically.
export const CARE_SUBMIT_ERRORS = new Set([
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

/** The custom field a care_attribute_* error is about, only when it is a clean key. */
export function careAttributeField(error: {
  message?: string;
  details?: string | null;
}): string | null {
  if (!String(error.message ?? "").startsWith("care_attribute_")) return null;
  const details = typeof error.details === "string" ? error.details : "";
  return /^[a-z][a-z0-9_]{0,63}$/.test(details) ? details : null;
}

/** A free-text device name adds nothing once a model is known, and may hold personal data. */
export function careWithoutRedundantName(repair: Record<string, unknown>): Record<string, unknown> {
  const device = repair.device;
  if (isPlainObject(device) && device.model) {
    return { ...repair, device: { ...device, custom_name: null } };
  }
  return repair;
}
