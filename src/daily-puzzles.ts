import { DAILY_GATE_DAYS } from "./daily-gate.js";
import { dailyDates, seedOfDate, type DailyDifficulty } from "./daily-seed.js";
import type { Generation, GenerationJob, Generations } from "./generations.js";
import type { Puzzle } from "./model/puzzle.js";
import { PublicationError, type RejectedAttempt } from "./publish/generate.js";
import { ClueSentenceError } from "./ui/clue-sentence.js";
import { renderDossier } from "./ui/dossier.js";

/*
 * De puzzels van de dag van een build (spec UI-DAILY, besluit V76): elke build, productie en
 * preview, maakt de puzzels van een venster van 30 datums, de Amsterdamse datum van het
 * buildmoment en de 29 dagen erna (G-2, §7 Pipeline-poort), in beide graden (besluit V86), met
 * `generate(seedOfDate(datum, graad), graad)` (G-3). site-builder.ts zet ze zonder oplossing op
 * de pagina van hun graad: makkelijk op de startpagina, gemiddeld op gemiddeld/ (G-4).
 *
 * Heeft een datum geen goedgekeurde puzzel, of is voor een clue van zo'n puzzel geen zin te
 * maken (UI-CLUE-ERROR), dan faalt de build: er komt geen site zonder de puzzel van een dag.
 */

/** Eén puzzel van de dag. De oplossing zit er niet in: die komt nooit op een site (G-4). */
export interface DailyPuzzle {
  /** De datum als YYYY-MM-DD. */
  date: string;
  /** De goedgekeurde puzzel uit `generate(seedOfDate(date, difficulty), difficulty)`. */
  puzzle: Puzzle;
}

/** Wat de build over één puzzel van de dag meldt, voor de buildlog. */
export interface DailyPuzzleReport {
  /** De datum als YYYY-MM-DD. */
  date: string;
  /** De seed van die datum en graad (G-2). */
  seed: string;
  /** De poging die is goedgekeurd, vanaf 1 (G-3). */
  attempt: number;
  /** Het aantal afgekeurde pogingen vóór de goedgekeurde. */
  rejected: number;
  /** Hoe lang `generate` over deze puzzel deed, in hele milliseconden. */
  ms: number;
}

/**
 * Een puzzel van de dag die niet op de site kan: `generate` heeft er geen goedgekeurde puzzel
 * voor (G-3), of er is voor een clue geen zin van te maken (UI-CLUE-ERROR). De melding noemt de
 * datum, de seed en de regel-ID's.
 */
export class DailyPuzzleError extends Error {
  override readonly name = "DailyPuzzleError";
  /** De datum als YYYY-MM-DD. */
  readonly date: string;
  /** De seed van die datum en graad (G-2). */
  readonly seed: string;
  /** Het regel-ID van de fout: `G-3` als er geen goedgekeurde puzzel is, anders dat van de clue-zin (T-4, T-8). */
  readonly rules: readonly string[];

  constructor(date: string, seed: string, rules: readonly string[], detail: string, options?: ErrorOptions) {
    super(`puzzel van de dag ${date} (seed ${JSON.stringify(seed)}): ${detail}`, options);
    this.date = date;
    this.seed = seed;
    this.rules = rules;
  }
}

/** Per afgekeurde poging haar seed en de regel-ID's van de afkeuring, elk één keer. */
function attemptsText(rejected: readonly RejectedAttempt[]): string {
  return rejected.map(({ seed, reasons }) => `${JSON.stringify(seed)}: ${[...new Set(reasons.map(({ rule }) => rule))].join(", ")}`).join("; ");
}

/**
 * De puzzel van de dag van `date` (YYYY-MM-DD) in de graad `difficulty`, uit de uitkomst van
 * `generate`; controleert dat elke clue een zin heeft. Gooit een `DailyPuzzleError` als dat niet lukt, en bij een andere fout uit `generate`
 * (een bug, geen afkeuring) een fout die de seed noemt, met de oorspronkelijke fout als `cause`.
 */
function dailyPuzzleOf(date: string, difficulty: DailyDifficulty, generation: Generation): { puzzle: Puzzle; report: DailyPuzzleReport } {
  const seed = seedOfDate(date, difficulty);
  if ("thrown" in generation) {
    const cause = generation.thrown;
    if (cause instanceof PublicationError) {
      const count = `${cause.rejected.length} ${cause.rejected.length === 1 ? "poging" : "pogingen"}`;
      throw new DailyPuzzleError(date, seed, ["G-3"], `G-3: geen goedgekeurde puzzel na ${count}: ${attemptsText(cause.rejected)}`, { cause });
    }
    const detail = cause instanceof Error ? `${cause.name}: ${cause.message}` : String(cause);
    throw new Error(`puzzel van de dag ${JSON.stringify(seed)}: de generator gaf een onverwachte fout: ${detail}`, { cause });
  }
  const { published, ms } = generation;
  try {
    // UI-CLUE-ERROR: de browser maakt straks het dossier; de build maakt het nu al, zodat een
    // clue zonder zin de build laat falen in plaats van de pagina.
    renderDossier(published.puzzle);
  } catch (cause) {
    const rules = cause instanceof ClueSentenceError ? [cause.ruleId] : [];
    const detail = cause instanceof Error ? cause.message : String(cause);
    throw new DailyPuzzleError(date, seed, rules, `er is geen dossier van te maken: ${detail} (UI-CLUE-ERROR)`, { cause });
  }
  return { puzzle: published.puzzle, report: { date, seed, attempt: published.attempt, rejected: published.rejected.length, ms } };
}

/** De aanroepen van `generate` voor de puzzels van het venster `dates` in de graad `difficulty` (G-2, G-3). */
export function dailyJobs(dates: readonly string[], difficulty: DailyDifficulty): GenerationJob[] {
  return dates.map((date) => ({ seed: seedOfDate(date, difficulty), difficulty }));
}

/** UI-DAILY: het venster van `now`: de Amsterdamse datum van `now` en de 29 dagen erna (`DAILY_GATE_DAYS`). */
export function dailyWindow(now: Date): string[] {
  return dailyDates(now, DAILY_GATE_DAYS);
}

/**
 * UI-DAILY: de puzzels van de dag in de graad `difficulty` voor het venster `dates`, in volgorde,
 * met per datum wat de buildlog meldt. Neemt de uitkomsten van `dailyJobs` van `generations` af.
 * Stopt bij de eerste datum die niet lukt (zie `dailyPuzzleOf`).
 */
export async function takeDailyPuzzles(
  dates: readonly string[],
  difficulty: DailyDifficulty,
  generations: Generations,
): Promise<{ puzzles: DailyPuzzle[]; reports: DailyPuzzleReport[] }> {
  const puzzles: DailyPuzzle[] = [];
  const reports: DailyPuzzleReport[] = [];
  for (const date of dates) {
    const { puzzle, report } = dailyPuzzleOf(date, difficulty, await generations.next());
    puzzles.push({ date, puzzle });
    reports.push(report);
  }
  return { puzzles, reports };
}

/** De regel van één puzzel van de dag in de buildlog: de datum, de seed, de poging en de tijd in milliseconden. */
export function dailyPuzzleLogLine({ date, seed, attempt, ms }: DailyPuzzleReport): string {
  return `Puzzel van de dag ${date} ${JSON.stringify(seed)}: poging ${attempt}, ${ms} ms`;
}
