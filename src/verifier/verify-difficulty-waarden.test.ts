import { test } from "node:test";
import assert from "node:assert/strict";
import type { Puzzle } from "../model/puzzle.js";
import { loadGoldenFixtures } from "./golden-fixtures.js";
import { publicationErrors } from "./publication.js";
import { verifyPuzzle } from "./verify.js";

/*
 * D-1, V34: een `difficulty` die geen van de drie graden is, haalt V-DIFFICULTY niet en de
 * puzzel wordt niet doorzocht. De verifier zoekt de `k` van de graad op met de waarde uit de
 * puzzel: een waarde die geen graad is maar wel een eigenschap van elk object (zoals
 * "constructor") mag daar nooit een `k` opleveren. Daarnaast de schrijfwijzen van `gemiddeld`
 * die dicht bij de echte waarde liggen.
 */

const BASE = loadGoldenFixtures().find((fixture) => fixture.name === "villa-6x6")?.puzzle;
assert.ok(BASE !== undefined);

const INVALID: unknown[] = [
  "Gemiddeld",
  "GEMIDDELD",
  "gemiddeld ",
  " gemiddeld",
  "gemiddeld\n",
  "makkelijk\n",
  "moeilijk ",
  "medium",
  // Eigenschappen die elk object heeft.
  "constructor",
  "__proto__",
  "toString",
  "hasOwnProperty",
  "valueOf",
];

for (const difficulty of INVALID) {
  const label = JSON.stringify(difficulty);
  test(`D-1: difficulty ${label} haalt V-DIFFICULTY niet en de puzzel wordt niet doorzocht: geen uitzondering, V-LOGIC en V-MINIMAL bij notChecked (V34, S-4)`, () => {
    const puzzle = { ...structuredClone(BASE), difficulty: difficulty } as Puzzle;
    let result: ReturnType<typeof verifyPuzzle> | undefined;
    assert.doesNotThrow(() => {
      result = verifyPuzzle(puzzle);
    });
    assert.deepEqual(result?.errors.map((error) => error.rule), ["D-1"]);
    assert.deepEqual(result?.failed, ["V-DIFFICULTY"]);
    assert.deepEqual(result?.notChecked.filter((id) => id === "V-LOGIC" || id === "V-MINIMAL"), ["V-LOGIC", "V-MINIMAL"]);
    assert.equal(result?.checkedPlacements, 0);
    assert.equal(result?.solutionCount, 0);

    // De publicatiepoort weigert hem ook, met precies één fout.
    assert.deepEqual(publicationErrors(puzzle).map((error) => error.rule), ["D-1"]);
  });
}
