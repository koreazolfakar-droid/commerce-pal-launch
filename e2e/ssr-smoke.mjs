import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

// Run after build. CI preloads the deterministic Supabase read fixture; omit
// SPACE_CALL_VISUAL_FIXTURES for an optional read-only live storefront probe.
const { default: handler } = await import("../dist/server/index.mjs");
const pending = [];
const context = { waitUntil: (promise) => pending.push(promise), passThroughOnException() {} };

async function request(path) {
  let url = new URL(path, "https://spacecallapp.store");
  let response;
  for (let hop = 0; hop < 4; hop++) {
    response = await handler.fetch(new Request(url), {}, context);
    if (![301, 302, 307, 308].includes(response.status)) break;
    const location = response.headers.get("location");
    assert.ok(location, "Redirect must include a destination");
    url = new URL(location, url);
    assert.equal(
      url.origin,
      "https://spacecallapp.store",
      "SSR tests only follow internal redirects",
    );
  }
  const body = await response.text();
  assert.equal(response.status, 200, `${path} must render successfully`);
  return { response, body };
}

// Zustand omits its persist API on the server when browser storage is absent.
// Checkout must still render its pending shell without aborting the React stream.
const checkout = await request("/checkout");
assert.match(checkout.body, /aria-label="Loading cart"/);

const home = await request("/");
assert.equal((home.body.match(/<h1\b/g) ?? []).length, 1, "Homepage keeps exactly one H1");
assert.match(home.body, /data-testid="home-hero"/);

for (const [name, value] of Object.entries({
  "x-content-type-options": "nosniff",
  "x-frame-options": "SAMEORIGIN",
  "referrer-policy": "strict-origin-when-cross-origin",
  "permissions-policy":
    "camera=(), microphone=(self), geolocation=(self), payment=(), display-capture=()",
})) {
  assert.equal(home.response.headers.get(name), value);
}
const csp = home.response.headers.get("content-security-policy") ?? "";
assert.match(csp, /default-src 'self'/);
assert.match(csp, /(?:^|;\s*)media-src 'self' blob:(?:\s|;)/);
assert.doesNotMatch(csp, /(?:^|;\s*)script-src[^;]*\bblob:/);
assert.doesNotMatch(
  csp,
  /connect-src[^;]*myshopify|form-action[^;]*myshopify|frame-src[^;]*myshopify|checkout\.shopify\.com/,
);
const nonce = csp.match(/script-src[^;]*'nonce-([a-f0-9]{32})'/)?.[1];
assert.ok(nonce, "SSR CSP includes a request nonce");

const second = await request("/");
const secondNonce = (second.response.headers.get("content-security-policy") ?? "").match(
  /script-src[^;]*'nonce-([a-f0-9]{32})'/,
)?.[1];
assert.ok(secondNonce);
assert.notEqual(secondNonce, nonce, "Each SSR request gets a unique CSP nonce");

const help = await request("/help");
assert.match(help.body, /Help &amp; Support/);
assert.match(help.body, /href="https:\/\/wa\.me\//);
assert.doesNotMatch(help.body, /myshopify\.com|SHOPIFY_ACCOUNT_URL|secure Shopify account page/);

const privacy = await request("/privacy");
assert.equal((privacy.body.match(/<h1\b/g) ?? []).length, 1);

const shop = await request("/shop");
assert.equal((shop.body.match(/<h1\b/g) ?? []).length, 1);
const categories = await request("/categories");
assert.equal((categories.body.match(/<h1\b/g) ?? []).length, 1);

const brand = await request("/brand/samsung");
assert.equal(
  (brand.body.match(/<h1\b/g) ?? []).length,
  1,
  "Brand pages must survive SSR serialization",
);
assert.match(brand.body, /Samsung/);
assert.match(
  brand.body,
  /rel="canonical"[^>]*href="https:\/\/spacecallapp\.store\/brand\/samsung"/,
);

const search = await request("/search?q=Samsung");
assert.match(search.body, /Results for .*Samsung/);
assert.equal((search.body.match(/<h1\b/g) ?? []).length, 1);

const sitemap = await request("/sitemap.xml");
assert.match(sitemap.body, /https:\/\/spacecallapp\.store\//);
assert.equal(sitemap.response.headers.get("x-frame-options"), "SAMEORIGIN");

const robots = await readFile(new URL("../public/robots.txt", import.meta.url), "utf8");
assert.ok(!/^Disallow:\s*\/$/m.test(robots));

await Promise.allSettled(pending);
console.log(
  JSON.stringify({
    passed: true,
    source: process.env.SPACE_CALL_VISUAL_FIXTURES === "1" ? "supabase-fixture" : "supabase-native",
    paths: [
      "/checkout",
      "/",
      "/help",
      "/privacy",
      "/shop",
      "/categories",
      "/brand/samsung",
      "/search?q=Samsung",
      "/sitemap.xml",
    ],
  }),
);
process.exit(0);
