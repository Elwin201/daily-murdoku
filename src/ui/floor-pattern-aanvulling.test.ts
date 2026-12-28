import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { parsePuzzle, type Cell, type Puzzle } from "../model/puzzle.js";
import { FOCUS_COLOR } from "./board-css.js";
import { type DrawnBoard, drawnBoard } from "./board-drawing-fixture.js";
import { BOARD_VIEWS, ROOM_PALETTE } from "./board-drawing.js";
import { renderBoard } from "./board.js";
import { FLOOR_PATTERNS, type FloorPattern, floorPatternIndex } from "./floor-pattern.js";
import { PAGE_CSS } from "../site.js";
import { CARD, INK, PAPER } from "./style.js";

/*
 * Aanvulling op floor-pattern.test.ts (spec UI-ROOM, UI-A11Y; besluit V88; story #173): wat die tests niet vangen.
 * - Een patroon dat maar een deel van zijn cel vult, in de tekening of in de patronen zelf.
 * - Een kamernaam die ook een eigenschap van een gewoon object is.
 * - De volgorde van de lagen: het patroon ligt onder de arcering, de lijnen en de muren.
 * - De focuskleur op de rest van de site, en tegenover de muur.
 * Wat een pixel moet laten zien, meet e2e/vloerpatronen-aanvulling.spec.ts.
 */

const GOLDEN_DIR = new URL("../../src/fixtures/golden/", import.meta.url);

function golden(name: string): Puzzle {
  const parsed = parsePuzzle(readFileSync(new URL(`${name}.puzzle.json`, GOLDEN_DIR), "utf8"));
  assert.ok(parsed.ok, `golden fixture ${name} is niet in te lezen`);
  return parsed.value;
}

/** Een kamernaam per patroon, uit de kamerlijst; alleen dat de namen verschillende patronen hebben, doet ertoe. */
const ROOM_BY_PATTERN = ["Woonkamer", "Keuken", "Balzaal", "Hal", "Bibliotheek", "Kelder", "Serre", "Speelkamer"];

/** Een bord van 4 × 4 met één patroon over de hele vloer: twee kamers van dezelfde naam. */
function onePattern(pattern: number): Puzzle {
  const name = ROOM_BY_PATTERN[pattern] ?? "";
  return {
    ...golden("tuinhuis-4x4"),
    rooms: [{ id: "a", name }, { id: "b", name }],
    roomGrid: [0, 1, 2, 3].map(() => ["a", "a", "b", "b"]),
    objects: [],
  };
}

const boardOf = (puzzle: Puzzle, view: number): DrawnBoard => drawnBoard(renderBoard(puzzle), puzzle, BOARD_VIEWS[view] as (typeof BOARD_VIEWS)[number]);

// --- Het patroon vult zijn hele cel ---------------------------------------------------------------

/** Heeft het patroon in zijn eigen coördinaten (0 tot 1, plat) op dit punt de toon? Een lijn met `lineWidth` of een gevuld vlak met evenodd. */
function inkAt(pattern: FloorPattern, x: number, y: number): boolean {
  // De ronde uiteinden van een lijn in de cel ernaast reiken een stukje deze cel in.
  if (pattern.lineWidth === 0) return inkIn(pattern, x, y);
  return [-1, 0, 1].some((dx) => [-1, 0, 1].some((dy) => inkIn(pattern, x + dx, y + dy)));
}

function inkIn({ lineWidth, shapes }: FloorPattern, x: number, y: number): boolean {
  if (lineWidth === 0) {
    let crossings = 0;
    for (const points of shapes) {
      let inside = false;
      points.forEach(([x0, y0], index) => {
        const [x1, y1] = points[(index + 1) % points.length] ?? [x0, y0];
        if (y0 > y !== y1 > y && x < x0 + ((y - y0) / (y1 - y0)) * (x1 - x0)) inside = !inside;
      });
      if (inside) crossings++;
    }
    return crossings % 2 === 1;
  }
  return shapes.some((points) =>
    points.slice(1).some(([x1, y1], index) => {
      const [x0, y0] = points[index] ?? [x1, y1];
      const [dx, dy] = [x1 - x0, y1 - y0];
      const along = Math.min(1, Math.max(0, ((x - x0) * dx + (y - y0) * dy) / (dx * dx + dy * dy || 1)));
      return Math.hypot(x0 + along * dx - x, y0 + along * dy - y) <= lineWidth / 2;
    }),
  );
}

test("UI-ROOM: de tekening van elk patroon valt op de hele cel samen met het patroon zelf: niets is kleiner, verschoven of gespiegeld", () => {
  const step = 40;
  FLOOR_PATTERNS.forEach((pattern, index) => {
    for (const view of [0, 1]) {
      const board = boardOf(onePattern(index), view);
      let compared = 0;
      for (let down = 0; down < step; down++) {
        for (let along = 0; along < step; along++) {
          const [x, y] = [(along + 0.5) / step, (down + 0.5) / step];
          // Alleen punten waar het patroon er niet over twijfelt: een tiende cel verderop is het antwoord hetzelfde.
          const around = [[-0.02, 0], [0.02, 0], [0, -0.02], [0, 0.02]].map(([dx, dy]) => inkAt(pattern, x + (dx ?? 0), y + (dy ?? 0)));
          const expected = inkAt(pattern, x, y);
          if (around.some((value) => value !== expected)) continue;
          compared++;
          for (const cell of [[1, 1], [2, 0]] as Cell[]) {
            assert.equal(board.patternAt(cell, x, y), expected, `${ROOM_BY_PATTERN[index]}, beeld ${view}: punt (${x.toFixed(3)}, ${y.toFixed(3)}) van cel [${cell.join(", ")}]`);
          }
        }
      }
      assert.ok(compared > step * step * 0.3, `${ROOM_BY_PATTERN[index]}: genoeg punten om te vergelijken`);
      // Een patroon van lijnen: de lijnen zelf zijn te smal voor het raster, dus ook het midden van elk stuk lijn.
      if (pattern.lineWidth > 0) {
        for (const points of pattern.shapes) {
          points.slice(1).forEach(([x1, y1], at) => {
            const [x0, y0] = points[at] ?? [x1, y1];
            const [x, y] = [Math.min(0.995, Math.max(0.005, (x0 + x1) / 2)), Math.min(0.995, Math.max(0.005, (y0 + y1) / 2))];
            assert.ok(board.patternAt([1, 1], x, y), `${ROOM_BY_PATTERN[index]}, beeld ${view}: de lijn bij (${x.toFixed(3)}, ${y.toFixed(3)}) ontbreekt`);
          });
        }
      }
    }
  });
});

/** Hoe ver de toon van het patroon, op een vloer van tegels, reikt: van de eerste tot de laatste plek in de cel, per as. De ijking van de patronen uit het goedgekeurde ontwerp, op een kwart van een tiende cel na. */
const EXTENT: ReadonlyArray<readonly [from: number, to: number]> = [
  [0, 1], // planken
  [0, 1], // schaakbordtegels
  [0, 1], // grote ruiten
  [0.1, 0.88], // tapijt met kleine ruitjes: de ruitjes staan binnen de cel
  [0, 1], // blokparket
  [0, 1], // natuursteen
  [0.03, 0.95], // grote vierkante tegels
  [0.05, 0.92], // stippen
];

test("UI-ROOM: elk patroon reikt zoals in het ontwerp tot de randen van zijn cel en laat op de vloer van tegels nergens een gat van meer dan een kwart cel", () => {
  const size = 160;
  const block = 4;
  const grid = size / block;
  FLOOR_PATTERNS.forEach((_, index) => {
    const board = boardOf(onePattern(index), 1);
    const ink: Array<[number, number]> = [];
    for (let y = 0; y < grid; y++) {
      for (let x = 0; x < grid; x++) {
        const seen = Array.from({ length: block * block }, (__, at) => board.patternAt([1, 1], (x * block + (at % block) + 0.5) / size, (y * block + Math.floor(at / block) + 0.5) / size));
        if (seen.some(Boolean)) ink.push([x, y]);
      }
    }
    const name = ROOM_BY_PATTERN[index];
    const [lowest, highest] = [Math.min(...ink.map(([x]) => x)) / grid, (Math.max(...ink.map(([x]) => x)) + 1) / grid];
    const [top, bottom] = [Math.min(...ink.map(([, y]) => y)) / grid, (Math.max(...ink.map(([, y]) => y)) + 1) / grid];
    const [from, to] = EXTENT[index] ?? [0, 1];
    for (const [what, first, last] of [["breed", lowest, highest], ["hoog", top, bottom]] as const) {
      assert.ok(first <= from + 0.04, `${name}: begint ${what} pas op ${first}`);
      assert.ok(last >= to - 0.04, `${name}: houdt ${what} op ${last} op`);
    }
    // De vloer is de tegel steeds opnieuw: het verste punt van de toon, over de rand heen gemeten.
    let worst = 0;
    for (let y = 0; y < grid; y++) {
      for (let x = 0; x < grid; x++) {
        const nearest = Math.min(...ink.map(([px, py]) => Math.hypot(Math.min(Math.abs(px - x), grid - Math.abs(px - x)), Math.min(Math.abs(py - y), grid - Math.abs(py - y)))));
        worst = Math.max(worst, nearest / grid);
      }
    }
    assert.ok(worst <= 0.26, `${name}: een gat van ${worst.toFixed(3)} cel`);
  });
});

// --- Kamernamen die geen gewone naam zijn ----------------------------------------------------------

test("UI-ROOM: een kamer met de naam van een eigenschap van elk object tekent gewoon, met patroon i mod 8 en haar naam letterlijk", () => {
  const names = ["constructor", "__proto__", "toString", "hasOwnProperty"];
  const puzzle: Puzzle = {
    ...golden("tuinhuis-4x4"),
    rooms: names.map((name, index) => ({ id: `k${index}`, name })),
    roomGrid: [0, 1, 2, 3].map(() => ["k0", "k1", "k2", "k3"]),
    objects: [],
  };
  const html = renderBoard(puzzle);
  for (const name of names) assert.ok(html.includes(`>${name}<`), `de naam ${name} staat op het bord`);
  for (const view of [0, 1]) {
    const board = boardOf(puzzle, view);
    names.forEach((name, index) => {
      for (const row of [0, 3]) {
        assert.deepEqual(board.patterns([row, index]), [index], `${name} als kamer ${index}`);
        assert.deepEqual(board.floors([row, index]), [`room-color-${index}`]);
      }
    });
  }
  // Ook de opzoeking zelf: buiten de lijst is het altijd `i mod 8`, ook ver voorbij 8.
  for (const name of [...names, "valueOf", "length", "0", "__defineGetter__"]) {
    for (const index of [0, 5, 8, 13, 16, 100]) assert.equal(floorPatternIndex(name, index), index % 8, `${name} als kamer ${index}`);
  }
});

test("UI-ROOM: het patroon van kamer i ligt in de toon die bij kamerkleur i mod 8 hoort, ook voorbij 8 kamers, en in dezelfde volgorde als de kleuren", () => {
  const puzzle: Puzzle = {
    ...golden("feest-6x6"),
    rooms: Array.from({ length: 10 }, (_, index) => ({ id: `k${index}`, name: `Zolder ${index}` })),
    roomGrid: Array.from({ length: 6 }, (_, row) => Array.from({ length: 6 }, (__, col) => `k${row < 2 ? col : row + 4}`)),
    objects: [],
  };
  assert.equal(new Set(puzzle.roomGrid.flat()).size, 10);
  const html = renderBoard(puzzle);
  for (const svg of [...html.matchAll(/<svg class="board-drawing[^>]*>([\s\S]*?)<\/svg>/g)].map((match) => match[1] ?? "")) {
    const colors = [...svg.matchAll(/<path class="room-color-(\d+)"/g)].map((match) => Number(match[1]));
    const tones = [...svg.matchAll(/<path class="floor-pattern-(\d+) pattern-tone-(\d+)[ "]/g)].map((match) => [Number(match[1]), Number(match[2])]);
    assert.deepEqual(colors, [0, 1, 2, 3, 4, 5, 6, 7, 0, 1]);
    assert.deepEqual(tones.map(([, tone]) => tone), colors);
    assert.deepEqual(tones.map(([pattern]) => pattern), puzzle.rooms.map((_, index) => index % 8));
  }
});

// --- De lagen -----------------------------------------------------------------------------------------

test("UI-ROOM: in elk beeld ligt het patroon boven de kleur van de vloer en onder de arcering, de dunne lijnen en de muren, zodat niets de muur of de arcering overschildert (UI-WALL, UI-BLOCK)", () => {
  const puzzle = golden("landhuis-6x6");
  const html = renderBoard(puzzle);
  const views = [...html.matchAll(/<svg class="board-drawing view-[a-z]+"[^>]*>([\s\S]*?)<\/svg>/g)].map((match) => match[1] ?? "");
  assert.equal(views.length, BOARD_VIEWS.length);
  for (const svg of views) {
    const order = ['<g class="floor">', '<g class="floor-patterns">', '<path class="hatch"', '<path class="lines"', '<path class="walls"'].map((marker) => svg.indexOf(marker));
    assert.ok(order.every((at) => at >= 0), `een laag ontbreekt: ${order.join(", ")}`);
    assert.deepEqual([...order].sort((a, b) => a - b), order, "de lagen staan niet van achter naar voor");
  }
});

// --- De focuskleur --------------------------------------------------------------------------------------

type Rgb = [number, number, number];
const rgb = (hex: string): Rgb => [1, 3, 5].map((start) => Number.parseInt(hex.slice(start, start + 2), 16)) as Rgb;
const light = (color: Rgb): number => {
  const [r, g, b] = color.map((value) => (value / 255 <= 0.04045 ? value / 255 / 12.92 : ((value / 255 + 0.055) / 1.055) ** 2.4)) as Rgb;
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
const contrast = (a: Rgb, b: Rgb): number => (Math.max(light(a), light(b)) + 0.05) / (Math.min(light(a), light(b)) + 0.05);

test("UI-A11Y: de focusrand van de rest van de pagina heeft minstens 3 : 1 met het papier en met de kaart, waar hij op ligt, en met elke kamerkleur", () => {
  assert.match(PAGE_CSS, new RegExp(`:focus-visible\\{outline:\\d+px solid ${FOCUS_COLOR};outline-offset:2px\\}`));
  for (const surface of [PAPER, CARD, ...ROOM_PALETTE]) {
    const ratio = contrast(rgb(FOCUS_COLOR), rgb(surface));
    assert.ok(ratio >= 3, `${surface}: ${ratio.toFixed(2)}`);
  }
});

test("UI-A11Y: de focusrand is langs een muur van de inkt te onderscheiden, hij is blauw (minstens 100 meer blauw dan de inkt) en heeft minstens 1,5 : 1 met haar", () => {
  const [ring, ink] = [rgb(FOCUS_COLOR), rgb(INK)];
  assert.ok(ring[2] - ink[2] >= 100, `blauw: ${ring[2]} tegen ${ink[2]}`);
  assert.ok(Math.max(...ring.map((value, index) => Math.abs(value - (ink[index] ?? 0)))) >= 100);
  // Een rand die zo donker is als de muur zou in de pixels met de muur samenvallen.
  assert.ok(contrast(ring, ink) >= 1.5, `contrast met de muur: ${contrast(ring, ink).toFixed(2)}`);
});
