// Real-browser check of the homepage hero slideshow: several published CMS
// banners rotate on their own inside one unchanged frame.
import assert from "node:assert/strict";
import { chromium } from "@playwright/test";

import { createStorefrontPage } from "./helpers/storefront-fixture-fetch.mjs";

const baseURL = process.env.E2E_BASE_URL ?? "http://127.0.0.1:4173";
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

async function openHome({ count = 3, language = "en", brokenSlide, ...options } = {}) {
  const page = await createStorefrontPage(browser, {
    viewport: { width: 390, height: 844 },
    ...options,
  });
  await page.route("**/functions/v1/public-cms*", (route) =>
    route.fulfill({
      headers: { "access-control-allow-origin": "*" },
      json: {
        settings: {},
        heroSlides: slides.slice(0, count),
        sections: [],
        navigation: [],
        brands: [],
        seoPages: [],
      },
    }),
  );
  await page.route(`${imageBase}/*`, (route) => {
    const index =
      Number(
        route
          .request()
          .url()
          .match(/(\d)\.svg/)[1],
      ) - 1;
    if (brokenSlide === index + 1) return route.fulfill({ status: 404, body: "" });
    return route.fulfill({
      contentType: "image/svg+xml",
      body: `<svg xmlns="http://www.w3.org/2000/svg" width="1600" height="900"><rect width="1600" height="900" fill="${colors[index]}"/></svg>`,
    });
  });
  await page.addInitScript((value) => localStorage.setItem("space-cell-language", value), language);
  await page.goto(baseURL, { waitUntil: "load" });
  await page.locator('[data-testid="home-hero"][data-hero-id="slide-1"]').waitFor();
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
    console.error(`FAIL ${name}: ${error.message.split("\n")[0]}`);
  }
}

try {
  for (const viewport of [
    { width: 390, height: 844 },
    { width: 1440, height: 900 },
  ]) {
    check(`${viewport.width}px: banners rotate in order and loop in one fixed frame`, async () => {
      const page = await openHome({ viewport });
      // The desktop header mounts after load; measure once the page has settled.
      await page.waitForTimeout(1500);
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
    await becomes(page, "slide-2");
    const running = await hero(page).evaluate(
      (element) => element.getAnimations({ subtree: true }).length,
    );
    assert.ok(running >= 2, `expected both banners to animate, saw ${running}`);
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

  check("reduced motion never rotates on its own", async () => {
    const page = await openHome({ reducedMotion: "reduce" });
    await page.waitForTimeout(ROTATION_MS + 1500);
    assert.equal(await activeId(page), "slide-1");
    await page.close();
  });

  check("a single banner stays still and shows no controls", async () => {
    const page = await openHome({ count: 1 });
    await page.waitForTimeout(ROTATION_MS + 1500);
    assert.equal(await activeId(page), "slide-1");
    assert.equal(await page.getByTestId("home-hero-dots").count(), 0);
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
}

assert.deepEqual(failures, []);
