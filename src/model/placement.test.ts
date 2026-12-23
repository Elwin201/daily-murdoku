import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { placementErrors } from "./placement.js";
import { parsePuzzle, type Cell, type Puzzle } from "./puzzle.js";
import { parseSolution, validateSolution, type Solution } from "./solution.js";

/*
 * De controle van R-PLACE bij een plaatsing (`placementErrors`), los van het oplossingsformaat
 * (story F6b): de browsercode van de startpagina controleert er een plaatsing mee zonder
 * src/model/solution.ts te laden (G-4, UI-DAILY). `validateSolution` gebruikt dezelfde controle
 * na de vorm; de randgevallen staan in placement-edge-cases.test.ts.
 */

/** Een golden fixture met haar oplossing. `tsc` kopieert geen JSON naar dist/, dus het pad loopt vanuit dist/model/ terug naar src/. */
function golden(name: string): { puzzle: Puzzle; solution: Solution } {
  const read = (suffix: string): string => readFileSync(new URL(`../../src/fixtures/golden/${name}.${suffix}.json`, import.meta.url), "utf8");
  const puzzle = parsePuzzle(read("puzzle"));
  const solution = parseSolution(read("solution"));
  assert.ok(puzzle.ok && solution.ok, `golden fixture ${name} is niet in te lezen`);
  return { puzzle: puzzle.value, solution: solution.value };
}

/** De namen van alle golden fixtures in de map, zodat een nieuwe fixture vanzelf meedoet. `tsc` kopieert geen JSON naar dist/. */
const GOLDEN_NAMES: readonly string[] = readdirSync(new URL("../../src/fixtures/golden/", import.meta.url))
  .filter((file) => file.endsWith(".puzzle.json"))
  .map((file) => file.slice(0, -".puzzle.json".length))
  .sort();
// Vindt de test de map niet goed, dan zou elke lus hieronder leeg en dus groen zijn.
assert.ok(GOLDEN_NAMES.includes("landhuis-6x6"), `geen golden fixtures gevonden: ${JSON.stringify(GOLDEN_NAMES)}`);

test("R-PLACE-1: placementErrors keurt de oplossing van elke golden fixture goed, net als validateSolution", () => {
  for (const name of GOLDEN_NAMES) {
    const { puzzle, solution } = golden(name);
    assert.deepEqual(placementErrors(puzzle, solution.placements), [], name);
    assert.deepEqual(validateSolution(puzzle, solution), [], name);
  }
});

test("R-PLACE-1: placementErrors geeft bij een plaatsing met fouten dezelfde fouten als validateSolution: twee personen in één rij, een ontbrekende persoon, een cel buiten het raster", () => {
  const { puzzle, solution } = golden("landhuis-6x6");
  const [first, second] = puzzle.persons;
  assert.ok(first !== undefined && second !== undefined);
  const firstCell = solution.placements[first.name] ?? assert.fail();
  const secondCell = solution.placements[second.name] ?? assert.fail();
  const cases: Array<Record<string, Cell>> = [
    // De tweede persoon in de rij van de eerste, in zijn eigen kolom.
    { ...solution.placements, [second.name]: [firstCell[0], secondCell[1]] },
    Object.fromEntries(Object.entries(solution.placements).filter(([name]) => name !== first.name)),
    { ...solution.placements, [first.name]: [puzzle.size, 0] },
  ];
  for (const placements of cases) {
    const errors = placementErrors(puzzle, placements);
    assert.ok(errors.length > 0, JSON.stringify(placements));
    assert.deepEqual(errors, validateSolution(puzzle, { formatVersion: 1, placements }));
  }
  assert.ok(placementErrors(puzzle, cases[0] ?? {}).some(({ rule }) => rule === "R-PLACE-1"));
});

test("ALG: placementErrors wijzigt de plaatsing niet", () => {
  const { puzzle, solution } = golden("feest-6x6");
  const before = JSON.stringify(solution.placements);
  placementErrors(puzzle, solution.placements);
  assert.equal(JSON.stringify(solution.placements), before);
});
