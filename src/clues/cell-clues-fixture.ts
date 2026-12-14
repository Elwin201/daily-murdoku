import assert from "node:assert/strict";
import { readFixture } from "../model/fixture-loader.js";
import { parsePuzzle, type Puzzle } from "../model/puzzle.js";
import { parseSolution, type Solution } from "../model/solution.js";

/*
 * De vaste 6×6-fixture voor de begrippen "naast" en "hoek" en voor de clues over de eigen
 * cel (src/model/fixtures/cell-clues-6x6.*.json). Alleen voor tests.
 *
 * k = keuken, h = hal (gang van één cel breed), b = bar, w = washok (één cel),
 * s = serre (gang langs de rand), o = woonkamer.
 *
 *        c0 c1 c2 c3 c4 c5
 *   r0    k  k  k  h  b  b     Bas [0,0]; table [0,1]+[0,2]; plant [0,5]
 *   r1    k  k  k  h  b  b     Eva [1,5]
 *   r2    k  k  w  h  b  b     Anna [2,1] (slachtoffer); plant [2,2]
 *   r3    s  o  o  o  o  o     Tim [3,2] op de armchair
 *   r4    s  o  o  o  o  o     cabinet [4,2]; Lotte [4,3] op de chair; plant [4,5]
 *   r5    s  o  o  o  o  o     rug [5,3]+[5,4]; Daan [5,4] op de rug
 *
 * De keuken is een L met binnenhoek [1,1]: die cel grenst alleen diagonaal aan het washok.
 */

/** De puzzel van de fixture, vers ingelezen. */
export function cellCluesPuzzle(): Puzzle {
  const result = parsePuzzle(readFixture("cell-clues-6x6.puzzle.json"));
  assert.ok(result.ok);
  return result.value;
}

/** De oplossing van de fixture, vers ingelezen. */
export function cellCluesSolution(): Solution {
  const result = parseSolution(readFixture("cell-clues-6x6.solution.json"));
  assert.ok(result.ok);
  return result.value;
}
