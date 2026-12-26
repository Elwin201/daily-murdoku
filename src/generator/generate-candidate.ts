import type { GlobalClue, SuspectClue } from "../model/clue.js";
import type { Difficulty, Puzzle } from "../model/puzzle.js";
import type { Solution } from "../model/solution.js";
import { solve, type SolveResult } from "../solver/solve.js";
import { CANDIDATE_CLUE_TYPES, allowedTypes, candidateClues, type CandidateClueParams } from "./candidate-clues.js";
import { generateBoard, NoBoardError, type GeneratedBoard } from "./generate-board.js";
import { GeneratorError, type GeneratorParams } from "./params.js";
import { createRandom, type Random } from "./random.js";

/*
 * De kandidaatpuzzel van de generator (spec §6.1): het bord en de verborgen oplossing van
 * generateBoard, met een keuze uit de clues van candidateClues die samen een minimale puzzel
 * van de gevraagde graad maken: `makkelijk` of `gemiddeld` (`LEVELS`).
 *
 * De volgorde van het werk:
 * 1. Elke verdachte krijgt één willekeurige clue (R-CLUE-0).
 * 2. Zolang de denkstappen van de graad (hoogstens twee clues bij `makkelijk`, D-3; drie bij
 *    `gemiddeld`, D-6) de puzzel niet oplossen, komt er een willekeurige clue bij. Hij blijft
 *    alleen als de denkstappen er verder mee komen.
 * 3. Eén ronde in willekeurige volgorde: elke clue zonder welke de puzzel nog op te lossen
 *    is, gaat weg (V-MINIMAL). Dat geldt ook voor de enige clue van een verdachte (G-7).
 * 4. Lossen de denkstappen van een lagere graad de puzzel niet op (D-5, alleen bij
 *    `gemiddeld`), heeft elke verdachte nog een clue en voldoet de keuze aan G-9, dan is dat de
 *    kandidaat. Anders begint stap 1 opnieuw met nieuwe keuzes, tot het maximum van de graad.
 *
 * G-9 (besluit V85) stuurt stap 1 en 2: een clue die de grens van C-ROW en C-COL samen zou
 * overschrijden, wordt niet getrokken, en typen die nog niet gekozen zijn gaan voor. Stap 3
 * haalt alleen clues weg, dus de grens blijft gelden; het aantal typen kan wel dalen, en
 * daarom telt stap 4 het na. G-9 maakt zo nooit een clue overbodig of nodig: V-MINIMAL, de
 * graad (D-3, D-6) en G-7 gaan voor.
 *
 * Of een puzzel op te lossen is, vraagt de generator aan de deductie-solver (src/solver/). De
 * verifier gebruikt hij niet (S-2): of een kandidaat gepubliceerd wordt, beslist een latere
 * stap (G-3). Alle keuzes komen uit de toevalsbron van de seed (G-1).
 */

/** Wat een graad van de generator vraagt. */
interface Level {
  /** Het regel-ID dat de graad vastlegt. */
  rule: string;
  /** Het grootste aantal clues in één denkstap: de puzzel is er volledig mee op te lossen. */
  maxClues: number;
  /** Hetzelfde aantal in woorden, voor een melding. */
  words: string;
  /** D-5: de `maxClues` van de lagere graad, die de puzzel niet mag oplossen; `undefined` als er geen lagere graad is. */
  tooEasyWith: number | undefined;
  /** Het maximum aantal keren dat de generator bij één bord clues kiest (stap 1 tot en met 4). */
  maxSelections: number;
}

/**
 * De graden die de generator maakt (D-1).
 *
 * `maxSelections` is een bouwkeuze. Bij `makkelijk` laat ongeveer de helft van de keuzes een
 * verdachte zonder clue die nodig is (G-7) of haalt G-9 niet; na tien keuzes blijft minder dan
 * 1 op de 100 borden zonder kandidaat. Bij `gemiddeld` lost `k = 2` veel keuzes al op (D-5), vooral
 * bij `N = 4`; met twintig keuzes geven daar ongeveer 85 van de 100 seeds een kandidaat, en bij
 * `N = 5` en `6` meer dan 95.
 */
const LEVELS = {
  makkelijk: { rule: "D-3", maxClues: 2, words: "twee", tooEasyWith: undefined, maxSelections: 10 },
  gemiddeld: { rule: "D-6", maxClues: 3, words: "drie", tooEasyWith: 2, maxSelections: 20 },
} as const satisfies Partial<Record<Difficulty, Level>>;

/** G-9 (a): standaard hoogstens zoveel clues van het type C-ROW of C-COL samen in een puzzel. */
export const DEFAULT_MAX_ROW_COL_CLUES = 2;

/**
 * Het gewicht van een vorm bij het trekken (`draw`). C-OFFSET weegt minder: anders neemt hij
 * de plaats in van de C-ROW- en C-COL-clues die G-9 tegenhoudt. Dit is een bouwkeuze, geen
 * regel (besluit V85).
 */
const FORM_WEIGHT = 10;
const OFFSET_FORM_WEIGHT = 3;

/** De knoppen van een kandidaat (D-4): die van het bord en de clue-typen waaruit de generator kiest. */
export type CandidateParams = Partial<GeneratorParams> & CandidateClueParams & ClueMixParams;

/** De knoppen van G-9 (D-4): de grenzen voor de soorten clues in een kandidaat. */
export interface ClueMixParams {
  /**
   * G-9 (a): het grootste aantal clues van het type C-ROW of C-COL samen, positief en ontkend
   * meegeteld. Een geheel getal van 0 of meer; standaard `DEFAULT_MAX_ROW_COL_CLUES`.
   */
  maxRowColClues?: number | undefined;
  /**
   * G-9 (b): het kleinste aantal verschillende clue-typen; de positieve en de ontkende vorm
   * zijn één type, globale clues tellen mee en R-KILL-1 niet. Een geheel getal van 0 tot en
   * met het aantal verschillende typen in `clueTypes`. Standaard `N − 1`, of minder als
   * `clueTypes` minder typen toestaat: dan het aantal toegestane typen.
   */
  minClueTypes?: number | undefined;
}

/** De grenzen van G-9 voor één aanroep. */
interface ClueMix {
  maxRowCol: number;
  minTypes: number;
}

/**
 * Een kandidaat met zijn oplossing, of de reden waarom deze seed er geen geeft. De reden
 * begint met het regel-ID waar het op vastliep (`R-CLUE-0`, `D-3`, `D-6`, `D-5`, `G-9` of `G-7`), of is
 * de melding van generateBoard als er geen bord is.
 */
export type CandidateResult = { ok: true; puzzle: Puzzle; solution: Solution } | { ok: false; reason: string };

/** Een clue die de generator kan kiezen: van een verdachte, of globaal (`person` is `undefined`). */
type Choice = { person: string; clue: SuspectClue } | { person: undefined; clue: GlobalClue };

/**
 * Maakt de kandidaatpuzzel van `seed`: een puzzel van graad `difficulty` met zijn oplossing.
 * Deterministisch (G-1): dezelfde seed, dezelfde graad en dezelfde `params` geven dezelfde
 * uitkomst. Het bord en de oplossing hangen niet van de graad af.
 *
 * Een kandidaat:
 * - is op te lossen met de denkstappen van zijn graad: hoogstens twee clues bij `makkelijk`
 *   (D-3), drie bij `gemiddeld` (D-6). Hij heeft dus precies één oplossing: `solution` (L-11);
 * - is bij `gemiddeld` niet op te lossen met denkstappen van hoogstens twee clues (D-5, D-6);
 * - heeft geen overbodige clue (V-MINIMAL): zonder een clue van een verdachte of een globale
 *   clue lossen die denkstappen hem niet meer op. Dat geldt ook voor de enige clue van een
 *   verdachte (G-7);
 * - heeft alleen clues uit `candidateClues`: goedgevormd, waar, informatief, zonder de
 *   moordenaar te verraden en zonder G-COUNT-ROOM met `k = 0` (G-6);
 * - geeft elke verdachte minstens één clue, in de volgorde van `candidateClues` (R-CLUE-0);
 * - voldoet aan G-9 met de grenzen van `params` (zie `ClueMixParams`).
 *
 * Geeft de seed geen kandidaat, dan is de uitkomst `{ ok: false, reason }`, zonder exceptie:
 * - generateBoard vond geen bord (`NoBoardError`);
 * - `R-CLUE-0`: een verdachte heeft geen enkele kandidaatclue;
 * - `D-3` (`makkelijk`) of `D-6` (`gemiddeld`): met de kandidaatclues vond de generator geen
 *   puzzel die met de denkstappen van de graad op te lossen is;
 * - `D-5` (alleen `gemiddeld`): geen enkele keuze voldeed, en minstens één keuze was al op te
 *   lossen met denkstappen van hoogstens twee clues;
 * - `G-9`: geen enkele keuze voldeed aan G-9, al liet een keuze elke verdachte een clue die
 *   nodig is, of de grens van C-ROW en C-COL liet geen keuze toe die de puzzel oplost;
 * - `G-7`: bij elke keuze bleef er een verdachte over zonder clue die nodig is.
 *
 * `params` overschrijft knoppen van het bord (zie `generateBoard`), de clue-typen (zie
 * `candidateClues`) en de grenzen van G-9 (zie `ClueMixParams`). Een fout van de aanroeper
 * geeft wel een exceptie, ook als er straks geen bord is:
 * - `difficulty` is niet `makkelijk` of `gemiddeld`: een `GeneratorError` met regel-ID `D-1`. Andere
 *   puzzels maakt de generator in v1 niet;
 * - `size` buiten 4 tot en met 6: een `GeneratorError` met regel-ID `R-GRID-2`;
 * - een andere ongeldige knop, een onbekend clue-type of een ongeldige grens van G-9: een
 *   `RangeError`.
 *
 * De kosten zitten in `candidateClues` (alle plaatsingen op het bord) en in ongeveer honderd
 * aanroepen van de solver: samen een paar tienden van een seconde bij een `makkelijk`-puzzel van
 * `N = 6`. Bij `gemiddeld` kost een aanroep van de solver meer en zijn er meer keuzes: meestal een
 * paar seconden, soms twintig.
 */
export function generateCandidate(seed: string, difficulty: Difficulty, params: CandidateParams = {}): CandidateResult {
  if (difficulty !== "makkelijk" && difficulty !== "gemiddeld") {
    throw new GeneratorError(
      "D-1",
      `difficulty is ${JSON.stringify(difficulty)}; de generator maakt in v1 alleen "makkelijk" en "gemiddeld"`,
    );
  }
  const level: Level = LEVELS[difficulty];
  const { clueTypes, maxRowColClues = DEFAULT_MAX_ROW_COL_CLUES, minClueTypes, ...boardParams } = params;
  // Een onbekend clue-type of een ongeldige grens is een fout van de aanroeper, ook als er straks geen bord is.
  const typeCount = allowedTypes(clueTypes ?? CANDIDATE_CLUE_TYPES).size;
  checkClueMixParams(maxRowColClues, minClueTypes, typeCount);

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

  const mix: ClueMix = {
    maxRowCol: maxRowColClues,
    minTypes: minClueTypes ?? Math.min(board.puzzle.size - 1, typeCount),
  };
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
      { ...board.puzzle, difficulty },
      all.filter((choice) => chosen.has(choice)),
    );
  const solveWith = (chosen: ReadonlySet<Choice>): SolveResult => solve(puzzleWith(chosen), level.maxClues);

  // Een eigen reeks voor de clues: de reeks van `seed` zelf heeft het bord al gemaakt.
  const random = createRandom(`${seed}/clues`);
  // Het aantal keuzes dat op D-5 en op G-9 strandde; de andere strandden op G-7.
  let tooEasy = 0;
  let failedOnMix = 0;
  for (let selection = 0; selection < level.maxSelections; selection++) {
    const grown = grow(random, suspects, global, solveWith, mix);
    if (grown === "exhausted") {
      return {
        ok: false,
        reason: `${level.rule}: met de kandidaatclues is geen puzzel gevonden die op te lossen is met denkstappen van hoogstens ${level.words} clues`,
      };
    }
    if (grown === "blocked") {
      failedOnMix += 1;
      continue;
    }
    const needed = withoutRedundant(random, grown, solveWith);
    // D-5: de denkstappen van de lagere graad lossen de puzzel al op. Kies opnieuw.
    if (level.tooEasyWith !== undefined && solve(puzzleWith(needed), level.tooEasyWith).solved) {
      tooEasy += 1;
      continue;
    }
    // G-7: een verdachte zonder clue heeft alleen clues die overbodig zijn. Kies opnieuw.
    if (!suspects.every((choices) => choices.some((choice) => needed.has(choice)))) {
      continue;
    }
    // G-9 (b): minimaliseren kan typen hebben weggehaald. Kies opnieuw.
    if (typesOf(needed) < mix.minTypes) {
      failedOnMix += 1;
      continue;
    }
    return { ok: true, puzzle: puzzleWith(needed), solution: board.solution };
  }
  if (tooEasy > 0) {
    return {
      ok: false,
      reason:
        `D-5: bij ${level.maxSelections} keuzes van clues gaf geen enkele een puzzel van de graad ${difficulty}: ` +
        `${tooEasy} zijn al op te lossen met denkstappen van hoogstens ${level.tooEasyWith} clues`,
    };
  }
  if (failedOnMix > 0) {
    return {
      ok: false,
      reason:
        `G-9: bij ${level.maxSelections} keuzes van clues voldeed geen enkele aan G-9: hoogstens ${mix.maxRowCol} ` +
        `clues van het type C-ROW of C-COL en minstens ${mix.minTypes} verschillende clue-typen`,
    };
  }
  return {
    ok: false,
    reason: `G-7: bij ${level.maxSelections} keuzes van clues bleef er steeds een verdachte over zonder clue die nodig is`,
  };
}

/**
 * Controleert de grenzen van G-9: `maxRowColClues` is een geheel getal van 0 of meer, en
 * `minClueTypes`, als hij is opgegeven, een geheel getal van 0 tot en met `typeCount`, het
 * aantal toegestane clue-typen. Anders een `RangeError`.
 */
function checkClueMixParams(maxRowColClues: unknown, minClueTypes: unknown, typeCount: number): void {
  if (!Number.isInteger(maxRowColClues) || (maxRowColClues as number) < 0) {
    throw new RangeError(`maxRowColClues moet een geheel getal van 0 of meer zijn, maar is ${String(maxRowColClues)}`);
  }
  if (minClueTypes === undefined) {
    return;
  }
  if (!Number.isInteger(minClueTypes) || (minClueTypes as number) < 0) {
    throw new RangeError(`minClueTypes moet een geheel getal van 0 of meer zijn, maar is ${String(minClueTypes)}`);
  }
  if ((minClueTypes as number) > typeCount) {
    throw new RangeError(
      `minClueTypes is ${String(minClueTypes)}, maar clueTypes staat maar ${typeCount} verschillende clue-typen toe`,
    );
  }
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

/** Is de clue van het type C-ROW of C-COL, positief of ontkend (G-9 (a))? */
function isRowCol({ clue }: Choice): boolean {
  return clue.type === "C-ROW" || clue.type === "C-COL";
}

/** Het aantal verschillende clue-typen van een keuze (G-9 (b)); de ontkende vorm is hetzelfde type. */
function typesOf(chosen: ReadonlySet<Choice>): number {
  return new Set([...chosen].map(({ clue }) => clue.type)).size;
}

/** Mag `choice` bij `chosen` zonder de grens van C-ROW en C-COL samen te overschrijden (G-9 (a))? */
function fits(chosen: ReadonlySet<Choice>, choice: Choice, mix: ClueMix): boolean {
  return !isRowCol(choice) || [...chosen].filter(isRowCol).length < mix.maxRowCol;
}

/**
 * Haalt een willekeurige clue uit `choices` die bij `chosen` past (`fits`), of `undefined` als
 * er geen past. Een clue van een type dat nog niet in `chosen` zit, gaat voor (G-9 (b)).
 * Daaruit eerst een willekeurige vorm (type, positief of ontkend), dan een willekeurige clue
 * van die vorm. Zo komt elk clue-type ongeveer even vaak aan bod, ook een type met weinig
 * clues: er zijn veel meer ontkende C-OFFSET-clues dan C-ROOM-clues. Alleen C-OFFSET weegt
 * minder (`OFFSET_FORM_WEIGHT`).
 */
function draw(random: Random, choices: Choice[], chosen: ReadonlySet<Choice>, mix: ClueMix): Choice | undefined {
  const fitting = choices.filter((choice) => fits(chosen, choice, mix));
  const usedTypes = new Set([...chosen].map(({ clue }) => clue.type));
  const fresh = fitting.filter(({ clue }) => !usedTypes.has(clue.type));
  const pool = fresh.length > 0 ? fresh : fitting;
  const forms = [...new Set(pool.map(formOf))];
  if (forms.length === 0) {
    return undefined;
  }
  const weights = forms.map((form) => (form.startsWith("C-OFFSET") ? OFFSET_FORM_WEIGHT : FORM_WEIGHT));
  let ticket = random.int(weights.reduce((sum, weight) => sum + weight, 0));
  let index = 0;
  while (ticket >= (weights[index] ?? 0)) {
    ticket -= weights[index] ?? 0;
    index += 1;
  }
  const form = forms[index];
  const choice = random.pick(pool.filter((candidate) => formOf(candidate) === form));
  choices.splice(choices.indexOf(choice), 1);
  return choice;
}

/** Het aantal mogelijke cellen dat de denkstappen overlaten, over alle personen samen. */
function cellsLeft(result: SolveResult): number {
  return result.candidates.reduce((sum, cells) => sum + cells.length, 0);
}

/**
 * Stap 1 en 2: een keuze van clues waarmee de puzzel op te lossen is. Elke verdachte begint
 * met één clue (R-CLUE-0). Daarna komt er telkens een clue bij van een willekeurige verdachte
 * of een globale clue. Hij blijft alleen als de denkstappen er minder mogelijke cellen mee
 * overlaten: meer clues strepen nooit minder weg (L-6), dus een clue die nu niets toevoegt,
 * is hier niet nodig. Elke getrokken clue past binnen de grens van C-ROW en C-COL (G-9 (a)).
 *
 * Raken de clues op voor de puzzel is opgelost, dan is de uitkomst `"exhausted"` als elke
 * clue getrokken is, en `"blocked"` als er alleen nog clues over zijn die de grens van G-9
 * tegenhoudt. Ook een verdachte die al bij stap 1 geen clue binnen die grens heeft, geeft
 * `"blocked"`.
 */
function grow(
  random: Random,
  suspects: readonly Choice[][],
  global: readonly Choice[],
  solveWith: (chosen: ReadonlySet<Choice>) => SolveResult,
  mix: ClueMix,
): Set<Choice> | "exhausted" | "blocked" {
  // Wat er per verdachte en globaal nog te kiezen valt.
  const leftOfSuspects = suspects.map((choices) => [...choices]);
  const left = [...leftOfSuspects, [...global]];
  const chosen = new Set<Choice>();
  for (const choices of leftOfSuspects) {
    const first = draw(random, choices, chosen, mix);
    if (first === undefined) {
      return "blocked";
    }
    chosen.add(first);
  }
  let state = solveWith(chosen);
  while (!state.solved) {
    const open = left.filter((choices) => choices.some((choice) => fits(chosen, choice, mix)));
    if (open.length === 0) {
      return left.some((choices) => choices.length > 0) ? "blocked" : "exhausted";
    }
    const extra = draw(random, random.pick(open), chosen, mix);
    if (extra === undefined) {
      throw new Error("draw vond geen clue in een lijst met een clue die past");
    }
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
