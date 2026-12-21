import { readFileSync } from "node:fs";
import type { Cell } from "../src/model/puzzle.js";
import { expect, test, type Page } from "./fixtures.js";
import { GOLDEN_NAMES, openTestPuzzle } from "./testpuzzels.js";

/*
 * Aanvulling op kiezen-plaatsen.spec.ts (spec §9.4: UI-SELECT, UI-PLACE, UI-BLOCKED-CLICK,
 * UI-PREVIEW, UI-KEYS, UI-SAVE): de blokkerende cellen een voor een, het slachtoffer, objecten
 * van meer cellen, plaatsen in een bezette rij of kolom, "Toon oplossing" op elke testpuzzel,
 * de keuze na herladen en de live-regio na verplaatsen. Een plaatsing wordt alleen voor een
 * schermlezer aangekondigd, in de visueel verborgen live-regio; de zichtbare statusregio is
 * voor meldingen (besluit van de product owner bij PR #88).
 *
 * De puzzel is meestal feest-6x6: [1, 1] is een kruk (bezetbaar); [1, 3] en [1, 4] (tafel),
 * [2, 4] (plant), [3, 2] (standbeeld) en [5, 1] (piano) blokkeren; [0, 0] heeft geen object.
 */
const FEEST = "feest-6x6";
const BLOCKED = "Op dit object kan niemand staan.";
const NOT_PLACED = "Nog niet geplaatst";
const SHOW_SOLUTION = "Toon oplossing (alleen preview)";

function coordinate([row, col]: Cell): string {
  return `Rij ${row + 1}, kolom ${col + 1}`;
}

function cell(page: Page, at: Cell) {
  return page.getByRole("button", { name: new RegExp(`^${coordinate(at)},`) });
}

function person(page: Page, name: string) {
  return page.getByRole("button", { name, exact: true });
}

function card(page: Page, name: string) {
  return page.getByRole("listitem").filter({ has: page.getByRole("heading", { level: 3, name, exact: true }) });
}

async function place(page: Page, name: string, at: Cell): Promise<void> {
  await person(page, name).click();
  await cell(page, at).click();
}

/** De oplossing van een golden fixture: persoonsnaam naar cel. */
function solutionOf(name: string): Record<string, Cell> {
  const json = JSON.parse(readFileSync(new URL(`../src/fixtures/golden/${name}.solution.json`, import.meta.url), "utf8")) as {
    placements: Record<string, Cell>;
  };
  return json.placements;
}

/** Verwacht dat precies deze personen op het bord staan, elk op zijn cel, en dat de kaarten dat tonen. */
async function expectPlaced(page: Page, everyone: readonly string[], placed: Record<string, Cell>): Promise<void> {
  await expect(page.locator(".board .chip")).toHaveCount(Object.keys(placed).length);
  for (const name of everyone) {
    const at = placed[name];
    const status = card(page, name).locator(".person-status");
    if (at === undefined) {
      await expect(status, name).toHaveText(NOT_PLACED);
      continue;
    }
    await expect(cell(page, at).locator(".chip"), `${name} op ${coordinate(at)}`).toHaveCount(1);
    await expect(cell(page, at).locator(".chip")).toHaveAccessibleName(name);
    await expect(status, name).toHaveText(coordinate(at));
  }
}

// --- UI-BLOCKED-CLICK ------------------------------------------------------------------------

for (const at of [[1, 3], [1, 4], [2, 4], [3, 2], [5, 1]] as Cell[]) {
  test(`UI-BLOCKED-CLICK: de cel met een blokkerend object op ${coordinate(at)} weigert een gekozen persoon: Femke staat nergens, blijft gekozen en de pagina meldt het (R-OBJ-1)`, async ({ page }) => {
    await openTestPuzzle(page, FEEST);
    await person(page, "Femke").click();
    await cell(page, at).click();

    await expect(page.getByRole("status")).toHaveText(BLOCKED);
    await expect(page.locator(".board .chip")).toHaveCount(0);
    await expect(person(page, "Femke")).toHaveAttribute("aria-pressed", "true");
    await expect(page.locator('[aria-pressed="true"]')).toHaveCount(1);
    await expect(cell(page, at)).toHaveAccessibleName(/, hier kan niemand staan$/);
  });
}

test("UI-BLOCKED-CLICK: na een weigering staat de keuze nog, en een tweede weigering op een andere blokkerende cel meldt opnieuw; daarna plaatst een bezetbare cel gewoon", async ({ page }) => {
  await openTestPuzzle(page, FEEST);
  await person(page, "Femke").click();
  await cell(page, [2, 4]).click();
  await cell(page, [3, 2]).click();
  await expect(page.getByRole("status")).toHaveText(BLOCKED);
  await expect(person(page, "Femke")).toHaveAttribute("aria-pressed", "true");

  await cell(page, [0, 1]).click();
  await expectPlaced(page, ["Eva", "Femke", "Joost", "Koen", "Ruben", "Tess"], { Femke: [0, 1] });
});

// --- UI-PLACE --------------------------------------------------------------------------------

test('UI-PLACE: het slachtoffer is te kiezen en te plaatsen: Eva op [3, 0] heeft een fiche met de naam "Eva", en haar kaart noemt de rol in tekst (UI-DOSSIER, UI-A11Y)', async ({ page }) => {
  await openTestPuzzle(page, FEEST);
  await place(page, "Eva", [3, 0]);

  await expectPlaced(page, ["Eva", "Femke", "Joost", "Koen", "Ruben", "Tess"], { Eva: [3, 0] });
  await expect(card(page, "Eva")).toContainText("Slachtoffer");
  await expect(cell(page, [3, 0])).toHaveAccessibleName("Rij 4, kolom 1, Balzaal, Eva");
});

test("UI-PLACE: een persoon in een rij of kolom zetten waar al iemand staat mag, zonder melding dat het niet mag (UI-DIM: de controle keurt het later af)", async ({ page }) => {
  await openTestPuzzle(page, FEEST);
  await place(page, "Femke", [1, 1]);
  await place(page, "Koen", [4, 1]);
  await place(page, "Ruben", [1, 0]);

  await expectPlaced(page, ["Eva", "Femke", "Joost", "Koen", "Ruben", "Tess"], { Femke: [1, 1], Koen: [4, 1], Ruben: [1, 0] });
  await expect(page.getByRole("status")).not.toContainText(BLOCKED);
});

test("UI-PLACE: een object van meer cellen telt per cel: in landhuis-6x6 staan Sophie en Lucas allebei op de bank van [1, 1] en [1, 2]", async ({ page }) => {
  await openTestPuzzle(page, "landhuis-6x6");
  const everyone = ["Henk", "Julia", "Lotte", "Lucas", "Pieter", "Sophie"];
  await place(page, "Sophie", [1, 2]);
  await place(page, "Lucas", [1, 1]);
  await expectPlaced(page, everyone, { Sophie: [1, 2], Lucas: [1, 1] });
});

test("UI-PLACE: alle zes personen een voor een op hun cel zetten geeft zes fiches en zes statussen die kloppen, ook als het bord herhaald is getekend", async ({ page }) => {
  await openTestPuzzle(page, FEEST);
  const everyone = ["Eva", "Femke", "Joost", "Koen", "Ruben", "Tess"];
  const placed: Record<string, Cell> = {};
  for (const [name, at] of Object.entries(solutionOf(FEEST))) {
    await place(page, name, at);
    placed[name] = at;
    await expectPlaced(page, everyone, placed);
  }
});

// --- UI-PREVIEW ------------------------------------------------------------------------------

for (const name of GOLDEN_NAMES) {
  test(`UI-PREVIEW: "Toon oplossing (alleen preview)" op ${name} zet elke persoon op zijn cel uit de oplossing, en nog een keer klikken verandert niets`, async ({ page }) => {
    const puzzle = await openTestPuzzle(page, name);
    const everyone = puzzle.persons.map((candidate) => candidate.name);
    await page.getByRole("button", { name: SHOW_SOLUTION, exact: true }).click();
    await expectPlaced(page, everyone, solutionOf(name));
    const once = await page.getByRole("main").innerHTML();

    await page.getByRole("button", { name: SHOW_SOLUTION, exact: true }).click();
    await expectPlaced(page, everyone, solutionOf(name));
    expect(await page.getByRole("main").innerHTML()).toBe(once);
  });
}

// --- UI-KEYS ---------------------------------------------------------------------------------

test("UI-ANNOUNCE: een verplaatsing wordt aangekondigd met de persoon en de nieuwe cel, in de live-regio voor plaatsingen en niet zichtbaar in de statusregio", async ({ page }) => {
  await openTestPuzzle(page, FEEST);
  // De live-regio voor plaatsingen is de enige live-regio die geen statusregio is.
  const live = page.locator('[aria-live]:not([role="status"])');
  await place(page, "Femke", [1, 1]);
  await expect(live).toContainText("Rij 2, kolom 2");
  await expect(page.getByRole("status")).toHaveText("");

  await place(page, "Femke", [0, 0]);
  await expect(live).toContainText("Femke");
  await expect(live).toContainText("Rij 1, kolom 1");
  await expect(live).toHaveCount(1);
  await expect(page.getByRole("status")).toHaveText("");
});

// --- UI-SAVE ---------------------------------------------------------------------------------

test("UI-SAVE: de keuze van een persoon wordt niet bewaard: na herladen is niemand gekozen", async ({ page }) => {
  await openTestPuzzle(page, FEEST);
  await person(page, "Femke").click();
  await expect(person(page, "Femke")).toHaveAttribute("aria-pressed", "true");

  await page.reload();
  await expect(person(page, "Femke")).toHaveAttribute("aria-pressed", "false");
  await expect(page.locator('[aria-pressed="true"]')).toHaveCount(0);
});

// --- Buiten scope v1 (V68) --------------------------------------------------------------------

test('UI-DOSSIER: de pagina heeft geen hulptekst "Kies een vak" en geen teller "n van N geplaatst" (besluit V68)', async ({ page }) => {
  await openTestPuzzle(page, FEEST);
  await place(page, "Femke", [1, 1]);
  const text = await page.locator("body").innerText();
  expect(text).not.toMatch(/kies een vak/i);
  expect(text).not.toMatch(/\d+\s+van\s+\d+\s+geplaatst/i);
});
