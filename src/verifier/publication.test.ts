import { test } from "node:test";
import assert from "node:assert/strict";
import type { ValidationError } from "../model/format.js";
import { puzzleFormatErrors, type Puzzle } from "../model/puzzle.js";
import { loadGoldenFixtures } from "./golden-fixtures.js";
import { PUBLICATION_DIFFICULTIES, PUBLICATION_SIZE, publicationErrors } from "./publication.js";
import { REQUIREMENTS, verifyPuzzle } from "./verify.js";

/*
 * De publicatiepoort van G-3: N = 6 (R-GRID-2, besluit V26), alleen `makkelijk` en `gemiddeld`
 * (D-1, besluiten V35 en V86) en namen uit de lijsten (R-NAME-2, besluit V29). De poorten
 * vallen onder geen V-eis (§7) en worden hier getest, niet met de structurele validatie.
 *
 * De tests vertrekken van de golden fixtures (src/fixtures/golden/). In landhuis-6x6 verwijst
 * geen clue naar een persoonsnaam en noemen clues kamers alleen bij hun id; namen wijzigen
 * verandert daar dus niets aan het oordeel van verifyPuzzle.
 */
const GOLDEN = new Map(loadGoldenFixtures().map((fixture) => [fixture.name, fixture.puzzle]));

/** Een eigen kopie van de puzzel van een golden fixture, om te wijzigen. */
function golden(name: string): Puzzle {
  const puzzle = GOLDEN.get(name);
  assert.ok(puzzle !== undefined, `golden fixture ${name} ontbreekt`);
  return structuredClone(puzzle);
}
const landhuis = (): Puzzle => golden("landhuis-6x6");
const tuinhuis = (): Puzzle => golden("tuinhuis-4x4");

/** De puzzel met een `difficulty` die het type niet toelaat; `undefined` haalt het veld weg. */
function withDifficulty(puzzle: Puzzle, value: unknown): Puzzle {
  const record = puzzle as any;
  if (value === undefined) {
    delete record.difficulty;
  } else {
    record.difficulty = value;
  }
  return puzzle;
}

const GATE_RULES = ["R-GRID-2", "D-1", "R-NAME-2"];

/** Precies één fout, met deze rule en zonder het veld `requirement`; geeft die fout terug. */
function assertSingleGateError(errors: ValidationError[], rule: string): ValidationError {
  assert.deepEqual(
    errors.map((error) => error.rule),
    [rule],
  );
  const [error] = errors;
  assert.ok(error !== undefined);
  assert.deepEqual(Object.keys(error).sort(), ["message", "rule"]);
  return error;
}

// Namenlijst en kamerlijst v1 uit spec §2.5, hier uitgeschreven uit de spec en niet uit
// PERSON_NAMES en ROOM_NAMES: anders keurt een fout in de lijst zichzelf goed.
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
const ZWSP = "​";

// --- De poort laat de publiceerbare fixtures door ---

for (const [name, difficulty] of [
  ["landhuis-6x6", "makkelijk"],
  ["feest-6x6", "makkelijk"],
  ["atelier-6x6", "makkelijk"],
  ["villa-6x6", "gemiddeld"],
] as const) {
  test(`G-3: de golden fixture ${name} (6×6, ${difficulty}, namen uit de lijsten) komt door de publicatiepoort`, () => {
    const puzzle = golden(name);
    assert.equal(puzzle.size, 6);
    assert.equal(puzzle.difficulty, difficulty);
    assert.deepEqual(publicationErrors(puzzle), []);
  });
}

// --- R-GRID-2: N = 6 ---

test("R-GRID-2: de publicatiegrootte van v1 is 6", () => {
  assert.equal(PUBLICATION_SIZE, 6);
});

test("R-GRID-2: de 4×4-golden fixture tuinhuis-4x4 is geldig voor de verifier, maar wordt bij publicatie geweigerd met één fout die de grootte 4 noemt", () => {
  const puzzle = tuinhuis();
  assert.equal(puzzle.difficulty, "makkelijk");
  const verdict = verifyPuzzle(puzzle);
  assert.deepEqual(verdict.errors, []);
  assert.equal(verdict.solutionCount, 1);

  const error = assertSingleGateError(publicationErrors(puzzle), "R-GRID-2");
  assert.match(error.message, /\b4\b/);
});

test("R-GRID-2: de publicatiepoort verandert niets aan het oordeel van verifyPuzzle over een 4×4-puzzel (besluit V8)", () => {
  const verdict = verifyPuzzle(tuinhuis());
  assert.deepEqual(verdict.errors, []);
  assert.ok(verdict.passed.includes("V-STRUCT"));
  assert.deepEqual(verdict.failed, []);
});

test("G-3: de publicatiepoorten zijn geen V-eis: REQUIREMENTS is nog precies de twaalf V-eisen uit §5", () => {
  assert.deepEqual(
    [...REQUIREMENTS],
    [
      "V-STRUCT",
      "V-SOLVABLE",
      "V-UNIQUE",
      "V-KILLER",
      "V-LOGIC",
      "V-CLUE-TRUE",
      "V-CLUE-WELLFORMED",
      "V-CLUE-PER-PERSON",
      "V-CLUE-NO-REVEAL",
      "V-CLUE-INFORMATIVE",
      "V-MINIMAL",
      "V-DIFFICULTY",
    ],
  );
});

for (const size of [2, 5, 7, 9]) {
  test(`R-GRID-2: landhuis-6x6 met size ${size} wordt bij publicatie geweigerd met precies één fout`, () => {
    const puzzle = landhuis();
    puzzle.size = size;
    const error = assertSingleGateError(publicationErrors(puzzle), "R-GRID-2");
    assert.match(error.message, new RegExp(`\\b${size}\\b`));
  });
}

// --- D-1: alleen makkelijk en gemiddeld ---

test('D-1: de graden die v1 publiceert zijn "makkelijk" en "gemiddeld" (besluit V86)', () => {
  assert.deepEqual([...PUBLICATION_DIFFICULTIES], ["makkelijk", "gemiddeld"]);
});

for (const difficulty of ["makkelijk", "gemiddeld"] as const) {
  test(`D-1: een puzzel met N = 6, namen uit de lijsten en difficulty "${difficulty}" komt zonder fout door de publicatiepoort (G-3, besluit V86)`, () => {
    const puzzle = landhuis();
    puzzle.difficulty = difficulty;
    assert.deepEqual(publicationErrors(puzzle), []);
  });
}

test("D-1: de poort staat los van V-DIFFICULTY: landhuis-6x6 als gemiddeld is te makkelijk voor de verifier, maar geeft bij de poort geen fout (D-5, G-3)", () => {
  const puzzle = landhuis();
  puzzle.difficulty = "gemiddeld";
  assert.ok(verifyPuzzle(puzzle).failed.includes("V-DIFFICULTY"));
  assert.deepEqual(publicationErrors(puzzle), []);
});

test('D-1: een geldige puzzel met difficulty "moeilijk" haalt bij de verifier geen fout, maar wordt in v1 niet gepubliceerd (besluiten V35 en V86)', () => {
  const puzzle = landhuis();
  puzzle.difficulty = "moeilijk";
  const error = assertSingleGateError(publicationErrors(puzzle), "D-1");
  assert.ok(error.message.includes('"moeilijk"'), error.message);
  // De melding noemt de graden die wel mogen.
  assert.ok(error.message.includes('"makkelijk"') && error.message.includes('"gemiddeld"'), error.message);

  const verdict = verifyPuzzle(puzzle);
  assert.deepEqual(verdict.errors, []);
  assert.ok(!verdict.failed.includes("V-DIFFICULTY"));
});

const INVALID_DIFFICULTIES: Array<[label: string, value: unknown, inMessage: string]> = [
  ["ontbreekt", undefined, "ontbreekt"],
  ['is "Makkelijk"', "Makkelijk", '"Makkelijk"'],
  ['is "Gemiddeld"', "Gemiddeld", '"Gemiddeld"'],
  ['is "makkelijk " (met een spatie)', "makkelijk ", '"makkelijk "'],
  ['is "easy"', "easy", '"easy"'],
  ['is ""', "", '""'],
  ["is null", null, "null"],
  ["is 1", 1, "1"],
  ["is {} (een object)", {}, "{}"],
];

for (const [label, value, inMessage] of INVALID_DIFFICULTIES) {
  test(`D-1: de poort weigert een puzzel waarvan difficulty ${label}, naast V-DIFFICULTY bij de verifier (besluiten V34 en V35)`, () => {
    const puzzle = withDifficulty(landhuis(), value);
    const error = assertSingleGateError(publicationErrors(puzzle), "D-1");
    assert.ok(error.message.includes(inMessage), error.message);

    assert.ok(verifyPuzzle(puzzle).failed.includes("V-DIFFICULTY"));
  });
}

// --- R-NAME-2: persoonsnamen ---

const REFUSED_PERSON_NAMES: Array<[name: string, why: string]> = [
  ["Zoë", "niet in de namenlijst"],
  ["henk", "hoofdlettergevoelig"],
  ["HENK", "hoofdlettergevoelig"],
  [`Henk${ZWSP}`, "een zero-width space erachter, die R-NAME-1 doorlaat"],
  [ZWSP, "alleen een zero-width space, die R-NAME-1 doorlaat"],
  ["Keuken", "een kamernaam, niet uit de namenlijst"],
  ["constructor", "geen sleutel van het prototype als naam"],
  ["__proto__", "geen sleutel van het prototype als naam"],
];

for (const [name, why] of REFUSED_PERSON_NAMES) {
  test(`R-NAME-2: de persoonsnaam ${JSON.stringify(name)} wordt bij publicatie geweigerd (${why})`, () => {
    const puzzle = landhuis();
    const person = puzzle.persons[0]!;
    assert.equal(person.name, "Henk");
    person.name = name;
    const error = assertSingleGateError(publicationErrors(puzzle), "R-NAME-2");
    assert.ok(error.message.includes("persons[0]"), error.message);
    assert.ok(error.message.includes(name), error.message);
  });
}

test("R-NAME-2: een naam uit de namenlijst met een ander geslacht dan de lijst noemt wordt geweigerd", () => {
  const puzzle = landhuis();
  const person = puzzle.persons[1]!;
  assert.equal(person.name, "Julia");
  assert.equal(person.gender, "v");
  person.gender = "m";
  const error = assertSingleGateError(publicationErrors(puzzle), "R-NAME-2");
  assert.ok(error.message.includes("persons[1]"), error.message);
  assert.ok(error.message.includes("Julia"), error.message);
});

for (const [names, gender, other] of [
  [MEN, "m", "v"],
  [WOMEN, "v", "m"],
] as const) {
  for (const name of names) {
    test(`R-NAME-2: de naam ${name} uit §2.5 is toegestaan met geslacht ${gender} en wordt geweigerd met geslacht ${other}`, () => {
      const puzzle = landhuis();
      const person = puzzle.persons[0]!;
      person.name = name;
      person.gender = gender;
      assert.deepEqual(publicationErrors(puzzle), []);

      person.gender = other;
      assertSingleGateError(publicationErrors(puzzle), "R-NAME-2");
    });
  }
}

// --- R-NAME-2: kamernamen ---

const REFUSED_ROOM_NAMES: Array<[name: string, why: string]> = [
  ["keuken", "hoofdlettergevoelig"],
  ["Zolder", "niet in de kamerlijst"],
  ["de Keuken", "het lidwoord hoort niet bij de naam"],
  ["Anna", "een persoonsnaam, niet uit de kamerlijst"],
  ["toString", "geen sleutel van het prototype als naam"],
];

for (const [name, why] of REFUSED_ROOM_NAMES) {
  test(`R-NAME-2: de kamernaam ${JSON.stringify(name)} wordt bij publicatie geweigerd (${why})`, () => {
    const puzzle = landhuis();
    const room = puzzle.rooms[1]!;
    assert.equal(room.id, "keuken");
    room.name = name;
    const error = assertSingleGateError(publicationErrors(puzzle), "R-NAME-2");
    assert.ok(error.message.includes("rooms[1]"), error.message);
    assert.ok(error.message.includes(name), error.message);
  });
}

for (const name of ROOMS) {
  test(`R-NAME-2: de kamernaam ${name} uit §2.5 is toegestaan`, () => {
    const puzzle = landhuis();
    puzzle.rooms[1]!.name = name;
    assert.deepEqual(publicationErrors(puzzle), []);
  });
}

test("R-NAME-2: alleen de naam van een kamer telt, niet het id", () => {
  const puzzle = landhuis();
  const rename = (id: string): string => (id === "keuken" ? "x1" : id);
  for (const room of puzzle.rooms) {
    room.id = rename(room.id);
  }
  puzzle.roomGrid = puzzle.roomGrid.map((row) => row.map(rename));
  for (const clue of puzzle.globalClues) {
    if ("room" in clue) {
      clue.room = rename(clue.room);
    }
  }
  assert.equal(puzzle.rooms[1]!.id, "x1");
  assert.equal(puzzle.rooms[1]!.name, "Keuken");
  assert.deepEqual(verifyPuzzle(puzzle).errors, []);
  assert.deepEqual(publicationErrors(puzzle), []);
});

// --- G-3: de poort als geheel ---

test("G-3: alle schendingen worden gemeld, in de volgorde van de velden in §6.5: size, difficulty, kamers, personen", () => {
  const puzzle = tuinhuis();
  puzzle.difficulty = "moeilijk";
  puzzle.rooms[0]!.name = "keuken";
  puzzle.persons[1]!.name = "Zoë";
  puzzle.persons[3]!.name = "thijs";

  const errors = publicationErrors(puzzle);
  assert.deepEqual(
    errors.map((error) => error.rule),
    ["R-GRID-2", "D-1", "R-NAME-2", "R-NAME-2", "R-NAME-2"],
  );
  assert.ok(errors[2]!.message.includes("rooms[0]"));
  assert.ok(errors[3]!.message.includes("persons[1]"));
  assert.ok(errors[4]!.message.includes("persons[3]"));
  for (const error of errors) {
    assert.deepEqual(Object.keys(error).sort(), ["message", "rule"]);
  }
});

test("G-3: de poort draait ook op een puzzel die verifyPuzzle afkeurt (R-PERS-1 geschonden)", () => {
  const puzzle = landhuis();
  puzzle.persons = puzzle.persons.filter((person) => person.name !== "Henk");
  assert.equal(puzzle.persons.length, 5);

  assert.deepEqual(publicationErrors(puzzle), []);
  assert.ok(verifyPuzzle(puzzle).errors.some((error) => error.rule === "R-PERS-1"));
});

test("G-5: bij een formaatfout geeft de poort precies de formaatfouten terug en controleert hij verder niets", () => {
  const puzzle = tuinhuis();
  puzzle.difficulty = "moeilijk";
  (puzzle as any).extra = "vrije tekst";

  const errors = publicationErrors(puzzle);
  assert.deepEqual(errors, puzzleFormatErrors(puzzle));
  assert.deepEqual(
    errors.map((error) => error.rule),
    ["G-5"],
  );
  assert.ok(!errors.some((error) => GATE_RULES.includes(error.rule)));
});

test("ALG: publicationErrors wijzigt de puzzel niet", () => {
  const puzzle = tuinhuis();
  puzzle.difficulty = "moeilijk";
  puzzle.rooms[0]!.name = "keuken";
  puzzle.persons[1]!.name = "Zoë";
  const before = structuredClone(puzzle);
  publicationErrors(puzzle);
  assert.deepEqual(puzzle, before);
});
