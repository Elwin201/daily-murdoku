import { isObjectType, isOccupiable } from "./catalog.js";
import { CLUE_PARAMETERS, DIRECTIONS, isClueType, type ClueType, type UncheckedClue } from "./clue.js";
import type { ValidationError } from "./format.js";
import { GENDERS, type Person, type Puzzle } from "./puzzle.js";

/**
 * Structurele validatie van de clues van een puzzel: V-CLUE-WELLFORMED.
 *
 * De validatie kent de oplossing niet. Of een clue waar is (V-CLUE-TRUE) of op dit
 * bord te vervullen (V-SOLVABLE, besluit V14), valt hier dus buiten.
 *
 * Meldt alle fouten: één per clue en per regel die de clue schendt.
 */
export function clueErrors(puzzle: Puzzle): ValidationError[] {
  const errors: ValidationError[] = [];
  puzzle.persons.forEach((person, index) => {
    const where = `persons[${index}] (${person.name})`;
    person.clues.forEach((clue, clueIndex) => {
      errors.push(...singleClueErrors(puzzle, clue, `${where}.clues[${clueIndex}]`, person));
    });
  });
  puzzle.globalClues.forEach((clue, index) => {
    errors.push(...singleClueErrors(puzzle, clue, `globalClues[${index}]`, undefined));
  });
  return errors;
}

/** De fouten van één clue. `owner` is de persoon bij wie hij staat; een globale clue heeft er geen. */
function singleClueErrors(
  puzzle: Puzzle,
  clue: UncheckedClue,
  path: string,
  owner: Person | undefined,
): ValidationError[] {
  const label = `${path} (${clue.type})`;
  const { type } = clue;
  if (!isClueType(type)) {
    return [wellFormedError("V-CLUE-WELLFORMED", `${label}: het type staat niet in de clue-catalogus (§4.2)`)];
  }
  return wellFormedErrors(puzzle, clue, type, label, owner);
}

function wellFormedError(rule: string, message: string): ValidationError {
  return { rule, requirement: "V-CLUE-WELLFORMED", message };
}

/**
 * V-CLUE-WELLFORMED voor een clue van een bekend type: de ontkende vorm bestaat, en elke
 * parameter is er, verwijst naar iets dat bestaat en voldoet aan R-CLUE-3, -5, -6 en -8.
 * Eén fout per parameter die niet klopt.
 */
function wellFormedErrors(
  puzzle: Puzzle,
  clue: UncheckedClue,
  type: ClueType,
  label: string,
  owner: Person | undefined,
): ValidationError[] {
  const errors: ValidationError[] = [];
  const fail = (rule: string, message: string): void => {
    errors.push(wellFormedError(rule, `${label}: ${message}`));
  };
  const negated = clue.negated === true;

  if (negated && !hasNegatedForm(type)) {
    fail("V-CLUE-WELLFORMED", "dit type heeft geen ontkende vorm");
  }

  for (const parameter of CLUE_PARAMETERS[type]) {
    const value = clue[parameter];
    const found = `${parameter} ${value === undefined ? "ontbreekt" : `is ${JSON.stringify(value)}`}`;
    switch (parameter) {
      case "room":
        if (!puzzle.rooms.some((room) => room.id === value)) {
          fail("V-CLUE-WELLFORMED", `${found}; dat is geen kamer-id uit rooms`);
        }
        break;
      case "object":
        if (!isObjectType(value)) {
          fail("V-CLUE-WELLFORMED", `${found}; dat is geen objecttype uit de catalogus (R-OBJ-CAT)`);
        } else if (type === "C-ON" && !isOccupiable(value)) {
          // De gesloten lijsten van R-CLUE-3 en R-CLUE-6 (besluit V23): C-ON met een blokkerend type.
          if (negated) {
            fail("R-CLUE-6", `niemand kan op een ${value} staan (blokkerend), dus de ontkende clue is altijd waar`);
          } else {
            fail("R-CLUE-3", `niemand kan op een ${value} staan (blokkerend), dus de clue is onvervulbaar`);
          }
        }
        break;
      case "person":
        if (!puzzle.persons.some((person) => person.name === value)) {
          fail("V-CLUE-WELLFORMED", `${found}; dat is geen naam uit persons`);
        } else if (owner !== undefined && value === owner.name) {
          fail("R-CLUE-5", `${found}; een clue mag niet naar zijn eigen persoon verwijzen`);
        }
        break;
      case "gender":
        if (!includes(GENDERS, value)) {
          fail("V-CLUE-WELLFORMED", `${found}; toegestaan: ${GENDERS.join(", ")}`);
        }
        break;
      case "direction":
        if (!includes(DIRECTIONS, value)) {
          fail("V-CLUE-WELLFORMED", `${found}; toegestaan: ${DIRECTIONS.join(", ")}`);
        }
        break;
      case "k": {
        const [min, max] = kRange(type, puzzle.size);
        if (typeof value !== "number" || !Number.isInteger(value)) {
          fail("V-CLUE-WELLFORMED", `${found}; dat is geen geheel getal`);
        } else if (value < min || value > max) {
          fail("R-CLUE-8", `${found}; het bereik bij een ${puzzle.size}×${puzzle.size}-raster is ${min} tot en met ${max}`);
        }
        break;
      }
    }
  }
  return errors;
}

/** §4.2: elk type uit de catalogus heeft een ontkende vorm, behalve G-NO-EMPTY. De moordregel heeft er ook geen. */
function hasNegatedForm(type: ClueType): boolean {
  return type !== "G-NO-EMPTY" && type !== "R-KILL-1";
}

/** R-CLUE-8: het bereik `[min, max]` van `k` voor dit type op een N×N-raster. */
function kRange(type: ClueType, size: number): [min: number, max: number] {
  switch (type) {
    case "C-OFFSET":
      return [1, size - 1];
    case "G-COUNT-ROOM":
      return [0, Math.max(2, size - 2)];
    default:
      // C-ROW en C-COL; de andere typen hebben geen `k`.
      return [0, size - 1];
  }
}

function includes(allowed: readonly unknown[], value: unknown): boolean {
  return allowed.includes(value);
}
