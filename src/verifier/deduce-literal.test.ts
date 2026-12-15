import { test } from "node:test";
import assert from "node:assert/strict";
import type { Puzzle } from "../model/puzzle.js";
import { deduce } from "./deduce.js";
import { literalDeduce } from "./deduce-literal.js";
import {
  emptyGaragePuzzle,
  killStepPuzzle,
  lineStepPuzzle,
  pianoPuzzle,
  reordered,
  threeCluesPuzzle,
  twoCluesPuzzle,
  twoSolutionsPuzzle,
} from "./deduce-puzzles-fixture.js";
import { loadGoldenFixtures } from "./golden-fixtures.js";
import {
  columnRooms3x3,
  contradictoryPuzzle,
  killRulePuzzle,
  manySolutionsPuzzle,
  tiny2x2,
  uniquePuzzle,
  unsolvable3x3,
} from "./small-puzzles-fixture.js";

/*
 * `deduce` tegenover een letterlijke uitvoering van de denkstappen van spec §6.2
 * (deduce-literal.ts), die bij elke denkstap met clues álle plaatsingen langsloopt. Dat kan
 * alleen op kleine rasters. Zo bewijst deze test dat de versnellingen van deduce.ts de
 * uitkomst niet veranderen.
 */

/** De puzzels van hoogstens 4×4: klein genoeg om elke plaatsing langs te lopen. */
const SMALL: Array<{ name: string; puzzle: Puzzle }> = [
  { name: "pianoPuzzle", puzzle: pianoPuzzle() },
  { name: "killStepPuzzle", puzzle: killStepPuzzle() },
  { name: "emptyGaragePuzzle", puzzle: emptyGaragePuzzle() },
  { name: "lineStepPuzzle", puzzle: lineStepPuzzle() },
  { name: "twoCluesPuzzle", puzzle: twoCluesPuzzle() },
  { name: "threeCluesPuzzle", puzzle: threeCluesPuzzle() },
  { name: "twoSolutionsPuzzle", puzzle: twoSolutionsPuzzle() },
  { name: "uniquePuzzle", puzzle: uniquePuzzle() },
  { name: "uniquePuzzle, omgekeerd", puzzle: reordered(uniquePuzzle()) },
  { name: "contradictoryPuzzle", puzzle: contradictoryPuzzle() },
  { name: "manySolutionsPuzzle", puzzle: manySolutionsPuzzle() },
  { name: "killRulePuzzle", puzzle: killRulePuzzle() },
  { name: "unsolvable3x3", puzzle: unsolvable3x3() },
  { name: "columnRooms3x3", puzzle: columnRooms3x3() },
  { name: "tiny2x2", puzzle: tiny2x2() },
  ...loadGoldenFixtures()
    .filter((fixture) => fixture.puzzle.size <= 4)
    .map((fixture) => ({ name: `golden ${fixture.name}`, puzzle: fixture.puzzle })),
];

for (const { name, puzzle } of SMALL) {
  test(`S-4: ${name}: deduce laat voor maxClues 0 tot en met 3 dezelfde cellen over als een letterlijke uitvoering van §6.2 die elke plaatsing langsloopt`, () => {
    for (const maxClues of [0, 1, 2, 3]) {
      const literal = literalDeduce(puzzle, maxClues);
      const result = deduce(puzzle, maxClues);
      assert.deepEqual(
        result.candidates,
        puzzle.persons.map((person) => literal.get(person.name)),
        `maxClues ${maxClues}`,
      );
    }
  });
}

test("S-4: de letterlijke uitvoering dekt een golden fixture, een puzzel met objecten, een globale clue en puzzels zonder en met meer dan één oplossing", () => {
  const names = SMALL.map(({ name }) => name);
  assert.ok(names.includes("golden tuinhuis-4x4"));
  assert.ok(SMALL.some(({ puzzle }) => puzzle.objects.length > 0));
  assert.ok(SMALL.some(({ puzzle }) => puzzle.globalClues.length > 0));
});
