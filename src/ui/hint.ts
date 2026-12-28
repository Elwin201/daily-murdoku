import type { ClueRef } from "../clues/failing-clues.js";
import type { Cell, Difficulty, Puzzle } from "../model/puzzle.js";
import { cellCoordinate } from "./board.js";
import { clueSentence } from "./clue-sentence.js";
import type { Hint } from "./hint-choice.js";

/*
 * De tekst van de hint op het speelscherm (spec §9.4, UI-HINT, besluit V87), als pure functies
 * zonder DOM:
 *
 * - `hintK`: de `k` van de graad (D-3, D-6); een graad zonder `k` heeft geen hint.
 * - `hintLevels`: hoeveel niveaus een hint heeft.
 * - `hintText`: de melding bij een hint en een niveau, uit de teksttabel van UI-HINT.
 *
 * Welke hint het is, kiest hint-choice.ts; welk niveau, en welke vorige hints nog gelden, houdt
 * hint-series.ts bij.
 *
 * Deze code draait in de browser: ze importeert alleen uit src/ui/, src/model/ en de
 * clue-predicaten, en gebruikt geen DOM en geen Node-module.
 */

/** UI-HINT: de melding als er geen hint is. */
export const NO_NEW_HINT = "Er is geen nieuwe hint.";

/** UI-HINT: het begin van elke andere hint. */
const HINT_PREFIX = "Hint: ";

/**
 * UI-HINT: het aantal clues per denkstap waarmee de hint rekent: 2 bij `makkelijk` (D-3) en 3 bij
 * `gemiddeld` (D-6). Bij elke andere graad is er geen hint, en dus geen knop: hints bij
 * `moeilijk` wachten op D-4.
 */
export function hintK(difficulty: Difficulty): number | undefined {
  switch (difficulty) {
    case "makkelijk":
      return 2;
    case "gemiddeld":
      return 3;
    default:
      return undefined;
  }
}

/** Wat de hint van het bord gebruikt: de plaatsingen en de doorstrepingen (als `cellKey`), verder niets. */
export interface HintBoard {
  readonly placements: ReadonlyMap<string, Cell>;
  readonly crossed: ReadonlySet<string>;
}

const LEVELS: Record<Hint["kind"], number> = { wrongPerson: 2, wrongCross: 2, allPlaced: 1, place: 3, narrow: 2, none: 1 };

/** UI-HINT, "Niveaus": hoeveel niveaus deze hint heeft. */
export function hintLevels({ kind }: Hint): number {
  return LEVELS[kind];
}

/**
 * UI-HINT: `de clue "{zin}" {plaats}`: de zin volgens §4.3 (T-1), precies zoals in het dossier,
 * en "bij {naam}" voor een clue van een persoon of "onder Algemeen" voor een globale clue
 * (UI-GLOBAL). Een clue die de puzzel niet heeft, geeft een fout.
 */
function cluePhrase(puzzle: Puzzle, ref: ClueRef): string {
  if (ref.scope === "global") {
    const clue = puzzle.globalClues[ref.index];
    if (clue === undefined) throw new Error(`de puzzel heeft geen globale clue op plaats ${ref.index}`);
    return `de clue "${clueSentence(clue, null, puzzle)}" onder Algemeen`;
  }
  const clue = puzzle.persons.find((person) => person.name === ref.person)?.clues[ref.index];
  if (clue === undefined) throw new Error(`${JSON.stringify(ref.person)} heeft geen clue op plaats ${ref.index}`);
  return `de clue "${clueSentence(clue, ref.person, puzzle)}" bij ${ref.person}`;
}

/** UI-HINT: `{bron}` bij nul tot en met drie clues, uit de tweede teksttabel. */
function sourceText(puzzle: Puzzle, clues: readonly ClueRef[]): string {
  const [first, second, third, ...rest] = clues.map((ref) => cluePhrase(puzzle, ref));
  if (rest.length > 0) throw new Error(`een hint noemt hoogstens drie clues, maar deze heeft er ${clues.length}`);
  if (first === undefined) return "in elke rij en elke kolom staat precies één persoon";
  if (second === undefined) return `kijk naar ${first}`;
  if (third === undefined) return `combineer ${first} met ${second}`;
  return `combineer ${first}, ${second} en ${third}`;
}

/** UI-HINT: een lijst met vakken in leesvolgorde, per rij bij elkaar: "rij 1, kolom 2, 3 en 5; rij 4, kolom 6". */
function cellList(cells: readonly Cell[]): string {
  const columnsByRow = new Map<number, number[]>();
  for (const [row, col] of cells) columnsByRow.set(row, [...(columnsByRow.get(row) ?? []), col + 1]);
  return [...columnsByRow]
    .map(([row, columns]) => {
      const last = columns.at(-1);
      const before = columns.slice(0, -1).join(", ");
      return `rij ${row + 1}, kolom ${before === "" ? last : `${before} en ${last}`}`;
    })
    .join("; ");
}

/**
 * UI-HINT: de melding bij `hint` op niveau `level`, uit de teksttabel van UI-HINT. Rij- en
 * kolomnummers zijn 1-gebaseerd (UI-COORD). Een niveau dat de hint niet heeft, geeft een fout.
 */
export function hintText(puzzle: Puzzle, hint: Hint, level: number): string {
  if (!Number.isInteger(level) || level < 1 || level > hintLevels(hint)) throw new Error(`deze hint heeft geen niveau ${level}`);
  switch (hint.kind) {
    case "none":
      return NO_NEW_HINT;
    case "allPlaced":
      return `${HINT_PREFIX}iedereen staat goed. Klik op "Controleer oplossing".`;
    case "wrongPerson":
      return `${HINT_PREFIX}${level === 1 ? "er staat iemand" : `${hint.person} staat`} op een verkeerd vak.`;
    case "wrongCross":
      return level === 1
        ? `${HINT_PREFIX}op een doorgestreept vak staat toch iemand.`
        : `${HINT_PREFIX}haal de doorstreping op ${cellCoordinate(hint.cell)} weg. Daar staat iemand.`;
    case "place":
    case "narrow": {
      const { person, remaining, struck } = hint;
      const start = `${HINT_PREFIX}${sourceText(puzzle, hint.clues)}. Daarmee${hint.usesPrevious ? " en met de vorige hints" : ""}`;
      if (hint.kind === "place") {
        const [cell] = remaining;
        if (cell === undefined) throw new Error("een plaatshint noemt precies één cel");
        const where = ["", ` ${person} stond in rij ${cell[0] + 1}.`, ` ${person} stond op ${cellCoordinate(cell)}.`];
        return `${start} weet je waar ${person} stond.${where[level - 1]}`;
      }
      const which = remaining.length <= struck.length ? `Dat zijn: ${cellList(remaining)}` : `Deze vakken vallen af: ${cellList(struck)}`;
      return `${start} kan ${person} nog op ${remaining.length} vakken staan.${level === 1 ? "" : ` ${which}.`}`;
    }
  }
}

/** UI-MESSAGE: is deze melding een hint? Een hint verdwijnt niet vanzelf na de vaste duur (UI-HINT). */
export function isHint(message: string | null): boolean {
  return message !== null && (message === NO_NEW_HINT || message.startsWith(HINT_PREFIX));
}
