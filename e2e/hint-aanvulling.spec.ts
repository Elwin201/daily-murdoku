import { readFileSync } from "node:fs";
import { parseSolution } from "../src/model/solution.js";
import type { Cell, Puzzle } from "../src/model/puzzle.js";
import { firstUnprocessedStep, hintSteps } from "../src/ui/hint.js";
import { isBlocked } from "../src/ui/play-state.js";
import { expect, target, test, type Page } from "./fixtures.js";
import { GOLDEN_NAMES, golden, openTestPuzzle } from "./testpuzzels.js";

/*
 * UI-HINT (besluiten V84 en V86), aanvulling op hint.spec.ts: stappen met een rij, een kolom en
 * twee clues op een bord dat de speler met klikken opbouwt, het bevestigingsgevolg, een
 * momentopname van alles wat een hint niet mag veranderen, herladen, het toetsenbord en de
 * hint bij elke testpuzzel van de startpagina. De verwachte teksten komen uit de story
 * (issue #134) en de spec; de borden volgen de definitie van "verwerkt" uit UI-HINT.
 */

const LANDHUIS = "landhuis-6x6";
const FEEST = "feest-6x6";
const ATELIER = "atelier-6x6";
const HINT = "Geef een hint";
const CHECK = "Controleer oplossing";
const SHOW_SOLUTION = "Toon oplossing (alleen preview)";
const NO_NEW_HINT = "Er is geen nieuwe hint.";
const PLACE_ALL = "Plaats eerst alle zes personen.";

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

function cellKey([row, col]: Cell): string {
  return `${row},${col}`;
}

function solutionOf(name: string): Record<string, Cell> {
  const parsed = parseSolution(readFileSync(new URL(`../src/fixtures/golden/${name}.solution.json`, import.meta.url), "utf8"));
  if (!parsed.ok) throw new Error(`oplossing van ${name} is niet in te lezen`);
  return parsed.value.placements;
}

/** Zet de personen op het bord met klikken: de persoon kiezen, dan de cel. */
async function placeAll(page: Page, placements: Record<string, Cell>): Promise<void> {
  for (const [name, at] of Object.entries(placements)) {
    await button(page, name).click();
    await cell(page, at).click();
    await expect(cell(page, at)).toHaveAccessibleName(new RegExp(`, ${name}(,|$)`));
  }
}

/** Streept de cellen door met klikken (niemand gekozen). */
async function crossAll(page: Page, cells: readonly Cell[]): Promise<void> {
  for (const at of cells) await cell(page, at).click();
}

function freeCells(puzzle: Puzzle): Cell[] {
  const cells: Cell[] = [];
  for (let row = 0; row < puzzle.size; row++) {
    for (let col = 0; col < puzzle.size; col++) {
      // R-OBJ-1: op een cel met een blokkerend object is niemand te zetten of door te strepen.
      if (!isBlocked(puzzle, [row, col])) cells.push([row, col]);
    }
  }
  return cells;
}

/**
 * Een bord waarop de hint stap `index` van de log is: personen op hun cel uit de oplossing en
 * de cellen van alle eerdere stappen doorgestreept, behalve één cel van deze stap. Het bord
 * wordt gecontroleerd met de keuze van de stap zelf; is er geen, dan faalt de test.
 */
function boardForStep(puzzle: Puzzle, solution: Record<string, Cell>, index: number): { placements: Record<string, Cell>; crossed: Cell[] } {
  const steps = hintSteps(puzzle);
  const step = steps[index];
  if (step === undefined) throw new Error(`stap ${index + 1} bestaat niet`);
  const names = puzzle.persons.map((person) => person.name);
  const earlier = new Map<string, Cell>();
  for (const before of steps.slice(0, index)) for (const { cells } of before.struck) for (const c of cells) earlier.set(cellKey(c), c);
  for (let mask = 0; mask < 1 << names.length; mask++) {
    const placements: Record<string, Cell> = {};
    names.forEach((name, bit) => {
      const own = solution[name];
      if (own !== undefined && (mask & (1 << bit)) !== 0) placements[name] = own;
    });
    const standing = new Set(Object.values(placements).map(cellKey));
    for (const { person, cells } of step.struck) {
      if (placements[person] !== undefined) continue;
      for (const w of cells) {
        const crossed = [...earlier.values()].filter((c) => !standing.has(cellKey(c)) && cellKey(c) !== cellKey(w));
        const on = { placements: new Map(Object.entries(placements)), crossed: new Set(crossed.map(cellKey)) };
        if (firstUnprocessedStep(steps, on) === step) return { placements, crossed };
      }
    }
  }
  throw new Error(`stap ${index + 1} is op geen bord de eerste onverwerkte stap`);
}

/** Alles wat een hint niet mag veranderen, zoals de speler het ziet: cellen, fiches, vinkjes, opslag en aankondiging. */
async function snapshot(page: Page): Promise<unknown> {
  return page.evaluate(() => ({
    cells: [...document.querySelectorAll(".board .cell")].map((element) => element.getAttribute("aria-label")),
    chips: [...document.querySelectorAll(".person-select")].map((element) => element.getAttribute("aria-pressed")),
    ticks: [...document.querySelectorAll(".clue-tick")].map((element) => (element as HTMLInputElement).checked),
    status: [...document.querySelectorAll(".person-status")].map((element) => element.textContent),
    announcement: document.querySelector(".announcement")?.textContent ?? "",
    storage: Object.fromEntries(Object.entries(window.localStorage)),
  }));
}

async function pageProblems(page: Page, run: () => Promise<void>): Promise<string[]> {
  const problems: string[] = [];
  page.on("pageerror", (error) => problems.push(`pageerror: ${error.message}`));
  page.on("console", (message) => {
    if (message.type() === "error" && !target.isToolbarRequest(message.location().url)) problems.push(`console.error: ${message.text()}`);
  });
  page.on("request", (request) => {
    if (URL.canParse(request.url()) && new URL(request.url()).origin !== new URL(page.url()).origin && !target.isToolbarRequest(request.url())) problems.push(`andere herkomst: ${request.url()}`);
  });
  await run();
  return problems;
}

// --- Stappen met een rij, een kolom en twee clues, op een bord dat de speler zelf bouwt ---------

test("UI-HINT: een rijstap op landhuis-6x6: met Henk op [0, 5] en Julia op [2, 3] en de cellen van de eerdere stappen doorgestreept noemt de hint rij 5 (L-5, UI-COORD)", async ({ page }) => {
  const puzzle = await openTestPuzzle(page, LANDHUIS);
  const { placements, crossed } = boardForStep(puzzle, solutionOf(LANDHUIS), 3);
  expect(placements).toEqual({ Henk: [0, 5], Julia: [2, 3] });
  await placeAll(page, placements);
  await crossAll(page, crossed);
  await button(page, HINT).click();
  await expect(status(page)).toHaveText("Hint: in rij 5 staat precies één persoon.");
});

test("UI-HINT: een kolomstap op feest-6x6: zijn de cellen van stap 1 doorgestreept, dan noemt de hint kolom 2 (L-5, UI-COORD)", async ({ page }) => {
  const puzzle = await openTestPuzzle(page, FEEST);
  const { placements, crossed } = boardForStep(puzzle, solutionOf(FEEST), 1);
  await placeAll(page, placements);
  await crossAll(page, crossed);
  await button(page, HINT).click();
  await expect(status(page)).toHaveText("Hint: in kolom 2 staat precies één persoon.");
});

test("UI-HINT: een stap met twee clues op feest-6x6 noemt beide clues met hun plaats, en de pagina scrolt ook met deze lange hint niet horizontaal (L-4, UI-MOBILE)", async ({ page }) => {
  const puzzle = await openTestPuzzle(page, FEEST);
  const { placements, crossed } = boardForStep(puzzle, solutionOf(FEEST), 13);
  expect(placements).toEqual({ Femke: [1, 1], Joost: [5, 2], Ruben: [4, 4], Tess: [2, 5] });
  await placeAll(page, placements);
  await crossAll(page, crossed);
  await button(page, HINT).click();
  await expect(status(page)).toHaveText(
    'Hint: combineer de clue "Was alleen met de moordenaar." bij Eva met de clue "Was niet samen met een vrouw." bij Koen.',
  );
  const width = page.viewportSize()?.width ?? 0;
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
  for (const box of [await status(page).boundingBox(), await button(page, HINT).boundingBox()]) {
    expect(box).not.toBeNull();
    expect((box?.x ?? -1) >= 0 && (box?.x ?? 0) + (box?.width ?? 0) <= width + 0.5).toBe(true);
  }
});

// --- Gevolgen: bevestigen, geen hint bij een vastgelopen log ----------------------------------

test("UI-HINT: één persoon op zijn cel uit de oplossing en alle andere vrije cellen doorgestreept geeft \"Er is geen nieuwe hint.\"; dezelfde opstelling met Henk op een andere cel geeft wel een hint (besluit V84)", async ({ page }) => {
  const puzzle = await openTestPuzzle(page, LANDHUIS);
  const free = freeCells(puzzle);
  await placeAll(page, { Henk: [0, 5] });
  await crossAll(page, free.filter((at) => cellKey(at) !== "0,5"));
  await button(page, HINT).click();
  await expect(status(page)).toHaveText(NO_NEW_HINT);

  await button(page, "Wis het bord").click();
  await placeAll(page, { Henk: [1, 1] });
  await crossAll(page, free.filter((at) => cellKey(at) !== "1,1"));
  await button(page, HINT).click();
  await expect(status(page)).toHaveText(/^Hint: /);
  await expect(status(page)).not.toHaveText(NO_NEW_HINT);
});

test("UI-HINT: bij atelier-6x6, waar de denkstappen met k = 2 vastlopen, is er met de rest van de oplossing op het bord en Victor en Maud met een klik opgepakt geen nieuwe hint (V-LOGIC, L-7)", async ({ page }) => {
  await openTestPuzzle(page, ATELIER);
  await button(page, SHOW_SOLUTION).click();
  const solution = solutionOf(ATELIER);
  for (const name of ["Victor", "Maud"]) {
    const at = solution[name];
    expect(at).toBeDefined();
    await cell(page, at ?? [0, 0]).click();
    await expect(cell(page, at ?? [0, 0])).not.toHaveAccessibleName(new RegExp(`, ${name}(,|$)`));
    // Een opgepakte persoon is gekozen: dat laat de hint ongemoeid, maar zet hem weg.
    await button(page, name).click();
  }
  await button(page, HINT).click();
  await expect(status(page)).toHaveText(NO_NEW_HINT);
  await expect(page.locator(".message")).not.toHaveText(/^Opgelost/);
});

test("UI-HINT: na \"Toon oplossing\" is er geen nieuwe hint en het bord is niet vergrendeld: er staat geen \"Opgelost. …\" (UI-PREVIEW, UI-LOCK)", async ({ page }) => {
  await openTestPuzzle(page, LANDHUIS);
  await button(page, SHOW_SOLUTION).click();
  await button(page, HINT).click();
  await expect(status(page)).toHaveText(NO_NEW_HINT);
  // Niet vergrendeld: een klik op een persoon kiest hem.
  await button(page, "Henk").click();
  await expect(button(page, "Henk")).toHaveAttribute("aria-pressed", "true");
});

// --- Melding: duur en tegenproef --------------------------------------------------------------

test("UI-HINT: na dezelfde tijd verdwijnt \"Plaats eerst alle zes personen.\" wel en de hint niet, ook niet na een minuut (UI-MESSAGE)", async ({ page }) => {
  await page.clock.install({ time: new Date("2026-12-19T12:00:00Z") });
  await openTestPuzzle(page, LANDHUIS);
  await page.clock.pauseAt(new Date("2026-12-19T13:00:00Z"));
  await button(page, CHECK).click();
  await expect(status(page)).toHaveText(PLACE_ALL);
  await page.clock.runFor(11_000);
  await expect(status(page)).toHaveText("");
  await button(page, HINT).click();
  await expect(status(page)).toHaveText(/^Hint: /);
  await page.clock.runFor(60_000);
  await expect(status(page)).toHaveText(/^Hint: /);
  // Een andere melding na de hint verdwijnt weer na de vaste duur.
  await button(page, CHECK).click();
  await expect(status(page)).toHaveText(PLACE_ALL);
  await page.clock.runFor(11_000);
  await expect(status(page)).toHaveText("");
});

test("UI-HINT: alles wat een speler kan doen om de hint te laten verdwijnen, doet dat met de juiste melding: kiezen, plaatsen, oppakken, doorstrepen, \"Wis het bord\", een blokkerende cel en \"Controleer oplossing\" (UI-MESSAGE)", async ({ page }) => {
  await openTestPuzzle(page, LANDHUIS);
  const ask = async (): Promise<void> => {
    await button(page, HINT).click();
    await expect(status(page)).toHaveText(/^Hint: /);
  };
  await ask();
  await button(page, "Henk").click();
  await expect(status(page)).toHaveText("");
  await ask();
  await cell(page, [0, 5]).click();
  await expect(status(page)).toHaveText("");
  await ask();
  await cell(page, [0, 5]).click(); // oppakken
  await expect(status(page)).toHaveText("");
  await expect(button(page, "Henk")).toHaveAttribute("aria-pressed", "true");
  await button(page, "Henk").click(); // keuze opheffen
  await ask();
  await cell(page, [3, 3]).click(); // doorstrepen
  await expect(status(page)).toHaveText("");
  await ask();
  await cell(page, [3, 3]).click(); // doorstreping weghalen
  await expect(status(page)).toHaveText("");
  await ask();
  await cell(page, [0, 4]).click();
  await expect(status(page)).toHaveText("Op dit object kan niemand staan.");
  await ask();
  await button(page, CHECK).click();
  await expect(status(page)).toHaveText(PLACE_ALL);
  await ask();
  await button(page, "Wis het bord").click();
  await expect(status(page)).toHaveText("");
});

test("UI-HINT: een clue afvinken en de focus verplaatsen met Tab en met de pijltjestoetsen laat de hint staan (UI-TICK, UI-KEYS)", async ({ page }) => {
  await openTestPuzzle(page, LANDHUIS);
  await button(page, HINT).click();
  const hint = await status(page).textContent();
  expect(hint).toMatch(/^Hint: /);
  const tick = page.getByRole("checkbox", { name: "Stond naast een tafel." });
  await tick.check();
  await tick.uncheck();
  await expect(status(page)).toHaveText(hint ?? "");
  await cell(page, [2, 2]).focus();
  await page.keyboard.press("ArrowRight");
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("Tab");
  await expect(status(page)).toHaveText(hint ?? "");
});

// --- Wat een hint niet verandert --------------------------------------------------------------

test("UI-HINT: een hint verandert de cellen, de fiches, de vinkjes, de statussen, de aankondiging en de opslag niet, ook niet bij een foute plaatsing, en de keuze blijft (UI-SELECT, UI-SAVE, UI-ANNOUNCE)", async ({ page }) => {
  await openTestPuzzle(page, LANDHUIS);
  await placeAll(page, { Henk: [0, 5], Lucas: [5, 0], Lotte: [4, 1] });
  await cell(page, [3, 3]).click();
  await page.getByRole("checkbox", { name: "Stond naast een tafel." }).check();
  await button(page, "Julia").click();
  const before = await snapshot(page);
  await button(page, HINT).click();
  await expect(status(page)).toHaveText(/^Hint: /);
  const after = await snapshot(page);
  expect(after).toEqual(before);
  await expect(button(page, "Julia")).toHaveAttribute("aria-pressed", "true");
  // Nog een keer vragen geeft dezelfde tekst.
  const text = await status(page).textContent();
  await button(page, HINT).click();
  await expect(status(page)).toHaveText(text ?? "");
  expect(await snapshot(page)).toEqual(before);
});

test("UI-HINT: een hint noemt geen cel en geen plaatsing, en de cellen van het bord zijn na de hint dezelfde als ervoor (G-4, UI-COORD)", async ({ page }) => {
  await openTestPuzzle(page, LANDHUIS);
  await placeAll(page, { Lucas: [5, 0], Lotte: [4, 1] });
  const before = await page.locator(".board .cell").evaluateAll((cells) => cells.map((element) => element.getAttribute("aria-label")));
  await button(page, HINT).click();
  const text = (await status(page).textContent()) ?? "";
  expect(text).toMatch(/^Hint: /);
  expect(text).not.toMatch(/Rij \d+, kolom \d+|\[\d+, ?\d+\]/);
  expect(await page.locator(".board .cell").evaluateAll((cells) => cells.map((element) => element.getAttribute("aria-label")))).toEqual(before);
});

test("UI-HINT: na herladen staat de voortgang er nog en de hint niet; een nieuwe hint geeft dezelfde tekst (UI-SAVE)", async ({ page }) => {
  await openTestPuzzle(page, LANDHUIS);
  await placeAll(page, { Henk: [0, 5] });
  await cell(page, [3, 3]).click();
  await button(page, HINT).click();
  const text = (await status(page).textContent()) ?? "";
  expect(text).toMatch(/^Hint: /);
  await page.reload();
  await expect(cell(page, [0, 5])).toHaveAccessibleName(/, Henk(,|$)/);
  await expect(cell(page, [3, 3])).toHaveAccessibleName(/doorgestreept$/);
  await expect(status(page)).toHaveText("");
  await button(page, HINT).click();
  await expect(status(page)).toHaveText(text);
});

test("UI-HINT: op een vergrendeld bord doet de knop na herladen ook niets: \"Opgelost. …\" blijft staan, zonder aankondiging, en de bewaarde gegevens blijven gelijk (UI-LOCK, besluit V64)", async ({ page }) => {
  await openTestPuzzle(page, LANDHUIS);
  await button(page, SHOW_SOLUTION).click();
  await button(page, CHECK).click();
  await expect(status(page)).toHaveText(/^Opgelost\. /);
  await page.reload();
  await expect(status(page)).toHaveText(/^Opgelost\. /);
  const solved = (await status(page).textContent()) ?? "";
  const before = await snapshot(page);
  await button(page, HINT).dispatchEvent("click");
  await expect(status(page)).toHaveText(solved);
  expect(await snapshot(page)).toEqual(before);
});

// --- Toetsenbord en netwerk ---------------------------------------------------------------------

test("UI-KEYS: de spatiebalk op \"Geef een hint\" geeft de hint en de focus blijft op de knop (UI-A11Y)", async ({ page }) => {
  await openTestPuzzle(page, LANDHUIS);
  await button(page, HINT).focus();
  await page.keyboard.press("Space");
  await expect(status(page)).toHaveText(/^Hint: /);
  await expect(button(page, HINT)).toBeFocused();
  await expect(button(page, HINT)).toBeEnabled();
  await expect(button(page, HINT)).toHaveAccessibleName(HINT);
});

test("UI-HINT: een hint doet geen netwerkverzoek en geeft geen fout in de pagina of de console (UI-FONTS, UI-SAVE)", async ({ page }) => {
  await openTestPuzzle(page, LANDHUIS);
  const requests: string[] = [];
  page.on("request", (request) => requests.push(request.url()));
  const problems = await pageProblems(page, async () => {
    await button(page, HINT).click();
    await expect(status(page)).toHaveText(/^Hint: /);
    await button(page, HINT).click();
  });
  expect(requests).toEqual([]);
  expect(problems).toEqual([]);
});

// --- Elke testpuzzel van de startpagina --------------------------------------------------------

const ONE = /^Hint: kijk naar de clue "([^"]+)" (bij (\S+)|onder Algemeen)\.$/;
const TWO = /^Hint: combineer de clue "([^"]+)" (bij (\S+)|onder Algemeen) met de clue "([^"]+)" (bij (\S+)|onder Algemeen)\.$/;
const THREE = /^Hint: combineer de clue "([^"]+)" (bij (\S+)|onder Algemeen), de clue "([^"]+)" (bij (\S+)|onder Algemeen) en de clue "([^"]+)" (bij (\S+)|onder Algemeen)\.$/;
const ROW_OR_COLUMN = /^Hint: in (rij|kolom) [1-6] staat precies één persoon\.$/;

test("UI-HINT: bij elke testpuzzel in de lijst van de startpagina, makkelijk en gemiddeld, staat de knop, geeft een klik op een leeg bord een hint van een van de vijf vormen, en staat de geciteerde zin in het dossier onder de genoemde persoon of onder Algemeen (UI-INDEX, UI-DOSSIER)", async ({ page }) => {
  await page.goto("/");
  const list = page.getByRole("region", { name: "Testpuzzels (alleen preview)" });
  const hrefs = await list.getByRole("link").evaluateAll((links) => links.map((link) => link.getAttribute("href") ?? ""));
  expect(hrefs.length).toBeGreaterThanOrEqual(GOLDEN_NAMES.length + 10);
  const mediumHrefs = GOLDEN_NAMES.filter((name) => golden(name).difficulty === "gemiddeld").map((name) => `testpuzzels/${name}.html`);
  expect(mediumHrefs.length).toBeGreaterThan(0);
  expect(hrefs).toEqual(expect.arrayContaining(mediumHrefs));
  for (const href of hrefs) {
    await page.goto(href);
    const hint = button(page, HINT);
    await expect(hint, href).toHaveCount(1);
    await hint.click();
    const text = (await status(page).textContent()) ?? "";
    const match = ONE.exec(text) ?? TWO.exec(text) ?? THREE.exec(text);
    if (match === null) {
      expect(text, href).toMatch(ROW_OR_COLUMN);
      continue;
    }
    // Per clue drie groepen: de zin, de plaats en de naam (geen naam bij "onder Algemeen").
    const quoted: Array<[string, string | undefined]> = [];
    for (let group = 1; group < match.length; group += 3) quoted.push([match[group] ?? "", match[group + 2]]);
    for (const [sentence, owner] of quoted) {
      const scope = owner === undefined ? page.locator(".global-clues") : page.locator(`.person-card[data-person="${owner}"]`);
      await expect(scope.locator(".clue-text").filter({ hasText: sentence }).first(), `${href}: ${sentence}`).toBeVisible();
    }
  }
});
