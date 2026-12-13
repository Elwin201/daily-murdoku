import type { SuspectClue } from "../model/clue.js";
import type { Cell, Puzzle } from "../model/puzzle.js";
import type { Solution } from "../model/solution.js";
import { isBeside, isRoomCorner, objectTypeAt, orthNeighbours, roomAt } from "./geometry.js";

/*
 * De clue-predicaten (spec §4.2): wat een clue betekent in een oplossing. Generator,
 * solver en verifier delen deze ene, apart geteste betekenis (S-2).
 */

/** De clue-typen over de eigen cel van de persoon: zijn kamer, object, rij, kolom en hoek. */
export type CellClueType = "C-ROOM" | "C-ON" | "C-BESIDE" | "C-ROW" | "C-COL" | "C-ROOM-CORNER";

/** Een clue van een van de typen waarvoor `holds` een predicaat heeft. */
export type CellClue = SuspectClue & { type: CellClueType };

/**
 * Is `clue` waar in `solution` voor de persoon met de naam `owner`, bij wie de clue hoort?
 * De ontkende vorm (`negated: true`) is de logische negatie van het predicaat (R-CLUE-4).
 *
 * Gaat uit van een puzzel en een oplossing die door `validatePuzzle` en `validateSolution`
 * zijn gekomen en valideert zelf niets. Alleen een `owner` zonder cel in de oplossing geeft
 * een fout, omdat er dan geen antwoord is.
 */
export function holds(clue: CellClue, owner: string, puzzle: Puzzle, solution: Solution): boolean {
  const predicate = holdsUnnegated(clue, owner, puzzle, solution);
  return clue.negated === true ? !predicate : predicate;
}

/** Het formele predicaat van de clue uit §4.2, zonder `negated`. */
function holdsUnnegated(clue: CellClue, owner: string, puzzle: Puzzle, solution: Solution): boolean {
  const cell = cellOf(owner, solution);
  switch (clue.type) {
    case "C-ROOM":
      return roomAt(puzzle, cell) === clue.room;
    case "C-ON":
      return objectTypeAt(puzzle, cell) === clue.object;
    case "C-BESIDE":
      return orthNeighbours(cell).some(
        (neighbour) => isBeside(puzzle, cell, neighbour) && objectTypeAt(puzzle, neighbour) === clue.object,
      );
    case "C-ROW":
      return cell[0] === clue.k;
    case "C-COL":
      return cell[1] === clue.k;
    case "C-ROOM-CORNER":
      return isRoomCorner(puzzle, cell);
  }
}

/** `cel(p)`: de cel van de persoon in de oplossing. */
function cellOf(person: string, solution: Solution): Cell {
  // Object.hasOwn: een naam als "constructor" staat op het prototype, maar is geen plaatsing.
  const cell = Object.hasOwn(solution.placements, person) ? solution.placements[person] : undefined;
  if (cell === undefined) {
    throw new Error(`persoon ${JSON.stringify(person)} heeft geen cel in de oplossing`);
  }
  return cell;
}
