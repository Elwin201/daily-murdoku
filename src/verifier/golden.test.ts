import { test } from "node:test";
import assert from "node:assert/strict";
import { isDeepStrictEqual } from "node:util";
import { failingClues, type ClueRef } from "../clues/failing-clues.js";
import { killer } from "../clues/holds.js";
import type { Clue } from "../model/clue.js";
import { validateSolution } from "../model/solution.js";
import { validatePuzzle } from "../model/validate-puzzle.js";
import { loadGoldenFixtures, withClueNegated, withoutClue, type GoldenFixture } from "./golden-fixtures.js";
import { verifyPuzzle, type Requirement, type VerifyResult } from "./verify.js";

/*
 * De golden fixtures van de verifier (spec §7, Golden en Mutatie): handgemaakte puzzels met
 * een bekende oplossing en moordenaar, in src/fixtures/golden/. De deductie waarom de
 * oplossing uniek is, staat per fixture in <naam>.md; de README daar zegt wat de set wel en
 * niet bewijst (geen V-LOGIC, V-DIFFICULTY of V-MINIMAL).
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

/** De eisen die elke golden fixture haalt. Over V-LOGIC, V-MINIMAL en V-DIFFICULTY zegt de set niets. */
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
    // Geen deepEqual op de hele lijst: zodra de verifier V-LOGIC of V-MINIMAL controleert,
    // mag een golden fixture daar zakken (de set stelt er geen eis aan).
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

  // --- Het veld difficulty beweert niets ---

  test(`D-1, V-DIFFICULTY: golden ${name}: difficulty is "makkelijk" en V-DIFFICULTY staat bij notChecked`, () => {
    assert.equal(puzzle.difficulty, "makkelijk");
    assert.ok(verified(fixture).notChecked.includes("V-DIFFICULTY"));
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

// --- De set als geheel ---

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
