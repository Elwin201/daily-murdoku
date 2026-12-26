import { test } from "node:test";
import assert from "node:assert/strict";
import type { ClueRef } from "../clues/failing-clues.js";
import type { Puzzle } from "../model/puzzle.js";
import { generate } from "../publish/generate.js";
import { solve } from "../solver/solve.js";
import { withoutClue } from "./golden-fixtures.js";
import { REQUIREMENTS, verifyPuzzle } from "./verify.js";

/*
 * Kruiscontrole van het oordeel over `gemiddeld` (S-3, S-4, D-5, D-6, besluit V86) op puzzels
 * die geen golden fixture zijn. De verwachting komt niet uit de verifier maar uit de
 * deductie-solver: `solve(puzzel, k).solved` met k = 2 en k = 3, en voor V-MINIMAL een
 * weglating per clue met de solver. De puzzels zijn gegenereerde makkelijke puzzels uit
 * vaste testseeds (V58) met één clue weggelaten: zonder die clue lost een makkelijke puzzel
 * vaak met drie clues per stap wel op en soms niet.
 *
 * De solver deelt geen code met de verifier (S-2): ze moeten dus onafhankelijk op hetzelfde
 * oordeel uitkomen.
 */

/** Vaste testseeds (V58): de puzzels komen uit `generate(seed, "makkelijk")`. */
const SEEDS = ["preview:1", "preview:2", "preview:3", "preview:6"];

/** De clues die V-MINIMAL kan laten wegvallen: van een verdachte met minstens twee clues, en de globale (V4, V25). */
function omittable(puzzle: Puzzle): ClueRef[] {
  const refs: ClueRef[] = [];
  for (const person of puzzle.persons) {
    if (person.role === "suspect" && person.clues.length >= 2) {
      for (let index = 0; index < person.clues.length; index++) {
        refs.push({ scope: "person", person: person.name, index });
      }
    }
  }
  for (let index = 0; index < puzzle.globalClues.length; index++) {
    refs.push({ scope: "global", index });
  }
  return refs;
}

function asMedium(puzzle: Puzzle): Puzzle {
  return { ...structuredClone(puzzle), difficulty: "gemiddeld" };
}

const outcomeOf = (puzzle: Puzzle): "te makkelijk" | "op niveau" | "te moeilijk" =>
  solve(puzzle, 2).solved ? "te makkelijk" : solve(puzzle, 3).solved ? "op niveau" : "te moeilijk";

/*
 * De puzzels: elke makkelijke puzzel met één clue weggelaten (zonder die clue is hij meestal te
 * moeilijk voor `makkelijk`, en soms precies `gemiddeld`), en elke puzzel die zo op niveau
 * uitkomt met één ware clue erbij voor één verdachte: de rij of de kamer waar hij in de
 * oplossing staat. Die extra clue maakt soms een andere clue overbodig.
 */
const CASES: Array<{ name: string; puzzle: Puzzle }> = [];
/** Van de puzzels die te moeilijk zijn nemen we er een paar: ze kosten elk een doorzoeking en bewijzen hetzelfde. */
const MAX_TOO_HARD = 6;
let tooHard = 0;
const extendedSeeds = new Set<string>();
for (const seed of SEEDS) {
  const { puzzle: base, solution } = generate(seed, "makkelijk");
  CASES.push({ name: `${seed} zelf`, puzzle: asMedium(base) });
  for (const ref of omittable(base)) {
    const label = ref.scope === "global" ? `globale clue ${ref.index}` : `clue ${ref.index} van ${ref.person}`;
    const reduced = asMedium(withoutClue(base, ref));
    const outcome = outcomeOf(reduced);
    if (outcome !== "te moeilijk" || tooHard++ < MAX_TOO_HARD) {
      CASES.push({ name: `${seed} zonder ${label}`, puzzle: reduced });
    }
    // Per seed breiden we alleen de eerste puzzel op niveau uit: meer kost tijd en bewijst niets nieuws.
    if (outcome !== "op niveau" || extendedSeeds.has(seed)) {
      continue;
    }
    extendedSeeds.add(seed);
    for (const person of reduced.persons.filter((candidate) => candidate.role === "suspect")) {
      const cell = solution.placements[person.name];
      assert.ok(cell !== undefined);
      const roomId = reduced.roomGrid[cell[0]]?.[cell[1]];
      assert.ok(roomId !== undefined);
      for (const clue of [{ type: "C-ROW", k: cell[0] }, { type: "C-ROOM", room: roomId }] as const) {
        const extended = structuredClone(reduced);
        extended.persons.find((candidate) => candidate.name === person.name)?.clues.push(clue);
        CASES.push({ name: `${seed} zonder ${label}, met "${clue.type}" erbij voor ${person.name}`, puzzle: extended });
      }
    }
  }
}

test("D-6: de puzzels van de kruiscontrole omvatten alle uitkomsten: te makkelijk, te moeilijk, op niveau en minimaal, en op niveau met een overbodige clue", () => {
  const seen = new Set<string>();
  for (const { puzzle } of CASES) {
    const outcome = outcomeOf(puzzle);
    seen.add(outcome);
    if (outcome === "op niveau") {
      seen.add(omittable(puzzle).some((ref) => solve(withoutClue(puzzle, ref), 3).solved) ? "overbodig" : "minimaal");
    }
  }
  assert.deepEqual([...seen].sort(), ["minimaal", "op niveau", "overbodig", "te makkelijk", "te moeilijk"]);
});

for (const { name, puzzle } of CASES) {
  test(`D-6: ${name} als gemiddeld: V-LOGIC, V-DIFFICULTY en V-MINIMAL volgen de solver met k = 2 en k = 3 (S-3, S-4)`, () => {
    const easy = solve(puzzle, 2).solved;
    const medium = solve(puzzle, 3).solved;
    const onLevel = medium && !easy;

    const result = verifyPuzzle(puzzle);
    assert.deepEqual(result.errors, []);
    assert.equal(result.passed.includes("V-LOGIC"), medium, "V-LOGIC");
    assert.equal(result.failed.includes("V-LOGIC"), !medium, "V-LOGIC");
    assert.equal(result.passed.includes("V-DIFFICULTY"), onLevel, "V-DIFFICULTY");
    assert.equal(result.failed.includes("V-DIFFICULTY"), !onLevel, "V-DIFFICULTY");

    if (!onLevel) {
      // V-MINIMAL wordt alleen beoordeeld als V-DIFFICULTY gehaald is (besluit V36).
      assert.ok(result.notChecked.includes("V-MINIMAL"));
      assert.deepEqual(result.redundantClues, []);
      return;
    }
    // Een clue is overbodig als de solver de puzzel zonder die clue met k = 3 nog oplost (§5).
    const expected = omittable(puzzle).filter((ref) => solve(withoutClue(puzzle, ref), 3).solved);
    assert.deepEqual(result.redundantClues, expected);
    assert.equal(result.passed.includes("V-MINIMAL"), expected.length === 0);
    assert.equal(result.failed.includes("V-MINIMAL"), expected.length > 0);
    // Elke eis staat in precies één lijst.
    assert.equal(result.passed.length + result.failed.length + result.notChecked.length, REQUIREMENTS.length);
  });
}
