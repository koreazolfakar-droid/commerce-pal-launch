import { execFileSync } from "node:child_process";
import { createRequire } from "node:module";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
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
    "native-artifacts": { type: "string" },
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
    (values["native-artifacts"] && (values["web-only"] || values.serial || locale !== "en" || theme !== "light")) ||
    (!values["web-only"] && ((!values.serial && !values["native-artifacts"]) || ![top, bottom].every(n => Number.isInteger(n) && n >= 0)))) {
  throw new Error("Provide --width and --height in CSS pixels, and for Android --native-insets TOP,BOTTOM in raw pixels plus --serial or an English/light --native-artifacts directory.");
}

const webMenu = page => page.getByRole("button", { name: ar ? "فتح القائمة" : "Open menu", exact: true });
const webChat = page => page.locator("#store-support-chat[open]");
const nativeChat = ar ? "محادثة دعم العملاء" : "Customer support chat";
const nativeSignIn = ar ? "تسجيل الدخول" : "Sign in";
const nativeCloseMenu = ar ? "سكّر القائمة" : "Close menu";
const preferences = ar ? "التفضيلات" : "Preferences";
const openChat = async page => {
  await page.getByTestId("support-chat-launcher").click();
  await webChat(page).getByRole("heading", {name: ar ? "كيف يمكننا مساعدتك؟" : "How can we help?"}).waitFor();
};
const cases = [
  {
    id: "drawer", path: "/",
    webSetup: page => webMenu(page).click(),
    webReady: page => page.getByRole("navigation", { name: ar ? /تصفّح/ : /Browse Space Call/ }),
    nativeDrawer: true, nativeReady: nativeCloseMenu, nativeReadyAttribute: "content-desc",
    nativeArtifact: "home-menu-top",
  },
  {
    id: "preferences", path: "/",
    webSetup: async page => {
      await webMenu(page).click();
      await page.getByText(preferences, {exact: true}).scrollIntoViewIfNeeded();
    },
    webReady: page => page.getByText(preferences, {exact: true}),
    nativeDrawer: true, nativeScroll: preferences, nativeReady: preferences,
  },
  {
    id: "chat-guest", path: "/",
    webSetup: openChat,
    webReady: page => webChat(page).getByRole("heading", {name: ar ? "كيف يمكننا مساعدتك؟" : "How can we help?"}),
    nativeDrawer: true, nativeScroll: nativeChat, nativeTaps: [nativeChat], nativeReady: nativeSignIn,
    nativeActivity: "AndroidSupportChatActivity", nativeArtifact: "chat-guest", protectedCapture: true,
  },
  {
    id: "home-account-guest", path: "/",
    webSetup: page => page.getByTestId("mobile-customer-account").click(),
    webReady: page => page.getByTestId("customer-auth-dialog"),
    nativeHeaderTap: ar ? "الحساب" : "Account",
    nativeReady: ar ? "مرحبًا بك في Space Call" : "Welcome to Space Call",
    nativeActivity: "AndroidAccountActivity", nativeArtifact: "home-account-guest",
  },
  {
    id: "chat-account-guest", path: "/",
    webSetup: async page => {
      await openChat(page);
      await webChat(page).getByRole("button", { name: nativeSignIn, exact: true }).click();
    },
    webReady: page => page.getByTestId("customer-auth-dialog"),
    nativeDrawer: true, nativeScroll: nativeChat, nativeTaps: [nativeChat, nativeSignIn],
    nativeReady: ar ? "مرحبًا بك في Space Call" : "Welcome to Space Call",
    nativeActivity: "AndroidAccountActivity", nativeArtifact: "chat-account-guest", protectedCapture: true,
  },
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

function assertActivity(entry, activity) {
  const component = `${testPackage}/store.spacecallapp.app.${entry.nativeActivity}`;
  if (!activity.split("\n").some(line => /\b(?:topResumedActivity|mResumedActivity)[=:]/.test(line) && line.includes(component + " "))) {
    throw new Error(`Android did not resume ${entry.nativeActivity}`);
  }
}

async function revealDrawerLabel(label, attribute = "text") {
  const size = adb("shell", "wm", "size").toString().match(/(\d+)x(\d+)/g)?.at(-1)?.split("x").map(Number);
  if (!size) throw new Error("Cannot determine Android screen dimensions");
  const [w, h] = size;
  const x = String(Math.round(w * (ar ? .55 : .45)));
  for (let n = 0; n < 12; n++) {
    try { if (matches(tree(), label, attribute)) return; } catch { /* retry after drawer animation */ }
    adb("shell", "input", "swipe", x, String(Math.round(h * .83)), x, String(Math.round(h * .39)), "350");
  }
  throw new Error(`Android drawer did not reveal ${label}`);
}

async function captureNative(entry, filename, webLabel) {
  adb("shell", "am", "force-stop", testPackage);
  adb("shell", "am", "start", "-W", "-n", `${testPackage}/store.spacecallapp.app.SpaceCallLauncherActivity`);
  const wantedMenu = ar ? "افتح القائمة" : "Open menu";
  const menu = await untilAny(["Open menu", "افتح القائمة"], "content-desc");
  if (menu.label !== wantedMenu) {
    await tap(menu.label, "content-desc");
    await revealDrawerLabel(ar ? "العربية" : "English", "content-desc");
    await tap(ar ? "العربية" : "English", "content-desc");
    await until(wantedMenu, "content-desc");
  }
  const selectTheme = theme === "dark" ? (ar ? "الوضع الداكن" : "Dark mode") : (ar ? "الوضع الفاتح" : "Light mode");
  const otherTheme = theme === "dark" ? (ar ? "الوضع الفاتح" : "Light mode") : (ar ? "الوضع الداكن" : "Dark mode");
  const mode = await untilAny([selectTheme, otherTheme], "content-desc");
  if (mode.label === selectTheme) {
    await tap(selectTheme, "content-desc");
    await until(otherTheme, "content-desc");
  }
  if (entry.nativeHeaderTap) await tap(entry.nativeHeaderTap, "content-desc");
  if (entry.nativeDrawer || entry.nativeLink === (ar ? "طلباتي" : "My orders")) await tap(wantedMenu, "content-desc");
  if (entry.nativeScroll) await revealDrawerLabel(entry.nativeScroll);
  for (const label of entry.nativeTaps ?? []) await tap(label);
  if (entry.nativeRoute) {
    adb("shell", "am", "start", "-W", "-a", "android.intent.action.VIEW", "-d", store + entry.nativeRoute,
      "-n", `${testPackage}/store.spacecallapp.app.SpaceCallLauncherActivity`);
  } else if (entry.nativeLink) await tap(entry.nativeLink);
  const { ui } = await until(entry.nativeReadyFromWeb ? webLabel : entry.nativeReady, entry.nativeReadyAttribute);
  if (entry.nativeActivity) assertActivity(entry, adb("shell", "dumpsys", "activity", "activities").toString());
  if (entry.protectedCapture) return ui;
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
      if (entry.webSetup) await entry.webSetup(page);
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
      let protectedUi;
      if (values["native-artifacts"]) {
        if (!entry.nativeArtifact) throw new Error(`No CI artifact mapping for ${entry.id}`);
        const prefix = join(resolve(values["native-artifacts"]), entry.nativeArtifact);
        if (entry.nativeActivity) assertActivity(entry, readFileSync(prefix + "-activity.txt", "utf8"));
        const artifactUi = readFileSync(prefix + "-ui.xml", "utf8");
        if (!matches(artifactUi, entry.nativeReady, entry.nativeReadyAttribute)) {
          throw new Error("CI UI dump does not match the requested screen or language.");
        }
        if (entry.protectedCapture) protectedUi = artifactUi;
        else writeFileSync(native, readFileSync(prefix + ".png"));
      } else {
        protectedUi = await captureNative(entry, native, webLabel);
      }
      if (entry.protectedCapture) {
        const ready = Boolean(protectedUi && matches(protectedUi, entry.nativeReady));
        if (!ready) throw new Error("Protected guest UI could not be verified.");
        report.cases.push({ case: entry.id, path: entry.path, web: "captured", native: "guest UI verified", visualComparison: "not captured: Android FLAG_SECURE" });
        continue;
      }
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
