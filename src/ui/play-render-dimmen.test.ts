import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { parsePuzzle, type Cell, type Puzzle } from "../model/puzzle.js";
import { parseSolution, type Solution } from "../model/solution.js";
import { renderBoard } from "./board.js";
import { renderDossier } from "./dossier.js";
import { clickCell, initialPlayState, showSolution, tickClue, togglePerson, type PlayState } from "./play-state.js";

/*
 * Aanvulling op play-render.test.ts voor story F3b: het dimmen (UI-DIM) volgt de letter van de
 * spec ("elke andere cel in zijn rij en in zijn kolom") op elk bord, met een eigen formule in
 * de test, en hangt alleen af van de plaatsingen: niet van doorstrepingen, vinkjes of keuze.
 */

const GOLDEN_URL = new URL("../../src/fixtures/golden/", import.meta.url);

const GOLDEN_NAMES: readonly string[] = readdirSync(GOLDEN_URL)
  .filter((file) => file.endsWith(".puzzle.json"))
  .map((file) => file.slice(0, -".puzzle.json".length))
  .sort();

function golden(name: string): Puzzle {
  const parsed = parsePuzzle(readFileSync(new URL(`${name}.puzzle.json`, GOLDEN_URL), "utf8"));
  assert.ok(parsed.ok, `golden fixture ${name} is niet in te lezen`);
  return parsed.value;
}

function goldenSolution(name: string): Solution {
  const parsed = parseSolution(readFileSync(new URL(`${name}.solution.json`, GOLDEN_URL), "utf8"));
  assert.ok(parsed.ok, `oplossing van ${name} is niet in te lezen`);
  return parsed.value;
}

function place(puzzle: Puzzle, state: PlayState, name: string, cell: Cell): PlayState {
  return clickCell(puzzle, togglePerson(puzzle, state, name), cell);
}

interface BoardCell {
  classes: string[];
  name: string;
}

/** Alle cellen van een bord, in leesvolgorde. */
function boardCells(html: string, size: number): BoardCell[][] {
  const found = [...html.matchAll(/<button type="button" class="(cell[^"]*)" data-row="(\d+)" data-col="(\d+)" aria-label="([^"]*)"[^>]*>/g)];
  assert.equal(found.length, size * size);
  const grid: BoardCell[][] = Array.from({ length: size }, () => []);
  for (const match of found) {
    const row = grid[Number(match[2])];
    assert.ok(row);
    row[Number(match[3])] = { classes: (match[1] ?? "").split(" "), name: match[4] ?? "" };
  }
  return grid;
}

/** UI-DIM volgens de spec: een cel is gedimd als ze een andere cel is in de rij of de kolom van een persoon. */
function expectedDimmed(at: readonly Cell[], [row, col]: Cell): boolean {
  return at.some(([r, c]) => (r === row || c === col) && !(r === row && c === col));
}

function expectDimming(puzzle: Puzzle, state: PlayState, label: string): number {
  const at = [...state.placements.values()];
  const grid = boardCells(renderBoard(puzzle, state), puzzle.size);
  let dimmed = 0;
  for (let row = 0; row < puzzle.size; row++) {
    for (let col = 0; col < puzzle.size; col++) {
      const cell = grid[row]?.[col];
      assert.ok(cell);
      const expected = expectedDimmed(at, [row, col]);
      assert.equal(cell.classes.includes("dimmed"), expected, `${label} [${row}, ${col}] class`);
      assert.equal(cell.name.includes("rij of kolom bezet"), expected, `${label} [${row}, ${col}] naam`);
      if (expected) dimmed++;
    }
  }
  return dimmed;
}

test("UI-DIM: op elke golden fixture met de oplossing op het bord zijn precies de N² − N cellen buiten de personen gedimd, en geen persoon staat op een gedimde cel", () => {
  for (const name of GOLDEN_NAMES) {
    const puzzle = golden(name);
    const state = showSolution(puzzle, initialPlayState(), goldenSolution(name));
    const dimmed = expectDimming(puzzle, state, name);
    assert.equal(dimmed, puzzle.size * puzzle.size - puzzle.size, name);
  }
});

test("UI-DIM: op een 4×4-bord werkt het dimmen met de eigen rastergrootte, ook voor een persoon op de rand en voor een blokkerende cel in zijn rij (R-GRID-2)", () => {
  const puzzle = golden("tuinhuis-4x4");
  assert.equal(puzzle.size, 4);
  // De plant staat op [2, 2]; een persoon op [3, 2] dimt haar en de rest van rij 3 en kolom 2.
  const person = puzzle.persons[1]?.name ?? "";
  const state = place(puzzle, initialPlayState(), person, [3, 2]);
  assert.equal(expectDimming(puzzle, state, "tuinhuis [3, 2]"), 6);
  const plant = boardCells(renderBoard(puzzle, state), puzzle.size)[2]?.[2];
  assert.ok(plant?.classes.includes("dimmed"));
  assert.ok(plant?.name.endsWith("hier kan niemand staan"));

  // Elke cel van het bord waar iemand kan staan: altijd 2 × (N − 1) gedimde cellen.
  for (let row = 0; row < puzzle.size; row++) {
    for (let col = 0; col < puzzle.size; col++) {
      if (row === 2 && col === 2) continue; // de plant
      const dimmed = expectDimming(puzzle, place(puzzle, initialPlayState(), person, [row, col]), `tuinhuis [${row}, ${col}]`);
      assert.equal(dimmed, 2 * (puzzle.size - 1), `tuinhuis [${row}, ${col}]`);
    }
  }
});

test("UI-DIM: de formule van de spec klopt voor elke combinatie van twee personen op landhuis-6x6, ook in dezelfde rij of kolom", () => {
  const puzzle = golden("landhuis-6x6");
  const cells: Cell[] = [[1, 2], [0, 5], [1, 4], [3, 2], [5, 5], [2, 0]];
  for (const first of cells) {
    for (const second of cells) {
      if (first === second) continue;
      const state = place(puzzle, place(puzzle, initialPlayState(), "Sophie", first), "Henk", second);
      expectDimming(puzzle, state, `${first} + ${second}`);
    }
  }
});

test("UI-DIM: het dimmen hangt alleen van de plaatsingen af: doorstrepingen, vinkjes en een keuze veranderen niet welke cellen gedimd zijn", () => {
  const puzzle = golden("landhuis-6x6");
  const base = place(puzzle, place(puzzle, initialPlayState(), "Sophie", [1, 2]), "Henk", [0, 5]);
  const dimmedOf = (state: PlayState): string[] =>
    boardCells(renderBoard(puzzle, state), puzzle.size).flatMap((row, r) => row.flatMap((cell, c) => (cell.classes.includes("dimmed") ? [`${r},${c}`] : [])));
  const reference = dimmedOf(base);
  assert.equal(reference.length, 18);

  let state = clickCell(puzzle, base, [1, 1]);
  state = clickCell(puzzle, state, [3, 3]);
  state = tickClue(puzzle, state, "Lucas", 0, true);
  state = togglePerson(puzzle, state, "Julia");
  assert.deepEqual(dimmedOf(state), reference);
  state = clickCell(puzzle, state, [0, 4]);
  assert.deepEqual(dimmedOf(state), reference);
});

test("UI-DIM: een gekozen persoon die al op het bord staat dimt nog steeds, en een persoon die is opgepakt niet meer", () => {
  const puzzle = golden("landhuis-6x6");
  const placedState = place(puzzle, initialPlayState(), "Sophie", [1, 2]);
  assert.equal(expectDimming(puzzle, togglePerson(puzzle, placedState, "Sophie"), "gekozen"), 10);
  assert.equal(expectDimming(puzzle, clickCell(puzzle, placedState, [1, 2]), "opgepakt"), 0);
});

test("UI-TICK: de afvinkvakjes in het dossier hangen alleen van de vinkjes af: plaatsen, doorstrepen en kiezen veranderen ze niet", () => {
  const puzzle = golden("landhuis-6x6");
  const ticksOnly = tickClue(puzzle, initialPlayState(), "Lucas", 0, true);
  const checkboxes = (state: PlayState): string[] => [...renderDossier(puzzle, state).matchAll(/<input type="checkbox" class="clue-tick" data-clue-index="(\d+)"( checked)?>/g)].map((match) => `${match[1]}${match[2] ?? ""}`);
  const reference = checkboxes(ticksOnly);
  assert.equal(reference.filter((box) => box.endsWith("checked")).length, 1);
  let state = place(puzzle, ticksOnly, "Sophie", [1, 2]);
  state = clickCell(puzzle, state, [0, 0]);
  state = togglePerson(puzzle, state, "Henk");
  assert.deepEqual(checkboxes(state), reference);
});
