import { failingClues, type ClueRef } from "../clues/failing-clues.js";
import { holdsKillRule } from "../clues/holds.js";
import type { Cell, Puzzle } from "../model/puzzle.js";
import { validateSolution, type Solution } from "../model/solution.js";
import { at, Candidates, intAt, type Strikes } from "./candidates.js";
import { ClueSteps } from "./clue-step.js";

/*
 * De deductie-solver (spec §6.2, L-1 tot en met L-11): hij lost een puzzel op met alleen de
 * denkstappen, met het aantal clues per stap (`k`) als parameter, en logt elke stap (L-8).
 * Hij deelt geen code met de verifier (S-2): alleen het puzzelformaat (src/model/) en de
 * clue-predicaten (src/clues/).
 *
 * Net als de clue-predicaten gaat de solver uit van een puzzel zonder fouten uit
 * `puzzleFormatErrors` en `validatePuzzle`, en valideert hij zelf niets. Hij kijkt niet naar
 * `difficulty`. Eén fout van `validatePuzzle` mag wel: een verdachte zonder clue (R-CLUE-0).
 * De denkstappen vragen geen clue per persoon, en de generator gaat zo na of de enige clue
 * van een verdachte nodig is (G-7).
 */

/** De cellen die één denkstap voor één persoon wegstreept: op rij en dan kolom, nooit leeg. */
export interface Strike {
  person: string;
  cells: Cell[];
}

/**
 * Eén stap van de stappenlog (L-8): één keer één denkstap toepassen. Een stap met clues
 * (L-4) noemt 1 tot en met `k` verschillende clues in de volgorde van de puzzel; de
 * moordregel R-KILL-1 is de clue van het slachtoffer (L-2). Een stap met een rij of kolom
 * (L-5) noemt het nummer daarvan. `struck` is precies wat de denkstap op de stand van dat
 * moment wegstreept, met de personen in de volgorde van `puzzle.persons`; het is nooit leeg.
 */
export type SolveStep =
  | { kind: "clues"; clues: ClueRef[]; struck: Strike[] }
  | { kind: "row"; index: number; struck: Strike[] }
  | { kind: "column"; index: number; struck: Strike[] };

export interface SolveResult {
  /** L-7: elke persoon heeft precies één mogelijke cel, en die plaatsing voldoet aan R-PLACE, R-KILL en alle clues. */
  solved: boolean;
  /** De mogelijke cellen aan het eind (L-6), per persoon in de volgorde van `puzzle.persons`, op rij en dan kolom. */
  candidates: Cell[][];
  /** De plaatsing van L-7, alleen als `solved`. */
  solution?: Solution;
  /** De stappenlog (L-8). De stand na een stap staat er niet in: die is na te spelen. */
  steps: SolveStep[];
}

/** Een denkstap met clues die de solver kan zetten: de nummers van zijn clues in `ClueSteps.clues`. */
interface Combination {
  clues: number[];
  /** L-3: de genoemde personen van de clues samen. */
  named: number[];
  /** Telt een van de clues personen in een kamer, en leest hij dus van iedereen de kamer? */
  counts: boolean;
  /** De versies van de stand toen deze denkstap voor het laatst niets wegstreepte; −1 als dat nog niet is gebeurd. */
  idleAt: number;
}

/** Alle combinaties van `size` verschillende getallen uit 0 tot en met `count − 1`, lexicografisch. */
export function combinationsOf(count: number, size: number): number[][] {
  const result: number[][] = [];
  const current: number[] = [];
  const extend = (from: number): void => {
    if (current.length === size) {
      result.push([...current]);
      return;
    }
    for (let next = from; next <= count - (size - current.length); next++) {
      current.push(next);
      extend(next + 1);
      current.pop();
    }
  };
  extend(0);
  return result;
}

/**
 * L-5: wat de denkstap met rij (of kolom) `line` op de huidige stand wegstreept, of
 * `undefined` als hij niets wegstreept. De twee zinnen van L-5, allebei op de stand van vóór
 * de stap:
 * - kan geen ander dan een persoon nog in de rij staan, dan vallen de mogelijke cellen van
 *   die persoon buiten de rij weg;
 * - liggen alle mogelijke cellen van een persoon in de rij, dan valt de rij af voor alle
 *   anderen. Dat geldt ook voor een persoon zonder mogelijke cellen (besluit V49).
 */
export function lineStrikes(board: Candidates, kind: "row" | "column", line: number): Strikes | undefined {
  const inLine = (person: number): number => (kind === "row" ? board.inRow(person, line) : board.inColumn(person, line));
  const lineOf = (cell: number): number => (kind === "row" ? board.rowOf(cell) : board.columnOf(cell));
  let canStandHere = 0;
  let onlyHere = 0;
  for (let person = 0; person < board.personCount; person++) {
    canStandHere += inLine(person) > 0 ? 1 : 0;
    onlyHere += inLine(person) === intAt(board.count, person) ? 1 : 0;
  }
  // Kunnen er meer personen in de rij staan, en is er niemand die alleen daar kan staan, dan valt er niets weg.
  if (canStandHere > 1 && onlyHere === 0) {
    return undefined;
  }
  const strikes: Strikes = [];
  let any = false;
  for (let person = 0; person < board.personCount; person++) {
    const noOtherCanStandHere = canStandHere - (inLine(person) > 0 ? 1 : 0) === 0;
    const anotherIsOnlyHere = onlyHere - (inLine(person) === intAt(board.count, person) ? 1 : 0) > 0;
    const struck =
      noOtherCanStandHere || anotherIsOnlyHere
        ? board.cellsOf(person).filter((cell) => (lineOf(cell) === line ? anotherIsOnlyHere : noOtherCanStandHere))
        : [];
    any ||= struck.length > 0;
    strikes.push(struck);
  }
  return any ? strikes : undefined;
}

function requireCount(value: number, name: string): void {
  if (!Number.isInteger(value) || value < 0) {
    throw new RangeError(`${name} moet een geheel getal van 0 of groter zijn, maar is ${value}`);
  }
}

/** De mogelijke cellen op de stand van nu, per persoon, op rij en dan kolom. */
function candidatesOf(board: Candidates): Cell[][] {
  return Array.from({ length: board.personCount }, (_, person) => board.cellsOf(person).map((cell): Cell => [...at(board.cells, cell)]));
}

/** L-7: de plaatsing als elke persoon precies één mogelijke cel heeft en ze aan R-PLACE, R-KILL en alle clues voldoet. */
function solutionOf(puzzle: Puzzle, board: Candidates): Solution | undefined {
  if (!board.count.every((count) => count === 1)) {
    return undefined;
  }
  const placements = Object.fromEntries(
    puzzle.persons.map(({ name }, person): [string, Cell] => [name, [...at(board.cells, at(board.cellsOf(person), 0))]]),
  );
  const found: Solution = { formatVersion: 1, placements };
  const valid =
    validateSolution(puzzle, found).length === 0 && holdsKillRule(puzzle, found) && failingClues(puzzle, found).length === 0;
  return valid ? found : undefined;
}

/** De denkstappen met clues die de solver bekijkt. */
interface ClueStepLevels {
  /** De denkstappen met precies `size` clues, lexicografisch. */
  level: (size: number) => Combination[];
  /** Wat een denkstap op de stand van nu wegstreept, of `undefined` als hij niets wegstreept. */
  strikesOf: (combination: Combination) => Strikes | undefined;
}

function clueStepLevels(clueSteps: ClueSteps): ClueStepLevels {
  const board = clueSteps.candidates;

  // Per aantal clues, pas gemaakt als de solver zo ver komt.
  const levels: Combination[][] = [];
  const level = (size: number): Combination[] => {
    while (levels.length < size) {
      levels.push(
        combinationsOf(clueSteps.clues.length, levels.length + 1).map((clues) => {
          const chosen = clues.map((index) => at(clueSteps.clues, index));
          return {
            clues,
            named: [...new Set(chosen.flatMap((clue) => clue.named))],
            counts: chosen.some((clue) => clue.traits.counts !== "none"),
            idleAt: -1,
          };
        }),
      );
    }
    return at(levels, size - 1);
  };

  /*
   * Versnelling: een denkstap met clues die niets wegstreepte, wordt pas opnieuw bekeken als
   * er iets is veranderd waar hij van afhangt. Zelfde uitkomst: wat de stap wegstreept, hangt
   * alleen af van de mogelijke cellen van zijn genoemde personen en, als een van zijn clues
   * personen in een kamer telt, van de kamers waarin de anderen nog een mogelijke cel hebben
   * (zie clue-step.ts). De versies lopen alleen op, dus een gelijke som betekent dat geen van
   * die dingen is veranderd; dan streept de stap nog steeds niets weg. (Van de anderen telt
   * ook dat ze nog een cel hebben; heeft iemand er geen, dan komt de solver hier niet.)
   */
  const strikesOf = (combination: Combination): Strikes | undefined => {
    let version = combination.counts ? board.roomsVersion : 0;
    for (const person of combination.named) {
      version += at(board.version, person);
    }
    if (combination.idleAt === version) {
      return undefined;
    }
    const strikes = clueSteps.strikes(combination.clues);
    if (strikes === undefined) {
      combination.idleAt = version;
    }
    return strikes;
  };

  return { level, strikesOf };
}

/**
 * Lost `puzzle` op met de denkstappen van §6.2 en hoogstens `k` clues per denkstap (L-8).
 *
 * De solver zet steeds de goedkoopste denkstap die iets wegstreept (besluit V51): eerst een
 * rij of kolom, dan één clue, dan twee, enzovoort, en na elke stap begint hij weer bij de
 * rijen. Bij gelijke kosten is de volgorde vast: rijen vóór kolommen op oplopend nummer, en
 * clues in de volgorde van de puzzel (per persoon zijn clues, daarna de globale clues), met
 * combinaties lexicografisch. Zo is de log deterministisch. De eindstand hangt niet van de
 * volgorde af (L-6).
 *
 * Is `k` geen geheel getal van 0 of groter, dan volgt een `RangeError`. Een `k` groter dan
 * het aantal clues werkt als dat aantal.
 */
export function solve(puzzle: Puzzle, k: number): SolveResult {
  requireCount(k, "k");
  const board = new Candidates(puzzle);
  const clueSteps = new ClueSteps(puzzle, board);
  const names = puzzle.persons.map((person) => person.name);
  const maxClues = Math.min(k, clueSteps.clues.length);
  const steps: SolveStep[] = [];

  const struckOf = (strikes: Strikes): Strike[] =>
    strikes.flatMap((cells, person) =>
      cells.length === 0 ? [] : [{ person: at(names, person), cells: cells.map((cell): Cell => [...at(board.cells, cell)]) }],
    );

  const { level, strikesOf } = clueStepLevels(clueSteps);

  /** De goedkoopste denkstap die op de huidige stand iets wegstreept, toegepast en gelogd. */
  const stepOnce = (): boolean => {
    for (const kind of ["row", "column"] as const) {
      for (let index = 0; index < board.size; index++) {
        const strikes = lineStrikes(board, kind, index);
        if (strikes !== undefined) {
          steps.push({ kind, index, struck: struckOf(strikes) });
          board.apply(strikes);
          return true;
        }
      }
    }
    /*
     * Versnelling: heeft iemand geen mogelijke cel meer, dan hoeven de clues niet meer bekeken
     * te worden. Zelfde uitkomst: voor zo iemand valt in de rijstap elke rij af voor alle
     * anderen (L-5, besluit V49). Streept geen rijstap meer iets weg, dan heeft dus niemand
     * nog een mogelijke cel en valt er ook met clues niets meer weg te strepen (L-10).
     */
    if (board.count.includes(0)) {
      return false;
    }
    for (let size = 1; size <= maxClues; size++) {
      for (const combination of level(size)) {
        const strikes = strikesOf(combination);
        if (strikes === undefined) {
          continue;
        }
        steps.push({
          kind: "clues",
          clues: combination.clues.map((index) => ({ ...at(clueSteps.clues, index).ref })),
          struck: struckOf(strikes),
        });
        board.apply(strikes);
        return true;
      }
    }
    return false;
  };

  /*
   * Versnelling: zodra de puzzel is opgelost (L-7), stopt de solver zonder de overige
   * denkstappen nog te bekijken. Zelfde uitkomst: een plaatsing die aan R-PLACE, R-KILL en
   * alle clues voldoet, steunt in elke denkstap de cel van iedere persoon (L-9), en iedereen
   * heeft alleen nog die cel. Geen denkstap streept dus nog iets weg.
   */
  let found = solutionOf(puzzle, board);
  while (found === undefined && stepOnce()) {
    found = solutionOf(puzzle, board);
  }

  const candidates = candidatesOf(board);
  return found === undefined ? { solved: false, candidates, steps } : { solved: true, candidates, solution: found, steps };
}

/** Zet de denkstappen met een rij of kolom (L-5) op `board` tot geen ervan nog iets wegstreept. */
export function applyLines(board: Candidates): void {
  for (let struck = true; struck; ) {
    struck = false;
    for (const kind of ["row", "column"] as const) {
      for (let index = 0; index < board.size; index++) {
        const strikes = lineStrikes(board, kind, index);
        if (strikes !== undefined) {
          board.apply(strikes);
          struck = true;
        }
      }
    }
  }
}

/**
 * De eindstand van de denkstappen met hoogstens `k` clues (L-6), en of ze de puzzel oplossen (L-7):
 * hetzelfde als `solve(puzzle, k)`, zonder stappenlog. `clueSteps` staat op de beginstand (L-1) en
 * daarna op de eindstand.
 *
 * Versnelling: na een denkstap die iets wegstreept, begint deze functie niet weer bij de
 * goedkoopste, zoals `solve` voor zijn log doet (L-8), maar gaat ze verder met de volgende. Zelfde
 * uitkomst: ze stopt pas als geen denkstap nog iets wegstreept, en die stand hangt niet van de
 * volgorde af (L-6). Is de puzzel opgelost (L-9) of heeft na de rijen en kolommen iemand geen cel meer
 * (L-10), dan is dat ook zo'n stand; `solve` legt uit waarom.
 */
export function endState(puzzle: Puzzle, clueSteps: ClueSteps, k: number): Pick<SolveResult, "solved" | "candidates"> {
  const board = clueSteps.candidates;
  const maxClues = Math.min(k, clueSteps.clues.length);
  const { level, strikesOf } = clueStepLevels(clueSteps);
  const finished = (): boolean => board.count.includes(0) || solutionOf(puzzle, board) !== undefined;

  applyLines(board);
  let size = 1;
  while (size <= maxClues && !finished()) {
    let struck = false;
    for (const combination of level(size)) {
      const strikes = strikesOf(combination);
      if (strikes !== undefined) {
        board.apply(strikes);
        applyLines(board);
        struck = true;
        if (finished()) {
          break;
        }
      }
    }
    size = struck ? 1 : size + 1;
  }
  return { solved: solutionOf(puzzle, board) !== undefined, candidates: candidatesOf(board) };
}

/**
 * D-2: de kleinste `k` van 0 tot en met `maxK` waarmee `solve` de puzzel oplost, of
 * `undefined` als dat met `maxK` niet lukt. `result` is de run van `solve` bij die `k`, of
 * bij `maxK` als `k` `undefined` is. Is `maxK` geen geheel getal van 0 of groter, dan volgt
 * een `RangeError`.
 *
 * Versnelling: één run met `maxK` in plaats van een run per `k`. Zelfde uitkomst: de solver
 * zet steeds de goedkoopste denkstap (L-8, besluit V51). Een run met een kleinere `k` zet
 * dus precies dezelfde stappen, tot het punt waar de run met `maxK` voor het eerst een stap
 * met meer dan `k` clues nodig heeft; daar loopt hij vast, want een opgeloste puzzel heeft
 * geen stap meer nodig. Lost de run met `maxK` de puzzel op, dan is het grootste aantal clues
 * in één stap van zijn log daarom de kleinste `k` (L-8, D-2), en is zijn log ook de log van
 * `solve` met die `k`. Lost hij hem niet op, dan doet een kleinere `k` dat ook niet (L-6).
 */
export function smallestK(puzzle: Puzzle, maxK: number): { k: number | undefined; result: SolveResult } {
  requireCount(maxK, "maxK");
  const result = solve(puzzle, maxK);
  if (!result.solved) {
    return { k: undefined, result };
  }
  const k = Math.max(0, ...result.steps.map((step) => (step.kind === "clues" ? step.clues.length : 0)));
  return { k, result };
}
