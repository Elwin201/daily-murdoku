import { test } from "node:test";
import assert from "node:assert/strict";
import { validateSolution } from "../model/solution.js";
import { validatePuzzle } from "../model/validate-puzzle.js";
import { cellCluesPuzzle, cellCluesSolution } from "./cell-clues-fixture.js";
import { holds, type CellClue } from "./holds.js";

// De plattegrond en de plaatsen van de personen staan getekend in cell-clues-fixture.ts.
const puzzle = cellCluesPuzzle();
const solution = cellCluesSolution();

test("ALG: de fixture voor de clues over de eigen cel is een geldige puzzel met een geldige oplossing", () => {
  assert.deepEqual(validatePuzzle(puzzle), []);
  assert.deepEqual(validateSolution(puzzle, solution), []);
});

// ---------------------------------------------------------------------------
// Waar en onwaar per clue-type (§4.2), en de ontkende vorm (R-CLUE-4)
// ---------------------------------------------------------------------------

interface Case {
  /** De clue in de gewone vorm. */
  clue: CellClue;
  /** De parameter van de clue zoals hij in de testnaam komt, bijvoorbeeld "keuken" of "k=0"; leeg als het type er geen heeft. */
  parameter: string;
  owner: string;
  /** Waar de persoon staat, bijvoorbeeld "in de keuken staat". */
  situation: string;
  expected: boolean;
}

const cases: Case[] = [
  // C-ROOM: room(p) = K
  { clue: { type: "C-ROOM", room: "keuken" }, parameter: "keuken", owner: "Bas", situation: "in de keuken staat", expected: true },
  { clue: { type: "C-ROOM", room: "keuken" }, parameter: "keuken", owner: "Eva", situation: "in de bar staat", expected: false },
  { clue: { type: "C-ROOM", room: "woonkamer" }, parameter: "woonkamer", owner: "Tim", situation: "in de woonkamer staat, direct onder het washok", expected: true },

  // C-ON: object(cel(p)) = O
  { clue: { type: "C-ON", object: "armchair" }, parameter: "armchair", owner: "Tim", situation: "op een armchair staat", expected: true },
  { clue: { type: "C-ON", object: "armchair" }, parameter: "armchair", owner: "Eva", situation: "op een lege cel staat", expected: false },
  { clue: { type: "C-ON", object: "armchair" }, parameter: "armchair", owner: "Lotte", situation: "op een chair staat", expected: false },
  { clue: { type: "C-ON", object: "rug" }, parameter: "rug", owner: "Daan", situation: "op de tweede cel van een rug van 2 cellen staat", expected: true },

  // C-BESIDE: ∃ cel b naast cel(p) met object(b) = O
  { clue: { type: "C-BESIDE", object: "plant" }, parameter: "plant", owner: "Eva", situation: "een orthogonale buur in dezelfde kamer met een plant heeft", expected: true },
  { clue: { type: "C-BESIDE", object: "plant" }, parameter: "plant", owner: "Tim", situation: "een plant orthogonaal achter een muur heeft", expected: false },
  { clue: { type: "C-BESIDE", object: "plant" }, parameter: "plant", owner: "Daan", situation: "alleen diagonaal een plant heeft", expected: false },
  { clue: { type: "C-BESIDE", object: "chair" }, parameter: "chair", owner: "Lotte", situation: "zelf op een chair staat, zonder chair ernaast", expected: false },
  { clue: { type: "C-BESIDE", object: "table" }, parameter: "table", owner: "Bas", situation: "naast één cel van een table van 2 cellen staat", expected: true },
  { clue: { type: "C-BESIDE", object: "cabinet" }, parameter: "cabinet", owner: "Lotte", situation: "links een cabinet heeft", expected: true },
  { clue: { type: "C-BESIDE", object: "cabinet" }, parameter: "cabinet", owner: "Tim", situation: "onder zich een cabinet heeft", expected: true },
  { clue: { type: "C-BESIDE", object: "armchair" }, parameter: "armchair", owner: "Lotte", situation: "alleen diagonaal een armchair heeft", expected: false },

  // C-ROW en C-COL: rij(p) = k, kol(p) = k
  { clue: { type: "C-ROW", k: 0 }, parameter: "k=0", owner: "Bas", situation: "in rij 0 staat", expected: true },
  { clue: { type: "C-ROW", k: 5 }, parameter: "k=5", owner: "Daan", situation: "in rij 5 staat", expected: true },
  { clue: { type: "C-ROW", k: 0 }, parameter: "k=0", owner: "Eva", situation: "in rij 1 staat", expected: false },
  { clue: { type: "C-ROW", k: 5 }, parameter: "k=5", owner: "Eva", situation: "in rij 1 en kolom 5 staat", expected: false },
  { clue: { type: "C-COL", k: 0 }, parameter: "k=0", owner: "Bas", situation: "in kolom 0 staat", expected: true },
  { clue: { type: "C-COL", k: 0 }, parameter: "k=0", owner: "Eva", situation: "in kolom 5 staat", expected: false },
  { clue: { type: "C-COL", k: 5 }, parameter: "k=5", owner: "Eva", situation: "in rij 1 en kolom 5 staat", expected: true },
  { clue: { type: "C-COL", k: 5 }, parameter: "k=5", owner: "Daan", situation: "in rij 5 en kolom 4 staat", expected: false },

  // C-ROOM-CORNER: cel(p) is een hoek van room(p)
  { clue: { type: "C-ROOM-CORNER" }, parameter: "", owner: "Bas", situation: "op een hoek van zijn kamer staat", expected: true },
  { clue: { type: "C-ROOM-CORNER" }, parameter: "", owner: "Tim", situation: "midden langs een muur staat", expected: false },
  { clue: { type: "C-ROOM-CORNER" }, parameter: "", owner: "Lotte", situation: "midden in de kamer naast een cabinet staat", expected: false },
];

const truth = (value: boolean): string => (value ? "waar" : "onwaar");

for (const { clue, parameter, owner, situation, expected } of cases) {
  const who = `voor ${owner}, die ${situation}`;

  test(`${clue.type}: ${parameter === "" ? "de clue" : parameter} is ${truth(expected)} ${who}`, () => {
    assert.equal(holds(clue, owner, puzzle, solution), expected);
  });

  test(`R-CLUE-4: ${`${clue.type} ${parameter}`.trim()} ontkend is ${truth(!expected)} ${who}`, () => {
    assert.equal(holds({ ...clue, negated: true }, owner, puzzle, solution), !expected);
  });
}

test("R-CLUE-4: negated: false is de gewone vorm, voor elke regel uit de tabel", () => {
  for (const { clue, owner, expected } of cases) {
    assert.equal(holds({ ...clue, negated: false }, owner, puzzle, solution), expected, `${clue.type} voor ${owner}`);
  }
});

// ---------------------------------------------------------------------------
// C-BESIDE letterlijk volgens de formele definitie
// ---------------------------------------------------------------------------

test("C-BESIDE: wie op één cel van een rug van 2 cellen staat, heeft de andere cel ernaast: waar", () => {
  // Daan staat op [5,4]; [5,3] ligt naast hem en object([5,3]) = rug. De formele definitie
  // (∃ cel b naast cel(p) met object(b) = O) kijkt naar het type, niet naar de instantie.
  assert.equal(holds({ type: "C-BESIDE", object: "rug" }, "Daan", puzzle, solution), true);
  assert.equal(holds({ type: "C-BESIDE", object: "rug", negated: true }, "Daan", puzzle, solution), false);
});

// ---------------------------------------------------------------------------
// Algemene eigenschappen
// ---------------------------------------------------------------------------

test("ALG: holds wijzigt de clue, de puzzel en de oplossing niet", () => {
  const usedPuzzle = cellCluesPuzzle();
  const usedSolution = cellCluesSolution();
  for (const { clue, owner } of cases) {
    const negated: CellClue = { ...clue, negated: true };
    const copies = [structuredClone(clue), structuredClone(negated)];
    holds(clue, owner, usedPuzzle, usedSolution);
    holds(negated, owner, usedPuzzle, usedSolution);
    assert.deepEqual([clue, negated], copies);
  }
  assert.deepEqual(usedPuzzle, cellCluesPuzzle());
  assert.deepEqual(usedSolution, cellCluesSolution());
});

test("ALG: holds gooit een fout voor een persoon zonder cel in de oplossing", () => {
  assert.throws(() => holds({ type: "C-ROW", k: 0 }, "Zoë", puzzle, solution), /Zoë/);
  // Een naam die toevallig op het prototype van een object staat, is geen plaatsing.
  assert.throws(() => holds({ type: "C-ROW", k: 0, negated: true }, "constructor", puzzle, solution), /constructor/);
});
