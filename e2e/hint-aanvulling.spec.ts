import { readFileSync } from "node:fs";
import { parseSolution } from "../src/model/solution.js";
import type { Cell } from "../src/model/puzzle.js";
import { expect, target, test, type Page } from "./fixtures.js";
import { GOLDEN_NAMES, golden, openTestPuzzle } from "./testpuzzels.js";

/*
 * UI-HINT (besluit V87), aanvulling op hint.spec.ts: de reeks op een bord dat de speler met klikken
 * opbouwt, een momentopname van alles wat een hint niet mag veranderen, herladen, het toetsenbord
 * en de hint bij elke testpuzzel van de startpagina. De verwachte teksten komen uit de story (issue
 * #164) en de spec.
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

/** Klikt `times` keer op "Geef een hint" en geeft de laatste melding terug. */
async function hint(page: Page, times = 1): Promise<string> {
  for (let click = 0; click < times; click++) await button(page, HINT).click();
  return (await status(page).textContent()) ?? "";
}

// --- De reeks, op een bord dat de speler zelf bouwt --------------------------------------------

const TESS = /Daarmee en met de vorige hints weet je waar Tess stond\.$/;

test("UI-HINT: op feest-6x6 gelden de vorige hints na negen klikken en Ruben op zijn cel, ook nadat een foute doorstreping en een foute plaatsing hersteld zijn, en niet meer nadat Ruben is opgepakt (reeks, UI-PLACE, UI-CROSS)", async ({ page }) => {
  await openTestPuzzle(page, FEEST);
  expect(await hint(page, 9)).toMatch(/Ruben stond op Rij 5, kolom 5\.$/);
  await placeAll(page, { Ruben: [4, 4] });
  expect(await hint(page)).toMatch(TESS);

  await cell(page, [1, 1]).click(); // Een doorstreping op de cel van Femke uit de oplossing.
  expect(await hint(page)).toBe("Hint: op een doorgestreept vak staat toch iemand.");
  await cell(page, [1, 1]).click();
  expect(await hint(page)).toMatch(TESS);

  await placeAll(page, { Koen: [0, 0] });
  await cell(page, [0, 0]).click();
  await button(page, "Koen").click(); // De keuze opheffen.
  expect(await hint(page)).toMatch(TESS);

  await cell(page, [4, 4]).click();
  expect(await hint(page)).not.toContain("vorige hints");
});

test("UI-HINT: de moordregel met een globale clue op feest-6x6, na elke hint te hebben opgevolgd tot Ruben en Tess op het bord staan (UI-GLOBAL, R-KILL-1)", async ({ page }) => {
  await openTestPuzzle(page, FEEST);
  const solution = solutionOf(FEEST);
  for (const person of ["Ruben", "Tess"]) {
    await expect(async () => expect(await hint(page)).toMatch(new RegExp(`weet je waar ${person} stond\\.$`))).toPass({ intervals: [0] });
    await placeAll(page, { [person]: solution[person] ?? [0, 0] });
  }
  expect(await hint(page)).toBe(
    'Hint: combineer de clue "Was alleen met de moordenaar." bij Eva met de clue "Er was geen lege kamer." onder Algemeen. Daarmee en met de vorige hints weet je waar Eva stond.',
  );
});

test("UI-HINT: op landhuis-6x6 met iedereen behalve Sophie op zijn cel noemt de hint alleen de rijen en kolommen (L-5)", async ({ page }) => {
  await openTestPuzzle(page, LANDHUIS);
  const { Sophie: _sophie, ...others } = solutionOf(LANDHUIS);
  await placeAll(page, others);
  expect(await hint(page)).toBe("Hint: in elke rij en elke kolom staat precies één persoon. Daarmee weet je waar Sophie stond.");
});

// --- Geen hint bij een puzzel die de denkstappen niet oplossen ----------------------------------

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
  // Ook het volgende niveau verandert niets.
  await button(page, HINT).click();
  await expect(status(page)).toHaveText(/staat op een verkeerd vak\.$/);
  expect(await snapshot(page)).toEqual(before);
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

/** De vorm van niveau 1 van een plaatshint of een staphint met een, twee of drie clues (UI-HINT). */
const FIRST_LEVEL =
  /^Hint: (?:kijk naar|combineer) de clue "[^"]+" (?:bij \S+|onder Algemeen)(?:(?:,| met| en) de clue "[^"]+" (?:bij [^\s,.]+|onder Algemeen))*\. Daarmee (?:weet je waar \S+ stond|kan \S+ nog op \d+ vakken staan)\.$/;

test("UI-HINT: bij elke testpuzzel in de lijst van de startpagina, makkelijk en gemiddeld, staat de knop, geeft een klik op een leeg bord een plaatshint of een staphint, en staat elke geciteerde zin in het dossier onder de genoemde persoon of onder Algemeen (UI-INDEX, UI-DOSSIER)", async ({ page }) => {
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
    if (href === "testpuzzels/atelier-6x6.html") {
      // De denkstappen lossen deze puzzel niet op (V-LOGIC).
      expect(text, href).toBe(NO_NEW_HINT);
      continue;
    }
    expect(text, href).toMatch(FIRST_LEVEL);
    const quoted = [...text.matchAll(/de clue "([^"]+)" (?:bij ([^\s,.]+)|onder Algemeen)/g)].map((match) => [match[1] ?? "", match[2]] as const);
    expect(quoted.length, href).toBeGreaterThan(0);
    for (const [sentence, owner] of quoted) {
      const scope = owner === undefined ? page.locator(".global-clues") : page.locator(`.person-card[data-person="${owner}"]`);
      await expect(scope.locator(".clue-text").filter({ hasText: sentence }).first(), `${href}: ${sentence}`).toBeVisible();
    }
  }
});
