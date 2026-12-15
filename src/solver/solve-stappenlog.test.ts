import { test } from "node:test";
import assert from "node:assert/strict";
import type { ClueRef } from "../clues/failing-clues.js";
import { holds, holdsGlobal, holdsKillRule } from "../clues/holds.js";
import type { Cell, Puzzle } from "../model/puzzle.js";
import type { Solution } from "../model/solution.js";
import { loadGoldenFixtures } from "../verifier/golden-fixtures.js";
import { solve, type SolveStep } from "./solve.js";
import { afterStep, clueRefs, randomCases, startCells, type Case } from "./solve-cases-fixture.js";
import { loadUitkomsten, ORACLE_KS } from "./uitkomsten-fixture.js";

/*
 * De stappenlog van de deductie-solver (L-8, besluit V51), stap voor stap nagelopen op kleine
 * puzzels: is elke stap een echte denkstap (L-4, L-5), en is het de goedkoopste die op dat
 * moment iets wegstreept?
 *
 * Het orakel is een letterlijke denkstap op één stand: hij somt alle plaatsingen op waarin
 * elke persoon op een van zijn mogelijke cellen staat (L-4) en past de twee zinnen van L-5
 * woordelijk toe. Hij deelt niets met de solver en niets met de verifier; alleen de
 * clue-predicaten (S-2).
 */

/** De handgemaakte puzzels tot en met 4×4: de ontwerpen uit uitkomsten.json en golden tuinhuis-4x4. */
const HANDMADE: Case[] = [
  ...loadUitkomsten().designs.map(({ name, puzzle }) => ({ name: `ontwerp ${name}`, puzzle })),
  ...loadGoldenFixtures().map(({ name, puzzle }) => ({ name: `golden ${name}`, puzzle })),
].filter(({ puzzle }) => puzzle.size <= 4);

const RANDOM = randomCases();

/** L-3: de genoemde personen van een clue. */
function namedPersons(puzzle: Puzzle, ref: ClueRef): string[] {
  if (ref.scope === "global") {
    return [];
  }
  const clue = puzzle.persons.find((person) => person.name === ref.person)!.clues[ref.index]!;
  return "person" in clue ? [ref.person, clue.person] : [ref.person];
}

function clueHolds(puzzle: Puzzle, ref: ClueRef, solution: Solution): boolean {
  if (ref.scope === "global") {
    return holdsGlobal(puzzle.globalClues[ref.index]!, puzzle, solution);
  }
  const clue = puzzle.persons.find((person) => person.name === ref.person)!.clues[ref.index]!;
  return clue.type === "R-KILL-1" ? holdsKillRule(puzzle, solution) : holds(clue, ref.person, puzzle, solution);
}

/** L-4: de stand na één denkstap met de clues `refs`. */
function literalClueStep(puzzle: Puzzle, state: Cell[][], refs: ClueRef[]): Cell[][] {
  const names = puzzle.persons.map((person) => person.name);
  const named = [...new Set(refs.flatMap((ref) => namedPersons(puzzle, ref)))].map((name) => names.indexOf(name));
  const supported = state.map(() => new Set<string>());
  const placed: Cell[] = [];
  const visit = (index: number): void => {
    if (index < names.length) {
      for (const cell of state[index]!) {
        placed[index] = cell;
        visit(index + 1);
      }
      return;
    }
    // R-PLACE geldt alleen tussen de genoemde personen: verschillende rijen en kolommen.
    for (const a of named) {
      for (const b of named) {
        if (a < b && (placed[a]![0] === placed[b]![0] || placed[a]![1] === placed[b]![1])) {
          return;
        }
      }
    }
    const solution: Solution = { formatVersion: 1, placements: Object.fromEntries(names.map((name, i) => [name, placed[i]!])) };
    if (refs.every((ref) => clueHolds(puzzle, ref, solution))) {
      placed.forEach((cell, i) => {
        supported[i]!.add(String(cell));
      });
    }
  };
  visit(0);
  return state.map((cells, index) => cells.filter((cell) => supported[index]!.has(String(cell))));
}

/** L-5: de stand na één denkstap met rij (`axis` 0) of kolom (`axis` 1) `line`. */
function literalLineStep(state: Cell[][], axis: 0 | 1, line: number): Cell[][] {
  const inLine = (cell: Cell): boolean => cell[axis] === line;
  return state.map((cells, person) => {
    const others = state.filter((_, other) => other !== person);
    // "Kan geen ander dan Anna nog in rij r staan, dan vallen Anna's mogelijke cellen buiten rij r weg."
    const onlyOne = others.every((otherCells) => !otherCells.some(inLine));
    // "Liggen alle mogelijke cellen van een persoon in rij r, dan valt rij r af voor alle anderen."
    const claimed = others.some((otherCells) => otherCells.every(inLine));
    return cells.filter((cell) => (inLine(cell) ? !claimed : !onlyOne));
  });
}

function combinations<T>(items: T[], size: number): T[][] {
  if (size === 0) {
    return [[]];
  }
  return items.flatMap((item, index) => combinations(items.slice(index + 1), size - 1).map((rest) => [item, ...rest]));
}

/** Alle denkstappen op een puzzel in de vaste volgorde van de solver, met hun kosten (0 voor een rij of kolom). */
interface Move {
  cost: number;
  label: string;
  apply(state: Cell[][]): Cell[][];
}
function movesInOrder(puzzle: Puzzle, k: number): Move[] {
  const refs = clueRefs(puzzle);
  const lines = Array.from({ length: puzzle.size }, (_, index) => index);
  return [
    ...lines.map((index): Move => ({ cost: 0, label: `row ${index}`, apply: (state) => literalLineStep(state, 0, index) })),
    ...lines.map((index): Move => ({ cost: 0, label: `column ${index}`, apply: (state) => literalLineStep(state, 1, index) })),
    ...Array.from({ length: Math.min(k, refs.length) }, (_, size) => size + 1).flatMap((size) =>
      combinations(refs, size).map(
        (combo): Move => ({ cost: size, label: `clues ${JSON.stringify(combo)}`, apply: (state) => literalClueStep(puzzle, state, combo) }),
      ),
    ),
  ];
}

function labelOf(step: SolveStep): string {
  return step.kind === "clues" ? `clues ${JSON.stringify(step.clues)}` : `${step.kind} ${step.index}`;
}

/**
 * De puzzels waarop de letterlijke denkstap betaalbaar is: alle handgemaakte en willekeurige
 * puzzels tot en met 3×3, de handgemaakte van 4×4 en elke vijfentwintigste willekeurige van 4×4.
 */
const SMALL = [...HANDMADE, ...RANDOM.filter(({ puzzle }, index) => puzzle.size <= 3 || index % 25 === 0)];

/** Eén stap uit een log, naast wat het orakel op de stand ervoor vindt. */
interface ReplayedStep {
  label: string;
  /** De zet uit de log en zijn plek in de vaste volgorde. */
  logged: Move;
  loggedIndex: number;
  /** De eerste zet in de vaste volgorde die volgens het orakel iets wegstreept. */
  first: Move;
  firstIndex: number;
}

/**
 * Loopt de log van elke kleine puzzel na met het orakel, één keer voor alle tests: elke stap
 * moet op de stand ervoor precies wegstrepen wat de log zegt, en aan het eind mag geen
 * denkstap met hoogstens k clues nog iets wegstrepen (L-6).
 */
let replayed: ReplayedStep[] | undefined;
function replayWithOracle(): ReplayedStep[] {
  if (replayed !== undefined) {
    return replayed;
  }
  const records: ReplayedStep[] = [];
  for (const testCase of SMALL) {
    const { puzzle } = testCase;
    // Dezelfde stand en dezelfde zet komen bij elke k terug: reken ze één keer uit.
    const cache = new Map<string, Cell[][]>();
    const apply = (move: Move, state: Cell[][]): Cell[][] => {
      const key = `${move.label}|${JSON.stringify(state)}`;
      let next = cache.get(key);
      if (next === undefined) {
        next = move.apply(state);
        cache.set(key, next);
      }
      return next;
    };
    const strikes = (move: Move, state: Cell[][]): boolean => JSON.stringify(apply(move, state)) !== JSON.stringify(state);
    for (const k of ORACLE_KS) {
      const label = `${testCase.name}, k = ${k}`;
      const moves = movesInOrder(puzzle, k);
      let state = puzzle.persons.map(() => startCells(puzzle));
      for (const step of solve(puzzle, k).steps) {
        const loggedIndex = moves.findIndex((move) => move.label === labelOf(step));
        assert.ok(loggedIndex >= 0, `${label}: onbekende stap ${labelOf(step)}`);
        const logged = moves[loggedIndex]!;
        const next = afterStep(puzzle, state, step);
        // De stap is een echte denkstap: hij streept op deze stand precies deze cellen weg.
        assert.deepEqual(apply(logged, state), next, `${label}: ${logged.label}`);
        assert.notDeepEqual(next, state, label);
        const current = state;
        const firstIndex = moves.findIndex((move) => strikes(move, current));
        records.push({ label: `${label}: ${logged.label}`, logged, loggedIndex, first: moves[firstIndex]!, firstIndex });
        state = next;
      }
      const end = state;
      assert.ok(!moves.some((move) => strikes(move, end)), `${label}: er kan nog een stap`);
    }
  }
  replayed = records;
  return records;
}

test("L-8: elke stap in de log is een echte denkstap en de goedkoopste die op dat moment iets wegstreept: eerst een rij of kolom, dan één clue, dan twee, dan drie (L-4, L-5, besluit V51)", { timeout: 300_000 }, (t) => {
  assert.ok(SMALL.length >= 200);
  assert.ok(SMALL.filter(({ puzzle }) => puzzle.size === 4).length >= 20, "te weinig puzzels van 4×4");
  const steps = replayWithOracle();
  const costs = [0, 0, 0, 0];
  for (const { label, logged, first } of steps) {
    assert.equal(logged.cost, first.cost, `${label}: goedkoper kon met ${first.label}`);
    costs[logged.cost]!++;
  }
  assert.ok(steps.length > 1000, `${steps.length} stappen nagelopen`);
  t.diagnostic(`${steps.length} stappen nagelopen op ${SMALL.length} puzzels; per aantal clues (0 = rij of kolom): ${costs}`);
  assert.ok(costs.every((count) => count >= 10), `stappen per aantal clues: ${costs}`);
});

test("ALG: bij gelijke kosten kiest de solver een vaste volgorde: rijen voor kolommen op oplopend nummer, clues in de volgorde van de puzzel en combinaties lexicografisch", { timeout: 300_000 }, () => {
  let choices = 0;
  for (const { label, loggedIndex, first, firstIndex } of replayWithOracle()) {
    assert.equal(loggedIndex, firstIndex, `${label}: eerder in de volgorde komt ${first.label}`);
    choices++;
  }
  assert.ok(choices > 1000);
});
