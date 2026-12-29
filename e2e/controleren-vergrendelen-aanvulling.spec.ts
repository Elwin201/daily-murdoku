import { readFileSync } from "node:fs";
import type { Cell } from "../src/model/puzzle.js";
import { expect, test, type Page } from "./fixtures.js";
import { openTestPuzzle } from "./testpuzzels.js";

/*
 * Aanvulling op controleren-vergrendelen.spec.ts: UI-CHECK, UI-LOCK, UI-MESSAGE en
 * UI-BLOCKED-CLICK in een echte browser, voor alle golden fixtures, met het toetsenbord, en met
 * een klok die stilstaat om te bewijzen wanneer een melding blijft staan of verdwijnt (besluit
 * V72 en V73: minstens 3 en hoogstens 10 seconden). De speler zet de personen met de hand.
 */
const FEEST = "feest-6x6";
const TUINHUIS = "tuinhuis-4x4";
const CHECK = "Controleer oplossing";
const CLEAR_BOARD = "Wis het bord";
const SHOW_SOLUTION = "Toon oplossing (alleen preview)";
const BLOCKED = "Op dit object kan niemand staan.";
const NOT_SOLVED = "Dat klopt nog niet. Loop de clues nog eens na.";
const INCOMPLETE = "Plaats eerst alle zes personen.";
const FEEST_SOLVED = "Opgelost. Joost stond als enige met Eva in de Balzaal: Joost is de moordenaar.";

/** De oplossing van een golden fixture, uit src/fixtures/golden/<naam>.solution.json (de pagina krijgt hem niet). */
function solutionOf(name: string): Record<string, Cell> {
  const file = new URL(`../src/fixtures/golden/${name}.solution.json`, import.meta.url);
  return (JSON.parse(readFileSync(file, "utf8")) as { placements: Record<string, Cell> }).placements;
}

const FEEST_SOLUTION = solutionOf(FEEST);
/** "alternativeSolution" uit feest-6x6.golden.json: klopt met R-PLACE en R-KILL, maar niet met alle clues. */
const FEEST_ALTERNATIVE: Record<string, Cell> = { ...FEEST_SOLUTION, Ruben: [3, 4], Eva: [4, 0] };

function coordinate([row, col]: Cell): string {
  return `Rij ${row + 1}, kolom ${col + 1}`;
}

function cell(page: Page, at: Cell) {
  return page.getByRole("button", { name: new RegExp(`^${coordinate(at)},`) });
}

function person(page: Page, name: string) {
  return page.getByRole("button", { name, exact: true });
}

function button(page: Page, name: string) {
  return page.getByRole("button", { name, exact: true });
}

function status(page: Page) {
  return page.getByRole("status");
}

/** De visueel verborgen live-regio voor schermlezers (UI-ANNOUNCE): een ander element dan de statusregio. */
function announcer(page: Page) {
  return page.locator('[aria-live]:not([role="status"])');
}

async function placeAll(page: Page, placements: Record<string, Cell>): Promise<void> {
  for (const [name, at] of Object.entries(placements)) {
    await person(page, name).click();
    await cell(page, at).click();
    await expect(cell(page, at)).toHaveAccessibleName(new RegExp(`, ${name}(,|$)`));
  }
}

async function boardNames(page: Page): Promise<string[]> {
  return page.locator(".board .cell").evaluateAll((cells) => cells.map((element) => element.getAttribute("aria-label") ?? ""));
}

async function pressedPersons(page: Page): Promise<number> {
  return page.locator('[aria-pressed="true"]').count();
}

async function openWithPausedClock(page: Page, name: string): Promise<void> {
  await page.clock.install({ time: new Date("2026-12-19T12:00:00Z") });
  await openTestPuzzle(page, name);
  await page.clock.pauseAt(new Date("2026-12-19T13:00:00Z"));
}

async function openSolvedFeest(page: Page): Promise<void> {
  await openWithPausedClock(page, FEEST);
  await placeAll(page, FEEST_SOLUTION);
  await button(page, CHECK).click();
  await expect(status(page)).toHaveText(FEEST_SOLVED);
}

// --- UI-CHECK: alle golden fixtures ----------------------------------------------------------------

// `swapped`: de melding als de eerste twee personen van de oplossing van cel wisselen. In tuinhuis-4x4
// staat Emma dan alleen, en komt de kamermelding (besluit V91).
for (const [fixture, message, swapped] of [
  ["feest-6x6", "Opgelost. Joost stond als enige met Eva in de Balzaal: Joost is de moordenaar.", NOT_SOLVED],
  ["landhuis-6x6", "Opgelost. Lucas stond als enige met Lotte in de Bibliotheek: Lucas is de moordenaar.", NOT_SOLVED],
  ["tuinhuis-4x4", "Opgelost. Bram stond als enige met Emma in de Serre: Bram is de moordenaar.", "Dat klopt nog niet. Emma staat alleen in een kamer. Er moet precies één verdachte bij staan."],
  ["atelier-6x6", "Opgelost. Anna stond als enige met Victor in de Slaapkamer: Anna is de moordenaar.", NOT_SOLVED],
  ["villa-6x6", "Opgelost. Noor stond als enige met Anna in de Balzaal: Noor is de moordenaar.", NOT_SOLVED],
] as const) {
  test(`UI-CHECK: ${fixture}: alle personen met de hand op hun cel en "Controleer oplossing" geeft precies "${message}" (R-KILL-1, R-KILL-2, T-4)`, async ({ page }) => {
    await openTestPuzzle(page, fixture);
    await expect(status(page)).toHaveText("");
    const placements = solutionOf(fixture);
    await placeAll(page, placements);
    // Plaatsen geeft geen zichtbare melding (UI-MESSAGE).
    await expect(status(page)).toHaveText("");

    await button(page, CHECK).click();

    await expect(status(page)).toHaveText(message);
    // Het bord is vergrendeld: Een klik op een persoon kiest niemand.
    await person(page, Object.keys(placements)[0] ?? "").click();
    await expect(page.locator('[aria-pressed="true"]')).toHaveCount(0);
  });

  test(`UI-CHECK: ${fixture}: twee personen verwisseld is niet opgelost: "${swapped}", en het bord is niet vergrendeld (G-4)`, async ({ page }) => {
    await openTestPuzzle(page, fixture);
    const solution = solutionOf(fixture);
    const [firstName = "", secondName = ""] = Object.keys(solution);
    await placeAll(page, { ...solution, [firstName]: solution[secondName] as Cell, [secondName]: solution[firstName] as Cell });

    await button(page, CHECK).click();

    await expect(status(page)).toHaveText(swapped);
    await person(page, firstName).click();
    await expect(person(page, firstName)).toHaveAttribute("aria-pressed", "true");
  });
}

test('UI-CHECK: leeg bord: "Controleer oplossing" meldt "Plaats eerst alle zes personen."', async ({ page }) => {
  await openTestPuzzle(page, FEEST);
  await button(page, CHECK).click();
  await expect(status(page)).toHaveText(INCOMPLETE);
});

test('UI-CHECK: een persoon die niet op een cel met een blokkerend object te zetten is, telt niet als geplaatst: alle personen behalve Joost, en Joost op de plant [2, 4], meldt "Plaats eerst alle zes personen."', async ({ page }) => {
  await openTestPuzzle(page, FEEST);
  const { Joost: _joost, ...others } = FEEST_SOLUTION;
  await placeAll(page, others);
  await person(page, "Joost").click();
  await cell(page, [2, 4]).click();
  await expect(status(page)).toHaveText(BLOCKED);
  await expect(cell(page, [2, 4])).not.toHaveAccessibleName(/Joost/);

  await button(page, CHECK).click();

  await expect(status(page)).toHaveText(INCOMPLETE);
});

test('UI-CHECK: "Toon oplossing (alleen preview)" en dan "Controleer oplossing" meldt "Opgelost. …"; haal daarna op een nieuwe pagina één persoon van het bord en de controle meldt "Plaats eerst alle zes personen."', async ({ page }) => {
  await openTestPuzzle(page, FEEST);
  await button(page, SHOW_SOLUTION).click();
  await button(page, CHECK).click();
  await expect(status(page)).toHaveText(FEEST_SOLVED);

  // Een nieuwe pagina, zonder bewaarde voortgang: sinds story F3c blijft een opgeloste puzzel
  // na herladen vergrendeld (UI-SAVE, UI-LOCK, besluit V64), dus eerst gaat de opslag leeg.
  await page.evaluate(() => window.localStorage.clear());
  await page.reload();
  await expect(status(page)).toHaveText("");
  await button(page, SHOW_SOLUTION).click();
  await cell(page, [1, 1]).click();
  await button(page, CHECK).click();
  await expect(status(page)).toHaveText(INCOMPLETE);
});

test("UI-KEYS: tuinhuis-4x4 is zonder muis op te lossen: fiche kiezen met Enter, de cel plaatsen met spatie, en dan de knop met Enter (de pijltjestoetsen op het bord horen bij UI-KEYS, story F7)", async ({ page }) => {
  await openTestPuzzle(page, TUINHUIS);
  for (const [name, target] of Object.entries(solutionOf(TUINHUIS))) {
    await person(page, name).focus();
    await page.keyboard.press("Enter");
    await expect(person(page, name)).toHaveAttribute("aria-pressed", "true");
    await cell(page, target).focus();
    await page.keyboard.press("Space");
    await expect(cell(page, target)).toHaveAccessibleName(new RegExp(`, ${name}(,|$)`));
  }
  await expect(status(page)).toHaveText("");

  await button(page, CHECK).focus();
  await page.keyboard.press("Space");

  await expect(status(page)).toHaveText("Opgelost. Bram stond als enige met Emma in de Serre: Bram is de moordenaar.");
});

// --- UI-MESSAGE: de statusregio ------------------------------------------------------------------------

test("UI-MESSAGE: de statusregio is bij het laden leeg, er is er precies één, hij is niet voor schermlezers verborgen, en de aankondigingen staan in een ander element", async ({ page }) => {
  await openTestPuzzle(page, FEEST);
  await expect(page.locator('[role="status"]')).toHaveCount(1);
  await expect(status(page)).toHaveText("");
  expect(await status(page).evaluate((element) => element.closest('[aria-hidden="true"]') === null && element.getAttribute("aria-live") !== "off")).toBe(true);
  await expect(announcer(page)).toHaveCount(1);
  expect(await announcer(page).evaluate((element) => element.contains(document.querySelector('[role="status"]')) || document.querySelector('[role="status"]')?.contains(element))).toBe(false);
});

for (const [what, prepare, message] of [
  ["Plaats eerst", async (page: Page) => placeAll(page, Object.fromEntries(Object.entries(FEEST_SOLUTION).slice(1))), INCOMPLETE],
  ["Dat klopt nog niet", async (page: Page) => placeAll(page, FEEST_ALTERNATIVE), NOT_SOLVED],
  ["Opgelost", async (page: Page) => placeAll(page, FEEST_SOLUTION), FEEST_SOLVED],
] as const) {
  test(`UI-MESSAGE: de melding "${what}" staat in één statusregio met precies die tekst en verder niets, en de verborgen live-regio blijft leeg (de controle wordt niet aangekondigd)`, async ({ page }) => {
    await openTestPuzzle(page, FEEST);
    await prepare(page);
    await button(page, CHECK).click();

    await expect(page.locator('[role="status"]')).toHaveCount(1);
    await expect(status(page)).toHaveText(message);
    expect(await status(page).evaluate((element) => [element.textContent, element.childElementCount])).toEqual([message, 0]);
    expect(await announcer(page).textContent()).not.toContain(message);
  });
}

test("UI-MESSAGE: meldingen stapelen niet: tweemaal controleren geeft één exemplaar van de tekst, en daarna de nieuwe melding alleen", async ({ page }) => {
  await openTestPuzzle(page, FEEST);
  await button(page, CHECK).click();
  await button(page, CHECK).click();
  expect(await status(page).evaluate((element) => element.textContent)).toBe(INCOMPLETE);

  await placeAll(page, FEEST_SOLUTION);
  await button(page, CHECK).click();
  expect(await status(page).evaluate((element) => element.textContent)).toBe(FEEST_SOLVED);
});

// --- UI-MESSAGE: de timer ------------------------------------------------------------------------------------

test('UI-MESSAGE: dezelfde melding opnieuw (vijf keer een klik op de plant, steeds na 2,9 seconden) wordt steeds vernieuwd: ze staat nog 2,9 seconden na de laatste klik en is 10 seconden erna weg (V72, V73)', async ({ page }) => {
  await openWithPausedClock(page, FEEST);
  for (let n = 0; n < 5; n++) {
    await cell(page, [2, 4]).click();
    await expect(status(page)).toHaveText(BLOCKED);
    await page.clock.runFor(2900);
    await expect(status(page)).toHaveText(BLOCKED);
  }
  await page.clock.runFor(7100);
  await expect(status(page)).toHaveText("");
});

test("UI-MESSAGE: de timer van een eerdere melding wist een nieuwe niet: een klik op de plant, na 2,9 seconden de controle: de controle staat er na nog 2,9 seconden (5,8 in totaal) en verdwijnt binnen 10 seconden", async ({ page }) => {
  await openWithPausedClock(page, FEEST);
  await cell(page, [2, 4]).click();
  await expect(status(page)).toHaveText(BLOCKED);
  await page.clock.runFor(2900);
  await button(page, CHECK).click();
  await expect(status(page)).toHaveText(INCOMPLETE);

  await page.clock.runFor(2900);
  await expect(status(page)).toHaveText(INCOMPLETE);

  await page.clock.runFor(7100);
  await expect(status(page)).toHaveText("");
});

test("UI-MESSAGE: de melding bij een klik op een blokkerend object staat na 2,9 seconden nog, en is na 10 seconden weg (UI-BLOCKED-CLICK, V73)", async ({ page }) => {
  await openWithPausedClock(page, FEEST);
  await cell(page, [2, 4]).click();
  await page.clock.runFor(2900);
  await expect(status(page)).toHaveText(BLOCKED);
  await page.clock.runFor(7100);
  await expect(status(page)).toHaveText("");
});

// --- UI-MESSAGE: stappen die de melding wegnemen of laten staan ------------------------------------------

/** Een foute of onvolledige controle, met of zonder dat Femke gekozen is. */
async function openWithMessage(page: Page, kind: "wrong" | "incomplete", chosen: boolean): Promise<void> {
  await openTestPuzzle(page, FEEST);
  if (kind === "wrong") await placeAll(page, FEEST_ALTERNATIVE);
  else await placeAll(page, { Koen: FEEST_SOLUTION.Koen as Cell, Femke: [1, 1] });
  if (chosen) await person(page, "Femke").click();
  await button(page, CHECK).click();
  await expect(status(page)).toHaveText(kind === "wrong" ? NOT_SOLVED : INCOMPLETE);
  // De controle laat de keuze staan.
  await expect(person(page, "Femke")).toHaveAttribute("aria-pressed", chosen ? "true" : "false");
}

const CLEARING: ReadonlyArray<[step: string, chosen: boolean, run: (page: Page) => Promise<void>]> = [
  ["de keuze opheffen", true, async (page) => person(page, "Femke").click()],
  ["een andere persoon kiezen", true, async (page) => person(page, "Koen").click()],
  ["een gekozen persoon op een vrije cel zetten", true, async (page) => cell(page, [0, 0]).click()],
  ["een gekozen persoon op de cel van een ander zetten (verdringen)", true, async (page) => cell(page, [0, 3]).click()],
  ["een persoon kiezen", false, async (page) => person(page, "Koen").click()],
  ["een persoon oppakken", false, async (page) => cell(page, [1, 1]).click()],
  ["een cel doorstrepen", false, async (page) => cell(page, [0, 0]).click()],
  ['"Wis het bord"', false, async (page) => button(page, CLEAR_BOARD).click()],
  ['"Toon oplossing (alleen preview)"', false, async (page) => button(page, SHOW_SOLUTION).click()],
];

for (const kind of ["wrong", "incomplete"] as const) {
  for (const [step, chosen, run] of CLEARING) {
    test(`UI-MESSAGE: na ${kind === "wrong" ? '"Dat klopt nog niet."' : '"Plaats eerst …"'} haalt ${step} de melding meteen weg`, async ({ page }) => {
      await openWithMessage(page, kind, chosen);
      await run(page);
      await expect(status(page)).toHaveText("");
    });
  }

  test(`UI-MESSAGE: na ${kind === "wrong" ? '"Dat klopt nog niet."' : '"Plaats eerst …"'} laten een clue afvinken en de focus naar een andere cel verplaatsen de melding staan, en het afvinken verandert alleen het vinkje (UI-TICK)`, async ({ page }) => {
    await openWithMessage(page, kind, false);
    const message = kind === "wrong" ? NOT_SOLVED : INCOMPLETE;
    const before = await boardNames(page);

    await page.getByRole("checkbox", { name: "Zat op een kruk.", exact: true }).check();
    await expect(page.getByRole("checkbox", { name: "Zat op een kruk.", exact: true })).toBeChecked();
    await expect(status(page)).toHaveText(message);

    await cell(page, [3, 4]).focus();
    await expect(cell(page, [3, 4])).toBeFocused();
    await expect(status(page)).toHaveText(message);
    expect(await boardNames(page)).toEqual(before);
  });

  test(`UI-LOCK: na ${kind === "wrong" ? '"Dat klopt nog niet."' : '"Plaats eerst …"'} is het bord niet vergrendeld: plaatsen, oppakken, doorstrepen en wissen werken, en de speler kan daarna alsnog oplossen`, async ({ page }) => {
    await openWithMessage(page, kind, false);

    await cell(page, [0, 0]).click();
    await expect(cell(page, [0, 0])).toHaveAccessibleName(/doorgestreept$/);
    await cell(page, [1, 1]).click();
    await expect(cell(page, [1, 1])).not.toHaveAccessibleName(/Femke/);
    await expect(person(page, "Femke")).toHaveAttribute("aria-pressed", "true");
    await cell(page, [1, 1]).click();
    await expect(cell(page, [1, 1])).toHaveAccessibleName(/, Femke(,|$)/);
    await button(page, CLEAR_BOARD).click();
    await expect(page.locator(".board .chip")).toHaveCount(0);

    await placeAll(page, FEEST_SOLUTION);
    await button(page, CHECK).click();
    await expect(status(page)).toHaveText(FEEST_SOLVED);
  });
}

// --- UI-BLOCKED-CLICK -----------------------------------------------------------------------------------------

test('UI-BLOCKED-CLICK: een klik op de plant [2, 4] met Femke gekozen meldt "Op dit object kan niemand staan.", laat Femke gekozen en niet geplaatst, streept niets door, en Femke is ook na het verdwijnen van de melding nog gekozen', async ({ page }) => {
  await openWithPausedClock(page, FEEST);
  await person(page, "Femke").click();
  const before = await boardNames(page);

  await cell(page, [2, 4]).click();

  await expect(status(page)).toHaveText(BLOCKED);
  await expect(person(page, "Femke")).toHaveAttribute("aria-pressed", "true");
  await expect(cell(page, [2, 4])).not.toHaveAccessibleName(/doorgestreept|Femke/);
  expect(await boardNames(page)).toEqual(before);
  await expect(page.getByText("Nog niet geplaatst")).toHaveCount(6);

  await page.clock.runFor(10_000);
  await expect(status(page)).toHaveText("");
  await expect(person(page, "Femke")).toHaveAttribute("aria-pressed", "true");
  expect(await pressedPersons(page)).toBe(1);
});

// --- UI-LOCK ---------------------------------------------------------------------------------------------------------

const LOCKED_STEPS: ReadonlyArray<[action: string, run: (page: Page) => Promise<void>]> = [
  ["Koen kiezen en op de cel van Femke klikken (verdringen)", async (page) => {
    await person(page, "Koen").click();
    await cell(page, [1, 1]).click();
  }],
  ["Femke kiezen en op een vrije cel klikken (verplaatsen)", async (page) => {
    await person(page, "Femke").click();
    await cell(page, [0, 0]).click();
  }],
  ["met het toetsenbord Femke kiezen (Enter) en op een vrije cel zetten (spatie)", async (page) => {
    await person(page, "Femke").focus();
    await page.keyboard.press("Enter");
    await cell(page, [0, 1]).focus();
    await page.keyboard.press("Space");
  }],
  ["met het toetsenbord een persoon oppakken (Enter op [1, 1])", async (page) => {
    await cell(page, [1, 1]).focus();
    await page.keyboard.press("Enter");
  }],
  ["met het toetsenbord doorstrepen (spatie op [0, 2])", async (page) => {
    await cell(page, [0, 2]).focus();
    await page.keyboard.press("Space");
  }],
  ['met het toetsenbord "Wis het bord" (Enter)', async (page) => {
    await button(page, CLEAR_BOARD).focus();
    await page.keyboard.press("Enter");
  }],
  ["een klik op elke cel van het bord, een voor een", async (page) => {
    for (let r = 0; r < 6; r++) for (let c = 0; c < 6; c++) await cell(page, [r, c]).click();
  }],
];

for (const [action, run] of LOCKED_STEPS) {
  test(`UI-LOCK: na "Opgelost" doet ${action} niets: bord, dossier en keuze blijven zoals ze waren, en de melding blijft staan, ook na 11 seconden`, async ({ page }) => {
    await openSolvedFeest(page);
    const before = await boardNames(page);
    const statuses = await page.locator(".person-status").allTextContents();

    await run(page);

    await expect(status(page)).toHaveText(FEEST_SOLVED);
    expect(await boardNames(page)).toEqual(before);
    expect(await page.locator(".person-status").allTextContents()).toEqual(statuses);
    expect(await pressedPersons(page)).toBe(0);
    await page.clock.runFor(11_000);
    await expect(status(page)).toHaveText(FEEST_SOLVED);
  });
}

test("UI-LOCK: na \"Opgelost\" zijn de plaatsingen ook na een tweede en derde controle gelijk, en de statusregio blijft één exemplaar van \"Opgelost. …\" (besluit V74)", async ({ page }) => {
  await openSolvedFeest(page);
  const before = await boardNames(page);
  await button(page, CHECK).click();
  await button(page, CHECK).click();
  expect(await status(page).evaluate((element) => element.textContent)).toBe(FEEST_SOLVED);
  expect(await boardNames(page)).toEqual(before);
});
