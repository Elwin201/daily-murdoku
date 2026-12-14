import assert from "node:assert/strict";
import { readFixture } from "../model/fixture-loader.js";
import { parsePuzzle, type Cell, type Puzzle, type PuzzleObject } from "../model/puzzle.js";
import { parseSolution, type Solution } from "../model/solution.js";

/*
 * Borden voor de tests van de begrippen "naast" en "hoek" en van de clues over de eigen
 * cel, naast de fixture in cell-clues-fixture.ts. Alleen voor tests.
 *
 * Het huis (src/model/fixtures/house-6x6.*.json). Het kamer-id is de kleine letter van de
 * kamerletter hieronder (dus "k", niet "keuken"), zodat een id nooit hetzelfde is als de
 * naam; de volgorde in `rooms` (bar, keuken, ...) is bewust niet die van het bord.
 * K = keuken, B = bar, W = woonkamer, H = hal (gang van één cel breed), S = serre, G = garage.
 *
 *        c0 c1 c2 c3 c4 c5
 *   r0    K  K  K  B  B  B     Sem [0,5]
 *   r1    K  K  K  B  B  B     Fleur [1,1]; plant [1,2]
 *   r2    W  W  W  W  H  B     Koen [2,4]; plant [2,1]
 *   r3    W  W  W  W  H  B     Iris [3,0] (slachtoffer) op de chair; table [3,2]+[3,3]
 *   r4    W  W  W  W  H  B     Maud [4,2] op de armchair; chair [4,3]
 *   r5    S  S  G  G  G  B     Ruben [5,3]; plant [5,2]
 */

/** Het huis, vers ingelezen. */
export function housePuzzle(): Puzzle {
  const result = parsePuzzle(readFixture("house-6x6.puzzle.json"));
  assert.ok(result.ok);
  return result.value;
}

/** De oplossing bij het huis, vers ingelezen. */
export function houseSolution(): Solution {
  const result = parseSolution(readFixture("house-6x6.solution.json"));
  assert.ok(result.ok);
  return result.value;
}

/** De plattegrond van het huis als tekst: één letter per kamer. */
export const HOUSE_MAP = ["KKKBBB", "KKKBBB", "WWWWHB", "WWWWHB", "WWWWHB", "SSGGGB"];

/** Elke cel van een `size` × `size` raster, rij voor rij. */
export function allCells(size: number): Cell[] {
  const cells: Cell[] = [];
  for (let r = 0; r < size; r++) {
    for (let c = 0; c < size; c++) {
      cells.push([r, c]);
    }
  }
  return cells;
}

/**
 * Een puzzel uit een plattegrond met één letter per kamer; het kamer-id is die letter.
 * Alleen de plattegrond en de objecten zijn van belang: er zijn geen personen en de
 * puzzel is niet bedoeld om door `validatePuzzle` te komen.
 */
export function boardFromMap(map: string[], objects: PuzzleObject[] = []): Puzzle {
  const ids = [...new Set(map.join(""))];
  return {
    formatVersion: 1,
    size: map.length,
    difficulty: "makkelijk",
    rooms: ids.map((id) => ({ id, name: id })),
    roomGrid: map.map((row) => [...row]),
    objects,
    persons: [],
    globalClues: [],
  };
}

/** Een oplossing met alleen de eigenaar op `cell`: genoeg voor `holds`, dat de rest niet leest. */
export function ownerAt(owner: string, cell: Cell): Solution {
  return { formatVersion: 1, placements: { [owner]: cell } };
}
