// Real-browser check of the homepage hero slideshow: several published CMS
// banners rotate on their own inside one unchanged frame.
import assert from "node:assert/strict";
import { chromium } from "@playwright/test";

import { once } from "node:events";

// The initial route loader reads the CMS during SSR, before Playwright can intercept requests.
process.env.SPACE_CALL_VISUAL_FIXTURES = "1";
process.env.SPACE_CALL_PREVIEW_PORT = "0";
const { createStorefrontPage, setCmsHeroFixtures } =
  await import("./helpers/storefront-fixture-fetch.mjs");
const { server } = await import("./helpers/production-preview.mjs");
if (!server.listening) await once(server, "listening");

const baseURL = `http://127.0.0.1:${server.address().port}`;
const ROTATION_MS = 5000;
const SETTLE_MS = 2500;
const imageBase =
  "https://rtwyankpxtffqqrasyzw.supabase.co/storage/v1/object/public/cms-media/hero-test";
const colors = ["#1d4ed8", "#be123c", "#15803d"];
const slides = colors.map((_, index) => ({
  id: `slide-${index + 1}`,
  title: null,
  image_url: `${imageBase}/${index + 1}.svg`,
  mobile_image_url: null,
  target_type: "none",
  target_value: null,
  sort_order: index,
  overlay_opacity: 20,
}));

const browser = await chromium.launch({ headless: true });
const failures = [];

async function openHome({ language = "en", brokenSlide, brokenMobile, ...options } = {}) {
  const page = await createStorefrontPage(browser, {
    viewport: { width: 390, height: 844 },
    ...options,
  });
  await page.route(`${imageBase}/*`, (route) => {
    const index =
      Number(
        route
          .request()
          .url()
          .match(/(\d)\.svg/)[1],
      ) - 1;
    if (brokenMobile && route.request().url().includes("mobile-"))
      return route.fulfill({ status: 404 });
    if (brokenSlide === index + 1) return route.fulfill({ status: 404, body: "" });
    return route.fulfill({
      contentType: "image/svg+xml",
      body: `<svg xmlns="http://www.w3.org/2000/svg" width="1600" height="900"><rect width="1600" height="900" fill="${colors[index]}"/></svg>`,
    });
  });
  await page.addInitScript((value) => localStorage.setItem("space-cell-language", value), language);
  await page.goto(baseURL, { waitUntil: "load" });
  await page.locator('[data-testid="home-hero"][data-hero-id="slide-1"]').waitFor();
  // The first slide is present in server HTML before click/swipe handlers
  // and the visitor's language are ready. Neighbours only mount on the client.
  if (await page.getByTestId("home-hero-dots").count()) {
    await page.locator('.home-hero-layer[data-next="true"] img').waitFor({ state: "attached" });
    await page
      .locator(
        `.home-hero-layer[data-state="active"] .hero-scene[dir="${language === "ar" ? "rtl" : "ltr"}"]`,
      )
      .waitFor();
  }
  await page.evaluate(() => document.fonts.ready.then(() => true));
  return page;
}

const hero = (page) => page.getByTestId("home-hero");
const activeId = (page) => hero(page).getAttribute("data-hero-id");
const becomes = (page, id, timeout = ROTATION_MS + SETTLE_MS) =>
  page.locator(`[data-testid="home-hero"][data-hero-id="${id}"]`).waitFor({ timeout });

async function swipe(page, dx) {
  await hero(page).evaluate((element, distance) => {
    const box = element.getBoundingClientRect();
    const x = box.left + box.width / 2;
    const y = box.top + box.height / 2;
    const touch = (clientX) => new Touch({ identifier: 1, target: element, clientX, clientY: y });
    element.dispatchEvent(
      new TouchEvent("touchstart", {
        bubbles: true,
        touches: [touch(x)],
        changedTouches: [touch(x)],
      }),
    );
    element.dispatchEvent(
      new TouchEvent("touchend", {
        bubbles: true,
        touches: [],
        changedTouches: [touch(x + distance)],
      }),
    );
  }, dx);
}

// Each check owns its page and mostly waits for the timer, so they run together.
const pending = [];
function check(name, run) {
  pending.push(runCheck(name, run));
}
async function runCheck(name, run) {
  try {
    await run();
    console.log(`PASS ${name}`);
  } catch (error) {
    failures.push(name);
    console.error(`FAIL ${name}`, error);
    if (process.env.GITHUB_ACTIONS) {
      const detail = error.message
        .replaceAll("%", "%25")
        .replaceAll("\r", "%0D")
        .replaceAll("\n", "%0A");
      console.error(`::error file=e2e/hero-rotation-check.mjs::${name}: ${detail}`);
    }
  }
}

try {
  setCmsHeroFixtures({ current: slides.slice(0, 1) });
  await runCheck("a single banner stays still and shows no controls", async () => {
    const page = await openHome();
    for (const width of [320, 390, 430, 1440]) {
      await page.setViewportSize({ width, height: 900 });
      const frame = await hero(page).boundingBox();
      const img = hero(page).locator("img");
      assert.deepEqual(await img.boundingBox(), frame);
      assert.ok(frame.x >= 0 && frame.x + frame.width <= width);
      if (width < 640) {
        assert.ok(Math.abs(frame.width / frame.height - 16 / 9) < 0.01);
      } else {
        assert.equal(await img.evaluate((node) => getComputedStyle(node).objectFit), "contain");
      }
    }
    await page.waitForTimeout(ROTATION_MS + 1500);
    assert.equal(await activeId(page), "slide-1");
    assert.equal(await page.getByTestId("home-hero-dots").count(), 0);
    await page.close();
  });

  await runCheck("invalid rows cannot stand in for a confirmed empty hero", async () => {
    setCmsHeroFixtures({
      current: [
        { ...slides[0], id: " " },
        { ...slides[1], image_url: " " },
      ],
    });
    const html = await (await fetch(baseURL)).text();
    assert.match(html, /data-hero-state="error"/);
    assert.doesNotMatch(html, /data-hero-id="slide-/);
  });

  const first = {
    ...slides[0],
    mobile_image_url: `${imageBase}/mobile-1.svg`,
    mobile_image_alt_en: "Mobile banner",
    image_alt_en: "Desktop banner",
    button_label_en: "Shop now",
    target_type: "url",
    target_value: "/shop",
    visual_config: { buttonPlacement: "below" },
  };
  setCmsHeroFixtures({ current: [first, first, ...slides.slice(1)] });
  await runCheck(
    "mobile failure before hydration uses the same slide's desktop image",
    async () => {
      const page = await openHome({ brokenMobile: true, reducedMotion: "reduce" });
      await page.waitForFunction(
        () => {
          const img = document.querySelector('[data-testid="home-hero"] img');
          return (
            img?.naturalWidth && img.currentSrc.endsWith("/1.svg") && img.alt === "Desktop banner"
          );
        },
        undefined,
        { timeout: 5000 },
      );
      assert.equal(await activeId(page), "slide-1");
      await page.close();
    },
  );
  await runCheck("controls stay on the artwork and clear the separate action", async () => {
    const page = await openHome({ reducedMotion: "reduce" });
    assert.equal(
      await hero(page)
        .getByRole("button", { name: /Show hero image/ })
        .count(),
      3,
    );
    const image = hero(page).getByAltText("Mobile banner");
    await image.waitFor({ timeout: 5000 });
    const canvas = await hero(page).getByTestId("home-hero-media").first().boundingBox();
    assert.deepEqual(await image.boundingBox(), canvas);
    const controls = await page.getByTestId("home-hero-dots").boundingBox();
    const action = hero(page).getByRole("link", { name: "Shop now" });
    assert.ok(controls.y + controls.height <= (await action.boundingBox()).y);
    await action.click({ trial: true, timeout: 2000 });
    const height = (await hero(page).boundingBox()).height;
    await page.getByRole("button", { name: "Show hero image 2" }).click();
    await becomes(page, "slide-2");
    assert.equal((await hero(page).boundingBox()).height, height);
    assert.equal(await action.count(), 0);
    assert.equal(await hero(page).locator(".hero-scene-below a").count(), 0);
    const inactive = hero(page).locator(".hero-scene-below");
    assert.equal(await inactive.getAttribute("aria-hidden"), "true");
    assert.equal(
      await inactive.isVisible(),
      false,
      await inactive.evaluate((row) =>
        JSON.stringify({
          visibility: getComputedStyle(row).visibility,
          transform: getComputedStyle(row).transform,
          rect: row.getBoundingClientRect(),
        }),
      ),
    );
    assert.equal(
      await hero(page).getByRole("link", { name: "Shop products" }).getAttribute("href"),
      "/shop",
    );
    await page.close();
  });

  setCmsHeroFixtures({ current: slides });
  for (const viewport of [
    { width: 390, height: 844 },
    { width: 1440, height: 900 },
  ]) {
    check(`${viewport.width}px: banners rotate in order and loop in one fixed frame`, async () => {
      const page = await openHome({ viewport });
      const frame = await hero(page).boundingBox();
      for (const id of ["slide-2", "slide-3", "slide-1"]) {
        await becomes(page, id);
        // Mid-transition and settled: the frame must never move or resize.
        assert.deepEqual(await hero(page).boundingBox(), frame);
        await page.waitForTimeout(900);
        assert.deepEqual(await hero(page).boundingBox(), frame);
        assert.equal(await hero(page).locator("img:visible").count(), 1);
        const overflow = await page.evaluate(
          () => document.documentElement.scrollWidth - window.innerWidth,
        );
        assert.ok(overflow <= 0, "horizontal overflow");
      }
      await page.close();
    });
  }

  check("the change is animated, not an instant swap", async () => {
    const page = await openHome();
    // Record both actual starts in the browser. Polling getAnimations from
    // Node can miss the entire 600ms transition on a busy CI runner.
    await hero(page).evaluate((element) => {
      window.heroAnimations = [];
      element.addEventListener("animationstart", (event) => {
        if (event.target.matches(".home-hero-layer"))
          window.heroAnimations.push(event.animationName);
      });
    });
    await becomes(page, "slide-2");
    await page.waitForFunction(
      () =>
        ["home-hero-enter", "home-hero-leave"].every((name) =>
          window.heroAnimations.includes(name),
        ),
      undefined,
      { timeout: SETTLE_MS },
    );
    await page.close();
  });

  check("the pause button stops rotation and play resumes it", async () => {
    const page = await openHome();
    await page.getByRole("button", { name: "Pause slideshow" }).click({ timeout: 4000 });
    await page.mouse.move(0, 800);
    await page.getByRole("button", { name: "Play slideshow" }).waitFor({ timeout: 4000 });
    await page.waitForTimeout(ROTATION_MS + 1500);
    assert.equal(await activeId(page), "slide-1");
    await page.getByRole("button", { name: "Play slideshow" }).click();
    await page.mouse.move(0, 800);
    await becomes(page, "slide-2");
    await page.close();
  });

  check("turning on reduced motion stops an active timer", async () => {
    const page = await openHome();
    await page.getByRole("button", { name: "Pause slideshow" }).waitFor();
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.getByRole("button", { name: "Play slideshow" }).waitFor({ timeout: 4000 });
    await page.waitForTimeout(ROTATION_MS + 500);
    assert.equal(await activeId(page), "slide-1");
    await page.close();
  });

  check("reduced motion never rotates on its own", async () => {
    const page = await openHome({ reducedMotion: "reduce" });
    await page.waitForTimeout(ROTATION_MS + 1500);
    assert.equal(await activeId(page), "slide-1");
    await page.close();
  });

  check("a banner whose image fails is skipped", async () => {
    const page = await openHome({ brokenSlide: 2 });
    await becomes(page, "slide-3");
    await page.close();
  });

  check("swiping follows the reading direction", async () => {
    const english = await openHome({ hasTouch: true });
    await swipe(english, -120);
    await becomes(english, "slide-2", 1000);
    await english.close();

    const arabic = await openHome({ hasTouch: true, language: "ar" });
    await swipe(arabic, 120);
    await becomes(arabic, "slide-2", 1000);
    await arabic.close();
  });
  await Promise.all(pending);
} finally {
  await browser.close();
  server.closeAllConnections();
  await new Promise((done) => server.close(done));
}

assert.deepEqual(failures, []);
// As in the other SSR checks, the imported worker retains background timers.
process.exit(process.exitCode ?? 0);
