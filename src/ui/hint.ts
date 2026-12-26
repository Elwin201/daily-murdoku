import type { ClueRef } from "../clues/failing-clues.js";
import type { Cell, Difficulty, Puzzle } from "../model/puzzle.js";
import { solve, type SolveStep } from "../solver/solve.js";
import { cellKey } from "./board.js";
import { clueSentence } from "./clue-sentence.js";

/*
 * De hint van het speelscherm (spec §9.4, UI-HINT, besluiten V84 en V86), als pure functies
 * zonder DOM:
 *
 * - `hintK`: de `k` van de graad (D-3, D-6); een graad zonder `k` heeft geen hint.
 * - `hintSteps`: de stappenlog van de solver met die `k` vanaf de beginstand (L-1, L-8). Van het
 *   resultaat van de solver gebruikt de hint alleen deze log; de plaatsing van L-7 komt nooit
 *   op het scherm (G-4).
 * - `firstUnprocessedStep`: de eerste stap van de log die nog niet op het bord verwerkt is.
 * - `hintText`: de melding bij die stap, uit de teksttabel van UI-HINT.
 *
 * Deze code draait in de browser: ze importeert alleen uit src/ui/, src/model/, de
 * clue-predicaten en de solver (besluit V84), en gebruikt geen DOM en geen Node-module.
 */

/** UI-HINT: de melding als elke stap van de stappenlog verwerkt is. */
export const NO_NEW_HINT = "Er is geen nieuwe hint.";

/** UI-HINT: het begin van elke melding die een stap noemt. */
const HINT_PREFIX = "Hint: ";

/**
 * UI-HINT: het aantal clues per denkstap waarmee de hint rekent: 2 bij `makkelijk` (D-3) en 3 bij
 * `gemiddeld` (D-6). Bij elke andere graad is er geen hint, en dus geen knop: hints bij
 * `moeilijk` wachten op D-4.
 */
export function hintK(difficulty: Difficulty): number | undefined {
  switch (difficulty) {
    case "makkelijk":
      return 2;
    case "gemiddeld":
      return 3;
    default:
      return undefined;
  }
}

/** Wat de hint van het bord gebruikt: de plaatsingen en de doorstrepingen (als `cellKey`), verder niets. */
export interface HintBoard {
  readonly placements: ReadonlyMap<string, Cell>;
  readonly crossed: ReadonlySet<string>;
}

/**
 * UI-HINT: de stappenlog van de solver met de `k` van de graad (`hintK`) vanaf de beginstand
 * (L-1, L-8). Een graad zonder `k` geeft een fout: zo'n puzzel heeft geen hint-knop.
 */
export function hintSteps(puzzle: Puzzle): readonly SolveStep[] {
  const k = hintK(puzzle.difficulty);
  if (k === undefined) throw new Error(`een puzzel met graad ${JSON.stringify(puzzle.difficulty)} heeft geen hint`);
  return solve(puzzle, k).steps;
}

/**
 * UI-HINT: is het paar `(person, cell)` verwerkt op het bord? Dat is zo als `person` niet op
 * `cell` staat en (1) `person` op een andere cel staat, (2) `cell` doorgestreept is, of (3) een
 * ander op `cell` staat, of in de rij of de kolom van `cell` (UI-DIM).
 */
function isProcessed(board: HintBoard, person: string, [row, col]: Cell): boolean {
  const own = board.placements.get(person);
  if (own !== undefined) return own[0] !== row || own[1] !== col;
  if (board.crossed.has(cellKey([row, col]))) return true;
  for (const [other, [r, c]] of board.placements) {
    if (other !== person && (r === row || c === col)) return true;
  }
  return false;
}

/**
 * UI-HINT: de eerste stap van `steps` die niet verwerkt is op het bord, of `undefined` als elke
 * stap verwerkt is. Een stap is verwerkt als elk paar van persoon en cel dat hij wegstreept
 * verwerkt is. Alleen de plaatsingen en de doorstrepingen tellen; `steps` en `board` blijven
 * zoals ze zijn.
 */
export function firstUnprocessedStep(steps: readonly SolveStep[], board: HintBoard): SolveStep | undefined {
  return steps.find((step) => !step.struck.every(({ person, cells }) => cells.every((cell) => isProcessed(board, person, cell))));
}

/**
 * UI-HINT: "de clue "{zin}" {plaats}": de zin volgens §4.3 (T-1), precies zoals in het dossier,
 * en "bij {naam}" voor een clue van een persoon of "onder Algemeen" voor een globale clue
 * (UI-GLOBAL). Een clue die de puzzel niet heeft, geeft een fout.
 */
function cluePhrase(puzzle: Puzzle, ref: ClueRef): string {
  if (ref.scope === "global") {
    const clue = puzzle.globalClues[ref.index];
    if (clue === undefined) throw new Error(`de puzzel heeft geen globale clue op plaats ${ref.index}`);
    return `de clue "${clueSentence(clue, null, puzzle)}" onder Algemeen`;
  }
  const clue = puzzle.persons.find((person) => person.name === ref.person)?.clues[ref.index];
  if (clue === undefined) throw new Error(`${JSON.stringify(ref.person)} heeft geen clue op plaats ${ref.index}`);
  return `de clue "${clueSentence(clue, ref.person, puzzle)}" bij ${ref.person}`;
}

/**
 * UI-HINT: de melding bij `step`, uit de teksttabel van UI-HINT; zonder stap "Er is geen nieuwe
 * hint.". Rij- en kolomnummers zijn 1-gebaseerd (UI-COORD). Een stap met meer dan drie clues of
 * zonder clue staat niet in de tabel en geeft een fout: met de `k` van `hintK` komt die niet
 * voor.
 */
export function hintText(puzzle: Puzzle, step: SolveStep | undefined): string {
  if (step === undefined) return NO_NEW_HINT;
  switch (step.kind) {
    case "row":
      return `${HINT_PREFIX}in rij ${step.index + 1} staat precies één persoon.`;
    case "column":
      return `${HINT_PREFIX}in kolom ${step.index + 1} staat precies één persoon.`;
    case "clues": {
      const [first, second, third, ...rest] = step.clues.map((ref) => cluePhrase(puzzle, ref));
      if (first === undefined || rest.length > 0) {
        throw new Error(`een hint noemt één, twee of drie clues, maar deze stap heeft er ${step.clues.length}`);
      }
      if (second === undefined) return `${HINT_PREFIX}kijk naar ${first}.`;
      if (third === undefined) return `${HINT_PREFIX}combineer ${first} met ${second}.`;
      return `${HINT_PREFIX}combineer ${first}, ${second} en ${third}.`;
    }
  }
}

/** UI-MESSAGE: is deze melding een hint? Een hint verdwijnt niet vanzelf na de vaste duur (UI-HINT). */
export function isHint(message: string | null): boolean {
  return message !== null && (message === NO_NEW_HINT || message.startsWith(HINT_PREFIX));
}
