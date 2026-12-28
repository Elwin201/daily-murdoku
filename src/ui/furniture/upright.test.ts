import { test } from "node:test";
import assert from "node:assert/strict";
import { OBJECT_CATALOG } from "../../model/catalog.js";
import type { Cell } from "../../model/puzzle.js";
import { projectBoard, type BoardProjection, type Point } from "../board-projection.js";
import { drawFurniture, type FurniturePiece } from "./furniture.js";

/*
 * Meubels staan rechtop (UI-VIEW): wat op de vloer staat, loopt op het scherm recht omhoog, ook in
 * de buitenste kolommen. De camera kijkt omlaag en trekt een hoog punt naar de zijkant van het bord;
 * zonder correctie lijkt een kast daar tot 12 graden om te vallen.
 */

const TYPES = Object.keys(OBJECT_CATALOG);
/** Deze typen hebben geen rechte staande randen: twee planten in een taps toelopende pot en twee vlakken op de vloer. */
const NO_STANDING_EDGES = ["plant", "cactus", "rug", "puddle"];
/** De bordbreedten van de twee beelden van het ontwerp, elk met een eigen camera. */
const SIZES = [2, 6, 9];
const BOARDS = SIZES.flatMap((size) => [projectBoard(size, 374), projectBoard(size, 588)]);
/**
 * Elke cel, en in alle vier de hoeken van het bord ook twee cellen naast en onder elkaar. Bij een
 * groot bord alleen de twee buitenste kolommen aan elke kant, waar de camera een hoog punt het
 * verst opzij trekt: zo blijft de test snel.
 */
function placesFor(board: BoardProjection): Cell[][] {
  const size = board.cells.length;
  const last = size - 1;
  return [
    ...Array.from({ length: size * size }, (_, index): Cell[] => [[Math.floor(index / size), index % size]]).filter(([cell]) => size <= 6 || cell![1] < 2 || cell![1] >= size - 2),
    ...[0, last].flatMap((row): Cell[][] => [[[row, 0], [row, 1]], [[row, last - 1], [row, last]]]),
    ...[0, last].flatMap((col): Cell[][] => [[[0, col], [1, col]], [[last - 1, col], [last, col]]]),
  ];
}

for (const type of TYPES) {
  test(`UI-VIEW: ${type} staat rechtop: elk punt van de tekening ligt op het scherm recht boven of onder zijn plek op de vloer`, () => {
    for (const board of BOARDS) {
      // Hetzelfde bord, maar met een camera die een hoog punt niet opzij trekt: dat mag niets uitmaken.
      const straight: BoardProjection = { ...board, project: (x, y, z) => ({ ...board.project(x, y, z), x: board.project(x, y).x }) };
      for (const cells of placesFor(board)) {
        assert.deepEqual(drawFurniture(board, type, cells), drawFurniture(straight, type, cells), `[${cells.join("] [")}] bij ${board.width}`);
      }
    }
  });
}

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
 * Hoe scheef de staande randen van een meubel op het scherm lopen, in graden: links en rechts van elke
 * zijkant van een blok, en de naden van de ton, die onder en boven even ver naar buiten zitten. Een
 * zijkant is een vierhoek die onderaan begint. Een liggend vlak, zoals een tafelblad of een schaduw,
 * begint achteraan en telt niet mee: dat loopt met de lijnen van de vloer mee. Ook een stukje van een
 * ronde wand telt niet: die kan taps toelopen. De test hierboven kijkt wel naar alles.
 */
function leans({ svg }: FurniturePiece, least: number): number[] {
  return [...svg.matchAll(/<path d="M([^MCZ"]*)(Z?)"([^>]*)\/>/g)].flatMap(([, d, closed, attributes]) => {
    const points = d!.split("L").map((pair): Point => {
      const [x, y] = pair.split(" ").map(Number);
      return { x: x!, y: y! };
    });
    const fill = /fill="([^"]*)"/.exec(attributes!)?.[1];
    const side = closed === "Z" && points.length === 4 && !attributes!.includes(`stroke="${fill}"`);
    const seam = closed === "" && points.length === 5;
    const edges = side ? [[points[0]!, points[3]!], [points[1]!, points[2]!]] as const : seam ? [[points[0]!, points[4]!]] as const : [];
    return edges.some(([low, high]) => low.y - high.y < least) ? [] : edges.map(([low, high]) => (Math.atan2(Math.abs(high.x - low.x), low.y - high.y) * 180) / Math.PI);
  });
}

for (const type of TYPES.filter((one) => !NO_STANDING_EDGES.includes(one))) {
  test(`UI-VIEW: ${type}: de staande randen lopen op het scherm hoogstens 1 graad scheef, ook in de buitenste kolommen`, () => {
    for (const board of BOARDS) {
      const large = magnify(board);
      for (const cells of placesFor(board)) {
        for (const piece of drawFurniture(large, type, cells)) {
          const [row, col] = piece.cells[0]!;
          const found = leans(piece, 0.02 * large.project(col, row).scale);
          const label = `[${piece.cells.join("] [")}] bij ${board.width}`;
          assert.ok(found.length >= 2, `${label}: geen staande randen gevonden`);
          assert.ok(Math.max(...found) <= 1, `${label}: ${Math.max(...found).toFixed(1)} graden scheef`);
        }
      }
    }
  });
}
