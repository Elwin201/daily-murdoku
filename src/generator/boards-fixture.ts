import type { Cell, Person, Puzzle, PuzzleObject, Room } from "../model/puzzle.js";
import type { Solution } from "../model/solution.js";

/*
 * Borden zonder clues voor de tests van candidateClues (story 6b), naast de golden fixtures.
 * Het zijn geen geldige puzzels (V-CLUE-PER-PERSON: de verdachten hebben geen clues) en ze
 * staan daarom niet in src/fixtures/golden/. Elk bord is met de hand uitgewerkt, zodat een
 * test het kan vergelijken met een uitkomst die niet uit de implementatie komt. Alleen voor tests.
 */

export interface Board {
  puzzle: Puzzle;
  solution: Solution;
}

function suspect(name: string, gender: "m" | "v"): Person {
  return { name, gender, role: "suspect", clues: [] };
}

function victim(name: string, gender: "m" | "v"): Person {
  return { name, gender, role: "victim", clues: [{ type: "R-KILL-1" }] };
}

function board(
  size: number,
  rooms: Room[],
  roomGrid: string[][],
  objects: PuzzleObject[],
  persons: Person[],
  placements: Record<string, Cell>,
): Board {
  return {
    puzzle: { formatVersion: 1, size, difficulty: "makkelijk", rooms, roomGrid, objects, persons, globalClues: [] },
    solution: { formatVersion: 1, placements },
  };
}

/**
 * 3×3, de valkuil van V-CLUE-INFORMATIVE: een cel die op het bord vrij is, maar waar door
 * R-PLACE nooit iemand kan staan.
 *
 *        c0 c1 c2
 *   r0    K  B  B     Eva (slachtoffer) [0,1]
 *   r1    H  B* B*    Bas [1,0]; tafel op [1,1] en [1,2]
 *   r2    H  B  B     Anna [2,2]
 *
 * Rij 1 heeft alleen [1,0] als bezetbare cel: daar staat altijd iemand, in de hal. Kolom 0 is
 * dan bezet, dus in de keuken ([0,0]) staat nooit iemand, al is die cel vrij. R-KILL-1: de hal
 * heeft dan één persoon, dus staat het slachtoffer niet op [1,0] en delen het slachtoffer en
 * één verdachte de bar. Dat zijn 2 (wie op [1,0] staat) × 2 (rij 0 of 2) × 2 (kolom) = 8
 * plaatsingen.
 */
export function trapBoard(): Board {
  return board(
    3,
    [
      { id: "k", name: "Keuken" },
      { id: "l", name: "Hal" },
      { id: "m", name: "Bar" },
    ],
    [
      ["k", "m", "m"],
      ["l", "m", "m"],
      ["l", "m", "m"],
    ],
    [{ type: "table", cells: [[1, 1], [1, 2]] }],
    [suspect("Anna", "v"), suspect("Bas", "m"), victim("Eva", "v")],
    { Eva: [0, 1], Anna: [2, 2], Bas: [1, 0] },
  );
}

/**
 * 3×3 waarin het slachtoffer in twee kamers kan staan: dan kan G-COUNT-ROOM met k = 2 bij
 * N = 3 informatief zijn (R-CLUE-8: `0 ≤ k ≤ max(2, N − 2)`, dus tot en met 2, niet tot 1).
 *
 *        c0 c1 c2
 *   r0    A  A  A     Eva (slachtoffer) [0,1]
 *   r1    A  B  B     Bas [1,0]
 *   r2    B  B  B     Anna [2,2]
 *
 * Rij 0 ligt in A en rij 2 in B. De persoon in rij 1 staat in A (kolom 0) of in B. Is dat A, dan
 * heeft A twee personen en B één; anders heeft B er twee en A één. R-KILL-1 vraagt twee personen in
 * de kamer van het slachtoffer, dus een plaatsing is geldig als het slachtoffer in een kamer met
 * precies twee staat. In de oplossing zijn dat Eva en Bas in A.
 */
export function tinyBoard(): Board {
  return board(
    3,
    [
      { id: "a", name: "Bar" },
      { id: "b", name: "Hal" },
    ],
    [
      ["a", "a", "a"],
      ["a", "b", "b"],
      ["b", "b", "b"],
    ],
    [],
    [suspect("Anna", "v"), suspect("Bas", "m"), victim("Eva", "v")],
    { Eva: [0, 1], Bas: [1, 0], Anna: [2, 2] },
  );
}

/**
 * 5×5 met een kamer van drie personen in de oplossing: "samen met" en "alleen met" vallen daar uit elkaar.
 *
 *        c0 c1 c2 c3 c4
 *   r0    A  A  A  A  A     Eva (slachtoffer) [0,0]
 *   r1    A  A  A  A  A     Anna [1,1]
 *   r2    B  B  C  C  C     Bas [2,2]
 *   r3    B  B  C  C  C     Cor [3,3]
 *   r4    B  B  C  C  C     Daan [4,4]
 *
 * Bas, Cor en Daan staan met zijn drieën in de serre (C): Bas was samen met Cor, maar niet alleen met Cor.
 */
export function crowdBoard(): Board {
  const bar = ["a", "a", "a", "a", "a"];
  const onder = ["b", "b", "c", "c", "c"];
  return board(
    5,
    [
      { id: "a", name: "Bar" },
      { id: "b", name: "Hal" },
      { id: "c", name: "Serre" },
    ],
    [bar, [...bar], onder, [...onder], [...onder]],
    [],
    [suspect("Anna", "v"), suspect("Bas", "m"), suspect("Cor", "m"), suspect("Daan", "m"), victim("Eva", "v")],
    { Eva: [0, 0], Anna: [1, 1], Bas: [2, 2], Cor: [3, 3], Daan: [4, 4] },
  );
}

/**
 * 4×4 met twee kamers van twee rijen: in elke plaatsing staan er twee personen in elke kamer.
 *
 *        c0 c1 c2 c3
 *   r0    K* K* K  K     Anna [0,0]; tapijt op [0,0] en [0,1]
 *   r1    K  K  K  K     Eva (slachtoffer) [1,3]
 *   r2    H  H  H  H     Bas [2,1]
 *   r3    H  H  H  H     Cor [3,2]
 *
 * Alle 4! × 4! = 576 plaatsingen volgens R-PLACE zijn geldig: R-KILL-1 is altijd waar.
 */
export function halvesBoard(): Board {
  const keuken = ["a", "a", "a", "a"];
  const hal = ["b", "b", "b", "b"];
  return board(
    4,
    [
      { id: "a", name: "Keuken" },
      { id: "b", name: "Hal" },
    ],
    [keuken, [...keuken], hal, [...hal]],
    [{ type: "rug", cells: [[0, 0], [0, 1]] }],
    [suspect("Anna", "v"), suspect("Bas", "m"), suspect("Cor", "m"), victim("Eva", "v")],
    { Anna: [0, 0], Eva: [1, 3], Bas: [2, 1], Cor: [3, 2] },
  );
}

/**
 * 5×5, een oneven N: max(2, N − 2) = 3 voor G-COUNT-ROOM, en de bar (twee rijen) heeft altijd
 * twee personen.
 *
 *        c0 c1 c2 c3 c4
 *   r0    B  B  B  B  B*    Anna [0,4] op het bed
 *   r1    B  B  B  B  B     Bas [1,0]
 *   r2    H* H  H  S  S     Daan [2,3]; bank op [2,0] en [3,0]
 *   r3    H* H  H  S* S     Femke [3,2]; plant op [3,3]
 *   r4    H  H  H  S  S     Eva (slachtoffer) [4,1]
 */
export function fiveBoard(): Board {
  const bar = ["a", "a", "a", "a", "a"];
  const rij = ["b", "b", "b", "c", "c"];
  return board(
    5,
    [
      { id: "a", name: "Bar" },
      { id: "b", name: "Hal" },
      { id: "c", name: "Serre" },
    ],
    [bar, [...bar], rij, [...rij], [...rij]],
    [
      { type: "sofa", cells: [[2, 0], [3, 0]] },
      { type: "plant", cells: [[3, 3]] },
      { type: "bed", cells: [[0, 4]] },
    ],
    [suspect("Anna", "v"), suspect("Bas", "m"), suspect("Daan", "m"), suspect("Femke", "v"), victim("Eva", "v")],
    { Anna: [0, 4], Bas: [1, 0], Daan: [2, 3], Femke: [3, 2], Eva: [4, 1] },
  );
}

/**
 * 6×6 met alle elf de blokkerende objecttypen en een paar bezetbare, in zes kamers van 2×3
 * (K Keuken, H Hal, B Bar, S Serre, G Garage, F Kantoor).
 *
 *        c0        c1        c2        c3        c4        c5
 *   r0    K Eva     K tafel   K         H bank    H         H bed
 *   r1    K         K bureau  K Anna    H         H         H plant
 *   r2    B cactus  B         B stoel   S         S Bas     S kast
 *   r3    B tapijt  B tapijt  B boekpl. S tv      S         S
 *   r4    G piano   G kruk    G         F         F haard   F Femke
 *   r5    G         G         G standb. F Koen    F ton     F
 *
 * Daan staat op het tapijt [3,1], dat met [3,0] één object is van twee cellen. Eva (het
 * slachtoffer) en Anna delen de keuken; Bas staat alleen in de serre, Daan alleen in de bar,
 * Femke en Koen delen het kantoor; de hal en de garage zijn leeg.
 */
export function blockersBoard(): Board {
  const kamers = [
    ["k", "k", "k", "h", "h", "h"],
    ["k", "k", "k", "h", "h", "h"],
    ["b", "b", "b", "s", "s", "s"],
    ["b", "b", "b", "s", "s", "s"],
    ["g", "g", "g", "f", "f", "f"],
    ["g", "g", "g", "f", "f", "f"],
  ];
  return board(
    6,
    [
      { id: "k", name: "Keuken" },
      { id: "h", name: "Hal" },
      { id: "b", name: "Bar" },
      { id: "s", name: "Serre" },
      { id: "g", name: "Garage" },
      { id: "f", name: "Kantoor" },
    ],
    kamers,
    [
      { type: "table", cells: [[0, 1]] },
      { type: "desk", cells: [[1, 1]] },
      { type: "plant", cells: [[1, 5]] },
      { type: "cactus", cells: [[2, 0]] },
      { type: "cabinet", cells: [[2, 5]] },
      { type: "bookshelf", cells: [[3, 2]] },
      { type: "tv", cells: [[3, 3]] },
      { type: "piano", cells: [[4, 0]] },
      { type: "fireplace", cells: [[4, 4]] },
      { type: "statue", cells: [[5, 2]] },
      { type: "barrel", cells: [[5, 4]] },
      { type: "sofa", cells: [[0, 3]] },
      { type: "bed", cells: [[0, 5]] },
      { type: "chair", cells: [[2, 2]] },
      { type: "rug", cells: [[3, 0], [3, 1]] },
      { type: "stool", cells: [[4, 1]] },
    ],
    [
      suspect("Anna", "v"),
      suspect("Bas", "m"),
      suspect("Daan", "m"),
      suspect("Femke", "v"),
      suspect("Koen", "m"),
      victim("Eva", "v"),
    ],
    { Eva: [0, 0], Anna: [1, 2], Bas: [2, 4], Daan: [3, 1], Femke: [4, 5], Koen: [5, 3] },
  );
}
