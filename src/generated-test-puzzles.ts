import type { Difficulty } from "./model/puzzle.js";
import { PublicationError, generate as publish, type Published, type RejectedAttempt } from "./publish/generate.js";
import { SNAPSHOT_SEEDS } from "./publish/snapshot-seeds.js";

/*
 * De gegenereerde testpuzzels van een preview-build (spec UI-PREVIEW, besluit V58): de puzzels
 * die `generate(seed, "makkelijk")` maakt uit de testseeds. Ze zijn dus door de verifier en de
 * publicatiepoort gekomen (G-3). Alleen een preview-build maakt ze (site-builder.ts); een
 * productiebuild roept de generator niet aan (G-4).
 *
 * De golden fixtures, de andere testpuzzels, staan in test-puzzles.ts.
 */

/** UI-PREVIEW: de testseeds naast die van de puzzelsnapshots. */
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

/**
 * UI-PREVIEW: de testseeds, in de volgorde van de lijst op de startpagina (UI-INDEX): eerst de
 * seeds van de puzzelsnapshots, in de volgorde van de generatortests, dan "preview:1" tot en
 * met "preview:10".
 */
export const TEST_SEEDS: readonly string[] = [...SNAPSHOT_SEEDS, ...PREVIEW_SEEDS];

/**
 * G-2: zo begint de seed van een puzzel van de dag. Zo'n seed is nooit een testseed (besluit
 * V65): de oplossing van een echte puzzel van de dag komt nooit op een site (G-4).
 */
export const DAILY_SEED_PREFIX = "daily-murdoku:";

/**
 * De naam van de pagina van een testseed, zonder map en achtervoegsel: de seed met een streepje
 * waar hij een dubbele punt heeft, dus "preview:1" wordt "preview-1". Een dubbele punt kan niet
 * in elke bestandsnaam en betekent iets in een adres. De titel van de puzzel blijft de seed
 * zelf (UI-HEAD).
 */
export function testSeedName(seed: string): string {
  return seed.replaceAll(":", "-");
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

/**
 * UI-PREVIEW: maakt de testpuzzel van `seed` met `generate(seed, "makkelijk")`.
 *
 * - Heeft `generate` na het maximum aantal pogingen geen goedgekeurde puzzel (een
 *   `PublicationError`, G-3), dan is dat geen fout: `published` is `undefined` en `rejected`
 *   noemt de pogingen. De startpagina toont dan "Geen puzzel" (UI-INDEX, besluit V60).
 * - Elke andere fout uit `generate` is een bug en geen afkeuring (besluit van de product
 *   owner, 2026-12-17): de functie gooit een fout die de seed en de melding noemt, met de
 *   oorspronkelijke fout als `cause`. Daarmee faalt de build.
 * - Begint `seed` met "daily-murdoku:", dan gooit de functie een fout zonder `generate` aan te
 *   roepen (besluit V65).
 *
 * `generate` is alleen in tests een andere dan die van src/publish/generate.ts.
 */
export function generateTestPuzzle(seed: string, generate: Generate = publish): GeneratedTestPuzzle {
  if (seed.startsWith(DAILY_SEED_PREFIX)) {
    throw new Error(
      `testseed ${JSON.stringify(seed)}: een seed die begint met ${JSON.stringify(DAILY_SEED_PREFIX)} is nooit een testseed (besluit V65)`,
    );
  }
  const start = performance.now();
  const elapsed = (): number => Math.round(performance.now() - start);
  try {
    const published = generate(seed, "makkelijk");
    return { seed, published, rejected: published.rejected, ms: elapsed() };
  } catch (cause) {
    if (cause instanceof PublicationError) {
      return { seed, published: undefined, rejected: cause.rejected, ms: elapsed() };
    }
    const detail = cause instanceof Error ? `${cause.name}: ${cause.message}` : String(cause);
    throw new Error(`testseed ${JSON.stringify(seed)}: de generator gaf een onverwachte fout: ${detail}`, { cause });
  }
}
