import { test } from "node:test";
import assert from "node:assert/strict";
import type { Puzzle } from "../model/puzzle.js";
import type { Solution } from "../model/solution.js";
import { validatePuzzle } from "../model/validate-puzzle.js";
import { failingClues, type ClueRef } from "./failing-clues.js";
import {
  fullSolution,
  globalCluesPuzzle,
  knownSolution,
  otherKillerSolution,
  swappedSolution,
  victimAloneSolution,
} from "./global-clues-fixture.js";

// De plattegrond, de clues en de vijf oplossingen staan getekend in global-clues-fixture.ts.
const puzzle = globalCluesPuzzle();

test("V-CLUE-TRUE: in de bekende oplossing van de handgemaakte puzzel is de lijst met onware clues leeg", () => {
  assert.deepEqual(failingClues(puzzle, knownSolution()), []);
});

test("V-CLUE-TRUE: zijn Anna en Tim van kolom geruild, dan bevat de lijst precies de tweede clue van Anna (C-COL)", () => {
  // Anna [0] "was in de keuken" en Tim [0] "was samen met Anna" blijven waar: beiden staan nog in de keuken.
  assert.deepEqual(puzzle.persons[0]?.clues[1], { type: "C-COL", k: 1 });
  const expected: ClueRef[] = [{ scope: "person", person: "Anna", index: 1 }];
  assert.deepEqual(failingClues(puzzle, swappedSolution()), expected);
});

test("R-KILL-1: staat het slachtoffer alleen en zijn alle andere clues waar, dan bevat de lijst precies de moordregel van het slachtoffer (R-CLUE-0)", () => {
  assert.deepEqual(puzzle.persons[3], { name: "Iris", gender: "v", role: "victim", clues: [{ type: "R-KILL-1" }] });
  const expected: ClueRef[] = [{ scope: "person", person: "Iris", index: 0 }];
  assert.deepEqual(failingClues(puzzle, victimAloneSolution()), expected);
});

test("R-KILL-1: de moordregel is waar zodra precies één verdachte bij het slachtoffer staat, wie dat ook is", () => {
  // Andere moordenaar: Daan staat bij Iris, dus de moordregel staat niet in de lijst. Bas staat
  // nu als enige in de woonkamer ("was niet alleen" is onwaar) en Daan staat rechts van Bas.
  const expected: ClueRef[] = [
    { scope: "person", person: "Bas", index: 0 },
    { scope: "person", person: "Daan", index: 0 },
  ];
  assert.deepEqual(failingClues(puzzle, otherKillerSolution()), expected);
});

test("V-CLUE-TRUE: de lijst noemt elke onware clue: eerst die van de personen in de volgorde van de puzzel, dan de globale", () => {
  // Vol: Tim staat niet bij Anna, het slachtoffer staat met twee verdachten in de bar, de
  // garage is niet leeg en de keuken bevat 1 persoon.
  const expected: ClueRef[] = [
    { scope: "person", person: "Tim", index: 0 },
    { scope: "person", person: "Iris", index: 0 },
    { scope: "global", index: 0 },
    { scope: "global", index: 1 },
  ];
  assert.deepEqual(failingClues(puzzle, fullSolution()), expected);
});

/** De puzzel van de fixture met andere globale clues. */
function withGlobalClues(globalClues: Puzzle["globalClues"]): Puzzle {
  return { ...globalCluesPuzzle(), globalClues };
}

test("V-CLUE-TRUE: een onware globale clue wordt aangewezen met zijn index in globalClues", () => {
  // Bekend: de garage is leeg, dus G-NO-EMPTY op index 1 is onwaar; de bar bevat 2 personen.
  const variant = withGlobalClues([{ type: "G-COUNT-ROOM", room: "bar", k: 2 }, { type: "G-NO-EMPTY" }]);
  assert.deepEqual(validatePuzzle(variant), []);
  const expected: ClueRef[] = [{ scope: "global", index: 1 }];
  assert.deepEqual(failingClues(variant, knownSolution()), expected);
});

test("R-CLUE-4: een ontkende globale clue telt in de ontkende vorm mee", () => {
  // Bekend: "niet precies 3 in de keuken" is onwaar, "de bar was niet leeg" is waar.
  const variant = withGlobalClues([
    { type: "G-EMPTY-ROOM", room: "bar", negated: true },
    { type: "G-COUNT-ROOM", room: "keuken", k: 3, negated: true },
  ]);
  assert.deepEqual(validatePuzzle(variant), []);
  const expected: ClueRef[] = [{ scope: "global", index: 1 }];
  assert.deepEqual(failingClues(variant, knownSolution()), expected);
});

test("ALG: failingClues wijzigt de puzzel en de oplossing niet", () => {
  const usedPuzzle = globalCluesPuzzle();
  for (const fresh of [knownSolution, swappedSolution, victimAloneSolution, fullSolution]) {
    const solution = fresh();
    failingClues(usedPuzzle, solution);
    assert.deepEqual(solution, fresh());
  }
  assert.deepEqual(usedPuzzle, globalCluesPuzzle());
});

test("ALG: failingClues gooit een fout als een persoon van de puzzel geen cel in de oplossing heeft", () => {
  const withoutDaan: Solution = {
    formatVersion: 1,
    placements: { Anna: [0, 1], Tim: [1, 2], Lotte: [2, 0], Iris: [3, 4], Bas: [4, 5] },
  };
  assert.throws(() => failingClues(puzzle, withoutDaan), /Daan/);
});
