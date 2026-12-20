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

export async function startCareUi() {
  let log = "";
  const frontend = spawn(process.execPath, ["e2e/helpers/commerce-dev-server.mjs"], {
    cwd: root,
    env: {
      ...process.env,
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
