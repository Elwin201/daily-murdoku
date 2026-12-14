import type { GlobalClue, SuspectClue } from "../model/clue.js";
import type { Cell, Person, Puzzle } from "../model/puzzle.js";
import type { Solution } from "../model/solution.js";
import { isBeside, isRoomCorner, objectTypeAt, orthNeighbours, roomAt, stepsInDirection } from "./geometry.js";

/*
 * De clue-predicaten (spec §4.2) en de moordregel (R-KILL-1, R-KILL-2): wat een clue
 * betekent in een oplossing. Generator, solver en verifier delen deze ene, apart geteste
 * betekenis (S-2).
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

/**
 * Is de globale clue `clue` waar in `solution`? De ontkende vorm (`negated: true`) van
 * G-COUNT-ROOM en G-EMPTY-ROOM is de logische negatie van het predicaat (R-CLUE-4);
 * G-NO-EMPTY heeft geen ontkende vorm.
 *
 * Gaat net als `holds` uit van een gevalideerde puzzel en oplossing en valideert zelf niets.
 * Een kamer telt de personen van de puzzel, het slachtoffer ook; heeft een van hen geen
 * cel in de oplossing, dan geeft dat een fout.
 */
export function holdsGlobal(clue: GlobalClue, puzzle: Puzzle, solution: Solution): boolean {
  switch (clue.type) {
    case "G-COUNT-ROOM":
      return (countInRoom(clue.room, puzzle, solution) === clue.k) !== (clue.negated === true);
    case "G-EMPTY-ROOM":
      return (countInRoom(clue.room, puzzle, solution) === 0) !== (clue.negated === true);
    case "G-NO-EMPTY":
      return puzzle.rooms.every((room) => countInRoom(room.id, puzzle, solution) >= 1);
  }
}

/**
 * R-KILL-1, de enige clue van het slachtoffer (R-CLUE-0): bevat de kamer van het slachtoffer
 * precies twee personen, het slachtoffer en één verdachte? Andere kamers tellen niet mee
 * (R-KILL-3). Dezelfde aannames en fouten als `killer`.
 */
export function holdsKillRule(puzzle: Puzzle, solution: Solution): boolean {
  return killer(puzzle, solution) !== null;
}

/**
 * R-KILL-2: de naam van de moordenaar, de ene verdachte die met het slachtoffer in een kamer
 * staat. Geldt R-KILL-1 niet in `solution` (het slachtoffer staat alleen, of met meer dan
 * één ander), dan is er geen moordenaar en is het resultaat `null`.
 *
 * Gaat uit van een gevalideerde puzzel (precies één slachtoffer, R-PERS-1) en oplossing.
 * Een puzzel zonder slachtoffer en een persoon zonder cel in de oplossing geven een fout.
 */
export function killer(puzzle: Puzzle, solution: Solution): string | null {
  const victim = puzzle.persons.find((person) => person.role === "victim");
  if (victim === undefined) {
    throw new Error("de puzzel heeft geen slachtoffer");
  }
  const [other, ...rest] = roommates(victim.name, puzzle, solution);
  return other !== undefined && rest.length === 0 ? other.name : null;
}

/** `#personen in K`: hoeveel personen van de puzzel in de kamer met id `room` staan. Het slachtoffer telt mee. */
function countInRoom(room: string, puzzle: Puzzle, solution: Solution): number {
  return puzzle.persons.filter((person) => roomAt(puzzle, cellOf(person.name, solution)) === room).length;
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
