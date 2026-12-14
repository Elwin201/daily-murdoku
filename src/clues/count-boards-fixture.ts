import type { GlobalClue, PersonClue } from "../model/clue.js";
import type { Cell, Person, Puzzle, Room } from "../model/puzzle.js";
import type { Solution } from "../model/solution.js";

/*
 * Kleine borden voor de tests van de kamertellingen (G-COUNT-ROOM, G-EMPTY-ROOM, G-NO-EMPTY)
 * en de moordregel, naast global-clues-fixture.ts. Alleen voor tests. Geen objecten.
 *
 * Het kamer-id is "r-" plus de kamernaam in kleine letters ("r-bar"), dus nooit gelijk aan de
 * naam of aan de index, en de volgorde in `rooms` is bewust niet die van het bord.
 *
 * Bord X (5×5), B = bar, H = hal, G = garage:
 *
 *        c0 c1 c2 c3 c4
 *   r0    B  B  B  H  H
 *   r1    B  B  B  H  H
 *   r2    B  B  B  H  H
 *   r3    G  G  G  G  G
 *   r4    G  G  G  G  G
 *
 * Bord Y (4×4): bar linksboven, hal rechtsboven, garage linksonder, keuken rechtsonder.
 * Bord Z (4×4): de bar is rij 0 en 1 van kolom 0 tot en met 2, de hal is rij 0 en 1 van kolom 3 en
 * de garage is rij 2 en 3. De aantallen personen per kamer veranderen als je rij en kolom verwisselt
 * (anders dan op de borden X en Y), dus een verwisseling van rij en kolom is er te vangen.
 * Bord W (2×2): kamer a linksboven, kamer b de andere drie cellen.
 */

export const ROOM_ID = {
  bar: "r-bar",
  hal: "r-hal",
  garage: "r-garage",
  keuken: "r-keuken",
  a: "r-a",
  b: "r-b",
} as const;

export const MAP_X = ["BBBHH", "BBBHH", "BBBHH", "GGGGG", "GGGGG"];
export const MAP_Y = ["BBHH", "BBHH", "GGKK", "GGKK"];
export const MAP_Z = ["BBBH", "BBBH", "GGGG", "GGGG"];
export const MAP_W = ["ab", "bb"];

/** De kamer bij elke letter van een plattegrond. */
const LETTERS: Record<string, Room> = {
  B: { id: ROOM_ID.bar, name: "Bar" },
  H: { id: ROOM_ID.hal, name: "Hal" },
  G: { id: ROOM_ID.garage, name: "Garage" },
  K: { id: ROOM_ID.keuken, name: "Keuken" },
  a: { id: ROOM_ID.a, name: "A" },
  b: { id: ROOM_ID.b, name: "B" },
};

function roomOf(letter: string): Room {
  const room = LETTERS[letter];
  if (room === undefined) {
    throw new Error(`onbekende kamerletter ${letter}`);
  }
  return room;
}

/** Een persoon met zijn clues. */
export function person(name: string, gender: "m" | "v", role: "victim" | "suspect", clues: PersonClue[] = []): Person {
  return { name, gender, role, clues };
}

function board(map: string[], roomOrder: string[], persons: Person[], globalClues: GlobalClue[]): Puzzle {
  return {
    formatVersion: 1,
    size: map.length,
    difficulty: "makkelijk",
    rooms: roomOrder.map((id) => {
      const room = Object.values(LETTERS).find((candidate) => candidate.id === id);
      if (room === undefined) {
        throw new Error(`onbekend kamer-id ${id}`);
      }
      return { ...room };
    }),
    roomGrid: map.map((row) => [...row].map((letter) => roomOf(letter).id)),
    objects: [],
    persons,
    globalClues,
  };
}

/** Bord X met de kamers in de volgorde `roomOrder` (standaard garage, bar, hal: niet die van het bord). */
export function boardX(
  persons: Person[],
  globalClues: GlobalClue[] = [],
  roomOrder: string[] = [ROOM_ID.garage, ROOM_ID.bar, ROOM_ID.hal],
): Puzzle {
  return board(MAP_X, roomOrder, persons, globalClues);
}

/** Bord Y met de kamers in de volgorde keuken, hal, bar, garage. */
export function boardY(persons: Person[], globalClues: GlobalClue[] = []): Puzzle {
  return board(MAP_Y, [ROOM_ID.keuken, ROOM_ID.hal, ROOM_ID.bar, ROOM_ID.garage], persons, globalClues);
}

/** Bord Z met de kamers in de volgorde hal, garage, bar. */
export function boardZ(persons: Person[], globalClues: GlobalClue[] = []): Puzzle {
  return board(MAP_Z, [ROOM_ID.hal, ROOM_ID.garage, ROOM_ID.bar], persons, globalClues);
}

/** Bord W met de kamers in de volgorde b, a. */
export function boardW(persons: Person[], globalClues: GlobalClue[] = []): Puzzle {
  return board(MAP_W, [ROOM_ID.b, ROOM_ID.a], persons, globalClues);
}

/** Een oplossing uit een afbeelding van persoonsnaam naar cel. */
export function solutionOf(placements: Record<string, Cell>): Solution {
  return { formatVersion: 1, placements };
}

/** De personen van bord X in de volgorde Ben, Daan, Anna, Bas, Eva; Anna is het slachtoffer. */
export function personsX(clues: Partial<Record<string, PersonClue[]>> = {}): Person[] {
  return [
    person("Ben", "m", "suspect", clues["Ben"]),
    person("Daan", "m", "suspect", clues["Daan"]),
    person("Anna", "v", "victim", clues["Anna"] ?? [{ type: "R-KILL-1" }]),
    person("Bas", "m", "suspect", clues["Bas"]),
    person("Eva", "v", "suspect", clues["Eva"]),
  ];
}

/** De personen van bord Y in de volgorde Ben, Daan, Anna, Bas; Anna is het slachtoffer. */
export function personsY(): Person[] {
  return [
    person("Ben", "m", "suspect"),
    person("Daan", "m", "suspect"),
    person("Anna", "v", "victim", [{ type: "R-KILL-1" }]),
    person("Bas", "m", "suspect"),
  ];
}

/** De personen van bord W: Anna (slachtoffer) en Bas. */
export function personsW(): Person[] {
  return [person("Anna", "v", "victim", [{ type: "R-KILL-1" }]), person("Bas", "m", "suspect")];
}

// Oplossingen. Elke persoon staat in een eigen rij en kolom (R-PLACE). De tellingen staan
// per kamer, in de volgorde van de letters op het bord.

/** Bord X: bar 3, hal 0, garage 2; moordenaar Bas. */
export const X1 = solutionOf({ Ben: [0, 0], Daan: [1, 1], Eva: [2, 2], Anna: [3, 3], Bas: [4, 4] });
/** Bord X: bar 2, hal 1, garage 2; moordenaar Bas (twee kamers met precies twee personen). */
export const X2 = solutionOf({ Ben: [0, 0], Daan: [1, 3], Eva: [2, 1], Anna: [3, 2], Bas: [4, 4] });
/** Bord X: bar 2, hal 1, garage 2; het slachtoffer staat alleen in de hal, dus geen moordenaar. */
export const X3 = solutionOf({ Anna: [0, 3], Bas: [1, 0], Ben: [2, 1], Daan: [3, 2], Eva: [4, 4] });
/** Bord X: bar 3, hal 0, garage 2; het slachtoffer staat met twee verdachten in de bar, dus geen moordenaar. */
export const X4 = solutionOf({ Anna: [0, 0], Bas: [1, 1], Ben: [2, 2], Daan: [3, 3], Eva: [4, 4] });
/** Bord X: bar 2, hal 1, garage 2; moordenaar Eva, de laatste in de lijst van personen. */
export const X5 = solutionOf({ Ben: [0, 0], Daan: [1, 3], Bas: [2, 1], Anna: [3, 2], Eva: [4, 4] });

/** Bord Y: bar 2, hal 0, garage 0, keuken 2; moordenaar Bas. */
export const Y1 = solutionOf({ Anna: [0, 0], Bas: [1, 1], Ben: [2, 2], Daan: [3, 3] });
/** Bord Y: één persoon in elke kamer; geen moordenaar. */
export const Y2 = solutionOf({ Anna: [0, 0], Bas: [1, 2], Ben: [2, 1], Daan: [3, 3] });

/** Bord Z: bar 1, hal 1, garage 2; het slachtoffer staat alleen in de hal. Met rij en kolom verwisseld zou het bar 2, hal 0, garage 2 zijn. */
export const Z1 = solutionOf({ Anna: [0, 3], Bas: [1, 0], Ben: [2, 1], Daan: [3, 2] });

/** Bord W: a 1, b 1; geen moordenaar. */
export const W1 = solutionOf({ Anna: [0, 0], Bas: [1, 1] });
/** Bord W: a 0, b 2; moordenaar Bas. */
export const W2 = solutionOf({ Anna: [0, 1], Bas: [1, 0] });
