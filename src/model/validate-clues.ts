import { isObjectType, isOccupiable } from "./catalog.js";
import { CLUE_PARAMETERS, DIRECTIONS, isClueType, type ClueType, type UncheckedClue } from "./clue.js";
import type { ValidationError } from "./format.js";
import { GENDERS, type Person, type Puzzle } from "./puzzle.js";

/**
 * Structurele validatie van de clues van een puzzel: V-CLUE-WELLFORMED, V-CLUE-PER-PERSON
 * en V-CLUE-NO-REVEAL.
 *
 * De validatie kent de oplossing niet. Of een clue waar is (V-CLUE-TRUE) of op dit
 * bord te vervullen (V-SOLVABLE, besluit V14), valt hier dus buiten.
 *
 * Meldt alle fouten: één per clue en per regel die de clue schendt, en voor R-CLUE-0
 * één per persoon.
 */
export function clueErrors(puzzle: Puzzle): ValidationError[] {
  const errors: ValidationError[] = [];
  puzzle.persons.forEach((person, index) => {
    const where = `persons[${index}] (${person.name})`;
    person.clues.forEach((clue, clueIndex) => {
      errors.push(...singleClueErrors(puzzle, clue, `${where}.clues[${clueIndex}]`, person));
    });
    errors.push(...clueCountErrors(person, where));
  });
  puzzle.globalClues.forEach((clue, index) => {
    errors.push(...singleClueErrors(puzzle, clue, `globalClues[${index}]`, undefined));
  });
  return errors;
}

/**
 * V-CLUE-WELLFORMED voor één losse clue, die niet in de puzzel hoeft te staan: dezelfde
 * controles als `clueErrors` op elke clue doet. `owner` is de naam van de persoon bij wie
 * de clue hoort, of `null` bij een globale clue; hij telt alleen voor R-CLUE-5.
 *
 * Waar de clue staat (V-CLUE-PER-PERSON) en of hij de moordenaar verraadt
 * (V-CLUE-NO-REVEAL), beoordeelt deze functie niet. Zo is te zien of een clue een zin
 * krijgt (T-8).
 */
export function clueWellFormedErrors(puzzle: Puzzle, clue: UncheckedClue, owner: string | null): ValidationError[] {
  const label = `clue (${clue.type})`;
  const { type } = clue;
  return isClueType(type) ? wellFormedErrors(puzzle, clue, type, label, owner ?? undefined) : [unknownTypeError(label)];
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
    return [unknownTypeError(label)];
  }
  return [
    ...wellFormedErrors(puzzle, clue, type, label, owner?.name),
    ...placeErrors(type, label, owner),
    ...revealErrors(puzzle, clue, type, label, owner),
  ];
}

function wellFormedError(rule: string, message: string): ValidationError {
  return { rule, requirement: "V-CLUE-WELLFORMED", message };
}

function unknownTypeError(label: string): ValidationError {
  return wellFormedError("V-CLUE-WELLFORMED", `${label}: het type staat niet in de clue-catalogus (§4.2)`);
}

/**
 * V-CLUE-WELLFORMED voor een clue van een bekend type: de ontkende vorm bestaat, en elke
 * parameter is er, verwijst naar iets dat bestaat en voldoet aan R-CLUE-3, -5, -6 en -8.
 * Eén fout per parameter die niet klopt. `ownerName` is de naam van de persoon bij wie de
 * clue staat (R-CLUE-5); een globale clue heeft er geen.
 */
function wellFormedErrors(
  puzzle: Puzzle,
  clue: UncheckedClue,
  type: ClueType,
  label: string,
  ownerName: string | undefined,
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
        } else if (ownerName !== undefined && value === ownerName) {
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

function perPersonError(rule: string, message: string): ValidationError {
  return { rule, requirement: "V-CLUE-PER-PERSON", message };
}

/**
 * R-CLUE-0 voor één persoon: een verdachte heeft minstens één C-clue en niet de moordregel,
 * het slachtoffer heeft precies één clue en dat is R-KILL-1. Eén fout per persoon, met alle
 * redenen. Een persoon met een ongeldige rol slaat deze controle over: die fout hoort bij R-PERS-2.
 */
function clueCountErrors(person: Person, where: string): ValidationError[] {
  const types = person.clues.map((clue: UncheckedClue) => clue.type);
  const reasons: string[] = [];
  if (person.role === "suspect") {
    if (!types.some(isSuspectClueType)) {
      reasons.push("een verdachte heeft minstens één C-clue uit de catalogus nodig");
    }
    if (types.includes("R-KILL-1")) {
      reasons.push("de moordregel R-KILL-1 is de clue van het slachtoffer");
    }
  } else if (person.role === "victim" && (types.length !== 1 || types[0] !== "R-KILL-1")) {
    reasons.push("het slachtoffer heeft precies één clue: R-KILL-1");
  }
  if (reasons.length === 0) {
    return [];
  }
  return [perPersonError("R-CLUE-0", `${where}: ${reasons.join("; ")} (gevonden: ${types.join(", ") || "geen clues"})`)];
}

/**
 * De plaats van één clue. R-CLUE-7: een C-clue staat bij een verdachte en een G-clue in
 * globalClues. De moordregel staat bij een persoon (R-CLUE-0); bij welke, controleert
 * `clueCountErrors`.
 */
function placeErrors(type: ClueType, label: string, owner: Person | undefined): ValidationError[] {
  if (isGlobalClueType(type)) {
    return owner === undefined ? [] : [perPersonError("R-CLUE-7", `${label}: een G-clue is globaal en hoort in globalClues`)];
  }
  if (isSuspectClueType(type)) {
    return owner === undefined || owner.role === "victim"
      ? [perPersonError("R-CLUE-7", `${label}: een C-clue hoort bij een verdachte`)]
      : [];
  }
  return owner === undefined
    ? [perPersonError("R-CLUE-0", `${label}: de moordregel is de clue van het slachtoffer en staat niet in globalClues`)]
    : [];
}

/** R-CLUE-7: een clue uit de catalogus met een ID dat begint met `C-` hoort bij een verdachte. */
function isSuspectClueType(type: string): boolean {
  return isClueType(type) && type.startsWith("C-");
}

/** R-CLUE-7: een clue uit de catalogus met een ID dat begint met `G-` is globaal. */
function isGlobalClueType(type: string): boolean {
  return isClueType(type) && type.startsWith("G-");
}

/**
 * V-CLUE-NO-REVEAL: een clue die de moordenaar rechtstreeks verraadt, ook in de ontkende vorm.
 * - C-WITH of C-ALONE-WITH noemt het slachtoffer (§4.2, besluit V20).
 * - R-CLUE-9: C-WITH-GENDER kan maar naar één persoon wijzen, dus mogelijk precies naar het
 *   slachtoffer: behalve `owner` zijn er minder dan twee personen van dat geslacht.
 * Een clue die al slecht gevormd is op dit punt (onbekende persoon of geslacht, of een clue
 * over de eigen persoon), krijgt alleen die fout.
 */
function revealErrors(
  puzzle: Puzzle,
  clue: UncheckedClue,
  type: ClueType,
  label: string,
  owner: Person | undefined,
): ValidationError[] {
  const others = puzzle.persons.filter((person) => person !== owner);
  if (type === "C-WITH" || type === "C-ALONE-WITH") {
    if (others.some((person) => person.name === clue.person && person.role === "victim")) {
      const message = `${label}: person is ${JSON.stringify(clue.person)}, het slachtoffer; samen zijn met het slachtoffer verraadt de moordenaar`;
      return [{ rule: "V-CLUE-NO-REVEAL", requirement: "V-CLUE-NO-REVEAL", message }];
    }
  }
  if (type === "C-WITH-GENDER" && owner !== undefined && includes(GENDERS, clue.gender)) {
    const count = others.filter((person) => person.gender === clue.gender).length;
    if (count < 2) {
      const message =
        `${label}: behalve ${owner.name} zijn er minstens twee personen met gender ${JSON.stringify(clue.gender)} nodig; ` +
        `gevonden: ${count}`;
      return [{ rule: "R-CLUE-9", requirement: "V-CLUE-NO-REVEAL", message }];
    }
  }
  return [];
}
