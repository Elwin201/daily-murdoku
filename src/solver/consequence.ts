import type { ClueRef } from "../clues/failing-clues.js";
import type { Cell, Puzzle } from "../model/puzzle.js";
import { at, Candidates, type Strikes } from "./candidates.js";
import { ClueSteps } from "./clue-step.js";
import { lineStrikes } from "./solve.js";

/*
 * Het gevolg van een stand en een keuze van clues (spec §6.2, L-12): de denkstappen van de
 * deductie-solver (L-4, L-5), maar vanaf een willekeurige stand en met alleen de gekozen
 * clues. De hint gebruikt het (UI-HINT, besluit V87); de verifier niet (S-2, S-4).
 *
 * Net als `solve` gaat deze code uit van een puzzel zonder fouten uit `puzzleFormatErrors` en
 * `validatePuzzle`. De stand en de keuze controleert ze wel.
 */

/**
 * L-12: het gevolg van `state` en `clues`. Een stand is per persoon, in de volgorde van
 * `puzzle.persons`, een lijst van mogelijke cellen; de volgorde van de cellen en van de clues
 * maakt niet uit, en iets dat er twee keer in staat, telt één keer. Het gevolg heeft dezelfde
 * vorm, met de cellen op rij en dan kolom, en is dus weer een stand.
 *
 * Een `RangeError` volgt als de stand niet precies één lijst per persoon heeft, als er een cel
 * in staat met een blokkerend object of buiten het bord (L-1), of als de puzzel een van de
 * clues niet heeft.
 */
export type Consequence = (state: readonly (readonly Cell[])[], clues: readonly ClueRef[]) => Cell[][];

/**
 * Maakt voor één puzzel de functie die het gevolg van L-12 berekent. Wat alleen van de puzzel
 * afhangt (de waarheidstabellen van de clues), wordt zo één keer berekend: roep dit één keer
 * per puzzel aan, en het resultaat zo vaak als nodig. De aanroepen hangen niet van elkaar af.
 */
export function prepareConsequence(puzzle: Puzzle): Consequence {
  const board = new Candidates(puzzle);
  const clueSteps = new ClueSteps(puzzle, board);
  const start = new Set(board.cellsOf(0));

  const cellNumber = ([r, c]: Cell): number => {
    const cell = r * board.size + c;
    // Zonder deze vergelijking zou bijvoorbeeld [0, N] als [1, 0] tellen.
    const [row, column] = board.cells[cell] ?? [];
    if (row !== r || column !== c || !start.has(cell)) {
      throw new RangeError(`cel [${r}, ${c}] is geen cel van het bord zonder blokkerend object`);
    }
    return cell;
  };

  const clueNumber = (wanted: ClueRef): number => {
    const index = clueSteps.clues.findIndex(
      ({ ref }) =>
        ref.index === wanted.index &&
        (ref.scope === "person" ? wanted.scope === "person" && ref.person === wanted.person : wanted.scope === "global"),
    );
    if (index < 0) {
      throw new RangeError(`de puzzel heeft geen clue ${JSON.stringify(wanted)}`);
    }
    return index;
  };

  return (state, clues) => {
    if (state.length !== board.personCount) {
      throw new RangeError(`de stand heeft ${state.length} personen, maar de puzzel ${board.personCount}`);
    }
    const cells = state.map((own) => own.map(cellNumber));
    const chosen = [...new Set(clues.map(clueNumber))];
    board.reset(cells);

    /*
     * Versnelling: van de denkstappen met clues uit de keuze zet deze functie alleen die met
     * één clue en die met de hele keuze. Zelfde uitkomst: een plaatsing die een cel steunt in
     * de denkstap met de hele keuze, steunt haar ook in de denkstap met een deel ervan, want
     * daar zijn minder clues waar te maken en geldt R-PLACE tussen minder genoemde personen
     * (L-3, L-4). Streept de hele keuze niets meer weg, dan een deel ervan dus ook niet, en de
     * volgorde maakt niet uit (L-6). De denkstappen met één clue zijn daarom niet nodig, maar
     * wel goedkoop: ze maken de stand klein voordat de hele keuze aan de beurt is.
     */
    const combinations = chosen.length > 1 ? [...chosen.map((clue) => [clue]), chosen] : chosen.map((clue) => [clue]);
    const nextStrikes = (): Strikes | undefined => {
      for (const kind of ["row", "column"] as const) {
        for (let index = 0; index < board.size; index++) {
          const strikes = lineStrikes(board, kind, index);
          if (strikes !== undefined) {
            return strikes;
          }
        }
      }
      for (const combination of combinations) {
        const strikes = clueSteps.strikes(combination);
        if (strikes !== undefined) {
          return strikes;
        }
      }
      return undefined;
    };
    for (let strikes = nextStrikes(); strikes !== undefined; strikes = nextStrikes()) {
      board.apply(strikes);
    }

    return state.map((_, person) => board.cellsOf(person).map((cell): Cell => [...at(board.cells, cell)]));
  };
}
