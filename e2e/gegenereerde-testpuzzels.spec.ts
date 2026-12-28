import { readFileSync } from "node:fs";
import { MEDIUM_PREVIEW_SEEDS, TEST_SEEDS } from "../src/generated-test-puzzles.js";
import { parsePuzzle, serializePuzzle, type Cell } from "../src/model/puzzle.js";
import { parseSolution } from "../src/model/solution.js";
import { generate, type Published } from "../src/publish/generate.js";
import { expect, test, type Page } from "./fixtures.js";
import { testSeedUrl } from "./testpuzzels.js";

/*
 * De gegenereerde testpuzzels op de preview (story F2d; spec UI-PREVIEW, UI-INDEX, UI-HEAD,
 * G-1, G-4; besluit V58): naast de golden fixtures heeft de preview een pagina per testseed,
 * met de puzzel die `generate(seed, "makkelijk")` uit die seed maakt, of, bij een seed die begint
 * met "preview:gemiddeld:", `generate(seed, "gemiddeld")` (besluit V86). De titel is de seed; de
 * pagina staat onder de naam van de seed met een streepje in plaats van een dubbele punt
 * ("preview:1" op /testpuzzels/preview-1.html).
 *
 * De tests maken de puzzel van "preview:1" zelf nog een keer met de generator en vergelijken
 * die met wat de geteste site toont. In CI is dat een preview-build van dezelfde commit (besluit V82):
 * de build daar en de test hier komen dus uit dezelfde seed op dezelfde puzzel uit (G-1). Van
 * "preview:gemiddeld:1" lezen ze de vaste snapshot (src/fixtures/snapshots/): een gemiddelde
 * puzzel maken duurt te lang voor een test in de browser.
 *
 * "Controleer oplossing" (UI-CHECK) meldt "Opgelost." bij de oplossing van elke gemiddelde
 * testpuzzel (de laatste test). De controle zelf en het vergrendelen staan, op een golden fixture,
 * in controleren-vergrendelen.spec.ts.
 */
const SEED = "preview:1";
const SHOW_SOLUTION = "Toon oplossing (alleen preview)";
const NOT_PLACED = "Nog niet geplaatst";
const MEDIUM_SEED = "preview:gemiddeld:1";
const START_AGAIN = "Begin opnieuw (alleen preview)";

/** De puzzel en de oplossing van "preview:1", één keer per worker gemaakt. */
let made: Published | undefined;
function preview1(): Published {
  made ??= generate(SEED, "makkelijk");
  return made;
}

/** De puzzel en de oplossing van "preview:gemiddeld:1", uit de vaste snapshot van de generatortests. */
function mediumSnapshot(): Pick<Published, "puzzle" | "solution"> {
  const read = (suffix: string): string => readFileSync(new URL(`../src/fixtures/snapshots/preview-gemiddeld-1${suffix}`, import.meta.url), "utf8");
  const puzzle = parsePuzzle(read(".puzzle.json"));
  const solution = parseSolution(read(".solution.json"));
  if (!puzzle.ok || !solution.ok) throw new Error(`de snapshot van ${MEDIUM_SEED} is niet in te lezen`);
  return { puzzle: puzzle.value, solution: solution.value };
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
async function expectSolved(page: Page, { puzzle, solution }: Pick<Published, "puzzle" | "solution">): Promise<void> {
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

test('UI-PREVIEW: de link van "preview:gemiddeld:1" op de startpagina van de preview opent een pagina met de seed als titel, de graad "Gemiddeld" en "6 × 6"; "Toon oplossing (alleen preview)" zet de oplossing op het bord en "Begin opnieuw (alleen preview)" haalt haar weer weg (UI-HEAD, UI-INDEX, UI-RESTART, besluit V86)', async ({ page }) => {
  const published = mediumSnapshot();
  await page.goto("/");
  const [response] = await Promise.all([
    page.waitForResponse((candidate) => candidate.request().isNavigationRequest()),
    page.getByRole("link", { name: MEDIUM_SEED, exact: true }).click(),
  ]);
  expect(response.status()).toBe(200);
  expect(new URL(page.url()).pathname).toBe("/testpuzzels/preview-gemiddeld-1.html");

  await expect(page).toHaveTitle(`${MEDIUM_SEED} · Daily Murdoku`);
  const header = page.getByRole("banner");
  await expect(header.getByRole("heading", { level: 1, name: MEDIUM_SEED, exact: true })).toBeVisible();
  for (const text of ["Gemiddeld", "6 × 6"]) await expect(header.getByText(text, { exact: true })).toBeVisible();
  expect(await page.locator("#puzzle-data").textContent()).toBe(serializePuzzle(published.puzzle));

  // De knoppen werken pas als de browsercode geladen is; na een klik op een link wacht Playwright daar, anders dan bij goto, niet op.
  await page.waitForLoadState("load");
  await page.getByRole("button", { name: SHOW_SOLUTION, exact: true }).click();
  await expectSolved(page, published);

  await page.getByRole("button", { name: START_AGAIN, exact: true }).click();
  await expect(page.locator(".board .chip")).toHaveCount(0);
  await expect(page.getByText(NOT_PLACED)).toHaveCount(6);
});

test('UI-PREVIEW: elke testseed heeft op de preview een pagina met de seed als titel, een bord van 6 × 6, de graad van zijn seed (UI-HEAD), precies één knop "Begin opnieuw (alleen preview)" en precies één knop "Toon oplossing (alleen preview)", die alle zes personen op het bord zet', async ({ page }) => {
  expect(TEST_SEEDS).toHaveLength(23);
  for (const seed of TEST_SEEDS) {
    await open(page, seed);
    await expect(page.getByRole("heading", { level: 1 }), seed).toHaveText(seed);
    const level = MEDIUM_PREVIEW_SEEDS.includes(seed) ? "Gemiddeld" : "Makkelijk";
    await expect(page.getByRole("banner").getByText(level, { exact: true }), seed).toBeVisible();
    await expect(page.locator(".board").getByRole("button"), seed).toHaveCount(36);
    await expect(page.getByRole("button", { name: START_AGAIN, exact: true }), seed).toHaveCount(1);
    await expect(page.getByRole("button", { name: SHOW_SOLUTION, exact: true }), seed).toHaveCount(1);
    await page.getByRole("button", { name: SHOW_SOLUTION, exact: true }).click();
    await expect(page.locator(".board .chip"), seed).toHaveCount(6);
    await expect(page.getByText(NOT_PLACED), seed).toHaveCount(0);
  }
});

test('UI-CHECK: na "Toon oplossing (alleen preview)" op elke gemiddelde testpuzzel meldt "Controleer oplossing" "Opgelost. ... is de moordenaar." in de statusregio: de oplossing op de pagina hoort bij de puzzel op die pagina (G-4, besluit V86)', async ({ page }) => {
  for (const seed of MEDIUM_PREVIEW_SEEDS) {
    await open(page, seed);
    await page.getByRole("button", { name: SHOW_SOLUTION, exact: true }).click();
    await page.getByRole("button", { name: "Controleer oplossing", exact: true }).click();
    await expect(page.getByRole("status"), seed).toHaveText(/^Opgelost\. .* is de moordenaar\.$/);
  }
});
