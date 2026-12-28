import { test } from "node:test";
import assert from "node:assert/strict";
import { OBJECT_CATALOG } from "../../model/catalog.js";
import type { Cell } from "../../model/puzzle.js";
import { projectBoard, type BoardProjection, type Point, type Quad } from "../board-projection.js";
import { drawFurniture, type FurniturePiece } from "./furniture.js";

/*
 * De ruimtelijke meubels (UI-ICON, story #175). De tests lezen de getekende SVG terug: een
 * tekening heeft alleen paden met absolute coördinaten (M, L, C en Z) en cirkels, zonder
 * transformatie. Zo is met de cellen van het rekenmodel na te gaan waar elke lijn ligt, ook die van
 * de schaduw.
 */

const TYPES = ["stool", "table", "plant", "statue", "piano"];
/** De bordbreedten van de twee beelden van het ontwerp, elk met een eigen camera. */
const WIDTHS = [374, 588];
const BOARDS = WIDTHS.map((width) => projectBoard(6, width));

interface Shape {
  readonly tag: string;
  readonly attrs: Readonly<Record<string, string>>;
  /** Punten waar de vorm binnen blijft: hoekpunten, stuurpunten van krommen en de uitersten van een cirkel. */
  readonly points: readonly Point[];
  /** De halve lijndikte: zo ver steekt de lijn buiten de punten uit. */
  readonly halfStroke: number;
}

function shapesOf(piece: FurniturePiece): Shape[] {
  const inner = /^<g [^>]*>(.*)<\/g>$/s.exec(piece.svg)?.[1];
  assert.ok(inner, `geen <g> met inhoud: ${piece.svg.slice(0, 80)}`);
  const tags = /<(\w+)((?:\s[\w-]+="[^"]*")*)\/>/g;
  assert.equal(inner.replace(tags, ""), "", "er blijft iets over tussen de vormen");
  return [...inner.matchAll(tags)].map((match) => {
    const tag = match[1]!;
    const attrs = Object.fromEntries([...match[2]!.matchAll(/([\w-]+)="([^"]*)"/g)].map((attr) => [attr[1]!, attr[2]!]));
    assert.equal(attrs.transform, undefined, "een transformatie maakt de plek van de tekening onleesbaar");
    return { tag, attrs, points: pointsOf(tag, attrs), halfStroke: attrs.stroke === undefined ? 0 : Number(attrs["stroke-width"]) / 2 };
  });
}

function pointsOf(tag: string, attrs: Record<string, string>): Point[] {
  if (tag === "circle") {
    const [x, y, r] = [Number(attrs.cx), Number(attrs.cy), Number(attrs.r)];
    assert.ok([x, y, r].every(Number.isFinite) && r > 0, "kapotte cirkel");
    return Array.from({ length: 16 }, (_, step) => {
      const angle = (step * Math.PI) / 8;
      return { x: x + r * Math.cos(angle), y: y + r * Math.sin(angle) };
    });
  }
  assert.equal(tag, "path", `onverwachte vorm <${tag}>`);
  const d = attrs.d ?? "";
  assert.match(d, /^M[MLCZ0-9. -]+$/);
  const numbers = (d.match(/-?\d+(?:\.\d+)?/g) ?? []).map(Number);
  assert.equal(numbers.length % 2, 0, d);
  return Array.from({ length: numbers.length / 2 }, (_, index) => ({ x: numbers[2 * index]!, y: numbers[2 * index + 1]! }));
}

/** Hoe ver een vorm hoogstens buiten de vierhoek steekt, in CSS-pixels; negatief is erbinnen. */
function overshoot(shapes: readonly Shape[], quad: Quad): number {
  return Math.max(
    ...quad.flatMap((from, index) => {
      const to = quad[(index + 1) % 4]!;
      const length = Math.hypot(to.x - from.x, to.y - from.y);
      return shapes.flatMap(({ points, halfStroke }) =>
        points.map((p) => ((p.x - from.x) * (to.y - from.y) - (p.y - from.y) * (to.x - from.x)) / length + halfStroke),
      );
    }),
  );
}

/** De vierhoek van rij `top` tot en met `bottom` en kolom `left` tot en met `right`, `inset` cellen naar binnen. */
function floor(board: BoardProjection, [top, left]: Cell, [bottom, right]: Cell, inset = 0): Quad {
  return [
    board.project(left + inset, top + inset),
    board.project(right + 1 - inset, top + inset),
    board.project(right + 1 - inset, bottom + 1 - inset),
    board.project(left + inset, bottom + 1 - inset),
  ];
}

function range(values: readonly number[]): { min: number; max: number } {
  return { min: Math.min(...values), max: Math.max(...values) };
}

/** Wat de tekening beslaat, zonder de schaduw. */
function extent(shapes: readonly Shape[]): { x: { min: number; max: number }; y: { min: number; max: number } } {
  const points = shapes.filter(({ attrs }) => attrs.opacity === undefined).flatMap((shape) => shape.points);
  return { x: range(points.map((p) => p.x)), y: range(points.map((p) => p.y)) };
}

for (const type of TYPES) {
  test(`UI-ICON: ${type} van één cel blijft met zijn schaduw binnen de cel, in elke rij en kolom van een bord van 6 × 6`, () => {
    for (const board of BOARDS) {
      for (let row = 0; row < 6; row++) {
        for (let col = 0; col < 6; col++) {
          const pieces = drawFurniture(board, type, [[row, col]]);
          assert.equal(pieces.length, 1);
          assert.deepEqual(pieces[0]!.cells, [[row, col]]);
          const over = overshoot(shapesOf(pieces[0]!), board.cells[row]![col]!);
          assert.ok(over <= 0, `[${row}, ${col}] bij ${board.width}: ${over} pixels buiten de cel`);
        }
      }
    }
  });

  test(`UI-ICON: ${type} van één cel staat onderaan in zijn cel en is er groot genoeg te zien`, () => {
    for (const board of BOARDS) {
      for (const [row, col] of [[0, 0], [0, 5], [3, 2], [5, 0], [5, 5]] as const) {
        const [topLeft, topRight, , bottomLeft] = board.cells[row]![col]!;
        const height = bottomLeft.y - topLeft.y;
        const { x, y } = extent(shapesOf(drawFurniture(board, type, [[row, col]])[0]!));
        const label = `[${row}, ${col}] bij ${board.width}`;
        assert.ok(y.max >= topLeft.y + 0.8 * height, `${label}: de onderkant zweeft`);
        assert.ok(y.max - y.min >= 0.55 * height, `${label}: te laag, ${(y.max - y.min) / height}`);
        assert.ok(x.max - x.min >= 0.35 * (topRight.x - topLeft.x), `${label}: te smal, ${(x.max - x.min) / (topRight.x - topLeft.x)}`);
      }
    }
  });

  test(`UI-WALL: ${type} blijft van de muren rond zijn cel af, zodat ook de vloer langs de rand te zien is`, () => {
    // In het ontwerp is een muur een tiende cel breed: aan elke kant van de grens een twintigste.
    for (const board of BOARDS) {
      for (const [row, col] of [[0, 0], [0, 5], [2, 3], [5, 0], [5, 5]] as const) {
        const over = overshoot(shapesOf(drawFurniture(board, type, [[row, col]])[0]!), floor(board, [row, col], [row, col], 0.05));
        assert.ok(over <= 0, `[${row}, ${col}] bij ${board.width}: ${over} pixels over de muur`);
      }
    }
  });

  test(`UI-ICON, R-GRID-2: ${type} past ook op een bord van 2 × 2 en van 9 × 9`, () => {
    for (const board of [projectBoard(2, 374), projectBoard(9, 588)]) {
      const last = board.cells.length - 1;
      for (const [row, col] of [[0, 0], [0, last], [last, 0], [last, last]] as const) {
        const over = overshoot(shapesOf(drawFurniture(board, type, [[row, col]])[0]!), board.cells[row]![col]!);
        assert.ok(over <= 0, `[${row}, ${col}]: ${over}`);
      }
    }
  });

  test(`UI-ICON, UI-FONTS: ${type} is inline-SVG met het type erbij, zonder id, zonder verwijzing en zonder script`, () => {
    const { svg } = drawFurniture(BOARDS[0]!, type, [[1, 1]])[0]!;
    assert.match(svg, new RegExp(`^<g data-furniture="${type}"[ >]`));
    assert.doesNotMatch(svg, /\sid=|href|url\(|<script|<image|<use|<style|\son\w+=|NaN|undefined|Infinity/i);
  });
}

const TABLES: ReadonlyArray<readonly [string, readonly [Cell, Cell]]> = [
  ["naast elkaar, op [1, 3] en [1, 4]", [[1, 3], [1, 4]]],
  ["onder elkaar, op [1, 3] en [2, 3]", [[1, 3], [2, 3]]],
];
for (const [name, cells] of TABLES) {
  test(`UI-ICON: een tafel over twee cellen ${name} is één meubel over beide cellen`, () => {
    for (const board of BOARDS) {
      const pieces = drawFurniture(board, "table", cells);
      assert.equal(pieces.length, 1);
      assert.deepEqual(pieces[0]!.cells, cells);
      const shapes = shapesOf(pieces[0]!);
      assert.ok(overshoot(shapes, floor(board, cells[0], cells[1], 0.05)) <= 0);
      // In elke cel is een flink deel van de tafel te zien, en één vlak loopt over de grens heen.
      const beside = cells[0][0] === cells[1][0];
      const border = beside ? board.project(4, 1.5).x : board.project(3.5, 2).y;
      const crossing = shapes.some(({ points }) => {
        const { min, max } = range(points.map((p) => (beside ? p.x : p.y)));
        const cell = beside ? board.project(3.5, 1.5).scale : board.project(3.5, 2).scale * 0.8;
        return min < border - 0.5 * cell && max > border + 0.5 * cell;
      });
      assert.ok(crossing, "geen blad over beide cellen");
    }
  });
}

test("UI-ICON: de volgorde van de cellen van een object maakt niet uit, ook niet bij een meubel per cel", () => {
  const shapes: Array<[string, Cell[]]> = [...TABLES.map(([, cells]): [string, Cell[]] => ["table", [...cells]]), ["piano", [[0, 0], [0, 1]]], ["table", [[0, 0], [0, 1], [1, 1]]]];
  for (const [type, cells] of shapes) {
    assert.deepEqual(drawFurniture(BOARDS[0]!, type, [...cells].reverse()), drawFurniture(BOARDS[0]!, type, cells), type);
  }
});

test("UI-ICON, R-OBJ-3: twee aparte tafels naast elkaar blijven twee meubels, elk binnen de eigen cel", () => {
  for (const board of BOARDS) {
    const apart = ([[1, 3], [1, 4]] as Cell[]).map((cell) => drawFurniture(board, "table", [cell]));
    assert.deepEqual(apart.map((pieces) => pieces.length), [1, 1]);
    assert.ok(overshoot(shapesOf(apart[0]![0]!), board.cells[1]![3]!) <= 0);
    assert.ok(overshoot(shapesOf(apart[1]![0]!), board.cells[1]![4]!) <= 0);
  }
});

test("UI-ICON: elk meubel heeft een schaduw op de vloer, en ook die blijft binnen de cel", () => {
  for (const board of BOARDS) {
    for (const type of TYPES) {
      for (const [row, col] of [[0, 0], [0, 5], [5, 0], [5, 5]] as const) {
        const [first] = shapesOf(drawFurniture(board, type, [[row, col]])[0]!);
        assert.ok(first && Number(first.attrs.opacity) < 1, `${type}: de schaduw ligt onderop en is doorschijnend`);
        assert.ok(overshoot([first], board.cells[row]![col]!) <= 0, `${type} op [${row}, ${col}]`);
      }
    }
  }
});

const PER_CELL: ReadonlyArray<readonly [string, readonly Cell[]]> = [
  ["piano", [[0, 0], [0, 1]]],
  ["plant", [[1, 3], [2, 3]]],
  ["table", [[0, 0], [0, 1], [1, 1]]],
  ["table", [[0, 0], [0, 1], [0, 2]]],
  ["table", [[4, 4], [4, 5], [5, 4], [5, 5]]],
  ["stool", [[0, 4], [0, 5]]],
  ["statue", [[4, 0], [5, 0]]],
];
for (const [type, cells] of PER_CELL) {
  test(`UI-ICON, R-OBJ-3: ${type} op ${cells.map((cell) => `[${cell.join(", ")}]`).join(", ")} is in elke cel één eigen meubel`, () => {
    for (const board of BOARDS) {
      const pieces = drawFurniture(board, type, cells);
      assert.deepEqual(pieces.map((piece) => piece.cells), cells.map((cell) => [cell]));
      for (const [index, [row, col]] of cells.entries()) {
        assert.ok(overshoot(shapesOf(pieces[index]!), board.cells[row]![col]!) <= 0, `[${row}, ${col}]`);
        assert.deepEqual(pieces[index], drawFurniture(board, type, [[row, col]])[0], "een los meubel ziet er net zo uit");
      }
    }
  });
}

test("UI-ICON: geen twee typen hebben dezelfde tekening, ook niet als je de kleuren weglaat", () => {
  const drawings = TYPES.map((type) => shapesOf(drawFurniture(BOARDS[0]!, type, [[1, 1]])[0]!).map(({ tag, points }) => ({ tag, points })));
  assert.equal(new Set(drawings.map((drawing) => JSON.stringify(drawing))).size, TYPES.length);
});

test('UI-ICON, R-OBJ-CAT: een onbekend type, zoals "lamp", geeft een fout met R-OBJ-CAT en geen tekening', () => {
  for (const type of ["lamp", "", "Stool", "kruk", "toString", "__proto__"]) {
    assert.throws(() => drawFurniture(BOARDS[0]!, type, [[0, 0]]), /R-OBJ-CAT/, type);
  }
});

test("UI-ICON: een type uit de catalogus zonder tekening geeft een fout die dat type noemt, en nooit een leeg meubel", () => {
  for (const type of Object.keys(OBJECT_CATALOG)) {
    let pieces: FurniturePiece[];
    try {
      pieces = drawFurniture(BOARDS[0]!, type, [[0, 0]]);
    } catch (error) {
      assert.ok(!TYPES.includes(type) && error instanceof Error && error.message.includes(type), String(error));
      assert.doesNotMatch(error.message, /R-OBJ-CAT/, "het type staat wel in de catalogus");
      continue;
    }
    assert.equal(pieces.length, 1);
    assert.ok(shapesOf(pieces[0]!).length > 0, type);
  }
});

test("ALG: drawFurniture is zuiver: dezelfde invoer geeft dezelfde tekening, en de cellen blijven gelijk", () => {
  const cells: Cell[] = [[1, 4], [1, 3]];
  const copy = structuredClone(cells);
  for (const type of TYPES) {
    assert.deepEqual(drawFurniture(BOARDS[1]!, type, cells), drawFurniture(BOARDS[1]!, type, cells));
  }
  assert.deepEqual(cells, copy);
});

/** Hoeveel van een cel een kamernaam op twee regels bedekt: in de achterste rij ruim de helft, vooraan, waar een cel hoger is, minder. */
const NAMED = [0.55, 0.42];
/** De halve dikte van een muur, in cellen. */
const INSET = 0.05;

test("UI-ICON, UI-ROOM: op alleen een cel met een kamernaam op twee regels is elk van de 18 typen zo klein dat het in het voorste deel past, van de muren af en met dezelfde vormen", () => {
  for (const type of Object.keys(OBJECT_CATALOG)) {
    for (const board of BOARDS) {
      for (const cell of [[0, 0], [0, 5], [3, 2], [5, 5]] as Cell[]) {
        const [piece] = drawFurniture(board, type, [cell], [cell]);
        const [usual] = drawFurniture(board, type, [cell]);
        assert.ok(piece !== undefined && usual !== undefined);
        const [row, col] = cell;
        const back = NAMED[row === 0 ? 0 : 1] ?? 0;
        const front = [board.project(col + INSET, row + back), board.project(col + 1 - INSET, row + back), board.project(col + 1 - INSET, row + 1 - INSET), board.project(col + INSET, row + 1 - INSET)] as const;
        assert.ok(overshoot(shapesOf(piece), front) <= 0.1, `${type} op [${cell}]: ${overshoot(shapesOf(piece), front)} pixels`);
        assert.equal(shapesOf(piece).length, shapesOf(usual).length, type);
        // Nog goed te zien: minstens een kwart cel hoog.
        const { y } = extent(shapesOf(piece));
        assert.ok(y.max - y.min > (board.cells[row]![col]![3].y - board.cells[row]![col]![0].y) * 0.25, `${type}: ${y.max - y.min}`);
      }
    }
  }
});

test("UI-ICON: een andere cel met zo'n naam, of een meubel dat ook op een andere cel staat, verandert het meubel niet (UI-ROOM)", () => {
  const board = BOARDS[0]!;
  assert.deepEqual(drawFurniture(board, "plant", [[2, 2]], [[2, 3], [1, 2]]), drawFurniture(board, "plant", [[2, 2]]));
  for (const type of ["table", "desk", "bed", "rug"]) {
    assert.deepEqual(drawFurniture(board, type, [[2, 2], [3, 2]], [[2, 2]]), drawFurniture(board, type, [[2, 2], [3, 2]]), type);
  }
  // Een meubel per cel: alleen dat in de cel met de naam is kleiner.
  const [first, second] = drawFurniture(board, "plant", [[2, 2], [3, 2]], [[2, 2]]);
  const [usualFirst, usualSecond] = drawFurniture(board, "plant", [[2, 2], [3, 2]]);
  assert.notDeepEqual(first, usualFirst);
  assert.deepEqual(second, usualSecond);
});
