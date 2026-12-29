import { isCell, isRecord } from "../model/format.js";
import { serializePuzzle, type Cell, type Difficulty, type Puzzle } from "../model/puzzle.js";
import { cellKey } from "./cell-key.js";
import { checkPlacement, type CheckResult } from "./check-placement.js";
import { ClueSentenceError } from "./clue-sentence.js";
import { noteKey } from "./notes.js";
import { clueKey, initialPlayState, isBlocked, type PlayState } from "./play-state.js";

/*
 * De voortgang van de speler als tekst voor de opslag van de browser (spec UI-SAVE): de
 * plaatsingen, de doorstrepingen, de notities, de vinkjes en of de puzzel is opgelost. De keuze, het
 * potlood, de melding en de aankondiging horen er niet bij. De pagina (play.ts) schrijft de tekst na elke stap weg
 * onder `progressKey` of `dailyProgressKey` en leest haar bij het openen terug.
 *
 * Alles wat uit de opslag komt is onbetrouwbaar: een andere versie van de site, een gewijzigde
 * puzzel onder dezelfde sleutel, of een speler die de opslag zelf heeft aangepast. Daarom
 * controleert `restoreProgress` elk gegeven tegen de puzzel, en geeft bij de eerste afwijking
 * een leeg bord terug (besluit V63). Er wordt niets gerepareerd of half overgenomen.
 *
 * De oplossing van een puzzel komt hier niet voor (G-4): bewaard wordt wat de speler zelf op
 * het bord zette, en of "opgelost" klopt, beslist de controle met de clue-predicaten
 * (`checkPlacement`).
 *
 * Deze code draait in de browser: ze importeert alleen uit src/ui/ en src/model/, en gebruikt
 * geen DOM (dus ook `localStorage` niet) en geen Node-module.
 */

/**
 * De versie van de bewaarde gegevens hieronder. Gegevens met een andere versie worden genegeerd. De
 * notities van besluit V90 kwamen erbij zonder nieuwe versie: gegevens van ervoor blijven geldig.
 */
const PROGRESS_VERSION = 1;

/** Wat er van de voortgang bewaard wordt, als JSON. */
interface SavedProgress {
  version: typeof PROGRESS_VERSION;
  /** `puzzleFingerprint` van de puzzel waar de voortgang bij hoort. */
  fingerprint: string;
  /** Wie op het bord staat: persoonsnaam naar cel, zoals in het formaat van een oplossing (§6.5). */
  placements: Record<string, Cell>;
  /** De doorgestreepte cellen, in leesvolgorde. */
  crossed: Cell[];
  /** UI-NOTE: alle notities, ook die niet te zien zijn: de persoon en de cel, per persoon in leesvolgorde. Ontbreekt in gegevens van vóór besluit V90. */
  notes: Array<[person: string, cell: Cell]>;
  /** De afgevinkte clues: de persoon (`null` voor een globale clue) en de plaats van de clue, zoals in `clueKey`. */
  ticked: Array<[person: string | null, index: number]>;
  /** UI-LOCK: de controle heeft "Opgelost. …" gemeld. */
  solved: boolean;
}

/**
 * UI-SAVE, "apart per puzzel": de sleutel van een puzzel in de opslag van de browser. Voor een
 * testpuzzel is `title` de titel van de pagina (UI-HEAD): de naam van de golden fixture of de
 * testseed.
 */
export function progressKey(title: string): string {
  return `murdoku-voortgang:${title}`;
}

/**
 * UI-SAVE: de sleutel van de puzzel van de dag met de titel `title` (UI-HEAD) en de graad
 * `difficulty`. De makkelijke en de gemiddelde puzzel van één datum hebben dezelfde titel, dus
 * krijgt de gemiddelde een eigen sleutel. Die van de makkelijke is ongewijzigd die van vóór de
 * invoering van gemiddeld, zodat bewaarde voortgang blijft staan (besluit V86).
 */
export function dailyProgressKey(title: string, difficulty: Difficulty): string {
  return progressKey(difficulty === "gemiddeld" ? `gemiddeld:${title}` : title);
}

/**
 * Een vingerafdruk van de puzzel: acht hexadecimale tekens, berekend over `serializePuzzle`
 * (FNV-1a, 32 bits). Het formaat heeft geen puzzel-id (G-5); met de vingerafdruk bij de
 * bewaarde gegevens neemt een gewijzigde puzzel onder dezelfde sleutel de oude voortgang niet
 * over, bijvoorbeeld een testseed die na een wijziging van de generator een andere puzzel
 * geeft. Het is geen beveiliging: ook met de juiste vingerafdruk controleert `restoreProgress`
 * alles tegen de puzzel.
 */
export function puzzleFingerprint(puzzle: Puzzle): string {
  const text = serializePuzzle(puzzle);
  let hash = 0x811c9dc5;
  for (let index = 0; index < text.length; index += 1) {
    hash = Math.imul(hash ^ text.charCodeAt(index), 0x01000193);
  }
  return (hash >>> 0).toString(16).padStart(8, "0");
}

/** Elke clue van de puzzel als persoon (`null` voor een globale clue) en plaats, in de volgorde van het dossier. */
function clueReferences(puzzle: Puzzle): Array<[person: string | null, index: number]> {
  return [
    ...puzzle.persons.flatMap((person) => person.clues.map((_, index): [string | null, number] => [person.name, index])),
    ...puzzle.globalClues.map((_, index): [string | null, number] => [null, index]),
  ];
}

/**
 * UI-SAVE: de voortgang van `state` als tekst voor de opslag: de plaatsingen, de
 * doorstrepingen, de notities, de vinkjes en of de puzzel is opgelost, met de vingerafdruk van de puzzel.
 * De keuze, het potlood, de melding en de aankondiging worden niet bewaard. De puzzel en de toestand
 * veranderen niet.
 */
export function serializeProgress(puzzle: Puzzle, state: PlayState): string {
  const cells = puzzle.roomGrid.flatMap((row, r) => row.map((_, c): Cell => [r, c]));
  const progress: SavedProgress = {
    version: PROGRESS_VERSION,
    fingerprint: puzzleFingerprint(puzzle),
    placements: Object.fromEntries(state.placements),
    crossed: cells.filter((cell) => state.crossed.has(cellKey(cell))),
    notes: puzzle.persons.flatMap(({ name }) => cells.filter((cell) => state.notes.has(noteKey(name, cell))).map((cell): [string, Cell] => [name, cell])),
    ticked: clueReferences(puzzle).filter(([person, index]) => state.ticked.has(clueKey(person, index))),
    solved: state.solved,
  };
  return JSON.stringify(progress);
}

/**
 * De toestand uit bewaarde gegevens, of `undefined` als ze niet bij deze puzzel horen of
 * ongeldig zijn (UI-SAVE, besluit V63).
 */
function readProgress(puzzle: Puzzle, saved: string): PlayState | undefined {
  let data: unknown;
  try {
    data = JSON.parse(saved);
  } catch {
    return undefined;
  }
  // Geen geldige gegevens, of gegevens van een andere puzzel onder dezelfde sleutel.
  if (!isRecord(data) || data.version !== PROGRESS_VERSION || data.fingerprint !== puzzleFingerprint(puzzle)) return undefined;
  if (!isRecord(data.placements) || !Array.isArray(data.crossed) || !Array.isArray(data.ticked) || typeof data.solved !== "boolean") {
    return undefined;
  }
  // Gegevens van vóór besluit V90 kennen geen notities: het bord heeft er dan geen.
  const savedNotes = data.notes === undefined ? [] : data.notes;
  if (!Array.isArray(savedNotes)) return undefined;
  const onBoard = (cell: unknown): cell is Cell => isCell(cell) && cell.every((index) => index >= 0 && index < puzzle.size);

  // Een onbekende persoon, een cel buiten het bord, een persoon op een blokkerende cel
  // (R-OBJ-1) of twee personen op één cel (R-PLACE-3). Twee personen in één rij of kolom zijn
  // geldige voortgang: plaatsen op een gedimde cel mag (UI-DIM).
  const placements = new Map<string, Cell>();
  const occupied = new Set<string>();
  for (const [name, cell] of Object.entries(data.placements)) {
    if (!puzzle.persons.some((person) => person.name === name)) return undefined;
    if (!onBoard(cell) || isBlocked(puzzle, cell) || occupied.has(cellKey(cell))) return undefined;
    occupied.add(cellKey(cell));
    placements.set(name, [cell[0], cell[1]]);
  }

  // Een doorstreping buiten het bord of op een cel die geen vrije cel is (UI-CROSS).
  const crossed = new Set<string>();
  for (const cell of data.crossed) {
    if (!onBoard(cell) || isBlocked(puzzle, cell) || occupied.has(cellKey(cell))) return undefined;
    crossed.add(cellKey(cell));
  }

  // Een notitie van een onbekende persoon, op een cel met een blokkerend object of buiten het bord. Een
  // notitie die niet te zien is, is geldig (UI-NOTE).
  const notes = new Set<string>();
  for (const note of savedNotes) {
    if (!Array.isArray(note) || note.length !== 2) return undefined;
    const [name, cell]: unknown[] = note;
    const person = puzzle.persons.find((candidate) => candidate.name === name);
    if (person === undefined || !onBoard(cell) || isBlocked(puzzle, cell)) return undefined;
    notes.add(noteKey(person.name, cell));
  }

  // Een vinkje bij een clue die de puzzel niet heeft (UI-TICK).
  const clueKeys = new Set(clueReferences(puzzle).map(([person, index]) => clueKey(person, index)));
  const ticked = new Set<string>();
  for (const tick of data.ticked) {
    if (!Array.isArray(tick) || tick.length !== 2) return undefined;
    const [person, index]: unknown[] = tick;
    if ((person !== null && typeof person !== "string") || typeof index !== "number") return undefined;
    const key = clueKey(person, index);
    if (!clueKeys.has(key)) return undefined;
    ticked.add(key);
  }

  if (!data.solved) return { ...initialPlayState(), placements, crossed, notes, ticked };
  // "Opgelost" telt alleen als de bewaarde plaatsing volledig is en de controle van UI-CHECK
  // haalt. De melding komt opnieuw uit de controle (UI-LOCK, besluit V64).
  let check: CheckResult;
  try {
    check = checkPlacement(puzzle, placements);
  } catch (error) {
    // T-4: voor deze puzzel is er geen zin voor "Opgelost. …", dus kan hij niet opgelost
    // gemeld zijn. Dat kan alleen bij een testpuzzel met andere kamernamen (R-NAME-2).
    if (error instanceof ClueSentenceError) return undefined;
    throw error;
  }
  return check.solved ? { ...initialPlayState(), placements, crossed, notes, ticked, message: check.message, solved: true } : undefined;
}

/**
 * UI-SAVE: de toestand bij het openen van de pagina, uit wat er voor deze puzzel in de opslag
 * staat (`saved`, de tekst van `serializeProgress`, of `null` als er niets staat).
 *
 * De plaatsingen, de doorstrepingen, de notities en de vinkjes komen terug; niemand is gekozen, het
 * potlood staat uit en er is geen aankondiging. Gegevens zonder notities, van vóór besluit V90, zijn
 * geldig. Was de puzzel opgelost, dan is het bord weer vergrendeld en staat de melding
 * "Opgelost. …" er opnieuw (UI-LOCK, besluit V64); een andere melding wordt niet bewaard.
 *
 * Bewaarde gegevens die niet bij deze puzzel horen of ongeldig zijn, worden in hun geheel
 * genegeerd: dan komt `initialPlayState()` terug, het lege bord (besluit V63). Dat geldt voor:
 * tekst die geen JSON is of niet de vorm van de bewaarde gegevens heeft, een andere versie of
 * vingerafdruk, een onbekende persoon, een cel buiten het bord, een persoon op een blokkerende
 * cel, twee personen op één cel, een doorstreping buiten het bord of op een cel die geen vrije
 * cel is, een notitie van een onbekende persoon, op een blokkerende cel of buiten het bord, een
 * vinkje bij een clue die de puzzel niet heeft, en "opgelost" terwijl de bewaarde
 * plaatsing niet volledig is of de controle van UI-CHECK niet haalt. Een veld dat de bewaarde
 * gegevens niet kennen wordt overgeslagen, en een cel, notitie of clue die twee keer in een lijst staat
 * telt één keer.
 *
 * De puzzel moet door `validatePuzzle` zijn gekomen; ze verandert niet. De functie gooit geen
 * fout om wat er in `saved` staat, ook niet als de controle voor "Opgelost. …" geen zin kan
 * maken (T-4): dan zijn de gegevens ongeldig.
 */
export function restoreProgress(puzzle: Puzzle, saved: string | null): PlayState {
  return (saved === null ? undefined : readProgress(puzzle, saved)) ?? initialPlayState();
}
