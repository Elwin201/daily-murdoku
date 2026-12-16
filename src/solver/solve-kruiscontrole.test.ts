import { test } from "node:test";
import assert from "node:assert/strict";
import { CLUE_PARAMETERS, type Clue } from "../model/clue.js";
import { puzzleFormatErrors, type Puzzle } from "../model/puzzle.js";
import { validatePuzzle } from "../model/validate-puzzle.js";
import { deduce } from "../verifier/deduce.js";
import { busyPuzzle } from "../verifier/deduce-puzzles-fixture.js";
import { loadGoldenFixtures } from "../verifier/golden-fixtures.js";
import { verifyPuzzle, type VerifyResult } from "../verifier/verify.js";
import { randomPuzzle } from "./random-puzzles-fixture.js";
import { solve, type SolveResult } from "./solve.js";
import { afterStep, clueRefs, randomCases, startCells, type Case } from "./solve-cases-fixture.js";
import { loadUitkomsten, ORACLE_KS } from "./uitkomsten-fixture.js";

/*
 * Spec §7, Kruiscontrole: de deductie-solver tegen de denkstappen van de verifier (S-4) en
 * tegen de brute-force verifier (S-3), op de golden fixtures, de ontwerpen uit
 * uitkomsten.json, busyPuzzle, perf en willekeurige kleine puzzels. Daarnaast is de stappenlog
 * (L-8) van al die puzzels na te spelen. Of elke stap ook een echte denkstap is, en de
 * goedkoopste, staat in solve-stappenlog.test.ts.
 *
 * Van de verifier gebruikt dit bestand alleen de aanroepen `deduce` en `verifyPuzzle`.
 */

const UITKOMSTEN = loadUitkomsten();
const GOLDEN = loadGoldenFixtures();

const RANDOM = randomCases();

const HANDMADE: Case[] = [
  ...GOLDEN.map(({ name, puzzle }) => ({ name: `golden ${name}`, puzzle })),
  ...UITKOMSTEN.designs.map(({ name, puzzle }) => ({ name: `ontwerp ${name}`, puzzle })),
  { name: "busyPuzzle", puzzle: busyPuzzle() },
  { name: "perf", puzzle: UITKOMSTEN.perf.puzzle },
];

const CASES: Case[] = [...HANDMADE, ...RANDOM];

/** De uitkomst van `solve` per puzzel en per k, één keer berekend voor alle tests in dit bestand. */
const RESULTS = new Map<string, SolveResult>();
function solved({ name, puzzle }: Case, k: number): SolveResult {
  const key = `${name}|${k}`;
  let result = RESULTS.get(key);
  if (result === undefined) {
    result = solve(puzzle, k);
    RESULTS.set(key, result);
  }
  return result;
}

/**
 * Het oordeel van de verifier over een puzzel, één keer berekend. De verifier doorzoekt een
 * `gemiddeld`-puzzel wel (S-1), maar zet er geen denkstappen op (S-4). Zo betalen de tests
 * alleen de telling van de oplossingen; `solve` kijkt niet naar `difficulty`.
 */
const VERDICTS = new Map<string, VerifyResult>();
function verdictOf({ name, puzzle }: Case): VerifyResult {
  let verdict = VERDICTS.get(name);
  if (verdict === undefined) {
    verdict = verifyPuzzle({ ...puzzle, difficulty: "gemiddeld" });
    VERDICTS.set(name, verdict);
  }
  return verdict;
}

function allClues(puzzle: Puzzle): Clue[] {
  return [...puzzle.persons.flatMap((person): Clue[] => person.clues), ...puzzle.globalClues];
}

test("ALG: de willekeurige puzzels zijn structureel geldig, deterministisch en gevarieerd: 740 puzzels van 2×2 tot en met 4×4 waarin elk clue-type uit de catalogus voorkomt, ook ontkend", () => {
  assert.ok(RANDOM.length >= 200);
  assert.deepEqual([...new Set(RANDOM.map(({ puzzle }) => puzzle.size))].sort(), [2, 3, 4]);
  const seen = new Set<string>();
  for (const { name, puzzle } of RANDOM) {
    assert.deepEqual(puzzleFormatErrors(JSON.parse(JSON.stringify(puzzle))), [], name);
    assert.deepEqual(validatePuzzle(puzzle), [], name);
    for (const clue of allClues(puzzle)) {
      seen.add(clue.type);
      if ("negated" in clue && clue.negated === true) {
        seen.add(`${clue.type} ontkend`);
      }
    }
  }
  assert.deepEqual(randomPuzzle(7, 4), randomPuzzle(7, 4));
  assert.notDeepEqual(randomPuzzle(7, 4), randomPuzzle(8, 4));
  for (const type of Object.keys(CLUE_PARAMETERS)) {
    assert.ok(seen.has(type), `geen willekeurige puzzel met ${type}`);
    if (type !== "G-NO-EMPTY" && type !== "R-KILL-1") {
      assert.ok(seen.has(`${type} ontkend`), `geen willekeurige puzzel met ${type} ontkend`);
    }
  }
});

test("L-6: de solver en de denkstappen van de verifier (S-4) komen met dezelfde k op hetzelfde uit: solved, de mogelijke cellen en de oplossing, voor k = 0 tot en met 3 (S-2)", { timeout: 300_000 }, () => {
  let solvedCount = 0;
  let unsolvedCount = 0;
  // Hoeveel puzzels bij k meer wegstrepen dan bij k − 1: daar doet een stap met k clues iets.
  const further = [0, 0, 0, 0];
  for (const testCase of CASES) {
    for (const k of ORACLE_KS) {
      const result = solved(testCase, k);
      const expected = deduce(testCase.puzzle, k);
      assert.equal(result.solved, expected.solved, `${testCase.name}, k = ${k}`);
      assert.deepEqual(result.candidates, expected.candidates, `${testCase.name}, k = ${k}`);
      assert.deepEqual(result.solution, expected.solution, `${testCase.name}, k = ${k}`);
      if (k > 0 && JSON.stringify(result.candidates) !== JSON.stringify(solved(testCase, k - 1).candidates)) {
        further[k]!++;
      }
    }
    if (solved(testCase, 3).solved) {
      solvedCount++;
    } else {
      unsolvedCount++;
    }
  }
  assert.ok(RANDOM.length >= 200);
  assert.ok(solvedCount >= 10, `${solvedCount} puzzels opgelost`);
  assert.ok(unsolvedCount >= 10, `${unsolvedCount} puzzels niet opgelost`);
  assert.ok(further[1]! >= 100 && further[2]! >= 50 && further[3]! >= 25, `meer weggestreept dan bij k − 1: ${further}`);
});

test("G-7: de denkstappen zijn toe te passen op een puzzel waarin een verdachte geen clue heeft: solve gooit geen fout en komt met k = 0 tot en met 2 op hetzelfde uit als de denkstappen van de verifier (L-6)", { timeout: 300_000 }, () => {
  let solvedCount = 0;
  let unsolvedCount = 0;
  for (const { name, puzzle } of [...GOLDEN, ...UITKOMSTEN.designs]) {
    puzzle.persons.forEach((suspect, index) => {
      if (suspect.role !== "suspect") {
        return;
      }
      // Deze puzzel schendt R-CLUE-0 en is dus niet geldig; de denkstappen vragen geen clue per persoon.
      const without: Puzzle = {
        ...puzzle,
        persons: puzzle.persons.map((person, other) => (other === index ? { ...person, clues: [] } : person)),
      };
      assert.ok(validatePuzzle(without).some((error) => error.rule === "R-CLUE-0"), name);
      for (const k of [0, 1, 2]) {
        const label = `${name} zonder de clues van ${suspect.name}, k = ${k}`;
        const result = solve(without, k);
        const expected = deduce(without, k);
        assert.equal(result.solved, expected.solved, label);
        assert.deepEqual(result.candidates, expected.candidates, label);
        assert.deepEqual(result.solution, expected.solution, label);
        // Geen stap noemt een clue van de verdachte zonder clues.
        for (const step of result.steps) {
          if (step.kind === "clues") {
            assert.ok(step.clues.every((ref) => ref.scope !== "person" || ref.person !== suspect.name), label);
          }
        }
        if (k === 2) {
          solvedCount += result.solved ? 1 : 0;
          unsolvedCount += result.solved ? 0 : 1;
        }
      }
    });
  }
  // Zonder de clues van een verdachte blijft een puzzel soms oplosbaar en soms niet.
  assert.ok(solvedCount >= 1, `${solvedCount} puzzels opgelost`);
  assert.ok(unsolvedCount >= 10, `${unsolvedCount} puzzels niet opgelost`);
});

test("S-3: een opgeloste puzzel heeft de oplossing van de verifier: solutionCount is 1, de plaatsing is gelijk, elke persoon houdt precies die ene cel, en bij een golden fixture is het de vastgelegde oplossing (L-7, L-11, V-UNIQUE)", { timeout: 300_000 }, () => {
  let checked = 0;
  for (const testCase of CASES) {
    for (const k of ORACLE_KS) {
      const result = solved(testCase, k);
      if (!result.solved) {
        continue;
      }
      checked++;
      const verdict = verdictOf(testCase);
      assert.deepEqual(verdict.errors, [], testCase.name);
      assert.equal(verdict.solutionCount, 1, `${testCase.name}, k = ${k}`);
      assert.deepEqual(result.solution, verdict.solution, `${testCase.name}, k = ${k}`);
      assert.deepEqual(
        result.candidates,
        testCase.puzzle.persons.map((person) => [verdict.solution!.placements[person.name]]),
        `${testCase.name}, k = ${k}`,
      );
    }
  }
  assert.ok(checked >= 40, `${checked} opgeloste runs`);
  for (const fixture of GOLDEN) {
    assert.deepEqual(solve(fixture.puzzle, 3).solution, fixture.solution, fixture.name);
  }
});

test("L-11: een willekeurige puzzel zonder precies één oplossing is bij geen enkele k opgelost, en bij precies één oplossing blijft die plaatsing altijd mogelijk (L-9)", { timeout: 300_000 }, () => {
  const counts = [0, 0, 0];
  for (const testCase of RANDOM) {
    const verdict = verdictOf(testCase);
    counts[verdict.solutionCount]!++;
    for (const k of ORACLE_KS) {
      const result = solved(testCase, k);
      if (verdict.solutionCount !== 1) {
        assert.equal(result.solved, false, `${testCase.name}, k = ${k}`);
        assert.equal("solution" in result, false);
        continue;
      }
      testCase.puzzle.persons.forEach((person, index) => {
        const cell = verdict.solution!.placements[person.name]!;
        assert.ok(result.candidates[index]!.some((candidate) => String(candidate) === String(cell)), `${testCase.name}, k = ${k}: ${person.name}`);
      });
    }
  }
  assert.ok(counts.every((count) => count >= 10), `aantal puzzels met 0, 1 en 2 of meer oplossingen: ${counts}`);
});

test("L-8: de log is na te spelen: vanaf de cellen zonder blokkerend object streept elke stap alleen cellen weg die er nog stonden, en de eindstand is candidates", { timeout: 300_000 }, () => {
  let steps = 0;
  for (const testCase of CASES) {
    const { puzzle } = testCase;
    const names = puzzle.persons.map((person) => person.name);
    const refs = clueRefs(puzzle).map((ref) => JSON.stringify(ref));
    for (const k of ORACLE_KS) {
      const label = `${testCase.name}, k = ${k}`;
      const result = solved(testCase, k);
      let state = puzzle.persons.map(() => startCells(puzzle));
      for (const step of result.steps) {
        steps++;
        // Minstens één Strike, de personen in de volgorde van de puzzel en elk hoogstens één keer.
        assert.ok(step.struck.length > 0, label);
        const order = step.struck.map((strike) => names.indexOf(strike.person));
        assert.ok(order.every((index, i) => index >= 0 && (i === 0 || index > order[i - 1]!)), `${label}: ${JSON.stringify(order)}`);
        for (const strike of step.struck) {
          // De cellen op rij en dan kolom, zonder dubbele, en elk nog mogelijk voor die persoon.
          assert.ok(strike.cells.length > 0, label);
          const numbers = strike.cells.map(([r, c]) => r * puzzle.size + c);
          assert.ok(numbers.every((number, i) => i === 0 || number > numbers[i - 1]!), `${label}: ${JSON.stringify(strike)}`);
          const before = new Set(state[names.indexOf(strike.person)]!.map(String));
          assert.ok(strike.cells.every((cell) => before.has(String(cell))), `${label}: ${JSON.stringify(strike)}`);
        }
        if (step.kind === "clues") {
          // 1 tot en met k verschillende clues die bestaan, in de volgorde van de puzzel.
          assert.ok(step.clues.length >= 1 && step.clues.length <= k, label);
          const positions = step.clues.map((ref) => refs.indexOf(JSON.stringify(ref)));
          assert.ok(positions.every((position, i) => position >= 0 && (i === 0 || position > positions[i - 1]!)), `${label}: ${JSON.stringify(step.clues)}`);
        } else {
          assert.ok(Number.isInteger(step.index) && step.index >= 0 && step.index < puzzle.size, label);
        }
        state = afterStep(puzzle, state, step);
      }
      assert.deepEqual(state, result.candidates, label);
      if (k === 0) {
        assert.ok(result.steps.every((step) => step.kind !== "clues"), label);
      }
    }
  }
  assert.ok(steps > 1000, `${steps} stappen nagespeeld`);
});
