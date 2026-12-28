import { test } from "node:test";
import assert from "node:assert/strict";
import type { Cell } from "../../model/puzzle.js";
import { projectBoard, type BoardProjection, type Point } from "../board-projection.js";
import { drawFurniture } from "./furniture.js";

/*
 * Tapijt en plas in willekeurige samenhangende vormen (UI-ICON uitzondering 1, R-OBJ-3, story
 * #176). occupiable.test.ts neemt dertien vaste vormen; deze tests nemen vormen uit een vaste
 * seed, ook ringen en cellen die elkaar alleen in een hoek raken. De orakel is de spec, niet de
 * code: het vlak ligt in de cellen van het object en in geen enkele andere cel, loopt zonder naad
 * over elke gedeelde zijde en elk gedeeld hoekpunt van het object, en ligt plat op de vloer. De
 * tekening wordt teruggelezen met een eigen, kleine lezer en op de vloer teruggerekend met het
 * omgekeerde van het rekenmodel van het bord. Echte pixels meet e2e/vlakken-pixels.spec.ts.
 */

const FLAT = ["rug", "puddle"] as const;
const BOARDS = [projectBoard(6, 374), projectBoard(6, 588)];

// ---------------------------------------------------------------------------------------------
// Willekeurige vormen, met een vaste seed.

function random(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const key = ([row, col]: Cell): string => `${row},${col}`;
const NEIGHBOURS: readonly Cell[] = [[0, 1], [1, 0], [0, -1], [-1, 0]];

function connected(cells: readonly Cell[]): boolean {
  const mine = new Set(cells.map(key));
  const seen = new Set<string>();
  const todo: Cell[] = cells.slice(0, 1) as Cell[];
  while (todo.length > 0) {
    const [row, col] = todo.pop()!;
    if (seen.has(key([row, col]))) {
      continue;
    }
    seen.add(key([row, col]));
    for (const [dr, dc] of NEIGHBOURS) {
      if (mine.has(key([row + dr, col + dc]))) {
        todo.push([row + dr, col + dc]);
      }
    }
  }
  return seen.size === mine.size;
}

/** Een samenhangende vorm van `size` cellen (of minder, als het bord vol raakt) in een bord van `n` bij `n`. */
function grow(next: () => number, n: number, size: number): Cell[] {
  const cells: Cell[] = [[Math.floor(next() * n), Math.floor(next() * n)]];
  while (cells.length < size) {
    const [row, col] = cells[Math.floor(next() * cells.length)]!;
    const [dr, dc] = NEIGHBOURS[Math.floor(next() * 4)]!;
    const [r, c] = [row + dr, col + dc];
    if (r >= 0 && c >= 0 && r < n && c < n && !cells.some((cell) => key(cell) === key([r, c]))) {
      cells.push([r, c]);
    }
  }
  return cells;
}

/** De rand van een rechthoek van minstens 3 bij 3, met hoogstens twee cellen eruit zolang de rest samenhangt: een ring, soms met een opening of een knijppunt. */
function ring(next: () => number, n: number): Cell[] {
  const [height, width] = [3 + Math.floor(next() * (n - 2)), 3 + Math.floor(next() * (n - 2))];
  const [top, left] = [Math.floor(next() * (n - height + 1)), Math.floor(next() * (n - width + 1))];
  let cells: Cell[] = [];
  for (let row = top; row < top + height; row++) {
    for (let col = left; col < left + width; col++) {
      if (row === top || col === left || row === top + height - 1 || col === left + width - 1) {
        cells.push([row, col]);
      }
    }
  }
  for (let removed = 0; removed < 2; removed++) {
    // Alleen een vorm die samenhangt blijft over: R-OBJ-3.
    const without = cells.filter((_, index) => index !== Math.floor(next() * cells.length));
    if (next() < 0.6 && connected(without)) {
      cells = without;
    }
  }
  return cells;
}

interface Case {
  readonly n: number;
  readonly cells: readonly Cell[];
}

function cases(): Case[] {
  const next = random(176);
  const result: Case[] = [];
  for (let index = 0; index < 90; index++) {
    const n = [4, 6, 6, 6, 9][index % 5]!;
    const cells = index % 3 === 0 ? ring(next, n) : grow(next, n, 1 + Math.floor(next() * Math.min(14, n * n - 1)));
    assert.ok(connected(cells), `de vorm hangt samen: ${cells.map(key).join(" ")}`);
    result.push({ n, cells });
  }
  // Elke cel van een heel klein en een groot bord, met een tapijt of plas van één cel: R-GRID-2, geen 6 hardcoderen.
  for (const n of [2, 9]) {
    for (let cell = 0; cell < n * n; cell++) {
      result.push({ n, cells: [[Math.floor(cell / n), cell % n]] });
    }
  }
  return result;
}
const CASES = cases();

test("ALG: de vormen van de proef zijn samenhangend, verschillen van elkaar en dekken ringen, hoeken en knijppunten", () => {
  // Kleine vormen op een klein bord komen vaker dubbel voor; het gaat om de verscheidenheid.
  assert.ok(new Set(CASES.map(({ cells }) => cells.map(key).sort().join(";"))).size >= 80);
  // Een gat: een lege cel die niet langs lege cellen bij de rand van het bord te bereiken is.
  const hasHole = ({ n, cells }: Case): boolean => {
    const mine = new Set(cells.map(key));
    const seen = new Set<string>();
    const todo: Cell[] = [[-1, -1]];
    while (todo.length > 0) {
      const [row, col] = todo.pop()!;
      if (row < -1 || col < -1 || row > n || col > n || mine.has(key([row, col])) || seen.has(key([row, col]))) {
        continue;
      }
      seen.add(key([row, col]));
      todo.push(...NEIGHBOURS.map(([dr, dc]): Cell => [row + dr, col + dc]));
    }
    return seen.size < (n + 2) ** 2 - mine.size;
  };
  assert.ok(CASES.filter(hasHole).length >= 5, `${CASES.filter(hasHole).length} vormen met een gat`);
  // Een knijppunt: twee cellen die elkaar alleen in een hoek raken, met beide cellen ertussen leeg.
  const pinch = CASES.some(({ cells }) => {
    const mine = new Set(cells.map(key));
    return cells.some(([row, col]) => mine.has(key([row + 1, col + 1])) && !mine.has(key([row + 1, col])) && !mine.has(key([row, col + 1])));
  });
  assert.ok(pinch, "geen vorm met een knijppunt");
  assert.ok(CASES.some(({ cells }) => cells.length === 1));
  assert.ok(CASES.some(({ cells }) => cells.length >= 10));
  assert.ok(CASES.some(({ n }) => n === 9) && CASES.some(({ n }) => n === 2));
});

// ---------------------------------------------------------------------------------------------
// Een eigen lezer van de tekening.

interface Shape {
  readonly filled: boolean;
  readonly half: number;
  readonly lines: readonly (readonly Point[])[];
  readonly box: { readonly left: number; readonly right: number; readonly top: number; readonly bottom: number };
}

function read(svg: string): Shape[] {
  const inner = /^<g [^>]*>([\s\S]*)<\/g>$/.exec(svg)?.[1];
  assert.ok(inner !== undefined);
  const tags = [...inner.matchAll(/<(\w+)((?:\s[\w-]+="[^"]*")*)\/>/g)];
  assert.equal(tags.map((tag) => tag[0]).join(""), inner);
  return tags.map(([, tag, raw]) => {
    const attrs = Object.fromEntries([...raw!.matchAll(/([\w-]+)="([^"]*)"/g)].map((match) => [match[1]!, match[2]!]));
    assert.ok(tag === "path" || tag === "circle", `onbekend element ${tag}`);
    assert.equal(attrs.transform, undefined);
    const lines: Point[][] = [];
    if (tag === "circle") {
      const [x, y, r] = [Number(attrs.cx), Number(attrs.cy), Number(attrs.r)];
      lines.push(Array.from({ length: 24 }, (_, step) => ({ x: x + r * Math.cos((step * Math.PI) / 12), y: y + r * Math.sin((step * Math.PI) / 12) })));
    } else {
      for (const part of attrs.d!.split("M").slice(1)) {
        const points: Point[] = [];
        for (const [, command, rest] of `L${part}`.matchAll(/([LCZ])([^LCZ]*)/g)) {
          const numbers = (rest!.match(/-?\d+(?:\.\d+)?/g) ?? []).map(Number);
          const pairs = numbers.filter((_, index) => index % 2 === 0).map((x, index): Point => ({ x, y: numbers[2 * index + 1]! }));
          if (command === "C") {
            for (let index = 0; index < pairs.length; index += 3) {
              const [a, b, c, d] = [points.at(-1)!, pairs[index]!, pairs[index + 1]!, pairs[index + 2]!];
              for (let t = 0.125; t <= 1; t += 0.125) {
                const at = (axis: "x" | "y"): number => (1 - t) ** 3 * a[axis] + 3 * (1 - t) ** 2 * t * b[axis] + 3 * (1 - t) * t * t * c[axis] + t ** 3 * d[axis];
                points.push({ x: at("x"), y: at("y") });
              }
            }
          } else {
            points.push(...pairs);
          }
        }
        lines.push(points);
      }
    }
    const all = lines.flat();
    const half = attrs.stroke === undefined ? 0 : Number(attrs["stroke-width"] ?? 1) / 2;
    return {
      filled: attrs.fill !== undefined,
      half,
      lines,
      box: { left: Math.min(...all.map((p) => p.x)), right: Math.max(...all.map((p) => p.x)), top: Math.min(...all.map((p) => p.y)), bottom: Math.max(...all.map((p) => p.y)) },
    };
  });
}

/** Het punt op de vloer, in cellen, dat op deze plek op het scherm ligt, met de schaal daar. */
function onFloor(board: BoardProjection, { x, y }: Point): { x: number; y: number; scale: number } {
  let [far, near] = [-2, board.cells.length + 2];
  for (let step = 0; step < 26; step++) {
    const middle = (far + near) / 2;
    [far, near] = board.project(0, middle).y < y ? [middle, near] : [far, middle];
  }
  const { scale } = board.project(0, far);
  return { x: board.cells.length / 2 + (x - board.width / 2) / scale, y: far, scale };
}

/** Het vlak met `nonzero`, zoals SVG: ligt dit schermpunt in het gevulde deel? */
function fills(shape: Shape, { x, y }: Point): boolean {
  if (!shape.filled || x < shape.box.left || x > shape.box.right || y < shape.box.top || y > shape.box.bottom) {
    return false;
  }
  let winding = 0;
  for (const line of shape.lines) {
    line.forEach((a, index) => {
      const b = line[(index + 1) % line.length]!;
      if (a.y <= y !== b.y <= y && x < a.x + ((y - a.y) / (b.y - a.y)) * (b.x - a.x)) {
        winding += a.y < b.y ? 1 : -1;
      }
    });
  }
  return winding !== 0;
}

function draw(board: BoardProjection, type: string, cells: readonly Cell[]): Shape[] {
  const pieces = drawFurniture(board, type, cells);
  assert.equal(pieces.length, 1, `${pieces.length} meubels voor ${cells.map(key).join(" ")}`);
  assert.deepEqual([...pieces[0]!.cells].sort(), [...cells].sort(), "de cellen van het meubel");
  return read(pieces[0]!.svg);
}

// ---------------------------------------------------------------------------------------------

for (const type of FLAT) {
  test(`UI-ICON, R-OBJ-3: ${type} in ${CASES.length} willekeurige vormen komt in geen enkele cel van een ander, ook niet met zijn lijndikte`, () => {
    for (const { n, cells } of CASES) {
      const mine = new Set(cells.map(key));
      const board = projectBoard(n, n === 9 ? 588 : 374);
      const label = `${n}x${n}: ${cells.map(key).join(" ")}`;
      for (const shape of draw(board, type, cells)) {
        for (const line of shape.lines) {
          line.forEach((from, index) => {
            const to = line[(index + 1) % line.length]!;
            for (const part of [0, 0.5]) {
              const { x, y, scale } = onFloor(board, { x: from.x + part * (to.x - from.x), y: from.y + part * (to.y - from.y) });
              // Een lijn is op het schuine bord van voor naar achter korter, dus daar telt ze zwaarder. Een
              // muur tussen kamers is een tiende cel breed en blijft zichtbaar (UI-WALL): een twintigste eromheen blijft vrij.
              const reach = 0.05 + (shape.half / scale) * 1.3;
              for (const [dx, dy] of [[0, 0], [-reach, 0], [reach, 0], [0, -reach], [0, reach]] as const) {
                assert.ok(mine.has(key([Math.floor(y + dy), Math.floor(x + dx)])), `${label}: een lijn bij (${x.toFixed(2)}, ${y.toFixed(2)})`);
              }
            }
          });
        }
      }
      // En geen vlak vult een andere cel, in welke hoek ook.
      const shapes = draw(board, type, cells);
      // Elke cel binnen een cel afstand van het object; verder weg komt een tekening van binnen de cellen niet.
      const [rows, cols] = [cells.map(([row]) => row), cells.map(([, col]) => col)];
      for (let row = Math.max(0, Math.min(...rows) - 1); row <= Math.min(n - 1, Math.max(...rows) + 1); row++) {
        for (let col = Math.max(0, Math.min(...cols) - 1); col <= Math.min(n - 1, Math.max(...cols) + 1); col++) {
          if (!mine.has(key([row, col]))) {
            for (const [dx, dy] of [[0.5, 0.5], [0.1, 0.1], [0.9, 0.1], [0.1, 0.9], [0.9, 0.9], [0.5, 0.05], [0.5, 0.95], [0.05, 0.5], [0.95, 0.5]] as const) {
              assert.ok(!shapes.some((shape) => fills(shape, board.project(col + dx, row + dy))), `${label}: [${row}, ${col}] is gevuld bij (${dx}, ${dy})`);
            }
          }
        }
      }
    }
  });

  test(`UI-ICON, R-OBJ-3: ${type} in ${CASES.length} willekeurige vormen is één vlak over alle cellen, zonder naad op elke gedeelde zijde en elk gedeeld hoekpunt`, () => {
    for (const { n, cells } of CASES) {
      const mine = new Set(cells.map(key));
      const has = (row: number, col: number): boolean => mine.has(key([row, col]));
      const board = projectBoard(n, n === 9 ? 588 : 374);
      const shapes = draw(board, type, cells);
      const label = `${n}x${n}: ${cells.map(key).join(" ")}`;
      // De plekken waar één doorlopend vlak gevuld moet zijn.
      const must: { at: Point; why: string }[] = [];
      for (const [row, col] of cells) {
        must.push({ at: board.project(col + 0.5, row + 0.5), why: `het midden van [${row}, ${col}]` });
        for (const [dx, dy] of [[0.3, 0.5], [0.7, 0.5], [0.5, 0.3], [0.5, 0.7]] as const) {
          must.push({ at: board.project(col + dx, row + dy), why: `[${row}, ${col}] bij (${dx}, ${dy})` });
        }
        // De marge langs de buitenrand is een bouwkeuze; de zijde tussen twee cellen van het object niet, ook niet vlak bij het eind.
        for (const part of [0.3, 0.4, 0.5, 0.6, 0.7]) {
          if (has(row, col + 1)) {
            must.push({ at: board.project(col + 1, row + part), why: `de zijde van [${row}, ${col}] en [${row}, ${col + 1}] bij ${part}` });
          }
          if (has(row + 1, col)) {
            must.push({ at: board.project(col + part, row + 1), why: `de zijde van [${row}, ${col}] en [${row + 1}, ${col}] bij ${part}` });
          }
        }
        if (has(row, col + 1) && has(row + 1, col) && has(row + 1, col + 1)) {
          must.push({ at: board.project(col + 1, row + 1), why: `het hoekpunt van het blok bij [${row}, ${col}]` });
        }
      }
      // Eén enkele vorm vult ze allemaal: dat is één doorlopend vlak, geen vlak per cel.
      const surface = shapes.find((shape) => must.every(({ at }) => fills(shape, at)));
      const missing = shapes.map((shape) => must.filter(({ at }) => !fills(shape, at)).map(({ why }) => why)[0]).filter((why) => why !== undefined);
      assert.ok(surface !== undefined, `${label}: geen vlak over alles; elke vorm mist iets: ${missing.slice(0, 3).join(" | ")}`);
    }
  });

  test(`UI-ICON, UI-VIEW: ${type} in willekeurige vormen ligt plat: elk punt ligt voor de steile en de schuine camera op dezelfde plek van de vloer`, () => {
    const [steep, wide] = [projectBoard(6, 374), projectBoard(6, 588)];
    for (const { cells } of CASES.filter(({ n }) => n === 6)) {
      const [a, b] = [steep, wide].map((board) => draw(board, type, cells).flatMap(({ lines }) => lines.flat()).map((point, index) => ({ index, ...onFloor(board, point) })));
      assert.equal(a!.length, b!.length);
      const drift = Math.max(...a!.map((p, index) => Math.hypot(p.x - b![index]!.x, p.y - b![index]!.y)));
      assert.ok(drift < 0.004, `${cells.map(key).join(" ")}: ${drift} cellen`);
    }
  });

  test(`UI-ICON, R-OBJ-3: twee aangrenzende ${type}-objecten blijven twee meubels: elk blijft in zijn eigen cellen en vult die van het ander niet`, () => {
    const next = random(1761);
    const board = BOARDS[0]!;
    for (let attempt = 0; attempt < 30; attempt++) {
      const first = grow(next, 6, 1 + Math.floor(next() * 6));
      const taken = new Set(first.map(key));
      const second = grow(next, 6, 1 + Math.floor(next() * 6)).filter((cell) => !taken.has(key(cell)));
      if (second.length === 0 || !connected(second) || !second.some(([row, col]) => NEIGHBOURS.some(([dr, dc]) => taken.has(key([row + dr, col + dc]))))) {
        continue;
      }
      for (const [mine, other] of [[first, second], [second, first]] as const) {
        const shapes = draw(board, type, mine);
        for (const [row, col] of other) {
          for (const [dx, dy] of [[0.5, 0.5], [0.05, 0.5], [0.95, 0.5], [0.5, 0.05], [0.5, 0.95]] as const) {
            assert.ok(!shapes.some((shape) => fills(shape, board.project(col + dx, row + dy))), `[${row}, ${col}] van het andere object is gevuld bij (${dx}, ${dy})`);
          }
        }
      }
    }
  });
}

test("ALG: de vormen van de proef zijn niet door een vorm van de tekening te raden: dezelfde cellen in een andere volgorde geven dezelfde tekening", () => {
  const next = random(17);
  for (const { cells } of CASES.slice(0, 20)) {
    const shuffled = [...cells].sort(() => next() - 0.5);
    for (const type of FLAT) {
      assert.deepEqual(drawFurniture(BOARDS[0]!, type, shuffled), drawFurniture(BOARDS[0]!, type, cells));
    }
  }
});
