import { FORMAT_VERSION, type ParseResult, type ValidationError } from "./format.js";
import type { Cell, Puzzle } from "./puzzle.js";

/** Het oplossingsformaat, versie 1 (G-4): per persoonsnaam de cel waar die persoon staat. */
export interface Solution {
  formatVersion: typeof FORMAT_VERSION;
  placements: Record<string, Cell>;
}

export function parseSolution(json: string): ParseResult<Solution> {
  return { ok: false, errors: [] };
}

export function serializeSolution(solution: Solution): string {
  return "";
}

export function validateSolution(puzzle: Puzzle, solution: Solution): ValidationError[] {
  return [];
}
