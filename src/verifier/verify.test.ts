import { test } from "node:test";
import assert from "node:assert/strict";
import { failingClues } from "../clues/failing-clues.js";
import { readFixture } from "../model/fixture-loader.js";
import { parsePuzzle, type Puzzle } from "../model/puzzle.js";
import { parseSolution, serializeSolution, validateSolution } from "../model/solution.js";
import { validatePuzzle } from "../model/validate-puzzle.js";
import {
  THREE_CLUES_SOLUTION,
  TWO_CLUES_SOLUTION,
  threeCluesPuzzle,
  twoCluesPuzzle,
} from "./deduce-puzzles-fixture.js";
import {
  KILL_RULE_SOLUTION,
  TINY_SOLUTION,
  UNIQUE_KILLER,
  UNIQUE_SOLUTION,
  contradictoryPuzzle,
  killRulePuzzle,
  manySolutionsPuzzle,
  minimalPuzzle,
  tiny2x2,
  uniquePuzzle,
  unsolvable3x3,
} from "./small-puzzles-fixture.js";
import { REQUIREMENTS, verifyPuzzle, type Requirement } from "./verify.js";

// De puzzels staan getekend in small-puzzles-fixture.ts, met de redenering waarom ze zoveel
// oplossingen hebben.

/** De eisen die de verifier met de denkstappen van §6.2 beoordeelt, bij `makkelijk` (S-4). */
const DEDUCED: Requirement[] = ["V-LOGIC", "V-DIFFICULTY"];
const STRUCTURAL: Requirement[] = ["V-STRUCT", "V-CLUE-WELLFORMED", "V-CLUE-PER-PERSON", "V-CLUE-NO-REVEAL"];

// --- Precies één oplossing ---

test("V-UNIQUE: een 4×4-puzzel met precies één oplossing geeft solutionCount 1, de bekende oplossing en de bekende moordenaar", () => {
  const result = verifyPuzzle(uniquePuzzle());
  assert.deepEqual(result.errors, []);
  assert.equal(result.solutionCount, 1);
  assert.deepEqual(result.solution, UNIQUE_SOLUTION);
  assert.equal(result.killer, UNIQUE_KILLER);
});

test("V-KILLER: bij precies één oplossing die de denkstappen met twee clues vinden en zonder overbodige clue staan alle 12 eisen bij passed (V-LOGIC, V-MINIMAL, V-DIFFICULTY, S-4)", () => {
  // minimalPuzzle is uniquePuzzle zonder zijn overbodige globale clue, met dezelfde oplossing.
  const result = verifyPuzzle(minimalPuzzle());
  assert.deepEqual(result.errors, []);
  assert.equal(result.solutionCount, 1);
  assert.deepEqual(result.solution, UNIQUE_SOLUTION);
  assert.equal(result.killer, UNIQUE_KILLER);
  assert.deepEqual(result.passed, [...REQUIREMENTS]);
  assert.deepEqual(result.failed, []);
  assert.deepEqual(result.notChecked, []);
  assert.deepEqual(result.redundantClues, []);
});

test("V-MINIMAL: uniquePuzzle haalt elke eis behalve V-MINIMAL: zijn globale clue 'niemand was in de hal' is overbodig (besluit V25, S-4)", () => {
  const result = verifyPuzzle(uniquePuzzle());
  assert.deepEqual(result.passed, [
    "V-STRUCT",
    "V-SOLVABLE",
    "V-UNIQUE",
    "V-KILLER",
    "V-LOGIC",
    "V-CLUE-TRUE",
    "V-CLUE-WELLFORMED",
    "V-CLUE-PER-PERSON",
    "V-CLUE-NO-REVEAL",
    "V-CLUE-INFORMATIVE",
    "V-DIFFICULTY",
  ]);
  assert.deepEqual(result.failed, ["V-MINIMAL"]);
  assert.deepEqual(result.redundantClues, [{ scope: "global", index: 0 }]);
});

test("V-CLUE-TRUE: failingClues geeft voor de gevonden oplossing een lege lijst (R-CLUE-1)", () => {
  const puzzle = uniquePuzzle();
  const { solution } = verifyPuzzle(puzzle);
  assert.ok(solution !== undefined);
  assert.deepEqual(failingClues(puzzle, solution), []);
});

test("V-MINIMAL: het oordeel over een geldige makkelijk-puzzel die de denkstappen oplossen, laat geen eis ongecontroleerd: ook V-MINIMAL is beoordeeld (S-4, besluit V36)", () => {
  assert.deepEqual(verifyPuzzle(uniquePuzzle()).notChecked, []);
  assert.deepEqual(verifyPuzzle(minimalPuzzle()).notChecked, []);
});

test("S-3: de gevonden oplossing komt door validateSolution en overleeft serialiseren en inlezen ongewijzigd", () => {
  const puzzle = uniquePuzzle();
  const { solution } = verifyPuzzle(puzzle);
  assert.ok(solution !== undefined);
  assert.deepEqual(validateSolution(puzzle, solution), []);
  assert.deepEqual(parseSolution(serializeSolution(solution)), { ok: true, value: solution });
});

// --- De denkstappen: V-LOGIC en V-DIFFICULTY voor makkelijk (S-4) ---
// De puzzels staan getekend in deduce-puzzles-fixture.ts, met de denkstappen uitgewerkt.

test("V-DIFFICULTY: een makkelijk-puzzel die een denkstap met precies twee clues vraagt, haalt V-LOGIC en V-DIFFICULTY, en V-MINIMAL: geen van zijn clues is overbodig (D-3, S-4)", () => {
  const result = verifyPuzzle(twoCluesPuzzle());
  assert.deepEqual(result.errors, []);
  assert.equal(result.solutionCount, 1);
  assert.deepEqual(result.solution, TWO_CLUES_SOLUTION);
  assert.deepEqual(result.failed, []);
  assert.deepEqual(result.notChecked, []);
  assert.deepEqual(result.passed, [...REQUIREMENTS]);
  assert.deepEqual(result.redundantClues, []);
});

test("V-DIFFICULTY: een makkelijk-puzzel met één oplossing die een denkstap met drie clues vraagt, haalt V-LOGIC en V-DIFFICULTY niet; V-SOLVABLE, V-UNIQUE en V-KILLER wel (D-3, S-4)", () => {
  const result = verifyPuzzle(threeCluesPuzzle());
  assert.deepEqual(result.errors, []);
  assert.equal(result.solutionCount, 1);
  assert.deepEqual(result.solution, THREE_CLUES_SOLUTION);
  assert.equal(result.killer, "Bas");
  assert.deepEqual(result.failed, ["V-LOGIC", "V-DIFFICULTY"]);
  assert.deepEqual(result.passed, [
    "V-STRUCT",
    "V-SOLVABLE",
    "V-UNIQUE",
    "V-KILLER",
    "V-CLUE-TRUE",
    "V-CLUE-WELLFORMED",
    "V-CLUE-PER-PERSON",
    "V-CLUE-NO-REVEAL",
    "V-CLUE-INFORMATIVE",
  ]);
  // Zonder gehaalde V-DIFFICULTY wordt V-MINIMAL niet beoordeeld (besluit V36).
  assert.deepEqual(result.notChecked, ["V-MINIMAL"]);
  assert.deepEqual(result.redundantClues, []);
});

for (const difficulty of ["gemiddeld", "moeilijk"] as const) {
  test(`S-4: bij difficulty "${difficulty}" staan V-LOGIC, V-MINIMAL en V-DIFFICULTY bij notChecked, ook als de denkstappen met twee clues de puzzel niet oplossen (besluit V36)`, () => {
    for (const puzzle of [uniquePuzzle(), threeCluesPuzzle()]) {
      const easy = verifyPuzzle(puzzle);
      puzzle.difficulty = difficulty;
      const result = verifyPuzzle(puzzle);
      assert.deepEqual(result.errors, []);
      assert.deepEqual(result.notChecked, ["V-LOGIC", "V-MINIMAL", "V-DIFFICULTY"]);
      assert.deepEqual(result.failed, []);
      // Ook de overbodige globale clue van uniquePuzzle wordt bij deze graad niet gemeld.
      assert.deepEqual(result.redundantClues, []);
      // De doorzoeking staat los van de graad: dezelfde oplossing en moordenaar als bij makkelijk.
      assert.equal(result.solutionCount, 1);
      assert.deepEqual(result.solution, easy.solution);
      assert.equal(result.killer, easy.killer);
      assert.equal(result.checkedPlacements, easy.checkedPlacements);
    }
  });
}

// --- Geen oplossing ---

test("V-SOLVABLE: een verdachte met C-ROOM keuken én C-ROOM keuken ontkend geeft solutionCount 0, zonder oplossing en moordenaar", () => {
  const puzzle = contradictoryPuzzle();
  assert.deepEqual(validatePuzzle(puzzle), []);
  const result = verifyPuzzle(puzzle);
  assert.deepEqual(result.errors, []);
  assert.equal(result.solutionCount, 0);
  assert.equal(result.solution, undefined);
  assert.equal(result.killer, undefined);
});

test("V-SOLVABLE: zonder oplossing staan V-SOLVABLE, V-UNIQUE, V-KILLER, V-LOGIC en V-DIFFICULTY bij failed en V-CLUE-TRUE bij notChecked", () => {
  const result = verifyPuzzle(contradictoryPuzzle());
  // Zonder oplossing lossen de denkstappen de puzzel ook niet op (§6.2): V-LOGIC en V-DIFFICULTY falen.
  assert.deepEqual(result.failed, ["V-SOLVABLE", "V-UNIQUE", "V-KILLER", "V-LOGIC", "V-DIFFICULTY"]);
  assert.deepEqual(result.notChecked, ["V-CLUE-TRUE", "V-MINIMAL"]);
  assert.deepEqual(result.passed, [...STRUCTURAL, "V-CLUE-INFORMATIVE"]);
});

test("V-SOLVABLE: de globale clues tellen mee: is 'niemand was in de garage' onwaar in de enige plaatsing die de andere clues haalt, dan is solutionCount 0", () => {
  // De clues van de verdachten en de moordregel laten alleen UNIQUE_SOLUTION over, met Iris en
  // Daan in de garage. Met "niemand was in de hal" is dat de oplossing; met de garage niet.
  const puzzle = uniquePuzzle();
  assert.deepEqual(puzzle.globalClues, [{ type: "G-EMPTY-ROOM", room: "hal" }]);
  puzzle.globalClues = [{ type: "G-EMPTY-ROOM", room: "garage" }];
  assert.deepEqual(validatePuzzle(puzzle), []);

  const result = verifyPuzzle(puzzle);
  assert.equal(result.solutionCount, 0);
  assert.equal(result.checkedPlacements, 576);
  assert.deepEqual(result.failed, ["V-SOLVABLE", "V-UNIQUE", "V-KILLER", "V-LOGIC", "V-DIFFICULTY"]);
});

test("V-SOLVABLE: bij twee globale clues beslist ook de tweede: 'niemand in de hal' is waar en 'niemand in de garage' onwaar, dus solutionCount 0", () => {
  // In de enige plaatsing die de clues van de verdachten haalt (UNIQUE_SOLUTION) staan Iris en
  // Daan in de garage en niemand in de hal: de eerste globale clue is waar, de tweede onwaar.
  const puzzle = uniquePuzzle();
  puzzle.globalClues = [
    { type: "G-EMPTY-ROOM", room: "hal" },
    { type: "G-EMPTY-ROOM", room: "garage" },
  ];
  assert.deepEqual(validatePuzzle(puzzle), []);

  const result = verifyPuzzle(puzzle);
  assert.equal(result.solutionCount, 0);
  assert.deepEqual(result.failed, ["V-SOLVABLE", "V-UNIQUE", "V-KILLER", "V-LOGIC", "V-DIFFICULTY"]);
});

test("S-1: een 4×4-puzzel zonder objecten en zonder oplossing controleert alle (4!)² = 576 volledige plaatsingen", () => {
  assert.equal(verifyPuzzle(contradictoryPuzzle()).checkedPlacements, 576);
});

test("S-1: een 3×3-puzzel zonder objecten en zonder oplossing controleert alle (3!)² = 36 volledige plaatsingen, zonder snoeien met clues (R-GRID-2)", () => {
  const result = verifyPuzzle(unsolvable3x3());
  assert.deepEqual(result.errors, []);
  assert.equal(result.solutionCount, 0);
  assert.equal(result.checkedPlacements, 36);
});

test("S-1: fixture all-clue-types-6x6 met 32 clues en zonder oplossing controleert alle 330 × 6! = 237.600 volledige plaatsingen", () => {
  // Blokkerend zijn de tafel op [0,0] en [0,1], de piano op [3,4] en de plant op [5,0]. Van de
  // 6! = 720 manieren om zes cellen te kiezen met één per rij en kolom gebruiken er 4 × 5! = 480
  // een gegeven blokkerende cel, 4 × 4! = 96 een paar ervan (vier paren delen geen rij of
  // kolom) en 3! = 6 het enige drietal [0,1], [3,4], [5,0]: 720 − 480 + 96 − 6 = 330. Elke
  // keuze verdeelt de zes personen op 6! manieren. "Niemand was in de keuken" staat er ook
  // ontkend, dus geen plaatsing is een oplossing en de verifier stopt nergens eerder.
  //
  // Elk van de 31 clues van verdachten en globale clues is op dit bord in een plaatsing die
  // aan R-PLACE en R-KILL voldoet onwaar te maken: de bank, de stoel, de piano en de plant
  // staan er, en elke kamer kan leeg, alleen of met meer personen bezet zijn.
  const parsed = parsePuzzle(readFixture("all-clue-types-6x6.puzzle.json"));
  assert.ok(parsed.ok);
  const puzzle = parsed.value;
  assert.equal(puzzle.persons.flatMap((person) => person.clues).length + puzzle.globalClues.length, 32);

  assert.deepEqual(verifyPuzzle(puzzle), {
    errors: [],
    solutionCount: 0,
    checkedPlacements: 237_600,
    uninformativeClues: [],
    redundantClues: [],
    passed: [...STRUCTURAL, "V-CLUE-INFORMATIVE"],
    failed: ["V-SOLVABLE", "V-UNIQUE", "V-KILLER", "V-LOGIC", "V-DIFFICULTY"],
    notChecked: ["V-CLUE-TRUE", "V-MINIMAL"],
  });
});

// --- Meer dan één oplossing ---

test("V-UNIQUE: een puzzel met acht oplossingen geeft solutionCount 2, zonder oplossing en moordenaar", () => {
  const result = verifyPuzzle(manySolutionsPuzzle());
  assert.deepEqual(result.errors, []);
  assert.equal(result.solutionCount, 2);
  assert.equal(result.solution, undefined);
  assert.equal(result.killer, undefined);
});

test("V-UNIQUE: bij meer dan één oplossing staan V-UNIQUE, V-KILLER, V-LOGIC en V-DIFFICULTY bij failed, V-SOLVABLE bij passed en V-CLUE-TRUE bij notChecked", () => {
  const result = verifyPuzzle(manySolutionsPuzzle());
  // Bij meer dan één oplossing houdt iemand na de denkstappen meer dan één cel (§6.2).
  assert.deepEqual(result.failed, ["V-UNIQUE", "V-KILLER", "V-LOGIC", "V-DIFFICULTY"]);
  assert.deepEqual(result.passed, [
    "V-STRUCT",
    "V-SOLVABLE",
    "V-CLUE-WELLFORMED",
    "V-CLUE-PER-PERSON",
    "V-CLUE-NO-REVEAL",
    "V-CLUE-INFORMATIVE",
  ]);
  assert.deepEqual(result.notChecked, ["V-CLUE-TRUE", "V-MINIMAL"]);
});

test("S-1: de verifier stopt bij de tweede oplossing: checkedPlacements is kleiner dan (4!)² = 576", () => {
  const { checkedPlacements } = verifyPuzzle(manySolutionsPuzzle());
  assert.ok(checkedPlacements >= 2, `checkedPlacements is ${checkedPlacements}`);
  assert.ok(checkedPlacements < 576, `checkedPlacements is ${checkedPlacements}`);
});

// --- De moordregel en blokkerende cellen ---

test("R-KILL-1: van twee plaatsingen die alle verdachtenclues waar maken, telt alleen die met precies 2 personen in de kamer van het slachtoffer (S-1)", () => {
  const result = verifyPuzzle(killRulePuzzle());
  assert.deepEqual(result.errors, []);
  assert.equal(result.solutionCount, 1);
  assert.deepEqual(result.solution, KILL_RULE_SOLUTION);
  assert.equal(result.killer, "Daan");
});

test("R-PLACE-4: staat er een piano op een cel van de enige oplossing, dan is solutionCount 0 (R-OBJ-1, S-1)", () => {
  // Bas staat in de enige oplossing op [1,0].
  const puzzle = uniquePuzzle([{ type: "piano", cells: [[1, 0]] }]);
  const result = verifyPuzzle(puzzle);
  assert.deepEqual(result.errors, []);
  assert.equal(result.solutionCount, 0);
  assert.deepEqual(result.failed, ["V-SOLVABLE", "V-UNIQUE", "V-KILLER", "V-LOGIC", "V-DIFFICULTY"]);
});

test("R-PLACE-4: geen enkele volledige plaatsing gebruikt de cel met de piano: 576 − 4 × (3!)² = 432 plaatsingen (S-1)", () => {
  // Van de 576 plaatsingen zetten er 4 × 36 een van de vier personen op [1,0]: de andere drie
  // staan dan op het 3×3-raster dat overblijft.
  const puzzle = uniquePuzzle([{ type: "piano", cells: [[1, 0]] }]);
  assert.equal(verifyPuzzle(puzzle).checkedPlacements, 432);
});

test("R-OBJ-2: staat er een stoel op die cel, dan blijft de oplossing staan", () => {
  const result = verifyPuzzle(uniquePuzzle([{ type: "chair", cells: [[1, 0]] }]));
  assert.equal(result.solutionCount, 1);
  assert.deepEqual(result.solution, UNIQUE_SOLUTION);
  assert.equal(result.checkedPlacements, 576);
});

// --- Andere rastergroottes ---

test("R-GRID-2: de verifier lost ook een 2×2-puzzel op, met (2!)² = 4 volledige plaatsingen", () => {
  const result = verifyPuzzle(tiny2x2());
  assert.deepEqual(result.errors, []);
  assert.equal(result.solutionCount, 1);
  assert.deepEqual(result.solution, TINY_SOLUTION);
  assert.equal(result.killer, "Bas");
  assert.equal(result.checkedPlacements, 4);
});

// --- Structureel ongeldig: niet doorzocht (S-2, besluit V21) ---

const invalidCases: Array<{ rule: string; requirement: Requirement; breakPuzzle: (puzzle: Puzzle) => void }> = [
  {
    // [3,3] hoort bij de keuken, die daardoor uit twee losse stukken bestaat.
    rule: "R-ROOM-2",
    requirement: "V-STRUCT",
    breakPuzzle: (puzzle) => {
      const row = puzzle.roomGrid[3];
      assert.ok(row !== undefined);
      row[3] = "keuken";
    },
  },
  {
    // Anna "was samen met Anna".
    rule: "R-CLUE-5",
    requirement: "V-CLUE-WELLFORMED",
    breakPuzzle: (puzzle) => {
      puzzle.persons[2]?.clues.push({ type: "C-WITH", person: "Anna" });
    },
  },
  {
    // Anna "was samen met een vrouw": behalve Anna is alleen het slachtoffer Iris een vrouw.
    rule: "R-CLUE-9",
    requirement: "V-CLUE-NO-REVEAL",
    breakPuzzle: (puzzle) => {
      puzzle.persons[2]?.clues.push({ type: "C-WITH-GENDER", gender: "v" });
    },
  },
];

for (const { rule, requirement, breakPuzzle } of invalidCases) {
  test(`${rule}: een puzzel die ${rule} schendt, wordt niet doorzocht: fout in errors, checkedPlacements 0 en ${requirement} bij failed`, () => {
    const puzzle = uniquePuzzle();
    assert.equal(puzzle.persons[2]?.name, "Anna");
    breakPuzzle(puzzle);

    const result = verifyPuzzle(puzzle);
    assert.deepEqual(
      result.errors.map((error) => [error.rule, error.requirement]),
      [[rule, requirement]],
    );
    assert.equal(result.checkedPlacements, 0);
    assert.equal(result.solutionCount, 0);
    assert.equal(result.solution, undefined);
    assert.equal(result.killer, undefined);
    assert.deepEqual(result.failed, [requirement]);
    assert.deepEqual(
      result.passed,
      STRUCTURAL.filter((id) => id !== requirement),
    );
    assert.deepEqual(result.notChecked, [
      "V-SOLVABLE",
      "V-UNIQUE",
      "V-KILLER",
      "V-LOGIC",
      "V-CLUE-TRUE",
      "V-CLUE-INFORMATIVE",
      "V-MINIMAL",
      "V-DIFFICULTY",
    ]);
  });
}

// Besluit van de product owner bij PR #30: een D-1-fout zet V-DIFFICULTY bij failed. Zonder
// geldige difficulty is er geen niveau waarop de puzzel oplosbaar kan zijn (§5, V-DIFFICULTY).
const invalidDifficulties: Array<{ name: string; difficulty: string | undefined }> = [
  { name: "een onbekende difficulty", difficulty: "onmogelijk" },
  { name: "een ontbrekende difficulty", difficulty: undefined },
];

for (const { name, difficulty } of invalidDifficulties) {
  test(`D-1: een puzzel met ${name} wordt niet doorzocht: V-DIFFICULTY bij failed, de structurele eisen bij passed`, () => {
    const puzzle = uniquePuzzle();
    (puzzle as { difficulty: string | undefined }).difficulty = difficulty;
    const result = verifyPuzzle(puzzle);
    assert.deepEqual(
      result.errors.map((error) => error.rule),
      ["D-1"],
    );
    assert.equal(result.checkedPlacements, 0);
    assert.equal(result.solutionCount, 0);
    assert.equal(result.solution, undefined);
    assert.equal(result.killer, undefined);
    assert.deepEqual(result.passed, STRUCTURAL);
    assert.deepEqual(result.failed, ["V-DIFFICULTY"]);
    assert.deepEqual(result.notChecked, [
      "V-SOLVABLE",
      "V-UNIQUE",
      "V-KILLER",
      "V-LOGIC",
      "V-CLUE-TRUE",
      "V-CLUE-INFORMATIVE",
      "V-MINIMAL",
    ]);
  });
}

test("D-1: een onbekende difficulty naast een R-CLUE-5-fout zet V-CLUE-WELLFORMED en V-DIFFICULTY bij failed, in de volgorde van de spec", () => {
  const puzzle = uniquePuzzle();
  assert.equal(puzzle.persons[2]?.name, "Anna");
  puzzle.persons[2]?.clues.push({ type: "C-WITH", person: "Anna" });
  (puzzle as { difficulty: string }).difficulty = "onmogelijk";
  const result = verifyPuzzle(puzzle);
  assert.deepEqual(
    result.errors.map((error) => error.rule),
    ["D-1", "R-CLUE-5"],
  );
  assert.equal(result.checkedPlacements, 0);
  assert.deepEqual(result.failed, ["V-CLUE-WELLFORMED", "V-DIFFICULTY"]);
  assert.deepEqual(
    result.passed,
    STRUCTURAL.filter((id) => id !== "V-CLUE-WELLFORMED"),
  );
});

test("G-4: een puzzel die niet de vorm van het formaat heeft, wordt niet doorzocht en niets is gecontroleerd", () => {
  const puzzle = uniquePuzzle();
  (puzzle as { roomGrid: unknown }).roomGrid = "geen lijst";
  const result = verifyPuzzle(puzzle);
  assert.deepEqual(
    result.errors.map((error) => error.rule),
    ["G-4"],
  );
  assert.equal(result.checkedPlacements, 0);
  assert.equal(result.solutionCount, 0);
  assert.deepEqual(result.passed, []);
  assert.deepEqual(result.failed, []);
  assert.deepEqual(result.notChecked, [...REQUIREMENTS]);
});

// --- Algemeen ---

test("ALG: elke V-eis uit spec §5 staat in precies één van passed, failed en notChecked, in de volgorde van de spec", () => {
  // Per puzzel waar V-MINIMAL staat. uniquePuzzle heeft een overbodige globale clue; bij
  // minimalPuzzle en killRulePuzzle is elke clue die weg mag, nodig voor de uniciteit; de
  // andere drie hebben geen unieke oplossing en halen V-DIFFICULTY dus niet (besluit V36).
  const puzzles: Array<[Puzzle, "passed" | "failed" | "notChecked"]> = [
    [uniquePuzzle(), "failed"],
    [minimalPuzzle(), "passed"],
    [contradictoryPuzzle(), "notChecked"],
    [manySolutionsPuzzle(), "notChecked"],
    [killRulePuzzle(), "passed"],
    [unsolvable3x3(), "notChecked"],
  ];
  for (const [puzzle, minimal] of puzzles) {
    const result = verifyPuzzle(puzzle);
    const { passed, failed, notChecked } = result;
    const order = (id: Requirement): number => REQUIREMENTS.indexOf(id);
    assert.deepEqual(
      [...passed, ...failed, ...notChecked].sort((a, b) => order(a) - order(b)),
      [...REQUIREMENTS],
    );
    for (const list of [passed, failed, notChecked]) {
      assert.deepEqual(
        list,
        [...list].sort((a, b) => order(a) - order(b)),
      );
    }
    // V-LOGIC en V-DIFFICULTY zijn bij een geldige makkelijk-puzzel altijd beoordeeld, met
    // hetzelfde oordeel. V-MINIMAL is beoordeeld precies als V-DIFFICULTY gehaald is, en
    // gehaald precies als er geen overbodige clue is (S-4, besluit V36).
    assert.ok(DEDUCED.every((id) => passed.includes(id)) || DEDUCED.every((id) => failed.includes(id)));
    assert.ok(result[minimal].includes("V-MINIMAL"), `V-MINIMAL staat niet bij ${minimal}`);
    assert.equal(notChecked.includes("V-MINIMAL"), !passed.includes("V-DIFFICULTY"));
    assert.equal(failed.includes("V-MINIMAL"), result.redundantClues.length > 0);
  }
});

test("ALG: verifyPuzzle wijzigt de puzzel niet", () => {
  for (const puzzle of [uniquePuzzle(), manySolutionsPuzzle()]) {
    const before = structuredClone(puzzle);
    verifyPuzzle(puzzle);
    assert.deepEqual(puzzle, before);
  }
});

test("ALG: twee keer verifiëren geeft twee keer hetzelfde resultaat", () => {
  const puzzle = uniquePuzzle();
  assert.deepEqual(verifyPuzzle(puzzle), verifyPuzzle(puzzle));
});
