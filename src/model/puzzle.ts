import type { ObjectType } from "./catalog.js";
import { COMMON_CLUE_FIELDS, clueFields, type GlobalClue, type PersonClue } from "./clue.js";
import {
  type FORMAT_VERSION,
  envelopeErrors,
  formatError,
  isCell,
  isRecord,
  parseWith,
  pickFields,
  unknownFieldErrors,
  wrongField,
  type ParseResult,
  type ValidationError,
} from "./format.js";

/** Een cel als `[r, c]`, 0-gebaseerd; rij 0 is de bovenste rij (R-GRID-3). */
export type Cell = [row: number, col: number];

/** D-1: de toegestane waarden van `difficulty`. */
export const DIFFICULTIES = ["makkelijk", "gemiddeld", "moeilijk"] as const;
export type Difficulty = (typeof DIFFICULTIES)[number];

/** R-PERS-2: de toegestane waarden van `gender` en `role`. */
export const GENDERS = ["m", "v"] as const;
export type Gender = (typeof GENDERS)[number];
export const ROLES = ["victim", "suspect"] as const;
export type Role = (typeof ROLES)[number];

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
  gender: Gender;
  role: Role;
  /** Een verdachte heeft C-clues, het slachtoffer precies `[{ type: "R-KILL-1" }]` (R-CLUE-0). */
  clues: PersonClue[];
}

/** Het puzzelformaat, versie 1 (G-4). */
export interface Puzzle {
  formatVersion: typeof FORMAT_VERSION;
  size: number;
  difficulty: Difficulty;
  rooms: Room[];
  /** `roomGrid[r][c]` is het id van de kamer van cel `(r, c)`. */
  roomGrid: string[][];
  objects: PuzzleObject[];
  persons: Person[];
  /** De clues die niet bij één persoon horen: de G-typen uit §4.2 (R-CLUE-7). */
  globalClues: GlobalClue[];
}

/*
 * G-5: alle velden van formaatversie 1 per niveau (§6.5). Elk ander veld is onbekend:
 * inlezen weigert het, serialiseren schrijft het niet weg. De velden van een clue
 * hangen af van zijn type en staan in `clueFields`.
 */
const PUZZLE_FIELDS = ["formatVersion", "size", "difficulty", "rooms", "roomGrid", "objects", "persons", "globalClues"];
const ROOM_FIELDS = ["id", "name"];
const OBJECT_FIELDS = ["type", "cells"];
const PERSON_FIELDS = ["name", "gender", "role", "clues"];

/**
 * Leest een puzzel uit JSON-tekst (G-4, G-5). Het inlezen controleert alleen de vorm:
 * de versie, of elk veld er is met het juiste JSON-type, en of er geen veld staat dat
 * het formaat niet kent. Of de waarden kloppen (D-1, V-STRUCT en de structurele
 * V-CLUE-eisen) controleert `validatePuzzle`; een ingelezen puzzel is dus nog niet geldig.
 */
export function parsePuzzle(json: string): ParseResult<Puzzle> {
  return parseWith<Puzzle>(json, puzzleFormatErrors);
}

/**
 * Schrijft een puzzel als JSON-tekst met alleen de velden uit §6.5 (G-5). Een veld dat
 * het formaat niet kent, blijft op elk niveau achter. Zo loopt er geen vrije tekst
 * (R-CLUE-2) of oplossing (G-4) mee. De puzzel zelf verandert niet.
 */
export function serializePuzzle(puzzle: Puzzle): string {
  const known = {
    ...pickFields(puzzle, PUZZLE_FIELDS),
    rooms: puzzle.rooms.map((room) => pickFields(room, ROOM_FIELDS)),
    objects: puzzle.objects.map((object) => pickFields(object, OBJECT_FIELDS)),
    persons: puzzle.persons.map((person) => ({
      ...pickFields(person, PERSON_FIELDS),
      clues: person.clues.map(knownClueFields),
    })),
    globalClues: puzzle.globalClues.map(knownClueFields),
  };
  return JSON.stringify(known, null, 2);
}

/** Een clue met alleen de velden van zijn type; bij een onbekend type alleen `type` en `negated` (G-5, §6.5). */
function knownClueFields(clue: { type: string }): Record<string, unknown> {
  return pickFields(clue, clueFields(clue.type) ?? COMMON_CLUE_FIELDS);
}

/**
 * G-4 en G-5: alle afwijkingen van de vorm van het puzzelformaat, en elk veld dat het
 * formaat niet kent. `difficulty` hoort hier niet bij: die meldt de validatie onder zijn
 * eigen, specifiekere ID (D-1). Hetzelfde geldt voor het type en de parameters van een
 * clue (V-CLUE-WELLFORMED).
 */
export function puzzleFormatErrors(value: unknown): ValidationError[] {
  const envelope = envelopeErrors(value, "de puzzel");
  if (envelope.length > 0 || !isRecord(value)) {
    return envelope;
  }
  const errors: ValidationError[] = [];

  if (!Number.isInteger(value.size)) {
    errors.push(wrongField("size", value.size, "een geheel getal"));
  }

  eachItem(value.rooms, "rooms", errors, (room, path) => {
    if (!isRecord(room)) {
      errors.push(wrongField(path, room, "een object"));
      return;
    }
    requireString(room.id, `${path}.id`, errors);
    requireString(room.name, `${path}.name`, errors);
    errors.push(...unknownFieldErrors(room, ROOM_FIELDS, path, "een kamer"));
  });
  // Het id is de sleutel waarmee roomGrid naar een kamer verwijst. Bij een dubbel id
  // is niet te zeggen welke kamer een cel bedoelt.
  if (Array.isArray(value.rooms)) {
    const firstIndexById = new Map<string, number>();
    value.rooms.forEach((room, index) => {
      if (!isRecord(room) || typeof room.id !== "string") {
        return;
      }
      const first = firstIndexById.get(room.id);
      if (first === undefined) {
        firstIndexById.set(room.id, index);
      } else {
        errors.push(formatError(`rooms[${index}].id ${JSON.stringify(room.id)} komt al voor bij rooms[${first}]`));
      }
    });
  }

  eachItem(value.roomGrid, "roomGrid", errors, (row, path) => {
    eachItem(row, path, errors, (roomId, cellPath) => requireString(roomId, cellPath, errors));
  });

  eachItem(value.objects, "objects", errors, (object, path) => {
    if (!isRecord(object)) {
      errors.push(wrongField(path, object, "een object"));
      return;
    }
    requireString(object.type, `${path}.type`, errors);
    eachItem(object.cells, `${path}.cells`, errors, (cell, cellPath) => {
      if (!isCell(cell)) {
        errors.push(wrongField(cellPath, cell, "een cel [r, c] van twee gehele getallen"));
      }
    });
    errors.push(...unknownFieldErrors(object, OBJECT_FIELDS, path, "een object"));
  });

  eachItem(value.persons, "persons", errors, (person, path) => {
    if (!isRecord(person)) {
      errors.push(wrongField(path, person, "een object"));
      return;
    }
    requireString(person.name, `${path}.name`, errors);
    requireString(person.gender, `${path}.gender`, errors);
    requireString(person.role, `${path}.role`, errors);
    eachItem(person.clues, `${path}.clues`, errors, (clue, cluePath) => requireClue(clue, cluePath, errors));
    errors.push(...unknownFieldErrors(person, PERSON_FIELDS, path, "een persoon"));
  });

  eachItem(value.globalClues, "globalClues", errors, (clue, path) => requireClue(clue, path, errors));

  errors.push(...unknownFieldErrors(value, PUZZLE_FIELDS, "", "de puzzel"));
  return errors;
}

/**
 * De vorm van een clue: een object met een `type` en hooguit een booleaanse `negated`
 * (G-4). Bij een bekend type zijn daarnaast alleen de parameters van dat type
 * toegestaan (G-5). Of het type bestaat en of de parameters er zijn en kloppen, meldt
 * de validatie onder haar eigen, specifiekere ID's (V-CLUE-WELLFORMED). Bij een
 * onbekend type ligt niet vast welke velden erbij horen; G-5 controleert er dan geen.
 */
function requireClue(clue: unknown, path: string, errors: ValidationError[]): void {
  if (!isRecord(clue)) {
    errors.push(wrongField(path, clue, "een object"));
    return;
  }
  requireString(clue.type, `${path}.type`, errors);
  if (clue.negated !== undefined && typeof clue.negated !== "boolean") {
    errors.push(wrongField(`${path}.negated`, clue.negated, "true of false"));
  }
  const fields = clueFields(clue.type);
  if (fields !== undefined) {
    errors.push(...unknownFieldErrors(clue, fields, path, `een clue van type ${clue.type}`));
  }
}

function requireString(value: unknown, path: string, errors: ValidationError[]): void {
  if (typeof value !== "string") {
    errors.push(wrongField(path, value, "een tekst"));
  }
}

/** Controleert dat `value` een lijst is en loopt de elementen langs met hun pad. */
function eachItem(
  value: unknown,
  path: string,
  errors: ValidationError[],
  check: (item: unknown, itemPath: string) => void,
): void {
  if (!Array.isArray(value)) {
    errors.push(wrongField(path, value, "een lijst"));
    return;
  }
  value.forEach((item, index) => {
    check(item, `${path}[${index}]`);
  });
}
