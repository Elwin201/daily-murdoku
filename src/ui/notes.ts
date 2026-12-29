import type { Cell, Puzzle } from "../model/puzzle.js";
import { cellKey } from "./board.js";
import type { PlayState } from "./play-state.js";

/*
 * De potloodnotities (spec §9.4, UI-NOTE, besluit V90) als pure functies zonder DOM: hoe een notitie
 * heet in `PlayState.notes`, en welke notities op een cel te zien zijn. Zetten en uitgummen doet de
 * speltoestand (`clickCell` in play-state.ts), met het potlood aan (UI-PENCIL).
 *
 * Deze code draait in de browser: ze importeert alleen uit src/ui/ en src/model/.
 */

/** De sleutel van een notitie in `PlayState.notes`: de persoon en de cel. Twee verschillende notities hebben nooit dezelfde sleutel. */
export function noteKey(person: string, [row, col]: Cell): string {
  return JSON.stringify([person, row, col]);
}

/**
 * UI-NOTE: de namen van de personen van wie op deze cel een notitie te zien is, in de volgorde van
 * `persons`. Een notitie is alleen te zien op een cel waar niemand staat en die niet is
 * doorgestreept, en alleen als haar persoon niet op het bord staat. Alle andere notities blijven in
 * de toestand, uit beeld.
 */
export function visibleNotes(puzzle: Puzzle, { placements, crossed, notes }: PlayState, cell: Cell): readonly string[] {
  const key = cellKey(cell);
  if (crossed.has(key) || [...placements.values()].some((taken) => cellKey(taken) === key)) return [];
  return puzzle.persons.map(({ name }) => name).filter((name) => !placements.has(name) && notes.has(noteKey(name, cell)));
}

/** UI-PENCIL, UI-NOTE: namen achter elkaar: "Julia", "Julia en Lotte" of "Henk, Julia en Lotte". */
export function nameList(names: readonly string[]): string {
  return names.length < 2 ? names.join("") : `${names.slice(0, -1).join(", ")} en ${names.at(-1)}`;
}
