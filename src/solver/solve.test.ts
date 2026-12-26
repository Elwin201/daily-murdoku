import { test } from "node:test";
import assert from "node:assert/strict";
import { failingClues } from "../clues/failing-clues.js";
import type { Cell, Puzzle } from "../model/puzzle.js";
import { validateSolution } from "../model/solution.js";
import { busyPuzzle, reordered } from "../verifier/deduce-puzzles-fixture.js";
import { loadGoldenFixtures } from "../verifier/golden-fixtures.js";
import { smallestK, solve, type SolveResult, type SolveStep } from "./solve.js";
import { loadUitkomsten, ORACLE_KS, type Design } from "./uitkomsten-fixture.js";

/*
 * De deductie-solver (spec §6.2, L-1 tot en met L-11) op handgemaakte puzzels: de ontwerpen
 * en de golden fixtures uit src/fixtures/denkstappen/uitkomsten.json, met de eindstand van
 * een letterlijke uitvoering van §6.2 als orakel. De kruiscontrole met de verifier staat in
 * solve-kruiscontrole.test.ts.
 */

const UITKOMSTEN = loadUitkomsten();
const GOLDEN = loadGoldenFixtures();

function design(name: string): Design {
  const found = UITKOMSTEN.designs.find((candidate) => candidate.name === name);
  assert.ok(found !== undefined, `geen ontwerp ${name}`);
  return found;
}

function golden(name: string): Puzzle {
  const found = GOLDEN.find((fixture) => fixture.name === name);
  assert.ok(found !== undefined, `geen golden fixture ${name}`);
  return found.puzzle;
}

/** De mogelijke cellen per persoonsnaam, zoals ze in uitkomsten.json staan. */
function byName(puzzle: Puzzle, result: SolveResult): Record<string, Cell[]> {
  assert.equal(result.candidates.length, puzzle.persons.length);
  return Object.fromEntries(puzzle.persons.map((person, index) => [person.name, result.candidates[index]!]));
}

/** Het grootste aantal clues in één stap van de log; 0 als er geen stap met clues is. */
function largestClueStep(steps: SolveStep[]): number {
  return Math.max(0, ...steps.map((step) => (step.kind === "clues" ? step.clues.length : 0)));
}

test("L-1: in het begin zijn alleen de cellen met een blokkerend object uitgesloten: piano3 met k = 0 houdt per persoon de 8 cellen zonder piano (R-OBJ-1)", () => {
  const { puzzle } = design("piano3");
  const result = solve(puzzle, 0);
  const withoutPiano: Cell[] = [
    [0, 0],
    [0, 1],
    [0, 2],
    [1, 0],
    [1, 2],
    [2, 0],
    [2, 1],
    // Het tapijt op [2,2] is bezetbaar en blijft dus staan (R-OBJ-2).
    [2, 2],
  ];
  assert.deepEqual(result.candidates, [withoutPiano, withoutPiano, withoutPiano]);
  assert.equal(result.solved, false);
  assert.deepEqual(result.steps, []);
  assert.equal("solution" in result, false);
});

for (const { name, puzzle, expected } of UITKOMSTEN.designs) {
  test(`L-6: ontwerp ${name}: solve geeft voor k = 0 tot en met 3 solved en de mogelijke cellen van een letterlijke uitvoering van §6.2 (L-4, L-5, L-10)`, () => {
    for (const k of ORACLE_KS) {
      const result = solve(puzzle, k);
      assert.equal(result.solved, expected[k].solved, `${name}, k = ${k}`);
      assert.deepEqual(byName(puzzle, result), expected[k].candidates, `${name}, k = ${k}`);
    }
  });
}

for (const fixture of GOLDEN) {
  test(`L-6: golden ${fixture.name}: solve geeft voor k = 0 tot en met 3 solved en de mogelijke cellen van een letterlijke uitvoering van §6.2 (L-4, L-5, L-10)`, { timeout: 120_000 }, () => {
    const expected = UITKOMSTEN.golden[fixture.name];
    assert.ok(expected !== undefined, `uitkomsten.json kent ${fixture.name} niet`);
    for (const k of ORACLE_KS) {
      const result = solve(fixture.puzzle, k);
      assert.equal(result.solved, expected[k].solved, `${fixture.name}, k = ${k}`);
      assert.deepEqual(byName(fixture.puzzle, result), expected[k].candidates, `${fixture.name}, k = ${k}`);
    }
  });
}

test("L-7: opgelost betekent één cel per persoon, en solution is die plaatsing en voldoet aan R-PLACE, R-KILL en alle clues; anders is er geen solution", () => {
  let solved = 0;
  let unsolved = 0;
  for (const { name, puzzle } of UITKOMSTEN.designs) {
    for (const k of ORACLE_KS) {
      const result = solve(puzzle, k);
      if (!result.solved) {
        unsolved++;
        assert.equal("solution" in result, false, `${name}, k = ${k}`);
        continue;
      }
      solved++;
      assert.ok(result.solution !== undefined);
      assert.deepEqual(
        result.candidates,
        puzzle.persons.map((person) => [result.solution!.placements[person.name]]),
        `${name}, k = ${k}`,
      );
      assert.deepEqual(Object.keys(result.solution.placements), puzzle.persons.map((person) => person.name));
      assert.deepEqual(validateSolution(puzzle, result.solution), []);
      // De moordregel R-KILL-1 is de clue van het slachtoffer en telt hier dus mee.
      assert.deepEqual(failingClues(puzzle, result.solution), []);
    }
  }
  assert.ok(solved >= 10 && unsolved >= 10, `${solved} opgelost, ${unsolved} niet`);
});

for (const [name, count] of [
  ["zero", 0],
  ["two", 2],
  ["piano3", 5],
] as const) {
  test(`L-11: ontwerp ${name} heeft ${count} oplossingen en is dus bij geen enkele k opgelost (V-UNIQUE, V-SOLVABLE)`, () => {
    const { puzzle, solutions } = design(name);
    assert.equal(solutions.length, count);
    for (const k of ORACLE_KS) {
      const result = solve(puzzle, k);
      assert.equal(result.solved, false, `k = ${k}`);
      assert.equal("solution" in result, false, `k = ${k}`);
    }
  });
}

test("L-9: een denkstap streept nooit de cel van een oplossing weg: elke oplossing van elk ontwerp en van elke golden fixture, en de bekende plaatsing van perf, blijft mogelijk bij k = 0 tot en met 3", { timeout: 120_000 }, () => {
  const cases = [
    ...UITKOMSTEN.designs.map(({ name, puzzle, solutions }) => ({ name, puzzle, solutions })),
    ...GOLDEN.map(({ name, puzzle, solution }) => ({ name, puzzle, solutions: [solution] })),
    { name: "perf", puzzle: UITKOMSTEN.perf.puzzle, solutions: [UITKOMSTEN.perf.knownSolution] },
  ];
  let checked = 0;
  for (const { name, puzzle, solutions } of cases) {
    for (const solution of solutions) {
      assert.deepEqual(validateSolution(puzzle, solution), [], name);
      assert.deepEqual(failingClues(puzzle, solution), [], name);
    }
    for (const k of ORACLE_KS) {
      const candidates = byName(puzzle, solve(puzzle, k));
      for (const solution of solutions) {
        for (const [person, cell] of Object.entries(solution.placements)) {
          assert.ok(
            candidates[person]!.some(([r, c]) => r === cell[0] && c === cell[1]),
            `${name}, k = ${k}: ${person} verliest [${cell}]`,
          );
          checked++;
        }
      }
    }
  }
  assert.ok(checked > 100);
});

test("L-10: is één persoon zijn laatste cel kwijt, dan heeft aan het eind niemand er nog een (zerowipe, k = 1); zonder oplossing kunnen de stappen vastlopen terwijl iedereen nog een cel heeft (zero, k = 2), maar niet als k het aantal clues is (zero, k = 3)", () => {
  const wiped = solve(design("zerowipe").puzzle, 1);
  assert.deepEqual(wiped.candidates, [[], [], []]);
  assert.equal(wiped.solved, false);
  // Elke weggestreepte cel staat in de log: samen zijn dat alle 27 cellen.
  assert.equal(wiped.steps.flatMap((step) => step.struck.flatMap((strike) => strike.cells)).length, 27);

  const zero = design("zero");
  assert.equal(zero.solutions.length, 0);
  assert.deepEqual(
    solve(zero.puzzle, 2).candidates.map((cells) => cells.length),
    [2, 2, 2],
  );
  // zero heeft drie clues: met k = 3 zijn ze alle drie tegelijk te kiezen en is iedereen genoemd.
  assert.deepEqual(solve(zero.puzzle, 3).candidates, [[], [], []]);
});

for (const [kind, name, maxK, expectedK] of [
  ["golden", "tuinhuis-4x4", 3, 1],
  ["golden", "landhuis-6x6", 3, 1],
  ["golden", "feest-6x6", 3, 2],
  ["golden", "atelier-6x6", 3, 3],
  ["golden", "villa-6x6", 3, 3],
  ["ontwerp", "k2puz4", 3, 2],
  ["ontwerp", "k3puz4", 3, 3],
  ["golden", "atelier-6x6", 2, undefined],
  ["golden", "villa-6x6", 2, undefined],
  ["ontwerp", "two", 3, undefined],
] as const) {
  test(`D-2: smallestK(${kind} ${name}, ${maxK}) geeft k = ${expectedK} en de run van solve bij die k${expectedK === undefined ? " (hier bij maxK)" : ""} (D-3, D-5)`, { timeout: 120_000 }, () => {
    const puzzle = kind === "golden" ? golden(name) : design(name).puzzle;
    const { k, result } = smallestK(puzzle, maxK);
    assert.equal(k, expectedK);
    assert.deepEqual(result, solve(puzzle, expectedK ?? maxK));
    assert.equal(result.solved, expectedK !== undefined);
    if (expectedK !== undefined && expectedK > 0) {
      // Niet met een lagere graad (D-2): één clue minder per stap lost hem niet op.
      assert.equal(solve(puzzle, expectedK - 1).solved, false);
    }
  });
}

test("L-4: R-PLACE geldt in een denkstap alleen tussen de genoemde personen: tworows2 houdt met k = 2 meer cellen over dan met k = 3, en geen stap gebruikt meer dan 2 clues (L-5, D-3)", () => {
  const { puzzle, expected } = design("tworows2");
  const two = solve(puzzle, 2);
  const three = solve(puzzle, 3);
  assert.deepEqual(byName(puzzle, two), expected[2].candidates);
  assert.deepEqual(byName(puzzle, three), expected[3].candidates);
  assert.notDeepEqual(expected[2].candidates, expected[3].candidates);
  assert.ok(largestClueStep(two.steps) <= 2);
  assert.equal(largestClueStep(three.steps), 3);
});

test("L-8: de log laat de graad zien: de grootste stap met clues van smallestK(golden, 3) heeft precies k clues: tuinhuis 1, landhuis 1, feest 2, atelier 3, villa 3 (D-2, D-6)", { timeout: 120_000 }, () => {
  const expected: Record<string, number> = { "tuinhuis-4x4": 1, "landhuis-6x6": 1, "feest-6x6": 2, "atelier-6x6": 3, "villa-6x6": 3 };
  assert.deepEqual(GOLDEN.map((fixture) => fixture.name).sort(), Object.keys(expected).sort());
  for (const fixture of GOLDEN) {
    const { k, result } = smallestK(fixture.puzzle, 3);
    assert.equal(k, expected[fixture.name], fixture.name);
    assert.equal(largestClueStep(result.steps), k, fixture.name);
    assert.deepEqual(result.solution, fixture.solution, fixture.name);
  }
});

test("L-8: bij atelier-6x6 zijn de mogelijke cellen vlak voor de eerste stap met 3 clues die van solve(atelier-6x6, 2): eerst is alles gedaan wat met minder clues kan (D-2)", { timeout: 120_000 }, () => {
  const puzzle = golden("atelier-6x6");
  const three = solve(puzzle, 3);
  const two = solve(puzzle, 2);
  const firstBig = three.steps.findIndex((step) => step.kind === "clues" && step.clues.length === 3);
  assert.ok(firstBig > 0);
  // De log van k = 2 is precies het begin van de log van k = 3, tot de eerste stap met 3 clues.
  assert.deepEqual(three.steps.slice(0, firstBig), two.steps);

  // Speel de log na tot die stap: begin bij de eindstand van k = 0 (L-1) en haal weg wat elke stap wegstreept.
  const state = new Map(puzzle.persons.map((person, index) => [person.name, solve(puzzle, 0).candidates[index]!]));
  for (const step of three.steps.slice(0, firstBig)) {
    for (const { person, cells } of step.struck) {
      const struck = new Set(cells.map(String));
      state.set(person, state.get(person)!.filter((cell) => !struck.has(String(cell))));
    }
  }
  assert.deepEqual(Object.fromEntries(state), byName(puzzle, two));
});

test("L-6: de uitkomst hangt niet af van de volgorde van personen en clues in de puzzel: busyPuzzle, de golden fixtures en de ontwerpen, omgekeerd, geven per persoonsnaam dezelfde cellen", { timeout: 120_000 }, () => {
  const puzzles: Array<[string, Puzzle]> = [
    ["busyPuzzle", busyPuzzle()],
    ...GOLDEN.map((fixture): [string, Puzzle] => [fixture.name, fixture.puzzle]),
    ...UITKOMSTEN.designs.map(({ name, puzzle }): [string, Puzzle] => [name, puzzle]),
  ];
  for (const [name, puzzle] of puzzles) {
    const other = reordered(puzzle);
    assert.notDeepEqual(other.persons, puzzle.persons);
    for (const k of ORACLE_KS) {
      const result = solve(puzzle, k);
      const otherResult = solve(other, k);
      assert.equal(otherResult.solved, result.solved, `${name}, k = ${k}`);
      assert.deepEqual(byName(other, otherResult), byName(puzzle, result), `${name}, k = ${k}`);
      assert.deepEqual(otherResult.solution?.placements, result.solution?.placements, `${name}, k = ${k}`);
    }
  }
});

test("ALG: de solver is deterministisch: twee keer solve(golden, 2) geeft twee keer hetzelfde resultaat, de log inbegrepen", () => {
  for (const fixture of GOLDEN) {
    const first = solve(fixture.puzzle, 2);
    assert.ok(first.steps.length > 0);
    assert.deepEqual(solve(fixture.puzzle, 2), first, fixture.name);
    assert.deepEqual(solve(structuredClone(fixture.puzzle), 2), first, fixture.name);
  }
});

test("ALG: een k of maxK die geen geheel getal van 0 of groter is, geeft een RangeError: -1, 1.5, NaN, Infinity en -Infinity", () => {
  const { puzzle } = design("n2");
  for (const invalid of [-1, 1.5, Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY]) {
    assert.throws(() => solve(puzzle, invalid), RangeError, `solve, k = ${invalid}`);
    assert.throws(() => smallestK(puzzle, invalid), RangeError, `smallestK, maxK = ${invalid}`);
  }
});

test("ALG: een k groter dan het aantal clues werkt als dat aantal: solve(puzzel, 99) is solve(puzzel, aantal clues), ook bij Number.MAX_SAFE_INTEGER", () => {
  const puzzles = [...UITKOMSTEN.designs.map((entry) => entry.puzzle), golden("tuinhuis-4x4")];
  for (const puzzle of puzzles) {
    assert.ok(puzzle.size <= 4);
    const clueCount = puzzle.persons.reduce((sum, person) => sum + person.clues.length, 0) + puzzle.globalClues.length;
    const all = solve(puzzle, clueCount);
    assert.deepEqual(solve(puzzle, 99), all);
    assert.deepEqual(solve(puzzle, Number.MAX_SAFE_INTEGER), all);
    assert.ok(largestClueStep(all.steps) <= clueCount);
  }
});

test("ALG: smallestK(puzzel, 0) lost niets op met clues en geeft de run van solve(puzzel, 0)", () => {
  const { puzzle } = design("k1puz");
  assert.deepEqual(smallestK(puzzle, 0), { k: undefined, result: solve(puzzle, 0) });
});

test("ALG: solve en smallestK wijzigen de puzzel niet, en werken ook op een diep bevroren puzzel", () => {
  const deepFreeze = (value: unknown): void => {
    if (typeof value === "object" && value !== null && !Object.isFrozen(value)) {
      Object.freeze(value);
      Object.values(value).forEach(deepFreeze);
    }
  };
  for (const original of [golden("tuinhuis-4x4"), design("k3puz4").puzzle, golden("feest-6x6")]) {
    const puzzle = structuredClone(original);
    const before = structuredClone(puzzle);
    const solved = solve(puzzle, 2);
    const smallest = smallestK(puzzle, 3);
    assert.deepEqual(puzzle, before);

    deepFreeze(puzzle);
    assert.deepEqual(solve(puzzle, 2), solved);
    assert.deepEqual(smallestK(puzzle, 3), smallest);
  }
});

test("ALG: een persoon die __proto__ of constructor heet werkt gewoon: de uitkomst is die van k2puz, en de plaatsing en de log hebben die namen als eigen sleutel en waarde", () => {
  const { puzzle, expected } = design("k2puz");
  const renamed = JSON.parse(
    JSON.stringify(puzzle).replaceAll('"Anna"', '"__proto__"').replaceAll('"Ben"', '"constructor"'),
  ) as Puzzle;
  assert.deepEqual(
    renamed.persons.map((person) => person.name),
    ["__proto__", "constructor", "Bas"],
  );
  const result = solve(renamed, 2);
  assert.equal(result.solved, true);
  assert.deepEqual(result.candidates, [expected[2].candidates.Anna, expected[2].candidates.Ben, expected[2].candidates.Bas]);
  assert.ok(result.solution !== undefined);
  assert.deepEqual(Object.keys(result.solution.placements), ["__proto__", "constructor", "Bas"]);
  assert.deepEqual(Object.entries(result.solution.placements)[0], ["__proto__", [1, 2]]);
  assert.ok(result.steps.some((step) => step.struck.some((strike) => strike.person === "__proto__")));
  assert.deepEqual(
    result.steps.map((step) => ({ ...step, struck: step.struck.length })),
    solve(puzzle, 2).steps.map((step) =>
      JSON.parse(
        JSON.stringify({ ...step, struck: step.struck.length }).replaceAll('"Anna"', '"__proto__"').replaceAll('"Ben"', '"constructor"'),
      ),
    ),
  );
});

test("ALG: het resultaat deelt geen cellen met de puzzel of met een eerdere aanroep: wie het resultaat wijzigt, raakt niets anders", () => {
  const puzzle = golden("tuinhuis-4x4");
  const before = structuredClone(puzzle);
  const first = solve(puzzle, 2);
  const copy = structuredClone(first);
  for (const cells of first.candidates) {
    for (const cell of cells) {
      cell[0] = 99;
    }
  }
  for (const step of first.steps) {
    for (const strike of step.struck) {
      strike.cells.length = 0;
    }
  }
  assert.deepEqual(puzzle, before);
  assert.deepEqual(solve(puzzle, 2), copy);
});

test("ALG: de solver is snel genoeg voor 6×6: solve(puzzel, 2) duurt hoogstens 5 s en smallestK(puzzel, 3) hoogstens 10 s, op de golden 6×6-fixtures, busyPuzzle en perf", { timeout: 300_000 }, (t) => {
  const puzzles: Array<[string, Puzzle]> = [
    ...GOLDEN.filter((fixture) => fixture.puzzle.size === 6).map((fixture): [string, Puzzle] => [fixture.name, fixture.puzzle]),
    ["busyPuzzle", busyPuzzle()],
    ["perf", UITKOMSTEN.perf.puzzle],
  ];
  assert.equal(puzzles.length, 6);
  for (const [name, puzzle] of puzzles) {
    const startSolve = performance.now();
    solve(puzzle, 2);
    const solveMs = performance.now() - startSolve;
    const startSmallest = performance.now();
    smallestK(puzzle, 3);
    const smallestMs = performance.now() - startSmallest;
    t.diagnostic(`${name}: solve(…, 2) ${solveMs.toFixed(0)} ms, smallestK(…, 3) ${smallestMs.toFixed(0)} ms`);
    assert.ok(solveMs <= 5_000, `${name}: solve(…, 2) duurde ${solveMs.toFixed(0)} ms`);
    assert.ok(smallestMs <= 10_000, `${name}: smallestK(…, 3) duurde ${smallestMs.toFixed(0)} ms`);
  }
});
