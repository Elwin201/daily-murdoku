import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { PREVIEW_SEEDS } from "../generated-test-puzzles.js";
import { parsePuzzle, type Difficulty, type Puzzle } from "../model/puzzle.js";
import { generate, PublicationError } from "../publish/generate.js";
import { SNAPSHOT_SEEDS, snapshotName } from "../publish/snapshot-seeds.js";
import { CANDIDATE_CLUE_TYPES } from "./candidate-clues.js";
import { generateBoard, NoBoardError } from "./generate-board.js";
import { generateCandidate, type CandidateParams, type CandidateResult } from "./generate-candidate.js";

/*
 * Story #137: generatorregel G-9 (besluit V85). Een kandidaat heeft clues van verschillende
 * soorten: met de standaardknoppen hoogstens 2 clues van het type C-ROW of C-COL samen, en
 * minstens N − 1 verschillende clue-typen. Beide grenzen zijn knoppen (D-4).
 *
 * De tests tellen zelf, los van de generator: een type is een ID uit §4.2, de positieve en de
 * ontkende vorm zijn hetzelfde type, globale clues tellen mee en de moordregel R-KILL-1 niet.
 */

interface Mix {
  /** Het aantal clues van het type C-ROW of C-COL, positief en ontkend. */
  rowCol: number;
  /** Het aantal verschillende clue-typen. */
  types: number;
}

function mixOf(puzzle: Puzzle): Mix {
  const clues = [...puzzle.persons.flatMap((person) => person.clues), ...puzzle.globalClues].filter(
    (clue) => clue.type !== "R-KILL-1",
  );
  return {
    rowCol: clues.filter((clue) => clue.type === "C-ROW" || clue.type === "C-COL").length,
    types: new Set(clues.map((clue) => clue.type)).size,
  };
}

function seedsOf(prefix: string, count: number): string[] {
  return Array.from({ length: count }, (_, index) => `${prefix}:${index + 1}`);
}

/** De kandidaten van `seeds` met `params`, met hun seed. */
function candidatesOf(seeds: readonly string[], params: CandidateParams): Array<{ seed: string; puzzle: Puzzle }> {
  return seeds.flatMap((seed) => {
    const result = generateCandidate(seed, "makkelijk", params);
    return result.ok ? [{ seed, puzzle: result.puzzle }] : [];
  });
}

const SIZES = [4, 5, 6] as const;
const DEFAULT_CANDIDATES = new Map(SIZES.map((size) => [size, candidatesOf(seedsOf(`g9:${size}`, 10), { size })]));

test("G-9: bij N = 4, 5 en 6 heeft elke kandidaat samen hoogstens 2 clues van het type C-ROW of C-COL, positief en ontkend meegeteld", { timeout: 300_000 }, () => {
  for (const size of SIZES) {
    const candidates = DEFAULT_CANDIDATES.get(size) ?? [];
    assert.ok(candidates.length >= 8, `N = ${size}: ${candidates.length} van de 10 seeds geven een kandidaat`);
    for (const { seed, puzzle } of candidates) {
      assert.ok(mixOf(puzzle).rowCol <= 2, `${seed} (N = ${size}): ${mixOf(puzzle).rowCol} clues van het type C-ROW of C-COL`);
    }
  }
});

test("G-9: bij N = 4, 5 en 6 heeft elke kandidaat minstens N − 1 verschillende clue-typen; positief en ontkend zijn één type, globale clues tellen mee, R-KILL-1 niet", () => {
  for (const size of SIZES) {
    for (const { seed, puzzle } of DEFAULT_CANDIDATES.get(size) ?? []) {
      assert.ok(mixOf(puzzle).types >= size - 1, `${seed} (N = ${size}): ${mixOf(puzzle).types} clue-typen`);
    }
  }
});

test("G-9: de gepubliceerde testpuzzels (SNAPSHOT_SEEDS en preview:1 tot en met preview:10) en de snapshotbestanden hebben hoogstens 2 clues van het type C-ROW of C-COL en minstens 5 clue-typen", { timeout: 300_000 }, () => {
  assert.equal(PREVIEW_SEEDS.length, 10);
  for (const seed of [...SNAPSHOT_SEEDS, ...PREVIEW_SEEDS]) {
    const { puzzle } = generate(seed, "makkelijk");
    assert.equal(puzzle.size, 6, seed);
    assert.ok(mixOf(puzzle).rowCol <= 2, `${seed}: ${mixOf(puzzle).rowCol} clues van het type C-ROW of C-COL`);
    assert.ok(mixOf(puzzle).types >= 5, `${seed}: ${mixOf(puzzle).types} clue-typen`);
  }
  for (const seed of SNAPSHOT_SEEDS) {
    const file = new URL(`../../src/fixtures/snapshots/${snapshotName(seed)}.puzzle.json`, import.meta.url);
    const parsed = parsePuzzle(readFileSync(file, "utf8"));
    assert.ok(parsed.ok, seed);
    assert.ok(mixOf(parsed.value).rowCol <= 2 && mixOf(parsed.value).types >= 5, `snapshot van ${seed}: ${JSON.stringify(mixOf(parsed.value))}`);
  }
});

test("G-9: maxRowColClues is een knop (D-4): met maxRowColClues = 0 heeft geen enkele kandidaat een clue van het type C-ROW of C-COL", { timeout: 300_000 }, () => {
  for (const size of SIZES) {
    const candidates = candidatesOf(seedsOf(`g9-zonder-rij:${size}`, 6), { size, maxRowColClues: 0 });
    assert.ok(candidates.length >= 4, `N = ${size}: ${candidates.length} van de 6 seeds geven een kandidaat`);
    for (const { seed, puzzle } of candidates) {
      assert.equal(mixOf(puzzle).rowCol, 0, seed);
      assert.ok(mixOf(puzzle).types >= size - 1, seed);
    }
  }
});

test("G-9: zonder knoppen gelden maxRowColClues = 2 en minClueTypes = N − 1, en een andere waarde verandert de uitkomst", { timeout: 300_000 }, () => {
  for (const size of SIZES) {
    const seeds = seedsOf(`g9-standaard:${size}`, 4);
    const defaults = seeds.map((seed) => generateCandidate(seed, "makkelijk", { size }));
    assert.deepEqual(
      seeds.map((seed) => generateCandidate(seed, "makkelijk", { size, maxRowColClues: 2, minClueTypes: size - 1 })),
      defaults,
      `N = ${size}`,
    );
    // `undefined` is hetzelfde als geen knop.
    assert.deepEqual(
      seeds.map((seed) => generateCandidate(seed, "makkelijk", { size, maxRowColClues: undefined, minClueTypes: undefined })),
      defaults,
      `N = ${size}`,
    );
  }
  // De knoppen doen er werkelijk toe: zonder grenzen komt bij deze seeds een andere uitkomst.
  const seeds = seedsOf("g9-standaard:6", 4);
  assert.notDeepEqual(
    seeds.map((seed) => generateCandidate(seed, "makkelijk", { maxRowColClues: 15, minClueTypes: 0 })),
    seeds.map((seed) => generateCandidate(seed, "makkelijk")),
  );
});

test("G-9: beperkt clueTypes de typen tot minder dan N − 1 zonder minClueTypes, dan is de grens het aantal toegestane typen: geen RangeError, en dezelfde uitkomst als met die grens opgegeven", { timeout: 300_000 }, () => {
  const clueTypes = ["C-DIR", "C-OFFSET", "C-ROOM"] as const;
  const seeds = seedsOf("g9-beperkt", 8);
  const results = seeds.map((seed) => generateCandidate(seed, "makkelijk", { size: 5, clueTypes }));
  assert.ok(results.some((result) => result.ok), "geen kandidaat met drie typen bij N = 5");
  assert.deepEqual(
    seeds.map((seed) => generateCandidate(seed, "makkelijk", { size: 5, clueTypes, minClueTypes: 3 })),
    results,
  );
  // Dubbelen in clueTypes tellen één keer: nog steeds drie typen.
  assert.deepEqual(
    seeds.map((seed) => generateCandidate(seed, "makkelijk", { size: 5, clueTypes: [...clueTypes, "C-DIR", "C-ROOM"], minClueTypes: 3 })),
    results,
  );
  for (const result of results) {
    if (result.ok) {
      assert.equal(mixOf(result.puzzle).types, 3);
    }
  }
});

const HARD_PARAMS = Object.freeze({ size: 4, minRooms: 14, maxRooms: 14 });

/** De eerste seed waarbij generateBoard met `HARD_PARAMS` geen bord vindt. */
function seedWithoutBoard(): string {
  for (let index = 1; index <= 2000; index++) {
    const seed = `g9-geen-bord:${index}`;
    try {
      generateBoard(seed, HARD_PARAMS);
    } catch (error) {
      assert.ok(error instanceof NoBoardError, `${seed}: ${String(error)}`);
      return seed;
    }
  }
  assert.fail("geen van de 2000 seeds gaf geen bord");
}

test("G-9: een ongeldige knop van G-9 is een RangeError die de knop noemt, ook als er geen bord zou zijn: maxRowColClues negatief of geen geheel getal, minClueTypes geen geheel getal, negatief of groter dan het aantal toegestane typen", () => {
  const seed = seedWithoutBoard();
  // Zonder de foute knop is de uitkomst "geen bord", geen exceptie.
  assert.equal(generateCandidate(seed, "makkelijk", HARD_PARAMS).ok, false);
  const wrong: Array<[string, CandidateParams]> = [
    ["maxRowColClues", { maxRowColClues: -1 }],
    ["maxRowColClues", { maxRowColClues: 1.5 }],
    ["maxRowColClues", { maxRowColClues: Number.NaN }],
    ["maxRowColClues", { maxRowColClues: "2" as unknown as number }],
    ["minClueTypes", { minClueTypes: 1.5 }],
    ["minClueTypes", { minClueTypes: -1 }],
    ["minClueTypes", { minClueTypes: Number.POSITIVE_INFINITY }],
    ["minClueTypes", { minClueTypes: CANDIDATE_CLUE_TYPES.length + 1 }],
    ["minClueTypes", { minClueTypes: 4, clueTypes: ["C-DIR", "C-OFFSET", "C-ROOM"] }],
    ["minClueTypes", { minClueTypes: 4, clueTypes: ["C-DIR", "C-OFFSET", "C-ROOM", "C-DIR"] }],
  ];
  for (const [knob, params] of wrong) {
    assert.throws(
      () => generateCandidate(seed, "makkelijk", { ...HARD_PARAMS, ...params }),
      (error: unknown) => error instanceof RangeError && error.message.startsWith(knob),
      JSON.stringify(params),
    );
  }
  // De grenzen zelf mogen: 0 voor beide, en alle 15 typen.
  for (const params of [{ maxRowColClues: 0 }, { minClueTypes: 0 }, { minClueTypes: CANDIDATE_CLUE_TYPES.length }, { minClueTypes: 3, clueTypes: ["C-DIR", "C-OFFSET", "C-ROOM"] as const }]) {
    assert.equal(generateCandidate(seed, "makkelijk", { ...HARD_PARAMS, ...params }).ok, false, JSON.stringify(params));
  }
});

test("G-9: vindt de generator bij N = 4 en minClueTypes = 15 geen keuze die aan G-9 voldoet, dan is ok false met een reden die met G-9 begint, zonder exceptie en deterministisch", { timeout: 300_000 }, () => {
  for (const seed of seedsOf("g9-onhaalbaar", 3)) {
    const result = generateCandidate(seed, "makkelijk", { size: 4, minClueTypes: 15 });
    assert.ok(!result.ok, seed);
    assert.deepEqual(Object.keys(result).sort(), ["ok", "reason"]);
    assert.match(result.reason, /^G-9: /, seed);
    assert.deepEqual(generateCandidate(seed, "makkelijk", { size: 4, minClueTypes: 15 }), result);
  }
});

test("G-9: laat de grens van C-ROW en C-COL geen keuze toe (maxRowColClues = 0 met alleen C-ROW, C-COL en C-ROOM), dan is ok false met een reden die met G-9 begint", () => {
  for (const seed of seedsOf("g9-geen-rij", 3)) {
    const result = generateCandidate(seed, "makkelijk", { size: 4, maxRowColClues: 0, clueTypes: ["C-ROW", "C-COL"] });
    assert.ok(!result.ok, seed);
    assert.match(result.reason, /^G-9: /, seed);
    const withRoom = generateCandidate(seed, "makkelijk", { size: 4, maxRowColClues: 0, clueTypes: ["C-ROW", "C-COL", "C-ROOM"] });
    if (withRoom.ok) {
      assert.equal(mixOf(withRoom.puzzle).rowCol, 0, seed);
    } else {
      assert.match(withRoom.reason, /^(G-9|D-3|R-CLUE-0): /, seed);
    }
  }
});

test("G-9: generate telt een poging waarin de generator geen keuze vindt die aan G-9 voldoet als afgekeurde poging zonder puzzel, en gaat door met de volgende afgeleide seed (G-3, V54)", { timeout: 300_000 }, () => {
  const seed = "g9-publicatie";
  const candidate = (attemptSeed: string, difficulty: Difficulty): CandidateResult =>
    generateCandidate(attemptSeed, difficulty, attemptSeed === seed ? { minClueTypes: 15 } : {});
  const published = generate(seed, "makkelijk", { candidate });
  assert.equal(published.attempt, 2);
  assert.equal(published.rejected.length, 1);
  const [rejected] = published.rejected;
  assert.equal(rejected?.seed, seed);
  assert.equal(rejected?.candidate, false);
  assert.equal(rejected?.reasons.length, 1);
  assert.equal(rejected?.reasons[0]?.rule, "G-3");
  assert.match(rejected?.reasons[0]?.message ?? "", /^G-9: /);

  // Vindt geen enkele poging zo'n keuze, dan faalt generate hard (G-3).
  assert.throws(
    () => generate(seed, "makkelijk", { maxAttempts: 1, candidate: (s, d) => generateCandidate(s, d, { minClueTypes: 15 }) }),
    (error: unknown) => error instanceof PublicationError && error.rejected.length === 1 && /G-9: /.test(error.message),
  );
});
