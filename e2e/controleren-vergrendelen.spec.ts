import type { Cell } from "../src/model/puzzle.js";
import { renderPuzzlePage } from "../src/site.js";
import { expect, test, type Page } from "./fixtures.js";
import { golden, openTestPuzzle, testPuzzleUrl } from "./testpuzzels.js";

/*
 * De oplossing controleren en het bord vergrendelen in een echte browser (spec §9.4: UI-CHECK,
 * UI-LOCK, UI-MESSAGE en UI-BLOCKED-CLICK; G-4; §7, rij "E2E": een speler kan een puzzel
 * oplossen, en een foute plaatsing wordt niet als opgelost gemeld). De controle en de
 * speltoestand hebben unit-tests (src/ui/check-placement.test.ts,
 * src/ui/play-state-check.test.ts); deze tests bewijzen dat de pagina eraan gekoppeld is
 * (src/ui/play.ts) en wat de speler ziet.
 *
 * De speler zet de personen hier met de hand: kiezen en op een cel klikken. "Toon oplossing
 * (alleen preview)" gebruikt alleen de test die over die knop gaat. De tests draaien in de twee
 * viewports van UI-MOBILE, in CI tegen een lokaal geserveerde preview-build (besluit V82).
 */
const FEEST = "feest-6x6";
const TUINHUIS = "tuinhuis-4x4";
const CHECK = "Controleer oplossing";
const CLEAR_BOARD = "Wis het bord";
const SHOW_SOLUTION = "Toon oplossing (alleen preview)";
const BLOCKED = "Op dit object kan niemand staan.";
const NOT_SOLVED = "Dat klopt nog niet. Loop de clues nog eens na.";
const FEEST_SOLVED = "Opgelost. Joost stond als enige met Eva in de Balzaal: Joost is de moordenaar.";

/** De oplossing van feest-6x6 (src/fixtures/golden/feest-6x6.solution.json). */
const FEEST_SOLUTION = { Koen: [0, 3], Femke: [1, 1], Tess: [2, 5], Eva: [3, 0], Ruben: [4, 4], Joost: [5, 2] } satisfies Record<string, Cell>;
/** "alternativeSolution" uit feest-6x6.golden.json: klopt met R-PLACE en R-KILL, maar niet met de tweede clue van Ruben. */
const FEEST_ALTERNATIVE: Record<string, Cell> = { ...FEEST_SOLUTION, Ruben: [3, 4], Eva: [4, 0] };
/** De oplossing van tuinhuis-4x4, in de volgorde van de story. */
const TUINHUIS_SOLUTION = { Thijs: [0, 1], Emma: [1, 3], Noor: [2, 0], Bram: [3, 2] } satisfies Record<string, Cell>;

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

function button(page: Page, name: string) {
  return page.getByRole("button", { name, exact: true });
}

/** UI-MESSAGE: de statusregio met de melding die de speler ziet. */
function status(page: Page) {
  return page.getByRole("status");
}

/**
 * Zet de personen met de hand op hun cel: één voor één kiezen en op de cel klikken (UI-SELECT,
 * UI-PLACE). De naam van de cel noemt daarna de persoon, zo nodig gevolgd door "rij of kolom
 * bezet" (UI-DIM).
 */
async function placeAll(page: Page, placements: Record<string, Cell>): Promise<void> {
  for (const [name, at] of Object.entries(placements)) {
    await person(page, name).click();
    await cell(page, at).click();
    await expect(cell(page, at)).toHaveAccessibleName(new RegExp(`, ${name}(,|$)`));
  }
}

/** De toegankelijke namen van alle cellen, in leesvolgorde: wie waar staat en wat is doorgestreept (UI-BOARD, UI-CROSS). */
async function boardNames(page: Page): Promise<string[]> {
  return page.locator(".board .cell").evaluateAll((cells) => cells.map((element) => element.getAttribute("aria-label") ?? ""));
}

/**
 * Opent een testpuzzel met een klok die stilstaat: de tijd loopt alleen als de test hem
 * vooruitzet (`page.clock.runFor`). Zo is te bewijzen wanneer een melding verdwijnt, zonder te
 * wachten.
 */
async function openWithPausedClock(page: Page, name: string): Promise<void> {
  await page.clock.install({ time: new Date("2026-12-19T12:00:00Z") });
  await openTestPuzzle(page, name);
  await page.clock.pauseAt(new Date("2026-12-19T13:00:00Z"));
}

/**
 * feest-6x6, met de hand opgelost en opgelost gemeld, met een klok die stilstaat. Vóór de
 * controle is [0, 0] doorgestreept, zodat te zien is dat ook een doorstreping blijft staan.
 */
async function openSolvedFeest(page: Page): Promise<void> {
  await openWithPausedClock(page, FEEST);
  await cell(page, [0, 0]).click();
  await expect(cell(page, [0, 0])).toHaveAccessibleName(/doorgestreept$/);
  await placeAll(page, FEEST_SOLUTION);
  await button(page, CHECK).click();
  await expect(status(page)).toHaveText(FEEST_SOLVED);
}

// --- §7 E2E en UI-CHECK ------------------------------------------------------------------------

test('UI-CHECK: een speler lost tuinhuis-4x4 op in de browser: Thijs, Emma, Noor en Bram met de hand op hun cel, en de pagina meldt "Opgelost. Bram stond als enige met Emma in de Serre: Bram is de moordenaar." (§7 E2E, R-KILL-1, R-KILL-2, T-4)', async ({ page }) => {
  await openTestPuzzle(page, TUINHUIS);
  await expect(status(page)).toHaveText("");

  await placeAll(page, TUINHUIS_SOLUTION);
  await button(page, CHECK).click();

  await expect(status(page)).toHaveText("Opgelost. Bram stond als enige met Emma in de Serre: Bram is de moordenaar.");
  await expect(status(page)).toBeVisible();
});

for (const [fixture, solution, message] of [
  [FEEST, FEEST_SOLUTION, "Plaats eerst alle zes personen."],
  [TUINHUIS, TUINHUIS_SOLUTION, "Plaats eerst alle vier personen."],
] as const) {
  test(`UI-CHECK: met alle personen van ${fixture} behalve één op het bord meldt de pagina "${message}" (T-7)`, async ({ page }) => {
    await openTestPuzzle(page, fixture);
    const [, ...others] = Object.entries(solution);
    await placeAll(page, Object.fromEntries(others));

    await button(page, CHECK).click();

    await expect(status(page)).toHaveText(message);
  });
}

test('UI-CHECK: een foute plaatsing wordt niet als opgelost gemeld: de alternatieve plaatsing van feest-6x6 geeft "Dat klopt nog niet. Loop de clues nog eens na." (G-4, §7 E2E)', async ({ page }) => {
  await openTestPuzzle(page, FEEST);
  await placeAll(page, FEEST_ALTERNATIVE);

  await button(page, CHECK).click();

  await expect(status(page)).toHaveText(NOT_SOLVED);
});

test("UI-CHECK: twee personen in één rij is fout: de oplossing van feest-6x6 met Koen op [1, 5] in plaats van [0, 3] (R-PLACE-1)", async ({ page }) => {
  await openTestPuzzle(page, FEEST);
  await placeAll(page, { ...FEEST_SOLUTION, Koen: [1, 5] });

  await button(page, CHECK).click();

  await expect(status(page)).toHaveText(NOT_SOLVED);
});

test('G-4: de controle gebruikt de oplossing niet: een puzzelpagina zonder oplossing meldt "Opgelost. …" als alle personen met de hand op hun cel staan (besluit V38)', async ({ page, baseURL }) => {
  // Dezelfde pagina, maar gerenderd zonder oplossing, op het adres van de testpuzzel: zo
  // laadt ze de browsercode van de geteste site.
  const url = new URL(testPuzzleUrl(FEEST), baseURL).href;
  const html = renderPuzzlePage(FEEST, golden(FEEST));
  expect(html).not.toContain("placements");
  await page.route(url, (route) => route.fulfill({ status: 200, contentType: "text/html; charset=utf-8", body: html }));
  await page.goto(url);
  expect(await page.content()).not.toContain("solution-data");

  await placeAll(page, FEEST_SOLUTION);
  await button(page, CHECK).click();

  await expect(status(page)).toHaveText(FEEST_SOLVED);
});

test('UI-CHECK: de knop "Controleer oplossing" is met het toetsenbord te bedienen, en de melding staat in het element met role="status", en daar staat verder niets (UI-MESSAGE, UI-KEYS)', async ({ page }) => {
  await openTestPuzzle(page, FEEST);
  await placeAll(page, FEEST_SOLUTION);

  await button(page, CHECK).focus();
  await page.keyboard.press("Enter");

  await expect(page.locator('[role="status"]')).toHaveCount(1);
  await expect(status(page)).toHaveText(FEEST_SOLVED);
  expect(await status(page).evaluate((element) => element.textContent)).toBe(FEEST_SOLVED);
  expect(await status(page).evaluate((element) => element.childElementCount)).toBe(0);
});

// --- UI-MESSAGE: de melding van de controle verdwijnt vanzelf, behalve "Opgelost" ---------------

for (const [situation, placements, message] of [
  ["alle personen behalve één op het bord", Object.fromEntries(Object.entries(FEEST_SOLUTION).slice(1)), "Plaats eerst alle zes personen."],
  ['de plaatsing "alternativeSolution"', FEEST_ALTERNATIVE, NOT_SOLVED],
] as const) {
  test(`UI-MESSAGE: "${message}" (${situation}) staat na 2,9 seconden nog in de statusregio, en na 10 seconden is de statusregio leeg (besluit V73)`, async ({ page }) => {
    await openWithPausedClock(page, FEEST);
    await placeAll(page, placements);
    await button(page, CHECK).click();
    await expect(status(page)).toHaveText(message);

    await page.clock.runFor(2900);
    await expect(status(page)).toHaveText(message);

    await page.clock.runFor(7100);
    await expect(status(page)).toHaveText("");
  });
}

test('UI-MESSAGE: na een foute controle haalt een persoon kiezen de melding meteen weg, en het bord is niet vergrendeld: de persoon komt op een vrije cel te staan (UI-LOCK)', async ({ page }) => {
  await openWithPausedClock(page, FEEST);
  await placeAll(page, FEEST_ALTERNATIVE);
  await button(page, CHECK).click();
  await expect(status(page)).toHaveText(NOT_SOLVED);

  await person(page, "Ruben").click();
  await expect(status(page)).toHaveText("");

  await cell(page, [4, 4]).click();
  await expect(cell(page, [4, 4])).toHaveAccessibleName(/, Ruben(,|$)/);
  await expect(cell(page, [3, 4])).not.toHaveAccessibleName(/Ruben/);
});

test('UI-MESSAGE: "Opgelost. …" blijft staan zolang het bord vergrendeld is: na 11 seconden staat ze er nog (UI-LOCK, besluit V73)', async ({ page }) => {
  await openSolvedFeest(page);

  await page.clock.runFor(11_000);

  await expect(status(page)).toHaveText(FEEST_SOLVED);
  await expect(status(page)).toBeVisible();
});

test('UI-MESSAGE: een melding die al liep toen de puzzel werd opgelost, haalt "Opgelost. …" niet weg: de timer van "Plaats eerst alle zes personen." is gestopt', async ({ page }) => {
  await openWithPausedClock(page, FEEST);
  const { Joost, ...others } = FEEST_SOLUTION;
  await placeAll(page, others);
  await button(page, CHECK).click();
  await expect(status(page)).toHaveText("Plaats eerst alle zes personen.");
  await page.clock.runFor(1000);

  await placeAll(page, { Joost });
  await button(page, CHECK).click();
  await expect(status(page)).toHaveText(FEEST_SOLVED);

  await page.clock.runFor(11_000);
  await expect(status(page)).toHaveText(FEEST_SOLVED);
});

const KEEPS_SOLVED: ReadonlyArray<[action: string, step: (page: Page) => Promise<void>]> = [
  ["een klik op Femke in het dossier", async (page) => person(page, "Femke").click()],
  ['een klik op "Wis het bord"', async (page) => button(page, CLEAR_BOARD).click()],
  ['een klik op "Toon oplossing (alleen preview)"', async (page) => button(page, SHOW_SOLUTION).click()],
  ["een clue afvinken", async (page) => page.getByRole("checkbox", { name: "Zat op een kruk.", exact: true }).check()],
  ['nog een klik op "Controleer oplossing"', async (page) => button(page, CHECK).click()],
];

for (const [action, step] of KEEPS_SOLVED) {
  test(`UI-MESSAGE: op een vergrendeld bord blijft "Opgelost. …" staan na ${action}, ook 11 seconden later (UI-LOCK, besluit V73)`, async ({ page }) => {
    await openSolvedFeest(page);

    await step(page);
    await expect(status(page)).toHaveText(FEEST_SOLVED);

    await page.clock.runFor(11_000);
    await expect(status(page)).toHaveText(FEEST_SOLVED);
  });
}

test('UI-BLOCKED-CLICK: op een vergrendeld bord geeft een klik op een cel met een blokkerend object (plant, [2, 4]) geen melding: "Opgelost. …" staat er nog (UI-LOCK, besluit V73)', async ({ page }) => {
  await openSolvedFeest(page);

  await cell(page, [2, 4]).click();

  await expect(status(page)).not.toHaveText(BLOCKED);
  await expect(status(page)).toHaveText(FEEST_SOLVED);
});

// --- UI-LOCK -----------------------------------------------------------------------------------

test('UI-LOCK: op een vergrendeld bord is niemand te kiezen: na een klik op een persoon in het dossier blijft aria-pressed "false", bij iedereen (besluit V74)', async ({ page }) => {
  await openSolvedFeest(page);

  for (const name of Object.keys(FEEST_SOLUTION)) {
    await person(page, name).click();
    await expect(person(page, name), name).toHaveAttribute("aria-pressed", "false");
  }
  await expect(page.locator('[aria-pressed="true"]')).toHaveCount(0);
  await expect(status(page)).toHaveText(FEEST_SOLVED);
});

test('UI-LOCK: wie gekozen was toen de puzzel werd opgelost, is na "Opgelost" niet meer gekozen (besluit V74)', async ({ page }) => {
  await openTestPuzzle(page, FEEST);
  await placeAll(page, FEEST_SOLUTION);
  // Femke staat al op het bord en is daarna in het dossier gekozen (UI-SELECT).
  await person(page, "Femke").click();
  await expect(person(page, "Femke")).toHaveAttribute("aria-pressed", "true");

  await button(page, CHECK).click();

  await expect(status(page)).toHaveText(FEEST_SOLVED);
  await expect(person(page, "Femke")).toHaveAttribute("aria-pressed", "false");
  await expect(page.locator('[aria-pressed="true"]')).toHaveCount(0);
});

test('UI-LOCK: "Controleer oplossing" verandert op een vergrendeld bord niets: de melding en de aankondiging voor de schermlezer blijven zoals ze stonden (besluit V74)', async ({ page }) => {
  await openSolvedFeest(page);
  // "Toon oplossing (alleen preview)" zet een aankondiging; de controle daarna laat haar staan.
  await button(page, SHOW_SOLUTION).click();
  const announcer = page.locator('[aria-live]:not([role="status"])');
  const announced = await announcer.textContent();
  expect(announced).not.toBe("");
  const before = await boardNames(page);

  await button(page, CHECK).click();

  await expect(status(page)).toHaveText(FEEST_SOLVED);
  await expect(announcer).toHaveText(announced ?? "");
  expect(await boardNames(page)).toEqual(before);
});

const LOCKED: ReadonlyArray<[action: string, step: (page: Page) => Promise<void>]> = [
  ["op Femke in het dossier en dan op [0, 0] klikken", async (page) => {
    await person(page, "Femke").click();
    await cell(page, [0, 0]).click();
  }],
  ["zonder keuze op [1, 1] klikken (Femke oppakken)", async (page) => cell(page, [1, 1]).click()],
  ["zonder keuze op [0, 0] klikken (de doorstreping weghalen)", async (page) => cell(page, [0, 0]).click()],
  ["zonder keuze op [0, 5] klikken (doorstrepen)", async (page) => cell(page, [0, 5]).click()],
  ['op "Wis het bord" klikken', async (page) => button(page, CLEAR_BOARD).click()],
];

for (const [action, step] of LOCKED) {
  test(`UI-LOCK: na "Opgelost" doet ${action} niets: de plaatsingen en doorstrepingen blijven precies zoals ze waren`, async ({ page }) => {
    await openSolvedFeest(page);
    const before = await boardNames(page);
    // [0, 0] is doorgestreept, en alle zes personen staan op het bord.
    expect(before.filter((name) => name.endsWith("doorgestreept"))).toEqual(["Rij 1, kolom 1, Bar, rij of kolom bezet, doorgestreept"]);
    expect(before.filter((name) => /, (Eva|Femke|Joost|Koen|Ruben|Tess)$/.test(name))).toHaveLength(6);

    await step(page);
    // Een stap die wel iets doet, is in de browser meteen klaar; de melding is het bewijs dat
    // de pagina de klik heeft verwerkt en nog vergrendeld is.
    await expect(status(page)).toHaveText(FEEST_SOLVED);

    expect(await boardNames(page)).toEqual(before);
    await expect(page.locator(".board .chip")).toHaveCount(6);
    await expect(page.getByText("Nog niet geplaatst")).toHaveCount(0);
  });
}
