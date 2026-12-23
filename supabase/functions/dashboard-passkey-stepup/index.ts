import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2.119.2";
import { readBoundedText, RequestBodyTooLargeError } from "../_shared/requestBody.ts";

const PASSWORD_STAGE_WINDOW_MS = 5 * 60 * 1000;
const PASSKEY_ASSURANCE_MS = 8 * 60 * 60 * 1000;
const REQUEST_BODY_MAX_BYTES = 16 * 1024;

const allowedOrigins = new Set([
  "https://spacecallapp.store",
  "https://www.spacecallapp.store",
  "https://app.spacecallapp.store",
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

function originAllowed(origin: string) {
  if (allowedOrigins.has(origin)) return true;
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

function cors(req: Request) {
  const origin = req.headers.get("origin") ?? "";
  return {
    ...(originAllowed(origin)
      ? { "Access-Control-Allow-Origin": origin, Vary: "Origin" }
      : {}),
    "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Access-Control-Max-Age": "7200",
    "Cache-Control": "no-store",
    "Content-Type": "application/json; charset=utf-8",
  };
}

function json(req: Request, body: Record<string, unknown>, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: cors(req) });
}

function bearerToken(req: Request) {
  const authorization = req.headers.get("authorization")?.trim() ?? "";
  if (!authorization.toLowerCase().startsWith("bearer ")) return "";
  return authorization.slice(7).trim();
}

function decodeJwtPayload(token: string): Record<string, unknown> | null {
  const payload = token.split(".")[1];
  if (!payload) return null;

  try {
    const normalized = payload.replace(/-/g, "+").replace(/_/g, "/");
    const padded = normalized.padEnd(Math.ceil(normalized.length / 4) * 4, "=");
    const parsed = JSON.parse(atob(padded));
    return parsed && typeof parsed === "object"
      ? (parsed as Record<string, unknown>)
      : null;
  } catch {
    return null;
  }
}

function uuidLike(value: unknown): value is string {
  return (
    typeof value === "string" &&
    /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value)
  );
}

function latestPasskeyUse(data: unknown): string | null {
  const root = data && typeof data === "object" ? (data as Record<string, unknown>) : {};
  const passkeys = Array.isArray(data)
    ? data
    : Array.isArray(root.passkeys)
      ? root.passkeys
      : Array.isArray(root.data)
        ? root.data
        : [];

  let latest = 0;
  for (const item of passkeys) {
    if (!item || typeof item !== "object") continue;
    const value = (item as Record<string, unknown>).last_used_at;
    if (typeof value !== "string") continue;
    const timestamp = new Date(value).getTime();
    if (Number.isFinite(timestamp)) latest = Math.max(latest, timestamp);
  }

  return latest > 0 ? new Date(latest).toISOString() : null;
}

function hasRecentPrimaryAmr(claims: Record<string, unknown>, now: number) {
  const amr = Array.isArray(claims.amr) ? claims.amr : [];
  return amr.some((entry) => {
    if (!entry || typeof entry !== "object") return false;
    const item = entry as Record<string, unknown>;
    if (item.method !== "password" && item.method !== "recovery") return false;
    const timestamp =
      typeof item.timestamp === "number"
        ? item.timestamp * 1000
        : typeof item.timestamp === "string"
          ? Number(item.timestamp) * 1000
          : Number.NaN;
    return Number.isFinite(timestamp) && now - timestamp >= 0 && now - timestamp <= PASSWORD_STAGE_WINDOW_MS;
  });
}

function hasFreshTotpAmr(claims: Record<string, unknown>, now: number) {
  const amr = Array.isArray(claims.amr) ? claims.amr : [];
  return amr.some((entry) => {
    if (!entry || typeof entry !== "object") return false;
    const item = entry as Record<string, unknown>;
    if (item.method !== "totp") return false;
    const timestamp =
      typeof item.timestamp === "number"
        ? item.timestamp * 1000
        : typeof item.timestamp === "string"
          ? Number(item.timestamp) * 1000
          : Number.NaN;
    return (
      Number.isFinite(timestamp) &&
      now - timestamp >= 0 &&
      now - timestamp <= PASSWORD_STAGE_WINDOW_MS
    );
  });
}

function hasFreshPasskeyAmr(
  claims: Record<string, unknown>,
  ticketCreatedMs: number,
  now: number,
) {
  const amr = Array.isArray(claims.amr) ? claims.amr : [];
  return amr.some((entry) => {
    if (!entry || typeof entry !== "object") return false;
    const item = entry as Record<string, unknown>;
    if (item.method !== "passkey") return false;
    const timestamp = typeof item.timestamp === "number" || typeof item.timestamp === "string"
      ? Number(item.timestamp) * 1000
      : Number.NaN;

    return (
      Number.isSafeInteger(timestamp) &&
      // Auth records AMR timestamps in seconds, while tickets preserve milliseconds.
      timestamp >= Math.floor(ticketCreatedMs / 1000) * 1000 &&
      now - timestamp >= 0 &&
      now - timestamp <= PASSWORD_STAGE_WINDOW_MS
    );
  });
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: cors(req) });
  if (req.method !== "POST") return json(req, { error: "method_not_allowed" }, 405);
  const origin = req.headers.get("origin");
  if (origin !== null && !originAllowed(origin)) {
    return json(req, { error: "origin_not_allowed" }, 403);
  }

  const url = Deno.env.get("SUPABASE_URL");
  const serviceRole = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!url || !serviceRole) return json(req, { error: "server_not_configured" }, 503);

  const mainToken = bearerToken(req);
  if (!mainToken) return json(req, { error: "authentication_required" }, 401);

  const admin = createClient(url, serviceRole, {
    auth: {
      persistSession: false,
      autoRefreshToken: false,
      experimental: { passkey: true },
    },
  });

  // The function runs near the user (eu-central) but Auth and the database are
  // in Sydney, so every await below used to cost a ~300 ms round trip. The body
  // is read locally first; then the session check, the staff-role read and, for
  // "status", the assurance read run together. Their results are only used
  // after the session is validated and matches the token's sub and session_id,
  // and errors are returned in the same order as before.
  const claims = decodeJwtPayload(mainToken);
  const claimedUserId = claims && uuidLike(claims.sub) ? claims.sub : "";
  const sessionId =
    claims && typeof claims.session_id === "string" && uuidLike(claims.session_id)
      ? claims.session_id
      : "";

  let body: {
    action?: unknown;
    ticketId?: unknown;
    passkeyAccessToken?: unknown;
    passkeyId?: unknown;
  } = {};
  let bodyError: Response | null = null;
  try {
    const parsed = JSON.parse(await readBoundedText(req, REQUEST_BODY_MAX_BYTES));
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      bodyError = json(req, { error: "invalid_json" }, 400);
    } else {
      body = parsed;
    }
  } catch (error) {
    bodyError =
      error instanceof RequestBodyTooLargeError
        ? json(req, { error: "payload_too_large" }, 413)
        : json(req, { error: "invalid_json" }, 400);
  }

  const requestedAction = !bodyError && typeof body.action === "string" ? body.action : "";
  const statusNow = Date.now();
  const [userResult, roleResult, statusAssurance] = await Promise.all([
    admin.auth.getUser(mainToken),
    claimedUserId
      ? admin.from("user_roles").select("role").eq("user_id", claimedUserId).maybeSingle()
      : Promise.resolve(null),
    requestedAction === "status" && claimedUserId && sessionId
      ? admin
          .from("dashboard_passkey_session_assurance")
          .select("expires_at")
          .eq("session_id", sessionId)
          .eq("user_id", claimedUserId)
          .gt("expires_at", new Date(statusNow).toISOString())
          .maybeSingle()
      : Promise.resolve(null),
  ]);

  const {
    data: { user: mainUser },
    error: mainUserError,
  } = userResult;
  if (mainUserError || !mainUser?.id) {
    return json(req, { error: "authentication_required" }, 401);
  }

  if (!claims || claims.sub !== mainUser.id || !sessionId) {
    return json(req, { error: "invalid_session" }, 401);
  }

  // roleResult was read for claims.sub, which is now proven to be mainUser.id.
  if (!roleResult) return json(req, { error: "authorization_unavailable" }, 503);
  const { data: roleRow, error: roleError } = roleResult;
  if (roleError) return json(req, { error: "authorization_unavailable" }, 503);
  if (roleRow?.role !== "admin" && roleRow?.role !== "editor") {
    return json(req, { error: "dashboard_access_required" }, 403);
  }

  if (bodyError) return bodyError;

  const action = typeof body.action === "string" ? body.action : "";
  const now = Date.now();

  if (action === "begin" || action === "complete") {
    // Supabase requires AAL2 for passkey management once native MFA is enrolled.
    const { data: factors, error: factorsError } = await admin.auth.admin.mfa.listFactors({
      userId: mainUser.id,
    });
    if (factorsError) return json(req, { error: "authorization_unavailable" }, 503);
    if (!factors?.factors.some((factor) => factor.status === "verified")) {
      return json(req, { error: "verified_mfa_required" }, 403);
    }
  }

  if (action === "sensitive-status") {
    const ready = claims.aal === "aal2" && hasFreshTotpAmr(claims, now);
    return json(req, { ok: true, ready, method: ready ? "totp" : null });
  }

  if (action === "delete") {
    const passkeyId = typeof body.passkeyId === "string" ? body.passkeyId : "";
    if (!uuidLike(passkeyId)) {
      return json(req, { error: "invalid_passkey_id" }, 400);
    }
    if (claims.aal !== "aal2" || !hasFreshTotpAmr(claims, now)) {
      return json(req, { error: "fresh_totp_required" }, 403);
    }

    const { data: passkeys, error: passkeyListError } =
      await admin.auth.admin.passkey.listPasskeys({ userId: mainUser.id });
    if (passkeyListError) {
      return json(req, { error: "passkey_lookup_failed" }, 503);
    }

    const root =
      passkeys && typeof passkeys === "object"
        ? (passkeys as unknown as Record<string, unknown>)
        : {};
    const items = Array.isArray(passkeys)
      ? passkeys
      : Array.isArray(root.passkeys)
        ? root.passkeys
        : Array.isArray(root.data)
          ? root.data
          : [];
    const ownsPasskey = items.some(
      (item) =>
        item &&
        typeof item === "object" &&
        (item as Record<string, unknown>).id === passkeyId,
    );
    if (!ownsPasskey) {
      return json(req, { error: "passkey_not_found" }, 404);
    }

    const { error: deleteError } = await admin.auth.admin.passkey.deletePasskey({
      userId: mainUser.id,
      passkeyId,
    });
    if (deleteError) {
      return json(req, { error: "passkey_delete_failed" }, 503);
    }

    const userAgent = (req.headers.get("user-agent") ?? "").slice(0, 500);
    await admin.from("dashboard_security_events").insert({
      user_id: mainUser.id,
      session_id: sessionId,
      event_type: "passkey_deleted",
      user_agent: userAgent || null,
      metadata: {
        source: "dashboard-passkey-stepup",
        fresh_second_factor: "totp",
        passkey_id: passkeyId,
      },
    });

    return json(req, { ok: true });
  }

  if (action === "status") {
    // Read above, in parallel, for the same user and session (now validated).
    if (!statusAssurance) return json(req, { error: "stepup_unavailable" }, 503);
    const { data: assurance, error: assuranceError } = statusAssurance;

    if (assuranceError) return json(req, { error: "stepup_unavailable" }, 503);
    return json(req, { ok: true, ready: Boolean(assurance?.expires_at) });
  }

  if (action === "begin") {
    if (!hasRecentPrimaryAmr(claims, now)) {
      return json(req, { error: "recent_primary_auth_required" }, 403);
    }

    const { data: passkeys, error: passkeyError } =
      await admin.auth.admin.passkey.listPasskeys({ userId: mainUser.id });
    if (passkeyError) return json(req, { error: "passkey_lookup_failed" }, 503);

    const root =
      passkeys && typeof passkeys === "object"
        ? (passkeys as unknown as Record<string, unknown>)
        : {};
    const count = Array.isArray(passkeys)
      ? passkeys.length
      : Array.isArray(root.passkeys)
        ? root.passkeys.length
        : Array.isArray(root.data)
          ? root.data.length
          : 0;
    if (count < 1) return json(req, { error: "no_passkey_registered" }, 409);

    const baselineLastUsedAt = latestPasskeyUse(passkeys);
    const expiresAt = new Date(now + PASSWORD_STAGE_WINDOW_MS).toISOString();

    await admin
      .from("dashboard_passkey_stepup_tickets")
      .delete()
      .eq("user_id", mainUser.id)
      .lt("expires_at", new Date(now).toISOString());

    const { data: ticket, error: ticketError } = await admin
      .from("dashboard_passkey_stepup_tickets")
      .insert({
        user_id: mainUser.id,
        password_session_id: sessionId,
        baseline_last_used_at: baselineLastUsedAt,
        expires_at: expiresAt,
      })
      .select("id,expires_at")
      .single();

    if (ticketError || !ticket?.id) {
      return json(req, { error: "stepup_unavailable" }, 503);
    }

    return json(req, {
      ok: true,
      ticketId: ticket.id,
      expiresAt: ticket.expires_at,
    });
  }

  if (action === "complete") {
    if (!uuidLike(body.ticketId)) {
      return json(req, { error: "invalid_ticket" }, 400);
    }

    const passkeyAccessToken =
      typeof body.passkeyAccessToken === "string"
        ? body.passkeyAccessToken.trim()
        : "";
    if (!passkeyAccessToken || passkeyAccessToken.length > 8192) {
      return json(req, { error: "invalid_passkey_proof" }, 400);
    }

    const { data: ticket, error: ticketError } = await admin
      .from("dashboard_passkey_stepup_tickets")
      .select("id,user_id,password_session_id,baseline_last_used_at,created_at,expires_at,consumed_at")
      .eq("id", body.ticketId)
      .maybeSingle();

    if (ticketError) return json(req, { error: "stepup_unavailable" }, 503);
    if (
      !ticket ||
      ticket.user_id !== mainUser.id ||
      ticket.password_session_id !== sessionId ||
      ticket.consumed_at
    ) {
      return json(req, { error: "invalid_ticket" }, 403);
    }

    const ticketExpiry = new Date(ticket.expires_at).getTime();
    const ticketCreatedMs = new Date(ticket.created_at).getTime();
    if (
      !Number.isFinite(ticketExpiry) ||
      !Number.isFinite(ticketCreatedMs) ||
      ticketExpiry <= now
    ) {
      return json(req, { error: "ticket_expired" }, 403);
    }

    const {
      data: { user: passkeyUser },
      error: passkeyUserError,
    } = await admin.auth.getUser(passkeyAccessToken);
    if (passkeyUserError || !passkeyUser?.id || passkeyUser.id !== mainUser.id) {
      return json(req, { error: "passkey_identity_mismatch" }, 403);
    }

    const passkeyClaims = decodeJwtPayload(passkeyAccessToken);
    if (
      !passkeyClaims ||
      passkeyClaims.sub !== mainUser.id ||
      !uuidLike(passkeyClaims.session_id) ||
      passkeyClaims.session_id === sessionId ||
      !hasFreshPasskeyAmr(passkeyClaims, ticketCreatedMs, now)
    ) {
      return json(req, { error: "fresh_passkey_token_required" }, 403);
    }

    const { data: passkeys, error: passkeyError } =
      await admin.auth.admin.passkey.listPasskeys({ userId: mainUser.id });
    if (passkeyError) return json(req, { error: "passkey_lookup_failed" }, 503);

    const latestUsedAt = latestPasskeyUse(passkeys);
    const latestUsedMs = latestUsedAt ? new Date(latestUsedAt).getTime() : 0;
    const baselineMs = ticket.baseline_last_used_at
      ? new Date(ticket.baseline_last_used_at).getTime()
      : 0;

    if (
      !latestUsedMs ||
      latestUsedMs <= Math.max(baselineMs || 0, ticketCreatedMs - 1500) ||
      latestUsedMs > now ||
      now - latestUsedMs > PASSWORD_STAGE_WINDOW_MS
    ) {
      return json(req, { error: "fresh_passkey_required" }, 403);
    }

    const consumedAt = new Date(now).toISOString();
    const { data: consumed, error: consumeError } = await admin
      .from("dashboard_passkey_stepup_tickets")
      .update({ consumed_at: consumedAt })
      .eq("id", ticket.id)
      .is("consumed_at", null)
      .select("id")
      .maybeSingle();

    if (consumeError) return json(req, { error: "stepup_unavailable" }, 503);
    if (!consumed?.id) return json(req, { error: "ticket_already_used" }, 409);

    const assuranceExpiresAt = new Date(now + PASSKEY_ASSURANCE_MS).toISOString();
    const { error: assuranceError } = await admin
      .from("dashboard_passkey_session_assurance")
      .upsert(
        {
          session_id: sessionId,
          user_id: mainUser.id,
          verified_at: consumedAt,
          expires_at: assuranceExpiresAt,
          passkey_last_used_at: latestUsedAt,
        },
        { onConflict: "session_id" },
      );

    if (assuranceError) return json(req, { error: "stepup_unavailable" }, 503);

    const userAgent = (req.headers.get("user-agent") ?? "").slice(0, 500);
    await admin.from("dashboard_security_events").insert({
      user_id: mainUser.id,
      session_id: sessionId,
      event_type: "login_success",
      user_agent: userAgent || null,
      metadata: {
        second_factor: "passkey",
        assurance: "server_verified_webauthn_stepup",
      },
    });

    return json(req, {
      ok: true,
      method: "passkey",
      expiresAt: assuranceExpiresAt,
    });
  }

  return json(req, { error: "invalid_action" }, 400);
});
