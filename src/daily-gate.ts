import { DAILY_DIFFICULTIES, dailyDates, seedOfDate, type DailyDifficulty } from "./daily-seed.js";
import type { Generate } from "./generated-test-puzzles.js";
import { runGeneration, startGenerations, type Generation } from "./generations.js";
import { PublicationError, type RejectedAttempt } from "./publish/generate.js";

/*
 * De pipeline-poort voor de puzzels van de dag (spec §7, rij "Pipeline-poort"; story 6f): vóór
 * een deploy maakt CI de puzzels van de komende 30 dagen, makkelijk en gemiddeld (besluit V86),
 * met `generate(seed, difficulty)` (G-3), zodat een fout van de generator niet pas op de dag zelf
 * opvalt. `generate` geeft alleen een puzzel terug die de verifier en de publicatiepoort
 * goedkeuren; de poort is rood als er voor een datum in een van beide graden geen is.
 *
 * De poort controleert alleen: hij gooit elke puzzel weg en schrijft geen bestand. De puzzel
 * van de dag publiceren, opslaan of tonen valt buiten deze story. De log is beknopt: per puzzel
 * de datum, de seed, de poging en de duur, en bij een rode de redenen van de afgekeurde pogingen.
 * Dat de log geen puzzel of oplossing toont, is een bouwkeuze en geen eis uit de spec.
 */

/** De komende 30 dagen: de Amsterdamse datum van de run en de 29 dagen erna. */
export const DAILY_GATE_DAYS = 30;

/** Wat de poort over de puzzel van één datum in één graad weet. De puzzel en de oplossing zitten er niet in. */
export interface DailyGateDay {
  /** De datum als YYYY-MM-DD. */
  date: string;
  /** De graad van de puzzel (besluit V86). */
  difficulty: DailyDifficulty;
  /** De seed van die datum en graad (G-2). */
  seed: string;
  /** De poging die is goedgekeurd, vanaf 1 (G-3); `undefined` als er geen goedgekeurde puzzel is. */
  attempt: number | undefined;
  /** De afgekeurde pogingen, in volgorde: zonder puzzel alle pogingen, anders die vóór de goedgekeurde. */
  rejected: RejectedAttempt[];
  /** Hoe lang `generate` over deze puzzel deed (maken en controleren, alle pogingen samen), in hele milliseconden. */
  ms: number;
}

export interface DailyGateResult {
  /** Heeft elke datum in beide graden een goedgekeurde puzzel? */
  ok: boolean;
  /** Per datum, in volgorde, eerst de makkelijke en dan de gemiddelde puzzel (`DAILY_DIFFICULTIES`). */
  days: DailyGateDay[];
}

export interface DailyGateOptions {
  /** Het moment van de run: de poort begint bij de Amsterdamse datum van dit moment (G-2). */
  instant: Date;
  /** Alleen voor tests: vervangt `generate` uit src/publish/generate.ts. */
  generate?: Generate;
  /** Krijgt de regels van de log, één voor één. Zonder `log` meldt de poort niets. */
  log?: (line: string) => void;
}

/**
 * Maakt de puzzel van de dag van `date` (YYYY-MM-DD) met `generate(seed, difficulty)`, in deze
 * thread, en meldt hoe dat ging (`dayOf`).
 */
export function checkDailyPuzzle(date: string, difficulty: DailyDifficulty, generate?: Generate): DailyGateDay {
  return dayOf(date, difficulty, runGeneration({ seed: seedOfDate(date, difficulty), difficulty }, generate));
}

/**
 * Wat de poort meldt over de puzzel van `date`, uit de uitkomst van `generate`. De puzzel zelf
 * gooit de functie weg.
 *
 * - Heeft `generate` na het maximum aantal pogingen geen goedgekeurde puzzel (een
 *   `PublicationError`, G-3), dan is `attempt` `undefined` en noemt `rejected` alle pogingen.
 * - Elke andere fout uit `generate` is een bug en geen afkeuring, net als bij een testseed
 *   (src/generated-test-puzzles.ts): de functie gooit een fout die de seed en de melding
 *   noemt, met de oorspronkelijke fout als `cause`.
 */
function dayOf(date: string, difficulty: DailyDifficulty, generation: Generation): DailyGateDay {
  const seed = seedOfDate(date, difficulty);
  const { ms } = generation;
  if ("published" in generation) {
    const { attempt, rejected } = generation.published;
    return { date, difficulty, seed, attempt, rejected, ms };
  }
  const cause = generation.thrown;
  if (cause instanceof PublicationError) {
    return { date, difficulty, seed, attempt: undefined, rejected: cause.rejected, ms };
  }
  const detail = cause instanceof Error ? `${cause.name}: ${cause.message}` : String(cause);
  throw new Error(`puzzel van de dag ${JSON.stringify(seed)}: de generator gaf een onverwachte fout: ${detail}`, { cause });
}

/**
 * De regels van de log over één puzzel: de datum, de seed, de poging en de duur. Zonder
 * goedgekeurde puzzel volgt per afgekeurde poging een regel met haar seed en de redenen.
 */
function dayLogLines({ date, seed, attempt, rejected, ms }: DailyGateDay): string[] {
  if (attempt !== undefined) return [`${date} ${JSON.stringify(seed)}: poging ${attempt}, ${ms} ms`];
  return [
    `${date} ${JSON.stringify(seed)}: geen puzzel na ${rejected.length} ${rejected.length === 1 ? "poging" : "pogingen"}, ${ms} ms`,
    ...rejected.map(
      (rejection) => `  ${JSON.stringify(rejection.seed)}: ${rejection.reasons.map(({ rule, message }) => `${rule}: ${message}`).join("; ")}`,
    ),
  ];
}

/**
 * De poort: maakt de makkelijke en de gemiddelde puzzel van de dag voor de Amsterdamse datum van
 * `instant` en de 29 dagen erna (`DAILY_GATE_DAYS`), en is groen (`ok`) als alle 60 zijn
 * goedgekeurd (besluit V86).
 *
 * Een ontbrekende puzzel stopt de poort niet: hij controleert ze altijd allemaal en noemt in de
 * laatste regel van de log elke datum en graad zonder puzzel. Een onverwachte fout van de generator
 * stopt hem wel: dat is een bug (zie `dayOf`).
 *
 * De puzzels worden tegelijk gemaakt (`startGenerations`); de log en de uitkomst staan altijd in
 * de volgorde van de datums.
 */
export async function runDailyGate({ instant, generate, log = () => {} }: DailyGateOptions): Promise<DailyGateResult> {
  const days: DailyGateDay[] = [];
  const jobs = dailyDates(instant, DAILY_GATE_DAYS).flatMap((date) =>
    DAILY_DIFFICULTIES.map((difficulty) => ({ date, difficulty, seed: seedOfDate(date, difficulty) })),
  );
  const generations = startGenerations(jobs, generate);
  try {
    for (const { date, difficulty } of jobs) {
      const day = dayOf(date, difficulty, await generations.next());
      days.push(day);
      for (const line of dayLogLines(day)) log(line);
    }
  } finally {
    await generations.close();
  }
  const red = days.filter((day) => day.attempt === undefined).map((day) => `${day.date} (${day.difficulty})`);
  const count = `${days.length - red.length} van ${days.length} puzzels zijn goedgekeurd`;
  log(red.length === 0 ? `Poort groen: ${count} (${DAILY_GATE_DAYS} datums, ${DAILY_DIFFICULTIES.join(" en ")})` : `Poort rood: ${count}; geen puzzel voor ${red.join(", ")}`);
  return { ok: red.length === 0, days };
}
