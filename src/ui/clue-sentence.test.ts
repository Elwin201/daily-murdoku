import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { OBJECT_CATALOG, isObjectType, isOccupiable } from "../model/catalog.js";
import type { UncheckedClue } from "../model/clue.js";
import { parsePuzzle, type Puzzle } from "../model/puzzle.js";
import { ClueSentenceError, clueSentence, numberWord, ordinalWord, roomPhrase } from "./clue-sentence.js";

/** De namen van alle golden fixtures in de map, zodat een nieuwe fixture vanzelf meedoet. `tsc` kopieert geen JSON naar dist/. */
const GOLDEN_NAMES: readonly string[] = readdirSync(new URL("../../src/fixtures/golden/", import.meta.url))
  .filter((file) => file.endsWith(".puzzle.json"))
  .map((file) => file.slice(0, -".puzzle.json".length))
  .sort();
// Vindt de test de map niet goed, dan zou elke lus hieronder leeg en dus groen zijn.
assert.ok(GOLDEN_NAMES.includes("landhuis-6x6"), `geen golden fixtures gevonden: ${JSON.stringify(GOLDEN_NAMES)}`);

/*
 * Clue-zinnen uit de vertaaltabel (spec §4.3, T-1 tot en met T-9). Elke verwachte zin in dit
 * bestand is uitgeschreven uit de spec en niet uit de code.
 */

// ---------------------------------------------------------------------------
// Testpuzzels
// ---------------------------------------------------------------------------

/**
 * Een N×N-testpuzzel met de kamers Keuken, Bar, Garage en Atelier (uit de kamerlijst), elk een
 * kwadrant, en zes personen uit de namenlijst. De zinnen lezen alleen `size`, `rooms` en de
 * namen in `persons`. De puzzel is daarom niet verder geldig gemaakt: hij heeft geen
 * oplossing, en bij N ≠ 6 klopt het aantal personen niet (R-PERS-1).
 */
function testPuzzle(size = 6): Puzzle {
  const half = size / 2;
  return {
    formatVersion: 1,
    size,
    difficulty: "makkelijk",
    rooms: [
      { id: "keuken", name: "Keuken" },
      { id: "bar", name: "Bar" },
      { id: "garage", name: "Garage" },
      { id: "atelier", name: "Atelier" },
    ],
    roomGrid: Array.from({ length: size }, (_, r) =>
      Array.from({ length: size }, (_, c) => (r < half ? (c < half ? "keuken" : "bar") : c < half ? "garage" : "atelier")),
    ),
    objects: [],
    persons: [
      { name: "Eva", gender: "v", role: "victim", clues: [{ type: "R-KILL-1" }] },
      { name: "Anna", gender: "v", role: "suspect", clues: [{ type: "C-ALONE" }] },
      { name: "Bas", gender: "m", role: "suspect", clues: [{ type: "C-ALONE" }] },
      { name: "Daan", gender: "m", role: "suspect", clues: [{ type: "C-ALONE" }] },
      { name: "Julia", gender: "v", role: "suspect", clues: [{ type: "C-ALONE" }] },
      { name: "Koen", gender: "m", role: "suspect", clues: [{ type: "C-ALONE" }] },
    ],
    globalClues: [],
  };
}

/** De testpuzzel met één kamer erbij: id "z" en een naam naar keuze. */
function puzzleWithRoom(name: string): Puzzle {
  const puzzle = testPuzzle();
  puzzle.rooms.push({ id: "z", name });
  puzzle.roomGrid[0]![0] = "z";
  return puzzle;
}

/** Een golden fixture uit `src/fixtures/golden/`. `tsc` kopieert geen JSON naar `dist/`, dus het pad loopt terug naar `src/`. */
function goldenPuzzle(name: string): Puzzle {
  const json = readFileSync(new URL(`../../src/fixtures/golden/${name}.puzzle.json`, import.meta.url), "utf8");
  const result = parsePuzzle(json);
  assert.ok(result.ok, `${name} is in te lezen`);
  return result.value;
}

/** De eigenaar van de C-clues in de testpuzzel; Anna is de persoon die zijn clues noemen. */
const BAS = "Bas";

/** Een korte beschrijving van een clue voor de testnaam, bijvoorbeeld `C-OFFSET onder Anna k=2`. */
function describe(clue: UncheckedClue): string {
  const { type, negated, ...parameters } = clue;
  const values = Object.entries(parameters).map(([key, value]) => (key === "k" ? `k=${String(value)}` : String(value)));
  return [type, ...values, ...(negated === true ? ["ontkend"] : [])].join(" ");
}

/** De fout die `clueSentence` gooit; faalt als er een zin terugkomt of een andere fout. */
function sentenceError(clue: UncheckedClue, owner: string | null, puzzle: Puzzle): ClueSentenceError {
  let sentence: string | undefined;
  try {
    sentence = clueSentence(clue, owner, puzzle);
  } catch (error) {
    assert.ok(error instanceof ClueSentenceError, `een ClueSentenceError, gevonden: ${String(error)}`);
    return error;
  }
  return assert.fail(`geen fout, maar de zin ${JSON.stringify(sentence)}`);
}

// ---------------------------------------------------------------------------
// T-1, T-2, T-3, T-5, T-6, T-7: de clues van de golden fixtures
// ---------------------------------------------------------------------------

interface GoldenCase {
  rule: string;
  fixture: string;
  /** De persoon bij wie de clue staat, of `null` voor een globale clue. */
  owner: string | null;
  index: number;
  clue: UncheckedClue;
  sentence: string;
}

const goldenCases: GoldenCase[] = [
  { rule: "T-5", fixture: "feest-6x6", owner: "Femke", index: 0, clue: { type: "C-ON", object: "stool" }, sentence: "Zat op een kruk." },
  { rule: "T-5", fixture: "feest-6x6", owner: "Joost", index: 0, clue: { type: "C-BESIDE", object: "piano" }, sentence: "Stond naast een piano." },
  {
    rule: "T-2",
    fixture: "feest-6x6",
    owner: "Koen",
    index: 0,
    clue: { type: "C-WITH-GENDER", gender: "v", negated: true },
    sentence: "Was niet samen met een vrouw.",
  },
  { rule: "T-3", fixture: "feest-6x6", owner: "Ruben", index: 0, clue: { type: "C-ALONE-WITH", person: "Tess" }, sentence: "Was alleen met Tess." },
  { rule: "T-6", fixture: "feest-6x6", owner: "Ruben", index: 1, clue: { type: "C-ROW", k: 4 }, sentence: "Stond in de vijfde rij." },
  { rule: "T-1", fixture: "feest-6x6", owner: "Tess", index: 0, clue: { type: "C-ROOM-CORNER" }, sentence: "Stond in een hoek van de kamer." },
  { rule: "T-1", fixture: "feest-6x6", owner: "Eva", index: 0, clue: { type: "R-KILL-1" }, sentence: "Was alleen met de moordenaar." },
  { rule: "T-2", fixture: "feest-6x6", owner: null, index: 0, clue: { type: "G-NO-EMPTY" }, sentence: "Er was geen lege kamer." },
  { rule: "T-1", fixture: "tuinhuis-4x4", owner: "Bram", index: 1, clue: { type: "C-WITH-GENDER", gender: "v" }, sentence: "Was samen met een vrouw." },
  {
    rule: "T-2",
    fixture: "tuinhuis-4x4",
    owner: "Noor",
    index: 0,
    clue: { type: "C-ROOM-CORNER", negated: true },
    sentence: "Stond niet in een hoek van de kamer.",
  },
  {
    rule: "T-7",
    fixture: "tuinhuis-4x4",
    owner: "Thijs",
    index: 0,
    clue: { type: "C-OFFSET", direction: "boven", person: "Bram", k: 3 },
    sentence: "Stond precies drie rijen boven Bram.",
  },
  { rule: "T-5", fixture: "landhuis-6x6", owner: "Henk", index: 0, clue: { type: "C-BESIDE", object: "table" }, sentence: "Stond naast een tafel." },
  { rule: "T-4", fixture: "landhuis-6x6", owner: "Julia", index: 0, clue: { type: "C-ROOM", room: "hal" }, sentence: "Was in de Hal." },
  { rule: "T-5", fixture: "landhuis-6x6", owner: "Lucas", index: 0, clue: { type: "C-ON", object: "armchair" }, sentence: "Zat in een fauteuil." },
  { rule: "T-6", fixture: "landhuis-6x6", owner: "Pieter", index: 0, clue: { type: "C-COL", k: 4 }, sentence: "Stond in de vijfde kolom." },
  { rule: "T-5", fixture: "landhuis-6x6", owner: "Sophie", index: 0, clue: { type: "C-ON", object: "sofa" }, sentence: "Zat op een bank." },
  {
    rule: "T-2",
    fixture: "landhuis-6x6",
    owner: null,
    index: 0,
    clue: { type: "G-EMPTY-ROOM", room: "eetkamer" },
    sentence: "Niemand was in de Eetkamer.",
  },
  {
    rule: "T-7",
    fixture: "landhuis-6x6",
    owner: null,
    index: 1,
    clue: { type: "G-COUNT-ROOM", room: "keuken", k: 1 },
    sentence: "Er was precies één persoon in de Keuken.",
  },
  {
    rule: "T-7",
    fixture: "atelier-6x6",
    owner: "Anna",
    index: 0,
    clue: { type: "C-OFFSET", direction: "boven", person: "Bas", k: 4 },
    sentence: "Stond precies vier rijen boven Bas.",
  },
  {
    rule: "T-7",
    fixture: "atelier-6x6",
    owner: "Bas",
    index: 0,
    clue: { type: "C-OFFSET", direction: "rechts", person: "Karin", k: 1 },
    sentence: "Stond precies één kolom rechts van Karin.",
  },
  {
    rule: "T-3",
    fixture: "atelier-6x6",
    owner: "Daan",
    index: 0,
    clue: { type: "C-DIR", direction: "boven", person: "Anna" },
    sentence: "Stond boven Anna.",
  },
  { rule: "T-1", fixture: "atelier-6x6", owner: "Daan", index: 1, clue: { type: "C-ALONE" }, sentence: "Was alleen." },
  { rule: "T-3", fixture: "atelier-6x6", owner: "Karin", index: 0, clue: { type: "C-WITH", person: "Bas" }, sentence: "Was samen met Bas." },
  {
    rule: "T-2",
    fixture: "atelier-6x6",
    owner: "Karin",
    index: 1,
    clue: { type: "C-ALONE-WITH", person: "Bas", negated: true },
    sentence: "Was niet alleen met Bas.",
  },
  {
    rule: "T-2",
    fixture: "atelier-6x6",
    owner: "Maud",
    index: 0,
    clue: { type: "C-DIR", direction: "onder", person: "Karin", negated: true },
    sentence: "Stond niet onder Karin.",
  },
];

for (const { rule, fixture, owner, index, clue, sentence } of goldenCases) {
  const where = owner === null ? `globale clue ${index}` : `clue ${index} van ${owner}`;
  test(`${rule}: ${fixture}, ${where} (${describe(clue)}) is "${sentence}"`, () => {
    const puzzle = goldenPuzzle(fixture);
    const clues: UncheckedClue[] =
      owner === null ? puzzle.globalClues : (puzzle.persons.find((person) => person.name === owner)?.clues ?? []);
    const actual = clues[index];
    assert.deepEqual(actual, clue, "de fixture heeft deze clue op deze plek");
    assert.equal(clueSentence(actual!, owner, puzzle), sentence);
  });
}

test("T-1: elke clue van elke golden fixture krijgt een zin met een hoofdletter vooraan en een punt aan het eind (T-2)", () => {
  for (const fixture of GOLDEN_NAMES) {
    const puzzle = goldenPuzzle(fixture);
    const sentences = [
      ...puzzle.persons.flatMap((person) => person.clues.map((clue) => clueSentence(clue, person.name, puzzle))),
      ...puzzle.globalClues.map((clue) => clueSentence(clue, null, puzzle)),
    ];
    assert.ok(sentences.length >= puzzle.size, fixture);
    for (const sentence of sentences) {
      assert.match(sentence, /^[A-Z][^.]*\.$/, `${fixture}: ${sentence}`);
    }
  }
});

// ---------------------------------------------------------------------------
// T-1, T-2, T-4, T-5: elke rij van de vertaaltabel, positief en ontkend
// ---------------------------------------------------------------------------

interface TableRow {
  /** Het T-ID dat de niet-ontkende zin vooral bewijst; de ontkende zin bewijst T-2. */
  rule: string;
  clue: UncheckedClue;
  /** `null` voor een globale clue. */
  owner: string | null;
  sentence: string;
  /** De ontkende zin; ontbreekt bij een type zonder ontkende vorm. */
  negated?: string;
}

function personRow(rule: string, clue: UncheckedClue, sentence: string, negated: string): TableRow {
  return { rule, clue, owner: BAS, sentence, negated };
}

function globalRow(rule: string, clue: UncheckedClue, sentence: string, negated: string): TableRow {
  return { rule, clue, owner: null, sentence, negated };
}

/** Elk objecttype met zijn Nederlandse naam (R-OBJ-CAT), voor "Stond naast een {object}." */
const objectNames: Array<[type: string, name: string]> = [
  ["chair", "stoel"],
  ["armchair", "fauteuil"],
  ["sofa", "bank"],
  ["stool", "kruk"],
  ["bed", "bed"],
  ["rug", "tapijt"],
  ["puddle", "plas"],
  ["table", "tafel"],
  ["plant", "plant"],
  ["cactus", "cactus"],
  ["cabinet", "kast"],
  ["bookshelf", "boekenplank"],
  ["tv", "tv"],
  ["piano", "piano"],
  ["fireplace", "haard"],
  ["statue", "standbeeld"],
  ["barrel", "ton"],
  ["desk", "bureau"],
];

const tableRows: TableRow[] = [
  personRow("T-4", { type: "C-ROOM", room: "keuken" }, "Was in de Keuken.", "Was niet in de Keuken."),
  personRow("T-4", { type: "C-ROOM", room: "atelier" }, "Was in het Atelier.", "Was niet in het Atelier."),

  personRow("T-5", { type: "C-ON", object: "chair" }, "Zat op een stoel.", "Zat niet op een stoel."),
  personRow("T-5", { type: "C-ON", object: "armchair" }, "Zat in een fauteuil.", "Zat niet in een fauteuil."),
  personRow("T-5", { type: "C-ON", object: "sofa" }, "Zat op een bank.", "Zat niet op een bank."),
  personRow("T-5", { type: "C-ON", object: "stool" }, "Zat op een kruk.", "Zat niet op een kruk."),
  personRow("T-5", { type: "C-ON", object: "bed" }, "Lag in een bed.", "Lag niet in een bed."),
  personRow("T-5", { type: "C-ON", object: "rug" }, "Stond op een tapijt.", "Stond niet op een tapijt."),
  personRow("T-5", { type: "C-ON", object: "puddle" }, "Stond in een plas.", "Stond niet in een plas."),

  ...objectNames.map(([object, name]) =>
    personRow("T-5", { type: "C-BESIDE", object }, `Stond naast een ${name}.`, `Stond niet naast een ${name}.`),
  ),

  personRow("T-6", { type: "C-ROW", k: 0 }, "Stond in de bovenste rij.", "Stond niet in de bovenste rij."),
  personRow("T-6", { type: "C-ROW", k: 5 }, "Stond in de onderste rij.", "Stond niet in de onderste rij."),
  personRow("T-6", { type: "C-ROW", k: 2 }, "Stond in de derde rij.", "Stond niet in de derde rij."),
  personRow("T-6", { type: "C-COL", k: 0 }, "Stond in de linkerkolom.", "Stond niet in de linkerkolom."),
  personRow("T-6", { type: "C-COL", k: 5 }, "Stond in de rechterkolom.", "Stond niet in de rechterkolom."),
  personRow("T-6", { type: "C-COL", k: 3 }, "Stond in de vierde kolom.", "Stond niet in de vierde kolom."),

  personRow("T-1", { type: "C-ROOM-CORNER" }, "Stond in een hoek van de kamer.", "Stond niet in een hoek van de kamer."),
  personRow("T-1", { type: "C-ALONE" }, "Was alleen.", "Was niet alleen."),
  personRow("T-3", { type: "C-WITH", person: "Anna" }, "Was samen met Anna.", "Was niet samen met Anna."),
  personRow("T-3", { type: "C-ALONE-WITH", person: "Anna" }, "Was alleen met Anna.", "Was niet alleen met Anna."),
  personRow("T-1", { type: "C-WITH-GENDER", gender: "m" }, "Was samen met een man.", "Was niet samen met een man."),
  personRow("T-1", { type: "C-WITH-GENDER", gender: "v" }, "Was samen met een vrouw.", "Was niet samen met een vrouw."),

  personRow("T-3", { type: "C-DIR", direction: "boven", person: "Anna" }, "Stond boven Anna.", "Stond niet boven Anna."),
  personRow("T-3", { type: "C-DIR", direction: "onder", person: "Anna" }, "Stond onder Anna.", "Stond niet onder Anna."),
  personRow("T-3", { type: "C-DIR", direction: "links", person: "Anna" }, "Stond links van Anna.", "Stond niet links van Anna."),
  personRow("T-3", { type: "C-DIR", direction: "rechts", person: "Anna" }, "Stond rechts van Anna.", "Stond niet rechts van Anna."),

  personRow(
    "T-7",
    { type: "C-OFFSET", direction: "boven", person: "Anna", k: 2 },
    "Stond precies twee rijen boven Anna.",
    "Stond niet precies twee rijen boven Anna.",
  ),
  personRow(
    "T-7",
    { type: "C-OFFSET", direction: "onder", person: "Anna", k: 2 },
    "Stond precies twee rijen onder Anna.",
    "Stond niet precies twee rijen onder Anna.",
  ),
  personRow(
    "T-7",
    { type: "C-OFFSET", direction: "links", person: "Anna", k: 2 },
    "Stond precies twee kolommen links van Anna.",
    "Stond niet precies twee kolommen links van Anna.",
  ),
  personRow(
    "T-7",
    { type: "C-OFFSET", direction: "rechts", person: "Anna", k: 2 },
    "Stond precies twee kolommen rechts van Anna.",
    "Stond niet precies twee kolommen rechts van Anna.",
  ),
  personRow(
    "T-7",
    { type: "C-OFFSET", direction: "boven", person: "Anna", k: 1 },
    "Stond precies één rij boven Anna.",
    "Stond niet precies één rij boven Anna.",
  ),
  personRow(
    "T-7",
    { type: "C-OFFSET", direction: "onder", person: "Anna", k: 1 },
    "Stond precies één rij onder Anna.",
    "Stond niet precies één rij onder Anna.",
  ),
  personRow(
    "T-7",
    { type: "C-OFFSET", direction: "links", person: "Anna", k: 1 },
    "Stond precies één kolom links van Anna.",
    "Stond niet precies één kolom links van Anna.",
  ),
  personRow(
    "T-7",
    { type: "C-OFFSET", direction: "rechts", person: "Anna", k: 1 },
    "Stond precies één kolom rechts van Anna.",
    "Stond niet precies één kolom rechts van Anna.",
  ),

  globalRow("T-7", { type: "G-COUNT-ROOM", room: "garage", k: 0 }, "Er was niemand in de Garage.", "Er was minstens één persoon in de Garage."),
  globalRow(
    "T-7",
    { type: "G-COUNT-ROOM", room: "bar", k: 1 },
    "Er was precies één persoon in de Bar.",
    "Er was niet precies één persoon in de Bar.",
  ),
  globalRow(
    "T-7",
    { type: "G-COUNT-ROOM", room: "bar", k: 2 },
    "Er waren precies twee mensen in de Bar.",
    "Er waren niet precies twee mensen in de Bar.",
  ),
  globalRow(
    "T-7",
    { type: "G-COUNT-ROOM", room: "bar", k: 3 },
    "Er waren precies drie mensen in de Bar.",
    "Er waren niet precies drie mensen in de Bar.",
  ),
  globalRow(
    "T-7",
    { type: "G-COUNT-ROOM", room: "atelier", k: 4 },
    "Er waren precies vier mensen in het Atelier.",
    "Er waren niet precies vier mensen in het Atelier.",
  ),
  globalRow("T-4", { type: "G-EMPTY-ROOM", room: "garage" }, "Niemand was in de Garage.", "Er was iemand in de Garage."),
  globalRow("T-4", { type: "G-EMPTY-ROOM", room: "atelier" }, "Niemand was in het Atelier.", "Er was iemand in het Atelier."),

  { rule: "T-2", clue: { type: "G-NO-EMPTY" }, owner: null, sentence: "Er was geen lege kamer." },
  { rule: "T-1", clue: { type: "R-KILL-1" }, owner: "Eva", sentence: "Was alleen met de moordenaar." },
];

for (const { rule, clue, owner, sentence, negated } of tableRows) {
  test(`${rule}: ${describe(clue)} is "${sentence}"`, () => {
    assert.equal(clueSentence(clue, owner, testPuzzle()), sentence);
    assert.equal(clueSentence({ ...clue, negated: false }, owner, testPuzzle()), sentence, "negated: false is de gewone vorm");
  });
  if (negated !== undefined) {
    test(`T-2: ${describe({ ...clue, negated: true })} is "${negated}"`, () => {
      assert.equal(clueSentence({ ...clue, negated: true }, owner, testPuzzle()), negated);
    });
  }
}

test('T-2: bij elke ontkende clue van een persoon staat "niet" direct na de persoonsvorm, het eerste woord', () => {
  const rows = tableRows.filter((row) => row.owner !== null && row.negated !== undefined);
  assert.ok(rows.length > 40);
  for (const { clue, owner, sentence } of rows) {
    const [verb, ...rest] = sentence.split(" ");
    assert.equal(clueSentence({ ...clue, negated: true }, owner, testPuzzle()), [verb, "niet", ...rest].join(" "));
  }
});

test("T-2: een clue van een persoon noemt zijn eigen persoon niet; een globale clue heeft een eigen onderwerp", () => {
  for (const { clue, owner, sentence } of tableRows) {
    const actual = clueSentence(clue, owner, testPuzzle());
    if (owner === null) {
      assert.match(actual, /^(Er|Niemand) /, sentence);
    } else {
      assert.match(actual, /^(Was|Zat|Lag|Stond) /, sentence);
      assert.equal(actual.includes(owner), false, sentence);
    }
  }
});

test("T-5: de tabel in deze test heeft een C-ON-rij voor elk bezetbaar type uit de catalogus en een C-BESIDE-rij voor elk type", () => {
  const on = tableRows.filter((row) => row.clue.type === "C-ON").map((row) => row.clue.object);
  const beside = tableRows.filter((row) => row.clue.type === "C-BESIDE").map((row) => row.clue.object);
  const types = Object.keys(OBJECT_CATALOG).filter(isObjectType);
  assert.equal(types.length, 18);
  assert.deepEqual([...on].sort(), types.filter(isOccupiable).sort());
  assert.deepEqual([...beside].sort(), [...types].sort());
});

// ---------------------------------------------------------------------------
// T-6, T-7: rij en kolom aan de randen en daartussen
// ---------------------------------------------------------------------------

const edgeCases: Array<{ size: number; clue: UncheckedClue; sentence: string }> = [
  { size: 6, clue: { type: "C-ROW", k: 0 }, sentence: "Stond in de bovenste rij." },
  { size: 6, clue: { type: "C-ROW", k: 1 }, sentence: "Stond in de tweede rij." },
  { size: 6, clue: { type: "C-ROW", k: 4 }, sentence: "Stond in de vijfde rij." },
  { size: 6, clue: { type: "C-ROW", k: 5 }, sentence: "Stond in de onderste rij." },
  { size: 4, clue: { type: "C-ROW", k: 3 }, sentence: "Stond in de onderste rij." },
  { size: 4, clue: { type: "C-ROW", k: 2 }, sentence: "Stond in de derde rij." },
  { size: 2, clue: { type: "C-ROW", k: 0 }, sentence: "Stond in de bovenste rij." },
  { size: 2, clue: { type: "C-ROW", k: 1 }, sentence: "Stond in de onderste rij." },
  { size: 6, clue: { type: "C-COL", k: 0 }, sentence: "Stond in de linkerkolom." },
  { size: 6, clue: { type: "C-COL", k: 0, negated: true }, sentence: "Stond niet in de linkerkolom." },
  { size: 6, clue: { type: "C-COL", k: 2 }, sentence: "Stond in de derde kolom." },
  { size: 6, clue: { type: "C-COL", k: 5 }, sentence: "Stond in de rechterkolom." },
  { size: 4, clue: { type: "C-COL", k: 3 }, sentence: "Stond in de rechterkolom." },
  { size: 2, clue: { type: "C-COL", k: 0 }, sentence: "Stond in de linkerkolom." },
  { size: 2, clue: { type: "C-COL", k: 1 }, sentence: "Stond in de rechterkolom." },
  { size: 22, clue: { type: "C-ROW", k: 19 }, sentence: "Stond in de twintigste rij." },
  { size: 22, clue: { type: "C-ROW", k: 20 }, sentence: "Stond in de 21e rij." },
  { size: 22, clue: { type: "C-ROW", k: 21 }, sentence: "Stond in de onderste rij." },
  { size: 22, clue: { type: "C-COL", k: 19 }, sentence: "Stond in de twintigste kolom." },
  { size: 22, clue: { type: "C-COL", k: 20, negated: true }, sentence: "Stond niet in de 21e kolom." },
  { size: 22, clue: { type: "C-COL", k: 21 }, sentence: "Stond in de rechterkolom." },
];

for (const { size, clue, sentence } of edgeCases) {
  test(`T-6: bij N = ${size} is ${describe(clue)} "${sentence}"`, () => {
    assert.equal(clueSentence(clue, BAS, testPuzzle(size)), sentence);
  });
}

test("T-6: bij N = 6 heten de rijen en kolommen 1-gebaseerd van boven en van links, met de randen in woorden", () => {
  const puzzle = testPuzzle();
  const row = (k: number): string => clueSentence({ type: "C-ROW", k }, BAS, puzzle);
  const col = (k: number): string => clueSentence({ type: "C-COL", k }, BAS, puzzle);
  assert.deepEqual([0, 1, 2, 3, 4, 5].map(row), [
    "Stond in de bovenste rij.",
    "Stond in de tweede rij.",
    "Stond in de derde rij.",
    "Stond in de vierde rij.",
    "Stond in de vijfde rij.",
    "Stond in de onderste rij.",
  ]);
  assert.deepEqual([0, 1, 2, 3, 4, 5].map(col), [
    "Stond in de linkerkolom.",
    "Stond in de tweede kolom.",
    "Stond in de derde kolom.",
    "Stond in de vierde kolom.",
    "Stond in de vijfde kolom.",
    "Stond in de rechterkolom.",
  ]);
});

// ---------------------------------------------------------------------------
// T-7: telwoorden, cijfers en enkelvoud of meervoud
// ---------------------------------------------------------------------------

const numberCases: Array<{ size: number; clue: UncheckedClue; owner: string | null; sentence: string }> = [
  { size: 6, clue: { type: "C-OFFSET", direction: "onder", person: "Anna", k: 1 }, owner: BAS, sentence: "Stond precies één rij onder Anna." },
  {
    size: 6,
    clue: { type: "C-OFFSET", direction: "links", person: "Anna", k: 2 },
    owner: BAS,
    sentence: "Stond precies twee kolommen links van Anna.",
  },
  {
    size: 6,
    clue: { type: "C-OFFSET", direction: "rechts", person: "Anna", k: 1 },
    owner: BAS,
    sentence: "Stond precies één kolom rechts van Anna.",
  },
  {
    size: 6,
    clue: { type: "C-OFFSET", direction: "boven", person: "Anna", k: 5 },
    owner: BAS,
    sentence: "Stond precies vijf rijen boven Anna.",
  },
  { size: 6, clue: { type: "G-COUNT-ROOM", room: "bar", k: 2 }, owner: null, sentence: "Er waren precies twee mensen in de Bar." },
  {
    size: 22,
    clue: { type: "C-OFFSET", direction: "boven", person: "Anna", k: 20 },
    owner: BAS,
    sentence: "Stond precies twintig rijen boven Anna.",
  },
  {
    size: 22,
    clue: { type: "C-OFFSET", direction: "boven", person: "Anna", k: 21 },
    owner: BAS,
    sentence: "Stond precies 21 rijen boven Anna.",
  },
  {
    size: 22,
    clue: { type: "C-OFFSET", direction: "links", person: "Anna", k: 21, negated: true },
    owner: BAS,
    sentence: "Stond niet precies 21 kolommen links van Anna.",
  },
  { size: 22, clue: { type: "G-COUNT-ROOM", room: "bar", k: 20 }, owner: null, sentence: "Er waren precies twintig mensen in de Bar." },
  { size: 23, clue: { type: "G-COUNT-ROOM", room: "bar", k: 21 }, owner: null, sentence: "Er waren precies 21 mensen in de Bar." },
];

for (const { size, clue, owner, sentence } of numberCases) {
  test(`T-7: bij N = ${size} is ${describe(clue)} "${sentence}"`, () => {
    assert.equal(clueSentence(clue, owner, testPuzzle(size)), sentence);
  });
}

// De telwoorden en rangtelwoorden van T-7, uitgeschreven uit de spec.
const numberWords = [
  "één", "twee", "drie", "vier", "vijf", "zes", "zeven", "acht", "negen", "tien",
  "elf", "twaalf", "dertien", "veertien", "vijftien", "zestien", "zeventien", "achttien", "negentien", "twintig",
];
const ordinalWords = [
  "eerste", "tweede", "derde", "vierde", "vijfde", "zesde", "zevende", "achtste", "negende", "tiende",
  "elfde", "twaalfde", "dertiende", "veertiende", "vijftiende", "zestiende", "zeventiende", "achttiende", "negentiende", "twintigste",
];

test("T-7: numberWord geeft één tot en met twintig in letters en daarboven cijfers", () => {
  assert.equal(numberWords.length, 20);
  assert.deepEqual(
    numberWords.map((_, index) => numberWord(index + 1)),
    numberWords,
  );
  assert.equal(numberWord(21), "21");
  assert.equal(numberWord(22), "22");
  assert.equal(numberWord(100), "100");
});

test("T-7: ordinalWord geeft eerste tot en met twintigste in letters en daarboven cijfers met een e", () => {
  assert.equal(ordinalWords.length, 20);
  assert.deepEqual(
    ordinalWords.map((_, index) => ordinalWord(index + 1)),
    ordinalWords,
  );
  assert.equal(ordinalWord(21), "21e");
  assert.equal(ordinalWord(22), "22e");
  assert.equal(ordinalWord(100), "100e");
});

// ---------------------------------------------------------------------------
// T-3: een persoon heet zoals in zijn veld name, ook het slachtoffer
// ---------------------------------------------------------------------------

test('T-3: het slachtoffer heet bij naam: C-DIR boven Eva van Joost in feest-6x6 is "Stond boven Eva."', () => {
  const puzzle = goldenPuzzle("feest-6x6");
  assert.equal(puzzle.persons.find((person) => person.role === "victim")?.name, "Eva");
  assert.equal(clueSentence({ type: "C-DIR", direction: "boven", person: "Eva" }, "Joost", puzzle), "Stond boven Eva.");
  assert.equal(
    clueSentence({ type: "C-OFFSET", direction: "links", person: "Eva", k: 2, negated: true }, "Joost", puzzle),
    "Stond niet precies twee kolommen links van Eva.",
  );
});

test("T-3: een naam buiten de namenlijst staat onveranderd in de zin", () => {
  const puzzle = testPuzzle();
  puzzle.persons[1]!.name = "de heer van 't Hof";
  assert.equal(clueSentence({ type: "C-WITH", person: "de heer van 't Hof" }, BAS, puzzle), "Was samen met de heer van 't Hof.");
});

// ---------------------------------------------------------------------------
// T-9, R-CLUE-2: verschillende clues geven verschillende zinnen
// ---------------------------------------------------------------------------

/**
 * Alle goedgevormde clues die bij `owner` (of globaal, bij `null`) op de puzzel mogelijk zijn:
 * elk type, elke parameter binnen R-CLUE-8, positief en ontkend. Hier uitgeschreven uit §4.2,
 * §6.5 en R-CLUE-8, niet afgeleid uit de code.
 */
function allClues(puzzle: Puzzle, owner: string | null): UncheckedClue[] {
  const n = puzzle.size;
  const range = (from: number, to: number): number[] => Array.from({ length: to - from + 1 }, (_, index) => from + index);
  const rooms = puzzle.rooms.map((room) => room.id);
  const both = (clues: UncheckedClue[]): UncheckedClue[] => clues.flatMap((clue) => [clue, { ...clue, negated: true }]);

  if (owner === null) {
    return [
      ...both(rooms.flatMap((room) => range(0, Math.max(2, n - 2)).map((k) => ({ type: "G-COUNT-ROOM", room, k })))),
      ...both(rooms.map((room) => ({ type: "G-EMPTY-ROOM", room }))),
      { type: "G-NO-EMPTY" },
    ];
  }
  if (puzzle.persons.find((person) => person.name === owner)?.role === "victim") {
    return [{ type: "R-KILL-1" }];
  }
  const others = puzzle.persons.map((person) => person.name).filter((name) => name !== owner);
  const directions = ["boven", "onder", "links", "rechts"];
  return both([
    ...rooms.map((room) => ({ type: "C-ROOM", room })),
    ...["chair", "armchair", "sofa", "stool", "bed", "rug", "puddle"].map((object) => ({ type: "C-ON", object })),
    ...objectNames.map(([object]) => ({ type: "C-BESIDE", object })),
    ...range(0, n - 1).map((k) => ({ type: "C-ROW", k })),
    ...range(0, n - 1).map((k) => ({ type: "C-COL", k })),
    { type: "C-ROOM-CORNER" },
    { type: "C-ALONE" },
    ...others.map((person) => ({ type: "C-WITH", person })),
    ...others.map((person) => ({ type: "C-ALONE-WITH", person })),
    ...["m", "v"].map((gender) => ({ type: "C-WITH-GENDER", gender })),
    ...directions.flatMap((direction) => others.map((person) => ({ type: "C-DIR", direction, person }))),
    ...directions.flatMap((direction) =>
      others.flatMap((person) => range(1, n - 1).map((k) => ({ type: "C-OFFSET", direction, person, k }))),
    ),
  ]);
}

/** Een clue als sleutel: type, negated en parameters in een vaste volgorde; een ontbrekende negated is false (T-9). */
function clueKey(clue: UncheckedClue): string {
  const { type, negated, room, object, k, person, gender, direction } = clue;
  return JSON.stringify([type, negated === true, room, object, k, person, gender, direction]);
}

for (const fixture of ["testpuzzel", "landhuis-6x6", "tuinhuis-4x4"]) {
  test(`T-9: in ${fixture} geven alle goedgevormde clues, positief en ontkend, en R-KILL-1 elk een andere zin (R-CLUE-2)`, () => {
    const puzzle = fixture === "testpuzzel" ? testPuzzle() : goldenPuzzle(fixture);
    const sentenceOf = new Map<string, string>();
    for (const owner of [...puzzle.persons.map((person) => person.name), null]) {
      for (const clue of allClues(puzzle, owner)) {
        const sentence = clueSentence(clue, owner, puzzle);
        const key = clueKey(clue);
        // Dezelfde clue bij een andere persoon geeft dezelfde zin: de zin heeft geen onderwerp (T-2).
        assert.equal(sentenceOf.get(key) ?? sentence, sentence, key);
        sentenceOf.set(key, sentence);
      }
    }
    const n = puzzle.size;
    const persons = puzzle.persons.length;
    const perPersonTypes = 2 * (puzzle.rooms.length + 7 + 18 + n + n + 1 + 1 + 2);
    const relations = 2 * persons * (1 + 1 + 4 + 4 * (n - 1));
    const globals = 2 * puzzle.rooms.length * (Math.max(2, n - 2) + 1) + 2 * puzzle.rooms.length + 1;
    assert.equal(sentenceOf.size, perPersonTypes + relations + globals + 1, "het aantal verschillende clues");
    assert.equal(new Set(sentenceOf.values()).size, sentenceOf.size, "geen zin komt twee keer voor");
  });
}

test('T-9: een C-ALONE zonder negated en een C-ALONE met negated false geven allebei "Was alleen."', () => {
  assert.equal(clueSentence({ type: "C-ALONE" }, BAS, testPuzzle()), "Was alleen.");
  assert.equal(clueSentence({ type: "C-ALONE", negated: false }, BAS, testPuzzle()), "Was alleen.");
});

test("T-9: G-COUNT-ROOM met k = 0 en G-EMPTY-ROOM hebben elk een eigen zin, ook ontkend", () => {
  const puzzle = testPuzzle();
  const count: UncheckedClue = { type: "G-COUNT-ROOM", room: "garage", k: 0 };
  const empty: UncheckedClue = { type: "G-EMPTY-ROOM", room: "garage" };
  assert.equal(clueSentence(count, null, puzzle), "Er was niemand in de Garage.");
  assert.equal(clueSentence(empty, null, puzzle), "Niemand was in de Garage.");
  assert.equal(clueSentence({ ...count, negated: true }, null, puzzle), "Er was minstens één persoon in de Garage.");
  assert.equal(clueSentence({ ...empty, negated: true }, null, puzzle), "Er was iemand in de Garage.");
});

// ---------------------------------------------------------------------------
// T-4: een kamer heet {lidwoord} {naam}; buiten de kamerlijst is er geen zin
// ---------------------------------------------------------------------------

// Kamerlijst v1 uit spec §2.5, met het lidwoord.
const deRooms = [
  "Woonkamer", "Keuken", "Eetkamer", "Slaapkamer", "Badkamer", "Hal", "Bibliotheek", "Speelkamer", "Kelder",
  "Wijnkelder", "Serre", "Garage", "Werkkamer", "Logeerkamer", "Bar", "Biljartkamer", "Balzaal",
];
const hetRooms = ["Kantoor", "Atelier", "Washok"];

test('T-4: roomPhrase geeft elke kamer uit de kamerlijst met zijn lidwoord en de naam met hoofdletter: "de Keuken", "het Atelier"', () => {
  assert.equal(roomPhrase(testPuzzle(), "keuken"), "de Keuken");
  assert.equal(roomPhrase(testPuzzle(), "atelier"), "het Atelier");
  assert.equal(deRooms.length, 17);
  for (const name of deRooms) {
    assert.equal(roomPhrase(puzzleWithRoom(name), "z"), `de ${name}`);
  }
  for (const name of hetRooms) {
    assert.equal(roomPhrase(puzzleWithRoom(name), "z"), `het ${name}`);
  }
});

test("T-4: de zin gebruikt de naam van de kamer en niet het id", () => {
  const puzzle = puzzleWithRoom("Wijnkelder");
  assert.equal(clueSentence({ type: "C-ROOM", room: "z" }, BAS, puzzle), "Was in de Wijnkelder.");
  assert.equal(clueSentence({ type: "G-EMPTY-ROOM", room: "z", negated: true }, null, puzzle), "Er was iemand in de Wijnkelder.");
});

const outsideList: Array<{ name: string; clue: UncheckedClue; owner: string | null }> = [
  { name: "Zolder", clue: { type: "C-ROOM", room: "z" }, owner: BAS },
  { name: "Zolder", clue: { type: "C-ROOM", room: "z", negated: true }, owner: BAS },
  { name: "Zolder", clue: { type: "G-EMPTY-ROOM", room: "z" }, owner: null },
  { name: "Zolder", clue: { type: "G-EMPTY-ROOM", room: "z", negated: true }, owner: null },
  { name: "Zolder", clue: { type: "G-COUNT-ROOM", room: "z", k: 2 }, owner: null },
  { name: "keuken", clue: { type: "C-ROOM", room: "z" }, owner: BAS },
  { name: "KEUKEN", clue: { type: "C-ROOM", room: "z" }, owner: BAS },
  { name: "de Keuken", clue: { type: "C-ROOM", room: "z" }, owner: BAS },
];

for (const { name, clue, owner } of outsideList) {
  test(`T-4: een kamer met de naam "${name}" staat niet in de kamerlijst: ${describe(clue)} geeft een fout met regel-ID T-4 en geen zin`, () => {
    const error = sentenceError(clue, owner, puzzleWithRoom(name));
    assert.equal(error.ruleId, "T-4");
    assert.match(error.message, /T-4/);
    assert.ok(error.message.includes(name), "de melding noemt de naam van de kamer");
  });
}

test('T-4: roomPhrase gooit een fout met regel-ID T-4 bij een kamer buiten de kamerlijst, ook bij "keuken" met kleine letter', () => {
  for (const name of ["Zolder", "keuken", "Salon"]) {
    assert.throws(
      () => roomPhrase(puzzleWithRoom(name), "z"),
      (error) => error instanceof ClueSentenceError && error.ruleId === "T-4",
      name,
    );
  }
});

test("T-8: roomPhrase gooit een fout met regel-ID V-CLUE-WELLFORMED bij een kamer-id dat de puzzel niet heeft", () => {
  for (const id of ["zolder", "Keuken", ""]) {
    assert.throws(
      () => roomPhrase(testPuzzle(), id),
      (error) => error instanceof ClueSentenceError && error.ruleId === "V-CLUE-WELLFORMED",
      id,
    );
  }
});

test("T-4: een clue die geen kamer noemt, krijgt zijn zin ook in een puzzel met een kamer buiten de kamerlijst", () => {
  const puzzle = puzzleWithRoom("Zolder");
  assert.equal(clueSentence({ type: "C-ALONE" }, BAS, puzzle), "Was alleen.");
  assert.equal(clueSentence({ type: "C-ROOM", room: "keuken" }, BAS, puzzle), "Was in de Keuken.");
  assert.equal(clueSentence({ type: "G-NO-EMPTY" }, null, puzzle), "Er was geen lege kamer.");
});

// ---------------------------------------------------------------------------
// T-8: een clue die niet goedgevormd is (V-CLUE-WELLFORMED), krijgt geen zin
// ---------------------------------------------------------------------------

const malformed: Array<{ rule: string; name: string; clue: object; owner: string | null }> = [
  { rule: "R-CLUE-3", name: "C-ON table", clue: { type: "C-ON", object: "table" }, owner: "Femke" },
  { rule: "R-CLUE-6", name: "C-ON table, ontkend", clue: { type: "C-ON", object: "table", negated: true }, owner: "Femke" },
  { rule: "R-CLUE-8", name: "C-ROW k = 6", clue: { type: "C-ROW", k: 6 }, owner: "Ruben" },
  { rule: "R-CLUE-8", name: "C-COL k = -1", clue: { type: "C-COL", k: -1 }, owner: "Ruben" },
  {
    rule: "R-CLUE-8",
    name: "C-OFFSET boven Tess, k = 0",
    clue: { type: "C-OFFSET", direction: "boven", person: "Tess", k: 0 },
    owner: "Ruben",
  },
  {
    rule: "R-CLUE-8",
    name: "C-OFFSET boven Tess, k = 6, ontkend",
    clue: { type: "C-OFFSET", direction: "boven", person: "Tess", k: 6, negated: true },
    owner: "Ruben",
  },
  { rule: "R-CLUE-8", name: "G-COUNT-ROOM bar, k = 5", clue: { type: "G-COUNT-ROOM", room: "bar", k: 5 }, owner: null },
  { rule: "R-CLUE-5", name: "C-WITH Ruben", clue: { type: "C-WITH", person: "Ruben" }, owner: "Ruben" },
  {
    rule: "R-CLUE-5",
    name: "C-DIR boven Ruben, ontkend",
    clue: { type: "C-DIR", direction: "boven", person: "Ruben", negated: true },
    owner: "Ruben",
  },
  { rule: "V-CLUE-WELLFORMED", name: 'C-WITH "Zoë" (geen persoon)', clue: { type: "C-WITH", person: "Zoë" }, owner: "Ruben" },
  { rule: "V-CLUE-WELLFORMED", name: 'C-ROOM "zolder" (geen kamer-id)', clue: { type: "C-ROOM", room: "zolder" }, owner: "Ruben" },
  {
    rule: "V-CLUE-WELLFORMED",
    name: 'C-BESIDE "window" (niet in de catalogus)',
    clue: { type: "C-BESIDE", object: "window" },
    owner: "Ruben",
  },
  { rule: "V-CLUE-WELLFORMED", name: 'C-ON "kruk" (Nederlands, geen identifier)', clue: { type: "C-ON", object: "kruk" }, owner: "Ruben" },
  { rule: "V-CLUE-WELLFORMED", name: "C-ROW zonder k", clue: { type: "C-ROW" }, owner: "Ruben" },
  { rule: "V-CLUE-WELLFORMED", name: 'C-ROW met k = "4" (tekst)', clue: { type: "C-ROW", k: "4" }, owner: "Ruben" },
  { rule: "V-CLUE-WELLFORMED", name: "C-ROW met k = 1.5", clue: { type: "C-ROW", k: 1.5 }, owner: "Ruben" },
  { rule: "V-CLUE-WELLFORMED", name: 'C-WITH-GENDER met gender "x"', clue: { type: "C-WITH-GENDER", gender: "x" }, owner: "Ruben" },
  {
    rule: "V-CLUE-WELLFORMED",
    name: 'C-DIR met richting "noord"',
    clue: { type: "C-DIR", direction: "noord", person: "Tess" },
    owner: "Ruben",
  },
  { rule: "V-CLUE-WELLFORMED", name: 'type "C-HAT"', clue: { type: "C-HAT" }, owner: "Ruben" },
  { rule: "V-CLUE-WELLFORMED", name: "G-NO-EMPTY, negated true", clue: { type: "G-NO-EMPTY", negated: true }, owner: null },
  { rule: "V-CLUE-WELLFORMED", name: "R-KILL-1, negated true", clue: { type: "R-KILL-1", negated: true }, owner: "Eva" },
];

for (const { rule, name, clue, owner } of malformed) {
  test(`${rule}: ${name} bij ${owner ?? "de puzzel (globaal)"} in feest-6x6 geeft een fout met regel-ID ${rule} en geen zin (T-8)`, () => {
    const error = sentenceError(clue as UncheckedClue, owner, goldenPuzzle("feest-6x6"));
    assert.equal(error.ruleId, rule);
    assert.ok(error.message.startsWith(`${rule}: `), error.message);
    assert.equal(error.name, "ClueSentenceError");
  });
}

test("T-8: schendt een clue twee regels, dan draagt de fout het regel-ID van een van beide en noemt de melding ze allebei", () => {
  const clue: UncheckedClue = { type: "C-OFFSET", direction: "boven", person: "Ruben", k: 0 };
  const error = sentenceError(clue, "Ruben", goldenPuzzle("feest-6x6"));
  assert.ok(["R-CLUE-5", "R-CLUE-8"].includes(error.ruleId), error.ruleId);
  assert.match(error.message, /R-CLUE-5/);
  assert.match(error.message, /R-CLUE-8/);
});

test("T-8: een clue naar een onbekend kamer-id faalt op V-CLUE-WELLFORMED en niet op T-4, ook in een puzzel met een kamer buiten de kamerlijst", () => {
  const error = sentenceError({ type: "C-ROOM", room: "zolder" }, BAS, puzzleWithRoom("Zolder"));
  assert.equal(error.ruleId, "V-CLUE-WELLFORMED");
});

test("T-8: een clue die alleen V-CLUE-NO-REVEAL, R-CLUE-9 of R-CLUE-7 schendt, is goedgevormd en krijgt wel een zin", () => {
  const puzzle = goldenPuzzle("feest-6x6");
  // V-CLUE-NO-REVEAL: C-WITH en C-ALONE-WITH noemen het slachtoffer Eva.
  assert.equal(clueSentence({ type: "C-WITH", person: "Eva" }, "Joost", puzzle), "Was samen met Eva.");
  assert.equal(clueSentence({ type: "C-ALONE-WITH", person: "Eva", negated: true }, "Joost", puzzle), "Was niet alleen met Eva.");
  // R-CLUE-9: behalve Noor is er in tuinhuis-4x4 maar één andere vrouw, het slachtoffer Emma.
  const small = goldenPuzzle("tuinhuis-4x4");
  assert.equal(small.persons.filter((person) => person.gender === "v" && person.name !== "Noor").length, 1);
  assert.equal(clueSentence({ type: "C-WITH-GENDER", gender: "v" }, "Noor", small), "Was samen met een vrouw.");
  // R-CLUE-7: een C-clue zonder eigenaar en een G-clue bij een persoon staan op de verkeerde plek.
  assert.equal(clueSentence({ type: "C-ALONE" }, null, puzzle), "Was alleen.");
  assert.equal(clueSentence({ type: "G-NO-EMPTY" }, "Joost", puzzle), "Er was geen lege kamer.");
});

test("R-CLUE-5: dezelfde clue is bij een andere eigenaar goedgevormd en krijgt daar zijn zin", () => {
  const puzzle = goldenPuzzle("feest-6x6");
  const clue: UncheckedClue = { type: "C-WITH", person: "Ruben" };
  assert.equal(sentenceError(clue, "Ruben", puzzle).ruleId, "R-CLUE-5");
  assert.equal(clueSentence(clue, "Tess", puzzle), "Was samen met Ruben.");
});

test("R-CLUE-8: het bereik volgt N: C-ROW met k = 4 heeft een zin bij N = 6 en geen bij N = 4", () => {
  assert.equal(clueSentence({ type: "C-ROW", k: 4 }, BAS, testPuzzle(6)), "Stond in de vijfde rij.");
  assert.equal(sentenceError({ type: "C-ROW", k: 4 }, BAS, testPuzzle(4)).ruleId, "R-CLUE-8");
});

// ---------------------------------------------------------------------------
// ALG
// ---------------------------------------------------------------------------

test("ALG: clueSentence wijzigt de clue en de puzzel niet, ook niet als ze een fout gooit", () => {
  const puzzle = goldenPuzzle("landhuis-6x6");
  const clues: Array<{ clue: UncheckedClue; owner: string | null }> = [
    { clue: { type: "C-ROOM", room: "hal", negated: true }, owner: "Julia" },
    { clue: { type: "C-OFFSET", direction: "boven", person: "Henk", k: 2 }, owner: "Julia" },
    { clue: { type: "G-COUNT-ROOM", room: "keuken", k: 1 }, owner: null },
    { clue: { type: "C-ON", object: "table" }, owner: "Julia" },
    { clue: { type: "C-HAT" }, owner: "Julia" },
  ];
  const before = structuredClone({ puzzle, clues });
  for (const { clue, owner } of clues) {
    try {
      clueSentence(clue, owner, puzzle);
    } catch (error) {
      assert.ok(error instanceof ClueSentenceError);
    }
  }
  assert.deepEqual({ puzzle, clues }, before);
});

test("ALG: clueSentence geeft voor dezelfde invoer twee keer dezelfde zin", () => {
  const puzzle = goldenPuzzle("atelier-6x6");
  const clue = puzzle.persons[0]!.clues[0]!;
  assert.equal(clueSentence(clue, puzzle.persons[0]!.name, puzzle), clueSentence(clue, puzzle.persons[0]!.name, puzzle));
});
