import { test } from "node:test";
import assert from "node:assert/strict";
import { loadGoldenFixtures } from "../verifier/golden-fixtures.js";
import { at, Candidates } from "./candidates.js";
import { ClueSteps } from "./clue-step.js";
import { randomPuzzle } from "./random-puzzles-fixture.js";
import { combinationsOf, endState, solve } from "./solve.js";
import { randomCases, type Case } from "./solve-cases-fixture.js";

/*
 * De eindstand zonder stappenlog (`endState`), die de hint gebruikt (UI-HINT, "Fout op het bord"), en
 * wat `ClueSteps` tussen denkstappen onthoudt. `solve` heeft eigen tests tegen een orakel en tegen de
 * verifier; hier is hij de maat.
 */

const CASES: readonly Case[] = [
  ...loadGoldenFixtures().map(({ name, puzzle }) => ({ name, puzzle })),
  ...randomCases(),
  ...[5, 6].flatMap((size) => Array.from({ length: 30 }, (_, seed): Case => ({ name: `willekeurig ${size}×${size} #${seed}`, puzzle: randomPuzzle(seed, size) }))),
];

test("L-6: de eindstand zonder stappenlog is die van solve, in een andere volgorde van denkstappen: dezelfde mogelijke cellen en hetzelfde antwoord op opgelost (L-7), voor k = 0 tot en met 3", { timeout: 300_000 }, () => {
  const seen = { solved: 0, stuck: 0, empty: 0 };
  for (const { name, puzzle } of CASES) {
    for (const k of [0, 1, 2, 3]) {
      const { solved, candidates } = solve(puzzle, k);
      const found = endState(puzzle, new ClueSteps(puzzle, new Candidates(puzzle)), k);
      assert.deepEqual(found, { solved, candidates }, `${name}, k = ${k}`);
      seen[solved ? "solved" : at(candidates, 0).length === 0 ? "empty" : "stuck"]++;
    }
  }
  assert.ok(Math.min(seen.solved, seen.stuck, seen.empty) > 50, JSON.stringify(seen));
});

test("L-4: een denkstap streept hetzelfde weg als ClueSteps al andere denkstappen op andere standen heeft bekeken: wat hij onthoudt, verandert de uitkomst niet", { timeout: 300_000 }, () => {
  let compared = 0;
  let struck = 0;
  // Eén op de acht puzzels vanaf 4×4: elke stand vraagt een verse ClueSteps.
  for (const { name, puzzle } of CASES.filter(({ puzzle }) => puzzle.size >= 4).filter((_, index) => index % 8 === 0)) {
    const board = new Candidates(puzzle);
    const used = new ClueSteps(puzzle, board);
    const combos = [1, 2].flatMap((size) => combinationsOf(used.clues.length, size));
    const names = puzzle.persons.map((person) => person.name);
    // De standen van na elke stap van solve, van vol naar leeg, en dan nog eens de beginstand.
    const states = [board.snapshot()];
    for (const step of solve(puzzle, 2).steps.slice(0, 12)) {
      for (const { person, cells } of step.struck) {
        for (const [r, c] of cells) board.strike(names.indexOf(person), r * puzzle.size + c);
      }
      states.push(board.snapshot());
    }
    for (const state of [...states, at(states, 0)]) {
      board.restore(state);
      const fresh = new ClueSteps(puzzle, board);
      for (const combo of combos) {
        const strikes = used.strikes(combo);
        assert.deepEqual(strikes, fresh.strikes(combo), `${name}, clues ${combo}`);
        compared++;
        struck += strikes === undefined ? 0 : 1;
      }
    }
  }
  assert.ok(compared > 10_000 && struck > 1000, `${compared} vergeleken, ${struck} met iets weg`);
});
