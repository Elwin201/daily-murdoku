import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { parsePuzzle, type Cell, type Puzzle } from "../model/puzzle.js";
import { cellCoordinate } from "./board.js";
import { arrowTarget } from "./board-keys.js";
import { clickCell, initialPlayState, togglePerson, type PlayState } from "./play-state.js";

/*
 * Aanvulling op board-keys.test.ts (story F7): de pijltjes over élke cel van borden van
 * verschillende grootte (UI-KEYS, R-GRID-2), en de aankondigingen van plaatsen, verplaatsen,
 * oppakken en opnieuw plaatsen op dezelfde cel (UI-ANNOUNCE, UI-PLACE, UI-COORD).
 */

const GOLDEN_DIR = new URL("../../src/fixtures/golden/", import.meta.url);

function golden(name: string): Puzzle {
  const parsed = parsePuzzle(readFileSync(new URL(`${name}.puzzle.json`, GOLDEN_DIR), "utf8"));
  assert.ok(parsed.ok, `golden fixture ${name} is niet in te lezen`);
  return parsed.value;
}

// --- UI-KEYS: de pijltjes over het hele bord --------------------------------------------------

const DIRECTIONS: Array<{ key: string; dRow: number; dCol: number }> = [
  { key: "ArrowUp", dRow: -1, dCol: 0 },
  { key: "ArrowDown", dRow: 1, dCol: 0 },
  { key: "ArrowLeft", dRow: 0, dCol: -1 },
  { key: "ArrowRight", dRow: 0, dCol: 1 },
];

for (const size of [2, 4, 6, 9]) {
  test(`UI-KEYS: op een bord van ${size} × ${size} gaat elk pijltje op elke cel één cel verder in zijn richting, en blijft aan de rand staan (geen omwikkelen)`, () => {
    for (let row = 0; row < size; row++) {
      for (let col = 0; col < size; col++) {
        for (const { key, dRow, dCol } of DIRECTIONS) {
          const wantRow = row + dRow;
          const wantCol = col + dCol;
          const inside = wantRow >= 0 && wantRow < size && wantCol >= 0 && wantCol < size;
          const expected: Cell = inside ? [wantRow, wantCol] : [row, col];
          assert.deepEqual(arrowTarget([row, col], key, size), expected, `${key} vanaf [${row}, ${col}]`);
        }
      }
    }
  });
}

test("UI-KEYS: rechts en dan omlaag vanaf [0, 0] komt op [1, 1], en vier keer rechts op een bord van 4 × 4 blijft op kolom 3", () => {
  const afterRight = arrowTarget([0, 0], "ArrowRight", 6);
  assert.ok(afterRight);
  assert.deepEqual(arrowTarget(afterRight, "ArrowDown", 6), [1, 1]);
  let at: Cell = [2, 0];
  for (let n = 0; n < 4; n++) {
    const next = arrowTarget(at, "ArrowRight", 4);
    assert.ok(next);
    at = next;
  }
  assert.deepEqual(at, [2, 3]);
});

test("UI-KEYS: een toets die geen pijltje is, een pijltje met andere hoofdletters of een lege toets verplaatst de focus niet", () => {
  for (const key of ["arrowup", "ARROWDOWN", "Up", "Left", "", "ArrowUp ", "constructor", "toString", "__proto__"]) {
    assert.equal(arrowTarget([2, 2], key, 6), undefined, JSON.stringify(key));
  }
});

// --- UI-ANNOUNCE, UI-PLACE, UI-COORD ----------------------------------------------------------

function place(puzzle: Puzzle, state: PlayState, name: string, cell: Cell): PlayState {
  return clickCell(puzzle, togglePerson(puzzle, state, name), cell);
}

/** De cellen uit de oplossing van feest-6x6: allemaal bezetbaar, en bijna allemaal niet-symmetrisch (rij ≠ kolom). */
const FEEST_CELLS: Array<[string, Cell]> = [
  ["Koen", [0, 3]],
  ["Tess", [2, 5]],
  ["Eva", [3, 0]],
  ["Joost", [5, 2]],
];

for (const [name, cell] of FEEST_CELLS) {
  test(`UI-ANNOUNCE: ${name} plaatsen op [${cell.join(", ")}] noemt de volledige naam en "${cellCoordinate(cell)}" in de aankondiging, en geeft geen melding (V72)`, () => {
    const puzzle = golden("feest-6x6");
    const after = place(puzzle, initialPlayState(), name, cell);
    assert.ok(after.announcement?.includes(name), after.announcement ?? "geen aankondiging");
    assert.ok(after.announcement?.includes(cellCoordinate(cell)), after.announcement ?? "geen aankondiging");
    assert.equal(after.message, null);
  });

  test(`UI-ANNOUNCE: ${name} oppakken van [${cell.join(", ")}] noemt de volledige naam en de cel waar hij stond ("${cellCoordinate(cell)}"), en geeft geen melding`, () => {
    const puzzle = golden("feest-6x6");
    const placed = place(puzzle, initialPlayState(), name, cell);
    const pickedUp = clickCell(puzzle, placed, cell);
    assert.equal(pickedUp.selected, name);
    assert.equal(pickedUp.placements.has(name), false);
    assert.ok(pickedUp.announcement?.includes(name), pickedUp.announcement ?? "geen aankondiging");
    assert.ok(pickedUp.announcement?.includes(cellCoordinate(cell)), pickedUp.announcement ?? "geen aankondiging");
    assert.equal(pickedUp.message, null);
  });
}

test("UI-ANNOUNCE: verplaatsen noemt de persoon en zijn nieuwe cel, en de persoon staat alleen daar", () => {
  const puzzle = golden("feest-6x6");
  const first = place(puzzle, initialPlayState(), "Femke", [1, 1]);
  const moved = place(puzzle, first, "Femke", [2, 5]);
  assert.deepEqual([...moved.placements], [["Femke", [2, 5]]]);
  assert.ok(moved.announcement?.includes("Femke"), moved.announcement ?? "geen aankondiging");
  assert.ok(moved.announcement?.includes("Rij 3, kolom 6"), moved.announcement ?? "geen aankondiging");
  assert.equal(moved.message, null);
});

test("UI-PLACE: (besluit PO bij F7) een gekozen persoon op de cel waar hij al staat is gewoon plaatsen: hij blijft staan, niemand is gekozen, en de plaatsing wordt opnieuw aangekondigd", () => {
  const puzzle = golden("feest-6x6");
  const first = place(puzzle, initialPlayState(), "Femke", [1, 1]);
  const again = place(puzzle, first, "Femke", [1, 1]);
  assert.deepEqual([...again.placements], [["Femke", [1, 1]]]);
  assert.equal(again.selected, null);
  assert.equal(again.message, null);
  assert.ok(again.announcement?.includes("Femke"), again.announcement ?? "geen aankondiging");
  assert.ok(again.announcement?.includes("Rij 2, kolom 2"), again.announcement ?? "geen aankondiging");
  assert.notEqual(again, first, "een nieuwe toestand, zodat de pagina de aankondiging opnieuw zet");
});

test("UI-ANNOUNCE: verdringen noemt de nieuwe persoon, de cel en de persoon die van het bord gaat", () => {
  const puzzle = golden("feest-6x6");
  const first = place(puzzle, initialPlayState(), "Femke", [3, 0]);
  const displaced = place(puzzle, first, "Koen", [3, 0]);
  assert.deepEqual([...displaced.placements], [["Koen", [3, 0]]]);
  for (const text of ["Koen", "Rij 4, kolom 1", "Femke"]) {
    assert.ok(displaced.announcement?.includes(text), `${displaced.announcement} bevat niet ${text}`);
  }
  assert.equal(displaced.message, null);
});
