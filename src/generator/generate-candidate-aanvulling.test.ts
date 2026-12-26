import { test } from "node:test";
import assert from "node:assert/strict";
import type { ClueRef } from "../clues/failing-clues.js";
import type { Clue } from "../model/clue.js";
import { serializePuzzle, type Difficulty, type Puzzle } from "../model/puzzle.js";
import { serializeSolution, type Solution } from "../model/solution.js";
import { publicationErrors } from "../verifier/publication.js";
import { deduce } from "../verifier/deduce.js";
import { REQUIREMENTS, verifyPuzzle } from "../verifier/verify.js";
import { generateCandidate, type CandidateParams, type CandidateResult } from "./generate-candidate.js";
import { GeneratorError } from "./params.js";

/*
 * Aanvulling op generate-candidate.test.ts (story 6c). Die tests laten de eisen nakijken door
 * de verifier en door de deductie-solver, op de seeds "6c:1" tot en met "6c:20". Deze tests
 * dekken wat daar ontbreekt:
 * - V-MINIMAL en G-7 nagaan met de denkstappen van de verifier (`deduce`, S-4) in plaats van
 *   met de solver die de generator zelf gebruikt: een fout in de solver kan zo niet zowel de
 *   generator als zijn test misleiden;
 * - meer seeds op de kleine rasters (N = 4 en 5, R-GRID-2), waar de generator goedkoop is;
 * - bordknoppen aan de rand en beperkte clue-keuzes, ook langs de verifier;
 * - de reden bij een seed zonder kandidaat, volgorde-onafhankelijkheid en vreemde seeds (G-1).
 */

interface Candidate {
  seed: string;
  puzzle: Puzzle;
  solution: Solution;
}

function candidatesOf(seeds: readonly string[], params: CandidateParams): { results: CandidateResult[]; candidates: Candidate[] } {
  const results = seeds.map((seed) => generateCandidate(seed, "makkelijk", params));
  const candidates = results.flatMap((result, index) =>
    result.ok ? [{ seed: seeds[index]!, puzzle: result.puzzle, solution: result.solution }] : [],
  );
  return { results, candidates };
}

function seedsOf(prefix: string, count: number): string[] {
  return Array.from({ length: count }, (_, index) => `${prefix}:${index + 1}`);
}

/**
 * Het aantal seeds per rastergrootte. Bij 40 seeds mag de opbrengsttest hieronder 4 seeds zonder
 * kandidaat hebben: een opbrengst van rond de 97% (gemeten op 200 seeds per rastergrootte) valt
 * dan niet door toeval onder de grens van 90%, en een echte daling wel.
 */
const SEEDS_PER_SIZE = 40;

/** Per rastergrootte een eigen reeks seeds, anders dan die van generate-candidate.test.ts. */
const BY_SIZE = [4, 5, 6].map((size) => {
  const seeds = seedsOf(`6c-aanv-${size}`, SEEDS_PER_SIZE);
  return { size, seeds, ...candidatesOf(seeds, { size }) };
});

/** Elke clue van een verdachte en elke globale clue van de puzzel, met zijn plek. */
function clueRefs(puzzle: Puzzle): Array<{ ref: ClueRef; clue: Clue }> {
  return [
    ...puzzle.persons
      .filter((person) => person.role === "suspect")
      .flatMap((person) =>
        person.clues.map((clue, index) => ({ ref: { scope: "person", person: person.name, index } as const, clue })),
      ),
    ...puzzle.globalClues.map((clue, index) => ({ ref: { scope: "global", index } as const, clue })),
  ];
}

/** Een kopie van de puzzel zonder de clue op `ref`. */
function withoutClue(puzzle: Puzzle, ref: ClueRef): Puzzle {
  const copy = structuredClone(puzzle);
  const clues = ref.scope === "global" ? copy.globalClues : copy.persons.find((person) => person.name === ref.person)!.clues;
  clues.splice(ref.index, 1);
  return copy;
}

function isOnlyClue(puzzle: Puzzle, ref: ClueRef): boolean {
  return ref.scope === "person" && puzzle.persons.find((person) => person.name === ref.person)!.clues.length === 1;
}

test("ALG: elke rastergrootte levert in deze reeksen kandidaten: minstens negen op tien seeds", () => {
  for (const { size, seeds, candidates } of BY_SIZE) {
    assert.ok(candidates.length * 10 >= seeds.length * 9, `N = ${size}: ${candidates.length} van de ${seeds.length}`);
    for (const { puzzle } of candidates) {
      assert.equal(puzzle.size, size);
    }
  }
});

test("V-MINIMAL: zonder een clue die niet de enige van zijn verdachte is, lost de denkstap van de verifier (k = 2) de kandidaat niet meer op", { timeout: 300_000 }, () => {
  let checked = 0;
  for (const { size, candidates } of BY_SIZE) {
    for (const { seed, puzzle, solution } of candidates) {
      // De kandidaat zelf is wel op te lossen, met precies de oplossing van de generator (D-3, S-3, L-7).
      const full = deduce(puzzle, 2);
      assert.equal(full.solved, true, `N = ${size}, ${seed}`);
      assert.deepEqual(full.solution, solution, `N = ${size}, ${seed}`);
      for (const { ref } of clueRefs(puzzle)) {
        if (isOnlyClue(puzzle, ref)) {
          continue;
        }
        checked++;
        assert.equal(deduce(withoutClue(puzzle, ref), 2).solved, false, `N = ${size}, ${seed}: ${JSON.stringify(ref)} is overbodig`);
      }
    }
  }
  assert.ok(checked >= 100, `${checked} clues nagegaan`);
});

test("G-7: ook de enige clue van een verdachte is nodig: zonder die clue lost de denkstap van de verifier (k = 2) de kandidaat niet meer op", { timeout: 300_000 }, () => {
  let checked = 0;
  for (const { size, candidates } of BY_SIZE) {
    for (const { seed, puzzle } of candidates) {
      for (const { ref } of clueRefs(puzzle)) {
        if (!isOnlyClue(puzzle, ref)) {
          continue;
        }
        checked++;
        assert.equal(deduce(withoutClue(puzzle, ref), 2).solved, false, `N = ${size}, ${seed}: de enige clue ${JSON.stringify(ref)} is overbodig`);
      }
    }
  }
  assert.ok(checked >= 50, `${checked} verdachten met precies één clue nagegaan`);
});

test("D-3: elke kandidaat is met de denkstappen van de verifier op te lossen met hoogstens twee clues per stap, en niet elke met één", () => {
  // De graad is het kleinste aantal clues per stap (D-2): bij `makkelijk` is dat 1 of 2.
  let needsTwo = 0;
  for (const { size, candidates } of BY_SIZE) {
    for (const { seed, puzzle } of candidates) {
      assert.equal(deduce(puzzle, 2).solved, true, `N = ${size}, ${seed}`);
      needsTwo += deduce(puzzle, 1).solved ? 0 : 1;
    }
  }
  assert.ok(needsTwo >= 1, "geen kandidaat die twee clues per stap nodig heeft");
});

test("G-3: op N = 4 en N = 5 haalt elke kandidaat alle twaalf eisen van §5, zakt hij bij de publicatiepoort alleen op N = 6, en geeft de verifier de oplossing van de generator", { timeout: 300_000 }, () => {
  let checked = 0;
  for (const { size, candidates } of BY_SIZE.filter(({ size }) => size < 6)) {
    for (const { seed, puzzle, solution } of candidates) {
      checked++;
      const verdict = verifyPuzzle(puzzle);
      assert.deepEqual(verdict.errors, [], `N = ${size}, ${seed}`);
      assert.deepEqual(verdict.passed, [...REQUIREMENTS], `N = ${size}, ${seed}`);
      assert.deepEqual(verdict.failed, [], `N = ${size}, ${seed}`);
      assert.deepEqual(verdict.notChecked, [], `N = ${size}, ${seed}`);
      assert.equal(verdict.solutionCount, 1, `N = ${size}, ${seed}`);
      assert.deepEqual(verdict.solution, solution, `N = ${size}, ${seed}`);
      assert.deepEqual(
        publicationErrors(puzzle).map(({ rule }) => rule),
        ["R-GRID-2"],
        `N = ${size}, ${seed}`,
      );
    }
  }
  assert.ok(checked >= 40, `${checked} kandidaten nagegaan`);
});

test("R-CLUE-0: op elk raster heeft elke verdachte minstens één clue en het slachtoffer alleen de moordregel R-KILL-1; geen clue noemt de eigen persoon (R-CLUE-5)", () => {
  for (const { size, candidates } of BY_SIZE) {
    for (const { seed, puzzle } of candidates) {
      assert.equal(puzzle.persons.length, size, seed);
      for (const person of puzzle.persons) {
        if (person.role === "victim") {
          assert.deepEqual(person.clues, [{ type: "R-KILL-1" }], `${seed}: ${person.name}`);
          continue;
        }
        assert.ok(person.clues.length >= 1, `${seed}: ${person.name}`);
        for (const clue of person.clues) {
          assert.notEqual("person" in clue ? clue.person : undefined, person.name, `${seed}: ${person.name}`);
        }
      }
    }
  }
});

test("G-8: op elk raster staat het slachtoffer als eerste in persons, daarna de verdachten op naam, op UTF-16-code-eenheden", () => {
  for (const { candidates } of BY_SIZE) {
    for (const { seed, puzzle } of candidates) {
      const [first, ...rest] = puzzle.persons;
      assert.equal(first!.role, "victim", seed);
      assert.ok(rest.every((person) => person.role === "suspect"), seed);
      const suspects = rest.map((person) => person.name);
      // Zonder vergelijkingsfunctie sorteert `sort` op code-eenheden, net als `<`.
      assert.deepEqual(suspects, [...suspects].sort(), seed);
    }
  }
});

test("G-3: bordknoppen aan de rand (geen objecten, twee kamers, veel kamers, grote objecten) geven kandidaten die alle twaalf eisen halen", { timeout: 300_000 }, () => {
  const extremes: Array<[string, CandidateParams]> = [
    ["geen objecten", { size: 4, minObjects: 0, maxObjects: 0 }],
    ["twee kamers", { size: 4, minRooms: 2, maxRooms: 2 }],
    ["veel kamers", { size: 5, minRooms: 12, maxRooms: 12 }],
    ["objecten van één cel", { size: 4, maxObjectCells: 1 }],
    ["grote objecten", { size: 5, minObjects: 4, maxObjects: 4, maxObjectCells: 4 }],
  ];
  for (const [name, params] of extremes) {
    const seeds = seedsOf(`6c-rand-${name}`, 8);
    const { results, candidates } = candidatesOf(seeds, params);
    results.forEach((result, index) => {
      // Een poging zonder puzzel noemt de regel waar hij op vastliep, ook G-9 (besluiten V54 en V85).
      assert.ok(result.ok || /^(R-CLUE-0|D-3|G-7|G-9|geen bord gevonden)/.test(result.reason), `${name} ${seeds[index]}: ${JSON.stringify(result)}`);
    });
    assert.ok(candidates.length >= 5, `${name}: ${candidates.length} van de ${seeds.length} seeds geven een kandidaat`);
    for (const { seed, puzzle, solution } of candidates) {
      const verdict = verifyPuzzle(puzzle);
      assert.deepEqual(verdict.passed, [...REQUIREMENTS], `${name} ${seed}`);
      assert.deepEqual(verdict.failed, [], `${name} ${seed}`);
      assert.deepEqual(verdict.notChecked, [], `${name} ${seed}`);
      assert.deepEqual(verdict.solution, solution, `${name} ${seed}`);
      for (const { ref } of clueRefs(puzzle)) {
        assert.equal(deduce(withoutClue(puzzle, ref), 2).solved, false, `${name} ${seed}: ${JSON.stringify(ref)} is overbodig`);
      }
      if (params.minObjects === 0 && params.maxObjects === 0) {
        assert.deepEqual(puzzle.objects, [], `${name} ${seed}`);
      }
    }
  }
});

test("G-3: kandidaten met een beperkte keuze aan clue-typen halen alle twaalf eisen en gebruiken alleen die typen", { timeout: 300_000 }, () => {
  // Bij twee sets laat G-9 met de standaardgrenzen (bijna) geen kandidaat toe; daar ruimt de test die grens (D-4).
  const sets: ReadonlyArray<{ clueTypes: NonNullable<CandidateParams["clueTypes"]>; mix?: CandidateParams }> = [
    { clueTypes: ["C-ROOM", "C-ROW", "C-COL"] },
    // Een minimale puzzel met deze typen gebruikt er meestal maar twee.
    { clueTypes: ["C-ROOM-CORNER", "C-WITH", "C-ALONE-WITH", "C-ROOM"], mix: { minClueTypes: 2 } },
    { clueTypes: ["C-DIR", "C-OFFSET", "C-ROOM"] },
    { clueTypes: ["C-WITH-GENDER", "C-ON", "C-BESIDE", "C-ROOM", "C-ROW"] },
    // Globale clues alleen leggen geen cel vast: dan zijn er meer dan 2 clues van het type C-ROW of C-COL nodig.
    { clueTypes: ["C-ROW", "C-COL", "G-EMPTY-ROOM", "G-COUNT-ROOM", "G-NO-EMPTY"], mix: { maxRowColClues: 4 } },
  ];
  for (const { clueTypes, mix } of sets) {
    const seeds = seedsOf(`6c-typen-${clueTypes.join("+")}`, 10);
    const { candidates } = candidatesOf(seeds, { size: 4, clueTypes, ...mix });
    // Zonder kandidaat controleert de lus hieronder niets.
    assert.ok(candidates.length >= 1, `geen kandidaat met ${clueTypes.join(", ")}`);
    for (const { seed, puzzle, solution } of candidates) {
      const verdict = verifyPuzzle(puzzle);
      assert.deepEqual(verdict.passed, [...REQUIREMENTS], seed);
      assert.deepEqual(verdict.failed, [], seed);
      assert.deepEqual(verdict.solution, solution, seed);
      for (const { clue } of clueRefs(puzzle)) {
        assert.ok((clueTypes as readonly string[]).includes(clue.type), `${seed}: ${clue.type} niet in ${clueTypes.join(", ")}`);
      }
    }
  }
});

/**
 * De eerste seed bij N = 4 waarbij de kandidaat op G-7 strandt, met zijn uitkomst.
 *
 * Ongeveer 1 op de 250 seeds strandt zo. De zoektocht stopt bij de eerste; de ruime grens
 * voorkomt dat een andere keuze in de generator de test toevallig zonder voorbeeld laat.
 */
function seedFailingOnG7(): { seed: string; result: CandidateResult } {
  const limit = 3000;
  for (let index = 1; index <= limit; index++) {
    const seed = `6c-g7:${index}`;
    const result = generateCandidate(seed, "makkelijk", { size: 4 });
    if (!result.ok && result.reason.startsWith("G-7")) {
      return { seed, result };
    }
  }
  assert.fail(`geen van de ${limit} seeds gaf op N = 4 een G-7-uitkomst`);
}

test("G-7: raakt de generator na al zijn keuzes geen verdachte zonder clue kwijt, dan is ok false met een reden die G-7 noemt, zonder exceptie en deterministisch", () => {
  const { seed, result } = seedFailingOnG7();
  assert.ok(!result.ok);
  assert.deepEqual(Object.keys(result).sort(), ["ok", "reason"]);
  assert.match(result.reason, /^G-7: /);
  assert.deepEqual(generateCandidate(seed, "makkelijk", { size: 4 }), result);
});

test("G-1: de volgorde van aanroepen en een gemuteerd resultaat veranderen geen uitkomst: omgekeerde volgorde geeft dezelfde puzzels en oplossingen", () => {
  const { seeds, results } = BY_SIZE[0]!;
  const reversed = [...seeds].reverse().map((seed) => generateCandidate(seed, "makkelijk", { size: 4 }));
  assert.deepEqual(reversed.reverse(), results);

  // Wie het resultaat van een eerdere aanroep wijzigt, verandert de volgende aanroep niet.
  const first = generateCandidate(seeds[0]!, "makkelijk", { size: 4 });
  assert.ok(first.ok);
  const before = { puzzle: serializePuzzle(first.puzzle), solution: serializeSolution(first.solution) };
  first.puzzle.persons[0]!.name = "Verknoeid";
  first.puzzle.persons[0]!.clues.length = 0;
  first.puzzle.globalClues.push({ type: "G-NO-EMPTY" });
  first.puzzle.roomGrid[0]![0] = "verknoeid";
  first.puzzle.objects.length = 0;
  first.solution.placements.Verknoeid = [0, 0];
  const second = generateCandidate(seeds[0]!, "makkelijk", { size: 4 });
  assert.ok(second.ok);
  assert.equal(serializePuzzle(second.puzzle), before.puzzle);
  assert.equal(serializeSolution(second.solution), before.solution);
});

test("G-1: elke tekst is een seed: de lege seed, hoofdletters, unicode en een lange seed geven zonder exceptie twee keer dezelfde uitkomst, en verschillende seeds geven verschillende puzzels", () => {
  const seeds = ["", "a", "A", " a", "a ", "daily-murdoku:2026-12-16", "daily-murdoku:2026-12-16:1", "🎲", "é", "x".repeat(5000)];
  const outcomes = seeds.map((seed) => generateCandidate(seed, "makkelijk", { size: 4 }));
  assert.deepEqual(
    seeds.map((seed) => generateCandidate(seed, "makkelijk", { size: 4 })),
    outcomes,
  );
  const puzzles = outcomes.flatMap((outcome) => (outcome.ok ? [serializePuzzle(outcome.puzzle)] : []));
  assert.ok(puzzles.length >= 8, `${puzzles.length} van de ${seeds.length} seeds geven een kandidaat`);
  assert.equal(new Set(puzzles).size, puzzles.length);
  for (const outcome of outcomes) {
    if (outcome.ok) {
      assert.deepEqual(verifyPuzzle(outcome.puzzle).failed, []);
    }
  }
});

test("D-1: alleen precies de tekst makkelijk is toegestaan: ook een andere schrijfwijze, een spatie, null of een getal geeft een fout met regel-ID D-1", () => {
  for (const difficulty of [" makkelijk", "makkelijk ", "MAKKELIJK", "makkelijk\n", "easy", null, 1, true, {}]) {
    assert.throws(
      () => generateCandidate("6c:1", difficulty as unknown as Difficulty, { size: 4 }),
      (error) => error instanceof GeneratorError && error.rule === "D-1",
      JSON.stringify(difficulty),
    );
  }
  assert.equal(generateCandidate("6c:1", "makkelijk", { size: 4 }).ok, true);
});

test("R-GRID-2: een rastergrootte die geen geheel getal is of buiten 4 tot en met 6 valt geeft een fout met regel-ID R-GRID-2", () => {
  for (const size of [-1, 0, 1, 2, 3, 3.5, 4.5, 7, 8, 16, Number.NaN, Number.POSITIVE_INFINITY, "5" as unknown as number]) {
    assert.throws(
      () => generateCandidate("6c:1", "makkelijk", { size }),
      (error) => error instanceof GeneratorError && error.rule === "R-GRID-2",
      String(size),
    );
  }
  // De randen 4 en 6 zelf zijn toegestaan.
  for (const size of [4, 6]) {
    assert.equal(generateCandidate("6c:1", "makkelijk", { size }).ok, true, String(size));
  }
});
