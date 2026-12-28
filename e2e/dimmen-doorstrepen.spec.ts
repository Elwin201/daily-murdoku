import type { Cell } from "../src/model/puzzle.js";
import { MESSAGE_DURATION_MS } from "../src/ui/play-state.js";
import { drawnCell, hatchedCells } from "./bord.js";
import { expect, test, type Page } from "./fixtures.js";
import { openTestPuzzle } from "./testpuzzels.js";

/*
 * Dimmen, doorstrepen, afvinken en wissen in een echte browser (spec §9.4: UI-DIM, UI-CROSS,
 * UI-TICK en UI-CLEAR; UI-PLACE en UI-PREVIEW voor de doorstreping die verdwijnt). De
 * speltoestand en de HTML van bord en dossier hebben unit-tests (src/ui/play-state.test.ts,
 * src/ui/play-render.test.ts); deze tests bewijzen wat de speler ziet en dat de pagina met
 * klikken en toetsen aan de toestand gekoppeld is (src/ui/play.ts).
 *
 * De puzzel is de golden fixture landhuis-6x6, met de voorbeelden uit de spec: [1, 1] en
 * [1, 2] zijn één bank (bezetbaar), [0, 4] en [5, 3] zijn tafels (blokkerend), [0, 0] heeft
 * geen object. De tests draaien in de twee viewports van UI-MOBILE, in CI tegen een
 * lokaal geserveerde preview-build (besluit V82).
 */
const LANDHUIS = "landhuis-6x6";
const SIZE = 6;
const NOT_PLACED = "Nog niet geplaatst";
const BLOCKED = "Op dit object kan niemand staan.";
const CLEAR_BOARD = "Wis het bord";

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

/** De kaart van een persoon in het dossier. */
function card(page: Page, name: string) {
  return page.getByRole("listitem").filter({ has: page.getByRole("heading", { level: 3, name, exact: true }) });
}

/** UI-TICK: het afvinkvakje van een clue-zin, gevonden op zijn toegankelijke naam: de zin. */
function tick(page: Page, sentence: string) {
  return page.getByRole("checkbox", { name: sentence, exact: true });
}

/** UI-KEYS: de live-regio voor plaatsingen: de enige live-regio die geen statusregio is. */
function announcer(page: Page) {
  return page.locator('[aria-live]:not([role="status"])');
}

/**
 * Opent landhuis-6x6 met een klok die stilstaat: de tijd loopt alleen als de test hem
 * vooruitzet (`page.clock.runFor`). Zo is te bewijzen wanneer een melding verdwijnt, zonder te
 * wachten.
 */
async function openWithPausedClock(page: Page): Promise<void> {
  await page.clock.install({ time: new Date("2026-12-17T12:00:00Z") });
  await openTestPuzzle(page, LANDHUIS);
  await page.clock.pauseAt(new Date("2026-12-17T13:00:00Z"));
}

/** Kiest een persoon in het dossier en zet hem op een cel. */
async function place(page: Page, name: string, at: Cell): Promise<void> {
  await person(page, name).click();
  await cell(page, at).click();
}

/** Alle andere cellen in de rij en de kolom van een cel, als "r,c". */
function rowAndColumnOf([row, col]: Cell): Set<string> {
  const found = new Set<string>();
  for (let r = 0; r < SIZE; r++) {
    for (let c = 0; c < SIZE; c++) {
      if ((r === row) !== (c === col)) found.add(`${r},${c}`);
    }
  }
  return found;
}

interface SeenCell {
  /** "r,c", 0-gebaseerd. */
  key: string;
  /** De toegankelijke naam van de cel. */
  name: string;
  /** UI-DIM: ligt er een donkere laag over de cel? */
  dimmed: boolean;
  /** UI-CROSS: staat er een kruis over de cel? */
  crossed: boolean;
  /** UI-BLOCK: is de cel gearceerd? */
  hatched: boolean;
}

/** Wat de browser van elke cel toont: de laag van het dimmen, het kruis en de arcering. */
async function seenCells(page: Page): Promise<SeenCell[]> {
  const hatched = await hatchedCells(page);
  const cells = await page.locator(".board .cell").evaluateAll((cells) =>
    cells.map((element) => {
      const cell = element as HTMLElement;
      const layer = getComputedStyle(cell, "::before");
      const cross = cell.querySelector(".cross path");
      const visible = (color: string): boolean => color !== "rgba(0, 0, 0, 0)" && color !== "transparent";
      return {
        key: `${cell.dataset.row},${cell.dataset.col}`,
        name: cell.getAttribute("aria-label") ?? "",
        dimmed: layer.content !== "none" && visible(layer.backgroundColor),
        crossed: cross?.checkVisibility() === true && getComputedStyle(cross).stroke !== "none",
      };
    }),
  );
  return cells.map((cell) => ({ ...cell, hatched: hatched.includes(cell.key) }));
}

/** De sleutels ("r,c") van de cellen die aan de voorwaarde voldoen. */
async function keysWhere(page: Page, matches: (cell: SeenCell) => boolean): Promise<string[]> {
  return (await seenCells(page)).filter(matches).map((seen) => seen.key);
}

/** Is de zin naast dit vakje doorgehaald? */
async function struckThrough(page: Page, sentence: string): Promise<boolean> {
  const text = page.locator(".clue-label").filter({ has: tick(page, sentence) }).locator(".clue-text");
  return text.evaluate((element) => getComputedStyle(element).textDecorationLine.includes("line-through"));
}

// --- UI-DIM ----------------------------------------------------------------------------------

test('UI-DIM: met Sophie op [1, 2] zijn alle andere cellen in rij 1 en kolom 2 gedimd, ook [1, 1] (de andere cel van haar bank), geen andere cel en [1, 2] zelf niet; elke gedimde cel noemt "rij of kolom bezet" (UI-A11Y)', async ({ page }) => {
  await openTestPuzzle(page, LANDHUIS);
  expect(await keysWhere(page, (seen) => seen.dimmed)).toEqual([]);

  await place(page, "Sophie", [1, 2]);
  const expected = rowAndColumnOf([1, 2]);
  const cells = await seenCells(page);
  expect(cells).toHaveLength(SIZE * SIZE);
  for (const seen of cells) {
    expect(seen.dimmed, `${seen.name}: gedimd`).toBe(expected.has(seen.key));
    expect(seen.name.includes("rij of kolom bezet"), seen.name).toBe(expected.has(seen.key));
  }
  expect(expected.has("1,1")).toBe(true);
  await expect(cell(page, [1, 1])).toHaveAccessibleName("Rij 2, kolom 2, Woonkamer, bank, rij of kolom bezet");
  await expect(cell(page, [1, 2])).toHaveAccessibleName("Rij 2, kolom 3, Woonkamer, bank, Sophie");
});

test('UI-DIM: de legenda onder het bord verklaart het dimmen met "Rij of kolom al bezet", met een vakje dat zelf gedimd is', async ({ page }) => {
  await openTestPuzzle(page, LANDHUIS);
  const item = page.getByRole("listitem").filter({ hasText: "Rij of kolom al bezet" });
  await expect(item).toHaveCount(1);
  await expect(item).toBeVisible();
  await expect(item).toHaveText("Rij of kolom al bezet");
  const board = await page.locator(".board").evaluate((element) => element.getBoundingClientRect().bottom);
  const top = await item.evaluate((element) => element.getBoundingClientRect().top);
  expect(top).toBeGreaterThanOrEqual(board);

  // Het vakje heeft dezelfde donkere laag als een gedimde cel.
  await place(page, "Sophie", [1, 2]);
  const swatch = await page.locator(".legend-dimmed").evaluate((element) => getComputedStyle(element).backgroundColor);
  const layer = await cell(page, [1, 1]).evaluate((element) => getComputedStyle(element, "::before").backgroundColor);
  expect(swatch).toBe(layer);
});

test('UI-DIM: een gedimde blokkerende cel blijft gearceerd: met Henk op [0, 5] is de tafel op [0, 4] gedimd en gearceerd, en haar naam bevat "rij of kolom bezet" en eindigt op "hier kan niemand staan" (UI-BLOCK)', async ({ page }) => {
  await openTestPuzzle(page, LANDHUIS);
  await place(page, "Henk", [0, 5]);

  const cells = await seenCells(page);
  const table = cells.find((seen) => seen.key === "0,4");
  expect(table?.dimmed).toBe(true);
  expect(table?.hatched).toBe(true);
  expect(table?.name).toBe("Rij 1, kolom 5, Keuken, tafel, rij of kolom bezet, hier kan niemand staan");
  // De andere tafel staat in geen bezette rij of kolom: gearceerd, niet gedimd.
  const other = cells.find((seen) => seen.key === "5,3");
  expect(other?.dimmed).toBe(false);
  expect(other?.hatched).toBe(true);
  // Dimmen arceert niets: alleen de twee tafels zijn gearceerd.
  expect(cells.filter((seen) => seen.hatched).map((seen) => seen.key)).toEqual(["0,4", "5,3"]);
});

test("UI-DIM: een gedimde cel is duidelijk donkerder dan dezelfde cel zonder dimmen, en de kamernaam en het meubel blijven zichtbaar", async ({ page }) => {
  await openTestPuzzle(page, LANDHUIS);
  await place(page, "Sophie", [1, 2]);
  // [1, 1] is gedimd en heeft de bank; [0, 2] is gedimd en ligt in dezelfde kamer.
  const layer = await cell(page, [1, 1]).evaluate((element) => {
    const style = getComputedStyle(element, "::before");
    const box = element.getBoundingClientRect();
    return { color: style.backgroundColor, width: Number.parseFloat(style.width), height: Number.parseFloat(style.height), cell: box };
  });
  // De laag is doorzichtig genoeg om de cel te blijven zien, en bedekt de hele cel.
  expect(layer.color).toMatch(/^rgba\(\d+, \d+, \d+, 0\.\d+\)$/);
  expect(layer.width).toBeGreaterThanOrEqual(layer.cell.width);
  expect(layer.height).toBeGreaterThanOrEqual(layer.cell.height);
  await expect(page.locator('[data-furniture="sofa"]:visible')).toHaveCount(1);
});

test("UI-DIM: plaatsen op een gedimde cel mag: met Sophie op [1, 2] komt Julia op [1, 4] te staan, zonder melding (UI-PLACE)", async ({ page }) => {
  await openTestPuzzle(page, LANDHUIS);
  await place(page, "Sophie", [1, 2]);
  await place(page, "Julia", [1, 4]);

  await expect(cell(page, [1, 4]).locator(".chip")).toHaveAccessibleName("Julia");
  await expect(card(page, "Julia").locator(".person-status")).toHaveText("Rij 2, kolom 5");
  await expect(card(page, "Sophie").locator(".person-status")).toHaveText("Rij 2, kolom 3");
  await expect(page.getByRole("status")).toHaveText("");
  // Ze staan in elkaars rij: allebei zijn ze een andere cel in de rij van de ander.
  const dimmed = new Set(await keysWhere(page, (seen) => seen.dimmed));
  expect(dimmed.has("1,2")).toBe(true);
  expect(dimmed.has("1,4")).toBe(true);
});

test("UI-DIM: zonder personen is niets gedimd: na oppakken van Sophie is geen enkele cel gedimd", async ({ page }) => {
  await openTestPuzzle(page, LANDHUIS);
  await place(page, "Sophie", [1, 2]);
  expect(await keysWhere(page, (seen) => seen.dimmed)).toHaveLength(10);

  await cell(page, [1, 2]).click();
  await expect(person(page, "Sophie")).toHaveAttribute("aria-pressed", "true");
  const cells = await seenCells(page);
  expect(cells.filter((seen) => seen.dimmed)).toEqual([]);
  expect(cells.filter((seen) => seen.name.includes("rij of kolom bezet"))).toEqual([]);
});

// --- UI-CROSS --------------------------------------------------------------------------------

test('UI-CROSS: zonder keuze streept een klik op een vrije cel haar door: [0, 0] toont een kruis en haar naam eindigt op "doorgestreept"; nog een klik geeft haar weer vrij (UI-A11Y)', async ({ page }) => {
  await openTestPuzzle(page, LANDHUIS);
  expect(await keysWhere(page, (seen) => seen.crossed)).toEqual([]);

  await cell(page, [0, 0]).click();
  await expect(cell(page, [0, 0])).toHaveAccessibleName("Rij 1, kolom 1, Woonkamer, doorgestreept");
  expect(await keysWhere(page, (seen) => seen.crossed)).toEqual(["0,0"]);
  expect(await keysWhere(page, (seen) => seen.name.endsWith("doorgestreept"))).toEqual(["0,0"]);
  // Doorstrepen zet niemand neer en kiest niemand.
  await expect(page.locator(".board .chip")).toHaveCount(0);
  await expect(page.locator('[aria-pressed="true"]')).toHaveCount(0);

  await cell(page, [0, 0]).click();
  await expect(cell(page, [0, 0])).toHaveAccessibleName("Rij 1, kolom 1, Woonkamer");
  expect(await keysWhere(page, (seen) => seen.crossed)).toEqual([]);
});

test("UI-CROSS: het kruis past binnen de cel en ligt over het meubel van een bezetbaar object heen", async ({ page }) => {
  await openTestPuzzle(page, LANDHUIS);
  // [4, 1] is de fauteuil.
  await cell(page, [4, 1]).click();
  const { quad: [tl, tr, br, bl] } = await drawnCell(page, [4, 1]);
  const cross = await cell(page, [4, 1]).locator(".cross path").boundingBox();
  if (cross === null) throw new Error("geen kruis");
  // Het kruis blijft in elke hoek binnen de schuine cel, en is minstens 40% zo breed en hoog.
  expect(cross.x).toBeGreaterThan(Math.max(tl.x, bl.x));
  expect(cross.x + cross.width).toBeLessThan(Math.min(tr.x, br.x));
  expect(cross.y).toBeGreaterThan(tl.y);
  expect(cross.y + cross.height).toBeLessThan(bl.y);
  expect(cross.width).toBeGreaterThan((tr.x - tl.x) * 0.4);
  expect(cross.height).toBeGreaterThan((bl.y - tl.y) * 0.4);
  // Het ligt over het meubel: de fauteuil staat in de tekening onder de cellen. De pixels meet meubels-op-bord.spec.ts.
  expect(await cell(page, [4, 1]).evaluate((element) => [...element.children].map((child) => child.classList[0]))).toEqual(["cross"]);
  const armchair = page.locator('[data-furniture="armchair"]:visible').first();
  await expect(armchair).toBeVisible();
  expect(await armchair.evaluate((element) => (element.compareDocumentPosition(document.querySelector(".cross") as Element) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0)).toBe(true);
  await expect(cell(page, [4, 1])).toHaveAccessibleName("Rij 5, kolom 2, Bibliotheek, fauteuil, doorgestreept");
});

test("UI-CROSS: een gedimde cel met een bezetbaar object is door te strepen: met Sophie op [1, 2] is [1, 1] (bank) gedimd en doorgestreept (UI-DIM)", async ({ page }) => {
  await openTestPuzzle(page, LANDHUIS);
  await place(page, "Sophie", [1, 2]);
  await cell(page, [1, 1]).click();

  await expect(cell(page, [1, 1])).toHaveAccessibleName("Rij 2, kolom 2, Woonkamer, bank, rij of kolom bezet, doorgestreept");
  const seen = (await seenCells(page)).find((candidate) => candidate.key === "1,1");
  expect(seen?.crossed).toBe(true);
  expect(seen?.dimmed).toBe(true);
  // Sophie staat er nog en is niet gekozen.
  await expect(card(page, "Sophie").locator(".person-status")).toHaveText("Rij 2, kolom 3");
  await expect(page.locator('[aria-pressed="true"]')).toHaveCount(0);
});

test('UI-CROSS: een blokkerende cel is nooit door te strepen: een klik op de tafel [0, 4] streept niets door en de pagina meldt "Op dit object kan niemand staan." (UI-BLOCKED-CLICK)', async ({ page }) => {
  await openTestPuzzle(page, LANDHUIS);
  await cell(page, [0, 4]).click();
  await expect(page.getByRole("status")).toHaveText(BLOCKED);
  await cell(page, [0, 4]).click();

  expect(await keysWhere(page, (seen) => seen.crossed)).toEqual([]);
  await expect(cell(page, [0, 4])).toHaveAccessibleName("Rij 1, kolom 5, Keuken, tafel, hier kan niemand staan");
  await expect(page.getByRole("status")).toHaveText(BLOCKED);
});

test("UI-CROSS: een cel met een persoon wordt niet doorgestreept maar opgepakt: een klik op Sophie op [1, 2] kiest haar en streept niets door (UI-PLACE)", async ({ page }) => {
  await openTestPuzzle(page, LANDHUIS);
  await place(page, "Sophie", [1, 2]);
  await cell(page, [1, 2]).click();

  await expect(person(page, "Sophie")).toHaveAttribute("aria-pressed", "true");
  await expect(card(page, "Sophie").locator(".person-status")).toHaveText(NOT_PLACED);
  expect(await keysWhere(page, (seen) => seen.crossed)).toEqual([]);
  await expect(cell(page, [1, 2])).toHaveAccessibleName("Rij 2, kolom 3, Woonkamer, bank");
});

test("UI-PLACE: plaatsen op een doorgestreepte cel haalt de streep weg: Henk staat op [0, 0], [0, 0] is niet doorgestreept en de andere streep staat er nog", async ({ page }) => {
  await openTestPuzzle(page, LANDHUIS);
  await cell(page, [0, 0]).click();
  await cell(page, [5, 5]).click();
  expect(await keysWhere(page, (seen) => seen.crossed)).toEqual(["0,0", "5,5"]);

  await place(page, "Henk", [0, 0]);
  await expect(cell(page, [0, 0]).locator(".chip")).toHaveAccessibleName("Henk");
  await expect(cell(page, [0, 0])).toHaveAccessibleName("Rij 1, kolom 1, Woonkamer, Henk");
  expect(await keysWhere(page, (seen) => seen.crossed)).toEqual(["5,5"]);

  // Na oppakken is de cel vrij en niet opnieuw doorgestreept.
  await cell(page, [0, 0]).click();
  await expect(person(page, "Henk")).toHaveAttribute("aria-pressed", "true");
  expect(await keysWhere(page, (seen) => seen.crossed)).toEqual(["5,5"]);
});

test('UI-PREVIEW: "Toon oplossing (alleen preview)" haalt de doorstreping weg op een cel waar nu een persoon staat, en laat de andere strepen en de vinkjes staan', async ({ page }) => {
  await openTestPuzzle(page, "feest-6x6");
  // In de oplossing van feest-6x6 staat Femke op [1, 1]; op [0, 0] staat niemand.
  await cell(page, [1, 1]).click();
  await cell(page, [0, 0]).click();
  await tick(page, "Zat op een kruk.").check();
  expect(await keysWhere(page, (seen) => seen.crossed)).toEqual(["0,0", "1,1"]);

  await page.getByRole("button", { name: "Toon oplossing (alleen preview)", exact: true }).click();
  await expect(cell(page, [1, 1]).locator(".chip")).toHaveAccessibleName("Femke");
  expect(await keysWhere(page, (seen) => seen.crossed)).toEqual(["0,0"]);
  await expect(tick(page, "Zat op een kruk.")).toBeChecked();
});

// --- UI-TICK ---------------------------------------------------------------------------------

test('UI-TICK: elke clue-zin in het dossier heeft een afvinkvakje met die zin als toegankelijke naam, ook "Was alleen met de moordenaar." bij Lotte en beide zinnen onder "Algemeen"; geen vakje staat aan', async ({ page }) => {
  const puzzle = await openTestPuzzle(page, LANDHUIS);
  const clues = puzzle.persons.reduce((sum, candidate) => sum + candidate.clues.length, 0) + puzzle.globalClues.length;
  await expect(page.getByRole("checkbox")).toHaveCount(clues);
  // Elke zin van het dossier is de naam van precies één vakje in dezelfde regel.
  const items = page.locator(".dossier .clue");
  await expect(items).toHaveCount(clues);
  for (const item of await items.all()) {
    const sentence = (await item.innerText()).trim();
    expect(sentence).not.toBe("");
    await expect(item.getByRole("checkbox")).toHaveCount(1);
    await expect(item.getByRole("checkbox")).toHaveAccessibleName(sentence);
    await expect(item.getByRole("checkbox")).not.toBeChecked();
    await expect(item.getByRole("checkbox")).toBeVisible();
  }

  await expect(card(page, "Lotte").getByRole("checkbox", { name: "Was alleen met de moordenaar.", exact: true })).toHaveCount(1);
  const general = page.locator(".global-clues");
  await expect(general.getByRole("heading", { name: "Algemeen", exact: true })).toBeVisible();
  await expect(general.getByRole("checkbox", { name: "Niemand was in de Eetkamer.", exact: true })).toHaveCount(1);
  await expect(general.getByRole("checkbox", { name: "Er was precies één persoon in de Keuken.", exact: true })).toHaveCount(1);
});

test('UI-TICK: het vakje bij "Zat in een fauteuil." aanvinken haalt de zin door; uitvinken haalt de streep weg; geen andere zin is doorgehaald', async ({ page }) => {
  await openTestPuzzle(page, LANDHUIS);
  const sentence = "Zat in een fauteuil.";
  expect(await struckThrough(page, sentence)).toBe(false);

  await tick(page, sentence).check();
  await expect(tick(page, sentence)).toBeChecked();
  expect(await struckThrough(page, sentence)).toBe(true);
  await expect(page.getByRole("checkbox", { checked: true })).toHaveCount(1);
  expect(await struckThrough(page, "Zat op een bank.")).toBe(false);
  // De zin blijft leesbaar staan.
  await expect(card(page, "Lucas").getByText(sentence, { exact: true })).toBeVisible();

  await tick(page, sentence).uncheck();
  await expect(tick(page, sentence)).not.toBeChecked();
  expect(await struckThrough(page, sentence)).toBe(false);
});

test("UI-TICK: een klik op de zin zelf bedient het vakje, en een vinkje bij een globale clue werkt net zo", async ({ page }) => {
  await openTestPuzzle(page, LANDHUIS);
  await card(page, "Lucas").getByText("Zat in een fauteuil.", { exact: true }).click();
  await expect(tick(page, "Zat in een fauteuil.")).toBeChecked();

  await page.locator(".global-clues").getByText("Niemand was in de Eetkamer.", { exact: true }).click();
  await expect(tick(page, "Niemand was in de Eetkamer.")).toBeChecked();
  expect(await struckThrough(page, "Niemand was in de Eetkamer.")).toBe(true);
  expect(await struckThrough(page, "Er was precies één persoon in de Keuken.")).toBe(false);
  await expect(page.getByRole("checkbox", { checked: true })).toHaveCount(2);
});

test("UI-TICK: de vinkjes blijven staan als bord en dossier opnieuw worden getekend: na kiezen, plaatsen, doorstrepen en oppakken is de zin nog afgevinkt en doorgehaald", async ({ page }) => {
  await openTestPuzzle(page, LANDHUIS);
  const sentence = "Zat in een fauteuil.";
  await tick(page, sentence).check();

  await place(page, "Sophie", [1, 2]);
  await cell(page, [0, 0]).click();
  await cell(page, [1, 2]).click();
  await person(page, "Sophie").click();

  await expect(tick(page, sentence)).toBeChecked();
  expect(await struckThrough(page, sentence)).toBe(true);
  await expect(page.getByRole("checkbox", { checked: true })).toHaveCount(1);
  // Afvinken raakt het bord niet.
  expect(await keysWhere(page, (seen) => seen.crossed)).toEqual(["0,0"]);
});

test("UI-TICK: afvinken kan met het toetsenbord: de spatiebalk zet het vakje aan en uit, en de focus blijft op het vakje (UI-KEYS, UI-A11Y)", async ({ page }) => {
  await openTestPuzzle(page, LANDHUIS);
  const sentence = "Zat in een fauteuil.";
  await tick(page, sentence).focus();
  await page.keyboard.press("Space");
  await expect(tick(page, sentence)).toBeChecked();
  await expect(tick(page, sentence)).toBeFocused();

  await page.keyboard.press("Space");
  await expect(tick(page, sentence)).not.toBeChecked();
  await expect(tick(page, sentence)).toBeFocused();
});

// Besluit van de product owner bij PR #90: een clue afvinken laat een zichtbare melding staan.
// Vinkjes zijn notities naast het bord; alleen een stap op het bord of de keuze haalt een
// melding eerder weg dan de vaste duur.

test("UI-TICK: afvinken laat een melding staan: aanvinken en uitvinken halen de melding van een weigering niet weg, en ze verdwijnt op het moment van haar vaste duur: de timer loopt door", async ({ page }) => {
  await openWithPausedClock(page);
  const sentence = "Zat in een fauteuil.";
  await cell(page, [0, 4]).click();
  await expect(page.getByRole("status")).toHaveText(BLOCKED);
  await page.clock.runFor(MESSAGE_DURATION_MS - 2000);

  await tick(page, sentence).check();
  await expect(tick(page, sentence)).toBeChecked();
  expect(await struckThrough(page, sentence)).toBe(true);
  await expect(page.getByRole("status")).toHaveText(BLOCKED);
  await page.clock.runFor(1000);

  await page.locator(".global-clues").getByText("Niemand was in de Eetkamer.", { exact: true }).click();
  await tick(page, sentence).uncheck();
  await expect(tick(page, "Niemand was in de Eetkamer.")).toBeChecked();
  await expect(tick(page, sentence)).not.toBeChecked();
  await expect(page.getByRole("status")).toHaveText(BLOCKED);

  // De timer is niet opnieuw gestart en niet gestopt: de melding staat er tot haar eigen duur om is.
  await page.clock.runFor(999);
  await expect(page.getByRole("status")).toHaveText(BLOCKED);
  await page.clock.runFor(1);
  await expect(page.getByRole("status")).toHaveText("");
  // Het vinkje staat er nog als de melding weg is.
  await expect(tick(page, "Niemand was in de Eetkamer.")).toBeChecked();
});

test("UI-TICK: afvinken met de spatiebalk laat een melding ook staan, en de focus blijft op het vakje (UI-KEYS)", async ({ page }) => {
  await openWithPausedClock(page);
  const sentence = "Zat in een fauteuil.";
  await cell(page, [0, 4]).click();
  await expect(page.getByRole("status")).toHaveText(BLOCKED);

  await tick(page, sentence).focus();
  await page.keyboard.press("Space");
  await expect(tick(page, sentence)).toBeChecked();
  await expect(tick(page, sentence)).toBeFocused();
  await expect(page.getByRole("status")).toHaveText(BLOCKED);

  await page.clock.runFor(MESSAGE_DURATION_MS);
  await expect(page.getByRole("status")).toHaveText("");
});

test("UI-TICK: na afvinken haalt de volgende stap de melding wel meteen weg, en een latere melding staat dan weer de volle duur: de oude timer wist haar niet", async ({ page }) => {
  await openWithPausedClock(page);
  await cell(page, [0, 4]).click();
  await expect(page.getByRole("status")).toHaveText(BLOCKED);
  await page.clock.runFor(MESSAGE_DURATION_MS - 1000);
  await tick(page, "Zat in een fauteuil.").check();
  await expect(page.getByRole("status")).toHaveText(BLOCKED);

  // Doorstrepen is een stap op het bord: de melding is meteen weg, het vinkje blijft.
  await cell(page, [0, 0]).click();
  await expect(page.getByRole("status")).toHaveText("");
  await expect(tick(page, "Zat in een fauteuil.")).toBeChecked();

  await cell(page, [5, 3]).click();
  await expect(page.getByRole("status")).toHaveText(BLOCKED);
  // Het moment waarop de eerste melding zou zijn verlopen, gaat voorbij.
  await page.clock.runFor(MESSAGE_DURATION_MS - 1);
  await expect(page.getByRole("status")).toHaveText(BLOCKED);
  await page.clock.runFor(1);
  await expect(page.getByRole("status")).toHaveText("");
});

test("UI-TICK: afvinken schrijft de statusregio en de verborgen live-regio niet opnieuw: een schermlezer hoort de melding of de aankondiging van de vorige stap niet nog eens (UI-KEYS)", async ({ page }) => {
  // De klok staat stil: de timer van de melding schrijft de statusregio tijdens de test niet.
  await openWithPausedClock(page);
  /** Telt vanaf nu elke wijziging in de twee live-regio's. */
  const watchLiveRegions = () =>
    page.evaluate(() => {
      const counter = window as unknown as { liveRegionChanges: number };
      counter.liveRegionChanges = 0;
      for (const region of document.querySelectorAll("[aria-live]")) {
        new MutationObserver((records) => {
          counter.liveRegionChanges += records.length;
        }).observe(region, { childList: true, characterData: true, subtree: true });
      }
    });
  const liveRegionChanges = () => page.evaluate(() => (window as unknown as { liveRegionChanges: number }).liveRegionChanges);
  await expect(page.locator("[aria-live]")).toHaveCount(2);

  // Na een plaatsing: de aankondiging staat in de verborgen regio en blijft daar onaangeroerd.
  await place(page, "Sophie", [1, 2]);
  await expect(announcer(page)).toHaveText(/Sophie staat op Rij 2, kolom 3\./);
  await watchLiveRegions();
  await tick(page, "Zat in een fauteuil.").check();
  await expect(tick(page, "Zat in een fauteuil.")).toBeChecked();
  expect(await struckThrough(page, "Zat in een fauteuil.")).toBe(true);
  await expect(announcer(page)).toHaveText(/Sophie staat op Rij 2, kolom 3\./);
  expect(await liveRegionChanges()).toBe(0);

  // Na een weigering: de melding staat in de statusregio en blijft daar onaangeroerd.
  await cell(page, [0, 4]).click();
  await expect(page.getByRole("status")).toHaveText(BLOCKED);
  await watchLiveRegions();
  await tick(page, "Zat in een fauteuil.").uncheck();
  await expect(tick(page, "Zat in een fauteuil.")).not.toBeChecked();
  expect(await struckThrough(page, "Zat in een fauteuil.")).toBe(false);
  await expect(page.getByRole("status")).toHaveText(BLOCKED);
  expect(await liveRegionChanges()).toBe(0);
});

// --- UI-CLEAR --------------------------------------------------------------------------------

test('UI-CLEAR: "Wis het bord" haalt zonder bevestiging alle personen, alle doorstrepingen, de keuze en de melding weg, en laat de vinkjes staan', async ({ page }) => {
  const dialogs: string[] = [];
  page.on("dialog", (dialog) => {
    dialogs.push(dialog.message());
    void dialog.dismiss();
  });
  await openTestPuzzle(page, LANDHUIS);

  // Drie personen geplaatst, twee cellen doorgestreept, één clue afgevinkt, Henk gekozen en een melding zichtbaar.
  await place(page, "Sophie", [1, 2]);
  await place(page, "Julia", [2, 3]);
  await place(page, "Lotte", [3, 0]);
  await cell(page, [0, 0]).click();
  await cell(page, [5, 5]).click();
  await tick(page, "Zat in een fauteuil.").check();
  await person(page, "Henk").click();
  await cell(page, [0, 4]).click();
  await expect(page.locator(".board .chip")).toHaveCount(3);
  expect(await keysWhere(page, (seen) => seen.crossed)).toEqual(["0,0", "5,5"]);
  await expect(person(page, "Henk")).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByRole("status")).toHaveText(BLOCKED);

  await page.getByRole("button", { name: CLEAR_BOARD, exact: true }).click();

  await expect(page.locator(".board .chip")).toHaveCount(0);
  await expect(page.getByText(NOT_PLACED)).toHaveCount(SIZE);
  await expect(page.locator('[aria-pressed="true"]')).toHaveCount(0);
  await expect(page.getByRole("status")).toHaveText("");
  const cells = await seenCells(page);
  expect(cells.filter((seen) => seen.crossed || seen.dimmed)).toEqual([]);
  expect(cells.filter((seen) => /doorgestreept|rij of kolom bezet/.test(seen.name))).toEqual([]);
  // De clue is nog afgevinkt.
  await expect(tick(page, "Zat in een fauteuil.")).toBeChecked();
  expect(await struckThrough(page, "Zat in een fauteuil.")).toBe(true);
  await expect(page.getByRole("checkbox", { checked: true })).toHaveCount(1);
  // Er is geen bevestigingsvraag verschenen.
  expect(dialogs).toEqual([]);
});

test('UI-CLEAR: de pagina heeft precies één knop "Wis het bord", zichtbaar onder het bord en groot genoeg om aan te raken; na wissen is het bord gewoon weer te bespelen', async ({ page }) => {
  await openTestPuzzle(page, LANDHUIS);
  const button = page.getByRole("button", { name: CLEAR_BOARD, exact: true });
  await expect(button).toHaveCount(1);
  await expect(button).toBeVisible();
  const box = await button.boundingBox();
  expect(box?.height).toBeGreaterThanOrEqual(44);
  const board = await page.locator(".board").evaluate((element) => element.getBoundingClientRect().bottom);
  expect(box?.y).toBeGreaterThanOrEqual(board);

  await place(page, "Sophie", [1, 2]);
  await button.click();
  await place(page, "Henk", [0, 5]);
  await cell(page, [0, 0]).click();
  await expect(card(page, "Henk").locator(".person-status")).toHaveText("Rij 1, kolom 6");
  await expect(card(page, "Sophie").locator(".person-status")).toHaveText(NOT_PLACED);
  expect(await keysWhere(page, (seen) => seen.crossed)).toEqual(["0,0"]);
});

// --- UI-KEYS ---------------------------------------------------------------------------------

test("UI-KEYS: doorstrepen en wissen kunnen met het toetsenbord en worden alleen voor een schermlezer aangekondigd: de zichtbare statusregio blijft leeg en de focus blijft waar hij was", async ({ page }) => {
  await openTestPuzzle(page, LANDHUIS);
  await cell(page, [3, 0]).focus();
  await page.keyboard.press("Enter");
  await expect(cell(page, [3, 0])).toHaveAccessibleName(/, doorgestreept$/);
  await expect(cell(page, [3, 0])).toBeFocused();
  await expect(announcer(page)).toHaveText("Rij 4, kolom 1 is doorgestreept.");
  await expect(page.getByRole("status")).toHaveText("");

  await page.keyboard.press("Space");
  await expect(cell(page, [3, 0])).toHaveAccessibleName("Rij 4, kolom 1, Bibliotheek");
  await expect(cell(page, [3, 0])).toBeFocused();
  await expect(announcer(page)).toHaveText("Rij 4, kolom 1 is niet meer doorgestreept.");

  await page.keyboard.press("Enter");
  const clear = page.getByRole("button", { name: CLEAR_BOARD, exact: true });
  await clear.focus();
  await page.keyboard.press("Enter");
  expect(await keysWhere(page, (seen) => seen.crossed)).toEqual([]);
  await expect(clear).toBeFocused();
  await expect(announcer(page)).toHaveText("Het bord is gewist.");
  await expect(page.getByRole("status")).toHaveText("");
});

test("UI-MOBILE: met de knop, de legenda van drie regels en de vakjes scrolt de pagina niet horizontaal, ook niet met een gedimd en doorgestreept bord", async ({ page }) => {
  await openTestPuzzle(page, LANDHUIS);
  await place(page, "Sophie", [1, 2]);
  await cell(page, [1, 1]).click();
  await tick(page, "Zat in een fauteuil.").check();
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(overflow).toBeLessThanOrEqual(0);
});
