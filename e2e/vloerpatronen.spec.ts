import type { Cell, Puzzle } from "../src/model/puzzle.js";
import { BOARD_CSS } from "../src/ui/board-css.js";
import { renderBoard } from "../src/ui/board.js";
import { initialPlayState } from "../src/ui/play-state.js";
import { CARD } from "../src/ui/style.js";
import { type Rgb, colorDistance, drawnCells, hexToRgb, pointIn, screenPixels, showBoard, type DrawnCell } from "./bord.js";
import { showOwnPage } from "./eigen-pagina.js";
import { expect, test, type Page } from "./fixtures.js";
import { golden } from "./testpuzzels.js";

/*
 * Het vloerpatroon verstopt niets (story #173; spec UI-ROOM, UI-BLOCK, UI-DIM, UI-CROSS, UI-A11Y): elk van de
 * 8 patronen met elk van de 8 kamerkleuren, gemeten in de pixels van het scherm. Welke kamer welk
 * patroon heeft en dat geen patroon op de arcering lijkt, bewijst src/ui/floor-pattern.test.ts.
 *
 * Geen testpuzzel heeft al die combinaties. Daarom zet deze test eigen borden in een lege pagina, met per
 * kolom een andere kleur en per rij een andere toestand. Ze doet geen verzoek naar de site.
 */

/** Per patroon een kamernaam die het heeft. */
const ROOM_BY_PATTERN: ReadonlyArray<readonly [pattern: string, room: string]> = [
  ["planken", "Woonkamer"],
  ["schaakbordtegels", "Keuken"],
  ["grote ruiten", "Balzaal"],
  ["tapijt met kleine ruitjes", "Hal"],
  ["blokparket", "Bibliotheek"],
  ["natuursteen", "Kelder"],
  ["grote vierkante tegels", "Serre"],
  ["stippen", "Speelkamer"],
];

/** De kleuren (kamer `i mod 8`) in de eerste vijf kolommen van de twee borden. In de zesde staan de personen. */
const COLORS_BY_BOARD = [[0, 1, 2, 3, 4], [5, 6, 7, 0, 1]] as const;

/** Wat er in elke rij te zien is; in rij 0 staan de kamernamen. */
const ROW = { plain: 1, hatched: 2, dimmed: 3, crossed: 4, dimmedAndHatched: 5 } as const;

/** Een bord met in elke kolom een kamer met deze naam. Kamer `i` heeft kleur `i mod 8` (UI-ROOM). */
async function showStates(page: Page, name: string, colors: readonly number[]): Promise<void> {
  const base = golden("feest-6x6");
  const columns = [0, 1, 2, 3, 4];
  const puzzle: Puzzle = {
    ...base,
    rooms: Array.from({ length: 8 }, (_, index) => ({ id: `k${index}`, name })),
    roomGrid: Array.from({ length: 6 }, () => [...colors, colors[4]].map((color) => `k${color}`)),
    objects: [ROW.hatched, ROW.dimmedAndHatched].flatMap((row) => columns.map((col) => ({ type: "plant" as const, cells: [[row, col] as Cell] }))),
  };
  const state = {
    ...initialPlayState(),
    // Iemand rechts in de rij dimt de rest van die rij.
    placements: new Map<string, Cell>([[base.persons[0]?.name ?? "", [ROW.dimmed, 5]], [base.persons[1]?.name ?? "", [ROW.dimmedAndHatched, 5]]]),
    crossed: new Set(columns.map((col) => `${ROW.crossed},${col}`)),
  };
  // Zonder meubels: het gaat om de vloer, de arcering, het dimmen en het kruis.
  await showOwnPage(page, `${BOARD_CSS}.furniture{visibility:hidden}`, renderBoard(puzzle, state));
}

/** De pixels in het midden van een cel, los van de lijnen en van de focusrand: 28 × 28 punten. */
function floorPixels(cell: DrawnCell, pixels: (point: { x: number; y: number }) => Rgb): Rgb[] {
  return Array.from({ length: 28 * 28 }, (_, index) => pixels(pointIn(cell, 0.14 + (0.72 * (index % 28)) / 27, 0.14 + (0.72 * Math.floor(index / 28)) / 27)));
}

/** Een kleur in grijstinten, van 0 tot 255. */
const gray = ([r, g, b]: Rgb): number => 0.2126 * r + 0.7152 * g + 0.0722 * b;

/** Het contrast tussen twee kleuren volgens WCAG. */
function contrast(a: Rgb, b: Rgb): number {
  const linear = (value: number): number => (value / 255 <= 0.04045 ? value / 255 / 12.92 : ((value / 255 + 0.055) / 1.055) ** 2.4);
  const light = ([r, g, b]: Rgb): number => 0.2126 * linear(r) + 0.7152 * linear(g) + 0.0722 * linear(b);
  const [first, second] = [light(a) + 0.05, light(b) + 0.05];
  return Math.max(first, second) / Math.min(first, second);
}

/** Het deel van de waarden dat onder `limit` ligt. */
const shareBelow = (values: readonly number[], limit: number): number => values.filter((value) => value < limit).length / values.length;

for (const [pattern, room] of ROOM_BY_PATTERN) {
  test(`UI-ROOM: op ${pattern} is bij elk van de 8 kleuren in grijstinten te zien of een cel gewoon, gearceerd, gedimd of doorgestreept is (UI-BLOCK, UI-DIM, UI-CROSS, UI-A11Y)`, async ({ page }) => {
    for (const colors of COLORS_BY_BOARD) {
      await showStates(page, room, colors);
      const cells = await drawnCells(page);
      const pixels = await screenPixels(page);
      colors.forEach((color, col) => {
        const grays = (row: number): number[] => floorPixels(cells[row * 6 + col] as DrawnCell, pixels).map(gray);
        const [plain, hatched, dimmed, crossed, both] = [ROW.plain, ROW.hatched, ROW.dimmed, ROW.crossed, ROW.dimmedAndHatched].map(grays) as [number[], number[], number[], number[], number[]];
        const [darkest, darkestDimmed] = [Math.min(...plain), Math.min(...dimmed)];
        const what = `kleur ${color}`;
        // Het patroon is te zien, en is nergens zo donker als de rest.
        expect(Math.max(...plain) - darkest, `${what}: het patroon`).toBeGreaterThan(10);
        // Gedimd: elk punt is donkerder dan het donkerste punt van een gewone vloer.
        expect(Math.max(...dimmed), `${what}: gedimd`).toBeLessThan(darkest);
        // Gearceerd: strepen die donkerder zijn dan het patroon, met de gewone vloer ertussen.
        expect(shareBelow(hatched, darkest - 15), `${what}: de strepen van de arcering`).toBeGreaterThan(0.15);
        expect(shareBelow(hatched, darkest - 2), `${what}: de vloer tussen de strepen`).toBeLessThan(0.7);
        expect(shareBelow(both, darkestDimmed - 12), `${what}: de strepen op een gedimde vloer`).toBeGreaterThan(0.12);
        // Doorgestreept: het kruis is nog veel donkerder, en eromheen is de vloer gewoon.
        expect(shareBelow(crossed, darkest - 70), `${what}: het kruis`).toBeGreaterThan(0.05);
        expect(shareBelow(crossed, darkest - 2), `${what}: de vloer naast het kruis`).toBeLessThan(0.4);
      });
    }
  });

  test(`UI-WALL: op ${pattern} is bij elk van de 8 kleuren de dunne lijn tussen twee cellen van een kamer over haar hele lengte te zien (UI-ROOM)`, async ({ page }) => {
    for (const colors of COLORS_BY_BOARD) {
      await showStates(page, room, colors);
      const cells = await drawnCells(page);
      const pixels = await screenPixels(page);
      colors.forEach((color, col) => {
        const cell = cells[ROW.plain * 6 + col] as DrawnCell;
        const darkest = Math.min(...floorPixels(cell, pixels).map(gray));
        // De lijn boven de cel: op elk punt is een van de drie pixels erop duidelijk donkerder dan het patroon.
        const seen = Array.from({ length: 40 }, (_, index) => pointIn(cell, 0.1 + (0.8 * index) / 39, 0)).filter(({ x, y }) => Math.min(...[-1, 0, 1].map((step) => gray(pixels({ x, y: y + step })))) < darkest - 10);
        expect(seen.length, `kleur ${color}`).toBe(40);
      });
    }
  });

  test(`UI-A11Y: op ${pattern} heeft een kamernaam bij elk van de 8 kleuren een contrast van minstens 4,5 : 1 met zijn bordje, dat de vloer helemaal bedekt (UI-ROOM)`, async ({ page }) => {
    for (const colors of COLORS_BY_BOARD) {
      await showStates(page, room, colors);
      await showBoard(page);
      const boxes = await page.locator(".room-name").evaluateAll((labels) =>
        labels.map((label) => {
          const { left, top, right, bottom } = label.getBoundingClientRect();
          return { left: Math.ceil(left), top: Math.ceil(top), right: Math.floor(right), bottom: Math.floor(bottom) };
        }),
      );
      expect(boxes).toHaveLength(colors.length);
      const named = await screenPixels(page);
      // Hetzelfde bord zonder de letters: zo is het hele bordje te meten, en hangt de meting niet van het font af.
      await page.addStyleTag({ content: ".room-name{color:transparent}" });
      const empty = await screenPixels(page);
      for (const { left, top, right, bottom } of boxes) {
        const points = Array.from({ length: (bottom - 3 - top) * (right - left) }, (_, index) => ({ x: left + (index % (right - left)), y: top + Math.floor(index / (right - left)) }));
        const text = points.map(named).reduce((a, b) => (gray(b) < gray(a) ? b : a));
        // Nergens op het bordje schijnt het patroon erdoor.
        const plate = points.map(empty);
        expect(Math.max(...plate.map((color) => colorDistance(color, hexToRgb(CARD)))), "het bordje").toBeLessThanOrEqual(2);
        expect(Math.min(...plate.map((color) => contrast(text, color)))).toBeGreaterThanOrEqual(4.5);
      }
    }
  });

  test(`UI-A11Y: op ${pattern} heeft de focusrand bij elk van de 8 kleuren een contrast van minstens 3 : 1 met elk punt van de vloer, gewoon en gedimd (UI-ROOM)`, async ({ page }) => {
    for (const colors of COLORS_BY_BOARD) {
      await showStates(page, room, colors);
      for (const row of [ROW.plain, ROW.dimmed]) {
        const col = 2;
        await page.locator(`.cell[data-row="${row}"][data-col="${col}"]`).focus();
        const cells = await drawnCells(page);
        const pixels = await screenPixels(page);
        const { x, y } = pointIn(cells[row * 6 + col] as DrawnCell, 0.5, 1);
        const ring = pixels({ x, y: y - 2 });
        expect(ring[2] - ring[0], "de rand is blauw").toBeGreaterThan(60);
        colors.forEach((color, at) => {
          const lowest = Math.min(...floorPixels(cells[row * 6 + at] as DrawnCell, pixels).map((floor) => contrast(ring, floor)));
          expect(lowest, `kleur ${color}, rij ${row}`).toBeGreaterThanOrEqual(3);
        });
      }
    }
  });
}
