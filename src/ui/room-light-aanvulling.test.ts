import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { parsePuzzle, type Puzzle } from "../model/puzzle.js";
import { BOARD_VIEWS } from "./board-drawing.js";
import { roomLightPaths, roomSides } from "./room-light.js";

/*
 * Aanvulling op room-light.test.ts (story #205; spec UI-LIGHT, besluit V92): zijden die een tester met de hand uit de
 * plattegrond heeft afgeleid, voor een kamer in een holte van een andere kamer, een kamer van één cel en een kamer
 * die een andere omsluit.
 */

const VILLA: Puzzle = (() => {
  const parsed = parsePuzzle(readFileSync(new URL("../../src/fixtures/golden/villa-6x6.puzzle.json", import.meta.url), "utf8"));
  assert.ok(parsed.ok);
  return parsed.value;
})();

/** Een zijde van een cel, als "x0,y0 x1,y1" in cellen: x langs de kolommen, y langs de rijen. */
const horizontal = (row: number, col: number): string => `${col},${row} ${col + 1},${row}`;
const vertical = (row: number, col: number): string => `${col},${row} ${col},${row + 1}`;

const sidesOf = (puzzle: Puzzle, id: string): string[] => roomSides(puzzle, id).map(([x0, y0, x1, y1]) => `${x0},${y0} ${x1},${y1}`).sort();

/** Een bord van `grid` (kamer-id per cel); alleen `roomGrid` en `size` doen mee. */
const board = (...grid: string[]): Puzzle => ({ ...VILLA, size: grid.length, roomGrid: grid.map((line) => [...line]) });

test("UI-LIGHT: de Hal van villa-6x6 ligt in een holte van de Balzaal en heeft 8 zijden: de vier om haar blok en de linkerrand van het bord (UI-WALL)", () => {
  const hall = [horizontal(1, 0), horizontal(1, 1), horizontal(3, 0), horizontal(3, 1), vertical(1, 0), vertical(2, 0), vertical(1, 2), vertical(2, 2)];
  assert.deepEqual(sidesOf(VILLA, "hal"), hall.sort());
  // Een muur hoort bij de kamers aan allebei de kanten: de Hal deelt alles behalve de linkerrand met de Balzaal.
  const ballroom = new Set(sidesOf(VILLA, "balzaal"));
  assert.deepEqual(hall.filter((side) => ballroom.has(side)).sort(), hall.filter((side) => side !== vertical(1, 0) && side !== vertical(2, 0)).sort());
});

test("UI-LIGHT: een kamer van één cel heeft vier zijden, en de kamer eromheen heeft die vier erbij naast de zijden van de rand van het bord", () => {
  const ring = board("aaa", "aba", "aaa");
  const inner = [horizontal(1, 1), horizontal(2, 1), vertical(1, 1), vertical(1, 2)];
  assert.deepEqual(sidesOf(ring, "b"), inner.sort());
  const outer = [0, 1, 2].flatMap((at) => [horizontal(0, at), horizontal(3, at), vertical(at, 0), vertical(at, 3)]);
  assert.equal(sidesOf(ring, "a").length, 16);
  assert.deepEqual(sidesOf(ring, "a"), [...outer, ...inner].sort());
});

test("UI-LIGHT: een kamer van één cel in de hoek van het bord heeft twee zijden langs de rand en twee langs een muur, en de andere kamer krijgt de twee muren erbij", () => {
  const corner = board("cbb", "bbb", "bbb");
  assert.deepEqual(sidesOf(corner, "c"), [horizontal(0, 0), vertical(0, 0), horizontal(1, 0), vertical(0, 1)].sort());
  assert.equal(sidesOf(corner, "b").length, 12);
  assert.ok(sidesOf(corner, "b").includes(horizontal(1, 0)) && sidesOf(corner, "b").includes(vertical(0, 1)));
});

test("UI-LIGHT: een kamer met een gat (U-vorm) krijgt ook de zijden langs de binnenhoek, en de kamer in het gat heeft er vier van dezelfde", () => {
  const u = board("aaaa", "abba", "abba", "aaaa");
  assert.equal(sidesOf(u, "a").length, 16 + 8);
  assert.equal(sidesOf(u, "b").length, 8);
  assert.deepEqual(sidesOf(u, "b").filter((side) => sidesOf(u, "a").includes(side)), sidesOf(u, "b"));
});

test("ALG: de zijden en het licht van een kamer wijzigen het bord niet en zijn bij dezelfde invoer altijd gelijk", () => {
  const before = JSON.stringify(VILLA);
  for (const { id } of VILLA.rooms) {
    assert.deepEqual(roomSides(VILLA, id), roomSides(VILLA, id));
    for (const view of BOARD_VIEWS) assert.deepEqual(roomLightPaths(VILLA, id, view), roomLightPaths(VILLA, id, view));
  }
  assert.equal(JSON.stringify(VILLA), before);
});
