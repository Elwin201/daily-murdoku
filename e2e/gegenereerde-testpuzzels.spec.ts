import { TEST_SEEDS } from "../src/generated-test-puzzles.js";
import { serializePuzzle, type Cell } from "../src/model/puzzle.js";
import { generate, type Published } from "../src/publish/generate.js";
import { expect, test, type Page } from "./fixtures.js";
import { testSeedUrl } from "./testpuzzels.js";

/*
 * De gegenereerde testpuzzels op de preview (story F2d; spec UI-PREVIEW, UI-INDEX, UI-HEAD,
 * G-1, G-4; besluit V58): naast de golden fixtures heeft de preview een pagina per testseed,
 * met de puzzel die `generate(seed, "makkelijk")` uit die seed maakt. De titel is de seed; de
 * pagina staat onder de naam van de seed met een streepje in plaats van een dubbele punt
 * ("preview:1" op /testpuzzels/preview-1.html).
 *
 * De tests maken de puzzel van "preview:1" zelf nog een keer met de generator en vergelijken
 * die met wat de geteste site toont. In CI is dat een preview-build van dezelfde commit (besluit V82):
 * de build daar en de test hier komen dus uit dezelfde seed op dezelfde puzzel uit (G-1).
 *
 * "Controleer oplossing" (UI-CHECK) bestaat nog niet (story F4): dat een met de hand
 * geplaatste oplossing als "Opgelost." wordt gemeld, is hier dus nog niet te testen.
 */
const SEED = "preview:1";
const SHOW_SOLUTION = "Toon oplossing (alleen preview)";
const NOT_PLACED = "Nog niet geplaatst";

/** De puzzel en de oplossing van "preview:1", één keer per worker gemaakt. */
let made: Published | undefined;
function preview1(): Published {
  made ??= generate(SEED, "makkelijk");
  return made;
}

/** UI-COORD: hoe cel `[r, c]` voor de speler heet. */
function coordinate([row, col]: Cell): string {
  return `Rij ${row + 1}, kolom ${col + 1}`;
}

/** De knop van een cel op het bord, gevonden op het begin van haar toegankelijke naam (UI-BOARD, UI-COORD). */
function cell(page: Page, at: Cell) {
  return page.getByRole("button", { name: new RegExp(`^${coordinate(at)},`) });
}

/** De knop van een persoon in het dossier (UI-SELECT). */
function person(page: Page, name: string) {
  return page.getByRole("button", { name, exact: true });
}

/** De status op de kaart van een persoon (UI-DOSSIER). */
function status(page: Page, name: string) {
  return page
    .getByRole("listitem")
    .filter({ has: page.getByRole("heading", { level: 3, name, exact: true }) })
    .locator(".person-status");
}

async function open(page: Page, seed: string): Promise<void> {
  const response = await page.goto(testSeedUrl(seed));
  expect(response?.status(), `de pagina van ${seed}`).toBe(200);
}

/** Verwacht dat elke persoon op zijn cel uit de oplossing staat, en dat zijn kaart die cel toont. */
async function expectSolved(page: Page, { puzzle, solution }: Published): Promise<void> {
  await expect(page.locator(".board .chip")).toHaveCount(puzzle.size);
  for (const { name } of puzzle.persons) {
    const at = solution.placements[name];
    if (at === undefined) throw new Error(`${name} staat niet in de oplossing`);
    await expect(cell(page, at).locator(".chip"), `${name} op ${coordinate(at)}`).toHaveCount(1);
    await expect(cell(page, at).locator(".chip")).toHaveAccessibleName(name);
    await expect(status(page, name), name).toHaveText(coordinate(at));
  }
}

test('UI-PREVIEW: de link van "preview:1" op de startpagina van de preview opent de pagina van die testpuzzel, met de seed als titel, de graad "Makkelijk" en de rastergrootte "6 × 6" (UI-HEAD, UI-INDEX)', async ({ page, baseURL }) => {
  await page.goto("/");
  const [response] = await Promise.all([
    page.waitForResponse((candidate) => candidate.request().isNavigationRequest()),
    page.getByRole("link", { name: SEED, exact: true }).click(),
  ]);
  expect(response.status()).toBe(200);
  expect(new URL(page.url()).origin).toBe(new URL(baseURL ?? "").origin);
  expect(new URL(page.url()).pathname).toBe("/testpuzzels/preview-1.html");

  await expect(page).toHaveTitle(`${SEED} · Daily Murdoku`);
  const header = page.getByRole("banner");
  await expect(header.getByRole("heading", { level: 1, name: SEED, exact: true })).toBeVisible();
  for (const text of ["Makkelijk", "6 × 6"]) await expect(header.getByText(text, { exact: true })).toBeVisible();
});

test('G-1: de pagina van "preview:1" toont de puzzel die generate("preview:1", "makkelijk") maakt: dezelfde puzzel in het puzzelformaat, en zijn personen in het dossier (UI-PREVIEW)', async ({ page }) => {
  const { puzzle } = preview1();
  await open(page, SEED);

  expect(await page.locator("#puzzle-data").textContent()).toBe(serializePuzzle(puzzle));
  await expect(page.locator(".board").getByRole("button")).toHaveCount(puzzle.size * puzzle.size);
  const cards = page.getByRole("listitem").filter({ has: page.getByRole("heading", { level: 3 }) });
  await expect(cards.getByRole("heading", { level: 3 })).toHaveText(puzzle.persons.map(({ name }) => name));
  for (const { name } of puzzle.persons) await expect(status(page, name), name).toHaveText(NOT_PLACED);
});

test('UI-PREVIEW: "Toon oplossing (alleen preview)" op de pagina van "preview:1" zet elke persoon op zijn cel uit generate("preview:1", "makkelijk").solution (G-4)', async ({ page }) => {
  const published = preview1();
  await open(page, SEED);
  await expect(page.locator(".board .chip")).toHaveCount(0);

  await page.getByRole("button", { name: SHOW_SOLUTION, exact: true }).click();

  await expectSolved(page, published);
});

test('UI-PLACE: de gegenereerde testpuzzel "preview:1" is met de hand te spelen: elke persoon gekozen en op zijn cel uit de oplossing gezet, staat daar', async ({ page }) => {
  const published = preview1();
  await open(page, SEED);

  for (const { name } of published.puzzle.persons) {
    const at = published.solution.placements[name];
    if (at === undefined) throw new Error(`${name} staat niet in de oplossing`);
    await person(page, name).click();
    await cell(page, at).click();
  }

  await expectSolved(page, published);
});

test('UI-PREVIEW: elke testseed heeft op de preview een pagina met de seed als titel, een bord van 6 × 6 en precies één knop "Toon oplossing (alleen preview)", die alle zes personen op het bord zet', async ({ page }) => {
  expect(TEST_SEEDS).toHaveLength(13);
  for (const seed of TEST_SEEDS) {
    await open(page, seed);
    await expect(page.getByRole("heading", { level: 1 }), seed).toHaveText(seed);
    await expect(page.locator(".board").getByRole("button"), seed).toHaveCount(36);
    await expect(page.getByRole("button", { name: SHOW_SOLUTION, exact: true }), seed).toHaveCount(1);
    await page.getByRole("button", { name: SHOW_SOLUTION, exact: true }).click();
    await expect(page.locator(".board .chip"), seed).toHaveCount(6);
    await expect(page.getByText(NOT_PLACED), seed).toHaveCount(0);
  }
});
