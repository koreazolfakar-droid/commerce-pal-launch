// Opens every dashboard page in a browser with the synthetic session from
// helpers/dashboard-browser.mjs (no request reaches a real backend) and checks
// that each one renders: a heading, no crash screen, no page error and no
// sideways scrolling. Phone and desktop, English and Arabic, light and dark.
//
//   node e2e/dashboard-all-pages-browser.mjs [origin] [screenshot folder]
//
// With a screenshot folder it also saves one JPEG per page and view, for
// before/after comparisons.
import assert from "node:assert/strict";
import { mkdir, readFile } from "node:fs/promises";
import { createDashboardBrowser } from "./helpers/dashboard-browser.mjs";
import { dashboardSampleData } from "./helpers/dashboard-sample-data.mjs";

const origin =
  process.argv[2] || process.env.SPACE_CALL_DASHBOARD_ORIGIN || "http://127.0.0.1:5173";
const shotDir = process.argv[3] || "";
const only = process.env.SPACE_CALL_DASHBOARD_PAGES?.split(",").filter(Boolean);

const routesSource = await readFile(
  new URL("../src/dashboard/config/routes.tsx", import.meta.url),
  "utf8",
);
const allPaths = [...routesSource.matchAll(/\bpath:\s*"(\/dashboard[^"]*)"/g)].map(
  (match) => match[1],
);
assert.ok(allPaths.length >= 41, `expected every dashboard route, found ${allPaths.length}`);
const paths = only ? allPaths.filter((path) => only.includes(path)) : allPaths;

const views = [
  { name: "phone-en", width: 390, height: 844, lang: "en", theme: "light" },
  { name: "phone-ar", width: 390, height: 844, lang: "ar", theme: "light" },
  { name: "desktop-en", width: 1440, height: 900, lang: "en", theme: "light" },
  { name: "desktop-ar-dark", width: 1440, height: 900, lang: "ar", theme: "dark" },
].filter((view) => {
  const wanted = process.env.SPACE_CALL_DASHBOARD_VIEWS?.split(",").filter(Boolean);
  return !wanted || wanted.includes(view.name);
});

const { browser, context } = await createDashboardBrowser({
  role: "admin",
  fixtures: process.env.SPACE_CALL_DASHBOARD_EMPTY ? undefined : dashboardSampleData,
});
const failures = [];
if (shotDir) await mkdir(shotDir, { recursive: true });

try {
  for (const view of views) {
    const page = await context.newPage();
    await page.setViewportSize({ width: view.width, height: view.height });
    await page.addInitScript(({ lang, theme }) => {
      localStorage.setItem("spacecall-language", lang);
      localStorage.setItem("spacecall-dashboard-theme", theme);
    }, view);
    const pageErrors = [];
    page.on("pageerror", (error) => pageErrors.push(error.message));
    for (const path of paths) {
      pageErrors.length = 0;
      const label = `${view.name} ${path}`;
      try {
        await page.goto(origin + path, { waitUntil: "domcontentloaded" });
        await page
          .locator("main h1, main [role=heading][aria-level='1'], header h1")
          .first()
          .waitFor({ timeout: 30000 });
        await page.waitForLoadState("networkidle", { timeout: 4000 }).catch(() => undefined);
        await page.waitForTimeout(300);
        const state = await page.evaluate(() => ({
          crashed: /This section could not be opened\.|تعذر فتح هذا القسم\./.test(
            document.body.innerText,
          ),
          sideways: document.documentElement.scrollWidth > innerWidth + 1,
          dir: document.documentElement.dir,
          theme: document.documentElement.classList.contains("dark") ? "dark" : "light",
          // What is painted behind the page, from dark (0) to light (255).
          canvas: (() => {
            const scope = document.querySelector(".dashboard-theme-scope");
            const pixel = document.createElement("canvas").getContext("2d");
            pixel.fillStyle = scope ? getComputedStyle(scope).backgroundColor : "#808080";
            pixel.fillRect(0, 0, 1, 1);
            const [r, g, b] = pixel.getImageData(0, 0, 1, 1).data;
            return Math.round((r + g + b) / 3);
          })(),
        }));
        if (state.crashed) throw new Error("crash screen shown");
        if (state.sideways) throw new Error("page scrolls sideways");
        if (state.dir !== (view.lang === "ar" ? "rtl" : "ltr"))
          throw new Error(`direction ${state.dir}`);
        // A view asked for in dark must be dark, or the pictures prove nothing.
        if (state.theme !== view.theme)
          throw new Error(`theme is ${state.theme}, expected ${view.theme}`);
        if (view.theme === "dark" ? state.canvas > 64 : state.canvas < 192)
          throw new Error(`${view.theme} theme painted on a background of ${state.canvas}/255`);
        if (pageErrors.length) throw new Error(`page error: ${pageErrors[0]}`);
        if (shotDir) {
          const file = `${shotDir}/${view.name}${path.replaceAll("/", "_")}.jpg`;
          await page.screenshot({ path: file, type: "jpeg", quality: 70, fullPage: true });
        }
      } catch (error) {
        failures.push(`${label}: ${error.message.split("\n")[0]}`);
      }
    }
    await page.close();
  }
} finally {
  await browser.close();
}

console.log(`Checked ${paths.length} pages in ${views.length} views.`);
if (failures.length) {
  console.error(failures.join("\n"));
  process.exitCode = 1;
}
