import type { GlobalClue, PersonClue } from "../model/clue.js";
import type { Person, Puzzle, PuzzleObject, Room } from "../model/puzzle.js";
import type { Solution } from "../model/solution.js";

/*
 * Kleine handgemaakte puzzels voor de tests van de verifier. Alleen voor tests. Het aantal
 * oplossingen is bij elke puzzel met de hand vast te stellen; de redenering staat erbij.
 *
 * Het kamer-id is de kamernaam in kleine letters ("keuken"), dus nooit gelijk aan de naam.
 * De personen staan bewust niet in de volgorde van hun rij.
 */

const ROOMS: Record<string, Room> = {
  K: { id: "keuken", name: "Keuken" },
  B: { id: "bar", name: "Bar" },
  H: { id: "hal", name: "Hal" },
  G: { id: "garage", name: "Garage" },
  S: { id: "serre", name: "Serre" },
  W: { id: "werkkamer", name: "Werkkamer" },
};

/** Een puzzel uit een plattegrond met één letter per kamer (K, B, H, G, S of W). */
export function puzzleFromMap(
  map: string[],
  persons: Person[],
  globalClues: GlobalClue[] = [],
  objects: PuzzleObject[] = [],
): Puzzle {
  const roomOf = (letter: string): Room => {
    const room = ROOMS[letter];
    if (room === undefined) {
      throw new Error(`onbekende kamerletter ${letter}`);
    }
    return room;
  };
  return {
    formatVersion: 1,
    size: map.length,
    difficulty: "makkelijk",
    rooms: [...new Set(map.join(""))].map((letter) => ({ ...roomOf(letter) })),
    roomGrid: map.map((row) => [...row].map((letter) => roomOf(letter).id)),
    objects,
    persons,
    globalClues,
  };
}

export function suspect(name: string, gender: "m" | "v", clues: PersonClue[]): Person {
  return { name, gender, role: "suspect", clues };
}

export function victim(name: string, gender: "m" | "v"): Person {
  return { name, gender, role: "victim", clues: [{ type: "R-KILL-1" }] };
}

/*
 * De vier kwadranten (4×4):
 *
 *        c0 c1 c2 c3
 *   r0    K  K  B  B
 *   r1    K  K  B  B
 *   r2    H  H  G  G
 *   r3    H  H  G  G
 */
const QUADRANTS = ["KKBB", "KKBB", "HHGG", "HHGG"];

/**
 * Precies één oplossing, moordenaar Daan. Personen: Bas (m), Iris (v, slachtoffer), Anna (v), Daan (m).
 *
 * Clues: Anna "bovenste rij" en "tweede kolom"; Bas "was in de keuken"; Daan "stond onder
 * Iris" en "derde kolom"; globaal "niemand was in de hal".
 *
 * Met de hand: Anna staat op [0,1]. Bas staat in de keuken, maar rij 0 en kolom 1 zijn bezet:
 * [1,0]. Voor Daan en Iris blijven de rijen 2 en 3 en de kolommen 2 en 3 over, dus allebei de
 * garage: de moordregel is waar en de hal is leeg. Daan staat in kolom 2 en onder Iris: Daan
 * [3,2], Iris [2,3].
 */
export function uniquePuzzle(objects: PuzzleObject[] = []): Puzzle {
  return puzzleFromMap(
    QUADRANTS,
    [
      suspect("Bas", "m", [{ type: "C-ROOM", room: "keuken" }]),
      victim("Iris", "v"),
      suspect("Anna", "v", [
        { type: "C-ROW", k: 0 },
        { type: "C-COL", k: 1 },
      ]),
      suspect("Daan", "m", [
        { type: "C-DIR", direction: "onder", person: "Iris" },
        { type: "C-COL", k: 2 },
      ]),
    ],
    [{ type: "G-EMPTY-ROOM", room: "hal" }],
    objects,
  );
}

/** De enige oplossing van `uniquePuzzle`; de moordenaar is `UNIQUE_KILLER`. */
export const UNIQUE_SOLUTION: Solution = {
  formatVersion: 1,
  placements: { Anna: [0, 1], Bas: [1, 0], Iris: [2, 3], Daan: [3, 2] },
};
export const UNIQUE_KILLER = "Daan";

/**
 * `uniquePuzzle` zonder overbodige clue, met dezelfde oplossing (`UNIQUE_SOLUTION`) en
 * moordenaar Daan. Er is geen globale clue, en Daan "stond onder Iris" en "stond precies twee
 * kolommen rechts van Bas" in plaats van "derde kolom".
 *
 * Met de hand: Anna staat op [0,1]. Bas staat in de keuken, maar rij 0 en kolom 1 zijn bezet:
 * [1,0]. Daan staat twee kolommen rechts van Bas, in kolom 2; voor Iris blijft kolom 3. Daan
 * staat onder Iris: Iris [2,3], Daan [3,2], samen in de garage.
 *
 * Twee clues zijn hier logisch overbodig, maar vallen buiten V-MINIMAL (§5):
 * - De enige clue van Bas (R-CLUE-0). Zonder "was in de keuken": Daan staat twee kolommen
 *   rechts van Bas, dus Bas in kolom 0 of 1; kolom 1 is van Anna, dus Bas in kolom 0, Daan in
 *   kolom 2 en Iris in kolom 3. Staat Iris op [1,3] in de bar, dan kan niemand bij haar staan
 *   (Bas staat in kolom 0, Daan in kolom 2). Dus Iris [2,3] en Daan [3,2], en Bas [1,0].
 * - De moordregel. Zonder R-KILL-1 volgt alles al uit de clues van de verdachten, zoals in
 *   de redenering hierboven.
 */
export function minimalPuzzle(): Puzzle {
  return puzzleFromMap(QUADRANTS, [
    suspect("Bas", "m", [{ type: "C-ROOM", room: "keuken" }]),
    victim("Iris", "v"),
    suspect("Anna", "v", [
      { type: "C-ROW", k: 0 },
      { type: "C-COL", k: 1 },
    ]),
    suspect("Daan", "m", [
      { type: "C-DIR", direction: "onder", person: "Iris" },
      { type: "C-OFFSET", direction: "rechts", person: "Bas", k: 2 },
    ]),
  ]);
}

/**
 * Geen oplossing: `uniquePuzzle`, maar Bas "was in de keuken" én "was niet in de keuken".
 * Er zijn geen objecten, dus er zijn (4!)² = 576 volledige plaatsingen.
 */
export function contradictoryPuzzle(): Puzzle {
  const puzzle = uniquePuzzle();
  puzzle.persons[0]?.clues.push({ type: "C-ROOM", room: "keuken", negated: true });
  return puzzle;
}

/**
 * Acht oplossingen, met per verdachte één zwakke clue: Anna "bovenste rij", Bas "tweede rij",
 * Daan "derde rij".
 *
 * Met de hand: Iris staat in rij 3. Anna en Bas staan in rij 0 en 1, dus in de keuken of de
 * bar. In de kamer van Iris (hal of garage) kan dus alleen Daan nog staan, en de moordregel
 * vraagt dat hij er staat: Iris en Daan allebei in kolom 0 en 1, of allebei in kolom 2 en 3.
 * Dat zijn 4 manieren, en Anna en Bas verdelen de andere twee kolommen op 2 manieren: 8.
 */
export function manySolutionsPuzzle(): Puzzle {
  return puzzleFromMap(QUADRANTS, [
    suspect("Bas", "m", [{ type: "C-ROW", k: 1 }]),
    victim("Iris", "v"),
    suspect("Anna", "v", [{ type: "C-ROW", k: 0 }]),
    suspect("Daan", "m", [{ type: "C-ROW", k: 2 }]),
  ]);
}

/*
 * De kwadranten met een hal die een cel van de garage afsnoept:
 *
 *        c0 c1 c2 c3
 *   r0    K  K  B  B
 *   r1    K  K  B  B
 *   r2    H  H  G  G
 *   r3    H  H  H  G
 */
const WIDE_HALL = ["KKBB", "KKBB", "HHGG", "HHHG"];

/**
 * De moordregel beslist. Clues: Anna "bovenste rij" en "tweede kolom"; Bas "was in de
 * keuken"; Daan "derde rij".
 *
 * Met de hand: Anna [0,1] en Bas [1,0], zoals bij `uniquePuzzle`. Daan staat in rij 2, Iris
 * dus in rij 3, in de kolommen 2 en 3. Twee plaatsingen maken alle clues van de verdachten waar:
 * - Daan [2,2], Iris [3,3]: allebei in de garage, de moordregel is waar;
 * - Daan [2,3], Iris [3,2]: Iris staat alleen in de hal, de moordregel is onwaar.
 */
export function killRulePuzzle(): Puzzle {
  return puzzleFromMap(WIDE_HALL, [
    suspect("Bas", "m", [{ type: "C-ROOM", room: "keuken" }]),
    victim("Iris", "v"),
    suspect("Anna", "v", [
      { type: "C-ROW", k: 0 },
      { type: "C-COL", k: 1 },
    ]),
    suspect("Daan", "m", [{ type: "C-ROW", k: 2 }]),
  ]);
}

/** De enige oplossing van `killRulePuzzle`; de moordenaar is Daan. */
export const KILL_RULE_SOLUTION: Solution = {
  formatVersion: 1,
  placements: { Anna: [0, 1], Bas: [1, 0], Daan: [2, 2], Iris: [3, 3] },
};

/**
 * Een 3×3-puzzel zonder objecten en zonder oplossing: Anna "bovenste rij" én "niet de
 * bovenste rij". Er zijn (3!)² = 36 volledige plaatsingen.
 *
 *        c0 c1 c2
 *   r0    K  K  B
 *   r1    K  K  B
 *   r2    H  H  H
 */
export function unsolvable3x3(): Puzzle {
  return puzzleFromMap(
    ["KKB", "KKB", "HHH"],
    [
      suspect("Anna", "v", [
        { type: "C-ROW", k: 0 },
        { type: "C-ROW", k: 0, negated: true },
      ]),
      victim("Iris", "v"),
      suspect("Bas", "m", [{ type: "C-COL", k: 0 }]),
    ],
  );
}

/**
 * Een 2×2-puzzel met precies één oplossing, moordenaar Bas. Clue: Bas "bovenste rij".
 *
 *        c0 c1
 *   r0    K  B
 *   r1    B  B
 *
 * Met de hand: er zijn (2!)² = 4 volledige plaatsingen. Op de diagonaal [0,0] en [1,1] staat
 * het slachtoffer alleen. Blijft [0,1] en [1,0], allebei de bar; Bas staat in rij 0.
 */
export function tiny2x2(): Puzzle {
  return puzzleFromMap(["KB", "BB"], [victim("Iris", "v"), suspect("Bas", "m", [{ type: "C-ROW", k: 0 }])]);
}

/** De enige oplossing van `tiny2x2`. */
export const TINY_SOLUTION: Solution = { formatVersion: 1, placements: { Bas: [0, 1], Iris: [1, 0] } };

/**
 * Een 3×3-puzzel waarin geen enkele plaatsing aan R-PLACE en R-KILL voldoet: elke kamer is
 * precies één volledige kolom. Door R-PLACE-2 staat er in elke kolom, en dus in elke kamer,
 * precies één persoon, terwijl de moordregel er twee vraagt in de kamer van het slachtoffer.
 *
 *        c0 c1 c2
 *   r0    K  B  H
 *   r1    K  B  H
 *   r2    K  B  H
 *
 * Clues: Anna "bovenste rij" en "was niet in de keuken"; Bas "eerste kolom"; globaal "de bar
 * was niet leeg" en "er was geen lege kamer". Zonder de moordregel zijn de clues van Anna en
 * Bas elk in een deel van de (3!)² = 36 plaatsingen onwaar; de twee globale clues zijn in
 * alle 36 waar.
 */
export function columnRooms3x3(): Puzzle {
  return puzzleFromMap(
    ["KBH", "KBH", "KBH"],
    [
      suspect("Anna", "v", [
        { type: "C-ROW", k: 0 },
        { type: "C-ROOM", room: "keuken", negated: true },
      ]),
      victim("Iris", "v"),
      suspect("Bas", "m", [{ type: "C-COL", k: 0 }]),
    ],
    [{ type: "G-EMPTY-ROOM", room: "bar", negated: true }, { type: "G-NO-EMPTY" }],
  );
}
