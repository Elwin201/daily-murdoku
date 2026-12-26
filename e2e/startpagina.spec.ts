import { expect, test } from "./fixtures.js";

/*
 * Rooktest van de E2E-opzet (spec §7, rij "E2E"; besluit V82): Playwright opent de
 * preview, in elk van de twee viewports van UI-MOBILE: de preview-build uit public/ via de
 * lokale server, in CI en lokaal. De rooktest tegen de preview-deploy staat in rooktest.spec.ts. De namen van de
 * projecten staan in playwright.config.ts.
 */
const VIEWPORTS: Record<string, { width: number; height: number }> = {
  "chromium-390x844": { width: 390, height: 844 },
  "chromium-1280x800": { width: 1280, height: 800 },
};

test("UI-BUILD: de preview toont de startpagina met de titel van de puzzel van vandaag en Daily Murdoku (UI-DAILY)", async ({ page, baseURL }, testInfo) => {
  const response = await page.goto("/");

  expect(response?.status()).toBe(200);
  // De pagina komt van de basis-URL zelf: geen redirect naar een andere herkomst, zoals de
  // loginpagina van Vercel.
  expect(baseURL).toBeDefined();
  expect(new URL(page.url()).origin).toBe(new URL(baseURL ?? "").origin);
  // UI-DAILY: de documenttitel is "{titel} · Makkelijk · Daily Murdoku", met de titel van de puzzel van vandaag.
  await expect(page).toHaveTitle(/^Puzzel van [1-9]\d? [a-z]+ \d{4} · Makkelijk · Daily Murdoku$/);

  const viewport = await page.evaluate(() => ({ width: window.innerWidth, height: window.innerHeight }));
  expect(viewport).toEqual(VIEWPORTS[testInfo.project.name]);
});
