import assert from "node:assert/strict";
import { readFixture } from "../model/fixture-loader.js";
import { parsePuzzle, type Puzzle } from "../model/puzzle.js";
import type { Solution } from "../model/solution.js";

/*
 * De vaste 6×6-fixture voor de clues over relaties en kamerbezetting
 * (src/model/fixtures/relation-clues-6x6.puzzle.json), met twee oplossingen. Alleen voor tests.
 *
 * k = keuken, b = bar, h = hal, w = woonkamer, s = serre. Er zijn geen objecten.
 *
 *        c0 c1 c2 c3 c4 c5
 *   r0    k  k  k  k  b  b
 *   r1    k  k  k  k  b  b
 *   r2    k  k  k  k  b  b
 *   r3    k  k  k  k  h  h
 *   r4    w  w  w  s  s  s
 *   r5    w  w  w  s  s  s
 *
 * Personen: Iris (v, slachtoffer), Anna (v), Lotte (v), Bas (m), Tim (m) en Daan (m).
 *
 * Oplossing "trio": drie in de keuken, één alleen, het slachtoffer met de moordenaar.
 *   keuken: Tim [0,2], Anna [1,0], Bas [2,1]     hal: Lotte [3,4]
 *   serre:  Iris [4,3], Daan [5,5]               leeg: bar, woonkamer
 *
 * Oplossing "paren": drie kamers met elk twee personen.
 *   bar:       Anna [0,4], Daan [2,5]            keuken: Tim [1,1], Bas [3,3]
 *   woonkamer: Iris [4,0], Lotte [5,2]           leeg: hal, serre
 *
 * Beide voldoen aan R-PLACE en R-KILL-1. De clues in de puzzel zijn waar in "trio".
 */

/** De puzzel van de fixture, vers ingelezen. */
export function relationCluesPuzzle(): Puzzle {
  const result = parsePuzzle(readFixture("relation-clues-6x6.puzzle.json"));
  assert.ok(result.ok);
  return result.value;
}

/** De oplossing "trio", vers opgebouwd. */
export function trioSolution(): Solution {
  return {
    formatVersion: 1,
    placements: { Tim: [0, 2], Anna: [1, 0], Bas: [2, 1], Lotte: [3, 4], Iris: [4, 3], Daan: [5, 5] },
  };
}

/** De oplossing "paren", vers opgebouwd. */
export function pairsSolution(): Solution {
  return {
    formatVersion: 1,
    placements: { Anna: [0, 4], Tim: [1, 1], Daan: [2, 5], Bas: [3, 3], Iris: [4, 0], Lotte: [5, 2] },
  };
}
