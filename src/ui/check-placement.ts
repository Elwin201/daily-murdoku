import { failingClues } from "../clues/failing-clues.js";
import { roomAt } from "../clues/geometry.js";
import { killer } from "../clues/holds.js";
import { FORMAT_VERSION } from "../model/format.js";
import { placementErrors } from "../model/placement.js";
import type { Cell, Puzzle } from "../model/puzzle.js";
import type { Solution } from "../model/solution.js";
import { numberWord, roomPhrase } from "./clue-sentence.js";

/*
 * De controle van een plaatsing (spec UI-CHECK, G-4, besluit V38). De browser controleert de
 * plaatsing van de speler met de clue-predicaten: een volledige plaatsing die aan R-PLACE,
 * R-KILL en alle clues voldoet, is door V-UNIQUE de oplossing. De controle krijgt daarom alleen
 * de puzzel en de plaatsing mee, nooit de oplossing: die staat bij een gepubliceerde puzzel
 * niet op de pagina.
 *
 * Deze code draait in de browser: ze importeert alleen uit src/ui/, src/model/ en de
 * clue-predicaten (src/clues/), en gebruikt geen DOM en geen Node-module. Uit
 * src/model/solution.ts gebruikt ze alleen het type: de browsercode van de startpagina laadt dat
 * bestand niet (G-4, UI-DAILY).
 */

/** UI-CHECK: de melding bij een volledige plaatsing die niet aan R-PLACE, R-KILL of een clue voldoet. */
export const MESSAGE_NOT_SOLVED = "Dat klopt nog niet. Loop de clues nog eens na.";

/** De uitkomst van de controle: is de puzzel opgelost, en de melding voor de speler (UI-MESSAGE). */
export interface CheckResult {
  readonly solved: boolean;
  readonly message: string;
}

/**
 * UI-CHECK: controleert de plaatsing van de speler (`placements`: persoonsnaam naar cel).
 *
 * - Staat niet elke persoon van de puzzel op het bord, dan is de melding "Plaats eerst alle
 *   {telwoord(N)} personen." (T-7).
 * - Voldoet een volledige plaatsing aan R-PLACE (`placementErrors`, de gedeelde controle van
 *   S-2), aan de moordregel R-KILL-1 en aan elke clue van een verdachte en elke globale clue
 *   (de clue-predicaten), dan is de puzzel opgelost. De melding noemt de moordenaar (R-KILL-2),
 *   het slachtoffer en de kamer van het slachtoffer volgens T-4, alle drie uit de plaatsing.
 * - Anders is de melding `MESSAGE_NOT_SOLVED`.
 *
 * De puzzel moet door `validatePuzzle` zijn gekomen. Staat de kamer van het slachtoffer niet in
 * de kamerlijst, dan is er geen zin voor "Opgelost" en gooit de functie de `ClueSentenceError`
 * met regel-ID `T-4`; dat kan alleen bij een testpuzzel met andere namen (R-NAME-2). De puzzel
 * en de plaatsing veranderen niet.
 */
export function checkPlacement(puzzle: Puzzle, placements: ReadonlyMap<string, Cell>): CheckResult {
  if (puzzle.persons.some((person) => !placements.has(person.name))) {
    return { solved: false, message: `Plaats eerst alle ${numberWord(puzzle.size)} personen.` };
  }
  // De plaatsing van de speler in de vorm die de gedeelde controles lezen. Het is geen
  // oplossing van de pagina: die heeft de controle niet.
  const placed: Solution = { formatVersion: FORMAT_VERSION, placements: Object.fromEntries(placements) };
  if (placementErrors(puzzle, placed.placements).length > 0) {
    return { solved: false, message: MESSAGE_NOT_SOLVED };
  }
  // R-KILL-1 en R-KILL-2: de moordenaar is de ene verdachte in de kamer van het slachtoffer.
  const murderer = killer(puzzle, placed);
  const victim = puzzle.persons.find((person) => person.role === "victim");
  const victimCell = victim === undefined ? undefined : placements.get(victim.name);
  // `failingClues`: elke clue van een persoon (`holds`, en `holdsKillRule` voor de moordregel)
  // en elke globale clue (`holdsGlobal`) die onwaar is in de plaatsing.
  if (murderer === null || victim === undefined || victimCell === undefined || failingClues(puzzle, placed).length > 0) {
    return { solved: false, message: MESSAGE_NOT_SOLVED };
  }
  const room = roomPhrase(puzzle, roomAt(puzzle, victimCell) ?? "");
  return { solved: true, message: `Opgelost. ${murderer} stond als enige met ${victim.name} in ${room}: ${murderer} is de moordenaar.` };
}
