/*
 * De kamernaam op het bord (spec UI-ROOM, besluit V88). Past een naam niet op één regel in zijn
 * cellen, dan breekt hij op een vaste, leesbare plek, met een koppelteken: "Logeer-kamer".
 *
 * Deze code draait ook in de browser: ze importeert alleen typen.
 */

import type { Cell, Puzzle } from "../model/puzzle.js";

/** Een zacht koppelteken: de browser toont het alleen als hij de regel daar breekt. */
export const SOFT_HYPHEN = "­";

/**
 * De namen uit de kamerlijst (§2.5) die niet zeker op één regel in een cel van een smal bord passen,
 * met hun breekplek. De andere namen (Keuken, Hal, Kelder, Serre, Garage, Bar en Atelier) passen daar
 * altijd.
 */
const BREAKS: readonly string[] = [
  "Woon-kamer",
  "Eet-kamer",
  "Slaap-kamer",
  "Bad-kamer",
  "Biblio-theek",
  "Speel-kamer",
  "Wijn-kelder",
  "Werk-kamer",
  "Logeer-kamer",
  "Biljart-kamer",
  "Bal-zaal",
  "Kan-toor",
  "Was-hok",
];

const BREAK_BY_NAME: ReadonlyMap<string, string> = new Map(
  BREAKS.map((broken) => [broken.replace("-", ""), broken.replace("-", SOFT_HYPHEN)]),
);

/** De naam zoals hij op het bord staat: met een zacht koppelteken op zijn breekplek, als hij die heeft. */
export function breakableRoomName(name: string): string {
  return BREAK_BY_NAME.get(name) ?? name;
}

/** UI-ROOM: waar een kamernaam staat: de eerste cel van de kamer in leesvolgorde, en over hoeveel cellen hij mag doorlopen. */
export interface RoomStart {
  readonly name: string;
  readonly cell: Cell;
  /** Het aantal cellen van de kamer op een rij, vanaf `cell` naar rechts. */
  readonly run: number;
}

/** UI-ROOM: de plaats van elke kamernaam, in leesvolgorde. */
export function roomStarts({ rooms, roomGrid }: Puzzle): RoomStart[] {
  const starts = new Map<string, RoomStart>();
  roomGrid.forEach((ids, row) => {
    ids.forEach((id, col) => {
      const room = rooms.find((candidate) => candidate.id === id);
      if (room === undefined) {
        throw new Error(`cel [${row}, ${col}] verwijst naar ${JSON.stringify(id)}: dat is geen kamer-id uit rooms`);
      }
      if (starts.has(id)) return;
      let run = 1;
      while (ids[col + run] === id) run++;
      starts.set(id, { name: room.name, cell: [row, col], run });
    });
  });
  return [...starts.values()];
}

/**
 * UI-ROOM: de cellen waarin een kamernaam misschien op twee regels staat: hij kan breken, en rechts van zijn cel
 * is er geen cel van dezelfde kamer om over door te lopen. Zo'n naam bedekt de achterste helft van zijn cel.
 */
export function longNameCells(puzzle: Puzzle): Cell[] {
  return roomStarts(puzzle).filter(({ name, run }) => run === 1 && breakableRoomName(name).includes(SOFT_HYPHEN)).map(({ cell }) => cell);
}
