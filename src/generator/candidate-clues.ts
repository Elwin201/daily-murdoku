import { holds, holdsGlobal } from "../clues/holds.js";
import { OBJECT_CATALOG, isObjectType, isOccupiable } from "../model/catalog.js";
import { DIRECTIONS, type ClueType, type GlobalClue, type SuspectClue } from "../model/clue.js";
import { GENDERS, type Person, type Puzzle } from "../model/puzzle.js";
import type { Solution } from "../model/solution.js";
import { placementWitnesses, type Witnesses } from "./placement-witnesses.js";

/*
 * De kandidaatclues van de generator (spec §6.1): bij een bord met oplossing precies de clues
 * die een puzzel op dat bord mag krijgen. Kiezen en minimaliseren doet de generator later;
 * hier staat alleen wat er te kiezen valt.
 *
 * De generator deelt geen code met de verifier (S-2). Wat een clue betekent, komt van de
 * gedeelde clue-predicaten (src/clues/); of hij informatief is, rekent de generator zelf uit
 * (placement-witnesses.ts).
 */

/**
 * De clue-typen waaruit de generator kiest: de catalogus van §4.2, in de volgorde van de
 * spec. De moordregel R-KILL-1 hoort er niet bij: dat is de vaste clue van het slachtoffer
 * (R-CLUE-0).
 */
export const CANDIDATE_CLUE_TYPES = [
  "C-ROOM",
  "C-ON",
  "C-BESIDE",
  "C-ROW",
  "C-COL",
  "C-ROOM-CORNER",
  "C-ALONE",
  "C-WITH",
  "C-ALONE-WITH",
  "C-WITH-GENDER",
  "C-DIR",
  "C-OFFSET",
  "G-COUNT-ROOM",
  "G-EMPTY-ROOM",
  "G-NO-EMPTY",
] as const satisfies readonly Exclude<ClueType, "R-KILL-1">[];
export type CandidateClueType = (typeof CANDIDATE_CLUE_TYPES)[number];

export interface CandidateClueParams {
  /**
   * D-4: de clue-typen die de generator mag gebruiken. Standaard alle typen uit §4.2
   * (`CANDIDATE_CLUE_TYPES`). De volgorde en dubbelen in deze lijst maken niet uit.
   */
  clueTypes?: readonly CandidateClueType[];
}

export interface CandidateClues {
  /** Per verdachte, in de volgorde van `puzzle.persons`, zijn mogelijke C-clues (R-CLUE-7). */
  suspects: Array<{ person: string; clues: SuspectClue[] }>;
  /** De mogelijke globale clues (R-CLUE-7). */
  globalClues: GlobalClue[];
}

/**
 * De clues die een puzzel op dit bord met deze oplossing mag krijgen. Dat zijn precies de
 * clues uit §4.2, positief en ontkend, die:
 * - goedgevormd zijn (V-CLUE-WELLFORMED): parameters binnen het bereik (R-CLUE-8), geen C-ON
 *   met een blokkerend objecttype (R-CLUE-3, R-CLUE-6) en geen clue over de eigen persoon
 *   (R-CLUE-5);
 * - de moordenaar niet verraden (V-CLUE-NO-REVEAL): geen slachtoffer in C-WITH of
 *   C-ALONE-WITH (§4.2), en C-WITH-GENDER alleen als er behalve de verdachte minstens twee
 *   personen van dat geslacht zijn (R-CLUE-9);
 * - waar zijn in `solution` (R-CLUE-1);
 * - informatief zijn (V-CLUE-INFORMATIVE): onwaar in minstens één plaatsing op dit bord die
 *   voldoet aan R-PLACE en R-KILL;
 * - geen G-COUNT-ROOM met `k = 0` zijn (G-6): voor een lege kamer is er G-EMPTY-ROOM;
 * - een type uit `params.clueTypes` hebben (D-4).
 *
 * De lijsten staan in een vaste volgorde (G-1): de typen in de volgorde van §4.2, binnen een
 * type de parameters in de volgorde van het bord (kamers en personen zoals in de puzzel,
 * objecttypen zoals in R-OBJ-CAT, `k` oplopend, bij C-DIR en C-OFFSET eerst de richting).
 * Van elke vorm is de positieve of de ontkende waar in de oplossing; die staat er dan in. Een
 * positieve clue heeft geen veld `negated`.
 *
 * Gaat uit van een bord dat aan V-STRUCT voldoet en een oplossing die door `validateSolution`
 * komt en aan R-KILL voldoet; valideert die zelf niet. De clues die al in `puzzle` staan,
 * tellen niet mee en hoeven er niet te zijn. De invoer verandert niet.
 *
 * De kosten zitten in het opsommen van alle plaatsingen op het bord: hooguit `(N!)²`,
 * 518.400 bij `N = 6`.
 *
 * @throws RangeError als `params.clueTypes` iets anders bevat dan een type uit `CANDIDATE_CLUE_TYPES`.
 */
export function candidateClues(puzzle: Puzzle, solution: Solution, params: CandidateClueParams = {}): CandidateClues {
  const allowed = allowedTypes(params.clueTypes ?? CANDIDATE_CLUE_TYPES);
  const witnesses = placementWitnesses(puzzle);

  const suspects = puzzle.persons
    .filter((person) => person.role === "suspect")
    .map((owner) => ({
      person: owner.name,
      clues: suspectClueForms(puzzle, owner).filter(
        (clue) =>
          allowed.has(clue.type) &&
          holds(clue, owner.name, puzzle, solution) &&
          witnessesFor(witnesses, clue, owner.name).some((witness) => !holds(clue, owner.name, puzzle, witness)),
      ),
    }));
  // Een globale clue telt personen in kamers: hij leest alleen in welke kamer iedereen staat.
  const globalClues = globalClueForms(puzzle).filter(
    (clue) =>
      allowed.has(clue.type) &&
      holdsGlobal(clue, puzzle, solution) &&
      witnesses.ofRooms.some((witness) => !holdsGlobal(clue, puzzle, witness)),
  );
  return { suspects, globalClues };
}

/**
 * D-4: de toegestane typen als verzameling. Een onbekend type of de moordregel geeft een
 * RangeError. Ook te gebruiken om `clueTypes` te controleren voordat er een bord is.
 */
export function allowedTypes(clueTypes: readonly string[]): ReadonlySet<string> {
  const known: readonly string[] = CANDIDATE_CLUE_TYPES;
  for (const type of clueTypes) {
    if (!known.includes(type)) {
      throw new RangeError(
        `clueTypes bevat ${JSON.stringify(type)}; toegestaan zijn de clue-typen uit §4.2: ${known.join(", ")}`,
      );
    }
  }
  return new Set(clueTypes);
}

/**
 * De geldige plaatsingen waarin een clue van `owner` nagegaan moet worden om te weten of hij
 * ergens onwaar is: één per verschillend deel van een plaatsing dat het predicaat van dit
 * clue-type leest (§4.2, zie placement-witnesses.ts).
 */
function witnessesFor(witnesses: Witnesses, clue: SuspectClue, owner: string): readonly Solution[] {
  switch (clue.type) {
    // Over de eigen cel: haar kamer, object, buren, rij, kolom en muren.
    case "C-ROOM":
    case "C-ON":
    case "C-BESIDE":
    case "C-ROW":
    case "C-COL":
    case "C-ROOM-CORNER":
      return witnesses.ofCell(owner);
    // Over de rijen of kolommen van de eigen cel en die van de genoemde persoon.
    case "C-DIR":
    case "C-OFFSET":
      return witnesses.ofCellPair(owner, clue.person);
    // Over wie er in de kamer van de eigen persoon staan.
    case "C-ALONE":
    case "C-WITH":
    case "C-ALONE-WITH":
    case "C-WITH-GENDER":
      return witnesses.ofRooms;
  }
}

/** Elke clue in zijn positieve en zijn ontkende vorm (R-CLUE-4). */
function withNegated<T extends object>(clues: T[]): Array<T & { negated?: boolean }> {
  return clues.flatMap((clue) => [clue, { ...clue, negated: true }]);
}

/** De gehele getallen van `from` tot en met `to`. */
function range(from: number, to: number): number[] {
  return Array.from({ length: Math.max(0, to - from + 1) }, (_, index) => from + index);
}

/**
 * Alle clues die `owner` naar hun vorm mag krijgen, positief en ontkend, in de volgorde van
 * §4.2: goedgevormd (V-CLUE-WELLFORMED) en zonder de moordenaar te verraden
 * (V-CLUE-NO-REVEAL). Of ze waar en informatief zijn, staat hier los van.
 */
function suspectClueForms(puzzle: Puzzle, owner: Person): SuspectClue[] {
  const objectTypes = Object.keys(OBJECT_CATALOG).filter(isObjectType);
  // R-CLUE-5: nooit de eigen persoon.
  const others = puzzle.persons.filter((person) => person !== owner);
  // §4.2 (besluit V20): C-WITH en C-ALONE-WITH noemen het slachtoffer niet.
  const otherSuspects = others.filter((person) => person.role !== "victim");
  // R-CLUE-9: behalve `owner` minstens twee personen van het geslacht; het slachtoffer telt mee.
  const genders = GENDERS.filter((gender) => others.filter((person) => person.gender === gender).length >= 2);
  // R-CLUE-8: C-ROW en C-COL 0 tot en met N − 1, C-OFFSET 1 tot en met N − 1.
  const lines = range(0, puzzle.size - 1);
  const offsets = range(1, puzzle.size - 1);

  return withNegated<SuspectClue>([
    ...puzzle.rooms.map((room): SuspectClue => ({ type: "C-ROOM", room: room.id })),
    // R-CLUE-3 en R-CLUE-6: C-ON alleen met een bezetbaar objecttype.
    ...objectTypes.filter(isOccupiable).map((object): SuspectClue => ({ type: "C-ON", object })),
    ...objectTypes.map((object): SuspectClue => ({ type: "C-BESIDE", object })),
    ...lines.map((k): SuspectClue => ({ type: "C-ROW", k })),
    ...lines.map((k): SuspectClue => ({ type: "C-COL", k })),
    { type: "C-ROOM-CORNER" },
    { type: "C-ALONE" },
    ...otherSuspects.map((person): SuspectClue => ({ type: "C-WITH", person: person.name })),
    ...otherSuspects.map((person): SuspectClue => ({ type: "C-ALONE-WITH", person: person.name })),
    ...genders.map((gender): SuspectClue => ({ type: "C-WITH-GENDER", gender })),
    ...DIRECTIONS.flatMap((direction) =>
      others.map((person): SuspectClue => ({ type: "C-DIR", direction, person: person.name })),
    ),
    ...DIRECTIONS.flatMap((direction) =>
      others.flatMap((person) =>
        offsets.map((k): SuspectClue => ({ type: "C-OFFSET", direction, person: person.name, k })),
      ),
    ),
  ]);
}

/**
 * Alle globale clues die naar hun vorm mogen, in de volgorde van §4.2. G-COUNT-ROOM begint
 * bij `k = 1` (G-6) en loopt tot en met `max(2, N − 2)` (R-CLUE-8); G-NO-EMPTY heeft geen
 * ontkende vorm.
 */
function globalClueForms(puzzle: Puzzle): GlobalClue[] {
  const counts = range(1, Math.max(2, puzzle.size - 2));
  return [
    ...withNegated<GlobalClue>(
      puzzle.rooms.flatMap((room) => counts.map((k): GlobalClue => ({ type: "G-COUNT-ROOM", room: room.id, k }))),
    ),
    ...withNegated<GlobalClue>(puzzle.rooms.map((room): GlobalClue => ({ type: "G-EMPTY-ROOM", room: room.id }))),
    { type: "G-NO-EMPTY" },
  ];
}
