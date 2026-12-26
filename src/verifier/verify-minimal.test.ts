import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import type { ClueRef } from "../clues/failing-clues.js";
import type { GlobalClue, SuspectClue } from "../model/clue.js";
import { parsePuzzle, type Puzzle } from "../model/puzzle.js";
import { validatePuzzle } from "../model/validate-puzzle.js";
import { deduce } from "./deduce.js";
import { loadGoldenFixtures, withoutClue, type GoldenFixture } from "./golden-fixtures.js";
import { readRawFixtures, withMeaninglessClue } from "./golden-orakel.js";
import { UNIQUE_KILLER, UNIQUE_SOLUTION, minimalPuzzle, uniquePuzzle } from "./small-puzzles-fixture.js";
import { REQUIREMENTS, verifyPuzzle, type Requirement, type VerifyResult } from "./verify.js";

/*
 * V-MINIMAL in de verifier (spec §5, S-4, besluiten V4, V25 en V36): een clue is overbodig als
 * de denkstappen van de graad (§6.2, hier `makkelijk`: hoogstens twee clues per stap) de puzzel
 * zonder die clue nog volledig oplossen. De enige clue van een verdachte en de moordregel
 * vallen erbuiten; globale clues tellen mee. V-MINIMAL wordt alleen beoordeeld als
 * V-DIFFICULTY gehaald is.
 *
 * De verifier zoekt per weggelaten clue niet opnieuw naar oplossingen (S-1). Dat doen deze
 * tests wel, als kruiscontrole: wat de verifier overbodig noemt, laat de puzzel uniek; en
 * bij de golden fixtures breekt elke weglating de uniciteit, los van de denkstappen.
 *
 * Overbodige clues bij `gemiddeld` staan in verify-gemiddeld.test.ts.
 *
 * De snelheid en de kruiscontrole op de drukke 6×6-puzzel staan in verify-minimal-busy.test.ts.
 */

const personClue = (person: string, index: number): ClueRef => ({ scope: "person", person, index });
const globalClue = (index: number): ClueRef => ({ scope: "global", index });

/** De eisen zonder `drop`, in de volgorde van de spec. */
const allBut = (...drop: Requirement[]): Requirement[] => REQUIREMENTS.filter((id) => !drop.includes(id));

const GOLDEN = loadGoldenFixtures();
function golden(name: string): GoldenFixture {
  const fixture = GOLDEN.find((candidate) => candidate.name === name);
  assert.ok(fixture !== undefined, `geen golden fixture ${name}`);
  return fixture;
}

/** De golden fixtures die op hun graad slagen (zie de README bij de fixtures); villa-6x6 is `gemiddeld`. */
const ON_LEVEL_GOLDEN = ["tuinhuis-4x4", "landhuis-6x6", "feest-6x6", "villa-6x6"];

interface Outcomes {
  designs: Record<string, { puzzle: unknown }>;
}
const OUTCOMES = JSON.parse(
  readFileSync(new URL("../../src/fixtures/denkstappen/uitkomsten.json", import.meta.url), "utf8"),
) as Outcomes;

/** De puzzel van een ontwerp van de tester uit src/fixtures/denkstappen/uitkomsten.json, elke keer vers. */
function design(name: string): Puzzle {
  const entry = OUTCOMES.designs[name];
  assert.ok(entry !== undefined, `geen ontwerp ${name}`);
  const result = parsePuzzle(JSON.stringify(entry.puzzle));
  assert.ok(result.ok, name);
  return result.value;
}

/** Een kopie van `puzzle` met `clue` achteraan bij de verdachte `name`. */
function withPersonClue(puzzle: Puzzle, name: string, clue: SuspectClue): Puzzle {
  const copy = structuredClone(puzzle);
  const person = copy.persons.find((candidate) => candidate.name === name);
  assert.ok(person !== undefined && person.role === "suspect", `geen verdachte ${name}`);
  person.clues.push(clue);
  return copy;
}

/** Een kopie van `puzzle` met `clue` achteraan bij de globale clues. */
function withGlobalClue(puzzle: Puzzle, clue: GlobalClue): Puzzle {
  const copy = structuredClone(puzzle);
  copy.globalClues.push(clue);
  return copy;
}

/**
 * De clues die V-MINIMAL beoordeelt (§5): elke clue van een verdachte met minstens twee clues
 * en elke globale clue, in de volgorde van de puzzel. De enige clue van een verdachte en de
 * moordregel van het slachtoffer horen er niet bij.
 */
function omittable(puzzle: Puzzle): ClueRef[] {
  return [
    ...puzzle.persons
      .filter((person) => person.role === "suspect" && person.clues.length >= 2)
      .flatMap((person) => person.clues.map((_, index) => personClue(person.name, index))),
    ...puzzle.globalClues.map((_, index) => globalClue(index)),
  ];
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

/**
 * Het oordeel per puzzel, één keer berekend: een 6×6-puzzel verifiëren kost tijd. De sleutel
 * is de inhoud van de puzzel, zodat een puzzel zonder zijn dubbele clue het oordeel van de
 * golden fixture zelf hergebruikt.
 */
const VERDICTS = new Map<string, VerifyResult>();
function verified(puzzle: Puzzle): VerifyResult {
  const key = JSON.stringify(puzzle);
  let result = VERDICTS.get(key);
  if (result === undefined) {
    result = verifyPuzzle(puzzle);
    VERDICTS.set(key, result);
  }
  return result;
}

// --- De puzzels met een overbodige clue ---

/** Golden `name` met de nietszeggende clue van `withMeaninglessClue`: "niet naast een X", X staat niet op het bord. */
function withMeaningless(name: string): Puzzle {
  const fixture = readRawFixtures().find((candidate) => candidate.name === name);
  assert.ok(fixture !== undefined, `geen golden fixture ${name}`);
  const result = parsePuzzle(JSON.stringify(withMeaninglessClue(fixture).puzzle));
  assert.ok(result.ok, name);
  return result.value;
}

const LANDHUIS_HENK_TWICE = withPersonClue(golden("landhuis-6x6").puzzle, "Henk", { type: "C-BESIDE", object: "table" });
const FEEST_NO_EMPTY_TWICE = withGlobalClue(golden("feest-6x6").puzzle, { type: "G-NO-EMPTY" });
const LANDHUIS_EMPTY_TWICE = withGlobalClue(golden("landhuis-6x6").puzzle, { type: "G-EMPTY-ROOM", room: "eetkamer" });
const K2PUZ4_ANNA_COL = withPersonClue(design("k2puz4"), "Anna", { type: "C-COL", k: 2 });

const UNIQUE = uniquePuzzle();

/** Elke testpuzzel met een overbodige clue: wat `redundantClues` moet zijn en wat er verder zakt. */
const REDUNDANT: Array<{ name: string; puzzle: Puzzle; redundant: ClueRef[]; failed: Requirement[] }> = [
  { name: "uniquePuzzle", puzzle: UNIQUE, redundant: [globalClue(0)], failed: ["V-MINIMAL"] },
  { name: "k2puz4 met Anna 'derde kolom'", puzzle: K2PUZ4_ANNA_COL, redundant: [personClue("Anna", 1)], failed: ["V-MINIMAL"] },
  {
    name: "landhuis-6x6 met Henk twee keer 'stond naast een tafel'",
    puzzle: LANDHUIS_HENK_TWICE,
    redundant: [personClue("Henk", 0), personClue("Henk", 1)],
    failed: ["V-MINIMAL"],
  },
  {
    name: "feest-6x6 met twee keer 'er was geen lege kamer'",
    puzzle: FEEST_NO_EMPTY_TWICE,
    redundant: [globalClue(0), globalClue(1)],
    failed: ["V-MINIMAL"],
  },
  {
    name: "landhuis-6x6 met twee keer 'niemand was in de eetkamer'",
    puzzle: LANDHUIS_EMPTY_TWICE,
    redundant: [globalClue(0), globalClue(2)],
    failed: ["V-MINIMAL"],
  },
  {
    name: "tuinhuis-4x4 met een nietszeggende clue",
    puzzle: withMeaningless("tuinhuis-4x4"),
    redundant: [personClue("Bram", 2)],
    failed: ["V-CLUE-INFORMATIVE", "V-MINIMAL"],
  },
  {
    name: "landhuis-6x6 met een nietszeggende clue",
    puzzle: withMeaningless("landhuis-6x6"),
    redundant: [personClue("Henk", 1)],
    failed: ["V-CLUE-INFORMATIVE", "V-MINIMAL"],
  },
  {
    name: "feest-6x6 met een nietszeggende clue",
    puzzle: withMeaningless("feest-6x6"),
    redundant: [personClue("Femke", 1)],
    failed: ["V-CLUE-INFORMATIVE", "V-MINIMAL"],
  },
  {
    name: "villa-6x6 (gemiddeld) met een nietszeggende clue",
    puzzle: withMeaningless("villa-6x6"),
    redundant: [personClue("Esther", 2)],
    failed: ["V-CLUE-INFORMATIVE", "V-MINIMAL"],
  },
];

// --- Minimaal: de golden fixtures ---

for (const name of ON_LEVEL_GOLDEN) {
  test(`V-MINIMAL: golden ${name} is minimaal: V-MINIMAL staat bij passed, redundantClues is leeg en alle 12 eisen staan bij passed (S-4, besluit V36)`, () => {
    const result = verified(golden(name).puzzle);
    assert.deepEqual(result.redundantClues, []);
    assert.deepEqual(result.passed, [...REQUIREMENTS]);
    assert.deepEqual(result.failed, []);
    assert.deepEqual(result.notChecked, []);
  });
}

/**
 * De clues van de golden fixtures die mogen worden weggelaten, met de hand uit de puzzels
 * overgenomen (zie de tabel in de README bij de fixtures). atelier-6x6 staat er ook in: hij
 * zakt op V-DIFFICULTY en wordt dus niet op V-MINIMAL beoordeeld, maar ook daar is elke
 * weglaatbare clue nodig voor de uniciteit.
 */
const GOLDEN_OMITTABLE: Record<string, ClueRef[]> = {
  "tuinhuis-4x4": [personClue("Bram", 0), personClue("Bram", 1)],
  "landhuis-6x6": [globalClue(0), globalClue(1)],
  "feest-6x6": [personClue("Ruben", 0), personClue("Ruben", 1), globalClue(0)],
  "atelier-6x6": [personClue("Daan", 0), personClue("Daan", 1), personClue("Karin", 0), personClue("Karin", 1)],
  "villa-6x6": [personClue("Esther", 0), personClue("Esther", 1), personClue("Noor", 0), personClue("Noor", 1), globalClue(0)],
};

test("V-MINIMAL: voor elke golden fixture is vastgelegd welke clues mogen worden weggelaten, en elke fixture die zijn graad haalt staat in ON_LEVEL_GOLDEN", () => {
  assert.deepEqual(Object.keys(GOLDEN_OMITTABLE).sort(), GOLDEN.map((fixture) => fixture.name).sort());
  assert.deepEqual([...ON_LEVEL_GOLDEN, "atelier-6x6"].sort(), GOLDEN.map((fixture) => fixture.name).sort());
});

for (const name of Object.keys(GOLDEN_OMITTABLE)) {
  test(`V-MINIMAL: golden ${name}: elke clue die mag worden weggelaten is nodig voor de uniciteit: zonder die clue telt de verifier twee oplossingen en staan V-UNIQUE, V-LOGIC en V-DIFFICULTY bij failed (S-1, §7 Mutatie)`, () => {
    const { puzzle } = golden(name);
    const refs = omittable(puzzle);
    assert.deepEqual(refs, GOLDEN_OMITTABLE[name]);
    for (const ref of refs) {
      const label = JSON.stringify(ref);
      const reduced = withoutClue(puzzle, ref);
      assert.deepEqual(validatePuzzle(reduced), [], label);
      // De backtracking van S-1 vindt een tweede oplossing: dit oordeel hangt niet af van de denkstappen.
      const result = verifyPuzzle(reduced);
      assert.equal(result.solutionCount, 2, label);
      for (const id of ["V-UNIQUE", "V-LOGIC", "V-DIFFICULTY"] as const) {
        assert.ok(result.failed.includes(id), `${label}: ${id}`);
      }
      // Zonder gehaalde V-DIFFICULTY wordt de verkleinde puzzel zelf niet op V-MINIMAL beoordeeld.
      assert.ok(result.notChecked.includes("V-MINIMAL"), label);
      assert.deepEqual(result.redundantClues, [], label);
    }
  });
}

// --- De uitzonderingen: de enige clue van een verdachte en de moordregel ---

test("V-MINIMAL: de enige clue van een verdachte blijft staan, ook als hij logisch overbodig is: minimalPuzzle haalt alle 12 eisen, met moordenaar Daan (R-CLUE-0, besluit V4)", () => {
  const puzzle = minimalPuzzle();
  const bas = puzzle.persons.find((person) => person.name === "Bas");
  assert.deepEqual(bas?.clues, [{ type: "C-ROOM", room: "keuken" }]);
  // Logisch overbodig: zonder de clue van Bas lossen de denkstappen de puzzel nog op. Die puzzel
  // is structureel ongeldig (R-CLUE-0) en dient hier alleen om te laten zien dat een verifier
  // die ook de enige clue van een verdachte weglaat, Bas' clue zou melden.
  const withoutBas = withoutClue(puzzle, personClue("Bas", 0));
  assert.deepEqual(
    validatePuzzle(withoutBas).map((error) => error.rule),
    ["R-CLUE-0"],
  );
  assert.equal(deduce(withoutBas, 2).solved, true);

  const result = verifyPuzzle(puzzle);
  assert.deepEqual(result.errors, []);
  assert.deepEqual(result.redundantClues, []);
  assert.deepEqual(result.passed, [...REQUIREMENTS]);
  assert.deepEqual(result.failed, []);
  assert.deepEqual(result.notChecked, []);
  assert.equal(result.solutionCount, 1);
  assert.deepEqual(result.solution, UNIQUE_SOLUTION);
  assert.equal(result.killer, UNIQUE_KILLER);
});

test("V-MINIMAL: de moordregel valt erbuiten: in minimalPuzzle en uniquePuzzle lossen de denkstappen de puzzel ook zonder R-KILL-1 op, en toch staat geen clue van het slachtoffer in redundantClues (R-KILL-1, R-CLUE-0)", () => {
  for (const [label, puzzle] of [
    ["minimalPuzzle", minimalPuzzle()],
    ["uniquePuzzle", uniquePuzzle()],
  ] as const) {
    const iris = puzzle.persons.find((person) => person.role === "victim");
    assert.equal(iris?.name, "Iris", label);
    assert.deepEqual(iris?.clues, [{ type: "R-KILL-1" }], label);
    // Logisch overbodig: zonder de moordregel lossen de denkstappen de puzzel nog op. Die puzzel
    // is structureel ongeldig (R-CLUE-0); zie de test hierboven.
    const withoutKillRule = withoutClue(puzzle, personClue("Iris", 0));
    assert.deepEqual(
      validatePuzzle(withoutKillRule).map((error) => error.rule),
      ["R-CLUE-0"],
      label,
    );
    assert.equal(deduce(withoutKillRule, 2).solved, true, label);

    const result = verifyPuzzle(puzzle);
    assert.ok(!result.notChecked.includes("V-MINIMAL"), label);
    assert.deepEqual(
      result.redundantClues.filter((ref) => ref.scope === "person" && ref.person === "Iris"),
      [],
      label,
    );
  }
});

// --- Overbodige clues ---

for (const { name, puzzle, redundant, failed } of REDUNDANT) {
  test(`V-MINIMAL: ${name}: redundantClues is precies ${JSON.stringify(redundant.map(describeRef))} en failed is precies ${JSON.stringify(failed)} (besluiten V4 en V25)`, () => {
    const result = verified(puzzle);
    assert.deepEqual(result.errors, []);
    assert.deepEqual(result.redundantClues, redundant);
    assert.deepEqual(result.failed, failed);
    assert.deepEqual(result.passed, allBut(...failed));
    assert.deepEqual(result.notChecked, []);
  });
}

function describeRef(ref: ClueRef): string {
  return ref.scope === "global" ? `globaal ${ref.index}` : `${ref.person}[${ref.index}]`;
}

test("V-MINIMAL: een clue die er dubbel staat is overbodig maar niet nietszeggend: bij landhuis-6x6 met Henk twee keer 'stond naast een tafel' staat V-CLUE-INFORMATIVE bij passed", () => {
  const result = verified(LANDHUIS_HENK_TWICE);
  assert.deepEqual(result.uninformativeClues, []);
  assert.ok(result.passed.includes("V-CLUE-INFORMATIVE"));
});

test("V-MINIMAL: V-MINIMAL en V-CLUE-INFORMATIVE rapporteren elk apart: een nietszeggende clue bij een golden fixture die zijn graad haalt staat in uninformativeClues én in redundantClues", () => {
  const cases = REDUNDANT.filter(({ failed }) => failed.includes("V-CLUE-INFORMATIVE"));
  assert.equal(cases.length, ON_LEVEL_GOLDEN.length);
  for (const { name, puzzle, redundant } of cases) {
    const result = verified(puzzle);
    assert.equal(redundant.length, 1, name);
    assert.deepEqual(result.uninformativeClues, redundant, name);
    assert.deepEqual(result.redundantClues, redundant, name);
  }
});

test("V-MINIMAL: overbodig wordt beoordeeld met de k van de graad, niet met de kleinste k die de puzzel oplost: k2puz4 met Anna 'derde kolom' is met één clue per stap op te lossen en zonder die clue niet, en toch is de clue overbodig (D-3, D-5)", () => {
  const extra = personClue("Anna", 1);
  assert.equal(deduce(K2PUZ4_ANNA_COL, 1).solved, true);
  // Zonder de nieuwe clue is dit k2puz4 zelf: precies twee clues per denkstap.
  const reduced = withoutClue(K2PUZ4_ANNA_COL, extra);
  assert.deepEqual(reduced, design("k2puz4"));
  assert.equal(deduce(reduced, 1).solved, false);
  assert.equal(deduce(reduced, 2).solved, true);

  const result = verified(K2PUZ4_ANNA_COL);
  assert.ok(result.failed.includes("V-MINIMAL"));
  assert.deepEqual(result.redundantClues, [extra]);
});

test("V-MINIMAL: nog uniek maar niet meer makkelijk betekent nodig: k3puz4 met Eva 'vierde kolom' haalt alle 12 eisen met moordenaar Bas, terwijl k3puz4 zelf één oplossing heeft en op V-DIFFICULTY zakt (D-3, V-UNIQUE)", () => {
  const base = verifyPuzzle(design("k3puz4"));
  assert.equal(base.solutionCount, 1);
  assert.ok(base.failed.includes("V-DIFFICULTY"));

  const puzzle = withPersonClue(design("k3puz4"), "Eva", { type: "C-COL", k: 3 });
  // Vier clues mogen worden weggelaten: de twee van Bas en de twee van Eva, met de nieuwe als Eva[1].
  assert.deepEqual(omittable(puzzle), [personClue("Bas", 0), personClue("Bas", 1), personClue("Eva", 0), personClue("Eva", 1)]);
  assert.deepEqual(withoutClue(puzzle, personClue("Eva", 1)), design("k3puz4"));
  const result = verifyPuzzle(puzzle);
  assert.deepEqual(result.errors, []);
  assert.deepEqual(result.redundantClues, []);
  assert.deepEqual(result.passed, [...REQUIREMENTS]);
  assert.equal(result.solutionCount, 1);
  assert.deepEqual(result.solution, base.solution);
  assert.equal(result.killer, "Bas");
});

// --- Kruiscontrole met S-1: overbodig betekent nog uniek ---

function withDifficulty(puzzle: Puzzle, difficulty: string): Puzzle {
  const copy = structuredClone(puzzle);
  (copy as { difficulty: string }).difficulty = difficulty;
  return copy;
}

/**
 * §6.2 (opgelost): lossen de denkstappen de verkleinde puzzel volledig op, dan heeft hij precies
 * één oplossing, en dat is die van de volledige puzzel. De verifier zoekt dat niet na; deze
 * controle wel, met de backtracking van S-1 op de verkleinde puzzel.
 * Dezelfde controle op busyPuzzle staat in verify-minimal-busy.test.ts.
 */
function assertStillUnique(name: string, puzzle: Puzzle): void {
  const full = verified(puzzle);
  assert.equal(full.solutionCount, 1, name);
  assert.ok(full.redundantClues.length > 0, `${name}: geen overbodige clue om weg te laten`);
  for (const ref of full.redundantClues) {
    const label = `${name} zonder ${describeRef(ref)}`;
    const reduced = withoutClue(puzzle, ref);
    assert.deepEqual(validatePuzzle(reduced), [], label);
    const result = verified(reduced);
    assert.equal(result.solutionCount, 1, label);
    assert.deepEqual(result.solution, full.solution, label);
    assert.equal(result.killer, full.killer, label);
  }
}

for (const { name, puzzle } of REDUNDANT) {
  test(`V-MINIMAL: ${name}: elke overbodige clue weglaten laat de puzzel uniek, met dezelfde oplossing en moordenaar (V-UNIQUE, S-1, §6.2)`, () => {
    assertStillUnique(name, puzzle);
  });
}

// --- Zonder gehaalde V-DIFFICULTY wordt V-MINIMAL niet beoordeeld (besluit V36) ---

const NOT_JUDGED: Array<{ name: string; puzzle: () => Puzzle; difficultyIn: "failed" | "notChecked" }> = [
  { name: "golden atelier-6x6, die drie clues per denkstap vraagt", puzzle: () => golden("atelier-6x6").puzzle, difficultyIn: "failed" },
  {
    name: 'golden tuinhuis-4x4 met difficulty "gemiddeld", die al met twee clues per denkstap op te lossen is (D-5)',
    puzzle: () => withDifficulty(golden("tuinhuis-4x4").puzzle, "gemiddeld"),
    difficultyIn: "failed",
  },
  {
    name: 'golden tuinhuis-4x4 met difficulty "moeilijk"',
    puzzle: () => withDifficulty(golden("tuinhuis-4x4").puzzle, "moeilijk"),
    difficultyIn: "notChecked",
  },
  { name: "ontwerp two, met twee oplossingen", puzzle: () => design("two"), difficultyIn: "failed" },
  {
    name: "uniquePuzzle met een R-CLUE-5-fout",
    puzzle: () => withPersonClue(uniquePuzzle(), "Anna", { type: "C-WITH", person: "Anna" }),
    difficultyIn: "notChecked",
  },
  {
    name: 'uniquePuzzle met difficulty "Makkelijk" (D-1)',
    puzzle: () => withDifficulty(uniquePuzzle(), "Makkelijk"),
    difficultyIn: "failed",
  },
];

for (const { name, puzzle, difficultyIn } of NOT_JUDGED) {
  test(`V-MINIMAL: ${name}: V-DIFFICULTY staat bij ${difficultyIn}, dus V-MINIMAL staat bij notChecked en redundantClues is leeg (S-4, besluit V36)`, () => {
    const result = verifyPuzzle(puzzle());
    assert.ok(result[difficultyIn].includes("V-DIFFICULTY"));
    assert.ok(result.notChecked.includes("V-MINIMAL"));
    assert.ok(!result.passed.includes("V-MINIMAL") && !result.failed.includes("V-MINIMAL"));
    assert.deepEqual(result.redundantClues, []);
  });
}

test("V-MINIMAL: uniquePuzzle heeft een overbodige globale clue, maar met een hogere graad of een fout wordt die niet gemeld: het oordeel hangt aan V-DIFFICULTY, niet aan de clue (besluit V36)", () => {
  assert.deepEqual(verified(UNIQUE).redundantClues, [globalClue(0)]);
  for (const difficulty of ["gemiddeld", "moeilijk", "Makkelijk"]) {
    const result = verifyPuzzle(withDifficulty(uniquePuzzle(), difficulty));
    assert.ok(result.notChecked.includes("V-MINIMAL"), difficulty);
    assert.deepEqual(result.redundantClues, [], difficulty);
  }
});

// --- Algemeen ---

test("ALG: verifyPuzzle wijzigt een diep bevroren puzzel niet bij het weglaten van clues, en geeft twee keer hetzelfde resultaat", () => {
  for (const [label, puzzle] of [
    ["uniquePuzzle", uniquePuzzle()],
    ["landhuis-6x6 met Henk twee keer 'stond naast een tafel'", LANDHUIS_HENK_TWICE],
  ] as const) {
    const before = structuredClone(puzzle);
    const frozen = deepFreeze(structuredClone(puzzle));
    let first: VerifyResult | undefined;
    let second: VerifyResult | undefined;
    assert.doesNotThrow(() => {
      first = verifyPuzzle(frozen);
      second = verifyPuzzle(frozen);
    }, label);
    assert.deepEqual(frozen, before, label);
    assert.deepEqual(second, first, label);
    // De controle raakt de weglatingen: V-MINIMAL is beoordeeld en er is een overbodige clue.
    assert.ok(first?.failed.includes("V-MINIMAL"), label);
  }
});
