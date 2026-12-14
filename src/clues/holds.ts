import type { SuspectClue } from "../model/clue.js";
import type { Cell, Person, Puzzle } from "../model/puzzle.js";
import type { Solution } from "../model/solution.js";
import { isBeside, isRoomCorner, objectTypeAt, orthNeighbours, roomAt, stepsInDirection } from "./geometry.js";

/*
 * De clue-predicaten (spec §4.2): wat een clue betekent in een oplossing. Generator,
 * solver en verifier delen deze ene, apart geteste betekenis (S-2).
 */

/** De clue-typen over de eigen cel van de persoon: zijn kamer, object, rij, kolom en hoek. */
export type CellClueType = "C-ROOM" | "C-ON" | "C-BESIDE" | "C-ROW" | "C-COL" | "C-ROOM-CORNER";

/** Een clue over de eigen cel van de persoon. */
export type CellClue = SuspectClue & { type: CellClueType };

/**
 * Is `clue` waar in `solution` voor de persoon met de naam `owner`, bij wie de clue hoort?
 * De ontkende vorm (`negated: true`) is de logische negatie van het predicaat (R-CLUE-4).
 *
 * Gaat uit van een puzzel en een oplossing die door `validatePuzzle` en `validateSolution`
 * zijn gekomen en valideert zelf niets; ook R-CLUE-5 en R-CLUE-9 controleert hij niet.
 * Alleen een persoon zonder cel in de oplossing geeft een fout, en alleen als het predicaat
 * die cel leest:
 * - de `owner` en de persoon die de clue noemt (`person`): altijd;
 * - elke andere persoon van de puzzel: bij C-ALONE en C-WITH-GENDER altijd, bij C-ALONE-WITH
 *   alleen als `owner` en `person` in dezelfde kamer staan. Staan zij in verschillende
 *   kamers, dan is C-ALONE-WITH onwaar (ontkend waar) zonder dat de kamer wordt geteld, ook
 *   als een andere persoon geen cel heeft.
 * De overige clue-typen lezen de cellen van de andere personen niet.
 */
export function holds(clue: SuspectClue, owner: string, puzzle: Puzzle, solution: Solution): boolean {
  const predicate = holdsUnnegated(clue, owner, puzzle, solution);
  return clue.negated === true ? !predicate : predicate;
}

/** Het formele predicaat van de clue uit §4.2, zonder `negated`. */
function holdsUnnegated(clue: SuspectClue, owner: string, puzzle: Puzzle, solution: Solution): boolean {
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
    case "C-ALONE":
      return roommates(owner, puzzle, solution).length === 0;
    case "C-WITH":
      return inSameRoom(owner, clue.person, puzzle, solution);
    case "C-ALONE-WITH":
      return inSameRoom(owner, clue.person, puzzle, solution) && roommates(owner, puzzle, solution).length === 1;
    case "C-WITH-GENDER":
      return roommates(owner, puzzle, solution).some((roommate) => roommate.gender === clue.gender);
    case "C-DIR":
      return stepsInDirection(clue.direction, cell, cellOf(clue.person, solution)) > 0;
    case "C-OFFSET": {
      // |rij(p) − rij(q)| = k met de juiste richting: het aantal stappen is positief en precies k.
      const steps = stepsInDirection(clue.direction, cell, cellOf(clue.person, solution));
      return steps > 0 && steps === clue.k;
    }
  }
}

/** §4.1 samen met: `room(p) = room(q)`. */
function inSameRoom(p: string, q: string, puzzle: Puzzle, solution: Solution): boolean {
  return roomAt(puzzle, cellOf(p, solution)) === roomAt(puzzle, cellOf(q, solution));
}

/**
 * De andere personen van de puzzel in `room(p)`: elke `q ≠ p` met `room(q) = room(p)`.
 * Het slachtoffer telt mee. Met `p` erbij is dit `#personen in room(p)`: niemand betekent
 * alleen (§4.1), precies één betekent dat de kamer twee personen bevat.
 */
function roommates(p: string, puzzle: Puzzle, solution: Solution): Person[] {
  return puzzle.persons.filter((person) => person.name !== p && inSameRoom(p, person.name, puzzle, solution));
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
