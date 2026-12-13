import { test } from "node:test";
import assert from "node:assert/strict";
import { readFixture } from "./fixture-loader.js";
import type { ValidationError } from "./format.js";
import { parsePuzzle, serializePuzzle, type Puzzle } from "./puzzle.js";
import { parseSolution, serializeSolution, validateSolution, type Solution } from "./solution.js";
import { validatePuzzle } from "./validate-puzzle.js";

/*
 * G-5 (spec §6.5, besluit V31): randgevallen en dekking die closed-format.test.ts niet heeft:
 * elk element van elk niveau, lastige sleutels, elke parameter per clue-type met waarden van het
 * juiste type, een onbekend type, grenzen met G-4 en V-CLUE-WELLFORMED, het geheugen en serialiseren.
 * De verwachte velden staan hier zelf uitgeschreven uit §6.5, niet uit de productiecode.
 */

type Raw = Record<string, any>;

const allClueTypesJson = readFixture("all-clue-types-6x6.puzzle.json");
const validJson = readFixture("valid-6x6.puzzle.json");
const solutionJson = readFixture("valid-6x6.solution.json");

const raw = (json: string = validJson): Raw => JSON.parse(json);

/** Zet `key` als eigen veld (ook `__proto__`, dat bij toewijzing het prototype zou vervangen). */
function addField(target: object, key: string, value: unknown): void {
  Object.defineProperty(target, key, { value, enumerable: true, writable: true, configurable: true });
}

function parseOk(value: unknown): Puzzle {
  const result = parsePuzzle(JSON.stringify(value));
  assert.ok(result.ok, JSON.stringify(result));
  return result.value;
}

function parseErrors(value: unknown): ValidationError[] {
  const result = parsePuzzle(JSON.stringify(value));
  assert.ok(!result.ok, "de puzzel had afgewezen moeten worden");
  return result.errors;
}

const rules = (errors: ValidationError[]): string[] => errors.map((error) => error.rule).sort();

/** Precies één G-5-fout per opgegeven pad: zonder requirement, en het pad staat letterlijk in de melding. */
function assertG5(errors: ValidationError[], paths: string[]): void {
  const shown = JSON.stringify(errors);
  assert.deepEqual(rules(errors), paths.map(() => "G-5"), shown);
  for (const error of errors) {
    assert.equal(Object.hasOwn(error, "requirement"), false, shown);
  }
  for (const path of paths) {
    assert.equal(
      errors.filter((error) => error.message.startsWith(`${path} is een onbekend veld`)).length,
      1,
      `${JSON.stringify(path)} in ${shown}`,
    );
  }
}

// §6.5, hardgecodeerd
const OWN_PARAMETERS: Record<string, string[]> = {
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
const GOOD_VALUES: Record<string, unknown> = {
  room: "bar",
  object: "chair",
  k: 1,
  person: "Bas",
  gender: "m",
  direction: "boven",
};
const ALL_PARAMETERS = Object.keys(GOOD_VALUES);
const TYPES = Object.keys(OWN_PARAMETERS);

// ---------------------------------------------------------------------------
// G-5: elk element van elk niveau
// ---------------------------------------------------------------------------

/** Elk element van de puzzel dat een eigen G-5-fout kan krijgen, met zijn pad. */
function everyElement(puzzle: Raw): Array<[object, string]> {
  const found: Array<[object, string]> = [[puzzle, ""]];
  puzzle.rooms.forEach((room: object, i: number) => found.push([room, `rooms[${i}].`]));
  puzzle.objects.forEach((object: object, i: number) => found.push([object, `objects[${i}].`]));
  puzzle.persons.forEach((person: Raw, i: number) => {
    found.push([person, `persons[${i}].`]);
    person.clues.forEach((clue: object, j: number) => found.push([clue, `persons[${i}].clues[${j}].`]));
  });
  puzzle.globalClues.forEach((clue: object, i: number) => found.push([clue, `globalClues[${i}].`]));
  return found;
}

test("G-5: een onbekend veld op elk van de 47 elementen van de puzzel met alle cluetypen geeft 47 fouten met 47 paden", () => {
  const puzzle = raw(allClueTypesJson);
  const elements = everyElement(puzzle);
  // 1 puzzel + 3 kamers + 5 objecten + 6 personen + 27 persoonsclues + 5 globale clues
  assert.equal(elements.length, 47);
  const paths = elements.map(([element, prefix]) => {
    addField(element, "zzz", 1);
    return `${prefix}zzz`;
  });
  assert.equal(new Set(paths).size, 47);
  assertG5(parseErrors(puzzle), paths);
});

for (const path of [
  "rooms[2].zzz",
  "objects[4].zzz",
  "persons[5].zzz",
  "persons[1].clues[6].zzz",
  "persons[5].clues[1].zzz",
  "globalClues[4].zzz",
]) {
  test(`G-5: alleen het laatste element, ${path}, krijgt een eigen fout met de juiste index`, () => {
    const puzzle = raw(allClueTypesJson);
    const target = everyElement(puzzle).find(([, prefix]) => path === `${prefix}zzz`);
    assert.ok(target, path);
    addField(target[0], "zzz", 1);
    assertG5(parseErrors(puzzle), [path]);
  });
}

test("G-5: drie onbekende velden op één object geven drie fouten", () => {
  const puzzle = raw();
  for (const key of ["a", "b", "c"]) {
    addField(puzzle.objects[0], key, 1);
  }
  assertG5(parseErrors(puzzle), ["objects[0].a", "objects[0].b", "objects[0].c"]);
});

test("G-5: hetzelfde onbekende veld op twee clues geeft twee fouten met elk een eigen pad", () => {
  const puzzle = raw();
  addField(puzzle.persons[1].clues[0], "hint", "x");
  addField(puzzle.persons[2].clues[0], "hint", "x");
  assertG5(parseErrors(puzzle), ["persons[1].clues[0].hint", "persons[2].clues[0].hint"]);
});

for (const [name, value] of [
  ["null", null],
  ["false", false],
  ["0", 0],
  ["een lege tekst", ""],
  ["een lege lijst", []],
  ["een leeg object", {}],
] as const) {
  test(`G-5: een onbekend veld met de waarde ${name} is toch een onbekend veld`, () => {
    const puzzle = raw();
    addField(puzzle, "extra", value);
    addField(puzzle.persons[1].clues[0], "extra", value);
    assertG5(parseErrors(puzzle), ["extra", "persons[1].clues[0].extra"]);
  });
}

test("G-5: een onbekend veld met een geneste waarde geeft één fout, niet ook een fout voor de inhoud", () => {
  const puzzle = raw();
  addField(puzzle, "solution", { Anna: [1, 1], deep: { x: 1 } });
  const errors = parseErrors(puzzle);
  assertG5(errors, ["solution"]);
  assert.ok(!errors[0]!.message.includes("solution."), errors[0]!.message);
});

// Bekende veldnamen op het verkeerde niveau: geen gedeelde lijst met alle veldnamen
const wrongLevel: Array<[string, (puzzle: Raw) => object, string, string]> = [
  ["type op een kamer", (p) => p.rooms[0], "type", "rooms[0].type"],
  ["formatVersion op een kamer", (p) => p.rooms[0], "formatVersion", "rooms[0].formatVersion"],
  ["id op een object", (p) => p.objects[0], "id", "objects[0].id"],
  ["name op een object", (p) => p.objects[0], "name", "objects[0].name"],
  ["cells op een persoon", (p) => p.persons[1], "cells", "persons[1].cells"],
  ["type op een persoon", (p) => p.persons[1], "type", "persons[1].type"],
  ["id op een persoon", (p) => p.persons[1], "id", "persons[1].id"],
  ["negated op een persoon", (p) => p.persons[1], "negated", "persons[1].negated"],
  ["name op een clue", (p) => p.persons[1].clues[0], "name", "persons[1].clues[0].name"],
  ["clues op een clue", (p) => p.persons[1].clues[0], "clues", "persons[1].clues[0].clues"],
  ["role op een clue", (p) => p.persons[1].clues[0], "role", "persons[1].clues[0].role"],
  ["gender op een C-ROOM-clue", (p) => p.persons[1].clues[0], "gender", "persons[1].clues[0].gender"],
  ["size op een kamer", (p) => p.rooms[0], "size", "rooms[0].size"],
  ["rooms op het slachtoffer", (p) => p.persons[0], "rooms", "persons[0].rooms"],
  ["placements op het hoogste niveau", (p) => p, "placements", "placements"],
];
for (const [name, target, key, path] of wrongLevel) {
  test(`G-5: ${name} is een onbekend veld`, () => {
    const puzzle = raw();
    puzzle.persons[1].clues = [{ type: "C-ROOM", room: "keuken" }];
    addField(target(puzzle), key, "x");
    assertG5(parseErrors(puzzle), [path]);
  });
}

// ---------------------------------------------------------------------------
// G-5: lastige sleutels, letterlijk in het pad
// ---------------------------------------------------------------------------

for (const key of ["", "a.b", "x[0]", " name", "name ", "Name", "NAME", "ID", "nаme" /* Cyrillische a */, "name\u0000", "ключ", "__proto__ "]) {
  test(`G-5: de sleutel ${JSON.stringify(key)} op een kamer (die id en name kent) is een onbekend veld en staat letterlijk in het pad`, () => {
    const puzzle = raw();
    addField(puzzle.rooms[0], key, 1);
    const errors = parseErrors(puzzle);
    assert.deepEqual(rules(errors), ["G-5"], JSON.stringify(errors));
    assert.ok(errors[0]!.message.includes(`rooms[0].${key} `), JSON.stringify(errors));
  });
}

for (const key of ["__proto__", "constructor", "toString", "hasOwnProperty", "valueOf", "isPrototypeOf", "prototype", "__defineGetter__"]) {
  test(`G-5: de sleutel ${key} is een onbekend veld op elk niveau van de puzzel en van de oplossing`, () => {
    const puzzle = raw();
    puzzle.persons[1].clues = [{ type: "C-ROOM", room: "keuken" }];
    puzzle.globalClues = [{ type: "G-COUNT-ROOM", room: "bar", k: 2 }];
    const targets: Array<[object, string]> = [
      [puzzle, ""],
      [puzzle.rooms[0], "rooms[0]."],
      [puzzle.objects[0], "objects[0]."],
      [puzzle.persons[1], "persons[1]."],
      [puzzle.persons[1].clues[0], "persons[1].clues[0]."],
      [puzzle.persons[0].clues[0], "persons[0].clues[0]."],
      [puzzle.globalClues[0], "globalClues[0]."],
    ];
    for (const [target] of targets) {
      addField(target, key, 1);
    }
    assert.ok(JSON.stringify(puzzle).includes(`"${key}":`));
    assertG5(
      parseErrors(puzzle),
      targets.map(([, prefix]) => `${prefix}${key}`),
    );

    const solution = JSON.parse(solutionJson);
    addField(solution, key, 1);
    const result = parseSolution(JSON.stringify(solution));
    assert.ok(!result.ok);
    assertG5(result.errors, [key]);
  });
}

test("ALG: een puzzel met __proto__ als sleutel vervuilt Object.prototype niet", () => {
  const json = validJson.replace('"formatVersion": 1,', '"formatVersion": 1, "__proto__": {"polluted": true},');
  assert.ok(json.includes('"__proto__"'));
  const result = parsePuzzle(json);
  assert.ok(!result.ok);
  assertG5(result.errors, ["__proto__"]);
  assert.equal(({} as Raw).polluted, undefined);
  assert.equal(Object.getPrototypeOf({}), Object.prototype);
});

test("G-5: een __proto__-sleutel met velden van het formaat erin maakt een ontbrekend veld niet goed", () => {
  const puzzle = raw();
  delete puzzle.size;
  addField(puzzle, "__proto__", { size: 6 });
  const errors = parseErrors(puzzle);
  assert.deepEqual(rules(errors), ["G-4", "G-5"], JSON.stringify(errors));
  assert.match(errors.find((error) => error.rule === "G-4")!.message, /\bsize\b/);
});

// ---------------------------------------------------------------------------
// G-5: parameters per clue-type, met waarden van het juiste type, in persoons- en globale clues
// ---------------------------------------------------------------------------

for (const type of TYPES) {
  for (const placement of ["persoonsclue", "globale clue"] as const) {
    test(`G-5: ${type} als ${placement} accepteert van alle zes parameters alleen ${OWN_PARAMETERS[type]!.join(", ") || "geen"}, met negated true of false`, () => {
      for (const parameter of ALL_PARAMETERS) {
        for (const negated of [undefined, true, false]) {
          const puzzle = raw();
          const clue: Raw = { type, [parameter]: GOOD_VALUES[parameter] };
          if (negated !== undefined) {
            clue.negated = negated;
          }
          if (placement === "persoonsclue") {
            puzzle.persons[2].clues = [clue];
          } else {
            puzzle.globalClues = [clue];
          }
          const prefix = placement === "persoonsclue" ? "persons[2].clues[0]" : "globalClues[0]";
          const result = parsePuzzle(JSON.stringify(puzzle));
          if (OWN_PARAMETERS[type]!.includes(parameter)) {
            assert.ok(result.ok, `${type} met ${parameter}: ${JSON.stringify(result)}`);
          } else {
            assert.ok(!result.ok, `${type} met ${parameter} had afgewezen moeten worden`);
            assertG5(result.errors, [`${prefix}.${parameter}`]);
          }
        }
      }
    });
  }

  test(`G-5: ${type} met alle zes parameters tegelijk geeft een fout voor elke parameter die er niet bij hoort`, () => {
    const puzzle = raw();
    puzzle.globalClues = [{ type, ...GOOD_VALUES }];
    const foreign = ALL_PARAMETERS.filter((parameter) => !OWN_PARAMETERS[type]!.includes(parameter));
    if (foreign.length === 0) {
      assert.ok(parsePuzzle(JSON.stringify(puzzle)).ok);
    } else {
      assertG5(
        parseErrors(puzzle),
        foreign.map((parameter) => `globalClues[0].${parameter}`),
      );
    }
  });
}

test("G-5: een verkeerde bekende parameter en een onbekend veld op één clue geven twee fouten", () => {
  const puzzle = raw();
  puzzle.persons[1].clues = [{ type: "C-ROOM", room: "keuken", k: 2, hint: "x" }];
  assertG5(parseErrors(puzzle), ["persons[1].clues[0].k", "persons[1].clues[0].hint"]);
});

test("G-5: bij een bekend type blijven de eigen parameters en negated staan naast een onbekend veld, zonder extra fout", () => {
  const puzzle = raw();
  puzzle.persons[2].clues = [
    { type: "C-OFFSET", direction: "boven", person: "Bas", k: 1, negated: true, hint: "x" },
  ];
  assertG5(parseErrors(puzzle), ["persons[2].clues[0].hint"]);
});

// ---------------------------------------------------------------------------
// G-5: ontbrekende of verkeerd getypeerde parameter is geen formaatfout (§6.5)
// ---------------------------------------------------------------------------

for (const type of TYPES.filter((candidate) => OWN_PARAMETERS[candidate]!.length > 0)) {
  test(`G-5: bij ${type} is een ontbrekende of verkeerd getypeerde parameter geen G-5 maar V-CLUE-WELLFORMED`, () => {
    for (const parameter of OWN_PARAMETERS[type]!) {
      const variants: Array<[string, (clue: Raw) => void]> = [
        ["ontbreekt", (clue) => delete clue[parameter]],
        ["is 7.5", (clue) => (clue[parameter] = 7.5)],
        ["is de tekst 5", (clue) => (clue[parameter] = "5")],
        ["is null", (clue) => (clue[parameter] = null)],
        ["is true", (clue) => (clue[parameter] = true)],
        ["is een lijst", (clue) => (clue[parameter] = ["x"])],
        ["is een object met een onbekend veld", (clue) => (clue[parameter] = { hint: "x" })],
      ];
      for (const [name, change] of variants) {
        const puzzle = raw();
        const clue: Raw = { type };
        for (const own of OWN_PARAMETERS[type]!) {
          clue[own] = GOOD_VALUES[own];
        }
        change(clue);
        // Een globale clue: de persoonsclues van de basispuzzel blijven ongemoeid.
        puzzle.globalClues = [clue];
        const result = parsePuzzle(JSON.stringify(puzzle));
        assert.ok(result.ok, `${type}.${parameter} ${name}: ${JSON.stringify(result)}`);
        const found = rules(validatePuzzle(result.value));
        assert.ok(!found.includes("G-5"), `${type}.${parameter} ${name}`);
        assert.ok(found.includes("V-CLUE-WELLFORMED"), `${type}.${parameter} ${name}: ${found.join(",")}`);
      }
    }
  });
}

for (const [name, negated] of [
  ["een tekst", "true"],
  ["het getal 1", 1],
  ["null", null],
] as const) {
  test(`G-5: negated met ${name} is een bekend veld: geen G-5, wel G-4 over de vorm`, () => {
    const puzzle = raw();
    puzzle.persons[1].clues = [{ type: "C-ROOM", room: "keuken", negated }];
    const errors = parseErrors(puzzle);
    assert.deepEqual(rules(errors), ["G-4"], JSON.stringify(errors));
    assert.match(errors[0]!.message, /persons\[1\]\.clues\[0\]\.negated/);
  });
}

test("G-5: een parameterwaarde die op een veldnaam lijkt is een gegeven en geen onbekend veld", () => {
  const puzzle = raw();
  puzzle.persons[2].clues = [{ type: "C-WITH", person: "k" }];
  puzzle.persons[3].clues = [{ type: "C-ROOM", room: "type" }];
  puzzle.persons[4].clues = [{ type: "C-ON", object: "__proto__" }];
  const result = parsePuzzle(JSON.stringify(puzzle));
  assert.ok(result.ok, JSON.stringify(result));
});

// ---------------------------------------------------------------------------
// G-5: een clue zonder bekend type
// ---------------------------------------------------------------------------

for (const type of ["toString", "hasOwnProperty", "valueOf", "isPrototypeOf", "__proto__", "constructor", "", "C-ROOM ", " C-ROOM", "C-room", "c-room", "R-KILL-1 ", "G-NEAR"]) {
  for (const placement of ["persoon", "globaal"] as const) {
    test(`G-5: een ${placement}sclue met het onbekende type ${JSON.stringify(type)} wordt ingelezen, ook met extra velden, en faalt alleen op V-CLUE-WELLFORMED`, () => {
      const puzzle = raw(allClueTypesJson);
      const clue: Raw = { type, room: "bar", k: 1, person: "Bas", hint: "x", negated: true };
      if (placement === "persoon") {
        puzzle.persons[1].clues.push(clue);
      } else {
        puzzle.globalClues.push(clue);
      }
      const result = parsePuzzle(JSON.stringify(puzzle));
      assert.ok(result.ok, JSON.stringify(result));
      assert.deepEqual(rules(validatePuzzle(result.value)), ["V-CLUE-WELLFORMED"]);
    });
  }
}

test("G-5: een onbekend clue-type met een eigen __proto__-sleutel wordt ingelezen", () => {
  const puzzle = raw();
  const clue = { type: "C-NEAR" };
  addField(clue, "__proto__", { x: 1 });
  puzzle.persons[1].clues.push(clue);
  assert.ok(JSON.stringify(puzzle).includes('"__proto__"'));
  assert.ok(parsePuzzle(JSON.stringify(puzzle)).ok);
});

for (const [name, clue] of [
  ["zonder type", { room: "keuken", hint: "x" }],
  ["met type 5", { type: 5, room: "keuken", hint: "x" }],
  ["met type null", { type: null, hint: "x" }],
  ["met een lijst als type", { type: ["C-ROOM"], room: "keuken", hint: "x" }],
  ["met een object als type", { type: { a: 1 }, hint: "x" }],
] as const) {
  test(`G-5: een clue ${name} geeft één G-4-fout over het type en controleert geen velden`, () => {
    const puzzle = raw();
    puzzle.persons[1].clues = [clue];
    const errors = parseErrors(puzzle);
    assert.deepEqual(rules(errors), ["G-4"], JSON.stringify(errors));
    assert.match(errors[0]!.message, /persons\[1\]\.clues\[0\]\.type/);
  });
}

// ---------------------------------------------------------------------------
// G-4 en G-5: grenzen en samen
// ---------------------------------------------------------------------------

for (const [name, value] of [
  ["een lijst", []],
  ["null", null],
  ["een tekst", "x"],
  ["een getal", 5],
] as const) {
  test(`G-5: een puzzel en een oplossing die ${name} zijn geven één G-4-fout en geen uitzondering`, () => {
    const puzzle = parsePuzzle(JSON.stringify(value));
    assert.ok(!puzzle.ok);
    assert.deepEqual(rules(puzzle.errors), ["G-4"]);
    const solution = parseSolution(JSON.stringify(value));
    assert.ok(!solution.ok);
    assert.deepEqual(rules(solution.errors), ["G-4"]);
  });
}

test("G-5: ongeldige JSON-tekst geeft één G-4-fout", () => {
  for (const text of ["{", "", "{\"formatVersion\": 1,}"]) {
    const puzzle = parsePuzzle(text);
    assert.ok(!puzzle.ok);
    assert.deepEqual(rules(puzzle.errors), ["G-4"], text);
    const solution = parseSolution(text);
    assert.ok(!solution.ok);
    assert.deepEqual(rules(solution.errors), ["G-4"], text);
  }
});

for (const [name, change] of [
  ["rooms is een object", (p: Raw) => (p.rooms = { 0: { id: "a", name: "A" }, extra: 1 })],
  ["rooms[0] is een lijst", (p: Raw) => (p.rooms[0] = ["id", "name"])],
  ["persons[1] is een lijst", (p: Raw) => (p.persons[1] = ["Bas"])],
  ["persons[1] is een tekst", (p: Raw) => (p.persons[1] = "Bas")],
  ["een cel van een object heeft drie getallen", (p: Raw) => (p.objects[0].cells[0] = [0, 0, 0])],
  ["een cel van een object is een object", (p: Raw) => (p.objects[0].cells[0] = { r: 0, c: 0 })],
  ["roomGrid is een object", (p: Raw) => (p.roomGrid = { 0: [] })],
  ["een clue is een lijst", (p: Raw) => (p.persons[1].clues[0] = ["C-ROOM"])],
  ["een clue is een tekst", (p: Raw) => (p.persons[1].clues[0] = "C-ROOM")],
] as const) {
  test(`G-5: als ${name} is dat een G-4-fout en geen G-5-fout`, () => {
    const puzzle = raw();
    change(puzzle);
    const errors = parseErrors(puzzle);
    assert.ok(errors.length >= 1);
    assert.ok(errors.every((error) => error.rule === "G-4"), JSON.stringify(errors));
  });
}

test("G-5: een G-4-fout in een persoon en een onbekend veld in een kamer worden allebei gemeld", () => {
  const puzzle = raw();
  puzzle.persons[1] = "Bas";
  addField(puzzle.rooms[1], "description", "x");
  const errors = parseErrors(puzzle);
  assert.deepEqual(rules(errors), ["G-4", "G-5"], JSON.stringify(errors));
  assert.match(errors.find((error) => error.rule === "G-5")!.message, /^rooms\[1\]\.description /);
});

test("G-5: een oplossing met een plaatsing die geen cel is geeft G-4 en geen G-5 over de inhoud van de plaatsing", () => {
  for (const cell of [[0, 1, 2], { r: 0, c: 1 }, "A1", null]) {
    const result = parseSolution(JSON.stringify({ formatVersion: 1, placements: { Anna: cell } }));
    assert.ok(!result.ok);
    assert.deepEqual(rules(result.errors), ["G-4"], JSON.stringify(cell));
  }
});

test("G-5: een oplossing met placements als lijst of tekst geeft G-4 en geen G-5", () => {
  for (const placements of [[], "Anna", null]) {
    const result = parseSolution(JSON.stringify({ formatVersion: 1, placements }));
    assert.ok(!result.ok);
    assert.deepEqual(rules(result.errors), ["G-4"], JSON.stringify(placements));
  }
});

// ---------------------------------------------------------------------------
// G-5: de sleutels van placements zijn gegevens, ook als persoonsnaam in een puzzel
// ---------------------------------------------------------------------------

const AWKWARD_NAMES = ["__proto__", "constructor", "toString", "hasOwnProperty", "valueOf", "killer"];

test("G-5: een puzzel waarvan de personen heten als ingebouwde eigenschappen, plus zijn oplossing, wordt ingelezen en geldt als geldig", () => {
  const originalNames = ["Anna", "Bas", "Carla", "Daan", "Eva", "Finn"];
  const puzzle = raw();
  let solutionText = solutionJson;
  puzzle.persons.forEach((person: Raw, index: number) => {
    person.name = AWKWARD_NAMES[index];
    solutionText = solutionText.replace(`"${originalNames[index]}"`, `"${AWKWARD_NAMES[index]}"`);
  });
  const parsedPuzzle = parseOk(puzzle);
  const parsedSolution = parseSolution(solutionText);
  assert.ok(parsedSolution.ok, JSON.stringify(parsedSolution));
  assert.deepEqual(Object.keys(parsedSolution.value.placements), AWKWARD_NAMES);
  assert.equal(Object.getPrototypeOf(parsedSolution.value.placements), Object.prototype);
  assert.deepEqual(validateSolution(parsedPuzzle, parsedSolution.value), []);

  const again = parseSolution(serializeSolution(parsedSolution.value));
  assert.ok(again.ok);
  assert.deepEqual(Object.entries(again.value.placements), Object.entries(parsedSolution.value.placements));
});

// ---------------------------------------------------------------------------
// G-5: valideren in het geheugen
// ---------------------------------------------------------------------------

test("G-5: validatePuzzle meldt in het geheugen een onbekend veld op elk van de 47 elementen en verder niets", () => {
  const puzzle = raw(allClueTypesJson);
  const paths = everyElement(puzzle).map(([element, prefix]) => {
    addField(element, "zzz", 1);
    return `${prefix}zzz`;
  });
  puzzle.roomGrid[0][0] = "bestaat-niet"; // een V-STRUCT-schending: bij een formaatfout komt die niet mee
  assertG5(validatePuzzle(puzzle as Puzzle), paths);
});

test("G-5: zonder het onbekende veld is dezelfde puzzel met de V-STRUCT-schending wel ongeldig", () => {
  const puzzle = raw(allClueTypesJson);
  puzzle.roomGrid[0][0] = "bestaat-niet";
  const errors = validatePuzzle(puzzle as Puzzle);
  assert.ok(errors.length > 0);
  assert.ok(errors.every((error) => error.rule !== "G-5"), JSON.stringify(errors));
});

test("G-5: een eigen sleutel met de waarde undefined in het geheugen is een onbekend veld", () => {
  const puzzle = raw();
  addField(puzzle, "killer", undefined);
  addField(puzzle.rooms[0], "description", undefined);
  assertG5(validatePuzzle(puzzle as Puzzle), ["killer", "rooms[0].description"]);
});

test("G-5: negated met de waarde undefined in het geheugen is een bekend veld", () => {
  const puzzle = raw();
  puzzle.persons[1].clues = [{ type: "C-ROOM", room: "keuken", negated: undefined }];
  assert.deepEqual(validatePuzzle(puzzle as Puzzle), []);
});

test("G-5: niet-opsombare, Symbol- en geërfde eigenschappen in het geheugen zijn geen eigen velden", () => {
  const puzzle = raw();
  Object.defineProperty(puzzle, "hidden", { value: 1, enumerable: false });
  addField(puzzle.rooms[0], Symbol("x") as unknown as string, 1);
  Object.setPrototypeOf(puzzle.objects[0], { inherited: 1 });
  assert.deepEqual(validatePuzzle(puzzle as Puzzle), []);
});

test("G-5: validateSolution meldt een onbekend veld ook naast een schending van R-PLACE, en dan alleen dat", () => {
  const puzzle = parseOk(raw());
  const solution = JSON.parse(solutionJson);
  solution.placements.Bas = [1, 0]; // Bas deelt rij 1 met Anna: R-PLACE-1
  const without = validateSolution(puzzle, solution as Solution);
  assert.ok(without.some((error) => error.rule === "R-PLACE-1"), JSON.stringify(without));
  addField(solution, "killer", "Bas");
  addField(solution, "__proto__", { x: 1 });
  assertG5(validateSolution(puzzle, solution as Solution), ["killer", "__proto__"]);
});

// ---------------------------------------------------------------------------
// Serialiseren
// ---------------------------------------------------------------------------

test("G-5: serialiseren van de puzzel met alle cluetypen schrijft elk element schoon, op elk van de 47 plaatsen", () => {
  const puzzle = raw(allClueTypesJson);
  for (const [element] of everyElement(puzzle)) {
    addField(element, "zzz", 1);
    addField(element, "__proto__", { x: 1 });
    addField(element, "constructor", "x");
    // Alle zes parameters erbij die het element nog niet heeft: ook die horen er dan niet bij.
    const type = (element as Raw).type;
    if (typeof type === "string" && /^[CGR]-/.test(type)) {
      for (const parameter of ALL_PARAMETERS) {
        if (!Object.hasOwn(element, parameter)) {
          addField(element, parameter, GOOD_VALUES[parameter]);
        }
      }
    }
  }
  const written = serializePuzzle(puzzle as Puzzle);
  assert.ok(!written.includes("zzz"));
  assert.ok(!written.includes("__proto__"));
  assert.ok(!written.includes("constructor"));
  assert.deepEqual(JSON.parse(written), JSON.parse(allClueTypesJson));
});

test("G-5: serialiseren schrijft per cluetype alleen type, negated en de parameters van dat type weg", () => {
  for (const type of TYPES) {
    for (const negated of [undefined, true, false]) {
      const puzzle = raw();
      const clue: Raw = { type, ...GOOD_VALUES, hint: "x", text: "y" };
      if (negated !== undefined) {
        clue.negated = negated;
      }
      puzzle.globalClues = [clue];
      const written = JSON.parse(serializePuzzle(puzzle as Puzzle));
      const expected: Raw = { type };
      for (const parameter of OWN_PARAMETERS[type]!) {
        expected[parameter] = GOOD_VALUES[parameter];
      }
      if (negated !== undefined) {
        expected.negated = negated;
      }
      assert.deepEqual(written.globalClues, [expected], `${type} negated=${negated}`);
    }
  }
});

test("G-5: serialiseren bewaart bekende velden met de waarde 0, false, lege tekst, null en lege lijst", () => {
  const puzzle = raw();
  puzzle.persons[1].clues = [
    { type: "C-COL", k: 0, negated: false },
    { type: "C-ROOM", room: "" },
    { type: "C-WITH", person: null },
  ];
  puzzle.persons[2].clues = [];
  puzzle.globalClues = [{ type: "G-COUNT-ROOM", room: "bar", k: 0 }];
  const written = JSON.parse(serializePuzzle(puzzle as Puzzle));
  assert.deepEqual(written, puzzle);
  assert.deepEqual(written.persons[2].clues, []);
});

test("G-5: serialiseren voegt geen negated toe en laat negated met de waarde undefined weg", () => {
  const puzzle = raw();
  puzzle.persons[1].clues = [{ type: "C-ROOM", room: "keuken" }];
  puzzle.persons[2].clues = [{ type: "C-ROW", k: 0, negated: undefined }];
  const written = JSON.parse(serializePuzzle(puzzle as Puzzle));
  assert.equal(Object.hasOwn(written.persons[1].clues[0], "negated"), false);
  assert.equal(Object.hasOwn(written.persons[2].clues[0], "negated"), false);
});

test("G-5: serialiseren voegt geen bekend veld toe dat de puzzel niet had", () => {
  const puzzle = raw();
  delete puzzle.persons[1].clues[0].k;
  const written = JSON.parse(serializePuzzle(puzzle as Puzzle));
  assert.deepEqual(written.persons[1].clues[0], { type: "C-COL" });
});

for (const type of ["C-NEAR", "__proto__", "constructor", "toString", "c-room", "R-KILL-1 "]) {
  test(`G-5: serialiseren schrijft een clue met het onbekende type ${JSON.stringify(type)} weg als alleen type en negated`, () => {
    const puzzle = raw();
    puzzle.persons[1].clues = [
      { type, room: "bar", k: 1, hint: "x", negated: true },
      { type, ...GOOD_VALUES },
      { type, negated: false },
    ];
    puzzle.globalClues = [{ type, room: "bar", negated: true }];
    const written = JSON.parse(serializePuzzle(puzzle as Puzzle));
    assert.deepEqual(written.persons[1].clues, [{ type, negated: true }, { type }, { type, negated: false }]);
    assert.deepEqual(written.globalClues, [{ type, negated: true }]);
  });
}

test("G-5: serialiseren wijzigt de puzzel in het geheugen niet, ook niet de onbekende velden", () => {
  const puzzle = raw(allClueTypesJson);
  for (const [element] of everyElement(puzzle)) {
    addField(element, "zzz", { deep: [1] });
  }
  const snapshot = structuredClone(puzzle);
  serializePuzzle(puzzle as Puzzle);
  assert.deepEqual(puzzle, snapshot);
});

test("G-5: serialiseren is idempotent voor beide puzzelfixtures en de oplossing", () => {
  for (const json of [validJson, allClueTypesJson]) {
    const first = parsePuzzle(json);
    assert.ok(first.ok);
    const once = serializePuzzle(first.value);
    const second = parsePuzzle(once);
    assert.ok(second.ok, once);
    assert.equal(serializePuzzle(second.value), once);
  }
  const first = parseSolution(solutionJson);
  assert.ok(first.ok);
  const once = serializeSolution(first.value);
  const second = parseSolution(once);
  assert.ok(second.ok);
  assert.equal(serializeSolution(second.value), once);
});

test("G-5: serialiseren van een oplossing laat velden buiten §6.5 weg en wijzigt de oplossing in het geheugen niet", () => {
  const solution = JSON.parse(solutionJson);
  addField(solution, "killer", "Bas");
  addField(solution, "__proto__", { x: 1 });
  addField(solution, "constructor", "x");
  const snapshot = structuredClone(solution);
  const written = serializeSolution(solution as Solution);
  assert.deepEqual(JSON.parse(written), JSON.parse(solutionJson));
  assert.ok(!written.includes("killer") && !written.includes("__proto__") && !written.includes("constructor"));
  assert.deepEqual(solution, snapshot);
});

test("G-5: serialiseren van een oplossing bewaart een plaatsing met de naam killer, placements of formatVersion", () => {
  const solution = {
    formatVersion: 1,
    placements: { killer: [0, 0], placements: [1, 1], formatVersion: [2, 2] },
  } as Solution;
  const again = parseSolution(serializeSolution(solution));
  assert.ok(again.ok, JSON.stringify(again));
  assert.deepEqual(again.value, solution);
});

test("G-5: serialiseren schrijft alleen eigen velden weg, geen veld dat een clue van zijn prototype erft", () => {
  const puzzle = raw();
  const clue = Object.create({ negated: true, k: 3, room: "bar" }) as Raw;
  clue.type = "C-ROOM";
  clue.room = "keuken";
  puzzle.persons[1].clues = [clue];
  const written = JSON.parse(serializePuzzle(puzzle as Puzzle));
  assert.deepEqual(written.persons[1].clues, [{ type: "C-ROOM", room: "keuken" }]);
});
