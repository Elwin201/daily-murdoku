import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { generateBoard } from "../generator/generate-board.js";
import { parsePuzzle, type Cell, type Puzzle } from "../model/puzzle.js";
import { renderBoard, renderCells } from "./board.js";
import { initialPlayState, type PlayState } from "./play-state.js";

/*
 * Het bord tijdens het spelen (story #178; spec UI-ICON, UI-BOARD, UI-FONTS): de browser tekent na
 * elke stap alleen de cellen opnieuw (`renderCells`), en de tekening met de meubels blijft staan.
 * Dat gaat alleen goed als die tekening nergens van de speltoestand afhangt en de cellen geen meubel
 * bevatten. De tests hieronder meten dat op elk golden bord en op borden van de generator, met een
 * vaste seed voor de toestanden.
 */

const GOLDEN = new URL("../../src/fixtures/golden/", import.meta.url);

function goldenBoards(): Array<[string, Puzzle]> {
  return readdirSync(GOLDEN)
    .filter((file) => file.endsWith(".puzzle.json"))
    .sort()
    .map((file) => {
      const parsed = parsePuzzle(readFileSync(new URL(file, GOLDEN), "utf8"));
      assert.ok(parsed.ok, file);
      return [file.replace(".puzzle.json", ""), parsed.value];
    });
}

function generatedBoards(count: number): Array<[string, Puzzle]> {
  return Array.from({ length: count }, (_, index): [string, Puzzle] => [`meubels:${index}`, generateBoard(`meubels:${index}`, { size: 6 }).puzzle]);
}

/** Een vaste rij getallen tussen 0 en 1 (mulberry32): dezelfde toestanden bij elke run. */
function random(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let value = Math.imul(state ^ (state >>> 15), 1 | state);
    value = (value + Math.imul(value ^ (value >>> 7), 61 | value)) ^ value;
    return ((value ^ (value >>> 14)) >>> 0) / 4294967296;
  };
}

/** Een toestand met een deel van de personen op willekeurige cellen en een paar doorstrepingen; ze hoeft niet geldig te zijn. */
function someState(puzzle: Puzzle, next: () => number): PlayState {
  const cell = (): Cell => [Math.floor(next() * puzzle.size), Math.floor(next() * puzzle.size)];
  const placements = new Map<string, Cell>();
  for (const person of puzzle.persons) if (next() < 0.7) placements.set(person.name, cell());
  const crossed = new Set<string>();
  for (let index = 0; index < 4; index++) crossed.add(cell().join(","));
  return { ...initialPlayState(), placements, crossed };
}

test("UI-ICON: de tekening met de meubels hangt niet af van de speltoestand: de rest van het bord is met en zonder toestand gelijk, en de cellen bevatten geen meubel", () => {
  const boards = [...goldenBoards(), ...generatedBoards(25)];
  const next = random(178);
  for (const [name, puzzle] of boards) {
    const [bare, cellsBare] = [renderBoard(puzzle), renderCells(puzzle)];
    assert.ok(bare.includes(cellsBare), `${name}: renderBoard bevat renderCells`);
    for (let round = 0; round < 3; round++) {
      const state = someState(puzzle, next);
      const stopAt: Cell = [Math.floor(next() * puzzle.size), Math.floor(next() * puzzle.size)];
      const [played, cellsPlayed] = [renderBoard(puzzle, state, stopAt), renderCells(puzzle, state, stopAt)];
      assert.ok(played.includes(cellsPlayed), `${name}: renderBoard bevat renderCells`);
      assert.equal(played.replace(cellsPlayed, ""), bare.replace(cellsBare, ""), `${name}: alles buiten de cellen is gelijk`);
      assert.doesNotMatch(cellsPlayed, /data-furniture|<svg class="board-drawing|<g class="furniture|<path class="(hatch|walls|lines)/, `${name}: de cellen bevatten geen tekening`);
      // Het enige in een cel buiten haar eigen naam is een fiche en een kruis: geen tekening.
      assert.equal((cellsPlayed.match(/<button /g) ?? []).length, puzzle.size * puzzle.size, `${name}: aantal cellen`);
    }
  }
});

test("UI-FONTS, ALG: een bord van de generator is, met de tekening in beide beelden, hoogstens 200 kB HTML (1000 bytes per kB); de cellen met zes fiches zijn er hoogstens 30 kB van", () => {
  const next = random(2026);
  let largest = 0;
  for (const [name, puzzle] of [...goldenBoards(), ...generatedBoards(150)]) {
    const state = someState(puzzle, next);
    const bytes = Buffer.byteLength(renderBoard(puzzle, state));
    largest = Math.max(largest, bytes);
    assert.ok(bytes <= 200_000, `${name}: ${bytes} bytes`);
    // De cellen veranderen per stap; ze zijn klein, want de browser tekent ze na elke klik opnieuw.
    const cells = Buffer.byteLength(renderCells(puzzle, state));
    assert.ok(cells <= 30_000, `${name}: ${cells} bytes voor de cellen`);
  }
  // Het meet iets: de grootste is een echt bord met meubels.
  assert.ok(largest > 50_000, `${largest} bytes`);
});
