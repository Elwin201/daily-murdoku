import { test } from "node:test";
import assert from "node:assert/strict";
import { isDeepStrictEqual } from "node:util";
import { failingClues, type ClueRef } from "../clues/failing-clues.js";
import { killer } from "../clues/holds.js";
import type { Clue } from "../model/clue.js";
import type { Cell } from "../model/puzzle.js";
import { validateSolution } from "../model/solution.js";
import { validatePuzzle } from "../model/validate-puzzle.js";
import { deduce } from "./deduce.js";
import { reordered } from "./deduce-puzzles-fixture.js";
import { loadGoldenFixtures, withClueNegated, withoutClue, type GoldenFixture } from "./golden-fixtures.js";
import { REQUIREMENTS, verifyPuzzle, type Requirement, type VerifyResult } from "./verify.js";

/*
 * De golden fixtures van de verifier (spec §7, Golden en Mutatie): handgemaakte puzzels met
 * een bekende oplossing en moordenaar, in src/fixtures/golden/. De deductie waarom de
 * oplossing uniek is, staat per fixture in <naam>.md, met de denkstappen van §6.2 voor zijn
 * graad. De README daar zegt wat de set bewijst en welke fixture op zijn graad slaagt of zakt
 * (§7, Moeilijkheid). De fixtures die slagen zijn ook minimaal (V-MINIMAL).
 *
 * De tests lopen over elke fixture in die map. Een 6×6-puzzel doorzoeken kost tijd, dus het
 * oordeel over de ongewijzigde puzzel wordt per fixture één keer berekend.
 */
const FIXTURES = loadGoldenFixtures();

const verdicts = new Map<string, VerifyResult>();
function verified(fixture: GoldenFixture): VerifyResult {
  let result = verdicts.get(fixture.name);
  if (result === undefined) {
    result = verifyPuzzle(fixture.puzzle);
    verdicts.set(fixture.name, result);
  }
  return result;
}

/**
 * De eisen die elke golden fixture haalt. V-LOGIC, V-MINIMAL en V-DIFFICULTY hangen af van de
 * fixture (zie `MIN_CLUES`).
 */
const GOLDEN_REQUIREMENTS: Requirement[] = [
  "V-STRUCT",
  "V-SOLVABLE",
  "V-UNIQUE",
  "V-KILLER",
  "V-CLUE-TRUE",
  "V-CLUE-WELLFORMED",
  "V-CLUE-PER-PERSON",
  "V-CLUE-NO-REVEAL",
  "V-CLUE-INFORMATIVE",
];

/**
 * Het kleinste aantal clues per denkstap (spec §6.2) waarmee de puzzel volledig op te lossen
 * is, per fixture. Met de hand uitgewerkt in `<naam>.md`, onder "Denkstappen (k = ...)". Een
 * fixture is `makkelijk` als dit hoogstens 2 is (D-3) en `gemiddeld` als dit precies 3 is
 * (D-6). Elke fixture staat hier.
 */
const MIN_CLUES: Record<string, number> = {
  "tuinhuis-4x4": 1,
  "landhuis-6x6": 1,
  "feest-6x6": 2,
  "atelier-6x6": 3,
  "villa-6x6": 3,
};

/** De fixtures met `difficulty` `gemiddeld` (D-6); alle andere zijn als `makkelijk` ingediend. */
const MEDIUM = ["villa-6x6"];

/** De waarden van maxClues die de tests langslopen. */
const KS = [0, 1, 2, 3];

const cellKey = ([r, c]: Cell): string => `${r},${c}`;

/**
 * De mogelijke cellen per persoonsnaam uit de tabel onder `heading` in `<naam>.md`: de rijen
 * `| <naam> | [r, c] [r, c] ... |` van die sectie.
 */
function stuckCellsIn(deduction: string, heading: string): Record<string, Cell[]> {
  const section = deduction.split(/^## /m).find((part) => part.startsWith(heading));
  assert.ok(section !== undefined, `de sectie '${heading}' ontbreekt`);
  const rows = [...section.matchAll(/^\| (\S+) \| (.*\[.*) \|$/gm)];
  return Object.fromEntries(
    rows.map((row) => [
      row[1] ?? "",
      [...(row[2] ?? "").matchAll(/\[(\d+), (\d+)\]/g)].map((cell): Cell => [Number(cell[1]), Number(cell[2])]),
    ]),
  );
}

function describeRef(ref: ClueRef): string {
  return ref.scope === "global" ? `globale clue ${ref.index}` : `clue ${ref.index} van ${ref.person}`;
}

for (const fixture of FIXTURES) {
  const { name, puzzle, solution } = fixture;

  // --- Structureel geldig ---

  test(`V-STRUCT: golden ${name}: validatePuzzle geeft geen fouten, ook niet voor V-CLUE-WELLFORMED, V-CLUE-PER-PERSON en V-CLUE-NO-REVEAL`, () => {
    assert.deepEqual(validatePuzzle(puzzle), []);
  });

  test(`R-PLACE-1: golden ${name}: de bekende oplossing is een geldige plaatsing voor de puzzel (R-PLACE-1 tot en met R-PLACE-4)`, () => {
    assert.deepEqual(validateSolution(puzzle, solution), []);
  });

  // --- De verifier vindt exact de bekende oplossing ---

  test(`V-UNIQUE: golden ${name}: de verifier vindt precies één oplossing, de bekende, met de bekende moordenaar`, () => {
    const result = verified(fixture);
    assert.deepEqual(result.errors, []);
    assert.equal(result.solutionCount, 1);
    assert.deepEqual(result.solution, solution);
    assert.equal(result.killer, fixture.killer);
  });

  test(`V-KILLER: golden ${name}: V-SOLVABLE, V-UNIQUE, V-KILLER, V-CLUE-TRUE en V-CLUE-INFORMATIVE staan bij passed, met de structurele eisen`, () => {
    const result = verified(fixture);
    // Geen deepEqual op de hele lijst: V-LOGIC, V-MINIMAL en V-DIFFICULTY hangen af van de
    // fixture en staan in een eigen test hieronder.
    for (const requirement of GOLDEN_REQUIREMENTS) {
      assert.ok(result.passed.includes(requirement), `${requirement} staat niet bij passed`);
    }
  });

  test(`V-CLUE-INFORMATIVE: golden ${name}: geen clue is waar in elke plaatsing die aan R-PLACE en R-KILL voldoet`, () => {
    assert.deepEqual(verified(fixture).uninformativeClues, []);
  });

  test(`V-CLUE-TRUE: golden ${name}: elke clue is waar in de bekende oplossing`, () => {
    assert.deepEqual(failingClues(puzzle, solution), []);
  });

  // --- De denkstappen: wat difficulty beweert (S-4, §7 Moeilijkheid) ---

  const minClues = MIN_CLUES[name];
  const difficulty = MEDIUM.includes(name) ? "gemiddeld" : "makkelijk";
  // D-3: makkelijk vraagt hoogstens twee clues per stap; D-6: gemiddeld precies drie.
  const onLevel = minClues !== undefined && (difficulty === "gemiddeld" ? minClues === 3 : minClues <= 2);

  test(`D-2: golden ${name}: de denkstappen lossen de puzzel op met ${minClues} ${minClues === 1 ? "clue" : "clues"} per stap en niet met minder, en vinden dan de bekende oplossing (S-4)`, () => {
    assert.ok(minClues !== undefined, `${name} staat niet in MIN_CLUES`);
    for (const k of KS) {
      const result = deduce(puzzle, k);
      assert.equal(result.solved, k >= minClues, `k = ${k}`);
      if (result.solved) {
        assert.deepEqual(result.solution, solution, `k = ${k}`);
        assert.deepEqual(
          result.candidates,
          puzzle.persons.map((person) => [solution.placements[person.name]]),
          `k = ${k}`,
        );
      }
    }
  });

  test(`V-DIFFICULTY: golden ${name}: difficulty is "${difficulty}" en V-LOGIC en V-DIFFICULTY staan bij ${onLevel ? "passed" : "failed"}; V-MINIMAL staat bij ${onLevel ? "passed, want geen clue is overbodig" : "notChecked"} (D-3, D-5, D-6, S-4, besluiten V36 en V86)`, () => {
    assert.equal(puzzle.difficulty, difficulty);
    const result = verified(fixture);
    // Een fixture die op zijn graad slaagt, haalt alle 12 eisen. Zakt hij op V-DIFFICULTY, dan
    // wordt V-MINIMAL niet beoordeeld (besluit V36).
    assert.deepEqual(result.passed, [
      "V-STRUCT",
      "V-SOLVABLE",
      "V-UNIQUE",
      "V-KILLER",
      ...(onLevel ? (["V-LOGIC"] as const) : []),
      "V-CLUE-TRUE",
      "V-CLUE-WELLFORMED",
      "V-CLUE-PER-PERSON",
      "V-CLUE-NO-REVEAL",
      "V-CLUE-INFORMATIVE",
      ...(onLevel ? (["V-MINIMAL", "V-DIFFICULTY"] as const) : []),
    ]);
    assert.deepEqual(result.failed, onLevel ? [] : ["V-LOGIC", "V-DIFFICULTY"]);
    assert.deepEqual(result.notChecked, onLevel ? [] : ["V-MINIMAL"]);
    assert.deepEqual(result.redundantClues, []);
  });

  test(`S-4: golden ${name}: voor maxClues 0 tot en met 3 blijft de cel van elke persoon in de bekende oplossing mogelijk, strepen meer clues per stap minstens zoveel weg en maakt de volgorde in de puzzel niet uit`, () => {
    const other = reordered(puzzle);
    let previous: Cell[][] | undefined;
    for (const k of KS) {
      const result = deduce(puzzle, k);
      puzzle.persons.forEach((person, index) => {
        const cells = (result.candidates[index] ?? []).map(cellKey);
        const known = solution.placements[person.name];
        assert.ok(known !== undefined && cells.includes(cellKey(known)), `k = ${k}: ${person.name}`);
        const before = previous?.[index]?.map(cellKey);
        assert.ok(before === undefined || cells.every((cell) => before.includes(cell)), `k = ${k}: ${person.name}`);
      });
      previous = result.candidates;

      const otherResult = deduce(other, k);
      assert.equal(otherResult.solved, result.solved, `k = ${k}`);
      for (const [index, person] of other.persons.entries()) {
        const same = result.candidates[puzzle.persons.findIndex((candidate) => candidate.name === person.name)];
        assert.deepEqual(otherResult.candidates[index], same, `k = ${k}: ${person.name}`);
      }
    }
  });

  test(`ALG: golden ${name}: de denkstappen met maxClues 2 duren hoogstens 5 seconden`, () => {
    const start = performance.now();
    deduce(puzzle, 2);
    const elapsed = performance.now() - start;
    assert.ok(elapsed <= 5000, `deduce duurde ${Math.round(elapsed)} ms`);
  });

  // --- De bekende moordenaar volgt uit de bekende oplossing ---

  test(`R-KILL-2: golden ${name}: killer() op de bekende oplossing geeft de bekende moordenaar ${fixture.killer}`, () => {
    assert.equal(killer(puzzle, solution), fixture.killer);
  });

  // --- Mutatie: een nodige clue weglaten ---

  test(`V-UNIQUE: golden ${name} zonder de nodige clue (${describeRef(fixture.neededClue)}) heeft meer dan één oplossing, waaronder de vastgelegde alternatieve`, () => {
    const mutated = withoutClue(puzzle, fixture.neededClue);
    // De mutatie is structureel geldig, anders doorzoekt de verifier de puzzel niet.
    assert.deepEqual(validatePuzzle(mutated), []);

    const result = verifyPuzzle(mutated);
    assert.equal(result.solutionCount, 2);
    assert.ok(result.failed.includes("V-UNIQUE"));

    // De alternatieve oplossing is een andere, geldige plaatsing waarin elke overgebleven
    // clue waar is. In de puzzel zelf keurt precies de nodige clue haar af.
    const alternative = fixture.alternativeSolution;
    assert.notDeepEqual(alternative, solution);
    assert.deepEqual(validateSolution(mutated, alternative), []);
    assert.deepEqual(failingClues(mutated, alternative), []);
    assert.deepEqual(failingClues(puzzle, alternative), [fixture.neededClue]);
  });

  // --- Mutatie: een clue omdraaien ---

  test(`R-CLUE-4: golden ${name} met een omgedraaide clue (${describeRef(fixture.flippedClue)}): de bekende oplossing is niet meer de gevonden oplossing`, () => {
    const mutated = withClueNegated(puzzle, fixture.flippedClue);
    assert.deepEqual(validatePuzzle(mutated), []);
    // De ontkende vorm is de logische negatie: van alle clues is alleen deze nu onwaar.
    assert.deepEqual(failingClues(mutated, solution), [fixture.flippedClue]);

    const result = verifyPuzzle(mutated);
    // Geen oplossing, meer dan één, of precies één andere dan de bekende.
    const foundKnownSolution = result.solutionCount === 1 && isDeepStrictEqual(result.solution, solution);
    assert.equal(foundKnownSolution, false);
  });
}

// --- De fixtures die drie clues tegelijk vragen: niet makkelijk, wel gemiddeld (§7 Moeilijkheid) ---

for (const [name, heading, open] of [
  // Zes personen, en niemand heeft nog één cel.
  ["atelier-6x6", "Denkstappen (k = 2)", 6],
  // Alleen Anna, Sem en Thijs hebben nog meer dan één cel.
  ["villa-6x6", "Denkstappen (k = 3)", 3],
] as const) {
  test(`D-3: golden ${name}: met maxClues 2 lopen de denkstappen vast op precies de mogelijke cellen uit ${name}.md (S-4)`, () => {
    const fixture = FIXTURES.find((candidate) => candidate.name === name);
    assert.ok(fixture !== undefined);
    const result = deduce(fixture.puzzle, 2);
    assert.equal(result.solved, false);

    const documented = stuckCellsIn(fixture.deduction, heading);
    const names = fixture.puzzle.persons.map((person) => person.name);
    assert.deepEqual(Object.keys(documented).sort(), [...names].sort());
    assert.deepEqual(
      result.candidates,
      names.map((person) => documented[person]),
    );
    // De tabel is niet leeg of triviaal.
    assert.equal(result.candidates.filter((cells) => cells.length >= 2).length, open);
  });
}

// --- De set als geheel ---

test("D-3: de golden set heeft een fixture voor elk aantal clues per denkstap: één, precies twee (makkelijk) en drie (gemiddeld, D-6)", () => {
  assert.deepEqual(Object.keys(MIN_CLUES).sort(), FIXTURES.map((fixture) => fixture.name).sort());
  for (const count of [1, 2, 3]) {
    assert.ok(Object.values(MIN_CLUES).includes(count), `geen fixture met ${count}`);
  }
});

test("D-1: de golden set heeft minstens één fixture per gepubliceerde graad die op die graad alle eisen haalt: makkelijk en gemiddeld (§7 Golden, besluit V86)", () => {
  for (const difficulty of ["makkelijk", "gemiddeld"]) {
    assert.ok(
      FIXTURES.some((fixture) => fixture.puzzle.difficulty === difficulty && verified(fixture).passed.length === REQUIREMENTS.length),
      `geen fixture die als ${difficulty} slaagt`,
    );
  }
});

test("R-GRID-2: de golden set heeft minstens één fixture met size 4 en minstens drie met size 6", () => {
  const sizes = FIXTURES.map((fixture) => fixture.puzzle.size);
  assert.ok(sizes.filter((size) => size === 4).length >= 1, `sizes: ${sizes.join(", ")}`);
  assert.ok(sizes.filter((size) => size === 6).length >= 3, `sizes: ${sizes.join(", ")}`);
});

/** Elke clue van elke golden fixture: de clues van de personen en de globale clues. */
const ALL_CLUES: Clue[] = FIXTURES.flatMap(({ puzzle }) => [
  ...puzzle.persons.flatMap((person) => person.clues),
  ...puzzle.globalClues,
]);

/** De clue-catalogus v1 uit spec §4.2, met de hand overgenomen uit de tabel. */
const CATALOG = [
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
  "G-NO-EMPTY",
];

for (const type of CATALOG) {
  test(`${type}: de golden set bevat minstens één clue van dit type`, () => {
    assert.ok(ALL_CLUES.some((clue) => clue.type === type));
  });
}

test("R-CLUE-4: de golden set bevat minstens één ontkende clue", () => {
  assert.ok(ALL_CLUES.some((clue) => "negated" in clue && clue.negated === true));
});

test("R-CLUE-7: de golden set bevat minstens één globale clue", () => {
  assert.ok(FIXTURES.some(({ puzzle }) => puzzle.globalClues.length > 0));
});
