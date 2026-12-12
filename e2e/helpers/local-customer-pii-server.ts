// Test-only harness: runs the real customer-pii handler (the same code that
// is deployed) on a non-default port, so the acceptance test's isolated
// Supabase stack (which excludes the edge-runtime container) can still
// exercise real staff decryption, auditing and rate limiting instead of a
// stub. Never used outside e2e/dashboard-commerce-acceptance.mjs.
import { createHandler } from "../../supabase/functions/customer-pii/handler.ts";
import { createDb } from "../../supabase/functions/customer-pii/index.ts";

const port = Number(Deno.env.get("PORT")) || 8010;
Deno.serve(
  { port, hostname: "127.0.0.1" },
  createHandler({ db: createDb(), env: (name) => Deno.env.get(name) }),
);
