import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import type { ClueRef } from "../clues/failing-clues.js";
import type { Clue } from "../model/clue.js";
import { parsePuzzle, type Puzzle } from "../model/puzzle.js";
import { parseSolution, type Solution } from "../model/solution.js";
import { checkSeeds, clueMix, PropertyFailure, type CandidateGenerator } from "../property/property.js";
import { generate } from "../publish/generate.js";
import { deduce } from "../verifier/deduce.js";
import { loadGoldenFixtures } from "../verifier/golden-fixtures.js";
import { publicationErrors } from "../verifier/publication.js";
import { REQUIREMENTS, verifyPuzzle } from "../verifier/verify.js";
import { generateCandidate, type CandidateParams } from "./generate-candidate.js";

/*
 * Aanvulling op generate-candidate-g9.test.ts (story #137, G-9, besluit V85). Die tests dekken
 * de standaardgrenzen, de ongeldige knoppen en de uitkomst zonder keuze. Deze tests dekken de
 * grenzen als echte knoppen (D-4) die bepalend zijn, de andere eisen met die knoppen, het
 * determinisme met knoppen, en dat G-9 een regel voor de generator is en geen eis van de
 * verifier of van `generate`.
 *
 * `mixOf` telt zelf, los van de generator en van `clueMix` van de property-test: een type is
 * een ID uit §4.2, de ontkende vorm is hetzelfde type, globale clues tellen mee en R-KILL-1 niet.
 */

interface Mix {
  rowCol: number;
  types: number;
  clues: Clue[];
}

function mixOf(puzzle: Puzzle): Mix {
  const clues = [...puzzle.persons.flatMap((person) => person.clues), ...puzzle.globalClues].filter(
    (clue) => clue.type !== "R-KILL-1",
  );
  return {
    rowCol: clues.filter((clue) => clue.type === "C-ROW" || clue.type === "C-COL").length,
    types: new Set(clues.map((clue) => clue.type)).size,
    clues,
  };
}

interface Candidate {
  seed: string;
  puzzle: Puzzle;
  solution: Solution;
}

function seedsOf(prefix: string, count: number): string[] {
  return Array.from({ length: count }, (_, index) => `${prefix}:${index + 1}`);
}

function candidatesOf(seeds: readonly string[], params: CandidateParams): Candidate[] {
  return seeds.flatMap((seed) => {
    const result = generateCandidate(seed, "makkelijk", params);
    return result.ok ? [{ seed, puzzle: result.puzzle, solution: result.solution }] : [];
  });
}

// --- De telling zelf ---------------------------------------------------------------------------

test("G-9: de telling van de tests en clueMix van de property-test geven bij de golden fixtures de getallen die met de hand te tellen zijn (R-KILL-1 telt niet mee)", () => {
  // Handtelling van de clues van verdachten en de globale clues: [clues, C-ROW + C-COL, typen].
  const byHand: Record<string, [number, number, number]> = {
    "atelier-6x6": [7, 0, 5],
    "feest-6x6": [7, 1, 7],
    "landhuis-6x6": [7, 1, 6],
    "tuinhuis-4x4": [4, 0, 4],
    "villa-6x6": [8, 1, 8],
  };
  const fixtures = loadGoldenFixtures();
  assert.deepEqual(fixtures.map(({ name }) => name).sort(), Object.keys(byHand).sort());
  for (const { name, puzzle } of fixtures) {
    const [clues, rowCol, types] = byHand[name] ?? [];
    assert.deepEqual([mixOf(puzzle).clues.length, mixOf(puzzle).rowCol, mixOf(puzzle).types], [clues, rowCol, types], name);
    assert.deepEqual(clueMix(puzzle), { clues, rowColClues: rowCol, types }, name);
  }
});

// --- maxRowColClues is een echte grens ---------------------------------------------------------

test("G-9: de grens van C-ROW en C-COL is bepalend: zonder die grens heeft bij N = 5 een deel van de kandidaten 3 of meer van die clues, positief en ontkend, C-ROW en C-COL; met maxRowColClues = 1 hoogstens 1, en soms precies 1", { timeout: 300_000 }, () => {
  const seeds = seedsOf("g9-ruim", 30);
  const loose = candidatesOf(seeds, { size: 5, maxRowColClues: 5, minClueTypes: 1 });
  assert.ok(loose.length >= 25, `${loose.length} van de ${seeds.length} seeds geven een kandidaat`);
  // Zonder deze voorwaarde zou "hoogstens 2" ook slagen omdat de generator toevallig weinig rij/kolom trekt.
  assert.ok(loose.filter(({ puzzle }) => mixOf(puzzle).rowCol >= 3).length >= 2, "geen kandidaat met 3 of meer rij/kolom-clues zonder grens");
  const rowCol = loose.flatMap(({ puzzle }) => mixOf(puzzle).clues.filter((clue) => clue.type === "C-ROW" || clue.type === "C-COL"));
  assert.ok(rowCol.some((clue) => clue.type === "C-ROW"));
  assert.ok(rowCol.some((clue) => clue.type === "C-COL"));
  assert.ok(rowCol.some((clue) => "negated" in clue && clue.negated === true));
  assert.ok(rowCol.some((clue) => !("negated" in clue) || clue.negated !== true));

  const one = candidatesOf(seedsOf("g9-max1", 12), { size: 5, maxRowColClues: 1 });
  assert.ok(one.length >= 10, `${one.length} van de 12 seeds geven een kandidaat`);
  for (const { seed, puzzle } of one) {
    assert.ok(mixOf(puzzle).rowCol <= 1, `${seed}: ${mixOf(puzzle).rowCol}`);
    assert.ok(mixOf(puzzle).types >= 4, seed);
  }
  assert.ok(one.some(({ puzzle }) => mixOf(puzzle).rowCol === 1), "de grens van 1 wordt nooit gehaald: de test bewijst niets over de grens");
});

// --- minClueTypes is een echte grens -----------------------------------------------------------

test("G-9: minClueTypes = N is strenger dan de standaard: elke kandidaat heeft minstens N verschillende typen, bij N = 4, 5 en 6", { timeout: 300_000 }, () => {
  for (const [size, count] of [[4, 12], [5, 8], [6, 2]] as const) {
    const candidates = candidatesOf(seedsOf(`g9-min-n:${size}`, count), { size, minClueTypes: size });
    assert.ok(candidates.length >= Math.floor(count / 2), `N = ${size}: ${candidates.length} van de ${count} seeds geven een kandidaat`);
    for (const { seed, puzzle } of candidates) {
      assert.ok(mixOf(puzzle).types >= size, `${seed} (N = ${size}): ${mixOf(puzzle).types} typen`);
    }
  }
});

test("G-9: bij een beperkte clueTypes met globale typen is de grens het aantal toegestane typen (3 bij N = 4), en telt een globaal type mee; bij 6 typen op N = 4 blijft de grens N − 1", { timeout: 300_000 }, () => {
  // Er zijn maar twee C-typen: zonder de globale clue is het derde type niet te halen.
  const withGlobal = candidatesOf(seedsOf("g9-globaal", 10), { size: 4, clueTypes: ["C-DIR", "C-BESIDE", "G-NO-EMPTY", "G-EMPTY-ROOM"] });
  assert.ok(withGlobal.length >= 3, `${withGlobal.length} kandidaten`);
  for (const { seed, puzzle } of withGlobal) {
    assert.ok(puzzle.globalClues.length >= 1, seed);
    assert.ok(mixOf(puzzle).types >= 3, `${seed}: ${mixOf(puzzle).types} typen`);
    for (const { type } of mixOf(puzzle).clues) {
      assert.ok(["C-DIR", "C-BESIDE", "G-NO-EMPTY", "G-EMPTY-ROOM"].includes(type), `${seed}: ${type}`);
    }
  }
  const six = candidatesOf(seedsOf("g9-zes-typen", 8), {
    size: 4,
    clueTypes: ["C-ROOM", "C-DIR", "C-ON", "C-BESIDE", "C-OFFSET", "G-EMPTY-ROOM"],
  });
  assert.ok(six.length >= 6, `${six.length} kandidaten`);
  for (const { seed, puzzle } of six) {
    assert.ok(mixOf(puzzle).types >= 3, seed);
  }
});

// --- De andere eisen met de knoppen ------------------------------------------------------------

function clueRefs(puzzle: Puzzle): ClueRef[] {
  return [
    ...puzzle.persons.flatMap((person) =>
      person.role === "suspect" ? person.clues.map((_, index): ClueRef => ({ scope: "person", person: person.name, index })) : [],
    ),
    ...puzzle.globalClues.map((_, index): ClueRef => ({ scope: "global", index })),
  ];
}

function withoutClue(puzzle: Puzzle, ref: ClueRef): Puzzle {
  const copy = structuredClone(puzzle);
  const clues = ref.scope === "global" ? copy.globalClues : copy.persons.find((person) => person.name === ref.person)?.clues;
  assert.ok(clues !== undefined);
  clues.splice(ref.index, 1);
  return copy;
}

test("V-MINIMAL: met maxRowColClues = 0 en met minClueTypes = N haalt elke kandidaat de eisen van §5 (D-3, V-LOGIC, V-MINIMAL), lost zonder een clue de denkstap (k = 2) hem niet meer op (G-7), en volgen G-6, G-8 en R-CLUE-0", { timeout: 300_000 }, () => {
  const sets: Array<{ name: string; params: (size: number) => CandidateParams }> = [
    { name: "maxRowColClues = 0", params: (size) => ({ size, maxRowColClues: 0 }) },
    { name: "minClueTypes = N", params: (size) => ({ size, minClueTypes: size }) },
  ];
  let removals = 0;
  let onlyClues = 0;
  for (const { name, params } of sets) {
    for (const [size, count] of [[4, 8], [5, 5], [6, 1]] as const) {
      const candidates = candidatesOf(seedsOf(`g9-eisen-${name}:${size}`, count), params(size));
      assert.ok(candidates.length >= 1, `${name}, N = ${size}: geen kandidaat`);
      for (const { seed, puzzle, solution } of candidates) {
        const label = `${name}, N = ${size}, ${seed}`;
        const verdict = verifyPuzzle(puzzle);
        assert.deepEqual(verdict.errors, [], label);
        assert.deepEqual(verdict.passed, [...REQUIREMENTS], label);
        assert.deepEqual(verdict.failed, [], label);
        assert.deepEqual(verdict.notChecked, [], label);
        assert.deepEqual(verdict.solution, solution, label);
        assert.deepEqual(publicationErrors(puzzle).map(({ rule }) => rule), size === 6 ? [] : ["R-GRID-2"], label);
        assert.equal(deduce(puzzle, 2).solved, true, label);
        // V-MINIMAL en G-7: elke clue is nodig, ook de enige clue van een verdachte.
        for (const ref of clueRefs(puzzle)) {
          removals++;
          if (ref.scope === "person" && puzzle.persons.find((person) => person.name === ref.person)?.clues.length === 1) {
            onlyClues++;
          }
          assert.equal(deduce(withoutClue(puzzle, ref), 2).solved, false, `${label}: ${JSON.stringify(ref)} is overbodig`);
        }
        // G-6.
        assert.ok(puzzle.globalClues.every((clue) => !(clue.type === "G-COUNT-ROOM" && clue.k === 0)), label);
        // G-8.
        const [first, ...rest] = puzzle.persons;
        assert.equal(first?.role, "victim", label);
        const names = rest.map((person) => person.name);
        assert.deepEqual(names, [...names].sort(), label);
        // R-CLUE-0.
        assert.deepEqual(first?.clues, [{ type: "R-KILL-1" }], label);
        assert.ok(rest.every((person) => person.role === "suspect" && person.clues.length >= 1), label);
      }
    }
  }
  assert.ok(removals >= 100, `${removals} clues nagegaan`);
  assert.ok(onlyClues >= 5, `${onlyClues} verdachten met één clue nagegaan`);
});

// --- Determinisme ------------------------------------------------------------------------------

test("G-1: dezelfde seed met dezelfde knoppen geeft een bytegelijke uitkomst, ook als er andere aanroepen tussen zitten; een andere seed of een andere knop geeft een andere puzzel", { timeout: 300_000 }, () => {
  for (const size of [4, 5, 6] as const) {
    const seed = `g9-det:${size}`;
    // Bij N = 6 kost elke aanroep een halve seconde: daar alleen de standaardknoppen en één andere knop.
    const knobSets: CandidateParams[] =
      size === 6 ? [{ size }, { size, maxRowColClues: 0 }] : [{ size }, { size, maxRowColClues: 0 }, { size, minClueTypes: size }];
    const first = knobSets.map((params) => JSON.stringify(generateCandidate(seed, "makkelijk", params)));
    // A, B, A: de aanroepen met andere knoppen en een andere seed ertussen laten geen toestand achter.
    generateCandidate("g9-det:ander", "makkelijk", { size, maxRowColClues: 7, minClueTypes: 1 });
    const second = [...knobSets].reverse().map((params) => JSON.stringify(generateCandidate(seed, "makkelijk", params))).reverse();
    assert.deepEqual(second, first, `N = ${size}`);
    assert.equal(first.some((result) => result.startsWith('{"ok":true')), true, `N = ${size}`);
  }
  const results = seedsOf("g9-det-seeds", 5).map((seed) => JSON.stringify(generateCandidate(seed, "makkelijk", { size: 4 })));
  assert.equal(new Set(results).size, results.length);
});

// --- G-9 is een regel voor de generator, geen eis van de verifier of van generate --------------

function fixture(name: string): { puzzle: Puzzle; solution: Solution } {
  const read = (suffix: string): string => readFileSync(new URL(`../../src/fixtures/g9/${name}.${suffix}.json`, import.meta.url), "utf8");
  const puzzle = parsePuzzle(read("puzzle"));
  const solution = parseSolution(read("solution"));
  assert.ok(puzzle.ok && solution.ok, name);
  return { puzzle: puzzle.value, solution: solution.value };
}

test("G-9: de fixtures src/fixtures/g9 schenden G-9 echt (3 clues van het type C-ROW of C-COL; 3 clue-typen bij N = 6), en de verifier en de publicatiepoort keuren ze toch goed", () => {
  const rowCol = fixture("schending-rij-kolom").puzzle;
  assert.ok(mixOf(rowCol).rowCol >= 3 && mixOf(rowCol).types >= 5, JSON.stringify([mixOf(rowCol).rowCol, mixOf(rowCol).types]));
  const types = fixture("schending-typen").puzzle;
  assert.ok(mixOf(types).types <= 4 && mixOf(types).rowCol <= 2, JSON.stringify([mixOf(types).rowCol, mixOf(types).types]));
  for (const { puzzle, solution } of [fixture("schending-rij-kolom"), fixture("schending-typen")]) {
    assert.equal(puzzle.size, 6);
    const verdict = verifyPuzzle(puzzle);
    assert.deepEqual(verdict.errors, []);
    assert.deepEqual(verdict.passed, [...REQUIREMENTS]);
    assert.deepEqual(verdict.failed, []);
    assert.deepEqual(verdict.solution, solution);
    assert.deepEqual(publicationErrors(puzzle), []);
  }
});

test("G-9: generate publiceert een puzzel die G-9 schendt als de kandidaatgenerator hem geeft: de regel geldt voor de generator, niet voor de publicatie (G-3, V85)", { timeout: 300_000 }, () => {
  for (const name of ["schending-rij-kolom", "schending-typen"]) {
    const { puzzle, solution } = fixture(name);
    const published = generate("g9-publicatie-schending", "makkelijk", { candidate: () => ({ ok: true, puzzle, solution }) });
    assert.equal(published.attempt, 1, name);
    assert.deepEqual(published.rejected, [], name);
    assert.deepEqual(published.solution, solution, name);
  }
});

// --- De property-test past G-9 toe -------------------------------------------------------------

test("G-9: de property-test vangt elke grens apart: een generator zonder het plafond van C-ROW en C-COL, en een generator zonder het minimum aan typen; de melding noemt alleen wat geschonden is", { timeout: 300_000 }, () => {
  const noCeiling: CandidateGenerator = (seed, difficulty, params) =>
    generateCandidate(seed, difficulty, { ...params, maxRowColClues: 15, minClueTypes: 4 });
  const fewTypes: CandidateGenerator = (seed, difficulty, params) =>
    generateCandidate(seed, difficulty, { ...params, clueTypes: ["C-DIR", "C-OFFSET", "C-ROOM"] });
  const catches = (candidate: CandidateGenerator, seeds: readonly string[]): PropertyFailure => {
    for (const seed of seeds) {
      try {
        checkSeeds([seed], 5, { candidate });
      } catch (error) {
        assert.ok(error instanceof PropertyFailure, String(error));
        return error;
      }
    }
    return assert.fail("de property-test ving de generator niet");
  };
  const ceiling = catches(noCeiling, seedsOf("g9-pt-plafond", 40));
  assert.match(ceiling.message, /clues van het type C-ROW of C-COL/);
  assert.doesNotMatch(ceiling.message, /verschillende clue-typen/);
  const types = catches(fewTypes, seedsOf("g9-pt-typen", 10));
  assert.match(types.message, /verschillende clue-typen/);
  assert.doesNotMatch(types.message, /type C-ROW of C-COL/);
});

test("G-9: de property-test controleert G-9 ook bij de puzzel van een latere poging van generate (N = 6)", { timeout: 300_000 }, () => {
  const { puzzle, solution } = fixture("schending-rij-kolom");
  // De eerste poging geeft geen kandidaat (V54); de tweede een verifier-geldige puzzel met 3 clues van het type C-ROW of C-COL.
  const candidate: CandidateGenerator = (seed) => (seed === "g9-later" ? { ok: false, reason: "test" } : { ok: true, puzzle, solution });
  assert.throws(
    () => checkSeeds(["g9-later"], 6, { candidate }),
    (error: unknown) => error instanceof PropertyFailure && /G-9: de kandidaat heeft [0-9]+ clues van het type C-ROW of C-COL/.test(error.message),
  );
});
