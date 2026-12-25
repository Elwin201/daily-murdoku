import { isDeepStrictEqual } from "node:util";
import { sample, string, uniqueArray } from "fast-check";
import { failingClues, type ClueRef } from "../clues/failing-clues.js";
import { CANDIDATE_CLUE_TYPES } from "../generator/candidate-clues.js";
import { generateCandidate, type CandidateResult } from "../generator/generate-candidate.js";
import { DEFAULT_PARAMS } from "../generator/params.js";
import type { GlobalClue, SuspectClue } from "../model/clue.js";
import type { Difficulty, Puzzle } from "../model/puzzle.js";
import type { Solution } from "../model/solution.js";
import { generate } from "../publish/generate.js";
import { solve, type SolveResult } from "../solver/solve.js";
import { deduce, type DeduceResult } from "../verifier/deduce.js";
import { verifyPuzzle } from "../verifier/verify.js";

/*
 * De property-test van de generator (spec §7: Property-based, Kruiscontrole en Mutatie).
 *
 * Voor een reeks willekeurige seeds controleert hij de kandidaat van de generator zonder de
 * publicatielus van G-3: die lus zou een afgekeurde kandidaat verbergen door een volgende seed
 * te proberen. Hier is elke afkeuring een fout in de generator, de solver of de verifier.
 *
 * Dit is, naast de publicatie (src/publish/), de enige plek waar de generator, de
 * deductie-solver en de verifier samenkomen (S-2). Het is testcode: niets buiten deze map
 * gebruikt haar, en alleen hier wordt fast-check gebruikt. fast-check maakt uit één getal (de
 * fast-check-seed) de willekeurige seeds van een run, zodat een run te herhalen is.
 *
 * De seeds zijn te verdelen over shards: elke shard controleert een eigen deel van dezelfde
 * reeks, en `mergeShardReports` voegt de rapporten weer samen.
 */

/** D-3: `makkelijk` is volledig op te lossen met denkstappen van hoogstens twee clues (`k = 2`). */
const EASY_MAX_CLUES = 2;

/** De rastergrootte die `generate` publiceert (G-3, R-GRID-2): alleen daar is `generate` te testen. */
export const PUBLISHED_SIZE = DEFAULT_PARAMS.size;

/** Het aantal seeds per `N` als `PROPERTY_SEEDS` ontbreekt: de kleine set van `npm test`. */
export const DEFAULT_SEEDS = 10;

/** De vaste fast-check-seed als `FAST_CHECK_SEED` ontbreekt, zodat een run in CI elke keer dezelfde seeds controleert. */
export const DEFAULT_FAST_CHECK_SEED = 20261215;

/** Het deel van de seeds dat bij de eerste poging een kandidaat moet geven (story 6e, besluit 8). */
export const MIN_YIELD = 0.8;

/** G-9 (a): met de standaardknoppen hoogstens 2 clues van het type C-ROW of C-COL samen. */
const MAX_ROW_COL_CLUES = 2;

/** Een deel van de seeds: shard `index` van `count`, geteld vanaf 1. */
export interface Shard {
  index: number;
  count: number;
}

/** De instellingen van een run, uit de omgevingsvariabelen (`propertyConfig`). */
export interface PropertyConfig {
  /** Het aantal seeds per `N` in de hele set, over alle shards samen. */
  seeds: number;
  shard: Shard;
  fastCheckSeed: number;
  /** Het bestand waarin de run zijn rapport schrijft, als dat gevraagd is. */
  reportFile?: string;
}

/** De kandidaatgenerator die de property-test controleert: `generateCandidate`, of in een test een kapotte variant. */
export type CandidateGenerator = (seed: string, difficulty: Difficulty, params: { size: number }) => CandidateResult;

/** Wat een run over de seeds van één rastergrootte heeft gemeten. */
export interface PropertyReport {
  /** De rastergrootte `N`. */
  size: number;
  /** Het aantal gecontroleerde seeds. */
  seeds: number;
  /** Het aantal seeds dat bij de eerste poging, met de seed zelf, een kandidaat gaf. */
  candidates: number;
  /** Per clue-type het aantal kandidaten van een eerste poging waarin het voorkomt. */
  clueTypes: Record<string, number>;
  /** G-9: het aantal clues in de kandidaten van een eerste poging, zonder de moordregel. */
  clues: number;
  /** G-9 (a): hoeveel van die clues het type C-ROW of C-COL hebben, positief en ontkend. */
  rowColClues: number;
  /** G-9 (b): per aantal verschillende clue-typen het aantal kandidaten van een eerste poging met zoveel typen. */
  typeCounts: Record<string, number>;
  /** Mutatie: het aantal clues dat is weggelaten, en het aantal dat is omgedraaid. */
  removedClues: number;
  flippedClues: number;
  /** De tijd van `verifyPuzzle` per kandidaat, in milliseconden. */
  verifyMs: number[];
  /** De tijd van `generate` per seed, in milliseconden; alleen bij `PUBLISHED_SIZE`. */
  generateMs: number[];
  /** Per aantal pogingen van `generate` het aantal seeds; alleen bij `PUBLISHED_SIZE`. */
  attempts: Record<string, number>;
}

/** Het rapport van één shard: wat hij controleerde, en per rastergrootte wat hij mat. */
export interface ShardReport {
  seeds: number;
  fastCheckSeed: number;
  shard: Shard;
  sizes: PropertyReport[];
}

/** De samengevoegde rapporten van alle shards van één run. */
export interface SetReport {
  /** Het aantal seeds per `N` in de hele set. */
  seeds: number;
  fastCheckSeed: number;
  sizes: PropertyReport[];
}

/** Wat `checkCandidate` naast de verifier gebruikt; in een test te vervangen door een kapotte variant. */
export interface CheckTools {
  /** De deductie-solver (`solve`). */
  solve: (puzzle: Puzzle, k: number) => Pick<SolveResult, "solved" | "candidates" | "solution">;
  /** De denkstappen van de verifier (`deduce`, S-4): de kruiscontrole vergelijkt ze met de solver (§7). */
  deduce: (puzzle: Puzzle, maxClues: number) => DeduceResult;
  /** De clues die onwaar zijn in een oplossing (`failingClues`). */
  failingClues: (puzzle: Puzzle, solution: Solution) => ClueRef[];
}

/** Wat één kandidaat aan het rapport bijdraagt. */
export interface CandidateStats {
  verifyMs: number;
  removedClues: number;
  flippedClues: number;
}

/**
 * Een seed waarbij de property-test faalt. De melding begint met het regel-ID en noemt alles
 * wat nodig is om de fout te herhalen: de seed en `N`, en de fast-check-seed van de run.
 */
export class PropertyFailure extends Error {
  readonly seed: string;
  readonly size: number;

  constructor(seed: string, size: number, origin: string, cause: unknown) {
    const reason = cause instanceof Error ? cause.message : String(cause);
    super(
      `${reason}\n  seed ${JSON.stringify(seed)} bij N = ${size}${origin}\n` +
        `  Herhalen: zet { seed: ${JSON.stringify(seed)}, size: ${size} } in REGRESSION_SEEDS ` +
        "(src/property/regression-seeds.ts) en draai npm test.",
      { cause },
    );
    this.name = "PropertyFailure";
    this.seed = seed;
    this.size = size;
  }
}

/**
 * Leest de instellingen van een run uit de omgevingsvariabelen:
 * - `PROPERTY_SEEDS`: het aantal seeds per `N`, een geheel getal van 1 of meer. Standaard `DEFAULT_SEEDS`;
 * - `PROPERTY_SHARD`: het deel dat deze run controleert, als "2/4". Standaard "1/1": alles;
 * - `FAST_CHECK_SEED`: een geheel getal, of "random" voor een willekeurige seed. Standaard
 *   `DEFAULT_FAST_CHECK_SEED`;
 * - `PROPERTY_REPORT`: het bestand waarin de run zijn rapport schrijft. Standaard geen.
 *
 * Een waarde die niet klopt geeft een `RangeError`, ook een lege: zo draait een run nooit
 * ongemerkt met minder seeds dan gevraagd.
 */
export function propertyConfig(env: Readonly<Record<string, string | undefined>>): PropertyConfig {
  const whole = (name: string, text: string, kind: string, min: number): number => {
    if (!/^-?\d+$/.test(text) || !Number.isSafeInteger(Number(text)) || Number(text) < min) {
      throw new RangeError(`${name} moet ${kind} zijn, maar is ${JSON.stringify(text)}`);
    }
    return Number(text);
  };

  const seeds =
    env.PROPERTY_SEEDS === undefined
      ? DEFAULT_SEEDS
      : whole("PROPERTY_SEEDS", env.PROPERTY_SEEDS, "een geheel getal van 1 of meer", 1);

  let shard: Shard = { index: 1, count: 1 };
  if (env.PROPERTY_SHARD !== undefined) {
    const match = /^(\d+)\/(\d+)$/.exec(env.PROPERTY_SHARD);
    const index = Number(match?.[1]);
    const count = Number(match?.[2]);
    if (match === null || index < 1 || index > count) {
      throw new RangeError(
        `PROPERTY_SHARD moet de vorm "2/4" hebben, met een shard van 1 tot en met het aantal, maar is ${JSON.stringify(env.PROPERTY_SHARD)}`,
      );
    }
    shard = { index, count };
  }

  let fastCheckSeed = DEFAULT_FAST_CHECK_SEED;
  if (env.FAST_CHECK_SEED === "random") {
    fastCheckSeed = Math.floor(Math.random() * 2 ** 31);
  } else if (env.FAST_CHECK_SEED !== undefined) {
    fastCheckSeed = whole("FAST_CHECK_SEED", env.FAST_CHECK_SEED, 'een geheel getal of "random"', Number.MIN_SAFE_INTEGER);
  }

  if (env.PROPERTY_REPORT === "") {
    throw new RangeError("PROPERTY_REPORT moet een bestandsnaam zijn, maar is leeg");
  }
  return {
    seeds,
    shard,
    fastCheckSeed,
    ...(env.PROPERTY_REPORT === undefined ? {} : { reportFile: env.PROPERTY_REPORT }),
  };
}

/**
 * De willekeurige seeds van een run: `count` verschillende teksten, bepaald door
 * `fastCheckSeed`. Dezelfde fast-check-seed en hetzelfde aantal geven dezelfde seeds in
 * dezelfde volgorde. Er zitten ook lastige teksten tussen, zoals de lege tekst en
 * "__proto__": elke tekst is een seed (G-1).
 */
export async function randomSeeds(fastCheckSeed: number, count: number): Promise<string[]> {
  const [seeds] = await sample(uniqueArray(string(), { minLength: count, maxLength: count }), {
    seed: fastCheckSeed,
    numRuns: 1,
  });
  if (seeds === undefined || seeds.length !== count || new Set(seeds).size !== count) {
    throw new Error(`fast-check gaf geen ${count} verschillende seeds voor fast-check-seed ${fastCheckSeed}`);
  }
  return seeds;
}

/** Het deel van `items` voor deze shard: elk `count`-de element. Alle shards samen geven elk element precies één keer. */
export function shardOf<T>(items: readonly T[], shard: Shard): T[] {
  return items.filter((_, index) => index % shard.count === shard.index - 1);
}

/**
 * Controleert de seeds van één rastergrootte voor deze shard van de run, en geeft terug wat
 * hij mat. Bij de eerste seed die faalt gooit hij een `PropertyFailure` met de seed, `N`, de
 * fast-check-seed en de shard.
 */
export async function checkProperty(run: {
  size: number;
  seeds: number;
  fastCheckSeed: number;
  shard?: Shard;
  /** Alleen voor tests: vervangt de kandidaatgenerator (`generateCandidate`). */
  candidate?: CandidateGenerator;
}): Promise<PropertyReport> {
  const shard = run.shard ?? { index: 1, count: 1 };
  const seeds = shardOf(await randomSeeds(run.fastCheckSeed, run.seeds), shard);
  const origin = `, fast-check-seed ${run.fastCheckSeed}, shard ${shard.index}/${shard.count} van ${run.seeds} seeds`;
  return checkSeeds(seeds, run.size, { origin, candidate: run.candidate });
}

/**
 * Controleert elke seed in `seeds` bij rastergrootte `size` (zie `checkCandidate`, en G-9 met
 * `clueMixProblem`), en geeft terug wat hij mat. Een seed zonder kandidaat is geen fout
 * (besluit V54): hij telt mee in `seeds` en niet in `candidates`. Bij `PUBLISHED_SIZE` moet
 * `generate` voor elke seed binnen zijn maximum aantal pogingen een puzzel geven, zonder één
 * afgekeurde kandidaat (G-3).
 *
 * Bij de eerste seed die faalt gooit hij een `PropertyFailure`; `origin` komt achter de seed
 * in de melding.
 */
export function checkSeeds(
  seeds: readonly string[],
  size: number,
  options: { origin?: string; candidate?: CandidateGenerator | undefined } = {},
): PropertyReport {
  const report = emptyReport(size);
  for (const seed of seeds) {
    try {
      checkSeed(seed, report, options.candidate);
    } catch (error) {
      throw new PropertyFailure(seed, size, options.origin ?? "", error);
    }
  }
  return report;
}

function emptyReport(size: number): PropertyReport {
  return {
    size,
    seeds: 0,
    candidates: 0,
    clueTypes: {},
    clues: 0,
    rowColClues: 0,
    typeCounts: {},
    removedClues: 0,
    flippedClues: 0,
    verifyMs: [],
    generateMs: [],
    attempts: {},
  };
}

function checkSeed(seed: string, report: PropertyReport, candidate: CandidateGenerator | undefined): void {
  const { size } = report;
  report.seeds += 1;

  const first = (candidate ?? generateCandidate)(seed, "makkelijk", { size });
  if (first.ok) {
    addCandidate(report, checkCandidate(first.puzzle, first.solution));
    throwOnClueMixProblem(first.puzzle);
    report.candidates += 1;
    for (const type of new Set(cluesOf(first.puzzle).map(({ clue }) => clue.type))) {
      report.clueTypes[type] = (report.clueTypes[type] ?? 0) + 1;
    }
    const mix = clueMix(first.puzzle);
    report.clues += mix.clues;
    report.rowColClues += mix.rowColClues;
    report.typeCounts[mix.types] = (report.typeCounts[mix.types] ?? 0) + 1;
  }

  // `generate` publiceert alleen deze rastergrootte (G-3, R-GRID-2).
  if (size !== PUBLISHED_SIZE) {
    return;
  }
  const start = performance.now();
  const published = generate(
    seed,
    "makkelijk",
    candidate === undefined ? {} : { candidate: (attemptSeed, difficulty) => candidate(attemptSeed, difficulty, { size }) },
  );
  report.generateMs.push(performance.now() - start);
  report.attempts[published.attempt] = (report.attempts[published.attempt] ?? 0) + 1;

  // Een poging zonder kandidaat mag (V54). Een afgekeurde kandidaat is een fout, ook als een latere poging slaagt.
  const rejected = published.rejected.find((attempt) => attempt.candidate);
  if (rejected !== undefined) {
    throw new Error(
      `G-3: de kandidaat van poging ${JSON.stringify(rejected.seed)} is afgekeurd: ` +
        rejected.reasons.map(({ rule, message }) => `${rule}: ${message}`).join("; "),
    );
  }
  // De puzzel van een latere poging komt uit een afgeleide seed, en is hierboven nog niet gecontroleerd.
  if (published.attempt > 1) {
    addCandidate(report, checkCandidate(published.puzzle, published.solution));
    throwOnClueMixProblem(published.puzzle);
  }
}

function throwOnClueMixProblem(puzzle: Puzzle): void {
  const problem = clueMixProblem(puzzle);
  if (problem !== undefined) {
    throw new Error(problem);
  }
}

/** Wat G-9 telt in een puzzel (besluit V85). */
export interface ClueMix {
  /** Het aantal clues van verdachten en globale clues; de moordregel R-KILL-1 telt niet mee. */
  clues: number;
  /** Hoeveel daarvan het type C-ROW of C-COL hebben, positief en ontkend. */
  rowColClues: number;
  /** Het aantal verschillende clue-typen: een ID uit §4.2, de ontkende vorm is hetzelfde type. */
  types: number;
}

/** Telt de clues van `puzzle` zoals G-9 ze telt (`ClueMix`). */
export function clueMix(puzzle: Puzzle): ClueMix {
  const clues = cluesOf(puzzle).map(({ clue }) => clue);
  return {
    clues: clues.length,
    rowColClues: clues.filter((clue) => clue.type === "C-ROW" || clue.type === "C-COL").length,
    types: new Set(clues.map((clue) => clue.type)).size,
  };
}

/**
 * G-9 met de standaardknoppen: een melding die met `G-9` begint als de puzzel meer dan 2
 * clues van het type C-ROW of C-COL heeft, of minder dan `N − 1` verschillende clue-typen;
 * anders `undefined`. G-9 is een regel voor de generator, geen eis van de verifier: alleen de
 * property-test past hem toe, op wat de generator maakt.
 */
export function clueMixProblem(puzzle: Puzzle): string | undefined {
  const { rowColClues, types } = clueMix(puzzle);
  const problems = [
    ...(rowColClues > MAX_ROW_COL_CLUES
      ? [`${rowColClues} clues van het type C-ROW of C-COL, en G-9 staat er hoogstens ${MAX_ROW_COL_CLUES} toe`]
      : []),
    ...(types < puzzle.size - 1 ? [`${types} verschillende clue-typen, en G-9 vraagt er bij N = ${puzzle.size} minstens ${puzzle.size - 1}`] : []),
  ];
  return problems.length === 0 ? undefined : `G-9: de kandidaat heeft ${problems.join("; en ")}`;
}

function addCandidate(report: PropertyReport, stats: CandidateStats): void {
  report.verifyMs.push(stats.verifyMs);
  report.removedClues += stats.removedClues;
  report.flippedClues += stats.flippedClues;
}

/** Elke clue van een verdachte en elke globale clue van de puzzel, met zijn plek; de moordregel hoort er niet bij. */
function cluesOf(puzzle: Puzzle): Array<{ ref: ClueRef; clue: SuspectClue | GlobalClue }> {
  return [
    ...puzzle.persons.flatMap((person) =>
      person.clues.flatMap((clue, index) =>
        clue.type === "R-KILL-1" ? [] : [{ ref: { scope: "person", person: person.name, index } as const, clue }],
      ),
    ),
    ...puzzle.globalClues.map((clue, index) => ({ ref: { scope: "global", index } as const, clue })),
  ];
}

/** De lijst met clues van `puzzle` waar `ref` in wijst. */
function cluesAt(puzzle: Puzzle, ref: ClueRef): Array<SuspectClue | GlobalClue | { type: "R-KILL-1" }> {
  if (ref.scope === "global") {
    return puzzle.globalClues;
  }
  const person = puzzle.persons.find((candidate) => candidate.name === ref.person);
  if (person === undefined) {
    throw new Error(`de puzzel heeft geen persoon ${JSON.stringify(ref.person)}`);
  }
  return person.clues;
}

function describe(ref: ClueRef): string {
  return ref.scope === "global" ? `globale clue ${ref.index}` : `clue ${ref.index} van ${ref.person}`;
}

/**
 * Controleert één kandidaat van de generator met de oplossing die de generator erbij geeft.
 * Gooit een fout die begint met het regel-ID, bij de eerste eis die de kandidaat niet haalt:
 * - `G-6`: geen clue is G-COUNT-ROOM met `k = 0`;
 * - §5: de verifier haalt alle twaalf eisen, zonder één afkeuring of niet-beoordeelde eis;
 * - `G-3`: de oplossing van de generator is de oplossing die de verifier vindt;
 * - `S-3`: `solve(puzzle, 2)` lost de puzzel op met de oplossing van de verifier;
 * - `L-6` (S-4): de denkstappen van de verifier, `deduce(puzzle, 2)`, houden dezelfde
 *   mogelijke cellen over als `solve(puzzle, 2)`;
 * - Mutatie, `V-MINIMAL` en `G-7`: zonder een clue van een verdachte of een globale clue lost
 *   `solve` met `k = 2` de puzzel niet meer op. Dat geldt ook voor de enige clue van een
 *   verdachte (G-7);
 * - Mutatie, `R-CLUE-4`: met één clue omgedraaid noemt `failingClues` precies die clue, voor
 *   elke clue met een ontkende vorm. In de oplossing is elke clue waar (V-CLUE-TRUE), dus
 *   zijn ontkenning is er onwaar.
 *
 * De puzzel en de oplossing veranderen niet. `tools` is alleen voor tests: het vervangt de
 * deductie-solver (`solve`), de denkstappen van de verifier (`deduce`) of `failingClues`.
 */
export function checkCandidate(puzzle: Puzzle, solution: Solution, tools: Partial<CheckTools> = {}): CandidateStats {
  const solver = tools.solve ?? solve;
  const verifierSteps = tools.deduce ?? deduce;
  const untrueClues = tools.failingClues ?? failingClues;
  const clues = cluesOf(puzzle);
  for (const { ref, clue } of clues) {
    if (clue.type === "G-COUNT-ROOM" && clue.k === 0) {
      throw new Error(`G-6: ${describe(ref)} is G-COUNT-ROOM met k = 0; de generator gebruikt daarvoor G-EMPTY-ROOM`);
    }
  }

  const start = performance.now();
  const verdict = verifyPuzzle(puzzle);
  const verifyMs = performance.now() - start;
  const rejections = [
    ...verdict.errors.map(({ rule, message }) => `${rule}: ${message}`),
    ...verdict.failed.map((requirement) => `${requirement}: de verifier keurt deze eis af`),
    ...verdict.notChecked.map((requirement) => `${requirement}: de verifier heeft deze eis niet beoordeeld`),
  ];
  if (rejections.length > 0) {
    throw new Error(rejections.join("; "));
  }
  if (!isDeepStrictEqual(solution, verdict.solution)) {
    throw new Error("G-3: de oplossing van de generator is niet de oplossing die de verifier vindt");
  }

  const deduction = solver(puzzle, EASY_MAX_CLUES);
  if (!deduction.solved) {
    throw new Error(`S-3: de deductie-solver lost de puzzel niet op met denkstappen van hoogstens ${EASY_MAX_CLUES} clues`);
  }
  if (!isDeepStrictEqual(deduction.solution, verdict.solution)) {
    throw new Error("S-3: de deductie-solver vindt een andere oplossing dan de verifier");
  }
  const steps = verifierSteps(puzzle, EASY_MAX_CLUES);
  if (steps.solved !== deduction.solved || !isDeepStrictEqual(steps.candidates, deduction.candidates)) {
    throw new Error(
      `L-6: de denkstappen van de verifier (S-4) en de deductie-solver houden met k = ${EASY_MAX_CLUES} niet dezelfde mogelijke cellen over`,
    );
  }

  let removedClues = 0;
  let flippedClues = 0;
  for (const { ref, clue } of clues) {
    const without = structuredClone(puzzle);
    cluesAt(without, ref).splice(ref.index, 1);
    if (solver(without, EASY_MAX_CLUES).solved) {
      const only = cluesAt(puzzle, ref).length === 1 && ref.scope === "person";
      throw new Error(
        only
          ? `G-7: ${describe(ref)} is zijn enige clue en is overbodig: zonder lost solve met k = ${EASY_MAX_CLUES} de puzzel nog op`
          : `V-MINIMAL: ${describe(ref)} is overbodig: zonder lost solve met k = ${EASY_MAX_CLUES} de puzzel nog op`,
      );
    }
    removedClues += 1;

    // G-NO-EMPTY heeft geen ontkende vorm (§4.2).
    if (clue.type === "G-NO-EMPTY") {
      continue;
    }
    const flipped = structuredClone(puzzle);
    cluesAt(flipped, ref)[ref.index] = { ...clue, negated: clue.negated !== true };
    const failing = untrueClues(flipped, solution);
    if (!isDeepStrictEqual(failing, [ref])) {
      throw new Error(
        `R-CLUE-4: met ${describe(ref)} omgedraaid noemt failingClues niet precies die clue, maar ${JSON.stringify(failing)}`,
      );
    }
    flippedClues += 1;
  }
  return { verifyMs, removedClues, flippedClues };
}

/**
 * Leest het rapport van één shard uit JSON, zoals een run het in `PROPERTY_REPORT` schrijft.
 * `source` noemt in een foutmelding waar de tekst vandaan komt. Tekst die geen rapport is,
 * ook een lege, geeft een fout: een ontbrekend rapport valt zo nooit stil weg.
 */
export function parseShardReport(source: string, json: string): ShardReport {
  const isCount = (value: unknown): value is number => Number.isInteger(value) && (value as number) >= 0;
  const isCounts = (value: unknown): value is Record<string, number> =>
    typeof value === "object" && value !== null && !Array.isArray(value) && Object.values(value).every(isCount);
  const isTimes = (value: unknown): value is number[] =>
    Array.isArray(value) && value.every((time) => typeof time === "number" && Number.isFinite(time) && time >= 0);
  const isReport = (value: unknown): value is PropertyReport => {
    const report = value as Partial<PropertyReport> | null;
    return (
      typeof report === "object" &&
      report !== null &&
      isCount(report.size) &&
      isCount(report.seeds) &&
      isCount(report.candidates) &&
      isCount(report.clues) &&
      isCount(report.rowColClues) &&
      isCounts(report.typeCounts) &&
      isCount(report.removedClues) &&
      isCount(report.flippedClues) &&
      isCounts(report.clueTypes) &&
      isCounts(report.attempts) &&
      isTimes(report.verifyMs) &&
      isTimes(report.generateMs)
    );
  };

  let value: unknown;
  try {
    value = JSON.parse(json);
  } catch {
    throw new Error(`${source} is geen JSON`);
  }
  const report = value as Partial<ShardReport> | null;
  if (
    typeof report !== "object" ||
    report === null ||
    !isCount(report.seeds) ||
    !Number.isInteger(report.fastCheckSeed) ||
    !isCount(report.shard?.index) ||
    !isCount(report.shard?.count) ||
    !Array.isArray(report.sizes) ||
    !report.sizes.every(isReport)
  ) {
    throw new Error(`${source} is geen rapport van een shard van de property-test`);
  }
  return report as ShardReport;
}

/**
 * Voegt de rapporten van de shards van één run samen tot één rapport per rastergrootte.
 * Gooit een fout als de rapporten niet van dezelfde run zijn (hetzelfde aantal seeds en
 * dezelfde fast-check-seed), als een shard ontbreekt of dubbel is, of als een shard een
 * rastergrootte mist.
 */
export function mergeShardReports(reports: readonly ShardReport[]): SetReport {
  const [first] = reports;
  if (first === undefined) {
    throw new Error("er is geen rapport om samen te voegen");
  }
  const { seeds, fastCheckSeed } = first;
  const { count } = first.shard;
  const sizes = first.sizes.map((report) => report.size);
  for (const report of reports) {
    if (report.seeds !== seeds || report.fastCheckSeed !== fastCheckSeed || report.shard.count !== count) {
      throw new Error("de rapporten zijn niet van dezelfde run: het aantal seeds, de fast-check-seed of het aantal shards verschilt");
    }
    if (!isDeepStrictEqual(report.sizes.map((size) => size.size), sizes)) {
      throw new Error(`shard ${report.shard.index} heeft niet dezelfde rastergroottes als shard ${first.shard.index}`);
    }
  }
  const indexes = reports.map((report) => report.shard.index).sort((a, b) => a - b);
  if (!isDeepStrictEqual(indexes, Array.from({ length: count }, (_, index) => index + 1))) {
    throw new Error(`er zijn rapporten van de shards ${indexes.join(", ")}, maar de run heeft de shards 1 tot en met ${count}`);
  }

  const sum = (a: Record<string, number>, b: Record<string, number>): Record<string, number> => {
    const total = { ...a };
    for (const [key, value] of Object.entries(b)) {
      total[key] = (total[key] ?? 0) + value;
    }
    return total;
  };
  return {
    seeds,
    fastCheckSeed,
    sizes: sizes.map((size) =>
      reports
        .flatMap((report) => report.sizes.filter((entry) => entry.size === size))
        .reduce(
          (total, part) => ({
            size,
            seeds: total.seeds + part.seeds,
            candidates: total.candidates + part.candidates,
            clueTypes: sum(total.clueTypes, part.clueTypes),
            clues: total.clues + part.clues,
            rowColClues: total.rowColClues + part.rowColClues,
            typeCounts: sum(total.typeCounts, part.typeCounts),
            removedClues: total.removedClues + part.removedClues,
            flippedClues: total.flippedClues + part.flippedClues,
            verifyMs: [...total.verifyMs, ...part.verifyMs],
            generateMs: [...total.generateMs, ...part.generateMs],
            attempts: sum(total.attempts, part.attempts),
          }),
          emptyReport(size),
        ),
    ),
  };
}

/**
 * Opbrengst (story 6e, besluit 8): geeft minstens `MIN_YIELD` van de seeds bij de eerste
 * poging een kandidaat? Zo niet, dan de melding; anders `undefined`. Een seed zonder kandidaat
 * telt mee als seed (V54).
 */
export function yieldProblem(report: PropertyReport): string | undefined {
  return report.candidates >= MIN_YIELD * report.seeds
    ? undefined
    : `ALG: bij N = ${report.size} geven ${report.candidates} van de ${report.seeds} seeds bij de eerste poging een kandidaat; ` +
        `dat is minder dan ${MIN_YIELD * 100}%`;
}

/**
 * De opbrengst die een run van de property-test zelf controleert: `yieldProblem` per
 * rastergrootte in `reports`, maar alleen als de run de hele set is (één shard, zoals `npm test`
 * en `npm run test:property` zonder `PROPERTY_SHARD`). De opbrengst geldt over alle shards
 * samen, per `N` (story 6e, besluit van de product owner op PR #89): een shard van meer is een
 * deel van de set en meldt hier niets, ook niet als hij zelf onder `MIN_YIELD` blijft. De eis
 * geldt dan onverkort voor de samengevoegde rapporten, in `setProblems` (`npm run property:report`).
 */
export function runYieldProblems(shard: Shard, reports: readonly PropertyReport[]): string[] {
  return shard.count === 1 ? reports.flatMap((report) => yieldProblem(report) ?? []) : [];
}

/** De clue-typen uit §4.2 die in geen enkele kandidaat van het rapport voorkomen, in de volgorde van de spec. */
export function missingClueTypes(report: PropertyReport): string[] {
  return CANDIDATE_CLUE_TYPES.filter((type) => (report.clueTypes[type] ?? 0) === 0);
}

/**
 * Wat er aan de hele set van een run niet klopt; leeg als alles klopt:
 * - elke seed van de set is bij elke rastergrootte gecontroleerd;
 * - de opbrengst bij elke rastergrootte (`yieldProblem`);
 * - elk clue-type uit §4.2 komt minstens één keer voor in de kandidaten van `PUBLISHED_SIZE`
 *   (D-3; story 6e, besluit 7).
 *
 * De clue-variatie van G-9 over de hele set (`formatClueMixTable`) is alleen informatie, geen
 * eis (besluit V85); G-9 zelf geldt per kandidaat en controleert `checkSeeds`.
 */
export function setProblems(set: SetReport): string[] {
  const problems: string[] = [];
  for (const report of set.sizes) {
    if (report.seeds !== set.seeds) {
      problems.push(`ALG: bij N = ${report.size} zijn ${report.seeds} van de ${set.seeds} seeds gecontroleerd`);
    }
    const low = yieldProblem(report);
    if (low !== undefined) {
      problems.push(low);
    }
  }
  const published = set.sizes.find((report) => report.size === PUBLISHED_SIZE);
  if (published === undefined) {
    problems.push(`D-3: er is geen rapport voor N = ${PUBLISHED_SIZE}`);
  } else if (missingClueTypes(published).length > 0) {
    problems.push(
      `D-3: in de ${published.candidates} kandidaten van N = ${PUBLISHED_SIZE} komt niet elk clue-type uit §4.2 voor; ` +
        `er ontbreekt: ${missingClueTypes(published).join(", ")}`,
    );
  }
  return problems;
}

/** Het kleinste getal uit `values` waar minstens het deel `fraction` (0 tot en met 1) niet boven ligt; `NaN` zonder getallen. */
export function percentile(values: readonly number[], fraction: number): number {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.max(0, Math.ceil(fraction * sorted.length) - 1)] ?? Number.NaN;
}

/** Het rapport van één rastergrootte als regels tekst: de opbrengst, de tijden, de pogingen, de clue-typen en de mutaties. */
export function formatReport(report: PropertyReport): string[] {
  const times = (label: string, values: readonly number[]): string =>
    `  ${label}: p50 ${Math.round(percentile(values, 0.5))} ms, p99 ${Math.round(percentile(values, 0.99))} ms, ` +
    `max ${Math.round(percentile(values, 1))} ms (${values.length} metingen)`;
  const counts = (record: Record<string, number>, order: readonly string[]): string =>
    order.map((key) => `${key} ${record[key] ?? 0}`).join(", ");
  const percent = report.seeds === 0 ? 0 : (100 * report.candidates) / report.seeds;
  return [
    `N = ${report.size}: ${report.seeds} seeds, waarvan ${report.candidates} (${percent.toFixed(1)}%) bij de eerste poging een kandidaat geven`,
    ...(report.verifyMs.length > 0 ? [times("verifyPuzzle per kandidaat", report.verifyMs)] : []),
    ...(report.generateMs.length > 0
      ? [
          times("generate per seed", report.generateMs),
          `  aantal pogingen van generate (pogingen: seeds): ${Object.keys(report.attempts)
            .sort((a, b) => Number(a) - Number(b))
            .map((attempt) => `${attempt}: ${report.attempts[attempt]}`)
            .join(", ")}`,
        ]
      : []),
    `  clue-typen (aantal kandidaten): ${counts(report.clueTypes, CANDIDATE_CLUE_TYPES)}`,
    `  mutaties: ${report.removedClues} clues weggelaten, ${report.flippedClues} clues omgedraaid`,
  ];
}

/**
 * G-9 (besluit V85): per rastergrootte, als tabel in Markdown, het aandeel clues van het type
 * C-ROW of C-COL en de verdeling van het aantal verschillende clue-typen per kandidaat, over
 * de kandidaten van een eerste poging. Alleen informatie: `setProblems` keurt een run er niet
 * om af.
 */
export function formatClueMixTable(reports: readonly PropertyReport[]): string[] {
  const share = (report: PropertyReport): string =>
    report.clues === 0 ? "-" : `${((100 * report.rowColClues) / report.clues).toFixed(1)}%`;
  const spread = (report: PropertyReport): string =>
    Object.keys(report.typeCounts)
      .sort((a, b) => Number(a) - Number(b))
      .map((types) => `${types}: ${report.typeCounts[types]}`)
      .join(", ") || "-";
  return [
    "Clue-variatie (G-9), alleen informatie:",
    "",
    "| N | kandidaten | clues | C-ROW + C-COL | aandeel C-ROW + C-COL | verschillende clue-typen per kandidaat (typen: kandidaten) |",
    "|---|---|---|---|---|---|",
    ...reports.map(
      (report) =>
        `| ${report.size} | ${report.candidates} | ${report.clues} | ${report.rowColClues} | ${share(report)} | ${spread(report)} |`,
    ),
  ];
}
