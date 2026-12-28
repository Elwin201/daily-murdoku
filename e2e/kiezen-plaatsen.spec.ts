import type { Cell } from "../src/model/puzzle.js";
import { renderPuzzlePage } from "../src/site.js";
import { CHIP_COLOR, VICTIM_CHIP_COLOR } from "../src/ui/chip-css.js";
import { MESSAGE_DURATION_MS } from "../src/ui/play-state.js";
import { expect, target, test, type Page } from "./fixtures.js";
import { golden, openTestPuzzle, testPuzzleUrl } from "./testpuzzels.js";

/*
 * Kiezen en plaatsen in een echte browser (spec §9.4: UI-SELECT, UI-PLACE, UI-BLOCKED-CLICK;
 * UI-PREVIEW voor "Toon oplossing (alleen preview)"; UI-KEYS voor de live-regio). De
 * speltoestand zelf heeft unit-tests (src/ui/play-state.test.ts); deze tests bewijzen dat de
 * pagina van een testpuzzel er met klikken en toetsen aan gekoppeld is (src/ui/play.ts).
 *
 * De puzzel is de golden fixture feest-6x6: [1, 1] is een kruk (bezetbaar), [2, 4] een plant
 * en [3, 2] een standbeeld (blokkerend), [0, 0] heeft geen object. De tests draaien in de twee
 * viewports van UI-MOBILE, in CI tegen een lokaal geserveerde preview-build (besluit V82).
 *
 * De pagina heeft twee live-regio's (besluit van de product owner bij PR #88): de zichtbare
 * statusregio (`role="status"`) voor meldingen als "Op dit object kan niemand staan.", die na
 * een vaste duur vanzelf verdwijnen, en een visueel verborgen regio waarin plaatsen,
 * verplaatsen, verdringen en oppakken alleen voor een schermlezer worden aangekondigd.
 */
const FEEST = "feest-6x6";
const PERSONS = ["Eva", "Femke", "Joost", "Koen", "Ruben", "Tess"];
const NOT_PLACED = "Nog niet geplaatst";
const SHOW_SOLUTION = "Toon oplossing (alleen preview)";
const BLOCKED = "Op dit object kan niemand staan.";

/** UI-COORD: hoe cel `[r, c]` voor de speler heet. */
function coordinate([row, col]: Cell): string {
  return `Rij ${row + 1}, kolom ${col + 1}`;
}

/** `#RRGGBB` zoals de browser een kleur teruggeeft: `rgb(r, g, b)`. */
function rgb(hex: string): string {
  const value = Number.parseInt(hex.slice(1), 16);
  return `rgb(${value >> 16}, ${(value >> 8) & 255}, ${value & 255})`;
}

/** De knop van een cel op het bord, gevonden op het begin van haar toegankelijke naam (UI-BOARD, UI-COORD). */
function cell(page: Page, at: Cell) {
  return page.getByRole("button", { name: new RegExp(`^${coordinate(at)},`) });
}

/** De knop van een persoon in het dossier (UI-SELECT). Een cel met de persoon erop heet anders: die noemt eerst haar coördinaat. */
function person(page: Page, name: string) {
  return page.getByRole("button", { name, exact: true });
}

/** De kaart van een persoon in het dossier. */
function card(page: Page, name: string) {
  return page.getByRole("listitem").filter({ has: page.getByRole("heading", { level: 3, name, exact: true }) });
}

/** De status op de kaart van een persoon (UI-DOSSIER). */
function status(page: Page, name: string) {
  return card(page, name).locator(".person-status");
}

/** UI-KEYS: de live-regio voor plaatsingen: de enige live-regio die geen statusregio is. */
function announcer(page: Page) {
  return page.locator('[aria-live]:not([role="status"])');
}

/**
 * Opent feest-6x6 met een klok die stilstaat: de tijd loopt alleen als de test hem vooruitzet
 * (`page.clock.runFor`). Zo is te bewijzen wanneer een melding verdwijnt, zonder te wachten.
 */
async function openWithPausedClock(page: Page): Promise<void> {
  await page.clock.install({ time: new Date("2026-12-17T12:00:00Z") });
  await openTestPuzzle(page, FEEST);
  await page.clock.pauseAt(new Date("2026-12-17T13:00:00Z"));
}

/** De fiches op een cel (UI-CHIP). */
function chipsOn(page: Page, at: Cell) {
  return cell(page, at).locator(".chip");
}

/** Kiest een persoon in het dossier en zet hem op een cel. */
async function place(page: Page, name: string, at: Cell): Promise<void> {
  await person(page, name).click();
  await cell(page, at).click();
}

/** Verwacht dat precies deze personen op het bord staan, elk op zijn cel, en dat de kaarten dat tonen. */
async function expectPlaced(page: Page, placed: Record<string, Cell>): Promise<void> {
  await expect(page.locator(".board .chip")).toHaveCount(Object.keys(placed).length);
  for (const name of PERSONS) {
    const at = placed[name];
    if (at === undefined) {
      await expect(status(page, name), name).toHaveText(NOT_PLACED);
      continue;
    }
    await expect(chipsOn(page, at), `${name} op ${coordinate(at)}`).toHaveCount(1);
    await expect(chipsOn(page, at)).toHaveAccessibleName(name);
    await expect(status(page, name), name).toHaveText(coordinate(at));
  }
}

/** Verwacht dat niemand gekozen is: elke knop van een persoon heeft aria-pressed="false". */
async function expectNobodySelected(page: Page): Promise<void> {
  for (const name of PERSONS) await expect(person(page, name), name).toHaveAttribute("aria-pressed", "false");
  await expect(page.locator('[aria-pressed="true"]')).toHaveCount(0);
}

// --- UI-SELECT -------------------------------------------------------------------------------

test("UI-SELECT: een persoon kiezen, wisselen en de keuze opheffen: hoogstens één knop is ingedrukt", async ({ page }) => {
  await openTestPuzzle(page, FEEST);
  await expectNobodySelected(page);

  await person(page, "Femke").click();
  await expect(person(page, "Femke")).toHaveAttribute("aria-pressed", "true");
  await expect(page.locator('[aria-pressed="true"]')).toHaveCount(1);

  await person(page, "Koen").click();
  await expect(person(page, "Koen")).toHaveAttribute("aria-pressed", "true");
  await expect(person(page, "Femke")).toHaveAttribute("aria-pressed", "false");
  await expect(page.locator('[aria-pressed="true"]')).toHaveCount(1);

  await person(page, "Koen").click();
  await expectNobodySelected(page);
  // Kiezen zet niemand op het bord.
  await expectPlaced(page, {});
});

test("UI-SELECT: elke kaart heeft een knop met de naam van de persoon, zichtbaar en groot genoeg om aan te raken (UI-A11Y)", async ({ page }) => {
  await openTestPuzzle(page, FEEST);
  for (const name of PERSONS) {
    await expect(card(page, name).getByRole("button")).toHaveCount(1);
    await expect(person(page, name)).toBeVisible();
    const box = await person(page, name).boundingBox();
    expect(box?.width, name).toBeGreaterThanOrEqual(44);
    expect(box?.height, name).toBeGreaterThanOrEqual(44);
  }
});

// --- UI-PLACE --------------------------------------------------------------------------------

test('UI-PLACE: een gekozen persoon op een bezetbare cel zetten: het fiche "F" staat op [1, 1], de cel noemt Femke, haar status is "Rij 2, kolom 2" en niemand is gekozen (UI-CHIP, UI-BOARD, UI-DOSSIER, UI-COORD)', async ({ page }) => {
  await openTestPuzzle(page, FEEST);
  await person(page, "Femke").click();
  await cell(page, [1, 1]).click();

  await expect(chipsOn(page, [1, 1])).toHaveText("F");
  await expect(chipsOn(page, [1, 1])).toBeVisible();
  await expect(cell(page, [1, 1])).toHaveAccessibleName("Rij 2, kolom 2, Bar, kruk, Femke");
  await expect(status(page, "Femke")).toHaveText("Rij 2, kolom 2");
  await expectNobodySelected(page);
  await expectPlaced(page, { Femke: [1, 1] });
});

test("UI-CHIP: het fiche op het bord past binnen zijn cel, toont het beginstuk van de naam, en alleen dat van het slachtoffer heeft een eigen kleur; het dossier toont geen fiche", async ({ page }) => {
  await openTestPuzzle(page, FEEST);
  await place(page, "Femke", [1, 1]);
  await place(page, "Eva", [0, 0]);

  for (const [name, at, label, background] of [["Femke", [1, 1], "F", CHIP_COLOR], ["Eva", [0, 0], "E", VICTIM_CHIP_COLOR]] as Array<[string, Cell, string, string]>) {
    const cellBox = await cell(page, at).boundingBox();
    const chipBox = await chipsOn(page, at).boundingBox();
    expect(cellBox !== null && chipBox !== null, name).toBe(true);
    if (cellBox === null || chipBox === null) continue;
    expect(chipBox.x, name).toBeGreaterThanOrEqual(cellBox.x);
    expect(chipBox.y, name).toBeGreaterThanOrEqual(cellBox.y);
    expect(chipBox.x + chipBox.width, name).toBeLessThanOrEqual(cellBox.x + cellBox.width);
    expect(chipBox.y + chipBox.height, name).toBeLessThanOrEqual(cellBox.y + cellBox.height);

    await expect(chipsOn(page, at)).toHaveText(label);
    await expect(chipsOn(page, at)).toHaveCSS("background-color", rgb(background));
    await expect(card(page, name).locator(".chip")).toHaveCount(0);
  }
});

test("UI-ROOM: de kamernaam blijft leesbaar als er iemand op de eerste cel van de kamer staat: de pion bedekt de naam niet, en de naam bedekt de badge niet (UI-CHIP)", async ({ page }) => {
  await openTestPuzzle(page, FEEST);
  await page.evaluate(() => document.fonts.ready);
  const label = (room: string) => page.locator(".board").getByText(room, { exact: true });
  /** De naam op het scherm, zonder de afgeronde hoek rechtsonder: daar schijnt de cel door. */
  const shot = async (room: string): Promise<Buffer> => {
    await label(room).scrollIntoViewIfNeeded();
    const box = await label(room).boundingBox();
    if (box === null) throw new Error(`geen naam ${room}`);
    const [x, y] = [Math.ceil(box.x), Math.ceil(box.y)];
    return page.screenshot({ clip: { x, y, width: Math.floor(box.x + box.width) - 3 - x, height: Math.floor(box.y + box.height) - y } });
  };
  const empty = [await shot("Bar"), await shot("Balzaal")];
  await place(page, "Eva", [0, 0]);
  await place(page, "Tess", [2, 0]);
  await page.mouse.move(0, 0);

  for (const [index, [room, at]] of ([["Bar", [0, 0]], ["Balzaal", [2, 0]]] as Array<[string, Cell]>).entries()) {
    const name = label(room);
    await expect(name).toBeVisible();
    const nameBox = await name.boundingBox();
    const badgeBox = await chipsOn(page, at).locator(".chip-badge").boundingBox();
    expect(nameBox !== null && badgeBox !== null, room).toBe(true);
    if (nameBox === null || badgeBox === null) continue;
    // De naam mag over de bovenrand van de pion liggen, niet over de badge.
    expect(badgeBox.y, room).toBeGreaterThanOrEqual(nameBox.y + nameBox.height);
    expect((await shot(room)).equals(empty[index] ?? Buffer.alloc(0)), `${room}: de naam ziet er anders uit`).toBe(true);
  }
});

test("UI-DOSSIER: de cel van een geplaatste persoon staat op één regel op de kaart", async ({ page }) => {
  await openTestPuzzle(page, FEEST);
  await place(page, "Femke", [1, 1]);
  const lines = await status(page, "Femke").evaluate((element) => {
    const lineHeight = Number.parseFloat(getComputedStyle(element).lineHeight);
    return Math.round(element.getBoundingClientRect().height / lineHeight);
  });
  expect(lines).toBe(1);
});

test("UI-PLACE: een geplaatste persoon verplaatsen: Femke gaat van [1, 1] naar [0, 0]", async ({ page }) => {
  await openTestPuzzle(page, FEEST);
  await place(page, "Femke", [1, 1]);
  await expectPlaced(page, { Femke: [1, 1] });

  await person(page, "Femke").click();
  await expect(person(page, "Femke")).toHaveAttribute("aria-pressed", "true");
  await cell(page, [0, 0]).click();

  await expectPlaced(page, { Femke: [0, 0] });
  await expect(chipsOn(page, [1, 1])).toHaveCount(0);
  await expect(cell(page, [1, 1])).toHaveAccessibleName("Rij 2, kolom 2, Bar, kruk");
  await expect(cell(page, [0, 0])).toHaveAccessibleName("Rij 1, kolom 1, Bar, Femke");
  await expectNobodySelected(page);
});

test('UI-PLACE: een ander op dezelfde cel zet de eerste van het bord: Koen staat op [1, 1] en Femke is "Nog niet geplaatst" (R-PLACE-3)', async ({ page }) => {
  await openTestPuzzle(page, FEEST);
  await place(page, "Femke", [1, 1]);
  await place(page, "Koen", [1, 1]);

  await expectPlaced(page, { Koen: [1, 1] });
  await expect(chipsOn(page, [1, 1])).toHaveText("K");
  await expect(status(page, "Femke")).toHaveText(NOT_PLACED);
  await expect(cell(page, [1, 1])).toHaveAccessibleName("Rij 2, kolom 2, Bar, kruk, Koen");
  await expectNobodySelected(page);
});

test('UI-PLACE: zonder keuze een persoon van het bord oppakken: [1, 1] is leeg, Femke is gekozen en haar status is "Nog niet geplaatst"', async ({ page }) => {
  await openTestPuzzle(page, FEEST);
  await place(page, "Femke", [1, 1]);
  await expectNobodySelected(page);

  await cell(page, [1, 1]).click();

  await expectPlaced(page, {});
  await expect(chipsOn(page, [1, 1])).toHaveCount(0);
  await expect(person(page, "Femke")).toHaveAttribute("aria-pressed", "true");
  await expect(page.locator('[aria-pressed="true"]')).toHaveCount(1);
  await expect(status(page, "Femke")).toHaveText(NOT_PLACED);
});

// Zonder keuze streept een klik op een vrije cel haar door (UI-CROSS, story F3b): die tests
// staan in e2e/dimmen-doorstrepen.spec.ts.

// --- UI-BLOCKED-CLICK ------------------------------------------------------------------------

test('UI-BLOCKED-CLICK: een cel met een blokkerend object (plant) weigert een gekozen persoon: Femke staat nergens, blijft gekozen en de pagina meldt "Op dit object kan niemand staan." (R-OBJ-1)', async ({ page }) => {
  await openTestPuzzle(page, FEEST);
  await person(page, "Femke").click();
  await cell(page, [2, 4]).click();

  await expect(page.getByRole("status")).toHaveText(BLOCKED);
  await expect(page.getByRole("status")).toBeVisible();
  await expectPlaced(page, {});
  await expect(person(page, "Femke")).toHaveAttribute("aria-pressed", "true");
  await expect(cell(page, [2, 4])).toHaveAccessibleName("Rij 3, kolom 5, Hal, plant, hier kan niemand staan");
});

test('UI-BLOCKED-CLICK: zonder keuze verandert een klik op een blokkerende cel (standbeeld) niets, en meldt de pagina "Op dit object kan niemand staan."', async ({ page }) => {
  await openTestPuzzle(page, FEEST);
  await expect(page.getByRole("status")).toHaveText("");

  await cell(page, [3, 2]).click();

  await expect(page.getByRole("status")).toHaveText(BLOCKED);
  await expectPlaced(page, {});
  await expectNobodySelected(page);
});

test("UI-BLOCKED-CLICK: na de weigering kan de gekozen persoon alsnog op een bezetbare cel, en de melding van de weigering is weg", async ({ page }) => {
  await openTestPuzzle(page, FEEST);
  await person(page, "Femke").click();
  await cell(page, [2, 4]).click();
  await expect(page.getByRole("status")).toHaveText(BLOCKED);

  await cell(page, [1, 1]).click();

  await expectPlaced(page, { Femke: [1, 1] });
  // De plaatsing vervangt de melding meteen, en zet er geen zichtbare tekst voor in de plaats.
  await expect(page.getByRole("status")).toHaveText("");
});

test("UI-MESSAGE: de melding verdwijnt na een vaste duur vanzelf: vlak ervoor staat ze er nog, daarna is de statusregio leeg, en de keuze blijft staan", async ({ page }) => {
  await openWithPausedClock(page);
  await person(page, "Femke").click();
  await cell(page, [2, 4]).click();
  await expect(page.getByRole("status")).toHaveText(BLOCKED);

  await page.clock.runFor(MESSAGE_DURATION_MS - 1);
  await expect(page.getByRole("status")).toHaveText(BLOCKED);

  await page.clock.runFor(1);
  await expect(page.getByRole("status")).toHaveText("");
  // Alleen de melding is weg: Femke is nog gekozen en kan alsnog op het bord.
  await expect(person(page, "Femke")).toHaveAttribute("aria-pressed", "true");
  await cell(page, [1, 1]).click();
  await expectPlaced(page, { Femke: [1, 1] });
});

test("UI-MESSAGE: een nieuwe melding vervangt de vorige en blijft zelf de volle duur staan", async ({ page }) => {
  await openWithPausedClock(page);
  await cell(page, [2, 4]).click();
  await expect(page.getByRole("status")).toHaveText(BLOCKED);
  await page.clock.runFor(MESSAGE_DURATION_MS - 1000);

  // Een tweede weigering, vlak voor de eerste melding zou verdwijnen.
  await cell(page, [3, 2]).click();
  await page.clock.runFor(MESSAGE_DURATION_MS - 1);
  await expect(page.getByRole("status")).toHaveText(BLOCKED);

  await page.clock.runFor(1);
  await expect(page.getByRole("status")).toHaveText("");
});

test("UI-MESSAGE: een actie haalt de melding eerder weg, en een latere melding staat dan weer de volle duur: de oude timer wist haar niet", async ({ page }) => {
  await openWithPausedClock(page);
  await cell(page, [2, 4]).click();
  await expect(page.getByRole("status")).toHaveText(BLOCKED);
  await page.clock.runFor(MESSAGE_DURATION_MS - 1000);

  // Een persoon kiezen is een actie: de melding is meteen weg.
  await person(page, "Femke").click();
  await expect(page.getByRole("status")).toHaveText("");

  await cell(page, [3, 2]).click();
  await expect(page.getByRole("status")).toHaveText(BLOCKED);
  // Het moment waarop de eerste melding zou zijn verlopen, gaat voorbij.
  await page.clock.runFor(MESSAGE_DURATION_MS - 1);
  await expect(page.getByRole("status")).toHaveText(BLOCKED);
  await page.clock.runFor(1);
  await expect(page.getByRole("status")).toHaveText("");
});

test("UI-MESSAGE: een klik naast het bord en het dossier doet niets en verlengt de melding niet", async ({ page }) => {
  await openWithPausedClock(page);
  await cell(page, [2, 4]).click();
  await page.clock.runFor(MESSAGE_DURATION_MS - 1000);

  await page.getByRole("heading", { level: 1 }).click();
  await expect(page.getByRole("status")).toHaveText(BLOCKED);
  await page.clock.runFor(1000);
  await expect(page.getByRole("status")).toHaveText("");
});

test("UI-MESSAGE: alleen de focus verplaatsen, met Tab of naar een andere knop, laat de melding staan en verlengt haar niet (UI-KEYS)", async ({ page }) => {
  // Besluit van de product owner bij PR #90.
  await openWithPausedClock(page);
  await person(page, "Femke").click();
  await cell(page, [2, 4]).click();
  await expect(page.getByRole("status")).toHaveText(BLOCKED);
  await page.clock.runFor(MESSAGE_DURATION_MS - 1000);

  await page.keyboard.press("Tab");
  await page.keyboard.press("Shift+Tab");
  await person(page, "Koen").focus();
  await expect(person(page, "Koen")).toBeFocused();
  await expect(page.getByRole("status")).toHaveText(BLOCKED);
  // De keuze is er ook nog: de focus verplaatsen is geen stap.
  await expect(person(page, "Femke")).toHaveAttribute("aria-pressed", "true");

  await page.clock.runFor(999);
  await expect(page.getByRole("status")).toHaveText(BLOCKED);
  await page.clock.runFor(1);
  await expect(page.getByRole("status")).toHaveText("");
});

test("UI-MESSAGE: doorstrepen is een stap als elke andere: de melding is meteen weg (UI-CROSS)", async ({ page }) => {
  await openWithPausedClock(page);
  await cell(page, [2, 4]).click();
  await expect(page.getByRole("status")).toHaveText(BLOCKED);

  await cell(page, [0, 0]).click();
  await expect(page.getByRole("status")).toHaveText("");
  await expect(cell(page, [0, 0])).toHaveAccessibleName(/, doorgestreept$/);
});

// --- UI-PREVIEW: "Toon oplossing (alleen preview)" -------------------------------------------

test('UI-PREVIEW: "Toon oplossing (alleen preview)" zet iedereen op zijn cel uit de oplossing, ook wie ergens anders stond of gekozen was, en elke kaart toont de cel (UI-COORD)', async ({ page }) => {
  await openTestPuzzle(page, FEEST);
  await place(page, "Femke", [0, 0]);
  await person(page, "Koen").click();
  await expect(person(page, "Koen")).toHaveAttribute("aria-pressed", "true");

  await page.getByRole("button", { name: SHOW_SOLUTION, exact: true }).click();

  await expectPlaced(page, {
    Koen: [0, 3],
    Femke: [1, 1],
    Tess: [2, 5],
    Eva: [3, 0],
    Ruben: [4, 4],
    Joost: [5, 2],
  });
  await expect(status(page, "Koen")).toHaveText("Rij 1, kolom 4");
  await expect(status(page, "Eva")).toHaveText("Rij 4, kolom 1");
  await expect(chipsOn(page, [0, 0])).toHaveCount(0);
  // Zoals na plaatsen met UI-PLACE is niemand gekozen.
  await expectNobodySelected(page);
});

test('UI-PREVIEW: elke testpuzzel op de preview heeft precies één knop "Toon oplossing (alleen preview)", en die zet alle personen op het bord', async ({ page }) => {
  for (const name of ["atelier-6x6", "landhuis-6x6", "tuinhuis-4x4"]) {
    const puzzle = await openTestPuzzle(page, name);
    await expect(page.getByRole("button", { name: SHOW_SOLUTION, exact: true })).toHaveCount(1);
    await page.getByRole("button", { name: SHOW_SOLUTION, exact: true }).click();
    await expect(page.locator(".board .chip"), name).toHaveCount(puzzle.size);
    await expect(page.getByText(NOT_PLACED), name).toHaveCount(0);
  }
});

test('UI-PREVIEW: een puzzelpagina zonder oplossing heeft geen knop "Toon oplossing (alleen preview)" en geen oplossing, en is verder gewoon te spelen (G-4)', async ({ page, baseURL }) => {
  // Dezelfde pagina, maar gerenderd zonder oplossing, op het adres van de testpuzzel: zo
  // laadt ze de browsercode van de geteste site.
  const url = new URL(testPuzzleUrl(FEEST), baseURL).href;
  const html = renderPuzzlePage(FEEST, golden(FEEST));
  expect(html).not.toContain("placements");
  await page.route(url, (route) => route.fulfill({ status: 200, contentType: "text/html; charset=utf-8", body: html }));
  await page.goto(url);

  await expect(page.getByRole("heading", { level: 1 })).toHaveText(FEEST);
  // De enige knop met "oplossing" in de naam is "Controleer oplossing" (UI-CHECK): die
  // controleert met de clue-predicaten en heeft geen oplossing nodig.
  await expect(page.getByRole("button", { name: /oplossing/i })).toHaveText(["Controleer oplossing"]);
  await expect(page.getByRole("button", { name: SHOW_SOLUTION, exact: true })).toHaveCount(0);
  expect(await page.content()).not.toContain("placements");

  await place(page, "Femke", [1, 1]);
  await expectPlaced(page, { Femke: [1, 1] });
});

// --- UI-KEYS: de live-regio en het toetsenbord -----------------------------------------------

test('UI-ANNOUNCE: een plaatsing wordt alleen voor een schermlezer aangekondigd: de visueel verborgen live-regio bevat "Femke" en "Rij 2, kolom 2" (UI-COORD), en de zichtbare statusregio blijft leeg', async ({ page }) => {
  await openTestPuzzle(page, FEEST);
  // De regio bestaat al vóór de plaatsing: alleen dan kondigt een schermlezer de wijziging aan.
  await expect(announcer(page)).toHaveCount(1);
  await expect(announcer(page)).toHaveAttribute("aria-live", "polite");
  await expect(announcer(page)).toHaveText("");
  await expect(page.locator("[aria-live]")).toHaveCount(2);

  await place(page, "Femke", [1, 1]);

  await expect(announcer(page)).toContainText("Femke");
  await expect(announcer(page)).toContainText("Rij 2, kolom 2");
  await expect(page.getByRole("status")).toHaveText("");
});

test("UI-ANNOUNCE: de live-regio voor plaatsingen is voor het oog verborgen maar niet voor een schermlezer: hooguit 1 × 1 pixel en afgeknipt, wel in de toegankelijkheidsboom", async ({ page }) => {
  await openTestPuzzle(page, FEEST);
  await place(page, "Femke", [1, 1]);
  await expect(announcer(page)).toContainText("Femke");

  const region = await announcer(page).evaluate((element) => {
    const box = element.getBoundingClientRect();
    const style = getComputedStyle(element);
    return {
      width: box.width,
      height: box.height,
      overflow: style.overflow,
      clipPath: style.clipPath,
      // Niet display:none en niet visibility:hidden, ook niet via een voorouder.
      rendered: element.checkVisibility({ visibilityProperty: true }),
      hiddenFromAssistiveTech: element.closest('[aria-hidden="true"], [hidden], [inert]') !== null,
    };
  });
  expect(region.width).toBeLessThanOrEqual(1);
  expect(region.height).toBeLessThanOrEqual(1);
  expect(region.overflow).toBe("hidden");
  expect(region.clipPath).toBe("inset(50%)");
  expect(region.rendered).toBe(true);
  expect(region.hiddenFromAssistiveTech).toBe(false);
  // Playwright vindt op rol alleen wat in de toegankelijkheidsboom staat.
  await expect(page.getByRole("paragraph").and(announcer(page))).toHaveCount(1);

  // De verborgen regio maakt de pagina niet breder: er is niets naartoe te scrollen (UI-MOBILE).
  const overflowX = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(overflowX).toBeLessThanOrEqual(0);
});

test("UI-ANNOUNCE: de melding bij een blokkerende cel staat zichtbaar in de statusregio; oppakken en verdringen worden in de verborgen live-regio aangekondigd, zonder zichtbare tekst", async ({ page }) => {
  await openTestPuzzle(page, FEEST);

  await cell(page, [3, 2]).click();
  await expect(page.getByRole("status")).toHaveText(BLOCKED);
  await expect(page.getByRole("status")).toBeVisible();
  await expect(announcer(page)).toHaveText("");

  await place(page, "Femke", [1, 1]);
  await place(page, "Koen", [1, 1]);
  await expect(announcer(page)).toContainText("Koen");
  await expect(announcer(page)).toContainText("Femke");
  await expect(page.getByRole("status")).toHaveText("");

  await cell(page, [1, 1]).click();
  await expect(announcer(page)).toContainText("Koen");
  await expect(announcer(page)).toContainText("Rij 2, kolom 2");
  await expect(page.getByRole("status")).toHaveText("");

  // Een weigering daarna: de melding is zichtbaar en de aankondiging van het oppakken is weg.
  await cell(page, [2, 4]).click();
  await expect(page.getByRole("status")).toHaveText(BLOCKED);
  await expect(announcer(page)).toHaveText("");
});

test('UI-PREVIEW: "Toon oplossing (alleen preview)" wordt aangekondigd zoals een plaatsing (UI-ANNOUNCE): in de verborgen live-regio, zonder zichtbare melding', async ({ page }) => {
  await openTestPuzzle(page, FEEST);
  await page.getByRole("button", { name: SHOW_SOLUTION, exact: true }).click();
  await expect(announcer(page)).toHaveText("De oplossing staat op het bord.");
  await expect(page.getByRole("status")).toHaveText("");
});

test("UI-KEYS: kiezen en plaatsen kan met Enter en spatie, en de focus blijft op de knop die de speler bediende", async ({ page }) => {
  await openTestPuzzle(page, FEEST);

  await person(page, "Femke").focus();
  await page.keyboard.press("Enter");
  await expect(person(page, "Femke")).toHaveAttribute("aria-pressed", "true");
  await expect(person(page, "Femke")).toBeFocused();

  await cell(page, [1, 1]).focus();
  await page.keyboard.press("Space");
  await expectPlaced(page, { Femke: [1, 1] });
  await expect(cell(page, [1, 1])).toBeFocused();

  // Oppakken met Enter, en op een andere cel neerzetten met Enter.
  await page.keyboard.press("Enter");
  await expectPlaced(page, {});
  await expect(person(page, "Femke")).toHaveAttribute("aria-pressed", "true");
  await expect(cell(page, [1, 1])).toBeFocused();
  await cell(page, [0, 0]).focus();
  await page.keyboard.press("Enter");
  await expectPlaced(page, { Femke: [0, 0] });
  await expect(cell(page, [0, 0])).toBeFocused();
});

// --- ALG -------------------------------------------------------------------------------------

test("ALG: de pagina van een testpuzzel laadt en speelt zonder paginafouten, consolefouten of mislukte verzoeken, en haalt haar browsercode van de eigen site (UI-FONTS)", async ({ page, baseURL }) => {
  const origin = new URL(baseURL ?? "").origin;
  const problems: string[] = [];
  const scripts: string[] = [];
  // Op een preview-deploy tellen de verzoeken van de Vercel Toolbar niet mee (besluit V71).
  const note = (url: string, problem: string): void => {
    if (!target.isToolbarRequest(url)) problems.push(problem);
  };
  page.on("pageerror", (error) => problems.push(`pageerror: ${error.message}`));
  page.on("console", (message) => {
    if (message.type() === "error") note(message.location().url, `console.error: ${message.text()}`);
  });
  page.on("requestfailed", (request) => note(request.url(), `requestfailed: ${request.url()}`));
  page.on("response", (response) => {
    if (response.status() >= 400) note(response.url(), `status ${response.status()}: ${response.url()}`);
    if (response.request().resourceType() === "script" && !target.isToolbarRequest(response.url())) scripts.push(response.url());
  });

  await page.goto(testPuzzleUrl(FEEST), { waitUntil: "networkidle" });
  await place(page, "Femke", [1, 1]);
  await cell(page, [2, 4]).click();
  await cell(page, [1, 1]).click();
  await page.getByRole("button", { name: SHOW_SOLUTION, exact: true }).click();
  await expectPlaced(page, { Koen: [0, 3], Femke: [1, 1], Tess: [2, 5], Eva: [3, 0], Ruben: [4, 4], Joost: [5, 2] });

  expect(problems).toEqual([]);
  expect(scripts.length).toBeGreaterThan(0);
  for (const url of scripts) {
    expect(new URL(url).origin, url).toBe(origin);
    // De clue-predicaten horen erbij: de browser controleert er een plaatsing mee (G-4, besluit V38).
    // De solver ook: de browser maakt er een hint mee (UI-HINT, G-4, besluit V84).
    expect(new URL(url).pathname, url).toMatch(/^\/js\/(ui|ui\/furniture|model|clues|solver)\/[\w-]+\.js$/);
  }
});
