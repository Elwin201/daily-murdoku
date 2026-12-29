import { expect, target, test } from "./fixtures.js";
import { GOLDEN_NAMES, testPuzzleUrl, testSeedUrl } from "./testpuzzels.js";

/*
 * De spelregels (spec UI-RULES): elke puzzelpagina linkt naar de pagina met de spelregels, en
 * die pagina heeft een kop per onderwerp. Ze doet geen verzoek naar een andere herkomst
 * (UI-FONTS, besluit V71).
 *
 * In CI en lokaal draaien deze tests tegen de preview-build uit public/, lokaal geserveerd
 * (besluit V82). De tekst van de pagina zelf bewijzen de unit-tests in
 * src/rules-page.test.ts.
 */
const RULES_URL = "/spelregels/";

// De koppen van de spelregels, één per onderwerp uit de stories F5, #165 en #207, in de volgorde van de pagina.
const TOPICS = [
  "Eén persoon per rij en per kolom",
  "Blokkerende objecten",
  "Het slachtoffer en de moordenaar",
  "Naast",
  "Boven, onder, links en rechts van",
  "Alleen, samen met en alleen met",
  "Muur en hoek van een kamer",
  "“Niet” in een clue",
  "Hint",
  "Potlood",
];

// Elke testpuzzelpagina van de preview: de golden fixtures en een gegenereerde testpuzzel.
const PUZZLE_PAGES: Array<[what: string, path: string]> = [
  ...GOLDEN_NAMES.map((name): [string, string] => [name, testPuzzleUrl(name)]),
  ["de gegenereerde testpuzzel preview:1", testSeedUrl("preview:1")],
];

for (const [what, path] of PUZZLE_PAGES) {
  test(`UI-RULES: de pagina van ${what} heeft precies één link Spelregels, en die opent de pagina met de spelregels`, async ({ page, baseURL }) => {
    const opened = await page.goto(path);
    expect(opened?.status()).toBe(200);
    const link = page.getByRole("link", { name: "Spelregels", exact: true });
    await expect(link).toHaveCount(1);
    await expect(link).toBeVisible();

    const [response] = await Promise.all([
      page.waitForResponse((candidate) => candidate.request().isNavigationRequest()),
      link.click(),
    ]);

    expect(response.status()).toBe(200);
    expect(new URL(page.url()).origin).toBe(new URL(baseURL ?? "").origin);
    expect(new URL(page.url()).pathname).toBe(RULES_URL);
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Spelregels");
    await expect(page).toHaveTitle("Spelregels · Daily Murdoku");
  });
}

test("UI-RULES: de link Spelregels is met het toetsenbord te bedienen: focus en Enter openen de spelregels (UI-KEYS)", async ({ page }) => {
  await page.goto(testPuzzleUrl("feest-6x6"));
  const link = page.getByRole("link", { name: "Spelregels", exact: true });
  await link.focus();
  await expect(link).toBeFocused();

  await Promise.all([page.waitForURL((url) => url.pathname === RULES_URL), page.keyboard.press("Enter")]);

  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Spelregels");
});

test("UI-RULES: de spelregels hebben een zichtbare kop voor elk onderwerp, in de volgorde van de story, en geen andere", async ({ page }) => {
  const response = await page.goto(RULES_URL);
  expect(response?.status()).toBe(200);
  const headings = page.getByRole("heading", { level: 2 });
  await expect(headings).toHaveText(TOPICS);
  for (const topic of TOPICS) await expect(page.getByRole("heading", { level: 2, name: topic, exact: true })).toBeVisible();
  await expect(page.getByRole("heading")).toHaveCount(TOPICS.length + 1);
});

test('UI-RULES: de spelregels zeggen dat bij boven alleen de rij telt (V3), dat naast niet diagonaal en niet door een muur heen telt (§4.1), en dat "Was niet samen met een vrouw." ook waar is als iemand alleen was (R-CLUE-4)', async ({ page }) => {
  await page.goto(RULES_URL);
  const main = page.getByRole("main");
  await expect(main).toContainText("alleen de rij telt; de kolom maakt niet uit");
  await expect(main).toContainText("alleen de kolom telt; de rij maakt niet uit");
  await expect(main).toContainText("Diagonaal telt niet.");
  await expect(main).toContainText("Een cel aan de andere kant van een muur ligt niet naast iemand");
  await expect(main).toContainText("“Was niet samen met een vrouw.” is ook waar als de persoon alleen was.");
});

test("G-4: de spelregelpagina bevat geen puzzel en geen oplossing: geen bord, geen dossier, geen knop en geen script", async ({ page }) => {
  await page.goto(RULES_URL);
  await expect(page.locator("script")).toHaveCount(0);
  await expect(page.getByRole("button")).toHaveCount(0);
  await expect(page.locator(".board, .dossier, #puzzle-data, #solution-data")).toHaveCount(0);
});

test("UI-FONTS: de spelregelpagina doet geen netwerkverzoek naar een andere herkomst dan de geteste site", async ({ page, baseURL }) => {
  const origin = new URL(baseURL ?? "").origin;
  const own: string[] = [];
  const foreign: string[] = [];
  // Op een preview-deploy mag Vercel de Vercel Toolbar toevoegen: alleen de verzoeken van de
  // toolbar tellen daar niet mee (besluit V71). Lokaal geldt die uitzondering niet;
  // `target.isToolbarRequest` beslist dat. Elk ander verzoek naar een andere herkomst, ook
  // een data- of blob-adres, laat de test falen.
  page.on("request", (request) => {
    const url = request.url();
    if (URL.canParse(url) && new URL(url).origin === origin) own.push(url);
    else if (!target.isToolbarRequest(url)) foreign.push(url);
  });

  const response = await page.goto(RULES_URL, { waitUntil: "networkidle" });

  expect(response?.status()).toBe(200);
  // De controle heeft het verzoek van de pagina zelf gezien.
  expect(own).toContain(new URL(RULES_URL, origin).href);
  expect(foreign).toEqual([]);
});

test("ALG: de spelregelpagina scrolt niet horizontaal, op een smal en op een breed scherm", async ({ page }) => {
  await page.goto(RULES_URL);
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(overflow).toBeLessThanOrEqual(0);
});
