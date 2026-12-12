import { test } from "node:test";
import assert from "node:assert/strict";
import { readFixture } from "./fixture-loader.js";
import type { ValidationError } from "./format.js";
import { parsePuzzle, serializePuzzle } from "./puzzle.js";

const validJson = readFixture("valid-6x6.puzzle.json");

/** De geldige fixture als ruwe JSON-waarde, om er één afwijking in aan te brengen. */
function rawPuzzle(): Record<string, any> {
  return JSON.parse(validJson);
}

/** Leest `json` in en geeft de fouten terug; faalt als de puzzel niet is afgewezen. */
function rejection(json: string): ValidationError[] {
  const result = parsePuzzle(json);
  assert.equal(result.ok, false, "de puzzel had afgewezen moeten worden");
  assert.ok(!result.ok);
  assert.ok(result.errors.length > 0, "een afwijzing noemt minstens één fout");
  for (const error of result.errors) {
    assert.equal(error.rule, "G-4");
    assert.equal("requirement" in error, false, "een formaatfout heeft geen requirement");
  }
  return result.errors;
}

test("G-4: een geldige puzzel-fixture wordt ingelezen", () => {
  const result = parsePuzzle(validJson);
  assert.ok(result.ok);
  const puzzle = result.value;
  assert.equal(puzzle.formatVersion, 1);
  assert.equal(puzzle.size, 6);
  assert.equal(puzzle.difficulty, "makkelijk");
  assert.deepEqual(puzzle.rooms[1], { id: "bar", name: "Bar" });
  assert.equal(puzzle.roomGrid[2]?.[2], "salon");
  assert.deepEqual(puzzle.objects[0], { type: "table", cells: [[0, 0], [0, 1]] });
  assert.deepEqual(puzzle.persons[0], { name: "Anna", gender: "v", role: "victim", clues: [{ type: "R-KILL-1" }] });
  assert.deepEqual(puzzle.persons[3]?.clues, [{ type: "C-BESIDE", object: "piano" }]);
  assert.equal(puzzle.persons.length, 6);
  assert.deepEqual(puzzle.globalClues, []);
});

test("G-4: serialiseren en opnieuw inlezen geeft een diep-gelijke puzzel", () => {
  const first = parsePuzzle(validJson);
  assert.ok(first.ok);
  const second = parsePuzzle(serializePuzzle(first.value));
  assert.ok(second.ok);
  assert.deepEqual(second.value, first.value);
});

test("G-4: formatVersion 2 wordt afgewezen met een fout die formatVersion noemt", () => {
  const errors = rejection(JSON.stringify({ ...rawPuzzle(), formatVersion: 2 }));
  assert.equal(errors.length, 1);
  assert.match(errors[0]!.message, /formatVersion/);
});

test("G-4: een ontbrekende formatVersion wordt afgewezen met een fout die formatVersion noemt", () => {
  const raw = rawPuzzle();
  delete raw.formatVersion;
  const errors = rejection(JSON.stringify(raw));
  assert.equal(errors.length, 1);
  assert.match(errors[0]!.message, /formatVersion/);
});

test("G-4: ontbrekende persons worden afgewezen met een fout die persons noemt", () => {
  const raw = rawPuzzle();
  delete raw.persons;
  const errors = rejection(JSON.stringify(raw));
  assert.equal(errors.length, 1);
  assert.match(errors[0]!.message, /persons/);
});

test("G-4: tekst die geen geldige JSON is wordt afgewezen als parse-fout", () => {
  for (const json of ["", "{", "{ formatVersion: 1 }", validJson.slice(0, -3)]) {
    const errors = rejection(json);
    assert.equal(errors.length, 1);
    assert.match(errors[0]!.message, /JSON/);
  }
});

test("G-4: JSON die geen object is wordt afgewezen", () => {
  for (const json of ["null", "[]", "42", '"puzzel"']) {
    rejection(json);
  }
});

const wrongShapes: Array<{ name: string; field: RegExp; mutate: (raw: Record<string, any>) => void }> = [
  { name: "size als tekst", field: /size/, mutate: (raw) => (raw.size = "6") },
  { name: "size met een breuk", field: /size/, mutate: (raw) => (raw.size = 6.5) },
  { name: "geen rooms", field: /rooms/, mutate: (raw) => delete raw.rooms },
  { name: "een kamer zonder id", field: /rooms\[1\]\.id/, mutate: (raw) => delete raw.rooms[1].id },
  { name: "een kamernaam als getal", field: /rooms\[0\]\.name/, mutate: (raw) => (raw.rooms[0].name = 7) },
  { name: "geen roomGrid", field: /roomGrid/, mutate: (raw) => delete raw.roomGrid },
  { name: "een roomGrid-rij die geen lijst is", field: /roomGrid\[2\]/, mutate: (raw) => (raw.roomGrid[2] = "salon") },
  { name: "een roomGrid-cel als getal", field: /roomGrid\[0\]\[3\]/, mutate: (raw) => (raw.roomGrid[0][3] = 1) },
  { name: "objects als object", field: /objects/, mutate: (raw) => (raw.objects = {}) },
  { name: "een object zonder type", field: /objects\[2\]\.type/, mutate: (raw) => delete raw.objects[2].type },
  { name: "een object zonder cells", field: /objects\[2\]\.cells/, mutate: (raw) => delete raw.objects[2].cells },
  { name: "een cel met één coördinaat", field: /objects\[0\]\.cells\[1\]/, mutate: (raw) => (raw.objects[0].cells[1] = [0]) },
  { name: "een cel met drie coördinaten", field: /objects\[0\]\.cells\[1\]/, mutate: (raw) => (raw.objects[0].cells[1] = [0, 1, 2]) },
  { name: "een cel met een breuk", field: /objects\[0\]\.cells\[0\]/, mutate: (raw) => (raw.objects[0].cells[0] = [0.5, 0]) },
  { name: "een persoon die geen object is", field: /persons\[3\]/, mutate: (raw) => (raw.persons[3] = "Daan") },
  { name: "een persoon zonder naam", field: /persons\[3\]\.name/, mutate: (raw) => delete raw.persons[3].name },
  { name: "een persoon zonder gender", field: /persons\[3\]\.gender/, mutate: (raw) => delete raw.persons[3].gender },
  { name: "een persoon zonder role", field: /persons\[3\]\.role/, mutate: (raw) => delete raw.persons[3].role },
  { name: "een persoon zonder clues", field: /persons\[3\]\.clues/, mutate: (raw) => delete raw.persons[3].clues },
  { name: "clues als object", field: /persons\[3\]\.clues/, mutate: (raw) => (raw.persons[3].clues = {}) },
  { name: "een clue als tekst", field: /persons\[3\]\.clues\[0\]/, mutate: (raw) => (raw.persons[3].clues[0] = "Was in de bar.") },
  { name: "een clue zonder type", field: /persons\[3\]\.clues\[0\]\.type/, mutate: (raw) => delete raw.persons[3].clues[0].type },
  { name: "een clue-type als getal", field: /persons\[3\]\.clues\[0\]\.type/, mutate: (raw) => (raw.persons[3].clues[0].type = 7) },
  {
    name: "een clue met negated als tekst",
    field: /persons\[3\]\.clues\[0\]\.negated/,
    mutate: (raw) => (raw.persons[3].clues[0].negated = "ja"),
  },
  { name: "geen globalClues", field: /globalClues/, mutate: (raw) => delete raw.globalClues },
  { name: "globalClues als object", field: /globalClues/, mutate: (raw) => (raw.globalClues = {}) },
  { name: "een globale clue zonder type", field: /globalClues\[0\]\.type/, mutate: (raw) => (raw.globalClues = [{}]) },
  {
    name: "een globale clue met negated als getal",
    field: /globalClues\[0\]\.negated/,
    mutate: (raw) => (raw.globalClues = [{ type: "G-NO-EMPTY", negated: 0 }]),
  },
];

for (const { name, field, mutate } of wrongShapes) {
  test(`G-4: ${name} wordt afgewezen met een fout die het veld noemt`, () => {
    const raw = rawPuzzle();
    mutate(raw);
    const errors = rejection(JSON.stringify(raw));
    assert.equal(errors.length, 1);
    assert.match(errors[0]!.message, field);
  });
}

test("G-4: twee kamers met hetzelfde id worden afgewezen, want roomGrid is dan niet eenduidig", () => {
  const raw = rawPuzzle();
  raw.rooms[2].id = "bar";
  const errors = rejection(JSON.stringify(raw));
  assert.equal(errors.length, 1);
  assert.match(errors[0]!.message, /rooms\[2\]\.id/);
});

test("G-4: het inlezen meldt alle formaatfouten, niet alleen de eerste", () => {
  const raw = rawPuzzle();
  delete raw.persons;
  raw.size = "6";
  const errors = rejection(JSON.stringify(raw));
  assert.deepEqual(errors.map((error) => error.message.match(/persons|size/)?.[0]).sort(), ["persons", "size"]);
});

test("G-4: het inlezen controleert van een clue alleen de vorm, niet het type of de parameters", () => {
  // Onbekende typen en ongeldige parameters meldt de validatie, onder V-CLUE-WELLFORMED (zie validate-clues.test.ts).
  const raw = rawPuzzle();
  raw.persons[3].clues = [{ type: "C-NEAR" }, { type: "C-ROOM", room: "garage", negated: true }, { type: "C-ROW" }];
  raw.globalClues = [{ type: "G-COUNT-ROOM", room: "bar", k: "veel" }];
  const result = parsePuzzle(JSON.stringify(raw));
  assert.ok(result.ok);
  assert.deepEqual(result.value.persons[3]?.clues, raw.persons[3].clues);
  assert.deepEqual(result.value.globalClues, raw.globalClues);
});

test("D-1: een afwijkende of ontbrekende difficulty is geen reden om het inlezen te weigeren", () => {
  // D-1 is specifieker dan G-4: de validatie meldt hem (zie validate-puzzle.test.ts).
  const easy = parsePuzzle(JSON.stringify({ ...rawPuzzle(), difficulty: "easy" }));
  assert.ok(easy.ok);
  const raw = rawPuzzle();
  delete raw.difficulty;
  assert.ok(parsePuzzle(JSON.stringify(raw)).ok);
});
