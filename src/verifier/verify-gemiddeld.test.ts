import { test } from "node:test";
import assert from "node:assert/strict";
import type { ClueRef } from "../clues/failing-clues.js";
import type { Puzzle } from "../model/puzzle.js";
import { validatePuzzle } from "../model/validate-puzzle.js";
import { FOUR_CLUES_SOLUTION, fourCluesPuzzle, threeCluesPuzzle, twoCluesPuzzle } from "./deduce-puzzles-fixture.js";
import { deduce } from "./deduce.js";
import { loadGoldenFixtures, withoutClue } from "./golden-fixtures.js";
import { REQUIREMENTS, verifyPuzzle, type Requirement } from "./verify.js";

/*
 * Het oordeel van `verifyPuzzle` over een `gemiddeld`-puzzel (S-4, D-5, D-6, besluit V86):
 * V-LOGIC met k = 3, V-DIFFICULTY met k = 3 en daarnaast niet met k = 2, en V-MINIMAL met
 * k = 3. De golden fixture villa-6x6 is er een die alles haalt; golden.test.ts loopt daar ook
 * over. Het oordeel bij `makkelijk` en `moeilijk` staat in verify-denkstappen.test.ts.
 */

const GOLDEN = loadGoldenFixtures();

/** Een eigen kopie van de puzzel van een golden fixture, als `gemiddeld`. */
function golden(name: string): Puzzle {
  const fixture = GOLDEN.find((candidate) => candidate.name === name);
  assert.ok(fixture !== undefined, `geen golden fixture ${name}`);
  return medium(fixture.puzzle);
}

function medium(puzzle: Puzzle): Puzzle {
  return { ...structuredClone(puzzle), difficulty: "gemiddeld" };
}

/** De eisen zonder `drop`, in de volgorde van de spec. */
const allBut = (...drop: Requirement[]): Requirement[] => REQUIREMENTS.filter((id) => !drop.includes(id));

// --- Op niveau: k = 3 lost hem op en k = 2 niet ---

for (const [name, puzzle] of [
  ["golden villa-6x6", golden("villa-6x6")],
  ["golden atelier-6x6, als makkelijk te moeilijk", golden("atelier-6x6")],
  ["threeCluesPuzzle", medium(threeCluesPuzzle())],
] as const) {
  test(`D-6: ${name} vraagt precies drie clues per denkstap en haalt als gemiddeld alle twaalf eisen (V-LOGIC, V-DIFFICULTY, V-MINIMAL, S-4)`, () => {
    assert.equal(deduce(puzzle, 2).solved, false);
    assert.equal(deduce(puzzle, 3).solved, true);
    const result = verifyPuzzle(puzzle);
    assert.deepEqual(result.errors, []);
    assert.deepEqual(result.passed, [...REQUIREMENTS]);
    assert.deepEqual(result.failed, []);
    assert.deepEqual(result.notChecked, []);
    assert.deepEqual(result.redundantClues, []);
  });
}

// --- Te makkelijk: k = 2 lost hem al op ---

for (const [name, puzzle] of [
  ["golden landhuis-6x6 (één clue per denkstap)", golden("landhuis-6x6")],
  ["golden feest-6x6 (precies twee clues per denkstap)", golden("feest-6x6")],
  ["twoCluesPuzzle", medium(twoCluesPuzzle())],
] as const) {
  test(`D-5: ${name} is als gemiddeld te makkelijk: V-LOGIC staat bij passed, V-DIFFICULTY bij failed en V-MINIMAL bij notChecked (S-4, besluit V36)`, () => {
    const result = verifyPuzzle(puzzle);
    assert.deepEqual(result.errors, []);
    assert.deepEqual(result.passed, allBut("V-DIFFICULTY", "V-MINIMAL"));
    assert.deepEqual(result.failed, ["V-DIFFICULTY"]);
    assert.deepEqual(result.notChecked, ["V-MINIMAL"]);
    assert.deepEqual(result.redundantClues, []);
  });
}

// --- Te moeilijk: k = 3 lost hem niet op ---

test("D-6: een puzzel met één oplossing die vier clues per denkstap vraagt, haalt als gemiddeld V-LOGIC en V-DIFFICULTY niet; V-UNIQUE staat bij passed en V-MINIMAL bij notChecked (S-4, besluit V36)", () => {
  const puzzle = medium(fourCluesPuzzle());
  assert.equal(deduce(puzzle, 3).solved, false);
  assert.equal(deduce(puzzle, 4).solved, true);
  const result = verifyPuzzle(puzzle);
  assert.deepEqual(result.errors, []);
  assert.equal(result.solutionCount, 1);
  assert.deepEqual(result.solution, FOUR_CLUES_SOLUTION);
  assert.equal(result.killer, "Bas");
  assert.deepEqual(result.passed, allBut("V-LOGIC", "V-DIFFICULTY", "V-MINIMAL"));
  assert.deepEqual(result.failed, ["V-LOGIC", "V-DIFFICULTY"]);
  assert.deepEqual(result.notChecked, ["V-MINIMAL"]);
  assert.deepEqual(result.redundantClues, []);
});

test("V-LOGIC: zonder precies één oplossing haalt een gemiddeld-puzzel V-LOGIC en V-DIFFICULTY niet: villa-6x6 zonder clue 1 van Noor (L-11, S-4)", () => {
  const result = verifyPuzzle(withoutClue(golden("villa-6x6"), { scope: "person", person: "Noor", index: 1 }));
  assert.equal(result.solutionCount, 2);
  assert.deepEqual(result.failed, ["V-UNIQUE", "V-KILLER", "V-LOGIC", "V-DIFFICULTY"]);
  assert.ok(result.notChecked.includes("V-MINIMAL"));
});

// --- V-MINIMAL met k = 3 ---

/** villa-6x6 met één ware, informatieve clue extra, en waar die clue staat. */
const EXTRA: Array<{ name: string; puzzle: Puzzle; added: ClueRef }> = [];
{
  const puzzle = golden("villa-6x6");
  puzzle.persons.find((person) => person.name === "Sem")!.clues.push({ type: "C-DIR", direction: "onder", person: "Lars" });
  EXTRA.push({ name: "Sem 'stond onder Lars'", puzzle, added: { scope: "person", person: "Sem", index: 1 } });
}
{
  const puzzle = golden("villa-6x6");
  puzzle.globalClues.push({ type: "G-EMPTY-ROOM", room: "hal" });
  EXTRA.push({ name: "globaal 'niemand was in de Hal'", puzzle, added: { scope: "global", index: 1 } });
}

for (const { name, puzzle, added } of EXTRA) {
  test(`V-MINIMAL: villa-6x6 met een extra clue, ${name}: V-MINIMAL staat bij failed en redundantClues noemt precies die clue (k = 3, D-6, S-4)`, () => {
    assert.deepEqual(validatePuzzle(puzzle), []);
    // De extra clue maakt de puzzel niet makkelijk: k = 2 lost hem nog steeds niet op.
    assert.equal(deduce(puzzle, 2).solved, false);
    const result = verifyPuzzle(puzzle);
    // V-CLUE-TRUE en V-CLUE-INFORMATIVE staan bij passed: de clue is waar en informatief.
    assert.deepEqual(result.passed, allBut("V-MINIMAL"));
    assert.deepEqual(result.failed, ["V-MINIMAL"]);
    assert.deepEqual(result.notChecked, []);
    assert.deepEqual(result.redundantClues, [added]);
  });
}
