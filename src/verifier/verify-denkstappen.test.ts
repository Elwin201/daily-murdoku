import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { parsePuzzle, type Puzzle } from "../model/puzzle.js";
import type { Cell } from "../model/puzzle.js";
import { loadGoldenFixtures, withClueNegated, withoutClue } from "./golden-fixtures.js";
import { REQUIREMENTS, verifyPuzzle, type Requirement, type VerifyResult } from "./verify.js";

/*
 * Het oordeel van `verifyPuzzle` over V-LOGIC en V-DIFFICULTY (S-4, D-3, D-5, besluiten V34
 * en V36), met de puzzels van de tester uit src/fixtures/denkstappen/uitkomsten.json. De
 * verwachte oordelen zijn de aantallen clues per denkstap uit dat bestand: een puzzel die
 * met 1 of 2 clues per stap opgelost wordt, is `makkelijk`; een die er 3 vraagt, niet.
 */

interface Outcomes {
  designs: Record<string, { puzzle: unknown; solutionsBruteForce: Array<Record<string, Cell>> }>;
}
const OUTCOMES = JSON.parse(readFileSync(new URL("../../src/fixtures/denkstappen/uitkomsten.json", import.meta.url), "utf8")) as Outcomes;
const GOLDEN = loadGoldenFixtures();

function design(name: string): Puzzle {
  const entry = OUTCOMES.designs[name];
  assert.ok(entry !== undefined, `geen ontwerp ${name}`);
  const result = parsePuzzle(JSON.stringify(entry.puzzle));
  assert.ok(result.ok, name);
  return result.value;
}

/** De eisen zonder `drop`, in de volgorde van de spec. */
const without = (ids: readonly Requirement[], drop: readonly Requirement[]): Requirement[] => ids.filter((id) => !drop.includes(id));
const DEDUCED: Requirement[] = ["V-LOGIC", "V-DIFFICULTY"];
const ALL_GOOD: Requirement[] = without(REQUIREMENTS, ["V-MINIMAL"]);

function deepFreeze<T>(value: T): T {
  if (typeof value === "object" && value !== null) {
    for (const child of Object.values(value)) {
      deepFreeze(child);
    }
    Object.freeze(value);
  }
  return value;
}

// --- D-3, D-5: de grens ligt bij twee clues per denkstap ---

for (const name of ["n2", "k1puz", "rule1", "rule2", "k2puz", "k2puz4"]) {
  test(`D-3: ${name} wordt met hoogstens twee clues per denkstap opgelost: V-LOGIC en V-DIFFICULTY staan bij passed, V-MINIMAL bij notChecked, de rest bij passed`, () => {
    const result = verifyPuzzle(design(name));
    assert.deepEqual(result.errors, []);
    assert.equal(result.solutionCount, 1);
    assert.deepEqual(result.failed, []);
    assert.deepEqual(result.notChecked, ["V-MINIMAL"]);
    assert.deepEqual(result.passed, ALL_GOOD);
  });
}

for (const name of ["k3puz", "k3puz4"]) {
  test(`D-3: ${name} vraagt drie clues per denkstap: V-LOGIC en V-DIFFICULTY staan bij failed terwijl V-SOLVABLE, V-UNIQUE en V-KILLER bij passed staan`, () => {
    const result = verifyPuzzle(design(name));
    assert.deepEqual(result.errors, []);
    assert.equal(result.solutionCount, 1);
    assert.ok(result.killer !== undefined);
    assert.deepEqual(result.failed, DEDUCED);
    assert.deepEqual(result.passed, without(ALL_GOOD, DEDUCED));
    assert.deepEqual(result.notChecked, ["V-MINIMAL"]);
  });
}

test("D-3: golden atelier-6x6 vraagt drie clues per denkstap: V-LOGIC en V-DIFFICULTY failed, de moordenaar Anna en de oplossing blijven gevonden", () => {
  const fixture = GOLDEN.find((candidate) => candidate.name === "atelier-6x6");
  assert.ok(fixture !== undefined);
  const result = verifyPuzzle(fixture.puzzle);
  assert.deepEqual(result.failed, DEDUCED);
  assert.deepEqual(result.passed, without(ALL_GOOD, DEDUCED));
  assert.equal(result.solutionCount, 1);
  assert.equal(result.killer, "Anna");
  assert.deepEqual(result.solution, fixture.solution);
});

// --- V-LOGIC bij nul of twee oplossingen ---

test("V-LOGIC: bij nul oplossingen staan V-LOGIC en V-DIFFICULTY bij failed, niet bij notChecked, naast V-SOLVABLE, V-UNIQUE en V-KILLER", () => {
  for (const name of ["zero", "zerowipe"]) {
    const result = verifyPuzzle(design(name));
    assert.equal(result.solutionCount, 0, name);
    assert.deepEqual(result.failed, ["V-SOLVABLE", "V-UNIQUE", "V-KILLER", "V-LOGIC", "V-DIFFICULTY"], name);
    assert.ok(!result.notChecked.includes("V-LOGIC") && !result.notChecked.includes("V-DIFFICULTY"), name);
  }
});

test("V-LOGIC: bij twee oplossingen staan V-LOGIC en V-DIFFICULTY bij failed, V-SOLVABLE bij passed en V-UNIQUE en V-KILLER bij failed", () => {
  for (const name of ["two", "kill4", "piano3", "garage3", "tworows2"]) {
    const result = verifyPuzzle(design(name));
    assert.equal(result.solutionCount, 2, name);
    assert.deepEqual(result.failed, ["V-UNIQUE", "V-KILLER", "V-LOGIC", "V-DIFFICULTY"], name);
    assert.ok(result.passed.includes("V-SOLVABLE"), name);
  }
});

// --- S-4: los van V-CLUE-INFORMATIVE en V-UNIQUE ---

test("S-4: V-LOGIC en V-DIFFICULTY zijn los van V-CLUE-INFORMATIVE: een clue die op dit bord altijd waar is, laat een makkelijke puzzel makkelijk", () => {
  const puzzle = design("k1puz");
  // Op een bord zonder plant is 'stond niet naast een plant' altijd waar.
  puzzle.persons[0]?.clues.push({ type: "C-BESIDE", object: "plant", negated: true });
  const result = verifyPuzzle(puzzle);
  assert.deepEqual(result.errors, []);
  assert.deepEqual(result.failed, ["V-CLUE-INFORMATIVE"]);
  assert.ok(result.passed.includes("V-LOGIC"));
  assert.ok(result.passed.includes("V-DIFFICULTY"));
  assert.ok(result.passed.includes("V-UNIQUE"));
  assert.equal(result.solutionCount, 1);
});

/** Het oordeel over een puzzel als makkelijk, één keer per naam berekend (een 6×6-doorzoeking kost tijd). */
const EASY_VERDICTS = new Map<string, VerifyResult>();
function easyVerdict(name: string, puzzle: Puzzle): VerifyResult {
  const known = EASY_VERDICTS.get(name);
  if (known !== undefined) {
    return known;
  }
  const verdict = verifyPuzzle(puzzle);
  EASY_VERDICTS.set(name, verdict);
  return verdict;
}

// --- V36: gemiddeld en moeilijk worden niet beoordeeld ---

for (const difficulty of ["gemiddeld", "moeilijk"] as const) {
  test(`S-4: bij difficulty "${difficulty}" staan V-LOGIC, V-MINIMAL en V-DIFFICULTY bij notChecked en oordeelt de verifier over de rest als bij makkelijk: tuinhuis, atelier (drie clues), k3puz, two en zero`, () => {
    const samples: Array<[string, Puzzle]> = [
      ...GOLDEN.filter((fixture) => ["tuinhuis-4x4", "atelier-6x6"].includes(fixture.name)).map((fixture): [string, Puzzle] => [fixture.name, fixture.puzzle]),
      ...["k3puz", "two", "zero"].map((name): [string, Puzzle] => [name, design(name)]),
    ];
    for (const [name, base] of samples) {
      const easy = easyVerdict(name, base);
      const puzzle = structuredClone(base);
      puzzle.difficulty = difficulty;
      const result = verifyPuzzle(puzzle);
      for (const id of ["V-LOGIC", "V-MINIMAL", "V-DIFFICULTY"] as const) {
        assert.ok(result.notChecked.includes(id), `${name}: ${id}`);
        assert.ok(!result.passed.includes(id) && !result.failed.includes(id), `${name}: ${id}`);
      }
      // Niets anders verandert: hetzelfde aantal oplossingen, dezelfde oplossing en moordenaar en dezelfde oordelen.
      assert.deepEqual(result.errors, easy.errors, name);
      assert.equal(result.solutionCount, easy.solutionCount, name);
      assert.deepEqual(result.solution, easy.solution, name);
      assert.equal(result.killer, easy.killer, name);
      assert.deepEqual(result.passed, without(easy.passed, DEDUCED), name);
      assert.deepEqual(result.failed, without(easy.failed, DEDUCED), name);
    }
  });
}

// --- S-1, V34: een ongeldige puzzel krijgt geen oordeel over V-LOGIC ---

test("S-1: bij een structurele fout (R-CLUE-5 of R-ROOM-2) is de puzzel niet doorzocht en staan V-LOGIC en V-DIFFICULTY bij notChecked, ook bij makkelijk", () => {
  const selfRef = design("k1puz");
  selfRef.persons[0]?.clues.push({ type: "C-WITH", person: "Anna" });
  const roomBroken = design("k1puz");
  // Kamer k0 bestaat uit [0,1]; [2,2] erbij maakt hem niet samenhangend.
  const row = roomBroken.roomGrid[2];
  assert.ok(row !== undefined);
  row[2] = "k0";
  for (const [label, puzzle] of [["R-CLUE-5", selfRef], ["R-ROOM-2", roomBroken]] as const) {
    const result = verifyPuzzle(puzzle);
    assert.ok(result.errors.length > 0, label);
    assert.equal(result.checkedPlacements, 0, label);
    assert.equal(result.solutionCount, 0, label);
    assert.ok(result.notChecked.includes("V-LOGIC"), label);
    assert.ok(result.notChecked.includes("V-DIFFICULTY"), label);
    assert.ok(!result.failed.includes("V-DIFFICULTY"), label);

    // Bij gemiddeld is dat niet anders.
    const medium = structuredClone(puzzle);
    medium.difficulty = "gemiddeld";
    const mediumResult = verifyPuzzle(medium);
    assert.ok(mediumResult.notChecked.includes("V-LOGIC"), label);
    assert.ok(mediumResult.notChecked.includes("V-DIFFICULTY"), label);
  }
});

test("D-1: een ongeldige difficulty is een V-DIFFICULTY-fout, geen fout in de denkstappen: V-LOGIC staat bij notChecked en er volgt geen uitzondering", () => {
  for (const difficulty of ["MAKKELIJK", "", "Makkelijk", undefined, 5]) {
    const puzzle = design("k1puz");
    (puzzle as { difficulty: unknown }).difficulty = difficulty;
    let result: VerifyResult | undefined;
    assert.doesNotThrow(() => {
      result = verifyPuzzle(puzzle);
    });
    assert.ok(result?.failed.includes("V-DIFFICULTY"), String(difficulty));
    assert.ok(result?.notChecked.includes("V-LOGIC"), String(difficulty));
    assert.equal(result?.checkedPlacements, 0, String(difficulty));
  }
});

// --- V-MINIMAL en de mutanten ---

test("V-MINIMAL: blijft in deze story bij notChecked voor elke geldige puzzel, bij elke graad", () => {
  // De 6×6-fixtures kosten bij elke aanroep een doorzoeking: alleen als makkelijk (het gedrag bij
  // gemiddeld en moeilijk staat in de test hierboven).
  const small = [...GOLDEN.filter((fixture) => fixture.puzzle.size <= 4).map((fixture) => fixture.puzzle), ...["n2", "k2puz", "k3puz", "two", "zero"].map(design)];
  for (const fixture of GOLDEN.filter((candidate) => candidate.puzzle.size > 4)) {
    assert.ok(easyVerdict(fixture.name, fixture.puzzle).notChecked.includes("V-MINIMAL"), fixture.name);
  }
  for (const base of small) {
    for (const difficulty of ["makkelijk", "gemiddeld", "moeilijk"] as const) {
      const puzzle = structuredClone(base);
      puzzle.difficulty = difficulty;
      assert.ok(verifyPuzzle(puzzle).notChecked.includes("V-MINIMAL"), difficulty);
    }
  }
});

test("V-LOGIC: de mutanten van de golden fixtures (nodige clue weg, clue omgedraaid) zakken als makkelijk op V-LOGIC en V-DIFFICULTY", () => {
  let count = 0;
  for (const fixture of GOLDEN) {
    for (const [label, mutant] of [
      ["zonder de nodige clue", withoutClue(fixture.puzzle, fixture.neededClue)],
      ["met de omgedraaide clue", withClueNegated(fixture.puzzle, fixture.flippedClue)],
    ] as const) {
      count++;
      const result = verifyPuzzle(mutant);
      assert.deepEqual(result.errors, [], `${fixture.name} ${label}`);
      assert.ok(result.failed.includes("V-LOGIC"), `${fixture.name} ${label}`);
      assert.ok(result.failed.includes("V-DIFFICULTY"), `${fixture.name} ${label}`);
    }
  }
  assert.equal(count, 8);
});

// --- ALG ---

test("ALG: verifyPuzzle is deterministisch en wijzigt een diep bevroren puzzel niet", () => {
  const atelier = GOLDEN.find((fixture) => fixture.name === "atelier-6x6");
  assert.ok(atelier !== undefined);
  for (const puzzle of [atelier.puzzle, design("k3puz")]) {
    const frozen = deepFreeze(structuredClone(puzzle));
    const first = verifyPuzzle(frozen);
    const second = verifyPuzzle(frozen);
    assert.deepEqual(second, first);
    assert.deepEqual(frozen, puzzle);
  }
});
