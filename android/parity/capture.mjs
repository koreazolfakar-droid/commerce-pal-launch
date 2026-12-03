import { execFileSync } from "node:child_process";
import { createRequire } from "node:module";
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";

const { chromium } = createRequire(import.meta.url)("playwright");
const { values } = parseArgs({
  options: {
    output: { type: "string" },
    serial: { type: "string" },
    adb: { type: "string", default: "adb" },
    browser: { type: "string" },
    width: { type: "string" },
    height: { type: "string" },
    "native-insets": { type: "string" },
    language: { type: "string", default: "en" },
    theme: { type: "string", default: "light" },
    case: { type: "string", multiple: true },
    "web-only": { type: "boolean", default: false },
  },
});

const locale = values.language;
const theme = values.theme;
const output = resolve(values.output ?? "test-results/android-parity");
const testPackage = "store.spacecallapp.app.debug";
const store = "https://www.spacecallapp.store";
const ar = locale === "ar";
const width = Number(values.width);
const height = Number(values.height);
const [top, bottom] = values["native-insets"]?.split(",").map(Number) ?? [];
if (!["en", "ar"].includes(locale) || !["light", "dark"].includes(theme) ||
    !Number.isInteger(width) || width < 240 || !Number.isInteger(height) || height < 400 ||
    (!values["web-only"] && (!values.serial || ![top, bottom].every(n => Number.isInteger(n) && n >= 0)))) {
  throw new Error("Provide --width and --height in CSS pixels, and for Android --serial and --native-insets TOP,BOTTOM in raw pixels.");
}

const cases = [
  {
    id: "home",
    path: "/",
    webReady: page => page.getByTestId("trust-benefits-rail"),
    nativeReady: ar ? "تسوّق حسب الفئة" : "Shop by Category",
  },
  {
    id: "cart-empty",
    path: "/cart",
    webReady: page => page.locator("main a[href='/shop']").first(),
    nativeLink: ar ? "السلة" : "Cart",
    nativeReady: ar ? "سلتك فارغة حالياً" : "Your bag is empty",
  },
  {
    id: "checkout-empty",
    path: "/checkout",
    webReady: page => page.locator("main a[href='/shop']").first(),
    nativeRoute: "/checkout",
    nativeReady: ar ? "لا توجد منتجات لإتمام الطلب" : "There is nothing to check out",
  },
  {
    id: "wishlist-empty",
    path: "/wishlist",
    webReady: page => page.locator("main a[href='/shop']").first(),
    nativeRoute: "/wishlist",
    nativeReady: ar ? "المفضّلة فارغة" : "Your wishlist is empty",
  },
  {
    id: "categories",
    path: "/categories",
    webReady: page => page.locator("main a[href^='/category/']").first(),
    nativeRoute: "/categories",
    nativeReadyFromWeb: true,
  },
  {
    id: "brands",
    path: "/brands",
    webReady: page => page.locator("main a[href^='/brand/']").first(),
    nativeRoute: "/brands",
    nativeReadyFromWeb: true,
  },
  {
    id: "collections",
    path: "/collections",
    webReady: page => page.locator("main a[href^='/collections/']").first(),
    nativeRoute: "/collections",
    nativeReadyFromWeb: true,
  },
  {
    id: "orders-guest",
    path: "/my-orders",
    webReady: page => page.locator("main h1"),
    nativeLink: ar ? "طلباتي" : "My orders",
    nativeReady: ar ? "سجّل الدخول لعرض طلباتك" : "Sign in to view your orders",
  },
];
const requested = values.case ?? cases.map(entry => entry.id);
const selection = requested.map(id => {
  const entry = cases.find(item => item.id === id);
  if (!entry) throw new Error(`Unknown parity case: ${id}`);
  return entry;
});

function adb(...args) {
  return execFileSync(values.adb, ["-s", values.serial, ...args], { timeout: 30_000 });
}

function tree() {
  const dumped = adb("shell", "uiautomator", "dump", "/sdcard/space-call-parity.xml").toString();
  if (!dumped.includes("dumped to")) throw new Error(dumped.trim());
  return adb("shell", "cat", "/sdcard/space-call-parity.xml").toString();
}

function matches(xml, label, attribute = "text") {
  const escaped = label.replaceAll("&", "&amp;").replaceAll('"', "&quot;");
  const node = xml.match(/<node\b[^>]+>/g)?.find(item =>
    item.includes(`${attribute}="${escaped}"`) && item.includes(`package="${testPackage}"`),
  );
  const bounds = node?.match(/bounds="\[(\d+),(\d+)\]\[(\d+),(\d+)\]"/);
  return bounds && {
    x: Math.round((Number(bounds[1]) + Number(bounds[3])) / 2),
    y: Math.round((Number(bounds[2]) + Number(bounds[4])) / 2),
  };
}

async function untilAny(labels, attribute = "text") {
  const deadline = Date.now() + 70_000;
  while (Date.now() < deadline) {
    try {
      const ui = tree();
      for (const label of labels) {
        const hit = matches(ui, label, attribute);
        if (hit) return { ...hit, label, ui };
      }
    } catch {
      // A new activity or animation can briefly keep UIAutomator from returning a tree.
    }
    await new Promise(resolve => setTimeout(resolve, 350));
  }
  throw new Error(`Android did not reach expected state: ${labels.join(" or ")}`);
}

const until = (label, attribute) => untilAny([label], attribute);

async function tap(label, attribute = "text") {
  const { x, y } = await until(label, attribute);
  adb("shell", "input", "tap", String(x), String(y));
}

async function captureNative(entry, filename, webLabel) {
  adb("shell", "am", "force-stop", testPackage);
  adb("shell", "am", "start", "-W", "-n", `${testPackage}/store.spacecallapp.app.SpaceCallLauncherActivity`);
  const wantedMenu = ar ? "افتح القائمة" : "Open menu";
  const menu = await untilAny(["Open menu", "افتح القائمة"], "content-desc");
  if (menu.label !== wantedMenu) {
    await tap(menu.label, "content-desc");
    await tap(ar ? "العربية" : "English");
    await until(wantedMenu, "content-desc");
  }
  const selectTheme = theme === "dark" ? (ar ? "الوضع الداكن" : "Dark mode") : (ar ? "الوضع الفاتح" : "Light mode");
  const otherTheme = theme === "dark" ? (ar ? "الوضع الفاتح" : "Light mode") : (ar ? "الوضع الداكن" : "Dark mode");
  const mode = await untilAny([selectTheme, otherTheme], "content-desc");
  if (mode.label === selectTheme) {
    await tap(selectTheme, "content-desc");
    await until(otherTheme, "content-desc");
  }
  if (entry.nativeRoute) {
    adb("shell", "am", "start", "-W", "-a", "android.intent.action.VIEW", "-d", store + entry.nativeRoute,
      "-n", `${testPackage}/store.spacecallapp.app.SpaceCallLauncherActivity`);
  } else if (entry.nativeLink) await tap(entry.nativeLink);
  await until(entry.nativeReadyFromWeb ? webLabel : entry.nativeReady);
  await new Promise(resolve => setTimeout(resolve, 900));
  writeFileSync(filename, adb("exec-out", "screencap", "-p"));
}

mkdirSync(output, { recursive: true });
const browser = await chromium.launch({ executablePath: values.browser, args: ["--no-sandbox"] });
const report = { storefront: store, viewport: { width, height }, language: locale, theme, cases: [] };
try {
  for (const entry of selection) {
    const directory = join(output, entry.id);
    mkdirSync(directory, { recursive: true });
    const context = await browser.newContext({
      viewport: { width, height }, deviceScaleFactor: 1, isMobile: true, hasTouch: true,
      colorScheme: theme, locale: ar ? "ar-LB" : "en-US",
    });
    await context.addInitScript(({ locale, theme }) => {
      localStorage.setItem("space-cell-language", locale);
      localStorage.setItem("space-cell:theme", theme);
    }, { locale, theme });
    try {
      const page = await context.newPage();
      const response = await page.goto(store + entry.path, { waitUntil: "domcontentloaded" });
      if (!response?.ok() || new URL(page.url()).pathname !== entry.path) {
        throw new Error(`The canonical storefront did not render ${entry.path}`);
      }
      const ready = entry.webReady(page);
      await ready.waitFor({ state: "visible", timeout: 35_000 });
      const webLabel = entry.nativeReadyFromWeb
        ? (await ready.getAttribute("aria-label")) || (await ready.innerText()).trim()
        : null;
      if (entry.nativeReadyFromWeb && !webLabel) throw new Error("The storefront directory did not expose an item label.");
      const state = await page.evaluate(async () => {
        await document.fonts.ready;
        await Promise.all([...document.images].filter(image => {
          const box = image.getBoundingClientRect();
          return box.width > 0 && box.height > 0 && box.top < innerHeight && box.bottom > 0;
        }).map(image => {
          image.loading = "eager";
          return Promise.race([image.decode().catch(() => {}), new Promise(resolve => setTimeout(resolve, 3_000))]);
        }));
        return { language: document.documentElement.lang, dark: document.documentElement.classList.contains("dark") };
      });
      if (state.language !== locale || state.dark !== (theme === "dark")) throw new Error("Web theme or language differs from the requested case.");
      const web = join(directory, "website.png");
      await page.screenshot({ path: web, animations: "disabled" });
      if (values["web-only"]) {
        report.cases.push({ case: entry.id, path: entry.path, web: "captured" });
        continue;
      }

      const native = join(directory, "android-raw.png");
      await captureNative(entry, native, webLabel);
      const script = join(dirname(fileURLToPath(import.meta.url)), "image-diff.py");
      try {
        const metrics = JSON.parse(execFileSync("python3", [script, web, native, directory, String(top), String(bottom)], { encoding: "utf8" }));
        report.cases.push({ case: entry.id, path: entry.path, ...metrics });
      } catch (error) {
        if (error.status !== 2) throw error;
        report.cases.push({ case: entry.id, path: entry.path, ...JSON.parse(error.stdout), belowThreshold: true });
      }
    } catch (error) {
      report.cases.push({ case: entry.id, path: entry.path, error: error.message });
    } finally {
      await context.close();
    }
  }
} finally {
  await browser.close();
  writeFileSync(join(output, "report.json"), JSON.stringify(report, null, 2) + "\n");
}
console.log(JSON.stringify(report, null, 2));
if (report.cases.some(entry => entry.error || entry.belowThreshold)) process.exitCode = 1;
