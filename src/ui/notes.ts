import type { Cell, Person, Puzzle } from "../model/puzzle.js";
import { cellKey } from "./cell-key.js";
import { escapeHtml } from "./html.js";
import type { PlayState } from "./play-state.js";
import { renderFaces } from "./portrait.js";

/*
 * De potloodnotities (spec §9.4, UI-NOTE, besluit V90) als pure functies zonder DOM: hoe een notitie
 * heet in `PlayState.notes`, welke notities op een cel te zien zijn, en hun gezichtjes als HTML. Zetten
 * en uitgummen doet de speltoestand (`clickCell` in play-state.ts), met het potlood aan (UI-PENCIL). De
 * maat en de plaats van een gezichtje staan in board-css.ts.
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

/** UI-NOTE: hoeveel gezichtjes er naast elkaar staan. */
const PER_ROW = 3;

/**
 * UI-NOTE: de gezichtjes van `names`, de zichtbare notities op één cel (`visibleNotes`), als HTML; zonder notities "". `persons`
 * zijn alle personen van de puzzel: zij bepalen samen wie welk gezicht krijgt (UI-PORTRAIT). `nameLines` is het aantal regels van
 * de kamernaam boven in de cel (`roomNameLines`); staan dat er misschien twee, dan is er maar één rij.
 *
 * In `span.notes` staat per gezichtje een `span.note` met `data-person`, dat van het slachtoffer ook met `note-victim`. Passen ze
 * er niet allemaal, dan staat op de laatste plaats `span.note-more` met "+{n}". `--rows` en `--cols` zijn het aantal rijen
 * en kolommen waar de stijl de maat uit haalt: ook één gezichtje is zo breed als een van twee. Het is versiering voor een
 * schermlezer: de naam van de cel noemt iedereen (UI-A11Y).
 */
export function renderNotes(persons: readonly Person[], names: readonly string[], nameLines: 0 | 1 | 2): string {
  if (names.length === 0) return "";
  const rows = nameLines === 2 || names.length <= PER_ROW ? 1 : 2;
  const places = rows * PER_ROW;
  const shown = names.length > places ? names.slice(0, places - 1) : names;
  const faces = renderFaces(persons);
  const notes = persons.flatMap(({ name, role }, index) =>
    shown.includes(name) ? [`<span class="note${role === "victim" ? " note-victim" : ""}" data-person="${escapeHtml(name)}">${faces[index]}</span>`] : [],
  );
  if (shown.length < names.length) notes.push(`<span class="note note-more">+${names.length - shown.length}</span>`);
  const cols = Math.max(2, Math.min(PER_ROW, names.length));
  return `<span class="notes" style="--rows:${rows};--cols:${cols};--name-lines:${nameLines}" aria-hidden="true">${notes.join("")}</span>`;
}
