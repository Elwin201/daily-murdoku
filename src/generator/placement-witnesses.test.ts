import { test } from "node:test";
import assert from "node:assert/strict";
import { roomAt } from "../clues/geometry.js";
import { holdsKillRule } from "../clues/holds.js";
import type { Cell, Puzzle } from "../model/puzzle.js";
import { validateSolution, type Solution } from "../model/solution.js";
import { loadGoldenFixtures } from "../verifier/golden-fixtures.js";
import { placementWitnesses } from "./placement-witnesses.js";

/*
 * De getuigen waarmee de generator V-CLUE-INFORMATIVE uitrekent: één plaatsing die voldoet aan
 * R-PLACE en R-KILL voor elke cel van een persoon, elk paar cellen van twee personen en elke
 * verdeling over de kamers. De tests vergelijken ze met een eigen, letterlijke opsomming van
 * alle plaatsingen op een 4×4-bord.
 */

const GOLDEN = loadGoldenFixtures();

function golden(name: string): Puzzle {
  const found = GOLDEN.find((fixture) => fixture.name === name);
  assert.ok(found !== undefined, `geen golden fixture ${name}`);
  return found.puzzle;
}

/** Alle volgordes van `items`. */
function permutations<T>(items: T[]): T[][] {
  if (items.length <= 1) {
    return [items];
  }
  return items.flatMap((item, index) =>
    permutations([...items.slice(0, index), ...items.slice(index + 1)]).map((rest) => [item, ...rest]),
  );
}

/**
 * Letterlijk: elke toewijzing van een eigen rij en een eigen kolom aan elke persoon, daarna
 * `validateSolution` (R-PLACE, met R-PLACE-4 voor blokkerende objecten) en `holdsKillRule`
 * (R-KILL-1).
 */
function validPlacements(puzzle: Puzzle): Solution[] {
  const lines = puzzle.persons.map((_, index) => index);
  const valid: Solution[] = [];
  for (const rows of permutations(lines)) {
    for (const cols of permutations(lines)) {
      const placements = Object.fromEntries(
        puzzle.persons.map((person, index): [string, Cell] => [person.name, [rows[index]!, cols[index]!]]),
      );
      const solution: Solution = { formatVersion: 1, placements };
      if (validateSolution(puzzle, solution).length === 0 && holdsKillRule(puzzle, solution)) {
        valid.push(solution);
      }
    }
  }
  return valid;
}

const cellOf = (solution: Solution, person: string): string => JSON.stringify(solution.placements[person]);
const cellPairOf = (solution: Solution, a: string, b: string): string => `${cellOf(solution, a)}${cellOf(solution, b)}`;
const roomsOf = (puzzle: Puzzle, solution: Solution): string =>
  puzzle.persons.map((person) => roomAt(puzzle, solution.placements[person.name]!)).join(",");

/** De verschillende waarden van `view` over `solutions`, gesorteerd. */
function distinct(solutions: readonly Solution[], view: (solution: Solution) => string): string[] {
  return [...new Set(solutions.map(view))].sort();
}

test("V-CLUE-INFORMATIVE: elke getuige is een volledige plaatsing die voldoet aan R-PLACE en R-KILL, ook op een bord met blokkerende objecten", () => {
  for (const name of ["tuinhuis-4x4", "feest-6x6"]) {
    const puzzle = golden(name);
    const witnesses = placementWitnesses(puzzle);
    const names = puzzle.persons.map((person) => person.name);
    const all = [
      ...witnesses.ofRooms,
      ...names.flatMap((person) => witnesses.ofCell(person)),
      ...names.flatMap((a) => names.filter((b) => b !== a).flatMap((b) => witnesses.ofCellPair(a, b))),
    ];
    assert.ok(all.length > 0, name);
    for (const witness of new Set(all)) {
      assert.deepEqual(validateSolution(puzzle, witness), [], name);
      assert.equal(holdsKillRule(puzzle, witness), true, name);
    }
  }
});

test("V-CLUE-INFORMATIVE: op tuinhuis-4x4 laten de getuigen elke cel van een persoon, elk paar cellen van twee personen en elke verdeling over de kamers zien die in een geldige plaatsing voorkomt, elk precies één keer", () => {
  const puzzle = golden("tuinhuis-4x4");
  const valid = validPlacements(puzzle);
  // Niet elke plaatsing volgens R-PLACE is geldig: de plant en R-KILL-1 halen er een deel af.
  assert.ok(valid.length > 0 && valid.length < 24 * 24);
  const witnesses = placementWitnesses(puzzle);
  const names = puzzle.persons.map((person) => person.name);

  for (const person of names) {
    const view = (solution: Solution): string => cellOf(solution, person);
    assert.deepEqual(witnesses.ofCell(person).map(view).sort(), distinct(valid, view), person);
  }
  for (const a of names) {
    for (const b of names.filter((other) => other !== a)) {
      const view = (solution: Solution): string => cellPairOf(solution, a, b);
      assert.deepEqual(witnesses.ofCellPair(a, b).map(view).sort(), distinct(valid, view), `${a} en ${b}`);
    }
  }
  const rooms = (solution: Solution): string => roomsOf(puzzle, solution);
  assert.deepEqual(witnesses.ofRooms.map(rooms).sort(), distinct(valid, rooms));
});

test("ALG: de getuigen van een paar hangen niet af van de volgorde waarin de twee personen worden genoemd", () => {
  const witnesses = placementWitnesses(golden("tuinhuis-4x4"));
  assert.equal(witnesses.ofCellPair("Bram", "Noor"), witnesses.ofCellPair("Noor", "Bram"));
  assert.ok(witnesses.ofCellPair("Bram", "Noor").length > 0);
});

test("ALG: een onbekende persoon en een bord zonder slachtoffer geven een fout", () => {
  const puzzle = golden("tuinhuis-4x4");
  const witnesses = placementWitnesses(puzzle);
  assert.throws(() => witnesses.ofCell("Niemand"), /Niemand/);
  assert.throws(() => witnesses.ofCellPair("Bram", "Niemand"), /Niemand/);

  const noVictim = structuredClone(puzzle);
  for (const person of noVictim.persons) {
    person.role = "suspect";
  }
  assert.throws(() => placementWitnesses(noVictim), /slachtoffer/);
});

test("ALG: placementWitnesses wijzigt de puzzel niet en geeft twee keer hetzelfde, in dezelfde volgorde", () => {
  const puzzle = golden("tuinhuis-4x4");
  const before = structuredClone(puzzle);
  const first = placementWitnesses(puzzle);
  const second = placementWitnesses(puzzle);
  assert.deepEqual(puzzle, before);
  assert.deepEqual(second.ofRooms, first.ofRooms);
  assert.deepEqual(second.ofCell("Noor"), first.ofCell("Noor"));
  assert.deepEqual(second.ofCellPair("Noor", "Thijs"), first.ofCellPair("Noor", "Thijs"));
});
