import { test } from "node:test";
import assert from "node:assert/strict";
import type { Cell } from "../../model/puzzle.js";
import { projectBoard, type BoardProjection, type Point, type Quad } from "../board-projection.js";
import { drawFurniture, type FurniturePiece } from "./furniture.js";

/*
 * De overige blokkerende meubels (UI-ICON, story #177): cactus, kast, boekenplank, tv, haard, ton
 * en bureau. furniture-aanvulling.test.ts en e2e/meubels-pixels.spec.ts lopen over elk type met een
 * tekening en toetsen daar de algemene eisen; hier staan de scenario's van de story, met de typen
 * bij naam. Zo valt ook een type dat ontbreekt op.
 */

const TYPES = ["cactus", "cabinet", "bookshelf", "tv", "fireplace", "barrel", "desk"];
/** De twaalf typen van #175 en #177 samen. */
const TWELVE = ["stool", "table", "plant", "statue", "piano", ...TYPES];
/** De bordbreedten van de twee beelden van het ontwerp, elk met een eigen camera. */
const BOARDS = [projectBoard(6, 374), projectBoard(6, 588)];

interface Shape {
  readonly points: readonly Point[];
  /** De halve lijndikte: zo ver steekt de lijn buiten de punten uit. */
  readonly half: number;
  readonly shadow: boolean;
  readonly filled: boolean;
}

/** De vormen van een meubel, met elke kromme en cirkel als veelhoek. */
function shapesOf({ svg }: FurniturePiece): Shape[] {
  return [...svg.matchAll(/<(path|circle) ([^>]*)\/>/g)].map(([, tag, raw]) => {
    const attrs = Object.fromEntries([...raw!.matchAll(/([\w-]+)="([^"]*)"/g)].map((match) => [match[1]!, match[2]!]));
    return {
      points: tag === "circle" ? ring(Number(attrs.cx), Number(attrs.cy), Number(attrs.r)) : pathPoints(attrs.d!),
      half: attrs.stroke === undefined ? 0 : Number(attrs["stroke-width"]) / 2,
      shadow: attrs.opacity === "0.2",
      filled: attrs.fill !== undefined,
    };
  });
}

function ring(x: number, y: number, r: number): Point[] {
  return Array.from({ length: 24 }, (_, step) => ({ x: x + r * Math.cos((step * Math.PI) / 12), y: y + r * Math.sin((step * Math.PI) / 12) }));
}

function pathPoints(d: string): Point[] {
  const points: Point[] = [];
  for (const [, command, rest] of d.matchAll(/([MLC])([^MLCZ]*)/g)) {
    const values = rest!.trim().split(/\s+/).map(Number);
    assert.ok(values.every(Number.isFinite), d);
    const read = Array.from({ length: values.length / 2 }, (_, index): Point => ({ x: values[2 * index]!, y: values[2 * index + 1]! }));
    if (command !== "C") {
      points.push(...read);
      continue;
    }
    const from = points.at(-1)!;
    const [a, b, to] = [read[0]!, read[1]!, read[2]!];
    for (let step = 1; step <= 12; step++) {
      const t = step / 12;
      const at = (axis: "x" | "y"): number => (1 - t) ** 3 * from[axis] + 3 * (1 - t) ** 2 * t * a[axis] + 3 * (1 - t) * t * t * b[axis] + t ** 3 * to[axis];
      points.push({ x: at("x"), y: at("y") });
    }
  }
  return points;
}

/** Het gebied van een meubel op deze cellen: de vierhoek om de cellen heen. */
function regionOf(board: BoardProjection, cells: readonly Cell[]): Quad {
  const [[top, left], [bottom, right]] = [cells[0]!, cells.at(-1)!];
  return [board.cells[top]![left]![0], board.cells[top]![right]![1], board.cells[bottom]![right]![2], board.cells[bottom]![left]![3]];
}

/** Hoe ver een vorm hoogstens buiten de vierhoek steekt, in CSS-pixels; negatief is erbinnen. */
function overshoot(shapes: readonly Shape[], quad: Quad): number {
  return Math.max(
    ...quad.flatMap((from, index) => {
      const to = quad[(index + 1) % 4]!;
      const length = Math.hypot(to.x - from.x, to.y - from.y);
      return shapes.flatMap(({ points, half }) => points.map((p) => ((p.x - from.x) * (to.y - from.y) - (p.y - from.y) * (to.x - from.x)) / length + half));
    }),
  );
}

function inside(points: readonly Point[], x: number, y: number): boolean {
  let within = false;
  points.forEach((a, index) => {
    const b = points[(index + 1) % points.length]!;
    if (a.y > y !== b.y > y && x < a.x + ((y - a.y) / (b.y - a.y)) * (b.x - a.x)) {
      within = !within;
    }
  });
  return within;
}

/** Per halve pixel van een cel: ligt daar een vlak van het meubel (zonder de schaduw)? Alleen de vorm dus, geen kleur. */
function silhouette(board: BoardProjection, type: string): boolean[] {
  const cell: Cell = [2, 2];
  const quad = regionOf(board, [cell]);
  const solids = shapesOf(drawFurniture(board, type, [cell])[0]!).filter(({ shadow, filled }) => filled && !shadow);
  const spots: boolean[] = [];
  for (let y = quad[0].y; y < quad[3].y; y += 0.5) {
    for (let x = quad[3].x; x < quad[2].x; x += 0.5) {
      if (inside(quad, x, y)) {
        spots.push(solids.some(({ points }) => inside(points, x, y)));
      }
    }
  }
  return spots;
}

for (const type of TYPES) {
  test(`UI-ICON: ${type} past met zijn schaduw in zijn cel, in elke rij en kolom, en staat er onderaan in`, () => {
    for (const board of BOARDS) {
      for (const [row, quads] of board.cells.entries()) {
        for (const [col, quad] of quads.entries()) {
          const pieces = drawFurniture(board, type, [[row, col]]);
          assert.equal(pieces.length, 1);
          const shapes = shapesOf(pieces[0]!);
          const label = `[${row}, ${col}] bij ${board.width}`;
          assert.ok(shapes[0]?.shadow, `${label}: de schaduw ligt onderop`);
          assert.ok(overshoot(shapes, quad) <= 0, `${label}: buiten de cel`);
          const ys = shapes.filter(({ shadow }) => !shadow).flatMap(({ points }) => points.map((p) => p.y));
          const height = quad[3].y - quad[0].y;
          assert.ok(Math.max(...ys) >= quad[0].y + 0.8 * height, `${label}: de onderkant zweeft`);
          assert.ok(Math.max(...ys) - Math.min(...ys) >= 0.55 * height, `${label}: te laag`);
        }
      }
    }
  });

  test(`UI-BLOCK: ${type} laat genoeg vloer van zijn cel vrij om de arcering te zien`, () => {
    for (const board of BOARDS) {
      const spots = silhouette(board, type);
      const free = spots.filter((covered) => !covered).length / spots.length;
      assert.ok(free >= 0.4, `${board.width}: ${free}`);
    }
  });
}

test("UI-ICON: een kast in de bovenste rij steekt niet over de rand van het bord, ook niet over twee cellen", () => {
  for (const board of BOARDS) {
    const edge = board.project(0, 0).y;
    for (const cells of [[[0, 0]], [[0, 5]], [[0, 2], [0, 3]]] as Cell[][]) {
      for (const { points, half } of drawFurniture(board, "cabinet", cells).flatMap(shapesOf)) {
        assert.ok(Math.min(...points.map((p) => p.y)) - half >= edge, `${cells.join(" ")} bij ${board.width}`);
      }
    }
  }
});

/** Hetzelfde bord onder een vergrootglas: zo valt de afronding van de tekening op 0,1 pixel weg bij het meten van een hoek. */
function magnify(board: BoardProjection): BoardProjection {
  return {
    ...board,
    project: (x, y, z) => {
      const point = board.project(x, y, z);
      return { x: point.x * 20, y: point.y * 20, scale: point.scale * 20 };
    },
  };
}

/**
 * Hoe scheef de staande randen van een meubel op het scherm lopen, in graden: links en rechts van
 * elke rechthoek die naar de speler toe staat, en de naden van de ton, die onder en boven even ver
 * naar buiten zitten. Een liggend vlak, zoals een tafelblad, telt niet: dat wordt naar achteren
 * smaller. Ook een vlak van minder dan `least` pixels hoog telt niet.
 */
function leans(shapes: readonly Shape[], least: number): number[] {
  const degrees = (a: Point, b: Point): number => (Math.atan2(Math.abs(a.x - b.x), Math.abs(a.y - b.y)) * 180) / Math.PI;
  return shapes.flatMap(({ points, filled }) => {
    if (!filled && points.length === 5) {
      return [degrees(points[0]!, points[4]!)];
    }
    if (!filled || points.length !== 4) {
      return [];
    }
    const [a, b, c, d] = [...points].sort((p, q) => p.y - q.y) as [Point, Point, Point, Point];
    const [top, bottom] = [[a, b], [c, d]].map((side) => side.sort((p, q) => p.x - q.x)) as [[Point, Point], [Point, Point]];
    const flat = Math.abs(a.y - b.y) <= 0.1 && Math.abs(c.y - d.y) <= 0.1;
    const [above, below] = [top[1].x - top[0].x, bottom[1].x - bottom[0].x];
    const lying = above < below - 0.5;
    // De glans op het scherm van de tv is een schuine vlek, geen rechthoek.
    const slanted = above > below * 1.2;
    return !flat || lying || slanted || c.y - a.y < least ? [] : [degrees(top[0], bottom[0]), degrees(top[1], bottom[1])];
  });
}

// De cactus staat er niet bij: hij heeft geen rechte staande randen.
for (const type of ["cabinet", "bookshelf", "tv", "fireplace", "barrel", "desk"]) {
  test(`UI-VIEW: ${type} staat rechtop: zijn staande randen lopen op het scherm recht omhoog, ook in de buitenste kolommen`, () => {
    for (const board of BOARDS) {
      const large = magnify(board);
      const spots: Cell[][] = board.cells.flatMap((quads, row) => quads.map((_, col): Cell[] => [[row, col]]));
      for (const cells of [...spots, [[5, 0], [5, 1]], [[5, 4], [5, 5]], [[4, 0], [5, 0]], [[4, 5], [5, 5]]] as Cell[][]) {
        for (const piece of drawFurniture(large, type, cells)) {
          const [row, col] = piece.cells[0]!;
          const found = leans(shapesOf(piece), 0.12 * large.project(col, row).scale);
          const label = `[${piece.cells.join("] [")}] bij ${board.width}`;
          assert.ok(found.length >= 2, `${label}: geen staande randen gevonden`);
          assert.ok(Math.max(...found) <= 1, `${label}: ${Math.max(...found).toFixed(1)} graden scheef`);
        }
      }
    }
  });
}

const BESIDE: readonly Cell[] = [[1, 3], [1, 4]];
const BEHIND: readonly Cell[] = [[1, 3], [2, 3]];
/** De uitzonderingen van UI-ICON over twee cellen: de voorbeelden van de story, met de overige typen erbij. */
const TWO_CELLS: ReadonlyArray<readonly [type: string, beside: "één" | "elk", behind: "één" | "elk"]> = [
  ["cabinet", "één", "elk"],
  ["bookshelf", "één", "elk"],
  ["fireplace", "één", "elk"],
  ["desk", "één", "één"],
  ["tv", "elk", "elk"],
  ["cactus", "elk", "elk"],
  ["barrel", "elk", "elk"],
];
for (const [type, beside, behind] of TWO_CELLS) {
  for (const [name, cells, result] of [["naast elkaar", BESIDE, beside], ["onder elkaar", BEHIND, behind]] as const) {
    test(`UI-ICON, R-OBJ-3: ${type} over twee cellen ${name} is ${result === "één" ? "één meubel over beide cellen" : "een meubel in elke cel"}`, () => {
      for (const board of BOARDS) {
        const pieces = drawFurniture(board, type, cells);
        for (const piece of pieces) {
          assert.ok(overshoot(shapesOf(piece), regionOf(board, piece.cells)) <= 0, "buiten de cellen");
        }
        if (result === "elk") {
          assert.deepEqual(pieces, cells.flatMap((cell) => drawFurniture(board, type, [cell])));
          continue;
        }
        assert.deepEqual(pieces.map((piece) => piece.cells), [cells]);
        // Eén vlak van het meubel, niet de schaduw, loopt ver door in allebei de cellen.
        const axis = name === "naast elkaar" ? "x" : "y";
        const [border, start, end] = name === "naast elkaar"
          ? [board.project(4, 1.8), board.project(3.35, 1.8), board.project(4.65, 1.8)]
          : [board.project(3.5, 2), board.project(3.5, 1.6), board.project(3.5, 2.4)];
        assert.ok(start[axis] < border[axis] && border[axis] < end[axis]);
        const crossing = shapesOf(pieces[0]!).some(({ points, shadow, filled }) => {
          const along = points.map((p) => p[axis]);
          return filled && !shadow && Math.min(...along) <= start[axis] && Math.max(...along) >= end[axis];
        });
        assert.ok(crossing, `geen doorlopend vlak bij ${board.width}`);
      }
    });
  }
}

test("UI-ICON: geen twee tekeningen van de twaalf typen van #175 en #177 zijn gelijk, ook niet als je de kleuren weglaat", () => {
  for (const board of BOARDS) {
    const lines = TWELVE.map((type) => JSON.stringify(shapesOf(drawFurniture(board, type, [[2, 2]])[0]!).map(({ points }) => points)));
    assert.equal(new Set(lines).size, 12);
  }
});

for (const [a, b] of [["plant", "cactus"], ["cabinet", "bookshelf"], ["table", "desk"]] as const) {
  test(`UI-ICON, UI-A11Y: ${a} en ${b} verschillen in vorm, niet alleen in kleur: ook als zwarte vlek zijn ze anders`, () => {
    for (const board of BOARDS) {
      const [one, other] = [silhouette(board, a), silhouette(board, b)];
      const either = one.filter((covered, index) => covered || other[index]).length;
      const differ = one.filter((covered, index) => covered !== other[index]).length;
      assert.ok(differ / either >= 0.15, `bij ${board.width}: ${differ / either}`);
    }
  });
}
