import { test } from "node:test";
import assert from "node:assert/strict";
import type { ValidationError } from "../model/format.js";
import { puzzleFormatErrors, type Puzzle } from "../model/puzzle.js";
import { loadGoldenFixtures } from "./golden-fixtures.js";
import { publicationErrors } from "./publication.js";
import { verifyPuzzle } from "./verify.js";

/*
 * Aanvullende gevallen voor de publicatiepoort van G-3 (R-GRID-2, D-1, R-NAME-2), naast
 * publication.test.ts: randen van N, afwijkende waarden voor graad, naam en geslacht,
 * spellingsvarianten van de namen, volgorde en onafhankelijkheid van verifyPuzzle.
 *
 * De verwachte tabellen staan hier als literals, overgenomen uit §2.5, en worden niet uit
 * PERSON_NAMES of ROOM_NAMES gelezen: anders keurt een fout in de lijst zichzelf goed.
 *
 * Besloten ontwerp: heeft de puzzel niet de vorm van het formaat (puzzleFormatErrors), dan
 * geeft de poort precies die fouten terug. De poort leest alleen `size`, niet de afmetingen
 * van `roomGrid`.
 */
const GOLDEN = new Map(loadGoldenFixtures().map((fixture) => [fixture.name, fixture.puzzle]));

function golden(name: string): Puzzle {
  const puzzle = GOLDEN.get(name);
  assert.ok(puzzle !== undefined, `golden fixture ${name} ontbreekt`);
  return structuredClone(puzzle);
}
const landhuis = (): Puzzle => golden("landhuis-6x6");
const tuinhuis = (): Puzzle => golden("tuinhuis-4x4");

const MEN = [
  "Ben", "Bas", "Daan", "Sem", "Lucas", "Milan", "Thijs", "Ruben", "Jeroen", "Tim",
  "Lars", "Bram", "Koen", "Joost", "Pieter", "Wouter", "Henk", "Kees", "Frank", "Victor",
];
const WOMEN = [
  "Anna", "Eva", "Emma", "Julia", "Sophie", "Lotte", "Sanne", "Fleur", "Iris", "Noor",
  "Lisa", "Femke", "Marieke", "Ingrid", "Petra", "Esther", "Karin", "Maud", "Tess", "Roos",
];
const ROOMS = [
  "Woonkamer", "Keuken", "Eetkamer", "Slaapkamer", "Badkamer", "Hal", "Bibliotheek", "Speelkamer", "Kelder",
  "Wijnkelder", "Serre", "Garage", "Werkkamer", "Logeerkamer", "Bar", "Biljartkamer", "Balzaal",
  "Kantoor", "Atelier", "Washok",
];
const ALL_PERSONS: Array<[name: string, gender: "m" | "v"]> = [
  ...MEN.map((name): [string, "m" | "v"] => [name, "m"]),
  ...WOMEN.map((name): [string, "m" | "v"] => [name, "v"]),
];
const PROTOTYPE_NAMES = [
  "constructor",
  "__proto__",
  "toString",
  "hasOwnProperty",
  "valueOf",
  "isPrototypeOf",
  "propertyIsEnumerable",
  "toLocaleString",
  "__defineGetter__",
  "__lookupGetter__",
];

/** Precies één fout, met deze rule en zonder het veld `requirement`; geeft die fout terug. */
function single(errors: ValidationError[], rule: string): ValidationError {
  assert.deepEqual(
    errors.map((error) => error.rule),
    [rule],
  );
  const [error] = errors;
  assert.ok(error !== undefined);
  assert.deepEqual(Object.keys(error).sort(), ["message", "rule"]);
  return error;
}

/** Zet de eerste persoon (Henk, m) om naar deze naam en dit geslacht. */
function withPerson(name: unknown, gender: unknown = "m"): Puzzle {
  const puzzle = landhuis();
  const person = puzzle.persons[0]! as any;
  person.name = name;
  person.gender = gender;
  return puzzle;
}

/** Hernoemt de kamer `keuken` (rooms[1]). */
function withRoomName(name: unknown): Puzzle {
  const puzzle = landhuis();
  (puzzle.rooms[1]! as any).name = name;
  return puzzle;
}

function deepFreeze<T>(value: T): T {
  if (typeof value === "object" && value !== null && !Object.isFrozen(value)) {
    Object.freeze(value);
    for (const inner of Object.values(value)) {
      deepFreeze(inner);
    }
  }
  return value;
}

const ZWSP = "\u200b";
const INVISIBLE = [" ", "\t", "\n", "\u00a0", "\ufeff", "\u200b", "\u200d", "\u2060", "\u00ad", "\u200e", "\u0085", "\u0301"];

// --- De tabellen zelf kloppen met §2.5 ---

test("ALG: de verwachte tabellen in deze test zijn compleet en zonder dubbelen (anders vangt een test niets)", () => {
  assert.equal(MEN.length, 20);
  assert.equal(WOMEN.length, 20);
  assert.equal(ROOMS.length, 20);
  assert.equal(new Set([...MEN, ...WOMEN]).size, 40);
  assert.equal(new Set(ROOMS).size, 20);
});

// --- R-GRID-2: de randen van N ---

for (const size of [0, 1, 3, 4, 8, 10, 12, 16, 36, 60, -6]) {
  test(`R-GRID-2: landhuis-6x6 met size ${size} wordt bij publicatie geweigerd met precies één fout die de grootte noemt`, () => {
    const puzzle = landhuis();
    puzzle.size = size;
    const error = single(publicationErrors(puzzle), "R-GRID-2");
    assert.ok(error.message.includes(String(size)), error.message);
  });
}

test("R-GRID-2: size 6 geeft geen R-GRID-2", () => {
  const puzzle = landhuis();
  puzzle.size = 6;
  assert.deepEqual(publicationErrors(puzzle), []);
});

for (const [label, value] of [
  ['"6" (tekst)', "6"],
  ["6.5", 6.5],
  ["NaN", Number.NaN],
  ["null", null],
  ["[6]", [6]],
  ["ontbreekt", undefined],
] as Array<[string, unknown]>) {
  test(`G-4: een size die ${label} is, is een formaatfout: de poort gooit niet en geeft alleen die, geen R-GRID-2`, () => {
    const puzzle = landhuis() as any;
    if (value === undefined) {
      delete puzzle.size;
    } else {
      puzzle.size = value;
    }
    const errors = publicationErrors(puzzle);
    assert.deepEqual(errors, puzzleFormatErrors(puzzle));
    assert.ok(errors.length > 0);
    assert.ok(errors.every((error) => error.rule === "G-4"));
  });
}

test("R-GRID-2: de poort kijkt naar het veld size, niet naar de afmetingen van roomGrid", () => {
  const small = tuinhuis();
  small.size = 6;
  assert.deepEqual(publicationErrors(small), []);

  const big = landhuis();
  big.size = 7;
  single(publicationErrors(big), "R-GRID-2");
});

// --- D-1: meer waarden dan de graad ---

for (const [label, value] of [
  ['"MAKKELIJK"', "MAKKELIJK"],
  ['" makkelijk"', " makkelijk"],
  ["makkelijk met een zero-width space", `makkelijk${ZWSP}`],
  ['"mak"', "mak"],
  ['"makkelijke"', "makkelijke"],
  ["0", 0],
  ["true", true],
  ['["makkelijk"]', ["makkelijk"]],
  ['"constructor"', "constructor"],
  ['"__proto__"', "__proto__"],
  ['"toString"', "toString"],
  ["undefined als eigenschap", undefined],
] as Array<[string, unknown]>) {
  test(`D-1: een difficulty die ${label} is wordt geweigerd, naast V-DIFFICULTY bij de verifier (besluit V34)`, () => {
    const puzzle = landhuis() as any;
    puzzle.difficulty = value;
    single(publicationErrors(puzzle), "D-1");
    assert.ok(verifyPuzzle(puzzle).failed.includes("V-DIFFICULTY"));
  });
}

test("D-1: een ontbrekende graad is geen formaatfout maar een D-1-fout die zegt dat hij ontbreekt", () => {
  const puzzle = landhuis() as any;
  delete puzzle.difficulty;
  assert.deepEqual(puzzleFormatErrors(puzzle), []);
  const error = single(publicationErrors(puzzle), "D-1");
  assert.ok(error.message.includes("ontbreekt"), error.message);
});

test("D-1: een verkeerde graad en een verkeerde grootte worden allebei gemeld", () => {
  const puzzle = tuinhuis();
  puzzle.difficulty = "moeilijk";
  assert.deepEqual(
    publicationErrors(puzzle).map((error) => error.rule),
    ["R-GRID-2", "D-1"],
  );
});

// --- R-NAME-2: persoonsnamen ---

for (const gender of ["x", "M", "V", ""]) {
  test(`R-NAME-2: de naam Henk met geslacht ${JSON.stringify(gender)} (geen m of v) wordt geweigerd`, () => {
    const error = single(publicationErrors(withPerson("Henk", gender)), "R-NAME-2");
    assert.ok(error.message.includes("persons[0]"), error.message);
  });
}

for (const gender of [undefined, null, 1]) {
  test(`G-4: een geslacht dat ${String(gender)} is, is een formaatfout en de poort geeft alleen die, geen R-NAME-2`, () => {
    const puzzle = landhuis() as any;
    if (gender === undefined) {
      delete puzzle.persons[0].gender;
    } else {
      puzzle.persons[0].gender = gender;
    }
    const errors = publicationErrors(puzzle);
    assert.deepEqual(errors, puzzleFormatErrors(puzzle));
    assert.ok(errors.length > 0 && errors.every((error) => error.rule === "G-4"));
  });
}

for (const name of ["Zoe", "Jan", "Henkie", "Anna-Maria", "Zoë"]) {
  test(`R-NAME-2: de naam ${name} staat niet in de namenlijst`, () => {
    const error = single(publicationErrors(withPerson(name)), "R-NAME-2");
    assert.ok(error.message.includes(name), error.message);
  });
}

test("R-NAME-2: elke naam uit §2.5 in kleine letters, in hoofdletters en met een kleine eerste letter wordt geweigerd", () => {
  for (const [name, gender] of ALL_PERSONS) {
    const variants = [name.toLowerCase(), name.toUpperCase(), name[0]!.toLowerCase() + name.slice(1)];
    for (const variant of variants) {
      assert.notEqual(variant, name);
      single(publicationErrors(withPerson(variant, gender)), "R-NAME-2");
    }
  }
});

test("R-NAME-2: de vergelijking is exact: witruimte of onzichtbare tekens voor, achter of midden in een naam uit §2.5 worden geweigerd", () => {
  for (const [name, gender] of ALL_PERSONS) {
    for (const invisible of INVISIBLE) {
      const variants = [invisible + name, name + invisible, name.slice(0, 1) + invisible + name.slice(1)];
      for (const variant of variants) {
        const errors = publicationErrors(withPerson(variant, gender));
        assert.deepEqual(
          errors.map((error) => error.rule),
          ["R-NAME-2"],
          `${JSON.stringify(variant)} had geweigerd moeten worden`,
        );
      }
    }
  }
});

for (const name of ["", " ", ZWSP, ZWSP + ZWSP, " ", "﻿", "\t\n"]) {
  test(`R-NAME-2: de persoonsnaam ${JSON.stringify(name)} (leeg, witruimte of onzichtbaar) wordt door de poort zelf geweigerd`, () => {
    single(publicationErrors(withPerson(name)), "R-NAME-2");
  });
}

for (const [label, name] of [
  ["Cyrillische B", "\u0412en"],
  ["Cyrillische e", "B\u0435n"],
  ["een full-width B", "\uff22en"],
  ["het Kelvin-teken", "\u212aees"],
  ["een dotless i", "\u0131ris"],
  ["een I met punt", "\u0130ris"],
] as const) {
  test(`R-NAME-2: een naam met ${label} lijkt op een naam uit §2.5 maar wordt geweigerd`, () => {
    const gender = name.endsWith("ris") ? "v" : "m";
    single(publicationErrors(withPerson(name, gender)), "R-NAME-2");
  });
}

test("R-NAME-2: delen en uitbreidingen van een naam uit §2.5 worden geweigerd", () => {
  for (const [name, gender] of ALL_PERSONS) {
    for (const variant of [name.slice(0, -1), `${name}x`, `${name}${name}`, `${name} ${name}`]) {
      single(publicationErrors(withPerson(variant, gender)), "R-NAME-2");
    }
  }
  for (const variant of ["Anna Eva", "Anna,Eva", "Ben|Bas", "Be", "Bens", "Benn"]) {
    single(publicationErrors(withPerson(variant)), "R-NAME-2");
  }
});

for (const name of PROTOTYPE_NAMES) {
  for (const gender of ["m", "v"]) {
    test(`R-NAME-2: de prototype-naam ${name} (geslacht ${gender}) wordt gemeld als "staat niet in de namenlijst"`, () => {
      const error = single(publicationErrors(withPerson(name, gender)), "R-NAME-2");
      assert.ok(error.message.includes("persons[0]"), error.message);
      assert.ok(error.message.includes(name), error.message);
      // Alleen een naam die niet in de lijst staat, krijgt deze melding. Een opzoeking via de sleutels van
      // een object laat de naam als "bestaand" door en weigert hem pas bij het geslacht.
      assert.match(error.message, /staat niet in de namenlijst/);
      assert.doesNotMatch(error.message, /geslacht/);
    });
  }
}

test("R-NAME-2: een naam uit de lijst met het verkeerde geslacht wordt gemeld met het geslacht, niet als onbekende naam", () => {
  const error = single(publicationErrors(withPerson("Henk", "v")), "R-NAME-2");
  assert.match(error.message, /geslacht/);
  assert.doesNotMatch(error.message, /staat niet in de namenlijst/);
});

test("R-NAME-2: elke kamernaam uit §2.5 is geen persoonsnaam", () => {
  for (const room of ROOMS) {
    for (const gender of ["m", "v"]) {
      single(publicationErrors(withPerson(room, gender)), "R-NAME-2");
    }
  }
});

for (const name of [42, null, {}, ["Henk"], ["Anna"]]) {
  test(`G-4: een persoonsnaam ${JSON.stringify(name)} (geen tekst) is een formaatfout, de poort gooit niet en geeft alleen die, geen R-NAME-2`, () => {
    const puzzle = withPerson(name);
    const errors = publicationErrors(puzzle);
    assert.deepEqual(errors, puzzleFormatErrors(puzzle));
    assert.ok(errors.length > 0 && errors.every((error) => error.rule === "G-4"));
  });
}

test("R-NAME-2: de rol doet er niet toe: ook het slachtoffer moet een naam uit de lijst hebben", () => {
  const puzzle = landhuis();
  const victimIndex = puzzle.persons.findIndex((person) => person.role === "victim");
  const suspectIndex = puzzle.persons.findIndex((person) => person.role === "suspect");
  puzzle.persons[victimIndex]!.name = "Zoë";
  puzzle.persons[suspectIndex]!.name = "Zoë";
  const errors = publicationErrors(puzzle);
  assert.deepEqual(
    errors.map((error) => error.rule),
    ["R-NAME-2", "R-NAME-2"],
  );
  assert.ok(errors.some((error) => error.message.includes(`persons[${victimIndex}]`)));
  assert.ok(errors.some((error) => error.message.includes(`persons[${suspectIndex}]`)));
});

for (const [fixture, name, listed, other] of [
  ["landhuis-6x6", "Lotte", "v", "m"],
  ["atelier-6x6", "Victor", "m", "v"],
] as const) {
  test(`R-NAME-2: de rol doet er niet toe: het slachtoffer ${name} (${listed} in de namenlijst) met geslacht ${other} wordt geweigerd (${fixture})`, () => {
    const puzzle = golden(fixture);
    const victimIndex = puzzle.persons.findIndex((person) => person.role === "victim");
    const victim = puzzle.persons[victimIndex]!;
    assert.equal(victim.name, name);
    assert.equal(victim.gender, listed);
    assert.deepEqual(publicationErrors(puzzle), []);

    victim.gender = other;
    const error = single(publicationErrors(puzzle), "R-NAME-2");
    assert.ok(error.message.includes(`persons[${victimIndex}]`), error.message);
    assert.ok(error.message.includes(name), error.message);
    assert.match(error.message, /geslacht/);
  });
}

test("R-NAME-2: de poort controleert geen uniciteit van namen (R-PERS-2) en geen aantal personen (R-PERS-1)", () => {
  const twice = landhuis();
  twice.persons[1]!.name = "Anna";
  twice.persons[2]!.name = "Anna";
  assert.deepEqual(publicationErrors(twice), []);

  const five = landhuis();
  five.persons = five.persons.slice(0, 5);
  assert.deepEqual(publicationErrors(five), []);
});

test("R-NAME-2: de poort leest de namen in clues niet: een clue met een naam buiten de lijst geeft geen poortfout", () => {
  const puzzle = landhuis();
  puzzle.persons[0]!.clues.push({ type: "C-WITH", person: "Zoë" } as any);
  puzzle.globalClues.push({ type: "G-EMPTY-ROOM", room: "Zolder" } as any);
  assert.deepEqual(publicationErrors(puzzle), []);
});

// --- R-NAME-2: kamernamen ---

test("R-NAME-2: de kamernaam met onzichtbare tekens, hoofdletters of kleine letters rond elke naam uit §2.5 wordt geweigerd", () => {
  for (const room of ROOMS) {
    const variants = [room.toLowerCase(), room.toUpperCase(), room.slice(0, -1), `${room}s`, `de ${room}`, `het ${room}`];
    for (const invisible of INVISIBLE) {
      variants.push(invisible + room, room + invisible);
    }
    for (const variant of variants) {
      const errors = publicationErrors(withRoomName(variant));
      assert.deepEqual(
        errors.map((error) => error.rule),
        ["R-NAME-2"],
        `${JSON.stringify(variant)} had geweigerd moeten worden`,
      );
      assert.ok(errors[0]!.message.includes("rooms[1]"));
    }
  }
});

for (const [label, name] of [
  ["een full-width K", "Ｋeuken"],
  ["het Kelvin-teken", "Keuken"],
  ["een Cyrillische e", "Kеuken"],
  ["een dotless i", "Bıbliotheek"],
  ["een full-width hele naam", "Ｈａｌ"],
] as const) {
  test(`R-NAME-2: een kamernaam met ${label} lijkt op een naam uit §2.5 maar wordt geweigerd`, () => {
    const error = single(publicationErrors(withRoomName(name)), "R-NAME-2");
    assert.ok(error.message.includes("rooms[1]"), error.message);
  });
}

for (const name of ["", ZWSP, " ", "Keuken Kelder", "Zolder"]) {
  test(`R-NAME-2: de kamernaam ${JSON.stringify(name)} wordt geweigerd`, () => {
    const error = single(publicationErrors(withRoomName(name)), "R-NAME-2");
    assert.ok(error.message.includes("rooms[1]"), error.message);
  });
}

test("R-NAME-2: elke persoonsnaam uit §2.5 is geen kamernaam", () => {
  for (const [name] of ALL_PERSONS) {
    single(publicationErrors(withRoomName(name)), "R-NAME-2");
  }
});

for (const name of PROTOTYPE_NAMES) {
  test(`R-NAME-2: de prototype-naam ${name} is geen kamernaam`, () => {
    const error = single(publicationErrors(withRoomName(name)), "R-NAME-2");
    assert.match(error.message, /staat niet in de kamerlijst/);
  });
}

for (const name of [42, null, {}, ["Keuken"]]) {
  test(`G-4: een kamernaam ${JSON.stringify(name)} (geen tekst) is een formaatfout, de poort gooit niet en geeft alleen die, geen R-NAME-2`, () => {
    const puzzle = withRoomName(name);
    const errors = publicationErrors(puzzle);
    assert.deepEqual(errors, puzzleFormatErrors(puzzle));
    assert.ok(errors.length > 0 && errors.every((error) => error.rule === "G-4"));
  });
}

test("R-NAME-2: een kamer met een naam uit de lijst en het id van een andere naam is toegestaan, een goed id met een foute naam niet", () => {
  // Het id "keuken" met de naam van een andere kamer uit de lijst: alleen de naam telt.
  const otherName = landhuis();
  assert.equal(otherName.rooms[1]!.id, "keuken");
  assert.ok(ROOMS.includes("Kelder"));
  otherName.rooms[1]!.name = "Kelder";
  assert.deepEqual(publicationErrors(otherName), []);

  // Het id "keuken" met een naam buiten de lijst: het goede id redt de naam niet.
  const wrongName = landhuis();
  assert.equal(wrongName.rooms[1]!.id, "keuken");
  wrongName.rooms[1]!.name = "Zolder";
  const error = single(publicationErrors(wrongName), "R-NAME-2");
  assert.ok(error.message.includes("rooms[1]"), error.message);
});

test("R-NAME-2: het pad van een kamermelding is de index in rooms: de eerste en de laatste kamer", () => {
  for (const index of [0, 5]) {
    const puzzle = landhuis();
    puzzle.rooms[index]!.name = "Zolder";
    const error = single(publicationErrors(puzzle), "R-NAME-2");
    assert.ok(error.message.includes(`rooms[${index}]`), error.message);
  }
});

test("R-NAME-2: het pad van een kamermelding volgt rooms, niet de volgorde van de ids in roomGrid", () => {
  const puzzle = landhuis();
  puzzle.rooms.reverse();
  const index = puzzle.rooms.findIndex((room) => room.id === "keuken");
  puzzle.rooms[index]!.name = "Zolder";
  const error = single(publicationErrors(puzzle), "R-NAME-2");
  assert.ok(error.message.includes(`rooms[${index}]`), error.message);
});

test("R-NAME-2: de poort controleert geen uniciteit van kamernamen (R-ROOM-3)", () => {
  const puzzle = landhuis();
  puzzle.rooms[0]!.name = "Keuken";
  assert.deepEqual(publicationErrors(puzzle), []);
});

// --- G-3: alle schendingen, volgorde, onafhankelijkheid ---

/** Alle kamers en alle personen met een naam buiten de lijsten. */
function allWrong(): Puzzle {
  const puzzle = landhuis();
  puzzle.rooms.forEach((room, index) => {
    room.name = `Zaal ${index}`;
  });
  puzzle.persons.forEach((person, index) => {
    person.name = `Persoon ${index}`;
  });
  return puzzle;
}

test("G-3: elke foute kamer en elke foute persoon geeft één melding: eerst de kamers, dan de personen, elk op volgorde", () => {
  const puzzle = allWrong();
  const errors = publicationErrors(puzzle);
  assert.equal(errors.length, puzzle.rooms.length + puzzle.persons.length);
  assert.ok(errors.every((error) => error.rule === "R-NAME-2"));
  const expected = [
    ...puzzle.rooms.map((_, index) => `rooms[${index}]`),
    ...puzzle.persons.map((_, index) => `persons[${index}]`),
  ];
  errors.forEach((error, index) => {
    assert.ok(error.message.includes(`${expected[index]}`), `${index}: ${error.message}`);
  });
});

test("G-3: de meldingen zijn onderling te onderscheiden", () => {
  const messages = publicationErrors(allWrong()).map((error) => error.message);
  assert.equal(new Set(messages).size, messages.length);
  assert.ok(messages.every((message) => typeof message === "string" && message.length > 0));
});

test("G-3: twee personen of twee kamers met dezelfde foute naam geven elk een eigen melding", () => {
  const puzzle = landhuis();
  puzzle.persons[0]!.name = "Zoë";
  puzzle.persons[2]!.name = "Zoë";
  puzzle.rooms[0]!.name = "Zolder";
  puzzle.rooms[3]!.name = "Zolder";
  const errors = publicationErrors(puzzle);
  assert.equal(errors.length, 4);
  assert.deepEqual(
    errors.map((error) => error.message.match(/(rooms|persons)\[\d+\]/)?.[0]),
    ["rooms[0]", "rooms[3]", "persons[0]", "persons[2]"],
  );
});

test("G-3: een persoon met een foute naam én een foutief geslacht geeft één melding", () => {
  single(publicationErrors(withPerson("Zoë", "x")), "R-NAME-2");
});

test("G-3: de volgorde van de meldingen hangt niet af van de volgorde van de sleutels in de puzzel", () => {
  const puzzle = tuinhuis();
  puzzle.difficulty = "moeilijk";
  puzzle.rooms[0]!.name = "keuken";
  puzzle.persons[1]!.name = "Zoë";
  const expected = publicationErrors(puzzle);
  assert.deepEqual(
    expected.map((error) => error.rule),
    ["R-GRID-2", "D-1", "R-NAME-2", "R-NAME-2"],
  );
  const reversed = Object.fromEntries(Object.entries(puzzle).reverse()) as unknown as Puzzle;
  assert.deepEqual(Object.keys(reversed), [...Object.keys(puzzle)].reverse());
  assert.deepEqual(publicationErrors(reversed), expected);
});

// --- G-3 en S-2: onafhankelijk van het oordeel van verifyPuzzle ---

test("G-3: de poort meldt de poortfouten ook bij een puzzel die structureel ongeldig is, zonder V-regels te melden", () => {
  const puzzle = landhuis();
  puzzle.persons = puzzle.persons.filter((person) => person.name !== "Henk");
  puzzle.difficulty = "moeilijk";
  assert.ok(verifyPuzzle(puzzle).errors.some((error) => error.rule === "R-PERS-1"));
  assert.deepEqual(
    publicationErrors(puzzle).map((error) => error.rule),
    ["D-1"],
  );
});

test("G-3: de poort draait ook op een puzzel zonder unieke oplossing, en een goede poort-uitkomst bewijst niets over V-UNIQUE", () => {
  const puzzle = landhuis();
  for (const person of puzzle.persons) {
    if (person.role === "suspect") {
      person.clues = [{ type: "C-ALONE", negated: true }];
    }
  }
  puzzle.globalClues = [];
  assert.ok(verifyPuzzle(puzzle).failed.includes("V-UNIQUE"));
  assert.deepEqual(publicationErrors(puzzle), []);

  puzzle.persons[1]!.name = "Zoë";
  single(publicationErrors(puzzle), "R-NAME-2");
});

test("G-3: publicationErrors verandert het oordeel van verifyPuzzle niet", () => {
  // Het oordeel van verifyPuzzle hangt alleen van de puzzel af. Dat publicationErrors de
  // puzzel niet wijzigt, controleren we daarom goedkoop op elke variant. De dure vergelijking
  // van verifyPuzzle vóór en na (vangt ook gedeelde toestand tussen de twee) alleen op de
  // kleinste fixture.
  const variants: Array<{ name: string; puzzle: Puzzle }> = [];
  for (const name of ["landhuis-6x6", "feest-6x6", "atelier-6x6", "tuinhuis-4x4"]) {
    variants.push({ name, puzzle: golden(name) });
    const changed = golden(name);
    changed.difficulty = "moeilijk";
    changed.rooms[0]!.name = "keuken";
    changed.persons[0]!.name = "Zoë";
    variants.push({ name, puzzle: changed });
  }
  for (const { name, puzzle } of variants) {
    const copy = structuredClone(puzzle);
    const before = name === "tuinhuis-4x4" ? verifyPuzzle(copy) : undefined;
    publicationErrors(puzzle);
    assert.deepEqual(puzzle, copy, name);
    if (before !== undefined) {
      assert.deepEqual(verifyPuzzle(puzzle), before, name);
    }
  }
});

test("R-GRID-2: de verifier accepteert een puzzel met namen buiten de lijsten en een 4×4-raster (de poort is geen V-eis, besluiten V8 en V29)", () => {
  const puzzle = landhuis();
  puzzle.rooms.forEach((room, index) => {
    room.name = `Zaal ${index}`;
  });
  puzzle.persons.forEach((person, index) => {
    person.name = `Persoon ${index}`;
  });
  const verdict = verifyPuzzle(puzzle);
  assert.deepEqual(verdict.errors, []);
  assert.ok(verdict.passed.includes("V-STRUCT"));
  assert.ok(publicationErrors(puzzle).length > 0);

  const small = verifyPuzzle(tuinhuis());
  assert.ok(small.passed.includes("V-STRUCT"));
  assert.ok(!small.errors.some((error) => ["R-GRID-2", "R-NAME-2", "D-1"].includes(error.rule)));
});

test("D-1: de verifier laat een geldige puzzel met graad gemiddeld niet falen op D-1 of V-DIFFICULTY", () => {
  const puzzle = landhuis();
  puzzle.difficulty = "gemiddeld";
  const verdict = verifyPuzzle(puzzle);
  assert.ok(!verdict.errors.some((error) => error.rule === "D-1"));
  assert.ok(!verdict.failed.includes("V-DIFFICULTY"));
});

// --- G-5: formaatfouten op elk niveau ---

function addExtraField(level: string): Puzzle {
  const puzzle = landhuis() as any;
  puzzle.size = 4;
  puzzle.difficulty = "moeilijk";
  puzzle.rooms[0].name = "keuken";
  const targets: Record<string, any> = {
    puzzel: puzzle,
    kamer: puzzle.rooms[0],
    object: puzzle.objects[0],
    persoon: puzzle.persons[0],
    "clue van een persoon": puzzle.persons[0].clues[0],
    "globale clue": puzzle.globalClues[0],
  };
  const target = targets[level];
  assert.ok(target !== undefined, `geen ${level} in landhuis-6x6`);
  target.extra = "vrije tekst";
  return puzzle;
}

for (const level of ["puzzel", "kamer", "object", "persoon", "clue van een persoon", "globale clue"]) {
  test(`G-5: een onbekend veld in een ${level} geeft precies de formaatfouten, ook bij size 4 en een foute naam`, () => {
    const puzzle = addExtraField(level);
    const errors = publicationErrors(puzzle);
    assert.deepEqual(errors, puzzleFormatErrors(puzzle));
    assert.ok(errors.length > 0 && errors.every((error) => error.rule === "G-5"));
  });
}

test("G-5: een clue met een onbekend type en een extra veld is geen formaatfout, dus de poort draait gewoon", () => {
  const puzzle = tuinhuis();
  puzzle.persons[0]!.clues.push({ type: "C-ONBEKEND", extra: 1 } as any);
  assert.deepEqual(puzzleFormatErrors(puzzle), []);
  single(publicationErrors(puzzle), "R-GRID-2");
});

// --- ALG: eigenschappen ---

test("ALG: publicationErrors gooit niet en wijzigt zijn invoer niet, ook niet bij een bevroren puzzel met veel fouten", () => {
  const puzzle = allWrong();
  puzzle.size = 4;
  puzzle.difficulty = "moeilijk";
  const before = structuredClone(puzzle);
  const errors = publicationErrors(deepFreeze(puzzle));
  assert.ok(errors.length > 0);
  assert.deepEqual(puzzle, before);

  const missing = landhuis() as any;
  delete missing.difficulty;
  deepFreeze(missing);
  single(publicationErrors(missing), "D-1");
});

test("ALG: publicationErrors geeft voor dezelfde puzzel steeds hetzelfde antwoord", () => {
  const puzzle = allWrong();
  puzzle.size = 4;
  const first = publicationErrors(puzzle);
  for (let run = 0; run < 3; run++) {
    const next = publicationErrors(puzzle);
    assert.deepEqual(next, first);
    assert.equal(JSON.stringify(next), JSON.stringify(first));
  }
});

test("ALG: elke aanroep geeft een nieuwe lijst: aanpassen van het resultaat verandert een volgende aanroep niet", () => {
  const puzzle = allWrong();
  const first = publicationErrors(puzzle);
  const snapshot = structuredClone(first);
  first.push({ rule: "X", message: "x" });
  first.length = 0;
  assert.deepEqual(publicationErrors(puzzle), snapshot);

  const valid = landhuis();
  const none = publicationErrors(valid);
  none.push({ rule: "X", message: "x" });
  assert.deepEqual(publicationErrors(valid), []);
});

test("ALG: de poort heeft geen toestand tussen puzzels: geldig, ongeldig, weer geldig", () => {
  const bad = allWrong();
  assert.deepEqual(publicationErrors(landhuis()), []);
  assert.ok(publicationErrors(bad).length > 0);
  assert.deepEqual(publicationErrors(landhuis()), []);
});

test("ALG: een puzzel zonder kamers en personen (size 6, makkelijk) heeft niets te melden: het aantal is niet aan de poort", () => {
  const puzzle = landhuis();
  puzzle.rooms = [];
  puzzle.persons = [];
  assert.deepEqual(publicationErrors(puzzle), []);
});
