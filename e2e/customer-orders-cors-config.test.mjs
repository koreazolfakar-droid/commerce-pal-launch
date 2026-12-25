import assert from "node:assert/strict";
import test from "node:test";
import { readFile } from "node:fs/promises";

const read = (path) => readFile(new URL("../" + path, import.meta.url), "utf8");

const [config, customerOrders] = await Promise.all([
  read("supabase/config.toml"),
  read("supabase/functions/customer-orders/index.ts"),
]);

test("customer order history remains JWT-protected", () => {
  assert.match(
    config,
    /\[functions\.customer-orders\][\s\S]*?verify_jwt\s*=\s*true/,
  );
  assert.match(customerOrders, /db\.auth\.getUser\(token\)/);
});

test("customer-orders allows trusted app and preview origins but rejects arbitrary origins", () => {
  assert.match(customerOrders, /https:\/\/app\.spacecallapp\.store/);
  assert.match(customerOrders, /TRUSTED_PREVIEW_SUFFIXES/);
  assert.match(customerOrders, /\.lovable\.app/);
  assert.match(customerOrders, /\.lovableproject\.com/);
  assert.match(customerOrders, /function isAllowedOrigin/);
  assert.match(customerOrders, /url\.protocol === "https:"/);
  assert.match(customerOrders, /origin_not_allowed/);
  assert.match(customerOrders, /customer-orders rejected origin/);
});

// Runs the real origin block from customer-orders with a stub Deno.env so the
// production default (no ALLOW_NON_PRODUCTION_ORIGINS) is tested by behaviour.
function originChecker(env) {
  const start = customerOrders.indexOf("const PRODUCTION_ORIGINS");
  const end = customerOrders.indexOf("const RATE_WINDOW_SECONDS");
  assert.ok(start >= 0 && end > start, "origin block must exist");
  const block = customerOrders.slice(start, end).replace("(origin: string)", "(origin)");
  const Deno = { env: { get: (key) => env[key] } };
  return new Function("Deno", "URL", `${block}\nreturn isAllowedOrigin;`)(Deno, URL);
}

test("customer-orders accepts only store origins in production, like create-order", () => {
  assert.match(customerOrders, /const PRODUCTION_ORIGINS = new Set/);
  assert.match(customerOrders, /ALLOW_NON_PRODUCTION_ORIGINS/);
  assert.match(customerOrders, /if \(!allowNonProductionOrigins\(\)\) return false/);
  assert.doesNotMatch(customerOrders, /const ALLOWED_ORIGINS/);

  const production = originChecker({});
  for (const origin of [
    "https://spacecallapp.store",
    "https://www.spacecallapp.store",
    "https://app.spacecallapp.store",
    "",
  ]) {
    assert.equal(production(origin), true, origin || "(no origin)");
  }
  for (const origin of [
    "http://localhost:3000",
    "http://localhost:5173",
    "https://preview.lovable.app",
    "https://x.lovableproject.com",
    "https://x.gpt-eng.com",
    "https://attacker.example",
    "http://spacecallapp.store",
  ]) {
    assert.equal(production(origin), false, origin);
  }

  const local = originChecker({ ALLOW_NON_PRODUCTION_ORIGINS: " TRUE " });
  assert.equal(local("http://localhost:5173"), true);
  assert.equal(local("https://preview.lovable.app"), true);
  assert.equal(local("http://preview.lovable.app"), false);
  assert.equal(local("https://attacker.example"), false);
});
