import { seedOfDate } from "../src/daily-seed.js";
import { parsePuzzle, serializePuzzle, type Cell, type Puzzle } from "../src/model/puzzle.js";
import { generate, type Published } from "../src/publish/generate.js";
import { renderBoard } from "../src/ui/board.js";
import { amsterdamDate, dailyTitle } from "../src/ui/daily-date.js";
import { renderDossier } from "../src/ui/dossier.js";
import { cellsWithoutSquare } from "./bord.js";
import { expect, test, type Page } from "./fixtures.js";

/*
 * De puzzel van vandaag op de startpagina (story F6b; spec UI-DAILY, UI-HEAD, G-2, G-4, UI-SAVE,
 * UI-INDEX, UI-MOBILE; besluit V76). De build zet de puzzels van 30 dagen als gegevens op `/`
 * (`#daily-puzzles`); de browser kiest de Amsterdamse datum van nu en toont die puzzel.
 *
 * Het venster begint bij de datum van de build, dus de tests kiezen hun datums uit de gegevens
 * op de pagina. Met `page.clock` zetten ze de klok van de browser op een moment binnen of buiten
 * dat venster. De puzzel en de oplossing van een datum rekent de test zelf uit met `generate`,
 * net als de build (G-1); de oplossing staat niet op de pagina (G-4).
 */

const SITE_NAME = "Daily Murdoku";
const CHECK = "Controleer oplossing";
const CLEAR = "Wis het bord";
const NOT_PLACED = "Nog niet geplaatst";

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

/** De puzzels van de dag op de pagina (`#daily-puzzles`), per datum in het puzzelformaat. */
async function dailyData(page: Page): Promise<Record<string, unknown>> {
  const text = await page.locator("#daily-puzzles").textContent();
  if (text === null) throw new Error("de startpagina heeft geen #daily-puzzles");
  return JSON.parse(text) as Record<string, unknown>;
}

/** De datums van het venster op de startpagina, in volgorde. */
async function windowDates(page: Page): Promise<string[]> {
  await page.goto("/");
  const dates = Object.keys(await dailyData(page));
  expect(dates).toHaveLength(30);
  return dates;
}

/** De puzzel van `date` zoals die op de startpagina staat. */
async function puzzleOn(page: Page, date: string): Promise<Puzzle> {
  const parsed = parsePuzzle(JSON.stringify((await dailyData(page))[date]));
  if (!parsed.ok) throw new Error(`de puzzel van ${date} op de pagina is niet in te lezen`);
  return parsed.value;
}

/** Een moment midden op de Amsterdamse dag `date`: 11:00 UTC is 12:00 of 13:00 in Amsterdam. */
function noon(date: string): Date {
  return new Date(`${date}T11:00:00Z`);
}

/** De puzzel en de oplossing van de dag `date`, één keer per worker gemaakt (G-1, G-2). */
const made = new Map<string, Published>();
function published(date: string): Published {
  const found = made.get(date) ?? generate(seedOfDate(date), "makkelijk");
  made.set(date, found);
  return found;
}

/** Zet de klok van de browser midden op de dag `date`, opent de startpagina en geeft de puzzel van die dag terug, gelijk aan die van `generate`. */
async function openOn(page: Page, date: string): Promise<Published> {
  await page.clock.setFixedTime(noon(date));
  await page.goto("/");
  const expected = published(date);
  expect(serializePuzzle(await puzzleOn(page, date)), `de puzzel van ${date} op de pagina`).toBe(serializePuzzle(expected.puzzle));
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(dailyTitle(date));
  return expected;
}

/**
 * Opent de startpagina met de echte klok en geeft de Amsterdamse datum terug waarop de pagina haar
 * puzzel koos (G-2, UI-DAILY). Het tijdstip komt uit de klok van de browser zelf, vlak vóór en vlak
 * na het laden: de pagina kiest daartussen. Liggen die twee op dezelfde Amsterdamse datum, dan is
 * dat de datum van de pagina. Zo niet, dan viel middernacht tijdens het laden en laadt de helper
 * de pagina opnieuw; middernacht valt niet twee keer kort na elkaar. Zo hangt de verwachting niet af
 * van de klok van het testproces, en ook niet van het moment waarop de test draait.
 */
async function openWithRealClock(page: Page): Promise<string> {
  for (let attempt = 1; attempt <= 2; attempt++) {
    const before = await page.evaluate(() => Date.now());
    await page.goto("/");
    const after = await page.evaluate(() => Date.now());
    const date = amsterdamDate(new Date(before));
    if (amsterdamDate(new Date(after)) === date) return date;
  }
  throw new Error("de Amsterdamse datum veranderde twee keer tijdens het laden van de startpagina");
}

/** Zet elke persoon met de hand op de cel uit `placements` (UI-SELECT, UI-PLACE). */
async function placeAll(page: Page, placements: Record<string, Cell>): Promise<void> {
  for (const [name, at] of Object.entries(placements)) {
    await person(page, name).click();
    await cell(page, at).click();
    await expect(status(page, name), name).toHaveText(coordinate(at));
  }
}

// --- UI-DAILY, UI-HEAD: het speelscherm van vandaag ---------------------------------------------

test("UI-DAILY: de startpagina toont met de echte klok het speelscherm van de Amsterdamse datum van nu: sitenaam, kop, documenttitel, bord, dossier, knoppen en de link naar de spelregels (UI-HEAD, UI-BOARD, UI-DOSSIER, UI-RULES)", async ({ page }) => {
  const date = await openWithRealClock(page);
  const title = dailyTitle(date);
  expect(title).toMatch(/^Puzzel van [1-9]\d? [a-z]+ \d{4}$/);

  // Boven de kop staat de sitenaam als gewone tekstregel, en die regel is geen kop.
  const header = page.getByRole("banner");
  await expect(header.getByText(SITE_NAME, { exact: true })).toBeVisible();
  await expect(page.getByRole("heading", { name: SITE_NAME })).toHaveCount(0);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(title);
  const siteName = await header.getByText(SITE_NAME, { exact: true }).boundingBox();
  const heading = await page.getByRole("heading", { level: 1 }).boundingBox();
  expect(siteName !== null && heading !== null && siteName.y + siteName.height <= heading.y).toBe(true);
  // De graad en de rastergrootte naast de titel; de graadkiezer noemt de graad ook (UI-LEVEL).
  for (const text of ["Makkelijk", "6 × 6"]) await expect(header.locator(".puzzle-meta").getByText(text, { exact: true })).toBeVisible();
  await expect(page).toHaveTitle(`${title} · Makkelijk · ${SITE_NAME}`);

  // Bord en dossier zijn die van renderBoard en renderDossier van de puzzel van die datum, door
  // de browser zelf ingelezen zodat de schrijfwijze van de HTML er niet toe doet.
  const puzzle = await puzzleOn(page, date);
  const same = await page.evaluate(
    ({ board, dossier }) => {
      const parse = (html: string): string => {
        const template = document.createElement("template");
        template.innerHTML = html.trim();
        return template.content.firstElementChild?.outerHTML ?? "";
      };
      return {
        board: document.querySelector(".board-section")?.outerHTML === parse(board),
        dossier: document.querySelector(".dossier")?.outerHTML === parse(dossier),
      };
    },
    { board: renderBoard(puzzle), dossier: renderDossier(puzzle) },
  );
  expect(same).toEqual({ board: true, dossier: true });

  for (const name of [CHECK, CLEAR]) await expect(page.getByRole("button", { name, exact: true })).toBeVisible();
  const rules = header.getByRole("link", { name: "Spelregels", exact: true });
  await expect(rules).toBeVisible();
  expect(new URL((await rules.getAttribute("href")) ?? "", page.url()).pathname).toBe("/spelregels/");
});

const TITLES: Array<[date: string, title: string]> = [
  ["2027-01-01", "Puzzel van 1 januari 2027"],
  ["2026-12-21", "Puzzel van 21 december 2026"],
  ["2027-03-09", "Puzzel van 9 maart 2027"],
];

test("UI-HEAD: elke datum van het venster geeft de kop en de documenttitel van dailyTitle, en het orakel klopt met de voorbeelden uit de story", async ({ page }) => {
  for (const [date, title] of TITLES) expect(dailyTitle(date)).toBe(title);
  const dates = await windowDates(page);
  for (const date of [dates[0], dates[1], dates[29]] as string[]) {
    await page.clock.setFixedTime(noon(date));
    await page.reload();
    await expect(page.getByRole("heading", { level: 1 })).toHaveText(dailyTitle(date));
    await expect(page).toHaveTitle(`${dailyTitle(date)} · Makkelijk · ${SITE_NAME}`);
  }
});

// --- G-2: de tijdzone van het apparaat speelt geen rol ------------------------------------------

for (const [timezoneId, utcHour] of [
  // 11:00 UTC is in Amsterdam dezelfde dag, op Kiritimati (UTC+14) al de volgende.
  ["Pacific/Kiritimati", 11],
  // 05:00 UTC is in Amsterdam dezelfde dag, in Los Angeles (UTC−8 of −7) nog de vorige.
  ["America/Los_Angeles", 5],
] as const) {
  test.describe(`in tijdzone ${timezoneId}`, () => {
    test.use({ timezoneId });

    test(`G-2: in tijdzone ${timezoneId} toont de startpagina de puzzel van de Amsterdamse datum, niet die van de lokale datum`, async ({ page }) => {
      const dates = await windowDates(page);
      const date = dates[1] ?? "";
      const moment = new Date(`${date}T${String(utcHour).padStart(2, "0")}:00:00Z`);
      expect(amsterdamDate(moment)).toBe(date);
      await page.clock.setFixedTime(moment);
      await page.reload();

      const local = await page.evaluate(() => ({
        zone: Intl.DateTimeFormat().resolvedOptions().timeZone,
        date: new Date().toLocaleDateString("sv-SE"),
      }));
      expect(local.zone).toBe(timezoneId);
      // De lokale datum van het apparaat is een andere: anders bewijst de test niets.
      expect(local.date).not.toBe(date);
      await expect(page.getByRole("heading", { level: 1 })).toHaveText(dailyTitle(date));
      await expect(page).toHaveTitle(`${dailyTitle(date)} · Makkelijk · ${SITE_NAME}`);
    });
  });
}

// --- UI-DAILY: buiten het venster en zonder JavaScript -----------------------------------------

for (const moment of ["2000-01-01T12:00:00Z", "2100-01-01T12:00:00Z"]) {
  test(`UI-DAILY: staat de klok op ${moment}, buiten het venster, dan is de kop "Daily Murdoku", staat er "Er is nog geen puzzel voor vandaag." en is er geen bord, dossier of knop van §9`, async ({ page }) => {
    await page.clock.setFixedTime(new Date(moment));
    await page.goto("/");
    await expect(page.getByText("Er is nog geen puzzel voor vandaag.", { exact: true })).toBeVisible();
    await expect(page.getByRole("heading", { level: 1 })).toHaveText(SITE_NAME);
    // Geen aparte regel met de sitenaam: de naam staat er alleen als kop.
    await expect(page.getByText(SITE_NAME, { exact: true })).toHaveCount(1);
    await expect(page).toHaveTitle(SITE_NAME);
    await expect(page.locator(".board-section, .board, .dossier, .cell")).toHaveCount(0);
    for (const name of [CHECK, CLEAR]) await expect(page.getByRole("button", { name })).toHaveCount(0);
    await expect(page.locator(".daily-screen").getByRole("button")).toHaveCount(0);
  });
}

/** UI-RULES: de link "Spelregels" staat in de kop van de startpagina en opent de spelregels. */
async function expectRulesLink(page: Page): Promise<void> {
  const rules = page.getByRole("banner").getByRole("link", { name: "Spelregels", exact: true });
  await expect(rules).toBeVisible();
  expect(new URL((await rules.getAttribute("href")) ?? "", page.url()).pathname).toBe("/spelregels/");
  await rules.click();
  await expect(page).toHaveURL(/\/spelregels\/$/);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Spelregels");
}

test("UI-RULES: staat de Amsterdamse datum niet in het venster, dan linkt de startpagina in de kop naar de spelregels (besluit van de mens bij F6b)", async ({ page }) => {
  await page.clock.setFixedTime(new Date("2100-01-01T12:00:00Z"));
  await page.goto("/");
  await expect(page.getByText("Er is nog geen puzzel voor vandaag.", { exact: true })).toBeVisible();
  await expectRulesLink(page);
});

test.describe("zonder JavaScript", () => {
  test.use({ javaScriptEnabled: false });

  test('UI-DAILY: zonder JavaScript staat er "Zet JavaScript aan om de puzzel te spelen.", zonder bord of dossier, met kop en documenttitel "Daily Murdoku"', async ({ page }) => {
    await page.goto("/");
    await expect(page.getByText("Zet JavaScript aan om de puzzel te spelen.", { exact: true })).toBeVisible();
    await expect(page.getByRole("heading", { level: 1 })).toHaveText(SITE_NAME);
    await expect(page.getByText(SITE_NAME, { exact: true })).toHaveCount(1);
    await expect(page).toHaveTitle(SITE_NAME);
    await expect(page.locator(".board-section, .board, .dossier, .cell")).toHaveCount(0);
    await expect(page.locator(".daily-screen").getByRole("button")).toHaveCount(0);
    await expect(page.getByText("Er is nog geen puzzel voor vandaag.")).toHaveCount(0);
  });
  test("UI-RULES: zonder JavaScript linkt de startpagina in de kop naar de spelregels (besluit van de mens bij F6b)", async ({ page }) => {
    await page.goto("/");
    await expect(page.getByText("Zet JavaScript aan om de puzzel te spelen.", { exact: true })).toBeVisible();
    await expectRulesLink(page);
  });
});

test('UI-DAILY: met JavaScript staat "Zet JavaScript aan om de puzzel te spelen." niet zichtbaar op de pagina', async ({ page }) => {
  const date = await openWithRealClock(page);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(dailyTitle(date));
  await expect(page.getByText("Zet JavaScript aan om de puzzel te spelen.")).toBeHidden();
});

// --- UI-CHECK, UI-LOCK, G-4: spelen op de startpagina ------------------------------------------

test('UI-CHECK: de puzzel van vandaag is op te lossen: met elke persoon met de hand op zijn cel uit de oplossing van generate begint de melding met "Opgelost." en is het bord vergrendeld (UI-LOCK, G-4)', async ({ page }) => {
  const dates = await windowDates(page);
  const today = dates[0] ?? "";
  const { solution, puzzle } = await openOn(page, today);
  await placeAll(page, solution.placements);
  await page.getByRole("button", { name: CHECK, exact: true }).click();
  await expect(page.getByRole("status")).toHaveText(/^Opgelost\. /);

  // UI-LOCK: kiezen en oppakken doen niets meer.
  const [first] = puzzle.persons;
  if (first === undefined) throw new Error("de puzzel heeft geen personen");
  await person(page, first.name).click();
  await expect(person(page, first.name)).toHaveAttribute("aria-pressed", "false");
  const at = solution.placements[first.name] ?? [0, 0];
  await cell(page, at).click();
  await expect(status(page, first.name)).toHaveText(coordinate(at));
  await expect(page.getByRole("status")).toHaveText(/^Opgelost\. /);
});

test('UI-CHECK: een volledige plaatsing die niet de oplossing is, geeft "Dat klopt nog niet. Loop de clues nog eens na."', async ({ page }) => {
  const dates = await windowDates(page);
  const { solution, puzzle } = await openOn(page, dates[0] ?? "");
  // Twee verdachten buiten de kamer van het slachtoffer wisselen van cel: elke rij en kolom houdt één
  // persoon en in de kamer van het slachtoffer staan er nog twee, dus komt er geen kamermelding
  // (besluit V91). Door V-UNIQUE is dit niet de oplossing.
  const cellOf = (name: string): Cell => solution.placements[name] ?? [0, 0];
  const roomOf = (name: string): string | undefined => puzzle.roomGrid[cellOf(name)[0]]?.[cellOf(name)[1]];
  const victim = puzzle.persons.find(({ role }) => role === "victim")?.name ?? "";
  const [first, second] = puzzle.persons.filter(({ name }) => roomOf(name) !== roomOf(victim)).map(({ name }) => name);
  if (first === undefined || second === undefined) throw new Error("buiten de kamer van het slachtoffer staan geen twee verdachten");
  const swapped = { ...solution.placements, [first]: cellOf(second), [second]: cellOf(first) };
  await placeAll(page, swapped);
  await page.getByRole("button", { name: CHECK, exact: true }).click();
  await expect(page.getByRole("status")).toHaveText("Dat klopt nog niet. Loop de clues nog eens na.");
});

test("UI-PREVIEW: op de startpagina staan de knoppen van de preview niet, en de pagina laadt geen oplossing en geen module van een testpuzzel, de verifier, de generator of publish/ (G-4)", async ({ page }) => {
  const scripts: string[] = [];
  page.on("request", (request) => {
    if (request.resourceType() === "script") scripts.push(new URL(request.url()).pathname);
  });
  await page.goto("/", { waitUntil: "networkidle" });
  await expect(page.locator(".board-section")).toHaveCount(1);
  for (const name of ["Toon oplossing (alleen preview)", "Begin opnieuw (alleen preview)"]) {
    await expect(page.getByRole("button", { name })).toHaveCount(0);
  }
  await expect(page.locator("#solution-data, #puzzle-data")).toHaveCount(0);
  expect(scripts).toContain("/js/ui/daily.js");
  // De solver mag, met model/solution.js voor zijn controle van R-PLACE: de browser maakt er de
  // hint mee (UI-HINT, G-4, besluit V84). Dat is code, geen oplossing.
  expect(scripts.filter((path) => /\/js\/ui\/play\.js$|\/js\/(verifier|generator|publish)\//.test(path))).toEqual([]);
});

// --- UI-SAVE: de voortgang staat apart per datum -----------------------------------------------

test("UI-SAVE: de voortgang van de puzzel van de dag staat apart per datum, onder de titel van die dag", async ({ page }) => {
  const dates = await windowDates(page);
  const [first, second] = [dates[1] ?? "", dates[2] ?? ""];
  const { solution } = await openOn(page, first);
  const [name, at] = Object.entries(solution.placements)[0] ?? ["", [0, 0] as Cell];
  await person(page, name).click();
  await cell(page, at).click();
  await expect(status(page, name)).toHaveText(coordinate(at));

  await page.reload();
  await expect(status(page, name)).toHaveText(coordinate(at));
  const key = `murdoku-voortgang:${dailyTitle(first)}`;
  expect(await page.evaluate((storageKey) => window.localStorage.getItem(storageKey), key)).not.toBeNull();

  await page.clock.setFixedTime(noon(second));
  await page.reload();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(dailyTitle(second));
  await expect(page.locator(".board .chip")).toHaveCount(0);
  for (const { name: other } of published(second).puzzle.persons) await expect(status(page, other)).toHaveText(NOT_PLACED);

  await page.clock.setFixedTime(noon(first));
  await page.reload();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(dailyTitle(first));
  await expect(status(page, name)).toHaveText(coordinate(at));
});

// --- UI-INDEX: de lijst met testpuzzels onder het speelscherm ----------------------------------

test("UI-INDEX: op de preview staat de lijst met testpuzzels onder het speelscherm, en een link opent de testpuzzel", async ({ page }) => {
  await page.goto("/");
  const list = page.getByRole("region", { name: "Testpuzzels (alleen preview)" });
  await expect(list).toBeVisible();
  const play = await page.locator(".daily-screen").boundingBox();
  const listBox = await list.boundingBox();
  expect(play !== null && listBox !== null && listBox.y >= play.y + play.height).toBe(true);

  await list.getByRole("link", { name: "landhuis-6x6", exact: true }).click();
  await expect(page).toHaveURL(/\/testpuzzels\/landhuis-6x6\.html$/);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("landhuis-6x6");
});

// --- UI-MOBILE ----------------------------------------------------------------------------------

test.describe("op een smal scherm", () => {
  test.use({ viewport: { width: 390, height: 844 } });

  test("UI-MOBILE: op een scherm van 390 CSS-pixels breed staat het bord van de puzzel van vandaag boven het dossier, scrolt de startpagina niet horizontaal en is elke cel minstens 44 × 44", async ({ page }) => {
    await page.goto("/");
    const board = await page.locator(".board-section").boundingBox();
    const dossier = await page.locator(".dossier").boundingBox();
    expect(board !== null && dossier !== null && dossier.y >= board.y + board.height).toBe(true);
    const scrollWidth = await page.evaluate(() => Math.max(document.documentElement.scrollWidth, document.body.scrollWidth));
    expect(scrollWidth).toBeLessThanOrEqual(390);
    await expect(page.locator(".board .cell")).toHaveCount(36);
    expect(await cellsWithoutSquare(page), "cellen kleiner dan 44 × 44").toEqual([]);
  });
});

test.describe("op een breed scherm", () => {
  test.use({ viewport: { width: 1280, height: 800 } });

  test("UI-MOBILE: op een scherm van 1280 CSS-pixels breed staan bord en dossier van de puzzel van vandaag naast elkaar", async ({ page }) => {
    await page.goto("/");
    const board = await page.locator(".board-section").boundingBox();
    const dossier = await page.locator(".dossier").boundingBox();
    if (board === null || dossier === null) throw new Error("geen bord of dossier");
    expect(dossier.x).toBeGreaterThanOrEqual(board.x + board.width);
    expect(Math.min(board.y + board.height, dossier.y + dossier.height) - Math.max(board.y, dossier.y)).toBeGreaterThan(0);
  });
});
