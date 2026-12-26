import { test } from "node:test";
import assert from "node:assert/strict";
import { generateCandidate } from "../generator/generate-candidate.js";
import { CANDIDATE_CLUE_TYPES } from "../generator/candidate-clues.js";
import { MAX_SIZE, MIN_SIZE } from "../generator/params.js";
import {
  PROPERTY_DIFFICULTIES,
  PropertyFailure,
  checkProperty,
  checkSeeds,
  mergeShardReports,
  randomSeeds,
  setProblems,
  shardOf,
  yieldProblem,
  type CandidateGenerator,
  type PropertyReport,
  type ShardReport,
} from "./property.js";
import { REGRESSION_SEEDS } from "./regression-seeds.js";

/*
 * Aanvullingen op property.test.ts (story 6e): het bewijs dat het harnas van de property-test
 * niets overslaat. Een run die minder seeds controleert dan hij zegt, een shard die een seed
 * mist of dubbel doet, of een opbrengst die verkeerd wordt geteld, laat een kapotte generator
 * ongemerkt groen slagen. De besluiten van de mens: de opbrengst (>= 80%) en de dekking van
 * de clue-typen gelden over alle shards samen, per N (job property-report).
 */

const TESTSEED_PREFIX = "daily-murdoku:";

// --- De seeds van een run ----------------------------------------------------------------------

test("V65: geen willekeurige seed van een run is een seed van G-2 (daily-murdoku:...), ook niet bij andere fast-check-seeds", async () => {
  for (const fastCheckSeed of [0, 1, -1, 551, 20261215, 2 ** 31, Number.MAX_SAFE_INTEGER, Number.MIN_SAFE_INTEGER]) {
    const seeds = await randomSeeds(fastCheckSeed, 1000);
    assert.equal(seeds.length, 1000, String(fastCheckSeed));
    assert.equal(new Set(seeds).size, 1000, String(fastCheckSeed));
    assert.deepEqual(
      seeds.filter((seed) => seed.startsWith(TESTSEED_PREFIX)),
      [],
      String(fastCheckSeed),
    );
  }
});

test("ALG: randomSeeds geeft voor elk aantal precies dat aantal verschillende seeds, ook 1", async () => {
  for (const count of [1, 2, 10, 250, 1001]) {
    const seeds = await randomSeeds(551, count);
    assert.equal(seeds.length, count);
    assert.equal(new Set(seeds).size, count);
  }
});

// --- De shards ---------------------------------------------------------------------------------

test("ALG: shardOf verdeelt voor elk aantal shards en seeds elke seed over precies één shard: geen seed mist of komt dubbel voor, de groottes verschillen hoogstens één en de volgorde blijft", () => {
  for (const count of [1, 2, 3, 4, 7, 10]) {
    for (const total of [count, count + 1, 10, 999, 1000, 1001]) {
      const items = Array.from({ length: total }, (_, index) => `seed-${index}`);
      const shards = Array.from({ length: count }, (_, index) => shardOf(items, { index: index + 1, count }));
      assert.deepEqual([...shards.flat()].sort(), [...items].sort(), `${count} shards, ${total} seeds`);
      const sizes = shards.map((shard) => shard.length);
      assert.ok(Math.max(...sizes) - Math.min(...sizes) <= 1, `${count} shards, ${total} seeds: ${sizes.join(", ")}`);
      for (const shard of shards) {
        assert.deepEqual(
          shard,
          items.filter((item) => shard.includes(item)),
          "de volgorde binnen een shard is die van de lijst",
        );
      }
    }
  }
  // Een shard zonder seeds kan: dan controleert hij niets en meldt zijn rapport 0 seeds.
  assert.deepEqual(shardOf(["a", "b"], { index: 4, count: 4 }), []);
});

test("ALG: een run controleert elke seed van zijn shard precies één keer, bij elke N: de generator wordt precies zo vaak aangeroepen met precies die seeds, en het rapport telt ze", async () => {
  const everything = await randomSeeds(9, 15);
  for (const shard of [
    { index: 1, count: 1 },
    { index: 2, count: 3 },
    { index: 3, count: 3 },
  ]) {
    for (const size of [4, 5]) {
      const called: string[] = [];
      const candidate: CandidateGenerator = (seed) => {
        called.push(seed);
        return { ok: false, reason: "G-7: geen kandidaat in deze test" };
      };
      const report = await checkProperty({ size, seeds: 15, fastCheckSeed: 9, shard, candidate });
      assert.deepEqual(called, shardOf(everything, shard), `N = ${size}, shard ${shard.index}/${shard.count}`);
      assert.equal(report.seeds, called.length);
      assert.equal(report.candidates, 0);
    }
  }
});

// --- De seeds die falen -------------------------------------------------------------------------

test("ALG: een falende seed staat in de melding als JSON-tekst, ook een lastige seed, en is daaruit terug te halen en te herhalen met dezelfde uitkomst", () => {
  const broken: CandidateGenerator = (_seed, difficulty, params) => {
    const result = generateCandidate("6e:0", difficulty, params);
    assert.ok(result.ok);
    const puzzle = structuredClone(result.puzzle);
    // Elke kandidaat is fout: een verdachte zonder clue (R-CLUE-0). De seed doet er niet toe.
    const suspect = puzzle.persons.find((person) => person.role === "suspect");
    assert.ok(suspect);
    suspect.clues = [];
    return { ...result, puzzle };
  };
  for (const seed of ["", "a", "a\"b\n:1", "é😀", "\uD800", "daily-murdoku:2026-12-17", "x".repeat(10_000)]) {
    let failure: unknown;
    try {
      checkSeeds([seed], 4, { candidate: broken, origin: ", fast-check-seed 1" });
    } catch (error) {
      failure = error;
    }
    assert.ok(failure instanceof PropertyFailure, JSON.stringify(seed.slice(0, 20)));
    assert.equal(failure.seed, seed);
    const quoted = /^ {2}seed (".*") bij N = 4 \(makkelijk\), fast-check-seed 1$/m.exec(failure.message);
    assert.ok(quoted?.[1] !== undefined, failure.message.slice(0, 300));
    const quote: string = quoted[1];
    assert.equal(JSON.parse(quote), seed);
    assert.ok(failure.message.startsWith("R-CLUE-0: "), failure.message.slice(0, 100));

    // Herhalen met alleen de seed uit de melding geeft dezelfde fout.
    assert.throws(
      () => checkSeeds([JSON.parse(quote) as string], 4, { candidate: broken, origin: ", fast-check-seed 1" }),
      (error: unknown) => error instanceof PropertyFailure && error.message === failure.message,
    );
  }
});

test("ALG: de lijst regressieseeds is goed gevormd: elke seed met een rastergrootte en een graad die de generator accepteert, zonder dubbelen en niet uit G-2", () => {
  const keys = REGRESSION_SEEDS.map(({ seed, size, difficulty }) => JSON.stringify([seed, size, difficulty]));
  assert.equal(new Set(keys).size, keys.length);
  for (const { seed, size, difficulty } of REGRESSION_SEEDS) {
    assert.equal(typeof seed, "string");
    assert.ok(Number.isInteger(size) && size >= MIN_SIZE && size <= MAX_SIZE, `${JSON.stringify(seed)}: N = ${size}`);
    assert.ok(PROPERTY_DIFFICULTIES.includes(difficulty), `${JSON.stringify(seed)}: ${difficulty}`);
    assert.ok(!seed.startsWith(TESTSEED_PREFIX), JSON.stringify(seed));
  }
});

// --- De opbrengst en de dekking over alle shards samen -----------------------------------------------

function report(size: number, fields: Partial<PropertyReport> = {}): PropertyReport {
  return {
    difficulty: "makkelijk",
    size,
    seeds: 250,
    candidates: 250,
    clueTypes: Object.fromEntries(CANDIDATE_CLUE_TYPES.map((type) => [type, 5])),
    clues: 2000,
    rowColClues: 250,
    typeCounts: { "6": 250 },
    removedClues: 100,
    flippedClues: 100,
    verifyMs: [1],
    generateMs: [],
    attempts: {},
    ...fields,
  };
}

function shards(parts: Array<(size: number) => PropertyReport>): ShardReport[] {
  return parts.map((part, index) => ({
    difficulty: "makkelijk",
    seeds: 1000,
    fastCheckSeed: 7,
    shard: { index: index + 1, count: parts.length },
    sizes: [part(4), part(5), part(6)],
  }));
}

test("ALG: yieldProblem telt exact, voor elk aantal seeds: minstens 80% (makkelijk) of 70% (gemiddeld) slaagt, één minder niet, ook waar 0,8 × seeds geen geheel getal is", () => {
  for (let seeds = 1; seeds <= 2000; seeds++) {
    const needed = Math.floor((4 * seeds + 4) / 5);
    assert.equal(yieldProblem(report(6, { seeds, candidates: needed })), undefined, `${needed} van ${seeds}`);
    if (needed > 0) {
      assert.match(yieldProblem(report(6, { seeds, candidates: needed - 1 })) ?? "", /^ALG: bij N = 6 \(makkelijk\) geven /, `${needed - 1} van ${seeds}`);
    }
    // Bij gemiddeld ligt de grens op 70%.
    const neededMedium = Math.floor((7 * seeds + 9) / 10);
    assert.equal(yieldProblem(report(4, { difficulty: "gemiddeld", seeds, candidates: neededMedium })), undefined, `${neededMedium} van ${seeds}`);
    assert.match(
      yieldProblem(report(4, { difficulty: "gemiddeld", seeds, candidates: neededMedium - 1 })) ?? "",
      /^ALG: bij N = 4 \(gemiddeld\) geven .* minder dan 70%$/,
      `${neededMedium - 1} van ${seeds}`,
    );
  }
});

test("ALG: een generator die nooit een kandidaat geeft, laat geen eigenschap falen maar wel de opbrengst, bij elke N (mutant: altijd ok false)", () => {
  const never: CandidateGenerator = () => ({ ok: false, reason: "G-7: geen kandidaat in deze test" });
  for (const size of [4, 5]) {
    const result = checkSeeds(["a", "b", "c", "d", "e"], size, { candidate: never });
    assert.equal(result.seeds, 5);
    assert.equal(result.candidates, 0);
    assert.deepEqual(result.verifyMs, []);
    assert.equal(yieldProblem(result), `ALG: bij N = ${size} (makkelijk) geven 0 van de 5 seeds bij de eerste poging een kandidaat; dat is minder dan 80%`);
  }
});

test("ALG: de opbrengst telt over alle shards samen, per N: één zwakke shard geeft geen fout zolang het totaal van die N minstens 80% is, en een totaal onder 80% geeft er wel een", () => {
  const set = (parts: Array<(size: number) => PropertyReport>) => mergeShardReports(shards(parts));
  // Eén shard van 70%, de rest compleet: 925 van 1000.
  assert.deepEqual(
    setProblems(set([(size) => report(size, { candidates: 175 }), (size) => report(size), (size) => report(size), (size) => report(size)])),
    [],
  );
  // Overal 199 van 250: 796 van 1000.
  assert.deepEqual(setProblems(set([1, 2, 3, 4].map(() => (size: number) => report(size, { candidates: 199 })))), [
    "ALG: bij N = 4 (makkelijk) geven 796 van de 1000 seeds bij de eerste poging een kandidaat; dat is minder dan 80%",
    "ALG: bij N = 5 (makkelijk) geven 796 van de 1000 seeds bij de eerste poging een kandidaat; dat is minder dan 80%",
    "ALG: bij N = 6 (makkelijk) geven 796 van de 1000 seeds bij de eerste poging een kandidaat; dat is minder dan 80%",
  ]);
  // De eis geldt per N: alleen N = 5 zakt.
  const onlyFive = set(
    [1, 2, 3, 4].map(() => (size: number) => report(size, size === 5 ? { candidates: 100 } : {})),
  );
  assert.deepEqual(setProblems(onlyFive), [
    "ALG: bij N = 5 (makkelijk) geven 400 van de 1000 seeds bij de eerste poging een kandidaat; dat is minder dan 80%",
  ]);
});

test("D-3: de dekking van de clue-typen telt over alle shards samen: een type dat in één shard voorkomt is genoeg, een type dat in geen shard voorkomt valt op", () => {
  const without = (type: string, size: number, fields: Partial<PropertyReport> = {}): PropertyReport => {
    const clueTypes = Object.fromEntries(CANDIDATE_CLUE_TYPES.map((other) => [other, other === type ? 0 : 5]));
    return report(size, { clueTypes, ...fields });
  };
  // G-NO-EMPTY alleen in shard 3.
  const sparse = shards([
    (size) => without("G-NO-EMPTY", size),
    (size) => without("G-NO-EMPTY", size),
    (size) => report(size),
    (size) => without("G-NO-EMPTY", size),
  ]);
  assert.deepEqual(setProblems(mergeShardReports(sparse)), []);
  // In geen enkele shard.
  const none = shards([1, 2, 3, 4].map(() => (size: number) => without("C-ALONE-WITH", size)));
  assert.deepEqual(setProblems(mergeShardReports(none)), [
    "D-3: in de 1000 kandidaten van N = 6 (makkelijk) komt niet elk clue-type uit §4.2 voor; er ontbreekt: C-ALONE-WITH",
  ]);
});
