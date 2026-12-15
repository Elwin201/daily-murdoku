import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { roomAt } from "../clues/geometry.js";
import { CLUE_PARAMETERS, type ClueParameter } from "../model/clue.js";
import type { Cell, Puzzle } from "../model/puzzle.js";
import type { Solution } from "../model/solution.js";
import { validatePuzzle } from "../model/validate-puzzle.js";
import { CLUE_STEP_TRAITS, deduce, type DeduceResult } from "./deduce.js";
import {
  BUSY_SOLUTION,
  KILL_STEP_CANDIDATES,
  LINE_STEP_CANDIDATES,
  PIANO_CANDIDATES_K1,
  THREE_CLUES_CANDIDATES_K2,
  THREE_CLUES_SOLUTION,
  TWO_CLUES_CANDIDATES_K1,
  TWO_CLUES_SOLUTION,
  block,
  busyPuzzle,
  emptyGaragePuzzle,
  killStepPuzzle,
  lineStepPuzzle,
  pianoPuzzle,
  reordered,
  threeCluesPuzzle,
  twoCluesPuzzle,
  twoRowsPuzzle,
  twoSolutionsPuzzle,
} from "./deduce-puzzles-fixture.js";
import {
  KILL_RULE_SOLUTION,
  TINY_SOLUTION,
  UNIQUE_SOLUTION,
  contradictoryPuzzle,
  killRulePuzzle,
  manySolutionsPuzzle,
  tiny2x2,
  uniquePuzzle,
  unsolvable3x3,
} from "./small-puzzles-fixture.js";
import { verifyPuzzle } from "./verify.js";

/*
 * De denkstappen van de verifier (spec §6.2, S-4). De puzzels staan getekend in
 * deduce-puzzles-fixture.ts en small-puzzles-fixture.ts, met de redenering welke cellen de
 * denkstappen overlaten. De golden fixtures staan in golden.test.ts; de vergelijking met een
 * letterlijke uitvoering van §6.2 staat in deduce-literal.test.ts.
 */

/** De waarden van maxClues die de tests langslopen. */
const KS = [0, 1, 2, 3];

/** De handgemaakte puzzels van deze story en die van de verifier, elk met een naam voor in een foutmelding. */
const PUZZLES: Array<{ name: string; puzzle: Puzzle }> = [
  { name: "pianoPuzzle", puzzle: pianoPuzzle() },
  { name: "killStepPuzzle", puzzle: killStepPuzzle() },
  { name: "emptyGaragePuzzle", puzzle: emptyGaragePuzzle() },
  { name: "lineStepPuzzle", puzzle: lineStepPuzzle() },
  { name: "twoRowsPuzzle", puzzle: twoRowsPuzzle() },
  { name: "twoCluesPuzzle", puzzle: twoCluesPuzzle() },
  { name: "threeCluesPuzzle", puzzle: threeCluesPuzzle() },
  { name: "twoSolutionsPuzzle", puzzle: twoSolutionsPuzzle() },
  { name: "busyPuzzle", puzzle: busyPuzzle() },
  { name: "uniquePuzzle", puzzle: uniquePuzzle() },
  { name: "contradictoryPuzzle", puzzle: contradictoryPuzzle() },
  { name: "manySolutionsPuzzle", puzzle: manySolutionsPuzzle() },
  { name: "killRulePuzzle", puzzle: killRulePuzzle() },
  { name: "unsolvable3x3", puzzle: unsolvable3x3() },
  { name: "tiny2x2", puzzle: tiny2x2() },
];

/** De mogelijke cellen per persoonsnaam. */
function byName(puzzle: Puzzle, result: DeduceResult): Record<string, Cell[]> {
  return Object.fromEntries(puzzle.persons.map((person, index) => [person.name, result.candidates[index] ?? []]));
}

function candidatesOf(puzzle: Puzzle, result: DeduceResult, name: string): Cell[] {
  const cells = byName(puzzle, result)[name];
  assert.ok(cells !== undefined, `geen persoon ${name}`);
  return cells;
}

const key = ([r, c]: Cell): string => `${r},${c}`;

test("ALG: elke handgemaakte puzzel van de denkstappen is structureel geldig", () => {
  for (const { name, puzzle } of PUZZLES) {
    assert.deepEqual(validatePuzzle(puzzle), [], name);
  }
});

// --- Het begin: alleen blokkerende cellen zijn uitgesloten ---

test("S-4: in het begin zijn alleen cellen met een blokkerend object uitgesloten: met een piano op [1,1] heeft elke persoon bij maxClues 0 de andere 8 cellen, en solved is false (R-OBJ-1)", () => {
  const puzzle = pianoPuzzle();
  const withoutPiano: Cell[] = [
    [0, 0],
    [0, 1],
    [0, 2],
    [1, 0],
    [1, 2],
    [2, 0],
    [2, 1],
    [2, 2],
  ];
  const result = deduce(puzzle, 0);
  assert.deepEqual(result.candidates, [withoutPiano, withoutPiano, withoutPiano]);
  assert.equal(result.solved, false);
  assert.equal(result.solution, undefined);
});

test("R-OBJ-2: een cel met een bezetbaar object blijft in het begin mogelijk: met een stoel op [1,1] heeft elke persoon bij maxClues 0 alle 9 cellen", () => {
  const puzzle = pianoPuzzle();
  puzzle.objects = [{ type: "chair", cells: [[1, 1]] }];
  assert.deepEqual(validatePuzzle(puzzle), []);
  const all = block([0, 1, 2], [0, 1, 2]);
  assert.deepEqual(deduce(puzzle, 0).candidates, [all, all, all]);
});

test("S-4: met maxClues 0 valt er bij een oplosbare puzzel niets weg: zonder clues heeft iedereen dezelfde cellen, dus geen rij of kolom is van één persoon", () => {
  // Rij- en kolomstappen strepen pas iets weg als de cellen van personen verschillen, en dat
  // gebeurt alleen door een denkstap met clues.
  for (const puzzle of [lineStepPuzzle(), uniquePuzzle(), twoCluesPuzzle()]) {
    const all = block(
      puzzle.roomGrid.map((_, r) => r),
      puzzle.roomGrid.map((_, c) => c),
    );
    const result = deduce(puzzle, 0);
    assert.deepEqual(
      result.candidates,
      puzzle.persons.map(() => all),
    );
    assert.equal(result.solved, false);
  }
});

// --- Denkstappen met clues ---

test('S-4: een denkstap met één clue: Bas "was in de keuken" laat met maxClues 1 voor Bas alleen cellen in de keuken over (C-ROOM)', () => {
  const puzzle = pianoPuzzle();
  const before = candidatesOf(puzzle, deduce(puzzle, 0), "Bas");
  assert.ok(before.some((cell) => roomAt(puzzle, cell) !== "keuken"));

  const result = deduce(puzzle, 1);
  assert.deepEqual(byName(puzzle, result), PIANO_CANDIDATES_K1);
  assert.ok(candidatesOf(puzzle, result, "Bas").every((cell) => roomAt(puzzle, cell) === "keuken"));
});

test("R-KILL-1: de moordregel telt als één clue: kan het slachtoffer alleen nog in de keuken staan en heeft verder alleen Bas daar een cel, dan liggen met maxClues 1 alle cellen van Bas in de keuken (S-4, besluit V37)", () => {
  const puzzle = killStepPuzzle();
  const result = deduce(puzzle, 1);
  assert.deepEqual(byName(puzzle, result), KILL_STEP_CANDIDATES);
  for (const name of ["Bas", "Iris"]) {
    assert.ok(candidatesOf(puzzle, result, name).every((cell) => roomAt(puzzle, cell) === "keuken"));
  }
  // De andere verdachten hebben geen cel in de keuken: alleen Bas kan de ene ander zijn.
  for (const name of ["Anna", "Daan"]) {
    assert.ok(candidatesOf(puzzle, result, name).every((cell) => roomAt(puzzle, cell) !== "keuken"));
  }
  assert.equal(result.solved, false);
});

test('G-EMPTY-ROOM: een globale clue is één denkstap: met "niemand was in de garage" heeft met maxClues 1 geen enkele persoon nog een cel in de garage (S-4)', () => {
  const puzzle = emptyGaragePuzzle();
  for (const cells of deduce(puzzle, 0).candidates) {
    assert.ok(cells.some((cell) => roomAt(puzzle, cell) === "garage"));
  }

  const result = deduce(puzzle, 1);
  for (const cells of result.candidates) {
    assert.ok(cells.every((cell) => roomAt(puzzle, cell) !== "garage"));
  }
  assert.deepEqual(byName(puzzle, result), {
    Bas: block([1], [0, 1, 2, 3]),
    Iris: block([3], [0, 1]),
    Anna: block([0], [0, 1, 2, 3]),
    Daan: block([2], [0, 1]),
  });
});

// --- Denkstappen met een rij of kolom ---

test("S-4: een rijstap telt niet mee voor k: heeft alleen Anna nog een cel in rij 3, dan liggen met maxClues 1 alle cellen van Anna in rij 3, terwijl geen clue haar rij noemt", () => {
  const puzzle = lineStepPuzzle();
  const result = deduce(puzzle, 1);
  assert.deepEqual(candidatesOf(puzzle, result, "Anna"), [[3, 3]]);
  // Niemand anders staat in één rij: het is dus de stap "alleen Anna kan nog in rij 3", niet
  // "de rij van een ander valt af".
  for (const name of ["Bas", "Daan", "Iris"]) {
    const rows = new Set(candidatesOf(puzzle, result, name).map(([r]) => r));
    assert.ok(rows.size >= 2, name);
    assert.ok(!rows.has(3), name);
  }
});

test("S-4: een kolomstap telt niet mee voor k: liggen alle cellen van Anna in kolom 3, dan heeft met maxClues 1 niemand anders nog een cel in kolom 3", () => {
  const puzzle = lineStepPuzzle();
  const result = deduce(puzzle, 1);
  assert.ok(candidatesOf(puzzle, result, "Anna").every(([, c]) => c === 3));
  for (const name of ["Bas", "Daan", "Iris"]) {
    assert.ok(
      candidatesOf(puzzle, result, name).every(([, c]) => c !== 3),
      name,
    );
  }
  assert.deepEqual(byName(puzzle, result), LINE_STEP_CANDIDATES);
});

test("D-3: twee rijen combineren voor een derde persoon is geen denkstap met k = 2: Cees houdt cellen in rij 0 en 1, en pas met maxClues 3 liggen al zijn cellen in rij 2 (S-4, besluit V37)", () => {
  const puzzle = twoRowsPuzzle();
  // Met k = 2: de drie stoelen, zoals zijn eigen clue ze overlaat.
  assert.deepEqual(candidatesOf(puzzle, deduce(puzzle, 2), "Cees"), [
    [0, 2],
    [1, 2],
    [2, 2],
  ]);
  // Met k = 3 noemen de clues van Anna, Bas en Cees hen alle drie: R-PLACE geldt tussen hen.
  const three = deduce(puzzle, 3);
  assert.deepEqual(candidatesOf(puzzle, three, "Cees"), [[2, 2]]);
  // De rijstap daarna: rij 2 valt af voor Daan en Iris. Kolom 2 was al van Cees.
  assert.deepEqual(candidatesOf(puzzle, three, "Iris"), block([3, 4], [0, 1, 3, 4]));
  // Cees staat nu in de hal, dus Daan niet (moordregel): met Daan erbij stond Iris daar met
  // z'n drieën, of alleen in de bar.
  assert.deepEqual(candidatesOf(puzzle, three, "Daan"), block([3, 4], [0, 1]));
  // Anna en Bas staan elk nog in twee rijen: het zijn hun twee rijen samen die Cees uitsluiten.
  for (const name of ["Anna", "Bas"]) {
    assert.deepEqual(candidatesOf(puzzle, three, name), block([0, 1], [0, 1, 3, 4]), name);
  }
});

// --- De graad: hoeveel clues één denkstap combineert ---

test("D-2: een 3×3-puzzel die precies twee clues tegelijk vraagt: met maxClues 1 niet opgelost, met maxClues 2 wel (S-4, D-3)", () => {
  const puzzle = twoCluesPuzzle();
  const one = deduce(puzzle, 1);
  assert.equal(one.solved, false);
  assert.equal(one.solution, undefined);
  assert.deepEqual(byName(puzzle, one), TWO_CLUES_CANDIDATES_K1);

  const two = deduce(puzzle, 2);
  assert.equal(two.solved, true);
  assert.deepEqual(two.solution, TWO_CLUES_SOLUTION);
});

test("D-3: een 3×3-puzzel die drie clues tegelijk vraagt: met maxClues 2 niet opgelost, met maxClues 3 wel (S-4, D-2)", () => {
  const puzzle = threeCluesPuzzle();
  const two = deduce(puzzle, 2);
  assert.equal(two.solved, false);
  assert.deepEqual(byName(puzzle, two), THREE_CLUES_CANDIDATES_K2);

  const three = deduce(puzzle, 3);
  assert.equal(three.solved, true);
  assert.deepEqual(three.solution, THREE_CLUES_SOLUTION);
});

test("S-4: een maxClues groter dan het aantal clues van de puzzel werkt als dat aantal", () => {
  // threeCluesPuzzle heeft drie clues: die van Anna, die van Bas en de moordregel.
  const puzzle = threeCluesPuzzle();
  assert.deepEqual(deduce(puzzle, 4), deduce(puzzle, 3));
  assert.deepEqual(deduce(puzzle, 1000), deduce(puzzle, 3));
});

// --- Het resultaat ---

test("S-4: opgelost: elke persoon heeft precies één cel in candidates, in de volgorde van puzzle.persons, en solution is die plaatsing", () => {
  const puzzle = uniquePuzzle();
  const result = deduce(puzzle, 1);
  assert.equal(result.solved, true);
  assert.deepEqual(result.solution, UNIQUE_SOLUTION);
  assert.deepEqual(
    puzzle.persons.map((person) => person.name),
    ["Bas", "Iris", "Anna", "Daan"],
  );
  assert.deepEqual(result.candidates, [[[1, 0]], [[2, 3]], [[0, 1]], [[3, 2]]]);
});

test("S-4: candidates staan per persoon gesorteerd op rij en daarna kolom, zonder dubbele cellen", () => {
  for (const { name, puzzle } of PUZZLES) {
    for (const k of KS) {
      for (const cells of deduce(puzzle, k).candidates) {
        const sorted = [...cells].sort(([r1, c1], [r2, c2]) => r1 - r2 || c1 - c2);
        assert.deepEqual(cells, sorted, `${name}, k = ${k}`);
        assert.equal(new Set(cells.map(key)).size, cells.length, `${name}, k = ${k}`);
      }
    }
  }
});

test("S-4: solution staat alleen in het resultaat als solved true is, en dan heeft elke persoon precies één cel", () => {
  for (const { name, puzzle } of PUZZLES) {
    for (const k of KS) {
      const result = deduce(puzzle, k);
      assert.equal(result.solution !== undefined, result.solved, `${name}, k = ${k}`);
      assert.equal("solution" in result, result.solved, `${name}, k = ${k}`);
      if (result.solved) {
        assert.deepEqual(
          result.candidates.map((cells) => cells.length),
          puzzle.persons.map(() => 1),
          `${name}, k = ${k}`,
        );
      }
    }
  }
});

// --- Eigenschappen van §6.2 ---

test("S-4: de uitkomst hangt niet af van de volgorde in de puzzel: met de personen, hun clues en de globale clues omgekeerd zijn solved en de candidates per persoonsnaam gelijk, voor maxClues 0 tot en met 3", () => {
  for (const { name, puzzle } of PUZZLES) {
    const other = reordered(puzzle);
    assert.notDeepEqual(other.persons, puzzle.persons, name);
    for (const k of KS) {
      const result = deduce(puzzle, k);
      const otherResult = deduce(other, k);
      assert.equal(otherResult.solved, result.solved, `${name}, k = ${k}`);
      assert.deepEqual(byName(other, otherResult), byName(puzzle, result), `${name}, k = ${k}`);
      assert.deepEqual(otherResult.solution?.placements, result.solution?.placements, `${name}, k = ${k}`);
    }
  }
});

test("D-2: meer clues per stap strepen minstens zoveel weg: de candidates bij k + 1 zijn een deelverzameling van die bij k, en opgelost bij k blijft opgelost bij k + 1 (S-4)", () => {
  for (const { name, puzzle } of PUZZLES) {
    let previous = deduce(puzzle, 0);
    for (const k of [1, 2, 3]) {
      const next = deduce(puzzle, k);
      next.candidates.forEach((cells, person) => {
        const allowed = new Set((previous.candidates[person] ?? []).map(key));
        assert.ok(
          cells.every((cell) => allowed.has(key(cell))),
          `${name}, k = ${k}, persoon ${person}`,
        );
      });
      if (previous.solved) {
        assert.equal(next.solved, true, `${name}, k = ${k}`);
        assert.deepEqual(next.solution, previous.solution, `${name}, k = ${k}`);
      }
      previous = next;
    }
  }
});

/** Puzzels met een oplossing die met de hand is vastgesteld. */
const WITH_SOLUTION: Array<{ name: string; puzzle: Puzzle; solutions: Solution[] }> = [
  { name: "uniquePuzzle", puzzle: uniquePuzzle(), solutions: [UNIQUE_SOLUTION] },
  { name: "killRulePuzzle", puzzle: killRulePuzzle(), solutions: [KILL_RULE_SOLUTION] },
  { name: "tiny2x2", puzzle: tiny2x2(), solutions: [TINY_SOLUTION] },
  { name: "twoCluesPuzzle", puzzle: twoCluesPuzzle(), solutions: [TWO_CLUES_SOLUTION] },
  { name: "threeCluesPuzzle", puzzle: threeCluesPuzzle(), solutions: [THREE_CLUES_SOLUTION] },
  { name: "busyPuzzle", puzzle: busyPuzzle(), solutions: [BUSY_SOLUTION] },
  {
    name: "twoSolutionsPuzzle",
    puzzle: twoSolutionsPuzzle(),
    solutions: [
      { formatVersion: 1, placements: { Bas: [0, 0], Iris: [1, 1], Anna: [2, 2] } },
      { formatVersion: 1, placements: { Bas: [0, 1], Iris: [1, 0], Anna: [2, 2] } },
    ],
  },
];

test("S-4: een denkstap streept nooit de cel van een oplossing weg: voor maxClues 0 tot en met 3 staat de cel van elke persoon in elke bekende oplossing in zijn candidates", () => {
  for (const { name, puzzle, solutions } of WITH_SOLUTION) {
    for (const k of KS) {
      const result = deduce(puzzle, k);
      for (const solution of solutions) {
        for (const person of puzzle.persons) {
          const cell = solution.placements[person.name];
          assert.ok(cell !== undefined);
          assert.ok(
            candidatesOf(puzzle, result, person.name).some((candidate) => key(candidate) === key(cell)),
            `${name}, k = ${k}: ${person.name} mist [${key(cell)}]`,
          );
        }
      }
    }
  }
});

test("V-LOGIC: opgelost betekent de unieke oplossing: geeft deduce met maxClues 2 solved true, dan vindt de verifier precies één oplossing en is het dezelfde (V-UNIQUE, S-4)", () => {
  let solved = 0;
  for (const { name, puzzle } of PUZZLES) {
    const result = deduce(puzzle, 2);
    if (!result.solved) {
      continue;
    }
    solved++;
    // Deze test leest alleen de doorzoeking (S-1): solutionCount en solution. Die hangen niet af van
    // de graad. Bij `gemiddeld` beoordeelt de verifier V-LOGIC, V-DIFFICULTY en V-MINIMAL niet
    // (S-4, besluit V36), dus betaalt busyPuzzle hier niet de V-MINIMAL-ronde van ruim twee seconden.
    const verdict = verifyPuzzle({ ...puzzle, difficulty: "gemiddeld" });
    assert.equal(verdict.solutionCount, 1, name);
    assert.deepEqual(result.solution, verdict.solution, name);
    assert.deepEqual(
      result.candidates,
      puzzle.persons.map((person) => [verdict.solution?.placements[person.name]]),
      name,
    );
  }
  assert.ok(solved >= 4, `alleen ${solved} puzzels opgelost`);
});

const NOT_UNIQUE: Array<{ name: string; puzzle: Puzzle; solutionCount: 0 | 2 }> = [
  { name: "contradictoryPuzzle", puzzle: contradictoryPuzzle(), solutionCount: 0 },
  { name: "unsolvable3x3", puzzle: unsolvable3x3(), solutionCount: 0 },
  { name: "twoSolutionsPuzzle", puzzle: twoSolutionsPuzzle(), solutionCount: 2 },
  { name: "manySolutionsPuzzle", puzzle: manySolutionsPuzzle(), solutionCount: 2 },
];

for (const { name, puzzle, solutionCount } of NOT_UNIQUE) {
  const count = solutionCount === 0 ? "geen oplossing" : "meer dan één oplossing";
  test(`V-LOGIC: zonder unieke oplossing is de puzzel nooit opgelost: ${name} (${count}) geeft solved false voor maxClues 0 tot en met 3, en V-UNIQUE, V-LOGIC en V-DIFFICULTY staan bij failed (S-4)`, () => {
    for (const k of KS) {
      const result = deduce(puzzle, k);
      assert.equal(result.solved, false, `k = ${k}`);
      assert.equal(result.solution, undefined, `k = ${k}`);
    }
    // De verifier keurt zo'n makkelijk-puzzel af op de uniciteit én op de denkstappen.
    const verdict = verifyPuzzle(puzzle);
    assert.equal(verdict.solutionCount, solutionCount);
    for (const id of ["V-UNIQUE", "V-LOGIC", "V-DIFFICULTY"] as const) {
      assert.ok(verdict.failed.includes(id), id);
    }
  });
}

test("S-4: staat er door de clues voor iemand geen cel meer open, dan houdt niemand een cel over: er is geen plaatsing meer waarin elke persoon op een mogelijke cel staat", () => {
  // Bas "was in de keuken" én "was niet in de keuken": met één clue per stap heeft Bas geen cel
  // meer, en dan steunt geen enkele plaatsing nog een cel van een ander.
  const puzzle = contradictoryPuzzle();
  assert.deepEqual(deduce(puzzle, 1).candidates, [[], [], [], []]);
});

// --- De keuzes per clue-type ---

test("S-4: de denkstappen leggen voor elk clue-type uit CLUE_PARAMETERS precies één keuze vast: of het naast de eigenaar een persoon noemt (als en alleen als het de parameter person heeft) en of het de kamer van iedereen leest (§6.2, genoemde personen)", () => {
  assert.deepEqual(Object.keys(CLUE_STEP_TRAITS).sort(), Object.keys(CLUE_PARAMETERS).sort());
  for (const [type, parameters] of Object.entries(CLUE_PARAMETERS)) {
    const traits: { namesPerson: boolean; readsEveryRoom: boolean } | undefined = Object.entries(CLUE_STEP_TRAITS).find(
      ([key]) => key === type,
    )?.[1];
    assert.ok(traits !== undefined, type);
    const hasPerson = (parameters as readonly ClueParameter[]).includes("person");
    assert.equal(traits.namesPerson, hasPerson, type);
    assert.equal(typeof traits.readsEveryRoom, "boolean", type);
  }
});

test("S-4: deduce.ts leidt de genoemde personen en de gelezen kamers alleen uit die tabel af: geen 'person in clue' en geen losse lijst COUNTS_ROOMMATES meer", () => {
  // tsc kopieert de bron niet naar dist/: het pad loopt vanuit dist/verifier/ terug naar src/.
  const source = readFileSync(new URL("../../src/verifier/deduce.ts", import.meta.url), "utf8");
  assert.ok(!/["']person["']\s+in\s/.test(source), '"person" in ...');
  assert.ok(!source.includes("COUNTS_ROOMMATES"), "COUNTS_ROOMMATES");
});

// --- Snelheid ---

test("ALG: de denkstappen zijn snel genoeg voor een drukke 6×6-puzzel: één aanroep met maxClues 2 duurt hoogstens 5 seconden", () => {
  const puzzle = busyPuzzle();
  // De puzzel uit het criterium: 6×6 zonder objecten, zes kamers, minstens twaalf clues waarvan
  // minstens acht over andere personen of over het aantal in een kamer, plus de moordregel.
  const clues = [...puzzle.persons.flatMap((person) => person.clues), ...puzzle.globalClues];
  const heavy = ["C-DIR", "C-OFFSET", "C-WITH", "C-ALONE-WITH", "C-ALONE", "C-WITH-GENDER", "G-COUNT-ROOM"];
  assert.equal(puzzle.size, 6);
  assert.deepEqual(puzzle.objects, []);
  assert.equal(puzzle.rooms.length, 6);
  assert.ok(clues.filter((clue) => clue.type !== "R-KILL-1").length >= 12);
  assert.ok(clues.filter((clue) => heavy.includes(clue.type)).length >= 8);
  assert.ok(clues.some((clue) => clue.type === "R-KILL-1"));

  const start = performance.now();
  deduce(puzzle, 2);
  const elapsed = performance.now() - start;
  assert.ok(elapsed <= 5000, `deduce duurde ${Math.round(elapsed)} ms`);
});

// --- Algemeen ---

for (const maxClues of [-1, 1.5, Number.NaN, Number.POSITIVE_INFINITY]) {
  test(`ALG: deduce met maxClues ${maxClues} gooit een RangeError`, () => {
    assert.throws(() => deduce(uniquePuzzle(), maxClues), RangeError);
  });
}

test("ALG: deduce wijzigt de puzzel niet", () => {
  for (const puzzle of [uniquePuzzle(), threeCluesPuzzle(), contradictoryPuzzle()]) {
    const before = structuredClone(puzzle);
    deduce(puzzle, 2);
    assert.deepEqual(puzzle, before);
  }
});

test("ALG: twee keer deduce geeft twee keer hetzelfde resultaat, en het resultaat deelt geen cellen met de puzzel of een eerdere aanroep", () => {
  const puzzle = pianoPuzzle();
  const first = deduce(puzzle, 1);
  const expected = structuredClone(first);
  for (const cells of first.candidates) {
    for (const cell of cells) {
      cell[0] = 99;
    }
    cells.length = 0;
  }
  assert.deepEqual(deduce(puzzle, 1), expected);
});
