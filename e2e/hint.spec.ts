import { parsePuzzle, type Cell, type Puzzle } from "../src/model/puzzle.js";
import { firstUnprocessedStep, hintSteps, hintText } from "../src/ui/hint.js";
import { expect, test, type Page } from "./fixtures.js";
import { openTestPuzzle } from "./testpuzzels.js";

/*
 * De hint op het speelscherm in een echte browser (spec §9.4: UI-HINT, UI-MESSAGE, UI-LOCK,
 * UI-SAVE, UI-KEYS, UI-MOBILE; besluiten V84 en V86). De keuze van de stap en de teksten hebben
 * unit-tests (src/ui/hint.test.ts, src/ui/play-hint.test.ts); deze tests bewijzen dat de knop op
 * de pagina staat, dat de pagina de hint zelf berekent en dat hij als melding in de
 * statusregio staat. De tests draaien in de twee viewports van UI-MOBILE.
 */

const LANDHUIS = "landhuis-6x6";
const VILLA = "villa-6x6";
const HINT = "Geef een hint";
const CHECK = "Controleer oplossing";
const CLEAR = "Wis het bord";
const SHOW_SOLUTION = "Toon oplossing (alleen preview)";
const RESTART = "Begin opnieuw (alleen preview)";
const FIRST_HINT = 'Hint: kijk naar de clue "Stond naast een tafel." bij Henk.';
const NO_NEW_HINT = "Er is geen nieuwe hint.";

/** De oplossing van landhuis-6x6 (src/fixtures/golden/landhuis-6x6.solution.json). */
const LANDHUIS_SOLUTION = { Henk: [0, 5], Sophie: [1, 2], Julia: [2, 3], Pieter: [3, 4], Lucas: [4, 1], Lotte: [5, 0] } satisfies Record<string, Cell>;

function coordinate([row, col]: Cell): string {
  return `Rij ${row + 1}, kolom ${col + 1}`;
}

function cell(page: Page, at: Cell) {
  return page.getByRole("button", { name: new RegExp(`^${coordinate(at)},`) });
}

function button(page: Page, name: string) {
  return page.getByRole("button", { name, exact: true });
}

function status(page: Page) {
  return page.getByRole("status");
}

async function placeAll(page: Page, placements: Record<string, Cell>): Promise<void> {
  for (const [name, at] of Object.entries(placements)) {
    await button(page, name).click();
    await cell(page, at).click();
    await expect(cell(page, at)).toHaveAccessibleName(new RegExp(`, ${name}(,|$)`));
  }
}

/** De toegankelijke namen van alle cellen: wie waar staat en wat is doorgestreept. */
async function boardNames(page: Page): Promise<string[]> {
  return page.locator(".board .cell").evaluateAll((cells) => cells.map((element) => element.getAttribute("aria-label") ?? ""));
}

/** Alles wat de pagina in de opslag van de browser heeft gezet. */
async function storage(page: Page): Promise<Record<string, string>> {
  return page.evaluate(() => Object.fromEntries(Object.entries(window.localStorage)));
}

/** De teksten van de knoppen onder het bord, in de volgorde van de pagina. */
async function toolButtons(page: Page): Promise<string[]> {
  return page.locator(".play-board > .board-tools button, .play-board > .preview-tools button").allTextContents();
}

/** Opent een testpuzzel met een klok die stilstaat: de tijd loopt alleen als de test hem vooruitzet. */
async function openWithPausedClock(page: Page, name: string): Promise<void> {
  await page.clock.install({ time: new Date("2026-12-19T12:00:00Z") });
  await openTestPuzzle(page, name);
  await page.clock.pauseAt(new Date("2026-12-19T13:00:00Z"));
}

test("UI-HINT: op een leeg bord van landhuis-6x6 toont de statusregio na een klik op \"Geef een hint\" precies de hint van de eerste denkstap, en verandert er niets op het bord, in de vinkjes of de keuze (L-1, L-8)", async ({ page }) => {
  await openTestPuzzle(page, LANDHUIS);
  const before = await boardNames(page);
  await button(page, HINT).click();
  await expect(status(page)).toHaveText(FIRST_HINT);
  expect(await boardNames(page)).toEqual(before);
  await expect(page.locator('.person-select[aria-pressed="true"]')).toHaveCount(0);
  await expect(page.locator(".clue-tick:checked")).toHaveCount(0);
});

test("UI-HINT: de hint houdt rekening met het bord: met Henk op [0, 5] noemt hij de clue van Julia (UI-PLACE)", async ({ page }) => {
  await openTestPuzzle(page, LANDHUIS);
  await placeAll(page, { Henk: [0, 5] });
  await button(page, HINT).click();
  await expect(status(page)).toHaveText('Hint: kijk naar de clue "Was in de Hal." bij Julia.');
});

test("UI-HINT: een foute plaatsing komt boven via de stap die haar weerlegt, en met de oplossing op het bord is er geen nieuwe hint (L-9, UI-PREVIEW)", async ({ page }) => {
  await openTestPuzzle(page, LANDHUIS);
  await placeAll(page, { ...LANDHUIS_SOLUTION, Lucas: [5, 0], Lotte: [4, 1] });
  await button(page, HINT).click();
  await expect(status(page)).toHaveText('Hint: kijk naar de clue "Zat in een fauteuil." bij Lucas.');

  await button(page, SHOW_SOLUTION).click();
  await expect(status(page)).toHaveText("");
  await button(page, HINT).click();
  await expect(status(page)).toHaveText(NO_NEW_HINT);
});

test("UI-HINT: de hint verdwijnt niet vanzelf na de vaste duur, blijft bij een vinkje en verdwijnt bij een doorstreping (UI-MESSAGE, UI-TICK, UI-CROSS)", async ({ page }) => {
  await openWithPausedClock(page, LANDHUIS);
  await button(page, HINT).click();
  await expect(status(page)).toHaveText(FIRST_HINT);
  await page.clock.runFor(11_000);
  await expect(status(page)).toHaveText(FIRST_HINT);
  await page.getByRole("checkbox", { name: "Stond naast een tafel." }).check();
  await page.clock.runFor(11_000);
  await expect(status(page)).toHaveText(FIRST_HINT);
  await cell(page, [3, 3]).click();
  await expect(status(page)).toHaveText("");
});

for (const [name, step] of [
  ["kiezen", (page: Page) => button(page, "Henk").click()],
  ['"Wis het bord"', (page: Page) => button(page, CLEAR).click()],
  ['"Toon oplossing (alleen preview)"', (page: Page) => button(page, SHOW_SOLUTION).click()],
  ['"Begin opnieuw (alleen preview)"', (page: Page) => button(page, RESTART).click()],
] as const) {
  test(`UI-HINT: de hint verdwijnt bij ${name} (UI-MESSAGE)`, async ({ page }) => {
    await openTestPuzzle(page, LANDHUIS);
    await button(page, HINT).click();
    await expect(status(page)).toHaveText(FIRST_HINT);
    await step(page);
    await expect(status(page)).toHaveText("");
  });
}

test("UI-HINT: een nieuwe melding vervangt de hint, en een hint vervangt een andere melding (UI-MESSAGE, UI-BLOCKED-CLICK, UI-CHECK)", async ({ page }) => {
  await openTestPuzzle(page, LANDHUIS);
  await button(page, HINT).click();
  await cell(page, [0, 4]).click();
  await expect(status(page)).toHaveText("Op dit object kan niemand staan.");
  await placeAll(page, { ...LANDHUIS_SOLUTION, Lucas: [5, 0], Lotte: [4, 1] });
  await button(page, CHECK).click();
  await expect(status(page)).toHaveText("Dat klopt nog niet. Loop de clues nog eens na.");
  await button(page, HINT).click();
  await expect(status(page)).toHaveText('Hint: kijk naar de clue "Zat in een fauteuil." bij Lucas.');
});

test("UI-HINT: om een hint vragen laat de keuze staan, en nog een klik geeft dezelfde hint (UI-SELECT)", async ({ page }) => {
  await openTestPuzzle(page, LANDHUIS);
  await button(page, "Henk").click();
  await button(page, HINT).click();
  await expect(status(page)).toHaveText(FIRST_HINT);
  await expect(button(page, "Henk")).toHaveAttribute("aria-pressed", "true");
  await button(page, HINT).click();
  await expect(status(page)).toHaveText(FIRST_HINT);
  await expect(button(page, "Henk")).toHaveAttribute("aria-pressed", "true");
});

test("UI-HINT: op een vergrendeld bord doet de knop niets: \"Opgelost. …\" blijft ongewijzigd staan, zonder aankondiging (UI-LOCK)", async ({ page }) => {
  await openTestPuzzle(page, LANDHUIS);
  await placeAll(page, LANDHUIS_SOLUTION);
  await button(page, CHECK).click();
  await expect(status(page)).toHaveText(/^Opgelost\. /);
  const solved = await status(page).textContent();
  await page.locator(".announcement").evaluate((element) => {
    element.textContent = "";
  });
  await button(page, HINT).click();
  await expect(status(page)).toHaveText(solved ?? "");
  await expect(page.locator(".announcement")).toHaveText("");
});

test("UI-HINT: een hint wordt niet bewaard: de opslag is gelijk aan die van vóór de hint, en na herladen staat er geen hint (UI-SAVE)", async ({ page }) => {
  await openTestPuzzle(page, LANDHUIS);
  await cell(page, [3, 3]).click();
  const before = await storage(page);
  expect(Object.keys(before).length).toBeGreaterThan(0);
  await button(page, HINT).click();
  await expect(status(page)).toHaveText(/^Hint: /);
  expect(await storage(page)).toEqual(before);
  await page.reload();
  await expect(cell(page, [3, 3])).toHaveAccessibleName(/doorgestreept$/);
  await expect(status(page)).toHaveText("");
});

for (const [name, difficulty] of [[LANDHUIS, "makkelijk"], [VILLA, "gemiddeld"]] as const) {
  test(`UI-HINT: op de pagina van testpuzzel ${name} (${difficulty}) staat "Geef een hint" direct na "Wis het bord", vóór de knoppen van de preview`, async ({ page }) => {
    const puzzle = await openTestPuzzle(page, name);
    expect(puzzle.difficulty).toBe(difficulty);
    expect(await toolButtons(page)).toEqual([CHECK, CLEAR, HINT, SHOW_SOLUTION, RESTART]);
  });
}

test("UI-HINT: bij de gemiddelde testpuzzel villa-6x6 combineert de hint drie clues als de eerdere stappen verwerkt zijn, en scrolt de pagina ook met deze lange hint niet horizontaal (D-6, UI-MOBILE)", async ({ page }) => {
  await openTestPuzzle(page, VILLA);
  // Esther, Lars en Noor op hun cel; voor Anna, Sem en Thijs is alleen [3, 5] nog niet doorgestreept.
  await placeAll(page, { Esther: [0, 3], Lars: [1, 4], Noor: [2, 2] });
  for (const at of [[3, 0], [3, 1], [4, 1], [4, 5], [5, 0], [5, 1], [5, 5]] satisfies Cell[]) await cell(page, at).click();
  await button(page, HINT).click();
  await expect(status(page)).toHaveText(
    'Hint: combineer de clue "Was alleen met de moordenaar." bij Anna, de clue "Stond niet in een hoek van de kamer." bij Sem en de clue "Was niet alleen met Esther." bij Thijs.',
  );
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(overflow).toBeLessThanOrEqual(0);
});

test("UI-HINT: op het vergrendelde bord van de opgeloste gemiddelde testpuzzel villa-6x6 doet de knop niets: \"Opgelost. …\" blijft staan, het bord verandert niet en er komt geen aankondiging (UI-LOCK, UI-MESSAGE)", async ({ page }) => {
  await openTestPuzzle(page, VILLA);
  await button(page, SHOW_SOLUTION).click();
  await button(page, CHECK).click();
  const solved = "Opgelost. Noor stond als enige met Anna in de Balzaal: Noor is de moordenaar.";
  await expect(status(page)).toHaveText(solved);
  const board = await boardNames(page);
  await page.locator(".announcement").evaluate((element) => {
    element.textContent = "";
  });
  await button(page, HINT).click();
  await expect(status(page)).toHaveText(solved);
  expect(await boardNames(page)).toEqual(board);
  await expect(page.locator(".announcement")).toHaveText("");
});

test('UI-HINT: de puzzel van de dag op de startpagina heeft "Geef een hint" direct na "Wis het bord", en de pagina berekent de hint zelf uit de puzzel (UI-DAILY, G-4)', async ({ page }) => {
  await page.goto("/");
  const text = await page.locator("#daily-puzzles").textContent();
  const dates = Object.keys(JSON.parse(text ?? "{}") as Record<string, unknown>);
  const day = dates[0] ?? "";
  await page.clock.setFixedTime(new Date(`${day}T11:00:00Z`));
  await page.goto("/");
  const parsed = parsePuzzle(JSON.stringify((JSON.parse((await page.locator("#daily-puzzles").textContent()) ?? "{}") as Record<string, unknown>)[day]));
  if (!parsed.ok) throw new Error(`de puzzel van ${day} is niet in te lezen`);
  const puzzle: Puzzle = parsed.value;
  expect(await toolButtons(page)).toEqual([CHECK, CLEAR, HINT]);
  await button(page, HINT).click();
  await expect(status(page)).toHaveText(hintText(puzzle, firstUnprocessedStep(hintSteps(puzzle), { placements: new Map(), crossed: new Set() })));
  await expect(status(page)).toHaveText(/^Hint: /);
});

test("UI-KEYS: met Tab naar \"Geef een hint\" en Enter staat de hint in de statusregio (UI-A11Y)", async ({ page }) => {
  await openTestPuzzle(page, LANDHUIS);
  await button(page, CLEAR).focus();
  await page.keyboard.press("Tab");
  await expect(button(page, HINT)).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(page.getByRole("status")).toHaveText(FIRST_HINT);
  await expect(button(page, HINT)).toBeFocused();
});

test("UI-MOBILE: met de knop \"Geef een hint\" en een hint in de statusregio scrolt de pagina niet horizontaal", async ({ page }) => {
  await openTestPuzzle(page, LANDHUIS);
  await button(page, HINT).click();
  await expect(status(page)).toHaveText(FIRST_HINT);
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(overflow).toBeLessThanOrEqual(0);
});
