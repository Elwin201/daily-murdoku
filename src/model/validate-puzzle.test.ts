import { test } from "node:test";
import assert from "node:assert/strict";
import { readFixture } from "./fixture-loader.js";
import type { ValidationError } from "./format.js";
import { parsePuzzle, type Puzzle } from "./puzzle.js";
import { validatePuzzle } from "./validate-puzzle.js";

/*
 * De geldige fixture (src/model/fixtures/valid-6x6.puzzle.json), k = keuken, b = bar, s = salon:
 *
 *        c0 c1 c2 c3 c4 c5
 *   r0    k  k  k  b  b  b     table [0,0]+[0,1], armchair [0,5]
 *   r1    k  k  k  b  b  b
 *   r2    k  k  s  b  b  b
 *   r3    s  s  s  s  b  b     piano [3,4]
 *   r4    s  s  s  s  s  s     chair [4,1]+[4,2]
 *   r5    s  s  s  s  s  s     plant [5,0]
 */

/** Een verse kopie van de geldige fixture. `any`, zodat tests er ook ongeldige waarden in kunnen zetten. */
function validPuzzle(): any {
  const result = parsePuzzle(readFixture("valid-6x6.puzzle.json"));
  assert.ok(result.ok);
  return result.value;
}

/**
 * Een geldige N×N-puzzel met 2 kamers (rij 0 en de rest), zonder objecten, met N personen.
 * Het slachtoffer heeft R-KILL-1 en elke verdachte de clue C-ALONE (R-CLUE-0).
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

/** Alleen `rule` en `requirement`, om de foutenlijst exact te vergelijken. */
function ids(errors: ValidationError[]): Array<{ rule: string; requirement: string | undefined }> {
  return errors.map(({ rule, requirement }) => ({ rule, requirement }));
}

test("V-STRUCT: de geldige 6×6-fixture levert na inlezen en valideren geen fouten op", () => {
  assert.deepEqual(validatePuzzle(validPuzzle()), []);
});

test("R-OBJ-3: een table en een chair van elk 2 cellen in één kamer zijn geldig", () => {
  const puzzle = validPuzzle();
  assert.deepEqual(puzzle.objects[0], { type: "table", cells: [[0, 0], [0, 1]] });
  assert.deepEqual(puzzle.objects[1], { type: "chair", cells: [[4, 1], [4, 2]] });
  assert.deepEqual(validatePuzzle(puzzle), []);
});

for (const difficulty of ["makkelijk", "gemiddeld", "moeilijk"]) {
  test(`D-1: difficulty ${difficulty} is geldig`, () => {
    assert.deepEqual(validatePuzzle({ ...validPuzzle(), difficulty }), []);
  });
}

for (const difficulty of ["easy", "Makkelijk", "", 1, null]) {
  test(`V-DIFFICULTY: difficulty ${JSON.stringify(difficulty)} geeft precies één fout D-1, onder V-DIFFICULTY (besluit V34)`, () => {
    const errors = validatePuzzle({ ...validPuzzle(), difficulty });
    assert.deepEqual(ids(errors), [{ rule: "D-1", requirement: "V-DIFFICULTY" }]);
    assert.match(errors[0]!.message, /difficulty/);
  });
}

test("V-DIFFICULTY: een ontbrekende difficulty geeft precies één fout D-1, onder V-DIFFICULTY (besluit V34)", () => {
  const puzzle = validPuzzle();
  delete puzzle.difficulty;
  const errors = validatePuzzle(puzzle);
  assert.deepEqual(ids(errors), [{ rule: "D-1", requirement: "V-DIFFICULTY" }]);
  assert.match(errors[0]!.message, /difficulty/);
});

for (const size of [2, 4, 6]) {
  test(`R-GRID-2: een geldige ${size}×${size}-puzzel met ${size} personen en 2 kamers levert geen fouten op`, () => {
    assert.deepEqual(validatePuzzle(squarePuzzle(size)), []);
  });
}

test("R-GRID-2: een 1×1-puzzel met één kamer en alleen een slachtoffer schendt precies R-GRID-2 en R-ROOM-4", () => {
  const puzzle: Puzzle = {
    formatVersion: 1,
    size: 1,
    difficulty: "makkelijk",
    rooms: [{ id: "a", name: "Atelier" }],
    roomGrid: [["a"]],
    objects: [],
    persons: [{ name: "Anna", gender: "v", role: "victim", clues: [{ type: "R-KILL-1" }] }],
    globalClues: [],
  };
  const errors = ids(validatePuzzle(puzzle)).sort((x, y) => x.rule.localeCompare(y.rule));
  assert.deepEqual(errors, [
    { rule: "R-GRID-2", requirement: "V-STRUCT" },
    { rule: "R-ROOM-4", requirement: "V-STRUCT" },
  ]);
});

test("R-GRID-2: een size van 0 of kleiner wordt geweigerd", () => {
  for (const size of [0, -6]) {
    const errors = validatePuzzle({ ...squarePuzzle(2), size });
    assert.ok(errors.some((error) => error.rule === "R-GRID-2" && error.requirement === "V-STRUCT"));
  }
});

/** Elke rij: een verder geldige 6×6-puzzel met één schending, die precies één fout met deze regel moet geven. */
const singleViolations: Array<{ rule: string; name: string; mutate: (puzzle: any) => void; mentions?: RegExp }> = [
  {
    rule: "R-GRID-1",
    name: "roomGrid heeft 6 rijen, waarvan één met 5 cellen",
    mutate: (puzzle) => puzzle.roomGrid[3].pop(),
  },
  {
    rule: "R-GRID-1",
    name: "size is 6 maar roomGrid is 5×5",
    mutate: (puzzle) => (puzzle.roomGrid = puzzle.roomGrid.slice(0, 5).map((row: string[]) => row.slice(0, 5))),
  },
  {
    rule: "R-GRID-1",
    name: "roomGrid heeft 7 rijen",
    mutate: (puzzle) => puzzle.roomGrid.push([...puzzle.roomGrid[5]]),
  },
  {
    rule: "R-GRID-3",
    name: "een objectcel ligt op [6,0]",
    mutate: (puzzle) => puzzle.objects.push({ type: "cactus", cells: [[6, 0]] }),
    mentions: /\[6,0\]/,
  },
  {
    rule: "R-GRID-3",
    name: "een objectcel ligt op [-1,2]",
    mutate: (puzzle) => puzzle.objects.push({ type: "cactus", cells: [[-1, 2]] }),
    mentions: /\[-1,2\]/,
  },
  {
    rule: "R-GRID-3",
    name: "een object van 2 cellen steekt met [5,6] over de rechterrand",
    mutate: (puzzle) => puzzle.objects.push({ type: "sofa", cells: [[5, 5], [5, 6]] }),
    mentions: /\[5,6\]/,
  },
  {
    rule: "R-ROOM-1",
    name: "een cel in roomGrid verwijst naar een niet-gedeclareerde kamer",
    mutate: (puzzle) => (puzzle.roomGrid[5][5] = "garage"),
    mentions: /\[5,5\].*garage|garage.*\[5,5\]/,
  },
  {
    rule: "R-ROOM-2",
    name: "een kamer bestaat uit twee losse delen",
    mutate: (puzzle) => (puzzle.roomGrid[0][5] = "salon"),
    mentions: /Salon/,
  },
  {
    rule: "R-ROOM-2",
    name: "een kamer hangt alleen diagonaal samen",
    // [4,3] raakt de bar alleen diagonaal, via [3,4].
    mutate: (puzzle) => (puzzle.roomGrid[4][3] = "bar"),
    mentions: /Bar/,
  },
  {
    rule: "R-ROOM-3",
    name: 'twee kamers heten allebei "Bar" (verschillende id)',
    mutate: (puzzle) => (puzzle.rooms[2].name = "Bar"),
    mentions: /Bar/,
  },
  {
    rule: "R-ROOM-4",
    name: "het hele raster is één kamer",
    mutate: (puzzle) => {
      puzzle.rooms = [{ id: "keuken", name: "Keuken" }];
      puzzle.roomGrid = puzzle.roomGrid.map((row: string[]) => row.map(() => "keuken"));
    },
  },
  {
    rule: "R-ROOM-5",
    name: "een vierde gedeclareerde kamer heeft geen cellen",
    mutate: (puzzle) => puzzle.rooms.push({ id: "garage", name: "Garage" }),
    mentions: /Garage/,
  },
  {
    rule: "R-OBJ-0",
    name: "een cel komt voor in twee objecten",
    mutate: (puzzle) => puzzle.objects.push({ type: "rug", cells: [[5, 0]] }),
    mentions: /\[5,0\]/,
  },
  {
    rule: "R-OBJ-3",
    name: "een table van 2 cellen ligt over een kamermuur",
    mutate: (puzzle) => (puzzle.objects[0].cells = [[0, 2], [0, 3]]),
  },
  {
    rule: "R-OBJ-3",
    name: "een object heeft twee cellen die alleen diagonaal grenzen",
    mutate: (puzzle) => (puzzle.objects[0].cells = [[0, 0], [1, 1]]),
  },
  {
    rule: "R-OBJ-3",
    name: "een object heeft twee cellen in één kamer die niet aan elkaar grenzen",
    mutate: (puzzle) => (puzzle.objects[0].cells = [[0, 0], [0, 2]]),
  },
  {
    rule: "R-OBJ-3",
    name: "een object heeft een lege cellenlijst",
    mutate: (puzzle) => (puzzle.objects[0].cells = []),
  },
  {
    rule: "R-OBJ-CAT",
    name: 'een object heeft type "lamp"',
    mutate: (puzzle) => (puzzle.objects[2].type = "lamp"),
    mentions: /lamp/,
  },
  {
    rule: "R-OBJ-CAT",
    name: 'een object heeft type "stoel" (Nederlands, geen identifier)',
    mutate: (puzzle) => (puzzle.objects[1].type = "stoel"),
    mentions: /stoel/,
  },
  {
    rule: "R-PERS-1",
    name: "er zijn 5 personen",
    mutate: (puzzle) => puzzle.persons.pop(),
  },
  {
    rule: "R-PERS-1",
    name: "er zijn 7 personen",
    mutate: (puzzle) => puzzle.persons.push({ name: "Gijs", gender: "m", role: "suspect", clues: [{ type: "C-ALONE" }] }),
  },
  {
    rule: "R-PERS-1",
    name: "er zijn 2 slachtoffers en 4 verdachten",
    // Bas wordt slachtoffer en krijgt de clue die daarbij hoort, zodat alleen R-PERS-1 geschonden is.
    mutate: (puzzle) => Object.assign(puzzle.persons[1], { role: "victim", clues: [{ type: "R-KILL-1" }] }),
  },
  {
    rule: "R-PERS-1",
    name: "er is geen slachtoffer en er zijn 6 verdachten",
    // Anna wordt verdachte en krijgt een clue die daarbij hoort, zodat alleen R-PERS-1 geschonden is.
    mutate: (puzzle) => Object.assign(puzzle.persons[0], { role: "suspect", clues: [{ type: "C-ALONE" }] }),
  },
  {
    rule: "R-PERS-2",
    name: 'twee personen heten allebei "Bas"',
    mutate: (puzzle) => (puzzle.persons[2].name = "Bas"),
    mentions: /Bas/,
  },
  {
    rule: "R-PERS-2",
    name: 'een persoon heeft gender "x"',
    mutate: (puzzle) => (puzzle.persons[3].gender = "x"),
    mentions: /Daan/,
  },
  {
    rule: "R-PERS-2",
    name: 'een verdachte heeft rol "witness"',
    mutate: (puzzle) => (puzzle.persons[3].role = "witness"),
    mentions: /Daan/,
  },
  {
    rule: "R-PERS-2",
    name: 'het slachtoffer heeft rol "witness"',
    mutate: (puzzle) => (puzzle.persons[0].role = "witness"),
    mentions: /Anna/,
  },
];

for (const { rule, name, mutate, mentions } of singleViolations) {
  test(`${rule}: ${name} geeft precies één fout, onder V-STRUCT`, () => {
    const puzzle = validPuzzle();
    mutate(puzzle);
    const errors = validatePuzzle(puzzle);
    assert.deepEqual(ids(errors), [{ rule, requirement: "V-STRUCT" }]);
    assert.match(errors[0]!.message, mentions ?? /\S/);
  });
}

test('R-ROOM-3: kamers "Bar" en "bar" hebben verschillende namen (hoofdlettergevoelig)', () => {
  const puzzle = validPuzzle();
  puzzle.rooms[2].name = "bar";
  assert.deepEqual(validatePuzzle(puzzle), []);
});

test('R-PERS-2: personen "Bas" en "bas" hebben verschillende namen (hoofdlettergevoelig)', () => {
  const puzzle = validPuzzle();
  puzzle.persons[2].name = "bas";
  assert.deepEqual(validatePuzzle(puzzle), []);
});

test("V-STRUCT: de validatie meldt alle fouten, niet alleen de eerste", () => {
  const puzzle = validPuzzle();
  puzzle.difficulty = "easy";
  puzzle.roomGrid[5][5] = "garage";
  puzzle.objects[2].type = "lamp";
  puzzle.objects.push({ type: "rug", cells: [[5, 0]] });
  puzzle.persons.pop();
  puzzle.persons[3].gender = "x";
  assert.deepEqual(ids(validatePuzzle(puzzle)).sort((x, y) => x.rule.localeCompare(y.rule)), [
    { rule: "D-1", requirement: "V-DIFFICULTY" },
    { rule: "R-OBJ-0", requirement: "V-STRUCT" },
    { rule: "R-OBJ-CAT", requirement: "V-STRUCT" },
    { rule: "R-PERS-1", requirement: "V-STRUCT" },
    { rule: "R-PERS-2", requirement: "V-STRUCT" },
    { rule: "R-ROOM-1", requirement: "V-STRUCT" },
  ]);
});

test("V-STRUCT: elke schendende kamer, elk object en elke persoon krijgt een eigen fout", () => {
  const puzzle = validPuzzle();
  puzzle.rooms.push({ id: "garage", name: "Garage" }, { id: "zolder", name: "Zolder" });
  puzzle.objects[2].type = "lamp";
  puzzle.objects[3].type = "stoel";
  puzzle.persons[1].gender = "x";
  puzzle.persons[2].role = "witness";
  assert.deepEqual(
    validatePuzzle(puzzle).map((error) => error.rule).sort(),
    ["R-OBJ-CAT", "R-OBJ-CAT", "R-PERS-2", "R-PERS-2", "R-ROOM-5", "R-ROOM-5"],
  );
});

test("G-4: een puzzel met de verkeerde vorm geeft bij valideren een formaatfout in plaats van een crash", () => {
  const puzzle = validPuzzle();
  puzzle.roomGrid = "keuken";
  const errors = validatePuzzle(puzzle);
  assert.deepEqual(ids(errors), [{ rule: "G-4", requirement: undefined }]);
  assert.match(errors[0]!.message, /roomGrid/);
  assert.deepEqual(ids(validatePuzzle(null as any)), [{ rule: "G-4", requirement: undefined }]);
});

// ---------------------------------------------------------------------------
// R-NAME-1 (spec §2.5, besluiten V28 en V32)
// ---------------------------------------------------------------------------

/**
 * De 25 witruimtetekens uit R-NAME-1, uitgeschreven uit de spec: U+0009 t/m U+000D, U+0020,
 * U+00A0, U+1680, U+2000 t/m U+200A, U+2028, U+2029, U+202F, U+205F, U+3000 en U+FEFF.
 * Bewust niet afgeleid met `trim` en niet geïmporteerd uit de code: een test met `trim`
 * als orakel bewijst niets tegen een implementatie die ook `trim` gebruikt.
 */
const WHITESPACE_CODE_POINTS = [
  0x0009, 0x000a, 0x000b, 0x000c, 0x000d, 0x0020, 0x00a0, 0x1680, 0x2000, 0x2001, 0x2002, 0x2003, 0x2004,
  0x2005, 0x2006, 0x2007, 0x2008, 0x2009, 0x200a, 0x2028, 0x2029, 0x202f, 0x205f, 0x3000, 0xfeff,
];

/** `U+00A0` voor codepunt 0xA0. */
function codePointLabel(codePoint: number): string {
  return `U+${codePoint.toString(16).toUpperCase().padStart(4, "0")}`;
}

/** Een naam voor in een testnaam: met JSON-quotes en elk teken buiten zichtbaar ASCII als `\uXXXX`. */
function visible(name: string): string {
  return JSON.stringify(name).replace(
    /[^\x20-\x7e]/g,
    (char) => `\\u${char.charCodeAt(0).toString(16).padStart(4, "0")}`,
  );
}

/**
 * Waar een naam in de geldige fixture kan staan. Geen clue in die fixture verwijst naar een
 * persoon, en clues verwijzen naar een kamer met het id, niet met de naam.
 */
const nameTargets = {
  "een kamer": { path: "rooms[1]", rename: (puzzle: any, name: string) => (puzzle.rooms[1].name = name) },
  "een verdachte": { path: "persons[1]", rename: (puzzle: any, name: string) => (puzzle.persons[1].name = name) },
  "het slachtoffer": { path: "persons[0]", rename: (puzzle: any, name: string) => (puzzle.persons[0].name = name) },
};
type NameTarget = keyof typeof nameTargets;

/** De fouten van de geldige fixture waarin `who` de naam `name` heeft. */
function errorsWithName(who: NameTarget, name: string): ValidationError[] {
  const puzzle = validPuzzle();
  nameTargets[who].rename(puzzle, name);
  return validatePuzzle(puzzle);
}

/** Precies één fout R-NAME-1 onder V-STRUCT, die de plek en de naam met JSON-quotes noemt. */
function assertOneNameError(errors: ValidationError[], path: string, name: string): void {
  assert.deepEqual(ids(errors), [{ rule: "R-NAME-1", requirement: "V-STRUCT" }]);
  const message = errors[0]!.message;
  assert.ok(message.includes(path), `de melding noemt ${path}: ${message}`);
  assert.ok(message.includes(JSON.stringify(name)), `de melding noemt de naam met JSON-quotes: ${message}`);
}

test("R-NAME-1: de lijst witruimtetekens in deze test telt 25 verschillende tekens", () => {
  assert.equal(new Set(WHITESPACE_CODE_POINTS).size, 25);
});

const invalidNames: Array<{ who: NameTarget; name: string }> = [
  { who: "een kamer", name: "" },
  { who: "een kamer", name: "Bar " },
  { who: "een kamer", name: " Bar" },
  { who: "een kamer", name: "\tKeuken" },
  { who: "een kamer", name: "Hal\r\n" },
  { who: "een verdachte", name: "" },
  { who: "een verdachte", name: "   " },
  { who: "een verdachte", name: "Bas\n" },
  { who: "het slachtoffer", name: "Anna " },
  { who: "een verdachte", name: "\u00a0Bas" },
  { who: "een kamer", name: "Keuken\ufeff" },
  { who: "een verdachte", name: "Bas\u3000" },
];

for (const { who, name } of invalidNames) {
  test(`R-NAME-1: ${who} met de naam ${visible(name)} geeft precies één fout, onder V-STRUCT`, () => {
    assertOneNameError(errorsWithName(who, name), nameTargets[who].path, name);
  });
}

// Geldig: witruimte midden in een naam, één teken, tekens buiten ASCII, en onzichtbare tekens
// die niet bij de 25 horen: zero-width space (U+200B) en NEL (U+0085).
const validNames = ["Zoë de Jong", "Anna  Maria", "B", "Café ☕", "\u200bBas", "Ben\u0085", "\u200b"];

for (const name of validNames) {
  test(`R-NAME-1: de naam ${visible(name)} is geldig voor een persoon en voor een kamer`, () => {
    assert.deepEqual(errorsWithName("een verdachte", name), []);
    assert.deepEqual(errorsWithName("het slachtoffer", name), []);
    assert.deepEqual(errorsWithName("een kamer", name), []);
  });
}

for (const codePoint of WHITESPACE_CODE_POINTS) {
  const label = codePointLabel(codePoint);
  const whitespace = String.fromCodePoint(codePoint);
  test(`R-NAME-1: ${label} aan het begin of aan het eind van een naam geeft precies één fout`, () => {
    for (const who of ["een kamer", "een verdachte"] as const) {
      for (const name of [`${whitespace}Hal`, `Hal${whitespace}`]) {
        assertOneNameError(errorsWithName(who, name), nameTargets[who].path, name);
      }
    }
  });
  test(`R-NAME-1: ${label} midden in een naam is geldig`, () => {
    assert.deepEqual(errorsWithName("een kamer", `Grote${whitespace}Hal`), []);
    assert.deepEqual(errorsWithName("een verdachte", `Jan${whitespace}Willem`), []);
  });
}

test("R-NAME-1: de melding noemt het witruimteteken als codepunt, ook als het onzichtbaar is", () => {
  assert.match(errorsWithName("een kamer", "Keuken\ufeff")[0]!.message, /eindigt met witruimte \(U\+FEFF\)/);
  assert.match(errorsWithName("een verdachte", "\u00a0Bas")[0]!.message, /begint met witruimte \(U\+00A0\)/);
  const both = errorsWithName("een kamer", "\tHal ")[0]!.message;
  assert.match(both, /begint met witruimte \(U\+0009\)/);
  assert.match(both, /eindigt met witruimte \(U\+0020\)/);
  assert.match(errorsWithName("een kamer", "")[0]!.message, /leeg/);
});

test("R-NAME-1: twee verdachten met een lege naam geven twee fouten R-NAME-1 en één fout R-PERS-2", () => {
  const puzzle = validPuzzle();
  puzzle.persons[1].name = "";
  puzzle.persons[2].name = "";
  assert.deepEqual(ids(validatePuzzle(puzzle)).sort((x, y) => x.rule.localeCompare(y.rule)), [
    { rule: "R-NAME-1", requirement: "V-STRUCT" },
    { rule: "R-NAME-1", requirement: "V-STRUCT" },
    { rule: "R-PERS-2", requirement: "V-STRUCT" },
  ]);
});

test("R-NAME-1: twee kamers en drie personen met een ongeldige naam krijgen elk een eigen fout", () => {
  const puzzle = validPuzzle();
  puzzle.rooms[0].name = " Keuken";
  puzzle.rooms[2].name = "";
  puzzle.persons[0].name = "Anna ";
  puzzle.persons[3].name = "\tDaan";
  puzzle.persons[5].name = "Finn\n";
  const errors = validatePuzzle(puzzle);
  assert.deepEqual(ids(errors), Array(5).fill({ rule: "R-NAME-1", requirement: "V-STRUCT" }));
  for (const path of ["rooms[0]", "rooms[2]", "persons[0]", "persons[3]", "persons[5]"]) {
    assert.equal(errors.filter((error) => error.message.includes(path)).length, 1, `precies één fout noemt ${path}`);
  }
});

test("R-NAME-1: namen buiten de namen- en kamerlijst zijn structureel geldig (R-NAME-2 is een publicatiepoort)", () => {
  const puzzle = squarePuzzle(6);
  assert.deepEqual(
    puzzle.persons.map((person) => person.name),
    ["Persoon 1", "Persoon 2", "Persoon 3", "Persoon 4", "Persoon 5", "Persoon 6"],
  );
  puzzle.rooms[0]!.name = "keuken";
  puzzle.rooms[1]!.name = "Kamer b";
  assert.deepEqual(validatePuzzle(puzzle), []);
});
