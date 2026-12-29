import type { Cell, Puzzle } from "../src/model/puzzle.js";
import { BOARD_CSS, MARK_COLOR } from "../src/ui/board-css.js";
import { noteKey } from "../src/ui/notes.js";
import { initialPlayState } from "../src/ui/play-state.js";
import { progressKey, serializeProgress } from "../src/ui/saved-progress.js";
import { INK } from "../src/ui/style.js";
import { colorDistance, drawnCell, drawnCells, hasFocusRing, hexToRgb, pointIn, screenPixels, showBoard, without, type Pixels, type Point, type Rgb } from "./bord.js";
import { expect, test, type Page } from "./fixtures.js";
import { golden, openTestPuzzle } from "./testpuzzels.js";

/*
 * De kamer die oplicht bij aanwijzen met de muis en bij de cel met de focusrand (story #205; spec UI-LIGHT, besluit
 * V92), gemeten aan de pixels van het scherm. Bij welke zijden de kern hoort, bewijst src/ui/room-light.test.ts.
 */

const VILLA = golden("villa-6x6");
const CORE = hexToRgb(/\.light-core\{fill:(#[0-9A-F]{6})\}/.exec(BOARD_CSS)?.[1] ?? "");
/** Een kleur onder de dimlaag (UI-DIM). */
const DIM = /\.cell\.dimmed::before\{[^}]*background-color:rgba\((\d+),(\d+),(\d+),([\d.]+)\)/.exec(BOARD_CSS)?.slice(1).map(Number) ?? [];
const WALL = hexToRgb(INK);
const dimmed = (color: Rgb): Rgb => color.map((value, index) => value * (1 - (DIM[3] ?? 0)) + (DIM[index] ?? 0) * (DIM[3] ?? 0)) as Rgb;

const cell = (page: Page, [row, col]: Cell) => page.locator(`.cell[data-row="${row}"][data-col="${col}"]`);
const button = (page: Page, name: string) => page.getByRole("button", { name, exact: true });

/** Zet de muis op een plek in een cel, zonder te klikken. */
async function pointAt(page: Page, at: Cell, along = 0.5, down = 0.6): Promise<void> {
  const { x, y } = pointIn(await drawnCell(page, at), along, down);
  await page.mouse.move(x, y);
}

/** Zet de muis naast het bord, maar op de pagina. */
const pointAway = (page: Page): Promise<void> => page.mouse.move(2, 2);

/** De twee cellen langs elke lijn van het bord, de lijn zelf als twee hoekpunten, en de naam van de zijde. */
interface Line {
  name: string;
  from: Point;
  to: Point;
  rooms: [string | undefined, string | undefined];
}

async function boardLines(page: Page, puzzle: Puzzle): Promise<Line[]> {
  const cells = await drawnCells(page);
  const quad = (row: number, col: number) => cells[row * puzzle.size + col]?.quad;
  const room = (row: number, col: number): string | undefined => puzzle.roomGrid[row]?.[col];
  const lines: Line[] = [];
  for (let line = 0; line <= puzzle.size; line++) {
    for (let at = 0; at < puzzle.size; at++) {
      const [above, below] = [quad(line - 1, at), quad(line, at)];
      const [left, right] = [line === 0 ? undefined : quad(at, line - 1), line === puzzle.size ? undefined : quad(at, line)];
      const [a, b] = below !== undefined ? [below[0], below[1]] : [above?.[3], above?.[2]];
      const [c, d] = right !== undefined ? [right[0], right[3]] : [left?.[1], left?.[2]];
      if (a === undefined || b === undefined || c === undefined || d === undefined) throw new Error("geen cel");
      lines.push({ name: `boven [${line}, ${at}]`, from: a, to: b, rooms: [room(line - 1, at), room(line, at)] });
      lines.push({ name: `links van [${at}, ${line}]`, from: c, to: d, rooms: [room(at, line - 1), room(at, line)] });
    }
  }
  return lines;
}

/** De lijnen met een lichte kern volgens de pixels. Ligt de kern langs maar een deel, dan staat dat erbij. */
async function litLines(page: Page, puzzle: Puzzle, colors: readonly Rgb[] = [CORE]): Promise<string[]> {
  const lines = await boardLines(page, puzzle);
  const pixels = await screenPixels(page);
  return lines.flatMap(({ name, from, to }) => {
    // Net niet tot aan de hoeken: daar loopt de kern van een andere zijde. Dat hij de hoeken haalt, bewijst de unit-test.
    const steps = Array.from({ length: 22 }, (_, index) => 0.08 + index / 25);
    const hits = steps.filter((along) => colors.some((color) => colorDistance(pixels({ x: from.x + along * (to.x - from.x), y: from.y + along * (to.y - from.y) }), color) < 40)).length;
    return hits === 0 ? [] : [hits === steps.length ? name : `${name} (${hits} van ${steps.length})`];
  });
}

/** De lijnen rond een kamer volgens de spec: tussen een cel van de kamer en een cel erbuiten of de bordrand. */
const outline = async (page: Page, puzzle: Puzzle, id: string): Promise<string[]> =>
  (await boardLines(page, puzzle)).filter(({ rooms: [a, b] }) => (a === id) !== (b === id)).map(({ name }) => name);

/** Licht er precies deze kamer op, of zonder `id` geen? */
async function expectLit(page: Page, puzzle: Puzzle, id?: string): Promise<void> {
  expect(await litLines(page, puzzle)).toEqual(id === undefined ? [] : await outline(page, puzzle, id));
}

/**
 * Licht precies deze kamer op terwijl `focus` de focusrand heeft? Die ligt boven het licht en bedekt langs zijn cel de
 * helft van de kern; de zijden van die cel tellen daarom niet mee.
 */
async function expectLitWithFocus(page: Page, id: string, [row, col]: Cell): Promise<void> {
  const own = [`boven [${row}, ${col}]`, `boven [${row + 1}, ${col}]`, `links van [${row}, ${col}]`, `links van [${row}, ${col + 1}]`];
  const away = (names: string[]): string[] => names.filter((name) => !own.some((side) => name.startsWith(side)));
  const expected = away(await outline(page, VILLA, id));
  expect(expected.length).toBeGreaterThan(3);
  expect(away(await litLines(page, VILLA))).toEqual(expected);
}

/** Zet de focus met het toetsenbord op de tabstop van het bord. */
async function focusBoard(page: Page): Promise<void> {
  await button(page, "Controleer oplossing").focus();
  await page.keyboard.press("Shift+Tab");
  await expect(page.locator(".cell:focus-visible")).toHaveCount(1);
}

test("UI-LIGHT: wijst de muis [0, 0] van villa-6x6 aan, dan heeft elke muur rond de hele Balzaal een lichte kern, ook die van [4, 1] en [4, 2], en geen andere lijn (UI-WALL)", async ({ page }) => {
  await openTestPuzzle(page, "villa-6x6");
  await expectLit(page, VILLA);
  await pointAt(page, [0, 0]);
  await expectLit(page, VILLA, "balzaal");
  const lit = await litLines(page, VILLA);
  expect(lit).toHaveLength(20);
  expect(lit).toEqual(expect.arrayContaining(["boven [5, 1]", "boven [5, 2]", "links van [4, 1]", "links van [4, 3]"]));
});

test("UI-LIGHT: gaat de muis naar een andere kamer, dan licht alleen die op, ook op een meubel of een kamernaam, en naast het bord of buiten het venster licht er geen kamer op", async ({ page }) => {
  await openTestPuzzle(page, "villa-6x6");
  await pointAt(page, [0, 0]);
  await expectLit(page, VILLA, "balzaal");
  await pointAt(page, [1, 0]);
  await expectLit(page, VILLA, "hal");
  // De kamernaam van de Eetkamer, en de cactus op [2, 5].
  await pointAt(page, [0, 3], 0.2, 0.2);
  await expectLit(page, VILLA, "eetkamer");
  await pointAt(page, [2, 5]);
  await expectLit(page, VILLA, "eetkamer");
  await pointAway(page);
  await expectLit(page, VILLA);
  // De houten rand is geen cel.
  await pointAt(page, [3, 0]);
  await expectLit(page, VILLA, "balzaal");
  const { quad } = await drawnCell(page, [3, 0]);
  await page.mouse.move(quad[0].x - 12, quad[0].y + 20);
  await expectLit(page, VILLA);
  // Van een cel in één keer het venster uit.
  await pointAt(page, [3, 0]);
  await expectLit(page, VILLA, "balzaal");
  await page.mouse.move(-20, -20);
  await expectLit(page, VILLA);
});

test("UI-LIGHT: met de pijltjestoetsen licht de kamer op van de cel met de focusrand, en na Tab van het bord af geen meer (UI-KEYS)", async ({ page }) => {
  await openTestPuzzle(page, "villa-6x6");
  await focusBoard(page);
  await page.keyboard.press("ArrowRight");
  await page.keyboard.press("ArrowRight");
  expect(await hasFocusRing(page, [0, 2])).toBe(true);
  await expectLitWithFocus(page, "balzaal", [0, 2]);
  await page.keyboard.press("ArrowRight");
  await expectLitWithFocus(page, "eetkamer", [0, 3]);
  await page.keyboard.press("Tab");
  await expect(page.locator(".cell:focus")).toHaveCount(0);
  await expectLit(page, VILLA);
  // Ook als de focus nergens heen gaat, met een klik op een leeg stuk van de pagina.
  await page.keyboard.press("Shift+Tab");
  await expectLitWithFocus(page, "eetkamer", [0, 3]);
  await page.mouse.click(2, 2);
  await expect(page.locator(":focus")).toHaveCount(0);
  await expectLit(page, VILLA);
});

test("UI-LIGHT: wijst de muis een cel aan en heeft een andere cel de focusrand, dan telt wat het laatst begon of van cel veranderde, ook na een klik met Enter; er licht nooit meer dan één kamer op (UI-KEYS)", async ({ page }) => {
  await openTestPuzzle(page, "villa-6x6");
  await focusBoard(page);
  await pointAt(page, [1, 0]);
  await expectLitWithFocus(page, "hal", [0, 0]);
  await page.keyboard.press("ArrowRight");
  await expectLitWithFocus(page, "balzaal", [0, 1]);
  // Enter tekent de cellen opnieuw, onder een muis die stilstaat: dat is geen nieuw begin.
  await page.keyboard.press("Enter");
  await expect(cell(page, [0, 1])).toHaveClass(/crossed/);
  await expectLitWithFocus(page, "balzaal", [0, 1]);
  await pointAt(page, [1, 1]);
  await expectLitWithFocus(page, "hal", [0, 1]);
  await page.keyboard.press("Enter");
  await expect(cell(page, [0, 1])).not.toHaveClass(/crossed/);
  await expectLitWithFocus(page, "hal", [0, 1]);
  await pointAway(page);
  await expectLitWithFocus(page, "balzaal", [0, 1]);
});

test("UI-LIGHT: na een muisklik op een cel en de muis van het bord af licht er geen kamer op, ook al heeft de cel nog de focus; een pijltje geeft weer licht", async ({ page }) => {
  await openTestPuzzle(page, "villa-6x6");
  await cell(page, [0, 1]).click();
  // Na de klik zijn de cellen opnieuw getekend; het licht bleef staan.
  await expect(cell(page, [0, 1])).toHaveClass(/crossed/);
  await expectLit(page, VILLA, "balzaal");
  await pointAway(page);
  await expect(cell(page, [0, 1])).toBeFocused();
  expect(await hasFocusRing(page, [0, 1])).toBe(false);
  await expectLit(page, VILLA);
  // Met een toets wordt de focusrand zichtbaar, ook als de focus op zijn plek blijft: dan licht de kamer weer op.
  await page.keyboard.press("ArrowUp");
  expect(await hasFocusRing(page, [0, 1])).toBe(true);
  await expectLitWithFocus(page, "balzaal", [0, 1]);
  await page.keyboard.press("ArrowDown");
  await expectLitWithFocus(page, "hal", [1, 1]);
});

test("UI-LIGHT: een pen die een cel aanwijst laat haar kamer oplichten, net als de muis", async ({ page }) => {
  await openTestPuzzle(page, "villa-6x6");
  const { x, y } = pointIn(await drawnCell(page, [2, 1]), 0.5, 0.5);
  const session = await page.context().newCDPSession(page);
  await session.send("Input.dispatchMouseEvent", { type: "mouseMoved", x, y, pointerType: "pen" });
  await expectLit(page, VILLA, "hal");
});

// --- Het spel verandert niet ------------------------------------------------------------------

const storage = (page: Page): Promise<Record<string, string>> => page.evaluate(() => Object.fromEntries(Object.entries(window.localStorage)));

/** Alles op de pagina buiten de tekening van het bord. */
const pageWithoutDrawing = (page: Page): Promise<string> => page.evaluate(() => {
  const copy = document.body.cloneNode(true) as HTMLElement;
  for (const drawing of copy.querySelectorAll(".board-drawing")) drawing.remove();
  return copy.innerHTML;
});

/** Plaatst een persoon: kiest hem in het dossier en klikt op de cel. */
async function place(page: Page, person: string, at: Cell): Promise<void> {
  await page.locator(`.person-card[data-person="${person}"] .person-select`).click();
  await cell(page, at).click();
}

test("UI-LIGHT: gaat de muis alle cellen langs zonder te klikken, dan verandert er buiten de tekening van het bord niets: dezelfde knoppen, plaatsingen, doorstrepingen, keuze, melding en bewaarde gegevens (UI-SAVE, UI-MESSAGE)", async ({ page }) => {
  await openTestPuzzle(page, "villa-6x6");
  await place(page, "Anna", [4, 1]);
  await cell(page, [0, 2]).click();
  await page.locator('.person-card[data-person="Noor"] .person-select').click();
  await button(page, "Geef een hint").click();
  await expect(page.getByRole("status")).toHaveText(/^Hint: /);
  await pointAway(page);
  const [html, saved] = [await pageWithoutDrawing(page), await storage(page)];
  expect(Object.keys(saved)).toHaveLength(1);
  const cells = await page.locator(".cell").elementHandles();
  await page.evaluate(() => {
    const seen = { cells: 0, light: 0 };
    Object.assign(window, { seen });
    new MutationObserver((records) => {
      for (const { target } of records) seen[(target as Element).closest(".board-drawing") === null ? "cells" : "light"]++;
    }).observe(document.body, { subtree: true, childList: true, attributes: true, characterData: true });
  });
  for (let row = 0; row < 6; row++) for (let col = 0; col < 6; col++) await pointAt(page, [row, col]);
  // Alleen bij een andere kamer verandert de tekening: drie lagen in twee beelden.
  const steps = VILLA.roomGrid.flat().filter((id, index, all) => id !== all[index - 1]).length;
  expect(await page.evaluate(() => (window as unknown as { seen: unknown }).seen)).toEqual({ cells: 0, light: 6 * steps });
  await pointAway(page);
  expect(await pageWithoutDrawing(page)).toBe(html);
  expect(await storage(page)).toEqual(saved);
  const now = await page.locator(".cell").elementHandles();
  expect(await page.evaluate(([before, after]) => before?.every((element, index) => element === after?.[index]), [cells, now])).toBe(true);
});

test("UI-LIGHT: elk punt op het bord geeft dezelfde cel als zonder oplichten, en er verschuift niets (UI-VIEW)", async ({ page }) => {
  await openTestPuzzle(page, "villa-6x6");
  await showBoard(page);
  const measure = () => page.evaluate(() => {
    const boxes = [...document.querySelectorAll("body *")].filter((element) => element.closest(".board-drawing") === null).map((element) => Object.values(element.getBoundingClientRect().toJSON()).join(" "));
    const { left, top, right, bottom } = document.querySelector(".board")?.getBoundingClientRect() ?? new DOMRect();
    const hits: string[] = [];
    for (let y = top; y < bottom; y += 2) for (let x = left; x < right; x += 2) hits.push(document.elementFromPoint(x, y)?.closest(".cell")?.getAttribute("aria-label") ?? "-");
    return { boxes, hits };
  });
  const before = await measure();
  expect(new Set(before.hits).size).toBe(37);
  await pointAt(page, [3, 1]);
  await expectLit(page, VILLA, "balzaal");
  expect(await measure()).toEqual(before);
});

test('UI-LIGHT: op een vergrendeld bord licht de kamer van de aangewezen cel op, en blijft "Opgelost. …" staan (UI-LOCK)', async ({ page }) => {
  await openTestPuzzle(page, "villa-6x6");
  await button(page, "Toon oplossing (alleen preview)").click();
  await button(page, "Controleer oplossing").click();
  await expect(page.getByRole("status")).toHaveText(/^Opgelost\. /);
  await pointAt(page, [5, 5]);
  // Elke cel zonder persoon is hier gedimd, en de kern erlangs ook. Meubels en pionnen hebben soms net zo'n kleur.
  const lit = await without(page, ".furniture,.chip", () => litLines(page, VILLA, [CORE, dimmed(CORE)]));
  expect(lit).toEqual(await outline(page, VILLA, "biljartkamer"));
  await expect(page.getByRole("status")).toHaveText(/^Opgelost\. /);
});

// --- Alle tekens blijven zichtbaar --------------------------------------------------------------

/** De helderheid van een kleur (WCAG), van 0 tot 1. */
function luminance(color: Rgb): number {
  const [r, g, b] = color.map((value) => (value / 255 <= 0.04045 ? value / 255 / 12.92 : ((value / 255 + 0.055) / 1.055) ** 2.4)) as Rgb;
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}
const contrast = (a: Rgb, b: Rgb): number => (Math.max(luminance(a), luminance(b)) + 0.05) / (Math.min(luminance(a), luminance(b)) + 0.05);

/** De gemiddelde kleur in een raster over het midden van een cel. */
function average(pixels: Pixels, points: readonly Point[]): Rgb {
  const colors = points.map(pixels);
  return [0, 1, 2].map((channel) => colors.reduce((sum, color) => sum + (color[channel] ?? 0), 0) / colors.length) as Rgb;
}

/** Punten in een raster over een deel van een cel. */
const area = (at: Parameters<typeof pointIn>[0], from: number, to: number): Point[] => {
  const steps = Array.from({ length: 15 }, (_, index) => from + ((to - from) * index) / 14);
  return steps.flatMap((down) => steps.map((along) => pointIn(at, along, down)));
};

/** Het deel van de punten waar het verbergen van `selector` iets verandert. */
async function shareOf(page: Page, selector: string, points: readonly Point[]): Promise<number> {
  const shown = await screenPixels(page, 2);
  const hidden = await without(page, selector, () => screenPixels(page, 2));
  return points.filter((point) => colorDistance(shown(point), hidden(point)) > 40).length / points.length;
}

test.describe("met twee beeldpunten per pixel", () => {
  test.use({ deviceScaleFactor: 2 });

  test("UI-LIGHT: in een kamer die oplicht blijven de gedimde cel, het kruis, de markering, de focusrand, de pion, de notitie en de kamernaam te zien, en ze liggen boven het licht (UI-A11Y, UI-DIM, UI-CROSS, UI-MARK, UI-NOTE, UI-ROOM)", async ({ page }) => {
    await openTestPuzzle(page, "villa-6x6");
    // Een notitie van Sem op [1, 2], in de Balzaal, uit de bewaarde voortgang.
    await page.evaluate(([key, value]) => window.localStorage.setItem(key, value), [progressKey("villa-6x6"), serializeProgress(VILLA, { ...initialPlayState(), notes: new Set([noteKey("Sem", [1, 2])]) })] as const);
    await page.reload();
    await page.evaluate(() => document.fonts.ready);
    await place(page, "Lars", [1, 4]);
    await place(page, "Anna", [4, 1]);
    await cell(page, [0, 2]).click();
    for (let click = 0; click < 3; click++) await button(page, "Geef een hint").click();
    await expect(cell(page, [2, 2])).toHaveClass(/marked/);
    await focusBoard(page);
    await page.keyboard.press("ArrowDown");
    await page.keyboard.press("ArrowDown");
    await page.keyboard.press("ArrowDown");
    await expect(cell(page, [3, 2])).toBeFocused();
    await expect(cell(page, [2, 2])).toHaveClass(/marked/);
    await pointAway(page);
    const cells = await drawnCells(page);
    const at = (row: number, col: number) => cells[row * 6 + col] as (typeof cells)[number];
    const pixels = await screenPixels(page, 2);

    // [3, 1] is gedimd door Anna in kolom 2, [3, 0] niet; allebei in de Balzaal.
    expect(luminance(average(pixels, area(at(3, 0), 0.2, 0.8)))).toBeGreaterThan(1.4 * luminance(average(pixels, area(at(3, 1), 0.2, 0.8))));
    expect(await hasFocusRing(page, [3, 2])).toBe(true);
    expect(await shareOf(page, ".cross", area(at(0, 2), 0.3, 0.7))).toBeGreaterThan(0.1);
    // De strepen van de markering en de letters van de naam zijn in een kamer die oplicht precies zoals zonder licht.
    const cord = [0.1, 0.9].flatMap((along) => Array.from({ length: 60 }, (_, index) => ({ ...pointIn(at(2, 2), along === 0.1 ? 0 : 1, 0.1 + index / 75) })).map(({ x, y }) => ({ x: x + (along === 0.1 ? 2.75 : -2.75), y })));
    const green = hexToRgb(MARK_COLOR);
    const greens = cord.filter((point) => colorDistance(pixels(point), green) < 50).length;
    expect(greens).toBeGreaterThan(0.35 * cord.length);
    const dark = await without(page, "[class^=light-]", () => screenPixels(page, 2));
    expect(cord.filter((point) => colorDistance(pixels(point), dark(point)) > 8)).toEqual([]);
    const name = await page.locator(".room-name").first().boundingBox();
    if (name === null) throw new Error("geen kamernaam");
    const letters = Array.from({ length: 200 }, (_, index) => ({ x: name.x + 1 + ((index % 20) / 20) * (name.width - 3), y: name.y + 1 + (Math.floor(index / 20) / 10) * (name.height - 3) }));
    expect(letters.filter((point) => colorDistance(pixels(point), dark(point)) > 8)).toEqual([]);
    const chip = await cell(page, [4, 1]).locator(".chip-face, .chip").first().boundingBox();
    if (chip === null) throw new Error("geen pion");
    const middle = { x: chip.x + chip.width / 2, y: chip.y + chip.height / 2 };
    expect(colorDistance(pixels(middle), dark(middle))).toBeLessThanOrEqual(8);
    const note = await cell(page, [1, 2]).locator(".note").boundingBox();
    if (note === null) throw new Error("geen notitie");
    const face = Array.from({ length: 100 }, (_, index) => ({ x: note.x + 1.5 + ((index % 10) / 9) * (note.width - 3), y: note.y + 1.5 + (Math.floor(index / 10) / 9) * (note.height - 3) }));
    expect(await shareOf(page, ".note", face)).toBeGreaterThan(0.5);
    expect(face.filter((point) => colorDistance(pixels(point), dark(point)) > 8)).toEqual([]);
  });

  test("UI-LIGHT: de lichte kern heeft minstens 3 : 1 contrast met de donkere muur aan beide kanten, ook langs een gedimde cel (UI-DIM, UI-WALL)", async ({ page }) => {
    await openTestPuzzle(page, "villa-6x6");
    await place(page, "Anna", [4, 1]);
    await pointAt(page, [3, 0]);
    const pixels = await screenPixels(page, 2);
    const cells = await drawnCells(page);
    // De muur loopt van de zijde uit dezelfde verhouding mee als de cel: een cel is 100 eenheden, de muur 13 en de kern 7.
    const [core, edge] = [0.015, 0.05];
    // Boven [3, 1] (gedimd) ligt [2, 1] van de Hal (ook gedimd), boven [3, 0] ligt [2, 0]; rechts van [3, 2] ligt [3, 3].
    for (const [row, col, isDimmed] of [[3, 1, true], [3, 0, false]] as const) {
      await expect(cell(page, [row, col])).toHaveClass(isDimmed ? /dimmed/ : /^(?!.*dimmed)/);
      const at = cells[row * 6 + col] as (typeof cells)[number];
      const above = cells[(row - 1) * 6 + col] as (typeof cells)[number];
      for (const along of [0.2, 0.5, 0.8]) {
        for (const [inner, outer] of [[pointIn(at, along, core), pointIn(at, along, edge)], [pointIn(above, along, 1 - core), pointIn(above, along, 1 - edge)]] as const) {
          expect(contrast(pixels(inner), pixels(outer)), `[${row}, ${col}] op ${along}`).toBeGreaterThanOrEqual(3);
          expect(colorDistance(pixels(outer), WALL)).toBeLessThan(40);
        }
      }
    }
  });

  test("UI-LIGHT: in een kamer die oplicht is de arcering van een cel met een blokkerend object te zien (UI-BLOCK)", async ({ page }) => {
    await openTestPuzzle(page, "villa-6x6");
    await pointAt(page, [0, 4]);
    await expectLit(page, VILLA, "eetkamer");
    expect(await shareOf(page, ".hatch", area(await drawnCell(page, [2, 5]), 0.1, 0.9))).toBeGreaterThan(0.15);
  });
});
