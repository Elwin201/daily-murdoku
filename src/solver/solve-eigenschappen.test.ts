import { test } from "node:test";
import assert from "node:assert/strict";
import type { Clue, Direction } from "../model/clue.js";
import { puzzleFormatErrors, type Cell, type Puzzle } from "../model/puzzle.js";
import { validatePuzzle } from "../model/validate-puzzle.js";
import { deduce } from "../verifier/deduce.js";
import { loadGoldenFixtures } from "../verifier/golden-fixtures.js";
import { verifyPuzzle, type VerifyResult } from "../verifier/verify.js";
import { randomPuzzle } from "./random-puzzles-fixture.js";
import { smallestK, solve, type SolveResult, type SolveStep } from "./solve.js";
import { randomCases, type Case } from "./solve-cases-fixture.js";
import { loadUitkomsten, ORACLE_KS } from "./uitkomsten-fixture.js";

/*
 * Eigenschappen van de deductie-solver (spec §6.2) op de willekeurige kleine puzzels met een
 * vaste seed en op de handgemaakte puzzels: wat voor elke puzzel moet gelden, zonder dat een
 * orakel de uitkomst vooraf kent. De letterlijke denkstap staat in solve-stappenlog.test.ts,
 * de kruiscontrole met de verifier in solve-kruiscontrole.test.ts.
 */

const UITKOMSTEN = loadUitkomsten();
const GOLDEN = loadGoldenFixtures();
const RANDOM = randomCases();
const SMALL: Case[] = [
  ...UITKOMSTEN.designs.map(({ name, puzzle }) => ({ name: `ontwerp ${name}`, puzzle })),
  ...GOLDEN.filter(({ puzzle }) => puzzle.size <= 4).map(({ name, puzzle }) => ({ name: `golden ${name}`, puzzle })),
  ...RANDOM,
];

function clueCount(puzzle: Puzzle): number {
  return puzzle.persons.reduce((sum, person) => sum + person.clues.length, 0) + puzzle.globalClues.length;
}

const RESULTS = new Map<string, SolveResult>();
/** `solve`, één keer per puzzel en k voor alle tests in dit bestand. */
function solved({ name, puzzle }: Case, k: number): SolveResult {
  const key = `${name}|${k}`;
  let result = RESULTS.get(key);
  if (result === undefined) {
    result = solve(puzzle, k);
    RESULTS.set(key, result);
  }
  return result;
}

const VERDICTS = new Map<string, VerifyResult>();
/** Het aantal oplossingen volgens de brute-force verifier: 0, 1 of 2 (voor 2 of meer). */
function solutionCount({ name, puzzle }: Case): number {
  let verdict = VERDICTS.get(name);
  if (verdict === undefined) {
    verdict = verifyPuzzle({ ...puzzle, difficulty: "gemiddeld" });
    VERDICTS.set(name, verdict);
  }
  assert.deepEqual(verdict.errors, [], name);
  return verdict.solutionCount;
}

function byName(puzzle: Puzzle, result: SolveResult): Record<string, Cell[]> {
  return Object.fromEntries(puzzle.persons.map((person, index) => [person.name, result.candidates[index]!]));
}

function largestClueStep(steps: SolveStep[]): number {
  return Math.max(0, ...steps.map((step) => (step.kind === "clues" ? step.clues.length : 0)));
}

const everyoneEmpty = (result: SolveResult): boolean => result.candidates.every((cells) => cells.length === 0);
const someoneEmpty = (result: SolveResult): boolean => result.candidates.some((cells) => cells.length === 0);

/** De puzzels waarvoor `solve` met alle clues in één stap betaalbaar is: hoogstens 9 clues. */
const FEW_CLUES = SMALL.filter(({ puzzle }) => clueCount(puzzle) <= 9);

test("L-10: heeft één persoon geen mogelijke cel meer, dan niemand; heeft de puzzel een oplossing, dan houdt iedereen minstens één cel (L-9); bij k = het aantal clues is iedereen leeg als er geen oplossing is", { timeout: 300_000 }, () => {
  const seen = { empty: 0, notEmpty: 0, solutionKept: 0, allCluesNoSolution: 0 };
  for (const testCase of SMALL) {
    const count = solutionCount(testCase);
    for (const k of ORACLE_KS) {
      const result = solved(testCase, k);
      const label = `${testCase.name}, k = ${k}`;
      if (someoneEmpty(result)) {
        assert.ok(everyoneEmpty(result), label);
        seen.empty++;
      } else {
        seen.notEmpty++;
      }
      if (count > 0) {
        assert.ok(!someoneEmpty(result), label);
        seen.solutionKept++;
      }
    }
  }
  for (const testCase of FEW_CLUES) {
    const result = solved(testCase, clueCount(testCase.puzzle));
    const label = `${testCase.name}, k = ${clueCount(testCase.puzzle)} (alle clues)`;
    if (solutionCount(testCase) === 0) {
      assert.ok(everyoneEmpty(result), label);
      seen.allCluesNoSolution++;
    } else {
      assert.ok(!someoneEmpty(result), label);
    }
  }
  assert.ok(Object.values(seen).every((count) => count >= 20), JSON.stringify(seen));
});

test("L-11: bij k = het aantal clues is een puzzel met twee of meer oplossingen niet opgelost, en een opgeloste puzzel heeft precies één oplossing (V-UNIQUE)", { timeout: 300_000 }, () => {
  const seen = [0, 0, 0];
  for (const testCase of FEW_CLUES) {
    const result = solved(testCase, clueCount(testCase.puzzle));
    const count = solutionCount(testCase);
    seen[count]!++;
    if (result.solved) {
      assert.equal(count, 1, testCase.name);
    } else if (count >= 2) {
      assert.equal("solution" in result, false, testCase.name);
    }
    if (count !== 1) {
      assert.equal(result.solved, false, testCase.name);
    }
  }
  assert.ok(seen.every((count) => count >= 20), `puzzels met 0, 1 en 2 of meer oplossingen: ${seen}`);
});

/** De kleinste k van 0 tot en met 3 waarmee solve de puzzel oplost, volgens losse aanroepen van solve. */
function firstSolvingK(testCase: Case): number | undefined {
  return ORACLE_KS.find((k) => solved(testCase, k).solved);
}

test("D-2: smallestK(puzzel, 3) geeft de kleinste k waarmee solve oplost, de run van solve bij die k (of bij 3), en het grootste aantal clues in zijn log is die k (L-8)", { timeout: 300_000 }, () => {
  const perK: Record<string, number> = {};
  for (const testCase of SMALL) {
    const { k, result } = smallestK(testCase.puzzle, 3);
    const label = testCase.name;
    assert.equal(k, firstSolvingK(testCase), label);
    assert.deepEqual(result, solved(testCase, k ?? 3), label);
    assert.equal(result.solved, k !== undefined, label);
    perK[String(k)] = (perK[String(k)] ?? 0) + 1;
    if (k !== undefined) {
      assert.equal(largestClueStep(result.steps), k, label);
      // Niet met een lagere graad (D-2): één clue minder per stap lost hem niet op.
      assert.equal(k === 0 ? false : solved(testCase, k - 1).solved, false, label);
    }
  }
  for (const [key, least] of [["1", 50], ["2", 10], ["3", 3], ["undefined", 50]] as const) {
    assert.ok((perK[key] ?? 0) >= least, `${key}: ${JSON.stringify(perK)}`);
  }
  // Een puzzel van N >= 2 is bij k = 0 nooit opgelost: een rij of kolom alleen strepen niets uit een gelijke stand.
  assert.equal(perK["0"], undefined);
});

test("D-2: smallestK(puzzel, 0) heeft geen k en geeft de run van solve(puzzel, 0), ook als maxK onder de kleinste k ligt", { timeout: 300_000 }, () => {
  for (const testCase of SMALL.filter((_, index) => index % 4 === 0)) {
    assert.deepEqual(smallestK(testCase.puzzle, 0), { k: undefined, result: solved(testCase, 0) }, testCase.name);
    const first = firstSolvingK(testCase);
    if (first !== undefined && first > 1) {
      assert.deepEqual(smallestK(testCase.puzzle, first - 1), { k: undefined, result: solved(testCase, first - 1) }, testCase.name);
    }
  }
});

test("L-8: een ruimere k verandert het grootste aantal clues in de log van een opgeloste puzzel niet: dat blijft de kleinste k (D-2)", { timeout: 300_000 }, () => {
  let checked = 0;
  for (const testCase of FEW_CLUES) {
    const first = firstSolvingK(testCase);
    if (first === undefined) {
      continue;
    }
    for (const k of new Set([first, first + 1, clueCount(testCase.puzzle)])) {
      const result = solve(testCase.puzzle, k);
      assert.equal(result.solved, true, `${testCase.name}, k = ${k}`);
      assert.equal(largestClueStep(result.steps), first, `${testCase.name}, k = ${k}`);
      checked++;
    }
  }
  assert.ok(checked >= 60, `${checked} runs`);
});

test("L-6: een grotere k streept alleen meer weg: de mogelijke cellen bij k + 1 zijn een deel van die bij k, en wie bij k oplost, lost ook bij k + 1 op", { timeout: 300_000 }, () => {
  let smaller = 0;
  for (const testCase of SMALL) {
    for (const k of [0, 1, 2] as const) {
      const low = solved(testCase, k);
      const high = solved(testCase, k + 1);
      high.candidates.forEach((cells, person) => {
        const before = new Set(low.candidates[person]!.map(String));
        assert.ok(cells.every((cell) => before.has(String(cell))), `${testCase.name}, k = ${k + 1}, persoon ${person}`);
        smaller += cells.length < before.size ? 1 : 0;
      });
      assert.ok(!low.solved || high.solved, `${testCase.name}, k = ${k}`);
    }
  }
  assert.ok(smaller >= 100, `${smaller} keer meer weggestreept`);
});

test("ALG: de log van k is het begin van de log van k + 1 (rij- en kolomstappen vóór clues, bij gelijke kosten een vaste volgorde)", { timeout: 300_000 }, () => {
  let longer = 0;
  for (const testCase of SMALL) {
    for (const k of [0, 1, 2] as const) {
      const low = solved(testCase, k).steps;
      const high = solved(testCase, k + 1).steps;
      assert.deepEqual(high.slice(0, low.length), low, `${testCase.name}, k = ${k}`);
      longer += high.length > low.length ? 1 : 0;
    }
  }
  assert.ok(longer >= 100, `${longer} keer een langere log`);
});

/** Rolt personen, hun clues en de globale clues één plaats op: een andere volgorde dan `reordered`. */
function rotated(puzzle: Puzzle): Puzzle {
  const copy = structuredClone(puzzle);
  copy.persons.push(copy.persons.shift()!);
  for (const person of copy.persons) {
    if (person.clues.length > 1) {
      person.clues.push(person.clues.shift()!);
    }
  }
  if (copy.globalClues.length > 1) {
    copy.globalClues.push(copy.globalClues.shift()!);
  }
  return copy;
}

function reversed(puzzle: Puzzle): Puzzle {
  const copy = structuredClone(puzzle);
  copy.persons.reverse();
  for (const person of copy.persons) {
    person.clues.reverse();
  }
  copy.globalClues.reverse();
  return copy;
}

test("L-6: de uitkomst hangt niet af van de volgorde van personen en clues: een gerolde en een omgekeerde volgorde geven per persoonsnaam dezelfde cellen, solved en solution", { timeout: 300_000 }, () => {
  for (const testCase of SMALL.filter((_, index) => index % 3 === 0)) {
    for (const other of [rotated(testCase.puzzle), reversed(testCase.puzzle)]) {
      for (const k of ORACLE_KS) {
        const result = solved(testCase, k);
        const otherResult = solve(other, k);
        const label = `${testCase.name}, k = ${k}`;
        assert.equal(otherResult.solved, result.solved, label);
        assert.deepEqual(byName(other, otherResult), byName(testCase.puzzle, result), label);
        assert.deepEqual(otherResult.solution, result.solution, label);
      }
    }
  }
});

test("L-6: een clue die een tweede keer bij dezelfde persoon staat, verandert de uitkomst niet", { timeout: 300_000 }, () => {
  let doubled = 0;
  for (const testCase of SMALL.filter((_, index) => index % 3 === 0)) {
    const puzzle = structuredClone(testCase.puzzle);
    const owner = puzzle.persons.find((person) => person.role === "suspect" && person.clues.length > 0);
    if (owner === undefined) {
      continue;
    }
    owner.clues.push(structuredClone(owner.clues[0]!));
    doubled++;
    for (const k of ORACLE_KS) {
      const result = solve(puzzle, k);
      const label = `${testCase.name}, k = ${k}`;
      assert.equal(result.solved, solved(testCase, k).solved, label);
      assert.deepEqual(result.candidates, solved(testCase, k).candidates, label);
    }
  }
  assert.ok(doubled >= 100, `${doubled} puzzels met een dubbele clue`);
});

const FLIP: Record<Direction, Direction> = { boven: "links", links: "boven", onder: "rechts", rechts: "onder" };

/** De puzzel gespiegeld in zijn diagonaal: rijen worden kolommen, boven wordt links en onder wordt rechts. */
function transposed(puzzle: Puzzle): Puzzle {
  const flipClue = <T extends Clue>(clue: T): T => {
    const copy: Record<string, unknown> = { ...clue };
    if (clue.type === "C-ROW") {
      copy.type = "C-COL";
    } else if (clue.type === "C-COL") {
      copy.type = "C-ROW";
    }
    if ("direction" in clue) {
      copy.direction = FLIP[clue.direction];
    }
    return copy as T;
  };
  const copy = structuredClone(puzzle);
  copy.roomGrid = puzzle.roomGrid.map((_, c) => puzzle.roomGrid.map((row) => row[c]!));
  copy.objects = puzzle.objects.map((object) => ({ type: object.type, cells: object.cells.map(([r, c]): Cell => [c, r]) }));
  copy.persons = puzzle.persons.map((person) => ({ ...person, clues: person.clues.map(flipClue) }));
  copy.globalClues = puzzle.globalClues.map(flipClue);
  return copy;
}

const sortedCells = (cells: Cell[]): Cell[] => [...cells].sort((a, b) => a[0] - b[0] || a[1] - b[1]);

test("L-5: rijen en kolommen zijn gelijkwaardig: een puzzel en zijn spiegeling in de diagonaal (rij en kolom, boven en links, onder en rechts verwisseld) geven gespiegelde mogelijke cellen en dezelfde solved", { timeout: 300_000 }, () => {
  const cases = [...SMALL.filter((_, index) => index % 2 === 0), ...GOLDEN.filter(({ puzzle }) => puzzle.size === 6).map(({ name, puzzle }) => ({ name: `golden ${name}`, puzzle }))];
  for (const testCase of cases) {
    const mirror = transposed(testCase.puzzle);
    assert.deepEqual(puzzleFormatErrors(JSON.parse(JSON.stringify(mirror))), [], testCase.name);
    assert.deepEqual(transposed(mirror), testCase.puzzle, testCase.name);
    // De zware golden-puzzels alleen tot en met k = 2.
    for (const k of testCase.puzzle.size > 4 ? [0, 1, 2] : ORACLE_KS) {
      const result = testCase.puzzle.size > 4 ? solve(testCase.puzzle, k) : solved(testCase, k);
      const mirrored = solve(mirror, k);
      const label = `${testCase.name}, k = ${k}`;
      assert.equal(mirrored.solved, result.solved, label);
      assert.deepEqual(
        mirrored.candidates,
        result.candidates.map((cells) => sortedCells(cells.map(([r, c]): Cell => [c, r]))),
        label,
      );
    }
  }
});

test("ALG: de solver heeft geen geheugen tussen aanroepen: solve(A), solve(B), solve(A) geeft twee keer hetzelfde voor A, en B hetzelfde als een verse aanroep", { timeout: 300_000 }, () => {
  const pairs: Array<[Puzzle, Puzzle]> = [
    [UITKOMSTEN.designs.find(({ name }) => name === "k3puz4")!.puzzle, GOLDEN.find(({ name }) => name === "tuinhuis-4x4")!.puzzle],
    [RANDOM[500]!.puzzle, RANDOM[10]!.puzzle],
    [RANDOM[600]!.puzzle, RANDOM[700]!.puzzle],
  ];
  for (const [a, b] of pairs) {
    for (const k of ORACLE_KS) {
      const first = solve(a, k);
      const other = solve(b, k);
      assert.deepEqual(solve(a, k), first);
      assert.deepEqual(other, solve(structuredClone(b), k));
      assert.deepEqual(smallestK(b, k), smallestK(structuredClone(b), k));
    }
  }
});

test("L-6: solver en denkstappen van de verifier komen ook op 5×5 en 6×6 op hetzelfde uit: solved, de mogelijke cellen en de oplossing, voor k = 0 tot en met 3 (S-4)", { timeout: 300_000 }, () => {
  let unsolved = 0;
  let solvedCount = 0;
  // De zaden 24 (5×5) en 8, 37 en 40 (6×6) geven een puzzel die de solver oplost; bij de rest blijft hij steken.
  for (const [size, seeds] of [
    [5, [0, 1, 2, 3, 4, 5, 6, 7, 24, 43]],
    [6, [0, 1, 2, 3, 8, 37, 40]],
  ] as const) {
    for (const seed of seeds) {
      const puzzle = randomPuzzle(seed, size);
      assert.deepEqual(validatePuzzle(puzzle), [], `${size}×${size} #${seed}`);
      for (const k of ORACLE_KS) {
        const result = solve(puzzle, k);
        const expected = deduce(puzzle, k);
        assert.equal(result.solved, expected.solved, `${size}×${size} #${seed}, k = ${k}`);
        assert.deepEqual(result.candidates, expected.candidates, `${size}×${size} #${seed}, k = ${k}`);
        assert.deepEqual(result.solution, expected.solution, `${size}×${size} #${seed}, k = ${k}`);
        if (result.solved) {
          solvedCount++;
        } else {
          unsolved++;
        }
      }
    }
  }
  assert.ok(unsolved >= 40, `${unsolved} niet opgelost`);
  assert.ok(solvedCount >= 8, `${solvedCount} opgelost`);
});

test("D-2: de kleinste k volgt uit de denkstappen, niet uit het veld difficulty: smallestK en solve geven dezelfde uitkomst voor makkelijk, gemiddeld en moeilijk, ook bij een ontbrekende of ongeldige waarde", () => {
  const puzzle = GOLDEN.find(({ name }) => name === "tuinhuis-4x4")!.puzzle;
  const base = smallestK(puzzle, 3);
  assert.equal(base.k, 1);
  for (const difficulty of ["gemiddeld", "moeilijk", "onbekend", undefined] as const) {
    const other = { ...structuredClone(puzzle), difficulty } as unknown as Puzzle;
    assert.deepEqual(smallestK(other, 3), base, String(difficulty));
    assert.deepEqual(solve(other, 2), solve(puzzle, 2), String(difficulty));
  }
});
