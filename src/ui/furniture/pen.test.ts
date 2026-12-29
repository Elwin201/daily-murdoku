import { test } from "node:test";
import assert from "node:assert/strict";
import { projectBoard, type BoardProjection, type Point } from "../board-projection.js";
import { circle, drawOnFloor, rounded, type Drawing, type Spot } from "./pen.js";

/*
 * De omtrek van een rond of bol blok (`silhouette` in pen.ts). Die is de onderste laag van het blok
 * en geeft het zijn buitenlijn; mist er een stuk, dan heeft het meubel daar geen rand. De verwachte
 * hoeken komen hier rechtstreeks uit het rekenmodel van het bord, niet uit de pen.
 */

const MIDDLE: Spot = [0.5, 0.6];
const STYLE = { top: "#c08a56", side: "#8a5a34", smooth: true };
/** Onder dit vergrootglas valt de afronding van de tekening op 0,1 pixel weg. */
const MAGNIFY = 1000;
/** Zo ver mag een punt van de omtrek naast zijn plek liggen, in pixels van het bord zelf. */
const EPSILON = 0.01;

/** Een blok met dit grondvlak, van hoogte `from` tot `to`; de bovenkant is `taper` keer zo groot. */
interface Block {
  readonly name: string;
  readonly base: readonly Spot[];
  readonly from: number;
  readonly to: number;
  readonly taper: number;
  readonly drawing: Drawing;
}

const cylinder = (name: string, radius: number, from: number, to: number, taper: number): Block => ({
  name,
  base: circle(MIDDLE, radius),
  from,
  to,
  taper,
  drawing: (pen) => pen.cylinder(MIDDLE, radius, from, to, { ...STYLE, taper }),
});
const CUSHION = rounded(0.25, 0.3, 0.5, 0.5, 0.12);

const BLOCKS: readonly Block[] = [
  cylinder("een rechte zuil", 0.2, 0, 0.3, 1),
  cylinder("een pot die naar boven breder wordt", 0.14, 0, 0.3, 1.5),
  cylinder("een voet die naar boven smaller wordt", 0.25, 0, 0.2, 0.5),
  cylinder("een plat blad boven de vloer", 0.28, 0.12, 0.17, 1),
  { name: "een kussen met ronde hoeken", base: CUSHION, from: 0.1, to: 0.2, taper: 1, drawing: (pen) => pen.prism(CUSHION, 0.1, 0.2, STYLE) },
];

/** Aan welke kant van de lijn van `a` naar `b` het punt ligt, in pixels: positief is rechts, bij y naar beneden dus binnen een omtrek met de klok mee. */
function side(a: Point, b: Point, { x, y }: Point): number {
  return ((b.x - a.x) * (y - a.y) - (b.y - a.y) * (x - a.x)) / Math.hypot(b.x - a.x, b.y - a.y);
}

for (const { name, base, from, to, taper, drawing } of BLOCKS) {
  test(`ALG: de omtrek van ${name} is een bolle lijn door hoeken van het blok, met elke hoek van onder- en bovenkant erin`, () => {
    for (const width of [374, 588]) {
      const plain = projectBoard(6, width);
      const board: BoardProjection = {
        ...plain,
        project: (x, y, z) => {
          const point = plain.project(x, y, z);
          return { x: point.x * MAGNIFY, y: point.y * MAGNIFY, scale: point.scale * MAGNIFY };
        },
      };
      for (const [row, col] of [[0, 0], [2, 3], [5, 5]] as const) {
        const label = `[${row}, ${col}] bij ${width}`;
        const svg = drawOnFloor(board, { row, col, width: 1, depth: 1, cells: [[0, 0]] }, drawing);
        const outline = (/^<path d="M([^MZ"]*)Z"/.exec(svg)?.[1] ?? "").split("L").map((pair): Point => {
          const [x = Number.NaN, y = Number.NaN] = pair.split(" ").map(Number);
          return { x: x / MAGNIFY, y: y / MAGNIFY };
        });
        // Rechtop: een hoek staat op het scherm recht boven zijn plek op de vloer (UI-VIEW). Elk blok hier past in zijn cel; een te groot blok zou krimpen.
        const at = (x: number, y: number, z: number): Point => ({ x: plain.project(col + x, row + y).x, y: plain.project(col + x, row + y, z).y });
        const [midX, midY] = [0, 1].map((axis) => base.reduce((sum, spot) => sum + spot[axis as 0 | 1], 0) / base.length) as [number, number];
        const corners = base.flatMap(([x, y]) => [at(x, y, from), at(midX + (x - midX) * taper, midY + (y - midY) * taper, to)]);

        assert.ok(outline.length >= 8, `${label}: ${outline.length} punten`);
        outline.forEach((a, index) => {
          const b = outline[(index + 1) % outline.length] as Point;
          for (const corner of corners) assert.ok(side(a, b, corner) >= -EPSILON, `${label}: hoek (${corner.x}, ${corner.y}) ligt buiten de omtrek`);
          assert.ok(corners.some(({ x, y }) => Math.hypot(x - a.x, y - a.y) <= EPSILON), `${label}: (${a.x}, ${a.y}) is geen hoek van het blok`);
        });
      }
    }
  });
}
