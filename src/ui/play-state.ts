import { isObjectType, isOccupiable } from "../model/catalog.js";
import type { Cell, Puzzle } from "../model/puzzle.js";
import type { Solution } from "../model/solution.js";
import { cellCoordinate, cellKey } from "./board.js";
import { checkPlacement, isRoomMessage } from "./check-placement.js";
import { hintLevels, hintText, isHint } from "./hint.js";
import type { BoardItem, HintSource } from "./hint-choice.js";
import { afterBoardChange, nextHint, NO_HINTS, type HintSeries } from "./hint-series.js";

/*
 * De speltoestand van het speelscherm (spec §9.4): wie gekozen is, wie waar staat, welke cellen
 * zijn doorgestreept en welke clues zijn afgevinkt. Elke stap van de speler is een pure functie: ze geeft een nieuwe toestand terug en wijzigt de
 * puzzel en de vorige toestand niet. De pagina (play.ts) tekent bord en dossier opnieuw uit
 * de toestand (`renderBoard`, `renderDossier`).
 *
 * De toestand kent twee teksten (UI-MESSAGE en UI-ANNOUNCE, besluit V72). `message` is de
 * melding die de speler ziet, zoals "Op dit object kan niemand staan."; ze verdwijnt bij de
 * volgende stap op het bord of de keuze, of vanzelf na `MESSAGE_DURATION_MS` (de timer zit in
 * play.ts en roept dan `dismissMessage` aan). `announcement` is wat alleen een schermlezer
 * hoort: plaatsen, verplaatsen, verdringen, oppakken, doorstrepen en wissen. Dat staat niet
 * zichtbaar op de pagina, want het bord en het dossier tonen het al. Een stap zet hooguit een
 * van de twee. Een clue afvinken is een notitie naast het bord en laat beide teksten zoals ze
 * zijn.
 *
 * Een hint (`askHint`, UI-HINT) is ook een melding, maar verdwijnt niet vanzelf: alleen bij een
 * nieuwe melding of een stap op het bord of de keuze (besluit V84). Dat geldt ook voor de
 * kamermelding van de controle (UI-CHECK, besluit V91): `staysUntilNextStep`.
 *
 * Na "Opgelost" (`checkSolution`) is het bord vergrendeld (`solved`, UI-LOCK): kiezen, plaatsen,
 * oppakken, doorstrepen, wissen, om een hint vragen en nog eens controleren doen niets meer, en de melding
 * "Opgelost. …" blijft staan, welke stap er ook volgt (besluiten V73 en V74). Alleen "Begin
 * opnieuw (alleen preview)" heft dat op (`restartPuzzle`, UI-RESTART).
 *
 * De pagina bewaart de plaatsingen, de doorstrepingen, de vinkjes en `solved` in de opslag van
 * de browser en leest ze bij het openen terug (UI-SAVE, saved-progress.ts).
 *
 * Deze code draait in de browser: ze importeert alleen uit src/ui/ en src/model/ (en via de
 * controle uit de clue-predicaten, en via de hint uit de solver), en gebruikt geen DOM en geen
 * Node-module.
 */

export interface PlayState {
  /** UI-SELECT: de naam van de gekozen persoon, of `null` als niemand gekozen is. */
  readonly selected: string | null;
  /** Wie op het bord staat: persoonsnaam naar cel. Twee personen staan nooit op dezelfde cel (R-PLACE-3). */
  readonly placements: ReadonlyMap<string, Cell>;
  /**
   * UI-CROSS: de doorgestreepte cellen, elk als `cellKey` ("r,c"). Alleen een vrije cel is
   * doorgestreept: nooit een cel met een blokkerend object en nooit een cel waar iemand staat.
   */
  readonly crossed: ReadonlySet<string>;
  /** UI-TICK: de afgevinkte clues, elk als `clueKey`. */
  readonly ticked: ReadonlySet<string>;
  /** De melding die de speler ziet, in de statusregio (UI-MESSAGE), of `null` als er geen is. */
  readonly message: string | null;
  /** Wat de pagina alleen voor een schermlezer aankondigt, in de visueel verborgen live-regio (UI-KEYS), of `null`. */
  readonly announcement: string | null;
  /**
   * UI-LOCK: de controle heeft "Opgelost. …" gemeld en het bord is vergrendeld. Die melding is
   * dan `message` en blijft dat (UI-MESSAGE, besluit V73), en niemand is gekozen (besluit V74).
   */
  readonly solved: boolean;
  /** UI-HINT: de getoonde hint met zijn niveau, en de vorige hints. Ze worden niet bewaard (UI-SAVE). */
  readonly hints: HintSeries;
}

/** UI-BLOCKED-CLICK: de melding bij een klik op een cel met een blokkerend object. */
export const MESSAGE_BLOCKED = "Op dit object kan niemand staan.";

/** UI-PREVIEW: de aankondiging na "Toon oplossing (alleen preview)", zoals bij een plaatsing (UI-KEYS). */
export const ANNOUNCEMENT_SOLUTION_SHOWN = "De oplossing staat op het bord.";

/** UI-CLEAR: de aankondiging na "Wis het bord", alleen voor een schermlezer (UI-KEYS). */
export const ANNOUNCEMENT_BOARD_CLEARED = "Het bord is gewist.";

/** UI-RESTART: de aankondiging na "Begin opnieuw (alleen preview)", alleen voor een schermlezer (UI-KEYS). */
export const ANNOUNCEMENT_RESTARTED = "De puzzel is opnieuw begonnen.";

/**
 * UI-MESSAGE: hoe lang een zichtbare melding blijft staan, in milliseconden: daarna verdwijnt
 * ze vanzelf (minstens 3 en hoogstens 10 seconden; de precieze duur is een bouwkeuze). Een
 * nieuwe melding of een stap op het bord of de keuze vervangt haar eerder; een clue afvinken
 * niet (`tickClue`). "Opgelost. …" verdwijnt niet (`dismissMessage`).
 */
export const MESSAGE_DURATION_MS = 5000;

/**
 * De toestand bij het openen van de pagina: niemand gekozen, niemand op het bord, niets
 * doorgestreept, niets afgevinkt, geen melding en geen aankondiging, niet opgelost en geen
 * vorige hints.
 */
export function initialPlayState(): PlayState {
  return { selected: null, placements: new Map(), crossed: new Set(), ticked: new Set(), message: null, announcement: null, solved: false, hints: NO_HINTS };
}


/**
 * UI-TICK: de sleutel van een clue in `ticked`: de persoon bij wie de clue staat, of `null`
 * voor een globale clue, en de plaats van de clue in `clues` of `globalClues`, 0-gebaseerd.
 * Twee verschillende clues hebben nooit dezelfde sleutel, welke naam een persoon ook heeft.
 */
export function clueKey(person: string | null, index: number): string {
  return JSON.stringify([person, index]);
}

/** R-OBJ-1: staat op deze cel een blokkerend object? */
export function isBlocked(puzzle: Puzzle, [row, col]: Cell): boolean {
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
 *
 * UI-LOCK: op een vergrendeld bord is niemand te kiezen (besluit V74): dezelfde toestand komt
 * terug, met "Opgelost. …" er nog in (UI-MESSAGE).
 */
export function togglePerson(puzzle: Puzzle, state: PlayState, name: string): PlayState {
  if (!puzzle.persons.some((person) => person.name === name)) {
    throw new Error(`${JSON.stringify(name)} is geen persoon van deze puzzel`);
  }
  if (state.solved) return state;
  return { ...state, selected: state.selected === name ? null : name, message: null, announcement: null };
}

/**
 * Een klik op een cel van het bord.
 *
 * - UI-BLOCKED-CLICK: op een cel met een blokkerend object (R-OBJ-1) komt niemand te staan;
 *   de zichtbare melding is `MESSAGE_BLOCKED` en een gekozen persoon blijft gekozen.
 * - UI-PLACE, met een gekozen persoon: hij komt op de cel te staan, ook als hij al ergens
 *   anders stond. Stond er een ander, dan gaat die van het bord (R-PLACE-3). Een doorstreping
 *   op de cel verdwijnt. Daarna is niemand gekozen. De aankondiging noemt de persoon en de cel
 *   volgens UI-COORD (UI-KEYS); een zichtbare melding is er niet.
 * - UI-PLACE, zonder keuze op een cel met een persoon: die gaat van het bord en is gekozen;
 *   ook dat wordt alleen aangekondigd.
 * - UI-CROSS, zonder keuze op een vrije cel (geen blokkerend object, geen persoon): de
 *   doorstreping van de cel gaat aan of uit, ook als de cel gedimd is (UI-DIM). Ook dat wordt
 *   alleen aangekondigd, met de cel volgens UI-COORD.
 *
 * De vinkjes bij de clues blijven bij elke klik staan (UI-TICK).
 *
 * UI-HINT: verandert het bord, dan begint de volgende hint op niveau 1. `hints` onthoudt wat er van
 * het bord verdween, want daarvan hangt af of de vorige hints nog gelden (`afterBoardChange`).
 *
 * UI-LOCK: op een vergrendeld bord doet een klik op een cel niets, ook geen melding bij een
 * blokkerend object (UI-BLOCKED-CLICK, besluit V73): dezelfde toestand komt terug.
 *
 * Een cel buiten het bord geeft een fout.
 */
export function clickCell(puzzle: Puzzle, state: PlayState, cell: Cell): PlayState {
  const [row, col] = cell;
  const onBoard = (index: number): boolean => Number.isInteger(index) && index >= 0 && index < puzzle.size;
  if (!onBoard(row) || !onBoard(col)) {
    throw new Error(`cel [${row}, ${col}] ligt buiten het bord van ${puzzle.size} × ${puzzle.size}`);
  }
  if (state.solved) return state;
  if (isBlocked(puzzle, cell)) {
    return { ...state, message: MESSAGE_BLOCKED, announcement: null };
  }

  const occupant = personAt(state, cell);
  const coordinate = cellCoordinate(cell);
  const placements = new Map(state.placements);
  const crossed = new Set(state.crossed);
  const key = cellKey(cell);
  if (state.selected !== null) {
    const removed: BoardItem[] = [];
    const own = placements.get(state.selected);
    if (own !== undefined) removed.push({ person: state.selected, cell: own });
    let announcement = `${state.selected} staat op ${coordinate}.`;
    if (occupant !== undefined && occupant !== state.selected) {
      placements.delete(occupant);
      removed.push({ person: occupant, cell });
      announcement += ` ${occupant} is van het bord gehaald.`;
    }
    placements.set(state.selected, [row, col]);
    // UI-PLACE: een doorstreping op de cel verdwijnt.
    if (crossed.delete(key)) removed.push({ person: null, cell });
    // Wie op zijn eigen cel wordt gezet, verandert het bord niet.
    const hints = occupant === state.selected ? state.hints : afterBoardChange(state.hints, removed);
    return { ...state, selected: null, placements, crossed, message: null, announcement, hints };
  }
  if (occupant !== undefined) {
    placements.delete(occupant);
    const hints = afterBoardChange(state.hints, [{ person: occupant, cell }]);
    return { ...state, selected: occupant, placements, message: null, announcement: `${occupant} is opgepakt van ${coordinate}.`, hints };
  }
  // UI-CROSS: een vrije cel, en niemand gekozen.
  if (crossed.delete(key)) {
    const hints = afterBoardChange(state.hints, [{ person: null, cell }]);
    return { ...state, crossed, message: null, announcement: `${coordinate} is niet meer doorgestreept.`, hints };
  }
  crossed.add(key);
  return { ...state, crossed, message: null, announcement: `${coordinate} is doorgestreept.`, hints: afterBoardChange(state.hints, []) };
}

/**
 * UI-TICK: het afvinkvakje van een clue staat aan (`ticked`) of uit. `person` is de persoon bij
 * wie de clue staat, of `null` voor een globale clue; `index` is de plaats van de clue in zijn
 * `clues` of in `globalClues`. Alleen de vinkjes veranderen: de keuze, de plaatsingen en de
 * doorstrepingen blijven, en ook een zichtbare melding en een aankondiging van een eerdere stap
 * blijven staan (besluit van de product owner bij PR #90: vinkjes zijn notities naast het
 * bord). Er komt geen nieuwe melding of aankondiging: het vakje zelf zegt of het aan staat. Een
 * clue die de puzzel niet heeft geeft een fout.
 */
export function tickClue(puzzle: Puzzle, state: PlayState, person: string | null, index: number, ticked: boolean): PlayState {
  const clues = person === null ? puzzle.globalClues : puzzle.persons.find((candidate) => candidate.name === person)?.clues;
  const owner = person === null ? "de puzzel" : JSON.stringify(person);
  if (clues === undefined) {
    throw new Error(`${owner} is geen persoon van deze puzzel`);
  }
  if (!Number.isInteger(index) || index < 0 || index >= clues.length) {
    throw new Error(`${owner} heeft geen ${person === null ? "globale clue" : "clue"} op plaats ${index}`);
  }
  const next = new Set(state.ticked);
  if (ticked) next.add(clueKey(person, index));
  else next.delete(clueKey(person, index));
  return { ...state, ticked: next };
}

/**
 * UI-CLEAR: "Wis het bord": alle personen, alle doorstrepingen, de keuze en de melding zijn
 * weg. De vinkjes bij de clues blijven staan. Het wissen wordt alleen aangekondigd (UI-KEYS). De
 * hints beginnen opnieuw, ook als het bord al leeg was (UI-HINT, "Reeks").
 * UI-LOCK: op een vergrendeld bord doet wissen niets: dezelfde toestand komt terug.
 */
export function clearBoard(state: PlayState): PlayState {
  if (state.solved) return state;
  return {
    ...initialPlayState(),
    ticked: state.ticked,
    announcement: ANNOUNCEMENT_BOARD_CLEARED,
  };
}

/** UI-MESSAGE: blijft deze melding staan tot de volgende stap of melding? Dat geldt voor de hint en de kamermelding (besluiten V84 en V91). */
export function staysUntilNextStep(message: string | null): boolean {
  return isHint(message) || isRoomMessage(message);
}

/**
 * UI-MESSAGE: de zichtbare melding heeft `MESSAGE_DURATION_MS` gestaan en verdwijnt: dezelfde
 * toestand zonder melding. De keuze, de plaatsingen en de aankondiging blijven. Is er geen
 * melding, dan komt de toestand ongewijzigd terug, en ook op een vergrendeld bord: "Opgelost. …"
 * verdwijnt niet vanzelf (UI-LOCK, besluit V73). Een hint en de kamermelding verdwijnen evenmin
 * vanzelf (`staysUntilNextStep`).
 */
export function dismissMessage(state: PlayState): PlayState {
  return state.message === null || state.solved || staysUntilNextStep(state.message) ? state : { ...state, message: null };
}

/**
 * UI-HINT: "Geef een hint": het volgende niveau van de getoonde hint, of een nieuwe hint, als
 * melding (UI-MESSAGE). `source` is `prepareHint(puzzle)`. Net als bij de controle komt er geen
 * aankondiging bij: de statusregio is zelf een live-regio. De keuze, de plaatsingen, de
 * doorstrepingen en de vinkjes blijven. UI-LOCK: op een vergrendeld bord doet de knop niets:
 * dezelfde toestand komt terug, met "Opgelost. …" er nog in.
 */
export function askHint(puzzle: Puzzle, state: PlayState, source: HintSource): PlayState {
  if (state.solved) return state;
  const hints = nextHint(state.hints, state, source);
  return { ...state, message: hintText(puzzle, hints.shown.hint, hints.shown.level), announcement: null, hints };
}

/** UI-MARK: de persoon van de getoonde hint en de cellen waar hij volgens die hint nog kan staan. */
export interface HintMark {
  readonly person: string;
  readonly remaining: readonly Cell[];
}

/**
 * UI-MARK: wat er op het bord gemarkeerd is, of `null`: alleen bij het laatste niveau van een staphint
 * (2) of een plaatshint (3), en alleen zolang die hint de melding is. `hints.shown` onthoudt de hint
 * langer: na kiezen, een klik op een blokkerend object of de controle gaat de volgende klik ermee
 * verder. De markering volgt dus uit de toestand en staat er zelf niet in.
 */
export function hintMark({ message, hints: { shown } }: PlayState): HintMark | null {
  if (shown === null || !isHint(message)) return null;
  const { hint, level } = shown;
  return (hint.kind === "narrow" || hint.kind === "place") && level === hintLevels(hint) ? hint : null;
}

/**
 * UI-CHECK: "Controleer oplossing": controleert de plaatsingen met de clue-predicaten
 * (`checkPlacement`, G-4) en zet de uitkomst als melding (UI-MESSAGE): "Plaats eerst alle …
 * personen.", "Dat klopt nog niet. …" of "Opgelost. …". De statusregio is zelf een live-regio,
 * dus er komt geen aankondiging bij. De plaatsingen, de doorstrepingen en de vinkjes blijven
 * zoals ze waren, en bij een onvolledige of foute plaatsing ook de keuze.
 *
 * UI-LOCK: na "Opgelost. …" is het bord vergrendeld (`solved`), en wie gekozen was, is dat niet
 * meer (besluit V74). Op een vergrendeld bord verandert de controle niets: dezelfde toestand
 * komt terug, met de melding die er al staat en zonder nieuwe aankondiging (besluit V74).
 */
export function checkSolution(puzzle: Puzzle, state: PlayState): PlayState {
  if (state.solved) return state;
  const { solved, message } = checkPlacement(puzzle, state.placements);
  return { ...state, selected: solved ? null : state.selected, message, announcement: null, solved };
}

/**
 * UI-PREVIEW: "Toon oplossing (alleen preview)": alle personen van de puzzel komen op hun cel
 * uit de oplossing te staan, zoals bij plaatsen met UI-PLACE: een doorstreping op zo'n cel
 * verdwijnt. Daarna is niemand gekozen, en net als een plaatsing wordt het alleen aangekondigd.
 * Wie er stond of gekozen was, doet er niet toe. De andere doorstrepingen en de vinkjes van
 * `state` blijven staan, en de hints beginnen opnieuw (UI-HINT, "Reeks"). Mist de oplossing een persoon van de puzzel, dan geeft de functie een
 * fout. UI-LOCK noemt deze knop niet: hij werkt ook op een vergrendeld bord, dat vergrendeld
 * blijft en "Opgelost. …" houdt (UI-MESSAGE, besluit V73).
 */
export function showSolution(puzzle: Puzzle, state: PlayState, solution: Solution): PlayState {
  const placements = new Map<string, Cell>();
  const crossed = new Set(state.crossed);
  for (const { name } of puzzle.persons) {
    // `Object.hasOwn`: de sleutels komen uit JSON, dus ook "toString" is geen plaatsing.
    const cell = Object.hasOwn(solution.placements, name) ? solution.placements[name] : undefined;
    if (cell === undefined) {
      throw new Error(`de oplossing heeft geen cel voor ${JSON.stringify(name)}`);
    }
    placements.set(name, [cell[0], cell[1]]);
    crossed.delete(cellKey(cell));
  }
  return {
    selected: null,
    placements,
    crossed,
    ticked: state.ticked,
    // UI-MESSAGE: op een vergrendeld bord blijft "Opgelost. …" staan (besluit V73).
    message: state.solved ? state.message : null,
    announcement: ANNOUNCEMENT_SOLUTION_SHOWN,
    solved: state.solved,
    hints: NO_HINTS,
  };
}

/**
 * UI-RESTART: "Begin opnieuw (alleen preview)": alle personen, doorstrepingen en vinkjes, de
 * keuze, de melding, de vorige hints en de vergrendeling zijn weg (besluit V61). Wat er stond doet er niet toe:
 * het werkt ook op een vergrendeld bord (UI-LOCK), en alleen deze stap haalt "Opgelost. …" weg
 * (UI-MESSAGE, besluit V73). Net als wissen wordt het alleen aangekondigd. De pagina wist
 * daarbij ook de bewaarde gegevens van de puzzel (UI-SAVE, play.ts).
 */
export function restartPuzzle(): PlayState {
  return { ...initialPlayState(), announcement: ANNOUNCEMENT_RESTARTED };
}
