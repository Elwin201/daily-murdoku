import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { failingClues } from "../clues/failing-clues.js";
import { CANDIDATE_CLUE_TYPES } from "../generator/candidate-clues.js";
import { generateCandidate } from "../generator/generate-candidate.js";
import type { GlobalClue, SuspectClue } from "../model/clue.js";
import type { Puzzle } from "../model/puzzle.js";
import type { Solution } from "../model/solution.js";
import { solve } from "../solver/solve.js";
import { deduce } from "../verifier/deduce.js";
import { UNIQUE_SOLUTION, minimalPuzzle, uniquePuzzle } from "../verifier/small-puzzles-fixture.js";
import { REQUIREMENTS, verifyPuzzle } from "../verifier/verify.js";
import {
  DEFAULT_FAST_CHECK_SEED,
  DEFAULT_SEEDS,
  PUBLISHED_SIZE,
  PropertyFailure,
  checkCandidate,
  checkProperty,
  checkSeeds,
  clueMix,
  clueMixProblem,
  formatClueMixTable,
  formatReport,
  mergeShardReports,
  missingClueTypes,
  parseShardReports,
  percentile,
  propertyConfig,
  randomSeeds,
  runYieldProblems,
  setProblems,
  shardOf,
  yieldProblem,
  type CandidateGenerator,
  type PropertyReport,
  type ShardReport,
} from "./property.js";

/*
 * De bouwstenen van de property-test (story 6e; spec §7: Property-based, Kruiscontrole en
 * Mutatie). De property-test zelf staat in generator-property.test.ts. Hier staat het bewijs
 * dat hij fouten vangt: elke controle van `checkCandidate` faalt op een kandidaat die precies
 * die eis schendt, en een kapotte kandidaatgenerator laat de hele test falen met de seed erbij.
 */

interface Candidate {
  seed: string;
  puzzle: Puzzle;
  solution: Solution;
}

/** De eerste kandidaat van 4×4 uit de seeds "6e:0", "6e:1", ... die aan `wanted` voldoet. */
function candidateWhere(wanted: (puzzle: Puzzle) => boolean): Candidate {
  for (let index = 0; index < 500; index++) {
    const seed = `6e:${index}`;
    const result = generateCandidate(seed, "makkelijk", { size: 4 });
    if (result.ok && wanted(result.puzzle)) {
      return { seed, puzzle: result.puzzle, solution: result.solution };
    }
  }
  throw new Error("geen kandidaat gevonden");
}

const ANY = candidateWhere(() => true);

/**
 * Een kapotte kandidaatgenerator: hij haalt uit elke kandidaat één clue weg. Elke clue van een
 * kandidaat is nodig (V-MINIMAL, G-7), dus de denkstappen lossen de puzzel daarna niet meer op.
 * Een verdachte houdt minstens één clue (R-CLUE-0); kan er zo geen clue weg, dan blijft de
 * kandidaat heel.
 */
const withoutOneNeededClue: CandidateGenerator = (seed, difficulty, params) => {
  const result = generateCandidate(seed, difficulty, params);
  if (!result.ok) {
    return result;
  }
  const puzzle = structuredClone(result.puzzle);
  const owner = puzzle.persons.find((person) => person.role === "suspect" && person.clues.length > 1);
  (owner?.clues ?? puzzle.globalClues).pop();
  return { ...result, puzzle };
};

function report(size: number, fields: Partial<PropertyReport> = {}): PropertyReport {
  return {
    difficulty: "makkelijk",
    size,
    seeds: 10,
    candidates: 10,
    clueTypes: Object.fromEntries(CANDIDATE_CLUE_TYPES.map((type) => [type, 1])),
    clues: 80,
    rowColClues: 10,
    typeCounts: { "5": 6, "6": 4 },
    removedClues: 80,
    flippedClues: 78,
    verifyMs: [1, 2, 3],
    generateMs: [],
    attempts: {},
    ...fields,
  };
}

function shardReport(index: number, count: number, sizes: PropertyReport[], fields: Partial<ShardReport> = {}): ShardReport {
  return { difficulty: "makkelijk", seeds: 20, fastCheckSeed: 7, shard: { index, count }, sizes, ...fields };
}

/** Hetzelfde rapport over gemiddelde puzzels. */
function asMedium(shard: ShardReport): ShardReport {
  return { ...shard, difficulty: "gemiddeld", sizes: shard.sizes.map((size) => ({ ...size, difficulty: "gemiddeld" })) };
}

/** Wat een shard in `PROPERTY_REPORT` schrijft: zijn rapport over makkelijk en over gemiddeld. */
function shardJson(easy: ShardReport, medium: ShardReport = asMedium(easy)): string {
  return JSON.stringify([easy, medium]);
}

// --- De willekeurige seeds en de shards -------------------------------------------------

test("ALG: randomSeeds geeft voor dezelfde fast-check-seed dezelfde seeds, allemaal verschillend, en voor een andere fast-check-seed andere", async () => {
  const seeds = await randomSeeds(42, 1000);
  assert.equal(seeds.length, 1000);
  assert.equal(new Set(seeds).size, 1000);
  assert.ok(seeds.every((seed) => typeof seed === "string"));
  assert.deepEqual(await randomSeeds(42, 1000), seeds);
  assert.notDeepEqual(await randomSeeds(43, 1000), seeds);
});

test("ALG: shardOf verdeelt de seeds over de shards: alle shards samen geven elke seed precies één keer, en de shards zijn ongeveer even groot", async () => {
  const seeds = await randomSeeds(42, 1000);
  const shards = [1, 2, 3, 4].map((index) => shardOf(seeds, { index, count: 4 }));
  assert.deepEqual(
    shards.map((shard) => shard.length),
    [250, 250, 250, 250],
  );
  assert.deepEqual([...shards.flat()].sort(), [...seeds].sort());
  assert.deepEqual(shardOf(seeds, { index: 1, count: 1 }), seeds);
  assert.deepEqual(
    [1, 2, 3].map((index) => shardOf(["a", "b", "c", "d", "e"], { index, count: 3 })),
    [["a", "d"], ["b", "e"], ["c"]],
  );
});

test("ALG: de shards van een run controleren samen precies wat een run zonder shards controleert", async () => {
  const whole = await checkProperty({ size: 4, seeds: 12, fastCheckSeed: 7 });
  const parts: ShardReport[] = [];
  for (const index of [1, 2, 3]) {
    const shard = { index, count: 3 };
    parts.push({ difficulty: "makkelijk", seeds: 12, fastCheckSeed: 7, shard, sizes: [await checkProperty({ size: 4, seeds: 12, fastCheckSeed: 7, shard })] });
  }
  const [merged] = mergeShardReports(parts).sizes;
  assert.ok(merged);
  assert.deepEqual(
    parts.map((part) => part.sizes[0]?.seeds),
    [4, 4, 4],
  );
  // De tijden verschillen per run; al het andere is gelijk.
  const counts = ({ verifyMs, generateMs, ...rest }: PropertyReport): unknown => ({ ...rest, timed: verifyMs.length + generateMs.length });
  assert.deepEqual(counts(merged), counts(whole));
  assert.equal(whole.seeds, 12);
});

// --- De instellingen ----------------------------------------------------------------------

test("ALG: zonder omgevingsvariabelen draait de property-test 10 makkelijke en 5 gemiddelde seeds per N, in één shard, met de vaste fast-check-seed en zonder rapportbestand", () => {
  assert.deepEqual(propertyConfig({}), { seeds: { makkelijk: 10, gemiddeld: 5 }, shard: { index: 1, count: 1 }, fastCheckSeed: DEFAULT_FAST_CHECK_SEED });
  assert.deepEqual(DEFAULT_SEEDS, { makkelijk: 10, gemiddeld: 5 });
  assert.ok(Number.isInteger(DEFAULT_FAST_CHECK_SEED));
});

test("ALG: PROPERTY_SEEDS, PROPERTY_SEEDS_GEMIDDELD, PROPERTY_SHARD, FAST_CHECK_SEED en PROPERTY_REPORT stellen de run in", () => {
  assert.deepEqual(
    propertyConfig({ PROPERTY_SEEDS: "1000", PROPERTY_SEEDS_GEMIDDELD: "200", PROPERTY_SHARD: "3/4", FAST_CHECK_SEED: "-12", PROPERTY_REPORT: "rapport.json" }),
    { seeds: { makkelijk: 1000, gemiddeld: 200 }, shard: { index: 3, count: 4 }, fastCheckSeed: -12, reportFile: "rapport.json" },
  );
  assert.deepEqual(propertyConfig({ PROPERTY_SHARD: "4/4" }).shard, { index: 4, count: 4 });
});

test("ALG: FAST_CHECK_SEED=random kiest lokaal een willekeurige fast-check-seed: een geheel getal, niet steeds hetzelfde", () => {
  const seeds = Array.from({ length: 20 }, () => propertyConfig({ FAST_CHECK_SEED: "random" }).fastCheckSeed);
  assert.ok(seeds.every((seed) => Number.isInteger(seed) && seed >= 0));
  assert.ok(new Set(seeds).size > 1);
});

test("ALG: een omgevingsvariabele die niet klopt geeft een RangeError met haar naam, ook een lege: de run valt nooit stil terug op minder seeds", () => {
  for (const [name, values] of [
    ["PROPERTY_SEEDS", ["", "0", "-5", "1.5", "duizend", "1e3", " 10"]],
    ["PROPERTY_SEEDS_GEMIDDELD", ["", "0", "-5", "1.5", "tweehonderd"]],
    ["PROPERTY_SHARD", ["", "1", "0/4", "5/4", "1/0", "a/b", "1/4/2", "-1/4"]],
    ["FAST_CHECK_SEED", ["", "1.5", "seed", "Random"]],
    ["PROPERTY_REPORT", [""]],
  ] as const) {
    for (const value of values) {
      assert.throws(
        () => propertyConfig({ [name]: value }),
        (error: unknown) => error instanceof RangeError && error.message.startsWith(name),
        `${name}=${JSON.stringify(value)}`,
      );
    }
  }
});

// --- Eén kandidaat ------------------------------------------------------------------------

test("G-3: checkCandidate keurt een kandidaat van de generator goed, laat elke clue één keer weg en draait elke clue met een ontkende vorm één keer om", () => {
  const { puzzle, solution } = candidateWhere((candidate) => candidate.globalClues.length > 0);
  const clues = [...puzzle.persons.filter((person) => person.role === "suspect").flatMap((person) => person.clues), ...puzzle.globalClues];
  const stats = checkCandidate(puzzle, solution);
  assert.equal(stats.removedClues, clues.length);
  assert.equal(stats.flippedClues, clues.filter((clue) => clue.type !== "G-NO-EMPTY").length);
  assert.ok(stats.flippedClues > 0);
  assert.ok(Number.isFinite(stats.verifyMs) && stats.verifyMs >= 0);
});

test("ALG: checkCandidate wijzigt de puzzel en de oplossing niet", () => {
  const puzzle = structuredClone(ANY.puzzle);
  const solution = structuredClone(ANY.solution);
  checkCandidate(puzzle, solution);
  assert.deepEqual(puzzle, ANY.puzzle);
  assert.deepEqual(solution, ANY.solution);
});

test("G-6: checkCandidate weigert een kandidaat met G-COUNT-ROOM met k = 0, ook als de verifier hem alle twaalf eisen geeft", () => {
  const { puzzle, solution } = candidateWhere((candidate) =>
    candidate.globalClues.some((clue) => clue.type === "G-EMPTY-ROOM" && clue.negated !== true),
  );
  const index = puzzle.globalClues.findIndex((clue) => clue.type === "G-EMPTY-ROOM" && clue.negated !== true);
  const empty = puzzle.globalClues[index];
  assert.ok(empty?.type === "G-EMPTY-ROOM");
  checkCandidate(puzzle, solution);

  // G-COUNT-ROOM met k = 0 betekent hetzelfde als G-EMPTY-ROOM (§4.3): de puzzel blijft geldig.
  const withCount = structuredClone(puzzle);
  withCount.globalClues[index] = { type: "G-COUNT-ROOM", room: empty.room, k: 0 };
  assert.deepEqual(verifyPuzzle(withCount).passed, [...REQUIREMENTS]);
  assert.throws(() => checkCandidate(withCount, solution), new RegExp(`^Error: G-6: globale clue ${index} is G-COUNT-ROOM met k = 0`));

  // Ook ontkend gebruikt de generator hem niet.
  const negated = structuredClone(puzzle);
  negated.globalClues.push({ type: "G-COUNT-ROOM", room: empty.room, k: 0, negated: true });
  assert.throws(() => checkCandidate(negated, solution), /^Error: G-6: /);
});

test("V-MINIMAL: checkCandidate weigert een kandidaat met een overbodige clue: de verifier keurt V-MINIMAL af", () => {
  // uniquePuzzle haalt elke eis behalve V-MINIMAL: zijn globale clue is overbodig.
  assert.deepEqual(verifyPuzzle(uniquePuzzle()).failed, ["V-MINIMAL"]);
  assert.throws(() => checkCandidate(uniquePuzzle(), UNIQUE_SOLUTION), /^Error: V-MINIMAL: de verifier keurt deze eis af$/);
});

test("G-7: checkCandidate weigert een kandidaat waarin de enige clue van een verdachte overbodig is, ook al haalt hij alle twaalf eisen van de verifier", () => {
  // minimalPuzzle haalt alle eisen (V-MINIMAL laat de enige clue van een verdachte staan), maar de enige clue van Bas is overbodig.
  assert.deepEqual(verifyPuzzle(minimalPuzzle()).passed, [...REQUIREMENTS]);
  assert.throws(() => checkCandidate(minimalPuzzle(), UNIQUE_SOLUTION), /^Error: G-7: clue 0 van Bas is zijn enige clue en is overbodig/);
});

test("V-LOGIC: checkCandidate weigert een kandidaat zonder een nodige clue, en noemt elke eis die de verifier afkeurt of niet beoordeelt", () => {
  const { puzzle, solution } = candidateWhere((candidate) => candidate.globalClues.length > 0);
  const without = structuredClone(puzzle);
  without.globalClues.pop();
  assert.throws(
    () => checkCandidate(without, solution),
    (error: unknown) => {
      assert.ok(error instanceof Error);
      assert.match(error.message, /V-LOGIC: de verifier keurt deze eis af/);
      assert.match(error.message, /V-DIFFICULTY: de verifier keurt deze eis af/);
      assert.match(error.message, /V-MINIMAL: de verifier heeft deze eis niet beoordeeld/);
      return true;
    },
  );
});

test("V-STRUCT: checkCandidate weigert een kandidaat met een validatiefout, met het regel-ID van de fout", () => {
  const broken = structuredClone(ANY.puzzle);
  const suspect = broken.persons.find((person) => person.role === "suspect");
  assert.ok(suspect);
  suspect.clues = [];
  assert.throws(() => checkCandidate(broken, ANY.solution), /^Error: R-CLUE-0: /);
});

test("G-3: checkCandidate weigert een kandidaat waarvan de oplossing van de generator niet de oplossing van de verifier is", () => {
  const [first, second] = Object.keys(ANY.solution.placements);
  assert.ok(first !== undefined && second !== undefined);
  const swapped = structuredClone(ANY.solution);
  [swapped.placements[first], swapped.placements[second]] = [swapped.placements[second]!, swapped.placements[first]!];
  assert.throws(() => checkCandidate(ANY.puzzle, swapped), /^Error: G-3: de oplossing van de generator is niet de oplossing die de verifier vindt$/);

  // Dezelfde oplossing met de personen in een andere volgorde is geen verschil.
  const reordered: Solution = {
    formatVersion: ANY.solution.formatVersion,
    placements: Object.fromEntries(Object.entries(ANY.solution.placements).reverse()),
  };
  checkCandidate(ANY.puzzle, reordered);
});

test("S-3: checkCandidate weigert een kandidaat die de deductie-solver niet oplost, of oplost met een andere oplossing dan de verifier", () => {
  const { puzzle, solution } = ANY;
  assert.throws(
    () => checkCandidate(puzzle, solution, { solve: (p, k) => ({ ...solve(p, k), solved: false, solution: undefined }) }),
    /^Error: S-3: de deductie-solver lost de puzzel niet op met denkstappen van hoogstens 2 clues$/,
  );

  const [first, second] = Object.keys(solution.placements);
  assert.ok(first !== undefined && second !== undefined);
  const other = structuredClone(solution);
  [other.placements[first], other.placements[second]] = [other.placements[second]!, other.placements[first]!];
  assert.throws(
    () => checkCandidate(puzzle, solution, { solve: (p, k) => ({ ...solve(p, k), solution: other }) }),
    /^Error: S-3: de deductie-solver vindt een andere oplossing dan de verifier$/,
  );
});

test("L-6: checkCandidate weigert een kandidaat waarbij de denkstappen van de verifier (S-4) andere mogelijke cellen overhouden dan de deductie-solver", () => {
  const { puzzle, solution } = ANY;
  // Eén cel te veel bij de eerste persoon.
  assert.throws(
    () =>
      checkCandidate(puzzle, solution, {
        deduce: (p, k) => {
          const result = deduce(p, k);
          return { ...result, candidates: result.candidates.map((cells, person) => (person === 0 ? [...cells, [0, 0]] : cells)) };
        },
      }),
    /^Error: L-6: de denkstappen van de verifier \(S-4\) en de deductie-solver houden met k = 2 niet dezelfde mogelijke cellen over$/,
  );
  // Dezelfde cellen, maar niet opgelost.
  assert.throws(() => checkCandidate(puzzle, solution, { deduce: (p, k) => ({ ...deduce(p, k), solved: false }) }), /^Error: L-6: /);
});

test("V-MINIMAL: checkCandidate weigert een kandidaat die de deductie-solver ook zonder een clue oplost, al vindt de verifier die clue nodig (§7 Mutatie)", () => {
  const { puzzle, solution } = candidateWhere((candidate) => candidate.globalClues.length > 0);
  const globals = puzzle.globalClues.length;
  // Een solver die te veel kan: hij lost ook de puzzel zonder zijn laatste globale clue op.
  const tooStrong = (p: Puzzle, k: number) => (p.globalClues.length < globals ? solve(puzzle, k) : solve(p, k));
  assert.throws(
    () => checkCandidate(puzzle, solution, { solve: tooStrong }),
    new RegExp(`^Error: V-MINIMAL: globale clue ${globals - 1} is overbodig: zonder lost solve met k = 2 de puzzel nog op$`),
  );
});

test("R-CLUE-4: checkCandidate weigert een kandidaat als een omgedraaide clue de oplossing niet verwerpt, of als daarbij ook een andere clue onwaar wordt (§7 Mutatie)", () => {
  const { puzzle, solution } = ANY;
  // De ontkenning doet niets: ook met een omgedraaide clue is er geen clue onwaar.
  assert.throws(
    () => checkCandidate(puzzle, solution, { failingClues: () => [] }),
    /^Error: R-CLUE-4: met clue 0 van \S+ omgedraaid noemt failingClues niet precies die clue, maar \[\]$/,
  );
  // Er wordt meer onwaar dan de omgedraaide clue.
  assert.throws(
    () => checkCandidate(puzzle, solution, { failingClues: (p, s) => [...failingClues(p, s), { scope: "global", index: 99 }] }),
    /^Error: R-CLUE-4: /,
  );
});

// --- G-9: de soorten clues van een kandidaat ---------------------------------------------------

/** `puzzle` met deze clues: per verdachte op volgorde één lijst, en de globale clues. Het slachtoffer houdt R-KILL-1. */
function withCluesOf(puzzle: Puzzle, suspects: SuspectClue[][], global: GlobalClue[] = []): Puzzle {
  const copy = structuredClone(puzzle);
  let index = 0;
  for (const person of copy.persons) {
    if (person.role === "suspect") {
      person.clues = suspects[index] ?? [];
      index += 1;
    }
  }
  copy.globalClues = global;
  return copy;
}

test("G-9: clueMix telt de clues van verdachten en de globale clues, zonder R-KILL-1; C-ROW en C-COL tellen positief en ontkend, en de ontkende vorm is hetzelfde type", () => {
  const puzzle = withCluesOf(
    ANY.puzzle,
    [
      [{ type: "C-ROW", k: 0 }, { type: "C-ROW", k: 1, negated: true }],
      [{ type: "C-COL", k: 2, negated: true }, { type: "C-ALONE" }],
      [{ type: "C-ALONE", negated: true }],
    ],
    [{ type: "G-NO-EMPTY" }],
  );
  assert.equal(puzzle.persons.filter((person) => person.role === "suspect").length, 3);
  assert.deepEqual(clueMix(puzzle), { clues: 6, rowColClues: 3, types: 4 });
  // De moordregel van het slachtoffer staat er wel, maar telt niet mee.
  assert.ok(puzzle.persons.some((person) => person.clues.some((clue) => clue.type === "R-KILL-1")));
});

test("G-9: clueMixProblem meldt meer dan 2 clues van het type C-ROW of C-COL, en minder dan N − 1 verschillende clue-typen; een kandidaat van de generator haalt beide", () => {
  assert.equal(clueMixProblem(ANY.puzzle), undefined);
  const base: SuspectClue[][] = [[{ type: "C-ROOM-CORNER" }], [{ type: "C-ALONE" }], [{ type: "C-WITH-GENDER", gender: "v" }]];
  // Precies 2 mag, ook met één ontkend; 3 niet.
  const two = withCluesOf(ANY.puzzle, [[{ type: "C-ROW", k: 0 }, { type: "C-COL", k: 1, negated: true }], ...base.slice(1)]);
  assert.equal(clueMixProblem(two), undefined);
  const three = withCluesOf(ANY.puzzle, [[{ type: "C-ROW", k: 0 }, { type: "C-COL", k: 1, negated: true }], [{ type: "C-ROW", k: 3, negated: true }], base[2] ?? []]);
  assert.equal(clueMixProblem(three), "G-9: de kandidaat heeft 3 clues van het type C-ROW of C-COL, en G-9 staat er hoogstens 2 toe");
  // Bij N = 4 zijn 3 typen genoeg, ook als er een globale bij zit; 2 niet.
  assert.equal(clueMixProblem(withCluesOf(ANY.puzzle, base)), undefined);
  assert.equal(clueMixProblem(withCluesOf(ANY.puzzle, [base[0] ?? [], base[1] ?? [], [{ type: "C-ALONE", negated: true }]], [{ type: "G-NO-EMPTY" }])), undefined);
  assert.equal(
    clueMixProblem(withCluesOf(ANY.puzzle, [base[0] ?? [], base[1] ?? [], [{ type: "C-ALONE", negated: true }]])),
    "G-9: de kandidaat heeft 2 verschillende clue-typen, en G-9 vraagt er bij N = 4 minstens 3",
  );
  // Beide tegelijk.
  assert.match(
    clueMixProblem(withCluesOf(ANY.puzzle, [[{ type: "C-ROW", k: 0 }], [{ type: "C-ROW", k: 1 }], [{ type: "C-ROW", k: 2 }]])) ?? "",
    /^G-9: de kandidaat heeft 3 clues van het type C-ROW of C-COL, .*; en 1 verschillende clue-typen, .* minstens 3$/,
  );
});

test("G-9: de property-test vangt een kandidaatgenerator zonder de grenzen van G-9: hij faalt met G-9 en noemt de seed en N (mutant)", () => {
  const unlimited: CandidateGenerator = (seed, difficulty, params) =>
    generateCandidate(seed, difficulty, { ...params, maxRowColClues: 15, minClueTypes: 0 });
  let caught: PropertyFailure | undefined;
  for (let index = 1; index <= 40 && caught === undefined; index++) {
    try {
      checkSeeds([`g9-mutant:${index}`], 4, { candidate: unlimited });
    } catch (error) {
      assert.ok(error instanceof PropertyFailure, String(error));
      caught = error;
    }
  }
  assert.ok(caught !== undefined, "geen van de 40 seeds gaf zonder grenzen een kandidaat die G-9 schendt");
  assert.match(caught.message, /^G-9: de kandidaat heeft /);
  assert.equal(caught.size, 4);
  assert.match(caught.message, new RegExp(`seed ${JSON.stringify(caught.seed)} bij N = 4 \\(makkelijk\\)`));
  // Met de echte generator haalt dezelfde seed alle eisen.
  checkSeeds([caught.seed], 4);
});

test("G-9: checkSeeds telt voor het rapport over de kandidaten van een eerste poging de clues, de clues van het type C-ROW of C-COL en per aantal clue-typen het aantal kandidaten", () => {
  const seeds = ["g9-rapport:1", "g9-rapport:2", "g9-rapport:3", "g9-rapport:4"];
  const report = checkSeeds(seeds, 4);
  const mixes = seeds.flatMap((seed) => {
    const result = generateCandidate(seed, "makkelijk", { size: 4 });
    return result.ok ? [clueMix(result.puzzle)] : [];
  });
  assert.equal(report.candidates, mixes.length);
  assert.ok(mixes.length > 0);
  assert.equal(report.clues, mixes.reduce((sum, mix) => sum + mix.clues, 0));
  assert.equal(report.rowColClues, mixes.reduce((sum, mix) => sum + mix.rowColClues, 0));
  const typeCounts: Record<string, number> = {};
  for (const { types } of mixes) {
    typeCounts[types] = (typeCounts[types] ?? 0) + 1;
  }
  assert.deepEqual(report.typeCounts, typeCounts);
});

test("G-9: formatClueMixTable zet per graad en per N het aandeel C-ROW + C-COL en de verdeling van het aantal clue-typen per kandidaat in een tabel", () => {
  assert.deepEqual(
    formatClueMixTable([
      report(4, { candidates: 3, clues: 20, rowColClues: 3, typeCounts: { "4": 2, "3": 1 } }),
      report(6, { candidates: 0, clues: 0, rowColClues: 0, typeCounts: {} }),
      report(5, { candidates: 12, clues: 99, rowColClues: 10, typeCounts: { "10": 1, "4": 2, "5": 9 } }),
    ]),
    [
      "Clue-variatie (G-9), alleen informatie:",
      "",
      "| graad | N | kandidaten | clues | C-ROW + C-COL | aandeel C-ROW + C-COL | verschillende clue-typen per kandidaat (typen: kandidaten) |",
      "|---|---|---|---|---|---|---|",
      "| makkelijk | 4 | 3 | 20 | 3 | 15.0% | 3: 1, 4: 2 |",
      "| makkelijk | 6 | 0 | 0 | 0 | - | - |",
      "| makkelijk | 5 | 12 | 99 | 10 | 10.1% | 4: 2, 5: 9, 10: 1 |",
    ],
  );
});

test("G-9: de tabel van de clue-variatie is alleen informatie: setProblems keurt een set niet af om veel C-ROW en C-COL of weinig clue-typen", () => {
  const poor = { clues: 80, rowColClues: 80, typeCounts: { "1": 10 } };
  const set = { difficulty: "makkelijk" as const, seeds: 10, fastCheckSeed: 7, sizes: [report(4, poor), report(5, poor), report(6, poor)] };
  assert.deepEqual(setProblems(set), []);
});

// --- De seeds van een run -----------------------------------------------------------------

test("ALG: de property-test vangt een kandidaatgenerator die uit elke kandidaat één nodige clue weghaalt: hij faalt en noemt de seed, N en de fast-check-seed", async () => {
  const seeds = await randomSeeds(77, 20);
  const fails = (seed: string): boolean => {
    try {
      checkSeeds([seed], 4, { candidate: withoutOneNeededClue });
      return false;
    } catch {
      return true;
    }
  };
  const firstFailing = seeds.find(fails);
  assert.ok(firstFailing !== undefined);

  await assert.rejects(checkProperty({ size: 4, seeds: 20, fastCheckSeed: 77, candidate: withoutOneNeededClue }), (error: unknown) => {
    assert.ok(error instanceof PropertyFailure);
    assert.equal(error.seed, firstFailing);
    assert.equal(error.size, 4);
    assert.match(error.message, /V-LOGIC: de verifier keurt deze eis af/);
    assert.ok(error.message.includes(`seed ${JSON.stringify(firstFailing)} bij N = 4 (makkelijk), fast-check-seed 77, shard 1/1 van 20 seeds`), error.message);
    assert.ok(error.message.includes(`{ seed: ${JSON.stringify(firstFailing)}, size: 4, difficulty: "makkelijk" } in REGRESSION_SEEDS`), error.message);
    assert.ok(error.cause instanceof Error);
    return true;
  });

  // Met de echte generator slaagt dezelfde run.
  const passed = await checkProperty({ size: 4, seeds: 20, fastCheckSeed: 77 });
  assert.equal(passed.seeds, 20);
});

test("ALG: een seed zonder kandidaat is geen fout: hij telt mee als seed en niet als kandidaat (V54)", () => {
  const candidate: CandidateGenerator = (seed, difficulty, params) =>
    seed === "geen" ? { ok: false, reason: "G-7: geen kandidaat in deze test" } : generateCandidate(seed, difficulty, params);
  const result = checkSeeds(["geen", ANY.seed], 4, { candidate });
  assert.equal(result.seeds, 2);
  assert.equal(result.candidates, 1);
  assert.equal(result.verifyMs.length, 1);
  // Bij N = 4 en N = 5 is er geen `generate`: die publiceert alleen N = 6.
  assert.deepEqual(result.generateMs, []);
  assert.deepEqual(result.attempts, {});
});

test("D-3: het rapport telt per clue-type het aantal kandidaten waarin het voorkomt: een type telt één keer per kandidaat, en de moordregel telt niet mee", () => {
  const seeds = ["6e:0", "6e:1", "6e:2", "6e:3", "6e:4", "6e:5"];
  const expected: Record<string, number> = {};
  let candidates = 0;
  for (const seed of seeds) {
    const result = generateCandidate(seed, "makkelijk", { size: 4 });
    if (!result.ok) {
      continue;
    }
    candidates += 1;
    const types = new Set([...result.puzzle.persons.flatMap((person) => person.clues), ...result.puzzle.globalClues].map((clue) => clue.type));
    types.delete("R-KILL-1");
    for (const type of types) {
      expected[type] = (expected[type] ?? 0) + 1;
    }
  }
  const result = checkSeeds(seeds, 4);
  assert.equal(result.candidates, candidates);
  assert.deepEqual(result.clueTypes, expected);
  assert.ok(Object.keys(expected).length >= 5, "de kandidaten gebruiken te weinig clue-typen om iets te bewijzen");
  assert.ok(Object.values(expected).some((count) => count > 1) && Object.values(expected).every((count) => count <= candidates));
});

test("ALG: een fout in de generator, de solver of de verifier zelf komt ook naar buiten met de seed erbij", () => {
  const candidate: CandidateGenerator = () => {
    throw new TypeError("kapot");
  };
  assert.throws(
    () => checkSeeds(["a", "b"], 4, { candidate, origin: ", een regressieseed" }),
    (error: unknown) =>
      error instanceof PropertyFailure &&
      error.seed === "a" &&
      error.message.startsWith('kapot\n  seed "a" bij N = 4 (makkelijk), een regressieseed\n') &&
      error.cause instanceof TypeError,
  );
});

test("G-3: bij de rastergrootte die generate publiceert moet generate voor elke seed een puzzel geven: zonder kandidaat binnen maxAttempts faalt de property-test met regel-ID G-3", () => {
  assert.equal(PUBLISHED_SIZE, 6);
  const never: CandidateGenerator = () => ({ ok: false, reason: "G-7: geen kandidaat in deze test" });
  assert.throws(
    () => checkSeeds(["x"], PUBLISHED_SIZE, { candidate: never }),
    (error: unknown) => error instanceof PropertyFailure && /^G-3: na 10 pogingen is er geen goedgekeurde puzzel voor seed "x"/.test(error.message),
  );
});

test("G-3: geeft de seed zelf geen kandidaat, dan telt de poging van generate mee en wordt de puzzel van de afgeleide seed gecontroleerd; een afgekeurde kandidaat van een afgeleide seed is een fout (V53, V54)", { timeout: 300_000 }, () => {
  const later: CandidateGenerator = (seed, difficulty, params) =>
    seed === "x" ? { ok: false, reason: "G-7: geen kandidaat in deze test" } : generateCandidate(seed, difficulty, params);
  const result = checkSeeds(["x"], PUBLISHED_SIZE, { candidate: later });
  assert.equal(result.seeds, 1);
  assert.equal(result.candidates, 0);
  assert.equal(result.generateMs.length, 1);
  assert.equal(result.verifyMs.length, 1);
  assert.ok(result.removedClues > 0);
  const [attempts, ...rest] = Object.entries(result.attempts);
  assert.deepEqual(rest, []);
  assert.ok(attempts !== undefined && Number(attempts[0]) > 1 && attempts[1] === 1, JSON.stringify(result.attempts));

  // Een seed waarvan de afgeleide seed een kandidaat geeft waar een clue uit weg kan: zie `withoutOneNeededClue`.
  const base = ["x", "y", "z", "p", "q"].find((seed) => {
    const derived = generateCandidate(`${seed}:1`, "makkelijk", { size: PUBLISHED_SIZE });
    return derived.ok && (derived.puzzle.globalClues.length > 0 || derived.puzzle.persons.some((person) => person.clues.length > 1));
  });
  assert.ok(base !== undefined);
  // De tweede poging geeft een kapotte kandidaat; daarna werkt de generator weer, dus `generate` geeft toch een puzzel.
  const laterBroken: CandidateGenerator = (seed, difficulty, params) => {
    if (seed === base) {
      return { ok: false, reason: "G-7: geen kandidaat in deze test" };
    }
    return (seed === `${base}:1` ? withoutOneNeededClue : generateCandidate)(seed, difficulty, params);
  };
  assert.throws(
    () => checkSeeds([base], PUBLISHED_SIZE, { candidate: laterBroken }),
    (error: unknown) =>
      error instanceof PropertyFailure &&
      error.message.startsWith(`G-3: de kandidaat van poging ${JSON.stringify(`${base}:1`)} is afgekeurd: `) &&
      /V-LOGIC: de verifier keurt deze eis af/.test(error.message),
  );
});

// --- Gemiddeld (D-6, story #144) -----------------------------------------------------------

/** De eerste gemiddelde kandidaat van 4×4. */
function mediumCandidate(): Candidate {
  for (let index = 0; index < 50; index++) {
    const seed = `6e:gemiddeld:${index}`;
    const result = generateCandidate(seed, "gemiddeld", { size: 4 });
    if (result.ok) {
      return { seed, puzzle: result.puzzle, solution: result.solution };
    }
  }
  throw new Error("geen gemiddelde kandidaat gevonden");
}

test("D-6: checkCandidate controleert een gemiddelde kandidaat met k = 3: S-3, L-6 en V-MINIMAL gaan over de denkstappen met drie clues", () => {
  const { puzzle, solution } = mediumCandidate();
  const solverKs = new Set<number>();
  const verifierKs = new Set<number>();
  const stats = checkCandidate(puzzle, solution, {
    solve: (p, k) => {
      solverKs.add(k);
      return solve(p, k);
    },
    deduce: (p, k) => {
      verifierKs.add(k);
      return deduce(p, k);
    },
  });
  assert.ok(stats.removedClues > 0);
  assert.deepEqual([...solverKs].sort(), [2, 3]);
  assert.deepEqual([...verifierKs], [3]);

  const unsolved = (at: number) => (p: Puzzle, k: number) => (k === at ? { ...solve(p, k), solved: false } : solve(p, k));
  assert.throws(() => checkCandidate(puzzle, solution, { solve: unsolved(3) }), /^Error: S-3: .* hoogstens 3 clues$/);
  assert.throws(() => checkCandidate(puzzle, solution, { deduce: (p, k) => ({ ...deduce(p, k), solved: false }) }), /^Error: L-6: .* k = 3 /);
});

test("D-5: checkCandidate weigert een gemiddelde kandidaat die de denkstappen met twee clues al oplossen, volgens de verifier en volgens de deductie-solver", () => {
  const easy = structuredClone(ANY.puzzle);
  easy.difficulty = "gemiddeld";
  assert.throws(() => checkCandidate(easy, ANY.solution), /V-DIFFICULTY: de verifier keurt deze eis af/);

  // De verifier vindt de kandidaat goed, maar een deductie-solver die met k = 2 te veel kan niet (S-3).
  const { puzzle, solution } = mediumCandidate();
  assert.throws(() => checkCandidate(puzzle, solution, { solve: (p) => solve(p, 3) }), /^Error: D-5: de deductie-solver lost de gemiddelde puzzel al op/);
});

test("D-5: checkSeeds vraagt de generator om de graad van de run, weigert een kandidaat van een andere graad, en noemt de graad bij een fout", () => {
  const asked: string[] = [];
  const watching: CandidateGenerator = (seed, difficulty, params) => {
    asked.push(difficulty);
    return generateCandidate(seed, difficulty, params);
  };
  const { seed } = mediumCandidate();
  const result = checkSeeds([seed], 4, { difficulty: "gemiddeld", candidate: watching });
  assert.deepEqual(asked, ["gemiddeld"]);
  assert.deepEqual([result.difficulty, result.seeds, result.candidates], ["gemiddeld", 1, 1]);

  const alwaysEasy: CandidateGenerator = (other, _difficulty, params) => generateCandidate(other, "makkelijk", params);
  assert.throws(
    () => checkSeeds([ANY.seed], 4, { difficulty: "gemiddeld", candidate: alwaysEasy }),
    (error: unknown) =>
      error instanceof PropertyFailure &&
      error.difficulty === "gemiddeld" &&
      error.message.startsWith('D-5: de kandidaat heeft difficulty "makkelijk"') &&
      error.message.includes(`{ seed: ${JSON.stringify(ANY.seed)}, size: 4, difficulty: "gemiddeld" } in REGRESSION_SEEDS`),
  );
});

test("ALG: bij N = 6 maakt een run de kandidaat van de seed zelf één keer: generate krijgt hem als eerste poging en maakt alleen de kandidaten van afgeleide seeds", { timeout: 300_000 }, () => {
  const made: string[] = [];
  const counting: CandidateGenerator = (seed, difficulty, params) => {
    made.push(seed);
    return seed === "x" ? { ok: false, reason: "G-7: geen kandidaat in deze test" } : generateCandidate(seed, difficulty, params);
  };
  const result = checkSeeds(["x"], PUBLISHED_SIZE, { candidate: counting });
  assert.deepEqual(made.slice(0, 2), ["x", "x:1"]);
  assert.equal(new Set(made).size, made.length);
  assert.deepEqual(result.attempts, { [made.length]: 1 });
});

test("ALG: setProblems geldt per graad: gemiddeld vraagt 70% opbrengst en een rapport voor N = 6", () => {
  const medium = (size: number, fields: Partial<PropertyReport> = {}): PropertyReport => report(size, { difficulty: "gemiddeld", ...fields });
  const set = (sizes: PropertyReport[]) => ({ difficulty: "gemiddeld" as const, seeds: 10, fastCheckSeed: 7, sizes });
  assert.deepEqual(setProblems(set([medium(4, { candidates: 7 }), medium(5), medium(6)])), []);
  assert.deepEqual(setProblems(set([medium(4, { candidates: 6 }), medium(5)])), [
    "ALG: bij N = 4 (gemiddeld) geven 6 van de 10 seeds bij de eerste poging een kandidaat; dat is minder dan 70%",
    "ALG: er is geen rapport voor N = 6 (gemiddeld)",
  ]);
});

// --- Het rapport over de hele set ------------------------------------------------------------

test("ALG: yieldProblem meldt een opbrengst onder 80%: 8 van de 10 seeds is genoeg, 7 van de 10 niet", () => {
  assert.equal(yieldProblem(report(6, { seeds: 10, candidates: 8 })), undefined);
  assert.equal(yieldProblem(report(6, { seeds: 1000, candidates: 800 })), undefined);
  assert.equal(
    yieldProblem(report(6, { seeds: 10, candidates: 7 })),
    "ALG: bij N = 6 (makkelijk) geven 7 van de 10 seeds bij de eerste poging een kandidaat; dat is minder dan 80%",
  );
  assert.match(yieldProblem(report(4, { seeds: 1000, candidates: 799 })) ?? "", /^ALG: bij N = 4 \(makkelijk\) geven 799 van de 1000 seeds/);
});

test("ALG: een run controleert de opbrengst zelf alleen als hij de hele set is (één shard); bij meer shards maakt een zwakke shard de run niet rood, want de opbrengst telt over alle shards samen, per N, en dat controleert setProblems (property:report)", () => {
  const full = (size: number): PropertyReport => report(size, { seeds: 250, candidates: 250 });
  const weak = (size: number): PropertyReport => (size === 6 ? report(size, { seeds: 250, candidates: 199 }) : full(size));
  const sizes = (part: (size: number) => PropertyReport): PropertyReport[] => [part(4), part(5), part(6)];
  const low = "ALG: bij N = 6 (makkelijk) geven 199 van de 250 seeds bij de eerste poging een kandidaat; dat is minder dan 80%";

  // Eén shard is de hele set (npm test, en npm run test:property zonder PROPERTY_SHARD): de run controleert de opbrengst zelf.
  assert.deepEqual(runYieldProblems({ index: 1, count: 1 }, sizes(full)), []);
  assert.deepEqual(runYieldProblems({ index: 1, count: 1 }, sizes(weak)), [low]);

  // Een shard van meer is een deel van de set: zijn eigen opbrengst is geen eis.
  for (const count of [2, 4]) {
    for (let index = 1; index <= count; index++) {
      assert.deepEqual(runYieldProblems({ index, count }, sizes(weak)), [], `shard ${index}/${count}`);
    }
  }

  // De eis zelf blijft gelden, over alle shards samen. Eén zwakke shard van vier: 949 van de 1000, genoeg.
  const set = (parts: Array<(size: number) => PropertyReport>) =>
    mergeShardReports(parts.map((part, index) => shardReport(index + 1, parts.length, sizes(part), { seeds: 1000 })));
  assert.deepEqual(setProblems(set([weak, full, full, full])), []);
  // Vier zwakke shards: geen shard meldt het zelf, het rapport over de hele set wel (796 van de 1000).
  assert.deepEqual(setProblems(set([weak, weak, weak, weak])), [
    "ALG: bij N = 6 (makkelijk) geven 796 van de 1000 seeds bij de eerste poging een kandidaat; dat is minder dan 80%",
  ]);
});

test("D-3: missingClueTypes noemt elk clue-type uit §4.2 dat in geen kandidaat voorkomt, in de volgorde van de spec; de moordregel telt niet mee", () => {
  assert.deepEqual(missingClueTypes(report(6)), []);
  assert.deepEqual(missingClueTypes(report(6, { clueTypes: {} })), [...CANDIDATE_CLUE_TYPES]);
  assert.equal(CANDIDATE_CLUE_TYPES.length, 15);
  const { "G-NO-EMPTY": _none, "C-ON": _on, ...rest } = report(6).clueTypes;
  assert.deepEqual(missingClueTypes(report(6, { clueTypes: { ...rest, "C-ON": 0, "R-KILL-1": 10 } })), ["C-ON", "G-NO-EMPTY"]);
});

test("D-3: setProblems eist elk clue-type in de kandidaten van N = 6, de rastergrootte die gepubliceerd wordt, en niet bij N = 4 of 5", () => {
  const { "G-NO-EMPTY": _none, ...withoutNoEmpty } = report(6).clueTypes;
  const set = (sizes: PropertyReport[]) => ({ difficulty: "makkelijk" as const, seeds: 10, fastCheckSeed: 7, sizes });
  assert.deepEqual(setProblems(set([report(4), report(5), report(6)])), []);
  // Bij N = 4 kan G-NO-EMPTY niet waar zijn op een bord met vier of meer kamers: daar is het geen eis.
  assert.deepEqual(setProblems(set([report(4, { clueTypes: withoutNoEmpty }), report(5, { clueTypes: {} }), report(6)])), []);
  assert.deepEqual(setProblems(set([report(4), report(5), report(6, { clueTypes: withoutNoEmpty })])), [
    "D-3: in de 10 kandidaten van N = 6 (makkelijk) komt niet elk clue-type uit §4.2 voor; er ontbreekt: G-NO-EMPTY",
  ]);
  assert.deepEqual(setProblems(set([report(4), report(5)])), ["ALG: er is geen rapport voor N = 6 (makkelijk)"]);
});

test("D-6: setProblems eist bij gemiddeld elk clue-type behalve G-NO-EMPTY in de kandidaten van N = 6, en niet bij N = 4 of 5", () => {
  const medium = (size: number, clueTypes: Record<string, number>): PropertyReport => report(size, { difficulty: "gemiddeld", clueTypes });
  const set = (clueTypes: Record<string, number>) => ({
    difficulty: "gemiddeld" as const,
    seeds: 10,
    fastCheckSeed: 7,
    sizes: [medium(4, {}), medium(5, {}), medium(6, clueTypes)],
  });
  const all = report(6).clueTypes;
  assert.deepEqual(setProblems(set(all)), []);
  assert.deepEqual(setProblems(set({ ...all, "G-NO-EMPTY": 0 })), []);
  for (const type of CANDIDATE_CLUE_TYPES.filter((candidate) => candidate !== "G-NO-EMPTY")) {
    assert.deepEqual(
      setProblems(set({ ...all, [type]: 0, "G-NO-EMPTY": 0 })),
      [`D-6: in de 10 kandidaten van N = 6 (gemiddeld) komt niet elk clue-type uit §4.2 voor, op G-NO-EMPTY na; er ontbreekt: ${type}`],
      type,
    );
  }
});

test("ALG: setProblems meldt een rastergrootte waarbij niet elke seed van de set is gecontroleerd, en een te lage opbrengst bij elke N", () => {
  const set = { difficulty: "makkelijk" as const, seeds: 10, fastCheckSeed: 7, sizes: [report(4, { seeds: 9, candidates: 9 }), report(5, { candidates: 7 }), report(6)] };
  assert.deepEqual(setProblems(set), [
    "ALG: bij N = 4 (makkelijk) zijn 9 van de 10 seeds gecontroleerd",
    "ALG: bij N = 5 (makkelijk) geven 7 van de 10 seeds bij de eerste poging een kandidaat; dat is minder dan 80%",
  ]);
});

test("ALG: mergeShardReports telt de rapporten van de shards per rastergrootte op en voegt de tijden samen", () => {
  const first = shardReport(1, 2, [
    report(4, { seeds: 10, candidates: 9, clueTypes: { "C-ROOM": 3 }, clues: 50, rowColClues: 7, typeCounts: { "3": 4, "4": 5 }, removedClues: 5, flippedClues: 4, verifyMs: [1, 2] }),
    report(6, { clueTypes: { "C-ROOM": 1 }, generateMs: [10, 20], attempts: { "1": 9, "2": 1 } }),
  ]);
  const second = shardReport(2, 2, [
    report(4, { seeds: 10, candidates: 10, clueTypes: { "C-ROOM": 2, "C-ON": 1 }, clues: 60, rowColClues: 9, typeCounts: { "4": 3, "5": 7 }, removedClues: 7, flippedClues: 6, verifyMs: [3] }),
    report(6, { clueTypes: { "C-ON": 4 }, generateMs: [30], attempts: { "1": 8, "3": 2 } }),
  ]);
  // De volgorde van de rapporten maakt niet uit.
  for (const reports of [
    [first, second],
    [second, first],
  ]) {
    const merged = mergeShardReports(reports);
    assert.equal(merged.seeds, 20);
    assert.equal(merged.fastCheckSeed, 7);
    assert.deepEqual(
      merged.sizes.map((entry) => entry.size),
      [4, 6],
    );
    const [four, six] = merged.sizes;
    assert.ok(four && six);
    assert.deepEqual(
      { ...four, verifyMs: [...four.verifyMs].sort() },
      {
        difficulty: "makkelijk",
        size: 4,
        seeds: 20,
        candidates: 19,
        clueTypes: { "C-ROOM": 5, "C-ON": 1 },
        clues: 110,
        rowColClues: 16,
        typeCounts: { "3": 4, "4": 8, "5": 7 },
        removedClues: 12,
        flippedClues: 10,
        verifyMs: [1, 2, 3],
        generateMs: [],
        attempts: {},
      },
    );
    assert.deepEqual(six.clueTypes, { "C-ROOM": 1, "C-ON": 4 });
    assert.deepEqual([six.clues, six.rowColClues, six.typeCounts], [160, 20, { "5": 12, "6": 8 }]);
    assert.deepEqual([...six.generateMs].sort(), [10, 20, 30]);
    assert.deepEqual(six.attempts, { "1": 17, "2": 1, "3": 2 });
  }
  // De rapporten zelf veranderen niet.
  assert.deepEqual(first.sizes[0]?.verifyMs, [1, 2]);
});

test("ALG: mergeShardReports weigert rapporten die niet samen één run zijn: een ontbrekende of dubbele shard, een andere fast-check-seed, een ander aantal seeds of shards, of een andere rastergrootte", () => {
  const sizes = [report(4), report(6)];
  assert.throws(() => mergeShardReports([]), /geen rapport/);
  assert.throws(() => mergeShardReports([shardReport(1, 4, sizes), shardReport(2, 4, sizes), shardReport(4, 4, sizes)]), /shards 1, 2, 4.*1 tot en met 4/);
  assert.throws(() => mergeShardReports([shardReport(1, 2, sizes), shardReport(1, 2, sizes)]), /shards 1, 1/);
  assert.throws(() => mergeShardReports([shardReport(1, 2, sizes), shardReport(2, 2, sizes), shardReport(2, 2, sizes)]), /shards 1, 2, 2/);
  assert.throws(() => mergeShardReports([shardReport(1, 2, sizes), shardReport(2, 2, sizes, { fastCheckSeed: 8 })]), /niet van dezelfde run/);
  assert.throws(() => mergeShardReports([shardReport(1, 2, sizes), shardReport(2, 2, sizes, { seeds: 21 })]), /niet van dezelfde run/);
  assert.throws(() => mergeShardReports([shardReport(1, 2, sizes), asMedium(shardReport(2, 2, sizes))]), /niet van dezelfde run/);
  assert.throws(() => mergeShardReports([shardReport(1, 2, sizes), shardReport(2, 3, sizes)]), /niet van dezelfde run/);
  assert.throws(() => mergeShardReports([shardReport(1, 2, sizes), shardReport(2, 2, [report(4)])]), /shard 2 heeft niet dezelfde rastergroottes/);
  assert.deepEqual(mergeShardReports([shardReport(1, 1, sizes)]).sizes, sizes);
});

test("ALG: parseShardReports leest de rapporten van een shard terug uit JSON, één per graad, en weigert tekst die dat niet is, ook een lege en een zonder een van de graden", () => {
  const shard = shardReport(2, 4, [report(4), report(6, { generateMs: [1.5], attempts: { "1": 10 } })]);
  assert.deepEqual(parseShardReports("PROPERTY_REPORT_2", shardJson(shard)), [shard, asMedium(shard)]);
  const broken = [
    { ...shard, sizes: [{ size: 4 }] },
    { ...shard, shard: "2/4" },
    { ...shard, sizes: [{ ...report(4), typeCounts: undefined }] },
    { ...shard, sizes: [{ ...report(4), rowColClues: -1 }] },
    // Een rapport van een andere graad.
    { ...shard, difficulty: "gemiddeld" },
    { ...shard, sizes: asMedium(shard).sizes },
  ].map((easy) => JSON.stringify([easy, asMedium(shard)]));
  const incomplete = [[shard], [asMedium(shard)], [asMedium(shard), shard], [shard, shard], [shard, asMedium(shard), shard], shard].map((value) => JSON.stringify(value));
  for (const text of ["", "geen json", "null", "[]", "{}", ...broken, ...incomplete]) {
    assert.throws(() => parseShardReports("PROPERTY_REPORT_2", text), /^Error: PROPERTY_REPORT_2 is geen /, text);
  }
});

test("ALG: percentile geeft p50, p99 en max van de tijden, ongeacht de volgorde", () => {
  const times = Array.from({ length: 100 }, (_, index) => 100 - index);
  assert.equal(percentile(times, 0.5), 50);
  assert.equal(percentile(times, 0.99), 99);
  assert.equal(percentile(times, 1), 100);
  assert.equal(percentile([7], 0.5), 7);
  assert.equal(percentile([3, 1, 2], 0.5), 2);
  assert.equal(percentile([3, 1, 2], 0.99), 3);
  assert.ok(Number.isNaN(percentile([], 0.5)));
  assert.deepEqual(times[0], 100);
});

test("ALG: formatReport noemt de opbrengst, p50, p99 en max van generate en verifyPuzzle, de verdeling van het aantal pogingen, de clue-typen en de mutaties", () => {
  const lines = formatReport(
    report(6, { seeds: 1000, candidates: 996, verifyMs: [300, 100, 200], generateMs: [400.4, 600, 500], attempts: { "2": 4, "1": 996 } }),
  );
  assert.deepEqual(lines.slice(0, 4), [
    "N = 6 (makkelijk): 1000 seeds, waarvan 996 (99.6%) bij de eerste poging een kandidaat geven",
    "  verifyPuzzle per kandidaat: p50 200 ms, p99 300 ms, max 300 ms (3 metingen)",
    "  generate per seed: p50 500 ms, p99 600 ms, max 600 ms (3 metingen)",
    "  aantal pogingen van generate (pogingen: seeds): 1: 996, 2: 4",
  ]);
  assert.match(lines[4] ?? "", /^ {2}clue-typen \(aantal kandidaten\): C-ROOM 1, C-ON 1, .*G-NO-EMPTY 1$/);
  assert.equal(lines[5], "  mutaties: 80 clues weggelaten, 78 clues omgedraaid");

  // Bij N = 4 en N = 5 is er geen generate: die regels ontbreken.
  assert.equal(formatReport(report(4)).some((line) => /generate/.test(line)), false);
});

// --- Het script van het rapport --------------------------------------------------------------

function runReport(env: Record<string, string>): { status: number | null; stdout: string; stderr: string } {
  const script = fileURLToPath(new URL("./report.js", import.meta.url));
  const result = spawnSync(process.execPath, [script], { env, encoding: "utf8" });
  return { status: result.status, stdout: result.stdout, stderr: result.stderr };
}

test("ALG: npm run property:report voegt de rapporten van de shards samen, schrijft het rapport over de hele set en slaagt als alles klopt", () => {
  const sizes = (generateMs: number[]): PropertyReport[] => [report(4), report(5), report(6, { generateMs, attempts: { "1": 10 } })];
  const result = runReport({
    PROPERTY_REPORT_2: shardJson(shardReport(2, 2, sizes([300]))),
    PROPERTY_REPORT_1: shardJson(shardReport(1, 2, sizes([100, 200]))),
    // Een andere variabele is geen rapport.
    PROPERTY_REPORT: "rapport.json",
  });
  assert.equal(result.stderr, "");
  assert.equal(result.status, 0);
  const lines = result.stdout.split("\n");
  assert.equal(lines[0], "Property-test makkelijk: 20 seeds per N in 2 shards, fast-check-seed 7");
  assert.ok(lines.includes("N = 6 (makkelijk): 20 seeds, waarvan 20 (100.0%) bij de eerste poging een kandidaat geven"), result.stdout);
  assert.ok(lines.includes("  generate per seed: p50 200 ms, p99 300 ms, max 300 ms (3 metingen)"), result.stdout);
  assert.ok(lines.includes("  aantal pogingen van generate (pogingen: seeds): 1: 20"), result.stdout);
  assert.ok(lines.includes("N = 4 (makkelijk): 20 seeds, waarvan 20 (100.0%) bij de eerste poging een kandidaat geven"), result.stdout);
  assert.ok(lines.includes("Property-test gemiddeld: 20 seeds per N in 2 shards, fast-check-seed 7"), result.stdout);
  assert.ok(lines.includes("N = 6 (gemiddeld): 20 seeds, waarvan 20 (100.0%) bij de eerste poging een kandidaat geven"), result.stdout);
  // G-9: één tabel van de clue-variatie over alle shards samen, per graad en per N.
  assert.ok(lines.includes("| gemiddeld | 6 | 20 | 160 | 20 | 12.5% | 5: 12, 6: 8 |"), result.stdout);
  assert.ok(lines.includes("Clue-variatie (G-9), alleen informatie:"), result.stdout);
  assert.ok(lines.includes("| makkelijk | 4 | 20 | 160 | 20 | 12.5% | 5: 12, 6: 8 |"), result.stdout);
  assert.ok(lines.includes("| makkelijk | 6 | 20 | 160 | 20 | 12.5% | 5: 12, 6: 8 |"), result.stdout);
});

test("D-3: npm run property:report faalt met code 1 als een clue-type uit §4.2 in geen kandidaat van N = 6 voorkomt, en noemt het type", () => {
  const { "G-NO-EMPTY": _none, ...withoutNoEmpty } = report(6).clueTypes;
  const complete = shardReport(1, 1, [report(4), report(5), report(6)], { seeds: 10 });
  const result = runReport({
    PROPERTY_REPORT_1: shardJson(shardReport(1, 1, [report(4), report(5), report(6, { clueTypes: withoutNoEmpty })], { seeds: 10 }), asMedium(complete)),
  });
  assert.equal(result.status, 1);
  assert.equal(result.stderr.trim().split("\n").length, 2, result.stderr);
  assert.match(result.stderr, /D-3: in de 10 kandidaten van N = 6 \(makkelijk\) komt niet elk clue-type uit §4\.2 voor; er ontbreekt: G-NO-EMPTY/);
});

test("ALG: npm run property:report faalt met code 1 als een rapport ontbreekt, leeg is of de opbrengst te laag is", () => {
  const sizes = [report(4), report(5), report(6)];
  const missing = runReport({ PROPERTY_REPORT_1: shardJson(shardReport(1, 4, sizes)), PROPERTY_REPORT_2: shardJson(shardReport(2, 4, sizes)) });
  assert.equal(missing.status, 1);
  assert.match(missing.stderr, /shards 1, 2, maar de run heeft de shards 1 tot en met 4/);

  const empty = runReport({ PROPERTY_REPORT_1: shardJson(shardReport(1, 2, sizes)), PROPERTY_REPORT_2: "" });
  assert.equal(empty.status, 1);
  assert.match(empty.stderr, /PROPERTY_REPORT_2 is geen JSON/);

  const none = runReport({});
  assert.equal(none.status, 1);
  assert.match(none.stderr, /er is geen rapport om samen te voegen/);

  // Ook als alleen gemiddeld niet klopt; de twee graden mogen een ander aantal seeds hebben.
  const easy = shardReport(1, 1, sizes, { seeds: 10 });
  assert.equal(runReport({ PROPERTY_REPORT_1: shardJson(easy) }).status, 0);
  const lowMedium = runReport({ PROPERTY_REPORT_1: shardJson(easy, asMedium(shardReport(1, 1, [report(4), report(5), report(6)], { seeds: 11 }))) });
  assert.equal(lowMedium.status, 1);
  assert.match(lowMedium.stderr, /ALG: bij N = 4 \(gemiddeld\) zijn 10 van de 11 seeds gecontroleerd/);
  assert.doesNotMatch(lowMedium.stderr, /makkelijk/);

  const low = runReport({ PROPERTY_REPORT_1: shardJson(shardReport(1, 1, [report(4), report(5, { seeds: 20, candidates: 15 }), report(6, { seeds: 20, candidates: 20 }), ], { seeds: 20 })) });
  assert.equal(low.status, 1);
  assert.match(low.stderr, /ALG: bij N = 4 \(makkelijk\) zijn 10 van de 20 seeds gecontroleerd/);
  assert.match(low.stderr, /ALG: bij N = 5 \(makkelijk\) geven 15 van de 20 seeds bij de eerste poging een kandidaat/);
});
