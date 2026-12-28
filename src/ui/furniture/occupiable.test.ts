import { test } from "node:test";
import assert from "node:assert/strict";
import type { Cell } from "../../model/puzzle.js";
import { projectBoard, type BoardProjection, type Point } from "../board-projection.js";
import { drawFurniture, type FurniturePiece } from "./furniture.js";

/*
 * De overige bezetbare meubels: stoel, fauteuil, bank, bed, tapijt en plas (UI-ICON, story #176).
 * furniture-aanvulling.test.ts loopt over elk type met een tekening, maar slaat bij tapijt en plas
 * de plek in de cellen over: die staat hier. De tests rekenen op de vloer, in cellen: een punt van
 * de tekening gaat met het omgekeerde van het rekenmodel terug naar het bord.
 */

const STANDING = ["chair", "armchair", "sofa", "bed"];
const FLAT = ["rug", "puddle"];
/** De elf typen uit #175 en #176. */
const ELEVEN = ["stool", "table", "plant", "statue", "piano", ...STANDING, ...FLAT];
/** De bordbreedten van de twee beelden van het ontwerp, elk met een eigen camera. */
const BOARDS = [projectBoard(6, 374), projectBoard(6, 588)];

interface Shape {
  readonly attrs: Readonly<Record<string, string>>;
  /** De lijnen van de vorm; een kromme is in stukjes gesneden en een cirkel is een veelhoek. */
  readonly lines: readonly (readonly Point[])[];
  readonly half: number;
}

function shapesOf(piece: FurniturePiece): Shape[] {
  const inner = /^<g [^>]*>(.+)<\/g>$/s.exec(piece.svg)?.[1];
  assert.ok(inner, "geen <g> met inhoud");
  const tags = /<(\w+)((?:\s[\w-]+="[^"]*")*)\/>/g;
  assert.equal(inner.replace(tags, ""), "", "er blijft iets over tussen de vormen");
  return [...inner.matchAll(tags)].map(([, tag, raw]) => {
    const attrs = Object.fromEntries([...raw!.matchAll(/([\w-]+)="([^"]*)"/g)].map((match) => [match[1]!, match[2]!]));
    assert.equal(attrs.transform, undefined);
    const half = attrs.stroke === undefined ? 0 : Number(attrs["stroke-width"]) / 2;
    if (tag === "circle") {
      const [x, y, r] = [Number(attrs.cx), Number(attrs.cy), Number(attrs.r)];
      return { attrs, half, lines: [Array.from({ length: 24 }, (_, step) => ({ x: x + r * Math.cos((step * Math.PI) / 12), y: y + r * Math.sin((step * Math.PI) / 12) }))] };
    }
    assert.equal(tag, "path");
    assert.match(attrs.d!, /^M[MLCZ0-9. -]+$/);
    return { attrs, half, lines: attrs.d!.split("M").slice(1).map(lineOf) };
  });
}

function lineOf(d: string): Point[] {
  const points: Point[] = [];
  for (const [, command, rest] of `L${d}`.matchAll(/([LCZ])([^LCZ]*)/g)) {
    const numbers = (rest!.match(/-?\d+(?:\.\d+)?/g) ?? []).map(Number);
    const read = numbers.filter((_, index) => index % 2 === 0).map((x, index): Point => ({ x, y: numbers[2 * index + 1]! }));
    if (command !== "C") {
      points.push(...read);
      continue;
    }
    for (let index = 0; index < read.length; index += 3) {
      const [a, b, c, d2] = [points.at(-1)!, read[index]!, read[index + 1]!, read[index + 2]!];
      for (let t = 0.125; t <= 1; t += 0.125) {
        const at = (axis: "x" | "y"): number => (1 - t) ** 3 * a[axis] + 3 * (1 - t) ** 2 * t * b[axis] + 3 * (1 - t) * t * t * c[axis] + t ** 3 * d2[axis];
        points.push({ x: at("x"), y: at("y") });
      }
    }
  }
  return points;
}

/** Het punt op de vloer, in cellen, dat op deze plek op het scherm ligt. */
function onFloor(board: BoardProjection, { x, y }: Point): Point {
  let [far, near] = [-1, board.cells.length + 1];
  for (let step = 0; step < 40; step++) {
    const middle = (far + near) / 2;
    [far, near] = board.project(0, middle).y < y ? [middle, near] : [far, middle];
  }
  return { x: board.cells.length / 2 + (x - board.width / 2) / board.project(0, far).scale, y: far };
}

/** Ligt dit punt in het gevulde deel van de vorm (de vulregel van SVG: `nonzero`)? */
function fills({ attrs, lines }: Shape, { x, y }: Point): boolean {
  if (attrs.fill === undefined) {
    return false;
  }
  let winding = 0;
  for (const line of lines) {
    line.forEach((a, index) => {
      const b = line[(index + 1) % line.length]!;
      if (a.y <= y !== b.y <= y && x < a.x + ((y - a.y) / (b.y - a.y)) * (b.x - a.x)) {
        winding += a.y < b.y ? 1 : -1;
      }
    });
  }
  return winding !== 0;
}

const only = (pieces: readonly FurniturePiece[]): FurniturePiece => {
  assert.equal(pieces.length, 1, `${pieces.length} meubels`);
  return pieces[0]!;
};
const name = (cells: readonly Cell[]): string => cells.map((cell) => `[${cell.join(", ")}]`).join(", ");
const range = (values: readonly number[]): readonly [min: number, max: number] => [Math.min(...values), Math.max(...values)];

/** Hoe ver de tekening hoogstens buiten deze rechthoek van cellen komt, met de lijndikte erbij, in cellen. */
function outside(board: BoardProjection, piece: FurniturePiece, cells: readonly Cell[]): number {
  const [top, bottom] = range(cells.map(([row]) => row));
  const [left, right] = range(cells.map(([, col]) => col));
  return Math.max(
    ...shapesOf(piece).flatMap(({ lines, half }) =>
      lines.flat().map((point) => {
        const { x, y } = onFloor(board, point);
        const reach = half / board.project(x, y).scale;
        // Een lijn is op het schuine bord van voor naar achter korter, dus daar telt ze zwaarder.
        return Math.max(left - x + reach, x - right - 1 + reach, top - y + reach * 1.3, y - bottom - 1 + reach * 1.3);
      }),
    ),
  );
}

// ---------------------------------------------------------------------------------------------
// Alle zes passen in hun cel.

for (const type of [...STANDING, ...FLAT]) {
  test(`UI-ICON, UI-WALL: ${type} van één cel blijft in elke rij en kolom binnen zijn cel en van de muren af`, () => {
    for (const board of BOARDS) {
      for (let row = 0; row < 6; row++) {
        for (let col = 0; col < 6; col++) {
          const piece = only(drawFurniture(board, type, [[row, col]]));
          assert.deepEqual(piece.cells, [[row, col]]);
          // Een muur is een tiende cel breed, dus aan elke kant een twintigste.
          assert.ok(outside(board, piece, [[row, col]]) <= -0.05, `[${row}, ${col}] bij ${board.width}`);
        }
      }
    }
  });
}

for (const type of STANDING) {
  test(`UI-ICON: ${type} staat onderaan in zijn cel, met een schaduw op de vloer, en is er groot genoeg te zien`, () => {
    for (const board of BOARDS) {
      for (const [row, col] of [[0, 0], [0, 5], [3, 2], [5, 0], [5, 5]] as const) {
        const quad = board.cells[row]![col]!;
        const [height, width] = [quad[3].y - quad[0].y, quad[1].x - quad[0].x];
        const [shadow, ...body] = shapesOf(only(drawFurniture(board, type, [[row, col]])));
        assert.ok(shadow && Number(shadow.attrs.opacity) < 1, "de schaduw ligt onderop en is doorschijnend");
        const points = body.flatMap(({ lines }) => lines.flat());
        const [top, bottom] = range(points.map(({ y }) => y));
        const [left, right] = range(points.map(({ x }) => x));
        const label = `[${row}, ${col}] bij ${board.width}`;
        assert.ok(bottom >= quad[0].y + 0.8 * height, `${label}: de onderkant zweeft`);
        assert.ok(bottom - top >= 0.55 * height, `${label}: te laag, ${(bottom - top) / height}`);
        assert.ok(right - left >= 0.4 * width, `${label}: te smal, ${(right - left) / width}`);
      }
    }
  });
}

// ---------------------------------------------------------------------------------------------
// Tapijt en plas liggen plat.

/** De punten van de tekening op de vloer. */
const spots = (board: BoardProjection, piece: FurniturePiece): Point[] => shapesOf(piece).flatMap(({ lines }) => lines.flat()).map((point) => onFloor(board, point));

test("UI-ICON, UI-VIEW: rug en puddle liggen plat: elk punt ligt voor de steile en de schuine camera op dezelfde plek van de vloer", () => {
  // Iets met hoogte schuift bij een andere camera over de vloer; iets op de vloer niet.
  const drift = (type: string, cells: readonly Cell[]): number => {
    const [steep, wide] = BOARDS.map((board) => spots(board, only(drawFurniture(board, type, cells))));
    assert.equal(steep!.length, wide!.length);
    return Math.max(...steep!.map((a, index) => Math.hypot(a.x - wide![index]!.x, a.y - wide![index]!.y)));
  };
  for (const type of FLAT) {
    for (const cells of [[[0, 0]], [[3, 2]], [[5, 5]], [[2, 1], [2, 2], [3, 2]]] satisfies Cell[][]) {
      // De speling is de afronding op een tiende pixel.
      assert.ok(drift(type, cells) < 0.004, `${type} op ${name(cells)}: ${drift(type, cells)} cellen`);
    }
  }
  assert.ok(drift("chair", [[3, 2]]) > 0.05, `de proef ziet hoogte wel: ${drift("chair", [[3, 2]])}`);
});

test("UI-ICON, UI-VIEW: rug en puddle hebben geen schaduw: ze liggen op de vloer", () => {
  for (const type of FLAT) {
    assert.ok(shapesOf(only(drawFurniture(BOARDS[1]!, type, [[2, 2]]))).every(({ attrs }) => attrs.opacity === undefined), type);
  }
});

// ---------------------------------------------------------------------------------------------
// Twee cellen.

const BESIDE: readonly Cell[] = [[1, 3], [1, 4]];
const BEHIND: readonly Cell[] = [[1, 3], [2, 3]];
const TWO: ReadonlyArray<readonly [type: string, where: string, cells: readonly Cell[], one: boolean]> = [
  ["sofa", "naast elkaar", BESIDE, true],
  ["sofa", "onder elkaar", BEHIND, false],
  ["bed", "naast elkaar", BESIDE, true],
  ["bed", "onder elkaar", BEHIND, true],
  ["chair", "naast elkaar", BESIDE, false],
  ["chair", "onder elkaar", BEHIND, false],
  ["armchair", "naast elkaar", BESIDE, false],
  ["armchair", "onder elkaar", BEHIND, false],
];
for (const [type, where, cells, one] of TWO) {
  test(`UI-ICON: ${type} over twee cellen ${where} is ${one ? "één meubel over beide cellen" : "een meubel in elke cel"}`, () => {
    for (const board of BOARDS) {
      const pieces = drawFurniture(board, type, cells);
      if (!one) {
        assert.deepEqual(pieces, cells.flatMap((cell) => drawFurniture(board, type, [cell])));
        assert.equal(pieces.length, 2);
        continue;
      }
      const piece = only(pieces);
      assert.deepEqual(piece.cells, cells);
      assert.ok(outside(board, piece, cells) <= -0.05);
      // Een vlak van het meubel loopt over de grens tussen de cellen, tot ver in allebei.
      const beside = cells[0]![0] === cells[1]![0];
      const [a, b] = beside ? [board.project(3.5, 1.7).x, board.project(4.5, 1.7).x] : [board.project(3.5, 1.7).y, board.project(3.5, 2.5).y];
      const across = shapesOf(piece).filter(({ attrs }) => attrs.opacity === undefined).some(({ lines }) => {
        const [min, max] = range(lines.flat().map((point) => (beside ? point.x : point.y)));
        return min < a && max > b;
      });
      assert.ok(across, "geen vlak over beide cellen");
    }
  });
}

test("UI-ICON, R-OBJ-3: stoel, fauteuil, bank en bed in een L-vorm of een rij van drie staan in elke cel apart", () => {
  for (const type of STANDING) {
    for (const cells of [[[0, 0], [0, 1], [1, 1]], [[3, 2], [3, 3], [3, 4]], [[2, 4], [3, 4], [4, 4]]] satisfies Cell[][]) {
      assert.deepEqual(drawFurniture(BOARDS[1]!, type, cells), cells.flatMap((cell) => drawFurniture(BOARDS[1]!, type, [cell])), `${type} op ${name(cells)}`);
    }
  }
});

// ---------------------------------------------------------------------------------------------
// Tapijt en plas in elke vorm.

/** Vormen die R-OBJ-3 toestaat, met het aantal randen: een ring heeft er twee, de buitenste en die van het gat. */
const SHAPES: ReadonlyArray<readonly [what: string, cells: readonly Cell[], edges: number]> = [
  ["één cel", [[2, 2]], 1],
  ["twee cellen naast elkaar", [[0, 0], [0, 1]], 1],
  ["twee cellen onder elkaar", [[4, 5], [5, 5]], 1],
  ["een L-vorm van drie cellen", [[1, 3], [1, 4], [2, 4]], 1],
  ["een L-vorm de andere kant op", [[4, 1], [5, 0], [5, 1]], 1],
  ["een L-vorm met de knik linksachter", [[2, 2], [2, 3], [3, 2]], 1],
  ["een L-vorm met de knik linksvoor", [[2, 2], [3, 2], [3, 3]], 1],
  ["een blok van vier cellen", [[4, 4], [4, 5], [5, 4], [5, 5]], 1],
  ["een rij van zes cellen", [[3, 0], [3, 1], [3, 2], [3, 3], [3, 4], [3, 5]], 1],
  ["een kruis van vijf cellen", [[1, 2], [2, 1], [2, 2], [2, 3], [3, 2]], 1],
  ["een S-vorm van vier cellen", [[0, 1], [0, 2], [1, 0], [1, 1]], 1],
  ["een ring van acht cellen om een vrije cel", [[1, 1], [1, 2], [1, 3], [2, 1], [2, 3], [3, 1], [3, 2], [3, 3]], 2],
  ["een ring waarvan twee cellen elkaar alleen in een hoek raken", [[1, 1], [1, 2], [2, 1], [2, 3], [3, 1], [3, 2], [3, 3]], 1],
];
for (const type of FLAT) {
  for (const [what, cells, edges] of SHAPES) {
    test(`UI-ICON, R-OBJ-3: ${type} op ${what} is één doorlopend vlak over alle cellen, en komt in geen andere cel`, () => {
      const mine = new Set(cells.map(([row, col]) => `${row},${col}`));
      const has = (row: number, col: number): boolean => mine.has(`${row},${col}`);
      for (const board of BOARDS) {
        const piece = only(drawFurniture(board, type, cells));
        assert.deepEqual(piece.cells, cells);
        const shapes = shapesOf(piece);

        // Eén vlak, met één rand (en één om een gat), ligt in elke cel en loopt door naar elke buurcel.
        const [surface] = shapes;
        assert.ok(surface?.attrs.fill !== undefined && surface.lines.length === edges, `${surface?.lines.length} randen`);
        for (const [row, col] of cells) {
          for (const [x, y] of [[0.5, 0.5], [0.25, 0.5], [0.75, 0.5], [0.5, 0.25], [0.5, 0.75]] as const) {
            assert.ok(fills(surface, board.project(col + x, row + y)), `een gat in [${row}, ${col}]`);
          }
          assert.ok(!has(row, col + 1) || fills(surface, board.project(col + 1, row + 0.5)), `[${row}, ${col}] zit los van de cel ernaast`);
          assert.ok(!has(row + 1, col) || fills(surface, board.project(col + 0.5, row + 1)), `[${row}, ${col}] zit los van de cel eronder`);
          if (has(row, col + 1) && has(row + 1, col) && has(row + 1, col + 1)) {
            assert.ok(fills(surface, board.project(col + 1, row + 1)), "een gat in het midden van een blok");
          }
        }

        for (const shape of shapes) {
          // Geen lijn komt in een andere cel, ook niet met haar dikte, en ook niet op de muur ervoor.
          for (const line of shape.lines) {
            line.forEach((from, index) => {
              const to = line[(index + 1) % line.length]!;
              for (const part of [0, 0.25, 0.5, 0.75]) {
                const { x, y } = onFloor(board, { x: from.x + part * (to.x - from.x), y: from.y + part * (to.y - from.y) });
                const reach = 0.05 + (shape.half / board.project(x, y).scale) * 1.3;
                for (const [dx, dy] of [[-reach, 0], [reach, 0], [0, -reach], [0, reach]] as const) {
                  assert.ok(has(Math.floor(y + dy), Math.floor(x + dx)), `een lijn bij (${x.toFixed(2)}, ${y.toFixed(2)})`);
                }
              }
            });
          }
          // En geen vlak vult een andere cel, ook niet het gat in een ring.
          for (let row = 0; row < 6; row++) {
            for (let col = 0; col < 6; col++) {
              if (!has(row, col)) {
                assert.ok(!fills(shape, board.project(col + 0.5, row + 0.5)), `[${row}, ${col}] is gevuld`);
              }
            }
          }
        }
      }
    });
  }
}

test("UI-ICON, UI-DIM: rug en puddle laten in hun cel vloer vrij, zodat dimmen te zien blijft", () => {
  for (const type of FLAT) {
    const shapes = shapesOf(only(drawFurniture(BOARDS[1]!, type, [[2, 2]])));
    const free = grid().filter(({ x, y }) => !shapes.some((shape) => fills(shape, BOARDS[1]!.project(2 + x, 2 + y))));
    assert.ok(free.length / grid().length >= 0.35, `${type}: ${free.length / grid().length}`);
  }
});

// ---------------------------------------------------------------------------------------------
// De typen zijn uit elkaar te houden.

/** De middens van 40 × 40 vakjes van een cel. */
function grid(): Point[] {
  return Array.from({ length: 1600 }, (_, index) => ({ x: ((index % 40) + 0.5) / 40, y: (Math.floor(index / 40) + 0.5) / 40 }));
}

test("UI-ICON: geen twee van de elf typen hebben dezelfde tekening, ook niet als je de kleuren weglaat", () => {
  for (const board of BOARDS) {
    const drawings = ELEVEN.map((type) => JSON.stringify(shapesOf(only(drawFurniture(board, type, [[1, 1]]))).map(({ lines }) => lines)));
    assert.equal(new Set(drawings).size, ELEVEN.length);
  }
});

test("UI-ICON: stoel, fauteuil, kruk en bank verschillen in vorm: ook als zwart silhouet is geen van de vier gelijk aan een ander", () => {
  const types = ["chair", "armchair", "stool", "sofa"];
  for (const board of BOARDS) {
    const silhouettes = types.map((type) => {
      const solid = shapesOf(only(drawFurniture(board, type, [[1, 1]]))).filter(({ attrs }) => attrs.opacity === undefined);
      return grid().map(({ x, y }) => solid.some((shape) => fills(shape, board.project(1 + x, 1 + y))));
    });
    types.forEach((a, i) => {
      types.slice(i + 1).forEach((b, j) => {
        const [first, second] = [silhouettes[i]!, silhouettes[i + 1 + j]!];
        const either = first.filter((filled, index) => filled || second[index]).length;
        const differ = first.filter((filled, index) => filled !== second[index]).length;
        assert.ok(differ / either >= 0.15, `${a} en ${b} bij ${board.width}: ${(differ / either).toFixed(2)}`);
      });
    });
  }
});
