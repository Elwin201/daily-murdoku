import type { ClueRef } from "../clues/failing-clues.js";
import type { Cell, Puzzle } from "../model/puzzle.js";
import { at, Candidates } from "../solver/candidates.js";
import { prepareConsequence } from "../solver/consequence.js";
import { combinationsOf, solve } from "../solver/solve.js";
import { cellKey } from "./board.js";
import { hintK, type HintBoard } from "./hint.js";

/*
 * De keuze van de hint (spec §9.4, UI-HINT, besluit V87), als pure functie zonder DOM: welke
 * hint hoort bij een bord en de vorige hints. De teksten, de niveaus en de knop horen hier niet
 * bij. De hint komt uit de denkstappen van §6.2 met de `k` van de graad (`hintK`), vanaf de stand
 * op het bord (L-12). De eindstand van de solver dient alleen om fouten op het bord te vinden; ze
 * komt nergens in een hint terecht (G-4).
 *
 * Deze code draait in de browser: geen DOM en geen Node-module.
 */

/** UI-HINT, "Reeks": wat een eerdere staphint zegt: `person` kan alleen nog op de cellen van `remaining` staan. Een staphint is er zelf een. */
export interface PreviousHint {
  readonly person: string;
  readonly remaining: readonly Cell[];
}

/** Een plaatshint of staphint: met `clues`, en zo nodig de vorige hints, kan `person` alleen nog op `remaining` staan. */
interface DeductionHint {
  person: string;
  /** Nul tot en met `k` clues, in de volgorde van de puzzel. */
  clues: ClueRef[];
  /** De cellen die overblijven, in leesvolgorde: precies één bij een plaatshint, twee of meer bij een staphint. */
  remaining: Cell[];
  /** De cellen die wegvallen uit de stand van de hint, in leesvolgorde. Bij een staphint nooit leeg. */
  struck: Cell[];
  /** Laten het bord en `clues` alleen, zonder de vorige hints, meer cellen over dan `remaining`? */
  usesPrevious: boolean;
}

/** De gekozen hint: een fouthint (persoon of doorstreping), controleren, een plaatshint, een staphint, of geen nieuwe hint. */
export type Hint =
  | { kind: "wrongPerson"; person: string }
  | { kind: "wrongCross"; cell: Cell }
  | { kind: "allPlaced" }
  | ({ kind: "place" } & DeductionHint)
  | ({ kind: "narrow" } & DeductionHint)
  | { kind: "none" };

/** De hint bij een bord en de vorige hints. De volgorde van de vorige hints maakt niet uit. */
export type HintFinder = (board: HintBoard, previous: readonly PreviousHint[]) => Hint;

/** Iets wat op het bord staat: `person` op `cell`, of met `person` `null` een doorstreping op `cell`. */
export interface BoardItem {
  readonly person: string | null;
  readonly cell: Cell;
}

/** Wat `prepareHint` voor één puzzel klaarzet. */
export interface HintSource {
  /** De hint bij een bord en de vorige hints. */
  readonly find: HintFinder;
  /**
   * UI-HINT, "Fout op het bord": staat deze persoon verkeerd, of is deze doorstreping verkeerd? De
   * eindstand van de solver geeft het antwoord; er wordt geen hint voor gezocht.
   */
  readonly isWrong: (item: BoardItem) => boolean;
}

/** Per persoon, in de volgorde van `puzzle.persons`, de cellen waar hij nog kan staan (L-12). */
type State = Cell[][];

const without = <T>(items: readonly T[], index: number): T[] => items.filter((_, other) => other !== index);

/** Per persoon de cellen die in elke stand van `parts` staan. */
function intersection([first = [], ...rest]: readonly State[]): State {
  return first.map((cells, person) =>
    cells.filter(([r, c]) => rest.every((part) => at(part, person).some(([row, col]) => row === r && col === c))),
  );
}

/**
 * Maakt voor één puzzel de functies die de hint kiezen en een fout op het bord herkennen. Wat alleen van de puzzel afhangt (de
 * eindstand van de solver en de waarheidstabellen van de clues), wordt zo één keer berekend: roep
 * dit één keer per puzzel aan. De puzzel moet door `validatePuzzle` zijn gekomen, en het bord moet
 * er een van deze puzzel zijn: geen persoon op een cel met een blokkerend object.
 *
 * Een graad zonder `k` geeft een fout: zo'n puzzel heeft geen hint-knop (D-4).
 */
export function prepareHint(puzzle: Puzzle): HintSource {
  const k = hintK(puzzle.difficulty);
  if (k === undefined) throw new Error(`een puzzel met graad ${JSON.stringify(puzzle.difficulty)} heeft geen hint`);
  const { solved, candidates } = solve(puzzle, k);

  const names = puzzle.persons.map(({ name }) => name);
  /** UI-HINT, "Fout op het bord": de eindstand (L-6), en de cellen die daarin iemands enige cel zijn. */
  const endState = new Map(names.map((name, person) => [name, new Set(at(candidates, person).map(cellKey))]));
  const onlyCells = new Set([...endState.values()].filter(({ size }) => size === 1).flatMap((cells) => [...cells]));
  const isWrong = ({ person, cell }: BoardItem): boolean =>
    person === null ? onlyCells.has(cellKey(cell)) : endState.get(person)?.has(cellKey(cell)) !== true;

  if (!solved) return { find: () => ({ kind: "none" }), isWrong };

  const start = new Candidates(puzzle);
  /** De cellen zonder blokkerend object (L-1), in leesvolgorde. */
  const startCells = start.cellsOf(0).map((cell) => at(start.cells, cell));

  const consequence = prepareConsequence(puzzle);
  const clues: ClueRef[] = [
    ...puzzle.persons.flatMap(({ name, clues: own }) => own.map((_, index): ClueRef => ({ scope: "person", person: name, index }))),
    ...puzzle.globalClues.map((_, index): ClueRef => ({ scope: "global", index })),
  ];
  const refsOf = (choice: readonly number[]): ClueRef[] => choice.map((index) => ({ ...at(clues, index) }));
  /** Per aantal clues, van 0 tot en met `k`, elke keuze, lexicografisch. */
  const choicesBySize = Array.from({ length: k + 1 }, (_, size) => combinationsOf(clues.length, size));

  /** UI-HINT: de bordstand. */
  const boardState = ({ placements, crossed }: HintBoard): State => {
    const placed = [...placements.values()];
    const open = startCells.filter((cell) => !crossed.has(cellKey(cell)) && placed.every(([r, c]) => r !== cell[0] && c !== cell[1]));
    return names.map((name) => {
      const own = placements.get(name);
      return own === undefined ? open : [own];
    });
  };

  const find: HintFinder = (board, previous) => {
    const wrongPerson = names.find((name) => {
      const cell = board.placements.get(name);
      return cell !== undefined && isWrong({ person: name, cell });
    });
    if (wrongPerson !== undefined) return { kind: "wrongPerson", person: wrongPerson };
    const wrongCross = startCells.find((cell) => board.crossed.has(cellKey(cell)) && isWrong({ person: null, cell }));
    if (wrongCross !== undefined) return { kind: "wrongCross", cell: [...wrongCross] };
    if (names.every((name) => board.placements.has(name))) return { kind: "allPlaced" };

    const onBoard = boardState(board);
    /** UI-HINT: de stand van de hint: de bordstand, voor zover de vorige hints die cellen nog toelaten. */
    const state = previous.reduce(
      (now, { person, remaining }) => {
        const allowed = new Set(remaining.map(cellKey));
        return now.map((cells, index) => (names[index] === person ? cells.filter((cell) => allowed.has(cellKey(cell))) : cells));
      },
      onBoard,
    );

    const hintOf = (kind: "place" | "narrow", person: number, choice: readonly number[], remaining: Cell[]): Hint => {
      const kept = new Set(remaining.map(cellKey));
      return {
        kind,
        person: at(names, person),
        clues: refsOf(choice),
        remaining,
        struck: at(state, person).filter((cell) => !kept.has(cellKey(cell))).map((cell): Cell => [...cell]),
        usesPrevious: previous.length > 0 && at(consequence(onBoard, refsOf(choice)), person).length > remaining.length,
      };
    };

    const persons = names.flatMap((name, person) => (board.placements.has(name) ? [] : [person]));
    let best: { gain: number; person: number; choice: readonly number[]; remaining: Cell[] } | undefined;
    /** De gevolgen van de keuzes met één clue minder. */
    let smaller = new Map<string, State>();
    for (const choices of choicesBySize) {
      const results = choices.map((choice) => {
        /*
         * Versnelling: begin niet bij `state`, maar bij wat er volgens elk deel van de keuze met één
         * clue minder overblijft. Zelfde uitkomst (L-12, eigenschap b): het gevolg van de hele keuze
         * is een deel van dat van elk deel van de keuze, dus vallen die cellen toch al weg.
         */
        const parts = choice.map((_, index) => smaller.get(String(without(choice, index))) ?? state);
        return { choice, after: consequence(parts.length === 0 ? state : intersection(parts), refsOf(choice)) };
      });
      smaller = new Map(results.map(({ choice, after }) => [String(choice), after]));

      // Keuze 4: de plaatshint met de minste clues, dan de eerste persoon, dan de eerste keuze.
      for (const person of persons) {
        for (const { choice, after } of results) {
          const remaining = at(after, person);
          if (remaining.length === 1) return hintOf("place", person, choice, remaining);
        }
      }
      // Keuze 5: de staphint met de grootste winst, dan de minste clues, de eerste persoon en de eerste keuze.
      for (const person of persons) {
        for (const { choice, after } of results) {
          const remaining = at(after, person);
          const gain = at(state, person).length - remaining.length;
          if (gain > (best?.gain ?? 0)) best = { gain, person, choice, remaining };
        }
      }
    }
    return best === undefined ? { kind: "none" } : hintOf("narrow", best.person, best.choice, best.remaining);
  };
  return { find, isWrong };
}
