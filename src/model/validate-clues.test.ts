import { test } from "node:test";
import assert from "node:assert/strict";
import { readFixture } from "./fixture-loader.js";
import type { UncheckedClue } from "./clue.js";
import type { ValidationError } from "./format.js";
import { parsePuzzle, serializePuzzle, type Puzzle } from "./puzzle.js";
import { clueWellFormedErrors } from "./validate-clues.js";
import { validatePuzzle } from "./validate-puzzle.js";

/*
 * Structurele clue-validatie (story 1b): V-CLUE-WELLFORMED, V-CLUE-PER-PERSON en V-CLUE-NO-REVEAL.
 *
 * De basis is de geldige fixture (src/model/fixtures/valid-6x6.puzzle.json):
 *
 *   persons[0] Anna   v  slachtoffer  R-KILL-1
 *   persons[1] Bas    m  verdachte    C-COL 0
 *   persons[2] Carla  v  verdachte    C-ROW 0
 *   persons[3] Daan   m  verdachte    C-BESIDE piano
 *   persons[4] Eva    v  verdachte    C-ON chair
 *   persons[5] Finn   m  verdachte    C-ROW 5
 *
 * Kamers: keuken, bar, salon. Objecten: table, chair, piano, plant, armchair.
 * Elke ongeldige puzzel is deze basis met één afwijking. "Een verdachte" is Bas:
 * hij krijgt de clue erbij, naast zijn geldige C-COL.
 */

const ANNA = 0;
const BAS = 1;
const CARLA = 2;

/** Een verse kopie van een fixture. `any`, zodat tests er ook ongeldige waarden in kunnen zetten. */
function fixture(name = "valid-6x6.puzzle.json"): any {
  const result = parsePuzzle(readFixture(name));
  assert.ok(result.ok);
  return result.value;
}

type Place = "suspect" | "victim" | "global";

/** De geldige 6×6-puzzel met `clue` erbij: bij Bas, als enige clue van Anna, of in globalClues. */
function puzzleWith(place: Place, clue: object): any {
  const puzzle = fixture();
  if (place === "suspect") {
    puzzle.persons[BAS].clues.push(clue);
  } else if (place === "victim") {
    puzzle.persons[ANNA].clues = [clue];
  } else {
    puzzle.globalClues.push(clue);
  }
  return puzzle;
}

/**
 * Een geldige N×N-puzzel met 2 kamers (rij 0 is "a", de rest is "b"), zonder objecten.
 * Persoon 1 is het slachtoffer; elke verdachte heeft de clue C-ALONE.
 */
function squarePuzzle(size: number): Puzzle {
  return {
    formatVersion: 1,
    size,
    difficulty: "makkelijk",
    rooms: [
      { id: "a", name: "Atelier" },
      { id: "b", name: "Bibliotheek" },
    ],
    roomGrid: Array.from({ length: size }, (_, r) => Array.from({ length: size }, () => (r === 0 ? "a" : "b"))),
    objects: [],
    persons: Array.from({ length: size }, (_, index) => ({
      name: `Persoon ${index + 1}`,
      gender: index % 2 === 0 ? "v" : "m",
      role: index === 0 ? "victim" : "suspect",
      clues: index === 0 ? [{ type: "R-KILL-1" }] : [{ type: "C-ALONE" }],
    })),
    globalClues: [],
  };
}

/** Alleen `rule` en `requirement`, gesorteerd op regel, om de foutenlijst exact te vergelijken. */
function ids(errors: ValidationError[]): Array<{ rule: string; requirement: string | undefined }> {
  return errors
    .map(({ rule, requirement }) => ({ rule, requirement }))
    .sort((x, y) => x.rule.localeCompare(y.rule));
}

function assertMessages(errors: ValidationError[]): void {
  for (const error of errors) {
    assert.equal(typeof error.message, "string");
    assert.ok(error.message.length > 0);
  }
}

// ---------------------------------------------------------------------------
// R-CLUE-2, G-4, §4.2: elk clue-type is gestructureerde data
// ---------------------------------------------------------------------------

/** Elk type uit §4.2, in elke vorm die het heeft. G-NO-EMPTY heeft geen ontkende vorm. */
const NEGATABLE_TYPES = [
  "C-ROOM",
  "C-ON",
  "C-BESIDE",
  "C-ROW",
  "C-COL",
  "C-ROOM-CORNER",
  "C-ALONE",
  "C-WITH",
  "C-ALONE-WITH",
  "C-WITH-GENDER",
  "C-DIR",
  "C-OFFSET",
  "G-COUNT-ROOM",
  "G-EMPTY-ROOM",
];
const ALL_FORMS = [...NEGATABLE_TYPES.flatMap((type) => [type, `niet ${type}`]), "G-NO-EMPTY"].sort();

test("R-CLUE-2: elk clue-type uit §4.2 is uit te drukken, ook ontkend, is geldig en overleeft serialisatie", () => {
  // De fixture is alleen structureel geldig: of de clues waar of oplosbaar zijn, valt buiten deze story.
  const first = parsePuzzle(readFixture("all-clue-types-6x6.puzzle.json"));
  assert.ok(first.ok);
  const puzzle = first.value;

  const suspectClues = puzzle.persons.filter((person) => person.role === "suspect").flatMap((person) => person.clues);
  const forms = [...suspectClues, ...puzzle.globalClues].map((clue: { type: string; negated?: boolean }) =>
    clue.negated === true ? `niet ${clue.type}` : clue.type,
  );
  assert.deepEqual([...new Set(forms)].sort(), ALL_FORMS, "de fixture bevat elk type in elke vorm");
  assert.deepEqual(puzzle.persons[ANNA]!.clues, [{ type: "R-KILL-1" }]);

  assert.deepEqual(validatePuzzle(puzzle), []);

  const second = parsePuzzle(serializePuzzle(puzzle));
  assert.ok(second.ok);
  assert.deepEqual(validatePuzzle(second.value), []);
  assert.deepEqual(second.value.globalClues, puzzle.globalClues);
  assert.deepEqual(
    second.value.persons.map((person) => person.clues),
    puzzle.persons.map((person) => person.clues),
  );
  assert.deepEqual(second.value, puzzle);
});

test("R-CLUE-2: een clue zonder negated en een clue met negated: false blijven na serialisatie wat ze waren", () => {
  const puzzle = fixture();
  puzzle.persons[BAS].clues = [{ type: "C-ALONE" }, { type: "C-ROOM-CORNER", negated: false }];
  const result = parsePuzzle(serializePuzzle(puzzle));
  assert.ok(result.ok);
  assert.deepEqual(result.value.persons[BAS]!.clues, [{ type: "C-ALONE" }, { type: "C-ROOM-CORNER", negated: false }]);
  assert.deepEqual(validatePuzzle(result.value), []);
});

test("V-CLUE-PER-PERSON: de geldige 6×6-fixture heeft per verdachte een C-clue en bij het slachtoffer R-KILL-1", () => {
  const puzzle = fixture();
  assert.deepEqual(puzzle.persons[ANNA].clues, [{ type: "R-KILL-1" }]);
  assert.deepEqual(puzzle.persons[BAS].clues, [{ type: "C-COL", k: 0 }]);
  assert.deepEqual(puzzle.globalClues, []);
  assert.deepEqual(validatePuzzle(puzzle), []);
});

// ---------------------------------------------------------------------------
// V-CLUE-WELLFORMED: R-CLUE-3, R-CLUE-5, R-CLUE-6, R-CLUE-8, verwijzingen en waarden
// ---------------------------------------------------------------------------

const malformed: Array<{ rule: string; place: Place; name: string; clue: object; mentions?: RegExp }> = [
  { rule: "V-CLUE-WELLFORMED", place: "suspect", name: 'onbekend type "C-NEAR"', clue: { type: "C-NEAR" }, mentions: /C-NEAR/ },
  {
    rule: "V-CLUE-WELLFORMED",
    place: "suspect",
    name: "C-ROOM naar een onbekende kamer-id",
    clue: { type: "C-ROOM", room: "garage" },
    mentions: /garage/,
  },
  {
    rule: "V-CLUE-WELLFORMED",
    place: "suspect",
    name: "C-ROOM naar de naam van een kamer in plaats van het id",
    clue: { type: "C-ROOM", room: "Keuken" },
    mentions: /Keuken/,
  },
  {
    rule: "V-CLUE-WELLFORMED",
    place: "suspect",
    name: 'C-ON met objecttype "lamp"',
    clue: { type: "C-ON", object: "lamp" },
    mentions: /lamp/,
  },
  {
    rule: "V-CLUE-WELLFORMED",
    place: "suspect",
    name: 'C-BESIDE met objecttype "stoel" (Nederlands, geen identifier)',
    clue: { type: "C-BESIDE", object: "stoel" },
    mentions: /stoel/,
  },
  {
    rule: "V-CLUE-WELLFORMED",
    place: "suspect",
    name: "C-WITH naar een onbekende persoon",
    clue: { type: "C-WITH", person: "Gijs" },
    mentions: /Gijs/,
  },
  {
    rule: "V-CLUE-WELLFORMED",
    place: "suspect",
    name: 'C-WITH-GENDER met gender "x"',
    clue: { type: "C-WITH-GENDER", gender: "x" },
    mentions: /gender/,
  },
  {
    rule: "V-CLUE-WELLFORMED",
    place: "suspect",
    name: 'C-DIR met richting "noord"',
    clue: { type: "C-DIR", direction: "noord", person: "Carla" },
    mentions: /noord/,
  },
  {
    rule: "V-CLUE-WELLFORMED",
    place: "global",
    name: "G-EMPTY-ROOM naar een onbekende kamer-id",
    clue: { type: "G-EMPTY-ROOM", room: "garage" },
    mentions: /garage/,
  },
  {
    rule: "V-CLUE-WELLFORMED",
    place: "global",
    name: "G-COUNT-ROOM naar een onbekende kamer-id",
    clue: { type: "G-COUNT-ROOM", room: "garage", k: 2 },
    mentions: /garage/,
  },
  {
    rule: "V-CLUE-WELLFORMED",
    place: "suspect",
    name: "C-ALONE-WITH naar een onbekende persoon",
    clue: { type: "C-ALONE-WITH", person: "Gijs" },
    mentions: /Gijs/,
  },
  {
    rule: "V-CLUE-WELLFORMED",
    place: "suspect",
    name: "C-DIR naar een onbekende persoon",
    clue: { type: "C-DIR", direction: "boven", person: "Gijs" },
    mentions: /Gijs/,
  },
  {
    rule: "V-CLUE-WELLFORMED",
    place: "suspect",
    name: "C-OFFSET naar een onbekende persoon",
    clue: { type: "C-OFFSET", direction: "boven", person: "Gijs", k: 1 },
    mentions: /Gijs/,
  },
  {
    rule: "V-CLUE-WELLFORMED",
    place: "suspect",
    name: 'C-OFFSET met richting "noord"',
    clue: { type: "C-OFFSET", direction: "noord", person: "Carla", k: 1 },
    mentions: /noord/,
  },
  { rule: "V-CLUE-WELLFORMED", place: "global", name: "G-NO-EMPTY ontkend", clue: { type: "G-NO-EMPTY", negated: true } },
  { rule: "V-CLUE-WELLFORMED", place: "victim", name: "R-KILL-1 ontkend", clue: { type: "R-KILL-1", negated: true } },

  // Waarden met de verkeerde vorm: een parameter die ontbreekt of het verkeerde JSON-type heeft.
  { rule: "V-CLUE-WELLFORMED", place: "suspect", name: "C-ROOM zonder room", clue: { type: "C-ROOM" }, mentions: /room/ },
  { rule: "V-CLUE-WELLFORMED", place: "suspect", name: "C-ROW zonder k", clue: { type: "C-ROW" }, mentions: /\bk\b/ },
  { rule: "V-CLUE-WELLFORMED", place: "suspect", name: "C-ROW met k = 1.5", clue: { type: "C-ROW", k: 1.5 }, mentions: /1\.5/ },
  { rule: "V-CLUE-WELLFORMED", place: "suspect", name: 'C-COL met k = "2" (tekst)', clue: { type: "C-COL", k: "2" } },
  { rule: "V-CLUE-WELLFORMED", place: "suspect", name: "C-WITH met een getal als person", clue: { type: "C-WITH", person: 2 } },

  { rule: "R-CLUE-3", place: "suspect", name: "C-ON table, niet ontkend", clue: { type: "C-ON", object: "table" }, mentions: /table/ },
  {
    rule: "R-CLUE-6",
    place: "suspect",
    name: "C-ON table, ontkend",
    clue: { type: "C-ON", object: "table", negated: true },
    mentions: /table/,
  },
  { rule: "R-CLUE-5", place: "suspect", name: "C-WITH naar zichzelf", clue: { type: "C-WITH", person: "Bas" }, mentions: /Bas/ },
  {
    rule: "R-CLUE-5",
    place: "suspect",
    name: "C-ALONE-WITH naar zichzelf, ontkend",
    clue: { type: "C-ALONE-WITH", person: "Bas", negated: true },
  },
  { rule: "R-CLUE-5", place: "suspect", name: "C-DIR boven zichzelf", clue: { type: "C-DIR", direction: "boven", person: "Bas" } },
  {
    rule: "R-CLUE-5",
    place: "suspect",
    name: "C-OFFSET 1 rij boven zichzelf",
    clue: { type: "C-OFFSET", direction: "boven", person: "Bas", k: 1 },
  },
  { rule: "R-CLUE-8", place: "suspect", name: "C-ROW met k = 6", clue: { type: "C-ROW", k: 6 }, mentions: /6/ },
  { rule: "R-CLUE-8", place: "suspect", name: "C-ROW met k = 6, ontkend", clue: { type: "C-ROW", k: 6, negated: true } },
  { rule: "R-CLUE-8", place: "suspect", name: "C-COL met k = -1", clue: { type: "C-COL", k: -1 }, mentions: /-1/ },
  {
    rule: "R-CLUE-8",
    place: "suspect",
    name: "C-OFFSET met k = 0",
    clue: { type: "C-OFFSET", direction: "boven", person: "Carla", k: 0 },
  },
  {
    rule: "R-CLUE-8",
    place: "suspect",
    name: "C-OFFSET met k = 6",
    clue: { type: "C-OFFSET", direction: "links", person: "Carla", k: 6 },
  },
  { rule: "R-CLUE-8", place: "global", name: "G-COUNT-ROOM met k = 5", clue: { type: "G-COUNT-ROOM", room: "bar", k: 5 } },
  { rule: "R-CLUE-8", place: "global", name: "G-COUNT-ROOM met k = -1", clue: { type: "G-COUNT-ROOM", room: "bar", k: -1 } },
  {
    rule: "R-CLUE-8",
    place: "global",
    name: "G-COUNT-ROOM met k = 5, ontkend",
    clue: { type: "G-COUNT-ROOM", room: "bar", k: 5, negated: true },
  },
];

const placeNames: Record<Place, string> = { suspect: "een verdachte", victim: "het slachtoffer", global: "de puzzel" };

for (const { rule, place, name, clue, mentions } of malformed) {
  test(`${rule}: ${placeNames[place]} met ${name} geeft precies één fout, onder V-CLUE-WELLFORMED`, () => {
    const errors = validatePuzzle(puzzleWith(place, clue));
    assert.deepEqual(ids(errors), [{ rule, requirement: "V-CLUE-WELLFORMED" }]);
    assert.match(errors[0]!.message, mentions ?? /\S/);
  });
}

test("V-CLUE-WELLFORMED: de fout noemt de plaats van de clue en zijn type", () => {
  const atSuspect = validatePuzzle(puzzleWith("suspect", { type: "C-ROOM", room: "garage" }));
  assert.match(atSuspect[0]!.message, /persons\[1\]/);
  assert.match(atSuspect[0]!.message, /Bas/);
  assert.match(atSuspect[0]!.message, /clues\[1\]/);
  assert.match(atSuspect[0]!.message, /C-ROOM/);

  const global = validatePuzzle(puzzleWith("global", { type: "G-EMPTY-ROOM", room: "garage" }));
  assert.match(global[0]!.message, /globalClues\[0\]/);
  assert.match(global[0]!.message, /G-EMPTY-ROOM/);
});

test("V-CLUE-WELLFORMED: twee ongeldige parameters in één clue geven elk een eigen fout", () => {
  const errors = validatePuzzle(puzzleWith("suspect", { type: "C-DIR", direction: "noord", person: "Gijs" }));
  assert.deepEqual(ids(errors), [
    { rule: "V-CLUE-WELLFORMED", requirement: "V-CLUE-WELLFORMED" },
    { rule: "V-CLUE-WELLFORMED", requirement: "V-CLUE-WELLFORMED" },
  ]);
});

test("V-CLUE-WELLFORMED: elke slecht gevormde clue krijgt een eigen fout, ook over personen en globalClues heen", () => {
  const puzzle = fixture();
  puzzle.persons[BAS].clues.push({ type: "C-NEAR" }, { type: "C-ROW", k: 6 });
  puzzle.persons[CARLA].clues.push({ type: "C-WITH", person: "Carla" });
  puzzle.globalClues.push({ type: "G-EMPTY-ROOM", room: "garage" });
  const errors = validatePuzzle(puzzle);
  assert.deepEqual(ids(errors), [
    { rule: "R-CLUE-5", requirement: "V-CLUE-WELLFORMED" },
    { rule: "R-CLUE-8", requirement: "V-CLUE-WELLFORMED" },
    { rule: "V-CLUE-WELLFORMED", requirement: "V-CLUE-WELLFORMED" },
    { rule: "V-CLUE-WELLFORMED", requirement: "V-CLUE-WELLFORMED" },
  ]);
  assertMessages(errors);
});

// ---------------------------------------------------------------------------
// V-CLUE-WELLFORMED voor één losse clue: clueWellFormedErrors (voor de clue-zinnen, T-8)
// ---------------------------------------------------------------------------

/** De eigenaar die bij een plaats hoort: Bas, Anna (het slachtoffer) of niemand bij een globale clue. */
const placeOwners: Record<Place, string | null> = { suspect: "Bas", victim: "Anna", global: null };

for (const { rule, place, name, clue, mentions } of malformed) {
  test(`${rule}: clueWellFormedErrors geeft voor de losse clue ${name} dezelfde ene fout als de validatie van de puzzel`, () => {
    const errors = clueWellFormedErrors(fixture(), clue as UncheckedClue, placeOwners[place]);
    assert.deepEqual(ids(errors), [{ rule, requirement: "V-CLUE-WELLFORMED" }]);
    assert.match(errors[0]!.message, mentions ?? /\S/);
    assert.match(errors[0]!.message, new RegExp((clue as UncheckedClue).type));
  });
}

test("V-CLUE-WELLFORMED: clueWellFormedErrors geeft niets voor elke clue van de fixture met elk type en elke vorm", () => {
  const result = parsePuzzle(readFixture("all-clue-types-6x6.puzzle.json"));
  assert.ok(result.ok);
  const puzzle = result.value;
  let count = 0;
  for (const person of puzzle.persons) {
    for (const clue of person.clues) {
      assert.deepEqual(clueWellFormedErrors(puzzle, clue, person.name), [], `${person.name}: ${JSON.stringify(clue)}`);
      count += 1;
    }
  }
  for (const clue of puzzle.globalClues) {
    assert.deepEqual(clueWellFormedErrors(puzzle, clue, null), [], JSON.stringify(clue));
    count += 1;
  }
  assert.ok(count >= ALL_FORMS.length, "de fixture bevat elk type in elke vorm");
});

test("V-CLUE-WELLFORMED: clueWellFormedErrors meldt twee ongeldige parameters in één clue allebei, in de volgorde van de parameters", () => {
  const errors = clueWellFormedErrors(fixture(), { type: "C-OFFSET", direction: "boven", person: "Bas", k: 0 }, "Bas");
  assert.deepEqual(
    errors.map((error) => error.rule),
    ["R-CLUE-5", "R-CLUE-8"],
  );
});

test("V-CLUE-WELLFORMED: clueWellFormedErrors beoordeelt alleen V-CLUE-WELLFORMED, niet V-CLUE-NO-REVEAL of V-CLUE-PER-PERSON", () => {
  const puzzle = fixture();
  puzzle.persons[5].gender = "v"; // Finn: behalve Bas is er dan nog maar één man (Daan).
  const cases: Array<{ rule: string; place: Place; clue: object }> = [
    { rule: "V-CLUE-NO-REVEAL", place: "suspect", clue: { type: "C-WITH", person: "Anna" } },
    { rule: "V-CLUE-NO-REVEAL", place: "suspect", clue: { type: "C-ALONE-WITH", person: "Anna", negated: true } },
    { rule: "R-CLUE-9", place: "suspect", clue: { type: "C-WITH-GENDER", gender: "m" } },
    { rule: "R-CLUE-7", place: "suspect", clue: { type: "G-NO-EMPTY" } },
    { rule: "R-CLUE-7", place: "global", clue: { type: "C-ALONE" } },
    { rule: "R-CLUE-0", place: "global", clue: { type: "R-KILL-1" } },
  ];
  for (const { rule, place, clue } of cases) {
    const inPuzzle = structuredClone(puzzle);
    (place === "suspect" ? inPuzzle.persons[BAS].clues : inPuzzle.globalClues).push(clue);
    assert.deepEqual(
      validatePuzzle(inPuzzle).map((error) => error.rule),
      [rule],
      `de puzzel met ${JSON.stringify(clue)} schendt ${rule}`,
    );
    assert.deepEqual(clueWellFormedErrors(puzzle, clue as UncheckedClue, placeOwners[place]), [], JSON.stringify(clue));
  }
});

test("R-CLUE-5: clueWellFormedErrors kent alleen bij een eigenaar een eigen persoon: dezelfde clue is zonder eigenaar of bij een ander goedgevormd", () => {
  const clue: UncheckedClue = { type: "C-DIR", direction: "boven", person: "Bas", negated: true };
  assert.deepEqual(ids(clueWellFormedErrors(fixture(), clue, "Bas")), [{ rule: "R-CLUE-5", requirement: "V-CLUE-WELLFORMED" }]);
  assert.deepEqual(clueWellFormedErrors(fixture(), clue, "Carla"), []);
  assert.deepEqual(clueWellFormedErrors(fixture(), clue, null), []);
});

test("ALG: clueWellFormedErrors wijzigt de puzzel en de clue niet", () => {
  const puzzle = fixture();
  const clue: UncheckedClue = { type: "C-ROW", k: 6, negated: true };
  const before = structuredClone({ puzzle, clue });
  clueWellFormedErrors(puzzle, clue, "Bas");
  assert.deepEqual({ puzzle, clue }, before);
});

test("R-CLUE-3: C-BESIDE met een blokkerend objecttype is geldig, ook ontkend (de lijst is gesloten)", () => {
  assert.deepEqual(validatePuzzle(puzzleWith("suspect", { type: "C-BESIDE", object: "table" })), []);
  assert.deepEqual(validatePuzzle(puzzleWith("suspect", { type: "C-BESIDE", object: "table", negated: true })), []);
});

// ---------------------------------------------------------------------------
// R-CLUE-8: randwaarden die wel geldig zijn, en max(2, N − 2) bij kleine N
// ---------------------------------------------------------------------------

const validBounds: Array<{ size: number; name: string; place: Place; clue: object }> = [
  { size: 6, name: "C-ROW met k = 0", place: "suspect", clue: { type: "C-ROW", k: 0 } },
  { size: 6, name: "C-ROW met k = 5", place: "suspect", clue: { type: "C-ROW", k: 5 } },
  { size: 6, name: "C-COL met k = 5", place: "suspect", clue: { type: "C-COL", k: 5 } },
  { size: 6, name: "C-OFFSET met k = 1", place: "suspect", clue: { type: "C-OFFSET", direction: "boven", person: "Persoon 3", k: 1 } },
  { size: 6, name: "C-OFFSET met k = 5", place: "suspect", clue: { type: "C-OFFSET", direction: "rechts", person: "Persoon 3", k: 5 } },
  { size: 6, name: "G-COUNT-ROOM met k = 0", place: "global", clue: { type: "G-COUNT-ROOM", room: "b", k: 0 } },
  { size: 6, name: "G-COUNT-ROOM met k = 4", place: "global", clue: { type: "G-COUNT-ROOM", room: "b", k: 4 } },
  { size: 3, name: "G-COUNT-ROOM met k = 2", place: "global", clue: { type: "G-COUNT-ROOM", room: "b", k: 2 } },
];

/** `squarePuzzle(size)` met `clue` erbij: bij Persoon 2 (een verdachte) of in globalClues. */
function squarePuzzleWith(size: number, place: Place, clue: object): any {
  const puzzle: any = squarePuzzle(size);
  if (place === "global") {
    puzzle.globalClues.push(clue);
  } else {
    puzzle.persons[1].clues.push(clue);
  }
  return puzzle;
}

for (const { size, name, place, clue } of validBounds) {
  test(`R-CLUE-8: ${name} is geldig op een ${size}×${size}-puzzel`, () => {
    assert.deepEqual(validatePuzzle(squarePuzzle(size)), []);
    assert.deepEqual(validatePuzzle(squarePuzzleWith(size, place, clue)), []);
  });
}

test("R-CLUE-8: G-COUNT-ROOM met k = 3 op een 3×3-puzzel geeft precies één fout (max(2, N − 2) = 2)", () => {
  const errors = validatePuzzle(squarePuzzleWith(3, "global", { type: "G-COUNT-ROOM", room: "b", k: 3 }));
  assert.deepEqual(ids(errors), [{ rule: "R-CLUE-8", requirement: "V-CLUE-WELLFORMED" }]);
});

test("R-CLUE-8: het bereik volgt N: C-ROW met k = 2 is geldig bij N = 3 en ongeldig bij N = 2", () => {
  assert.deepEqual(validatePuzzle(squarePuzzleWith(3, "suspect", { type: "C-ROW", k: 2 })), []);
  const errors = validatePuzzle(squarePuzzleWith(2, "suspect", { type: "C-ROW", k: 2 }));
  assert.deepEqual(ids(errors), [{ rule: "R-CLUE-8", requirement: "V-CLUE-WELLFORMED" }]);
});

// ---------------------------------------------------------------------------
// R-CLUE-3, V-CLUE-WELLFORMED (besluit V14): onvervulbaar op dit bord is structureel geldig
// ---------------------------------------------------------------------------

test("R-CLUE-3: C-BESIDE plant op een bord zonder plant is structureel geldig, ook ontkend", () => {
  for (const negated of [false, true]) {
    const puzzle = puzzleWith("suspect", { type: "C-BESIDE", object: "plant", negated });
    puzzle.objects = puzzle.objects.filter((object: { type: string }) => object.type !== "plant");
    assert.equal(puzzle.objects.length, 4);
    assert.deepEqual(validatePuzzle(puzzle), []);
  }
});

test("R-CLUE-3: C-ON sofa op een bord zonder sofa is structureel geldig", () => {
  const puzzle = puzzleWith("suspect", { type: "C-ON", object: "sofa" });
  assert.ok(puzzle.objects.every((object: { type: string }) => object.type !== "sofa"));
  assert.deepEqual(validatePuzzle(puzzle), []);
});

test("R-CLUE-3: C-ROOM naar een kamer waarvan alle cellen blokkerend zijn, is structureel geldig", () => {
  const puzzle = puzzleWith("suspect", { type: "C-ROOM", room: "kelder" });
  // De kelder is één cel, [5,5], en daar staat een ton.
  puzzle.rooms.push({ id: "kelder", name: "Kelder" });
  puzzle.roomGrid[5][5] = "kelder";
  puzzle.objects.push({ type: "barrel", cells: [[5, 5]] });
  assert.deepEqual(validatePuzzle(puzzle), []);
});

// ---------------------------------------------------------------------------
// V-CLUE-PER-PERSON: R-CLUE-0, R-CLUE-7
// ---------------------------------------------------------------------------

const wrongPlaces: Array<{ rules: string[]; name: string; mutate: (puzzle: any) => void }> = [
  { rules: ["R-CLUE-0"], name: "een verdachte heeft geen clues", mutate: (puzzle) => (puzzle.persons[BAS].clues = []) },
  { rules: ["R-CLUE-0"], name: "het slachtoffer heeft geen clues", mutate: (puzzle) => (puzzle.persons[ANNA].clues = []) },
  {
    rules: ["R-CLUE-0"],
    name: "een verdachte heeft een C-ROOM én een R-KILL-1-clue",
    mutate: (puzzle) => (puzzle.persons[BAS].clues = [{ type: "C-ROOM", room: "keuken" }, { type: "R-KILL-1" }]),
  },
  {
    rules: ["R-CLUE-0"],
    name: "het slachtoffer heeft twee keer R-KILL-1",
    mutate: (puzzle) => puzzle.persons[ANNA].clues.push({ type: "R-KILL-1" }),
  },
  {
    rules: ["R-CLUE-0"],
    name: "globalClues bevat R-KILL-1",
    mutate: (puzzle) => puzzle.globalClues.push({ type: "R-KILL-1" }),
  },
  {
    rules: ["R-CLUE-7"],
    name: "een verdachte heeft een C-ROOM én een G-COUNT-ROOM",
    mutate: (puzzle) =>
      (puzzle.persons[BAS].clues = [
        { type: "C-ROOM", room: "keuken" },
        { type: "G-COUNT-ROOM", room: "bar", k: 2 },
      ]),
  },
  {
    rules: ["R-CLUE-7"],
    name: "globalClues bevat een C-ROOM-clue",
    mutate: (puzzle) => puzzle.globalClues.push({ type: "C-ROOM", room: "keuken" }),
  },
  {
    rules: ["R-CLUE-0", "R-CLUE-7"],
    name: "een verdachte heeft alleen een G-EMPTY-ROOM",
    mutate: (puzzle) => (puzzle.persons[BAS].clues = [{ type: "G-EMPTY-ROOM", room: "bar" }]),
  },
  {
    rules: ["R-CLUE-0", "R-CLUE-7"],
    name: "het slachtoffer heeft R-KILL-1 én een C-ROOM",
    mutate: (puzzle) => puzzle.persons[ANNA].clues.push({ type: "C-ROOM", room: "keuken" }),
  },
  {
    rules: ["R-CLUE-0", "R-CLUE-7"],
    name: "het slachtoffer heeft alleen een C-ROOM",
    mutate: (puzzle) => (puzzle.persons[ANNA].clues = [{ type: "C-ROOM", room: "keuken" }]),
  },
];

for (const { rules, name, mutate } of wrongPlaces) {
  test(`${rules.join(", ")}: ${name} geeft precies die fout(en), onder V-CLUE-PER-PERSON`, () => {
    const puzzle = fixture();
    mutate(puzzle);
    const errors = validatePuzzle(puzzle);
    assert.deepEqual(
      ids(errors),
      rules.map((rule) => ({ rule, requirement: "V-CLUE-PER-PERSON" })),
    );
    assertMessages(errors);
  });
}

test("R-CLUE-0: de fout noemt de persoon die hem schendt", () => {
  const puzzle = fixture();
  puzzle.persons[BAS].clues = [];
  assert.match(validatePuzzle(puzzle)[0]!.message, /Bas/);
});

test("R-CLUE-0: elke verdachte zonder clue krijgt een eigen fout", () => {
  const puzzle = fixture();
  puzzle.persons[BAS].clues = [];
  puzzle.persons[CARLA].clues = [];
  assert.deepEqual(ids(validatePuzzle(puzzle)), [
    { rule: "R-CLUE-0", requirement: "V-CLUE-PER-PERSON" },
    { rule: "R-CLUE-0", requirement: "V-CLUE-PER-PERSON" },
  ]);
});

test("R-CLUE-0: een clue van een onbekend type telt niet als clue uit de catalogus", () => {
  const puzzle = fixture();
  puzzle.persons[BAS].clues = [{ type: "C-NEAR" }];
  assert.deepEqual(ids(validatePuzzle(puzzle)), [
    { rule: "R-CLUE-0", requirement: "V-CLUE-PER-PERSON" },
    { rule: "V-CLUE-WELLFORMED", requirement: "V-CLUE-WELLFORMED" },
  ]);
});

test("R-CLUE-7: een globale clue naast een eigen C-clue per verdachte is geldig", () => {
  assert.deepEqual(validatePuzzle(puzzleWith("global", { type: "G-COUNT-ROOM", room: "bar", k: 2 })), []);
  assert.deepEqual(validatePuzzle(puzzleWith("global", { type: "G-NO-EMPTY" })), []);
});

// ---------------------------------------------------------------------------
// V-CLUE-NO-REVEAL: het slachtoffer noemen (§4.2, besluit V20) en R-CLUE-9 (besluiten V19, V27)
// ---------------------------------------------------------------------------

/**
 * Elke rij: verdachte `p` krijgt `clue` erbij. `genders` geeft het geslacht van
 * Anna (slachtoffer), Bas, Carla, Daan, Eva en Finn, in die volgorde.
 */
const reveals: Array<{ rule: string | null; name: string; clue: object; p?: number; genders?: string }> = [
  { rule: "V-CLUE-NO-REVEAL", name: "C-WITH naar het slachtoffer", clue: { type: "C-WITH", person: "Anna" } },
  {
    rule: "V-CLUE-NO-REVEAL",
    name: "C-WITH naar het slachtoffer, ontkend",
    clue: { type: "C-WITH", person: "Anna", negated: true },
  },
  { rule: "V-CLUE-NO-REVEAL", name: "C-ALONE-WITH naar het slachtoffer", clue: { type: "C-ALONE-WITH", person: "Anna" } },
  {
    rule: "V-CLUE-NO-REVEAL",
    name: "C-ALONE-WITH naar het slachtoffer, ontkend",
    clue: { type: "C-ALONE-WITH", person: "Anna", negated: true },
  },
  {
    rule: "R-CLUE-9",
    name: "C-WITH-GENDER v; p is m en de enige vrouw is het slachtoffer",
    clue: { type: "C-WITH-GENDER", gender: "v" },
    p: BAS,
    genders: "vmmmmm",
  },
  {
    rule: "R-CLUE-9",
    name: "C-WITH-GENDER v, ontkend; p is m en de enige vrouw is het slachtoffer",
    clue: { type: "C-WITH-GENDER", gender: "v", negated: true },
    p: BAS,
    genders: "vmmmmm",
  },
  {
    rule: "R-CLUE-9",
    name: "C-WITH-GENDER v; p is v en verder is alleen het slachtoffer v",
    clue: { type: "C-WITH-GENDER", gender: "v" },
    p: CARLA,
    genders: "vmvmmm",
  },
  {
    rule: "R-CLUE-9",
    name: "C-WITH-GENDER m; p is m en alle anderen zijn v",
    clue: { type: "C-WITH-GENDER", gender: "m" },
    p: BAS,
    genders: "vmvvvv",
  },
  {
    rule: null,
    name: "C-WITH-GENDER v; p is m en de vrouwen zijn het slachtoffer en één verdachte",
    clue: { type: "C-WITH-GENDER", gender: "v" },
    p: BAS,
    genders: "vmvmmm",
  },
  {
    rule: null,
    name: "C-WITH-GENDER v; p is v en de vrouwen zijn p, het slachtoffer en een verdachte",
    clue: { type: "C-WITH-GENDER", gender: "v" },
    p: CARLA,
    genders: "vmvmvm",
  },
  {
    rule: null,
    name: "C-WITH-GENDER v, ontkend; p is m en de vrouwen zijn twee verdachten (het slachtoffer is m)",
    clue: { type: "C-WITH-GENDER", gender: "v", negated: true },
    p: BAS,
    genders: "mmvmvm",
  },
  { rule: null, name: "C-DIR boven het slachtoffer", clue: { type: "C-DIR", direction: "boven", person: "Anna" } },
  {
    rule: null,
    name: "C-OFFSET 2 rijen onder het slachtoffer",
    clue: { type: "C-OFFSET", direction: "onder", person: "Anna", k: 2 },
  },
  { rule: null, name: "C-WITH naar een andere verdachte", clue: { type: "C-WITH", person: "Carla" } },
];

for (const { rule, name, clue, p = BAS, genders } of reveals) {
  const outcome = rule === null ? "is geldig" : "geeft precies één fout, onder V-CLUE-NO-REVEAL";
  // Een geldige rij bewijst de grens van dezelfde regel: het geslachtsgeval R-CLUE-9, de rest de V-eis.
  const id = rule ?? ("gender" in clue ? "R-CLUE-9" : "V-CLUE-NO-REVEAL");
  test(`${id}: ${name} ${outcome}`, () => {
    const puzzle = fixture();
    [...(genders ?? "vmvmvm")].forEach((gender, index) => {
      puzzle.persons[index].gender = gender;
    });
    puzzle.persons[p].clues.push(clue);
    const errors = validatePuzzle(puzzle);
    assert.deepEqual(ids(errors), rule === null ? [] : [{ rule, requirement: "V-CLUE-NO-REVEAL" }]);
    assertMessages(errors);
  });
}

test("R-CLUE-9: de fout noemt de persoon en het geslacht", () => {
  const puzzle = fixture();
  [..."vmmmmm"].forEach((gender, index) => {
    puzzle.persons[index].gender = gender;
  });
  puzzle.persons[BAS].clues.push({ type: "C-WITH-GENDER", gender: "v" });
  const errors = validatePuzzle(puzzle);
  assert.match(errors[0]!.message, /Bas/);
  assert.match(errors[0]!.message, /"v"/);
});

// ---------------------------------------------------------------------------
// De drie V-eisen samen
// ---------------------------------------------------------------------------

test("V-CLUE-WELLFORMED: clue-fouten en structuurfouten worden samen gemeld, elk onder zijn eigen V-eis", () => {
  const puzzle = fixture();
  puzzle.objects[2].type = "lamp";
  puzzle.persons[BAS].clues.push({ type: "C-ROW", k: 6 }, { type: "C-WITH", person: "Anna" });
  puzzle.persons[CARLA].clues = [];
  assert.deepEqual(ids(validatePuzzle(puzzle)), [
    { rule: "R-CLUE-0", requirement: "V-CLUE-PER-PERSON" },
    { rule: "R-CLUE-8", requirement: "V-CLUE-WELLFORMED" },
    { rule: "R-OBJ-CAT", requirement: "V-STRUCT" },
    { rule: "V-CLUE-NO-REVEAL", requirement: "V-CLUE-NO-REVEAL" },
  ]);
});
