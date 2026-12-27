// Starts the dashboard against the LOCAL Supabase stack and opens staff pages.
// Never points at a hosted project: commerce-dev-server refuses non-local APIs.
import { spawn } from "node:child_process";
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "@playwright/test";

import { status } from "./stack.mjs";

const root = fileURLToPath(new URL("../..", import.meta.url));
export const BASE_URL = "http://localhost:5173";

async function waitForFrontend(child, output) {
  const deadline = Date.now() + 180_000;
  while (Date.now() < deadline) {
    if (child.exitCode !== null) throw new Error(`dev server exited:\n${output()}`);
    try {
      if ((await fetch(`${BASE_URL}/dashboard`)).ok) return;
    } catch {
      // not listening yet
    }
    await new Promise((resolve) => setTimeout(resolve, 1000));
  }
  throw new Error(`dev server did not start:\n${output()}`);
}

/** Starts the dev server; `env` adds build variables such as VITE_CARE_PORTAL_ENABLED. */
export async function startCareUi({ env = {} } = {}) {
  let log = "";
  const frontend = spawn(process.execPath, ["e2e/helpers/commerce-dev-server.mjs"], {
    cwd: root,
    env: {
      ...process.env,
      VITE_CARE_PORTAL_ENABLED: "false",
      // The site's own server needs these, as in production: support chats go through it.
      SUPABASE_URL: status.API_URL,
      SUPABASE_SERVICE_ROLE_KEY: status.SERVICE_ROLE_KEY,
      ...env,
      VITE_SUPABASE_URL: `${BASE_URL}/__test-supabase`,
      SPACE_CALL_LOCAL_API_URL: status.API_URL.replace(/\/$/, ""),
      VITE_SUPABASE_PUBLISHABLE_KEY: status.ANON_KEY,
    },
    stdio: ["ignore", "pipe", "pipe"],
  });
  frontend.stdout.on("data", (chunk) => (log += chunk));
  frontend.stderr.on("data", (chunk) => (log += chunk));
  try {
    await waitForFrontend(frontend, () => log.slice(-4000));
  } catch (error) {
    frontend.kill("SIGTERM");
    throw error;
  }
  const executablePath = process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE;
  const browser = await chromium.launch({
    headless: true,
    ...(executablePath ? { executablePath } : {}),
  });
  return {
    browser,
    async close() {
      await browser.close().catch(() => undefined);
      frontend.kill("SIGTERM");
    },
  };
}

/** A page signed in as the given stack user (its session must already be AAL2). */
export async function staffPage(browser, client, { lang = "en", mobile = false } = {}) {
  const { data, error } = await client.auth.getSession();
  if (error || !data.session) throw new Error("the test user has no session");
  const context = await browser.newContext(
    mobile
      ? { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true }
      : { viewport: { width: 1440, height: 1000 } },
  );
  await context.addInitScript(
    ({ session, lang }) => {
      sessionStorage.setItem("sb-localhost-auth-token", JSON.stringify(session));
      localStorage.setItem("spacecall-language", lang);
    },
    { session: data.session, lang },
  );
  return context.newPage();
}

/** Saves a screenshot when CARE_SCREENSHOT_DIR is set; otherwise does nothing. */
export async function snap(page, name) {
  const dir = process.env.CARE_SCREENSHOT_DIR;
  if (!dir) return;
  mkdirSync(dir, { recursive: true });
  await page.screenshot({ path: join(dir, `${name}.png`), fullPage: false });
}

/** A store page signed in as the given stack customer (AAL1), or signed out with `client` null. */
export async function customerPage(browser, client, { lang = "en", mobile = false, device } = {}) {
  let session = null;
  if (client) {
    const { data, error } = await client.auth.getSession();
    if (error || !data.session) throw new Error("the test customer has no session");
    session = data.session;
  }
  const context = await browser.newContext(
    device ??
      (mobile
        ? { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true }
        : { viewport: { width: 1440, height: 1000 } }),
  );
  await context.addInitScript(
    ({ session, lang }) => {
      if (session) sessionStorage.setItem("sb-localhost-auth-token", JSON.stringify(session));
      // The store and the dashboard keep the language under different keys.
      localStorage.setItem("space-cell-language", lang);
      localStorage.setItem("spacecall-language", lang);
    },
    { session, lang },
  );
  return context.newPage();
}

/**
 * Answers the Care Edge Function calls with in-Node handlers (the local stack
 * does not serve Edge Functions). Every request's URL and body is recorded.
 * A handler may be a function (Request) => Response | Promise<Response>.
 */
let ipCounter = 0;
export async function routeCareFunctions(page, { public: publicHandler, customer } = {}) {
  const requests = [];
  // What Cloudflare would set: one address per page, so tests do not share
  // the per-IP buckets.
  const ip = `203.0.113.${(ipCounter++ % 250) + 1}`;
  const serve = (handler) => async (route) => {
    const original = route.request();
    const body = original.postData() ?? "";
    requests.push({ url: original.url(), body, method: original.method() });
    if (!handler) return route.fulfill({ status: 404, body: "{}" });
    const headers = { ...(await original.allHeaders()), "cf-connecting-ip": ip };
    const url = new URL(original.url());
    const response = await handler(
      new Request("https://fixture.supabase.co" + url.pathname.replace(/^\/__test-supabase/, ""), {
        method: original.method(),
        headers,
        body: original.method() === "GET" || original.method() === "OPTIONS" ? undefined : body,
      }),
    );
    return route.fulfill({
      status: response.status,
      headers: Object.fromEntries(response.headers.entries()),
      body: response.status === 204 ? "" : await response.text(),
    });
  };
  await page.route("**/functions/v1/care-public**", serve(publicHandler));
  await page.route("**/functions/v1/care-customer**", serve(customer));
  return requests;
}
