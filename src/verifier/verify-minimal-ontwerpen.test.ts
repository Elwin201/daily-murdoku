import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import type { ClueRef } from "../clues/failing-clues.js";
import type { SuspectClue } from "../model/clue.js";
import { parsePuzzle, type Cell, type Puzzle } from "../model/puzzle.js";
import { validatePuzzle } from "../model/validate-puzzle.js";
import { deduce } from "./deduce.js";
import { withoutClue } from "./golden-fixtures.js";
import { REQUIREMENTS, verifyPuzzle, type Requirement } from "./verify.js";

/*
 * Aanvullende tests voor V-MINIMAL (spec §5, S-4, besluiten V4, V25 en V36), op kleine puzzels
 * van de tester (3×3 en 4×4) met een eigen, handgerekende uitkomst. De verwachtingen komen van
 * een onafhankelijke uitvoering van §6.2 (zonder src/) en een brute-force teller van de
 * oplossingen, niet van de verifier zelf. Alle puzzels staan hier of in
 * src/fixtures/minimal/ontwerpen.json en src/fixtures/denkstappen/uitkomsten.json, en gaan
 * door de echte verifyPuzzle: elke andere eis dan V-MINIMAL (en waar vermeld V-CLUE-INFORMATIVE
 * of V-DIFFICULTY) is gehaald.
 *
 * Elke puzzel kost een paar milliseconden: er staat hier geen 6×6-puzzel in.
 */

const personClue = (person: string, index: number): ClueRef => ({ scope: "person", person, index });
const globalClue = (index: number): ClueRef => ({ scope: "global", index });

const allBut = (...drop: Requirement[]): Requirement[] => REQUIREMENTS.filter((id) => !drop.includes(id));

interface PuzzleFile {
  designs: Record<string, unknown>;
}

function readDesigns(path: string): Record<string, unknown> {
  const file = JSON.parse(readFileSync(new URL(path, import.meta.url), "utf8")) as PuzzleFile;
  return file.designs;
}

function parse(name: string, raw: unknown): Puzzle {
  const result = parsePuzzle(JSON.stringify(raw));
  assert.ok(result.ok, name);
  return result.value;
}

const OWN = readDesigns("../../src/fixtures/minimal/ontwerpen.json");
const OUTCOMES = readDesigns("../../src/fixtures/denkstappen/uitkomsten.json") as Record<string, { puzzle: unknown }>;

/** Een puzzel uit src/fixtures/minimal/ontwerpen.json, elke keer vers. */
function own(name: string): Puzzle {
  assert.ok(OWN[name] !== undefined, `geen ontwerp ${name}`);
  return parse(name, OWN[name]);
}

/** Een ontwerp uit src/fixtures/denkstappen/uitkomsten.json, elke keer vers. */
function design(name: string): Puzzle {
  const entry = OUTCOMES[name];
  assert.ok(entry !== undefined, `geen ontwerp ${name}`);
  return parse(name, entry.puzzle);
}

function person(puzzle: Puzzle, name: string): Puzzle["persons"][number] {
  const found = puzzle.persons.find((candidate) => candidate.name === name);
  assert.ok(found !== undefined, `geen persoon ${name}`);
  return found;
}

/** Een kopie van `puzzle` waarin de clues van verdachte `name` door `change` zijn aangepast. */
function withSuspectClues(puzzle: Puzzle, name: string, change: (clues: SuspectClue[]) => void): Puzzle {
  const copy = structuredClone(puzzle);
  const found = person(copy, name);
  assert.equal(found.role, "suspect", name);
  change(found.clues as SuspectClue[]);
  return copy;
}

function describeRef(ref: ClueRef): string {
  return ref.scope === "global" ? `globaal ${ref.index}` : `${ref.person}[${ref.index}]`;
}

/**
 * De clues die V-MINIMAL beoordeelt (§5): elke clue van een verdachte met minstens twee clues en
 * elke globale clue, in de volgorde van de puzzel.
 */
function omittable(puzzle: Puzzle): ClueRef[] {
  return [
    ...puzzle.persons
      .filter((candidate) => candidate.role === "suspect" && candidate.clues.length >= 2)
      .flatMap((candidate) => candidate.clues.map((_, index) => personClue(candidate.name, index))),
    ...puzzle.globalClues.map((_, index) => globalClue(index)),
  ];
}

// --- De puzzels ---

/**
 * `k2puz4` (4×4, Ben slachtoffer) met Anna "stond in de derde kolom" als eerste clue, vóór
 * "stond onder Ben". Zonder die eerste clue is dit `k2puz4` zelf: uniek en met twee clues per
 * denkstap op te lossen. "Onder Ben" is nodig: zonder staan er drie oplossingen.
 */
const K2PUZ4_COL_FIRST = withSuspectClues(design("k2puz4"), "Anna", (clues) => clues.unshift({ type: "C-COL", k: 2 }));

/**
 * `k2puz` (3×3, Anna slachtoffer) waarin de eerste clue van Bas, "stond precies twee kolommen
 * links van Anna", er twee keer staat. Zonder één kopie blijft de puzzel uniek en op te lossen
 * met twee clues per denkstap, dus allebei de kopieën zijn overbodig. "Niet precies één rij
 * boven Ben" (Bas[2]) is nodig: zonder staan er twee oplossingen.
 */
const K2PUZ_BAS_TWICE = withSuspectClues(design("k2puz"), "Bas", (clues) => {
  const first = clues[0];
  assert.ok(first !== undefined);
  clues.splice(1, 0, structuredClone(first));
});

/**
 * `k3puz` (3×3: Ben slachtoffer, Anna en Bas verdachte) met Anna "stond in de middelste rij" erbij.
 * Met de hand: "twee kolommen rechts van Ben" zet Ben in kolom 0, Anna in kolom 2, Bas in kolom 1;
 * Bas staat boven Ben, dus Ben niet op rij 0. Ben [1,0] geeft Bas [0,1], Anna [2,2] en alle drie
 * in de linkerkamer: de moordregel (precies twee) faalt. Ben [2,0] met Bas [1,1] zet Anna op rij 0
 * en Ben alleen in zijn kamer: faalt ook. Blijft Ben [2,0], Bas [0,1], Anna [1,2]: uniek, ook
 * zonder "middelste rij". Alleen met die clue loopt de redenering met één clue per stap; zonder
 * hem vergt `k3puz` er drie. De moordregel is logisch overbodig: de rest legt alles vast.
 */
const K3PUZ_ROW_ONE = withSuspectClues(design("k3puz"), "Anna", (clues) => clues.push({ type: "C-ROW", k: 1 }));

/**
 * `k3puz4` (4×4, Ben slachtoffer) met Eva "stond niet precies drie kolommen links van Ben". Die
 * clue is op dit bord altijd waar (V-CLUE-INFORMATIVE zakt), maar hij noemt Ben en Eva en
 * daarmee geldt R-PLACE in één denkstap ook tussen hen: zonder de clue zijn drie clues per stap
 * nodig, met hem twee.
 */
const K3PUZ4_NEGATIVE_OFFSET = withSuspectClues(design("k3puz4"), "Eva", (clues) =>
  clues.push({ type: "C-OFFSET", direction: "links", person: "Ben", k: 3, negated: true }),
);

/** `k3puz4` met Bas' eerste clue twee keer. Er zijn drie clues per denkstap nodig; bij drie is elke kopie overbodig. */
const K3PUZ4_BAS_TWICE = withSuspectClues(design("k3puz4"), "Bas", (clues) => {
  const first = clues[0];
  assert.ok(first !== undefined);
  clues.splice(1, 0, structuredClone(first));
});

/**
 * 4×4 met personen Ben, Bas, Daan (slachtoffer, op plaats 3 van 4), Anna en een enkele globale
 * clue "niemand was in kamer k2" (de kamer van één cel linksboven), plus Ben "stond in de derde kolom"
 * en Anna "stond in de onderste rij". Alleen Bas[1] en Anna[1] zijn nodig. Anna[2] is overbodig met twee
 * clues per stap, maar niet met één: een verifier die met k = 1 rekent, mist hem.
 */
const SEED6 = own("seed6-gempty-4x4");
const SEED6_SOLUTION: Record<string, Cell> = { Ben: [0, 2], Bas: [2, 1], Daan: [1, 3], Anna: [3, 0] };
const MIXED = withSuspectClues(
  withSuspectClues(SEED6, "Ben", (clues) => clues.push({ type: "C-COL", k: 2 })),
  "Anna",
  (clues) => clues.push({ type: "C-ROW", k: 3 }),
);
const MIXED_REDUNDANT = [
  personClue("Ben", 0),
  personClue("Ben", 1),
  personClue("Bas", 0),
  personClue("Anna", 0),
  personClue("Anna", 2),
  globalClue(0),
];

interface Case {
  name: string;
  puzzle: Puzzle;
  redundant: ClueRef[];
  solution: Record<string, Cell>;
  killer: string;
}

/** Puzzels met precies de aangegeven overbodige clues (V-MINIMAL zakt). */
const WITH_REDUNDANT: Case[] = [
  {
    name: "k2puz4 met Anna 'derde kolom' vóór 'onder Ben'",
    puzzle: K2PUZ4_COL_FIRST,
    redundant: [personClue("Anna", 0)],
    solution: { Ben: [1, 1], Anna: [3, 2], Bas: [2, 3], Daan: [0, 0] },
    killer: "Anna",
  },
  {
    name: "k2puz met Bas' eerste clue twee keer",
    puzzle: K2PUZ_BAS_TWICE,
    redundant: [personClue("Bas", 0), personClue("Bas", 1)],
    solution: { Anna: [1, 2], Ben: [2, 1], Bas: [0, 0] },
    killer: "Ben",
  },
  {
    name: "4×4 met een enkele globale clue die overbodig is",
    puzzle: SEED6,
    redundant: [globalClue(0)],
    solution: SEED6_SOLUTION,
    killer: "Ben",
  },
  {
    name: "4×4 met het slachtoffer op plaats 3 van 4 en overbodige clues bij drie personen en globaal",
    puzzle: MIXED,
    redundant: MIXED_REDUNDANT,
    solution: SEED6_SOLUTION,
    killer: "Ben",
  },
];

/** Puzzels waarin elke weglaatbare clue nodig is, met de oplossing en moordenaar van het orakel. */
const MINIMAL: Case[] = [
  {
    name: "k3puz met Anna 'middelste rij' (3×3, met de hand)",
    puzzle: K3PUZ_ROW_ONE,
    redundant: [],
    solution: { Ben: [2, 0], Anna: [1, 2], Bas: [0, 1] },
    killer: "Bas",
  },
  {
    name: "4×4 waarin de enige clue van Ben logisch overbodig is en Bas' derde clue nodig is voor de graad",
    puzzle: own("seed95-4x4"),
    redundant: [],
    solution: { Ben: [0, 1], Bas: [2, 3], Daan: [3, 0], Anna: [1, 2] },
    killer: "Bas",
  },
  {
    name: "3×3 met een enkele globale clue die nodig is",
    puzzle: own("seed33-sole-global-3x3"),
    redundant: [],
    solution: { Anna: [2, 0], Eva: [0, 1], Emma: [1, 2] },
    killer: "Eva",
  },
  {
    name: "4×4 met een enkele globale clue die nodig is",
    puzzle: own("seed53-sole-global-4x4"),
    redundant: [],
    solution: { Anna: [3, 3], Ben: [0, 1], Bas: [1, 2], Eva: [2, 0] },
    killer: "Eva",
  },
];

// --- De puzzels uit src/fixtures/minimal/ontwerpen.json zijn geldig ---

test("ALG: de fixtures van deze test kloppen: elke eigen puzzel van de tester voor V-MINIMAL is structureel geldig", () => {
  for (const { name, puzzle } of [...WITH_REDUNDANT, ...MINIMAL]) {
    assert.deepEqual(validatePuzzle(puzzle), [], name);
  }
});

// --- Overbodige clues: exact welke en in welke volgorde ---

for (const { name, puzzle, redundant, solution, killer } of WITH_REDUNDANT) {
  test(`V-MINIMAL: ${name}: redundantClues is precies ${JSON.stringify(redundant.map(describeRef))}, failed precies ["V-MINIMAL"] en de oplossing blijft die van het orakel (V4, V25)`, () => {
    const result = verifyPuzzle(puzzle);
    assert.deepEqual(result.errors, []);
    assert.deepEqual(result.redundantClues, redundant);
    assert.deepEqual(result.failed, ["V-MINIMAL"]);
    assert.deepEqual(result.passed, allBut("V-MINIMAL"));
    assert.deepEqual(result.notChecked, []);
    assert.equal(result.solutionCount, 1);
    assert.deepEqual(result.solution, { formatVersion: 1, placements: solution });
    assert.equal(result.killer, killer);
  });
}

for (const { name, puzzle, redundant, solution, killer } of MINIMAL) {
  test(`V-MINIMAL: ${name}: elke weglaatbare clue is nodig, redundantClues is leeg en alle 12 eisen staan bij passed (V4, V25)`, () => {
    const result = verifyPuzzle(puzzle);
    assert.deepEqual(result.errors, []);
    assert.deepEqual(result.redundantClues, redundant);
    assert.deepEqual(result.passed, [...REQUIREMENTS]);
    assert.deepEqual(result.failed, []);
    assert.deepEqual(result.notChecked, []);
    assert.deepEqual(result.solution, { formatVersion: 1, placements: solution });
    assert.equal(result.killer, killer);
  });
}

test("V-MINIMAL: de lijst staat in de volgorde van de puzzel, niet op naam: Ben, Bas, Anna, met het slachtoffer Daan ertussen zonder de indexen van Anna te verschuiven", () => {
  assert.deepEqual(
    MIXED.persons.map((candidate) => `${candidate.name}:${candidate.role}`),
    ["Ben:suspect", "Bas:suspect", "Daan:victim", "Anna:suspect"],
  );
  const result = verifyPuzzle(MIXED);
  assert.deepEqual(result.redundantClues, MIXED_REDUNDANT);
  // Anna staat alfabetisch eerst, maar in de puzzel als laatste; haar derde clue heeft index 2.
  assert.deepEqual(result.redundantClues.slice(3), [personClue("Anna", 0), personClue("Anna", 2), globalClue(0)]);
  // Bas[1] en Anna[1] zijn de enige weglaatbare clues die nodig zijn.
  const needed = omittable(MIXED).filter((ref) => !result.redundantClues.some((other) => describeRef(other) === describeRef(ref)));
  assert.deepEqual(needed, [personClue("Bas", 1), personClue("Anna", 1)]);
});

test("V-MINIMAL: een overbodige clue die vooraan staat telt als index 0: zonder 'derde kolom' vóór 'onder Ben' is de puzzel nog op te lossen, zonder 'onder Ben' niet (D-3)", () => {
  const first = personClue("Anna", 0);
  const second = personClue("Anna", 1);
  // De clue die als nodig wordt herkend, staat na de overbodige: een lijst die na de eerste
  // weglating zijn staat niet terugzet, noemt hier ook Anna[1] overbodig.
  assert.equal(deduce(withoutClue(K2PUZ4_COL_FIRST, first), 2).solved, true);
  assert.equal(deduce(withoutClue(K2PUZ4_COL_FIRST, second), 2).solved, false);
  const result = verifyPuzzle(withoutClue(K2PUZ4_COL_FIRST, second));
  assert.equal(result.solutionCount, 2, "zonder 'onder Ben' zijn er meerdere oplossingen");
  assert.ok(result.failed.includes("V-UNIQUE"));
});

// --- De moordregel en de enige clue van een verdachte ---

test("R-CLUE-0: bij de 4×4-puzzel waarin Bens enige clue logisch overbodig is, staat Ben niet in redundantClues en is de puzzel minimaal", () => {
  const puzzle = own("seed95-4x4");
  const ben = person(puzzle, "Ben");
  assert.equal(ben.clues.length, 1);
  // Logisch overbodig: zonder zijn enige clue lost de redenering de puzzel nog op (en de puzzel
  // is dan structureel ongeldig, R-CLUE-0; de verifier doet dit zelf nooit).
  const withoutBen = withoutClue(puzzle, personClue("Ben", 0));
  assert.deepEqual(
    validatePuzzle(withoutBen).map((error) => error.rule),
    ["R-CLUE-0"],
  );
  assert.equal(deduce(withoutBen, 2).solved, true);
  assert.deepEqual(verifyPuzzle(puzzle).redundantClues, []);
});

test("R-KILL-1: de moordregel van k3puz met Anna 'middelste rij' is logisch overbodig en staat toch niet in redundantClues (met de hand: zie K3PUZ_ROW_ONE)", () => {
  const withoutKillRule = withoutClue(K3PUZ_ROW_ONE, personClue("Ben", 0));
  assert.deepEqual(
    validatePuzzle(withoutKillRule).map((error) => error.rule),
    ["R-CLUE-0"],
  );
  assert.equal(deduce(withoutKillRule, 2).solved, true);
  const result = verifyPuzzle(K3PUZ_ROW_ONE);
  assert.deepEqual(result.redundantClues, []);
  assert.deepEqual(result.passed, [...REQUIREMENTS]);
});

// --- De k van de graad: nodig als de puzzel zonder de clue meer dan twee clues per stap vraagt ---

test("D-3: Anna 'middelste rij' in k3puz is nodig, ook al blijft de puzzel zonder die clue uniek: de verkleinde puzzel is k3puz, uniek maar niet meer makkelijk", () => {
  const reduced = withoutClue(K3PUZ_ROW_ONE, personClue("Anna", 1));
  assert.deepEqual(reduced, design("k3puz"));
  const result = verifyPuzzle(reduced);
  assert.equal(result.solutionCount, 1);
  assert.deepEqual(result.solution, verifyPuzzle(K3PUZ_ROW_ONE).solution);
  assert.ok(result.failed.includes("V-DIFFICULTY"));
  assert.equal(deduce(reduced, 2).solved, false);
  assert.equal(deduce(reduced, 3).solved, true);
});

test("D-3: Bas' derde clue in de 4×4-puzzel met Bens enige logisch overbodige clue is nodig, ook al blijft de puzzel zonder die clue uniek", () => {
  const puzzle = own("seed95-4x4");
  const reduced = withoutClue(puzzle, personClue("Bas", 2));
  assert.deepEqual(validatePuzzle(reduced), []);
  const result = verifyPuzzle(reduced);
  assert.equal(result.solutionCount, 1);
  assert.deepEqual(result.solution, verifyPuzzle(puzzle).solution);
  assert.ok(result.failed.includes("V-DIFFICULTY"));
  assert.equal(deduce(reduced, 2).solved, false);
  assert.equal(deduce(reduced, 3).solved, true);
});

test("V-MINIMAL: zonder gehaalde V-DIFFICULTY is er geen oordeel over V-MINIMAL (besluit V36): k3puz4 met Bas' eerste clue twee keer vraagt drie clues per stap, dus V-DIFFICULTY staat bij failed, V-MINIMAL bij notChecked en redundantClues is leeg, ook al zijn beide kopieën met k = 3 overbodig", () => {
  // De kopieën zijn pas overbodig met drie clues per denkstap: dat is niet de graad van `makkelijk`.
  // De puzzel haalt V-DIFFICULTY dus niet, en dan wordt V-MINIMAL niet beoordeeld (besluit V36).
  for (const ref of [personClue("Bas", 0), personClue("Bas", 1)]) {
    const reduced = withoutClue(K3PUZ4_BAS_TWICE, ref);
    assert.equal(deduce(reduced, 2).solved, false, describeRef(ref));
    assert.equal(deduce(reduced, 3).solved, true, describeRef(ref));
  }
  const result = verifyPuzzle(K3PUZ4_BAS_TWICE);
  assert.deepEqual(result.errors, []);
  assert.equal(result.solutionCount, 1);
  assert.ok(result.failed.includes("V-DIFFICULTY"));
  assert.ok(result.notChecked.includes("V-MINIMAL"));
  assert.ok(!result.passed.includes("V-MINIMAL") && !result.failed.includes("V-MINIMAL"));
  assert.deepEqual(result.redundantClues, []);
});

// --- Nodig voor de uniciteit ---

test("V-MINIMAL: de enige globale clue van een puzzel kan nodig zijn: zonder hem zijn er meerdere oplossingen (V25, S-1)", () => {
  for (const name of ["seed33-sole-global-3x3", "seed53-sole-global-4x4"]) {
    const puzzle = own(name);
    assert.equal(puzzle.globalClues.length, 1, name);
    const reduced = withoutClue(puzzle, globalClue(0));
    assert.deepEqual(validatePuzzle(reduced), [], name);
    const result = verifyPuzzle(reduced);
    assert.equal(result.solutionCount, 2, name);
    assert.ok(result.failed.includes("V-UNIQUE"), name);
  }
});

test("V-MINIMAL: in de gemengde 4×4-puzzel zijn Bas[1] en Anna[1] de enige clues waar de uniciteit aan hangt: zonder hen zijn er twee oplossingen (S-1)", () => {
  for (const ref of [personClue("Bas", 1), personClue("Anna", 1)]) {
    const result = verifyPuzzle(withoutClue(MIXED, ref));
    assert.equal(result.solutionCount, 2, describeRef(ref));
    assert.ok(result.failed.includes("V-UNIQUE"), describeRef(ref));
  }
});

// --- Kruiscontrole met S-1: wat overbodig heet, laat de puzzel uniek ---

for (const { name, puzzle, solution, killer } of WITH_REDUNDANT) {
  test(`V-MINIMAL: ${name}: elke overbodige clue weglaten laat de puzzel uniek, met dezelfde oplossing en moordenaar (V-UNIQUE, S-1, §6.2)`, () => {
    const full = verifyPuzzle(puzzle);
    assert.ok(full.redundantClues.length > 0, name);
    for (const ref of full.redundantClues) {
      const label = `${name} zonder ${describeRef(ref)}`;
      const reduced = withoutClue(puzzle, ref);
      assert.deepEqual(validatePuzzle(reduced), [], label);
      const result = verifyPuzzle(reduced);
      assert.equal(result.solutionCount, 1, label);
      assert.deepEqual(result.solution, { formatVersion: 1, placements: solution }, label);
      assert.equal(result.killer, killer, label);
    }
  });
}

// --- Twee wegen naar hetzelfde antwoord ---

test("V-MINIMAL, V-DIFFICULTY: redundantClues is precies de weglaatbare clues zonder welke de puzzel nog makkelijk is (V-DIFFICULTY van de verkleinde puzzel passed)", () => {
  for (const { name, puzzle } of [...WITH_REDUNDANT, ...MINIMAL]) {
    const expected = omittable(puzzle).filter((ref) => verifyPuzzle(withoutClue(puzzle, ref)).passed.includes("V-DIFFICULTY"));
    assert.deepEqual(verifyPuzzle(puzzle).redundantClues, expected, name);
  }
});

test("V-MINIMAL: failed bevat V-MINIMAL precies dan als redundantClues niet leeg is, en elke ref heeft de vorm van uninformativeClues (scope en person of alleen scope, plus index)", () => {
  for (const { name, puzzle } of [...WITH_REDUNDANT, ...MINIMAL]) {
    const result = verifyPuzzle(puzzle);
    assert.equal(result.failed.includes("V-MINIMAL"), result.redundantClues.length > 0, name);
    assert.equal(result.passed.includes("V-MINIMAL"), result.redundantClues.length === 0, name);
    const seen = new Set<string>();
    for (const ref of result.redundantClues) {
      const label = `${name} ${describeRef(ref)}`;
      assert.deepEqual(Object.keys(ref).sort(), ref.scope === "global" ? ["index", "scope"] : ["index", "person", "scope"], label);
      assert.ok(Number.isInteger(ref.index) && ref.index >= 0, label);
      assert.ok(!seen.has(describeRef(ref)), `dubbel: ${label}`);
      seen.add(describeRef(ref));
    }
  }
});

// --- V-MINIMAL en V-CLUE-INFORMATIVE zijn onafhankelijk (andere kant dan bij de golden fixtures) ---

test("V-MINIMAL: een nietszeggende clue kan nodig zijn: k3puz4 met Eva 'niet precies drie kolommen links van Ben' zakt op V-CLUE-INFORMATIVE maar niet op V-MINIMAL, omdat zonder die clue drie clues per stap nodig zijn", () => {
  const puzzle = K3PUZ4_NEGATIVE_OFFSET;
  const extra = personClue("Eva", 1);
  const result = verifyPuzzle(puzzle);
  assert.deepEqual(result.errors, []);
  assert.deepEqual(result.uninformativeClues, [extra]);
  assert.deepEqual(result.redundantClues, []);
  assert.deepEqual(result.failed, ["V-CLUE-INFORMATIVE"]);
  assert.deepEqual(result.passed, allBut("V-CLUE-INFORMATIVE"));
  assert.deepEqual(result.notChecked, []);
  assert.equal(result.killer, "Bas");
  // Zonder die clue is dit k3puz4: nog uniek, maar niet meer makkelijk.
  const reduced = withoutClue(puzzle, extra);
  assert.deepEqual(reduced, design("k3puz4"));
  const without = verifyPuzzle(reduced);
  assert.equal(without.solutionCount, 1);
  assert.ok(without.failed.includes("V-DIFFICULTY"));
});

// --- Het oordeel hangt niet af van eerdere aanroepen of van de volgorde van de personen ---

test("ALG: verifyPuzzle onthoudt niets tussen aanroepen: A, B, A geeft twee keer hetzelfde oordeel over A, ook als B een andere puzzel zonder overbodige clues is", () => {
  const first = verifyPuzzle(MIXED);
  const other = verifyPuzzle(K3PUZ_ROW_ONE);
  const second = verifyPuzzle(MIXED);
  assert.deepEqual(other.redundantClues, []);
  assert.deepEqual(second, first);
  assert.deepEqual(verifyPuzzle(K3PUZ_ROW_ONE), other);
});

test("ALG: de personen in omgekeerde volgorde geven dezelfde overbodige clues, nu in de volgorde van die puzzel: Anna, Bas, Ben en de globale clue", () => {
  const reversed: Puzzle = { ...structuredClone(MIXED), persons: structuredClone(MIXED).persons.reverse() };
  assert.deepEqual(
    reversed.persons.map((candidate) => candidate.name),
    ["Anna", "Daan", "Bas", "Ben"],
  );
  const result = verifyPuzzle(reversed);
  assert.deepEqual(result.redundantClues, [
    personClue("Anna", 0),
    personClue("Anna", 2),
    personClue("Bas", 0),
    personClue("Ben", 0),
    personClue("Ben", 1),
    globalClue(0),
  ]);
  assert.deepEqual(result.failed, ["V-MINIMAL"]);
});

test("ALG: de eisen 'passed', 'failed' en 'notChecked' van een puzzel met overbodige clues samen zijn precies de 12 eisen, zonder dubbelen", () => {
  for (const { name, puzzle } of [...WITH_REDUNDANT, ...MINIMAL]) {
    const result = verifyPuzzle(puzzle);
    assert.deepEqual([...result.passed, ...result.failed, ...result.notChecked].sort(), [...REQUIREMENTS].sort(), name);
  }
});
