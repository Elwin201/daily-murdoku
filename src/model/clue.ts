import type { ObjectType } from "./catalog.js";
import type { Gender } from "./puzzle.js";

/*
 * Clues als gestructureerde data (R-CLUE-2): `{ type, negated?, ...parameters }`.
 * Er is geen vrije tekst; de Nederlandse zin komt later uit dezelfde definitie.
 * Dit bestand legt alleen de vorm vast. Wat een clue betekent, staat in de clue-predicaten.
 */

/** De richtingen van C-DIR en C-OFFSET (§4.1). */
export const DIRECTIONS = ["boven", "onder", "links", "rechts"] as const;
export type Direction = (typeof DIRECTIONS)[number];

/** `negated` ontbreekt of is `false`: de gewone vorm. `true`: de ontkende vorm (R-CLUE-4). */
type Negatable<T> = T & { negated?: boolean };

/** Een clue van een verdachte: de typen uit §4.2 met een ID dat begint met `C-` (R-CLUE-7). */
export type SuspectClue = Negatable<
  | { type: "C-ROOM"; room: string }
  | { type: "C-ON" | "C-BESIDE"; object: ObjectType }
  | { type: "C-ROW" | "C-COL"; k: number }
  | { type: "C-ROOM-CORNER" | "C-ALONE" }
  | { type: "C-WITH" | "C-ALONE-WITH"; person: string }
  | { type: "C-WITH-GENDER"; gender: Gender }
  | { type: "C-DIR"; direction: Direction; person: string }
  | { type: "C-OFFSET"; direction: Direction; person: string; k: number }
>;

/** Een globale clue: de typen uit §4.2 met een ID dat begint met `G-` (R-CLUE-7). G-NO-EMPTY heeft geen ontkende vorm. */
export type GlobalClue =
  | Negatable<{ type: "G-COUNT-ROOM"; room: string; k: number } | { type: "G-EMPTY-ROOM"; room: string }>
  | { type: "G-NO-EMPTY" };

/** De enige clue van het slachtoffer: de moordregel (R-CLUE-0). Hij heeft geen ontkende vorm. */
export interface KillClue {
  type: "R-KILL-1";
}

/** Een clue bij een persoon: een verdachte heeft C-clues, het slachtoffer precies R-KILL-1. */
export type PersonClue = SuspectClue | KillClue;

export type Clue = PersonClue | GlobalClue;
export type ClueType = Clue["type"];

/** De parameters die een clue kan hebben. `room` is een kamer-id, `object` een R-OBJ-CAT-identifier, `person` een naam. */
export type ClueParameter = "room" | "object" | "k" | "person" | "gender" | "direction";

/** Welke parameters elk clue-type heeft (§4.2). */
export const CLUE_PARAMETERS = {
  "C-ROOM": ["room"],
  "C-ON": ["object"],
  "C-BESIDE": ["object"],
  "C-ROW": ["k"],
  "C-COL": ["k"],
  "C-ROOM-CORNER": [],
  "C-ALONE": [],
  "C-WITH": ["person"],
  "C-ALONE-WITH": ["person"],
  "C-WITH-GENDER": ["gender"],
  "C-DIR": ["direction", "person"],
  "C-OFFSET": ["direction", "person", "k"],
  "G-COUNT-ROOM": ["room", "k"],
  "G-EMPTY-ROOM": ["room"],
  "G-NO-EMPTY": [],
  "R-KILL-1": [],
} as const satisfies Record<ClueType, readonly ClueParameter[]>;

/** Is `value` een clue-type uit §4.2 of de moordregel R-KILL-1? */
export function isClueType(value: unknown): value is ClueType {
  return typeof value === "string" && Object.hasOwn(CLUE_PARAMETERS, value);
}

/** De velden die elke clue mag hebben, wat zijn type ook is (§6.5). */
export const COMMON_CLUE_FIELDS = ["type", "negated"] as const;

/**
 * G-5: de velden die een clue van dit type mag hebben: `type`, `negated` en de parameters
 * van het type (§6.5). Bij een onbekend type ligt niet vast welke parameters erbij horen;
 * dan is het resultaat `undefined`.
 */
export function clueFields(type: unknown): readonly string[] | undefined {
  return isClueType(type) ? [...COMMON_CLUE_FIELDS, ...CLUE_PARAMETERS[type]] : undefined;
}

/**
 * Wat het inlezen (G-4, G-5) van een clue garandeert: een `type`, hooguit een booleaanse
 * `negated` en bij een bekend type geen andere velden dan de parameters van dat type.
 * Of het type bestaat en of de parameters er zijn en kloppen, controleert de validatie.
 */
export interface UncheckedClue {
  type: string;
  negated?: boolean;
  room?: unknown;
  object?: unknown;
  k?: unknown;
  person?: unknown;
  gender?: unknown;
  direction?: unknown;
}
