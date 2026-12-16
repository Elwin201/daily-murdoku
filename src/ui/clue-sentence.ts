import type { ObjectType } from "../model/catalog.js";
import type { Clue, Direction, UncheckedClue } from "../model/clue.js";
import { ROOM_NAMES } from "../model/names.js";
import type { Puzzle } from "../model/puzzle.js";
import { clueWellFormedErrors } from "../model/validate-clues.js";
import { OBJECT_NAMES } from "./object-names.js";

/*
 * Clue-zinnen: de vertaaltabel van spec §4.3 (T-1 tot en met T-9, besluiten V7 en V44).
 * Elke clue krijgt zijn zin uit deze tabel en er is geen andere tekst (R-CLUE-2). Kan er geen
 * zin worden gemaakt, dan gooit de code een fout met een regel-ID; ze verzint nooit een zin.
 *
 * Deze code draait ook in de browser: ze importeert alleen uit src/ui/ en src/model/.
 */

/** Er is geen zin te maken (T-4, T-8). `ruleId` is het ID van de regel uit de spec die dat zegt. */
export class ClueSentenceError extends Error {
  override readonly name = "ClueSentenceError";
  readonly ruleId: string;

  constructor(ruleId: string, message: string) {
    super(`${ruleId}: ${message}`);
    this.ruleId = ruleId;
  }
}

// T-7: telwoorden en rangtelwoorden in letters, tot en met twintig.
const NUMBER_WORDS = [
  "één", "twee", "drie", "vier", "vijf", "zes", "zeven", "acht", "negen", "tien",
  "elf", "twaalf", "dertien", "veertien", "vijftien", "zestien", "zeventien", "achttien", "negentien", "twintig",
];
const ORDINAL_WORDS = [
  "eerste", "tweede", "derde", "vierde", "vijfde", "zesde", "zevende", "achtste", "negende", "tiende",
  "elfde", "twaalfde", "dertiende", "veertiende", "vijftiende", "zestiende", "zeventiende", "achttiende", "negentiende", "twintigste",
];

/** T-7: het telwoord van `k`: "één" tot en met "twintig" in letters, en anders in cijfers ("21"). */
export function numberWord(k: number): string {
  return NUMBER_WORDS[k - 1] ?? String(k);
}

/** T-7: het rangtelwoord van `k`: "eerste" tot en met "twintigste" in letters, en anders in cijfers ("21e"). */
export function ordinalWord(k: number): string {
  return ORDINAL_WORDS[k - 1] ?? `${k}e`;
}

/**
 * T-4: hoe de kamer met dit id in een zin heet: het lidwoord uit de kamerlijst (§2.5) en de
 * naam letterlijk zoals in `name`, bijvoorbeeld "de Keuken" of "het Atelier".
 *
 * Staat de naam niet in de kamerlijst, dan is er geen lidwoord en gooit de functie een fout
 * met regel-ID `T-4`. Heeft de puzzel geen kamer met dit id, dan is het regel-ID
 * `V-CLUE-WELLFORMED`, net als bij een clue die naar een onbekende kamer verwijst (T-8).
 */
export function roomPhrase(puzzle: Puzzle, roomId: string): string {
  const room = puzzle.rooms.find((candidate) => candidate.id === roomId);
  if (room === undefined) {
    throw new ClueSentenceError("V-CLUE-WELLFORMED", `${JSON.stringify(roomId)} is geen kamer-id uit rooms`);
  }
  const listed = ROOM_NAMES.find((candidate) => candidate.name === room.name);
  if (listed === undefined) {
    throw new ClueSentenceError(
      "T-4",
      `de kamer ${JSON.stringify(room.name)} staat niet in de kamerlijst (§2.5) en heeft dus geen lidwoord`,
    );
  }
  return `${listed.article} ${room.name}`;
}

/**
 * T-1: de vaste Nederlandse zin van een clue, precies zoals in de vertaaltabel van §4.3.
 *
 * `owner` is de naam van de persoon bij wie de clue hoort, of `null` bij een globale clue.
 * Hij is alleen nodig om een clue over de eigen persoon te herkennen (R-CLUE-5); de zin zelf
 * heeft bij een clue van een persoon geen onderwerp (T-2).
 *
 * Gooit een `ClueSentenceError` als er geen zin is:
 * - T-8: de clue is niet goedgevormd (V-CLUE-WELLFORMED). Het regel-ID is dat van de
 *   geschonden regel (`R-CLUE-3`, `R-CLUE-5`, `R-CLUE-6`, `R-CLUE-8` of `V-CLUE-WELLFORMED`).
 *   Schendt de clue er meer dan één, dan is het het ID van de eerste; de melding noemt ze alle.
 * - T-4: de kamer van de clue staat niet in de kamerlijst.
 *
 * Een clue die alleen op de verkeerde plek staat (V-CLUE-PER-PERSON) of de moordenaar
 * verraadt (V-CLUE-NO-REVEAL, R-CLUE-9), is goedgevormd en krijgt gewoon zijn zin.
 */
export function clueSentence(clue: UncheckedClue, owner: string | null, puzzle: Puzzle): string {
  const errors = clueWellFormedErrors(puzzle, clue, owner);
  const [first] = errors;
  if (first !== undefined) {
    const others = errors.slice(1).map((error) => ` Ook ${error.rule}: ${error.message}`);
    throw new ClueSentenceError(first.rule, `${first.message}${others.join("")}`);
  }
  // Goedgevormd: het type bestaat en elke parameter is er, met de juiste vorm en binnen het bereik.
  return sentence(clue as Clue, puzzle);
}

/** De zin van een goedgevormde clue: één tak per rij van de vertaaltabel (§4.3). */
function sentence(clue: Clue, puzzle: Puzzle): string {
  switch (clue.type) {
    case "C-ROOM":
      return personSentence(clue, "Was", `in ${roomPhrase(puzzle, clue.room)}`);
    case "C-ON": {
      const [verb, preposition] = onPhrase(clue.object);
      return personSentence(clue, verb, `${preposition} een ${OBJECT_NAMES[clue.object]}`);
    }
    case "C-BESIDE":
      return personSentence(clue, "Stond", `naast een ${OBJECT_NAMES[clue.object]}`);
    case "C-ROW":
      return personSentence(clue, "Stond", `in de ${linePhrase(clue.k, puzzle.size, "bovenste rij", "onderste rij", " rij")}`);
    case "C-COL":
      return personSentence(clue, "Stond", `in de ${linePhrase(clue.k, puzzle.size, "linkerkolom", "rechterkolom", " kolom")}`);
    case "C-ROOM-CORNER":
      return personSentence(clue, "Stond", "in een hoek van de kamer");
    case "C-ALONE":
      return personSentence(clue, "Was", "alleen");
    case "C-WITH":
      return personSentence(clue, "Was", `samen met ${clue.person}`);
    case "C-ALONE-WITH":
      return personSentence(clue, "Was", `alleen met ${clue.person}`);
    case "C-WITH-GENDER":
      return personSentence(clue, "Was", `samen met een ${clue.gender === "m" ? "man" : "vrouw"}`);
    case "C-DIR":
      return personSentence(clue, "Stond", `${DIRECTION_PHRASES[clue.direction]} ${clue.person}`);
    case "C-OFFSET": {
      const unit = UNITS[clue.direction][clue.k === 1 ? 0 : 1];
      return personSentence(
        clue,
        "Stond",
        `precies ${numberWord(clue.k)} ${unit} ${DIRECTION_PHRASES[clue.direction]} ${clue.person}`,
      );
    }
    case "G-COUNT-ROOM":
      return `${countPhrase(clue.k, clue.negated === true)} in ${roomPhrase(puzzle, clue.room)}.`;
    case "G-EMPTY-ROOM":
      return `${clue.negated === true ? "Er was iemand" : "Niemand was"} in ${roomPhrase(puzzle, clue.room)}.`;
    case "G-NO-EMPTY":
      return "Er was geen lege kamer.";
    case "R-KILL-1":
      return "Was alleen met de moordenaar.";
  }
}

/**
 * T-2: de zin van een clue van een persoon. Hij heeft geen onderwerp, begint met de
 * persoonsvorm en eindigt met een punt; in de ontkende vorm staat "niet" direct na de persoonsvorm.
 */
function personSentence(clue: { negated?: boolean }, verb: string, rest: string): string {
  return `${verb}${clue.negated === true ? " niet" : ""} ${rest}.`;
}

/** T-5: het vaste werkwoord en voorzetsel van C-ON bij elk bezetbaar objecttype. */
const ON_PHRASES: Partial<Record<ObjectType, readonly [verb: string, preposition: string]>> = {
  chair: ["Zat", "op"],
  armchair: ["Zat", "in"],
  sofa: ["Zat", "op"],
  stool: ["Zat", "op"],
  bed: ["Lag", "in"],
  rug: ["Stond", "op"],
  puddle: ["Stond", "in"],
};

function onPhrase(object: ObjectType): readonly [verb: string, preposition: string] {
  const phrase = ON_PHRASES[object];
  if (phrase === undefined) {
    // Alleen te bereiken als de catalogus een bezetbaar type krijgt dat hier nog ontbreekt.
    throw new ClueSentenceError("T-5", `het objecttype ${object} heeft geen werkwoord en voorzetsel voor C-ON`);
  }
  return phrase;
}

/**
 * T-6: hoe rij of kolom `k` heet op een N×N-raster: de eerste en de laatste met een eigen
 * woord, en elke andere met het rangtelwoord van `k + 1` (1-gebaseerd, R-GRID-3).
 */
function linePhrase(k: number, size: number, first: string, last: string, noun: string): string {
  if (k === 0) {
    return first;
  }
  return k === size - 1 ? last : `${ordinalWord(k + 1)}${noun}`;
}

/** De richtingen van C-DIR en C-OFFSET in een zin (§4.1). */
const DIRECTION_PHRASES: Record<Direction, string> = {
  boven: "boven",
  onder: "onder",
  links: "links van",
  rechts: "rechts van",
};

/** T-7: wat C-OFFSET telt in elke richting, in enkelvoud (alleen bij `k = 1`) en meervoud. */
const ROWS = ["rij", "rijen"] as const;
const COLUMNS = ["kolom", "kolommen"] as const;
const UNITS: Record<Direction, readonly [singular: string, plural: string]> = {
  boven: ROWS,
  onder: ROWS,
  links: COLUMNS,
  rechts: COLUMNS,
};

/** Het begin van de zin van G-COUNT-ROOM, tot aan "in {kamer}" (§4.3, T-7). */
function countPhrase(k: number, negated: boolean): string {
  if (k === 0) {
    return negated ? "Er was minstens één persoon" : "Er was niemand";
  }
  const exactly = negated ? "niet precies" : "precies";
  return k === 1 ? `Er was ${exactly} één persoon` : `Er waren ${exactly} ${numberWord(k)} mensen`;
}
