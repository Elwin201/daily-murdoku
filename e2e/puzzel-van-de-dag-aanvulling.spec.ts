import { seedOfDate } from "../src/daily-seed.js";
import { OBJECT_CATALOG } from "../src/model/catalog.js";
import { parsePuzzle, serializePuzzle, type Cell, type Puzzle } from "../src/model/puzzle.js";
import { serializeSolution } from "../src/model/solution.js";
import { generate, type Published } from "../src/publish/generate.js";
import { renderBoard } from "../src/ui/board.js";
import { dailyTitle } from "../src/ui/daily-date.js";
import { renderDossier } from "../src/ui/dossier.js";
import { clickCell, initialPlayState, togglePerson } from "../src/ui/play-state.js";
import { progressKey, serializeProgress } from "../src/ui/saved-progress.js";
import { expect, target, test, type Page } from "./fixtures.js";
import { openTestPuzzle } from "./testpuzzels.js";

/*
 * Aanvulling op e2e/puzzel-van-de-dag.spec.ts voor story F6b (spec UI-DAILY, UI-HEAD, G-2, G-4,
 * UI-SAVE, UI-INDEX, UI-RULES, UI-MOBILE; besluit V76): wat de eerste tests niet raken. De datums
 * komen uit het venster op de pagina (`#daily-puzzles`), en de klok van de browser staat vast
 * (`page.clock`), zodat geen enkele test van de echte datum afhangt. De puzzel en de oplossing van
 * een datum rekent de test zelf uit met `generate`, net als de build (G-1); de oplossing staat niet
 * op de pagina (G-4). Elke test draait in de twee viewports van UI-MOBILE.
 */

const SITE_NAME = "Daily Murdoku";
const CHECK = "Controleer oplossing";
const CLEAR = "Wis het bord";
const NOT_PLACED = "Nog niet geplaatst";
const DAY_MS = 24 * 60 * 60 * 1000;

/** UI-HEAD: de maanden zoals de spec ze schrijft, onafhankelijk van `Intl` en van de code van de site. */
const MONTHS = ["januari", "februari", "maart", "april", "mei", "juni", "juli", "augustus", "september", "oktober", "november", "december"];
const WEEKDAYS = ["maandag", "dinsdag", "woensdag", "donderdag", "vrijdag", "zaterdag", "zondag"];

/** UI-HEAD: de titel van de dag `date` (YYYY-MM-DD) volgens de spec, zonder de code van de site. */
function expectedTitle(date: string): string {
  const [year, month, day] = date.split("-").map(Number);
  return `Puzzel van ${day} ${MONTHS[(month ?? 1) - 1]} ${year}`;
}

// --- tijd: de Amsterdamse dag, zonder de code van de site -------------------------------------

const AMSTERDAM_DAY = new Intl.DateTimeFormat("sv-SE", { timeZone: "Europe/Amsterdam", year: "numeric", month: "2-digit", day: "2-digit" });

function amsterdamDay(ms: number): string {
  return AMSTERDAM_DAY.format(new Date(ms));
}

/** G-2: het eerste moment, in milliseconden, van de Amsterdamse dag `date`; ook rond een klokwissel. */
function startOfDay(date: string): number {
  const midnightUtc = Date.parse(`${date}T00:00:00Z`);
  // Amsterdam loopt 1 of 2 uur voor op UTC: 3 uur eerder is nog de vorige dag, 1 uur later al `date`.
  let low = midnightUtc - 3 * 60 * 60 * 1000;
  let high = midnightUtc + 60 * 60 * 1000;
  while (high - low > 1) {
    const mid = Math.floor((low + high) / 2);
    if (amsterdamDay(mid) >= date) high = mid;
    else low = mid;
  }
  return high;
}

function addDays(date: string, days: number): string {
  return new Date(Date.parse(`${date}T12:00:00Z`) + days * DAY_MS).toISOString().slice(0, 10);
}

/** Een moment midden op de Amsterdamse dag `date`. */
function noon(date: string): Date {
  return new Date(`${date}T11:00:00Z`);
}

// --- de pagina ---------------------------------------------------------------------------------

/** UI-COORD: hoe cel `[r, c]` voor de speler heet. */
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

function status(page: Page, name: string) {
  return card(page, name).locator(".person-status");
}

function message(page: Page) {
  return page.getByRole("status");
}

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

/** De puzzel en de oplossing van de dag `date`, één keer per worker gemaakt (G-1, G-2). */
const made = new Map<string, Published>();
function published(date: string): Published {
  const found = made.get(date) ?? generate(seedOfDate(date), "makkelijk");
  made.set(date, found);
  return found;
}

/** Zet de klok midden op de dag `date`, opent de startpagina en geeft de puzzel van die dag terug, gelijk aan die van `generate` (G-1). */
async function openOn(page: Page, date: string): Promise<Published> {
  await page.clock.setFixedTime(noon(date));
  await page.goto("/");
  const expected = published(date);
  expect(serializePuzzle(await puzzleOn(page, date)), `de puzzel van ${date} op de pagina`).toBe(serializePuzzle(expected.puzzle));
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(expectedTitle(date));
  return expected;
}

/** Zet de klok midden op de dag `date` en laadt de startpagina; de puzzel komt uit de gegevens op de pagina. */
async function openFromPage(page: Page, date: string): Promise<Puzzle> {
  await page.clock.setFixedTime(noon(date));
  await page.goto("/");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(expectedTitle(date));
  return puzzleOn(page, date);
}

/** Zet elke persoon op zijn cel (UI-SELECT, UI-PLACE). */
async function placeAll(page: Page, placements: Record<string, Cell>): Promise<void> {
  for (const [name, at] of Object.entries(placements)) {
    await person(page, name).click();
    await cell(page, at).click();
    await expect(status(page, name), name).toHaveText(coordinate(at));
  }
}

/** Alle cellen van het bord zonder blokkerend object, in leesvolgorde (R-OBJ-1). */
function freeCells(puzzle: Puzzle): Cell[] {
  const blocked = new Set(
    puzzle.objects.filter(({ type }) => OBJECT_CATALOG[type] === "blocking").flatMap(({ cells }) => cells.map(([r, c]) => `${r},${c}`)),
  );
  const cells: Cell[] = [];
  for (let r = 0; r < puzzle.size; r += 1) for (let c = 0; c < puzzle.size; c += 1) if (!blocked.has(`${r},${c}`)) cells.push([r, c]);
  return cells;
}

/** Cellen met een blokkerend object. */
function blockedCells(puzzle: Puzzle): Cell[] {
  return puzzle.objects.filter(({ type }) => OBJECT_CATALOG[type] === "blocking").flatMap(({ cells }) => cells);
}

/** Het lidwoord van een kamer uit de kamerlijst van de spec (§2.5, T-4). */
function roomWithArticle(name: string): string {
  return `${["Kantoor", "Atelier", "Washok"].includes(name) ? "het" : "de"} ${name}`;
}

/** Alle opgeslagen gegevens van de pagina (`localStorage`), als object. */
async function storage(page: Page): Promise<Record<string, string>> {
  return page.evaluate(() => Object.fromEntries(Object.entries(window.localStorage)));
}

/** Verzamelt paginafouten en consolefouten; op een preview-deploy tellen die van de Vercel Toolbar niet mee (besluit V71). */
function collectErrors(page: Page): string[] {
  const problems: string[] = [];
  page.on("pageerror", (error) => problems.push(`pageerror: ${error.message}`));
  page.on("console", (entry) => {
    if (entry.type() === "error" && !target.isToolbarRequest(entry.location().url)) problems.push(`console.error: ${entry.text()}`);
  });
  return problems;
}

// --- UI-DAILY, UI-HEAD: kop, sitenaam en titel -------------------------------------------------

test("UI-DAILY: de sitenaam boven de kop is gewone tekst, geen link en geen kop; er is precies één h1, de titel van de puzzel, die onder de sitenaam staat", async ({ page }) => {
  const [first] = await windowDates(page);
  await openFromPage(page, first ?? "");
  const name = page.getByText(SITE_NAME, { exact: true });
  await expect(name).toHaveCount(1);
  await expect(page.getByRole("link", { name: SITE_NAME })).toHaveCount(0);
  await expect(page.getByRole("heading", { name: SITE_NAME })).toHaveCount(0);
  expect(await name.evaluate((element) => element.closest("a, button, h1, h2, h3, h4, h5, h6") === null)).toBe(true);
  await expect(page.getByRole("heading", { level: 1 })).toHaveCount(1);
  const [nameBox, titleBox, boardBox] = await Promise.all([
    name.boundingBox(),
    page.getByRole("heading", { level: 1 }).boundingBox(),
    page.locator(".board-section").boundingBox(),
  ]);
  if (nameBox === null || titleBox === null || boardBox === null) throw new Error("geen sitenaam, kop of bord");
  expect(nameBox.y + nameBox.height).toBeLessThanOrEqual(titleBox.y);
  expect(titleBox.y + titleBox.height).toBeLessThanOrEqual(boardBox.y);
});

test("UI-HEAD: elke datum van het venster geeft kop en documenttitel volgens de spec: dag zonder voorloopnul, maand voluit met kleine letter, vier cijfers jaar, geen weekdag, en geen twee dagen dezelfde titel", async ({ page }) => {
  const dates = await windowDates(page);
  const titles: string[] = [];
  for (const date of dates) {
    await page.clock.setFixedTime(noon(date));
    await page.reload();
    const title = expectedTitle(date);
    await expect(page.getByRole("heading", { level: 1 })).toHaveText(title);
    await expect(page).toHaveTitle(`${title} · Makkelijk · ${SITE_NAME}`);
    expect(title).toMatch(/^Puzzel van [1-9]\d? [a-z]+ \d{4}$/);
    for (const weekday of WEEKDAYS) expect(title.toLowerCase()).not.toContain(weekday);
    titles.push(title);
  }
  expect(new Set(titles).size).toBe(30);
});

for (const locale of ["en-US", "nl-NL"]) {
  test.describe(`met de taal ${locale}`, () => {
    test.use({ locale });

    test(`UI-HEAD: met de taal van de browser op ${locale} is de titel Nederlands, met de maand voluit en kleine letter, zonder weekdag`, async ({ page }) => {
      const dates = await windowDates(page);
      const date = dates[0] ?? "";
      await page.clock.setFixedTime(noon(date));
      await page.reload();
      expect(await page.evaluate(() => navigator.language)).toBe(locale);
      await expect(page.getByRole("heading", { level: 1 })).toHaveText(expectedTitle(date));
      await expect(page).toHaveTitle(`${expectedTitle(date)} · Makkelijk · ${SITE_NAME}`);
    });
  });
}

// --- G-2: de dag wisselt om middernacht Amsterdamse tijd --------------------------------------

test("G-2: de eerste milliseconde voor middernacht Amsterdam toont de puzzel van die dag en de eerste milliseconde erna die van de volgende dag, aan het begin en aan het eind van het venster", async ({ page }) => {
  const dates = await windowDates(page);
  for (const index of [0, 28]) {
    const day = dates[index] ?? "";
    const next = dates[index + 1] ?? "";
    expect(next).toBe(addDays(day, 1));
    const midnight = startOfDay(next);
    expect(amsterdamDay(midnight - 1)).toBe(day);
    expect(amsterdamDay(midnight)).toBe(next);

    await page.clock.setFixedTime(new Date(midnight - 1));
    await page.reload();
    await expect(page.getByRole("heading", { level: 1 })).toHaveText(expectedTitle(day));
    await expect(page).toHaveTitle(`${expectedTitle(day)} · Makkelijk · ${SITE_NAME}`);

    await page.clock.setFixedTime(new Date(midnight));
    await page.reload();
    await expect(page.getByRole("heading", { level: 1 })).toHaveText(expectedTitle(next));
    await expect(page).toHaveTitle(`${expectedTitle(next)} · Makkelijk · ${SITE_NAME}`);
  }
});

test("UI-DAILY: de pagina wisselt niet vanzelf om middernacht: een uur voorbij middernacht blijven kop, bord en plaatsingen die van de dag van het laden, en pas na herladen staat de volgende dag er", async ({ page }) => {
  const dates = await windowDates(page);
  const [day, next] = [dates[0] ?? "", dates[1] ?? ""];
  const puzzle = await puzzleOn(page, day);
  await page.clock.install({ time: new Date(startOfDay(next) - 10_000) });
  await page.goto("/");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(expectedTitle(day));
  const [name] = puzzle.persons;
  const at = freeCells(puzzle)[0] ?? [0, 0];
  await person(page, name?.name ?? "").click();
  await cell(page, at).click();
  await expect(status(page, name?.name ?? "")).toHaveText(coordinate(at));

  await page.clock.runFor(60 * 60 * 1000);
  expect(amsterdamDay(await page.evaluate(() => Date.now()))).toBe(next);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(expectedTitle(day));
  await expect(page).toHaveTitle(`${expectedTitle(day)} · Makkelijk · ${SITE_NAME}`);
  await expect(status(page, name?.name ?? "")).toHaveText(coordinate(at));

  await page.reload();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(expectedTitle(next));
  await expect(page.getByText(NOT_PLACED)).toHaveCount((await puzzleOn(page, next)).persons.length);
});

// --- UI-DAILY: de inhoud van een andere datum --------------------------------------------------

test("UI-DAILY: op de laatste datum van het venster toont de pagina bord en dossier van die dag (gelijk aan renderBoard en renderDossier van generate), niet die van de eerste dag", async ({ page }) => {
  const dates = await windowDates(page);
  const [first, last] = [dates[0] ?? "", dates[29] ?? ""];
  const { puzzle } = await openOn(page, last);
  const html = await page.evaluate(() => ({
    board: document.querySelector(".board-section")?.outerHTML ?? "",
    dossier: document.querySelector(".dossier")?.outerHTML ?? "",
  }));
  const normalized = await page.evaluate(
    ({ board, dossier }) => {
      const parse = (text: string): string => {
        const template = document.createElement("template");
        template.innerHTML = text.trim();
        return template.content.firstElementChild?.outerHTML ?? "";
      };
      return { board: parse(board), dossier: parse(dossier) };
    },
    { board: renderBoard(puzzle), dossier: renderDossier(puzzle) },
  );
  expect(html).toEqual(normalized);
  expect(serializePuzzle(puzzle)).not.toBe(serializePuzzle((await puzzleOn(page, first))));
});

// --- UI-DAILY: buiten het venster en zonder JavaScript -----------------------------------------

test("UI-DAILY: de dag voor de eerste datum en de dag na de laatste datum van het venster geven geen puzzel: kop 'Daily Murdoku', 'Er is nog geen puzzel voor vandaag.', geen bord en geen knoppen", async ({ page }) => {
  const dates = await windowDates(page);
  for (const date of [addDays(dates[0] ?? "", -1), addDays(dates[29] ?? "", 1)]) {
    await page.clock.setFixedTime(noon(date));
    await page.reload();
    await expect(page.getByText("Er is nog geen puzzel voor vandaag.", { exact: true })).toBeVisible();
    await expect(page.getByRole("heading", { level: 1 })).toHaveText(SITE_NAME);
    await expect(page.getByText(SITE_NAME, { exact: true })).toHaveCount(1);
    await expect(page).toHaveTitle(SITE_NAME);
    await expect(page.getByRole("button", { name: /^Rij \d+, kolom \d+/ })).toHaveCount(0);
    for (const name of [CHECK, CLEAR]) await expect(page.getByRole("button", { name })).toHaveCount(0);
  }
});

test("UI-DAILY: het laatste moment van de laatste datum van het venster toont nog zijn puzzel, de eerste milliseconde erna niet meer (G-2)", async ({ page }) => {
  const dates = await windowDates(page);
  const last = dates[29] ?? "";
  const after = startOfDay(addDays(last, 1));
  await page.clock.setFixedTime(new Date(after - 1));
  await page.reload();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(expectedTitle(last));
  await page.clock.setFixedTime(new Date(after));
  await page.reload();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(SITE_NAME);
  await expect(page.getByText("Er is nog geen puzzel voor vandaag.", { exact: true })).toBeVisible();
});

// --- UI-INDEX: de lijst blijft staan (besluit van de mens bij F6b) ------------------------------

test("UI-INDEX: staat de Amsterdamse datum niet in het venster, dan staat de lijst met testpuzzels gewoon op de startpagina, met een werkende link", async ({ page }) => {
  await page.clock.setFixedTime(new Date("2100-01-01T12:00:00Z"));
  await page.goto("/");
  await expect(page.getByText("Er is nog geen puzzel voor vandaag.", { exact: true })).toBeVisible();
  const list = page.getByRole("region", { name: "Testpuzzels (alleen preview)" });
  await expect(list).toBeVisible();
  await expect(list.getByRole("link", { name: "landhuis-6x6", exact: true })).toBeVisible();
  await list.getByRole("link", { name: "landhuis-6x6", exact: true }).click();
  await expect(page).toHaveURL(/\/testpuzzels\/landhuis-6x6\.html$/);
});

test.describe("zonder JavaScript (de lijst)", () => {
  test.use({ javaScriptEnabled: false });

  test("UI-INDEX: zonder JavaScript staat de lijst met testpuzzels als gewone HTML op de startpagina, met de link naar landhuis-6x6", async ({ page }) => {
    await page.goto("/");
    const list = page.getByRole("region", { name: "Testpuzzels (alleen preview)" });
    await expect(list).toBeVisible();
    await expect(list.getByRole("link", { name: "landhuis-6x6", exact: true })).toHaveAttribute("href", /testpuzzels\/landhuis-6x6\.html$/);
    expect(await list.getByRole("link").count()).toBeGreaterThanOrEqual(5);
  });
});

test("UI-INDEX: op de startpagina staat de lijst onder bord, dossier en knoppen, en bevat geen link naar de puzzel van de dag", async ({ page }) => {
  const [first] = await windowDates(page);
  await openFromPage(page, first ?? "");
  const list = page.getByRole("region", { name: "Testpuzzels (alleen preview)" });
  const listBox = await list.boundingBox();
  const boxes = await Promise.all([".board-section", ".dossier", ".board-tools"].map((selector) => page.locator(selector).boundingBox()));
  if (listBox === null || boxes.some((box) => box === null)) throw new Error("geen lijst, bord, dossier of knoppen");
  for (const box of boxes) expect(listBox.y).toBeGreaterThanOrEqual((box?.y ?? 0) + (box?.height ?? 0));
  await expect(list.getByRole("link", { name: /^Puzzel van / })).toHaveCount(0);
  await expect(list.getByRole("link", { name: dailyTitle(first ?? "") })).toHaveCount(0);
});

// --- G-4, UI-FONTS: wat de pagina laadt ---------------------------------------------------------

test("G-4: de startpagina laadt geen bestand dat de oplossing van de puzzel van de dag bevat, en geen antwoord noemt placements of een persoon met zijn cel uit de oplossing", async ({ page }) => {
  const dates = await windowDates(page);
  const day = dates[0] ?? "";
  const { solution } = published(day);
  const paths: string[] = [];
  const bodies: Array<{ url: string; type: string; body: string }> = [];
  const pending: Array<Promise<void>> = [];
  page.on("response", (response) => {
    if (target.isToolbarRequest(response.url())) return;
    paths.push(new URL(response.url()).pathname);
    const type = response.headers()["content-type"] ?? "";
    if (/html|javascript|json|css|text/.test(type)) {
      pending.push(
        response
          .text()
          .then((body) => {
            bodies.push({ url: response.url(), type, body });
          })
          .catch(() => undefined),
      );
    }
  });
  await page.clock.setFixedTime(noon(day));
  await page.goto("/", { waitUntil: "networkidle" });
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(expectedTitle(day));
  await Promise.all(pending);

  expect(bodies.length).toBeGreaterThan(3);
  // De solver mag, met model/solution.js voor zijn controle van R-PLACE: de browser maakt er de
  // hint mee (UI-HINT, G-4, besluit V84). Dat is code; welke bestanden de oplossing bevatten,
  // bewijzen de controles op de inhoud hieronder.
  expect(paths.filter((path) => /\/ui\/play\.js$|\/(verifier|generator|publish)\//.test(path))).toEqual([]);
  await expect(page.locator("#solution-data")).toHaveCount(0);
  const pairs = Object.entries(solution.placements).map(([name, at]) => `${JSON.stringify(name)}:${JSON.stringify(at)}`);
  for (const { url, type, body } of bodies) {
    for (const pair of pairs) expect(body, `${url} bevat ${pair}`).not.toContain(pair);
    expect(body, `${url} bevat de oplossing`).not.toContain(serializeSolution(solution));
    // De browsercode zelf kent het woord (de bewaarde voortgang heet zo); in de pagina en de gegevens niet.
    if (!/javascript/.test(type)) expect(body, `${url} noemt placements`).not.toContain("placements");
  }
});

test("UI-FONTS: de startpagina doet alleen verzoeken naar de eigen site (op de preview mag de toolbar van Vercel), en geen enkel verzoek krijgt een foutstatus; de link naar de spelregels opent de spelregels", async ({ page }) => {
  const dates = await windowDates(page);
  const day = dates[0] ?? "";
  const requests: string[] = [];
  const failures: string[] = [];
  page.on("request", (request) => requests.push(request.url()));
  page.on("response", (response) => {
    if (response.status() >= 400 && !target.isToolbarRequest(response.url())) failures.push(`${response.status()} ${response.url()}`);
  });
  await page.clock.setFixedTime(noon(day));
  await page.goto("/", { waitUntil: "networkidle" });
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(expectedTitle(day));
  const origin = new URL(page.url()).origin;
  const foreign = requests.filter((url) => !url.startsWith("data:") && new URL(url).origin !== origin && !target.isToolbarRequest(url));
  expect(foreign).toEqual([]);
  expect(failures).toEqual([]);

  await page.getByRole("banner").getByRole("link", { name: "Spelregels", exact: true }).click();
  await expect(page).toHaveURL(/\/spelregels\/$/);
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
});

// --- UI-CHECK, UI-LOCK: oplossen op de startpagina ----------------------------------------------

test("UI-CHECK: de goede plaatsing meldt exact 'Opgelost. {moordenaar} stond als enige met {slachtoffer} in {kamer}: {moordenaar} is de moordenaar.' met de moordenaar, het slachtoffer en de kamer uit de oplossing; na herladen is het bord nog vergrendeld en staat de melding er nog; er zijn nooit knoppen van de preview", async ({ page }) => {
  const dates = await windowDates(page);
  const day = dates[0] ?? "";
  const { puzzle, solution } = await openOn(page, day);
  const victim = puzzle.persons.find(({ role }) => role === "victim")?.name ?? "";
  const at = (name: string): Cell => solution.placements[name] ?? [-1, -1];
  const roomOf = (name: string): string => {
    const [r, c] = at(name);
    const id = puzzle.roomGrid[r]?.[c];
    return puzzle.rooms.find((room) => room.id === id)?.name ?? "";
  };
  const killers = puzzle.persons.filter(({ name }) => name !== victim && roomOf(name) === roomOf(victim));
  expect(killers).toHaveLength(1);
  const killer = killers[0]?.name ?? "";
  const solved = `Opgelost. ${killer} stond als enige met ${victim} in ${roomWithArticle(roomOf(victim))}: ${killer} is de moordenaar.`;

  await placeAll(page, solution.placements);
  await page.getByRole("button", { name: CHECK, exact: true }).click();
  await expect(message(page)).toHaveText(solved);
  for (const name of ["Toon oplossing (alleen preview)", "Begin opnieuw (alleen preview)"]) await expect(page.getByRole("button", { name })).toHaveCount(0);

  // Het bord is vergrendeld: wissen en doorstrepen doen niets.
  await page.getByRole("button", { name: CLEAR, exact: true }).click();
  for (const [name, place] of Object.entries(solution.placements)) await expect(status(page, name)).toHaveText(coordinate(place));
  await expect(message(page)).toHaveText(solved);

  await page.reload();
  await expect(message(page)).toHaveText(solved);
  for (const [name, place] of Object.entries(solution.placements)) await expect(status(page, name)).toHaveText(coordinate(place));
  await person(page, victim).click();
  await expect(person(page, victim)).toHaveAttribute("aria-pressed", "false");
  await page.getByRole("button", { name: CLEAR, exact: true }).click();
  await expect(status(page, victim)).toHaveText(coordinate(at(victim)));
  for (const name of ["Toon oplossing (alleen preview)", "Begin opnieuw (alleen preview)"]) await expect(page.getByRole("button", { name })).toHaveCount(0);
});

test("UI-CHECK: met één van de zes personen geplaatst meldt de controle 'Plaats eerst alle zes personen.' en vergrendelt niets", async ({ page }) => {
  const [first] = await windowDates(page);
  const puzzle = await openFromPage(page, first ?? "");
  const [name] = puzzle.persons;
  const at = freeCells(puzzle)[0] ?? [0, 0];
  await person(page, name?.name ?? "").click();
  await cell(page, at).click();
  await page.getByRole("button", { name: CHECK, exact: true }).click();
  await expect(message(page)).toHaveText("Plaats eerst alle zes personen.");
  await person(page, name?.name ?? "").click();
  await expect(person(page, name?.name ?? "")).toHaveAttribute("aria-pressed", "true");
});

// --- UI-SELECT, UI-PLACE, UI-CROSS, UI-TICK, UI-CLEAR, UI-DIM, UI-BLOCKED-CLICK op de startpagina --

test("UI-PLACE: op de startpagina kiest een klik een persoon, zet een klik op een cel hem er neer, verdringt een tweede persoon de eerste, streept een klik zonder keuze een vrije cel door, vinkt het vakje een clue af, en wist 'Wis het bord' alles behalve de vinkjes (UI-SELECT, UI-CROSS, UI-TICK, UI-CLEAR)", async ({ page }) => {
  const [first] = await windowDates(page);
  const puzzle = await openFromPage(page, first ?? "");
  const [one, two] = puzzle.persons.map(({ name }) => name);
  const [a, b] = freeCells(puzzle);
  if (one === undefined || two === undefined || a === undefined || b === undefined) throw new Error("te weinig personen of vrije cellen");

  await person(page, one).click();
  await expect(person(page, one)).toHaveAttribute("aria-pressed", "true");
  await cell(page, a).click();
  await expect(status(page, one)).toHaveText(coordinate(a));
  await expect(person(page, one)).toHaveAttribute("aria-pressed", "false");

  await person(page, two).click();
  await cell(page, a).click();
  await expect(status(page, two)).toHaveText(coordinate(a));
  await expect(status(page, one)).toHaveText(NOT_PLACED);

  await cell(page, b).click();
  await expect(cell(page, b)).toHaveAccessibleName(/doorgestreept$/);

  const tick = card(page, two).getByRole("checkbox").first();
  await tick.check();
  await expect(tick).toBeChecked();

  await page.getByRole("button", { name: CLEAR, exact: true }).click();
  await expect(status(page, two)).toHaveText(NOT_PLACED);
  await expect(cell(page, b)).not.toHaveAccessibleName(/doorgestreept$/);
  await expect(tick).toBeChecked();
});

test("UI-BLOCKED-CLICK: op de startpagina geeft een klik op een cel met een blokkerend object 'Op dit object kan niemand staan.', zet niemand neer en laat de gekozen persoon gekozen", async ({ page }) => {
  const dates = await windowDates(page);
  let day = "";
  let blockedAt: Cell | undefined;
  let puzzle: Puzzle | undefined;
  for (const date of dates) {
    const candidate = await puzzleOn(page, date);
    blockedAt = blockedCells(candidate)[0];
    if (blockedAt !== undefined) {
      day = date;
      puzzle = candidate;
      break;
    }
  }
  if (blockedAt === undefined || puzzle === undefined) throw new Error("geen enkele puzzel van het venster heeft een blokkerend object");
  await openFromPage(page, day);
  const name = puzzle.persons[0]?.name ?? "";
  await person(page, name).click();
  await cell(page, blockedAt).click();
  await expect(message(page)).toHaveText("Op dit object kan niemand staan.");
  await expect(person(page, name)).toHaveAttribute("aria-pressed", "true");
  await expect(status(page, name)).toHaveText(NOT_PLACED);
  await expect(cell(page, blockedAt)).toHaveAccessibleName(/hier kan niemand staan$/);
});

test("UI-DIM: op de startpagina maakt een geplaatste persoon de andere cellen van zijn rij en kolom 'rij of kolom bezet', en de legenda verklaart het", async ({ page }) => {
  const [first] = await windowDates(page);
  const puzzle = await openFromPage(page, first ?? "");
  const name = puzzle.persons[0]?.name ?? "";
  const at = freeCells(puzzle)[0] ?? [0, 0];
  await person(page, name).click();
  await cell(page, at).click();
  for (let r = 0; r < puzzle.size; r += 1) {
    for (let c = 0; c < puzzle.size; c += 1) {
      if (r === at[0] && c === at[1]) continue;
      const shared = r === at[0] || c === at[1];
      const matcher = /rij of kolom bezet/;
      if (shared) await expect(cell(page, [r, c])).toHaveAccessibleName(matcher);
      else await expect(cell(page, [r, c])).not.toHaveAccessibleName(matcher);
    }
  }
  await expect(page.getByText("Rij of kolom al bezet", { exact: true })).toBeVisible();
});

// --- UI-SAVE: voortgang per datum --------------------------------------------------------------

test("UI-SAVE: plaatsing, doorstreping en vinkje van de puzzel van de dag staan na herladen er nog, en 'Wis het bord' wist plaatsing en doorstreping blijvend maar laat het vinkje staan", async ({ page }) => {
  const dates = await windowDates(page);
  const puzzle = await openFromPage(page, dates[0] ?? "");
  const [one, two] = puzzle.persons.map(({ name }) => name);
  const [a, b, c] = freeCells(puzzle);
  if (one === undefined || two === undefined || a === undefined || b === undefined || c === undefined) throw new Error("te weinig personen of cellen");
  await person(page, one).click();
  await cell(page, a).click();
  await person(page, two).click();
  await cell(page, b).click();
  await cell(page, c).click();
  const tick = card(page, one).getByRole("checkbox").first();
  await tick.check();

  await page.reload();
  await expect(status(page, one)).toHaveText(coordinate(a));
  await expect(status(page, two)).toHaveText(coordinate(b));
  await expect(cell(page, c)).toHaveAccessibleName(/doorgestreept$/);
  await expect(tick).toBeChecked();

  await page.getByRole("button", { name: CLEAR, exact: true }).click();
  await page.reload();
  await expect(status(page, one)).toHaveText(NOT_PLACED);
  await expect(status(page, two)).toHaveText(NOT_PLACED);
  await expect(cell(page, c)).not.toHaveAccessibleName(/doorgestreept$/);
  await expect(tick).toBeChecked();
});

test("UI-SAVE: de voortgang van de ene dag raakt die van een andere dag niet: plaatsing, doorstreping en vinkje van de eerste dag zijn op de tweede dag weg en komen op de eerste terug; die van de tweede dag blijft ook bewaard", async ({ page }) => {
  const dates = await windowDates(page);
  const [d0, d1] = [dates[0] ?? "", dates[1] ?? ""];
  const p0 = await openFromPage(page, d0);
  const [name0] = p0.persons.map(({ name }) => name);
  const [a0, b0] = freeCells(p0);
  if (name0 === undefined || a0 === undefined || b0 === undefined) throw new Error("geen personen of cellen");
  await person(page, name0).click();
  await cell(page, a0).click();
  await cell(page, b0).click();
  const tick0 = card(page, name0).getByRole("checkbox").first();
  await tick0.check();

  const p1 = await openFromPage(page, d1);
  await page.reload();
  await expect(page.getByText(NOT_PLACED)).toHaveCount(p1.persons.length);
  await expect(page.getByRole("checkbox", { checked: true })).toHaveCount(0);
  await expect(page.getByRole("button", { name: /doorgestreept$/ })).toHaveCount(0);
  const name1 = p1.persons[1]?.name ?? "";
  const a1 = freeCells(p1)[2] ?? [0, 0];
  await person(page, name1).click();
  await cell(page, a1).click();

  await openFromPage(page, d0);
  await expect(status(page, name0)).toHaveText(coordinate(a0));
  await expect(cell(page, b0)).toHaveAccessibleName(/doorgestreept$/);
  await expect(tick0).toBeChecked();
  await expect(page.getByText(NOT_PLACED)).toHaveCount(p0.persons.length - 1);

  await openFromPage(page, d1);
  await expect(status(page, name1)).toHaveText(coordinate(a1));
  await expect(page.getByText(NOT_PLACED)).toHaveCount(p1.persons.length - 1);
});

test("UI-SAVE: de voortgang van een dag blijft onbeperkt bewaard: na een bezoek buiten het venster en op de laatste dag van het venster zijn de bewaarde gegevens ongewijzigd en komt de voortgang op de eerste dag terug", async ({ page }) => {
  const dates = await windowDates(page);
  const d0 = dates[0] ?? "";
  const puzzle = await openFromPage(page, d0);
  const name = puzzle.persons[0]?.name ?? "";
  const at = freeCells(puzzle)[0] ?? [0, 0];
  await person(page, name).click();
  await cell(page, at).click();
  await expect(status(page, name)).toHaveText(coordinate(at));
  const saved = await storage(page);
  expect(Object.keys(saved).length).toBeGreaterThanOrEqual(1);

  await page.clock.setFixedTime(new Date("2100-01-01T12:00:00Z"));
  await page.reload();
  await expect(page.getByText("Er is nog geen puzzel voor vandaag.", { exact: true })).toBeVisible();
  expect(await storage(page)).toEqual(saved);

  await openFromPage(page, dates[29] ?? "");
  expect(await storage(page)).toEqual(saved);

  await openFromPage(page, d0);
  await expect(status(page, name)).toHaveText(coordinate(at));
});

test("UI-SAVE: 'Opgelost' van de ene dag vergrendelt een andere dag niet, en de opgeloste dag blijft vergrendeld met zijn melding", async ({ page }) => {
  const dates = await windowDates(page);
  const [d0, d1] = [dates[0] ?? "", dates[1] ?? ""];
  const { solution } = await openOn(page, d0);
  await placeAll(page, solution.placements);
  await page.getByRole("button", { name: CHECK, exact: true }).click();
  await expect(message(page)).toHaveText(/^Opgelost\. /);

  const p1 = await openFromPage(page, d1);
  await expect(message(page)).toHaveText("");
  const name = p1.persons[0]?.name ?? "";
  const at = freeCells(p1)[0] ?? [0, 0];
  await person(page, name).click();
  await cell(page, at).click();
  await expect(status(page, name)).toHaveText(coordinate(at));

  await openFromPage(page, d0);
  await expect(message(page)).toHaveText(/^Opgelost\. /);
  await page.getByRole("button", { name: CLEAR, exact: true }).click();
  for (const [who, place] of Object.entries(solution.placements)) await expect(status(page, who)).toHaveText(coordinate(place));
});

test.describe("beschadigde of vreemde opgeslagen gegevens", () => {
  test("UI-SAVE: gegevens die geen JSON zijn, een onbekende persoon of 'opgelost' bij een onvolledige plaatsing worden genegeerd: leeg bord, niet vergrendeld, geen foutmelding, geen paginafout; geldige gegevens worden wel overgenomen (V63)", async ({ page }) => {
    const problems = collectErrors(page);
    const dates = await windowDates(page);
    const day = dates[0] ?? "";
    const puzzle = await openFromPage(page, day);
    const key = progressKey(dailyTitle(day));
    const at = freeCells(puzzle)[0] ?? [0, 0];
    const name = puzzle.persons[0]?.name ?? "";
    const state = clickCell(puzzle, togglePerson(puzzle, initialPlayState(), name), at);
    const valid = JSON.parse(serializeProgress(puzzle, state)) as Record<string, unknown>;

    const cases: Array<[what: string, text: string, restored: boolean]> = [
      ["geldige gegevens", JSON.stringify(valid), true],
      ["geen JSON", "dit is geen json {", false],
      ["een onbekende persoon", JSON.stringify({ ...valid, placements: { Niemand: [0, 0] } }), false],
      ["opgelost bij een onvolledige plaatsing", JSON.stringify({ ...valid, solved: true }), false],
    ];
    for (const [what, text, restored] of cases) {
      await page.evaluate(([storageKey, value]) => window.localStorage.setItem(storageKey, value), [key, text] as const);
      await page.reload();
      if (restored) {
        await expect(status(page, name), what).toHaveText(coordinate(at));
      } else {
        await expect(page.getByText(NOT_PLACED), what).toHaveCount(puzzle.persons.length);
        await expect(page.locator(".board .chip"), what).toHaveCount(0);
        await expect(message(page), what).toHaveText("");
        await person(page, name).click();
        await expect(person(page, name), what).toHaveAttribute("aria-pressed", "true");
      }
    }
    expect(problems).toEqual([]);
  });
});

test.describe("opslag die niet werkt", () => {
  test("UI-SAVE: werkt de opslag van de browser niet (elke aanroep gooit een fout), dan is de puzzel van de dag gewoon speelbaar en op te lossen, zonder foutmelding of paginafout", async ({ page }) => {
    const problems = collectErrors(page);
    await page.addInitScript(() => {
      const fail = (): never => {
        throw new DOMException("opslag staat uit", "SecurityError");
      };
      Storage.prototype.getItem = fail;
      Storage.prototype.setItem = fail;
      Storage.prototype.removeItem = fail;
    });
    const dates = await windowDates(page);
    const { solution } = await openOn(page, dates[0] ?? "");
    await placeAll(page, solution.placements);
    await page.getByRole("button", { name: CHECK, exact: true }).click();
    await expect(message(page)).toHaveText(/^Opgelost\. /);
    expect(problems).toEqual([]);
  });
});

test("UI-SAVE: de voortgang van de puzzel van de dag en die van een testpuzzel raken elkaar niet", async ({ page }) => {
  const dates = await windowDates(page);
  const puzzle = await openFromPage(page, dates[0] ?? "");
  const name = puzzle.persons[0]?.name ?? "";
  const at = freeCells(puzzle)[0] ?? [0, 0];
  await person(page, name).click();
  await cell(page, at).click();

  await openTestPuzzle(page, "landhuis-6x6");
  await expect(page.getByText(NOT_PLACED)).toHaveCount(6);
  await person(page, "Sophie").click();
  await cell(page, [1, 2]).click();
  await expect(status(page, "Sophie")).toHaveText(coordinate([1, 2]));

  await openFromPage(page, dates[0] ?? "");
  await expect(status(page, name)).toHaveText(coordinate(at));
  await expect(page.getByText(NOT_PLACED)).toHaveCount(puzzle.persons.length - 1);

  await openTestPuzzle(page, "landhuis-6x6");
  await expect(status(page, "Sophie")).toHaveText(coordinate([1, 2]));
  await expect(page.getByText(NOT_PLACED)).toHaveCount(5);
});

// --- UI-MOBILE, UI-A11Y ------------------------------------------------------------------------

test("UI-MOBILE: op elk scherm staan sitenaam en kop boven het bord, en op de startpagina met de lijst scrolt de pagina niet horizontaal", async ({ page }) => {
  const [first] = await windowDates(page);
  await openFromPage(page, first ?? "");
  const [nameBox, titleBox, boardBox] = await Promise.all([
    page.getByText(SITE_NAME, { exact: true }).boundingBox(),
    page.getByRole("heading", { level: 1 }).boundingBox(),
    page.locator(".board-section").boundingBox(),
  ]);
  if (nameBox === null || titleBox === null || boardBox === null) throw new Error("geen sitenaam, kop of bord");
  expect(nameBox.y + nameBox.height).toBeLessThanOrEqual(boardBox.y);
  expect(titleBox.y + titleBox.height).toBeLessThanOrEqual(boardBox.y);
  const width = page.viewportSize()?.width ?? 0;
  const scrollWidth = await page.evaluate(() => Math.max(document.documentElement.scrollWidth, document.body.scrollWidth));
  expect(scrollWidth).toBeLessThanOrEqual(width);
});

test("UI-MOBILE: de startpagina buiten het venster scrolt niet horizontaal", async ({ page }) => {
  await page.clock.setFixedTime(new Date("2100-01-01T12:00:00Z"));
  await page.goto("/");
  await expect(page.getByText("Er is nog geen puzzel voor vandaag.", { exact: true })).toBeVisible();
  const width = page.viewportSize()?.width ?? 0;
  expect(await page.evaluate(() => Math.max(document.documentElement.scrollWidth, document.body.scrollWidth))).toBeLessThanOrEqual(width);
});

test.describe("zonder JavaScript (opmaak)", () => {
  test.use({ javaScriptEnabled: false });

  test("UI-MOBILE: de startpagina zonder JavaScript scrolt niet horizontaal", async ({ page }) => {
    await page.goto("/");
    await expect(page.getByText("Zet JavaScript aan om de puzzel te spelen.", { exact: true })).toBeVisible();
    const width = page.viewportSize()?.width ?? 0;
    expect(await page.evaluate(() => Math.max(document.documentElement.scrollWidth, document.body.scrollWidth))).toBeLessThanOrEqual(width);
  });
});

test("UI-KEYS: op de startpagina is het bord één tabstop en verplaatsen de pijltjestoetsen de focus tussen de cellen, tot aan de rand", async ({ page }) => {
  const [first] = await windowDates(page);
  await openFromPage(page, first ?? "");
  await expect(page.locator('.board .cell[tabindex="0"]')).toHaveCount(1);
  await page.locator('.board .cell[tabindex="0"]').focus();
  const focused = async (): Promise<string> => page.evaluate(() => `${document.activeElement?.getAttribute("data-row")},${document.activeElement?.getAttribute("data-col")}`);
  const start = (await focused()).split(",").map(Number) as [number, number];
  await page.keyboard.press("ArrowRight");
  expect(await focused()).toBe(`${start[0]},${Math.min(start[1] + 1, 5)}`);
  for (let step = 0; step < 8; step += 1) await page.keyboard.press("ArrowRight");
  expect((await focused()).split(",")[1]).toBe("5");
  for (let step = 0; step < 8; step += 1) await page.keyboard.press("ArrowDown");
  expect(await focused()).toBe("5,5");
});

// --- UI-RULES, UI-KEYS, UI-DAILY: de link naar de spelregels op de startpagina zonder puzzel -----

/**
 * UI-RULES, UI-KEYS, UI-DAILY (besluit V76 en besluit van de mens bij F6b): in de kop staat naast de
 * links van de graadkiezer (UI-LEVEL) precies één link, "Spelregels", naast of onder de h1, zonder
 * overlap; de sitenaam is geen link. Met Tab is hij te bereiken en met Enter open je de spelregels.
 */
async function expectRulesLinkInHeader(page: Page): Promise<void> {
  const header = page.getByRole("banner");
  await expect(header.getByRole("link")).toHaveText(["Makkelijk", "Gemiddeld", "Spelregels"]);
  const rules = header.getByRole("link", { name: "Spelregels", exact: true });
  await expect(rules).toBeVisible();
  await expect(page.getByRole("link", { name: SITE_NAME })).toHaveCount(0);
  const heading = header.getByRole("heading", { level: 1 });
  await expect(heading).toHaveText(SITE_NAME);
  expect(await heading.evaluate((element) => element.querySelector("a") === null && element.closest("a") === null)).toBe(true);
  const [headingBox, linkBox] = await Promise.all([heading.boundingBox(), rules.boundingBox()]);
  if (headingBox === null || linkBox === null) throw new Error("geen kop of link");
  // Smal staat de link onder de kop, breed ernaast (net als op het speelscherm): ze overlappen nooit.
  const apart = linkBox.y >= headingBox.y + headingBox.height || linkBox.x >= headingBox.x + headingBox.width || linkBox.x + linkBox.width <= headingBox.x;
  expect(apart, "de link overlapt de kop").toBe(true);

  // Toetsenbord: de link is de eerste tabstop na de graadkiezer en Enter opent de spelregels.
  for (let presses = 0; presses < 3; presses++) await page.keyboard.press("Tab");
  await expect(rules).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(/\/spelregels\/$/);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Spelregels");
}

test("UI-RULES: buiten het venster staat in de kop naast de graadkiezer precies één link, 'Spelregels', naast of onder de kop, de sitenaam is geen link en de link is met Tab en Enter te gebruiken", async ({ page }) => {
  await page.clock.setFixedTime(new Date("2100-01-01T12:00:00Z"));
  await page.goto("/");
  await expect(page.getByText("Er is nog geen puzzel voor vandaag.", { exact: true })).toBeVisible();
  await expectRulesLinkInHeader(page);
});

test("UI-RULES: buiten het venster staat de link boven de melding 'Er is nog geen puzzel voor vandaag.' en geen enkel verzoek van de pagina gaat naar een andere herkomst", async ({ page }) => {
  const requests: string[] = [];
  page.on("request", (request) => requests.push(request.url()));
  await page.clock.setFixedTime(new Date("2100-01-01T12:00:00Z"));
  await page.goto("/", { waitUntil: "networkidle" });
  const [linkBox, noteBox] = await Promise.all([
    page.getByRole("banner").getByRole("link", { name: "Spelregels", exact: true }).boundingBox(),
    page.getByText("Er is nog geen puzzel voor vandaag.", { exact: true }).boundingBox(),
  ]);
  if (linkBox === null || noteBox === null) throw new Error("geen link of melding");
  expect(linkBox.y + linkBox.height).toBeLessThanOrEqual(noteBox.y);
  const origin = new URL(page.url()).origin;
  expect(requests.filter((url) => !url.startsWith("data:") && new URL(url).origin !== origin && !target.isToolbarRequest(url))).toEqual([]);
});

test.describe("zonder JavaScript (de link naar de spelregels)", () => {
  test.use({ javaScriptEnabled: false });

  test("UI-RULES: zonder JavaScript staat in de kop naast de graadkiezer precies één link, 'Spelregels', naast of onder de kop, de sitenaam is geen link en de link is met Tab en Enter te gebruiken", async ({ page }) => {
    await page.goto("/");
    await expect(page.getByText("Zet JavaScript aan om de puzzel te spelen.", { exact: true })).toBeVisible();
    await expectRulesLinkInHeader(page);
  });
});
