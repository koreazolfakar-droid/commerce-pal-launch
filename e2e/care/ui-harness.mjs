// Starts the dashboard against the LOCAL Supabase stack and opens staff pages.
// Never points at a hosted project: commerce-dev-server refuses non-local APIs.
import { spawn } from "node:child_process";
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { deflateSync } from "node:zlib";
import { chromium } from "@playwright/test";
import { createClient } from "@supabase/supabase-js";

import { careAttachmentsSource, loadHandler } from "./edge-harness.mjs";
import { sql, status } from "./stack.mjs";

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

// ---------------------------------------------------------------------------
// Storage API stand-in. The local stack runs without the Storage API, so the
// browser's storage calls are answered here by doing what the Storage API
// does in the database: insert or select storage.objects AS THE CALLER (role
// authenticated, the caller's JWT claims), so the real RLS policies decide.
// ---------------------------------------------------------------------------

/** A small solid-colour PNG, enough for an <img> to render. */
export function solidPng(width = 96, height = 64, [r, g, b] = [37, 99, 235]) {
  const crcTable = Array.from({ length: 256 }, (_, n) => {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    return c >>> 0;
  });
  const crc = (buffer) => {
    let c = 0xffffffff;
    for (const byte of buffer) c = crcTable[(c ^ byte) & 0xff] ^ (c >>> 8);
    return (c ^ 0xffffffff) >>> 0;
  };
  const chunk = (type, data) => {
    const length = Buffer.alloc(4);
    length.writeUInt32BE(data.length);
    const body = Buffer.concat([Buffer.from(type), data]);
    const sum = Buffer.alloc(4);
    sum.writeUInt32BE(crc(body));
    return Buffer.concat([length, body, sum]);
  };
  const header = Buffer.alloc(13);
  header.writeUInt32BE(width, 0);
  header.writeUInt32BE(height, 4);
  header.set([8, 2, 0, 0, 0], 8);
  const row = Buffer.concat([Buffer.from([0]), Buffer.from(Array(width).fill([r, g, b]).flat())]);
  const raw = Buffer.concat(Array(height).fill(row));
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk("IHDR", header),
    chunk("IDAT", deflateSync(raw)),
    chunk("IEND", Buffer.alloc(0)),
  ]);
}

function claimsFrom(headers) {
  const token = (headers.authorization ?? "").replace(/^Bearer\s+/i, "");
  try {
    return JSON.parse(Buffer.from(token.split(".")[1], "base64url").toString("utf8"));
  } catch {
    return { role: "anon" };
  }
}

async function asCaller(claims, work) {
  return sql.begin(async (tx) => {
    await tx`select set_config('request.jwt.claims', ${JSON.stringify(claims)}, true)`;
    await tx.unsafe(`set local role ${claims.role === "authenticated" ? "authenticated" : "anon"}`);
    return work(tx);
  });
}

/** A signed link the emulator serves, in the shape the Storage API returns. */
export const emulatedSignedPath = (bucket, path) =>
  `/object/sign/${bucket}/${path}?token=emulated-${Date.now()}`;

/** Bytes the emulator received, by bucket/name, so the service role can read them back. */
const storedBytes = new Map();

/**
 * Answers /storage/v1 upload, sign and download calls for a page, and runs the
 * care-attachments Edge Function in Node against the emulator (it reads the
 * stored bytes with the service role). Returns the list of storage requests
 * seen (method, path, upsert header).
 */
export async function routeCareStorage(page, { image = solidPng() } = {}) {
  const requests = [];
  const attachments = loadHandler(careAttachmentsSource, {
    createClient: withEmulatedStorage(createClient),
    env: {
      SUPABASE_URL: status.API_URL,
      SUPABASE_SERVICE_ROLE_KEY: status.SERVICE_ROLE_KEY,
      SUPABASE_ANON_KEY: status.ANON_KEY,
    },
  });
  await page.route("**/functions/v1/care-attachments**", async (route) => {
    const original = route.request();
    const response = await attachments(
      new Request("https://fixture.supabase.co/functions/v1/care-attachments", {
        method: original.method(),
        headers: { ...(await original.allHeaders()), "cf-connecting-ip": "203.0.113.250" },
        body: original.method() === "POST" ? (original.postData() ?? "") : undefined,
      }),
    );
    return route.fulfill({
      status: response.status,
      headers: Object.fromEntries(response.headers.entries()),
      body: response.status === 204 ? "" : await response.text(),
    });
  });
  await page.route("**/__test-supabase/storage/v1/**", async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    const path = decodeURIComponent(url.pathname.replace(/^.*\/storage\/v1/, ""));
    const headers = await request.allHeaders();
    requests.push({ method: request.method(), path, upsert: headers["x-upsert"] ?? null });
    const json = (status, body) =>
      route.fulfill({ status, contentType: "application/json", body: JSON.stringify(body) });

    if (request.method() === "GET" && path.startsWith("/object/sign/")) {
      return route.fulfill({ status: 200, contentType: "image/png", body: image });
    }
    if (request.method() === "POST" && path.startsWith("/object/sign/")) {
      const [, , , bucket, ...rest] = path.split("/");
      const name = rest.join("/");
      const rows = await asCaller(
        claimsFrom(headers),
        (tx) => tx`select id from storage.objects where bucket_id = ${bucket} and name = ${name}`,
      );
      if (!rows.length) {
        return json(400, { statusCode: "404", error: "not_found", message: "Object not found" });
      }
      return json(200, { signedURL: emulatedSignedPath(bucket, name) });
    }
    if (request.method() === "POST" && path.startsWith("/object/")) {
      const [, , bucket, ...rest] = path.split("/");
      const name = rest.join("/");
      const body = request.postDataBuffer() ?? Buffer.alloc(0);
      let mimetype = headers["content-type"] ?? "application/octet-stream";
      let size = body.length;
      let bytes = new Uint8Array(body);
      if (mimetype.startsWith("multipart/form-data")) {
        const form = await new Request("http://local/upload", {
          method: "POST",
          headers: { "content-type": mimetype },
          body,
        }).formData();
        const file = [...form.values()].find((value) => typeof value === "object");
        mimetype = file?.type || "application/octet-stream";
        size = file?.size ?? 0;
        bytes = file ? new Uint8Array(await file.arrayBuffer()) : new Uint8Array(0);
      }
      const claims = claimsFrom(headers);
      try {
        const [row] = await asCaller(
          claims,
          (tx) => tx`
            insert into storage.objects (bucket_id, name, owner_id, metadata)
            values (${bucket}, ${name}, ${claims.sub ?? null}, ${tx.json({ size, mimetype })})
            returning id`,
        );
        storedBytes.set(`${bucket}/${name}`, bytes);
        return json(200, { Id: row.id, Key: `${bucket}/${name}` });
      } catch (error) {
        return json(400, { statusCode: "403", error: "Unauthorized", message: error.message });
      }
    }
    return json(400, { statusCode: "400", error: "unsupported", message: "Not emulated" });
  });
  return requests;
}

/**
 * Wraps createClient for the in-Node care-customer handler so its service
 * client signs links like the Storage API would (the object must exist).
 */
export function withEmulatedStorage(createClient) {
  return (url, key, options) => {
    const client = createClient(url, key, options);
    const storage = {
      from: (bucket) => ({
        createSignedUrl: async (name) => {
          const rows =
            await sql`select id from storage.objects where bucket_id = ${bucket} and name = ${name}`;
          if (!rows.length) return { data: null, error: { message: "Object not found" } };
          return {
            data: {
              signedUrl: `${BASE_URL}/__test-supabase/storage/v1${emulatedSignedPath(bucket, name)}`,
            },
            error: null,
          };
        },
        // Service-role reads and removals, as the Storage API does them.
        download: async (name) => {
          const bytes = storedBytes.get(`${bucket}/${name}`);
          if (!bytes) return { data: null, error: { message: "Object not found" } };
          return { data: new Blob([bytes]), error: null };
        },
        remove: async (names) => {
          await sql.begin(async (tx) => {
            await tx`select set_config('storage.allow_delete_query', 'true', true)`;
            await tx`delete from storage.objects where bucket_id = ${bucket} and name = any(${names})`;
          });
          for (const name of names) storedBytes.delete(`${bucket}/${name}`);
          return { data: [], error: null };
        },
      }),
    };
    return new Proxy(client, {
      get(target, property) {
        if (property === "storage") return storage;
        const value = Reflect.get(target, property, target);
        return typeof value === "function" ? value.bind(target) : value;
      },
    });
  };
}
