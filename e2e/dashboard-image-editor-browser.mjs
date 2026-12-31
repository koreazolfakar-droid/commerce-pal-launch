// The shared image editor in the real dashboard (Settings > store logo and the
// product gallery) with a mocked backend: everything stays on screen, gestures,
// tools, undo, and a saved file that matches the preview.
import assert from "node:assert/strict";
import { mkdirSync } from "node:fs";
import { createDashboardBrowser } from "./helpers/dashboard-browser.mjs";

const origin = process.env.SPACE_CALL_DASHBOARD_ORIGIN || "http://127.0.0.1:5173";
const shots = process.env.SPACE_CALL_IMAGE_EDITOR_SCREENSHOTS || "";
if (shots) mkdirSync(shots, { recursive: true });

const { browser, context } = await createDashboardBrowser();
context.setDefaultTimeout(15_000);
const errors = [];
const passed = (name) => console.log(JSON.stringify({ case: name, pass: true }));

/** Draws a test picture in the browser and returns it as an upload. */
async function picture(page, kind) {
  const base64 = await page.evaluate((name) => {
    const canvas = document.createElement("canvas");
    [canvas.width, canvas.height] = name === "photo" ? [900, 900] : [1600, 1000];
    const c = canvas.getContext("2d");
    if (name === "photo") {
      const g = c.createLinearGradient(0, 0, 900, 900);
      ["#e33", "#3b3", "#33e", "#ee3"].forEach((color, i) => g.addColorStop(i / 3, color));
      c.fillStyle = g;
      c.fillRect(0, 0, 900, 900);
    } else {
      c.fillStyle = "#ffffff";
      c.fillRect(0, 0, 1600, 1000);
      // A blue ring (with an enclosed white gap) and an orange block to its right.
      c.fillStyle = "#1c5ac8";
      c.fillRect(300, 300, 400, 400);
      c.fillStyle = "#ffffff";
      c.fillRect(450, 450, 100, 100);
      c.fillStyle = "#ffa01e";
      c.fillRect(700, 400, 400, 200);
    }
    return canvas.toDataURL("image/png").split(",")[1];
  }, kind);
  return { name: `${kind}.png`, mimeType: "image/png", buffer: Buffer.from(base64, "base64") };
}

const editor = (page) => page.getByRole("dialog");
const button = (page, name) => editor(page).getByRole("button", { name, exact: true });
const stage = (page) => page.getByTestId("image-stage");
const layer = (page) => page.getByTestId("image-layer");
const box = (page) => layer(page).evaluate((e) => ({ w: e.offsetWidth, h: e.offsetHeight }));
const styleOf = (page) => layer(page).getAttribute("style");
const settle = (page) => page.waitForTimeout(250);

async function setSlider(page, name, value) {
  await editor(page)
    .getByRole("slider", { name, exact: true })
    .evaluate((input, next) => {
      input.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true }));
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set.call(input, next);
      input.dispatchEvent(new Event("input", { bubbles: true }));
    }, String(value));
}

async function openLogo({ width = 390, height = 844, lang = "en", kind = "logo" } = {}) {
  const page = await context.newPage();
  page.on("pageerror", (error) => errors.push(error.message));
  await page.setViewportSize({ width, height });
  await page.addInitScript((value) => localStorage.setItem("spacecall-language", value), lang);
  await page.goto(`${origin}/dashboard/settings`);
  const input = page.locator(".sc-set-logo input[type=file]");
  await input.waitFor({ state: "attached" });
  await input.setInputFiles(await picture(page, kind));
  await layer(page).waitFor();
  await settle(page);
  return page;
}

/** Saves and reads the resulting file's pixels at the given points (in % of the file). */
async function save(page, points, name = "Save adjustment") {
  await page.evaluate(() => {
    window.__made = [];
    const original = URL.createObjectURL;
    URL.createObjectURL = (blob) => {
      if (blob instanceof File) window.__made.push(blob);
      return original.call(URL, blob);
    };
  });
  await button(page, name).click();
  await editor(page).waitFor({ state: "detached" });
  await page.waitForFunction(() => window.__made.some((file) => file.name.includes("-adjusted")));
  return page.evaluate(async (list) => {
    const file = window.__made.find((made) => made.name.includes("-adjusted"));
    const bitmap = await createImageBitmap(file);
    const canvas = document.createElement("canvas");
    canvas.width = bitmap.width;
    canvas.height = bitmap.height;
    const c = canvas.getContext("2d");
    c.drawImage(bitmap, 0, 0);
    return {
      type: file.type,
      size: [bitmap.width, bitmap.height],
      pixels: list.map(([x, y]) => [
        ...c.getImageData((x / 100) * bitmap.width, (y / 100) * bitmap.height, 1, 1).data,
      ]),
    };
  }, points);
}
const close = (a, b, by = 6) => a.every((value, i) => Math.abs(value - b[i]) <= by);
const ORANGE = [255, 160, 30, 255];
const BLUE = [28, 90, 200, 255];

try {
  // 1. The picture, the open tool and Save share one screen at every size.
  for (const [width, height, lang] of [
    [320, 568, "en"],
    [360, 740, "ar"],
    [390, 844, "en"],
    [844, 390, "en"],
    [768, 1024, "ar"],
    [1280, 800, "en"],
    [1440, 900, "ar"],
  ]) {
    const page = await openLogo({ width, height, lang });
    const tools = lang === "ar" ? ["الحجم", "التدوير", "الخلفية", "الألوان"] : ["Size", "Rotate", "Background", "Colours"];
    for (const tool of tools) {
      await button(page, tool).click();
      const report = await page.evaluate(() => {
        const visible = (element) => {
          const r = element.getBoundingClientRect();
          return r.width > 0 && r.top >= -1 && r.left >= -1 && r.bottom <= innerHeight + 1 && r.right <= innerWidth + 1;
        };
        const dialog = document.querySelector('[role="dialog"]');
        const frame = document.querySelector('[data-testid="image-frame"]');
        return {
          frame: visible(frame),
          frameWidth: frame.getBoundingClientRect().width,
          fills: innerWidth >= 768 || dialog.getBoundingClientRect().width === innerWidth,
          save: visible(document.querySelector('[data-testid="image-save"]')),
          scrolls: dialog.scrollHeight > dialog.clientHeight + 1 || dialog.scrollWidth > dialog.clientWidth + 1,
          small: [...dialog.querySelectorAll("button")]
            .filter((b) => b.getClientRects().length && b.getBoundingClientRect().height < 40)
            .map((b) => b.getAttribute("aria-label") || b.textContent),
        };
      });
      const where = `${width}x${height} ${lang} ${tool}`;
      assert.ok(report.frame, `picture on screen at ${where}`);
      assert.ok(report.fills, `editor uses the full phone width at ${where}`);
      assert.ok(report.save, `save on screen at ${where}`);
      assert.ok(report.frameWidth >= 110, `picture large enough at ${where}: ${report.frameWidth}`);
      assert.equal(report.scrolls, false, `no scrolling at ${where}`);
      assert.deepEqual(report.small, [], `touch targets at ${where}`);
    }
    if (lang === "ar") {
      const text = await editor(page).innerText();
      assert.doesNotMatch(text.replace(/PNG|WebP/g, ""), /[A-Za-z]{3,}/, "no English left in Arabic");
    }
    if (shots) await page.screenshot({ path: `${shots}/size-${width}-${lang}.png` });
    await page.close();
  }
  passed("picture, tool and save stay on screen without scrolling");

  // 2. The preview keeps the picture's proportions above 100% zoom.
  {
    const page = await openLogo();
    await setSlider(page, "Zoom", 2.4);
    await settle(page);
    const size = await box(page);
    assert.ok(Math.abs(size.w / size.h - 1.6) < 0.01, `ratio ${size.w / size.h}`);
    passed("preview is not squashed above 100%");

    // 3. One slider pull is one undo step; redo and reset work.
    const zoomed = await styleOf(page);
    await setSlider(page, "Zoom", 1.2);
    await button(page, "Undo").click();
    assert.equal(await styleOf(page), zoomed);
    await button(page, "Undo").click();
    assert.equal(await button(page, "Undo").isDisabled(), true);
    await button(page, "Redo").click();
    assert.equal(await styleOf(page), zoomed);
    await button(page, "Reset").click();
    assert.notEqual(await styleOf(page), zoomed);
    await page.keyboard.press("Control+z");
    assert.equal(await styleOf(page), zoomed, "reset can be undone, also from the keyboard");
    passed("undo, redo and reset");

    // 4. Mouse drag moves, is one step, and the wheel and arrow keys work.
    const area = await stage(page).boundingBox();
    const [cx, cy] = [area.x + area.width / 2, area.y + area.height / 2];
    await page.mouse.move(cx, cy);
    await page.mouse.down();
    await page.mouse.move(cx + 30, cy + 20, { steps: 4 });
    await page.mouse.move(cx + 60, cy + 45, { steps: 4 });
    await page.mouse.up();
    assert.notEqual(await styleOf(page), zoomed);
    await button(page, "Undo").click();
    assert.equal(await styleOf(page), zoomed, "a drag is one step");
    await page.mouse.move(cx, cy);
    await page.mouse.wheel(0, -240);
    await settle(page);
    assert.ok((await box(page)).w > size.w, "wheel zooms in");
    await stage(page).focus();
    const beforeKey = await styleOf(page);
    await page.keyboard.press("ArrowRight");
    assert.notEqual(await styleOf(page), beforeKey, "arrow keys move");

    // 5. Before shows the original and the next edit leaves it again.
    const edited = await styleOf(page);
    await button(page, "Before").click();
    assert.notEqual(await styleOf(page), edited);
    await button(page, "Before").click();
    assert.equal(await styleOf(page), edited);
    passed("drag, wheel, keyboard and before/after");
    await page.close();
  }

  // 6. Two fingers zoom around the point between them.
  {
    const page = await openLogo();
    const before = await box(page);
    const area = await stage(page).boundingBox();
    const [cx, cy] = [area.x + area.width / 2, area.y + area.height / 2];
    await stage(page).evaluate(
      (element, [x, y]) => {
        element.setPointerCapture = () => {};
        const send = (type, id, px, py) =>
          element.dispatchEvent(
            new PointerEvent(type, { bubbles: true, cancelable: true, pointerId: id, pointerType: "touch", clientX: px, clientY: py }),
          );
        send("pointerdown", 1, x - 40, y);
        send("pointerdown", 2, x + 40, y);
        send("pointermove", 1, x - 60, y);
        send("pointermove", 2, x + 60, y);
        send("pointerup", 1, x - 60, y);
        send("pointerup", 2, x + 60, y);
      },
      [cx, cy],
    );
    await settle(page);
    const after = await box(page);
    assert.ok(Math.abs(after.w / before.w - 1.5) < 0.03, `pinch zoom ${after.w / before.w}`);
    await button(page, "Undo").click();
    assert.equal((await box(page)).w, before.w, "a pinch is one step");
    passed("pinch zoom");
    await page.close();
  }

  // 7. The saved logo is arranged, transparent where the background was, turned and mirrored.
  {
    const page = await openLogo();
    // Subject 300..1100 x 300..700: 80% wide and 40% high, centred. The saved
    // logo is trimmed to that artwork (1200 wide, 638 tall incl. padding),
    // so the % sample points below still land on the same colours.
    const plain = await save(page, [[15, 50], [80, 50], [50, 20], [2, 2]]);
    assert.deepEqual([plain.type, plain.size], ["image/png", [1200, 638]]);
    assert.ok(close(plain.pixels[0], BLUE), `left is blue ${plain.pixels[0]}`);
    assert.ok(close(plain.pixels[1], ORANGE), `right is orange ${plain.pixels[1]}`);
    assert.ok(close(plain.pixels[2], [255, 255, 255, 255]), "white background is kept unless removed");
    await page.close();
  }
  {
    const page = await openLogo();
    await button(page, "Background").click();
    const remove = editor(page).getByRole("switch", { name: "Remove background", exact: true });
    await remove.click();
    await page.locator('canvas[data-testid="image-layer"]').waitFor();
    if (shots) await page.screenshot({ path: `${shots}/background.png` });
    const cut = await save(page, [[15, 50], [80, 50], [50, 20], [30, 50]]);
    assert.ok(close(cut.pixels[0], BLUE) && close(cut.pixels[1], ORANGE));
    assert.equal(cut.pixels[2][3], 0, "background is transparent");
    assert.ok(close(cut.pixels[3], [255, 255, 255, 255]), "the enclosed white stays");
    await page.close();
  }
  {
    const page = await openLogo();
    await button(page, "Background").click();
    await editor(page).getByRole("switch", { name: "Remove background", exact: true }).click();
    await editor(page).getByRole("switch", { name: "Clear gaps inside too", exact: true }).click();
    await button(page, "Rotate").click();
    await button(page, "Mirror left to right").click();
    await button(page, "Turn right").click();
    // Mirrored (orange left), then turned clockwise (orange top).
    const turned = await save(page, [[50, 20], [50, 88], [50, 70], [10, 10]]);
    assert.ok(close(turned.pixels[0], ORANGE), `orange on top ${turned.pixels[0]}`);
    assert.ok(close(turned.pixels[1], BLUE), `blue at the bottom ${turned.pixels[1]}`);
    assert.equal(turned.pixels[2][3], 0, "the gap is cleared");
    assert.equal(turned.pixels[3][3], 0);
    await page.close();
  }
  passed("background removal, mirror and turn reach the saved file");

  // 8. Fill and colours: the saved pixel equals the pixel on screen.
  {
    const page = await openLogo();
    await button(page, "Background").click();
    await editor(page).getByRole("switch", { name: "Remove background", exact: true }).click();
    await button(page, "White").click();
    await button(page, "Colours").click();
    await setSlider(page, "Brightness", 25);
    await setSlider(page, "Contrast", -20);
    await setSlider(page, "Saturation", -40);
    await page.locator('canvas[data-testid="image-layer"]').waitFor();
    await settle(page);
    const frame = await page.getByTestId("image-frame").boundingBox();
    const png = (await page.screenshot({ clip: frame })).toString("base64");
    const points = [[15, 50], [80, 50], [50, 20]];
    const shown = await page.evaluate(
      async ([data, list]) => {
        const image = new Image();
        image.src = `data:image/png;base64,${data}`;
        await image.decode();
        const canvas = document.createElement("canvas");
        canvas.width = image.width;
        canvas.height = image.height;
        const c = canvas.getContext("2d");
        c.drawImage(image, 0, 0);
        return list.map(([x, y]) => [...c.getImageData((x / 100) * image.width, (y / 100) * image.height, 1, 1).data]);
      },
      [png, points],
    );
    const saved = await save(page, points);
    saved.pixels.forEach((pixel, i) => assert.ok(close(pixel, shown[i], 4), `saved ${pixel} shown ${shown[i]}`));
    assert.ok(!close(saved.pixels[0], BLUE), "colours changed");
    assert.deepEqual(saved.pixels[2], [255, 255, 255, 255], "the fill is not recoloured");
    passed("the saved file matches the preview");
    await page.close();
  }

  // 9. A photographic background is refused with an explanation.
  {
    const page = await openLogo({ kind: "photo" });
    await button(page, "Background").click();
    assert.equal(await editor(page).getByRole("switch", { name: "Remove background", exact: true }).isDisabled(), true);
    await editor(page).getByText("This background isn't one colour", { exact: false }).waitFor();
    passed("mixed backgrounds are refused");
    await page.close();
  }

  // 10. Closing keeps nothing; Escape closes too.
  {
    const page = await openLogo();
    await page.keyboard.press("Escape");
    await editor(page).waitFor({ state: "detached" });
    assert.equal(await page.getByText("Logo ready to upload", { exact: false }).count(), 0);
    await page.close();
  }

  // 11. Products can be checked inside the store's own frames.
  {
    const id = "00000000-0000-4000-8000-000000000020";
    const now = new Date().toISOString();
    const product = {
      id, handle: "qa-phone", title: "QA Phone", description: "", status: "draft", tags: [],
      base_price: 100, stock_quantity: 1, sku: "", barcode: "", specifications: { values: {}, keySpecs: [] },
      catalog_details: {}, attributes: {}, product_kind: null, created_at: now, updated_at: now,
    };
    await context.route("**/rest/v1/store_products?*", (route) => route.fulfill({ json: product }));
    const page = await context.newPage();
    page.on("pageerror", (error) => errors.push(error.message));
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto(`${origin}/dashboard/products/${id}`);
    const input = page.locator('input[type="file"][multiple]').first();
    await input.waitFor({ state: "attached" });
    await input.setInputFiles(await picture(page, "logo"));
    await layer(page).waitFor();
    const covers = await editor(page).evaluate((dialog) => {
      const own = dialog.getBoundingClientRect();
      const back = dialog.parentElement.getBoundingClientRect();
      return [own.left, own.top, own.width, own.height, back.width, back.height].map(Math.round);
    });
    assert.deepEqual(covers, [0, 0, 390, 844, 390, 844], "the editor covers the whole phone screen");
    await button(page, "In store").click();
    for (const view of ["Card", "Mobile page", "Desktop page"]) {
      await button(page, view).click();
      await page.getByTestId("storefront-preview").waitFor();
      const size = await box(page);
      assert.ok(Math.abs(size.w / size.h - 1.6) < 0.02, `${view} keeps proportions ${size.w / size.h}`);
      if (shots) await page.screenshot({ path: `${shots}/store-${view.replace(" ", "-")}.png` });
    }
    passed("store preview");
    await page.close();
    await context.unroute("**/rest/v1/store_products?*");
  }

  // 12. A hero picture fills its frame however it is moved, turned or straightened.
  {
    const page = await context.newPage();
    page.on("pageerror", (error) => errors.push(error.message));
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto(`${origin}/dashboard/homepage/hero`);
    await page.getByRole("button", { name: "New slide", exact: true }).first().click();
    const input = page.locator('input[type="file"]').first();
    await input.waitFor({ state: "attached" });
    await input.setInputFiles(await picture(page, "photo"));
    await layer(page).waitFor();
    await button(page, "Rotate").click();
    await button(page, "Turn right").click();
    await setSlider(page, "Straighten", 17);
    await stage(page).focus();
    for (let i = 0; i < 25; i += 1) await page.keyboard.press("Shift+ArrowDown");
    if (shots) await page.screenshot({ path: `${shots}/hero.png` });
    const hero = await save(page, [[0.1, 0.1], [99.9, 0.1], [0.1, 99.8], [99.9, 99.8]], "Use this crop");
    assert.deepEqual(hero.size, [1920, 1080]);
    hero.pixels.forEach((pixel) => assert.equal(pixel[3], 255, "no empty corner"));
    passed("banners always fill their frame");
    await page.close();
  }

  assert.deepEqual(errors, [], "no page errors");
} finally {
  await browser.close();
}
