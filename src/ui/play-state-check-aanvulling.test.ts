import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { parsePuzzle, type Cell, type Puzzle } from "../model/puzzle.js";
import { parseSolution, type Solution } from "../model/solution.js";
import { MESSAGE_NOT_SOLVED } from "./check-placement.js";
import {
  MESSAGE_BLOCKED,
  checkSolution,
  clearBoard,
  clickCell,
  dismissMessage,
  initialPlayState,
  showSolution,
  tickClue,
  togglePerson,
  type PlayState,
} from "./play-state.js";

/*
 * Aanvulling op play-state-check.test.ts: de vergrendeling (UI-LOCK, besluiten V73 en V74) voor
 * elke cel, elke persoon en elke golden fixture, en het wegvallen van de melding (UI-MESSAGE)
 * bij elke stap op het bord of de keuze, voor elke soort melding.
 */

const GOLDEN_DIR = "../../src/fixtures/golden/";

function goldenFile(name: string): string {
  return readFileSync(new URL(`${GOLDEN_DIR}${name}`, import.meta.url), "utf8");
}

const NAMES: readonly string[] = readdirSync(new URL(GOLDEN_DIR, import.meta.url))
  .filter((file) => file.endsWith(".puzzle.json"))
  .map((file) => file.slice(0, -".puzzle.json".length))
  .sort();

function golden(name: string): Puzzle {
  const parsed = parsePuzzle(goldenFile(`${name}.puzzle.json`));
  assert.ok(parsed.ok);
  return parsed.value;
}

function solutionOf(name: string): Solution {
  const parsed = parseSolution(goldenFile(`${name}.solution.json`));
  assert.ok(parsed.ok);
  return parsed.value;
}

function place(puzzle: Puzzle, state: PlayState, name: string, cell: Cell): PlayState {
  return clickCell(puzzle, togglePerson(puzzle, state, name), cell);
}

function placeAll(puzzle: Puzzle, state: PlayState, placements: Record<string, Cell>): PlayState {
  return Object.entries(placements).reduce((next, [name, cell]) => place(puzzle, next, name, cell), state);
}

/** Een vrije cel van het bord: zonder object en zonder persoon in de oplossing. */
function freeCell(puzzle: Puzzle, solution: Solution): Cell {
  const taken = new Set(Object.values(solution.placements).map(([r, c]) => `${r},${c}`));
  for (let r = 0; r < puzzle.size; r++) {
    for (let c = 0; c < puzzle.size; c++) {
      const hasObject = puzzle.objects.some((object) => object.cells.some(([or, oc]) => or === r && oc === c));
      if (!hasObject && !taken.has(`${r},${c}`)) return [r, c];
    }
  }
  throw new Error("geen vrije cel");
}

/** Een cel met een blokkerend object. */
function blockedCell(puzzle: Puzzle): Cell | undefined {
  const object = puzzle.objects.find((candidate) => ["table", "plant", "cactus", "cabinet", "bookshelf", "tv", "piano", "fireplace", "statue", "barrel", "desk"].includes(candidate.type));
  return object?.cells[0];
}

function solvedState(puzzle: Puzzle, solution: Solution): PlayState {
  const state = checkSolution(puzzle, placeAll(puzzle, initialPlayState(), solution.placements as Record<string, Cell>));
  assert.equal(state.solved, true);
  return state;
}

// --- UI-LOCK: elke fixture, elke cel, elke persoon -----------------------------------------------

for (const name of NAMES) {
  test(`UI-LOCK: ${name}: na "Opgelost" geeft een klik op elke cel van het bord dezelfde toestand terug, met de melding "Opgelost. …" erin (besluit V73)`, () => {
    const puzzle = golden(name);
    const solution = solutionOf(name);
    const solved = solvedState(puzzle, solution);
    assert.match(solved.message ?? "", /^Opgelost\. /);
    for (let r = 0; r < puzzle.size; r++) {
      for (let c = 0; c < puzzle.size; c++) {
        assert.equal(clickCell(puzzle, solved, [r, c]), solved, `[${r}, ${c}]`);
      }
    }
    const blocked = blockedCell(puzzle);
    if (blocked !== undefined) assert.notEqual(clickCell(puzzle, solved, blocked).message, MESSAGE_BLOCKED);
  });

  test(`UI-LOCK: ${name}: na "Opgelost" is niemand te kiezen: elke persoon aanklikken, ook herhaald, geeft dezelfde toestand terug en niemand is gekozen (besluit V74)`, () => {
    const puzzle = golden(name);
    const solved = solvedState(puzzle, solutionOf(name));
    for (const { name: person } of puzzle.persons) {
      const once = togglePerson(puzzle, solved, person);
      assert.equal(once, solved, person);
      assert.equal(togglePerson(puzzle, once, person), solved, person);
      assert.equal(once.selected, null);
    }
  });

  test(`UI-LOCK: ${name}: wie gekozen was toen de puzzel werd opgelost, is dat daarna niet meer, wie het ook was (besluit V74)`, () => {
    const puzzle = golden(name);
    const solution = solutionOf(name);
    const placed = placeAll(puzzle, initialPlayState(), solution.placements as Record<string, Cell>);
    for (const { name: person } of puzzle.persons) {
      const chosen = togglePerson(puzzle, placed, person);
      assert.equal(chosen.selected, person);
      const after = checkSolution(puzzle, chosen);
      assert.equal(after.solved, true, person);
      assert.equal(after.selected, null, person);
    }
  });

  test(`UI-LOCK: ${name}: "Wis het bord", nog eens controleren en de timer (dismissMessage) geven na "Opgelost" dezelfde toestand terug`, () => {
    const puzzle = golden(name);
    const solved = solvedState(puzzle, solutionOf(name));
    assert.equal(clearBoard(solved), solved);
    assert.equal(checkSolution(puzzle, solved), solved);
    assert.equal(dismissMessage(solved), solved);
  });

  test(`UI-LOCK: ${name}: pas "Opgelost" vergrendelt: bij elke plaatsing met één persoon verwisseld is het bord niet vergrendeld en werken klikken nog`, () => {
    const puzzle = golden(name);
    const solution = solutionOf(name);
    const cells = Object.entries(solution.placements);
    const [first, second] = cells;
    assert.ok(first !== undefined && second !== undefined);
    const swapped = { ...solution.placements, [first[0]]: second[1], [second[0]]: first[1] } as Record<string, Cell>;
    const wrong = checkSolution(puzzle, placeAll(puzzle, initialPlayState(), swapped));
    assert.equal(wrong.solved, false);
    // In tuinhuis-4x4 staat Emma na het wisselen alleen: dan is het de kamermelding (besluit V91).
    const expected = name === "tuinhuis-4x4" ? "Dat klopt nog niet. Emma staat alleen in een kamer. Er moet precies één verdachte bij staan." : MESSAGE_NOT_SOLVED;
    assert.equal(wrong.message, expected);
    const free = freeCell(puzzle, solution);
    assert.deepEqual([...clickCell(puzzle, wrong, free).crossed], [`${free[0]},${free[1]}`]);
    assert.deepEqual(togglePerson(puzzle, wrong, first[0]).selected, first[0]);
    assert.equal(clearBoard(wrong).placements.size, 0);
  });
}

// --- UI-MESSAGE: elke stap op het bord of de keuze haalt de melding weg -----------------------------

const FEEST = "feest-6x6";

/** De drie meldingen van de controle en die van een klik op een blokkerend object, elk met en zonder gekozen persoon. */
function messageStates(): ReadonlyArray<[label: string, state: PlayState]> {
  const puzzle = golden(FEEST);
  const solution = solutionOf(FEEST).placements as Record<string, Cell>;
  const alternative = (JSON.parse(goldenFile("feest-6x6.golden.json")) as { alternativeSolution: Solution }).alternativeSolution.placements as Record<string, Cell>;
  const { Joost: _joost, ...incomplete } = solution;
  const states: Array<[string, PlayState]> = [];
  for (const selected of [null, "Koen"] as const) {
    const choose = (state: PlayState): PlayState => (selected === null ? state : togglePerson(puzzle, state, selected));
    const withSelection = (label: string, state: PlayState): void => {
      assert.equal(state.selected, selected, label);
      states.push([`${label}${selected === null ? ", niemand gekozen" : `, ${selected} gekozen`}`, state]);
    };
    // Koen staat op het bord en is daarna (opnieuw) gekozen: de controle laat de keuze staan.
    withSelection("Plaats eerst", checkSolution(puzzle, choose(placeAll(puzzle, initialPlayState(), incomplete))));
    withSelection("Dat klopt nog niet", checkSolution(puzzle, choose(placeAll(puzzle, initialPlayState(), alternative))));
    withSelection("blokkerend object", clickCell(puzzle, choose(placeAll(puzzle, initialPlayState(), incomplete)), [2, 4]));
  }
  for (const [label, state] of states) assert.notEqual(state.message, null, label);
  return states;
}

const STEPS: ReadonlyArray<[step: string, apply: (puzzle: Puzzle, state: PlayState) => PlayState]> = [
  ["een persoon kiezen", (puzzle, state) => togglePerson(puzzle, state, "Femke")],
  ["de keuze opheffen of wisselen (Koen aanklikken)", (puzzle, state) => togglePerson(puzzle, state, "Koen")],
  ["een vrije cel aanklikken (plaatsen of doorstrepen)", (puzzle, state) => clickCell(puzzle, state, [0, 0])],
  ["een cel met een persoon aanklikken (verdringen of oppakken)", (puzzle, state) => clickCell(puzzle, state, [1, 1])],
  ["een tweede keer een vrije cel aanklikken", (puzzle, state) => clickCell(puzzle, clickCell(puzzle, state, [5, 5]), [5, 5])],
  ['"Wis het bord"', (_puzzle, state) => clearBoard(state)],
  ['"Toon oplossing (alleen preview)"', (puzzle, state) => showSolution(puzzle, state, solutionOf(FEEST))],
];

for (const [step, apply] of STEPS) {
  test(`UI-MESSAGE: ${step} haalt elke melding weg: "Plaats eerst …", "Dat klopt nog niet. …" en "Op dit object kan niemand staan."`, () => {
    const puzzle = golden(FEEST);
    for (const [label, state] of messageStates()) {
      const after = apply(puzzle, state);
      // Een blokkerende klik zet zelf een melding; alle andere stappen hebben er geen.
      assert.equal(after.message, null, `${label}`);
      assert.equal(after.solved, false, label);
    }
  });
}

test('UI-MESSAGE: een klik op een cel met een blokkerend object vervangt de melding van de controle door "Op dit object kan niemand staan." (en niet andersom: de controle vervangt die melding weer)', () => {
  const puzzle = golden(FEEST);
  for (const [label, state] of messageStates()) {
    const blocked = clickCell(puzzle, state, [2, 4]);
    assert.equal(blocked.message, MESSAGE_BLOCKED, label);
    assert.deepEqual([...blocked.placements], [...state.placements], label);
    assert.deepEqual([...blocked.crossed], [...state.crossed], label);
    assert.equal(blocked.selected, state.selected, label);
    assert.notEqual(checkSolution(puzzle, blocked).message, MESSAGE_BLOCKED, label);
  }
});

test("UI-MESSAGE: een clue afvinken laat elke melding en de keuze staan: alleen de vinkjes veranderen (UI-TICK)", () => {
  const puzzle = golden(FEEST);
  for (const [label, state] of messageStates()) {
    const after = tickClue(puzzle, state, "Femke", 0, true);
    assert.equal(after.message, state.message, label);
    assert.equal(after.selected, state.selected, label);
    assert.equal(after.announcement, state.announcement, label);
    assert.equal(after.solved, state.solved, label);
    assert.deepEqual([...after.placements], [...state.placements], label);
    assert.equal(after.ticked.size, state.ticked.size + 1, label);
  }
});

test("UI-MESSAGE: er is steeds één melding: een nieuwe controle vervangt de vorige, ze stapelen niet", () => {
  const puzzle = golden(FEEST);
  const solution = solutionOf(FEEST).placements as Record<string, Cell>;
  const incomplete = checkSolution(puzzle, initialPlayState());
  assert.equal(incomplete.message, "Plaats eerst alle zes personen.");
  const wrong = checkSolution(puzzle, placeAll(puzzle, incomplete, { ...solution, Ruben: [3, 4], Eva: [4, 0] }));
  assert.equal(wrong.message, MESSAGE_NOT_SOLVED);
  const solved = checkSolution(puzzle, placeAll(puzzle, wrong, solution));
  assert.equal(solved.message, "Opgelost. Joost stond als enige met Eva in de Balzaal: Joost is de moordenaar.");
  assert.equal(solved.solved, true);
});

test("UI-MESSAGE: de melding verdwijnt vanzelf (dismissMessage) en laat de plaatsingen, doorstrepingen, vinkjes en keuze staan; ze is geen stap die iets anders wist", () => {
  const puzzle = golden(FEEST);
  for (const [label, state] of messageStates()) {
    const after = dismissMessage(state);
    assert.equal(after.message, null, label);
    assert.equal(after.selected, state.selected, label);
    assert.deepEqual([...after.placements], [...state.placements], label);
    assert.deepEqual([...after.crossed], [...state.crossed], label);
    assert.equal(after.solved, false, label);
    assert.equal(dismissMessage(after), after, "geen melding meer: dezelfde toestand");
  }
  void puzzle;
});
