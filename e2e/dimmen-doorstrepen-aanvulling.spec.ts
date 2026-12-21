import { readFileSync } from "node:fs";
import type { Cell } from "../src/model/puzzle.js";
import { expect, test, type Page } from "./fixtures.js";
import { GOLDEN_NAMES, openTestPuzzle } from "./testpuzzels.js";

/*
 * Aanvulling op dimmen-doorstrepen.spec.ts (spec §9.4: UI-DIM, UI-TICK, UI-GLOBAL, UI-SELECT,
 * UI-PREVIEW, UI-BLOCKED-CLICK): het dimmen en de vakjes op elke testpuzzel, de vinkjes en de
 * keuze die elkaar niet raken, en de melding na "Toon oplossing". Wat de speler ziet komt uit
 * de berekende stijl en de toegankelijke naam.
 */
const LANDHUIS = "landhuis-6x6";
const BLOCKED = "Op dit object kan niemand staan.";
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

function tick(page: Page, sentence: string) {
  return page.getByRole("checkbox", { name: sentence, exact: true });
}

function solutionOf(name: string): Record<string, Cell> {
  const json = JSON.parse(readFileSync(new URL(`../src/fixtures/golden/${name}.solution.json`, import.meta.url), "utf8")) as {
    placements: Record<string, Cell>;
  };
  return json.placements;
}

/** Per cel: "r,c", de toegankelijke naam en of er een donkere laag over ligt (UI-DIM). */
async function seenCells(page: Page): Promise<Array<{ key: string; name: string; dimmed: boolean }>> {
  return page.locator(".board .cell").evaluateAll((cells) =>
    cells.map((element) => {
      const cell = element as HTMLElement;
      const layer = getComputedStyle(cell, "::before");
      const visible = layer.backgroundColor !== "rgba(0, 0, 0, 0)" && layer.backgroundColor !== "transparent";
      return { key: `${cell.dataset.row},${cell.dataset.col}`, name: cell.getAttribute("aria-label") ?? "", dimmed: layer.content !== "none" && visible };
    }),
  );
}

// --- UI-DIM ----------------------------------------------------------------------------------

for (const name of GOLDEN_NAMES) {
  test(`UI-DIM: op ${name} met de oplossing op het bord zijn precies de cellen buiten de personen gedimd, in de naam en op het scherm`, async ({ page }) => {
    const puzzle = await openTestPuzzle(page, name);
    await page.getByRole("button", { name: SHOW_SOLUTION, exact: true }).click();
    await expect(page.locator(".board .chip")).toHaveCount(puzzle.size);

    const persons = new Set(Object.values(solutionOf(name)).map(([row, col]) => `${row},${col}`));
    const cells = await seenCells(page);
    expect(cells).toHaveLength(puzzle.size * puzzle.size);
    for (const seen of cells) {
      const onPerson = persons.has(seen.key);
      expect(seen.name.includes("rij of kolom bezet"), `${name} ${seen.key}: naam`).toBe(!onPerson);
      expect(seen.dimmed, `${name} ${seen.key}: scherm`).toBe(!onPerson);
    }
    expect(cells.filter((seen) => seen.dimmed)).toHaveLength(puzzle.size * puzzle.size - puzzle.size);
  });
}

// --- UI-TICK, UI-GLOBAL ----------------------------------------------------------------------

for (const name of GOLDEN_NAMES) {
  test(`UI-TICK: op ${name} heeft elke clue een vakje met zijn zin als naam, en de kop "Algemeen" staat er alleen als er globale clues zijn (UI-GLOBAL)`, async ({ page }) => {
    const puzzle = await openTestPuzzle(page, name);
    const total = puzzle.persons.reduce((sum, candidate) => sum + candidate.clues.length, 0) + puzzle.globalClues.length;
    await expect(page.getByRole("checkbox")).toHaveCount(total);
    await expect(page.getByRole("checkbox", { checked: true })).toHaveCount(0);

    const items = page.locator(".dossier .clue");
    await expect(items).toHaveCount(total);
    for (const item of await items.all()) {
      const sentence = (await item.innerText()).trim();
      await expect(item.getByRole("checkbox")).toHaveAccessibleName(sentence);
    }

    const general = page.getByRole("heading", { name: "Algemeen", exact: true });
    await expect(general).toHaveCount(puzzle.globalClues.length > 0 ? 1 : 0);
    await expect(page.locator(".global-clues .clue")).toHaveCount(puzzle.globalClues.length);
  });
}

// --- UI-TICK en UI-SELECT raken elkaar niet --------------------------------------------------

test("UI-TICK: afvinken kiest niemand en laat de keuze staan, en een persoon kiezen verandert geen vinkje", async ({ page }) => {
  await openTestPuzzle(page, LANDHUIS);
  const lucas = "Zat in een fauteuil.";
  const julia = page.locator(".person-card", { has: page.getByRole("heading", { level: 3, name: "Julia", exact: true }) }).locator(".clue-text");
  const juliaSentence = (await julia.first().innerText()).trim();

  // Niemand gekozen: afvinken kiest niemand.
  await tick(page, lucas).check();
  await expect(page.locator('[aria-pressed="true"]')).toHaveCount(0);

  // Henk gekozen: afvinken van een clue van een ander laat Henk gekozen.
  await person(page, "Henk").click();
  await tick(page, juliaSentence).check();
  await expect(person(page, "Henk")).toHaveAttribute("aria-pressed", "true");
  await tick(page, juliaSentence).uncheck();
  await expect(person(page, "Henk")).toHaveAttribute("aria-pressed", "true");

  // Een persoon kiezen, wisselen en opheffen verandert geen vinkje.
  await person(page, "Julia").click();
  await person(page, "Julia").click();
  await expect(tick(page, lucas)).toBeChecked();
  await expect(page.getByRole("checkbox", { checked: true })).toHaveCount(1);

  // Afvinken van de clue van Henk zelf kiest en wisselt niemand.
  const henkSentence = (
    await page.locator(".person-card", { has: page.getByRole("heading", { level: 3, name: "Henk", exact: true }) }).locator(".clue-text").first().innerText()
  ).trim();
  await tick(page, henkSentence).check();
  await expect(page.locator('[aria-pressed="true"]')).toHaveCount(0);
});

// --- UI-PREVIEW en UI-BLOCKED-CLICK ----------------------------------------------------------

test('UI-PREVIEW: "Toon oplossing (alleen preview)" haalt een zichtbare melding weg, net als plaatsen', async ({ page }) => {
  await openTestPuzzle(page, LANDHUIS);
  await cell(page, [0, 4]).click();
  await expect(page.getByRole("status")).toHaveText(BLOCKED);
  await page.getByRole("button", { name: SHOW_SOLUTION, exact: true }).click();
  await expect(page.locator(".board .chip")).toHaveCount(6);
  await expect(page.getByRole("status")).toHaveText("");
});

test("UI-MESSAGE: een melding verdwijnt binnen 10 seconden vanzelf, en staat er na 3 seconden nog; de focus verplaatsen en afvinken laten haar staan (UI-BLOCKED-CLICK, UI-TICK)", async ({ page }) => {
  await page.clock.install({ time: new Date("2026-12-17T12:00:00Z") });
  await openTestPuzzle(page, LANDHUIS);
  await page.clock.pauseAt(new Date("2026-12-17T13:00:00Z"));
  await cell(page, [5, 3]).click();
  await expect(page.getByRole("status")).toHaveText(BLOCKED);

  await page.clock.runFor(3000);
  await tick(page, "Zat in een fauteuil.").check();
  await page.keyboard.press("Tab");
  await expect(page.getByRole("status")).toHaveText(BLOCKED);

  // Spec 1.17: de duur ligt tussen 3 en 10 seconden.
  await page.clock.runFor(7000);
  await expect(page.getByRole("status")).toHaveText("");
});
