import { test } from "node:test";
import assert from "node:assert/strict";
import { serializePuzzle, type Difficulty, type Puzzle } from "../model/puzzle.js";
import { serializeSolution } from "../model/solution.js";
import { solve } from "../solver/solve.js";
import { REQUIREMENTS, verifyPuzzle } from "../verifier/verify.js";
import { generateBoard } from "./generate-board.js";
import { generateCandidate, type CandidateResult } from "./generate-candidate.js";
import { GeneratorError } from "./params.js";

/*
 * Story #144: generateCandidate(seed, "gemiddeld") maakt een gemiddelde kandidaat (D-6, besluit
 * V86): op te lossen met denkstappen van hoogstens drie clues en niet met hoogstens twee. De
 * solver en de verifier dienen als orakel; de generator kent de verifier niet (S-2).
 *
 * Hier staan N = 4 en N = 5, waar een kandidaat goedkoop is. N = 6 staat in
 * src/publish/generate-gemiddeld.test.ts, samen met `generate`, zodat elke dure kandidaat één
 * keer gemaakt wordt.
 */

const seedsOf = (count: number): string[] => Array.from({ length: count }, (_, index) => `test:gemiddeld:${index + 1}`);

type Candidate = { seed: string } & Extract<CandidateResult, { ok: true }>;

const SIZES = [4, 5] as const;
const RESULTS = new Map(SIZES.map((size) => [size, seedsOf(30).map((seed) => ({ seed, result: generateCandidate(seed, "gemiddeld", { size }) }))]));
const candidatesOf = (size: (typeof SIZES)[number]): Candidate[] =>
  (RESULTS.get(size) ?? []).flatMap(({ seed, result }) => (result.ok ? [{ seed, ...result }] : []));

/** De puzzel zonder één clue, voor elke clue van een verdachte en elke globale clue. */
function withoutEachClue(puzzle: Puzzle): Array<{ label: string; puzzle: Puzzle }> {
  return [
    ...puzzle.persons.flatMap((person, owner) =>
      person.role === "victim"
        ? []
        : person.clues.map((_, index) => {
            const copy = structuredClone(puzzle);
            copy.persons[owner]?.clues.splice(index, 1);
            return { label: `clue ${index} van ${person.name}`, puzzle: copy };
          }),
    ),
    ...puzzle.globalClues.map((_, index) => {
      const copy = structuredClone(puzzle);
      copy.globalClues.splice(index, 1);
      return { label: `globale clue ${index}`, puzzle: copy };
    }),
  ];
}

for (const size of SIZES) {
  test(`D-6: elke gemiddelde kandidaat van N = ${size} heeft difficulty gemiddeld, is op te lossen met k = 3 en niet met k = 2, en haalt alle twaalf eisen van de verifier (S-3)`, () => {
    for (const { seed, puzzle, solution } of candidatesOf(size)) {
      assert.equal(puzzle.difficulty, "gemiddeld", seed);
      assert.equal(puzzle.size, size, seed);
      const deduction = solve(puzzle, 3);
      assert.equal(deduction.solved, true, seed);
      assert.deepEqual(deduction.solution, solution, seed);
      assert.equal(solve(puzzle, 2).solved, false, seed);
      const verdict = verifyPuzzle(puzzle);
      assert.deepEqual(verdict.passed, [...REQUIREMENTS], seed);
      assert.deepEqual(verdict.solution, solution, seed);
    }
  });

  test(`G-7: zonder een willekeurige clue, ook de enige van een verdachte, lost k = 3 een gemiddelde kandidaat van N = ${size} niet meer op (V-MINIMAL)`, () => {
    let onlyClues = 0;
    for (const { seed, puzzle } of candidatesOf(size)) {
      onlyClues += puzzle.persons.filter((person) => person.role === "suspect" && person.clues.length === 1).length;
      for (const { label, puzzle: without } of withoutEachClue(puzzle)) {
        assert.equal(solve(without, 3).solved, false, `${seed}: ${label} is overbodig`);
      }
    }
    assert.ok(onlyClues > 0, "geen verdachte met precies één clue: G-7 is niet getoetst");
  });

  test(`G-9: elke gemiddelde kandidaat van N = ${size} heeft hoogstens 2 clues van het type C-ROW of C-COL en minstens ${size - 1} verschillende clue-typen`, () => {
    for (const { seed, puzzle } of candidatesOf(size)) {
      const types = [...puzzle.persons.flatMap((person) => person.clues), ...puzzle.globalClues]
        .map(({ type }) => type)
        .filter((type) => type !== "R-KILL-1");
      assert.ok(types.filter((type) => type === "C-ROW" || type === "C-COL").length <= 2, `${seed}: ${types.join(", ")}`);
      assert.ok(new Set(types).size >= size - 1, `${seed}: ${types.join(", ")}`);
    }
  });

  test(`ALG: minstens zeven op de tien seeds geven bij N = ${size} een gemiddelde kandidaat, en een seed zonder kandidaat geeft een reden met een regel-ID (V54)`, () => {
    const results = RESULTS.get(size) ?? [];
    assert.equal(results.length, 30);
    assert.ok(candidatesOf(size).length >= 21, `${candidatesOf(size).length} van de 30 seeds geven een kandidaat`);
    for (const { seed, result } of results) {
      assert.ok(result.ok || /^(D-5|G-7|G-9): /.test(result.reason), `${seed}: ${result.ok ? "" : result.reason}`);
    }
  });
}

test("D-5: heeft een seed alleen keuzes van clues die k = 2 al oplost, dan is er geen kandidaat, twee keer met dezelfde reden die met D-5 begint, zonder exceptie (D-6, V54)", () => {
  // De reden telt de keuzes die k = 2 al oplost: hier alle twintig.
  const found = (RESULTS.get(4) ?? []).find(({ result }) => !result.ok && /^D-5: bij 20 keuzes .*: 20 zijn al op te lossen/.test(result.reason));
  assert.ok(found !== undefined, "geen van de 30 seeds bij N = 4 heeft alleen keuzes die k = 2 oplost");
  assert.deepEqual(generateCandidate(found.seed, "gemiddeld", { size: 4 }), found.result);
  // Dezelfde seed geeft wel een makkelijke kandidaat: het bord is niet het probleem.
  assert.equal(generateCandidate(found.seed, "makkelijk", { size: 4 }).ok, true);
});

test("D-6: lossen de toegestane clue-typen het bord ook met drie clues per denkstap niet op, dan noemt de reden D-6", () => {
  // "Was (niet) alleen" zegt alleen iets over het aantal personen in een kamer: dat legt geen cel vast.
  const result = generateCandidate("test:gemiddeld:1", "gemiddeld", { size: 4, clueTypes: ["C-ALONE"] });
  assert.ok(!result.ok);
  assert.match(result.reason, /^D-6: .*hoogstens drie clues/);
});

test("G-1: dezelfde seed en graad geven een bytegelijke gemiddelde kandidaat; het bord en de oplossing komen alleen uit de seed (G-2)", () => {
  const [first] = candidatesOf(5);
  assert.ok(first !== undefined);
  const again = generateCandidate(first.seed, "gemiddeld", { size: 5 });
  assert.ok(again.ok);
  assert.equal(serializePuzzle(again.puzzle), serializePuzzle(first.puzzle));
  assert.equal(serializeSolution(again.solution), serializeSolution(first.solution));

  const board = generateBoard(first.seed, { size: 5 });
  assert.deepEqual(first.solution, board.solution);
  assert.deepEqual(first.puzzle.roomGrid, board.puzzle.roomGrid);
});

test("D-1: moeilijk en elke andere schrijfwijze van gemiddeld geven een GeneratorError met regel-ID D-1", () => {
  for (const difficulty of ["moeilijk", "Gemiddeld", "gemiddeld ", ["gemiddeld"], "toString"]) {
    assert.throws(
      () => generateCandidate("test:gemiddeld:1", difficulty as Difficulty, { size: 4 }),
      (error) => error instanceof GeneratorError && error.rule === "D-1",
      String(difficulty),
    );
  }
});
