import { supabaseAdmin } from "@/integrations/supabase/client.server";

export type MutationRateLimitDecision = {
  allowed: boolean;
  retryAfter: number;
  unavailable?: boolean;
};

type RateLimitOptions = {
  /** A separate count per address, for requests that the shared limit does not fit. */
  scope?: string;
  limit: number;
  windowSeconds: number;
};

function runtimeEnvValue(env: unknown, key: string) {
  if (!env || typeof env !== "object") return "";
  const value = (env as Record<string, unknown>)[key];
  return typeof value === "string" ? value.trim() : "";
}

function syncServerSupabaseEnv(env: unknown) {
  for (const key of ["SUPABASE_URL", "SUPABASE_SERVICE_ROLE_KEY"] as const) {
    if (process.env[key]) continue;
    const value = runtimeEnvValue(env, key);
    if (value) process.env[key] = value;
  }
}

/**
 * Only Cloudflare's edge-set CF-Connecting-IP is trusted: Cloudflare overwrites
 * any client-supplied value. True-Client-IP, X-Real-IP and X-Forwarded-For are
 * client-controlled whenever a request does not traverse Cloudflare, so rotating
 * forged values would otherwise mint a fresh rate-limit bucket per request.
 * Requests without a trusted address share one conservative bucket.
 */
export function trustedClientAddress(request: Request) {
  const value = request.headers.get("cf-connecting-ip")?.trim() ?? "";
  if (!value || value.length > 64 || !/^[0-9A-Fa-f:.]+$/.test(value)) return "unknown";
  return value;
}

async function sha256(value: string) {
  const bytes = new TextEncoder().encode(value);
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return Array.from(new Uint8Array(digest), (byte) =>
    byte.toString(16).padStart(2, "0"),
  ).join("");
}

export async function consumeSharedMutationRateLimit(
  request: Request,
  env: unknown,
  options: RateLimitOptions,
): Promise<MutationRateLimitDecision> {
  syncServerSupabaseEnv(env);

  const addressHash = await sha256(`mutation|${trustedClientAddress(request)}`);
  const key = `${options.scope ?? "server-mutation"}:${addressHash}`;

  try {
    const { data, error } = await supabaseAdmin.rpc("consume_edge_rate_limit", {
      _key: key,
      _window_seconds: options.windowSeconds,
      _limit: options.limit,
    });

    if (error) throw error;
    const decision = Array.isArray(data) ? data[0] : null;
    if (!decision || typeof decision.allowed !== "boolean") {
      throw new Error("Shared rate limiter returned no decision.");
    }

    const resetAt = new Date(decision.reset_at).getTime();
    const retryAfter =
      decision.allowed || !Number.isFinite(resetAt)
        ? 0
        : Math.max(1, Math.ceil((resetAt - Date.now()) / 1000));

    return { allowed: decision.allowed, retryAfter };
  } catch (error) {
    console.error("[security] shared mutation rate limiter unavailable", error);
    return { allowed: false, retryAfter: 1, unavailable: true };
  }
}
