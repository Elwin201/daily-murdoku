import { after, test } from "node:test";
import assert from "node:assert/strict";
import { writeFileSync } from "node:fs";
import { MAX_SIZE, MIN_SIZE } from "../generator/params.js";
import {
  PROPERTY_DIFFICULTIES,
  PUBLISHED_SIZE,
  checkProperty,
  checkSeeds,
  formatReport,
  propertyConfig,
  runYieldProblems,
  type PropertyReport,
  type ShardReport,
} from "./property.js";
import { REGRESSION_SEEDS } from "./regression-seeds.js";

/*
 * De property-test van de generator (spec §7: Property-based, Kruiscontrole en Mutatie; story
 * 6e): voor willekeurige seeds, bij elke gepubliceerde graad (D-1) en elke rastergrootte die de
 * generator accepteert (R-GRID-2), haalt elke kandidaat alle eisen. Wat hij per kandidaat controleert, staat bij
 * `checkCandidate` in property.ts.
 *
 * `npm test` draait de kleine set (`DEFAULT_SEEDS`). `npm run test:property` draait de volle set:
 * 1000 seeds per N bij `makkelijk` en 200 bij `gemiddeld`. In de pipeline is dat de job `property`,
 * verdeeld over shards; in de geplande run en bij een handmatige start met ook bij `gemiddeld`
 * 1000 seeds per N (besluit V86). `npm run test:property:local` draait vier shards tegelijk op de
 * eigen machine, met het rapport erna (local.ts). De omgevingsvariabelen staan bij
 * `propertyConfig`:
 * - `PROPERTY_SEEDS=50 PROPERTY_SEEDS_GEMIDDELD=10 npm run test:property`: een kleinere set;
 * - `PROPERTY_SHARD=2/4 npm run test:property`: alleen de tweede van vier shards;
 * - `FAST_CHECK_SEED=random npm run test:property`: andere seeds dan de vaste set van CI.
 *
 * Wat alleen over de hele set te zeggen is (elk clue-type komt voor, de opbrengst van een run
 * in shards, en de tijden over alle seeds), doet `npm run property:report` met de rapporten
 * van alle shards (report.ts).
 */

const CONFIG = propertyConfig(process.env);
const SIZES = Array.from({ length: MAX_SIZE - MIN_SIZE + 1 }, (_, index) => MIN_SIZE + index);
const REPORTS: PropertyReport[] = [];

console.log(
  `Property-test: ${PROPERTY_DIFFICULTIES.map((difficulty) => `${CONFIG.seeds[difficulty]} seeds per N (${difficulty})`).join(" en ")}, shard ${CONFIG.shard.index}/${CONFIG.shard.count}, fast-check-seed ${CONFIG.fastCheckSeed}`,
);

for (const [difficulty, size] of PROPERTY_DIFFICULTIES.flatMap((level) => SIZES.map((n) => [level, n] as const))) {
  const seeds = CONFIG.seeds[difficulty];
  const publication = size === PUBLISHED_SIZE ? ", en geeft generate voor elke seed een puzzel binnen maxAttempts" : "";
  test(`G-3: bij ${difficulty} en N = ${size} haalt elke kandidaat uit de willekeurige seeds alle twaalf eisen van §5, zijn de solver en de verifier het eens (S-3, S-4, L-6) met de k van de graad (D-3, D-6), is geen clue overbodig (V-MINIMAL, G-7), verwerpt een omgedraaide clue de oplossing (R-CLUE-4), komt G-COUNT-ROOM met k = 0 niet voor (G-6) en heeft hij hoogstens 2 clues van het type C-ROW of C-COL en minstens N − 1 clue-typen (G-9)${publication}`, async () => {
    const report = await checkProperty({ ...CONFIG, size, difficulty, seeds });
    REPORTS.push(report);
    console.log(formatReport(report).join("\n"));

    // De run heeft werkelijk iets gecontroleerd: kandidaten, en bij elke kandidaat weggelaten en omgedraaide clues.
    assert.deepEqual([report.difficulty, report.size], [difficulty, size]);
    assert.ok(report.seeds > 0, "geen enkele seed gecontroleerd");
    assert.ok(report.candidates > 0, "geen enkele kandidaat");
    assert.ok(report.removedClues >= report.candidates && report.flippedClues >= report.candidates);
    assert.ok(report.verifyMs.length >= report.candidates);
    assert.equal(report.generateMs.length, size === PUBLISHED_SIZE ? report.seeds : 0);

    // Elke seed van deze shard is gecontroleerd, geen minder en geen meer: het aantal volgt uit het aantal seeds en de plaats van de shard.
    const { index, count } = CONFIG.shard;
    assert.equal(report.seeds, Math.max(0, Math.floor((seeds - index) / count) + 1));
    // `generate` is voor elke seed gedraaid en elke seed heeft een aantal pogingen.
    if (size === PUBLISHED_SIZE) {
      assert.equal(
        Object.values(report.attempts).reduce((total, seeds) => total + seeds, 0),
        report.seeds,
      );
    }
  });
}

// De opbrengst geldt over alle shards samen, per N (story 6e). Is deze run de hele set, dan
// controleert hij haar hier; een shard van meer laat dat aan `npm run property:report`
// (`runYieldProblems`), zodat één zwakke shard de run niet rood maakt.
test("ALG: elke graad is bij elke rastergrootte gecontroleerd, en is deze run de hele set (één shard), dan geeft bij elke N minstens 80% (makkelijk) of 70% (gemiddeld) van de seeds bij de eerste poging een kandidaat; een seed zonder kandidaat telt mee (V54)", () => {
  assert.deepEqual(
    REPORTS.map((report) => [report.difficulty, report.size]),
    PROPERTY_DIFFICULTIES.flatMap((difficulty) => SIZES.map((size) => [difficulty, size])),
    "niet elke graad en rastergrootte is gecontroleerd",
  );
  assert.deepEqual(runYieldProblems(CONFIG.shard, REPORTS), []);
});

test("G-3: elke regressieseed, een seed waarbij de property-test ooit faalde, haalt alle eisen (§7)", () => {
  for (const { seed, size, difficulty } of REGRESSION_SEEDS) {
    checkSeeds([seed], size, { difficulty, origin: ", een regressieseed" });
  }
});

// De rapporten van deze shard, één per graad, voor `npm run property:report`. Alleen als alles is gecontroleerd.
after(() => {
  if (CONFIG.reportFile !== undefined && REPORTS.length === PROPERTY_DIFFICULTIES.length * SIZES.length) {
    const reports = PROPERTY_DIFFICULTIES.map(
      (difficulty): ShardReport => ({
        difficulty,
        seeds: CONFIG.seeds[difficulty],
        fastCheckSeed: CONFIG.fastCheckSeed,
        shard: CONFIG.shard,
        sizes: REPORTS.filter((report) => report.difficulty === difficulty),
      }),
    );
    // Tijden op een tiende milliseconde: genoeg voor p50, p99 en max, en het rapport blijft klein.
    const rounded = (_key: string, value: unknown): unknown => (typeof value === "number" ? Math.round(value * 10) / 10 : value);
    writeFileSync(CONFIG.reportFile, `${JSON.stringify(reports, rounded)}\n`);
  }
});
