import { expect, test } from "@playwright/test";

/*
 * Rooktest van de E2E-opzet (spec §7, rij "E2E"): Playwright opent de preview-build uit
 * public/ via de lokale server, in elk van de twee viewports van UI-MOBILE. De namen van
 * de projecten staan in playwright.config.ts.
 */
const VIEWPORTS: Record<string, { width: number; height: number }> = {
  "chromium-390x844": { width: 390, height: 844 },
  "chromium-1280x800": { width: 1280, height: 800 },
};

test("UI-BUILD: de lokaal geserveerde preview-build toont de startpagina met de titel Daily Murdoku", async ({
  page,
}, testInfo) => {
  const response = await page.goto("/");

  expect(response?.status()).toBe(200);
  await expect(page).toHaveTitle("Daily Murdoku (tijdelijk fout: bewijs dat een falende E2E de pipeline rood maakt)");

  const viewport = await page.evaluate(() => ({ width: window.innerWidth, height: window.innerHeight }));
  expect(viewport).toEqual(VIEWPORTS[testInfo.project.name]);
});
