import { readFileSync } from "node:fs";
import { parsePuzzle, type Cell, type Puzzle } from "../model/puzzle.js";
import type { Solution } from "../model/solution.js";

/*
 * Leest `src/fixtures/denkstappen/uitkomsten.json`: de uitkomsten van een letterlijke
 * uitvoering van spec §6.2 die de tester buiten de repo schreef. Alleen voor tests. Wat erin
 * staat, beschrijft het veld `_uitleg` van dat bestand.
 *
 * `tsc` kopieert de fixture niet naar `dist/`, dus het pad loopt vanuit `dist/solver/` terug
 * naar `src/`.
 */
const FILE = new URL("../../src/fixtures/denkstappen/uitkomsten.json", import.meta.url);

/** De waarden van `k` waarvoor het orakel een uitkomst heeft. */
export const ORACLE_KS = [0, 1, 2, 3] as const;
export type OracleK = (typeof ORACLE_KS)[number];

/** De eindstand van de denkstappen bij één `k`: de mogelijke cellen per persoonsnaam, op rij en dan kolom. */
export interface ExpectedOutcome {
  solved: boolean;
  candidates: Record<string, Cell[]>;
}

/** Een handgemaakt ontwerp: de puzzel, al zijn oplossingen en de eindstand per `k`. */
export interface Design {
  name: string;
  puzzle: Puzzle;
  /** Alle plaatsingen die voldoen aan R-PLACE, R-KILL en alle clues. */
  solutions: Solution[];
  expected: Record<OracleK, ExpectedOutcome>;
}

export interface Uitkomsten {
  designs: Design[];
  /** Per naam van een golden fixture de eindstand per `k`. */
  golden: Record<string, Record<OracleK, ExpectedOutcome>>;
  /** Een zwaar geval zonder vastgelegde eindstand: geldig, niet uniek, met één bekende plaatsing. */
  perf: { puzzle: Puzzle; knownSolution: Solution };
}

type RawExpected = Record<`k${OracleK}`, ExpectedOutcome>;
interface RawUitkomsten {
  designs: Record<string, { puzzle: unknown; solutionsBruteForce: Array<Record<string, Cell>>; expected: RawExpected }>;
  golden: Record<string, RawExpected>;
  perf: { puzzle: unknown; knownSolution: Record<string, Cell> };
}

/** Leest het bestand opnieuw, zodat elke aanroeper zijn eigen puzzels krijgt. */
export function loadUitkomsten(): Uitkomsten {
  const raw = JSON.parse(readFileSync(FILE, "utf8")) as RawUitkomsten;
  return {
    designs: Object.entries(raw.designs).map(([name, design]) => ({
      name,
      puzzle: puzzleOf(design.puzzle, name),
      solutions: design.solutionsBruteForce.map(solutionOf),
      expected: expectedOf(design.expected),
    })),
    golden: Object.fromEntries(Object.entries(raw.golden).map(([name, expected]) => [name, expectedOf(expected)])),
    perf: { puzzle: puzzleOf(raw.perf.puzzle, "perf"), knownSolution: solutionOf(raw.perf.knownSolution) },
  };
}

function puzzleOf(raw: unknown, name: string): Puzzle {
  const result = parsePuzzle(JSON.stringify(raw));
  if (!result.ok) {
    throw new Error(`uitkomsten.json, ${name}: ${result.errors.map((error) => error.message).join("; ")}`);
  }
  return result.value;
}

function solutionOf(placements: Record<string, Cell>): Solution {
  return { formatVersion: 1, placements };
}

function expectedOf(raw: RawExpected): Record<OracleK, ExpectedOutcome> {
  return { 0: raw.k0, 1: raw.k1, 2: raw.k2, 3: raw.k3 };
}
