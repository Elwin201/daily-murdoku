import { test } from "node:test";
import assert from "node:assert/strict";
import { generateCandidate, type CandidateResult } from "../generator/generate-candidate.js";
import { serializePuzzle, type Difficulty } from "../model/puzzle.js";
import { serializeSolution } from "../model/solution.js";
import { checkCandidate, clueMixProblem } from "../property/property.js";
import { solve } from "../solver/solve.js";
import { publicationErrors } from "../verifier/publication.js";
import { REQUIREMENTS, verifyPuzzle } from "../verifier/verify.js";
import { generate } from "./generate.js";

/*
 * Story #144: `generate(seed, "gemiddeld")` en de gemiddelde kandidaten van N = 6 (D-6, besluit
 * V86). Een kandidaat kost hier een paar seconden. Daarom maakt dit bestand elke kandidaat één
 * keer: `generate` krijgt de echte kandidaatgenerator met een geheugen ervoor. De laatste test
 * en de snapshottest (generate.test.ts) roepen `generate` zonder dat geheugen aan.
 */

const seedsOf = (count: number): string[] => Array.from({ length: count }, (_, index) => `test:gemiddeld:${index + 1}`);

const MADE = new Map<string, CandidateResult>();
function candidate(seed: string, difficulty: Difficulty): CandidateResult {
  assert.equal(difficulty, "gemiddeld");
  const made = MADE.get(seed) ?? generateCandidate(seed, difficulty);
  MADE.set(seed, made);
  return made;
}

test("G-3: generate geeft voor test:gemiddeld:1 tot en met 20 een gemiddelde puzzel van N = 6 die alle twaalf eisen haalt, die solve met k = 3 oplost met dezelfde oplossing en met k = 2 niet (D-5, D-6, S-3)", { timeout: 600_000 }, () => {
  for (const seed of seedsOf(20)) {
    const { puzzle, solution, rejected } = generate(seed, "gemiddeld", { candidate });
    assert.equal(puzzle.difficulty, "gemiddeld", seed);
    assert.equal(puzzle.size, 6, seed);
    const verdict = verifyPuzzle(puzzle);
    assert.deepEqual(verdict.passed, [...REQUIREMENTS], seed);
    assert.deepEqual(publicationErrors(puzzle), [], seed);
    const deduction = solve(puzzle, 3);
    assert.equal(deduction.solved, true, seed);
    assert.deepEqual(deduction.solution, verdict.solution, seed);
    assert.deepEqual(solution, verdict.solution, seed);
    assert.equal(solve(puzzle, 2).solved, false, seed);
    // Alleen een poging zonder puzzel mag zijn afgekeurd: de generator maakt geen puzzel die de verifier weigert.
    assert.deepEqual(rejected.filter((attempt) => attempt.candidate), [], seed);
  }
});

test("D-6: elke gemiddelde kandidaat van N = 6 uit 30 seeds haalt alle eisen, heeft met k = 3 geen overbodige clue (V-MINIMAL, G-7) en voldoet aan G-9; minstens zeven op de tien seeds geven er een", { timeout: 600_000 }, () => {
  let candidates = 0;
  for (const seed of seedsOf(30)) {
    const result = candidate(seed, "gemiddeld");
    if (!result.ok) {
      continue;
    }
    candidates += 1;
    checkCandidate(result.puzzle, result.solution);
    assert.equal(clueMixProblem(result.puzzle), undefined, seed);
  }
  assert.ok(candidates >= 21, `${candidates} van de 30 seeds geven een kandidaat`);
});

test("G-1: generate(test:gemiddeld:1, gemiddeld) geeft twee keer een bytegelijke puzzel en oplossing", { timeout: 300_000 }, () => {
  const first = generate("test:gemiddeld:1", "gemiddeld");
  const again = generate("test:gemiddeld:1", "gemiddeld");
  assert.equal(serializePuzzle(again.puzzle), serializePuzzle(first.puzzle));
  assert.equal(serializeSolution(again.solution), serializeSolution(first.solution));
  assert.equal(again.attempt, first.attempt);
});
