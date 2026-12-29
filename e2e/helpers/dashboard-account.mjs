// The language and theme switches live in the account menu: the sidebar's
// brand row on wide screens, the logo in the top bar on phones.
async function openAccountMenu(page) {
  const wide = (page.viewportSize()?.width ?? 1280) >= 1024;
  await page
    .locator(wide ? ".dashboard-brand-row.dashboard-account-trigger" : ".dashboard-header .dashboard-account-trigger")
    .click();
  await page.locator(".dashboard-account-menu").first().waitFor();
}

async function closeAccountMenu(page) {
  if (await page.locator(".dashboard-account-menu").count()) await page.keyboard.press("Escape");
}

/** Switch between Arabic and English, as the old "AR"/"EN" button did. */
export async function switchDashboardLanguage(page) {
  await openAccountMenu(page);
  await page.locator(".dashboard-account-menu .dashboard-lang-switch").click();
  await closeAccountMenu(page);
}

/** Switch between light and dark, as the old theme button did. */
export async function toggleDashboardTheme(page) {
  await openAccountMenu(page);
  await page.locator(".dashboard-account-menu .dashboard-theme-toggle").click();
  await closeAccountMenu(page);
}
