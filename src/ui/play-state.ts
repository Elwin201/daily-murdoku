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
 * De toestand kent twee teksten (besluit van de product owner bij PR #88). `message` is de
 * melding die de speler ziet, zoals "Op dit object kan niemand staan."; ze verdwijnt bij de
 * volgende stap, of vanzelf na `MESSAGE_DURATION_MS` (de timer zit in play.ts en roept dan
 * `dismissMessage` aan). `announcement` is wat alleen een schermlezer hoort: plaatsen,
 * verplaatsen, verdringen en oppakken. Dat staat niet zichtbaar op de pagina, want het dossier
 * toont de cel al. Een stap zet hooguit een van de twee.
 *
 * Deze code draait in de browser: ze importeert alleen uit src/ui/ en src/model/, en gebruikt
 * geen DOM en geen Node-module.
 */

export interface PlayState {
  /** UI-SELECT: de naam van de gekozen persoon, of `null` als niemand gekozen is. */
  readonly selected: string | null;
  /** Wie op het bord staat: persoonsnaam naar cel. Twee personen staan nooit op dezelfde cel (R-PLACE-3). */
  readonly placements: ReadonlyMap<string, Cell>;
  /** De melding die de speler ziet, in de statusregio (UI-BLOCKED-CLICK), of `null` als er geen is. */
  readonly message: string | null;
  /** Wat de pagina alleen voor een schermlezer aankondigt, in de visueel verborgen live-regio (UI-KEYS), of `null`. */
  readonly announcement: string | null;
}

/** UI-BLOCKED-CLICK: de melding bij een klik op een cel met een blokkerend object. */
export const MESSAGE_BLOCKED = "Op dit object kan niemand staan.";

/** UI-PREVIEW: de aankondiging na "Toon oplossing (alleen preview)", zoals bij een plaatsing (UI-KEYS). */
export const ANNOUNCEMENT_SOLUTION_SHOWN = "De oplossing staat op het bord.";

/**
 * Hoe lang een zichtbare melding blijft staan, in milliseconden: daarna verdwijnt ze vanzelf
 * (besluit van de product owner bij PR #88: "een paar seconden"). Een nieuwe melding of een
 * stap die iets verandert, vervangt haar eerder.
 */
export const MESSAGE_DURATION_MS = 5000;

/** De toestand bij het openen van de pagina: niemand gekozen, niemand op het bord, geen melding en geen aankondiging. */
export function initialPlayState(): PlayState {
  return { selected: null, placements: new Map(), message: null, announcement: null };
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
 * en niemand anders; was hij het wel, dan is niemand meer gekozen. Een eerdere melding en een
 * eerdere aankondiging verdwijnen. Een naam die niet in de puzzel staat geeft een fout.
 */
export function togglePerson(puzzle: Puzzle, state: PlayState, name: string): PlayState {
  if (!puzzle.persons.some((person) => person.name === name)) {
    throw new Error(`${JSON.stringify(name)} is geen persoon van deze puzzel`);
  }
  return { ...state, selected: state.selected === name ? null : name, message: null, announcement: null };
}

/**
 * Een klik op een cel van het bord.
 *
 * - UI-BLOCKED-CLICK: op een cel met een blokkerend object (R-OBJ-1) komt niemand te staan;
 *   de zichtbare melding is `MESSAGE_BLOCKED` en een gekozen persoon blijft gekozen.
 * - UI-PLACE, met een gekozen persoon: hij komt op de cel te staan, ook als hij al ergens
 *   anders stond. Stond er een ander, dan gaat die van het bord (R-PLACE-3). Daarna is niemand
 *   gekozen. De aankondiging noemt de persoon en de cel volgens UI-COORD (UI-KEYS); een
 *   zichtbare melding is er niet.
 * - UI-PLACE, zonder keuze op een cel met een persoon: die gaat van het bord en is gekozen;
 *   ook dat wordt alleen aangekondigd.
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
    return { ...state, message: MESSAGE_BLOCKED, announcement: null };
  }

  const occupant = personAt(state, cell);
  const coordinate = cellCoordinate(cell);
  const placements = new Map(state.placements);
  if (state.selected !== null) {
    let announcement = `${state.selected} staat op ${coordinate}.`;
    if (occupant !== undefined && occupant !== state.selected) {
      placements.delete(occupant);
      announcement += ` ${occupant} is van het bord gehaald.`;
    }
    placements.set(state.selected, [row, col]);
    return { selected: null, placements, message: null, announcement };
  }
  if (occupant !== undefined) {
    placements.delete(occupant);
    return { selected: occupant, placements, message: null, announcement: `${occupant} is opgepakt van ${coordinate}.` };
  }
  return state;
}

/**
 * De zichtbare melding heeft `MESSAGE_DURATION_MS` gestaan en verdwijnt (besluit van de product
 * owner bij PR #88): dezelfde toestand zonder melding. De keuze, de plaatsingen en de
 * aankondiging blijven. Is er geen melding, dan komt de toestand ongewijzigd terug.
 */
export function dismissMessage(state: PlayState): PlayState {
  return state.message === null ? state : { ...state, message: null };
}

/**
 * UI-PREVIEW: "Toon oplossing (alleen preview)": alle personen van de puzzel komen op hun cel
 * uit de oplossing te staan, zoals bij plaatsen met UI-PLACE; daarna is niemand gekozen, en
 * net als een plaatsing wordt het alleen aangekondigd. Wie er stond of gekozen was, doet er
 * niet toe: de nieuwe toestand hangt alleen van de oplossing af. Mist de oplossing een persoon
 * van de puzzel, dan geeft de functie een fout.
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
  return { selected: null, placements, message: null, announcement: ANNOUNCEMENT_SOLUTION_SHOWN };
}
