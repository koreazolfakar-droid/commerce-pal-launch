import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient, type SupabaseClient } from "npm:@supabase/supabase-js@2.116.0";

import { createHandler, type Filter, type PiiDb, type Row } from "./handler.ts";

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

function publishableKey() {
  const raw = Deno.env.get("SUPABASE_PUBLISHABLE_KEYS");
  if (raw) {
    try {
      const parsed = JSON.parse(raw) as Record<string, unknown>;
      const value = parsed.default ?? Object.values(parsed)[0];
      if (typeof value === "string" && value.trim()) return value.trim();
    } catch {
      // Fall back to the legacy anon key below.
    }
  }
  return Deno.env.get("SUPABASE_ANON_KEY")?.trim() || "";
}

const clientOptions = { auth: { persistSession: false, autoRefreshToken: false } };

// Exported so a test harness can run the real handler on its own port without
// double-binding Deno.serve's default port (see the `import.meta.main` guard below).
export function createDb(): PiiDb | null {
  const url = Deno.env.get("SUPABASE_URL")?.trim() || "";
  const secret = serviceKey();
  const anon = publishableKey();
  if (!url || !secret || !anon) return null;
  const service = createClient(url, secret, clientOptions);
  // Caller-scoped clients run as the `authenticated` role, so RLS applies.
  const asUser = (token: string) =>
    createClient(url, anon, {
      ...clientOptions,
      global: { headers: { Authorization: `Bearer ${token}` } },
    });
  const client = (token?: string): SupabaseClient => (token ? asUser(token) : service);

  // The supabase-js builder types differ per table; this adapter only uses .eq/.in.
  // deno-lint-ignore no-explicit-any
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const applyFilters = (query: any, filters: Filter[]) => {
    for (const filter of filters) {
      query =
        filter.op === "in"
          ? query.in(filter.column, filter.value as unknown[])
          : query.eq(filter.column, filter.value);
    }
    return query;
  };

  return {
    async getUser(token) {
      const { data, error } = await service.auth.getUser(token);
      if (error || !data.user) return null;
      return {
        id: data.user.id,
        email: data.user.email ?? null,
        phone: data.user.phone ?? null,
        userMetadata: (data.user.user_metadata ?? {}) as Record<string, unknown>,
      };
    },
    async rpc(name, args, userToken) {
      const { data, error } = await client(userToken).rpc(name, args);
      return { data, error };
    },
    async select(table, columns, filters, options = {}) {
      let query = applyFilters(client(options.userToken).from(table).select(columns), filters);
      for (const order of options.order ?? [])
        query = query.order(order.column, { ascending: order.ascending });
      if (options.limit) query = query.limit(options.limit);
      const { data, error } = await query;
      return { data: (data ?? null) as Row[] | null, error };
    },
    async update(table, values, filters, returning) {
      const { data, error } = await applyFilters(
        service.from(table).update(values),
        filters,
      ).select(returning);
      return { data: (data ?? null) as Row[] | null, error };
    },
    async insert(table, values, returning) {
      const { data, error } = await service.from(table).insert(values).select(returning);
      return { data: (data ?? null) as Row[] | null, error };
    },
  };
}

// Supabase's Edge Runtime always loads this file as the entrypoint, so this
// still runs there exactly as before. A test harness that imports `createDb`
// from this module (rather than running it directly) does not trigger a
// second `Deno.serve` on the default port.
if (import.meta.main) {
  Deno.serve(createHandler({ db: createDb(), env: (name) => Deno.env.get(name) }));
}
