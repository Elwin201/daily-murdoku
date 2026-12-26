import { TEST_SEEDS } from "../src/generated-test-puzzles.js";
import { expect, target, test, type Page } from "./fixtures.js";
import { GOLDEN_NAMES, openTestPuzzle, testPuzzleUrl, testSeedUrl } from "./testpuzzels.js";

/*
 * De testpuzzels op de preview (spec §9.1; §7, rijen "Speelscherm" en "E2E"): het overzicht
 * op de startpagina (UI-INDEX), met de golden fixtures en de gegenereerde testpuzzels (die
 * laatste verder in gegenereerde-testpuzzels.spec.ts), de pagina per golden fixture
 * (UI-PREVIEW) met kop (UI-HEAD),
 * bord en dossier, de plaats van bord en dossier op een smal en een breed scherm (UI-MOBILE),
 * en geen verzoek naar een andere herkomst (UI-FONTS).
 *
 * In CI en lokaal draaien deze tests tegen de preview-build uit public/, lokaal geserveerd
 * (besluit V82). Dat `vercel build` op een preview-deploy `VERCEL_ENV=preview` meegeeft
 * (UI-BUILD), bewijst de rooktest (rooktest.spec.ts): die opent daar een testpuzzel, en die
 * staat alleen in een preview-build.
 */
const NARROW = { width: 390, height: 844 };
const WIDE = { width: 1280, height: 800 };

interface Box {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

async function boxOf(page: Page, selector: string): Promise<Box> {
  return page.locator(selector).evaluate((element) => {
    const rect = element.getBoundingClientRect();
    return { left: rect.left, top: rect.top, right: rect.right, bottom: rect.bottom };
  });
}

test("UI-INDEX: de startpagina van de preview toont een link naar elke testpuzzel, met de titel als linktekst: eerst de golden fixtures op titel gesorteerd, dan de testseeds in hun volgorde, met de gemiddelde achteraan (besluiten V59 en V86)", async ({ page }) => {
  expect(GOLDEN_NAMES).toEqual(expect.arrayContaining(["atelier-6x6", "feest-6x6", "landhuis-6x6", "tuinhuis-4x4", "villa-6x6"]));
  expect(TEST_SEEDS).toEqual(["snapshot:1", "snapshot:2", "snapshot:3", ...Array.from({ length: 10 }, (_, index) => `preview:${index + 1}`), ...Array.from({ length: 10 }, (_, index) => `preview:gemiddeld:${index + 1}`)]);
  const titles = [...GOLDEN_NAMES, ...TEST_SEEDS];
  await page.goto("/");
  // De lijst staat sinds story F6b onder het speelscherm van de puzzel van vandaag (UI-DAILY).
  const list = page.getByRole("region", { name: "Testpuzzels (alleen preview)" });
  const links = list.getByRole("listitem").getByRole("link");
  await expect(links).toHaveText(titles);
  for (const name of titles) await expect(page.getByRole("link", { name, exact: true })).toBeVisible();
  // Er staan geen andere links in de lijst, en voor elke testseed is er een puzzel (besluit V60).
  await expect(list.getByRole("link")).toHaveCount(titles.length);
  await expect(page.getByText("Geen puzzel")).toHaveCount(0);
});

for (const name of GOLDEN_NAMES) {
  test(`UI-BUILD: de link van ${name} op de startpagina van de preview opent de pagina van die testpuzzel`, async ({ page, baseURL }) => {
    await page.goto("/");
    const [response] = await Promise.all([
      page.waitForResponse((candidate) => candidate.request().isNavigationRequest()),
      page.getByRole("link", { name, exact: true }).click(),
    ]);
    expect(response.status()).toBe(200);
    expect(new URL(page.url()).origin).toBe(new URL(baseURL ?? "").origin);
    expect(new URL(page.url()).pathname).toBe(testPuzzleUrl(name));
    await expect(page.getByRole("heading", { level: 1 })).toHaveText(name);
    await expect(page).toHaveTitle(`${name} · Daily Murdoku`);
  });
}

for (const [name, size] of [["tuinhuis-4x4", "4 × 4"], ["feest-6x6", "6 × 6"]] as const) {
  test(`UI-HEAD: de kop van ${name} toont de titel "${name}", de graad "Makkelijk" en de rastergrootte "${size}"`, async ({ page }) => {
    await openTestPuzzle(page, name);
    const header = page.getByRole("banner");
    await expect(header.getByRole("heading", { level: 1, name, exact: true })).toBeVisible();
    for (const text of ["Makkelijk", size]) {
      await expect(header.getByText(text, { exact: true })).toHaveCount(1);
      await expect(header.getByText(text, { exact: true })).toBeVisible();
    }
    // De kop staat boven het bord.
    const head = await boxOf(page, "header");
    const board = await boxOf(page, ".board");
    expect(head.bottom).toBeLessThanOrEqual(board.top);
  });
}

test("UI-BOARD: de pagina van feest-6x6 toont 36 celknoppen, de rij- en kolomnummers, de legenda en zes kaarten (UI-AXIS, UI-BLOCK, UI-DOSSIER)", async ({ page }) => {
  await openTestPuzzle(page, "feest-6x6");
  await expect(page.locator(".board").getByRole("button")).toHaveCount(36);
  await expect(page.getByRole("button", { name: "Rij 4, kolom 1, Balzaal", exact: true })).toBeVisible();
  for (const axis of [".axis-cols span", ".axis-rows span"]) {
    await expect(page.locator(axis)).toHaveText(["1", "2", "3", "4", "5", "6"]);
    for (const number of await page.locator(axis).all()) await expect(number).toBeVisible();
  }
  for (const text of ["Hier kan niemand staan", "Muur tussen kamers"]) {
    await expect(page.locator(".legend").getByText(text, { exact: true })).toBeVisible();
  }
  const cards = page.getByRole("listitem").filter({ has: page.getByRole("heading", { level: 3 }) });
  await expect(cards).toHaveCount(6);
  await expect(cards.getByRole("heading", { level: 3 })).toHaveText(["Eva", "Femke", "Joost", "Koen", "Ruben", "Tess"]);
  for (const card of await cards.all()) await expect(card).toBeVisible();
});

test.describe("op een smal scherm", () => {
  test.use({ viewport: NARROW });

  for (const name of ["feest-6x6", "tuinhuis-4x4"]) {
    test(`UI-MOBILE: op een scherm van 390 CSS-pixels breed staat het bord van ${name} boven het dossier, scrolt de pagina niet horizontaal en is elke cel minstens 44 × 44`, async ({ page }) => {
      const puzzle = await openTestPuzzle(page, name);
      expect(await page.evaluate(() => window.innerWidth)).toBe(NARROW.width);

      const section = await boxOf(page, ".board-section");
      const dossier = await boxOf(page, ".dossier");
      expect(dossier.top).toBeGreaterThanOrEqual(section.bottom);

      const scrollWidth = await page.evaluate(() => Math.max(document.documentElement.scrollWidth, document.body.scrollWidth));
      expect(scrollWidth).toBeLessThanOrEqual(NARROW.width);

      const cells = await page.locator(".board button").evaluateAll((buttons) =>
        buttons.map((button) => {
          const rect = button.getBoundingClientRect();
          return { name: button.getAttribute("aria-label") ?? "", width: rect.width, height: rect.height, left: rect.left, right: rect.right };
        }),
      );
      expect(cells).toHaveLength(puzzle.size * puzzle.size);
      for (const cell of cells) {
        expect(cell.width, cell.name).toBeGreaterThanOrEqual(44);
        expect(cell.height, cell.name).toBeGreaterThanOrEqual(44);
        expect(cell.left, cell.name).toBeGreaterThanOrEqual(0);
        expect(cell.right, cell.name).toBeLessThanOrEqual(NARROW.width);
      }
    });
  }
});

test.describe("op een breed scherm", () => {
  test.use({ viewport: WIDE });

  test("UI-MOBILE: op een scherm van 1280 CSS-pixels breed staan het bord en het dossier van feest-6x6 naast elkaar", async ({ page }) => {
    await openTestPuzzle(page, "feest-6x6");
    expect(await page.evaluate(() => window.innerWidth)).toBe(WIDE.width);

    const board = await boxOf(page, ".board");
    const section = await boxOf(page, ".board-section");
    const dossier = await boxOf(page, ".dossier");
    // Het dossier begint rechts van de rechterkant van het bord (met zijn nummers en legenda)...
    expect(dossier.left).toBeGreaterThanOrEqual(board.right);
    expect(dossier.left).toBeGreaterThanOrEqual(section.right);
    // ...en bord en dossier overlappen verticaal.
    expect(Math.min(board.bottom, dossier.bottom) - Math.max(board.top, dossier.top)).toBeGreaterThan(0);
    expect(dossier.right).toBeLessThanOrEqual(WIDE.width);
  });
});

const PAGES: Array<[what: string, path: string]> = [
  ["de startpagina", "/"],
  ...GOLDEN_NAMES.map((name): [string, string] => [`de pagina van ${name}`, testPuzzleUrl(name)]),
  ["de pagina van de gegenereerde testpuzzel preview:1", testSeedUrl("preview:1")],
];

for (const [what, path] of PAGES) {
  test(`UI-FONTS: ${what} doet geen netwerkverzoek naar een andere herkomst dan de geteste site`, async ({ page, baseURL }) => {
    const origin = new URL(baseURL ?? "").origin;
    const own: string[] = [];
    const foreign: string[] = [];
    // Op een preview-deploy mag Vercel de Vercel Toolbar toevoegen: alleen de verzoeken van
    // de toolbar tellen daar niet mee (besluit V71). Lokaal geldt die uitzondering niet;
    // `target.isToolbarRequest` beslist dat. Elk ander verzoek naar een andere herkomst,
    // ook een data- of blob-adres, laat de test falen.
    page.on("request", (request) => {
      const url = request.url();
      if (URL.canParse(url) && new URL(url).origin === origin) own.push(url);
      else if (!target.isToolbarRequest(url)) foreign.push(url);
    });

    const response = await page.goto(path, { waitUntil: "networkidle" });

    expect(response?.status()).toBe(200);
    // De controle heeft het verzoek van de pagina zelf gezien.
    expect(own).toContain(new URL(path, origin).href);
    expect(foreign).toEqual([]);
  });
}
