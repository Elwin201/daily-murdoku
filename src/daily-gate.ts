import { dailyDates, seedOfDate } from "./daily-seed.js";
import type { Generate } from "./generated-test-puzzles.js";
import { PublicationError, generate as publish, type RejectedAttempt } from "./publish/generate.js";

/*
 * De pipeline-poort voor de puzzels van de dag (spec §7, rij "Pipeline-poort"; story 6f): vóór
 * een deploy maakt CI de puzzels van de komende 30 dagen met `generate(seed, "makkelijk")`
 * (G-3), zodat een fout van de generator niet pas op de dag zelf opvalt. `generate` geeft
 * alleen een puzzel terug die de verifier en de publicatiepoort goedkeuren; de poort is rood
 * als er voor een datum geen is.
 *
 * De poort controleert alleen: hij gooit elke puzzel weg en schrijft geen bestand. De puzzel
 * van de dag publiceren, opslaan of tonen valt buiten deze story. De log is beknopt: per datum
 * de seed, de poging en de duur, en bij een rode datum de redenen van de afgekeurde pogingen.
 * Dat de log geen puzzel of oplossing toont, is een bouwkeuze en geen eis uit de spec.
 */

/** De komende 30 dagen: de Amsterdamse datum van de run en de 29 dagen erna. */
export const DAILY_GATE_DAYS = 30;

/** Wat de poort over één datum weet. De puzzel en de oplossing zitten er niet in. */
export interface DailyGateDay {
  /** De datum als YYYY-MM-DD. */
  date: string;
  /** De seed van die datum (G-2). */
  seed: string;
  /** De poging die is goedgekeurd, vanaf 1 (G-3); `undefined` als er voor de datum geen goedgekeurde puzzel is. */
  attempt: number | undefined;
  /** De afgekeurde pogingen, in volgorde: zonder puzzel alle pogingen, anders die vóór de goedgekeurde. */
  rejected: RejectedAttempt[];
  /** Hoe lang `generate` over deze datum deed (maken en controleren, alle pogingen samen), in hele milliseconden. */
  ms: number;
}

export interface DailyGateResult {
  /** Heeft elke datum een goedgekeurde puzzel? */
  ok: boolean;
  /** De datums, in volgorde. */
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
 * Maakt de puzzel van de dag van `date` (YYYY-MM-DD) met `generate(seed, "makkelijk")` en
 * meldt hoe dat ging. De puzzel zelf gooit de functie weg.
 *
 * - Heeft `generate` na het maximum aantal pogingen geen goedgekeurde puzzel (een
 *   `PublicationError`, G-3), dan is `attempt` `undefined` en noemt `rejected` alle pogingen.
 * - Elke andere fout uit `generate` is een bug en geen afkeuring, net als bij een testseed
 *   (src/generated-test-puzzles.ts): de functie gooit een fout die de seed en de melding
 *   noemt, met de oorspronkelijke fout als `cause`.
 */
export function checkDailyPuzzle(date: string, generate: Generate = publish): DailyGateDay {
  const seed = seedOfDate(date);
  const start = performance.now();
  const elapsed = (): number => Math.round(performance.now() - start);
  try {
    const { attempt, rejected } = generate(seed, "makkelijk");
    return { date, seed, attempt, rejected, ms: elapsed() };
  } catch (cause) {
    if (cause instanceof PublicationError) {
      return { date, seed, attempt: undefined, rejected: cause.rejected, ms: elapsed() };
    }
    const detail = cause instanceof Error ? `${cause.name}: ${cause.message}` : String(cause);
    throw new Error(`puzzel van de dag ${JSON.stringify(seed)}: de generator gaf een onverwachte fout: ${detail}`, { cause });
  }
}

/**
 * De regels van de log over één datum: de datum, de seed, de poging en de duur. Bij een datum
 * zonder puzzel volgt per afgekeurde poging een regel met haar seed en de redenen.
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
 * De poort: maakt de puzzel van de dag voor de Amsterdamse datum van `instant` en de 29 dagen
 * erna (`DAILY_GATE_DAYS`), en is groen (`ok`) als elke datum een goedgekeurde puzzel heeft.
 *
 * Een datum zonder puzzel stopt de poort niet: hij controleert altijd alle datums en noemt in
 * de laatste regel van de log elke datum zonder puzzel. Een onverwachte fout van de generator
 * stopt hem wel: dat is een bug (zie `checkDailyPuzzle`).
 */
export function runDailyGate({ instant, generate, log = () => {} }: DailyGateOptions): DailyGateResult {
  const days: DailyGateDay[] = [];
  for (const date of dailyDates(instant, DAILY_GATE_DAYS)) {
    const day = checkDailyPuzzle(date, generate);
    days.push(day);
    for (const line of dayLogLines(day)) log(line);
  }
  const red = days.filter((day) => day.attempt === undefined).map((day) => day.date);
  const count = `${days.length - red.length} van ${days.length} datums hebben een goedgekeurde puzzel`;
  log(red.length === 0 ? `Poort groen: ${count}` : `Poort rood: ${count}; geen puzzel voor ${red.join(", ")}`);
  return { ok: red.length === 0, days };
}
