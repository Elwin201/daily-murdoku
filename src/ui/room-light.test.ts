import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { parsePuzzle, type Cell, type Puzzle } from "../model/puzzle.js";
import { BOARD_CSS, FOCUS_COLOR, MARK_COLOR } from "./board-css.js";
import { BOARD_VIEWS } from "./board-drawing.js";
import { projectBoard, type Point } from "./board-projection.js";
import { renderBoard, renderLegend } from "./board.js";
import { randomBoard } from "./random-board-fixture.js";
import { type LightClaims, type LightSource, TAP_LIGHT_MS, claimLight, litRoom, roomLightPaths, roomSides } from "./room-light.js";
import { INK } from "./style.js";

/*
 * De kamer die oplicht (story #205; spec UI-LIGHT, besluit V92): bij welke zijden de lichte kern hoort, waar hij op
 * het schuine bord ligt en welke kamer aan de beurt is. Muis, toetsenbord en pixels staan in e2e/kamer-oplichten.spec.ts.
 */

function golden(name: string): Puzzle {
  const parsed = parsePuzzle(readFileSync(new URL(`../../src/fixtures/golden/${name}.puzzle.json`, import.meta.url), "utf8"));
  assert.ok(parsed.ok);
  return parsed.value;
}

const VILLA = golden("villa-6x6");
const RANDOM = [2, 3, 4, 6, 7].flatMap((size) => Array.from({ length: 6 }, (_, index) => randomBoard(VILLA, 100 * size + index, size, 2 + index)));
const BOARDS = [VILLA, golden("landhuis-6x6"), golden("feest-6x6"), ...RANDOM];

/** Een zijde van een cel, als "x0,y0 x1,y1" in cellen: x langs de kolommen, y langs de rijen. */
const horizontal = (row: number, col: number): string => `${col},${row} ${col + 1},${row}`;
const vertical = (row: number, col: number): string => `${col},${row} ${col},${row + 1}`;

const sidesOf = (puzzle: Puzzle, id: string): string[] => roomSides(puzzle, id).map(([x0, y0, x1, y1]) => `${x0},${y0} ${x1},${y1}`).sort();

test("UI-LIGHT: bij de Balzaal van villa-6x6, die een hoek om gaat, hoort de kern bij precies de 20 zijden rond de hele kamer, ook die van [4, 1] en [4, 2] (UI-WALL)", () => {
  // Balzaal: rij 1 kolom 1-3; [1, 2]; [2, 2]; rij 4 kolom 1-3; [4, 1] en [4, 2].
  const expected = [
    // Boven: de rand van het bord, en [3, 0] en [3, 1] onder de Hal.
    horizontal(0, 0), horizontal(0, 1), horizontal(0, 2), horizontal(3, 0), horizontal(3, 1),
    // Onder: [0, 0] en [0, 1] boven de Hal, [3, 0] boven de Biljartkamer, [4, 1] en [4, 2].
    horizontal(1, 0), horizontal(1, 1), horizontal(4, 0), horizontal(5, 1), horizontal(5, 2),
    // Links: de rand van het bord bij [0, 0] en [3, 0], de Hal bij [1, 2] en [2, 2], en [4, 1].
    vertical(0, 0), vertical(3, 0), vertical(1, 2), vertical(2, 2), vertical(4, 1),
    // Rechts: van boven naar beneden bij kolom 3.
    vertical(0, 3), vertical(1, 3), vertical(2, 3), vertical(3, 3), vertical(4, 3),
  ];
  assert.deepEqual(sidesOf(VILLA, "balzaal"), expected.sort());
});

test("UI-LIGHT: op elk bord heeft precies elke zijde tussen een cel van de kamer en een cel erbuiten of de bordrand één keer een kern, en geen andere zijde (UI-WALL)", () => {
  for (const puzzle of BOARDS) {
    const room = (row: number, col: number): string | undefined => puzzle.roomGrid[row]?.[col];
    for (const { id } of puzzle.rooms) {
      const expected: string[] = [];
      for (let line = 0; line <= puzzle.size; line++) {
        for (let along = 0; along < puzzle.size; along++) {
          if ((room(line - 1, along) === id) !== (room(line, along) === id)) expected.push(horizontal(line, along));
          if ((room(along, line - 1) === id) !== (room(along, line) === id)) expected.push(vertical(along, line));
        }
      }
      assert.deepEqual(sidesOf(puzzle, id), expected.sort(), `N=${puzzle.size}, kamer ${id}`);
    }
  }
});

// --- Waar het licht op het schuine bord ligt ----------------------------------------------------

/** De vierhoeken van een pad. */
const quads = (d: string): Point[][] =>
  d.split("M").filter(Boolean).map((part) => part.replace("Z", "").split("L").map((pair) => {
    const [x = Number.NaN, y = Number.NaN] = pair.split(" ").map(Number);
    return { x, y };
  }));

/** Ligt het punt in een van de vierhoeken? Hun hoeken lopen met de klok mee. */
const covers = (shapes: readonly Point[][], { x, y }: Point): boolean =>
  shapes.some((points) => points.every((a, index) => {
    const b = points[(index + 1) % points.length] ?? a;
    return (b.x - a.x) * (y - a.y) - (b.y - a.y) * (x - a.x) >= 0;
  }));

test("UI-LIGHT: in beide beelden loopt de kern over de hele lengte van elke zijde, met aan beide kanten een strook muur, en ligt er geen kern op een andere lijn (UI-VIEW)", () => {
  for (const puzzle of [VILLA, golden("feest-6x6"), ...RANDOM.slice(0, 12)]) {
    for (const view of BOARD_VIEWS) {
      const { project } = projectBoard(puzzle.size, view.width);
      for (const { id } of puzzle.rooms) {
        const paths = roomLightPaths(puzzle, id, view);
        const [wall, core] = [quads(paths.wall), quads(paths.core)];
        const lit = new Set(sidesOf(puzzle, id));
        const what = `N=${puzzle.size}, ${id}, ${view.name}`;
        for (let line = 0; line <= puzzle.size; line++) {
          for (let at = 0; at < puzzle.size; at++) {
            for (const upright of [false, true]) {
              const side = upright ? vertical(at, line) : horizontal(line, at);
              /** Een punt langs de zijde, `off` cellen ernaast. */
              const point = (along: number, off: number): Point => (upright ? project(line + off, at + along) : project(at + along, line + off));
              if (!lit.has(side)) {
                assert.ok(!covers(core, point(0.5, 0)), `${what}: ${side} heeft een kern`);
                continue;
              }
              for (const along of [0, 0.1, 0.5, 0.9, 1]) assert.ok(covers(core, point(along, 0)), `${what}: ${side} mist de kern op ${along}`);
              // De muur is een zestigste van het bord dik; zijn buitenste strook blijft aan beide kanten donker.
              for (const off of [-1, 1].map((sign) => sign * (4.5 / 600) * puzzle.size)) {
                assert.ok(covers(wall, point(0.5, off)), `${what}: ${side} mist de muur naast de kern`);
                assert.ok(!covers(core, point(0.5, off)), `${what}: de kern van ${side} vult de hele muur`);
              }
            }
          }
        }
      }
    }
  }
});

test("UI-LIGHT: de lichtere vloer is precies de vloer van de kamer, en zonder kamer is er geen licht", () => {
  for (const view of BOARD_VIEWS) {
    const { project } = projectBoard(6, view.width);
    const floor = quads(roomLightPaths(VILLA, "balzaal", view).floor);
    VILLA.roomGrid.forEach((line, row) => {
      line.forEach((id, col) => {
        assert.equal(covers(floor, project(col + 0.5, row + 0.5)), id === "balzaal", `[${row}, ${col}]`);
      });
    });
    assert.deepEqual(roomLightPaths(VILLA, undefined, view), { floor: "", wall: "", core: "" });
  }
});

test("UI-LIGHT: in elk beeld ligt de lichtere vloer onder de arcering, en de kern op de muren en onder de meubels; het licht zit niet in de cellen en staat uit tot er een kamer oplicht (UI-BLOCK, UI-ICON)", () => {
  const html = renderBoard(VILLA);
  const drawings = html.match(/<svg class="board-drawing[\s\S]*?<\/svg>/g) ?? [];
  assert.equal(drawings.length, 2);
  for (const drawing of drawings) {
    const layers = ['<g class="floor-patterns">', '<path class="light-floor" d=""/>', '<path class="hatch"', '<path class="walls"', '<path class="light-wall" d=""/>', '<path class="light-core" d=""/>', '<g class="furniture">'];
    const places = layers.map((layer) => drawing.indexOf(layer));
    assert.ok(places.every((place) => place >= 0), places.join(", "));
    assert.deepEqual(places, [...places].sort((a, b) => a - b));
  }
  assert.equal(html.split("light-").length - 1, 6, "drie lagen per beeld en verder niets");
  assert.doesNotMatch(renderLegend(), /light/);
});

// --- De kleuren ---------------------------------------------------------------------------------

type Rgb = readonly [number, number, number];

const rgb = (hex: string): Rgb => [1, 3, 5].map((at) => Number.parseInt(hex.slice(at, at + 2), 16)) as unknown as Rgb;
const linear = (channel: number): number => (channel / 255 <= 0.04045 ? channel / 255 / 12.92 : ((channel / 255 + 0.055) / 1.055) ** 2.4);
const luminance = ([r, g, b]: Rgb): number => 0.2126 * linear(r) + 0.7152 * linear(g) + 0.0722 * linear(b);
const contrast = (a: Rgb, b: Rgb): number => (Math.max(luminance(a), luminance(b)) + 0.05) / (Math.min(luminance(a), luminance(b)) + 0.05);

/** De kleur uit de stijl van de kern. */
function coreColor(): string {
  const color = /\.light-core\{fill:(#[0-9A-F]{6})\}/.exec(BOARD_CSS)?.[1];
  assert.ok(color !== undefined, "de stijl heeft geen kleur voor de kern");
  return color;
}

test("UI-LIGHT: de kern heeft minstens 3 : 1 contrast met de muur, ook waar de dimlaag over allebei ligt (UI-DIM)", () => {
  const dim = /\.cell\.dimmed::before\{[^}]*background-color:rgba\((\d+),(\d+),(\d+),([\d.]+)\)/.exec(BOARD_CSS)?.slice(1).map(Number);
  assert.ok(dim !== undefined);
  const opacity = dim[3] ?? 0;
  const dimmed = (color: Rgb): Rgb => color.map((value, index) => value * (1 - opacity) + (dim[index] ?? 0) * opacity) as unknown as Rgb;
  const [core, wall] = [rgb(coreColor()), rgb(INK)];
  assert.ok(contrast(core, wall) >= 3);
  assert.ok(contrast(dimmed(core), dimmed(wall)) >= 3);
  assert.match(BOARD_CSS, new RegExp(`\\.light-wall\\{fill:${INK}\\}`));
});

test("UI-LIGHT: de kern heeft een andere kleur dan de markering, de focusrand en een doorstreping, en er is geen animatie (UI-MARK, UI-CROSS)", () => {
  const cross = /\.cross\{[^}]*stroke:(#[0-9A-F]{6})/.exec(BOARD_CSS)?.[1];
  assert.ok(cross !== undefined);
  for (const other of [MARK_COLOR, FOCUS_COLOR, cross]) assert.ok(contrast(rgb(coreColor()), rgb(other)) >= 3, other);
  assert.doesNotMatch(BOARD_CSS, /transition|animation|@keyframes/);
});

// --- Welke kamer oplicht ------------------------------------------------------------------------

const [BALLROOM, HALL, DINING]: readonly Cell[] = [[0, 0], [1, 0], [0, 3]];

/** De kamer na een reeks stappen, elk een aanleiding met haar cel, of zonder cel als ze ophoudt. */
const after = (...steps: ReadonlyArray<[LightSource, Cell | undefined]>): string | undefined =>
  litRoom(VILLA, steps.reduce<LightClaims>((claims, [source, cell]) => claimLight(claims, source, cell), []));

test("UI-LIGHT: zonder aanleiding licht er geen kamer op, en met de muis of de focusrand op een cel de kamer van die cel", () => {
  assert.equal(after(), undefined);
  assert.equal(after(["pointer", BALLROOM]), "balzaal");
  assert.equal(after(["focus", DINING]), "eetkamer");
  assert.equal(after(["pointer", BALLROOM], ["pointer", HALL]), "hal");
  assert.equal(after(["pointer", BALLROOM], ["pointer", undefined]), undefined);
  assert.equal(after(["focus", BALLROOM], ["focus", undefined]), undefined);
});

test("UI-LIGHT: wijst de muis een cel aan en heeft een andere cel de focusrand, dan telt wat het laatst begon of van cel veranderde; houdt dat op, dan telt het andere", () => {
  assert.equal(after(["focus", BALLROOM], ["pointer", HALL]), "hal");
  assert.equal(after(["pointer", HALL], ["focus", BALLROOM]), "balzaal");
  assert.equal(after(["focus", BALLROOM], ["pointer", HALL], ["focus", DINING]), "eetkamer");
  assert.equal(after(["focus", BALLROOM], ["pointer", HALL], ["pointer", undefined]), "balzaal");
  assert.equal(after(["pointer", HALL], ["focus", BALLROOM], ["focus", undefined]), "hal");
  // Naar een andere cel van dezelfde kamer is ook "van cel veranderd".
  assert.equal(after(["pointer", BALLROOM], ["focus", HALL], ["pointer", [0, 1]]), "balzaal");
});

test("UI-LIGHT: dezelfde cel nog eens melden, zoals na het opnieuw tekenen van de cellen, telt niet als opnieuw begonnen", () => {
  assert.equal(after(["pointer", HALL], ["focus", BALLROOM], ["pointer", [...HALL as Cell]]), "balzaal");
  assert.equal(after(["focus", BALLROOM], ["pointer", HALL], ["focus", [0, 0]]), "hal");
});

test("UI-LIGHT: na een tik licht de kamer van die cel op, 1 tot 3 seconden, en een tik op dezelfde cel telt weer als het laatst begonnen", () => {
  assert.ok(TAP_LIGHT_MS >= 1000 && TAP_LIGHT_MS <= 3000);
  assert.equal(after(["tap", BALLROOM]), "balzaal");
  assert.equal(after(["tap", BALLROOM], ["tap", HALL]), "hal");
  assert.equal(after(["tap", BALLROOM], ["tap", undefined]), undefined);
  assert.equal(after(["pointer", DINING], ["tap", HALL], ["tap", undefined]), "eetkamer");
  assert.equal(after(["tap", HALL], ["pointer", DINING], ["tap", HALL]), "hal");
  assert.equal(after(["tap", HALL], ["pointer", DINING], ["tap", undefined]), "eetkamer");
});

test("UI-LIGHT: de kamer van de kamermelding licht alleen op als muis, focusrand en tik niet gelden (UI-CHECK)", () => {
  const withMessage = (claims: LightClaims): string | undefined => litRoom(VILLA, claims, BALLROOM);
  assert.equal(withMessage([]), "balzaal");
  for (const source of ["pointer", "focus", "tap"] as const) {
    const claims = claimLight([], source, HALL);
    assert.equal(withMessage(claims), "hal", source);
    assert.equal(withMessage(claimLight(claims, source, undefined)), "balzaal", source);
  }
});
