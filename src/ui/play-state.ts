import { isObjectType, isOccupiable } from "../model/catalog.js";
import type { Cell, Puzzle } from "../model/puzzle.js";
import type { Solution } from "../model/solution.js";
import { cellCoordinate } from "./board.js";

/*
 * De speltoestand van het speelscherm (spec §9.4): wie gekozen is en wie waar staat. Elke
 * stap van de speler is een pure functie: ze geeft een nieuwe toestand terug en wijzigt de
 * puzzel en de vorige toestand niet. De pagina (play.ts) tekent bord en dossier opnieuw uit
 * de toestand (`renderBoard`, `renderDossier`).
 *
 * Deze code draait in de browser: ze importeert alleen uit src/ui/ en src/model/, en gebruikt
 * geen DOM en geen Node-module.
 */

export interface PlayState {
  /** UI-SELECT: de naam van de gekozen persoon, of `null` als niemand gekozen is. */
  readonly selected: string | null;
  /** Wie op het bord staat: persoonsnaam naar cel. Twee personen staan nooit op dezelfde cel (R-PLACE-3). */
  readonly placements: ReadonlyMap<string, Cell>;
  /** Wat de pagina meldt in de live-regio (UI-BLOCKED-CLICK, UI-KEYS), of `null` als er niets te melden is. */
  readonly message: string | null;
}

/** UI-BLOCKED-CLICK: de melding bij een klik op een cel met een blokkerend object. */
export const MESSAGE_BLOCKED = "Op dit object kan niemand staan.";

/** UI-PREVIEW: de melding na "Toon oplossing (alleen preview)". */
export const MESSAGE_SOLUTION_SHOWN = "De oplossing staat op het bord.";

/** De toestand bij het openen van de pagina: niemand gekozen, niemand op het bord, geen melding. */
export function initialPlayState(): PlayState {
  return { selected: null, placements: new Map(), message: null };
}

/** R-OBJ-1: staat op deze cel een blokkerend object? */
function isBlocked(puzzle: Puzzle, [row, col]: Cell): boolean {
  const object = puzzle.objects.find((candidate) => candidate.cells.some(([r, c]) => r === row && c === col));
  return object !== undefined && isObjectType(object.type) && !isOccupiable(object.type);
}

/** De naam van de persoon op deze cel, of `undefined` als er niemand staat. */
function personAt(state: PlayState, [row, col]: Cell): string | undefined {
  for (const [name, [r, c]] of state.placements) {
    if (r === row && c === col) return name;
  }
  return undefined;
}

/**
 * UI-SELECT: een klik op een persoon in het dossier. Was hij niet gekozen, dan is hij het nu,
 * en niemand anders; was hij het wel, dan is niemand meer gekozen. Een eerdere melding
 * verdwijnt. Een naam die niet in de puzzel staat geeft een fout.
 */
export function togglePerson(puzzle: Puzzle, state: PlayState, name: string): PlayState {
  if (!puzzle.persons.some((person) => person.name === name)) {
    throw new Error(`${JSON.stringify(name)} is geen persoon van deze puzzel`);
  }
  return { ...state, selected: state.selected === name ? null : name, message: null };
}

/**
 * Een klik op een cel van het bord.
 *
 * - UI-BLOCKED-CLICK: op een cel met een blokkerend object (R-OBJ-1) komt niemand te staan;
 *   de melding is `MESSAGE_BLOCKED` en een gekozen persoon blijft gekozen.
 * - UI-PLACE, met een gekozen persoon: hij komt op de cel te staan, ook als hij al ergens
 *   anders stond. Stond er een ander, dan gaat die van het bord (R-PLACE-3). Daarna is niemand
 *   gekozen. De melding noemt de persoon en de cel volgens UI-COORD (UI-KEYS).
 * - UI-PLACE, zonder keuze op een cel met een persoon: die gaat van het bord en is gekozen.
 * - Zonder keuze op een vrije cel: er gebeurt niets, de toestand komt ongewijzigd terug.
 *
 * Een cel buiten het bord geeft een fout.
 */
export function clickCell(puzzle: Puzzle, state: PlayState, cell: Cell): PlayState {
  const [row, col] = cell;
  const onBoard = (index: number): boolean => Number.isInteger(index) && index >= 0 && index < puzzle.size;
  if (!onBoard(row) || !onBoard(col)) {
    throw new Error(`cel [${row}, ${col}] ligt buiten het bord van ${puzzle.size} × ${puzzle.size}`);
  }
  if (isBlocked(puzzle, cell)) {
    return { ...state, message: MESSAGE_BLOCKED };
  }

  const occupant = personAt(state, cell);
  const coordinate = cellCoordinate(cell);
  const placements = new Map(state.placements);
  if (state.selected !== null) {
    let message = `${state.selected} staat op ${coordinate}.`;
    if (occupant !== undefined && occupant !== state.selected) {
      placements.delete(occupant);
      message += ` ${occupant} is van het bord gehaald.`;
    }
    placements.set(state.selected, [row, col]);
    return { selected: null, placements, message };
  }
  if (occupant !== undefined) {
    placements.delete(occupant);
    return { selected: occupant, placements, message: `${occupant} is opgepakt van ${coordinate}.` };
  }
  return state;
}

/**
 * UI-PREVIEW: "Toon oplossing (alleen preview)": alle personen van de puzzel komen op hun cel
 * uit de oplossing te staan, zoals bij plaatsen met UI-PLACE; daarna is niemand gekozen. Wie
 * er stond of gekozen was, doet er niet toe: de nieuwe toestand hangt alleen van de oplossing
 * af. Mist de oplossing een persoon van de puzzel, dan geeft de functie een fout.
 */
export function showSolution(puzzle: Puzzle, solution: Solution): PlayState {
  const placements = new Map<string, Cell>();
  for (const { name } of puzzle.persons) {
    // `Object.hasOwn`: de sleutels komen uit JSON, dus ook "toString" is geen plaatsing.
    const cell = Object.hasOwn(solution.placements, name) ? solution.placements[name] : undefined;
    if (cell === undefined) {
      throw new Error(`de oplossing heeft geen cel voor ${JSON.stringify(name)}`);
    }
    placements.set(name, [cell[0], cell[1]]);
  }
  return { selected: null, placements, message: MESSAGE_SOLUTION_SHOWN };
}
