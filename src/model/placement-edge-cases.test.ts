import { test } from "node:test";
import assert from "node:assert/strict";
import { OBJECT_CATALOG, type ObjectType } from "./catalog.js";
import { readFixture } from "./fixture-loader.js";
import type { ValidationError } from "./format.js";
import { parsePuzzle, serializePuzzle, type Cell, type Puzzle } from "./puzzle.js";
import { parseSolution, serializeSolution, validateSolution, type Solution } from "./solution.js";
import { validatePuzzle } from "./validate-puzzle.js";

/*
 * Aanvullende randgevallen voor G-4 en R-PLACE (story 1a): combinaties van plaatsingsfouten,
 * alle objecttypen, kleine en grote rasters en inlezen van afwijkende tekst. Ze vullen
 * puzzle.test.ts en solution.test.ts aan.
 */

/**
 * Een geldige N×N-puzzel met 2 kamers (rij 0 en de rest) en N personen: "Persoon 1" is het slachtoffer
 * (R-KILL-1), de verdachten hebben C-ALONE.
 */
function squarePuzzle(size: number, objects: Puzzle["objects"] = []): Puzzle {
  const result: Puzzle = {
    formatVersion: 1,
    size,
    difficulty: "makkelijk",
    rooms: [
      { id: "a", name: "Atelier" },
      { id: "b", name: "Bibliotheek" },
    ],
    roomGrid: Array.from({ length: size }, (_, r) => Array.from({ length: size }, () => (r === 0 ? "a" : "b"))),
    objects,
    persons: Array.from({ length: size }, (_, index) => ({
      name: `Persoon ${index + 1}`,
      gender: index % 2 === 0 ? "v" : "m",
      role: index === 0 ? "victim" : "suspect",
      clues: index === 0 ? [{ type: "R-KILL-1" }] : [{ type: "C-ALONE" }],
    })),
    globalClues: [],
  };
  assert.deepEqual(validatePuzzle(result), []);
  return result;
}

/** Een oplossing waarin "Persoon i+1" op de cel `cells[i]` staat. */
function solutionOf(cells: Cell[]): Solution {
  return {
    formatVersion: 1,
    placements: Object.fromEntries(cells.map((cell, index) => [`Persoon ${index + 1}`, cell])),
  };
}

/** Rij r staat in kolom `columns[r]`. */
function permutation(columns: number[]): Cell[] {
  return columns.map((column, row) => [row, column]);
}

function rulesOf(errors: ValidationError[]): string[] {
  return errors.map((error) => error.rule).sort();
}

function assertNoRequirement(errors: ValidationError[]): void {
  for (const error of errors) {
    assert.equal(error.requirement, undefined, `${error.rule} hoort geen requirement te hebben`);
    assert.ok(error.message.length > 0);
  }
}

// ---------------------------------------------------------------------------
// R-OBJ-1, R-OBJ-2, R-OBJ-CAT: de catalogus in de oplossingscontrole
// ---------------------------------------------------------------------------

/** De catalogus uit spec §2.3, los van de implementatie opgeschreven. */
const occupiableTypes = ["chair", "armchair", "sofa", "stool", "bed", "rug", "puddle"];
const blockingTypes = ["table", "plant", "cactus", "cabinet", "bookshelf", "tv", "piano", "fireplace", "statue", "barrel", "desk"];

test("R-OBJ-CAT: de catalogus van de implementatie bevat precies de 18 typen uit de spec", () => {
  assert.deepEqual(Object.keys(OBJECT_CATALOG).sort(), [...occupiableTypes, ...blockingTypes].sort());
});

for (const [types, expected, rule] of [
  [occupiableTypes, [], "R-OBJ-2"],
  [blockingTypes, ["R-PLACE-4"], "R-OBJ-1"],
] as const) {
  for (const type of types) {
    test(`${rule}: een persoon op een ${type} geeft ${expected.length === 0 ? "geen fouten" : "precies R-PLACE-4"}`, () => {
      const puzzle = squarePuzzle(6, [{ type: type as ObjectType, cells: [[2, 2]] }]);
      const errors = validateSolution(puzzle, solutionOf(permutation([0, 1, 2, 3, 4, 5])));
      assert.deepEqual(rulesOf(errors), expected);
      assertNoRequirement(errors);
    });
  }
}

test("R-OBJ-2: een persoon op de tweede cel van een object van 2 cellen mag op een bezetbaar type staan", () => {
  const puzzle = squarePuzzle(6, [{ type: "chair", cells: [[2, 1], [2, 2]] }]);
  assert.deepEqual(validateSolution(puzzle, solutionOf(permutation([0, 1, 2, 3, 4, 5]))), []);
});

test("R-OBJ-1: een persoon naast (niet op) een blokkerend object is geen schending", () => {
  const puzzle = squarePuzzle(6, [{ type: "piano", cells: [[2, 3]] }]);
  assert.deepEqual(validateSolution(puzzle, solutionOf(permutation([0, 1, 2, 3, 4, 5]))), []);
});

test("R-PLACE-4: [r, c] is rij, kolom: een persoon op [4,1] staat niet op een piano op [1,4]", () => {
  const puzzle = squarePuzzle(6, [{ type: "piano", cells: [[1, 4]] }]);
  assert.deepEqual(validateSolution(puzzle, solutionOf(permutation([0, 2, 3, 4, 1, 5]))), []);
  const errors = validateSolution(puzzle, solutionOf(permutation([0, 4, 3, 2, 1, 5])));
  assert.deepEqual(rulesOf(errors), ["R-PLACE-4"]);
  assert.match(errors[0]!.message, /Persoon 2/);
});

test("R-PLACE-4: twee personen op twee verschillende blokkerende cellen geven alleen R-PLACE-4-fouten", () => {
  const puzzle = squarePuzzle(6, [
    { type: "plant", cells: [[0, 0]] },
    { type: "table", cells: [[1, 1], [1, 2]] },
  ]);
  const errors = validateSolution(puzzle, solutionOf(permutation([0, 1, 2, 3, 4, 5])));
  assert.deepEqual(rulesOf(errors), ["R-PLACE-4", "R-PLACE-4"]);
  assertNoRequirement(errors);
});

// ---------------------------------------------------------------------------
// R-PLACE-1 t/m R-PLACE-4: geldige randgevallen en combinaties
// ---------------------------------------------------------------------------

const validPermutations: Array<{ name: string; size: number; columns: number[] }> = [
  { name: "de diagonaal", size: 6, columns: [0, 1, 2, 3, 4, 5] },
  { name: "de antidiagonaal", size: 6, columns: [5, 4, 3, 2, 1, 0] },
  { name: "de hoeken [0,5] en [5,0] bezet", size: 6, columns: [5, 1, 2, 3, 4, 0] },
  { name: "de hoeken [0,0] en [5,5] bezet", size: 6, columns: [0, 2, 4, 1, 3, 5] },
  { name: "een 2×2-raster, eerste oplossing", size: 2, columns: [0, 1] },
  { name: "een 2×2-raster, tweede oplossing", size: 2, columns: [1, 0] },
  { name: "een 3×3-raster", size: 3, columns: [1, 2, 0] },
  { name: "een 7×7-raster", size: 7, columns: [3, 6, 2, 5, 1, 4, 0] },
  { name: "een 16×16-raster (antidiagonaal)", size: 16, columns: Array.from({ length: 16 }, (_, r) => 15 - r) },
];

for (const { name, size, columns } of validPermutations) {
  test(`R-PLACE-1: een geldige plaatsing, ${name}, levert geen fouten op`, () => {
    assert.deepEqual(validateSolution(squarePuzzle(size), solutionOf(permutation(columns))), []);
  });
}

test("R-PLACE-1: drie personen in één rij (kolommen allemaal verschillend) schenden alleen R-PLACE-1", () => {
  const errors = validateSolution(squarePuzzle(6), solutionOf([[0, 0], [0, 1], [0, 2], [3, 3], [4, 4], [5, 5]]));
  assert.deepEqual([...new Set(rulesOf(errors))], ["R-PLACE-1"]);
  assertNoRequirement(errors);
});

test("R-PLACE-1: twee personen in één rij en twee in één kolom, op verschillende cellen, schenden R-PLACE-1 en R-PLACE-2 maar niet R-PLACE-3", () => {
  // Rij 0: Persoon 1 en 2. Kolom 1: Persoon 2 en 3. Geen twee personen delen een cel.
  const errors = validateSolution(squarePuzzle(6), solutionOf([[0, 0], [0, 1], [2, 1], [3, 3], [4, 4], [5, 5]]));
  assert.deepEqual(rulesOf(errors), ["R-PLACE-1", "R-PLACE-2"]);
  assertNoRequirement(errors);
});

for (const cell of [[0, 0], [5, 5], [0, 5], [5, 0]] satisfies Cell[]) {
  test(`R-PLACE-3: twee personen op de randcel [${cell}] schenden precies R-PLACE-1, R-PLACE-2 en R-PLACE-3`, () => {
    const cells = permutation([0, 1, 2, 3, 4, 5]);
    cells[1] = cell;
    cells[0] = cell;
    const errors = validateSolution(squarePuzzle(6), solutionOf(cells));
    assert.deepEqual(rulesOf(errors), ["R-PLACE-1", "R-PLACE-2", "R-PLACE-3"]);
    assertNoRequirement(errors);
  });
}

test("R-PLACE-3: twee personen op één blokkerende cel schenden R-PLACE-1, -2, -3 en -4", () => {
  const puzzle = squarePuzzle(6, [{ type: "piano", cells: [[1, 1]] }]);
  const cells = permutation([0, 1, 2, 3, 4, 5]);
  cells[0] = [1, 1];
  const errors = validateSolution(puzzle, solutionOf(cells));
  assert.deepEqual([...new Set(rulesOf(errors))], ["R-PLACE-1", "R-PLACE-2", "R-PLACE-3", "R-PLACE-4"]);
  assertNoRequirement(errors);
});

// ---------------------------------------------------------------------------
// §3 (definitie oplossing), R-GRID-3: onvolledige of onjuiste toewijzingen
// ---------------------------------------------------------------------------

test("G-4: een persoon ontbreekt én een onbekende persoon staat erin: beide worden gemeld", () => {
  const solution = solutionOf(permutation([0, 1, 2, 3, 4, 5]));
  delete solution.placements["Persoon 6"];
  solution.placements["Persoon 66"] = [5, 5];
  const errors = validateSolution(squarePuzzle(6), solution);
  assert.deepEqual(rulesOf(errors), ["G-4", "G-4"]);
  assertNoRequirement(errors);
  assert.ok(errors.some((error) => error.message.includes("Persoon 6") && !error.message.includes("Persoon 66")));
  assert.ok(errors.some((error) => error.message.includes("Persoon 66")));
});

test("G-4: namen zijn hoofdlettergevoelig: een oplossing voor 'bas' vult de puzzelpersoon 'Bas' niet in", () => {
  const puzzle = squarePuzzle(2);
  puzzle.persons[1]!.name = "Bas";
  const errors = validateSolution(puzzle, { formatVersion: 1, placements: { "Persoon 1": [0, 0], bas: [1, 1] } });
  assert.deepEqual(rulesOf(errors), ["G-4", "G-4"]);
  assert.ok(errors.some((error) => error.message.includes("Bas")));
  assert.ok(errors.some((error) => error.message.includes("bas")));
});

test("G-4: een lege oplossing meldt elke persoon als ontbrekend", () => {
  const errors = validateSolution(squarePuzzle(6), { formatVersion: 1, placements: {} });
  assert.deepEqual(rulesOf(errors), Array(6).fill("G-4"));
  for (let n = 1; n <= 6; n++) {
    assert.ok(errors.some((error) => error.message.includes(`Persoon ${n}`)));
  }
});

test("G-4: persoonsnamen die ingebouwde eigenschappen zijn, werken in een oplossing (geldig, ontbrekend en onbekend)", () => {
  const puzzle = squarePuzzle(3);
  puzzle.persons[1]!.name = "__proto__";
  puzzle.persons[2]!.name = "constructor";
  const text = `{"formatVersion":1,"placements":{"Persoon 1":[0,0],"__proto__":[1,1],"constructor":[2,2]}}`;
  const parsed = parseSolution(text);
  assert.ok(parsed.ok);
  assert.deepEqual(validateSolution(puzzle, parsed.value), []);

  const missing = parseSolution(`{"formatVersion":1,"placements":{"Persoon 1":[0,0],"constructor":[2,2]}}`);
  assert.ok(missing.ok);
  const errors = validateSolution(puzzle, missing.value);
  assert.deepEqual(rulesOf(errors), ["G-4"]);
  assert.match(errors[0]!.message, /__proto__/);

  const unknown = parseSolution(`{"formatVersion":1,"placements":{"Persoon 1":[0,0],"__proto__":[1,1],"toString":[2,2]}}`);
  assert.ok(unknown.ok);
  assert.deepEqual(rulesOf(validateSolution(puzzle, unknown.value)), ["G-4", "G-4"]);
});

test("R-GRID-3: een persoon buiten het raster wordt bij naam gemeld, ook als er verder een rij dubbel bezet is", () => {
  const solution = solutionOf([[0, 0], [0, 1], [2, 2], [3, 3], [4, 4], [5, 6]]);
  const errors = validateSolution(squarePuzzle(6), solution);
  assert.ok(errors.some((error) => error.rule === "R-GRID-3" && error.message.includes("Persoon 6")));
  assertNoRequirement(errors);
});

// ---------------------------------------------------------------------------
// G-4: inlezen, afwijzen en round-trip, aanvullend
// ---------------------------------------------------------------------------

function fixtureText(): string {
  return readFixture("valid-6x6.puzzle.json");
}

const wrongVersions = ['"1"', "null", "1.5", "true", "[1]", "{}", "0", "-1", "2", '"v1"'];
for (const version of wrongVersions) {
  test(`G-4: formatVersion ${version} wordt afgewezen als puzzel en als oplossing, met een fout die formatVersion noemt`, () => {
    const puzzle = parsePuzzle(fixtureText().replace('"formatVersion": 1', `"formatVersion": ${version}`));
    assert.ok(!puzzle.ok);
    assert.equal(puzzle.errors.length, 1);
    assert.equal(puzzle.errors[0]!.rule, "G-4");
    assert.equal(puzzle.errors[0]!.requirement, undefined);
    assert.match(puzzle.errors[0]!.message, /formatVersion/);

    const solution = parseSolution(`{"formatVersion": ${version}, "placements": {}}`);
    assert.ok(!solution.ok);
    assert.equal(solution.errors.length, 1);
    assert.equal(solution.errors[0]!.rule, "G-4");
    assert.match(solution.errors[0]!.message, /formatVersion/);
  });
}

test("G-4: formatVersion 1.0 in de tekst is het getal 1 en wordt geaccepteerd", () => {
  const result = parsePuzzle(fixtureText().replace('"formatVersion": 1', '"formatVersion": 1.0'));
  assert.ok(result.ok);
});

const notJson = ["", "   ", "{", "}", "undefined", "{'formatVersion': 1}", '{"formatVersion": 1,}', '{"formatVersion": 1} x', "NaN"];
for (const text of notJson) {
  test(`G-4: ${JSON.stringify(text)} is geen geldige JSON en wordt als parse-fout afgewezen (puzzel en oplossing)`, () => {
    for (const result of [parsePuzzle(text), parseSolution(text)]) {
      assert.ok(!result.ok);
      assert.equal(result.errors.length, 1);
      assert.equal(result.errors[0]!.rule, "G-4");
      assert.equal(result.errors[0]!.requirement, undefined);
      assert.match(result.errors[0]!.message, /JSON/);
    }
  });
}

test("G-4: een puzzel met alleen een geldige formatVersion noemt alle ontbrekende velden", () => {
  const result = parsePuzzle('{"formatVersion": 1}');
  assert.ok(!result.ok);
  const joined = result.errors.map((error) => error.message).join("\n");
  for (const field of ["size", "rooms", "roomGrid", "objects", "persons"]) {
    assert.match(joined, new RegExp(field));
  }
  assert.doesNotMatch(joined, /difficulty/);
});

test("G-4: een puzzel zonder objecten (lege lijst) wordt ingelezen, geldig bevonden en round-trip diep-gelijk", () => {
  const puzzle = squarePuzzle(2);
  const first = parsePuzzle(serializePuzzle(puzzle));
  assert.ok(first.ok);
  assert.deepEqual(validatePuzzle(first.value), []);
  const second = parsePuzzle(serializePuzzle(first.value));
  assert.ok(second.ok);
  assert.deepEqual(second.value, first.value);
  assert.deepEqual(first.value, puzzle);
});

test("G-4: namen met niet-ASCII-tekens overleven een round-trip van puzzel en oplossing", () => {
  const puzzle = squarePuzzle(2);
  puzzle.persons[0]!.name = "Zoë 🕵️";
  puzzle.rooms[0]!.name = "Café ☕";
  const parsed = parsePuzzle(serializePuzzle(puzzle));
  assert.ok(parsed.ok);
  assert.deepEqual(parsed.value, puzzle);

  const solution: Solution = { formatVersion: 1, placements: { "Zoë 🕵️": [0, 0], "Persoon 2": [1, 1] } };
  const parsedSolution = parseSolution(serializeSolution(solution));
  assert.ok(parsedSolution.ok);
  assert.deepEqual(parsedSolution.value, solution);
  assert.deepEqual(validateSolution(puzzle, parsedSolution.value), []);
});

test("G-4: de volgorde van de sleutels en witruimte in de JSON veranderen de ingelezen puzzel niet", () => {
  const baseline = parsePuzzle(fixtureText());
  assert.ok(baseline.ok);
  const raw = JSON.parse(fixtureText());
  const reversed = Object.fromEntries(Object.entries(raw).reverse());
  for (const text of [JSON.stringify(reversed), JSON.stringify(raw), JSON.stringify(reversed, null, "\t"), `\n  ${JSON.stringify(raw)}\n\n`]) {
    const result = parsePuzzle(text);
    assert.ok(result.ok);
    assert.deepEqual(result.value, baseline.value);
  }
});

test("ALG: het inlezen van een puzzel en het valideren wijzigen het resultaat van een tweede inlezing niet", () => {
  const first = parsePuzzle(fixtureText());
  const second = parsePuzzle(fixtureText());
  assert.ok(first.ok && second.ok);
  validatePuzzle(first.value);
  first.value.persons.pop();
  assert.equal(second.value.persons.length, 6);
});

function deepFreeze<T>(value: T): T {
  if (typeof value === "object" && value !== null) {
    for (const child of Object.values(value)) {
      deepFreeze(child);
    }
    Object.freeze(value);
  }
  return value;
}

test("ALG: validateSolution wijzigt zijn invoer niet en geeft bij herhaling hetzelfde resultaat", () => {
  const puzzle = deepFreeze(squarePuzzle(6, [{ type: "piano", cells: [[1, 1]] }]));
  const solution = deepFreeze(solutionOf([[0, 0], [1, 1], [1, 2], [3, 3], [4, 4], [5, 5]]));
  const first = validateSolution(puzzle, solution);
  assert.deepEqual(rulesOf(first), ["R-PLACE-1", "R-PLACE-4"]);
  assert.deepEqual(validateSolution(puzzle, solution), first);
});

test("R-GRID-2: een geldige 150×150-oplossing wordt zonder fouten gecontroleerd", () => {
  const size = 150;
  assert.deepEqual(
    validateSolution(squarePuzzle(size), solutionOf(permutation(Array.from({ length: size }, (_, r) => (r * 7) % size)))),
    [],
  );
});
