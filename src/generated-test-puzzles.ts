import { DAILY_SEED_PREFIX } from "./daily-seed.js";
import { runGeneration, type Generation, type GenerationJob } from "./generations.js";
import type { Difficulty } from "./model/puzzle.js";
import { PublicationError, type Published, type RejectedAttempt } from "./publish/generate.js";
import { SNAPSHOT_SEEDS } from "./publish/snapshot-seeds.js";

/*
 * De gegenereerde testpuzzels van een preview-build (spec UI-PREVIEW, besluiten V58 en V86): de
 * puzzels die `generate(seed, difficulty)` maakt uit de testseeds, met de graad die bij de seed
 * hoort (`testSeedDifficulty`). Ze zijn dus door de verifier en de publicatiepoort gekomen
 * (G-3). Alleen een preview-build maakt ze (site-builder.ts); een productiebuild roept de
 * generator er niet voor aan (G-4).
 *
 * De golden fixtures, de andere testpuzzels, staan in test-puzzles.ts.
 */

/** UI-PREVIEW: de makkelijke testseeds naast die van de puzzelsnapshots. */
export const PREVIEW_SEEDS: readonly string[] = [
  "preview:1",
  "preview:2",
  "preview:3",
  "preview:4",
  "preview:5",
  "preview:6",
  "preview:7",
  "preview:8",
  "preview:9",
  "preview:10",
];

/** UI-PREVIEW: hiermee begint de seed van een gemiddelde testpuzzel (besluit V86). */
const MEDIUM_SEED_PREFIX = "preview:gemiddeld:";

/** UI-PREVIEW: de gemiddelde testseeds (besluit V86). De seeds van de gemiddelde puzzelsnapshots horen erbij. */
export const MEDIUM_PREVIEW_SEEDS: readonly string[] = [
  "preview:gemiddeld:1",
  "preview:gemiddeld:2",
  "preview:gemiddeld:3",
  "preview:gemiddeld:4",
  "preview:gemiddeld:5",
  "preview:gemiddeld:6",
  "preview:gemiddeld:7",
  "preview:gemiddeld:8",
  "preview:gemiddeld:9",
  "preview:gemiddeld:10",
];

/**
 * UI-PREVIEW: de testseeds, in de volgorde van de lijst op de startpagina (UI-INDEX): eerst de
 * seeds van de makkelijke puzzelsnapshots, in de volgorde van de generatortests, dan "preview:1"
 * tot en met "preview:10" en dan "preview:gemiddeld:1" tot en met "preview:gemiddeld:10" (V86).
 */
export const TEST_SEEDS: readonly string[] = [...SNAPSHOT_SEEDS, ...PREVIEW_SEEDS, ...MEDIUM_PREVIEW_SEEDS];

// G-2: zo begint de seed van een puzzel van de dag. Zo'n seed is nooit een testseed (V65).
export { DAILY_SEED_PREFIX };

/**
 * De naam van de pagina van een testseed, zonder map en achtervoegsel: de seed met een streepje
 * waar hij een dubbele punt heeft, dus "preview:1" wordt "preview-1". Een dubbele punt kan niet
 * in elke bestandsnaam en betekent iets in een adres. De titel van de puzzel blijft de seed
 * zelf (UI-HEAD).
 */
export function testSeedName(seed: string): string {
  return seed.replaceAll(":", "-");
}

/** UI-PREVIEW: de graad van de testpuzzel van `seed`: gemiddeld als de seed begint met "preview:gemiddeld:", anders makkelijk (besluit V86). */
export function testSeedDifficulty(seed: string): Difficulty {
  return seed.startsWith(MEDIUM_SEED_PREFIX) ? "gemiddeld" : "makkelijk";
}

/** De vorm van `generate` uit src/publish/generate.ts, zoals de build hem aanroept. */
export type Generate = (seed: string, difficulty: Difficulty) => Published;

/** Wat `generate` voor één testseed opleverde. */
export interface GeneratedTestPuzzle {
  /** De testseed: de titel van de puzzel (UI-HEAD). */
  seed: string;
  /** De goedgekeurde puzzel met zijn oplossing, of `undefined` als `generate` er na het maximum aantal pogingen geen had (G-3). */
  published: Published | undefined;
  /** De afgekeurde pogingen, in volgorde: zonder puzzel alle pogingen, anders die vóór de goedgekeurde. */
  rejected: RejectedAttempt[];
  /** Hoe lang `generate` over deze seed deed, in hele milliseconden. */
  ms: number;
}

/** Gooit een fout als `seed` begint met "daily-murdoku:": zo'n seed is nooit een testseed (besluit V65). */
export function assertTestSeed(seed: string): void {
  if (seed.startsWith(DAILY_SEED_PREFIX)) {
    throw new Error(
      `testseed ${JSON.stringify(seed)}: een seed die begint met ${JSON.stringify(DAILY_SEED_PREFIX)} is nooit een testseed (besluit V65)`,
    );
  }
}

/** UI-PREVIEW: de aanroep van `generate` voor de testseed `seed`, met de graad van `testSeedDifficulty`. */
export function testSeedJob(seed: string): GenerationJob {
  return { seed, difficulty: testSeedDifficulty(seed) };
}

/**
 * UI-PREVIEW: maakt de testpuzzel van `seed` met `generate`, in deze thread (`testPuzzleOf`).
 * Begint `seed` met "daily-murdoku:", dan gooit de functie een fout zonder `generate` aan te
 * roepen (`assertTestSeed`).
 */
export function generateTestPuzzle(seed: string, generate?: Generate): GeneratedTestPuzzle {
  assertTestSeed(seed);
  return testPuzzleOf(seed, runGeneration(testSeedJob(seed), generate));
}

/**
 * UI-PREVIEW: de testpuzzel van `seed`, uit de uitkomst van `generate`.
 *
 * - Heeft `generate` na het maximum aantal pogingen geen goedgekeurde puzzel (een
 *   `PublicationError`, G-3), dan is dat geen fout: `published` is `undefined` en `rejected`
 *   noemt de pogingen. De startpagina toont dan "Geen puzzel" (UI-INDEX, besluit V60).
 * - Elke andere fout uit `generate` is een bug en geen afkeuring (besluit van de product
 *   owner, 2026-12-17): de functie gooit een fout die de seed en de melding noemt, met de
 *   oorspronkelijke fout als `cause`. Daarmee faalt de build.
 */
export function testPuzzleOf(seed: string, generation: Generation): GeneratedTestPuzzle {
  const { ms } = generation;
  if ("published" in generation) {
    return { seed, published: generation.published, rejected: generation.published.rejected, ms };
  }
  const cause = generation.thrown;
  if (cause instanceof PublicationError) {
    return { seed, published: undefined, rejected: cause.rejected, ms };
  }
  const detail = cause instanceof Error ? `${cause.name}: ${cause.message}` : String(cause);
  throw new Error(`testseed ${JSON.stringify(seed)}: de generator gaf een onverwachte fout: ${detail}`, { cause });
}
