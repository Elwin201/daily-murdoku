import { seedOfDate } from "../src/daily-seed.js";
import { parsePuzzle, serializePuzzle, type Cell, type Puzzle } from "../src/model/puzzle.js";
import { serializeSolution } from "../src/model/solution.js";
import { generate } from "../src/publish/generate.js";
import { renderMediumPage } from "../src/site.js";
import { amsterdamDate, dailyTitle } from "../src/ui/daily-date.js";
import { clickCell, initialPlayState, isBlocked, togglePerson } from "../src/ui/play-state.js";
import { dailyProgressKey, serializeProgress } from "../src/ui/saved-progress.js";
import { expect, test, type Page } from "./fixtures.js";

/*
 * De gemiddelde puzzel van vandaag op de pagina gemiddeld/ (story #147; spec UI-DAILY, UI-HEAD,
 * UI-SAVE, UI-RULES, UI-BUILD, G-2, G-4; besluit V86), op de echte gebouwde site. De pagina werkt
 * als de startpagina (e2e/puzzel-van-de-dag.spec.ts), met de puzzels van haar eigen graad; deze
 * tests gaan over wat er anders is. De datums komen uit het venster op de pagina zelf.
 */

const MEDIUM = "/gemiddeld/";
const SITE_NAME = "Daily Murdoku";
const CHECK = "Controleer oplossing";
const PREVIEW_BUTTONS = ["Toon oplossing (alleen preview)", "Begin opnieuw (alleen preview)"];

const coordinate = ([row, col]: Cell): string => `Rij ${row + 1}, kolom ${col + 1}`;
const cell = (page: Page, at: Cell) => page.getByRole("button", { name: new RegExp(`^${coordinate(at)},`) });
const person = (page: Page, name: string) => page.getByRole("button", { name, exact: true });
const status = (page: Page, name: string) =>
  page
    .getByRole("listitem")
    .filter({ has: page.getByRole("heading", { level: 3, name, exact: true }) })
    .locator(".person-status");

/** De puzzels van de dag op de pagina `path`, per datum, uit de HTML die de build schreef. */
async function dailyData(page: Page, path: string): Promise<Record<string, unknown>> {
  const html = await (await page.request.get(path)).text();
  const data = /<script type="application\/json" id="daily-puzzles">([\s\S]*?)<\/script>/.exec(html)?.[1];
  if (data === undefined) throw new Error(`${path} heeft geen #daily-puzzles`);
  return JSON.parse(data) as Record<string, unknown>;
}

function parsed(data: unknown): Puzzle {
  const result = parsePuzzle(JSON.stringify(data));
  if (!result.ok) throw new Error("een puzzel op de pagina is niet in te lezen");
  return result.value;
}

/** Een moment midden op de Amsterdamse dag `date`. */
const noon = (date: string): Date => new Date(`${date}T11:00:00Z`);

/** De tweede datum van het venster: binnen het venster, ook als de Amsterdamse dag tijdens de tests wisselt. */
async function someDate(page: Page): Promise<string> {
  return Object.keys(await dailyData(page, MEDIUM))[1] ?? "";
}

/** De eerste vrije cellen van een puzzel, in leesvolgorde. */
function freeCells(puzzle: Puzzle): Cell[] {
  return puzzle.roomGrid.flatMap((row, r) => row.map((_, c): Cell => [r, c])).filter((at) => !isBlocked(puzzle, at));
}

async function expectRulesLink(page: Page): Promise<void> {
  const rules = page.getByRole("banner").getByRole("link", { name: "Spelregels", exact: true });
  await expect(rules).toHaveAttribute("href", "../spelregels/");
  await rules.click();
  await expect(page).toHaveURL(/\/spelregels\/$/);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Spelregels");
}

test('UI-DAILY: gemiddeld/ toont de gemiddelde puzzel van vandaag: sitenaam, kop, graad "Gemiddeld", "6 × 6", de documenttitel met de graad, bord, dossier en knoppen, zonder de knoppen van de preview en zonder lijst met testpuzzels (UI-HEAD, UI-HINT, UI-PREVIEW, UI-INDEX)', async ({ page }) => {
  const date = await someDate(page);
  await page.clock.setFixedTime(noon(date));
  await page.goto(MEDIUM);
  const header = page.getByRole("banner");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(dailyTitle(date));
  await expect(page).toHaveTitle(`${dailyTitle(date)} · Gemiddeld · ${SITE_NAME}`);
  await expect(header.getByText(SITE_NAME, { exact: true })).toBeVisible();
  // De graad en de rastergrootte naast de titel; de graadkiezer noemt de graad ook (UI-LEVEL).
  for (const text of ["Gemiddeld", "6 × 6"]) await expect(header.locator(".puzzle-meta").getByText(text, { exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: /^Rij \d+, kolom \d+,/ })).toHaveCount(36);
  await expect(page.locator("li.person-card")).toHaveCount(6);
  for (const name of [CHECK, "Wis het bord", "Geef een hint"]) await expect(page.getByRole("button", { name, exact: true })).toBeVisible();
  for (const name of PREVIEW_BUTTONS) await expect(page.getByRole("button", { name })).toHaveCount(0);
  await expect(page.locator(".test-puzzles, #solution-data, #puzzle-data")).toHaveCount(0);
  // De enige links: de graadkiezer (UI-LEVEL) en de spelregels (UI-RULES).
  await expect(page.getByRole("link")).toHaveText(["Makkelijk", "Gemiddeld", "Spelregels"]);
  await expectRulesLink(page);
});

test("UI-DAILY: met de echte klok toont gemiddeld/ de puzzel van de Amsterdamse datum van nu (G-2)", async ({ page }) => {
  const before = amsterdamDate(new Date());
  await page.goto(MEDIUM);
  const after = amsterdamDate(new Date());
  // Valt middernacht tijdens het laden, dan mag het een van beide datums zijn.
  const title = await page.getByRole("heading", { level: 1 }).textContent();
  expect([dailyTitle(before), dailyTitle(after)]).toContain(title);
});

test("UI-DAILY: gemiddeld/ en de startpagina hebben hetzelfde venster van 30 datums, elk met puzzels van de eigen graad, en geen puzzel staat op beide (besluit V86)", async ({ page }) => {
  const [easy, medium] = [await dailyData(page, "/"), await dailyData(page, MEDIUM)];
  expect(Object.keys(medium)).toHaveLength(30);
  expect(Object.keys(medium)).toEqual(Object.keys(easy));
  for (const [date, puzzle] of Object.entries(medium)) {
    expect(parsed(puzzle).difficulty, date).toBe("gemiddeld");
    expect(parsed(easy[date]).difficulty, date).toBe("makkelijk");
    // Een eigen seed per graad: een ander bord, dus de makkelijke puzzel verraadt niets (G-2).
    expect(JSON.stringify(parsed(puzzle).roomGrid) + JSON.stringify(parsed(puzzle).objects), date).not.toBe(
      JSON.stringify(parsed(easy[date]).roomGrid) + JSON.stringify(parsed(easy[date]).objects),
    );
  }
});

test("G-4: de gebouwde pagina gemiddeld/ bestaat uit de vaste pagina en 30 puzzels in het gesloten puzzelformaat, en verder niets: geen oplossing en geen stappenlog (G-5, UI-HINT)", async ({ page }) => {
  const html = await (await page.request.get(MEDIUM)).text();
  // Zonder de regel met de puzzels is het letterlijk de pagina zonder puzzels: niets anders hangt van een puzzel af.
  const withoutData = html.replace(/\n *<script type="application\/json" id="daily-puzzles">[\s\S]*?<\/script>(?=\n)/, "");
  expect(withoutData === renderMediumPage(), "de pagina zonder de gegevens is de vaste pagina").toBe(true);
  // parsePuzzle weigert elk veld buiten §6.5 (G-5), dus een oplossing of een stappenlog kan niet meelopen.
  const data = await dailyData(page, MEDIUM);
  for (const [date, puzzle] of Object.entries(data)) expect(JSON.stringify(puzzle, null, 2), date).toBe(serializePuzzle(parsed(puzzle)));
  expect(html).not.toMatch(/placements|solution|struck|"steps"|"kind":|candidates/);
});

test('G-4: de puzzel op gemiddeld/ is die van generate("daily-murdoku:gemiddeld:" + datum, "gemiddeld"), zijn oplossing staat niet op de pagina, en met die oplossing begint de melding met "Opgelost." (G-1, G-2, UI-CHECK)', async ({ page }) => {
  // De echte generator doet over een gemiddelde puzzel mediaan 3 en hoogstens zo'n 20 seconden.
  test.setTimeout(180_000);
  const date = await someDate(page);
  expect(seedOfDate(date, "gemiddeld")).toBe(`daily-murdoku:gemiddeld:${date}`);
  const { puzzle, solution } = generate(seedOfDate(date, "gemiddeld"), "gemiddeld");
  await page.clock.setFixedTime(noon(date));
  await page.goto(MEDIUM);
  expect(serializePuzzle(parsed((await dailyData(page, MEDIUM))[date]))).toBe(serializePuzzle(puzzle));
  const html = await (await page.request.get(MEDIUM)).text();
  for (const form of [serializeSolution(solution), JSON.stringify(solution.placements), JSON.stringify(Object.values(solution.placements))]) {
    expect(html.includes(form), "de oplossing staat op de pagina").toBe(false);
  }
  for (const [name, at] of Object.entries(solution.placements)) {
    await person(page, name).click();
    await cell(page, at).click();
    await expect(status(page, name)).toHaveText(coordinate(at));
  }
  await page.getByRole("button", { name: CHECK, exact: true }).click();
  await expect(page.getByRole("status")).toHaveText(/^Opgelost\. /);
});

test('UI-DAILY: valt de datum buiten het venster, dan is op gemiddeld/ de kop "Daily Murdoku", staat er "Er is nog geen puzzel voor vandaag." en linkt de pagina naar de spelregels, zonder bord of lijst (UI-RULES, UI-INDEX)', async ({ page }) => {
  await page.clock.setFixedTime(new Date("2100-01-01T12:00:00Z"));
  await page.goto(MEDIUM);
  await expect(page.getByText("Er is nog geen puzzel voor vandaag.", { exact: true })).toBeVisible();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(SITE_NAME);
  await expect(page.getByText(SITE_NAME, { exact: true })).toHaveCount(1);
  await expect(page).toHaveTitle(SITE_NAME);
  await expect(page.locator(".board, .dossier, .test-puzzles")).toHaveCount(0);
  await expect(page.getByRole("button")).toHaveCount(0);
  await expectRulesLink(page);
});

test.describe("zonder JavaScript", () => {
  test.use({ javaScriptEnabled: false });

  test('UI-DAILY: zonder JavaScript staat er op gemiddeld/ "Zet JavaScript aan om de puzzel te spelen.", met kop en documenttitel "Daily Murdoku" en de link naar de spelregels, zonder bord of lijst (UI-RULES, UI-INDEX)', async ({ page }) => {
    await page.goto(MEDIUM);
    await expect(page.getByText("Zet JavaScript aan om de puzzel te spelen.", { exact: true })).toBeVisible();
    await expect(page.getByRole("heading", { level: 1 })).toHaveText(SITE_NAME);
    await expect(page).toHaveTitle(SITE_NAME);
    await expect(page.locator(".board, .dossier, .test-puzzles")).toHaveCount(0);
    await expectRulesLink(page);
  });
});

test("UI-SAVE: voortgang van de makkelijke puzzel van vóór de invoering van gemiddeld blijft staan, en de voortgang van de twee graden van één datum raakt elkaar niet (besluit V86)", async ({ page }) => {
  const date = await someDate(page);
  const easy = parsed((await dailyData(page, "/"))[date]);
  const medium = parsed((await dailyData(page, MEDIUM))[date]);
  await page.clock.setFixedTime(noon(date));

  // Wat de vorige versie van de site bewaarde: onder deze sleutel, letterlijk.
  const [easyName, easyAt] = [easy.persons[0]?.name ?? "", freeCells(easy)[0] ?? ([0, 0] as Cell)];
  const saved = serializeProgress(easy, clickCell(easy, togglePerson(easy, initialPlayState(), easyName), easyAt));
  const easyKey = `murdoku-voortgang:${dailyTitle(date)}`;
  const stored = (key: string) => page.evaluate((storageKey) => window.localStorage.getItem(storageKey), key);
  await page.goto(MEDIUM);
  await page.evaluate(([key, value]) => window.localStorage.setItem(key, value), [easyKey, saved] as const);

  // Plaatsen en doorstrepen op gemiddeld/: de makkelijke puzzel verandert niet.
  await page.reload();
  await expect(page.locator(".board .chip")).toHaveCount(0);
  const mediumName = medium.persons[1]?.name ?? "";
  const [, mediumAt, crossedAt] = freeCells(medium);
  if (mediumAt === undefined || crossedAt === undefined) throw new Error("te weinig vrije cellen");
  await person(page, mediumName).click();
  await cell(page, mediumAt).click();
  await cell(page, crossedAt).click();
  await expect(status(page, mediumName)).toHaveText(coordinate(mediumAt));
  expect(await stored(easyKey)).toBe(saved);
  const mediumKey = dailyProgressKey(dailyTitle(date), "gemiddeld");
  const mediumSaved = await stored(mediumKey);
  expect(mediumSaved).not.toBeNull();

  // En omgekeerd: op de startpagina staat de bewaarde persoon er nog; een stap daar laat gemiddeld met rust.
  await page.goto("/");
  await expect(status(page, easyName)).toHaveText(coordinate(easyAt));
  await expect(page.locator(".board .chip")).toHaveCount(1);
  await page.getByRole("button", { name: "Wis het bord", exact: true }).click();
  await expect(page.locator(".board .chip")).toHaveCount(0);
  expect(await stored(mediumKey)).toBe(mediumSaved);
  await page.goto(MEDIUM);
  await expect(status(page, mediumName)).toHaveText(coordinate(mediumAt));
  await expect(cell(page, crossedAt)).toHaveAccessibleName(/doorgestreept$/);
});
