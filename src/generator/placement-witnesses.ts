import { isOccupiable } from "../model/catalog.js";
import { FORMAT_VERSION } from "../model/format.js";
import type { Cell, Puzzle } from "../model/puzzle.js";
import type { Solution } from "../model/solution.js";

/*
 * V-CLUE-INFORMATIVE voor de generator: een clue is informatief als hij onwaar is in minstens
 * één plaatsing op dit bord die voldoet aan R-PLACE en R-KILL. Zo'n plaatsing heet hier een
 * geldige plaatsing. De generator rekent dit zelf uit en vraagt het niet aan de verifier (S-2).
 *
 * Een 6×6-bord heeft tot 518.400 geldige plaatsingen. Elke clue in elk daarvan nagaan is te
 * duur: een clue die niets zegt, blijft tot de laatste plaatsing over. Maar een clue leest
 * maar een klein deel van een plaatsing:
 * - de cel van zijn eigen persoon (C-ROOM, C-ON, C-BESIDE, C-ROW, C-COL, C-ROOM-CORNER);
 * - de cellen van zijn eigen persoon en van de persoon die hij noemt (C-DIR, C-OFFSET);
 * - in welke kamer elke persoon staat (C-ALONE, C-WITH, C-ALONE-WITH, C-WITH-GENDER en de
 *   globale clues).
 * Twee geldige plaatsingen die in dat deel gelijk zijn, maken de clue allebei waar of allebei
 * onwaar. Het is dus genoeg om van elk verschillend deel één plaatsing te bewaren, een
 * getuige, en de clue alleen in die getuigen na te gaan. Dat zijn er per soort hooguit een
 * paar duizend in plaats van een half miljoen.
 *
 * Dit bestand somt de geldige plaatsingen één keer op en bewaart de getuigen. Het kent geen
 * clues: welke getuigen bij welk clue-type horen, staat in candidate-clues.ts, en of een clue
 * waar is in een getuige, zeggen de gedeelde clue-predicaten.
 */

/** De getuigen van één bord. Elke getuige is een volledige plaatsing die voldoet aan R-PLACE en R-KILL. */
export interface Witnesses {
  /** Voor elke cel waar `person` in een geldige plaatsing staat: één geldige plaatsing met hem op die cel. */
  ofCell(person: string): readonly Solution[];
  /**
   * Voor elk paar cellen waar `a` en `b` in een geldige plaatsing samen staan: één geldige
   * plaatsing met hen op die cellen. De volgorde van `a` en `b` maakt niet uit.
   */
  ofCellPair(a: string, b: string): readonly Solution[];
  /** Voor elke verdeling van alle personen over de kamers in een geldige plaatsing: één geldige plaatsing. */
  ofRooms: readonly Solution[];
}

/** Leest een plek waarvan de aanroeper weet dat ze bestaat; `noUncheckedIndexedAccess` kan dat niet zien. */
function at<T>(items: ArrayLike<T>, index: number): T {
  return items[index] as T;
}

/**
 * Somt alle plaatsingen op die voldoen aan R-PLACE en R-KILL en bewaart de getuigen.
 *
 * Gaat uit van een bord dat aan V-STRUCT voldoet: `N` personen met precies één slachtoffer.
 * De clues in de puzzel worden niet gelezen. De opsomming zet de personen één voor één op een
 * bezetbare cel in een vrije rij en kolom: dat zijn hooguit `(N!)²` plaatsingen, 518.400 bij
 * `N = 6`. De getuigen staan in de volgorde waarin de opsomming ze tegenkomt, dus twee keer
 * hetzelfde bord geeft twee keer hetzelfde resultaat (G-1).
 */
export function placementWitnesses(puzzle: Puzzle): Witnesses {
  const { size, persons } = puzzle;
  const cellCount = size * size;
  const personCount = persons.length;
  const victim = persons.findIndex((person) => person.role === "victim");
  if (victim === -1) {
    throw new Error("de puzzel heeft geen slachtoffer");
  }

  // Een cel `[r, c]` heeft het nummer `r * N + c`; een kamer is haar index in `rooms`.
  const roomIds = puzzle.rooms.map((room) => room.id);
  const roomOfCell = puzzle.roomGrid.flatMap((row) => row.map((id) => roomIds.indexOf(id)));
  const blocked = new Uint8Array(cellCount);
  for (const object of puzzle.objects) {
    if (!isOccupiable(object.type)) {
      for (const [r, c] of object.cells) {
        blocked[r * size + c] = 1;
      }
    }
  }

  // De plaatsing in opbouw: per persoon zijn cel en zijn kamer.
  const cellOf = new Int32Array(personCount);
  const roomOf = new Int32Array(personCount);
  const rowUsed = new Uint8Array(size);
  const colUsed = new Uint8Array(size);

  // Wat al een getuige heeft. Een paar personen `i < j` heeft het nummer `i * aantal + j`.
  const seenCell = persons.map(() => new Uint8Array(cellCount));
  const seenPair = persons.flatMap(() => persons.map(() => new Uint8Array(cellCount * cellCount)));
  const seenRooms = new Set<string>();
  const byCell: Solution[][] = persons.map(() => []);
  const byPair: Solution[][] = persons.flatMap(() => persons.map(() => []));
  const byRooms: Solution[] = [];

  /** De lijsten waarin de plaatsing in opbouw iets nieuws laat zien. */
  const fresh: Solution[][] = [];

  const record = (): void => {
    // R-KILL-1: de kamer van het slachtoffer bevat precies twee personen.
    const victimRoom = at(roomOf, victim);
    let inVictimRoom = 0;
    for (let person = 0; person < personCount; person++) {
      if (at(roomOf, person) === victimRoom) {
        inVictimRoom++;
      }
    }
    if (inVictimRoom !== 2) {
      return;
    }

    fresh.length = 0;
    for (let i = 0; i < personCount; i++) {
      const cell = at(cellOf, i);
      const cells = at(seenCell, i);
      if (cells[cell] === 0) {
        cells[cell] = 1;
        fresh.push(at(byCell, i));
      }
      for (let j = i + 1; j < personCount; j++) {
        const pairs = at(seenPair, i * personCount + j);
        const pair = cell * cellCount + at(cellOf, j);
        if (pairs[pair] === 0) {
          pairs[pair] = 1;
          fresh.push(at(byPair, i * personCount + j));
        }
      }
    }
    const rooms = roomOf.join(",");
    if (!seenRooms.has(rooms)) {
      seenRooms.add(rooms);
      fresh.push(byRooms);
    }
    if (fresh.length === 0) {
      return;
    }
    // Object.fromEntries: ook een naam als "__proto__" wordt een eigen sleutel.
    const witness: Solution = {
      formatVersion: FORMAT_VERSION,
      placements: Object.fromEntries(
        persons.map((person, index): [string, Cell] => {
          const cell = at(cellOf, index);
          return [person.name, [Math.floor(cell / size), cell % size]];
        }),
      ),
    };
    for (const list of fresh) {
      list.push(witness);
    }
  };

  const place = (person: number): void => {
    if (person === personCount) {
      record();
      return;
    }
    for (let r = 0; r < size; r++) {
      if (rowUsed[r] === 1) {
        continue;
      }
      for (let c = 0; c < size; c++) {
        const cell = r * size + c;
        if (colUsed[c] === 1 || blocked[cell] === 1) {
          continue;
        }
        rowUsed[r] = 1;
        colUsed[c] = 1;
        cellOf[person] = cell;
        roomOf[person] = at(roomOfCell, cell);
        place(person + 1);
        rowUsed[r] = 0;
        colUsed[c] = 0;
      }
    }
  };
  place(0);

  const indexOf = (name: string): number => {
    const index = persons.findIndex((person) => person.name === name);
    if (index === -1) {
      throw new Error(`de puzzel heeft geen persoon ${JSON.stringify(name)}`);
    }
    return index;
  };
  return {
    ofCell: (person) => at(byCell, indexOf(person)),
    ofCellPair: (a, b) => {
      const i = indexOf(a);
      const j = indexOf(b);
      return at(byPair, Math.min(i, j) * personCount + Math.max(i, j));
    },
    ofRooms: byRooms,
  };
}
