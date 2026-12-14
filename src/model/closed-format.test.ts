import { test } from "node:test";
import assert from "node:assert/strict";
import { readFixture } from "./fixture-loader.js";
import type { ValidationError } from "./format.js";
import { parsePuzzle, serializePuzzle, type Puzzle } from "./puzzle.js";
import { parseSolution, serializeSolution, validateSolution, type Solution } from "./solution.js";
import { validatePuzzle } from "./validate-puzzle.js";

/*
 * G-5 (spec §6.5, besluit V31): het formaat is gesloten. Inlezen weigert elk veld dat
 * niet in §6.5 staat, serialiseren schrijft alleen de velden uit §6.5 weg.
 *
 * De tests gaan uit van valid-6x6.puzzle.json, met twee aanpassingen zodat elk niveau
 * uit de story een clue van het genoemde type heeft:
 *   persons[1] (Bas) heeft C-ROOM keuken, globalClues[0] is G-COUNT-ROOM bar 2.
 */

const ANNA = 0; // het slachtoffer
const BAS = 1;
const CARLA = 2;

const solutionJson = readFixture("valid-6x6.solution.json");

/** De basispuzzel als ruwe JSON-waarde, om er één afwijking in aan te brengen. */
function rawPuzzle(): Record<string, any> {
  const raw = JSON.parse(readFixture("valid-6x6.puzzle.json"));
  raw.persons[BAS].clues = [{ type: "C-ROOM", room: "keuken" }];
  raw.globalClues = [{ type: "G-COUNT-ROOM", room: "bar", k: 2 }];
  return raw;
}

/**
 * Zet `key` als eigen veld op `target`. Met defineProperty, want `target.__proto__ = x`
 * en `{ __proto__: x }` vervangen het prototype in plaats van een veld te maken.
 * `JSON.stringify` schrijft zo'n eigen veld gewoon weg, net als elk ander.
 */
function addField(target: object, key: string, value: unknown): void {
  Object.defineProperty(target, key, { value, enumerable: true, writable: true, configurable: true });
}

/** Leest `raw` in als JSON-tekst en geeft de ingelezen puzzel terug; faalt als hij is afgewezen. */
function parsed(raw: unknown): Puzzle {
  const result = parsePuzzle(JSON.stringify(raw));
  assert.ok(result.ok, `het inlezen had moeten slagen: ${JSON.stringify(result)}`);
  return result.value;
}

/** Leest `raw` in als JSON-tekst en geeft de fouten terug; faalt als de puzzel niet is afgewezen. */
function rejection(raw: unknown): ValidationError[] {
  const result = parsePuzzle(JSON.stringify(raw));
  assert.ok(!result.ok, "de puzzel had afgewezen moeten worden");
  return result.errors;
}

/** Controleert dat `errors` precies één G-5-fout per pad bevat, zonder requirement, en niets anders. */
function assertUnknownFields(errors: ValidationError[], paths: string[]): void {
  const shown = JSON.stringify(errors);
  assert.deepEqual(
    errors.map((error) => error.rule),
    paths.map(() => "G-5"),
    shown,
  );
  for (const error of errors) {
    assert.equal("requirement" in error, false, "een formaatfout heeft geen requirement");
  }
  for (const path of paths) {
    assert.equal(errors.filter((error) => error.message.includes(path)).length, 1, `${path} in ${shown}`);
  }
}

// ---------------------------------------------------------------------------
// De velden van §6.5, in de test zelf uitgeschreven (niet uit de productiecode)
// ---------------------------------------------------------------------------

const PUZZLE_FIELDS = ["formatVersion", "size", "difficulty", "rooms", "roomGrid", "objects", "persons", "globalClues"];
const ROOM_FIELDS = ["id", "name"];
const OBJECT_FIELDS = ["type", "cells"];
const PERSON_FIELDS = ["name", "gender", "role", "clues"];
const ALL_PARAMETERS = ["room", "object", "k", "person", "gender", "direction"];
const PARAMETERS_BY_TYPE: Record<string, string[]> = {
  "C-ROOM": ["room"],
  "G-EMPTY-ROOM": ["room"],
  "C-ON": ["object"],
  "C-BESIDE": ["object"],
  "C-ROW": ["k"],
  "C-COL": ["k"],
  "C-ROOM-CORNER": [],
  "C-ALONE": [],
  "G-NO-EMPTY": [],
  "R-KILL-1": [],
  "C-WITH": ["person"],
  "C-ALONE-WITH": ["person"],
  "C-WITH-GENDER": ["gender"],
  "C-DIR": ["direction", "person"],
  "C-OFFSET": ["direction", "person", "k"],
  "G-COUNT-ROOM": ["room", "k"],
};

/** De paden van alle velden in een ruwe puzzel die niet in §6.5 staan. */
function fieldsOutsideSpec(raw: Record<string, any>): string[] {
  const found: string[] = [];
  const check = (record: object, allowed: string[], path: string): void => {
    for (const key of Object.keys(record)) {
      if (!allowed.includes(key)) {
        found.push(`${path}${key}`);
      }
    }
  };
  const checkClue = (clue: Record<string, any>, path: string): void => {
    check(clue, ["type", "negated", ...(PARAMETERS_BY_TYPE[clue.type] ?? [])], path);
  };
  check(raw, PUZZLE_FIELDS, "");
  raw.rooms.forEach((room: object, index: number) => {
    check(room, ROOM_FIELDS, `rooms[${index}].`);
  });
  raw.objects.forEach((object: object, index: number) => {
    check(object, OBJECT_FIELDS, `objects[${index}].`);
  });
  raw.persons.forEach((person: Record<string, any>, index: number) => {
    check(person, PERSON_FIELDS, `persons[${index}].`);
    person.clues.forEach((clue: Record<string, any>, clueIndex: number) => {
      checkClue(clue, `persons[${index}].clues[${clueIndex}].`);
    });
  });
  raw.globalClues.forEach((clue: Record<string, any>, index: number) => {
    checkClue(clue, `globalClues[${index}].`);
  });
  return found;
}

// ---------------------------------------------------------------------------
// Inlezen: de bestaande fixtures en de basispuzzel
// ---------------------------------------------------------------------------

test("G-5: de fixtures gebruiken alleen velden uit §6.5: inlezen slaagt en valideren geeft geen fouten", () => {
  for (const name of ["valid-6x6.puzzle.json", "all-clue-types-6x6.puzzle.json"]) {
    const result = parsePuzzle(readFixture(name));
    assert.ok(result.ok, name);
    assert.deepEqual(validatePuzzle(result.value), [], name);
    assert.deepEqual(fieldsOutsideSpec(JSON.parse(readFixture(name))), [], name);
  }
  const puzzle = parsePuzzle(readFixture("valid-6x6.puzzle.json"));
  const solution = parseSolution(solutionJson);
  assert.ok(puzzle.ok && solution.ok);
  assert.deepEqual(validateSolution(puzzle.value, solution.value), []);
});

test("G-5: de basispuzzel van deze tests is geldig", () => {
  assert.deepEqual(validatePuzzle(parsed(rawPuzzle())), []);
  assert.deepEqual(fieldsOutsideSpec(rawPuzzle()), []);
});

// ---------------------------------------------------------------------------
// Inlezen: een onbekend veld op elk niveau
// ---------------------------------------------------------------------------

const unknownFields: Array<{ where: string; path: string; add: (raw: Record<string, any>) => void }> = [
  { where: "het hoogste niveau", path: "solution", add: (raw) => addField(raw, "solution", { Anna: [1, 1] }) },
  { where: "het hoogste niveau", path: "killer", add: (raw) => addField(raw, "killer", "Bas") },
  { where: "een kamer", path: "rooms[0].description", add: (raw) => addField(raw.rooms[0], "description", "x") },
  { where: "een object", path: "objects[0].color", add: (raw) => addField(raw.objects[0], "color", "rood") },
  { where: "een verdachte", path: "persons[1].age", add: (raw) => addField(raw.persons[BAS], "age", 42) },
  {
    where: "een C-ROOM-clue van een verdachte",
    path: "persons[1].clues[0].text",
    add: (raw) => addField(raw.persons[BAS].clues[0], "text", "Was in de keuken."),
  },
  {
    where: "de R-KILL-1-clue van het slachtoffer",
    path: "persons[0].clues[0].murderer",
    add: (raw) => addField(raw.persons[ANNA].clues[0], "murderer", "Bas"),
  },
  {
    where: "een globale G-COUNT-ROOM-clue",
    path: "globalClues[0].hint",
    add: (raw) => addField(raw.globalClues[0], "hint", "x"),
  },
];

for (const { where, path, add } of unknownFields) {
  test(`G-5: het onbekende veld ${path} op ${where} wordt afgewezen met precies één fout die het pad noemt`, () => {
    const raw = rawPuzzle();
    add(raw);
    assertUnknownFields(rejection(raw), [path]);
  });
}

test("G-5: elk onbekend veld geeft een eigen fout, ook op verschillende niveaus tegelijk", () => {
  const raw = rawPuzzle();
  const paths = unknownFields.map(({ path, add }) => {
    add(raw);
    return path;
  });
  assertUnknownFields(rejection(raw), paths);
});

// ---------------------------------------------------------------------------
// Inlezen: sleutels die lijken op ingebouwde eigenschappen of bekende velden
// ---------------------------------------------------------------------------

for (const key of ["__proto__", "constructor", "toString", "hasOwnProperty", "Difficulty", "Size", "FormatVersion"]) {
  test(`G-5: de sleutel ${key} op het hoogste niveau is een onbekend veld`, () => {
    const raw = rawPuzzle();
    addField(raw, key, "makkelijk");
    const json = JSON.stringify(raw);
    assert.ok(json.includes(`"${key}":`), "de sleutel staat als veld in de JSON-tekst");
    const result = parsePuzzle(json);
    assert.ok(!result.ok);
    assertUnknownFields(result.errors, [key]);
  });
}

for (const key of ["__proto__", "constructor", "Negated", "Room"]) {
  test(`G-5: de sleutel ${key} in een clue van type C-ALONE is een onbekend veld`, () => {
    const raw = rawPuzzle();
    raw.persons[BAS].clues.push({ type: "C-ALONE" });
    addField(raw.persons[BAS].clues[1], key, { room: "bar" });
    const json = JSON.stringify(raw);
    assert.ok(json.includes(`"${key}":`), "de sleutel staat als veld in de JSON-tekst");
    const result = parsePuzzle(json);
    assert.ok(!result.ok);
    assertUnknownFields(result.errors, [`persons[1].clues[1].${key}`]);
  });
}

// ---------------------------------------------------------------------------
// Inlezen: bij een bekend clue-type alleen type, negated en de eigen parameters
// ---------------------------------------------------------------------------

const foreignParameters: Array<{ name: string; path: string; place: (raw: Record<string, any>) => void }> = [
  {
    name: "C-ROOM met k = 2",
    path: "persons[1].clues[0].k",
    place: (raw) => (raw.persons[BAS].clues = [{ type: "C-ROOM", room: "keuken", k: 2 }]),
  },
  {
    name: "C-DIR boven Bas met k = 1 (k hoort bij C-OFFSET)",
    path: "persons[2].clues[0].k",
    place: (raw) => (raw.persons[CARLA].clues = [{ type: "C-DIR", direction: "boven", person: "Bas", k: 1 }]),
  },
  {
    name: "C-ALONE met person = Bas",
    path: "persons[2].clues[0].person",
    place: (raw) => (raw.persons[CARLA].clues = [{ type: "C-ALONE", person: "Bas" }]),
  },
  {
    name: "G-NO-EMPTY met een bestaand room-id",
    path: "globalClues[0].room",
    place: (raw) => (raw.globalClues = [{ type: "G-NO-EMPTY", room: "bar" }]),
  },
  {
    name: "R-KILL-1 met person = Bas",
    path: "persons[0].clues[0].person",
    place: (raw) => (raw.persons[ANNA].clues = [{ type: "R-KILL-1", person: "Bas" }]),
  },
];

for (const { name, path, place } of foreignParameters) {
  test(`G-5: ${name} wordt afgewezen met precies één fout`, () => {
    const raw = rawPuzzle();
    place(raw);
    assertUnknownFields(rejection(raw), [path]);
  });
}

test("G-5: C-ROOM met hint en text wordt afgewezen met precies twee fouten", () => {
  const raw = rawPuzzle();
  raw.persons[BAS].clues = [{ type: "C-ROOM", room: "keuken", hint: "x", text: "y" }];
  assertUnknownFields(rejection(raw), ["persons[1].clues[0].hint", "persons[1].clues[0].text"]);
});

test("G-5: C-OFFSET boven Bas met k = 1 en negated = true wordt ingelezen en is geldig", () => {
  const raw = rawPuzzle();
  raw.persons[CARLA].clues = [{ type: "C-OFFSET", direction: "boven", person: "Bas", k: 1, negated: true }];
  assert.deepEqual(validatePuzzle(parsed(raw)), []);
});

for (const [type, own] of Object.entries(PARAMETERS_BY_TYPE)) {
  test(`G-5: bij ${type} zijn van alle parameters alleen ${own.join(", ") || "geen"} toegestaan`, () => {
    for (const parameter of ALL_PARAMETERS) {
      // De waarde doet er niet toe: een verkeerd getypeerde parameter is geen formaatfout (§6.5).
      const raw = rawPuzzle();
      raw.globalClues = [{ type, [parameter]: "x" }];
      const result = parsePuzzle(JSON.stringify(raw));
      if (own.includes(parameter)) {
        assert.ok(result.ok, `${type} met ${parameter}: ${JSON.stringify(result)}`);
      } else {
        assert.ok(!result.ok, `${type} met ${parameter} had afgewezen moeten worden`);
        assertUnknownFields(result.errors, [`globalClues[0].${parameter}`]);
      }
    }
  });
}

// ---------------------------------------------------------------------------
// Inlezen: negated is bij elk type een bekend veld
// ---------------------------------------------------------------------------

test("G-5: negated = false bij R-KILL-1 is een bekend veld en geldig", () => {
  const raw = rawPuzzle();
  raw.persons[ANNA].clues = [{ type: "R-KILL-1", negated: false }];
  assert.deepEqual(validatePuzzle(parsed(raw)), []);
});

test("G-5: negated = true bij R-KILL-1 is geen onbekend veld maar een schending van V-CLUE-WELLFORMED", () => {
  const raw = rawPuzzle();
  raw.persons[ANNA].clues = [{ type: "R-KILL-1", negated: true }];
  assert.deepEqual(
    validatePuzzle(parsed(raw)).map((error) => error.rule),
    ["V-CLUE-WELLFORMED"],
  );
});

test("G-5: negated = true bij G-NO-EMPTY is geen onbekend veld maar een schending van V-CLUE-WELLFORMED", () => {
  const raw = rawPuzzle();
  raw.globalClues = [{ type: "G-NO-EMPTY", negated: true }];
  assert.deepEqual(
    validatePuzzle(parsed(raw)).map((error) => error.rule),
    ["V-CLUE-WELLFORMED"],
  );
});

for (const type of Object.keys(PARAMETERS_BY_TYPE)) {
  test(`G-5: negated is bij ${type} een bekend veld`, () => {
    for (const negated of [false, true]) {
      const raw = rawPuzzle();
      raw.globalClues = [{ type, negated }];
      assert.ok(parsePuzzle(JSON.stringify(raw)).ok, `${type} met negated = ${negated}`);
    }
  });
}

// ---------------------------------------------------------------------------
// Inlezen: bij een onbekend clue-type controleert G-5 geen velden
// ---------------------------------------------------------------------------

const unknownTypes: Array<{ name: string; clue: object }> = [
  { name: "C-NEAR met een bestaand room-id en hint", clue: { type: "C-NEAR", room: "bar", hint: "x" } },
  { name: "c-room in kleine letters met een bestaand room-id", clue: { type: "c-room", room: "bar" } },
  { name: "constructor met k = 1", clue: { type: "constructor", k: 1 } },
  { name: "__proto__ met text", clue: { type: "__proto__", text: "x" } },
];

for (const { name, clue } of unknownTypes) {
  test(`G-5: een clue van het onbekende type ${name} wordt ingelezen en faalt alleen op V-CLUE-WELLFORMED`, () => {
    const raw = rawPuzzle();
    raw.persons[BAS].clues.push(clue);
    const errors = validatePuzzle(parsed(raw));
    assert.deepEqual(
      errors.map((error) => error.rule),
      ["V-CLUE-WELLFORMED"],
      JSON.stringify(errors),
    );
  });
}

// ---------------------------------------------------------------------------
// Inlezen: G-4 en G-5 samen
// ---------------------------------------------------------------------------

test("G-5: een puzzel zonder size en met Size = 6 geeft één G-4-fout over size en één G-5-fout over Size", () => {
  const raw = rawPuzzle();
  delete raw.size;
  raw.Size = 6;
  const errors = rejection(raw);
  assert.deepEqual(errors.map((error) => error.rule).sort(), ["G-4", "G-5"], JSON.stringify(errors));
  assert.match(errors.find((error) => error.rule === "G-4")!.message, /\bsize\b/);
  assert.match(errors.find((error) => error.rule === "G-5")!.message, /\bSize\b/);
  assert.doesNotMatch(errors.find((error) => error.rule === "G-5")!.message, /\bsize\b/);
});

test("G-5: een G-4-fout en een onbekend veld in dezelfde clue worden allebei gemeld", () => {
  const raw = rawPuzzle();
  raw.persons[BAS].clues = [{ type: "C-ROOM", room: "keuken", negated: "ja", hint: "x" }];
  const errors = rejection(raw);
  assert.deepEqual(errors.map((error) => error.rule).sort(), ["G-4", "G-5"], JSON.stringify(errors));
  assert.match(errors.find((error) => error.rule === "G-4")!.message, /persons\[1\]\.clues\[0\]\.negated/);
  assert.match(errors.find((error) => error.rule === "G-5")!.message, /persons\[1\]\.clues\[0\]\.hint/);
});

test("G-5: bij formatVersion 2 komt alleen de versiefout terug, ook met een onbekend veld", () => {
  const raw = rawPuzzle();
  raw.formatVersion = 2;
  raw.solution = { Anna: [1, 1] };
  const errors = rejection(raw);
  assert.deepEqual(errors.map((error) => error.rule), ["G-4"]);
  assert.match(errors[0]!.message, /formatVersion/);
});

test("G-5: zonder formatVersion komt alleen de versiefout terug, ook met een onbekend veld", () => {
  const raw = rawPuzzle();
  delete raw.formatVersion;
  raw.solution = { Anna: [1, 1] };
  const errors = rejection(raw);
  assert.deepEqual(errors.map((error) => error.rule), ["G-4"]);
  assert.match(errors[0]!.message, /formatVersion/);
});

// ---------------------------------------------------------------------------
// Inlezen: de oplossing
// ---------------------------------------------------------------------------

test("G-5: een oplossing met het extra veld killer wordt afgewezen met precies één fout die killer noemt", () => {
  const raw = JSON.parse(solutionJson);
  raw.killer = "Bas";
  const result = parseSolution(JSON.stringify(raw));
  assert.ok(!result.ok);
  assertUnknownFields(result.errors, ["killer"]);
});

for (const key of ["__proto__", "constructor", "Placements"]) {
  test(`G-5: de sleutel ${key} op het hoogste niveau van een oplossing is een onbekend veld`, () => {
    const raw = JSON.parse(solutionJson);
    addField(raw, key, {});
    const result = parseSolution(JSON.stringify(raw));
    assert.ok(!result.ok);
    assertUnknownFields(result.errors, [key]);
  });
}

test("G-5: de sleutels van placements zijn gegevens: formatVersion, placements en __proto__ worden ingelezen", () => {
  const json = '{"formatVersion":1,"placements":{"formatVersion":[0,0],"placements":[1,1],"__proto__":[2,2]}}';
  const result = parseSolution(json);
  assert.ok(result.ok, JSON.stringify(result));
  assert.deepEqual(Object.entries(result.value.placements), [
    ["formatVersion", [0, 0]],
    ["placements", [1, 1]],
    ["__proto__", [2, 2]],
  ]);
});

test("G-5: een oplossing zonder placements en met killer geeft één G-4-fout en één G-5-fout", () => {
  const result = parseSolution('{"formatVersion":1,"killer":"Bas"}');
  assert.ok(!result.ok);
  assert.deepEqual(result.errors.map((error) => error.rule).sort(), ["G-4", "G-5"], JSON.stringify(result.errors));
  assert.match(result.errors.find((error) => error.rule === "G-4")!.message, /placements/);
  assert.match(result.errors.find((error) => error.rule === "G-5")!.message, /killer/);
});

test("G-5: een oplossing met een ongeldige cel en met killer geeft één G-4-fout en één G-5-fout", () => {
  const result = parseSolution('{"formatVersion":1,"placements":{"Anna":[1]},"killer":"Bas"}');
  assert.ok(!result.ok);
  assert.deepEqual(result.errors.map((error) => error.rule).sort(), ["G-4", "G-5"], JSON.stringify(result.errors));
  assert.match(result.errors.find((error) => error.rule === "G-4")!.message, /Anna/);
  assert.match(result.errors.find((error) => error.rule === "G-5")!.message, /killer/);
});

test("G-5: bij formatVersion 2 komt bij een oplossing alleen de versiefout terug, ook met een onbekend veld", () => {
  const result = parseSolution('{"formatVersion":2,"placements":{},"killer":"Bas"}');
  assert.ok(!result.ok);
  assert.deepEqual(result.errors.map((error) => error.rule), ["G-4"]);
  assert.match(result.errors[0]!.message, /formatVersion/);
});

// ---------------------------------------------------------------------------
// Valideren van een puzzel of oplossing in het geheugen
// ---------------------------------------------------------------------------

test("G-5: validatePuzzle meldt een onbekend veld in een puzzel in het geheugen, en dan alleen dat", () => {
  const puzzle = parsed(rawPuzzle());
  addField(puzzle, "solution", { Anna: [1, 1] });
  assertUnknownFields(validatePuzzle(puzzle), ["solution"]);

  const nested = parsed(rawPuzzle());
  addField(nested.persons[BAS]!.clues[0]!, "text", "Was in de keuken.");
  // Ook een inhoudelijke fout: bij een formaatfout komen alleen de formaatfouten terug.
  nested.difficulty = "easy" as Puzzle["difficulty"];
  assertUnknownFields(validatePuzzle(nested), ["persons[1].clues[0].text"]);
});

test("G-5: validateSolution meldt een onbekend veld in een oplossing in het geheugen, en dan alleen dat", () => {
  const puzzle = parsed(JSON.parse(readFixture("valid-6x6.puzzle.json")));
  const solution = parseSolution(solutionJson);
  assert.ok(solution.ok);
  assert.deepEqual(validateSolution(puzzle, solution.value), []);
  addField(solution.value, "killer", "Bas");
  assertUnknownFields(validateSolution(puzzle, solution.value), ["killer"]);
});

// ---------------------------------------------------------------------------
// Serialiseren
// ---------------------------------------------------------------------------

test("G-5: serialiseren van een puzzel schrijft op geen enkel niveau een veld buiten §6.5 weg", () => {
  const clean = parsed(rawPuzzle());
  const dirty = structuredClone(clean) as Record<string, any>;
  addField(dirty, "solution", { Anna: [1, 1] });
  addField(dirty, "__proto__", { killer: "Bas" });
  addField(dirty, "constructor", "x");
  addField(dirty.rooms[0], "description", "x");
  addField(dirty.objects[0], "color", "rood");
  addField(dirty.persons[BAS], "age", 42);
  addField(dirty.persons[BAS].clues[0], "text", "Was in de keuken.");
  addField(dirty.persons[BAS].clues[0], "k", 2);
  addField(dirty.persons[ANNA].clues[0], "murderer", "Bas");
  addField(dirty.globalClues[0], "hint", "x");
  const added = [
    "solution",
    "__proto__",
    "constructor",
    "rooms[0].description",
    "objects[0].color",
    "persons[0].clues[0].murderer",
    "persons[1].age",
    "persons[1].clues[0].text",
    "persons[1].clues[0].k",
    "globalClues[0].hint",
  ];
  assert.deepEqual(fieldsOutsideSpec(dirty).sort(), [...added].sort(), "de puzzel in het geheugen heeft de extra velden");

  const json = serializePuzzle(dirty as Puzzle);

  assert.deepEqual(fieldsOutsideSpec(JSON.parse(json)), []);
  for (const text of ["solution", "killer", "description", "rood", "age", "Was in de keuken.", "murderer", "hint"]) {
    assert.ok(!json.includes(text), `${text} staat nog in de JSON`);
  }
  const again = parsePuzzle(json);
  assert.ok(again.ok, JSON.stringify(again));
  assert.deepEqual(again.value, clean);
  assert.deepEqual(fieldsOutsideSpec(dirty).sort(), [...added].sort(), "serialiseren wijzigt de puzzel in het geheugen niet");
});

test("G-5: serialiseren van een fixture en opnieuw inlezen geeft een diep-gelijke puzzel, met elk veld uit §6.5", () => {
  for (const name of ["valid-6x6.puzzle.json", "all-clue-types-6x6.puzzle.json"]) {
    const first = parsePuzzle(readFixture(name));
    assert.ok(first.ok);
    const json = serializePuzzle(first.value);
    assert.deepEqual(JSON.parse(json), JSON.parse(readFixture(name)), name);
  }
});

test("G-5: bekende velden met een falsy waarde blijven bij serialiseren staan", () => {
  const raw = rawPuzzle();
  raw.objects = [];
  raw.globalClues = [];
  raw.persons[CARLA].clues = [{ type: "C-ROW", k: 0, negated: false }];
  const puzzle = parsed(raw);
  assert.deepEqual(validatePuzzle(puzzle), []);

  const written = JSON.parse(serializePuzzle(puzzle));

  assert.deepEqual(written.objects, []);
  assert.deepEqual(written.globalClues, []);
  assert.deepEqual(written.persons[CARLA].clues, [{ type: "C-ROW", k: 0, negated: false }]);
  assert.deepEqual(written, raw);
});

test("G-5: serialiseren van een oplossing laat killer weg en bewaart de plaatsingen Anna, __proto__ en constructor", () => {
  const placements: Array<[string, [number, number]]> = [
    ["Anna", [1, 1]],
    ["__proto__", [2, 0]],
    ["constructor", [0, 3]],
  ];
  const solution = { formatVersion: 1, placements: Object.fromEntries(placements), killer: "Bas" } as Solution;

  const json = serializeSolution(solution);

  assert.ok(!json.includes("killer"), json);
  assert.deepEqual(Object.keys(JSON.parse(json)).sort(), ["formatVersion", "placements"]);
  const again = parseSolution(json);
  assert.ok(again.ok, JSON.stringify(again));
  assert.equal(again.value.formatVersion, 1);
  assert.deepEqual(Object.entries(again.value.placements), placements);
});

test("G-5: serialiseren schrijft een clue met een onbekend type weg als alleen type en negated", () => {
  const raw = rawPuzzle();
  raw.persons[BAS].clues.push({ type: "C-NEAR", room: "bar", negated: true });
  const puzzle = parsed(raw);
  const before = validatePuzzle(puzzle);
  assert.deepEqual(before.map((error) => error.rule), ["V-CLUE-WELLFORMED"]);

  const json = serializePuzzle(puzzle);

  assert.deepEqual(JSON.parse(json).persons[BAS].clues[1], { type: "C-NEAR", negated: true });
  const again = parsePuzzle(json);
  assert.ok(again.ok);
  assert.deepEqual(validatePuzzle(again.value), before);
});

test("G-5: serialiseren schrijft bij een onbekend type zonder negated alleen type weg", () => {
  const raw = rawPuzzle();
  raw.globalClues = [{ type: "G-NEAR", room: "bar", k: 1, hint: "x" }];
  const written = JSON.parse(serializePuzzle(parsed(raw)));
  assert.deepEqual(written.globalClues, [{ type: "G-NEAR" }]);
});
