import { generateCandidate, type CandidateResult } from "../generator/generate-candidate.js";
import { GeneratorError } from "../generator/params.js";
import type { Difficulty, Puzzle } from "../model/puzzle.js";
import type { Solution } from "../model/solution.js";
import { solve, type SolveResult } from "../solver/solve.js";
import { publicationErrors } from "../verifier/publication.js";
import { verifyPuzzle } from "../verifier/verify.js";

/*
 * Publicatie (spec G-3): `generate` geeft alleen een puzzel terug die de onafhankelijke
 * verifier, de publicatiepoort en de kruiscontrole met de deductie-solver (S-3) goedkeuren.
 *
 * Dit is de enige plek waar de generator, de deductie-solver en de verifier samenkomen. De
 * generator en de solver kennen de verifier niet, en omgekeerd (S-2): zo kan een bug in de
 * generator zichzelf niet goedkeuren. Deze map bevat daarom zelf geen puzzellogica: hij roept
 * alleen aan en vergelijkt de uitkomsten.
 */

/** Het maximum aantal pogingen van `generate` als de aanroeper er geen opgeeft (G-3). */
export const DEFAULT_MAX_ATTEMPTS = 10;

/** S-3: het grootste aantal clues in één denkstap (`k`) van de graden die v1 publiceert (D-3, D-6). */
const MAX_CLUES = { makkelijk: 2, gemiddeld: 3 } as const satisfies Partial<Record<Difficulty, number>>;

/** Eén reden waarom een poging is afgekeurd: het regel-ID uit de spec, met een toelichting. */
export interface RejectionReason {
  rule: string;
  message: string;
}

/** Een afgekeurde poging van `generate` (G-3). */
export interface RejectedAttempt {
  /** De seed van deze poging: `seed` zelf, of een afgeleide seed (`seed + ":1"`, ...). */
  seed: string;
  /**
   * Leverde de generator bij deze poging een puzzel op? Zo niet (besluit V54), dan is er
   * precies één reden: regel-ID `G-3`, met als toelichting de reden van de generator.
   */
  candidate: boolean;
  /**
   * Waarom de poging is afgekeurd; nooit leeg. Bij een poging met een puzzel, in deze volgorde:
   * - de fouten van de verifier (`VerifyResult.errors`), elk met zijn eigen regel-ID;
   * - de eisen uit §5 die de verifier afkeurt, en daarna de eisen die hij niet beoordeelt;
   * - de fouten van de publicatiepoort (`R-GRID-2`, `D-1`, `R-NAME-2`);
   * - `D-5`: de puzzel heeft een andere graad dan gevraagd;
   * - `S-3`: de deductie-solver lost de puzzel niet op, of vindt een andere oplossing dan de
   *   verifier. Alleen beoordeeld bij een puzzel zonder fouten van de verifier;
   * - `G-3`: de oplossing van de generator is niet de oplossing die de verifier vindt.
   */
  reasons: RejectionReason[];
}

/** Een goedgekeurde puzzel met zijn oplossing. */
export interface Published {
  puzzle: Puzzle;
  solution: Solution;
  /** De poging die is goedgekeurd, vanaf 1: bij 1 kwam de puzzel uit `seed` zelf, bij 3 uit `seed + ":2"`. */
  attempt: number;
  /** De pogingen die daarvoor zijn afgekeurd, in volgorde. */
  rejected: RejectedAttempt[];
}

export interface GenerateOptions {
  /** Het maximum aantal pogingen, de eerste meegeteld; een geheel getal van 1 of meer. Standaard `DEFAULT_MAX_ATTEMPTS`. */
  maxAttempts?: number;
  /** Alleen voor tests: vervangt de kandidaatgenerator (`generateCandidate`). */
  candidate?: (seed: string, difficulty: Difficulty) => CandidateResult;
  /** Alleen voor tests: vervangt de deductie-solver (`solve`) in de kruiscontrole van S-3. */
  solve?: (puzzle: Puzzle, k: number) => Pick<SolveResult, "solved" | "solution">;
}

/**
 * `generate` heeft na het maximum aantal pogingen geen goedgekeurde puzzel (G-3). Er komt
 * geen puzzel mee; `rejected` noemt per poging de seed en de redenen.
 */
export class PublicationError extends Error {
  readonly rule = "G-3";
  readonly rejected: RejectedAttempt[];

  constructor(seed: string, rejected: RejectedAttempt[]) {
    const attempts = rejected.map(
      (attempt) =>
        `\n  ${JSON.stringify(attempt.seed)}: ${attempt.reasons.map(({ rule, message }) => `${rule}: ${message}`).join("; ")}`,
    );
    super(
      `G-3: na ${rejected.length} ${rejected.length === 1 ? "poging" : "pogingen"} is er geen goedgekeurde puzzel ` +
        `voor seed ${JSON.stringify(seed)}; er wordt niets gepubliceerd.${attempts.join("")}`,
    );
    this.name = "PublicationError";
    this.rejected = rejected;
  }
}

/**
 * Maakt de puzzel van `seed` van graad `difficulty` met zijn oplossing, en geeft hem alleen terug
 * als hij door alle controles komt (G-3). Deterministisch (G-1): dezelfde seed en dezelfde
 * graad geven dezelfde uitkomst.
 *
 * De eerste poging gebruikt `seed` zelf, de tweede `seed + ":1"`, de derde `seed + ":2"`,
 * enzovoort (besluit V53). Een poging is afgekeurd als:
 * - de generator geen puzzel oplevert (besluit V54);
 * - de verifier een eis uit §5 afkeurt of niet beoordeelt;
 * - de puzzel niet door de publicatiepoort komt (`N = 6`, `makkelijk` of `gemiddeld`, namen uit de lijsten);
 * - de puzzel een andere graad heeft dan `difficulty` (D-5): de verifier beoordeelt hem op de
 *   graad die hij zelf aangeeft;
 * - de deductie-solver de puzzel met de denkstappen van de graad niet oplost, of een andere
 *   oplossing vindt dan de verifier (S-3);
 * - de oplossing van de generator niet de oplossing is die de verifier vindt.
 *
 * Is na `maxAttempts` pogingen niets goedgekeurd, dan gooit hij een `PublicationError` met
 * regel-ID `G-3` en geeft hij geen puzzel terug. Het maximum telt alle pogingen, ook de eerste
 * en ook een poging zonder puzzel.
 *
 * Fouten van de aanroeper geven een exceptie zonder dat er een poging is gedaan:
 * - `difficulty` is niet `makkelijk` of `gemiddeld`: een `GeneratorError` met regel-ID `D-1`. Andere
 *   graden worden in v1 niet gegenereerd en gepubliceerd;
 * - `maxAttempts` is geen geheel getal van 1 of meer: een `RangeError`.
 *
 * Een andere exceptie uit de generator, de solver of de verifier is een bug en geen afgekeurde
 * poging: die komt ongewijzigd naar buiten.
 */
export function generate(seed: string, difficulty: Difficulty, options: GenerateOptions = {}): Published {
  const { maxAttempts = DEFAULT_MAX_ATTEMPTS, candidate = generateCandidate, solve: solver = solve } = options;
  if (difficulty !== "makkelijk" && difficulty !== "gemiddeld") {
    throw new GeneratorError(
      "D-1",
      `difficulty is ${JSON.stringify(difficulty)}; in v1 worden alleen "makkelijk" en "gemiddeld" gegenereerd en gepubliceerd`,
    );
  }
  if (!Number.isInteger(maxAttempts) || maxAttempts < 1) {
    throw new RangeError(`maxAttempts moet een geheel getal van 1 of meer zijn, maar is ${String(maxAttempts)}`);
  }

  const rejected: RejectedAttempt[] = [];
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    const attemptSeed = attempt === 1 ? seed : `${seed}:${attempt - 1}`;
    const result = candidate(attemptSeed, difficulty);
    if (!result.ok) {
      rejected.push({ seed: attemptSeed, candidate: false, reasons: [{ rule: "G-3", message: result.reason }] });
      continue;
    }
    const reasons = rejectionReasons(result.puzzle, result.solution, difficulty, solver);
    if (reasons.length === 0) {
      return { puzzle: result.puzzle, solution: result.solution, attempt, rejected };
    }
    rejected.push({ seed: attemptSeed, candidate: true, reasons });
  }
  throw new PublicationError(seed, rejected);
}

/**
 * De redenen om de kandidaat `puzzle` met de oplossing `solution` van de generator af te keuren als
 * puzzel van graad `difficulty`; leeg als hij goedgekeurd is.
 */
function rejectionReasons(
  puzzle: Puzzle,
  solution: Solution,
  difficulty: keyof typeof MAX_CLUES,
  solver: NonNullable<GenerateOptions["solve"]>,
): RejectionReason[] {
  const verdict = verifyPuzzle(puzzle);
  const reasons: RejectionReason[] = [
    ...verdict.errors.map(({ rule, message }) => ({ rule, message })),
    ...verdict.failed.map((requirement) => ({ rule: requirement, message: "de verifier keurt deze eis af" })),
    ...verdict.notChecked.map((requirement) => ({
      rule: requirement,
      message: "de verifier heeft deze eis niet beoordeeld",
    })),
  ];
  // Bij een formaatfout meldt de publicatiepoort dezelfde fout als de verifier: die staat er al.
  for (const { rule, message } of publicationErrors(puzzle)) {
    if (!reasons.some((reason) => reason.rule === rule && reason.message === message)) {
      reasons.push({ rule, message });
    }
  }

  if (puzzle.difficulty !== difficulty) {
    reasons.push({
      rule: "D-5",
      message: `de puzzel heeft difficulty ${JSON.stringify(puzzle.difficulty)}, maar ${JSON.stringify(difficulty)} is gevraagd`,
    });
  }

  // De deductie-solver gaat uit van een puzzel zonder validatiefouten.
  if (verdict.errors.length === 0) {
    const maxClues = MAX_CLUES[difficulty];
    const deduction = solver(puzzle, maxClues);
    if (!deduction.solved || deduction.solution === undefined) {
      reasons.push({
        rule: "S-3",
        message: `de deductie-solver lost de puzzel niet op met denkstappen van hoogstens ${maxClues} clues`,
      });
    } else if (verdict.solution === undefined || !sameSolution(deduction.solution, verdict.solution)) {
      reasons.push({ rule: "S-3", message: "de deductie-solver vindt een andere oplossing dan de verifier" });
    }
  }

  if (verdict.solution !== undefined && !sameSolution(solution, verdict.solution)) {
    reasons.push({ rule: "G-3", message: "de oplossing van de generator is niet de oplossing die de verifier vindt" });
  }
  return reasons;
}

/** Zetten `a` en `b` dezelfde personen op dezelfde cellen? De volgorde van de personen telt niet. */
function sameSolution(a: Solution, b: Solution): boolean {
  const names = Object.keys(a.placements);
  return (
    names.length === Object.keys(b.placements).length &&
    names.every((name) => {
      const cellA = a.placements[name];
      const cellB = Object.hasOwn(b.placements, name) ? b.placements[name] : undefined;
      return cellA !== undefined && cellB !== undefined && cellA[0] === cellB[0] && cellA[1] === cellB[1];
    })
  );
}
