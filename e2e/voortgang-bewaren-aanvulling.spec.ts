import { TEST_SEEDS } from "../src/generated-test-puzzles.js";
import type { Cell, Puzzle } from "../src/model/puzzle.js";
import { generate, type Published } from "../src/publish/generate.js";
import { clickCell, initialPlayState, tickClue, togglePerson, type PlayState } from "../src/ui/play-state.js";
import { progressKey, serializeProgress } from "../src/ui/saved-progress.js";
import { expect, target, test, type Page } from "./fixtures.js";
import { GOLDEN_NAMES, golden, openTestPuzzle, testSeedUrl } from "./testpuzzels.js";

/*
 * Aanvulling op voortgang-bewaren.spec.ts: wat de speler na herladen ziet, in een echte browser
 * (spec §9.4: UI-SAVE, UI-RESTART, UI-LOCK, UI-MESSAGE, UI-CLEAR en UI-TICK; besluiten V61, V63,
 * V64, V73 en V74). De tests draaien in de twee viewports van UI-MOBILE, in CI tegen een
 * lokaal geserveerde preview-build (besluit V82). Elke test heeft een eigen browsercontext en dus een
 * lege opslag.
 */
const FEEST = "feest-6x6";
const LANDHUIS = "landhuis-6x6";
const ATELIER = "atelier-6x6";
const CHECK = "Controleer oplossing";
const CLEAR_BOARD = "Wis het bord";
const SHOW_SOLUTION = "Toon oplossing (alleen preview)";
const RESTART = "Begin opnieuw (alleen preview)";
const STOOL_CLUE = "Zat op een kruk.";
const GLOBAL_CLUE = "Er was geen lege kamer.";
const NOT_ALL = "Plaats eerst alle zes personen.";
const WRONG = "Dat klopt nog niet. Loop de clues nog eens na.";
const BLOCKED = "Op dit object kan niemand staan.";
const FEEST_SOLVED = "Opgelost. Joost stond als enige met Eva in de Balzaal: Joost is de moordenaar.";

/** De oplossing van feest-6x6 (src/fixtures/golden/feest-6x6.solution.json). */
const FEEST_SOLUTION = { Koen: [0, 3], Femke: [1, 1], Tess: [2, 5], Eva: [3, 0], Ruben: [4, 4], Joost: [5, 2] } satisfies Record<string, Cell>;

function coordinate([row, col]: Cell): string {
  return `Rij ${row + 1}, kolom ${col + 1}`;
}

function cell(page: Page, at: Cell) {
  return page.getByRole("button", { name: new RegExp(`^${coordinate(at)},`) });
}

function button(page: Page, name: string) {
  return page.getByRole("button", { name, exact: true });
}

const person = button;

function tick(page: Page, sentence: string) {
  return page.getByRole("checkbox", { name: sentence, exact: true });
}

function status(page: Page) {
  return page.getByRole("status");
}

async function expectAt(page: Page, name: string, at: Cell): Promise<void> {
  await expect(cell(page, at)).toHaveAccessibleName(new RegExp(`, ${name}(,|$)`));
}

async function place(page: Page, name: string, at: Cell): Promise<void> {
  await person(page, name).click();
  await cell(page, at).click();
  await expectAt(page, name, at);
}

async function placeAll(page: Page, placements: Record<string, Cell>): Promise<void> {
  for (const [name, at] of Object.entries(placements)) await place(page, name, at);
}

async function expectEmptyBoard(page: Page, puzzle: Puzzle): Promise<void> {
  await expect(page.getByText("Nog niet geplaatst")).toHaveCount(puzzle.persons.length);
  await expect(page.locator(".board .chip")).toHaveCount(0);
  await expect(page.getByRole("button", { name: /doorgestreept$/ })).toHaveCount(0);
  await expect(page.getByRole("checkbox", { checked: true })).toHaveCount(0);
  await expect(page.locator('[aria-pressed="true"]')).toHaveCount(0);
}

async function stored(page: Page, title: string): Promise<string | null> {
  return page.evaluate((key) => window.localStorage.getItem(key), progressKey(title));
}

async function setStored(page: Page, title: string, text: string): Promise<void> {
  await page.evaluate(([key, value]) => window.localStorage.setItem(key, value), [progressKey(title), text] as const);
}

function collectErrors(page: Page): string[] {
  const problems: string[] = [];
  page.on("pageerror", (error) => problems.push(`pageerror: ${error.message}`));
  page.on("console", (message) => {
    if (message.type() === "error" && !target.isToolbarRequest(message.location().url)) problems.push(`console.error: ${message.text()}`);
  });
  return problems;
}

/** Bewaarde gegevens voor feest-6x6, in Node gemaakt, met Femke op [1, 1] en de velden van `change` eroverheen. */
function feestProgress(change: Record<string, unknown> = {}): string {
  const puzzle = golden(FEEST);
  const state: PlayState = tickClue(puzzle, clickCell(puzzle, clickCell(puzzle, togglePerson(puzzle, initialPlayState(), "Femke"), [1, 1]), [0, 0]), "Femke", 0, true);
  return JSON.stringify({ ...(JSON.parse(serializeProgress(puzzle, state)) as Record<string, unknown>), ...change });
}

/** De cel van een persoon in de oplossing van een gegenereerde testpuzzel. */
function solutionCell(published: Published, name: string | undefined): Cell {
  const at = name === undefined ? undefined : published.solution.placements[name];
  if (at === undefined) throw new Error(`${name} staat niet in de oplossing`);
  return [at[0], at[1]];
}

/** feest-6x6 volledig en goed geplaatst, "Controleer oplossing" geklikt, en herladen: het bord is vergrendeld. */
async function openSolvedFeest(page: Page): Promise<Puzzle> {
  const puzzle = await openTestPuzzle(page, FEEST);
  await placeAll(page, FEEST_SOLUTION);
  await button(page, CHECK).click();
  await expect(status(page)).toHaveText(FEEST_SOLVED);
  await page.reload();
  await expect(status(page)).toHaveText(FEEST_SOLVED);
  return puzzle;
}

// --- UI-SAVE: wat er bewaard wordt -----------------------------------------------------------------

test("UI-SAVE: oppakken wordt bewaard: Femke van [1, 1] opgepakt en herladen, dan staat ze niet meer op het bord en is niemand gekozen", async ({ page }) => {
  const puzzle = await openTestPuzzle(page, FEEST);
  await place(page, "Femke", [1, 1]);
  await cell(page, [1, 1]).click();
  await expect(person(page, "Femke")).toHaveAttribute("aria-pressed", "true");

  await page.reload();

  await expectEmptyBoard(page, puzzle);
});

test("UI-SAVE: (UI-PLACE) verdringen wordt bewaard (Koen op [1, 1] haalt Femke van het bord) en een doorstreping die een plaatsing wegnam komt na herladen niet terug", async ({ page }) => {
  await openTestPuzzle(page, FEEST);
  await place(page, "Femke", [1, 1]);
  await cell(page, [2, 0]).click();
  await place(page, "Koen", [1, 1]);
  await place(page, "Tess", [2, 0]);
  await expect(cell(page, [2, 0])).not.toHaveAccessibleName(/doorgestreept$/);

  await page.reload();

  await expectAt(page, "Koen", [1, 1]);
  await expectAt(page, "Tess", [2, 0]);
  await expect(cell(page, [2, 0])).not.toHaveAccessibleName(/doorgestreept$/);
  await expect(page.locator(".board .chip")).toHaveCount(2);
  await expect(person(page, "Femke").locator("xpath=ancestor::li").getByText("Nog niet geplaatst")).toBeVisible();
});

test("UI-SAVE: (UI-DIM, UI-CROSS) in landhuis-6x6 staan Sophie op [1, 2] en een doorstreping op de gedimde bankcel [1, 1] na herladen er nog", async ({ page }) => {
  await openTestPuzzle(page, LANDHUIS);
  await place(page, "Sophie", [1, 2]);
  await cell(page, [1, 1]).click();
  await expect(cell(page, [1, 1])).toHaveAccessibleName(/doorgestreept$/);

  await page.reload();

  await expectAt(page, "Sophie", [1, 2]);
  await expect(cell(page, [1, 1])).toHaveAccessibleName(/rij of kolom bezet/);
  await expect(cell(page, [1, 1])).toHaveAccessibleName(/doorgestreept$/);
});

test("UI-SAVE: (UI-TICK) een clue van een persoon en een globale clue zijn afgevinkt: na herladen zijn precies die twee afgevinkt", async ({ page }) => {
  await openTestPuzzle(page, FEEST);
  await tick(page, STOOL_CLUE).check();
  await tick(page, GLOBAL_CLUE).check();

  await page.reload();

  await expect(tick(page, STOOL_CLUE)).toBeChecked();
  await expect(tick(page, GLOBAL_CLUE)).toBeChecked();
  await expect(page.getByRole("checkbox", { checked: true })).toHaveCount(2);

  await tick(page, STOOL_CLUE).uncheck();
  await page.reload();
  await expect(tick(page, STOOL_CLUE)).not.toBeChecked();
  await expect(tick(page, GLOBAL_CLUE)).toBeChecked();
});

test("UI-SAVE: voortgang van een testpuzzel blijft onbeperkt bewaard: ook 400 dagen later staat alles er nog", async ({ page }) => {
  await page.clock.install({ time: new Date("2026-12-19T12:00:00Z") });
  await openTestPuzzle(page, FEEST);
  await place(page, "Femke", [1, 1]);
  await tick(page, STOOL_CLUE).check();

  await page.clock.setSystemTime(new Date("2028-01-24T12:00:00Z"));
  await page.reload();

  await expectAt(page, "Femke", [1, 1]);
  await expect(tick(page, STOOL_CLUE)).toBeChecked();
});

test("UI-SAVE: een gegenereerde testpuzzel (preview:1) bewaart zijn voortgang ook; de puzzel is na herladen gelijk (G-1), dus de bewaarde gegevens passen", async ({ page }) => {
  const published: Published = generate("preview:1", "makkelijk");
  await page.goto(testSeedUrl("preview:1"));
  await button(page, SHOW_SOLUTION).click();
  const firstCell = solutionCell(published, published.puzzle.persons[0]?.name);
  await cell(page, firstCell).click();

  await page.reload();

  await expect(page.locator(".board .chip")).toHaveCount(published.puzzle.size - 1);
  for (const { name } of published.puzzle.persons.slice(1)) {
    await expectAt(page, name, solutionCell(published, name));
  }
});

// --- UI-SAVE: ongeldige gegevens ----------------------------------------------------------------------

for (const [what, text] of [
  ["tekst die geen JSON is", "dit is geen JSON {"],
  ["een onbekende persoon", feestProgress({ placements: { Zoë: [1, 1] } })],
  ["twee personen op één cel", feestProgress({ placements: { Femke: [1, 1], Koen: [1, 1] } })],
  ['"opgelost" met een onvolledig bord', feestProgress({ solved: true })],
  ['"opgelost" met een volledige, foute plaatsing', feestProgress({ solved: true, placements: { ...FEEST_SOLUTION, Tess: [2, 0] } })],
] as const) {
  test(`UI-SAVE: na bewaarde gegevens met ${what} overschrijft de eerste stap van de speler de rommel: Femke gezet, herladen, dan staat ze er`, async ({ page }) => {
    await openTestPuzzle(page, FEEST);
    await setStored(page, FEEST, text);
    await page.reload();
    await expect(status(page)).toHaveText("");
    await expect(page.locator(".board .chip")).toHaveCount(0);

    await place(page, "Femke", [1, 1]);
    await page.reload();

    await expectAt(page, "Femke", [1, 1]);
    await expect(page.locator(".board .chip")).toHaveCount(1);
    await expect(status(page)).toHaveText("");
  });
}

test("UI-SAVE: (V63) bewaarde gegevens met één ongeldig element naast geldige: ook de geldige plaatsing, doorstreping en het vinkje zijn weg", async ({ page }) => {
  const puzzle = await openTestPuzzle(page, FEEST);
  await setStored(page, FEEST, feestProgress({ ticked: [["Femke", 0], ["Femke", 7]] }));
  await page.reload();

  await expectEmptyBoard(page, puzzle);
});

// --- UI-SAVE: opslag die niet werkt ---------------------------------------------------------------------

test("UI-SAVE: als localStorage null is, is de puzzel gewoon speelbaar en gaat er niets fout", async ({ page }) => {
  const problems = collectErrors(page);
  await page.addInitScript(() => {
    Object.defineProperty(window, "localStorage", { value: null, configurable: true });
  });
  const puzzle = await openTestPuzzle(page, FEEST);
  await expectEmptyBoard(page, puzzle);

  await placeAll(page, FEEST_SOLUTION);
  await button(page, CHECK).click();

  await expect(status(page)).toHaveText(FEEST_SOLVED);
  expect(problems).toEqual([]);
});

test("UI-SAVE: als de opslag vol is (setItem gooit, getItem werkt) komt eerder bewaarde voortgang terug en werkt de puzzel zonder foutmelding verder", async ({ page }) => {
  const problems = collectErrors(page);
  await openTestPuzzle(page, FEEST);
  await setStored(page, FEEST, feestProgress());
  await page.addInitScript(() => {
    Storage.prototype.setItem = () => {
      throw new DOMException("de opslag is vol", "QuotaExceededError");
    };
  });
  await page.reload();

  await expectAt(page, "Femke", [1, 1]);
  await place(page, "Koen", [0, 3]);
  await cell(page, [5, 5]).click();
  await expect(cell(page, [5, 5])).toHaveAccessibleName(/doorgestreept$/);
  await tick(page, GLOBAL_CLUE).check();
  await expect(tick(page, GLOBAL_CLUE)).toBeChecked();
  expect(problems).toEqual([]);
});

test("UI-SAVE: als alleen lezen uit de opslag mislukt (getItem gooit) begint het bord leeg en is de puzzel speelbaar", async ({ page }) => {
  const problems = collectErrors(page);
  const puzzle = await openTestPuzzle(page, FEEST);
  await setStored(page, FEEST, feestProgress());
  await page.addInitScript(() => {
    Storage.prototype.getItem = () => {
      throw new DOMException("geen toegang", "SecurityError");
    };
  });
  await page.reload();

  await expectEmptyBoard(page, puzzle);
  await expect(status(page)).toHaveText("");
  await place(page, "Koen", [0, 3]);
  expect(problems).toEqual([]);
});

test('UI-SAVE: (UI-CLEAR) als de opslag niet werkt (setItem en removeItem gooien) is "Wis het bord" op het scherm toch af en blijven de vinkjes staan', async ({ page }) => {
  const problems = collectErrors(page);
  await page.addInitScript(() => {
    Storage.prototype.setItem = () => {
      throw new DOMException("de opslag is vol", "QuotaExceededError");
    };
    Storage.prototype.removeItem = () => {
      throw new DOMException("de opslag is vol", "QuotaExceededError");
    };
  });
  await openTestPuzzle(page, FEEST);
  await place(page, "Femke", [1, 1]);
  await cell(page, [0, 0]).click();
  await tick(page, STOOL_CLUE).check();

  await button(page, CLEAR_BOARD).click();

  await expect(page.locator(".board .chip")).toHaveCount(0);
  await expect(cell(page, [0, 0])).not.toHaveAccessibleName(/doorgestreept$/);
  await expect(tick(page, STOOL_CLUE)).toBeChecked();
  expect(problems).toEqual([]);
});

// --- UI-SAVE: apart per puzzel -----------------------------------------------------------------------------

test("UI-SAVE: wat de speler op de ene puzzel doet raakt de andere niet: opgelost op feest-6x6 laat atelier-6x6 niet vergrendeld, en wijzigen van atelier-6x6 laat feest-6x6 zoals het was", async ({ page }) => {
  await openSolvedFeest(page);
  const atelier = await openTestPuzzle(page, ATELIER);
  await expectEmptyBoard(page, atelier);
  await expect(status(page)).toHaveText("");
  await person(page, atelier.persons[0]?.name ?? "").click();
  await cell(page, [0, 0]).click();

  await openTestPuzzle(page, FEEST);

  await expect(status(page)).toHaveText(FEEST_SOLVED);
  for (const [name, at] of Object.entries(FEEST_SOLUTION)) await expectAt(page, name, at);
});

test("UI-SAVE: ongeldige gegevens bij de ene puzzel laten de voortgang van de andere staan", async ({ page }) => {
  await openTestPuzzle(page, ATELIER);
  await place(page, "Anna", [1, 1]);
  await openTestPuzzle(page, FEEST);
  await setStored(page, FEEST, "{kapot");
  await page.reload();
  await place(page, "Koen", [0, 3]);

  await openTestPuzzle(page, ATELIER);

  await expectAt(page, "Anna", [1, 1]);
});

test('UI-CLEAR: (UI-RESTART, UI-SAVE) "Wis het bord" en "Begin opnieuw" op de ene puzzel laten de voortgang en de vergrendeling van de andere staan, ook na herladen', async ({ page }) => {
  await openSolvedFeest(page);
  await openTestPuzzle(page, ATELIER);
  await place(page, "Anna", [1, 1]);
  await button(page, CLEAR_BOARD).click();
  await button(page, RESTART).click();

  await openTestPuzzle(page, FEEST);

  await expect(status(page)).toHaveText(FEEST_SOLVED);
  for (const [name, at] of Object.entries(FEEST_SOLUTION)) await expectAt(page, name, at);
});

test('UI-SAVE: "preview:1" en "preview:10" en een golden fixture delen hun voortgang niet', async ({ page }) => {
  await page.goto(testSeedUrl("preview:1"));
  await button(page, SHOW_SOLUTION).click();
  await expect(page.locator(".board .chip")).toHaveCount(6);

  await page.goto(testSeedUrl("preview:10"));
  await expect(page.locator(".board .chip")).toHaveCount(0);
  await expect(status(page)).toHaveText("");
  await page.goto(testSeedUrl("preview:2"));
  await expect(page.locator(".board .chip")).toHaveCount(0);
  const puzzle = await openTestPuzzle(page, FEEST);
  await expectEmptyBoard(page, puzzle);

  await page.goto(testSeedUrl("preview:1"));
  await expect(page.locator(".board .chip")).toHaveCount(6);
});

test("UI-SAVE: de voortgang is dezelfde als je de puzzel opent met een afsluitende vraagteken, hekje of via de startpagina", async ({ page }) => {
  await openTestPuzzle(page, FEEST);
  await place(page, "Femke", [1, 1]);

  await page.goto(`/testpuzzels/${FEEST}.html?x=1`);
  await expectAt(page, "Femke", [1, 1]);
  await page.goto(`/testpuzzels/${FEEST}.html#bord`);
  await expectAt(page, "Femke", [1, 1]);
  await page.goto("/");
  await page.getByRole("link", { name: FEEST, exact: true }).click();
  await expectAt(page, "Femke", [1, 1]);
});

// --- UI-MESSAGE: de melding wordt niet bewaard --------------------------------------------------------------

for (const [what, prepare, message] of [
  [
    "een onvolledig bord",
    async (page: Page) => {
      await place(page, "Femke", [1, 1]);
      await button(page, CHECK).click();
    },
    NOT_ALL,
  ],
  [
    "een volledig maar fout bord",
    async (page: Page) => {
      await placeAll(page, { ...FEEST_SOLUTION, Tess: FEEST_SOLUTION.Ruben, Ruben: FEEST_SOLUTION.Tess });
      await button(page, CHECK).click();
    },
    WRONG,
  ],
  [
    "een klik op een blokkerende cel",
    async (page: Page) => {
      await cell(page, [2, 4]).click();
    },
    BLOCKED,
  ],
] as const) {
  test(`UI-MESSAGE: (UI-SAVE) de melding na ${what} staat in de statusregio en is na herladen weg; de regio zelf blijft bestaan, ook na 11 seconden`, async ({ page }) => {
    await page.clock.install({ time: new Date("2026-12-19T12:00:00Z") });
    await openTestPuzzle(page, FEEST);
    await prepare(page);
    await expect(status(page)).toHaveText(message);

    await page.reload();
    await page.clock.pauseAt(new Date("2026-12-19T13:00:00Z"));

    await expect(status(page)).toHaveCount(1);
    await expect(status(page)).toHaveText("");
    await page.clock.runFor(11_000);
    await expect(status(page)).toHaveText("");
  });
}

test("UI-SAVE: (UI-CHECK) een volledig fout bord blijft na herladen staan, is niet vergrendeld en is te verplaatsen; een volledig goed bord zonder controle ook", async ({ page }) => {
  await openTestPuzzle(page, FEEST);
  await placeAll(page, { ...FEEST_SOLUTION, Tess: FEEST_SOLUTION.Ruben, Ruben: FEEST_SOLUTION.Tess });
  await button(page, CHECK).click();
  await expect(status(page)).toHaveText(WRONG);

  await page.reload();

  await expect(status(page)).toHaveText("");
  await expectAt(page, "Tess", FEEST_SOLUTION.Ruben);
  await place(page, "Tess", FEEST_SOLUTION.Tess);
  await place(page, "Ruben", FEEST_SOLUTION.Ruben);
  // Goed, maar nog niet gecontroleerd: na herladen niet vergrendeld en zonder melding.
  await page.reload();
  await expect(status(page)).toHaveText("");
  await cell(page, [0, 0]).click();
  await expect(cell(page, [0, 0])).toHaveAccessibleName(/doorgestreept$/);
  await button(page, CHECK).click();
  await expect(status(page)).toHaveText(FEEST_SOLVED);
});

// --- UI-LOCK na herladen ----------------------------------------------------------------------------------------

test('UI-LOCK: (V64) bewaarde gegevens met "opgelost" en de goede plaatsing, die al in de opslag staan, geven bij het openen het vergrendelde bord met "Opgelost. …", zonder dat er gecontroleerd is', async ({ page }) => {
  await openTestPuzzle(page, FEEST);
  await setStored(page, FEEST, feestProgress({ placements: FEEST_SOLUTION, crossed: [[0, 0]], solved: true }));

  await page.reload();

  await expect(status(page)).toHaveText(FEEST_SOLVED);
  for (const [name, at] of Object.entries(FEEST_SOLUTION)) await expectAt(page, name, at);
  await cell(page, [0, 0]).click();
  await expect(cell(page, [0, 0])).toHaveAccessibleName(/doorgestreept$/);
  await cell(page, [0, 5]).click();
  await expect(cell(page, [0, 5])).not.toHaveAccessibleName(/doorgestreept$/);
});

test('UI-LOCK: (V73, V74) op het teruggelezen vergrendelde bord werken oppakken, doorstrepen, kiezen en een klik op een blokkerende cel niet: de melding blijft "Opgelost. …", niemand is gekozen en de bewaarde gegevens blijven gelijk', async ({ page }) => {
  await openSolvedFeest(page);
  const before = await stored(page, FEEST);

  await cell(page, [1, 1]).click();
  await cell(page, [0, 5]).click();
  await cell(page, [2, 4]).click();
  await person(page, "Koen").click();
  await expect(person(page, "Koen")).toHaveAttribute("aria-pressed", "false");
  await expect(status(page)).toHaveText(FEEST_SOLVED);
  await expectAt(page, "Femke", [1, 1]);
  await expect(cell(page, [0, 5])).not.toHaveAccessibleName(/doorgestreept$/);

  expect(await stored(page, FEEST)).toBe(before);
  await page.reload();
  expect(await stored(page, FEEST)).toBe(before);
  await expect(status(page)).toHaveText(FEEST_SOLVED);
  await expect(page.locator('[aria-pressed="true"]')).toHaveCount(0);
});

test('UI-LOCK: (V74) "Controleer oplossing" en "Wis het bord" op het teruggelezen vergrendelde bord veranderen niets in de pagina: geen nieuwe melding, geen aankondiging, geen enkele DOM-wijziging (afgeleid uit "zonder nieuwe melding of aankondiging")', async ({ page }) => {
  await openSolvedFeest(page);
  await page.evaluate(() => {
    const records: string[] = [];
    const observer = new MutationObserver((list) => {
      for (const record of list) {
        // Ook op een vergrendeld bord licht de kamer op van de cel die de muis aanwijst (UI-LIGHT). Alleen dat licht mag veranderen.
        if (record.attributeName === "d" && (record.target as Element).matches(".light-floor,.light-wall,.light-core")) continue;
        records.push(`${record.type}:${(record.target as Element).getAttribute?.("class") ?? ""}`);
      }
    });
    observer.observe(document.body, { subtree: true, childList: true, characterData: true, attributes: true });
    (window as unknown as { __mutations: string[] }).__mutations = records;
  });

  await button(page, CHECK).click();
  await button(page, CLEAR_BOARD).click();
  await cell(page, [0, 0]).click();
  await person(page, "Koen").click();
  await page.waitForTimeout(150);

  expect(await page.evaluate(() => (window as unknown as { __mutations: string[] }).__mutations)).toEqual([]);
});

test("UI-TICK: (UI-LOCK, V73) op het teruggelezen vergrendelde bord is afvinken mogelijk, laat de melding staan en wordt bewaard (afgeleid: UI-LOCK noemt vinkjes niet)", async ({ page }) => {
  await openSolvedFeest(page);

  await tick(page, STOOL_CLUE).check();
  await expect(status(page)).toHaveText(FEEST_SOLVED);
  await page.reload();

  await expect(tick(page, STOOL_CLUE)).toBeChecked();
  await expect(status(page)).toHaveText(FEEST_SOLVED);
  await cell(page, [0, 0]).click();
  await expect(cell(page, [0, 0])).not.toHaveAccessibleName(/doorgestreept$/);
});

test('UI-LOCK: (V74) wie gekozen was toen "Opgelost" gemeld werd, is niet meer gekozen, ook niet na herladen', async ({ page }) => {
  await openTestPuzzle(page, FEEST);
  await placeAll(page, FEEST_SOLUTION);
  await person(page, "Koen").click();
  await expect(person(page, "Koen")).toHaveAttribute("aria-pressed", "true");

  await button(page, CHECK).click();

  await expect(status(page)).toHaveText(FEEST_SOLVED);
  await expect(page.locator('[aria-pressed="true"]')).toHaveCount(0);
  await page.reload();
  await expect(page.locator('[aria-pressed="true"]')).toHaveCount(0);
});

// --- UI-CLEAR en UI-RESTART --------------------------------------------------------------------------------------

test('UI-CLEAR: (UI-MESSAGE) "Wis het bord" haalt de plaatsingen, de doorstrepingen, de keuze en de melding weg, zonder bevestiging, en laat de vinkjes staan, ook na herladen; "Begin opnieuw" haalt bij dezelfde begintoestand ook de vinkjes weg', async ({ page }) => {
  const dialogs: string[] = [];
  page.on("dialog", (dialog) => {
    dialogs.push(dialog.message());
    void dialog.accept();
  });
  const puzzle = await openTestPuzzle(page, FEEST);
  async function prepare(): Promise<void> {
    await place(page, "Femke", [1, 1]);
    await cell(page, [0, 0]).click();
    await tick(page, STOOL_CLUE).check();
    await person(page, "Koen").click();
    await button(page, CHECK).click();
    await expect(status(page)).toHaveText(NOT_ALL);
    await expect(person(page, "Koen")).toHaveAttribute("aria-pressed", "true");
  }

  await prepare();
  await button(page, CLEAR_BOARD).click();
  await expect(status(page)).toHaveText("");
  await expect(page.locator(".board .chip")).toHaveCount(0);
  await expect(page.getByRole("button", { name: /doorgestreept$/ })).toHaveCount(0);
  await expect(page.locator('[aria-pressed="true"]')).toHaveCount(0);
  await expect(tick(page, STOOL_CLUE)).toBeChecked();
  await page.reload();
  await expect(page.locator(".board .chip")).toHaveCount(0);
  await expect(tick(page, STOOL_CLUE)).toBeChecked();

  await prepare();
  await button(page, RESTART).click();
  await expectEmptyBoard(page, puzzle);
  await expect(status(page)).toHaveText("");
  await page.reload();
  await expectEmptyBoard(page, puzzle);

  expect(dialogs).toEqual([]);
});

test('UI-CLEAR: "Wis het bord" op een leeg bord met alleen een vinkje laat het vinkje staan, ook na herladen', async ({ page }) => {
  await openTestPuzzle(page, FEEST);
  await tick(page, GLOBAL_CLUE).check();

  await button(page, CLEAR_BOARD).click();
  await page.reload();

  await expect(tick(page, GLOBAL_CLUE)).toBeChecked();
});

test('UI-RESTART: "Begin opnieuw (alleen preview)" staat op elke golden fixture en op een gegenereerde testpuzzel, met precies die naam', async ({ page }) => {
  for (const name of GOLDEN_NAMES) {
    await openTestPuzzle(page, name);
    await expect(button(page, RESTART), name).toHaveCount(1);
  }
  await page.goto(testSeedUrl(TEST_SEEDS[0] ?? "preview:1"));
  await expect(button(page, RESTART)).toHaveCount(1);
  await page.goto(testSeedUrl("preview:1"));
  await expect(button(page, RESTART)).toHaveCount(1);
});

test('UI-RESTART: na "Begin opnieuw" kan de puzzel opnieuw worden opgelost, vergrendelt hij weer en blijft hij na herladen vergrendeld, en dat is te herhalen', async ({ page }) => {
  await openTestPuzzle(page, FEEST);
  for (let round = 0; round < 2; round += 1) {
    await placeAll(page, FEEST_SOLUTION);
    await button(page, CHECK).click();
    await expect(status(page)).toHaveText(FEEST_SOLVED);
    await page.reload();
    await expect(status(page)).toHaveText(FEEST_SOLVED);
    await button(page, RESTART).click();
    await expect(status(page)).toHaveText("");
  }
  await page.reload();
  await expect(page.locator(".board .chip")).toHaveCount(0);
});

test("UI-RESTART: (UI-MESSAGE) de timer van een melding van vóór opnieuw beginnen haalt een nieuwe melding daarna niet te vroeg weg", async ({ page }) => {
  await page.clock.install({ time: new Date("2026-12-19T12:00:00Z") });
  await openTestPuzzle(page, FEEST);
  await page.clock.pauseAt(new Date("2026-12-19T12:05:00Z"));
  await button(page, CHECK).click();
  await expect(status(page)).toHaveText(NOT_ALL);
  await page.clock.runFor(4_000);

  await button(page, RESTART).click();
  await expect(status(page)).toHaveText("");
  await button(page, CHECK).click();
  await expect(status(page)).toHaveText(NOT_ALL);
  // Een melding blijft minstens 3 seconden staan (UI-MESSAGE): de nieuwe is pas 2 seconden oud, ook al is de oude timer afgelopen.
  await page.clock.runFor(2_000);

  await expect(status(page)).toHaveText(NOT_ALL);
});

test('UI-PREVIEW: (UI-SAVE) "Toon oplossing (alleen preview)" bewaart de plaatsing als gewone voortgang: na herladen staan alle personen er, is het bord niet vergrendeld en is er geen melding; pas daarna "Controleer oplossing" vergrendelt', async ({ page }) => {
  await openTestPuzzle(page, FEEST);
  await cell(page, [1, 1]).click();
  await button(page, SHOW_SOLUTION).click();
  await expect(status(page)).toHaveText("");

  await page.reload();

  for (const [name, at] of Object.entries(FEEST_SOLUTION)) await expectAt(page, name, at);
  await expect(status(page)).toHaveText("");
  await expect(cell(page, [0, 0])).toBeEnabled();
  await cell(page, [0, 0]).click();
  await expect(cell(page, [0, 0])).toHaveAccessibleName(/doorgestreept$/);
  await button(page, CHECK).click();
  await expect(status(page)).toHaveText(FEEST_SOLVED);
  await page.reload();
  await expect(status(page)).toHaveText(FEEST_SOLVED);
});

// --- G-4, V71 ------------------------------------------------------------------------------------------------------

test("G-4: (UI-SAVE) de pagina bewaart alleen in localStorage (geen cookie, geen sessionStorage) en onder één sleutel per puzzel; met een deels geplaatst bord staat alleen die plaatsing erin, niet de oplossing", async ({ page }) => {
  await openTestPuzzle(page, FEEST);
  await place(page, "Femke", [0, 0]);
  await tick(page, STOOL_CLUE).check();
  await button(page, CHECK).click();

  const state = await page.evaluate(() => ({ cookie: document.cookie, session: window.sessionStorage.length, local: window.localStorage.length }));

  expect(state).toEqual({ cookie: "", session: 0, local: 1 });
  const text = (await stored(page, FEEST)) ?? "";
  for (const [name, at] of Object.entries(FEEST_SOLUTION)) {
    if (name !== "Femke") expect(text, name).not.toContain(name);
    if (name !== "Femke") expect(text, `cel van ${name}`).not.toContain(JSON.stringify(at));
  }
});

test("UI-SAVE: (V71) ook als de opslag niet werkt of ongeldige gegevens bevat doet de pagina geen enkel verzoek naar een server", async ({ page }) => {
  await openTestPuzzle(page, FEEST);
  await setStored(page, FEEST, "{kapot");
  await page.addInitScript(() => {
    Storage.prototype.setItem = () => {
      throw new DOMException("de opslag is vol", "QuotaExceededError");
    };
  });
  await page.goto(`/testpuzzels/${FEEST}.html`, { waitUntil: "networkidle" });
  const requests: string[] = [];
  page.on("request", (request) => {
    if (!target.isToolbarRequest(request.url())) requests.push(request.url());
  });

  await placeAll(page, FEEST_SOLUTION);
  await button(page, CHECK).click();
  await button(page, RESTART).click();

  expect(requests).toEqual([]);
});
