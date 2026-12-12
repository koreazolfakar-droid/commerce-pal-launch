import assert from "node:assert/strict";
import test from "node:test";
import { readFile } from "node:fs/promises";

const read = (path) => readFile(new URL(`../${path}`, import.meta.url), "utf8");

test("SSR mutation limiter trusts only the Cloudflare edge address", async () => {
  const source = await read("src/security/mutation-rate-limit.server.ts");
  assert.match(source, /headers\.get\("cf-connecting-ip"\)/);
  for (const header of ["true-client-ip", "x-real-ip", "x-forwarded-for"]) {
    assert.doesNotMatch(source, new RegExp(`headers\\.get\\("${header}"\\)`), header);
  }
  assert.match(source, /return "unknown";/);
});

test("public storefront Supabase reads are time-bounded and do not stack retries on SSR", async () => {
  const client = await read("src/integrations/supabase/publicClient.ts");
  assert.match(client, /AbortSignal\.timeout/);
  assert.match(client, /db: \{ retry: !IS_SERVER_RUNTIME \}/);
  const queries = await read("src/lib/queries.ts");
  assert.match(queries, /QUERY_RETRY_COUNT = typeof window === "undefined" \? 0 : 2/);
});
