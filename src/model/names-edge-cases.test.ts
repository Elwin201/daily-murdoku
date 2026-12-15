import { test } from "node:test";
import assert from "node:assert/strict";
import { readFixture } from "./fixture-loader.js";
import type { ValidationError } from "./format.js";
import { PERSON_NAMES, ROOM_NAMES } from "./names.js";
import { parsePuzzle, serializePuzzle, type Puzzle } from "./puzzle.js";
import { validatePuzzle } from "./validate-puzzle.js";

/*
 * Aanvullende randgevallen voor R-NAME-1 en R-NAME-3 (story 1d), naast validate-puzzle.test.ts
 * en names.test.ts: het slachtoffer bij alle 25 tekens, namen die uit één witruimteteken
 * bestaan, tekens vlak naast de grenzen, een sweep over alle tekens van het BMP,
 * combinaties met R-ROOM-3 en R-PERS-2, persoon tegenover kamer, en inlezen zonder trim.
 *
 * Alle verwachte waarden zijn uitgeschreven uit de spec, niet afgeleid met `trim`.
 *
 * De geldige fixture (valid-6x6.puzzle.json) heeft kamers rooms[0..2] = Keuken, Bar, Salon en
 * persons[0..5] = Anna (slachtoffer), Bas, Carla, Daan, Eva, Finn. Geen clue in die fixture
 * verwijst naar een persoon, en clues verwijzen naar een kamer met het id, niet met de naam.
 */

/**
 * De 25 witruimtetekens uit R-NAME-1: U+0009 t/m U+000D, U+0020, U+00A0, U+1680,
 * U+2000 t/m U+200A, U+2028, U+2029, U+202F, U+205F, U+3000 en U+FEFF.
 */
const WHITESPACE = [
  0x0009, 0x000a, 0x000b, 0x000c, 0x000d, 0x0020, 0x00a0, 0x1680, 0x2000, 0x2001, 0x2002, 0x2003, 0x2004,
  0x2005, 0x2006, 0x2007, 0x2008, 0x2009, 0x200a, 0x2028, 0x2029, 0x202f, 0x205f, 0x3000, 0xfeff,
];

/**
 * Tekens vlak naast de grenzen van de bereiken hierboven, plus de twee uitzonderingen uit de
 * spec (NEL U+0085 en zero-width space U+200B) en enkele andere onzichtbare tekens. Geen enkel
 * hiervan is witruimte in de zin van R-NAME-1.
 */
const NOT_WHITESPACE = [
  0x0000, 0x0008, 0x000e, 0x001f, 0x0021, 0x0085, 0x009f, 0x00a1, 0x00ad, 0x167f, 0x1681, 0x180e, 0x1fff,
  0x200b, 0x200c, 0x200d, 0x200e, 0x2027, 0x202a, 0x202e, 0x2030, 0x205e, 0x2060, 0x2800, 0x2fff, 0x3001,
  0x3164, 0xfefe, 0xff00, 0xfffe, 0x1f600,
];

function label(codePoint: number): string {
  return `U+${codePoint.toString(16).toUpperCase().padStart(4, "0")}`;
}

function char(codePoint: number): string {
  return String.fromCodePoint(codePoint);
}

/** De naam als JSON-tekst met `\uXXXX` voor alles buiten zichtbaar ASCII, voor in testnamen. */
function visible(name: string): string {
  return JSON.stringify(name).replace(
    /[^\x20-\x7e]/g,
    (c) => `\\u${c.charCodeAt(0).toString(16).padStart(4, "0")}`,
  );
}

/** Een verse kopie van de geldige fixture; `any`, zodat tests er ongeldige waarden in kunnen zetten. */
function validPuzzle(): any {
  const result = parsePuzzle(readFixture("valid-6x6.puzzle.json"));
  assert.ok(result.ok);
  return result.value;
}

function rulesOf(errors: ValidationError[]): string[] {
  return errors.map((error) => error.rule).sort();
}

/** Precies één fout, R-NAME-1 onder V-STRUCT, die `path` en de naam met JSON-quotes noemt. */
function assertOneNameError(errors: ValidationError[], path: string, name: string): void {
  assert.deepEqual(
    errors.map(({ rule, requirement }) => ({ rule, requirement })),
    [{ rule: "R-NAME-1", requirement: "V-STRUCT" }],
    `fouten bij ${visible(name)} in ${path}: ${errors.map((e) => e.message).join(" | ")}`,
  );
  assert.ok(errors[0]!.message.includes(path), `de melding noemt ${path}: ${errors[0]!.message}`);
  assert.ok(
    errors[0]!.message.includes(JSON.stringify(name)),
    `de melding noemt de naam met JSON-quotes: ${errors[0]!.message}`,
  );
}

/** Waar een naam in de geldige fixture kan staan. */
const targets = {
  kamer: { path: "rooms[1]", rename: (p: any, name: string) => (p.rooms[1].name = name) },
  verdachte: { path: "persons[2]", rename: (p: any, name: string) => (p.persons[2].name = name) },
  slachtoffer: { path: "persons[0]", rename: (p: any, name: string) => (p.persons[0].name = name) },
} as const;
type Target = keyof typeof targets;
const TARGETS = Object.keys(targets) as Target[];

function errorsWith(who: Target, name: string): ValidationError[] {
  const puzzle = validPuzzle();
  targets[who].rename(puzzle, name);
  return validatePuzzle(puzzle);
}

// ---------------------------------------------------------------------------
// De testconstanten zelf
// ---------------------------------------------------------------------------

test("R-NAME-1: `trim` haalt precies de 25 genoemde tekens van het BMP weg, en de constanten van deze tests zijn die 25", () => {
  // Dit bewaakt de constante van de test tegen de Node-versie, niet de implementatie.
  assert.equal(new Set(WHITESPACE).size, 25);
  const trimmed: number[] = [];
  for (let c = 0; c <= 0xffff; c++) {
    if (String.fromCharCode(c).trim() === "") {
      trimmed.push(c);
    }
  }
  assert.deepEqual(trimmed, [...WHITESPACE].sort((a, b) => a - b));
  for (const c of NOT_WHITESPACE.filter((c) => c <= 0xffff)) {
    assert.equal(String.fromCharCode(c).trim() === "", false, `${label(c)} is geen witruimte`);
  }
});

// ---------------------------------------------------------------------------
// R-NAME-1: elk van de 25 tekens, voor kamer, verdachte en slachtoffer
// ---------------------------------------------------------------------------

for (const codePoint of WHITESPACE) {
  test(`R-NAME-1: ${label(codePoint)} aan begin of eind van een naam geeft precies één fout, ook bij het slachtoffer`, () => {
    for (const who of TARGETS) {
      for (const name of [`${char(codePoint)}Hal`, `Hal${char(codePoint)}`]) {
        assertOneNameError(errorsWith(who, name), targets[who].path, name);
      }
    }
  });

  test(`R-NAME-1: een naam van alleen ${label(codePoint)} geeft precies één fout (niet twee, niet nul)`, () => {
    for (const who of TARGETS) {
      for (const name of [char(codePoint), char(codePoint).repeat(3)]) {
        assertOneNameError(errorsWith(who, name), targets[who].path, name);
      }
    }
  });
}

test("R-NAME-1: witruimte aan beide kanten, of meerdere tekens, geeft één fout per naam en niet per kant of teken", () => {
  const names = [" Bar ", "\t \u00a0Bar\u3000\n", "\ufeffBar\u2029", "\u2003\u2003", "\u1680 Bar \u202f"];
  for (const who of TARGETS) {
    for (const name of names) {
      assertOneNameError(errorsWith(who, name), targets[who].path, name);
    }
  }
});

test("R-NAME-1: een lege naam geeft precies één fout, voor kamer, verdachte en slachtoffer", () => {
  for (const who of TARGETS) {
    assertOneNameError(errorsWith(who, ""), targets[who].path, "");
  }
});

// ---------------------------------------------------------------------------
// R-NAME-1: tekens die niet tellen
// ---------------------------------------------------------------------------

for (const codePoint of NOT_WHITESPACE) {
  test(`R-NAME-1: ${label(codePoint)} aan begin of eind van een naam is geen witruimte en dus geldig`, () => {
    for (const who of TARGETS) {
      for (const name of [`${char(codePoint)}Hal`, `Hal${char(codePoint)}`, `${char(codePoint)}Hal${char(codePoint)}`]) {
        assert.deepEqual(errorsWith(who, name), [], `${visible(name)} in ${targets[who].path}`);
      }
    }
  });
}

test("R-NAME-1: een naam van alleen onzichtbare tekens die geen witruimte zijn is structureel geldig", () => {
  for (const name of ["\u200b", "\u0085", "\u200b\u200b", "\u2060\u180e", "\u0085\u200b\u200d"]) {
    for (const who of TARGETS) {
      assert.deepEqual(errorsWith(who, name), [], `${visible(name)} in ${targets[who].path}`);
    }
  }
});

test("R-NAME-1: witruimte tussen andere tekens of tussen onzichtbare tekens die geen witruimte zijn is geldig", () => {
  for (const name of ["x \u00a0 x", "x\u3000x", "x\u200bx", "\u200b x \u200b", "\u0085 \u0085"]) {
    for (const who of TARGETS) {
      assert.deepEqual(errorsWith(who, name), [], `${visible(name)} in ${targets[who].path}`);
    }
  }
});

// ---------------------------------------------------------------------------
// R-NAME-1: sweep over elk teken van het BMP
// ---------------------------------------------------------------------------

test("R-NAME-1: sweep over U+0000 t/m U+FFFF: precies de 25 tekens uit de spec zijn witruimte, aan begin en aan eind", () => {
  // De kleinste puzzel (2×2, R-GRID-2, elke rij een kamer) houdt elke validatie goedkoop. Een
  // aanroep valideert twee kamer- en twee persoonsnamen tegelijk, alle vier met hetzelfde teken;
  // elke fout noemt zijn plek, zodat per teken zichtbaar blijft welke naam faalt.
  const puzzle = {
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
      { name: "Persoon 1", gender: "v", role: "victim", clues: [{ type: "R-KILL-1" }] },
      { name: "Persoon 2", gender: "m", role: "suspect", clues: [{ type: "C-ALONE" }] },
    ],
    globalClues: [],
  } as Puzzle;
  assert.deepEqual(validatePuzzle(puzzle), []);

  // Een aanroep valideert vier namen (twee kamers, slachtoffer en verdachte), elk op één positie.
  // Vier plekken x twee posities x 65536 tekens = 524288 naamcontroles, dus minstens 131072
  // aanroepen. Per teken zijn er daarom twee aanroepen: in de eerste staat het teken aan het begin
  // van kamer 0 en het slachtoffer en aan het eind van kamer 1 en de verdachte, in de tweede is dat
  // omgedraaid. Zo komt elk teken op elke plek op beide posities langs. Elke plek heeft een eigen
  // letter als vulling, zodat de namen binnen de kamers en binnen de personen uniek blijven (R-ROOM-3, R-PERS-2).
  const isWhitespace = new Set(WHITESPACE);
  const fill = ["r", "s", "v", "w"] as const;
  const mismatches: string[] = [];
  let invalid = 0;
  for (let code = 0; code <= 0xffff; code++) {
    const ch = String.fromCharCode(code);
    for (const atStart of [[true, false, true, false], [false, true, false, true]]) {
      const names = fill.map((f, i) => (atStart[i]! ? `${ch}${f}` : `${f}${ch}`));
      puzzle.rooms[0]!.name = names[0]!;
      puzzle.rooms[1]!.name = names[1]!;
      puzzle.persons[0]!.name = names[2]!;
      puzzle.persons[1]!.name = names[3]!;
      const errors = validatePuzzle(puzzle);
      invalid += errors.length;
      if (errors.length === 0 && !isWhitespace.has(code)) {
        continue;
      }
      const expected = isWhitespace.has(code)
        ? ["rooms[0]", "rooms[1]", "persons[0]", "persons[1]"].map((path) => `${path} R-NAME-1 V-STRUCT`)
        : [];
      const actual = errors.map((e) => `${e.message.split(":")[0]} ${e.rule} ${e.requirement}`);
      if (actual.sort().join("|") !== expected.sort().join("|")) {
        mismatches.push(`U+${code.toString(16).toUpperCase().padStart(4, "0")} ${visible(names.join(","))}: verwacht [${expected}], gevonden [${actual}]`);
      }
    }
  }
  assert.deepEqual(mismatches, []);
  assert.equal(invalid, 25 * 2 * 4);
});

// ---------------------------------------------------------------------------
// R-NAME-1: melding
// ---------------------------------------------------------------------------

test("R-NAME-1: de melding toont besturingstekens als JSON-escape, zodat ze zichtbaar zijn", () => {
  assert.ok(errorsWith("kamer", "\tKeuken")[0]!.message.includes('"\\tKeuken"'));
  assert.ok(errorsWith("kamer", "Hal\r\n")[0]!.message.includes('"Hal\\r\\n"'));
  assert.ok(errorsWith("verdachte", "Bas\n")[0]!.message.includes('"Bas\\n"'));
  assert.ok(errorsWith("kamer", "Bar ")[0]!.message.includes('"Bar "'));
  assert.ok(errorsWith("slachtoffer", "")[0]!.message.includes('""'));
});

// ---------------------------------------------------------------------------
// R-NAME-1: plek en collectie
// ---------------------------------------------------------------------------

test("R-NAME-1: een ongeldige kamernaam noemt alleen een kamer, een ongeldige persoonsnaam alleen een persoon", () => {
  for (const [who, own, other] of [
    ["kamer", "rooms[1]", "persons["],
    ["verdachte", "persons[2]", "rooms["],
    ["slachtoffer", "persons[0]", "rooms["],
  ] as const) {
    const errors = errorsWith(who, " x");
    assert.equal(errors.length, 1);
    assert.ok(errors[0]!.message.includes(own), errors[0]!.message);
    assert.equal(errors[0]!.message.includes(other), false, errors[0]!.message);
  }
});

test("R-NAME-1: een kamer en een persoon tegelijk ongeldig geven twee fouten, elk met de eigen plek", () => {
  const puzzle = validPuzzle();
  puzzle.rooms[1].name = "Bar ";
  puzzle.persons[3].name = "Bas ";
  const errors = validatePuzzle(puzzle);
  assert.deepEqual(rulesOf(errors), ["R-NAME-1", "R-NAME-1"]);
  const room = errors.filter((e) => e.message.includes("rooms[1]"));
  const person = errors.filter((e) => e.message.includes("persons[3]"));
  assert.equal(room.length, 1);
  assert.equal(person.length, 1);
  assert.ok(room[0]!.message.includes('"Bar "'));
  assert.ok(person[0]!.message.includes('"Bas "'));
});

test("R-NAME-1: een ongeldige naam op elke plek (eerste, middelste, laatste kamer en persoon) noemt de juiste index", () => {
  for (let i = 0; i < 3; i++) {
    const puzzle = validPuzzle();
    puzzle.rooms[i].name = `${puzzle.rooms[i].name} `;
    const errors = validatePuzzle(puzzle);
    assert.equal(errors.length, 1, `kamer ${i}`);
    assert.equal(errors[0]!.rule, "R-NAME-1");
    assert.ok(errors[0]!.message.includes(`rooms[${i}]`), errors[0]!.message);
  }
  for (let i = 0; i < 6; i++) {
    const puzzle = validPuzzle();
    puzzle.persons[i].name = ` ${puzzle.persons[i].name}`;
    const errors = validatePuzzle(puzzle);
    assert.equal(errors.length, 1, `persoon ${i}`);
    assert.equal(errors[0]!.rule, "R-NAME-1");
    assert.ok(errors[0]!.message.includes(`persons[${i}]`), errors[0]!.message);
  }
});

test("R-NAME-1: alle kamers en alle personen ongeldig geeft negen fouten, elk met een eigen plek", () => {
  const puzzle = validPuzzle();
  puzzle.rooms.forEach((room: any, i: number) => {
    room.name = `${i}\t`;
  });
  puzzle.persons.forEach((person: any, i: number) => {
    person.name = ` ${i}`;
  });
  const errors = validatePuzzle(puzzle);
  assert.deepEqual(rulesOf(errors), Array(9).fill("R-NAME-1"));
  for (const path of ["rooms[0]", "rooms[1]", "rooms[2]", ...[0, 1, 2, 3, 4, 5].map((i) => `persons[${i}]`)]) {
    assert.equal(errors.filter((e) => e.message.includes(path)).length, 1, path);
  }
});

// ---------------------------------------------------------------------------
// R-NAME-1 geldt altijd, ook naast andere fouten
// ---------------------------------------------------------------------------

test("R-NAME-1: een ongeldige naam wordt ook gemeld naast een andere structurele fout (R-GRID-1)", () => {
  const puzzle = validPuzzle();
  puzzle.roomGrid[0].pop();
  puzzle.rooms[1].name = "Bar ";
  assert.deepEqual(rulesOf(validatePuzzle(puzzle)), ["R-GRID-1", "R-NAME-1"]);
});

test("R-NAME-1: een ongeldige naam wordt ook gemeld naast R-PERS-1 (een persoon te weinig)", () => {
  const puzzle = validPuzzle();
  puzzle.persons.pop();
  puzzle.persons[1].name = "Bas ";
  assert.deepEqual(rulesOf(validatePuzzle(puzzle)), ["R-NAME-1", "R-PERS-1"]);
});

test("R-NAME-1: een ongeldige naam wordt ook gemeld naast R-ROOM-3 en R-PERS-2 bij andere namen", () => {
  const puzzle = validPuzzle();
  puzzle.rooms[2].name = "Keuken";
  puzzle.persons[2].name = "Bas";
  puzzle.persons[4].name = "Finn\u00a0";
  assert.deepEqual(rulesOf(validatePuzzle(puzzle)), ["R-NAME-1", "R-PERS-2", "R-ROOM-3"]);
});

test("R-NAME-1: ook in een klein 2×2-raster (R-GRID-2) geeft een ongeldige naam precies één fout", () => {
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
      { name: "Persoon 1", gender: "v", role: "victim", clues: [{ type: "R-KILL-1" }] },
      { name: "Persoon 2", gender: "m", role: "suspect", clues: [{ type: "C-ALONE" }] },
    ],
    globalClues: [],
  } as Puzzle;
  assert.deepEqual(validatePuzzle(puzzle), []);
  puzzle.rooms[0]!.name = "Atelier ";
  assertOneNameError(validatePuzzle(puzzle), "rooms[0]", "Atelier ");
  puzzle.rooms[0]!.name = "Atelier";
  puzzle.persons[1]!.name = "\u00a0Persoon 2";
  assertOneNameError(validatePuzzle(puzzle), "persons[1]", "\u00a0Persoon 2");
});

test("R-NAME-1: een persoon met een ongeldige naam waar een clue naar verwijst (met dezelfde naam) geeft alleen R-NAME-1", () => {
  const result = parsePuzzle(readFixture("all-clue-types-6x6.puzzle.json"));
  assert.ok(result.ok);
  const puzzle: any = result.value;
  assert.deepEqual(validatePuzzle(puzzle), []);
  // "Daan" wordt "Daan " in de personenlijst en in elke clue die naar hem verwijst.
  const daan = puzzle.persons.find((p: any) => p.name === "Daan");
  daan.name = "Daan ";
  let references = 0;
  for (const person of puzzle.persons) {
    for (const clue of person.clues) {
      if (clue.person === "Daan") {
        clue.person = "Daan ";
        references++;
      }
    }
  }
  assert.ok(references >= 3, "de fixture heeft meerdere clues die naar Daan verwijzen");
  const errors = validatePuzzle(puzzle);
  assertOneNameError(errors, "persons[3]", "Daan ");
});

// ---------------------------------------------------------------------------
// R-NAME-1 samen met R-ROOM-3 en R-PERS-2: uniek is exact, niet na trim
// ---------------------------------------------------------------------------

test("R-ROOM-3: kamers 'Bar', 'BAR' en 'bar' zijn verschillende namen en geldig", () => {
  const puzzle = validPuzzle();
  puzzle.rooms[0].name = "BAR";
  puzzle.rooms[2].name = "bar";
  assert.deepEqual(validatePuzzle(puzzle), []);
});

test("R-NAME-1: kamers 'Bar' en 'Bar ' zijn verschillende namen: alleen R-NAME-1, geen R-ROOM-3", () => {
  const puzzle = validPuzzle();
  puzzle.rooms[0].name = "Bar ";
  assertOneNameError(validatePuzzle(puzzle), "rooms[0]", "Bar ");
});

test("R-NAME-1: personen 'Bas' en 'Bas ' zijn verschillende namen: alleen R-NAME-1, geen R-PERS-2", () => {
  const puzzle = validPuzzle();
  puzzle.persons[2].name = "Bas ";
  assertOneNameError(validatePuzzle(puzzle), "persons[2]", "Bas ");
});

test("R-PERS-2: personen 'Bas' en 'BAS' zijn verschillende namen en geldig", () => {
  const puzzle = validPuzzle();
  puzzle.persons[2].name = "BAS";
  assert.deepEqual(validatePuzzle(puzzle), []);
});

test("R-NAME-1: personen 'Bas' en '\\u200BBas' zijn verschillend en beide structureel geldig", () => {
  const puzzle = validPuzzle();
  puzzle.persons[2].name = "\u200bBas";
  assert.deepEqual(validatePuzzle(puzzle), []);
});

test("R-NAME-1: kamers '\\t' en ' ' zijn allebei ongeldig en verschillend: twee fouten R-NAME-1, geen R-ROOM-3", () => {
  const puzzle = validPuzzle();
  puzzle.rooms[0].name = "\t";
  puzzle.rooms[1].name = " ";
  assert.deepEqual(rulesOf(validatePuzzle(puzzle)), ["R-NAME-1", "R-NAME-1"]);
});

test("R-NAME-1: twee kamers met een lege naam geven twee fouten R-NAME-1 en één fout R-ROOM-3, allemaal onder V-STRUCT", () => {
  const puzzle = validPuzzle();
  puzzle.rooms[0].name = "";
  puzzle.rooms[2].name = "";
  const errors = validatePuzzle(puzzle);
  assert.deepEqual(rulesOf(errors), ["R-NAME-1", "R-NAME-1", "R-ROOM-3"]);
  assert.ok(errors.every((e) => e.requirement === "V-STRUCT"));
});

test("R-NAME-1: twee kamers met dezelfde naam 'Bar ' geven twee fouten R-NAME-1 en één fout R-ROOM-3", () => {
  const puzzle = validPuzzle();
  puzzle.rooms[0].name = "Bar ";
  puzzle.rooms[1].name = "Bar ";
  assert.deepEqual(rulesOf(validatePuzzle(puzzle)), ["R-NAME-1", "R-NAME-1", "R-ROOM-3"]);
});

test("R-NAME-1: twee personen met dezelfde naam 'Bas ' geven twee fouten R-NAME-1 en één fout R-PERS-2", () => {
  const puzzle = validPuzzle();
  puzzle.persons[1].name = "Bas ";
  puzzle.persons[2].name = "Bas ";
  assert.deepEqual(rulesOf(validatePuzzle(puzzle)), ["R-NAME-1", "R-NAME-1", "R-PERS-2"]);
});

test("R-NAME-1: een kamer en een persoon met dezelfde ongeldige naam geven twee fouten R-NAME-1 en geen uniciteitsfout", () => {
  const puzzle = validPuzzle();
  puzzle.rooms[1].name = "Bar ";
  puzzle.persons[1].name = "Bar ";
  const errors = validatePuzzle(puzzle);
  assert.deepEqual(rulesOf(errors), ["R-NAME-1", "R-NAME-1"]);
  assert.equal(errors.filter((e) => e.message.includes("rooms[1]")).length, 1);
  assert.equal(errors.filter((e) => e.message.includes("persons[1]")).length, 1);
});

test("R-NAME-1: een kamer en een persoon met dezelfde geldige naam geven geen fouten", () => {
  const puzzle = validPuzzle();
  puzzle.persons[1].name = "Bar";
  assert.equal(puzzle.rooms[1].name, "Bar");
  assert.deepEqual(validatePuzzle(puzzle), []);
});

// ---------------------------------------------------------------------------
// R-NAME-1: R-NAME-2 is geen structurele eis
// ---------------------------------------------------------------------------

test("R-NAME-1: namen uit de lijsten op de verkeerde plek of met het verkeerde geslacht zijn structureel geldig", () => {
  const puzzle = validPuzzle();
  puzzle.persons[0].name = "Ben"; // lijst: m, hier v
  puzzle.persons[1].name = "keuken"; // kleine letter, kamernaam
  puzzle.persons[2].name = "Washok"; // kamernaam als persoon
  puzzle.rooms[0].name = "Anna"; // persoonsnaam als kamer
  puzzle.rooms[2].name = "kamer b";
  assert.deepEqual(validatePuzzle(puzzle), []);
});

// ---------------------------------------------------------------------------
// R-NAME-1: het inlezen trimt niets
// ---------------------------------------------------------------------------

/** De fixture-tekst waarin een kamer- en een persoonsnaam zijn vervangen, met `\uXXXX`-escapes in de JSON. */
function fixtureTextWithNames(roomName: string, personName: string): string {
  const text = readFixture("valid-6x6.puzzle.json");
  assert.ok(text.includes('"name": "Bar"') && text.includes('"name": "Bas"'));
  return text.replace('"name": "Bar"', `"name": "${roomName}"`).replace('"name": "Bas"', `"name": "${personName}"`);
}

const unicodeEscape = (codePoint: number) => `\\u${codePoint.toString(16).padStart(4, "0")}`;

test("R-NAME-1: inlezen houdt namen met witruimte bytegelijk intact; de validatie meldt ze daarna", () => {
  for (const codePoint of WHITESPACE) {
    const c = char(codePoint);
    const result = parsePuzzle(fixtureTextWithNames(`Bar${unicodeEscape(codePoint)}`, `${unicodeEscape(codePoint)}Bas`));
    assert.ok(result.ok, label(codePoint));
    assert.equal(result.value.rooms[1]!.name, `Bar${c}`, label(codePoint));
    assert.equal(result.value.persons[1]!.name, `${c}Bas`, label(codePoint));
    const errors = validatePuzzle(result.value);
    assert.deepEqual(rulesOf(errors), ["R-NAME-1", "R-NAME-1"], label(codePoint));
  }
});

test("R-NAME-1: inlezen houdt een lege naam leeg en laat tekens die geen witruimte zijn ongemoeid", () => {
  const empty = parsePuzzle(fixtureTextWithNames("", "Bas"));
  assert.ok(empty.ok);
  assert.equal(empty.value.rooms[1]!.name, "");
  assert.deepEqual(rulesOf(validatePuzzle(empty.value)), ["R-NAME-1"]);

  const kept = parsePuzzle(fixtureTextWithNames("\\u200bBar\\u0085", "\\u0085Bas\\u200b"));
  assert.ok(kept.ok);
  assert.equal(kept.value.rooms[1]!.name, "\u200bBar\u0085");
  assert.equal(kept.value.persons[1]!.name, "\u0085Bas\u200b");
  assert.deepEqual(validatePuzzle(kept.value), []);
});

test("R-NAME-1: serialiseren en weer inlezen laat namen met en zonder witruimte ongewijzigd", () => {
  const puzzle = validPuzzle();
  puzzle.rooms[1].name = "Bar\u00a0";
  puzzle.persons[1].name = "\ufeffBas";
  puzzle.persons[2].name = "\u200bCarla\u0085";
  const result = parsePuzzle(serializePuzzle(puzzle));
  assert.ok(result.ok);
  assert.equal(result.value.rooms[1]!.name, "Bar\u00a0");
  assert.equal(result.value.persons[1]!.name, "\ufeffBas");
  assert.equal(result.value.persons[2]!.name, "\u200bCarla\u0085");
});

// ---------------------------------------------------------------------------
// R-NAME-3 samen met R-NAME-1: de lijsten in een puzzel
// ---------------------------------------------------------------------------

/** De geldige fixture waarin alle andere namen neutraal zijn en de naam onder test vrij staat. */
function puzzleWithRoomName(name: string): any {
  const puzzle = validPuzzle();
  puzzle.rooms[0].name = "Kamer a";
  puzzle.rooms[1].name = name;
  puzzle.rooms[2].name = "Kamer c";
  return puzzle;
}

function puzzleWithPersonName(name: string): any {
  const puzzle = validPuzzle();
  puzzle.persons.forEach((person: any, i: number) => {
    person.name = `Persoon ${i + 1}`;
  });
  puzzle.persons[2].name = name;
  return puzzle;
}

test("R-NAME-3: elke naam uit de namenlijst is als persoonsnaam in een puzzel geldig", () => {
  assert.equal(PERSON_NAMES.length, 40);
  for (const { name } of PERSON_NAMES) {
    assert.deepEqual(validatePuzzle(puzzleWithPersonName(name)), [], name);
  }
});

test("R-NAME-3: elke naam uit de kamerlijst is als kamernaam in een puzzel geldig", () => {
  assert.equal(ROOM_NAMES.length, 20);
  for (const { name } of ROOM_NAMES) {
    assert.deepEqual(validatePuzzle(puzzleWithRoomName(name)), [], name);
  }
});

test("R-NAME-3: elke naam uit beide lijsten met een spatie ervoor of erachter is in een puzzel ongeldig (R-NAME-1)", () => {
  for (const { name } of PERSON_NAMES) {
    for (const variant of [` ${name}`, `${name} `]) {
      assertOneNameError(validatePuzzle(puzzleWithPersonName(variant)), "persons[2]", variant);
    }
  }
  for (const { name } of ROOM_NAMES) {
    for (const variant of [` ${name}`, `${name} `]) {
      assertOneNameError(validatePuzzle(puzzleWithRoomName(variant)), "rooms[1]", variant);
    }
  }
});
