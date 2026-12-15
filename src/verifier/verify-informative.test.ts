import { test } from "node:test";
import assert from "node:assert/strict";
import type { ClueRef } from "../clues/failing-clues.js";
import type { SuspectClue } from "../model/clue.js";
import type { Puzzle, PuzzleObject } from "../model/puzzle.js";
import { validatePuzzle } from "../model/validate-puzzle.js";
import {
  UNIQUE_SOLUTION,
  columnRooms3x3,
  contradictoryPuzzle,
  killRulePuzzle,
  manySolutionsPuzzle,
  minimalPuzzle,
  tiny2x2,
  uniquePuzzle,
  unsolvable3x3,
} from "./small-puzzles-fixture.js";
import { REQUIREMENTS, verifyPuzzle } from "./verify.js";

/*
 * V-CLUE-INFORMATIVE in de verifier: een clue van een verdachte of een globale clue is
 * niet-informatief als hij waar is in elke plaatsing op dit bord die voldoet aan R-PLACE en
 * R-KILL. De puzzels staan getekend in small-puzzles-fixture.ts.
 */

const NOT_BESIDE_PLANT: SuspectClue = { type: "C-BESIDE", object: "plant", negated: true };
const NOT_ON_SOFA: SuspectClue = { type: "C-ON", object: "sofa", negated: true };

/** Een tafel op alle vier de cellen van de hal van `uniquePuzzle`: niemand kan in de hal staan. */
const TABLE_ON_HALL: PuzzleObject = {
  type: "table",
  cells: [
    [2, 0],
    [2, 1],
    [3, 0],
    [3, 1],
  ],
};

/** De globale clue "niemand was in de hal" van `uniquePuzzle`: overbodig, want de andere clues leggen de oplossing al vast (V-MINIMAL). */
const HALL_EMPTY: ClueRef = { scope: "global", index: 0 };

/** Zet `clue` achteraan bij de verdachte `name`. */
function addClue(puzzle: Puzzle, name: string, clue: SuspectClue): void {
  const person = puzzle.persons.find((candidate) => candidate.name === name);
  assert.ok(person !== undefined);
  person.clues.push(clue);
}

// --- Alleen informatieve clues ---

test("V-CLUE-INFORMATIVE: de 4×4-puzzel met precies één oplossing heeft geen niet-informatieve clues en V-CLUE-INFORMATIVE staat bij passed; zijn globale clue is wel overbodig (V-MINIMAL)", () => {
  const result = verifyPuzzle(uniquePuzzle());
  assert.deepEqual(result.uninformativeClues, []);
  assert.ok(result.passed.includes("V-CLUE-INFORMATIVE"));
  // "Niemand was in de hal" is informatief (er zijn plaatsingen met iemand in de hal) maar
  // overbodig: de andere clues leggen de oplossing al vast. De twee eisen staan los van elkaar.
  assert.deepEqual(result.failed, ["V-MINIMAL"]);
  assert.deepEqual(result.redundantClues, [HALL_EMPTY]);
});

test("V-CLUE-INFORMATIVE: minimalPuzzle, zonder die globale clue, heeft geen niet-informatieve en geen overbodige clues: niets staat bij failed", () => {
  const result = verifyPuzzle(minimalPuzzle());
  assert.deepEqual(result.uninformativeClues, []);
  assert.deepEqual(result.redundantClues, []);
  assert.deepEqual(result.failed, []);
});

// --- Een clue die op dit bord altijd waar is ---

// Elke puzzel hieronder is `uniquePuzzle` met één clue die altijd waar is. Die clue is ook
// overbodig (V-MINIMAL): zonder hem lossen de denkstappen de puzzel net zo op. `redundant` is
// de hele lijst overbodige clues, met "niemand was in de hal" erbij.
const uninformativeCases: Array<{ name: string; puzzle: () => Puzzle; expected: ClueRef; redundant: ClueRef[] }> = [
  {
    name: "bij een verdachte 'stond niet naast een plant' op een bord zonder plant",
    puzzle: () => {
      const puzzle = uniquePuzzle();
      addClue(puzzle, "Anna", NOT_BESIDE_PLANT);
      return puzzle;
    },
    expected: { scope: "person", person: "Anna", index: 2 },
    redundant: [{ scope: "person", person: "Anna", index: 2 }, HALL_EMPTY],
  },
  {
    name: "bij een verdachte 'zat niet op een bank' op een bord zonder bank",
    puzzle: () => {
      const puzzle = uniquePuzzle();
      addClue(puzzle, "Daan", NOT_ON_SOFA);
      return puzzle;
    },
    expected: { scope: "person", person: "Daan", index: 2 },
    redundant: [{ scope: "person", person: "Daan", index: 2 }, HALL_EMPTY],
  },
  {
    name: "globaal 'niemand was in de hal' terwijl alle cellen van de hal blokkerend zijn",
    puzzle: () => uniquePuzzle([TABLE_ON_HALL]),
    expected: HALL_EMPTY,
    redundant: [HALL_EMPTY],
  },
];

for (const { name, puzzle: build, expected, redundant } of uninformativeCases) {
  test(`V-CLUE-INFORMATIVE: ${name} staat als enige in uninformativeClues en V-CLUE-INFORMATIVE staat bij failed, naast V-MINIMAL`, () => {
    const puzzle = build();
    assert.deepEqual(validatePuzzle(puzzle), []);

    const result = verifyPuzzle(puzzle);
    assert.deepEqual(result.errors, []);
    assert.deepEqual(result.uninformativeClues, [expected]);
    assert.deepEqual(result.failed, ["V-CLUE-INFORMATIVE", "V-MINIMAL"]);
    assert.deepEqual(result.redundantClues, redundant);
    assert.ok(!result.notChecked.includes("V-CLUE-INFORMATIVE"));
    // De clue is altijd waar en verandert de oplossing dus niet.
    assert.equal(result.solutionCount, 1);
    assert.deepEqual(result.solution, UNIQUE_SOLUTION);
  });
}

// --- Een clue die op dit bord nooit waar is ---

test("V-CLUE-INFORMATIVE: 'stond naast een plant' op een bord zonder plant is nooit waar en dus wel informatief; V-SOLVABLE staat bij failed (R-CLUE-3, besluit V14)", () => {
  const puzzle = uniquePuzzle();
  addClue(puzzle, "Anna", { type: "C-BESIDE", object: "plant" });
  assert.deepEqual(validatePuzzle(puzzle), []);

  const result = verifyPuzzle(puzzle);
  assert.deepEqual(result.uninformativeClues, []);
  assert.ok(result.passed.includes("V-CLUE-INFORMATIVE"));
  assert.equal(result.solutionCount, 0);
  // Zonder oplossing lossen de denkstappen de puzzel ook niet op: V-LOGIC en V-DIFFICULTY falen (S-4).
  assert.deepEqual(result.failed, ["V-SOLVABLE", "V-UNIQUE", "V-KILLER", "V-LOGIC", "V-DIFFICULTY"]);
});

// --- Welke plaatsingen tellen als tegenvoorbeeld ---

test("V-CLUE-INFORMATIVE: de andere clues tellen niet: een clue die uit een andere clue volgt, is wel informatief", () => {
  // Anna staat in de bovenste rij, dus Bas niet (R-PLACE-1). Zonder de clue van Anna kan Bas er wel staan.
  const puzzle = uniquePuzzle();
  addClue(puzzle, "Bas", { type: "C-ROW", k: 0, negated: true });

  const result = verifyPuzzle(puzzle);
  assert.deepEqual(result.uninformativeClues, []);
  assert.ok(result.passed.includes("V-CLUE-INFORMATIVE"));
  assert.equal(result.solutionCount, 1);
});

test("V-CLUE-INFORMATIVE: twee clues die elkaar tegenspreken zijn allebei informatief, ook al heeft de puzzel geen oplossing (V-SOLVABLE)", () => {
  const result = verifyPuzzle(contradictoryPuzzle());
  assert.deepEqual(result.uninformativeClues, []);
  assert.deepEqual(result.failed, ["V-SOLVABLE", "V-UNIQUE", "V-KILLER", "V-LOGIC", "V-DIFFICULTY"]);
  assert.ok(result.passed.includes("V-CLUE-INFORMATIVE"));
});

test("V-CLUE-INFORMATIVE: een plaatsing op een blokkerende cel telt niet als tegenvoorbeeld: 'was niet in de hal' is niet-informatief als de hal vol staat (R-PLACE-4)", () => {
  const NOT_IN_HALL: SuspectClue = { type: "C-ROOM", room: "hal", negated: true };
  const open = uniquePuzzle();
  addClue(open, "Bas", NOT_IN_HALL);
  assert.deepEqual(verifyPuzzle(open).uninformativeClues, []);

  const full = uniquePuzzle([TABLE_ON_HALL]);
  addClue(full, "Bas", NOT_IN_HALL);
  assert.deepEqual(validatePuzzle(full), []);
  assert.deepEqual(verifyPuzzle(full).uninformativeClues, [
    { scope: "person", person: "Bas", index: 1 },
    { scope: "global", index: 0 },
  ]);
});

test("V-CLUE-INFORMATIVE: een plaatsing die de moordregel schendt, telt niet als tegenvoorbeeld: 'was in de bar' is niet-informatief als R-KILL-1 Bas in de bar dwingt", () => {
  // tiny2x2: van de vier plaatsingen voldoen alleen de twee met Bas en Iris op [0,1] en [1,0]
  // aan R-KILL-1. Bas staat dan in de bar, in rij 0 of in rij 1. Alleen met Bas in de keuken
  // op [0,0] is "was in de bar" onwaar, en dan staat Iris alleen.
  const puzzle = tiny2x2();
  addClue(puzzle, "Bas", { type: "C-ROOM", room: "bar" });
  assert.deepEqual(validatePuzzle(puzzle), []);

  const result = verifyPuzzle(puzzle);
  assert.deepEqual(result.uninformativeClues, [{ scope: "person", person: "Bas", index: 1 }]);
  // De clue is ook overbodig (V-MINIMAL): zonder hem is dit tiny2x2, die de denkstappen
  // oplossen. "Bovenste rij" is nodig: zonder die clue kan Bas ook op [1,0] staan.
  assert.deepEqual(result.failed, ["V-CLUE-INFORMATIVE", "V-MINIMAL"]);
  assert.deepEqual(result.redundantClues, [{ scope: "person", person: "Bas", index: 1 }]);
  assert.equal(result.solutionCount, 1);
});

// --- De moordregel van het slachtoffer ---

test("V-CLUE-INFORMATIVE: de moordregel R-KILL-1 van het slachtoffer staat nooit in uninformativeClues", () => {
  const withUninformative = uniquePuzzle([TABLE_ON_HALL]);
  addClue(withUninformative, "Anna", NOT_BESIDE_PLANT);
  const puzzles = [
    uniquePuzzle(),
    withUninformative,
    contradictoryPuzzle(),
    manySolutionsPuzzle(),
    killRulePuzzle(),
    unsolvable3x3(),
    tiny2x2(),
    columnRooms3x3(),
  ];
  for (const puzzle of puzzles) {
    const victim = puzzle.persons.find((person) => person.role === "victim");
    assert.ok(victim !== undefined);
    assert.deepEqual(victim.clues, [{ type: "R-KILL-1" }]);
    const { uninformativeClues } = verifyPuzzle(puzzle);
    assert.deepEqual(
      uninformativeClues.filter((ref) => ref.scope === "person" && ref.person === victim.name),
      [],
    );
  }
});

// --- Geen plaatsing die aan R-PLACE en R-KILL voldoet ---

test("V-CLUE-INFORMATIVE: is elke kamer van een 3×3-puzzel één volledige kolom, dan voldoet geen plaatsing aan R-KILL en staan alle clues van verdachten en alle globale clues in uninformativeClues", () => {
  const puzzle = columnRooms3x3();
  assert.deepEqual(validatePuzzle(puzzle), []);

  const result = verifyPuzzle(puzzle);
  assert.deepEqual(result.errors, []);
  assert.deepEqual(result.uninformativeClues, [
    { scope: "person", person: "Anna", index: 0 },
    { scope: "person", person: "Anna", index: 1 },
    { scope: "person", person: "Bas", index: 0 },
    { scope: "global", index: 0 },
    { scope: "global", index: 1 },
  ]);
  assert.equal(result.solutionCount, 0);
  assert.deepEqual(result.failed, [
    "V-SOLVABLE",
    "V-UNIQUE",
    "V-KILLER",
    "V-LOGIC",
    "V-CLUE-INFORMATIVE",
    "V-DIFFICULTY",
  ]);
});

// --- Los van het aantal oplossingen ---

test("V-CLUE-INFORMATIVE: ook bij een puzzel met meer dan één oplossing staat een niet-informatieve clue in uninformativeClues (V-UNIQUE)", () => {
  const puzzle = manySolutionsPuzzle();
  addClue(puzzle, "Bas", NOT_BESIDE_PLANT);
  assert.deepEqual(validatePuzzle(puzzle), []);

  const result = verifyPuzzle(puzzle);
  assert.equal(result.solutionCount, 2);
  assert.deepEqual(result.uninformativeClues, [{ scope: "person", person: "Bas", index: 1 }]);
  // Bij meer dan één oplossing lossen de denkstappen de puzzel niet op: V-LOGIC en V-DIFFICULTY falen (S-4).
  assert.deepEqual(result.failed, ["V-UNIQUE", "V-KILLER", "V-LOGIC", "V-CLUE-INFORMATIVE", "V-DIFFICULTY"]);
});

test("V-CLUE-INFORMATIVE: een puzzel met meer dan één oplossing en alleen informatieve clues heeft V-CLUE-INFORMATIVE bij passed (V-UNIQUE)", () => {
  const result = verifyPuzzle(manySolutionsPuzzle());
  assert.equal(result.solutionCount, 2);
  assert.deepEqual(result.uninformativeClues, []);
  assert.ok(result.passed.includes("V-CLUE-INFORMATIVE"));
});

// --- Volgorde en de andere velden van het resultaat ---

test("V-CLUE-INFORMATIVE: uninformativeClues staat in de volgorde van de puzzel: per persoon zijn clues, daarna de globale clues", () => {
  // De personen staan in de puzzel als Bas, Iris, Anna, Daan.
  const puzzle = uniquePuzzle([TABLE_ON_HALL]);
  addClue(puzzle, "Daan", NOT_BESIDE_PLANT);
  addClue(puzzle, "Bas", NOT_ON_SOFA);
  addClue(puzzle, "Bas", NOT_BESIDE_PLANT);
  addClue(puzzle, "Anna", NOT_ON_SOFA);
  assert.deepEqual(validatePuzzle(puzzle), []);

  assert.deepEqual(verifyPuzzle(puzzle).uninformativeClues, [
    { scope: "person", person: "Bas", index: 1 },
    { scope: "person", person: "Bas", index: 2 },
    { scope: "person", person: "Anna", index: 2 },
    { scope: "person", person: "Daan", index: 2 },
    { scope: "global", index: 0 },
  ]);
});

test("S-1: checkedPlacements telt de opsomming voor V-CLUE-INFORMATIVE niet mee: met een niet-informatieve clue erbij blijft het aantal gelijk", () => {
  // De clue is in elke plaatsing waar: de oplossingen en de volgorde waarin ze gevonden
  // worden, veranderen niet. Voor V-CLUE-INFORMATIVE loopt de verifier wel alle 576
  // plaatsingen langs, want een tegenvoorbeeld voor deze clue is er niet.
  const puzzle = manySolutionsPuzzle();
  addClue(puzzle, "Bas", NOT_BESIDE_PLANT);
  const { checkedPlacements } = verifyPuzzle(puzzle);
  assert.equal(checkedPlacements, verifyPuzzle(manySolutionsPuzzle()).checkedPlacements);
  assert.ok(checkedPlacements < 576, `checkedPlacements is ${checkedPlacements}`);
});

// --- Alleen bij een puzzel zonder validatiefouten ---

const notSearchedCases: Array<{ rule: string; breakPuzzle: (puzzle: Puzzle) => void }> = [
  {
    // Anna "was samen met Anna".
    rule: "R-CLUE-5",
    breakPuzzle: (puzzle) => addClue(puzzle, "Anna", { type: "C-WITH", person: "Anna" }),
  },
  {
    // Besluit V34: een ongeldige difficulty is geen structurele fout, maar de puzzel wordt niet doorzocht.
    rule: "D-1",
    breakPuzzle: (puzzle) => {
      (puzzle as { difficulty: string }).difficulty = "onmogelijk";
    },
  },
  {
    rule: "G-4",
    breakPuzzle: (puzzle) => {
      (puzzle as { roomGrid: unknown }).roomGrid = "geen lijst";
    },
  },
];

for (const { rule, breakPuzzle } of notSearchedCases) {
  test(`${rule}: een puzzel met een ${rule}-fout wordt niet op V-CLUE-INFORMATIVE gecontroleerd: uninformativeClues is leeg en V-CLUE-INFORMATIVE staat bij notChecked`, () => {
    // Zonder de fout staat de clue van Bas in uninformativeClues.
    const puzzle = uniquePuzzle();
    addClue(puzzle, "Bas", NOT_BESIDE_PLANT);
    assert.deepEqual(verifyPuzzle(puzzle).uninformativeClues, [{ scope: "person", person: "Bas", index: 1 }]);

    breakPuzzle(puzzle);
    const result = verifyPuzzle(puzzle);
    assert.deepEqual(
      result.errors.map((error) => error.rule),
      [rule],
    );
    assert.deepEqual(result.uninformativeClues, []);
    assert.ok(result.notChecked.includes("V-CLUE-INFORMATIVE"));
  });
}

// --- Algemeen ---

test("ALG: V-CLUE-INFORMATIVE staat bij failed precies als uninformativeClues niet leeg is, en elke eis staat in precies één lijst", () => {
  const withUninformative = uniquePuzzle();
  addClue(withUninformative, "Anna", NOT_BESIDE_PLANT);
  const puzzles = [
    uniquePuzzle(),
    withUninformative,
    uniquePuzzle([TABLE_ON_HALL]),
    contradictoryPuzzle(),
    manySolutionsPuzzle(),
    killRulePuzzle(),
    unsolvable3x3(),
    tiny2x2(),
    columnRooms3x3(),
  ];
  let failing = 0;
  for (const puzzle of puzzles) {
    const result = verifyPuzzle(puzzle);
    const uninformative = result.uninformativeClues.length > 0;
    assert.equal(result.failed.includes("V-CLUE-INFORMATIVE"), uninformative);
    assert.equal(result.passed.includes("V-CLUE-INFORMATIVE"), !uninformative);
    assert.deepEqual([...result.passed, ...result.failed, ...result.notChecked].sort(), [...REQUIREMENTS].sort());
    failing += uninformative ? 1 : 0;
  }
  assert.equal(failing, 3);
});

test("ALG: verifyPuzzle wijzigt een puzzel met een niet-informatieve clue niet en geeft twee keer hetzelfde resultaat", () => {
  const puzzle = uniquePuzzle([TABLE_ON_HALL]);
  addClue(puzzle, "Anna", NOT_BESIDE_PLANT);
  const before = structuredClone(puzzle);
  const first = verifyPuzzle(puzzle);
  assert.deepEqual(puzzle, before);
  assert.deepEqual(verifyPuzzle(puzzle), first);
});
