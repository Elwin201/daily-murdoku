import type { ObjectType } from "./catalog.js";
import { FORMAT_VERSION, type ParseResult } from "./format.js";

/** Een cel als `[r, c]`, 0-gebaseerd; rij 0 is de bovenste rij (R-GRID-3). */
export type Cell = [row: number, col: number];

/** D-1. */
export type Difficulty = "makkelijk" | "gemiddeld" | "moeilijk";

export interface Room {
  id: string;
  name: string;
}

/** Eén objectinstantie met de lijst van haar cellen (R-OBJ-3, besluit V24). */
export interface PuzzleObject {
  type: ObjectType;
  cells: Cell[];
}

export interface Person {
  name: string;
  gender: "m" | "v";
  role: "victim" | "suspect";
}

/** Het puzzelformaat, versie 1 (G-4). Clues komen erbij in story 1b. */
export interface Puzzle {
  formatVersion: typeof FORMAT_VERSION;
  size: number;
  difficulty: Difficulty;
  rooms: Room[];
  /** `roomGrid[r][c]` is het id van de kamer van cel `(r, c)`. */
  roomGrid: string[][];
  objects: PuzzleObject[];
  persons: Person[];
}

export function parsePuzzle(json: string): ParseResult<Puzzle> {
  return { ok: false, errors: [] };
}

export function serializePuzzle(puzzle: Puzzle): string {
  return "";
}
