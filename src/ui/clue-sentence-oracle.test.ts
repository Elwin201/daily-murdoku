import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import type { UncheckedClue } from "../model/clue.js";
import type { Puzzle } from "../model/puzzle.js";
import { ClueSentenceError, clueSentence, numberWord, ordinalWord, roomPhrase } from "./clue-sentence.js";

/** De namen van alle golden fixtures in de map, zodat een nieuwe fixture vanzelf meedoet. `tsc` kopieert geen JSON naar dist/. */
const GOLDEN_NAMES: readonly string[] = readdirSync(new URL("../../src/fixtures/golden/", import.meta.url))
  .filter((file) => file.endsWith(".puzzle.json"))
  .map((file) => file.slice(0, -".puzzle.json".length))
  .sort();
// Vindt de test de map niet goed, dan zou elke lus hieronder leeg en dus groen zijn.
assert.ok(GOLDEN_NAMES.includes("landhuis-6x6"), `geen golden fixtures gevonden: ${JSON.stringify(GOLDEN_NAMES)}`);

/*
 * Een onafhankelijk orakel voor de clue-zinnen (spec §4.3, T-1 tot en met T-9).
 *
 * Dit bestand heeft een eigen, letterlijke kopie van de vertaaltabel en van de lijsten die de
 * zinnen gebruiken (kamerlijst, objectnamen, telwoorden). Het importeert niets uit de zinnencode
 * behalve de functies die het test. Een drift-guard controleert dat het orakel letterlijk uit de
 * spec komt, zodat een typfout in het orakel niet meeloopt met een typfout in de code.
 *
 * Alle willekeur (de mini-fuzz) gebruikt een eigen generator met een vaste seed.
 */

// ---------------------------------------------------------------------------
// Het orakel: gegevens, uitgeschreven uit de spec
// ---------------------------------------------------------------------------

const ROOMS_DE = [
  "Woonkamer", "Keuken", "Eetkamer", "Slaapkamer", "Badkamer", "Hal", "Bibliotheek", "Speelkamer", "Kelder",
  "Wijnkelder", "Serre", "Garage", "Werkkamer", "Logeerkamer", "Bar", "Biljartkamer", "Balzaal",
];
const ROOMS_HET = ["Kantoor", "Atelier", "Washok"];
const ALL_ROOMS = [...ROOMS_DE, ...ROOMS_HET];

const NAMES_M = [
  "Ben", "Bas", "Daan", "Sem", "Lucas", "Milan", "Thijs", "Ruben", "Jeroen", "Tim",
  "Lars", "Bram", "Koen", "Joost", "Pieter", "Wouter", "Henk", "Kees", "Frank", "Victor",
];
const NAMES_V = [
  "Anna", "Eva", "Emma", "Julia", "Sophie", "Lotte", "Sanne", "Fleur", "Iris", "Noor",
  "Lisa", "Femke", "Marieke", "Ingrid", "Petra", "Esther", "Karin", "Maud", "Tess", "Roos",
];

const OBJECT_DUTCH: Record<string, string> = {
  chair: "stoel", armchair: "fauteuil", sofa: "bank", stool: "kruk", bed: "bed", rug: "tapijt", puddle: "plas",
  table: "tafel", plant: "plant", cactus: "cactus", cabinet: "kast", bookshelf: "boekenplank", tv: "tv",
  piano: "piano", fireplace: "haard", statue: "standbeeld", barrel: "ton", desk: "bureau",
};
const OCCUPIABLE = ["chair", "armchair", "sofa", "stool", "bed", "rug", "puddle"];
const BLOCKING = ["table", "plant", "cactus", "cabinet", "bookshelf", "tv", "piano", "fireplace", "statue", "barrel", "desk"];

const NUMBERS = [
  "één", "twee", "drie", "vier", "vijf", "zes", "zeven", "acht", "negen", "tien",
  "elf", "twaalf", "dertien", "veertien", "vijftien", "zestien", "zeventien", "achttien", "negentien", "twintig",
];
const ORDINALS = [
  "eerste", "tweede", "derde", "vierde", "vijfde", "zesde", "zevende", "achtste", "negende", "tiende",
  "elfde", "twaalfde", "dertiende", "veertiende", "vijftiende", "zestiende", "zeventiende", "achttiende", "negentiende", "twintigste",
];

const oracleNumber = (k: number): string => NUMBERS[k - 1] ?? String(k);
const oracleOrdinal = (k: number): string => ORDINALS[k - 1] ?? `${k}e`;
const oracleRoom = (name: string): string => `${ROOMS_HET.includes(name) ? "het" : "de"} ${name}`;

type Pair = readonly [positive: string, negated: string];

/** De vertaaltabel van §4.3, zin voor zin; `{...}` zijn de plaatsaanduidingen van de spec. */
const ON_TEMPLATES: Record<string, Pair> = {
  chair: ["Zat op een stoel.", "Zat niet op een stoel."],
  armchair: ["Zat in een fauteuil.", "Zat niet in een fauteuil."],
  sofa: ["Zat op een bank.", "Zat niet op een bank."],
  stool: ["Zat op een kruk.", "Zat niet op een kruk."],
  bed: ["Lag in een bed.", "Lag niet in een bed."],
  rug: ["Stond op een tapijt.", "Stond niet op een tapijt."],
  puddle: ["Stond in een plas.", "Stond niet in een plas."],
};
const DIR_TEMPLATES: Record<string, Pair> = {
  boven: ["Stond boven {q}.", "Stond niet boven {q}."],
  onder: ["Stond onder {q}.", "Stond niet onder {q}."],
  links: ["Stond links van {q}.", "Stond niet links van {q}."],
  rechts: ["Stond rechts van {q}.", "Stond niet rechts van {q}."],
};
const OFFSET_TEMPLATES: Record<string, Pair> = {
  boven: ["Stond precies {telwoord(k)} {rijen} boven {q}.", "Stond niet precies {telwoord(k)} {rijen} boven {q}."],
  onder: ["Stond precies {telwoord(k)} {rijen} onder {q}.", "Stond niet precies {telwoord(k)} {rijen} onder {q}."],
  links: ["Stond precies {telwoord(k)} {kolommen} links van {q}.", "Stond niet precies {telwoord(k)} {kolommen} links van {q}."],
  rechts: ["Stond precies {telwoord(k)} {kolommen} rechts van {q}.", "Stond niet precies {telwoord(k)} {kolommen} rechts van {q}."],
};
const T = {
  room: ["Was in {kamer}.", "Was niet in {kamer}."],
  beside: ["Stond naast een {object}.", "Stond niet naast een {object}."],
  rowFirst: ["Stond in de bovenste rij.", "Stond niet in de bovenste rij."],
  rowLast: ["Stond in de onderste rij.", "Stond niet in de onderste rij."],
  rowOther: ["Stond in de {rangtelwoord(k + 1)} rij.", "Stond niet in de {rangtelwoord(k + 1)} rij."],
  colFirst: ["Stond in de linkerkolom.", "Stond niet in de linkerkolom."],
  colLast: ["Stond in de rechterkolom.", "Stond niet in de rechterkolom."],
  colOther: ["Stond in de {rangtelwoord(k + 1)} kolom.", "Stond niet in de {rangtelwoord(k + 1)} kolom."],
  corner: ["Stond in een hoek van de kamer.", "Stond niet in een hoek van de kamer."],
  alone: ["Was alleen.", "Was niet alleen."],
  with: ["Was samen met {q}.", "Was niet samen met {q}."],
  aloneWith: ["Was alleen met {q}.", "Was niet alleen met {q}."],
  genderM: ["Was samen met een man.", "Was niet samen met een man."],
  genderV: ["Was samen met een vrouw.", "Was niet samen met een vrouw."],
  count0: ["Er was niemand in {kamer}.", "Er was minstens één persoon in {kamer}."],
  count1: ["Er was precies één persoon in {kamer}.", "Er was niet precies één persoon in {kamer}."],
  countN: ["Er waren precies {telwoord(k)} mensen in {kamer}.", "Er waren niet precies {telwoord(k)} mensen in {kamer}."],
  empty: ["Niemand was in {kamer}.", "Er was iemand in {kamer}."],
} satisfies Record<string, Pair>;
const NO_EMPTY = "Er was geen lege kamer.";
const KILL = "Was alleen met de moordenaar.";

const ALL_TEMPLATES: string[] = [
  ...Object.values(T).flat(),
  ...Object.values(ON_TEMPLATES).flat(),
  ...Object.values(DIR_TEMPLATES).flat(),
  ...Object.values(OFFSET_TEMPLATES).flat(),
  NO_EMPTY,
  KILL,
];

interface Vars {
  kamer?: string;
  object?: string;
  q?: string;
  k?: number;
  size?: number;
}

function fill(template: string, vars: Vars): string {
  const k = vars.k ?? 0;
  return template
    .replaceAll("{kamer}", vars.kamer ?? "")
    .replaceAll("{object}", vars.object ?? "")
    .replaceAll("{q}", vars.q ?? "")
    .replaceAll("{telwoord(k)}", oracleNumber(k))
    .replaceAll("{rangtelwoord(k + 1)}", oracleOrdinal(k + 1))
    .replaceAll("{rijen}", k === 1 ? "rij" : "rijen")
    .replaceAll("{kolommen}", k === 1 ? "kolom" : "kolommen");
}

const CLUE_TYPES = [
  "C-ROOM", "C-ON", "C-BESIDE", "C-ROW", "C-COL", "C-ROOM-CORNER", "C-ALONE", "C-WITH", "C-ALONE-WITH",
  "C-WITH-GENDER", "C-DIR", "C-OFFSET", "G-COUNT-ROOM", "G-EMPTY-ROOM", "G-NO-EMPTY", "R-KILL-1",
];
const PARAMS: Record<string, string[]> = {
  "C-ROOM": ["room"], "C-ON": ["object"], "C-BESIDE": ["object"], "C-ROW": ["k"], "C-COL": ["k"],
  "C-ROOM-CORNER": [], "C-ALONE": [], "C-WITH": ["person"], "C-ALONE-WITH": ["person"],
  "C-WITH-GENDER": ["gender"], "C-DIR": ["direction", "person"], "C-OFFSET": ["direction", "person", "k"],
  "G-COUNT-ROOM": ["room", "k"], "G-EMPTY-ROOM": ["room"], "G-NO-EMPTY": [], "R-KILL-1": [],
};
const WF = "V-CLUE-WELLFORMED";

interface Outcome {
  /** De geschonden T-8-regels; bij meer dan één is niet vastgelegd welke de fout draagt. */
  violations: string[];
  /** Bij een goedgevormde clue: de zin, of het regel-ID waarom hij ontbreekt (T-4). */
  sentence?: string;
  roomRule?: "T-4";
}

/** Wat de spec zegt dat er met een clue moet gebeuren (R-CLUE-3, 5, 6, 8, V-CLUE-WELLFORMED, T-4, T-8). */
function oracle(clue: Record<string, unknown>, owner: string | null, puzzle: Puzzle): Outcome {
  const type = clue.type;
  if (typeof type !== "string" || !CLUE_TYPES.includes(type)) {
    return { violations: [WF] };
  }
  const negated = clue.negated === true;
  const i = negated ? 1 : 0;
  const violations: string[] = [];
  if (negated && (type === "G-NO-EMPTY" || type === "R-KILL-1")) {
    violations.push(WF);
  }
  const size = puzzle.size;
  const vars: Vars = { size };
  for (const parameter of PARAMS[type] ?? []) {
    const value = clue[parameter];
    switch (parameter) {
      case "room": {
        const room = puzzle.rooms.find((candidate) => candidate.id === value);
        if (typeof value !== "string" || room === undefined) {
          violations.push(WF);
        } else {
          vars.kamer = room.name;
        }
        break;
      }
      case "object":
        if (typeof value !== "string" || !Object.hasOwn(OBJECT_DUTCH, value)) {
          violations.push(WF);
        } else {
          vars.object = OBJECT_DUTCH[value];
          if (type === "C-ON" && BLOCKING.includes(value)) {
            violations.push(negated ? "R-CLUE-6" : "R-CLUE-3");
          }
        }
        break;
      case "person":
        if (typeof value !== "string" || !puzzle.persons.some((person) => person.name === value)) {
          violations.push(WF);
        } else if (value === owner) {
          violations.push("R-CLUE-5");
        } else {
          vars.q = value;
        }
        break;
      case "gender":
        if (value !== "m" && value !== "v") {
          violations.push(WF);
        }
        break;
      case "direction":
        if (typeof value !== "string" || !Object.hasOwn(DIR_TEMPLATES, value)) {
          violations.push(WF);
        }
        break;
      case "k": {
        if (typeof value !== "number") {
          violations.push(WF);
          break;
        }
        if (!Number.isInteger(value)) {
          // Geen geheel getal: verkeerd getypeerd of buiten bereik; de spec kiest niet, beide zijn goed.
          violations.push(WF, "R-CLUE-8");
          break;
        }
        const [min, max] =
          type === "C-OFFSET" ? [1, size - 1] : type === "G-COUNT-ROOM" ? [0, Math.max(2, size - 2)] : [0, size - 1];
        if (value < min || value > max) {
          violations.push("R-CLUE-8");
        }
        vars.k = value;
        break;
      }
    }
  }
  if (violations.length > 0) {
    return { violations };
  }
  // Goedgevormd. Een kamer buiten de kamerlijst heeft geen lidwoord (T-4).
  if (vars.kamer !== undefined) {
    if (!ALL_ROOMS.includes(vars.kamer)) {
      return { violations, roomRule: "T-4" };
    }
    vars.kamer = oracleRoom(vars.kamer);
  }
  const k = vars.k ?? 0;
  const direction = String(clue.direction);
  const object = String(clue.object);
  const gender = clue.gender;
  let sentence: string;
  switch (type) {
    case "C-ROOM": sentence = fill(T.room[i], vars); break;
    case "C-ON": sentence = (ON_TEMPLATES[object] as Pair)[i]; break;
    case "C-BESIDE": sentence = fill(T.beside[i], vars); break;
    case "C-ROW": sentence = fill((k === 0 ? T.rowFirst : k === size - 1 ? T.rowLast : T.rowOther)[i], vars); break;
    case "C-COL": sentence = fill((k === 0 ? T.colFirst : k === size - 1 ? T.colLast : T.colOther)[i], vars); break;
    case "C-ROOM-CORNER": sentence = T.corner[i]; break;
    case "C-ALONE": sentence = T.alone[i]; break;
    case "C-WITH": sentence = fill(T.with[i], vars); break;
    case "C-ALONE-WITH": sentence = fill(T.aloneWith[i], vars); break;
    case "C-WITH-GENDER": sentence = (gender === "m" ? T.genderM : T.genderV)[i]; break;
    case "C-DIR": sentence = fill((DIR_TEMPLATES[direction] as Pair)[i], vars); break;
    case "C-OFFSET": sentence = fill((OFFSET_TEMPLATES[direction] as Pair)[i], vars); break;
    case "G-COUNT-ROOM": sentence = fill((k === 0 ? T.count0 : k === 1 ? T.count1 : T.countN)[i], vars); break;
    case "G-EMPTY-ROOM": sentence = fill(T.empty[i], vars); break;
    case "G-NO-EMPTY": sentence = NO_EMPTY; break;
    default: sentence = KILL;
  }
  return { violations, sentence };
}

/** Wat `clueSentence` doet: de zin, of de fout die het gooit. */
function run(clue: Record<string, unknown>, owner: string | null, puzzle: Puzzle): { sentence: string } | { error: ClueSentenceError } {
  try {
    return { sentence: clueSentence(clue as unknown as UncheckedClue, owner, puzzle) };
  } catch (error) {
    assert.ok(error instanceof ClueSentenceError, `elke fout is een ClueSentenceError, gevonden: ${String(error)}`);
    assert.ok(error instanceof Error);
    assert.equal(typeof error.ruleId, "string");
    return { error };
  }
}

/** Controleert één clue tegen het orakel; geeft de uitkomst terug voor tellingen. */
function assertAgainstOracle(clue: Record<string, unknown>, owner: string | null, puzzle: Puzzle, label: string, lenient = false): string {
  const expected = oracle(clue, owner, puzzle);
  const actual = run(clue, owner, puzzle);
  // Een veld dat het formaat niet kent (G-5) is bij het inlezen al een fout; hoe de zinnen ermee omgaan, ligt niet vast.
  const allowed = lenient ? [WF] : [];
  if (expected.violations.length > 0) {
    assert.ok("error" in actual, `${label}: geen zin maar een fout (${expected.violations.join(", ")}) verwacht`);
    assert.ok([...expected.violations, ...allowed].includes(actual.error.ruleId), `${label}: ${actual.error.ruleId} is geen van ${expected.violations.join(", ")}`);
    return actual.error.ruleId;
  }
  if (lenient && "error" in actual && actual.error.ruleId === WF) {
    return WF;
  }
  if (expected.roomRule !== undefined) {
    assert.ok("error" in actual, `${label}: een T-4-fout verwacht`);
    assert.equal(actual.error.ruleId, "T-4", label);
    return "T-4";
  }
  assert.ok("sentence" in actual, `${label}: een zin verwacht, kreeg ${"error" in actual ? actual.error.ruleId : ""}`);
  assert.equal(actual.sentence, expected.sentence, label);
  return "zin";
}

// ---------------------------------------------------------------------------
// Testpuzzels
// ---------------------------------------------------------------------------

/**
 * Een structureel geldige N×N-puzzel: de kamers zijn opeenvolgende stukken van een slangvolgorde
 * over het raster (dus samenhangend), `personNames` zijn de personen (de eerste is het
 * slachtoffer). Geslacht volgt uit de namenlijst. Er zijn geen objecten.
 */
function oraclePuzzle(size: number, roomNames: string[], personNames: string[] = ["Eva", "Anna", "Bas", "Daan", "Julia", "Koen"]): Puzzle {
  const cells = size * size;
  const ids = roomNames.map((_, index) => `r${index}`);
  const roomGrid: string[][] = Array.from({ length: size }, () => Array.from({ length: size }, () => ""));
  for (let position = 0; position < cells; position += 1) {
    const r = Math.floor(position / size);
    const offset = position % size;
    const c = r % 2 === 0 ? offset : size - 1 - offset;
    const index = Math.min(Math.floor((position * roomNames.length) / cells), roomNames.length - 1);
    (roomGrid[r] as string[])[c] = ids[index] as string;
  }
  return {
    formatVersion: 1,
    size,
    difficulty: "makkelijk",
    rooms: roomNames.map((name, index) => ({ id: ids[index] as string, name })),
    roomGrid,
    objects: [],
    persons: personNames.map((name, index) => ({
      name,
      gender: NAMES_V.includes(name) ? "v" : "m",
      role: index === 0 ? "victim" : "suspect",
      clues: index === 0 ? [{ type: "R-KILL-1" }] : [{ type: "C-ALONE" }],
    })),
    globalClues: [],
  };
}

const standardPuzzle = (): Puzzle => oraclePuzzle(6, ALL_ROOMS);

const range = (from: number, to: number): number[] => Array.from({ length: Math.max(0, to - from + 1) }, (_, index) => from + index);

/** Elke goedgevormde clue van `owner` (of globaal bij `null`) op deze puzzel, positief en ontkend (spec §4.2, §6.5, R-CLUE-8). */
function allClues(puzzle: Puzzle, owner: string | null): UncheckedClue[] {
  const n = puzzle.size;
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
    ...OCCUPIABLE.map((object) => ({ type: "C-ON", object })),
    ...Object.keys(OBJECT_DUTCH).map((object) => ({ type: "C-BESIDE", object })),
    ...range(0, n - 1).map((k) => ({ type: "C-ROW", k })),
    ...range(0, n - 1).map((k) => ({ type: "C-COL", k })),
    { type: "C-ROOM-CORNER" },
    { type: "C-ALONE" },
    ...others.map((person) => ({ type: "C-WITH", person })),
    ...others.map((person) => ({ type: "C-ALONE-WITH", person })),
    ...["m", "v"].map((gender) => ({ type: "C-WITH-GENDER", gender })),
    ...directions.flatMap((direction) => others.map((person) => ({ type: "C-DIR", direction, person }))),
    ...directions.flatMap((direction) => others.flatMap((person) => range(1, n - 1).map((k) => ({ type: "C-OFFSET", direction, person, k })))),
  ]);
}

/** Een clue als sleutel; een ontbrekende `negated` is `false` (T-9). */
function canonical(clue: UncheckedClue): string {
  const { negated, ...rest } = clue;
  return JSON.stringify(Object.entries({ ...rest, negated: negated === true }).sort(([a], [b]) => a.localeCompare(b)));
}

function deepFreeze<T>(value: T): T {
  if (typeof value === "object" && value !== null) {
    for (const child of Object.values(value)) {
      deepFreeze(child);
    }
    Object.freeze(value);
  }
  return value;
}

// ---------------------------------------------------------------------------
// Drift-guard: het orakel komt letterlijk uit de spec
// ---------------------------------------------------------------------------

const spec = readFileSync(new URL("../../docs/spec/murdoku-rules.md", import.meta.url), "utf8");

/** De rijen van de vertaaltabel van §4.3: de zinnen in de kolommen Zin en Ontkend, zonder de toelichting `k = ...`. */
function specTemplates(): string[] {
  const start = spec.indexOf("| Clue | Zin | Ontkend |");
  assert.ok(start >= 0, "de vertaaltabel staat in de spec");
  const lines = spec.slice(start).split("\n");
  const templates: string[] = [];
  for (const line of lines.slice(2)) {
    if (!line.startsWith("|")) {
      break;
    }
    const [, , positive = "", negated = ""] = line.split("|");
    for (const cell of [positive, negated]) {
      for (const piece of cell.split(" / ")) {
        const sentence = piece
          .trim()
          .replace(/^`[^`]*`: /, "")
          .replace(/ \(`[^`]*`\)$/, "");
        if (sentence !== "(geen ontkende vorm)") {
          templates.push(sentence);
        }
      }
    }
  }
  return templates;
}

test("T-1: de zinnen van het orakel zijn precies de zinnen van de vertaaltabel in de spec, niet meer en niet minder", () => {
  assert.deepEqual([...new Set(specTemplates())].sort(), [...new Set(ALL_TEMPLATES)].sort());
});

test("T-1: de tabel van de spec heeft 7 C-ON-rijen, 18 objecttypen en een rij voor elk clue-type", () => {
  const first = spec.indexOf("| Clue | Zin | Ontkend |");
  const table = spec.slice(first, spec.indexOf("\n\n", first));
  assert.equal([...table.matchAll(/^\| C-ON `/gm)].length, 7);
  for (const type of CLUE_TYPES) {
    assert.ok(new RegExp(`^\\| ${type}( |$)`, "m").test(table), type);
  }
  assert.equal(Object.keys(OBJECT_DUTCH).length, 18);
});

test("T-4: de kamerlijst van het orakel is de kamerlijst van de spec, met het lidwoord", () => {
  const fromSpec = (article: string): string[] =>
    [...spec.matchAll(new RegExp(`^\\| ${article} \\| (.+) \\|$`, "gm"))].flatMap((match) => (match[1] as string).split(", "));
  assert.deepEqual(fromSpec("de"), ROOMS_DE);
  assert.deepEqual(fromSpec("het"), ROOMS_HET);
  assert.equal(ALL_ROOMS.length, 20);
});

test("R-NAME-2: de namenlijst van het orakel is de namenlijst van de spec", () => {
  const fromSpec = (gender: string): string[] =>
    [...spec.matchAll(new RegExp(`^\\| \`${gender}\` \\| (.+) \\|$`, "gm"))].flatMap((match) => (match[1] as string).split(", "));
  assert.deepEqual(fromSpec("m"), NAMES_M);
  assert.deepEqual(fromSpec("v"), NAMES_V);
});

test("T-5: de objectnamen van het orakel zijn de Nederlandse kolom van R-OBJ-CAT in de spec", () => {
  const line = spec.split("\n").find((candidate) => candidate.startsWith("| stoel `chair`"));
  assert.ok(line !== undefined, "de tabel van R-OBJ-CAT staat in de spec");
  const pairs = [...line.matchAll(/([a-zé]+) `([a-z]+)`/g)].map((match) => [match[2], match[1]]);
  assert.deepEqual(Object.fromEntries(pairs), OBJECT_DUTCH);
  const [occupiable = ""] = line.slice(1).split("|");
  assert.deepEqual([...occupiable.matchAll(/`([a-z]+)`/g)].map((match) => match[1]), OCCUPIABLE);
  assert.equal(OCCUPIABLE.length + BLOCKING.length, 18);
});

test("T-7: de telwoorden en rangtelwoorden van het orakel staan zo in de spec", () => {
  const match = /Telwoorden en rangtelwoorden staan in letters tot en met twintig: ([^;]+); ([^.]+)\. Daarboven staan cijfers \("21", "21e"\)/.exec(spec);
  assert.ok(match !== null, "de tekst van T-7 staat in de spec");
  assert.deepEqual((match[1] as string).split(", "), NUMBERS);
  assert.deepEqual((match[2] as string).split(", "), ORDINALS);
});

test("T-1: de drift-guard slaat aan bij een gewijzigd orakel (één letter anders)", () => {
  const drifted = ALL_TEMPLATES.map((template) => (template === "Zat op een kruk." ? "Zat op een krul." : template));
  assert.notDeepEqual([...new Set(specTemplates())].sort(), [...new Set(drifted)].sort());
});

// ---------------------------------------------------------------------------
// T-1 tot en met T-7, T-9: alle goedgevormde clues tegen het orakel
// ---------------------------------------------------------------------------

/** Loopt alle clues van de puzzel na tegen het orakel en geeft sleutel naar zin terug (T-9). */
function sweep(puzzle: Puzzle, owners: Array<string | null>): Map<string, string> {
  const sentenceOf = new Map<string, string>();
  for (const owner of owners) {
    for (const clue of allClues(puzzle, owner)) {
      const key = canonical(clue);
      const label = `N=${puzzle.size} ${owner ?? "globaal"} ${key}`;
      const expected = oracle(clue as unknown as Record<string, unknown>, owner, puzzle);
      assert.deepEqual(expected.violations, [], label);
      const sentence = clueSentence(clue, owner, puzzle);
      assert.equal(sentence, expected.sentence, label);
      // Dezelfde clue bij een andere eigenaar geeft dezelfde zin: de zin heeft geen onderwerp (T-2).
      assert.equal(sentenceOf.get(key) ?? sentence, sentence, label);
      sentenceOf.set(key, sentence);
      // Een ontbrekende negated is gelijk aan negated: false (T-9).
      if (clue.negated !== true) {
        assert.equal(clueSentence({ ...clue, negated: false }, owner, puzzle), sentence, label);
      }
    }
  }
  return sentenceOf;
}

function assertUniqueSentences(sentenceOf: Map<string, string>, label: string): void {
  const bySentence = new Map<string, string>();
  for (const [key, sentence] of sentenceOf) {
    const other = bySentence.get(sentence);
    assert.equal(other, undefined, `${label}: ${key} en ${String(other)} geven allebei "${sentence}"`);
    bySentence.set(sentence, key);
  }
}

test("T-9: in een 6×6-puzzel met alle 20 kamers geeft elke goedgevormde clue de zin van het orakel en verschilt elke zin van elke andere", () => {
  const puzzle = standardPuzzle();
  const sentenceOf = sweep(puzzle, [...puzzle.persons.map((person) => person.name), null]);
  // Per type: 20 kamers + 7 + 18 + 6 + 6 + 1 + 1 + 2 clues, elk ook ontkend; 6 personen x (C-WITH, C-ALONE-WITH,
  // 4 C-DIR, 4 x 5 C-OFFSET) ook ontkend; globaal 20 x (5 G-COUNT-ROOM + 1 G-EMPTY-ROOM) ook ontkend en
  // G-NO-EMPTY; en R-KILL-1.
  assert.equal(sentenceOf.size, 2 * 61 + 2 * 6 * 26 + (2 * 20 * 6 + 1) + 1);

  assertUniqueSentences(sentenceOf, "6x6");
});

for (const size of [2, 3, 4, 5, 7, 22, 24]) {
  test(`T-9: bij N = ${size} geeft elke goedgevormde clue de zin van het orakel en verschilt elke zin van elke andere`, () => {
    const puzzle = oraclePuzzle(size, ALL_ROOMS.slice(0, Math.min(20, size * size)));
    const sentenceOf = sweep(puzzle, ["Anna", "Bas", null]);
    assert.ok(sentenceOf.size > 100, `aantal clues: ${sentenceOf.size}`);
    assertUniqueSentences(sentenceOf, `N=${size}`);
  });
}

test("T-9: alle 40 namen uit de namenlijst komen aan bod in C-WITH, C-ALONE-WITH, C-DIR en C-OFFSET, en geven elk een eigen zin", () => {
  const names = [...NAMES_M, ...NAMES_V];
  assert.equal(names.length, 40);
  const covered = new Set<string>();
  for (let start = 0; start < names.length; start += 6) {
    const group = names.slice(start, start + 6);
    const puzzle = oraclePuzzle(6, ALL_ROOMS, group);
    const sentenceOf = sweep(puzzle, group);
    assertUniqueSentences(sentenceOf, group.join(","));
    for (const name of group) {
      covered.add(name);
    }
  }
  assert.equal(covered.size, 40);
  // Elke naam komt letterlijk in zijn zin.
  for (const name of names) {
    const puzzle = oraclePuzzle(6, ALL_ROOMS, [name === "Eva" ? "Anna" : "Eva", name]);
    assert.equal(clueSentence({ type: "C-WITH", person: name }, "Onbekend", puzzle), `Was samen met ${name}.`);
  }
});

test("T-4: een kamerlijst met alle 20 namen: C-ROOM, G-EMPTY-ROOM en G-COUNT-ROOM geven 17 keer 'de' en 3 keer 'het'", () => {
  const puzzle = standardPuzzle();
  let het = 0;
  for (const room of puzzle.rooms) {
    const sentence = clueSentence({ type: "C-ROOM", room: room.id }, "Bas", puzzle);
    assert.equal(sentence, `Was in ${oracleRoom(room.name)}.`);
    assert.equal(roomPhrase(puzzle, room.id), oracleRoom(room.name));
    het += sentence.startsWith("Was in het ") ? 1 : 0;
  }
  assert.equal(het, 3);
});

test("T-9: een persoon die 'de moordenaar' heet, geeft met C-ALONE-WITH dezelfde zin als R-KILL-1; dat is geen fout", () => {
  const puzzle = oraclePuzzle(6, ALL_ROOMS, ["Eva", "de moordenaar", "Bas", "Daan", "Julia", "Koen"]);
  assert.equal(clueSentence({ type: "C-ALONE-WITH", person: "de moordenaar" }, "Bas", puzzle), "Was alleen met de moordenaar.");
  assert.equal(clueSentence({ type: "R-KILL-1" }, "Eva", puzzle), "Was alleen met de moordenaar.");
});

test("T-7: numberWord en ordinalWord geven één tot en met twintig in letters, 21 en hoger in cijfers, tegen het orakel", () => {
  for (const k of range(1, 120)) {
    assert.equal(numberWord(k), oracleNumber(k));
    assert.equal(ordinalWord(k), oracleOrdinal(k));
  }
  assert.deepEqual(range(1, 20).map(numberWord), NUMBERS);
  assert.deepEqual(range(1, 20).map(ordinalWord), ORDINALS);
  assert.equal(numberWord(21), "21");
  assert.equal(ordinalWord(21), "21e");
});

test("T-6: rij en kolom aan de randen volgen N, niet 6: de laatste is 'onderste' bij elke N, de eerste 'bovenste'", () => {
  for (const size of range(2, 25)) {
    const puzzle = oraclePuzzle(size, ALL_ROOMS.slice(0, Math.min(20, size * size)));
    assert.equal(clueSentence({ type: "C-ROW", k: 0 }, "Bas", puzzle), "Stond in de bovenste rij.");
    assert.equal(clueSentence({ type: "C-ROW", k: size - 1 }, "Bas", puzzle), "Stond in de onderste rij.");
    assert.equal(clueSentence({ type: "C-COL", k: 0, negated: true }, "Bas", puzzle), "Stond niet in de linkerkolom.");
    assert.equal(clueSentence({ type: "C-COL", k: size - 1, negated: true }, "Bas", puzzle), "Stond niet in de rechterkolom.");
    for (const k of range(1, size - 2)) {
      assert.equal(clueSentence({ type: "C-ROW", k }, "Bas", puzzle), `Stond in de ${oracleOrdinal(k + 1)} rij.`);
      assert.equal(clueSentence({ type: "C-COL", k }, "Bas", puzzle), `Stond in de ${oracleOrdinal(k + 1)} kolom.`);
    }
  }
});

// ---------------------------------------------------------------------------
// T-8 en R-CLUE-3, 5, 6, 8: bereiken en regels, tegen het orakel
// ---------------------------------------------------------------------------

test("R-CLUE-8: voor elke N van 2 tot en met 9 en k van -1 tot N + 2 geeft elk C-ROW, C-COL, C-OFFSET en G-COUNT-ROOM een zin of R-CLUE-8, zoals het orakel zegt", () => {
  let outOfRange = 0;
  let inRange = 0;
  for (const size of range(2, 9)) {
    const puzzle = oraclePuzzle(size, ALL_ROOMS.slice(0, Math.min(20, size * size)));
    for (const k of range(-1, size + 2)) {
      for (const negated of [false, true]) {
        const clues: Array<[UncheckedClue, string | null]> = [
          [{ type: "C-ROW", k, negated }, "Bas"],
          [{ type: "C-COL", k, negated }, "Bas"],
          [{ type: "C-OFFSET", direction: "boven", person: "Anna", k, negated }, "Bas"],
          [{ type: "C-OFFSET", direction: "links", person: "Anna", k, negated }, "Bas"],
          [{ type: "G-COUNT-ROOM", room: "r0", k, negated }, null],
        ];
        for (const [clue, owner] of clues) {
          const outcome = assertAgainstOracle(clue as unknown as Record<string, unknown>, owner, puzzle, `N=${size} ${canonical(clue)}`);
          if (outcome === "zin") inRange += 1;
          else {
            assert.equal(outcome, "R-CLUE-8");
            outOfRange += 1;
          }
        }
      }
    }
  }
  assert.ok(inRange > 100 && outOfRange > 100, `${inRange} binnen, ${outOfRange} buiten het bereik`);
});

test("R-CLUE-8: de bovengrens van G-COUNT-ROOM is max(2, N - 2): N=2, 3 en 4 geven 2; N=5 geeft 3; N=6 geeft 4; N=7 geeft 5", () => {
  const maxima: Array<[size: number, max: number]> = [[2, 2], [3, 2], [4, 2], [5, 3], [6, 4], [7, 5]];
  for (const [size, max] of maxima) {
    const puzzle = oraclePuzzle(size, ["Bar", "Keuken"]);
    assert.equal(clueSentence({ type: "G-COUNT-ROOM", room: "r0", k: max }, null, puzzle), `Er waren precies ${oracleNumber(max)} mensen in de Bar.`);
    assert.throws(() => clueSentence({ type: "G-COUNT-ROOM", room: "r0", k: max + 1 }, null, puzzle), (e) => e instanceof ClueSentenceError && e.ruleId === "R-CLUE-8");
    assert.throws(() => clueSentence({ type: "G-COUNT-ROOM", room: "r0", k: -1 }, null, puzzle), (e) => e instanceof ClueSentenceError && e.ruleId === "R-CLUE-8");
  }
});

test("R-CLUE-3 en R-CLUE-6: C-ON met elk van de 11 blokkerende typen geeft R-CLUE-3, ontkend R-CLUE-6; elk van de 7 bezetbare geeft een zin", () => {
  const puzzle = standardPuzzle();
  for (const object of BLOCKING) {
    assert.throws(() => clueSentence({ type: "C-ON", object }, "Bas", puzzle), (e) => e instanceof ClueSentenceError && e.ruleId === "R-CLUE-3", object);
    assert.throws(() => clueSentence({ type: "C-ON", object, negated: true }, "Bas", puzzle), (e) => e instanceof ClueSentenceError && e.ruleId === "R-CLUE-6", object);
    // C-BESIDE met hetzelfde type is wel goed.
    assert.equal(clueSentence({ type: "C-BESIDE", object }, "Bas", puzzle), `Stond naast een ${OBJECT_DUTCH[object]}.`);
  }
  for (const object of OCCUPIABLE) {
    assert.equal(clueSentence({ type: "C-ON", object }, "Bas", puzzle), (ON_TEMPLATES[object] as Pair)[0]);
    assert.equal(clueSentence({ type: "C-ON", object, negated: true }, "Bas", puzzle), (ON_TEMPLATES[object] as Pair)[1]);
  }
});

test("R-CLUE-5: C-WITH, C-ALONE-WITH, C-DIR (4 richtingen) en C-OFFSET (4 richtingen) over de eigen persoon geven R-CLUE-5, ook ontkend; over een ander een zin", () => {
  const puzzle = standardPuzzle();
  const clues: UncheckedClue[] = [
    { type: "C-WITH", person: "Bas" },
    { type: "C-ALONE-WITH", person: "Bas" },
    ...["boven", "onder", "links", "rechts"].flatMap((direction): UncheckedClue[] => [
      { type: "C-DIR", direction, person: "Bas" },
      { type: "C-OFFSET", direction, person: "Bas", k: 1 },
    ]),
  ];
  assert.equal(clues.length, 10);
  for (const clue of clues) {
    for (const negated of [false, true]) {
      const withNegated = { ...clue, negated };
      assert.throws(() => clueSentence(withNegated, "Bas", puzzle), (e) => e instanceof ClueSentenceError && e.ruleId === "R-CLUE-5", canonical(withNegated));
      assert.equal(typeof clueSentence(withNegated, "Anna", puzzle), "string");
    }
  }
});

test("R-CLUE-5: de vergelijking is hoofdlettergevoelig: owner Ben met person ben (een andere persoon) geeft een zin", () => {
  const puzzle = oraclePuzzle(6, ALL_ROOMS, ["Eva", "Ben", "ben", "Daan", "Julia", "Koen"]);
  assert.equal(clueSentence({ type: "C-WITH", person: "ben" }, "Ben", puzzle), "Was samen met ben.");
  assert.equal(clueSentence({ type: "C-DIR", direction: "boven", person: "Ben" }, "ben", puzzle), "Stond boven Ben.");
  assert.throws(() => clueSentence({ type: "C-WITH", person: "ben" }, "ben", puzzle), (e) => e instanceof ClueSentenceError && e.ruleId === "R-CLUE-5");
  // T-9: Ben en ben zijn verschillende personen en geven verschillende zinnen.
  assert.notEqual(clueSentence({ type: "C-WITH", person: "Ben" }, "Daan", puzzle), clueSentence({ type: "C-WITH", person: "ben" }, "Daan", puzzle));
});

test("T-3: een naam staat onveranderd in de zin, ook met kleine letter, apostrof, koppelteken of als naam van een prototype-eigenschap", () => {
  const names = ["anna", "D'Arcy", "Jan-Willem", "constructor", "toString", "__proto__", "hasOwnProperty", "Zoë"];
  const puzzle = oraclePuzzle(6, ALL_ROOMS, ["Eva", ...names.slice(0, 5)]);
  const puzzle2 = oraclePuzzle(6, ALL_ROOMS, ["Eva", ...names.slice(3)]);
  for (const p of [puzzle, puzzle2]) {
    for (const person of p.persons.slice(1)) {
      assert.equal(clueSentence({ type: "C-WITH", person: person.name }, "Eva", p), `Was samen met ${person.name}.`);
      assert.equal(clueSentence({ type: "C-OFFSET", direction: "rechts", person: person.name, k: 2, negated: true }, "Eva", p), `Stond niet precies twee kolommen rechts van ${person.name}.`);
    }
  }
});

test("T-3: een naam die niet in persons staat, is V-CLUE-WELLFORMED, ook als hij op een prototype-eigenschap lijkt", () => {
  const puzzle = standardPuzzle();
  for (const person of ["Zoë", "bas", "BAS", "Bas ", "constructor", "toString", "__proto__", ""]) {
    assert.throws(() => clueSentence({ type: "C-WITH", person }, "Anna", puzzle), (e) => e instanceof ClueSentenceError && e.ruleId === WF, person);
  }
});

test("T-4: een kamernaam buiten de kamerlijst geeft T-4 voor elk van de zes kamerzinnen, nooit een zin met 'undefined' of zonder lidwoord", () => {
  const names = ["Zolder", "keuken", "KEUKEN", "Keuken ", " Keuken", "Keuken ", "Woonkamer2", "", "constructor", "toString", "__proto__", "de Keuken", "het Atelier"];
  const clues: UncheckedClue[] = [
    { type: "C-ROOM", room: "z" },
    { type: "C-ROOM", room: "z", negated: true },
    { type: "G-EMPTY-ROOM", room: "z" },
    { type: "G-EMPTY-ROOM", room: "z", negated: true },
    { type: "G-COUNT-ROOM", room: "z", k: 2 },
    { type: "G-COUNT-ROOM", room: "z", k: 0, negated: true },
  ];
  for (const name of names) {
    const puzzle = oraclePuzzle(6, ["Bar", "Keuken", "Garage"]);
    puzzle.rooms.push({ id: "z", name });
    for (const clue of clues) {
      const owner = clue.type.startsWith("G-") ? null : "Bas";
      assert.throws(() => clueSentence(clue, owner, puzzle), (e) => e instanceof ClueSentenceError && e.ruleId === "T-4", `${JSON.stringify(name)} ${canonical(clue)}`);
    }
    assert.throws(() => roomPhrase(puzzle, "z"), (e) => e instanceof ClueSentenceError && e.ruleId === "T-4");
    // Een clue over een andere kamer in dezelfde puzzel krijgt wel een zin.
    assert.equal(clueSentence({ type: "C-ROOM", room: "r2" }, "Bas", puzzle), "Was in de Garage.");
  }
});

test("T-8: wordt een clue ook door T-4 geraakt, dan gaat de T-8-regel voor: G-COUNT-ROOM met k buiten bereik in een kamer buiten de lijst geeft R-CLUE-8", () => {
  const puzzle = oraclePuzzle(6, ["Bar", "Keuken", "Zolder"]);
  assert.throws(() => clueSentence({ type: "G-COUNT-ROOM", room: "r2", k: 5 }, null, puzzle), (e) => e instanceof ClueSentenceError && e.ruleId === "R-CLUE-8");
  assert.throws(() => clueSentence({ type: "G-COUNT-ROOM", room: "r2", k: 3 }, null, puzzle), (e) => e instanceof ClueSentenceError && e.ruleId === "T-4");
});

test("T-4: een kamer-id dat een prototype-naam is, werkt als gewoon id", () => {
  const puzzle = oraclePuzzle(6, ["Bar", "Keuken"]);
  puzzle.rooms[1] = { id: "__proto__", name: "Keuken" };
  puzzle.rooms[0] = { id: "constructor", name: "Bar" };
  assert.equal(clueSentence({ type: "C-ROOM", room: "__proto__" }, "Bas", puzzle), "Was in de Keuken.");
  assert.equal(clueSentence({ type: "G-EMPTY-ROOM", room: "constructor" }, null, puzzle), "Niemand was in de Bar.");
  assert.throws(() => clueSentence({ type: "C-ROOM", room: "toString" }, "Bas", puzzle), (e) => e instanceof ClueSentenceError && e.ruleId === WF);
});

test("T-8: een clue zonder bekend type, of een niet-object, geeft V-CLUE-WELLFORMED en geen zin", () => {
  const puzzle = standardPuzzle();
  const types: unknown[] = ["C-HAT", "", "c-room", "C-ROOM ", "toString", "constructor", "__proto__", "hasOwnProperty", 42, null, undefined, true, ["C-ALONE"], {}];
  for (const type of types) {
    assert.throws(() => clueSentence({ type } as unknown as UncheckedClue, "Bas", puzzle), (e) => e instanceof ClueSentenceError && e.ruleId === WF, String(type));
  }
  for (const rubbish of [42, "C-ALONE", [], {}, true]) {
    assert.throws(() => clueSentence(rubbish as unknown as UncheckedClue, "Bas", puzzle), (e) => e instanceof ClueSentenceError && e.ruleId === WF, JSON.stringify(rubbish));
  }
});

test("T-8: per type geeft elke ontbrekende of verkeerd getypeerde parameter V-CLUE-WELLFORMED (of R-CLUE-8 bij een getal buiten het bereik)", () => {
  const puzzle = standardPuzzle();
  const junk: unknown[] = [undefined, null, "", "4", true, [], {}, [4], "constructor", "__proto__", "window", "Boven", "M", NaN, Infinity, -Infinity, 1.5, 1e21];
  const valid: Record<string, unknown> = { room: "r1", object: "chair", k: 2, person: "Anna", gender: "m", direction: "boven" };
  let throws = 0;
  for (const type of CLUE_TYPES) {
    for (const parameter of PARAMS[type] ?? []) {
      for (const value of junk) {
        const clue: Record<string, unknown> = { type };
        for (const other of PARAMS[type] ?? []) {
          clue[other] = valid[other];
        }
        clue[parameter] = value;
        if (value === undefined) {
          delete clue[parameter];
        }
        // 1e21 is een geheel getal buiten het bereik; de rest is geen goede waarde voor dit veld.
        const outcome = assertAgainstOracle(clue, "Bas", puzzle, `${type}.${parameter}=${String(value)}`);
        if (outcome !== "zin") {
          throws += 1;
        }
      }
    }
  }
  assert.ok(throws > 150, `aantal fouten: ${throws}`);
});

test("T-8: G-NO-EMPTY en R-KILL-1 met negated true geven V-CLUE-WELLFORMED; met negated false of zonder negated geven ze hun zin", () => {
  const puzzle = standardPuzzle();
  for (const [type, owner, sentence] of [["G-NO-EMPTY", null, NO_EMPTY], ["R-KILL-1", "Eva", KILL]] as const) {
    assert.throws(() => clueSentence({ type, negated: true }, owner, puzzle), (e) => e instanceof ClueSentenceError && e.ruleId === WF);
    assert.equal(clueSentence({ type, negated: false }, owner, puzzle), sentence);
    assert.equal(clueSentence({ type }, owner, puzzle), sentence);
  }
});

test("T-8: een fout wordt gegooid en niet teruggegeven, en een zin wordt nooit verzonnen: een foute clue geeft nooit een string", () => {
  const puzzle = standardPuzzle();
  const bad: UncheckedClue[] = [
    { type: "C-WITH", person: "Zoë" },
    { type: "C-ON", object: "table" },
    { type: "C-ROW", k: 6 },
    { type: "C-DIR", direction: "noord", person: "Anna" },
    { type: "C-HAT" },
  ];
  for (const clue of bad) {
    let returned: unknown = "niet aangeroepen";
    assert.throws(() => {
      returned = clueSentence(clue, "Bas", puzzle);
    });
    assert.equal(returned, "niet aangeroepen");
  }
});

test("T-8: velden die het formaat niet kent (G-5), staan nooit in de zin", () => {
  const puzzle = standardPuzzle();
  for (const clue of allClues(puzzle, "Bas").filter((_candidate, index) => index % 7 === 0)) {
    const extended = { ...clue, text: "GEHEIMEZIN", solution: "GEHEIMEZIN", hint: "GEHEIMEZIN" } as UncheckedClue;
    const actual = run(extended as unknown as Record<string, unknown>, "Bas", puzzle);
    if ("sentence" in actual) {
      assert.equal(actual.sentence.includes("GEHEIMEZIN"), false);
    } else {
      assert.equal(actual.error.message.includes("GEHEIMEZIN"), false);
    }
  }
});

// ---------------------------------------------------------------------------
// Mini-fuzz met vaste seed: orakel en code zijn het eens over zin of fout
// ---------------------------------------------------------------------------

test("T-8: mini-fuzz (seed 62, 800 mutaties van goedgevormde clues): zin gelijk aan het orakel, of een fout met een geschonden regel; nooit een andere fout", () => {
  let state = 62;
  const next = (): number => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return state / 2 ** 32;
  };
  const pick = <V>(values: readonly V[]): V => values[Math.floor(next() * values.length)] as V;

  const puzzle = oraclePuzzle(6, [...ALL_ROOMS.slice(0, 19), "Zolder"]);
  const owners: Array<string | null> = [...puzzle.persons.map((person) => person.name), null, "Onbekend"];
  const pool = [...allClues(puzzle, "Bas"), ...allClues(puzzle, null)].filter((_, index) => index % 3 === 0);
  const junk: unknown[] = [
    -1, 0, 1, 2, 5, 6, 7, 1.5, NaN, Infinity, -0, "4", "", null, true, [], {}, [4], "constructor", "__proto__", "toString",
    "Zoë", "window", "table", "tv", "desk", "chair", "x", "m", "v", "noord", "boven", "links", "zolder", "r0", "r19", "Bas", "Anna", "Eva",
  ];
  const parameters = ["room", "object", "k", "person", "gender", "direction"];
  const counts: Record<string, number> = {};

  for (let iteration = 0; iteration < 800; iteration += 1) {
    const clue: Record<string, unknown> = { ...(pick(pool) as unknown as Record<string, unknown>) };
    const owner = pick(owners);
    const mutations = 1 + Math.floor(next() * 3);
    for (let step = 0; step < mutations; step += 1) {
      const kind = Math.floor(next() * 6);
      if (kind === 0) {
        delete clue[pick(parameters)];
      } else if (kind === 1) {
        const own = PARAMS[String(clue.type)] ?? [];
        clue[pick(own.length > 0 ? own : parameters)] = pick(junk);
      } else if (kind === 2) {
        const type = pick(CLUE_TYPES);
        const keep = new Set([...(PARAMS[type] ?? []), "type", "negated"]);
        for (const key of Object.keys(clue)) {
          if (!keep.has(key)) delete clue[key];
        }
        clue.type = type;
      } else if (kind === 3) {
        clue.negated = !(clue.negated === true);
      } else if (kind === 4) {
        clue.person = owner ?? "Bas";
      } else {
        clue.type = pick([...CLUE_TYPES, "C-HAT", 7, undefined]);
      }
    }
    const label = `${iteration}: ${owner ?? "globaal"} ${JSON.stringify(clue, (_, v: unknown) => (v === undefined ? "<undefined>" : typeof v === "number" && !Number.isFinite(v) ? String(v) : v))}`;
    const before = structuredClone(clue);
    const known = typeof clue.type === "string" && CLUE_TYPES.includes(clue.type);
    const extras = known && Object.keys(clue).some((key) => key !== "type" && key !== "negated" && !(PARAMS[String(clue.type)] ?? []).includes(key));
    const outcome = assertAgainstOracle(clue, owner, puzzle, label, extras);
    counts[outcome] = (counts[outcome] ?? 0) + 1;
    assert.deepEqual(clue, before, `${label}: de clue is niet gewijzigd`);
    const result = run(clue, owner, puzzle);
    if ("sentence" in result) {
      assert.doesNotMatch(result.sentence, /undefined|NaN|\[object|\{|\}|null/, label);
    }
  }
  // De fuzz is niet leeg: er zijn zinnen en elke soort fout gezien.
  assert.ok((counts.zin ?? 0) > 30, JSON.stringify(counts));
  for (const rule of ["R-CLUE-3", "R-CLUE-5", "R-CLUE-6", "R-CLUE-8", WF, "T-4"]) {
    assert.ok((counts[rule] ?? 0) > 0, `${rule} is nooit gezien: ${JSON.stringify(counts)}`);
  }
});

// ---------------------------------------------------------------------------
// ALG
// ---------------------------------------------------------------------------

test("ALG: een volledig bevroren puzzel en clue worden niet gewijzigd, ook niet bij een fout", () => {
  const puzzle = deepFreeze(standardPuzzle());
  const frozenSnapshot = structuredClone(puzzle);
  for (const clue of allClues(puzzle, "Bas").filter((_, index) => index % 5 === 0)) {
    clueSentence(deepFreeze({ ...clue }), "Bas", puzzle);
  }
  for (const clue of allClues(puzzle, null).filter((_, index) => index % 5 === 0)) {
    clueSentence(deepFreeze({ ...clue }), null, puzzle);
  }
  for (const clue of [{ type: "C-ON", object: "table" }, { type: "C-WITH", person: "Bas" }, { type: "C-ROW", k: 9 }, { type: "C-HAT" }]) {
    assert.throws(() => clueSentence(deepFreeze({ ...clue }) as UncheckedClue, "Bas", puzzle), ClueSentenceError);
  }
  assert.throws(() => roomPhrase(puzzle, "onbekend"), ClueSentenceError);
  assert.deepEqual(puzzle, frozenSnapshot);
});

test("ALG: de zin hangt alleen van de invoer af: volgorde van aanroepen, een andere puzzel met dezelfde id's en herhaling veranderen niets", () => {
  const a = oraclePuzzle(6, ["Keuken", "Bar", "Garage"]);
  const b = oraclePuzzle(6, ["Atelier", "Kantoor", "Hal"]);
  const clues = allClues(a, "Bas").slice(0, 400);
  const first = clues.map((clue) => clueSentence(clue, "Bas", a));
  for (const clue of [...clues].reverse()) {
    // Dezelfde kamer-id's (r0, r1, r2) in een andere puzzel geven andere kamernamen: geen cache over puzzels heen.
    clueSentence(clue, "Bas", b);
  }
  assert.deepEqual(clues.map((clue) => clueSentence(clue, "Bas", a)), first);
  assert.equal(clueSentence({ type: "C-ROOM", room: "r0" }, "Bas", a), "Was in de Keuken.");
  assert.equal(clueSentence({ type: "C-ROOM", room: "r0" }, "Bas", b), "Was in het Atelier.");
  assert.equal(clueSentence({ type: "C-ROOM", room: "r0" }, "Bas", a), "Was in de Keuken.");
  assert.equal(clueSentence({ type: "C-ROOM", room: "r0" }, "Bas", b), "Was in het Atelier.");
});

test("ALG: de zin hangt niet van de eigenaar af, behalve voor R-CLUE-5", () => {
  const puzzle = standardPuzzle();
  for (const clue of allClues(puzzle, "Bas").filter((_, index) => index % 4 === 0)) {
    const base = clueSentence(clue, "Bas", puzzle);
    assert.equal(clueSentence(clue, null, puzzle), base, canonical(clue));
    assert.equal(clueSentence(clue, "Onbekend", puzzle), base, canonical(clue));
  }
});

test("ALG: elke zin heeft geen dubbele spatie, geen witruimte aan begin of eind, geen accolades en niet 'undefined', 'NaN' of '[object'", () => {
  const puzzle = standardPuzzle();
  const sentences = [...puzzle.persons.flatMap((person) => allClues(puzzle, person.name).map((clue) => clueSentence(clue, person.name, puzzle))), ...allClues(puzzle, null).map((clue) => clueSentence(clue, null, puzzle))];
  assert.ok(sentences.length > 1000);
  for (const sentence of sentences) {
    assert.match(sentence, /^[A-Z][^.]*\.$/, sentence);
    assert.equal(sentence, sentence.trim());
    assert.doesNotMatch(sentence, /\s\s|undefined|NaN|\[object|\{|\}|null/, sentence);
  }
});

test("T-4: roomPhrase is consistent met de zinnen: Was in {roomPhrase}. en Niemand was in {roomPhrase}.", () => {
  const puzzle = standardPuzzle();
  for (const room of puzzle.rooms) {
    const phrase = roomPhrase(puzzle, room.id);
    assert.equal(clueSentence({ type: "C-ROOM", room: room.id }, "Bas", puzzle), `Was in ${phrase}.`);
    assert.equal(clueSentence({ type: "G-EMPTY-ROOM", room: room.id }, null, puzzle), `Niemand was in ${phrase}.`);
    assert.equal(clueSentence({ type: "G-COUNT-ROOM", room: room.id, k: 3, negated: true }, null, puzzle), `Er waren niet precies drie mensen in ${phrase}.`);
  }
});

test("T-1: de golden fixtures geven voor elke clue een zin gelijk aan het orakel", () => {
  for (const name of GOLDEN_NAMES) {
    const json = JSON.parse(readFileSync(new URL(`../../src/fixtures/golden/${name}.puzzle.json`, import.meta.url), "utf8")) as Puzzle;
    let count = 0;
    for (const person of json.persons) {
      for (const clue of person.clues) {
        assertAgainstOracle(clue as unknown as unknown as Record<string, unknown>, person.name, json, `${name} ${person.name}`);
        assert.equal(oracle(clue as unknown as unknown as Record<string, unknown>, person.name, json).violations.length, 0);
        count += 1;
      }
    }
    for (const clue of json.globalClues) {
      assertAgainstOracle(clue as unknown as unknown as Record<string, unknown>, null, json, `${name} globaal`);
      count += 1;
    }
    assert.ok(count >= json.size, name);
  }
});
