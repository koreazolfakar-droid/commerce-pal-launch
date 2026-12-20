// With the build switch off (the shipped default) shoppers see today's store:
// no Care request and no Care entry. /repairs explains that the service is not
// online yet.
//   node e2e/helpers/prepare-commerce-stack.mjs && node --test e2e/care/care-portal-off.stack.mjs
import assert from "node:assert/strict";
import { after, before, test } from "node:test";

import { BASE_URL, customerPage, startCareUi } from "./ui-harness.mjs";
import { setSettings, signedInUser, sql } from "./stack.mjs";

const ui = {};

before(async () => {
  // Even with every server flag on, the build switch alone keeps Care hidden.
  await setSettings({
    care_enabled: true,
    public_tracking_enabled: true,
    guest_submissions_enabled: true,
    customer_portal_enabled: true,
  });
  Object.assign(ui, await startCareUi());
});

after(async () => {
  await ui.close?.();
  await setSettings({
    care_enabled: false,
    public_tracking_enabled: false,
    guest_submissions_enabled: false,
    customer_portal_enabled: false,
  });
  await sql.end({ timeout: 5 });
});

test("with the build switch off the store makes no Care request and shows no Care entry", async () => {
  const customer = await signedInUser("off");
  for (const mobile of [false, true]) {
    const page = await customerPage(ui.browser, customer.client, { mobile });
    const careRequests = [];
    page.on("request", (request) => {
      if (/care-/.test(request.url())) careRequests.push(request.url());
    });
    for (const path of ["/", "/shop", "/account"]) {
      await page.goto(`${BASE_URL}${path}`, { waitUntil: "networkidle" });
      if (mobile && path === "/") {
        await page.getByRole("button", { name: /menu/i }).first().click();
        await page.waitForTimeout(300);
      }
      assert.equal(
        await page.locator('a[href^="/repairs"], a[href^="/my-repairs"]').count(),
        0,
        `no Care link on ${path}`,
      );
      assert.equal(await page.locator('[data-testid^="care-entry"]').count(), 0);
    }
    await page.goto(`${BASE_URL}/repairs`, { waitUntil: "networkidle" });
    await page.getByTestId("care-unavailable").waitFor();
    assert.equal(await page.locator("form").count(), 0, "the unavailable page has no form");
    assert.equal(
      await page.locator('meta[name="robots"]').getAttribute("content"),
      "noindex, nofollow",
    );
    assert.deepEqual(careRequests, []);
    await page.context().close();
  }
});
