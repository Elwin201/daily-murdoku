import { test } from "node:test";
import assert from "node:assert/strict";
import type { Direction } from "../model/clue.js";
import type { Cell } from "../model/puzzle.js";
import { validatePuzzle } from "../model/validate-puzzle.js";
import { cellCluesPuzzle } from "./cell-clues-fixture.js";
import { isBeside, isRoomCorner, objectTypeAt, orthNeighbours, roomAt, stepsInDirection } from "./geometry.js";

// De plattegrond staat getekend in cell-clues-fixture.ts.
const puzzle = cellCluesPuzzle();

test("ALG: de fixture voor naast en hoek is een structureel geldige puzzel", () => {
  assert.deepEqual(validatePuzzle(puzzle), []);
});

// ---------------------------------------------------------------------------
// §4.1 room(p) en object(cel): de bouwstenen van C-ROOM en C-ON
// ---------------------------------------------------------------------------

test("C-ROOM: roomAt geeft het kamer-id van een cel", () => {
  assert.equal(roomAt(puzzle, [0, 0]), "keuken");
  assert.equal(roomAt(puzzle, [2, 2]), "washok");
  assert.equal(roomAt(puzzle, [2, 3]), "hal");
  assert.equal(roomAt(puzzle, [5, 5]), "woonkamer");
});

test("C-ROOM: roomAt leest roomGrid[r][c], niet roomGrid[c][r]", () => {
  assert.equal(roomAt(puzzle, [3, 0]), "serre");
  assert.equal(roomAt(puzzle, [0, 3]), "hal");
});

test("C-ROOM: een cel buiten het raster heeft geen kamer", () => {
  for (const cell of [[-1, 0], [0, -1], [6, 0], [0, 6]] satisfies Cell[]) {
    assert.equal(roomAt(puzzle, cell), undefined, `cel ${JSON.stringify(cell)}`);
  }
});

test("C-ON: objectTypeAt geeft het type van het object in een cel", () => {
  assert.equal(objectTypeAt(puzzle, [3, 2]), "armchair");
  assert.equal(objectTypeAt(puzzle, [4, 3]), "chair");
  assert.equal(objectTypeAt(puzzle, [2, 2]), "plant");
});

test("C-ON: objectTypeAt kent elke cel van een object van 2 cellen (R-OBJ-3)", () => {
  assert.equal(objectTypeAt(puzzle, [0, 1]), "table");
  assert.equal(objectTypeAt(puzzle, [0, 2]), "table");
});

test("C-ON: een lege cel en een cel buiten het raster hebben geen object", () => {
  assert.equal(objectTypeAt(puzzle, [0, 0]), undefined);
  assert.equal(objectTypeAt(puzzle, [2, 3]), undefined, "[2,3] is leeg; het object staat op [3,2]");
  assert.equal(objectTypeAt(puzzle, [-1, 0]), undefined);
});

test("C-BESIDE: orthNeighbours geeft de cellen boven, onder, links en rechts, ook buiten het raster", () => {
  assert.deepEqual(orthNeighbours([0, 3]), [
    [-1, 3],
    [1, 3],
    [0, 2],
    [0, 4],
  ]);
});

// ---------------------------------------------------------------------------
// §4.1 naast: orthogonale buur én dezelfde kamer
// ---------------------------------------------------------------------------

const besideCases: Array<{ relation: string; a: Cell; b: Cell; expected: boolean }> = [
  { relation: "b is de rechterbuur van a in dezelfde kamer", a: [0, 0], b: [0, 1], expected: true },
  { relation: "b is de onderbuur van a in dezelfde kamer", a: [0, 0], b: [1, 0], expected: true },
  { relation: "b is de linkerbuur van a in dezelfde kamer", a: [4, 3], b: [4, 2], expected: true },
  { relation: "b is de bovenbuur van a in dezelfde kamer", a: [4, 3], b: [3, 3], expected: true },
  { relation: "b is de onderbuur van a achter een muur (keuken, woonkamer)", a: [2, 1], b: [3, 1], expected: false },
  { relation: "b is de rechterbuur van a achter een muur (keuken, hal)", a: [1, 2], b: [1, 3], expected: false },
  { relation: "b is een diagonale buur van a in dezelfde kamer", a: [0, 0], b: [1, 1], expected: false },
  { relation: "b is een diagonale buur van a in een andere kamer", a: [1, 1], b: [2, 2], expected: false },
  { relation: "b is a zelf", a: [1, 1], b: [1, 1], expected: false },
  { relation: "b ligt twee cellen verder in dezelfde rij en kamer", a: [1, 0], b: [1, 2], expected: false },
  { relation: "a is [0,0] en b ligt boven het raster", a: [0, 0], b: [-1, 0], expected: false },
  { relation: "a is [0,0] en b ligt links van het raster", a: [0, 0], b: [0, -1], expected: false },
  { relation: "a is [5,5] en b ligt onder het raster", a: [5, 5], b: [6, 5], expected: false },
  { relation: "a is [5,5] en b ligt rechts van het raster", a: [5, 5], b: [5, 6], expected: false },
];

for (const { relation, a, b, expected } of besideCases) {
  test(`C-BESIDE: ${relation}: b ligt ${expected ? "wel" : "niet"} naast a`, () => {
    assert.equal(isBeside(puzzle, a, b), expected);
  });
}

test("C-BESIDE: een cel aan het eind van een rij ligt niet naast het begin van de volgende rij", () => {
  // [3,5] en [4,0] zijn buren als je het raster als één lange rij leest.
  assert.equal(isBeside(puzzle, [3, 5], [4, 0]), false);
  assert.equal(isBeside(puzzle, [3, 5], [3, 6]), false);
});

test("C-BESIDE: een cel buiten het raster ligt nergens naast, ook niet naast een buurcel buiten het raster", () => {
  assert.equal(isBeside(puzzle, [-1, 0], [0, 0]), false, "a buiten het raster, b erbinnen");
  assert.equal(isBeside(puzzle, [-1, 0], [-1, 1]), false, "a en b allebei boven het raster");
  assert.equal(isBeside(puzzle, [2, 6], [3, 6]), false, "a en b allebei rechts van het raster");
});

test("C-BESIDE: naast is symmetrisch voor elk paar cellen van het raster", () => {
  const cells: Cell[] = [];
  for (let r = 0; r < puzzle.size; r++) {
    for (let c = 0; c < puzzle.size; c++) {
      cells.push([r, c]);
    }
  }
  for (const a of cells) {
    for (const b of cells) {
      assert.equal(isBeside(puzzle, a, b), isBeside(puzzle, b, a), `${JSON.stringify(a)} en ${JSON.stringify(b)}`);
    }
  }
});

// ---------------------------------------------------------------------------
// §4.1 hoek van een kamer (besluit V18)
// ---------------------------------------------------------------------------

const cornerCases: Array<{ situation: string; cell: Cell; expected: boolean }> = [
  { situation: "een cel op de hoek van het raster", cell: [0, 0], expected: true },
  { situation: "een cel met links en boven een muur en verder buren in de kamer", cell: [3, 1], expected: true },
  { situation: "een cel met links de rasterrand en onder een muur", cell: [2, 0], expected: true },
  { situation: "een cel met alleen links en rechts een muur (midden van een verticale gang)", cell: [1, 3], expected: false },
  { situation: "een cel met alleen links de rasterrand en rechts een muur (midden van een gang langs de rand)", cell: [4, 0], expected: false },
  { situation: "een cel met links, rechts en onder een muur (doodlopend eind van een gang)", cell: [2, 3], expected: true },
  { situation: "de enige cel van een kamer", cell: [2, 2], expected: true },
  { situation: "een cel die alleen diagonaal aan een andere kamer grenst (binnenhoek van een L)", cell: [1, 1], expected: false },
  { situation: "een cel zonder muur naast een blokkerend object", cell: [4, 3], expected: false },
  { situation: "een cel met alleen boven een muur (midden langs een muur)", cell: [3, 2], expected: false },
  { situation: "een cel met alleen rechts de rasterrand", cell: [1, 5], expected: false },
  { situation: "een cel met alleen boven de rasterrand", cell: [0, 1], expected: false },
];

for (const { situation, cell, expected } of cornerCases) {
  test(`C-ROOM-CORNER: ${situation} is ${expected ? "wel" : "geen"} hoek van haar kamer`, () => {
    assert.equal(isRoomCorner(puzzle, cell), expected);
  });
}

test("C-ROOM-CORNER: de hoeken van het hele bord zijn precies de verwachte cellen", () => {
  const expected = [
    "X.XXXX", // r0: [0,1] heeft alleen de rand boven
    "..X...", // r1: [1,2] heeft rechts de hal en onder het washok
    "XXXXXX", // r2: elke cel heeft onder een muur en opzij een muur of de rand
    "XX...X", // r3: [3,2] t/m [3,4] hebben alleen boven een muur
    "......", // r4
    "XX...X", // r5: [5,1] heeft links de serre
  ];
  const actual = expected.map((row, r) =>
    [...row].map((_, c) => (isRoomCorner(puzzle, [r, c]) ? "X" : ".")).join(""),
  );
  assert.deepEqual(actual, expected);
});

test("C-ROOM-CORNER: een cel buiten het raster is geen hoek, zonder fout", () => {
  for (const cell of [[-1, 0], [0, -1], [6, 5], [5, 6]] satisfies Cell[]) {
    assert.equal(isRoomCorner(puzzle, cell), false, `cel ${JSON.stringify(cell)}`);
  }
});

// ---------------------------------------------------------------------------
// §4.1 boven, onder, links en rechts (besluit V3): de bouwsteen van C-DIR en C-OFFSET
// ---------------------------------------------------------------------------

const directionCases: Array<{ a: Cell; b: Cell; direction: Direction; steps: number }> = [
  // a [1,4] en b [3,0]: a ligt 2 rijen boven b en 4 kolommen rechts van b.
  { a: [1, 4], b: [3, 0], direction: "boven", steps: 2 },
  { a: [1, 4], b: [3, 0], direction: "onder", steps: -2 },
  { a: [1, 4], b: [3, 0], direction: "links", steps: -4 },
  { a: [1, 4], b: [3, 0], direction: "rechts", steps: 4 },
  // Omgekeerd: a [3,0] en b [1,4].
  { a: [3, 0], b: [1, 4], direction: "boven", steps: -2 },
  { a: [3, 0], b: [1, 4], direction: "onder", steps: 2 },
  { a: [3, 0], b: [1, 4], direction: "links", steps: 4 },
  { a: [3, 0], b: [1, 4], direction: "rechts", steps: -4 },
];

for (const { a, b, direction, steps } of directionCases) {
  test(`C-DIR: cel [${a}] ligt ${steps} rijen of kolommen ${direction} cel [${b}]`, () => {
    assert.equal(stepsInDirection(direction, a, b), steps);
  });
}

test("C-DIR: boven en onder tellen alleen rijen, links en rechts alleen kolommen (besluit V3)", () => {
  for (let col = 0; col < 6; col++) {
    assert.equal(stepsInDirection("boven", [0, col], [5, 2]), 5, `boven, kolom ${col}`);
    assert.equal(stepsInDirection("onder", [5, col], [0, 2]), 5, `onder, kolom ${col}`);
  }
  for (let row = 0; row < 6; row++) {
    assert.equal(stepsInDirection("links", [row, 0], [2, 5]), 5, `links, rij ${row}`);
    assert.equal(stepsInDirection("rechts", [row, 5], [2, 0]), 5, `rechts, rij ${row}`);
  }
});

test("C-DIR: twee cellen in dezelfde rij liggen 0 rijen boven en onder elkaar, in dezelfde kolom 0 kolommen links en rechts", () => {
  assert.equal(stepsInDirection("boven", [2, 0], [2, 5]), 0);
  assert.equal(stepsInDirection("onder", [2, 0], [2, 5]), 0);
  assert.equal(stepsInDirection("links", [0, 3], [5, 3]), 0);
  assert.equal(stepsInDirection("rechts", [0, 3], [5, 3]), 0);
});
