import type { Puzzle } from "../model/puzzle.js";
import type { Solution } from "../model/solution.js";
import { holds, holdsGlobal, holdsKillRule } from "./holds.js";

/**
 * Een verwijzing naar één clue van een puzzel: de clue op `index` in `clues` van de persoon
 * met de naam `person`, of de clue op `index` in `globalClues`.
 */
export type ClueRef = { scope: "person"; person: string; index: number } | { scope: "global"; index: number };

/**
 * V-CLUE-TRUE (R-CLUE-1): de clues van `puzzle` die onwaar zijn in `solution`. Een lege lijst
 * betekent dat elke clue waar is. De moordregel R-KILL-1 van het slachtoffer telt mee als
 * zijn clue (R-CLUE-0). De volgorde is die van de puzzel: per persoon zijn clues, daarna de
 * globale clues.
 *
 * Gaat uit van een puzzel en een volledige oplossing die door `validatePuzzle` en
 * `validateSolution` zijn gekomen en valideert zelf niets; R-PLACE controleert
 * `validateSolution`. Een persoon zonder cel in de oplossing geeft een fout.
 */
export function failingClues(puzzle: Puzzle, solution: Solution): ClueRef[] {
  const failing: ClueRef[] = [];
  for (const person of puzzle.persons) {
    person.clues.forEach((clue, index) => {
      const isTrue =
        clue.type === "R-KILL-1" ? holdsKillRule(puzzle, solution) : holds(clue, person.name, puzzle, solution);
      if (!isTrue) {
        failing.push({ scope: "person", person: person.name, index });
      }
    });
  }
  puzzle.globalClues.forEach((clue, index) => {
    if (!holdsGlobal(clue, puzzle, solution)) {
      failing.push({ scope: "global", index });
    }
  });
  return failing;
}
