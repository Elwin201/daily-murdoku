import { holds, holdsGlobal, holdsKillRule } from "../clues/holds.js";
import { isOccupiable } from "../model/catalog.js";
import type { PersonClue } from "../model/clue.js";
import type { Cell, Puzzle } from "../model/puzzle.js";
import type { Solution } from "../model/solution.js";

/*
 * Een letterlijke uitvoering van de denkstappen van spec §6.2. Alleen voor tests: hij is het
 * vergelijkingsmateriaal voor `deduce` (deduce-literal.test.ts) en deelt er geen code mee.
 *
 * Bij elke denkstap met clues loopt hij álle plaatsingen langs waarin elke persoon op een
 * eigen mogelijke cel staat, zonder één van de versnellingen van deduce.ts. Dat kan alleen op
 * kleine rasters: bij 4×4 zijn het hooguit 16⁴ plaatsingen per denkstap.
 */

/** Eén clue voor de letterlijke uitvoering: de genoemde personen (§6.2) en het predicaat. */
interface LiteralClue {
  named: string[];
  isTrueIn: (placement: Solution) => boolean;
}

/**
 * §6.2, genoemde personen: wie een clue bij een persoon noemt, per clue-type. "eigenaar" is de
 * persoon bij wie de clue staat: de verdachte, of bij R-KILL-1 het slachtoffer. Een globale
 * clue staat bij niemand en noemt niemand; daar valt per type niets te kiezen.
 *
 * Een eigen tabel, die niets deelt met die van deduce.ts: zo blijft de vergelijking
 * onafhankelijk. Komt er een clue-type voor een persoon bij, dan faalt de typecheck tot het
 * hier een keuze heeft.
 */
const NAMED = {
  "C-ROOM": "eigenaar",
  "C-ON": "eigenaar",
  "C-BESIDE": "eigenaar",
  "C-ROW": "eigenaar",
  "C-COL": "eigenaar",
  "C-ROOM-CORNER": "eigenaar",
  "C-ALONE": "eigenaar",
  "C-WITH": "eigenaar en persoon",
  "C-ALONE-WITH": "eigenaar en persoon",
  "C-WITH-GENDER": "eigenaar",
  "C-DIR": "eigenaar en persoon",
  "C-OFFSET": "eigenaar en persoon",
  "R-KILL-1": "eigenaar",
} as const satisfies Record<PersonClue["type"], "eigenaar" | "eigenaar en persoon">;

/** De clue-typen die volgens `NAMED` naast de eigenaar hun parameter `person` noemen. */
type TypeWithPerson = {
  [Type in PersonClue["type"]]: (typeof NAMED)[Type] extends "eigenaar en persoon" ? Type : never;
}[PersonClue["type"]];

/** Het type erachter komt uit `NAMED`: bij een type zonder parameter `person` faalt de typecheck in `literalClues`. */
function namesOwnerAndPerson(clue: PersonClue): clue is Extract<PersonClue, { type: TypeWithPerson }> {
  return NAMED[clue.type] === "eigenaar en persoon";
}

function literalClues(puzzle: Puzzle): LiteralClue[] {
  const clues: LiteralClue[] = [];
  for (const person of puzzle.persons) {
    for (const clue of person.clues) {
      const named = namesOwnerAndPerson(clue) ? [person.name, clue.person] : [person.name];
      if (clue.type === "R-KILL-1") {
        clues.push({ named, isTrueIn: (placement) => holdsKillRule(puzzle, placement) });
      } else {
        clues.push({ named, isTrueIn: (placement) => holds(clue, person.name, puzzle, placement) });
      }
    }
  }
  for (const clue of puzzle.globalClues) {
    // Een globale clue noemt geen persoon (§6.2).
    clues.push({ named: [], isTrueIn: (placement) => holdsGlobal(clue, puzzle, placement) });
  }
  return clues;
}

/** Elke keuze van hoogstens `max` en minstens één van de `items`. */
function choices<T>(items: T[], max: number): T[][] {
  let result: T[][] = [[]];
  for (const item of items) {
    result = [...result, ...result.filter((chosen) => chosen.length < max).map((chosen) => [...chosen, item])];
  }
  // Kleine keuzes eerst: die laten weinig plaatsingen over voor de grote. De volgorde verandert de uitkomst niet.
  return result.filter((chosen) => chosen.length > 0).sort((a, b) => a.length - b.length);
}

const sameCell = (a: Cell, b: Cell): boolean => a[0] === b[0] && a[1] === b[1];

/** De mogelijke cellen per persoonsnaam aan het eind van de denkstappen, letterlijk volgens §6.2. */
export function literalDeduce(puzzle: Puzzle, maxClues: number): Map<string, Cell[]> {
  const names = puzzle.persons.map((person) => person.name);
  const isBlocked = ([r, c]: Cell): boolean =>
    puzzle.objects.some(
      (object) => !isOccupiable(object.type) && object.cells.some((cell) => sameCell(cell, [r, c])),
    );
  const allCells: Cell[] = [];
  for (let r = 0; r < puzzle.size; r++) {
    for (let c = 0; c < puzzle.size; c++) {
      if (!isBlocked([r, c])) {
        allCells.push([r, c]);
      }
    }
  }
  const possible = new Map<string, Cell[]>(names.map((name) => [name, [...allCells]]));
  const cellsOf = (name: string): Cell[] => possible.get(name) ?? [];
  let struck = false;
  const strike = (name: string, keep: (cell: Cell) => boolean): void => {
    const kept = cellsOf(name).filter(keep);
    if (kept.length < cellsOf(name).length) {
      struck = true;
      possible.set(name, kept);
    }
  };

  /** Denkstap met rij (`axis` 0) of kolom (`axis` 1) `line`. */
  const lineStep = (axis: 0 | 1, line: number): void => {
    for (const name of names) {
      const others = names.filter((other) => other !== name);
      // "Kan geen ander dan Anna nog in rij r staan, dan vallen Anna's mogelijke cellen buiten rij r weg."
      if (others.every((other) => cellsOf(other).every((cell) => cell[axis] !== line))) {
        strike(name, (cell) => cell[axis] === line);
      }
      // "Liggen alle mogelijke cellen van een persoon in rij r, dan valt rij r af voor alle anderen."
      if (cellsOf(name).every((cell) => cell[axis] === line)) {
        for (const other of others) {
          strike(other, (cell) => cell[axis] !== line);
        }
      }
    }
  };

  /** Denkstap met de clues `chosen`: elke plaatsing langs, en wat geen steun heeft valt weg. */
  const clueStep = (chosen: LiteralClue[]): void => {
    const named = new Set(chosen.flatMap((clue) => clue.named));
    const supported = new Map<string, Cell[]>(names.map((name) => [name, []]));
    const placed: Array<[string, Cell]> = [];
    const visit = (index: number): void => {
      const name = names[index];
      if (name === undefined) {
        // R-PLACE alleen tussen de genoemde personen: andere rij en andere kolom.
        const namedCells = placed.filter(([person]) => named.has(person)).map(([, cell]) => cell);
        const apart = namedCells.every((a, i) => namedCells.every((b, j) => i === j || (a[0] !== b[0] && a[1] !== b[1])));
        const placement: Solution = { formatVersion: 1, placements: Object.fromEntries(placed) };
        if (apart && chosen.every((clue) => clue.isTrueIn(placement))) {
          for (const [person, cell] of placed) {
            supported.get(person)?.push(cell);
          }
        }
        return;
      }
      for (const cell of cellsOf(name)) {
        placed.push([name, cell]);
        visit(index + 1);
        placed.pop();
      }
    };
    visit(0);
    for (const name of names) {
      strike(name, (cell) => (supported.get(name) ?? []).some((other) => sameCell(cell, other)));
    }
  };

  const clues = literalClues(puzzle);
  do {
    struck = false;
    for (let line = 0; line < puzzle.size; line++) {
      lineStep(0, line);
      lineStep(1, line);
    }
    for (const chosen of choices(clues, maxClues)) {
      clueStep(chosen);
    }
  } while (struck);
  return possible;
}
