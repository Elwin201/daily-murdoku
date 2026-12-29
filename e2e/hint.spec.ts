import { parsePuzzle, type Cell, type Puzzle } from "../src/model/puzzle.js";
import { MEDIUM_PREVIEW_SEEDS, PREVIEW_SEEDS, TEST_SEEDS } from "../src/generated-test-puzzles.js";
import { hintText } from "../src/ui/hint.js";
import { prepareHint } from "../src/ui/hint-choice.js";
import { expect, test, type Page } from "./fixtures.js";
import { GOLDEN_NAMES, openTestPuzzle, testPuzzleUrl, testSeedUrl } from "./testpuzzels.js";

/*
 * De hint op het speelscherm in een echte browser (spec §9.4: UI-HINT, UI-MESSAGE, UI-LOCK,
 * UI-SAVE, UI-KEYS, UI-MOBILE; besluit V87). De keuze, de teksten, de niveaus en de reeks hebben
 * unit-tests (src/ui/hint-choice.test.ts, src/ui/hint.test.ts, src/ui/play-hint.test.ts); deze tests
 * bewijzen dat de knop op de pagina staat, dat de pagina de hint op tijd en zelf berekent en dat
 * hij als melding in de statusregio staat. De tests draaien in de twee viewports van UI-MOBILE.
 */

const LANDHUIS = "landhuis-6x6";
const VILLA = "villa-6x6";
const HINT = "Geef een hint";
const CHECK = "Controleer oplossing";
const CLEAR = "Wis het bord";
const SHOW_SOLUTION = "Toon oplossing (alleen preview)";
const RESTART = "Begin opnieuw (alleen preview)";
/** De drie niveaus van de eerste hint op een leeg bord van landhuis-6x6. */
const FIRST_HINT = 'Hint: kijk naar de clue "Zat in een fauteuil." bij Lucas. Daarmee weet je waar Lucas stond.';
const SECOND_LEVEL = `${FIRST_HINT} Lucas stond in rij 5.`;
const THIRD_LEVEL = `${FIRST_HINT} Lucas stond op Rij 5, kolom 2.`;

/** De oplossing van landhuis-6x6 (src/fixtures/golden/landhuis-6x6.solution.json). */
const LANDHUIS_SOLUTION = { Henk: [0, 5], Sophie: [1, 2], Julia: [2, 3], Pieter: [3, 4], Lucas: [4, 1], Lotte: [5, 0] } satisfies Record<string, Cell>;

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

async function placeAll(page: Page, placements: Record<string, Cell>): Promise<void> {
  for (const [name, at] of Object.entries(placements)) {
    await button(page, name).click();
    await cell(page, at).click();
    await expect(cell(page, at)).toHaveAccessibleName(new RegExp(`, ${name}(,|$)`));
  }
}

/** De toegankelijke namen van alle cellen: wie waar staat en wat is doorgestreept. */
async function boardNames(page: Page): Promise<string[]> {
  return page.locator(".board .cell").evaluateAll((cells) => cells.map((element) => element.getAttribute("aria-label") ?? ""));
}

/** Alles wat de pagina in de opslag van de browser heeft gezet. */
async function storage(page: Page): Promise<Record<string, string>> {
  return page.evaluate(() => Object.fromEntries(Object.entries(window.localStorage)));
}

/** De teksten van de knoppen onder het bord, in de volgorde van de pagina. */
async function toolButtons(page: Page): Promise<string[]> {
  return page.locator(".play-board > .board-tools button, .play-board > .preview-tools button").allTextContents();
}

/** Opent een testpuzzel met een klok die stilstaat: de tijd loopt alleen als de test hem vooruitzet. */
async function openWithPausedClock(page: Page, name: string): Promise<void> {
  await page.clock.install({ time: new Date("2026-12-19T12:00:00Z") });
  await openTestPuzzle(page, name);
  await page.clock.pauseAt(new Date("2026-12-19T13:00:00Z"));
}

async function expectNoHorizontalScroll(page: Page): Promise<void> {
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
}

test("UI-HINT: op een leeg bord van landhuis-6x6 toont elke klik op \"Geef een hint\" het volgende niveau, en na het laatste dat niveau opnieuw als nieuwe melding; er verandert niets op het bord, behalve de markering, en niets in de vinkjes of de keuze (niveaus, G-4, UI-MESSAGE, UI-MARK)", async ({ page }) => {
  await openTestPuzzle(page, LANDHUIS);
  const before = await boardNames(page);
  for (const text of [FIRST_HINT, SECOND_LEVEL, THIRD_LEVEL]) {
    await button(page, HINT).click();
    await expect(status(page)).toHaveText(text);
  }
  // Een live-regio wordt opnieuw voorgelezen als haar inhoud opnieuw wordt gezet.
  await status(page).evaluate((element) => {
    new MutationObserver(() => {
      element.setAttribute("data-changed", "ja");
    }).observe(element, { childList: true, characterData: true, subtree: true });
  });
  await button(page, HINT).click();
  await expect(status(page)).toHaveText(THIRD_LEVEL);
  await expect(status(page)).toHaveAttribute("data-changed", "ja");
  // UI-MARK: alleen het vak van niveau 3 zegt erbij dat Lucas er nog kan staan.
  const marked = "Rij 5, kolom 2, Bibliotheek, fauteuil";
  expect(before).toContain(marked);
  expect(await boardNames(page)).toEqual(before.map((name) => (name === marked ? `${name}, hier kan Lucas nog staan` : name)));
  await expect(page.locator('.person-select[aria-pressed="true"]')).toHaveCount(0);
  await expect(page.locator(".clue-tick:checked")).toHaveCount(0);
});

test("UI-HINT: op een leeg bord van feest-6x6 heeft een staphint twee niveaus, en daarna komt de volgende hint, die de vorige hints noemt (niveaus, reeks)", async ({ page }) => {
  await openTestPuzzle(page, "feest-6x6");
  const femke = 'Hint: kijk naar de clue "Zat op een kruk." bij Femke. Daarmee kan Femke nog op 2 vakken staan.';
  const joost = 'Hint: kijk naar de clue "Stond naast een piano." bij Joost. Daarmee en met de vorige hints kan Joost nog op 2 vakken staan.';
  for (const text of [femke, `${femke} Dat zijn: rij 1, kolom 2; rij 2, kolom 2.`, joost]) {
    await button(page, HINT).click();
    await expect(status(page)).toHaveText(text);
  }
  // UI-SAVE: de vorige hints worden niet bewaard, dus begint de reeks na herladen opnieuw.
  await page.reload();
  await button(page, HINT).click();
  await expect(status(page)).toHaveText(femke);
});

test("UI-HINT: op testpuzzel preview:4 noemt niveau 2 na tien klikken de vakken die wegvallen, en met die lange hint scrolt de pagina niet horizontaal (UI-COORD, UI-MOBILE)", async ({ page }) => {
  await page.goto(testSeedUrl("preview:4"));
  for (let click = 0; click < 10; click++) await button(page, HINT).click();
  await expect(status(page)).toHaveText(
    /Daarmee en met de vorige hints kan Victor nog op 16 vakken staan\. Deze vakken vallen af: rij 1, kolom 4 en 6; rij 2, kolom 4, 5 en 6; rij 3, kolom 6; rij 4, kolom 4, 5 en 6; rij 5, kolom 4, 5 en 6; rij 6, kolom 4, 5 en 6\.$/,
  );
  await expectNoHorizontalScroll(page);
  const width = page.viewportSize()?.width ?? 0;
  for (const box of [await status(page).boundingBox(), await button(page, HINT).boundingBox()]) {
    expect((box?.x ?? -1) >= 0 && (box?.x ?? 0) + (box?.width ?? width + 1) <= width + 0.5).toBe(true);
  }
});

test("UI-HINT: staat Henk op een verkeerd vak, dan zegt de hint dat eerst, en bij nog een klik wie (fouthint, UI-PLACE)", async ({ page }) => {
  await openTestPuzzle(page, LANDHUIS);
  await placeAll(page, { Henk: [0, 1] });
  await button(page, HINT).click();
  await expect(status(page)).toHaveText("Hint: er staat iemand op een verkeerd vak.");
  await button(page, HINT).click();
  await expect(status(page)).toHaveText("Hint: Henk staat op een verkeerd vak.");
});

test("UI-HINT: staat er een doorstreping op een vak uit de oplossing, dan zegt de hint dat eerst, en bij nog een klik welke (fouthint, UI-CROSS)", async ({ page }) => {
  await openTestPuzzle(page, LANDHUIS);
  await cell(page, [4, 1]).click();
  await button(page, HINT).click();
  await expect(status(page)).toHaveText("Hint: op een doorgestreept vak staat toch iemand.");
  await button(page, HINT).click();
  await expect(status(page)).toHaveText("Hint: haal de doorstreping op Rij 5, kolom 2 weg. Daar staat iemand.");
});

test("UI-HINT: na \"Toon oplossing\" wijst de hint naar de controle; het bord is niet vergrendeld, en de controle meldt daarna \"Opgelost.\" (keuze 3, UI-PREVIEW, UI-LOCK)", async ({ page }) => {
  await openTestPuzzle(page, LANDHUIS);
  await button(page, SHOW_SOLUTION).click();
  await button(page, HINT).click();
  await expect(status(page)).toHaveText('Hint: iedereen staat goed. Klik op "Controleer oplossing".');
  await button(page, "Henk").click();
  await expect(button(page, "Henk")).toHaveAttribute("aria-pressed", "true");
  await button(page, CHECK).click();
  await expect(status(page)).toHaveText(/^Opgelost\. /);
});

for (const [name, step] of [
  ["Lucas kiezen", (page: Page) => button(page, "Lucas").click()],
  ["een clue afvinken", (page: Page) => page.getByRole("checkbox", { name: "Stond naast een tafel." }).check()],
  ["een klik op een tafel", (page: Page) => cell(page, [0, 4]).click()],
  ['"Controleer oplossing"', (page: Page) => button(page, CHECK).click()],
] as const) {
  test(`UI-HINT: ${name} verandert het bord niet: de volgende klik geeft niveau 2 van dezelfde hint (niveaus, UI-SELECT, UI-TICK, UI-BLOCKED-CLICK, UI-CHECK)`, async ({ page }) => {
    await openTestPuzzle(page, LANDHUIS);
    await button(page, HINT).click();
    await expect(status(page)).toHaveText(FIRST_HINT);
    await step(page);
    await button(page, HINT).click();
    await expect(status(page)).toHaveText(SECOND_LEVEL);
  });
}

for (const [name, step] of [
  ["een doorstreping erbij", (page: Page) => cell(page, [3, 3]).click()],
  ['"Wis het bord"', (page: Page) => button(page, CLEAR).click()],
  ['"Begin opnieuw (alleen preview)"', (page: Page) => button(page, RESTART).click()],
  ["herladen", (page: Page) => page.reload()],
] as const) {
  test(`UI-HINT: na ${name} begint de volgende klik weer op niveau 1 (niveaus, reeks, UI-CLEAR, UI-RESTART, UI-SAVE)`, async ({ page }) => {
    await openTestPuzzle(page, LANDHUIS);
    await button(page, HINT).click();
    await button(page, HINT).click();
    await expect(status(page)).toHaveText(SECOND_LEVEL);
    await step(page);
    await button(page, HINT).click();
    await expect(status(page)).toHaveText(FIRST_HINT);
  });
}

/*
 * UI-HINT, "Rekentijd": de klik en de melding zijn één taak van de browser: wat de pagina daaraan
 * rekent, is de hele wachttijd van de speler. Alleen de klik is vertraagd, niet het openen van de
 * pagina. Daar hoort ook de voorbereiding bij, die ze doet zodra ze niets te doen heeft
 * (play-session.ts); die is klaar als een latere `requestIdleCallback` aan de beurt is.
 *
 * `ThreadTime` is de processortijd van de pagina, met de vertraging erin. Op een vrije processor is
 * dat gelijk aan de wachttijd. Anders dan de wachttijd telt ze niet mee dat andere tests op dezelfde
 * machine de processor bezet houden.
 */
async function firstHintMs(page: Page, url: string): Promise<number> {
  await page.goto(url);
  await page.evaluate(() => new Promise((resolve) => window.requestIdleCallback(resolve)));
  const session = await page.context().newCDPSession(page);
  const threadMs = async (): Promise<number> => {
    const { metrics } = await session.send("Performance.getMetrics");
    const time = metrics.find(({ name }) => name === "ThreadTime");
    if (time === undefined) throw new Error("Chromium geeft geen ThreadTime");
    return time.value * 1000;
  };
  await session.send("Performance.enable");
  await session.send("Emulation.setCPUThrottlingRate", { rate: 4 });
  const before = await threadMs();
  const text = await button(page, HINT).evaluate((hint: HTMLElement) => {
    hint.click();
    return document.querySelector(".message")?.textContent ?? "";
  });
  const ms = (await threadMs()) - before;
  await session.detach(); // Daarmee stopt ook de vertraging.
  expect(text, url).toMatch(/^(Hint: |Er is geen nieuwe hint\.$)/);
  expect(ms, url).toBeGreaterThan(0);
  return Math.round(ms);
}

for (const [group, urls] of [
  ["de golden fixtures en de puzzelsnapshots", [...GOLDEN_NAMES.map(testPuzzleUrl), ...TEST_SEEDS.filter((seed) => seed.startsWith("snapshot:")).map(testSeedUrl)]],
  ["preview:1 tot en met preview:10", PREVIEW_SEEDS.map(testSeedUrl)],
  ["preview:gemiddeld:1 tot en met preview:gemiddeld:10", MEDIUM_PREVIEW_SEEDS.map(testSeedUrl)],
] as const) {
  test(`UI-HINT: met een 4 keer vertraagde processor staat de eerste hint op een leeg bord binnen 2 seconden in de statusregio, bij ${group} (rekentijd)`, async ({ page }) => {
    test.setTimeout(60_000);
    const times: Array<[string, number]> = [];
    for (const url of urls) times.push([url, await firstHintMs(page, url)]);
    console.log(`Rekentijd van de eerste hint, 4 keer vertraagd, in ms: ${times.map(([url, ms]) => `${url.replace(/^.*\/|\.html$/g, "")} ${ms}`).join(", ")}`);
    expect(times.filter(([, ms]) => ms > 2000), JSON.stringify(times)).toEqual([]);
  });
}

test("UI-HINT: de hint verdwijnt niet vanzelf na de vaste duur, blijft bij een vinkje en verdwijnt bij een doorstreping (UI-MESSAGE, UI-TICK, UI-CROSS)", async ({ page }) => {
  await openWithPausedClock(page, LANDHUIS);
  await button(page, HINT).click();
  await expect(status(page)).toHaveText(FIRST_HINT);
  await page.clock.runFor(11_000);
  await expect(status(page)).toHaveText(FIRST_HINT);
  await page.getByRole("checkbox", { name: "Stond naast een tafel." }).check();
  await page.clock.runFor(11_000);
  await expect(status(page)).toHaveText(FIRST_HINT);
  await cell(page, [3, 3]).click();
  await expect(status(page)).toHaveText("");
});

for (const [name, step] of [
  ["kiezen", (page: Page) => button(page, "Henk").click()],
  ['"Wis het bord"', (page: Page) => button(page, CLEAR).click()],
  ['"Toon oplossing (alleen preview)"', (page: Page) => button(page, SHOW_SOLUTION).click()],
  ['"Begin opnieuw (alleen preview)"', (page: Page) => button(page, RESTART).click()],
] as const) {
  test(`UI-HINT: de hint verdwijnt bij ${name} (UI-MESSAGE)`, async ({ page }) => {
    await openTestPuzzle(page, LANDHUIS);
    await button(page, HINT).click();
    await expect(status(page)).toHaveText(FIRST_HINT);
    await step(page);
    await expect(status(page)).toHaveText("");
  });
}

test("UI-HINT: een nieuwe melding vervangt de hint, en een hint vervangt een andere melding (UI-MESSAGE, UI-BLOCKED-CLICK, UI-CHECK)", async ({ page }) => {
  await openTestPuzzle(page, LANDHUIS);
  await button(page, HINT).click();
  await cell(page, [0, 4]).click();
  await expect(status(page)).toHaveText("Op dit object kan niemand staan.");
  await placeAll(page, { ...LANDHUIS_SOLUTION, Lucas: [5, 0], Lotte: [4, 1] });
  await button(page, CHECK).click();
  await expect(status(page)).toHaveText("Dat klopt nog niet. Loop de clues nog eens na.");
  await button(page, HINT).click();
  await expect(status(page)).toHaveText("Hint: er staat iemand op een verkeerd vak.");
});

test("UI-HINT: om een hint vragen laat de keuze staan, ook bij het volgende niveau (UI-SELECT)", async ({ page }) => {
  await openTestPuzzle(page, LANDHUIS);
  await button(page, "Henk").click();
  await button(page, HINT).click();
  await expect(status(page)).toHaveText(FIRST_HINT);
  await expect(button(page, "Henk")).toHaveAttribute("aria-pressed", "true");
  await button(page, HINT).click();
  await expect(status(page)).toHaveText(SECOND_LEVEL);
  await expect(button(page, "Henk")).toHaveAttribute("aria-pressed", "true");
});

test("UI-HINT: op een vergrendeld bord doet de knop niets: \"Opgelost. …\" blijft ongewijzigd staan, zonder aankondiging (UI-LOCK)", async ({ page }) => {
  await openTestPuzzle(page, LANDHUIS);
  await placeAll(page, LANDHUIS_SOLUTION);
  await button(page, CHECK).click();
  await expect(status(page)).toHaveText(/^Opgelost\. /);
  const solved = await status(page).textContent();
  await page.locator(".announcement").evaluate((element) => {
    element.textContent = "";
  });
  await button(page, HINT).click();
  await expect(status(page)).toHaveText(solved ?? "");
  await expect(page.locator(".announcement")).toHaveText("");
});

test("UI-HINT: een hint wordt niet bewaard: de opslag is gelijk aan die van vóór de hint, en na herladen staat er geen hint (UI-SAVE)", async ({ page }) => {
  await openTestPuzzle(page, LANDHUIS);
  await cell(page, [3, 3]).click();
  const before = await storage(page);
  expect(Object.keys(before).length).toBeGreaterThan(0);
  await button(page, HINT).click();
  await expect(status(page)).toHaveText(/^Hint: /);
  expect(await storage(page)).toEqual(before);
  await page.reload();
  await expect(cell(page, [3, 3])).toHaveAccessibleName(/doorgestreept$/);
  await expect(status(page)).toHaveText("");
});

for (const [name, difficulty] of [[LANDHUIS, "makkelijk"], [VILLA, "gemiddeld"]] as const) {
  test(`UI-HINT: op de pagina van testpuzzel ${name} (${difficulty}) staan de knoppen in de volgorde van de spec, en de tabvolgorde is gelijk (UI-KEYS)`, async ({ page }) => {
    const puzzle = await openTestPuzzle(page, name);
    expect(puzzle.difficulty).toBe(difficulty);
    const order = [CHECK, HINT, "Potlood", CLEAR, SHOW_SOLUTION, RESTART];
    expect(await toolButtons(page)).toEqual(order);
    await button(page, CHECK).focus();
    for (const next of order.slice(1)) {
      await page.keyboard.press("Tab");
      await expect(button(page, next)).toBeFocused();
    }
  });
}

test("UI-HINT: op het vergrendelde bord van de opgeloste gemiddelde testpuzzel villa-6x6 doet de knop niets: \"Opgelost. …\" blijft staan, het bord verandert niet en er komt geen aankondiging (UI-LOCK, UI-MESSAGE)", async ({ page }) => {
  await openTestPuzzle(page, VILLA);
  await button(page, SHOW_SOLUTION).click();
  await button(page, CHECK).click();
  const solved = "Opgelost. Noor stond als enige met Anna in de Balzaal: Noor is de moordenaar.";
  await expect(status(page)).toHaveText(solved);
  const board = await boardNames(page);
  await page.locator(".announcement").evaluate((element) => {
    element.textContent = "";
  });
  await button(page, HINT).click();
  await expect(status(page)).toHaveText(solved);
  expect(await boardNames(page)).toEqual(board);
  await expect(page.locator(".announcement")).toHaveText("");
});

test('UI-HINT: de puzzel van de dag op de startpagina heeft "Geef een hint" tussen "Controleer oplossing" en "Potlood", en de pagina berekent de hint zelf uit de puzzel (UI-DAILY, G-4)', async ({ page }) => {
  await page.goto("/");
  const text = await page.locator("#daily-puzzles").textContent();
  const dates = Object.keys(JSON.parse(text ?? "{}") as Record<string, unknown>);
  const day = dates[0] ?? "";
  await page.clock.setFixedTime(new Date(`${day}T11:00:00Z`));
  await page.goto("/");
  const parsed = parsePuzzle(JSON.stringify((JSON.parse((await page.locator("#daily-puzzles").textContent()) ?? "{}") as Record<string, unknown>)[day]));
  if (!parsed.ok) throw new Error(`de puzzel van ${day} is niet in te lezen`);
  const puzzle: Puzzle = parsed.value;
  expect(await toolButtons(page)).toEqual([CHECK, HINT, "Potlood", CLEAR]);
  await button(page, HINT).click();
  await expect(status(page)).toHaveText(hintText(puzzle, prepareHint(puzzle).find({ placements: new Map(), crossed: new Set() }, []), 1));
  await expect(status(page)).toHaveText(/^Hint: /);
});

test("UI-KEYS: met Tab naar \"Geef een hint\" en Enter staat de hint in de statusregio (UI-A11Y)", async ({ page }) => {
  await openTestPuzzle(page, LANDHUIS);
  await button(page, CHECK).focus();
  await page.keyboard.press("Tab");
  await expect(button(page, HINT)).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(page.getByRole("status")).toHaveText(FIRST_HINT);
  await expect(button(page, HINT)).toBeFocused();
});

test("UI-MOBILE: met de knop \"Geef een hint\" en een hint in de statusregio scrolt de pagina niet horizontaal", async ({ page }) => {
  await openTestPuzzle(page, LANDHUIS);
  await button(page, HINT).click();
  await expect(status(page)).toHaveText(FIRST_HINT);
  await expectNoHorizontalScroll(page);
});
