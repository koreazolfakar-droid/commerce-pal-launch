import assert from "node:assert/strict";
import { readFile, readdir } from "node:fs/promises";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { gzipSync } from "node:zlib";

// Uses the repository's browser fixture with a loopback production preview.
const [checkout, url, sampleArg = "7"] = process.argv.slice(2);
const samples = Number(sampleArg);
assert.ok(Number.isSafeInteger(samples) && samples > 0, "Provide a positive sample count");
const origin = new URL(url);
assert.equal(origin.hostname, "127.0.0.1", "Use a loopback preview and test fixtures");
const { createDashboardBrowser } = await import(
  pathToFileURL(join(checkout, "e2e/helpers/dashboard-browser.mjs"))
);
const routes = [
  { name: "dashboard", path: "/dashboard", heading: "Dashboard" },
  { name: "product", path: "/dashboard/products/new", heading: "Add a product" },
  { name: "inbox", path: "/dashboard/messages", heading: "Chats" },
  { name: "receiving", path: "/dashboard/receiving", heading: "Receiving" },
  { name: "suppliers", path: "/dashboard/suppliers", heading: "Suppliers & Locations" },
];
const assetsDir = join(checkout, "dist/client/assets");
const scriptSizes = new Map();
for (const file of await readdir(assetsDir)) {
  if (!file.endsWith(".js")) continue;
  const data = await readFile(join(assetsDir, file));
  scriptSizes.set(file, { raw: data.length, gzip: gzipSync(data).length });
}
const { browser, context } = await createDashboardBrowser();
await context.route("**/*", (route) => {
  const requestUrl = new URL(route.request().url());
  const mockedApi = /^\/(auth|rest|functions|storage)\/v1\//.test(requestUrl.pathname);
  return requestUrl.origin === origin.origin || mockedApi ? route.fallback() : route.abort();
});
await context.routeWebSocket("**/*", (socket) => socket.close());
const measurements = [];
try {
  for (let sample = 0; sample < samples; sample++) {
    for (const route of routes) {
      const page = await context.newPage();
      await page.setViewportSize({ width: 1440, height: 900 });
      await page.emulateMedia({ reducedMotion: "reduce" });
      const collected = new Set();
      let apiRequests = 0;
      const errors = [];
      page.on("pageerror", (error) => errors.push(error.message));
      page.on("request", (request) => {
        const resource = new URL(request.url());
        if (resource.origin === origin.origin && request.resourceType() === "script") {
          collected.add(resource.pathname.split("/").at(-1));
        }
        if (/^\/(auth|rest|functions|storage)\/v1\//.test(resource.pathname)) apiRequests++;
      });
      await page.addInitScript(() => {
        const metric = { lcp: 0, cls: 0, longTasks: 0, longTaskMs: 0, interactions: {} };
        const register = (type, record, options = {}) => {
          const observer = new PerformanceObserver((list) => list.getEntries().forEach(record));
          observer.observe({ type, buffered: true, ...options });
        };
        register("largest-contentful-paint", (entry) => { metric.lcp = entry.startTime; });
        register("layout-shift", (entry) => { if (!entry.hadRecentInput) metric.cls += entry.value; });
        register("longtask", (entry) => { metric.longTasks++; metric.longTaskMs += entry.duration; });
        register("event", (entry) => {
          if (entry.interactionId) {
            metric.interactions[entry.interactionId] = Math.max(
              metric.interactions[entry.interactionId] || 0, entry.duration,
            );
          }
        }, { durationThreshold: 16 });
        window.dashboardMeasurements = metric;
      });
      const cdp = await context.newCDPSession(page);
      await cdp.send("Performance.enable");
      const start = performance.now();
      const response = await page.goto(new URL(route.path, origin).href);
      assert.equal(response.status(), 200);
      await page.getByRole("heading", { name: route.heading, exact: true }).waitFor({ timeout: 12_000 });
      if (route.name === "product") await page.getByLabel("Title", { exact: true }).waitFor();
      const readyMs = performance.now() - start;
      await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))));
      const timings = await page.evaluate(() => window.dashboardMeasurements);
      const { metrics } = await cdp.send("Performance.getMetrics");
      const bytes = [...collected].reduce((sum, name) => sum + (scriptSizes.get(name)?.gzip ?? 0), 0);
      assert.ok(bytes > 0);
      assert.deepEqual(errors, []);
      measurements.push({
        sample, route: route.name, readyMs, gzipScriptBytes: bytes,
        apiRequests, heapUsed: metrics.find(({name}) => name === "JSHeapUsedSize")?.value,
        ...timings,
      });
      await page.close();
    }
  }
} finally {
  await browser.close();
}
const total = [...scriptSizes.values()].reduce((sum, file) => sum + file.gzip, 0);
console.log(JSON.stringify({ totalGzipScriptBytes: total, scriptCount: scriptSizes.size, measurements }, null, 2));
