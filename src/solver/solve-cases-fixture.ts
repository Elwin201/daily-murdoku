import type { ClueRef } from "../clues/failing-clues.js";
import { isOccupiable } from "../model/catalog.js";
import type { Cell, Puzzle } from "../model/puzzle.js";
import { randomPuzzle } from "./random-puzzles-fixture.js";
import type { SolveStep } from "./solve.js";

/*
 * Gedeelde hulp voor de tests van de deductie-solver: de willekeurige puzzels met een vaste
 * seed, en wat nodig is om een stappenlog na te spelen (L-8). Alleen voor tests.
 */

/** Een puzzel met een naam voor in de foutmelding. */
export interface Case {
  name: string;
  puzzle: Puzzle;
}

/** Willekeurige puzzels met een vaste seed: 40 van 2×2, 300 van 3×3 en 400 van 4×4. */
export function randomCases(): Case[] {
  const counts: Array<[size: number, count: number]> = [
    [2, 40],
    [3, 300],
    [4, 400],
  ];
  return counts.flatMap(([size, count]) =>
    Array.from({ length: count }, (_, seed): Case => ({ name: `willekeurig ${size}×${size} #${seed}`, puzzle: randomPuzzle(seed, size) })),
  );
}

/** Alle clues in de volgorde van de puzzel: per persoon zijn clues, daarna de globale clues. */
export function clueRefs(puzzle: Puzzle): ClueRef[] {
  return [
    ...puzzle.persons.flatMap((person) => person.clues.map((_, index): ClueRef => ({ scope: "person", person: person.name, index }))),
    ...puzzle.globalClues.map((_, index): ClueRef => ({ scope: "global", index })),
  ];
}

/** L-1: de cellen zonder blokkerend object, op rij en dan kolom. */
export function startCells(puzzle: Puzzle): Cell[] {
  const blocked = new Set(
    puzzle.objects.filter((object) => !isOccupiable(object.type)).flatMap((object) => object.cells.map(String)),
  );
  const cells: Cell[] = [];
  for (let r = 0; r < puzzle.size; r++) {
    for (let c = 0; c < puzzle.size; c++) {
      if (!blocked.has(String([r, c]))) {
        cells.push([r, c]);
      }
    }
  }
  return cells;
}

/** De stand na een stap: per persoon de cellen zonder wat de stap wegstreept. */
export function afterStep(puzzle: Puzzle, state: Cell[][], step: SolveStep): Cell[][] {
  return state.map((cells, index) => {
    const strike = step.struck.find((candidate) => candidate.person === puzzle.persons[index]?.name);
    const struck = new Set((strike?.cells ?? []).map(String));
    return cells.filter((cell) => !struck.has(String(cell)));
  });
}
