import { test } from "node:test";
import assert from "node:assert/strict";
import type { ClueRef } from "../clues/failing-clues.js";
import type { Puzzle } from "../model/puzzle.js";
import { solve } from "../solver/solve.js";
import { fourCluesPuzzle, threeCluesPuzzle, twoCluesPuzzle } from "./deduce-puzzles-fixture.js";
import { loadGoldenFixtures, withoutClue } from "./golden-fixtures.js";
import { REQUIREMENTS, verifyPuzzle } from "./verify.js";

/*
 * Kruiscontrole van het oordeel over `gemiddeld` (S-3, S-4, D-5, D-6, besluit V86). De
 * verwachting komt niet uit de verifier maar uit de deductie-solver: `solve(puzzel, k).solved`
 * met k = 2 en k = 3, en voor V-MINIMAL dezelfde vraag zonder één clue. De solver deelt geen
 * code met de verifier (S-2): ze moeten dus onafhankelijk op hetzelfde oordeel uitkomen.
 *
 * De puzzels liggen vast en hebben elk precies één oplossing; ze hangen niet van de generator
 * af. Dat er een bij zit die vier clues per denkstap vraagt, is nodig: een puzzel met meer
 * oplossingen lost geen enkele k op, en laat dus niet zien dat de verifier bij k = 3 stopt.
 * Dezelfde vergelijking op gegenereerde puzzels doet de property-test (`checkCandidate`).
 */

/** De clues die V-MINIMAL kan laten wegvallen: van een verdachte met minstens twee clues, en de globale (V4, V25). */
function omittable(puzzle: Puzzle): ClueRef[] {
  return [
    ...puzzle.persons.flatMap((person) =>
      person.role === "suspect" && person.clues.length >= 2
        ? person.clues.map((_, index): ClueRef => ({ scope: "person", person: person.name, index }))
        : [],
    ),
    ...puzzle.globalClues.map((_, index): ClueRef => ({ scope: "global", index })),
  ];
}

function golden(name: string): Puzzle {
  const fixture = loadGoldenFixtures().find((candidate) => candidate.name === name);
  assert.ok(fixture !== undefined, `geen golden fixture ${name}`);
  return structuredClone(fixture.puzzle);
}

/** villa-6x6 met een ware clue erbij die niet nodig is: "Niemand was in de Hal." */
function villaWithExtraClue(): Puzzle {
  const puzzle = golden("villa-6x6");
  puzzle.globalClues.push({ type: "G-EMPTY-ROOM", room: "hal" });
  return puzzle;
}

/**
 * fourCluesPuzzle met een ware clue erbij: "Er was iemand in de Garage." Daarmee zijn drie clues
 * per denkstap genoeg. De clue is nodig, want zonder hem zijn het er weer vier: V-MINIMAL kijkt
 * met k = 3 (§5), niet met meer.
 */
function fourCluesPuzzleMadeEasier(): Puzzle {
  const puzzle = fourCluesPuzzle();
  puzzle.globalClues.push({ type: "G-EMPTY-ROOM", room: "garage", negated: true });
  return puzzle;
}

/** Per puzzel het kleinste aantal clues per denkstap (`k`) waarmee de solver hem oplost, en hoeveel clues overbodig zijn. */
const CASES: ReadonlyArray<{ name: string; puzzle: Puzzle; smallestK: number; redundant: number }> = [
  { name: "golden feest-6x6", puzzle: golden("feest-6x6"), smallestK: 2, redundant: 0 },
  { name: "twoCluesPuzzle", puzzle: twoCluesPuzzle(), smallestK: 2, redundant: 0 },
  { name: "golden villa-6x6", puzzle: golden("villa-6x6"), smallestK: 3, redundant: 0 },
  { name: "golden villa-6x6 met een overbodige clue", puzzle: villaWithExtraClue(), smallestK: 3, redundant: 1 },
  { name: "threeCluesPuzzle", puzzle: threeCluesPuzzle(), smallestK: 3, redundant: 0 },
  { name: "fourCluesPuzzle met een clue erbij", puzzle: fourCluesPuzzleMadeEasier(), smallestK: 3, redundant: 0 },
  { name: "fourCluesPuzzle", puzzle: fourCluesPuzzle(), smallestK: 4, redundant: 0 },
];

for (const { name, puzzle: base, smallestK, redundant } of CASES) {
  test(`D-6: ${name} (${smallestK} clues per denkstap) als gemiddeld: V-LOGIC, V-DIFFICULTY en V-MINIMAL volgen de solver met k = 2 en k = 3 (S-3, S-4, D-5)`, () => {
    const puzzle: Puzzle = { ...base, difficulty: "gemiddeld" };
    assert.equal(solve(puzzle, smallestK).solved, true);
    assert.equal(solve(puzzle, smallestK - 1).solved, false);
    const medium = solve(puzzle, 3).solved;
    const onLevel = medium && !solve(puzzle, 2).solved;

    const result = verifyPuzzle(puzzle);
    assert.deepEqual(result.errors, []);
    assert.equal(result.solutionCount, 1);
    assert.equal(result.passed.includes("V-LOGIC"), medium, "V-LOGIC");
    assert.equal(result.failed.includes("V-LOGIC"), !medium, "V-LOGIC");
    assert.equal(result.passed.includes("V-DIFFICULTY"), onLevel, "V-DIFFICULTY");
    assert.equal(result.failed.includes("V-DIFFICULTY"), !onLevel, "V-DIFFICULTY");

    // Een clue is overbodig als de solver de puzzel zonder die clue met k = 3 nog oplost (§5).
    // V-MINIMAL wordt alleen beoordeeld als V-DIFFICULTY gehaald is (besluit V36).
    const expected = onLevel ? omittable(puzzle).filter((ref) => solve(withoutClue(puzzle, ref), 3).solved) : [];
    assert.equal(expected.length, redundant);
    assert.deepEqual(result.redundantClues, expected);
    assert.equal(result.notChecked.includes("V-MINIMAL"), !onLevel);
    assert.equal(result.passed.includes("V-MINIMAL"), onLevel && redundant === 0);
    assert.equal(result.failed.includes("V-MINIMAL"), redundant > 0);
    // Elke eis staat in precies één lijst.
    assert.equal(result.passed.length + result.failed.length + result.notChecked.length, REQUIREMENTS.length);
  });
}
