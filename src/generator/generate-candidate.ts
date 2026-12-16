import type { GlobalClue, SuspectClue } from "../model/clue.js";
import type { Difficulty, Puzzle } from "../model/puzzle.js";
import type { Solution } from "../model/solution.js";
import { solve, type SolveResult } from "../solver/solve.js";
import { allowedTypes, candidateClues, type CandidateClueParams } from "./candidate-clues.js";
import { generateBoard, NoBoardError, type GeneratedBoard } from "./generate-board.js";
import { GeneratorError, type GeneratorParams } from "./params.js";
import { createRandom, type Random } from "./random.js";

/*
 * De kandidaatpuzzel van de generator (spec §6.1): het bord en de verborgen oplossing van
 * generateBoard, met een keuze uit de clues van candidateClues die samen een minimale
 * `makkelijk`-puzzel maken.
 *
 * De volgorde van het werk:
 * 1. Elke verdachte krijgt één willekeurige clue (R-CLUE-0).
 * 2. Zolang de denkstappen met hoogstens twee clues (D-3) de puzzel niet oplossen, komt er
 *    een willekeurige clue bij. Hij blijft alleen als de denkstappen er verder mee komen.
 * 3. Eén ronde in willekeurige volgorde: elke clue zonder welke de puzzel nog op te lossen
 *    is, gaat weg (V-MINIMAL). Dat geldt ook voor de enige clue van een verdachte (G-7).
 * 4. Heeft daarna elke verdachte nog een clue, dan is dat de kandidaat. Anders begint stap 1
 *    opnieuw met nieuwe keuzes, tot `MAX_SELECTIONS` keer.
 *
 * Of een puzzel op te lossen is, vraagt de generator aan de deductie-solver (src/solver/). De
 * verifier gebruikt hij niet (S-2): of een kandidaat gepubliceerd wordt, beslist een latere
 * stap (G-3). Alle keuzes komen uit de toevalsbron van de seed (G-1).
 */

/** D-3: `makkelijk` is volledig op te lossen met denkstappen van hoogstens twee clues. */
const EASY_MAX_CLUES = 2;

/**
 * Het maximum aantal keren dat de generator bij één bord clues kiest (stap 1 tot en met 4).
 * Ongeveer de helft van de keuzes laat een verdachte zonder clue die nodig is (G-7); na tien
 * keuzes blijft minder dan 1 op de 100 borden zonder kandidaat.
 */
const MAX_SELECTIONS = 10;

/** De knoppen van een kandidaat (D-4): die van het bord en de clue-typen waaruit de generator kiest. */
export type CandidateParams = Partial<GeneratorParams> & CandidateClueParams;

/**
 * Een kandidaat met zijn oplossing, of de reden waarom deze seed er geen geeft. De reden
 * begint met het regel-ID waar het op vastliep (`R-CLUE-0`, `D-3` of `G-7`), of is de melding
 * van generateBoard als er geen bord is.
 */
export type CandidateResult = { ok: true; puzzle: Puzzle; solution: Solution } | { ok: false; reason: string };

/** Een clue die de generator kan kiezen: van een verdachte, of globaal (`person` is `undefined`). */
type Choice = { person: string; clue: SuspectClue } | { person: undefined; clue: GlobalClue };

/**
 * Maakt de kandidaatpuzzel van `seed`: een `makkelijk`-puzzel met zijn oplossing.
 * Deterministisch (G-1): dezelfde seed en dezelfde `params` geven dezelfde uitkomst.
 *
 * Een kandidaat:
 * - is op te lossen met denkstappen van hoogstens twee clues (D-3, V-LOGIC), en heeft dus
 *   precies één oplossing: `solution` (L-11);
 * - heeft geen overbodige clue (V-MINIMAL): zonder een clue van een verdachte of een globale
 *   clue lossen die denkstappen hem niet meer op. Dat geldt ook voor de enige clue van een
 *   verdachte (G-7);
 * - heeft alleen clues uit `candidateClues`: goedgevormd, waar, informatief, zonder de
 *   moordenaar te verraden en zonder G-COUNT-ROOM met `k = 0` (G-6);
 * - geeft elke verdachte minstens één clue, in de volgorde van `candidateClues` (R-CLUE-0).
 *
 * Geeft de seed geen kandidaat, dan is de uitkomst `{ ok: false, reason }`, zonder exceptie:
 * - generateBoard vond geen bord (`NoBoardError`);
 * - `R-CLUE-0`: een verdachte heeft geen enkele kandidaatclue;
 * - `D-3`: met de kandidaatclues vond de generator geen puzzel die op te lossen is;
 * - `G-7`: bij elke keuze bleef er een verdachte over zonder clue die nodig is.
 *
 * `params` overschrijft knoppen van het bord (zie `generateBoard`) en de clue-typen (zie
 * `candidateClues`). Een fout van de aanroeper geeft wel een exceptie:
 * - `difficulty` is niet `makkelijk`: een `GeneratorError` met regel-ID `D-1`. In v1 maakt de
 *   generator alleen makkelijke puzzels;
 * - `size` buiten 4 tot en met 6: een `GeneratorError` met regel-ID `R-GRID-2`;
 * - een andere ongeldige knop of een onbekend clue-type: een `RangeError`.
 *
 * De kosten zitten in `candidateClues` (alle plaatsingen op het bord) en in ongeveer honderd
 * aanroepen van de solver: samen een paar tienden van een seconde bij `N = 6`.
 */
export function generateCandidate(seed: string, difficulty: Difficulty, params: CandidateParams = {}): CandidateResult {
  if (difficulty !== "makkelijk") {
    throw new GeneratorError(
      "D-1",
      `difficulty is ${JSON.stringify(difficulty)}; de generator maakt in v1 alleen "makkelijk"`,
    );
  }
  const { clueTypes, ...boardParams } = params;
  if (clueTypes !== undefined) {
    // Een onbekend clue-type is een fout van de aanroeper, ook als er straks geen bord is.
    allowedTypes(clueTypes);
  }

  let board: GeneratedBoard;
  try {
    board = generateBoard(seed, boardParams);
  } catch (error) {
    // Alleen "geen bord" is een uitkomst; elke andere fout is een bug of een fout van de aanroeper.
    if (error instanceof NoBoardError) {
      return { ok: false, reason: error.message };
    }
    throw error;
  }

  const candidates = candidateClues(board.puzzle, board.solution, { clueTypes });
  const suspects = candidates.suspects.map(({ person, clues }) => clues.map((clue): Choice => ({ person, clue })));
  const global = candidates.globalClues.map((clue): Choice => ({ person: undefined, clue }));
  const withoutCandidate = candidates.suspects.find(({ clues }) => clues.length === 0);
  if (withoutCandidate !== undefined) {
    return {
      ok: false,
      reason: `R-CLUE-0: ${withoutCandidate.person} heeft geen kandidaatclue, en elke verdachte heeft minstens één clue nodig`,
    };
  }

  // De clues van een puzzel staan altijd in de volgorde van `candidateClues`, wat de volgorde van kiezen ook was.
  const all = [...suspects.flat(), ...global];
  const puzzleWith = (chosen: ReadonlySet<Choice>): Puzzle =>
    withClues(
      board.puzzle,
      all.filter((choice) => chosen.has(choice)),
    );
  const solveWith = (chosen: ReadonlySet<Choice>): SolveResult => solve(puzzleWith(chosen), EASY_MAX_CLUES);

  // Een eigen reeks voor de clues: de reeks van `seed` zelf heeft het bord al gemaakt.
  const random = createRandom(`${seed}/clues`);
  for (let selection = 0; selection < MAX_SELECTIONS; selection++) {
    const grown = grow(random, suspects, global, solveWith);
    if (grown === undefined) {
      return {
        ok: false,
        reason: "D-3: met de kandidaatclues is geen puzzel gevonden die op te lossen is met denkstappen van hoogstens twee clues",
      };
    }
    const needed = withoutRedundant(random, grown, solveWith);
    // G-7: een verdachte zonder clue heeft alleen clues die overbodig zijn. Kies opnieuw.
    if (suspects.every((choices) => choices.some((choice) => needed.has(choice)))) {
      return { ok: true, puzzle: puzzleWith(needed), solution: board.solution };
    }
  }
  return {
    ok: false,
    reason: `G-7: bij ${MAX_SELECTIONS} keuzes van clues bleef er steeds een verdachte over zonder clue die nodig is`,
  };
}

/** Het bord met de gekozen clues: elke verdachte zijn eigen clues, en de globale clues. */
function withClues(board: Puzzle, chosen: readonly Choice[]): Puzzle {
  return {
    ...board,
    persons: board.persons.map((person) =>
      person.role === "suspect"
        ? {
            ...person,
            clues: chosen.flatMap((choice) =>
              choice.person !== undefined && choice.person === person.name ? [choice.clue] : [],
            ),
          }
        : person,
    ),
    globalClues: chosen.flatMap((choice) => (choice.person === undefined ? [choice.clue] : [])),
  };
}

/** De vorm van een clue: zijn type, positief of ontkend. */
function formOf({ clue }: Choice): string {
  return "negated" in clue && clue.negated === true ? `${clue.type} ontkend` : clue.type;
}

/**
 * Haalt een willekeurige clue uit `choices`: eerst een willekeurige vorm (type, positief of
 * ontkend), dan een willekeurige clue van die vorm. Zo komt elk clue-type even vaak aan bod,
 * ook een type met weinig clues: er zijn veel meer ontkende C-OFFSET-clues dan C-ROOM-clues.
 */
function draw(random: Random, choices: Choice[]): Choice {
  const form = random.pick([...new Set(choices.map(formOf))]);
  const choice = random.pick(choices.filter((candidate) => formOf(candidate) === form));
  choices.splice(choices.indexOf(choice), 1);
  return choice;
}

/** Het aantal mogelijke cellen dat de denkstappen overlaten, over alle personen samen. */
function cellsLeft(result: SolveResult): number {
  return result.candidates.reduce((sum, cells) => sum + cells.length, 0);
}

/**
 * Stap 1 en 2: een keuze van clues waarmee de puzzel op te lossen is, of `undefined` als de
 * clues opraken voor het zover is. Elke verdachte begint met één clue (R-CLUE-0). Daarna komt
 * er telkens een clue bij van een willekeurige verdachte of een globale clue. Hij blijft
 * alleen als de denkstappen er minder mogelijke cellen mee overlaten: meer clues strepen
 * nooit minder weg (L-6), dus een clue die nu niets toevoegt, is hier niet nodig.
 */
function grow(
  random: Random,
  suspects: readonly Choice[][],
  global: readonly Choice[],
  solveWith: (chosen: ReadonlySet<Choice>) => SolveResult,
): Set<Choice> | undefined {
  // Wat er per verdachte en globaal nog te kiezen valt.
  const leftOfSuspects = suspects.map((choices) => [...choices]);
  const left = [...leftOfSuspects, [...global]];
  const chosen = new Set(leftOfSuspects.map((choices) => draw(random, choices)));
  let state = solveWith(chosen);
  while (!state.solved) {
    const open = left.filter((choices) => choices.length > 0);
    if (open.length === 0) {
      return undefined;
    }
    const extra = draw(random, random.pick(open));
    const next = solveWith(new Set([...chosen, extra]));
    if (cellsLeft(next) < cellsLeft(state)) {
      chosen.add(extra);
      state = next;
    }
  }
  return chosen;
}

/**
 * Stap 3: de keuze zonder overbodige clues. Eén ronde in willekeurige volgorde volstaat: een
 * clue die nodig is, blijft nodig als er daarna nog clues weggaan, want minder clues strepen
 * nooit meer weg (L-6). Na de ronde lossen de denkstappen de puzzel dus zonder geen enkele
 * clue meer op (V-MINIMAL). De enige clue van een verdachte gaat hier ook weg als hij
 * overbodig is (G-7); die verdachte houdt dan geen clue over.
 */
function withoutRedundant(
  random: Random,
  chosen: ReadonlySet<Choice>,
  solveWith: (chosen: ReadonlySet<Choice>) => SolveResult,
): Set<Choice> {
  const needed = new Set(chosen);
  for (const choice of random.shuffle([...chosen])) {
    needed.delete(choice);
    if (!solveWith(needed).solved) {
      needed.add(choice);
    }
  }
  return needed;
}
