import { test } from "node:test";
import assert from "node:assert/strict";
import type { GlobalClue } from "../model/clue.js";
import { validateSolution, type Solution } from "../model/solution.js";
import { validatePuzzle } from "../model/validate-puzzle.js";
import {
  fullSolution,
  globalCluesPuzzle,
  knownSolution,
  otherKillerSolution,
  swappedSolution,
  victimAloneSolution,
} from "./global-clues-fixture.js";
import { holdsGlobal, holdsKillRule, killer } from "./holds.js";

// De plattegrond en de vijf oplossingen staan getekend in global-clues-fixture.ts.
const puzzle = globalCluesPuzzle();
const known = knownSolution();
const victimAlone = victimAloneSolution();
const full = fullSolution();

test("ALG: de fixture voor de globale clues is een geldige puzzel met vijf oplossingen die aan R-PLACE voldoen", () => {
  assert.deepEqual(validatePuzzle(puzzle), []);
  for (const solution of [known, swappedSolution(), otherKillerSolution(), victimAlone, full]) {
    assert.deepEqual(validateSolution(puzzle, solution), []);
  }
});

// ---------------------------------------------------------------------------
// Waar en onwaar per globale clue (§4.2), en de ontkende vorm (R-CLUE-4)
// ---------------------------------------------------------------------------

/** Een globale clue met een ontkende vorm: alle typen behalve G-NO-EMPTY. */
type NegatableGlobalClue = Exclude<GlobalClue, { type: "G-NO-EMPTY" }>;

interface Case {
  /** De clue in de gewone vorm. */
  clue: NegatableGlobalClue;
  /** De parameters van de clue zoals ze in de testnaam komen, bijvoorbeeld "bar k=2". */
  parameter: string;
  /** Wat de kamer bevat, bijvoorbeeld "de bar 3 personen bevat (vol)". */
  situation: string;
  solution: Solution;
  expected: boolean;
}

const cases: Case[] = [
  // G-COUNT-ROOM: #personen in K = k. Het slachtoffer telt mee.
  { clue: { type: "G-COUNT-ROOM", room: "bar", k: 2 }, parameter: "bar k=2", situation: "de bar een verdachte en het slachtoffer bevat (bekend)", solution: known, expected: true },
  { clue: { type: "G-COUNT-ROOM", room: "bar", k: 2 }, parameter: "bar k=2", situation: "de bar 3 personen bevat (vol)", solution: full, expected: false },
  { clue: { type: "G-COUNT-ROOM", room: "bar", k: 2 }, parameter: "bar k=2", situation: "de bar alleen het slachtoffer bevat (alleen)", solution: victimAlone, expected: false },
  { clue: { type: "G-COUNT-ROOM", room: "bar", k: 1 }, parameter: "bar k=1", situation: "de bar alleen het slachtoffer bevat (alleen)", solution: victimAlone, expected: true },
  { clue: { type: "G-COUNT-ROOM", room: "keuken", k: 3 }, parameter: "keuken k=3", situation: "de keuken 3 verdachten bevat (bekend)", solution: known, expected: true },
  { clue: { type: "G-COUNT-ROOM", room: "keuken", k: 3 }, parameter: "keuken k=3", situation: "de keuken 1 verdachte bevat (vol)", solution: full, expected: false },
  { clue: { type: "G-COUNT-ROOM", room: "woonkamer", k: 2 }, parameter: "woonkamer k=2", situation: "de woonkamer 2 verdachten bevat (alleen)", solution: victimAlone, expected: true },
  { clue: { type: "G-COUNT-ROOM", room: "garage", k: 0 }, parameter: "garage k=0", situation: "de garage leeg is (bekend)", solution: known, expected: true },
  { clue: { type: "G-COUNT-ROOM", room: "garage", k: 0 }, parameter: "garage k=0", situation: "de garage 1 persoon bevat (vol)", solution: full, expected: false },

  // G-EMPTY-ROOM: #personen in K = 0. Het slachtoffer telt mee.
  { clue: { type: "G-EMPTY-ROOM", room: "garage" }, parameter: "garage", situation: "de garage leeg is (bekend)", solution: known, expected: true },
  { clue: { type: "G-EMPTY-ROOM", room: "garage" }, parameter: "garage", situation: "de garage 1 persoon bevat (vol)", solution: full, expected: false },
  { clue: { type: "G-EMPTY-ROOM", room: "bar" }, parameter: "bar", situation: "de bar alleen het slachtoffer bevat (alleen)", solution: victimAlone, expected: false },
  { clue: { type: "G-EMPTY-ROOM", room: "keuken" }, parameter: "keuken", situation: "de keuken 3 verdachten bevat (bekend)", solution: known, expected: false },
];

const truth = (value: boolean): string => (value ? "waar" : "onwaar");

for (const { clue, parameter, situation, solution, expected } of cases) {
  test(`${clue.type}: ${parameter} is ${truth(expected)} als ${situation}`, () => {
    assert.equal(holdsGlobal(clue, puzzle, solution), expected);
  });

  test(`R-CLUE-4: ${clue.type} ${parameter} ontkend is ${truth(!expected)} als ${situation}`, () => {
    assert.equal(holdsGlobal({ ...clue, negated: true }, puzzle, solution), !expected);
  });
}

test("R-CLUE-4: negated: false is de gewone vorm, voor elke regel uit de tabel van de globale clues", () => {
  for (const { clue, parameter, solution, expected } of cases) {
    assert.equal(holdsGlobal({ ...clue, negated: false }, puzzle, solution), expected, `${clue.type} ${parameter}`);
  }
});

test("G-NO-EMPTY: waar als elke kamer minstens 1 persoon bevat (vol)", () => {
  assert.equal(holdsGlobal({ type: "G-NO-EMPTY" }, puzzle, full), true);
});

test("G-NO-EMPTY: onwaar als precies één kamer, de garage, leeg is (bekend)", () => {
  assert.equal(holdsGlobal({ type: "G-NO-EMPTY" }, puzzle, known), false);
});

test("G-NO-EMPTY: een kamer met alleen het slachtoffer is niet leeg", () => {
  // Keuken: Bas en Anna. Bar: alleen Iris. Woonkamer: Tim en Lotte. Garage: Daan.
  const victimOnlyInBar: Solution = {
    formatVersion: 1,
    placements: { Bas: [0, 2], Anna: [1, 1], Iris: [2, 5], Tim: [3, 3], Daan: [4, 0], Lotte: [5, 4] },
  };
  assert.deepEqual(validateSolution(puzzle, victimOnlyInBar), []);
  assert.equal(holdsGlobal({ type: "G-COUNT-ROOM", room: "bar", k: 1 }, puzzle, victimOnlyInBar), true);
  assert.equal(holdsGlobal({ type: "G-NO-EMPTY" }, puzzle, victimOnlyInBar), true);
});

// ---------------------------------------------------------------------------
// De moordregel (R-KILL-1) en de moordenaar (R-KILL-2)
// ---------------------------------------------------------------------------

test("R-KILL-1: waar als de kamer van het slachtoffer precies het slachtoffer en verdachte Bas bevat", () => {
  assert.equal(holdsKillRule(puzzle, known), true);
});

test("R-KILL-2: de moordenaar is Bas, de verdachte die alleen met het slachtoffer in de bar staat", () => {
  assert.equal(killer(puzzle, known), "Bas");
});

test("R-KILL-2: de moordenaar volgt uit de oplossing: staat Daan alleen met het slachtoffer, dan is het Daan", () => {
  assert.equal(holdsKillRule(puzzle, otherKillerSolution()), true);
  assert.equal(killer(puzzle, otherKillerSolution()), "Daan");
});

test("R-KILL-3: een andere kamer met 3 personen en een lege kamer maken de moordregel niet onwaar", () => {
  // Bekend: de keuken bevat 3 personen en de garage is leeg.
  assert.equal(holdsGlobal({ type: "G-COUNT-ROOM", room: "keuken", k: 3 }, puzzle, known), true);
  assert.equal(holdsGlobal({ type: "G-EMPTY-ROOM", room: "garage" }, puzzle, known), true);
  assert.equal(holdsKillRule(puzzle, known), true);
  assert.equal(killer(puzzle, known), "Bas");
});

test("R-KILL-1: onwaar als het slachtoffer alleen in zijn kamer staat, en er is geen moordenaar", () => {
  // Alleen: Bas en Daan staan met z'n tweeën in de woonkamer, maar niet bij het slachtoffer.
  assert.equal(holdsKillRule(puzzle, victimAlone), false);
  assert.equal(killer(puzzle, victimAlone), null);
});

test("R-KILL-1: onwaar als het slachtoffer met twee verdachten in zijn kamer staat, en er is geen moordenaar", () => {
  assert.equal(holdsKillRule(puzzle, full), false);
  assert.equal(killer(puzzle, full), null);
});

// ---------------------------------------------------------------------------
// Algemene eigenschappen
// ---------------------------------------------------------------------------

test("ALG: holdsGlobal, holdsKillRule en killer wijzigen de clue, de puzzel en de oplossing niet", () => {
  const usedPuzzle = globalCluesPuzzle();
  const noEmpty: GlobalClue = { type: "G-NO-EMPTY" };
  for (const { clue, solution } of cases) {
    const negated: GlobalClue = { ...clue, negated: true };
    const copies: unknown = structuredClone([clue, negated, noEmpty, solution]);
    holdsGlobal(clue, usedPuzzle, solution);
    holdsGlobal(negated, usedPuzzle, solution);
    holdsGlobal(noEmpty, usedPuzzle, solution);
    holdsKillRule(usedPuzzle, solution);
    killer(usedPuzzle, solution);
    assert.deepEqual([clue, negated, noEmpty, solution], copies);
  }
  assert.deepEqual(usedPuzzle, globalCluesPuzzle());
});

test("ALG: holdsGlobal, holdsKillRule en killer gooien een fout als een persoon van de puzzel geen cel in de oplossing heeft", () => {
  // Wie er in een kamer staan, is alleen te tellen als iedereen een cel heeft.
  const withoutDaan: Solution = {
    formatVersion: 1,
    placements: { Anna: [0, 1], Tim: [1, 2], Lotte: [2, 0], Iris: [3, 4], Bas: [4, 5] },
  };
  assert.throws(() => holdsGlobal({ type: "G-COUNT-ROOM", room: "bar", k: 2 }, puzzle, withoutDaan), /Daan/);
  assert.throws(() => holdsGlobal({ type: "G-EMPTY-ROOM", room: "garage", negated: true }, puzzle, withoutDaan), /Daan/);
  assert.throws(() => holdsGlobal({ type: "G-NO-EMPTY" }, puzzle, withoutDaan), /Daan/);
  assert.throws(() => holdsKillRule(puzzle, withoutDaan), /Daan/);
  assert.throws(() => killer(puzzle, withoutDaan), /Daan/);
});

test("ALG: holdsKillRule en killer gooien een fout voor een puzzel zonder slachtoffer", () => {
  // Zo'n puzzel komt niet door validatePuzzle (R-PERS-1); zonder slachtoffer is er geen kamer om te tellen.
  const fixture = globalCluesPuzzle();
  const noVictim = { ...fixture, persons: fixture.persons.filter((person) => person.role !== "victim") };
  assert.throws(() => holdsKillRule(noVictim, known), /geen slachtoffer/);
  assert.throws(() => killer(noVictim, known), /geen slachtoffer/);
});
