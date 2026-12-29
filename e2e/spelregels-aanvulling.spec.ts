import { expect, target, test } from "./fixtures.js";
import { GOLDEN_NAMES, testPuzzleUrl, testSeedUrl } from "./testpuzzels.js";

/*
 * Aanvulling op e2e/spelregels.spec.ts (spec UI-RULES, UI-FONTS): de hele gang van een
 * puzzelpagina naar de spelregels, met een koude cache en in beide viewports van de config
 * (390 en 1280 breed), en alle generatortestpuzzels die de preview toont.
 */

test("UI-FONTS: de gang van een puzzelpagina via de link naar de spelregels doet geen verzoek naar een andere herkomst dan de geteste site", async ({ page, baseURL }) => {
  const origin = new URL(baseURL ?? "").origin;
  const foreign: string[] = [];
  const own: string[] = [];
  page.on("request", (request) => {
    const url = request.url();
    if (URL.canParse(url) && new URL(url).origin === origin) own.push(url);
    else if (!target.isToolbarRequest(url)) foreign.push(url);
  });

  await page.goto(testPuzzleUrl(GOLDEN_NAMES[0] ?? ""), { waitUntil: "networkidle" });
  await Promise.all([page.waitForURL((url) => url.pathname === "/spelregels/"), page.getByRole("link", { name: "Spelregels", exact: true }).click()]);
  await page.waitForLoadState("networkidle");

  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Spelregels");
  expect(own).toContain(new URL("/spelregels/", origin).href);
  expect(foreign).toEqual([]);
});

for (let index = 2; index <= 10; index++) {
  const seed = `preview:${index}`;
  test(`UI-RULES: de pagina van de gegenereerde testpuzzel ${seed} heeft precies één link Spelregels naar de pagina met de spelregels`, async ({ page }) => {
    const response = await page.goto(testSeedUrl(seed));
    expect(response?.status()).toBe(200);
    const link = page.getByRole("link", { name: "Spelregels", exact: true });
    await expect(link).toHaveCount(1);
    await expect(link).toHaveAttribute("href", "../spelregels/");
    await Promise.all([page.waitForURL((url) => url.pathname === "/spelregels/"), link.click()]);
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Spelregels");
  });
}

test.describe("zonder JavaScript", () => {
  // De fixture previewAccess hoort bij de context van de test: zo komt ook een preview-deploy achter de Vercel-login erlangs.
  test.use({ javaScriptEnabled: false });

  test("UI-RULES: de spelregels zijn zonder script leesbaar: elke kop en de uitleg staan in de pagina zelf", async ({ page }) => {
    const response = await page.goto("/spelregels/");
    expect(response?.status()).toBe(200);
    await expect(page.getByRole("heading", { level: 2 })).toHaveCount(10);
    await expect(page.getByRole("main")).toContainText("Diagonaal telt niet.");
  });
});
