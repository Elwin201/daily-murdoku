import type { Cell, Puzzle } from "../src/model/puzzle.js";
import { clickCell, initialPlayState, tickClue, togglePerson, type PlayState } from "../src/ui/play-state.js";
import { progressKey, puzzleFingerprint, serializeProgress } from "../src/ui/saved-progress.js";
import { expect, target, test, type Page } from "./fixtures.js";
import { golden, openTestPuzzle } from "./testpuzzels.js";

/*
 * Voortgang bewaren en opnieuw beginnen in een echte browser (spec §9.4: UI-SAVE, UI-RESTART,
 * UI-LOCK, UI-MESSAGE en UI-CLEAR; besluiten V61, V63, V64 en V73). Wat er bewaard wordt en
 * welke bewaarde gegevens ongeldig zijn, hebben unit-tests (src/ui/saved-progress.test.ts);
 * deze tests bewijzen dat de pagina aan de opslag van de browser is gekoppeld (src/ui/play.ts)
 * en wat de speler na herladen ziet.
 *
 * Elke test heeft een eigen browsercontext en dus een lege opslag. De tests draaien in de twee
 * viewports van UI-MOBILE, in CI tegen een lokaal geserveerde preview-build (besluit V82).
 */
const FEEST = "feest-6x6";
const LANDHUIS = "landhuis-6x6";
const ATELIER = "atelier-6x6";
const CHECK = "Controleer oplossing";
const CLEAR_BOARD = "Wis het bord";
const SHOW_SOLUTION = "Toon oplossing (alleen preview)";
const RESTART = "Begin opnieuw (alleen preview)";
const STOOL_CLUE = "Zat op een kruk.";
const FEEST_SOLVED = "Opgelost. Joost stond als enige met Eva in de Balzaal: Joost is de moordenaar.";

/** De oplossing van feest-6x6 (src/fixtures/golden/feest-6x6.solution.json). */
const FEEST_SOLUTION = { Koen: [0, 3], Femke: [1, 1], Tess: [2, 5], Eva: [3, 0], Ruben: [4, 4], Joost: [5, 2] } satisfies Record<string, Cell>;

/** UI-COORD: hoe cel `[r, c]` voor de speler heet. */
function coordinate([row, col]: Cell): string {
  return `Rij ${row + 1}, kolom ${col + 1}`;
}

/** De knop van een cel op het bord, gevonden op het begin van haar toegankelijke naam (UI-BOARD, UI-COORD). */
function cell(page: Page, at: Cell) {
  return page.getByRole("button", { name: new RegExp(`^${coordinate(at)},`) });
}

function button(page: Page, name: string) {
  return page.getByRole("button", { name, exact: true });
}

/** De knop van een persoon in het dossier (UI-SELECT). */
const person = button;

/** UI-TICK: het afvinkvakje van een clue-zin. */
function tick(page: Page, sentence: string) {
  return page.getByRole("checkbox", { name: sentence, exact: true });
}

/** UI-MESSAGE: de statusregio met de melding die de speler ziet. */
function status(page: Page) {
  return page.getByRole("status");
}

/** Kiest een persoon en zet hem op een cel (UI-SELECT, UI-PLACE). */
async function place(page: Page, name: string, at: Cell): Promise<void> {
  await person(page, name).click();
  await cell(page, at).click();
  await expectAt(page, name, at);
}

/** De persoon staat op de cel: de naam van de cel noemt hem, zo nodig gevolgd door "rij of kolom bezet" (UI-DIM). */
async function expectAt(page: Page, name: string, at: Cell): Promise<void> {
  await expect(cell(page, at)).toHaveAccessibleName(new RegExp(`, ${name}(,|$)`));
}

/** Het bord is leeg: niemand staat erop (UI-DOSSIER: elke kaart zegt "Nog niet geplaatst") en niets is doorgestreept. */
async function expectEmptyBoard(page: Page, puzzle: Puzzle): Promise<void> {
  await expect(page.getByText("Nog niet geplaatst")).toHaveCount(puzzle.persons.length);
  await expect(page.locator(".board .chip")).toHaveCount(0);
  await expect(page.getByRole("button", { name: /doorgestreept$/ })).toHaveCount(0);
}

/** Wat er voor de puzzel met deze titel in de opslag van de browser staat, of `null`. */
async function stored(page: Page, title: string): Promise<string | null> {
  return page.evaluate((key) => window.localStorage.getItem(key), progressKey(title));
}

/** Opent de testpuzzel met `text` als bewaarde gegevens onder de sleutel van die puzzel: de pagina leest ze bij het laden. */
async function openWithStored(page: Page, name: string, text: string): Promise<Puzzle> {
  const puzzle = await openTestPuzzle(page, name);
  await page.evaluate(([key, value]) => window.localStorage.setItem(key, value), [progressKey(name), text] as const);
  await page.reload();
  return puzzle;
}

/** Verzamelt paginafouten en consolefouten; op een preview-deploy tellen die van de Vercel Toolbar niet mee (besluit V71). */
function collectErrors(page: Page): string[] {
  const problems: string[] = [];
  page.on("pageerror", (error) => problems.push(`pageerror: ${error.message}`));
  page.on("console", (message) => {
    if (message.type() === "error" && !target.isToolbarRequest(message.location().url)) problems.push(`console.error: ${message.text()}`);
  });
  return problems;
}

/** Kiest een persoon en zet hem op een cel, in de speltoestand (zonder browser). */
function placed(puzzle: Puzzle, state: PlayState, name: string, at: Cell): PlayState {
  return clickCell(puzzle, togglePerson(puzzle, state, name), at);
}

/** Bewaarde gegevens voor feest-6x6, in Node gemaakt: Femke op [1, 1], [0, 0] doorgestreept en "Zat op een kruk." afgevinkt. */
function feestProgress(change: Record<string, unknown> = {}): string {
  const puzzle = golden(FEEST);
  const state = tickClue(puzzle, clickCell(puzzle, placed(puzzle, initialPlayState(), "Femke", [1, 1]), [0, 0]), "Femke", 0, true);
  return JSON.stringify({ ...(JSON.parse(serializeProgress(puzzle, state)) as Record<string, unknown>), ...change });
}

// --- UI-SAVE: bewaren en herladen ----------------------------------------------------------------

test('UI-SAVE: na herladen staat alles nog, behalve de keuze: Femke op [1, 1], [0, 0] doorgestreept en "Zat op een kruk." afgevinkt; Koen is niet meer gekozen', async ({ page }) => {
  await openTestPuzzle(page, FEEST);
  await place(page, "Femke", [1, 1]);
  await cell(page, [0, 0]).click();
  await tick(page, STOOL_CLUE).check();
  await person(page, "Koen").click();
  await expect(person(page, "Koen")).toHaveAttribute("aria-pressed", "true");

  await page.reload();

  await expectAt(page, "Femke", [1, 1]);
  await expect(page.getByText(coordinate([1, 1]), { exact: true })).toBeVisible();
  await expect(cell(page, [0, 0])).toHaveAccessibleName(/doorgestreept$/);
  await expect(tick(page, STOOL_CLUE)).toBeChecked();
  await expect(page.getByRole("checkbox", { checked: true })).toHaveCount(1);
  await expect(page.locator('[aria-pressed="true"]')).toHaveCount(0);
  await expect(page.getByText("Nog niet geplaatst")).toHaveCount(5);
});

test("UI-SAVE: twee personen in dezelfde rij is geldige voortgang: Sophie op [1, 2] en Julia op [1, 4] in landhuis-6x6 staan er na herladen nog (UI-DIM)", async ({ page }) => {
  await openTestPuzzle(page, LANDHUIS);
  await place(page, "Sophie", [1, 2]);
  await place(page, "Julia", [1, 4]);

  await page.reload();

  await expectAt(page, "Sophie", [1, 2]);
  await expectAt(page, "Julia", [1, 4]);
});

test('UI-SAVE: een melding wordt niet bewaard: na "Plaats eerst alle zes personen." en herladen is de statusregio leeg en staat Femke er nog', async ({ page }) => {
  await openTestPuzzle(page, FEEST);
  await place(page, "Femke", [1, 1]);
  await button(page, CHECK).click();
  await expect(status(page)).toHaveText("Plaats eerst alle zes personen.");

  await page.reload();

  await expectAt(page, "Femke", [1, 1]);
  await expect(status(page)).toHaveText("");
});

test('UI-LOCK: een opgeloste puzzel blijft na herladen vergrendeld: alle personen staan er nog, "Wis het bord" en een klik op een cel doen niets, en "Opgelost. …" staat in de statusregio, ook na 11 seconden (UI-SAVE, UI-MESSAGE, besluiten V64 en V73)', async ({ page }) => {
  await page.clock.install({ time: new Date("2026-12-19T12:00:00Z") });
  await openTestPuzzle(page, FEEST);
  for (const [name, at] of Object.entries(FEEST_SOLUTION)) await place(page, name, at);
  await button(page, CHECK).click();
  await expect(status(page)).toHaveText(FEEST_SOLVED);

  await page.reload();
  await page.clock.pauseAt(new Date("2026-12-19T13:00:00Z"));

  await expect(status(page)).toHaveText(FEEST_SOLVED);
  for (const [name, at] of Object.entries(FEEST_SOLUTION)) await expectAt(page, name, at);

  await button(page, CLEAR_BOARD).click();
  await cell(page, [1, 1]).click();
  await cell(page, [0, 0]).click();
  await person(page, "Koen").click();
  await page.clock.runFor(11_000);

  await expect(status(page)).toHaveText(FEEST_SOLVED);
  for (const [name, at] of Object.entries(FEEST_SOLUTION)) await expectAt(page, name, at);
  await expect(page.getByRole("button", { name: /doorgestreept$/ })).toHaveCount(0);
  await expect(page.locator('[aria-pressed="true"]')).toHaveCount(0);
});

test("UI-SAVE: puzzels delen hun voortgang niet: met voortgang op feest-6x6 is atelier-6x6 leeg, en daarna staat de voortgang van feest-6x6 er nog", async ({ page }) => {
  await openTestPuzzle(page, FEEST);
  await place(page, "Femke", [1, 1]);
  await cell(page, [0, 0]).click();
  await tick(page, STOOL_CLUE).check();

  const atelier = await openTestPuzzle(page, ATELIER);
  await expectEmptyBoard(page, atelier);
  await expect(page.getByRole("checkbox", { checked: true })).toHaveCount(0);

  await openTestPuzzle(page, FEEST);
  await expectAt(page, "Femke", [1, 1]);
  await expect(tick(page, STOOL_CLUE)).toBeChecked();
});

test('UI-SAVE: "Wis het bord" wist ook de bewaarde plaatsingen en doorstrepingen: na herladen staat niemand op het bord en is niets doorgestreept, en de clue is nog afgevinkt (UI-CLEAR)', async ({ page }) => {
  const puzzle = await openTestPuzzle(page, FEEST);
  await place(page, "Femke", [1, 1]);
  await cell(page, [0, 0]).click();
  await tick(page, STOOL_CLUE).check();

  await button(page, CLEAR_BOARD).click();
  await page.reload();

  await expectEmptyBoard(page, puzzle);
  await expect(tick(page, STOOL_CLUE)).toBeChecked();
});

// --- UI-SAVE: gegevens die niet bij de puzzel horen of ongeldig zijn -------------------------------

test("UI-SAVE: geldige bewaarde gegevens die al in de opslag staan, komen bij het openen op het bord: Femke op [1, 1], [0, 0] doorgestreept en de clue afgevinkt", async ({ page }) => {
  // De tegenhanger van de negatieve tests hieronder: dezelfde gegevens, zonder de fout.
  await openWithStored(page, FEEST, feestProgress());

  await expectAt(page, "Femke", [1, 1]);
  await expect(cell(page, [0, 0])).toHaveAccessibleName(/doorgestreept$/);
  await expect(tick(page, STOOL_CLUE)).toBeChecked();
});

for (const [what, text] of [
  ["de vingerafdruk van een andere puzzel (atelier-6x6)", feestProgress({ fingerprint: puzzleFingerprint(golden(ATELIER)) })],
  ["tekst die geen JSON is", "dit is geen JSON {"],
  ["JSON van de verkeerde vorm", '{"placements":"Femke"}'],
  ['een onbekende persoon "Zoë"', feestProgress({ placements: { Zoë: [1, 1] } })],
  ["Femke op [6, 0], buiten het bord", feestProgress({ placements: { Femke: [6, 0] } })],
  ["Femke op [2, 4], de plant", feestProgress({ placements: { Femke: [2, 4] } })],
  ["Femke en Koen allebei op [1, 1]", feestProgress({ placements: { Femke: [1, 1], Koen: [1, 1] } })],
  ["een doorstreping op [2, 4], de plant", feestProgress({ crossed: [[2, 4]] })],
  ["een doorstreping op [0, 6], buiten het bord", feestProgress({ crossed: [[0, 6]] })],
  ["een vinkje bij een clue die niet bestaat", feestProgress({ ticked: [["Femke", 1]] })],
  ['"opgelost" terwijl alleen Femke op het bord staat', feestProgress({ solved: true })],
] as const) {
  test(`UI-SAVE: bewaarde gegevens met ${what} worden genegeerd: de pagina laadt zonder fout en het bord begint leeg (besluit V63)`, async ({ page }) => {
    const problems = collectErrors(page);

    const puzzle = await openWithStored(page, FEEST, text);

    await expectEmptyBoard(page, puzzle);
    await expect(page.getByRole("checkbox", { checked: true })).toHaveCount(0);
    await expect(status(page)).toHaveText("");
    // De puzzel is daarna gewoon speelbaar.
    await place(page, "Koen", [0, 3]);
    expect(problems).toEqual([]);
  });
}

for (const [what, breakStorage] of [
  [
    "het opvragen van localStorage een fout gooit",
    () => {
      Object.defineProperty(window, "localStorage", {
        get() {
          throw new DOMException("de opslag mag niet", "SecurityError");
        },
      });
    },
  ],
  [
    "getItem, setItem en removeItem een fout gooien",
    () => {
      const fail = (): never => {
        throw new DOMException("de opslag is vol", "QuotaExceededError");
      };
      Storage.prototype.getItem = fail;
      Storage.prototype.setItem = fail;
      Storage.prototype.removeItem = fail;
    },
  ],
] as const) {
  test(`UI-SAVE: zonder werkende opslag is de puzzel gewoon speelbaar: als ${what}, werken plaatsen, doorstrepen, afvinken, controleren en opnieuw beginnen zonder foutmelding`, async ({ page }) => {
    const problems = collectErrors(page);
    await page.addInitScript(breakStorage);
    const puzzle = await openTestPuzzle(page, FEEST);

    await place(page, "Femke", [1, 1]);
    await cell(page, [0, 0]).click();
    await expect(cell(page, [0, 0])).toHaveAccessibleName(/doorgestreept$/);
    await tick(page, STOOL_CLUE).check();
    await expect(tick(page, STOOL_CLUE)).toBeChecked();
    await button(page, CHECK).click();
    await expect(status(page)).toHaveText("Plaats eerst alle zes personen.");
    await button(page, SHOW_SOLUTION).click();
    await button(page, CHECK).click();
    await expect(status(page)).toHaveText(FEEST_SOLVED);
    await button(page, RESTART).click();
    await expectEmptyBoard(page, puzzle);
    await expect(status(page)).toHaveText("");

    expect(problems).toEqual([]);
  });
}

test("UI-SAVE: er gaat niets naar een server: plaatsen, doorstrepen, afvinken, controleren, wissen en opnieuw beginnen doen na het laden geen enkel netwerkverzoek (besluit V71)", async ({ page }) => {
  await page.goto(`/testpuzzels/${FEEST}.html`, { waitUntil: "networkidle" });
  const requests: string[] = [];
  // Op een preview-deploy zijn alleen de verzoeken van de Vercel Toolbar toegestaan (UI-FONTS).
  page.on("request", (request) => {
    if (!target.isToolbarRequest(request.url())) requests.push(request.url());
  });

  await place(page, "Femke", [1, 1]);
  await cell(page, [0, 0]).click();
  await tick(page, STOOL_CLUE).check();
  await button(page, CHECK).click();
  await expect(status(page)).toHaveText("Plaats eerst alle zes personen.");
  await button(page, CLEAR_BOARD).click();
  await button(page, SHOW_SOLUTION).click();
  await button(page, CHECK).click();
  await expect(status(page)).toHaveText(FEEST_SOLVED);
  await button(page, RESTART).click();
  await expect(status(page)).toHaveText("");
  // De voortgang is wel bewaard, in de browser zelf: daar was geen server voor nodig.
  await place(page, "Koen", [0, 3]);
  expect(await stored(page, FEEST)).not.toBeNull();

  expect(requests).toEqual([]);
});

test("G-4: wat de pagina bewaart is de plaatsing van de speler zelf, onder de sleutel van de puzzel; een oplossing staat er alleen in als de speler haar op het bord zette", async ({ page }) => {
  await openTestPuzzle(page, FEEST);
  // Vóór de eerste stap is er niets bewaard.
  expect(await stored(page, FEEST)).toBeNull();

  await place(page, "Femke", [0, 0]);

  const data = JSON.parse((await stored(page, FEEST)) ?? "null") as Record<string, unknown>;
  expect(Object.keys(data).sort()).toEqual(["crossed", "fingerprint", "notes", "placements", "solved", "ticked", "version"]);
  expect(data.placements).toEqual({ Femke: [0, 0] });
  expect(data.fingerprint).toBe(puzzleFingerprint(golden(FEEST)));
  expect(await page.evaluate(() => window.localStorage.length)).toBe(1);
});

// --- UI-RESTART ------------------------------------------------------------------------------------

test('UI-RESTART: "Begin opnieuw (alleen preview)" op een opgeloste, vergrendelde testpuzzel: het bord is leeg, de vinkjes zijn weg, de statusregio is leeg, het bord is niet meer vergrendeld en er is niets meer bewaard (UI-LOCK, UI-MESSAGE, UI-SAVE, besluiten V61 en V73)', async ({ page }) => {
  const puzzle = await openTestPuzzle(page, FEEST);
  await cell(page, [0, 0]).click();
  await tick(page, STOOL_CLUE).check();
  await button(page, SHOW_SOLUTION).click();
  await button(page, CHECK).click();
  await expect(status(page)).toHaveText(FEEST_SOLVED);
  expect(await stored(page, FEEST)).not.toBeNull();

  await button(page, RESTART).click();

  await expect(status(page)).toHaveText("");
  await expectEmptyBoard(page, puzzle);
  await expect(page.getByRole("checkbox", { checked: true })).toHaveCount(0);
  expect(await stored(page, FEEST)).toBeNull();
  // Niet meer vergrendeld: plaatsen en doorstrepen werken weer.
  await place(page, "Femke", [1, 1]);
  await cell(page, [0, 0]).click();
  await expect(cell(page, [0, 0])).toHaveAccessibleName(/doorgestreept$/);
});

test('UI-RESTART: na "Begin opnieuw (alleen preview)" en herladen is de testpuzzel nog steeds leeg en niet vergrendeld', async ({ page }) => {
  const puzzle = await openTestPuzzle(page, FEEST);
  await tick(page, STOOL_CLUE).check();
  await button(page, SHOW_SOLUTION).click();
  await button(page, CHECK).click();
  await expect(status(page)).toHaveText(FEEST_SOLVED);
  await page.reload();
  await expect(status(page)).toHaveText(FEEST_SOLVED);

  await button(page, RESTART).click();
  await page.reload();

  await expect(status(page)).toHaveText("");
  await expectEmptyBoard(page, puzzle);
  await expect(page.getByRole("checkbox", { checked: true })).toHaveCount(0);
  await place(page, "Femke", [1, 1]);
});

test('UI-RESTART: "Begin opnieuw (alleen preview)" werkt zonder bevestiging, ook op een bord dat niet vergrendeld is, en heft de keuze op', async ({ page }) => {
  const puzzle = await openTestPuzzle(page, FEEST);
  const dialogs: string[] = [];
  page.on("dialog", (dialog) => {
    dialogs.push(dialog.message());
    void dialog.accept();
  });
  await place(page, "Femke", [1, 1]);
  await person(page, "Koen").click();
  await expect(person(page, "Koen")).toHaveAttribute("aria-pressed", "true");

  await button(page, RESTART).click();

  await expectEmptyBoard(page, puzzle);
  await expect(page.locator('[aria-pressed="true"]')).toHaveCount(0);
  expect(dialogs).toEqual([]);
});
