import { test } from "node:test";
import assert from "node:assert/strict";
import { failingClues } from "../clues/failing-clues.js";
import { killer } from "../clues/holds.js";
import { parsePuzzle, type Puzzle } from "../model/puzzle.js";
import { validateSolution, type Solution } from "../model/solution.js";
import { validatePuzzle } from "../model/validate-puzzle.js";
import {
  Oracle,
  allRefs,
  clueAt,
  hasNegatedForm,
  placementsKey,
  rawFlipped,
  rawWithout,
  readRawFixtures,
  refKey,
  toRaw,
  withMeaninglessClue,
  type RawFixture,
  type RawPuzzle,
} from "./golden-orakel.js";
import { verifyPuzzle, type Requirement, type VerifyResult } from "./verify.js";

/*
 * De mutaties uit spec §7 (Mutatie) op de golden fixtures, met de verifier vergeleken met het
 * onafhankelijke orakel uit golden-orakel.ts. Elke clue die structureel geldig blijft wordt
 * weggelaten of omgedraaid; per mutant moet de verifier hetzelfde aantal oplossingen en
 * dezelfde oplossing en moordenaar vinden als het orakel. Het orakel rekent zonder de
 * predicaten van src/clues/, dus een predicaat dat in verifier en fixture beide verkeerd is,
 * valt hier op. De mutaties in golden-orakel.test.ts doen hetzelfde alleen met het orakel; hier
 * draait de verifier erop, en dat is het dure deel van de suite.
 */
const FIXTURES = readRawFixtures();

const oracles = new Map<string, Oracle>();
function oracleFor(fixture: RawFixture): Oracle {
  let oracle = oracles.get(fixture.name);
  if (oracle === undefined) {
    oracle = new Oracle(fixture.puzzle);
    oracles.set(fixture.name, oracle);
  }
  return oracle;
}

/** De ruwe puzzel als `Puzzle` van het formaat, via de lezer van het formaat zelf. */
function toPuzzle(raw: RawPuzzle): Puzzle {
  const parsed = parsePuzzle(JSON.stringify(raw));
  assert.ok(parsed.ok, "de mutant heeft niet de vorm van het formaat");
  return parsed.value;
}

function toSolution(placements: Record<string, [number, number]>): Solution {
  return { formatVersion: 1, placements };
}

/** De eisen die een geldige golden fixture haalt, behalve V-CLUE-INFORMATIVE (die zakt bij een nietszeggende clue). */
const CORE: Requirement[] = ["V-STRUCT", "V-SOLVABLE", "V-UNIQUE", "V-KILLER", "V-CLUE-TRUE"];

/**
 * De golden fixtures die de denkstappen met hoogstens twee clues niet oplossen (spec §6.2, zie
 * de README bij de fixtures): zij zakken als `makkelijk` op V-LOGIC en V-DIFFICULTY (S-4).
 */
const NOT_EASY = ["atelier-6x6"];

/** Het oordeel van de verifier tegen dat van het orakel voor één puzzel die structureel geldig is. */
function assertAgreesWithOracle(label: string, oracle: Oracle, raw: RawPuzzle, result: VerifyResult): ReturnType<Oracle["solutions"]> {
  assert.deepEqual(result.errors, [], `${label}: de mutant is structureel ongeldig`);
  const expected = oracle.solutions(raw);
  assert.equal(result.solutionCount, Math.min(2, expected.length), `${label}: aantal oplossingen`);
  if (expected.length === 1) {
    const [only] = expected;
    assert.equal(placementsKey(result.solution?.placements ?? {}), placementsKey(only?.placements ?? {}), `${label}: oplossing`);
    assert.equal(result.killer, only?.killer, `${label}: moordenaar`);
  } else {
    assert.equal(result.solution, undefined, `${label}: oplossing bij ${expected.length} oplossingen`);
    assert.equal(result.killer, undefined, `${label}: moordenaar bij ${expected.length} oplossingen`);
  }
  assert.deepEqual(
    result.uninformativeClues.map(refKey).sort(),
    oracle.uninformative(raw).map(refKey).sort(),
    `${label}: nietszeggende clues`,
  );
  return expected;
}

for (const fixture of FIXTURES) {
  const { name, puzzle, solution, golden } = fixture;
  const oracle = oracleFor(fixture);
  const knownKey = placementsKey(solution.placements);

  test(`R-CLUE-4: golden ${name}: elke clue die kan worden omgedraaid geeft een mutant waarop de verifier hetzelfde ziet als het orakel, en de bekende oplossing valt af`, () => {
    let flipped = 0;
    for (const ref of allRefs(puzzle)) {
      const clue = clueAt(puzzle, ref);
      if (clue.type === "R-KILL-1" || !hasNegatedForm(clue)) {
        continue;
      }
      flipped++;
      const label = `omdraaien ${refKey(ref)}`;
      const raw = rawFlipped(puzzle, ref);
      const mutant = toPuzzle(raw);
      // De mutant is structureel geldig, anders zegt zijn oordeel niets over de clue.
      assert.deepEqual(validatePuzzle(mutant), [], label);
      // ¬P is de logische negatie: van alle clues is alleen de omgedraaide onwaar in de bekende oplossing.
      assert.deepEqual(failingClues(mutant, toSolution(solution.placements)), [ref], label);

      const result = verifyPuzzle(mutant);
      const expected = assertAgreesWithOracle(label, oracle, raw, result);
      assert.ok(
        !expected.some((found) => placementsKey(found.placements) === knownKey),
        `${label}: de bekende oplossing is nog een oplossing`,
      );
      // §7 Mutatie: de wijziging is te zien. Een oplossing, als die er is, is niet de bekende.
      assert.ok(!(result.solutionCount === 1 && placementsKey(result.solution?.placements ?? {}) === knownKey), label);
      assert.ok(!result.passed.includes("V-CLUE-TRUE") || result.solutionCount === 1, label);
      assert.ok(result.failed.includes("V-CLUE-INFORMATIVE") === (result.uninformativeClues.length > 0), label);
    }
    assert.ok(flipped >= 3, `slechts ${flipped} omgedraaide clues`);
  });

  test(`V-UNIQUE: golden ${name}: elke clue die kan worden weggelaten geeft een mutant waarop de verifier hetzelfde ziet als het orakel; de nodige clue geeft er twee`, () => {
    let doorzocht = 0;
    for (const ref of allRefs(puzzle)) {
      if (clueAt(puzzle, ref).type === "R-KILL-1") {
        continue;
      }
      const label = `weglaten ${refKey(ref)}`;
      const raw = rawWithout(puzzle, ref);
      const mutant = toPuzzle(raw);
      const errors = validatePuzzle(mutant);
      if (errors.length > 0) {
        // De enige clue van een verdachte weglaten schendt R-CLUE-0: dan is de mutant ongeldig en zegt de verifier dat.
        assert.ok(ref.scope === "person", `${label}: ${errors.map((error) => error.rule).join(", ")}`);
        assert.ok(errors.some((error) => error.rule === "R-CLUE-0" || error.requirement === "V-CLUE-PER-PERSON"), label);
        assert.ok(verifyPuzzle(mutant).errors.length > 0, label);
        continue;
      }
      doorzocht++;
      const result = verifyPuzzle(mutant);
      const expected = assertAgreesWithOracle(label, oracle, raw, result);
      // Een clue weglaten voegt plaatsingen toe en haalt er geen weg: de bekende oplossing blijft een oplossing.
      assert.ok(expected.some((found) => placementsKey(found.placements) === knownKey), `${label}: de bekende oplossing is weg`);
      assert.deepEqual(failingClues(mutant, toSolution(solution.placements)), [], label);
      assert.ok(result.solutionCount >= 1, label);
      if (refKey(ref) === refKey(golden.neededClue)) {
        assert.equal(result.solutionCount, 2, label);
        assert.ok(result.failed.includes("V-UNIQUE"), label);
      }
    }
    assert.ok(doorzocht >= 1, "geen enkele weglating is doorzocht");
  });

  test(`R-KILL-2: golden ${name}: killer() op de alternatieve oplossing geeft de moordenaar die het orakel aanwijst`, () => {
    const mutant = toPuzzle(rawWithout(puzzle, golden.neededClue));
    const alternative = toSolution(golden.alternativeSolution.placements);
    assert.deepEqual(validateSolution(mutant, alternative), []);
    const expected = oracle.solutions(rawWithout(puzzle, golden.neededClue)).find(
      (found) => placementsKey(found.placements) === placementsKey(alternative.placements),
    );
    assert.ok(expected !== undefined);
    assert.equal(killer(mutant, alternative), expected.killer);
  });

  test(`V-CLUE-INFORMATIVE: golden ${name} met een toegevoegde nietszeggende clue ("niet naast een X", X staat niet op het bord): de verifier wijst precies die clue aan, ook als overbodig (V-MINIMAL), en laat de rest staan`, () => {
    const { puzzle: raw, added } = withMeaninglessClue(fixture);
    const mutant = toPuzzle(raw);
    assert.deepEqual(validatePuzzle(mutant), []);
    const result = verifyPuzzle(mutant);
    assertAgreesWithOracle("toevoegen", oracle, raw, result);
    assert.deepEqual(result.uninformativeClues, [added]);
    assert.equal(result.solutionCount, 1);
    assert.equal(placementsKey(result.solution?.placements ?? {}), knownKey);
    assert.equal(result.killer, golden.killer);
    // Een clue die altijd waar is, streept in geen denkstap iets weg: het oordeel over V-LOGIC
    // en V-DIFFICULTY is dat van de fixture zelf. Bij een makkelijke fixture is de clue daarom
    // ook overbodig, als enige: de fixture zelf is minimaal. Zakt de fixture op V-DIFFICULTY,
    // dan wordt V-MINIMAL niet beoordeeld (besluit V36).
    if (NOT_EASY.includes(name)) {
      assert.deepEqual(result.failed, ["V-LOGIC", "V-CLUE-INFORMATIVE", "V-DIFFICULTY"]);
      assert.deepEqual(result.notChecked, ["V-MINIMAL"]);
      assert.deepEqual(result.redundantClues, []);
    } else {
      assert.deepEqual(result.failed, ["V-CLUE-INFORMATIVE", "V-MINIMAL"]);
      assert.deepEqual(result.notChecked, []);
      assert.deepEqual(result.redundantClues, [added]);
    }
    for (const requirement of CORE) {
      assert.ok(result.passed.includes(requirement), `${requirement} staat niet bij passed`);
    }
  });
}

// --- Bij gemiddeld en moeilijk beoordeelt de verifier de denkstap-eisen nog niet (S-4, besluit V36) ---

for (const difficulty of ["gemiddeld", "moeilijk"]) {
  test(`S-4: golden tuinhuis-4x4 met difficulty "${difficulty}" geeft dezelfde oplossing en moordenaar als bij makkelijk, met V-LOGIC, V-MINIMAL en V-DIFFICULTY bij notChecked (D-1)`, () => {
    const fixture = FIXTURES.find((candidate) => candidate.name === "tuinhuis-4x4") as RawFixture;
    const base = verifyPuzzle(toPuzzle(fixture.puzzle));
    // Als makkelijk haalt de fixture alle 12 eisen, ook V-MINIMAL.
    assert.deepEqual(base.failed, []);
    assert.deepEqual(base.notChecked, []);
    assert.deepEqual(base.redundantClues, []);

    const raw = toRaw<RawPuzzle>(fixture.puzzle);
    raw.difficulty = difficulty;
    const result = verifyPuzzle(toPuzzle(raw));
    // Alles is gelijk (aantal oplossingen, oplossing, moordenaar, getelde plaatsingen), behalve
    // dat V-LOGIC, V-MINIMAL en V-DIFFICULTY van passed naar notChecked gaan.
    assert.deepEqual(result, {
      ...base,
      passed: base.passed.filter((id) => id !== "V-LOGIC" && id !== "V-MINIMAL" && id !== "V-DIFFICULTY"),
      notChecked: ["V-LOGIC", "V-MINIMAL", "V-DIFFICULTY"],
    });
    assert.equal(result.solutionCount, 1);
    assert.equal(result.killer, fixture.golden.killer);
  });
}
