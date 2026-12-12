import { test } from "node:test";
import assert from "node:assert/strict";
import { readFixture } from "./fixture-loader.js";
import type { ValidationError } from "./format.js";
import { parsePuzzle, type Cell, type Puzzle } from "./puzzle.js";
import { parseSolution, serializeSolution, validateSolution, type Solution } from "./solution.js";
import { validatePuzzle } from "./validate-puzzle.js";

/*
 * De geldige puzzel met de geldige oplossing (src/model/fixtures/valid-6x6.*.json).
 * k = keuken, b = bar, s = salon; hoofdletter = de eerste letter van een persoon.
 *
 *        c0 c1 c2 c3 c4 c5
 *   r0    k  k  k  C  b  b     table [0,0]+[0,1], armchair [0,5]
 *   r1    k  A  k  b  b  b
 *   r2    B  k  s  b  b  b
 *   r3    s  s  s  s  b  D     piano [3,4]
 *   r4    s  s  E  s  s  s     chair [4,1]+[4,2]: Eva zit op de chair
 *   r5    s  s  s  s  F  s     plant [5,0]
 */

const solutionJson = readFixture("valid-6x6.solution.json");

function validPuzzle(): Puzzle {
  const result = parsePuzzle(readFixture("valid-6x6.puzzle.json"));
  assert.ok(result.ok);
  assert.deepEqual(validatePuzzle(result.value), []);
  return result.value;
}

/** De geldige oplossing, met de gegeven personen op een andere cel. */
function solutionWith(moves: Record<string, Cell> = {}): Solution {
  const result = parseSolution(solutionJson);
  assert.ok(result.ok);
  return { ...result.value, placements: { ...result.value.placements, ...moves } };
}

/** Alleen `rule` en `requirement`, gesorteerd op regel, om de foutenlijst exact te vergelijken. */
function ids(errors: ValidationError[]): Array<{ rule: string; requirement: string | undefined }> {
  return errors
    .map(({ rule, requirement }) => ({ rule, requirement }))
    .sort((x, y) => x.rule.localeCompare(y.rule));
}

/** Leest `json` in en geeft de fouten terug; faalt als de oplossing niet is afgewezen. */
function rejection(json: string): ValidationError[] {
  const result = parseSolution(json);
  assert.ok(!result.ok, "de oplossing had afgewezen moeten worden");
  assert.ok(result.errors.length > 0, "een afwijzing noemt minstens één fout");
  for (const error of result.errors) {
    assert.equal(error.rule, "G-4");
    assert.equal("requirement" in error, false, "een formaatfout heeft geen requirement");
  }
  return result.errors;
}

test("G-4: een geldige oplossing-fixture wordt ingelezen", () => {
  const result = parseSolution(solutionJson);
  assert.ok(result.ok);
  assert.equal(result.value.formatVersion, 1);
  assert.deepEqual(result.value.placements.Anna, [1, 1]);
  assert.equal(Object.keys(result.value.placements).length, 6);
});

test("G-4: een oplossing serialiseren en opnieuw inlezen geeft een diep-gelijke oplossing", () => {
  const first = parseSolution(solutionJson);
  assert.ok(first.ok);
  const second = parseSolution(serializeSolution(first.value));
  assert.ok(second.ok);
  assert.deepEqual(second.value, first.value);
});

const wrongFormats: Array<{ name: string; json: string; mentions: RegExp }> = [
  { name: "formatVersion 2", json: '{"formatVersion":2,"placements":{}}', mentions: /formatVersion/ },
  { name: "geen formatVersion", json: '{"placements":{}}', mentions: /formatVersion/ },
  { name: "geen placements", json: '{"formatVersion":1}', mentions: /placements/ },
  { name: "placements als lijst", json: '{"formatVersion":1,"placements":[[0,0]]}', mentions: /placements/ },
  { name: "een cel met één coördinaat", json: '{"formatVersion":1,"placements":{"Anna":[1]}}', mentions: /Anna/ },
  { name: "een cel met een breuk", json: '{"formatVersion":1,"placements":{"Anna":[1.5,2]}}', mentions: /Anna/ },
  { name: "een cel als tekst", json: '{"formatVersion":1,"placements":{"Anna":"R2C2"}}', mentions: /Anna/ },
  { name: "tekst die geen geldige JSON is", json: '{"formatVersion":1,', mentions: /JSON/ },
  { name: "JSON die geen object is", json: "[]", mentions: /object/ },
];

for (const { name, json, mentions } of wrongFormats) {
  test(`G-4: een oplossing met ${name} wordt afgewezen`, () => {
    const errors = rejection(json);
    assert.equal(errors.length, 1);
    assert.match(errors[0]!.message, mentions);
  });
}

test("R-PLACE-1: een oplossing met één persoon per rij en per kolom, één op een chair, levert geen fouten op", () => {
  // Dekt ook R-PLACE-2, R-PLACE-3, R-PLACE-4 en R-OBJ-2 voor het geldige geval.
  const puzzle = validPuzzle();
  const solution = solutionWith();
  const chairCells = puzzle.objects.find((object) => object.type === "chair")?.cells;
  assert.deepEqual(chairCells?.filter((cell) => cell.join() === solution.placements.Eva?.join()), [[4, 2]]);
  assert.deepEqual(validateSolution(puzzle, solution), []);
});

test("R-OBJ-2: een persoon op een armchair is toegestaan", () => {
  // Carla en Daan ruilen van kolom; Carla zit dan op de armchair op [0,5].
  assert.deepEqual(validateSolution(validPuzzle(), solutionWith({ Carla: [0, 5], Daan: [3, 3] })), []);
});

test("R-PLACE-1: twee personen in rij 2, met allemaal verschillende kolommen, geeft precies één fout", () => {
  const errors = validateSolution(validPuzzle(), solutionWith({ Carla: [2, 3] }));
  assert.deepEqual(ids(errors), [{ rule: "R-PLACE-1", requirement: undefined }]);
  assert.equal("requirement" in errors[0]!, false);
  assert.match(errors[0]!.message, /rij 2/);
  assert.match(errors[0]!.message, /Bas/);
  assert.match(errors[0]!.message, /Carla/);
});

test("R-PLACE-2: twee personen in kolom 3, met allemaal verschillende rijen, geeft precies één fout", () => {
  const errors = validateSolution(validPuzzle(), solutionWith({ Finn: [5, 3] }));
  assert.deepEqual(ids(errors), [{ rule: "R-PLACE-2", requirement: undefined }]);
  assert.match(errors[0]!.message, /kolom 3/);
  assert.match(errors[0]!.message, /Carla/);
  assert.match(errors[0]!.message, /Finn/);
});

test("R-PLACE-3: twee personen op [1,1] schendt precies R-PLACE-1, R-PLACE-2 en R-PLACE-3", () => {
  const errors = validateSolution(validPuzzle(), solutionWith({ Bas: [1, 1] }));
  assert.deepEqual(ids(errors), [
    { rule: "R-PLACE-1", requirement: undefined },
    { rule: "R-PLACE-2", requirement: undefined },
    { rule: "R-PLACE-3", requirement: undefined },
  ]);
  const sameCell = errors.find((error) => error.rule === "R-PLACE-3");
  assert.match(sameCell!.message, /\[1,1\]/);
});

test("R-PLACE-4: een persoon op een cel met een piano geeft precies één fout", () => {
  // Daan en Finn ruilen van kolom; Daan staat dan op de piano op [3,4].
  const errors = validateSolution(validPuzzle(), solutionWith({ Daan: [3, 4], Finn: [5, 5] }));
  assert.deepEqual(ids(errors), [{ rule: "R-PLACE-4", requirement: undefined }]);
  assert.match(errors[0]!.message, /Daan/);
  assert.match(errors[0]!.message, /piano/);
});

test("R-PLACE-4: een persoon op de tweede cel van een table van 2 cellen geeft precies één fout", () => {
  // Anna en Carla ruilen van kolom; Carla staat dan op de table op [0,1].
  const errors = validateSolution(validPuzzle(), solutionWith({ Carla: [0, 1], Anna: [1, 3] }));
  assert.deepEqual(ids(errors), [{ rule: "R-PLACE-4", requirement: undefined }]);
  assert.match(errors[0]!.message, /Carla/);
  assert.match(errors[0]!.message, /table/);
});

test("R-PLACE-4: een persoon op een blokkerende cel die twee keer in hetzelfde object staat geeft precies één fout", () => {
  // Dezelfde cel twee keer in één object komt door validatePuzzle heen (geen spec-regel verbiedt het).
  const puzzle = validPuzzle();
  puzzle.objects.push({ type: "cactus", cells: [[2, 2], [2, 2]] });
  assert.deepEqual(validatePuzzle(puzzle), []);
  // Bas en Eva ruilen van kolom; Bas staat dan op de cactus op [2,2].
  const errors = validateSolution(puzzle, solutionWith({ Bas: [2, 2], Eva: [4, 0] }));
  assert.deepEqual(ids(errors), [{ rule: "R-PLACE-4", requirement: undefined }]);
  assert.match(errors[0]!.message, /Bas/);
  assert.match(errors[0]!.message, /cactus/);
});

test("R-GRID-2: een oplossing op een 2×2-puzzel wordt net zo gecontroleerd", () => {
  const puzzle: Puzzle = {
    formatVersion: 1,
    size: 2,
    difficulty: "makkelijk",
    rooms: [
      { id: "a", name: "Atelier" },
      { id: "b", name: "Bibliotheek" },
    ],
    roomGrid: [
      ["a", "a"],
      ["b", "b"],
    ],
    objects: [],
    persons: [
      { name: "Anna", gender: "v", role: "victim", clues: [{ type: "R-KILL-1" }] },
      { name: "Bas", gender: "m", role: "suspect", clues: [{ type: "C-ALONE" }] },
    ],
    globalClues: [],
  };
  assert.deepEqual(validatePuzzle(puzzle), []);
  const diagonal: Solution = { formatVersion: 1, placements: { Anna: [0, 0], Bas: [1, 1] } };
  assert.deepEqual(validateSolution(puzzle, diagonal), []);
  const sameRow: Solution = { formatVersion: 1, placements: { Anna: [0, 0], Bas: [0, 1] } };
  assert.deepEqual(ids(validateSolution(puzzle, sameRow)), [{ rule: "R-PLACE-1", requirement: undefined }]);
});

test("G-4: een oplossing waarin een persoon ontbreekt wordt afgewezen met een fout die de persoon noemt", () => {
  const solution = solutionWith();
  delete solution.placements.Finn;
  const errors = validateSolution(validPuzzle(), solution);
  assert.deepEqual(ids(errors), [{ rule: "G-4", requirement: undefined }]);
  assert.match(errors[0]!.message, /Finn/);
});

test('G-4: een oplossing met een onbekende persoon "Zoë" wordt afgewezen met een fout die de persoon noemt', () => {
  const errors = validateSolution(validPuzzle(), solutionWith({ Zoë: [0, 0] }));
  assert.deepEqual(ids(errors), [{ rule: "G-4", requirement: undefined }]);
  assert.match(errors[0]!.message, /Zoë/);
});

test("G-4: een ontbrekende persoon wordt ook gevonden als zijn naam een ingebouwde eigenschap is", () => {
  const puzzle = validPuzzle();
  puzzle.persons[5]!.name = "toString";
  const solution = solutionWith();
  delete solution.placements.Finn;
  const errors = validateSolution(puzzle, solution);
  assert.deepEqual(ids(errors), [{ rule: "G-4", requirement: undefined }]);
  assert.match(errors[0]!.message, /toString/);
});

for (const cell of [[0, 6], [6, 3], [-1, 3], [0, -1]] satisfies Cell[]) {
  test(`R-GRID-3: een persoon op [${cell}] in een 6×6-raster wordt afgewezen met een fout die de cel noemt`, () => {
    const errors = validateSolution(validPuzzle(), solutionWith({ Carla: cell }));
    assert.deepEqual(ids(errors), [{ rule: "R-GRID-3", requirement: undefined }]);
    assert.match(errors[0]!.message, /Carla/);
    assert.ok(errors[0]!.message.includes(`[${cell}]`));
  });
}

test("G-4: een oplossing met de verkeerde vorm geeft bij valideren een formaatfout in plaats van een crash", () => {
  const solution = { formatVersion: 1, placements: { Anna: "R2C2" } } as unknown as Solution;
  const errors = validateSolution(validPuzzle(), solution);
  assert.deepEqual(ids(errors), [{ rule: "G-4", requirement: undefined }]);
});
