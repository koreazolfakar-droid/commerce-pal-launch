import { createClient } from "@supabase/supabase-js";
import type { Database } from "./types";

const DEFAULT_SUPABASE_URL = "https://rtwyankpxtffqqrasyzw.supabase.co";
const DEFAULT_SUPABASE_PUBLISHABLE_KEY = "sb_publishable_iJlqEj16CQ7YKOqAjYWaGQ_LiszVYE0";
const CANONICAL_SUPABASE_HOST = "rtwyankpxtffqqrasyzw.supabase.co";

function isCanonicalSupabaseUrl(value: string | undefined): value is string {
  if (!value) return false;
  try {
    const url = new URL(value);
    return url.protocol === "https:" && url.hostname === CANONICAL_SUPABASE_HOST;
  } catch {
    return false;
  }
}

function isNewSupabaseApiKey(value: string): boolean {
  return value.startsWith("sb_publishable_") || value.startsWith("sb_secret_");
}

const IS_SERVER_RUNTIME = typeof window === "undefined";
/**
 * Upper bound for one storefront read. SSR must answer quickly when Supabase is
 * unreachable instead of stacking client retries (≈22 s before this bound).
 */
export const PUBLIC_SUPABASE_TIMEOUT_MS = IS_SERVER_RUNTIME ? 6_000 : 15_000;

function withTimeout(init: RequestInit | undefined, timeoutMs: number): RequestInit {
  if (typeof AbortSignal === "undefined" || typeof AbortSignal.timeout !== "function") {
    return init ?? {};
  }
  const timeout = AbortSignal.timeout(timeoutMs);
  const signal =
    init?.signal && typeof AbortSignal.any === "function"
      ? AbortSignal.any([init.signal, timeout])
      : (init?.signal ?? timeout);
  return { ...init, signal };
}

function createSupabaseFetch(supabaseKey: string): typeof fetch {
  let legacyCatalogUntil = 0;
  return async (input, rawInit) => {
    const init = withTimeout(rawInit, PUBLIC_SUPABASE_TIMEOUT_MS);
    const headers = new Headers(
      typeof Request !== "undefined" && input instanceof Request ? input.headers : undefined,
    );

    if (init?.headers) {
      new Headers(init.headers).forEach((value, key) => headers.set(key, value));
    }

    if (
      isNewSupabaseApiKey(supabaseKey) &&
      headers.get("Authorization") === `Bearer ${supabaseKey}`
    ) {
      headers.delete("Authorization");
    }

    headers.set("apikey", supabaseKey);
    const options = { ...init, headers };
    const request = input instanceof Request ? input : null;
    const url = new URL(request?.url ?? String(input));
    const select = url.searchParams.get("select");
    if (
      url.hostname !== CANONICAL_SUPABASE_HOST ||
      !/^\/rest\/v1\/store_product(?:s|_variants)$/.test(url.pathname) ||
      (init?.method ?? request?.method ?? "GET").toUpperCase() !== "GET" ||
      !select?.includes(",catalog_details")
    ) {
      return fetch(input, options);
    }

    // The Worker preview reads the live catalog before release migrations.
    // Retry only the optional projection when PostgREST reports a missing column.
    const legacyProjection = () => {
      url.searchParams.set("select", select.replace(/,catalog_details(?=[,)]|$)/g, ""));
      return fetch(request ? new Request(url, request) : url, options);
    };
    if (Date.now() < legacyCatalogUntil) return legacyProjection();
    const response = await fetch(input, options);
    if (response.status !== 400) return response;
    const problem = await response
      .clone()
      .json()
      .catch(() => null);
    if (problem?.code !== "42703" || !String(problem.message).includes("catalog_details")) {
      return response;
    }
    legacyCatalogUntil = Date.now() + 30000;
    return legacyProjection();
  };
}

export function getPublicSupabaseConfig() {
  const viteEnv = import.meta.env as Record<string, string | undefined>;
  const nodeEnv = typeof process !== "undefined" ? process.env : undefined;

  const viteUrl = viteEnv["VITE_SUPABASE_URL"];
  const nodeUrl = nodeEnv?.["SUPABASE_URL"];

  if (isCanonicalSupabaseUrl(viteUrl)) {
    return {
      url: viteUrl,
      key: viteEnv["VITE_SUPABASE_PUBLISHABLE_KEY"] || DEFAULT_SUPABASE_PUBLISHABLE_KEY,
    };
  }

  if (isCanonicalSupabaseUrl(nodeUrl)) {
    return {
      url: nodeUrl,
      key: nodeEnv?.["SUPABASE_PUBLISHABLE_KEY"] || DEFAULT_SUPABASE_PUBLISHABLE_KEY,
    };
  }

  // Public storefront reads must never drift to another Supabase project because
  // a hosting runtime still has stale environment variables. Dashboard/private
  // server integrations keep their own independently configured clients.
  return {
    url: DEFAULT_SUPABASE_URL,
    key: DEFAULT_SUPABASE_PUBLISHABLE_KEY,
  };
}

function createPublicSupabaseClient() {
  const { url, key } = getPublicSupabaseConfig();
  return createClient<Database>(url, key, {
    global: {
      fetch: createSupabaseFetch(key),
    },
    // On the server, React Query owns retries; PostgREST's own 3x backoff
    // would multiply them and hold the SSR response for ~20 s during outages.
    db: { retry: !IS_SERVER_RUNTIME },
    auth: {
      persistSession: false,
      autoRefreshToken: false,
      detectSessionInUrl: false,
    },
  });
}

let publicClient: ReturnType<typeof createPublicSupabaseClient> | undefined;

/**
 * Public storefront client.
 *
 * The client is created lazily so SSR module evaluation never depends on
 * Supabase initialization. Requests begin only when the native storefront
 * data layer actually needs the public client.
 */
export const publicSupabase = new Proxy({} as ReturnType<typeof createPublicSupabaseClient>, {
  get(_, prop, receiver) {
    if (!publicClient) publicClient = createPublicSupabaseClient();
    return Reflect.get(publicClient, prop, receiver);
  },
});
