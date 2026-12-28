import { mock, test } from "node:test";
import assert from "node:assert/strict";
import { OBJECT_CATALOG, type ObjectType } from "../../model/catalog.js";
import type { Cell } from "../../model/puzzle.js";
import { projectBoard, type BoardProjection, type Point, type Quad } from "../board-projection.js";
import { drawFurniture, type FurniturePiece } from "./furniture.js";

/*
 * Aanvulling op furniture.test.ts (UI-ICON, story #175). furniture.test.ts rekent met de
 * stuurpunten van de krommen; deze tests lezen de tekening met een eigen lezer terug (ware
 * krommen, eigen streek) en gelden voor elk type uit de catalogus waarvoor `drawFurniture` een
 * tekening heeft, niet voor een vaste lijst: de meubels van #176 en #177 vallen er vanzelf onder.
 * De spec zegt welke typen over twee cellen doorlopen; die tabel staat hieronder uit UI-ICON, niet
 * uit de code. De pixels zelf meet e2e/meubels-pixels.spec.ts in Chromium.
 */

/** De vijf typen van #175. */
const FIVE: readonly string[] = ["stool", "table", "plant", "statue", "piano"];
/**
 * Hoe hoog en breed een meubel minstens is, als deel van zijn cel. De spec noemt geen maat. Voor de
 * vijf typen van #175 ligt de grens ruim onder wat ze halen (hoogte 0,70, breedte 0,42); voor elk
 * ander type vangt ze alleen een lege of piepkleine tekening, zodat een slanke cactus of een lage tv
 * ook slaagt.
 */
const smallest = (type: string): { height: number; width: number } => (FIVE.includes(type) ? { height: 0.4, width: 0.3 } : { height: 0.2, width: 0.2 });
const BOARDS = [projectBoard(6, 374), projectBoard(6, 588)];

/**
 * UI-ICON, uitzondering (1): één doorlopend vlak over alle cellen. De controles "blijft in de cellen"
 * hieronder slaan deze typen over: ze kennen alleen rechthoeken van cellen, geen L-vorm. Dat een
 * tapijt of plas in elke vorm binnen zijn cellen blijft, hoort in de tests van #176.
 */
const FLAT: readonly string[] = ["rug", "puddle"];
/** UI-ICON, uitzondering (2): precies twee cellen naast elkaar in één rij. */
const ONE_BESIDE: readonly string[] = ["table", "desk", "sofa", "bed", "cabinet", "bookshelf", "fireplace"];
/** UI-ICON, uitzondering (3): precies twee cellen onder elkaar. */
const ONE_BEHIND: readonly string[] = ["table", "desk", "bed"];

/** De typen waarvoor een tekening is: elke andere fout is er een van de test. */
function drawable(board: BoardProjection): ObjectType[] {
  return (Object.keys(OBJECT_CATALOG) as ObjectType[]).filter((type) => {
    try {
      drawFurniture(board, type, [[0, 0]]);
      return true;
    } catch (error) {
      assert.ok(error instanceof RangeError && !/R-OBJ-CAT/.test(error.message) && error.message.includes(type), String(error));
      return false;
    }
  });
}
const TYPES = drawable(BOARDS[0]!);

test("ALG: de vijf typen van #175 hebben een tekening, zodat de tests hieronder niet leeg zijn", () => {
  for (const type of FIVE) {
    assert.ok(TYPES.includes(type as ObjectType), type);
  }
});

// ---------------------------------------------------------------------------------------------
// Een eigen lezer van de tekening: ware krommen en de streek er half omheen.

interface Ink {
  readonly points: readonly Point[];
  readonly half: number;
  /** Doorschijnend: de schaduw. */
  readonly shadow: boolean;
}

function inkOf(piece: FurniturePiece): Ink[] {
  const inner = /^<g [^>]*>([\s\S]*)<\/g>$/.exec(piece.svg)?.[1];
  assert.ok(inner !== undefined, piece.svg.slice(0, 60));
  const elements = [...inner.matchAll(/<(\w+)((?:\s[\w-]+="[^"]*")*)\/>/g)];
  assert.equal(elements.map((match) => match[0]).join(""), inner, "alles is een vorm zonder inhoud");
  return elements.map(([, tag, raw]) => {
    const attrs = Object.fromEntries([...raw!.matchAll(/([\w-]+)="([^"]*)"/g)].map((match) => [match[1]!, match[2]!]));
    const half = attrs.stroke === undefined ? 0 : Number(attrs["stroke-width"] ?? 1) / 2;
    assert.ok(Number.isFinite(half));
    const shadow = attrs.opacity !== undefined && Number(attrs.opacity) < 1;
    if (tag === "circle") {
      const [x, y, r] = [Number(attrs.cx), Number(attrs.cy), Number(attrs.r)];
      assert.ok(Number.isFinite(x + y) && r > 0);
      return { points: Array.from({ length: 48 }, (_, step) => ({ x: x + r * Math.cos((step * Math.PI) / 24), y: y + r * Math.sin((step * Math.PI) / 24) })), half, shadow };
    }
    assert.equal(tag, "path", `niet ondersteund: <${tag}>`);
    return { points: curve(attrs.d ?? ""), half, shadow };
  });
}

/** Alle punten van een pad met M, L, C en Z (absoluut); een kromme wordt in stukjes gesneden. */
function curve(d: string): Point[] {
  assert.match(d, /^[MLCZ0-9. -]+$/, `niet ondersteund: ${d.slice(0, 40)}`);
  const points: Point[] = [];
  let at: Point = { x: 0, y: 0 };
  for (const [, command, numbers] of d.matchAll(/([MLCZ])([^MLCZ]*)/g)) {
    const values = (numbers!.match(/-?\d*\.?\d+/g) ?? []).map(Number);
    const size = command === "C" ? 6 : command === "Z" ? 0 : 2;
    assert.equal(size === 0 ? values.length : values.length % size, 0, d);
    for (let index = 0; size > 0 && index < values.length; index += size) {
      if (command === "C") {
        const [a, b, c] = [0, 2, 4].map((offset): Point => ({ x: values[index + offset]!, y: values[index + offset + 1]! })) as [Point, Point, Point];
        for (let step = 1; step <= 24; step++) {
          const t = step / 24;
          const [u, v, w, z] = [(1 - t) ** 3, 3 * (1 - t) ** 2 * t, 3 * (1 - t) * t * t, t ** 3];
          points.push({ x: u * at.x + v * a.x + w * b.x + z * c.x, y: u * at.y + v * a.y + w * b.y + z * c.y });
        }
        at = c;
      } else {
        at = { x: values[index]!, y: values[index + 1]! };
        points.push(at);
      }
    }
  }
  assert.ok(points.length > 0, d);
  return points;
}

const cellQuad = (board: BoardProjection, [row, col]: Cell): Quad => board.cells[row]![col]!;

/** Het gebied van de cellen van een meubel: de hoeken van de buitenste cellen (één cel, of twee in één rij of kolom). */
function regionOf(board: BoardProjection, cells: readonly Cell[]): Quad {
  const [rows, cols] = [cells.map(([r]) => r), cells.map(([, c]) => c)];
  const [top, bottom, left, right] = [Math.min(...rows), Math.max(...rows), Math.min(...cols), Math.max(...cols)];
  return [cellQuad(board, [top, left])[0], cellQuad(board, [top, right])[1], cellQuad(board, [bottom, right])[2], cellQuad(board, [bottom, left])[3]];
}

/** Hoe ver `ink` buiten de vierhoek steekt, in pixels; hoogstens 0 is erbinnen. */
function overshoot(ink: readonly Ink[], quad: Quad): number {
  return Math.max(
    ...quad.flatMap((from, index) => {
      const to = quad[(index + 1) % 4]!;
      const length = Math.hypot(to.x - from.x, to.y - from.y);
      return ink.flatMap(({ points, half }) => points.map((p) => ((p.x - from.x) * (to.y - from.y) - (p.y - from.y) * (to.x - from.x)) / length + half));
    }),
  );
}

function box(ink: readonly Ink[]): { top: number; bottom: number; left: number; right: number } {
  const points = ink.flatMap(({ points: list, half }) => list.map((p) => ({ x: p.x, y: p.y, half })));
  return {
    top: Math.min(...points.map((p) => p.y - p.half)),
    bottom: Math.max(...points.map((p) => p.y + p.half)),
    left: Math.min(...points.map((p) => p.x - p.half)),
    right: Math.max(...points.map((p) => p.x + p.half)),
  };
}

// ---------------------------------------------------------------------------------------------

for (const type of TYPES) {
  test(`UI-ICON: ${type} van één cel blijft in elke cel van elk bord, ook met de ware kromming, de streek en de schaduw`, () => {
    for (const board of [...BOARDS, projectBoard(2, 374), projectBoard(4, 374), projectBoard(5, 588), projectBoard(9, 588)]) {
      for (const [row, col] of board.cells.flatMap((cells, r) => cells.map((_, c): Cell => [r, c]))) {
        const pieces = drawFurniture(board, type, [[row, col]]);
        assert.equal(pieces.length, 1);
        if (FLAT.includes(type)) {
          continue;
        }
        const over = overshoot(inkOf(pieces[0]!), cellQuad(board, [row, col]));
        assert.ok(over <= 1e-9, `[${row}, ${col}] van ${board.cells.length} bij ${board.width}: ${over} pixels buiten de cel`);
      }
    }
  });

  if (!FLAT.includes(type)) {
    test(`UI-ICON: ${type} is in elke cel van 6 × 6 groot genoeg, staat onderaan en is in de achterste rij niet anders van maat dan voorin`, () => {
      for (const board of BOARDS) {
        const ratios: number[] = [];
        for (let row = 0; row < 6; row++) {
          for (let col = 0; col < 6; col++) {
            const quad = cellQuad(board, [row, col]);
            const [height, width] = [quad[3].y - quad[0].y, quad[2].x - quad[3].x];
            const label = `${type} op [${row}, ${col}] bij ${board.width}`;
            const ink = inkOf(drawFurniture(board, type, [[row, col]])[0]!);
            const body = box(ink.filter(({ shadow }) => !shadow));
            // De vijf typen van #175 halen een onderkant vanaf 0,88.
            assert.ok((body.bottom - body.top) / height >= smallest(type).height, `${label}: te laag`);
            assert.ok((body.right - body.left) / width >= smallest(type).width, `${label}: te smal`);
            assert.ok((box(ink).bottom - quad[0].y) / height >= 0.85, `${label}: zweeft`);
            assert.ok(body.top >= quad[0].y - 1e-9, `${label}: steekt boven de cel uit`);
            if (col === 2) {
              ratios.push((body.bottom - body.top) / height);
            }
          }
        }
        assert.ok(Math.max(...ratios) - Math.min(...ratios) <= 0.2, `${type} bij ${board.width}: de maat verschilt per rij, ${ratios.map((r) => r.toFixed(2)).join(" ")}`);
      }
    });
  }
}

/** Zeven vormen die R-OBJ-3 toestaat, met het aantal cellen en of het er twee naast of onder elkaar zijn. */
const SHAPES: ReadonlyArray<readonly [string, readonly Cell[]]> = [
  ["twee naast elkaar", [[1, 3], [1, 4]]],
  ["twee onder elkaar", [[2, 0], [3, 0]]],
  ["drie naast elkaar", [[0, 0], [0, 1], [0, 2]]],
  ["drie onder elkaar", [[0, 5], [1, 5], [2, 5]]],
  ["een L van drie", [[0, 0], [0, 1], [1, 1]]],
  ["een blok van vier", [[4, 4], [4, 5], [5, 4], [5, 5]]],
];

/** Andere volgordes van twee, drie en vier cellen. */
const ORDERS: Record<number, number[][]> = {
  2: [[1, 0]],
  3: [[0, 2, 1], [1, 0, 2], [1, 2, 0], [2, 0, 1], [2, 1, 0]],
  4: [[3, 2, 1, 0], [1, 3, 0, 2], [2, 0, 3, 1]],
};
const ONE: readonly [string, readonly Cell[]] = ["één", [[2, 2]]];

for (const type of TYPES) {
  for (const [name, cells] of SHAPES) {
    test(`UI-ICON, R-OBJ-3: ${type} op ${name} volgt de uitzonderingen van de spec en blijft in de cellen`, () => {
      const [row, col] = [cells.map(([r]) => r), cells.map(([, c]) => c)];
      const beside = cells.length === 2 && row[0] === row[1];
      const behind = cells.length === 2 && col[0] === col[1];
      const one = (beside && ONE_BESIDE.includes(type)) || (behind && ONE_BEHIND.includes(type));
      for (const board of BOARDS) {
        const pieces = drawFurniture(board, type, cells);
        // Elke cel komt in precies één meubel voor, en een meubel heeft zijn cellen in leesvolgorde.
        const covered = pieces.flatMap((piece) => piece.cells.map(([r, c]) => `${r},${c}`));
        assert.deepEqual([...covered].sort(), cells.map(([r, c]) => `${r},${c}`).sort(), "elke cel precies één keer");
        for (const piece of pieces) {
          assert.deepEqual(piece.cells, [...piece.cells].sort((a, b) => a[0] - b[0] || a[1] - b[1]), "leesvolgorde");
        }
        if (FLAT.includes(type)) {
          continue;
        }
        assert.equal(pieces.length, one ? 1 : cells.length, `${pieces.length} meubels`);
        for (const piece of pieces) {
          const over = overshoot(inkOf(piece), regionOf(board, piece.cells));
          assert.ok(over <= 1e-9, `${piece.cells.join(" ")}: ${over} pixels buiten de cellen`);
        }
      }
    });
  }

  test(`UI-ICON: de volgorde van de cellen van een object maakt voor ${type} niet uit, in elke vorm`, () => {
    for (const [name, cells] of SHAPES) {
      const expected = drawFurniture(BOARDS[0]!, type, cells);
      const orders = ORDERS[cells.length] ?? [];
      assert.ok(orders.length > 0);
      for (const order of orders) {
        assert.deepEqual(drawFurniture(BOARDS[0]!, type, order.map((i) => cells[i]!)), expected, `${name} in volgorde ${order.join("")}`);
      }
    }
  });
}

// ---------------------------------------------------------------------------------------------

test("UI-ICON, R-OBJ-CAT: een type dat niet in de catalogus staat geeft een fout met R-OBJ-CAT, welke cellen er ook zijn", () => {
  const unknown: unknown[] = [
    "constructor", "hasOwnProperty", "valueOf", "__proto__", "toString", "isPrototypeOf", "prototype", "length",
    " stool", "stool ", "stool\n", "STOOL", "Table", "stool​", "st​ool", "tafel", "kruk", "lamp", "", " ",
    undefined, null, 0, 1, 6, true, {}, [], ["stool"], { toString: () => "stool" }, Symbol.iterator,
  ];
  for (const type of unknown) {
    for (const cells of [[[0, 0]], [], [[0, 0], [0, 1]]] as Cell[][]) {
      assert.throws(() => drawFurniture(BOARDS[0]!, type as string, cells), /R-OBJ-CAT/, String(typeof type === "symbol" ? "symbol" : JSON.stringify(type)));
    }
  }
});

test("UI-ICON: een type uit de catalogus zonder tekening geeft nooit een leeg of een ander meubel", () => {
  const missing = (Object.keys(OBJECT_CATALOG) as ObjectType[]).filter((type) => !TYPES.includes(type));
  for (const type of missing) {
    assert.throws(() => drawFurniture(BOARDS[0]!, type, [[0, 0]]), (error: unknown) => error instanceof RangeError && error.message.includes(type) && !/R-OBJ-CAT/.test(error.message), type);
  }
  for (const type of TYPES) {
    // Een meubel bestaat uit meer dan een enkel vlak; een tapijt of plas mag dat wel zijn.
    const shapes = FLAT.includes(type) ? 1 : 3;
    for (const piece of drawFurniture(BOARDS[0]!, type, [[2, 2]])) {
      assert.ok(piece.svg.includes(`data-furniture="${type}"`) && inkOf(piece).length >= shapes, type);
    }
  }
});

test("UI-ICON, UI-A11Y, UI-FONTS: een meubel is versiering zonder id, naam, filter, verwijzing of script, in elke vorm", () => {
  const banned = /\sid=|\sclass=|\sstyle=|\stransform=|<title|<desc|<text|<svg|<use|<image|<script|<style|<foreignObject|<filter|<mask|<clipPath|<defs|<linearGradient|<radialGradient|<pattern|<marker|aria-|role=|tabindex|\son\w+=|href|url\(|@import|https?:|filter|blur|drop-shadow|mask|clip-path|NaN|undefined|Infinity|null|--|&|<!--/i;
  for (const type of TYPES) {
    for (const [name, cells] of [ONE, ...SHAPES]) {
      for (const piece of drawFurniture(BOARDS[1]!, type, cells)) {
        const found = banned.exec(piece.svg.replace(/^<g data-furniture="\w+"/, "<g"));
        assert.equal(found, null, `${type} ${name}: ${found?.[0]}`);
        assert.match(piece.svg, new RegExp(`^<g data-furniture="${type}"`));
      }
    }
  }
});

test("ALG: een meubel is niet groter dan nodig: de tekenreeks van elk meubel blijft onder de 16 kB, elk getal heeft hoogstens één decimaal", () => {
  for (const type of TYPES) {
    for (const [, cells] of [ONE, ...SHAPES]) {
      for (const piece of drawFurniture(BOARDS[1]!, type, cells)) {
        assert.ok(piece.svg.length < 16_000, `${type}: ${piece.svg.length} tekens`);
        assert.doesNotMatch(piece.svg.replace(/stroke-width="[^"]*"|opacity="[^"]*"/g, ""), /\d\.\d\d/, `${type}: te veel decimalen`);
      }
    }
  }
});

test("ALG: drawFurniture is zuiver: zonder willekeur en klok, met bevroren invoer, zonder de invoer of een vorig antwoord te delen", () => {
  const freeze = <T>(value: T): T => {
    if (typeof value === "object" && value !== null && !Object.isFrozen(value)) {
      Object.freeze(value);
      Object.values(value).forEach(freeze);
    }
    return value;
  };
  for (const type of TYPES) {
    for (const [name, shape] of SHAPES) {
      const cells: Cell[] = shape.map(([r, c]) => [r, c]);
      const free = drawFurniture(BOARDS[0]!, type, cells);
      const frozen = freeze(structuredClone(cells));
      const trap = (): never => {
        throw new Error("willekeur of klok");
      };
      const [random, now, date] = [mock.method(Math, "random", trap), mock.method(Date, "now", trap), mock.method(globalThis, "Date", trap as unknown as DateConstructor)];
      let again: FurniturePiece[];
      try {
        again = drawFurniture(BOARDS[0]!, type, frozen);
      } finally {
        random.mock.restore();
        now.mock.restore();
        date.mock.restore();
      }
      assert.deepEqual(again, free, `${type} ${name}`);
      assert.deepEqual(cells, shape, "de invoer is ongewijzigd");
      // Een antwoord dat de aanroeper verandert, mag het volgende niet raken, en deelt geen cellen met de invoer.
      for (const piece of again) {
        assert.ok(piece.cells.every((cell) => !cells.includes(cell)), "de cellen van de invoer worden niet hergebruikt");
      }
      (again as FurniturePiece[]).length = 0;
      assert.deepEqual(drawFurniture(BOARDS[0]!, type, cells), free);
    }
  }
});
