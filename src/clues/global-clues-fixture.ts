import assert from "node:assert/strict";
import { readFixture } from "../model/fixture-loader.js";
import { parsePuzzle, type Puzzle } from "../model/puzzle.js";
import type { Solution } from "../model/solution.js";

/*
 * De vaste 6×6-fixture voor de globale clues, de moordregel en de controle van alle clues
 * (src/model/fixtures/global-clues-6x6.puzzle.json), met vijf oplossingen. Alleen voor tests.
 *
 * k = keuken, b = bar, g = garage, w = woonkamer. Er zijn geen objecten.
 *
 *        c0 c1 c2 c3 c4 c5
 *   r0    k  k  k  b  b  b
 *   r1    k  k  k  b  b  b
 *   r2    k  k  k  b  b  b
 *   r3    g  g  w  w  b  b
 *   r4    g  g  w  w  w  b
 *   r5    g  g  w  w  w  b
 *
 * Personen, in de volgorde van de puzzel: Anna (v), Tim (m), Lotte (v), Iris (v, slachtoffer),
 * Bas (m) en Daan (m).
 *
 * Clues: Anna [0] "was in de keuken" en [1] "stond in de tweede kolom" (C-COL k=1);
 * Tim [0] "was samen met Anna"; Lotte [0] "stond in een hoek van de kamer"; Iris [0] de
 * moordregel; Bas [0] "was niet alleen"; Daan [0] "stond links van Bas".
 * Globaal: [0] "niemand was in de garage" en [1] "er waren precies drie mensen in de keuken".
 *
 * Oplossing "bekend": alle clues zijn waar, Bas is de moordenaar.
 *   keuken: Anna [0,1], Tim [1,2], Lotte [2,0]   bar: Iris [3,4], Bas [4,5]
 *   woonkamer: Daan [5,3]                        leeg: garage
 *
 * Oplossing "geruild": "bekend" met de kolommen van Anna en Tim geruild. Alleen Anna [1] is onwaar.
 *   keuken: Anna [0,2], Tim [1,1], Lotte [2,0]   verder als "bekend"
 *
 * Oplossing "andere moordenaar": "bekend" met de kolommen van Bas en Daan geruild.
 *   bar: Iris [3,4], Daan [5,5]                  woonkamer: Bas [4,3]
 *
 * Oplossing "alleen": het slachtoffer staat alleen. Alleen de moordregel is onwaar.
 *   keuken: Anna [0,1], Tim [1,2], Lotte [2,0]   bar: Iris [3,5]
 *   woonkamer: Bas [4,4], Daan [5,3]             leeg: garage
 *
 * Oplossing "vol": geen lege kamer, het slachtoffer met twee verdachten in de bar.
 *   bar: Iris [0,3], Bas [1,4], Tim [3,5]        keuken: Anna [2,1]
 *   garage: Daan [4,0]                           woonkamer: Lotte [5,2]
 *
 * Alle vijf voldoen aan R-PLACE. De puzzel is niet uniek: hij is er om clues na te gaan.
 */

/** De puzzel van de fixture, vers ingelezen. */
export function globalCluesPuzzle(): Puzzle {
  const result = parsePuzzle(readFixture("global-clues-6x6.puzzle.json"));
  assert.ok(result.ok);
  return result.value;
}

/** De oplossing "bekend", vers opgebouwd. */
export function knownSolution(): Solution {
  return {
    formatVersion: 1,
    placements: { Anna: [0, 1], Tim: [1, 2], Lotte: [2, 0], Iris: [3, 4], Bas: [4, 5], Daan: [5, 3] },
  };
}

/** De oplossing "geruild", vers opgebouwd. */
export function swappedSolution(): Solution {
  return {
    formatVersion: 1,
    placements: { Anna: [0, 2], Tim: [1, 1], Lotte: [2, 0], Iris: [3, 4], Bas: [4, 5], Daan: [5, 3] },
  };
}

/** De oplossing "andere moordenaar", vers opgebouwd. */
export function otherKillerSolution(): Solution {
  return {
    formatVersion: 1,
    placements: { Anna: [0, 1], Tim: [1, 2], Lotte: [2, 0], Iris: [3, 4], Bas: [4, 3], Daan: [5, 5] },
  };
}

/** De oplossing "alleen", vers opgebouwd. */
export function victimAloneSolution(): Solution {
  return {
    formatVersion: 1,
    placements: { Anna: [0, 1], Tim: [1, 2], Lotte: [2, 0], Iris: [3, 5], Bas: [4, 4], Daan: [5, 3] },
  };
}

/** De oplossing "vol", vers opgebouwd. */
export function fullSolution(): Solution {
  return {
    formatVersion: 1,
    placements: { Iris: [0, 3], Bas: [1, 4], Anna: [2, 1], Tim: [3, 5], Daan: [4, 0], Lotte: [5, 2] },
  };
}
