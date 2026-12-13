import { test } from "node:test";
import assert from "node:assert/strict";
import { OBJECT_CATALOG } from "../model/catalog.js";
import type { Cell, PuzzleObject } from "../model/puzzle.js";
import { validatePuzzle } from "../model/validate-puzzle.js";
import { HOUSE_MAP, allCells, boardFromMap, housePuzzle } from "./board-fixture.js";
import { isBeside, isRoomCorner, objectTypeAt, roomAt } from "./geometry.js";

/*
 * Aanvullende tests voor "naast" en "hoek van een kamer" (§4.1, besluit V18) op andere
 * borden dan de fixture van geometry.test.ts. Plattegronden staan als tekst, één letter
 * per kamer. Elke hoekkaart is met de hand nagelopen tegen §4.1: een cel is een hoek als
 * boven of onder én links of rechts een muur of de rasterrand ligt (X = hoek).
 */

// ---------------------------------------------------------------------------
// Borden en hoekkaarten
// ---------------------------------------------------------------------------

interface Board {
  name: string;
  map: string[];
  corners: string[];
}

const boards: Board[] = [
  {
    name: "het huis (6×6, een gang van één cel breed, een serre en een garage langs de onderrand)",
    map: HOUSE_MAP,
    corners: ["X.XX.X", "X.XX..", "X..XX.", "......", "X..XX.", "XXX.XX"],
  },
  {
    name: "een dikke L van 4×4 (binnenhoek op [2,1])",
    map: ["AABB", "AABB", "AAAA", "AAAA"],
    corners: ["XXXX", "..XX", "...X", "X..X"],
  },
  {
    name: "5×5 met een gang en een kamer van één cel",
    map: ["AAVBB", "AAVBB", "AAVBB", "AAVSB", "AAAAB"],
    corners: ["XXXXX", ".....", "...X.", "..XX.", "X..XX"],
  },
  {
    name: "3×3 met een kamer van drie cellen in een L",
    map: ["AAB", "BAB", "BBB"],
    corners: ["XXX", "XX.", "X.X"],
  },
  {
    name: "3×3 met één muur rechtsonder",
    map: ["AAA", "AAA", "AAB"],
    corners: ["X.X", "..X", "XXX"],
  },
  {
    name: "6×6 met één kamer (een rij loopt door in de volgende rij)",
    map: ["AAAAAA", "AAAAAA", "AAAAAA", "AAAAAA", "AAAAAA", "AAAAAA"],
    corners: ["X....X", "......", "......", "......", "......", "X....X"],
  },
  {
    name: "3×3 met één kamer",
    map: ["AAA", "AAA", "AAA"],
    corners: ["X.X", "...", "X.X"],
  },
  {
    name: "2×2 met twee kolomkamers",
    map: ["AB", "AB"],
    corners: ["XX", "XX"],
  },
];

function cornerMap(puzzle: ReturnType<typeof boardFromMap>): string[] {
  return puzzle.roomGrid.map((row, r) => row.map((_, c) => (isRoomCorner(puzzle, [r, c]) ? "X" : ".")).join(""));
}

test("ALG: het huis is een structureel geldige puzzel met een geldige oplossing", () => {
  assert.deepEqual(validatePuzzle(housePuzzle()), []);
});

for (const { name, map, corners } of boards) {
  test(`C-ROOM-CORNER: de hoeken van ${name} zijn precies de verwachte cellen`, () => {
    assert.deepEqual(cornerMap(boardFromMap(map)), corners);
  });
}

test("C-ROOM-CORNER: het huis uit de JSON-fixture heeft dezelfde hoeken als zijn plattegrond", () => {
  const puzzle = housePuzzle();
  assert.deepEqual(cornerMap(puzzle), boards[0]?.corners);
});

test("C-ROOM-CORNER: een gang van één cel breed heeft alleen de uiteinden als hoek", () => {
  // De hal (kolom 4, rij 2 tot en met 4): links en rechts altijd een muur, boven en onder alleen aan de uiteinden.
  const puzzle = housePuzzle();
  assert.equal(isRoomCorner(puzzle, [2, 4]), true, "bovenste cel: muur boven, links en rechts");
  assert.equal(isRoomCorner(puzzle, [3, 4]), false, "midden: wel links en rechts een muur, maar niet boven of onder");
  assert.equal(isRoomCorner(puzzle, [4, 4]), true, "onderste cel: muur onder, links en rechts");
});

test("C-ROOM-CORNER: een kamer langs de rasterrand: de rand telt als muur", () => {
  // [5,3] in de garage heeft links en rechts garage: onder de rand, maar geen muur opzij.
  const puzzle = housePuzzle();
  assert.equal(isRoomCorner(puzzle, [5, 3]), false);
  // [5,2]: onder de rand en links een muur (serre).
  assert.equal(isRoomCorner(puzzle, [5, 2]), true);
});

test("C-ROOM-CORNER: een kamer van één cel op het bord is een hoek, ook zonder rasterrand", () => {
  const puzzle = boardFromMap(["AAA", "ABA", "AAA"]);
  assert.equal(isRoomCorner(puzzle, [1, 1]), true);
});

test("C-ROOM-CORNER: objecten zijn geen muur: een kaart met objecten op elke cel is dezelfde kaart", () => {
  // Beurtelings een blokkerend en een bezetbaar object op de cellen, zodat elke cel een object heeft.
  for (const { name, map, corners } of boards) {
    const objects: PuzzleObject[] = allCells(map.length).map(([r, c], i) => ({
      type: i % 2 === 0 ? "table" : "chair",
      cells: [[r, c]],
    }));
    assert.deepEqual(cornerMap(boardFromMap(map, objects)), corners, name);
  }
});

test("C-ROOM-CORNER: een groot object over meerdere cellen maakt van een middencel geen hoek", () => {
  const puzzle = boardFromMap(
    ["AAA", "AAA", "AAA"],
    [{ type: "table", cells: [[0, 1], [1, 1], [2, 1]] }],
  );
  assert.deepEqual(cornerMap(puzzle), ["X.X", "...", "X.X"]);
});

// De hoeken hangen niet aan een richting: draaien of spiegelen van het bord draait of spiegelt de kaart mee.
type Grid = string[];
const transpose = (g: Grid): Grid => (g[0] ?? "").split("").map((_, c) => g.map((row) => row[c]).join(""));
const mirror = (g: Grid): Grid => g.map((row) => [...row].reverse().join(""));
const flip = (g: Grid): Grid => [...g].reverse();
const symmetries: Array<[string, (g: Grid) => Grid]> = [
  ["identiteit", (g) => g],
  ["spiegelen links-rechts", mirror],
  ["spiegelen boven-onder", flip],
  ["transponeren", transpose],
  ["transponeren en spiegelen links-rechts", (g) => mirror(transpose(g))],
  ["transponeren en spiegelen boven-onder", (g) => flip(transpose(g))],
  ["180 graden draaien", (g) => flip(mirror(g))],
  ["transponeren en 180 graden draaien", (g) => flip(mirror(transpose(g)))],
];

for (const { name, map, corners } of boards) {
  for (const [symmetry, transform] of symmetries) {
    test(`ALG: de hoekkaart van ${name} draait mee bij ${symmetry}`, () => {
      assert.deepEqual(cornerMap(boardFromMap(transform(map))), transform(corners));
    });
  }
}

// ---------------------------------------------------------------------------
// Naast: orthogonaal én dezelfde kamer, op meer borden
// ---------------------------------------------------------------------------

/** Een onafhankelijk orakel uit de plattegrond: orthogonale buur binnen het raster, zelfde kamerletter. */
function besideOracle(map: string[], a: Cell, b: Cell): boolean {
  const roomA = map[a[0]]?.[a[1]];
  const roomB = map[b[0]]?.[b[1]];
  const distance = Math.abs(a[0] - b[0]) + Math.abs(a[1] - b[1]);
  return distance === 1 && roomA !== undefined && roomA === roomB;
}

for (const { name, map } of boards) {
  test(`C-BESIDE: op ${name} geeft isBeside voor elk paar cellen het antwoord van §4.1`, () => {
    const puzzle = boardFromMap(map);
    const cells = allCells(map.length);
    let beside = 0;
    for (const a of cells) {
      for (const b of cells) {
        const expected = besideOracle(map, a, b);
        beside += expected ? 1 : 0;
        assert.equal(isBeside(puzzle, a, b), expected, `${JSON.stringify(a)} en ${JSON.stringify(b)}`);
      }
    }
    assert.ok(beside > 0, "het bord heeft minstens één paar dat naast elkaar ligt");
  });
}

test("C-BESIDE: ook voor cellen buiten het raster geeft isBeside nooit true, ook niet in een randrij van een bord", () => {
  const puzzle = boardFromMap(["AAA", "AAA", "AAA"]);
  const outside: Cell[] = [];
  for (let r = -1; r <= 3; r++) {
    for (let c = -1; c <= 3; c++) {
      if (r < 0 || r > 2 || c < 0 || c > 2) {
        outside.push([r, c]);
      }
    }
  }
  for (const a of outside) {
    for (const b of [...outside, ...allCells(3)]) {
      assert.equal(isBeside(puzzle, a, b), false, `${JSON.stringify(a)} en ${JSON.stringify(b)}`);
      assert.equal(isBeside(puzzle, b, a), false, `${JSON.stringify(b)} en ${JSON.stringify(a)}`);
    }
  }
});

const smallBoard = ["AABB", "AABB", "CCCB", "CCCC"];

const besideOnSmallBoard: Array<{ relation: string; a: Cell; b: Cell; expected: boolean }> = [
  { relation: "boven a in dezelfde kamer", a: [1, 1], b: [0, 1], expected: true },
  { relation: "links in dezelfde kamer", a: [1, 1], b: [1, 0], expected: true },
  { relation: "rechts achter een muur", a: [1, 1], b: [1, 2], expected: false },
  { relation: "onder achter een muur", a: [1, 1], b: [2, 1], expected: false },
  { relation: "diagonaal in dezelfde kamer", a: [1, 1], b: [0, 0], expected: false },
  { relation: "a zelf", a: [1, 1], b: [1, 1], expected: false },
  { relation: "twee cellen verder in dezelfde kamer", a: [2, 0], b: [2, 2], expected: false },
  { relation: "de eerste kolom met een wrap naar de vorige rij", a: [1, 0], b: [0, 3], expected: false },
  { relation: "het eind van een rij met het begin van de volgende rij", a: [1, 3], b: [2, 0], expected: false },
  { relation: "de laatste cel met een cel onder het raster", a: [3, 3], b: [4, 3], expected: false },
  { relation: "de laatste cel met een cel rechts van het raster", a: [3, 3], b: [3, 4], expected: false },
  { relation: "de eerste cel met een cel links van het raster", a: [0, 0], b: [0, -1], expected: false },
];

for (const { relation, a, b, expected } of besideOnSmallBoard) {
  test(`C-BESIDE: op het 4×4-bord geldt voor b, ${relation}: ${expected ? "wel" : "niet"} naast a`, () => {
    assert.equal(isBeside(boardFromMap(smallBoard), a, b), expected);
  });
}

// ---------------------------------------------------------------------------
// room(p) en object(cel) op het huis
// ---------------------------------------------------------------------------

test("C-ROOM: roomAt geeft het id van de kamer, niet zijn plek in `rooms`", () => {
  const puzzle = housePuzzle();
  const ids = puzzle.rooms.map((room) => room.id);
  assert.deepEqual(ids, ["b", "k", "w", "h", "g", "s"]);
  assert.equal(roomAt(puzzle, [0, 0]), "k");
  assert.equal(roomAt(puzzle, [0, 5]), "b");
  assert.equal(roomAt(puzzle, [3, 4]), "h");
  assert.equal(roomAt(puzzle, [5, 0]), "s");
  assert.equal(roomAt(puzzle, [5, 4]), "g");
});

test("C-ROOM: roomAt van de bar loopt door langs de rechterrand, rij 2 tot en met 5", () => {
  const puzzle = housePuzzle();
  for (const r of [2, 3, 4, 5]) {
    assert.equal(roomAt(puzzle, [r, 5]), "b", `rij ${r}`);
  }
});

test("C-ON: objectTypeAt kent twee aangrenzende objecten van hetzelfde type apart (R-OBJ-3)", () => {
  const puzzle = boardFromMap(
    ["AAA", "AAA", "AAA"],
    [
      { type: "chair", cells: [[0, 0]] },
      { type: "chair", cells: [[0, 1]] },
      { type: "rug", cells: [[2, 0], [2, 1]] },
    ],
  );
  assert.equal(objectTypeAt(puzzle, [0, 0]), "chair");
  assert.equal(objectTypeAt(puzzle, [0, 1]), "chair");
  assert.equal(objectTypeAt(puzzle, [0, 2]), undefined);
  assert.equal(objectTypeAt(puzzle, [2, 0]), "rug");
  assert.equal(objectTypeAt(puzzle, [2, 1]), "rug");
  assert.equal(objectTypeAt(puzzle, [1, 1]), undefined);
});

test("ALG: elk objecttype uit de catalogus is terug te vinden met objectTypeAt", () => {
  for (const type of Object.keys(OBJECT_CATALOG) as Array<keyof typeof OBJECT_CATALOG>) {
    const puzzle = boardFromMap(["AA", "AA"], [{ type, cells: [[1, 0]] }]);
    assert.equal(objectTypeAt(puzzle, [1, 0]), type);
    assert.equal(objectTypeAt(puzzle, [0, 1]), undefined);
  }
});
