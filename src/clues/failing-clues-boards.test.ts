import { test } from "node:test";
import assert from "node:assert/strict";
import type { GlobalClue, PersonClue } from "../model/clue.js";
import type { Puzzle } from "../model/puzzle.js";
import type { Solution } from "../model/solution.js";
import { validatePuzzle } from "../model/validate-puzzle.js";
import { validateSolution } from "../model/solution.js";
import { ROOM_ID, X1, X2, X3, X4, boardX, personsX, solutionOf } from "./count-boards-fixture.js";
import { failingClues, type ClueRef } from "./failing-clues.js";

/*
 * Puzzels op bord X (zie count-boards-fixture.ts) waarvan elke clue met de hand is nagerekend
 * tegen een oplossing. Personen in de volgorde Ben, Daan, Anna (slachtoffer), Bas, Eva.
 *
 * Bij X2 (Ben [0,0], Daan [1,3], Eva [2,1], Anna [3,2], Bas [4,4]) is alles in puzzel P waar:
 * bar Ben en Eva, hal Daan, garage Anna en Bas.
 */

const BAR = ROOM_ID.bar;
const HAL = ROOM_ID.hal;
const GARAGE = ROOM_ID.garage;

/** Puzzel P: elke clue is waar in X2. */
const P_PERSON_CLUES: Record<string, PersonClue[]> = {
  Ben: [
    { type: "C-WITH", person: "Eva" },
    { type: "C-DIR", direction: "boven", person: "Daan" },
  ],
  Daan: [{ type: "C-ALONE" }, { type: "C-COL", k: 3 }],
  Anna: [{ type: "R-KILL-1" }],
  Bas: [
    { type: "C-ROOM", room: GARAGE },
    { type: "C-ROW", k: 4 },
  ],
  Eva: [{ type: "C-OFFSET", direction: "boven", person: "Anna", k: 1 }],
};
const P_GLOBAL_CLUES: GlobalClue[] = [
  { type: "G-NO-EMPTY" },
  { type: "G-COUNT-ROOM", room: BAR, k: 2 },
  { type: "G-EMPTY-ROOM", room: HAL, negated: true },
];

function puzzleP(): Puzzle {
  return boardX(personsX(structuredClone(P_PERSON_CLUES)), structuredClone(P_GLOBAL_CLUES));
}

const person = (name: string, index: number): ClueRef => ({ scope: "person", person: name, index });
const global = (index: number): ClueRef => ({ scope: "global", index });

test("ALG: X2 voldoet aan R-PLACE bij puzzel P en de clues van P zijn goed gevormd", () => {
  assert.deepEqual(validateSolution(puzzleP(), X2), []);
  assert.deepEqual(
    validatePuzzle(puzzleP()).filter((error) => error.rule === "V-CLUE-WELLFORMED" || error.requirement === "V-CLUE-WELLFORMED"),
    [],
  );
});

test("V-CLUE-TRUE: bij X2 is in puzzel P elke clue waar, dus de lijst is leeg", () => {
  assert.deepEqual(failingClues(puzzleP(), X2), []);
});

test("V-CLUE-TRUE: staat Bas op [4,3] en Daan op [1,4], dan is alleen de tweede clue van Daan (C-COL k=3) onwaar", () => {
  const moved = solutionOf({ Ben: [0, 0], Daan: [1, 4], Eva: [2, 1], Anna: [3, 2], Bas: [4, 3] });
  assert.deepEqual(validateSolution(puzzleP(), moved), []);
  assert.deepEqual(failingClues(puzzleP(), moved), [person("Daan", 1)]);
});

test("V-CLUE-TRUE: een clue met C-WITH Eva bij Ben is waar als Eva in de bar staat en onwaar als ze in de hal staat", () => {
  const eva = [{ type: "C-WITH", person: "Eva" }] as PersonClue[];
  const puzzle = boardX(personsX({ Ben: eva }));
  assert.deepEqual(failingClues(puzzle, X2), []);
  // Eva en Daan wisselen van kolom: Eva staat nu op [2,3], in de hal.
  const evaInHal = solutionOf({ Ben: [0, 0], Daan: [1, 1], Eva: [2, 3], Anna: [3, 2], Bas: [4, 4] });
  assert.deepEqual(validateSolution(puzzle, evaInHal), []);
  assert.deepEqual(failingClues(puzzle, evaInHal), [person("Ben", 0)]);
});

// ---------------------------------------------------------------------------
// Elke clue wordt aan de goede persoon gekoppeld en in de goede vorm nagegaan
// ---------------------------------------------------------------------------

interface Flip {
  name: string;
  /** Een kopie van puzzel P waarin precies één clue in de ontkende vorm staat, en dus onwaar is bij X2. */
  puzzle: Puzzle;
  expected: ClueRef;
}

function flips(): Flip[] {
  const result: Flip[] = [];
  for (const [owner, clues] of Object.entries(P_PERSON_CLUES)) {
    clues.forEach((clue, index) => {
      if (clue.type === "R-KILL-1") {
        return;
      }
      const personClues = structuredClone(P_PERSON_CLUES);
      (personClues[owner] as PersonClue[])[index] = { ...clue, negated: true } as PersonClue;
      result.push({
        name: `${owner} [${index}] ${clue.type}`,
        puzzle: boardX(personsX(personClues), structuredClone(P_GLOBAL_CLUES)),
        expected: person(owner, index),
      });
    });
  }
  P_GLOBAL_CLUES.forEach((clue, index) => {
    if (clue.type === "G-NO-EMPTY") {
      return;
    }
    const globalClues = structuredClone(P_GLOBAL_CLUES);
    globalClues[index] = { ...clue, negated: clue.negated !== true };
    result.push({
      name: `globaal [${index}] ${clue.type}`,
      puzzle: boardX(personsX(structuredClone(P_PERSON_CLUES)), globalClues),
      expected: global(index),
    });
  });
  return result;
}

for (const { name, puzzle, expected } of flips()) {
  test(`R-CLUE-4: draait alleen de clue van ${name} om, dan is bij X2 precies die clue onwaar`, () => {
    assert.deepEqual(failingClues(puzzle, X2), [expected]);
  });
}

test("R-CLUE-4: de lijst met omgedraaide clues telt 9 gevallen: 7 bij personen en 2 globale", () => {
  assert.equal(flips().length, 9);
});

test("V-CLUE-TRUE: C-ROW k=4 bij Ben, Daan, Bas of Eva is alleen bij Bas waar (hij staat in rij 4)", () => {
  for (const owner of ["Ben", "Daan", "Bas", "Eva"]) {
    const puzzle = boardX(personsX({ [owner]: [{ type: "C-ROW", k: 4 }] }));
    const expected = owner === "Bas" ? [] : [person(owner, 0)];
    assert.deepEqual(failingClues(puzzle, X2), expected, owner);
  }
});

test("V-CLUE-TRUE: drie onware clues bij drie plekken staan in de volgorde van de puzzel: Ben, Eva, dan globaal", () => {
  const personClues = structuredClone(P_PERSON_CLUES);
  personClues["Ben"] = [
    { type: "C-WITH", person: "Eva" },
    { type: "C-DIR", direction: "onder", person: "Daan" },
  ];
  personClues["Eva"] = [{ type: "C-OFFSET", direction: "boven", person: "Anna", k: 2 }];
  const globalClues = structuredClone(P_GLOBAL_CLUES);
  globalClues[1] = { type: "G-COUNT-ROOM", room: BAR, k: 3 };
  const puzzle = boardX(personsX(personClues), globalClues);
  assert.deepEqual(failingClues(puzzle, X2), [person("Ben", 1), person("Eva", 0), global(1)]);
});

test("V-CLUE-TRUE: twee onware clues bij één persoon staan allebei in de lijst, met hun eigen index", () => {
  const personClues = structuredClone(P_PERSON_CLUES);
  personClues["Bas"] = [
    { type: "C-ROOM", room: BAR },
    { type: "C-ROW", k: 0 },
    { type: "C-ROW", k: 4 },
  ];
  assert.deepEqual(failingClues(boardX(personsX(personClues), structuredClone(P_GLOBAL_CLUES)), X2), [
    person("Bas", 0),
    person("Bas", 1),
  ]);
});

// ---------------------------------------------------------------------------
// De moordregel in de lijst (R-KILL-1, R-CLUE-0)
// ---------------------------------------------------------------------------

/** Puzzel R: bij X3 is alles waar behalve de moordregel; het slachtoffer staat alleen in de hal. */
function puzzleR(): Puzzle {
  return boardX(
    personsX({
      Bas: [
        { type: "C-ROOM", room: BAR },
        { type: "C-WITH", person: "Ben" },
      ],
      Ben: [{ type: "C-ROW", k: 2 }],
      Daan: [{ type: "C-WITH", person: "Eva" }],
      Eva: [{ type: "C-ROOM", room: GARAGE }],
    }),
    [{ type: "G-NO-EMPTY" }, { type: "G-COUNT-ROOM", room: BAR, k: 2 }, { type: "G-EMPTY-ROOM", room: HAL, negated: true }],
  );
}

/** Puzzel R4: bij X4 is alleen de moordregel onwaar; het slachtoffer staat met twee verdachten in de bar. */
function puzzleR4(): Puzzle {
  return boardX(
    personsX({
      Bas: [{ type: "C-WITH", person: "Ben" }],
      Ben: [{ type: "C-ROW", k: 2 }],
      Daan: [{ type: "C-WITH", person: "Eva" }],
      Eva: [{ type: "C-ROOM", room: GARAGE }],
    }),
    [{ type: "G-COUNT-ROOM", room: BAR, k: 3 }],
  );
}

test("R-KILL-1: staat het slachtoffer alleen (X3) en is al het andere waar, dan is alleen de moordregel van Anna onwaar", () => {
  assert.deepEqual(failingClues(puzzleR(), X3), [person("Anna", 0)]);
});

test("R-KILL-1: staat het slachtoffer met twee verdachten in zijn kamer (X4) en is al het andere waar, dan is alleen de moordregel onwaar", () => {
  assert.deepEqual(failingClues(puzzleR4(), X4), [person("Anna", 0)]);
});

test("R-KILL-1: bij X2 is de moordregel waar, ook voor de puzzels R en R4: Anna staat niet in de lijst", () => {
  for (const puzzle of [puzzleR(), puzzleR4()]) {
    assert.ok(failingClues(puzzle, X2).every((ref) => ref.scope !== "person" || ref.person !== "Anna"));
  }
});

test("V-CLUE-TRUE: een onware globale clue (G-NO-EMPTY, de hal is leeg) is de enige afwijking: [global 1]", () => {
  // Bij X1: Anna met Bas in de garage, bar 3, hal leeg.
  const puzzle = boardX(
    personsX({
      Ben: [{ type: "C-WITH", person: "Daan" }],
      Daan: [{ type: "C-ROW", k: 1 }],
      Bas: [{ type: "C-ROOM", room: GARAGE }],
      Eva: [{ type: "C-ALONE", negated: true }],
    }),
    [{ type: "G-COUNT-ROOM", room: BAR, k: 3 }, { type: "G-NO-EMPTY" }, { type: "G-EMPTY-ROOM", room: HAL }],
  );
  assert.deepEqual(failingClues(puzzle, X1), [global(1)]);
});

// ---------------------------------------------------------------------------
// Algemene eigenschappen
// ---------------------------------------------------------------------------

/** Bevriest `value` en alles erin, zodat elke schrijfactie een fout geeft (de modules zijn strict). */
function deepFreeze<T>(value: T): T {
  if (typeof value === "object" && value !== null) {
    Object.values(value).forEach(deepFreeze);
    Object.freeze(value);
  }
  return value;
}

test("ALG: failingClues schrijft niet in een bevroren puzzel of oplossing, en geeft elke keer hetzelfde en een nieuwe lijst", () => {
  const puzzle = deepFreeze(puzzleR());
  const solution: Solution = deepFreeze(structuredClone(X3));
  const first = failingClues(puzzle, solution);
  const second = failingClues(puzzle, solution);
  assert.deepEqual(first, [person("Anna", 0)]);
  assert.deepEqual(second, first);
  assert.notEqual(second, first);
});

test("ALG: de lijst bevat alleen verwijzingen (scope, naam en index), geen clue-objecten van de puzzel", () => {
  const puzzle = puzzleR();
  for (const ref of failingClues(puzzle, X3)) {
    assert.deepEqual(Object.keys(ref).sort(), ref.scope === "person" ? ["index", "person", "scope"] : ["index", "scope"]);
  }
});
