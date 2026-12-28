import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { isOccupiable } from "../model/catalog.js";
import { parsePuzzle, type Cell, type Puzzle } from "../model/puzzle.js";
import { drawnBoard, drawnRoomNames } from "./board-drawing-fixture.js";
import { BOARD_VIEWS, ROOM_PALETTE } from "./board-drawing.js";
import { cellCoordinate, renderBoard } from "./board.js";
import { randomBoard, randomRoomGrid, seededRandom } from "./random-board-fixture.js";
import { OBJECT_NAMES } from "./object-names.js";

/*
 * Het schuine bord bij elke N en elke indeling van kamers (spec UI-VIEW: "dit geldt voor elke N ≥ 2
 * en elke indeling van kamers (R-ROOM-2)"; UI-ROOM, UI-WALL, UI-BLOCK, UI-BOARD). Een orakel uit de
 * spec en de `roomGrid`, losgelaten op borden uit vaste seeds: samenhangende kamers van elke vorm,
 * kamers van één cel, T-kruisingen van muren, meer dan 8 kamers, en bij N tot en met 10.
 */

const GOLDEN = new URL("../../src/fixtures/golden/feest-6x6.puzzle.json", import.meta.url);
const parsed = parsePuzzle(readFileSync(GOLDEN, "utf8"));
assert.ok(parsed.ok);
/** De personen en de rest van een puzzel; de plattegrond gebruikt alleen de rooster-, kamer- en objectvelden. */
const BASE: Puzzle = parsed.value;

const SIZES = [2, 3, 4, 5, 6, 7, 8, 9, 10];
const PER_SIZE = 12;

/** De kamers van een bord als een lijst van cellen in leesvolgorde, per kamer-id. */
function cellsByRoom(puzzle: Puzzle): Map<string, Cell[]> {
  const rooms = new Map<string, Cell[]>();
  for (const [row, line] of puzzle.roomGrid.entries()) {
    for (const [col, id] of line.entries()) rooms.set(id, [...(rooms.get(id) ?? []), [row, col]]);
  }
  return rooms;
}

/** Is de kamer orthogonaal samenhangend (R-ROOM-2)? */
function isConnected(cells: readonly Cell[]): boolean {
  const key = ([r, c]: Cell): string => `${r},${c}`;
  const todo = [cells[0] as Cell];
  const seen = new Set(todo.map(key));
  while (todo.length > 0) {
    const [r, c] = todo.pop() as Cell;
    for (const next of [[r - 1, c], [r + 1, c], [r, c - 1], [r, c + 1]] as Cell[]) {
      if (cells.some(([nr, nc]) => nr === next[0] && nc === next[1]) && !seen.has(key(next))) {
        seen.add(key(next));
        todo.push(next);
      }
    }
  }
  return seen.size === cells.length;
}

test("ALG: de willekeurige borden zijn geldige plattegronden: elke kamer heeft een cel en is samenhangend (R-ROOM-2, R-ROOM-5), en dezelfde seed geeft hetzelfde bord", () => {
  for (const size of SIZES) {
    for (let index = 0; index < PER_SIZE; index++) {
      const puzzle = randomBoard(BASE, 1000 * size + index, size, 2 + (index % 11));
      const rooms = cellsByRoom(puzzle);
      assert.equal(rooms.size, puzzle.rooms.length, `N=${size} #${index}: elke kamer in rooms heeft cellen`);
      for (const [id, cells] of rooms) assert.ok(isConnected(cells), `N=${size} #${index}: kamer ${id} hangt niet samen`);
      assert.deepEqual(randomBoard(BASE, 1000 * size + index, size, 2 + (index % 11)), puzzle);
    }
  }
  assert.notDeepEqual(randomRoomGrid(seededRandom(1), 6, 5), randomRoomGrid(seededRandom(2), 6, 5));
});

test("UI-WALL: op elk bord is de lijn tussen twee buurcellen dik als en alleen als ze in verschillende kamers liggen, anders dun, en staat rond de speelvloer een dikke lijn", () => {
  for (const size of SIZES) {
    for (let index = 0; index < PER_SIZE; index++) {
      const puzzle = randomBoard(BASE, 1000 * size + index, size, 2 + (index % 11));
      const html = renderBoard(puzzle);
      for (const view of BOARD_VIEWS) {
        const drawn = drawnBoard(html, puzzle, view);
        const at = `N=${size} #${index} (${view.name})`;
        assert.ok(drawn.outerWall(), `${at}: de lijn rond het bord`);
        for (let row = 0; row < size; row++) {
          for (let col = 0; col < size; col++) {
            for (const other of [[row - 1, col], [row, col - 1]] as Cell[]) {
              if (other[0] < 0 || other[1] < 0) continue;
              const differs = puzzle.roomGrid[other[0]]?.[other[1]] !== puzzle.roomGrid[row]?.[col];
              assert.equal(drawn.thickBetween(other, [row, col]), differs, `${at}: muur tussen [${other}] en [${row}, ${col}]`);
              if (!differs) assert.ok(drawn.thinBetween(other, [row, col]), `${at}: dunne lijn tussen [${other}] en [${row}, ${col}]`);
            }
          }
        }
      }
    }
  }
});

test("UI-ROOM: op elk bord heeft elke cel de kleur van haar kamer (kamer i krijgt kleur i mod 8), staat elke kamernaam één keer op de eerste cel van zijn kamer in leesvolgorde en loopt hij hooguit over de cellen van zijn kamer rechts ervan", () => {
  for (const size of SIZES) {
    for (let index = 0; index < PER_SIZE; index++) {
      const puzzle = randomBoard(BASE, 1000 * size + index, size, 2 + (index % 11));
      const html = renderBoard(puzzle);
      const at = `N=${size} #${index}`;
      for (const view of BOARD_VIEWS) {
        const drawn = drawnBoard(html, puzzle, view);
        for (let row = 0; row < size; row++) {
          for (let col = 0; col < size; col++) {
            const room = puzzle.rooms.findIndex((candidate) => candidate.id === puzzle.roomGrid[row]?.[col]);
            assert.deepEqual(drawn.floors([row, col]), [`room-color-${room % ROOM_PALETTE.length}`], `${at} (${view.name}): kleur van [${row}, ${col}]`);
          }
        }
      }
      const labels = drawnRoomNames(html, size);
      assert.equal(labels.length, puzzle.rooms.length, `${at}: aantal namen`);
      for (const room of puzzle.rooms) {
        const cells = cellsByRoom(puzzle).get(room.id) as Cell[];
        const label = labels.filter((candidate) => candidate.html === room.name);
        assert.equal(label.length, 1, `${at}: ${room.name} één keer`);
        const [first] = cells;
        assert.deepEqual(label[0]?.cell, first, `${at}: ${room.name} staat op de eerste cel van zijn kamer`);
        let run = 1;
        while ((first?.[1] ?? 0) + run < size && puzzle.roomGrid[first?.[0] ?? 0]?.[(first?.[1] ?? 0) + run] === room.id) run++;
        assert.equal(label[0]?.run, run, `${at}: ${room.name} loopt over ${run} cellen`);
      }
    }
  }
});

test("UI-BOARD: op elk bord heet elke cel 'Rij r, kolom c, kamer', met het object en 'hier kan niemand staan' bij een blokkerend object, en is alleen een blokkerend object gearceerd (UI-BLOCK, UI-COORD)", () => {
  for (const size of SIZES) {
    for (let index = 0; index < PER_SIZE; index++) {
      const puzzle = randomBoard(BASE, 1000 * size + index, size, 2 + (index % 11));
      const html = renderBoard(puzzle);
      const buttons = [...html.matchAll(/<button type="button" class="([^"]*)" data-row="(\d+)" data-col="(\d+)" aria-label="([^"]*)"/g)];
      assert.equal(buttons.length, size * size, `N=${size} #${index}: aantal knoppen`);
      const objectAt = new Map(puzzle.objects.map((object) => [`${object.cells[0]?.[0]},${object.cells[0]?.[1]}`, object.type]));
      const views = BOARD_VIEWS.map((view) => drawnBoard(html, puzzle, view));
      buttons.forEach((button, position) => {
        const [row, col] = [Math.floor(position / size), position % size];
        assert.equal(button[2], String(row));
        assert.equal(button[3], String(col));
        const room = puzzle.rooms.find((candidate) => candidate.id === puzzle.roomGrid[row]?.[col]);
        const type = objectAt.get(`${row},${col}`);
        const blocking = type !== undefined && !isOccupiable(type);
        const expected = [cellCoordinate([row, col]), room?.name, ...(type === undefined ? [] : [OBJECT_NAMES[type]]), ...(blocking ? ["hier kan niemand staan"] : [])].join(", ");
        assert.equal(button[4], expected, `N=${size} #${index}: naam van [${row}, ${col}]`);
        assert.equal((button[1] ?? "").split(" ").includes("blocked"), blocking, `N=${size} #${index}: klasse van [${row}, ${col}]`);
        for (const view of views) assert.equal(view.hatchLines([row, col]) > 0, blocking, `N=${size} #${index}: arcering van [${row}, ${col}]`);
      });
    }
  }
});
