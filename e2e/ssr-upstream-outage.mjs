import assert from "node:assert/strict";

// Run after build. Simulates an unreachable Supabase API: catalog SSR pages must
// fail fast (bounded attempt, no stacked retries) instead of hanging ~22 s.
const realFetch = globalThis.fetch;
let upstreamCalls = 0;
globalThis.fetch = async (input, init) => {
  const url = new URL(input instanceof Request ? input.url : String(input));
  if (url.hostname.endsWith(".supabase.co")) {
    upstreamCalls += 1;
    throw new TypeError("fetch failed (simulated upstream outage)");
  }
  return realFetch(input, init);
};

const { default: handler } = await import("../dist/server/index.mjs");
const context = { waitUntil() {}, passThroughOnException() {} };
const quiet = console.error;
console.error = () => {};
const results = [];
try {
  for (const path of ["/shop", "/categories"]) {
    upstreamCalls = 0;
    const started = Date.now();
    const response = await handler.fetch(new Request(`https://spacecallapp.store${path}`), {}, context);
    const body = await response.text();
    const elapsed = Date.now() - started;
    results.push({ path, status: response.status, elapsed, upstreamCalls });
    assert.ok(elapsed < 5_000, `${path} must fail fast during an outage (took ${elapsed} ms)`);
    // /categories issues ~10 distinct parallel reads; before the fix each one was
    // retried 3x by PostgREST and 2x more by React Query (≈90 calls, ≈22 s).
    assert.ok(upstreamCalls <= 12, `${path} must not stack retries (${upstreamCalls} upstream calls)`);
    assert.ok(body.length > 0, `${path} renders an error document`);
    assert.doesNotMatch(body, /simulated upstream outage/, "internal errors are not leaked");
  }
} finally {
  console.error = quiet;
}
console.log(JSON.stringify({ passed: true, results }));
process.exit(0);
