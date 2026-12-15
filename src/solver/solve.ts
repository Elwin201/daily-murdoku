import type { ClueRef } from "../clues/failing-clues.js";
import type { Cell, Puzzle } from "../model/puzzle.js";
import type { Solution } from "../model/solution.js";

/*
 * De deductie-solver (spec §6.2, L-1 tot en met L-11). Dit is alleen de vorm uit de story
 * (#46); de tests in dit commit leggen het gedrag vast en falen tot de solver er is.
 */

/** De cellen die één denkstap voor één persoon wegstreept: op rij en dan kolom, nooit leeg. */
export interface Strike {
  person: string;
  cells: Cell[];
}

/** Eén stap van de stappenlog (L-8): één keer één denkstap, met wat hij wegstreept. */
export type SolveStep =
  | { kind: "clues"; clues: ClueRef[]; struck: Strike[] }
  | { kind: "row"; index: number; struck: Strike[] }
  | { kind: "column"; index: number; struck: Strike[] };

export interface SolveResult {
  solved: boolean;
  candidates: Cell[][];
  solution?: Solution;
  steps: SolveStep[];
}

export function solve(_puzzle: Puzzle, _k: number): SolveResult {
  throw new Error("niet geïmplementeerd");
}

export function smallestK(_puzzle: Puzzle, _maxK: number): { k: number | undefined; result: SolveResult } {
  throw new Error("niet geïmplementeerd");
}
