import { test } from "node:test";
import assert from "node:assert/strict";
import { projectBoard, type BoardProjection, type ProjectedPoint } from "../board-projection.js";
import { drawOnFloor, rectangle, type Drawing, type Floor } from "./pen.js";

/*
 * Meubels staan rechtop (UI-VIEW), gemeten tegen een camera waarvan we de uitkomst zelf kennen. De
 * tests in upright.test.ts vergelijken de tekening van een meubel met die op een bord zonder zijwaartse
 * trek, maar dat bord gaat door dezelfde code: een fout in de plek van de vloerpunten zelf zien ze niet.
 * Hier tekenen we met een eigen tekening die per tekenmethode een punt op de vloer en een punt erboven
 * zet, en kijken we waar ze op het scherm komen.
 */

/** Een camera die een hoog punt sterk naar de zijkant trekt, ver van het midden meer, en die diepte meeneemt in de breedte. */
const TILTED: BoardProjection = {
  ...projectBoard(6, 588),
  project: (x, y, z = 0): ProjectedPoint => ({
    x: 300 + (x - 3) * (50 + 4 * y) + z * (x - 3) * 30,
    y: 40 + 45 * y - 38 * z,
    scale: 50 + 4 * y,
  }),
};

interface Found {
  readonly x: number;
  readonly y: number;
}

/** De getallen van een pad met M, L en Z, als punten. */
function pathPoints(svg: string): Found[][] {
  return [...svg.matchAll(/<path d="([^"]*)"/g)].map(([, d]) =>
    [...d!.matchAll(/(-?[\d.]+) (-?[\d.]+)/g)].map(([, x, y]) => ({ x: Number(x), y: Number(y) })),
  );
}

const floorAt = (board: BoardProjection, floor: Floor, x: number, y: number, z = 0): ProjectedPoint => board.project(floor.col + x, floor.row + y, z);

/** Een vloer in elke ligging: zo ver mogelijk links en rechts, een enkele cel en twee cellen breed en diep. */
const FLOORS: Floor[] = [
  { row: 0, col: 0, width: 1, depth: 1, cells: [[0, 0]] },
  { row: 3, col: 5, width: 1, depth: 1, cells: [[0, 0]] },
  { row: 5, col: 0, width: 2, depth: 1, cells: [[0, 0], [1, 0]] },
  { row: 4, col: 4, width: 2, depth: 2, cells: [[0, 0], [1, 0], [0, 1], [1, 1]] },
  { row: 1, col: 3, width: 1, depth: 2, cells: [[0, 0], [0, 1]] },
];

/** Een tekening met één staand lijntje op de vloerplek (0,5, 0,5) en nog een op (0,3, 0,6), allebei kort. */
const SHORT_LINES: Drawing = (pen) => {
  pen.shape([[0.5, 0.5, 0], [0.5, 0.5, 0.05]], { stroke: "#000" }, true);
  pen.shape([[0.3, 0.6, 0], [0.3, 0.6, 0.05]], { stroke: "#000" }, true);
};

for (const floor of FLOORS) {
  for (const [name, board] of [["de schuine camera", TILTED], ["het bord van 9", projectBoard(9, 374)], ["het bord van 2", projectBoard(2, 588)], ["het bord van 6", projectBoard(6, 300)]] as const) {
    test(`UI-VIEW: een kort staand lijntje staat op de vloerplek en loopt recht omhoog (${name}, vloer ${floor.width} x ${floor.depth} op [${floor.row}, ${floor.col}])`, () => {
      const [first, second] = pathPoints(drawOnFloor(board, floor, SHORT_LINES));
      for (const [line, at] of [[first, [0.5, 0.5]], [second, [0.3, 0.6]]] as const) {
        const [low, high] = line!;
        const base = floorAt(board, floor, at[0], at[1]);
        const up = floorAt(board, floor, at[0], at[1], 0.05);
        // De tekening past binnen de vloer, dus ze blijft zoals ze is, op de afronding op 0,1 pixel na.
        assert.ok(Math.abs(low!.x - base.x) <= 0.051, `de voet staat op de vloer: ${low!.x} tegenover ${base.x}`);
        assert.ok(Math.abs(low!.y - base.y) <= 0.051, `de voet staat op de vloer: ${low!.y} tegenover ${base.y}`);
        assert.equal(high!.x, low!.x, "de top staat recht boven de voet");
        assert.ok(Math.abs(high!.y - up.y) <= 0.051, `de hoogte blijft zoals ze is: ${high!.y} tegenover ${up.y}`);
      }
    });
  }
}

/** Elke tekenmethode zet een punt op de vloer en een punt erboven, op dezelfde plek, en ze zijn zo groot dat de tekening krimpt. */
const ALL_METHODS: Drawing = (pen, width, depth) => {
  const at = [width * 0.3, depth * 0.4] as const;
  pen.shape([[at[0], at[1], 0], [at[0] + 0.1, at[1], 0]], { stroke: "#000" }, true);
  pen.shape([[at[0], at[1], 0], [at[0], at[1], 3]], { stroke: "#000" }, true);
  pen.upright([at[0], at[1], 0], "M0 0L0 -100", { stroke: "#000" });
  pen.upright([at[0], at[1], 3], "M0 0L0 -100", { stroke: "#000" });
  pen.ball([at[0], at[1], 0], 0.05, "#fff");
  pen.ball([at[0], at[1], 3], 0.05, "#fff");
  pen.prism(rectangle(at[0], at[1], 0.2, 0.2), 0, 3, { top: "#aaa", side: "#bbb" });
};

for (const floor of FLOORS) {
  for (const [name, board] of [["de schuine camera", TILTED], ["het bord van 9", projectBoard(9, 374)], ["het bord van 6", projectBoard(6, 588)]] as const) {
    test(`UI-VIEW: ook een te hoge tekening, die krimpt, staat in elke tekenmethode recht boven haar plek (${name}, vloer ${floor.width} x ${floor.depth} op [${floor.row}, ${floor.col}])`, () => {
      const svg = drawOnFloor(board, floor, ALL_METHODS);
      const paths = pathPoints(svg);
      const [flatLine, tall, footLow, footHigh] = [paths[0]!, paths[1]!, paths[2]!, paths[3]!];
      // De vloerpunten gaan met dezelfde schaal mee: het lijntje over de vloer is korter dan zonder krimp, maar niet scheef.
      const unshrunk = [floorAt(board, floor, floor.width * 0.3, floor.depth * 0.4), floorAt(board, floor, floor.width * 0.3 + 0.1, floor.depth * 0.4)] as const;
      const factor = (flatLine[1]!.x - flatLine[0]!.x) / (unshrunk[1].x - unshrunk[0].x);
      assert.ok(factor > 0.05 && factor < 0.98, `de tekening krimpt (factor ${factor})`);
      assert.ok(Math.abs((flatLine[1]!.y - flatLine[0]!.y) - (unshrunk[1].y - unshrunk[0].y) * factor) <= 0.11, "de vloer wordt niet scheef getrokken");

      assert.equal(tall[1]!.x, tall[0]!.x, "shape: de top staat recht boven de voet");
      assert.equal(footHigh[0]!.x, footLow[0]!.x, "upright: de voet van het hoge blad staat recht boven de voet op de vloer");
      assert.equal(footLow[0]!.x, tall[0]!.x, "upright: de voet staat op dezelfde plek als de punt van shape");

      const balls = [...svg.matchAll(/<circle cx="(-?[\d.]+)" cy="(-?[\d.]+)" r="([\d.]+)" fill="#fff" stroke/g)].map(([, cx]) => Number(cx));
      assert.equal(balls.length, 2);
      assert.equal(balls[1], balls[0], "ball: het hoge middelpunt staat recht boven het lage");
      assert.ok(Math.abs(balls[0]! - tall[0]!.x) <= 0.051, "ball: het middelpunt staat op dezelfde plek als de punt van shape");

      // Het blok: elke zijkant begint onderaan met de voet; de staande randen lopen even ver naar boven.
      const faces = paths.slice(4, -1);
      assert.ok(faces.length >= 2, "het blok heeft zichtbare zijkanten");
      for (const [startLow, endLow, endHigh, startHigh] of faces) {
        assert.equal(startHigh!.x, startLow!.x);
        assert.equal(endHigh!.x, endLow!.x);
      }
    });
  }
}
