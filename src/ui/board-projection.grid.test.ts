import { test } from "node:test";
import assert from "node:assert/strict";
import { projectBoard, WIDE_BOARD_MIN_WIDTH, type BoardProjection, type Point, type Quad } from "./board-projection.js";

/*
 * Aanvullingen op board-projection.test.ts (UI-VIEW, UI-MOBILE, R-GRID-2; story #171): oneven en
 * grote N, het volledige rooster van hoekpunten, een puntraster over de vloer, bordbreedtes tot en
 * met 1200 en niet-gehele breedtes, en `project` met hoogte tegenover de celhoeken.
 */

const EPSILON = 1e-6;
/** Rastergroottes voor de eisen van de vorm: UI-VIEW geldt voor elke N van minstens 2 (R-GRID-2). */
const SIZES = [2, 3, 4, 5, 6, 7, 9, 16, 50];
const WIDTHS = [1, 358, 369, 374, 479.5, 480, 588, 899.75, 1200];

function close(actual: number, expected: number, message: string, tolerance = EPSILON): void {
  assert.ok(Math.abs(actual - expected) <= tolerance, `${message}: ${actual} in plaats van ${expected}`);
}

function cell(board: BoardProjection, row: number, col: number): Quad {
  const quad = board.cells[row]?.[col];
  assert.ok(quad, `cel [${row}, ${col}] ontbreekt`);
  return quad;
}

function area(quad: readonly Point[]): number {
  return quad.reduce((sum, a, index) => {
    const b = quad[(index + 1) % quad.length] as Point;
    return sum + (a.x * b.y - b.x * a.y) / 2;
  }, 0);
}

/** De zijde van het grootste vierkant met horizontale en verticale zijden in een cel (zie board-projection.test.ts). */
function largestSquare([topLeft, topRight, bottomRight, bottomLeft]: Quad): number {
  const height = bottomLeft.y - topLeft.y;
  const at = (a: Point, b: Point, y: number): number => a.x + ((b.x - a.x) * (y - topLeft.y)) / height;
  const fits = (side: number): boolean =>
    side <= height &&
    [topLeft.y, bottomLeft.y - side].some((y) => {
      const left = Math.max(at(topLeft, bottomLeft, y), at(topLeft, bottomLeft, y + side));
      const right = Math.min(at(topRight, bottomRight, y), at(topRight, bottomRight, y + side));
      return right - left >= side;
    });
  let low = 0;
  let high = height;
  for (let step = 0; step < 50; step++) {
    const middle = (low + high) / 2;
    if (fits(middle)) low = middle;
    else high = middle;
  }
  return low;
}

function rowHeight(board: BoardProjection, row: number): number {
  const quad = cell(board, row, 0);
  return quad[3].y - quad[0].y;
}

test("UI-VIEW: de cellen hebben samen precies (N + 1)² verschillende hoekpunten, in een rooster dat naar rechts en naar beneden loopt", () => {
  for (const size of SIZES) {
    for (const width of [358, 1200]) {
      const board = projectBoard(size, width);
      assert.equal(board.cells.length, size, `N = ${size}`);
      const keys = new Set<string>();
      for (const row of board.cells) {
        assert.equal(row.length, size);
        for (const quad of row) for (const { x, y } of quad) keys.add(`${Math.round(x / EPSILON)},${Math.round(y / EPSILON)}`);
      }
      assert.equal(keys.size, (size + 1) ** 2, `N = ${size}, ${width} breed`);
      for (let row = 0; row < size; row++) {
        for (let col = 0; col < size; col++) {
          const [topLeft, topRight, , bottomLeft] = cell(board, row, col);
          assert.ok(topLeft.x < topRight.x && topLeft.y < bottomLeft.y, `cel [${row}, ${col}]`);
        }
      }
      // Cel [0, 0] is links boven (R-GRID-3): zijn linkerbovenhoek is het bovenste punt, links in de bovenste rij.
      const first = cell(board, 0, 0)[0];
      for (const quad of board.cells.flat()) for (const { y } of quad) assert.ok(y >= first.y);
      for (const quad of board.cells[0] ?? []) for (const { x, y } of quad) assert.ok(y > first.y || x >= first.x);
    }
  }
});

test("UI-VIEW: voor oneven en grote N zijn de rijen horizontaal, de kolomlijnen recht en de kolommen onder breder dan boven", () => {
  for (const size of SIZES) {
    for (const width of WIDTHS) {
      const board = projectBoard(size, width);
      const name = `N = ${size}, ${width} breed`;
      for (let line = 0; line <= size; line++) {
        const top = board.project(line, 0);
        const bottom = board.project(line, size);
        for (let row = 1; row < size; row++) {
          const { x, y } = board.project(line, row);
          close(x, top.x + ((bottom.x - top.x) * (y - top.y)) / (bottom.y - top.y), `${name}: kolomlijn ${line} op rijlijn ${row}`);
        }
      }
      for (let col = 0; col < size; col++) {
        let previous = 0;
        for (let row = 0; row < size; row++) {
          const [topLeft, topRight, bottomRight, bottomLeft] = cell(board, row, col);
          assert.equal(topLeft.y, topRight.y, name);
          assert.equal(bottomLeft.y, bottomRight.y, name);
          assert.ok(topRight.x - topLeft.x > previous, `${name}: kolom ${col} wordt niet breder in rij ${row}`);
          previous = topRight.x - topLeft.x;
        }
      }
    }
  }
});

test("UI-VIEW: voor elke N is een rij nooit hoger en nooit breder dan de rij eronder, en is elke rij hoger dan 0", () => {
  for (const size of SIZES) {
    for (const width of WIDTHS) {
      const board = projectBoard(size, width);
      for (let row = 0; row < size; row++) {
        assert.ok(rowHeight(board, row) > 0, `N = ${size}, ${width} breed: rij ${row}`);
        if (row + 1 < size) {
          assert.ok(rowHeight(board, row) <= rowHeight(board, row + 1), `N = ${size}, ${width} breed: hoogte rij ${row}`);
        }
      }
    }
  }
});

test("UI-VIEW: links en rechts zijn elkaars spiegelbeeld, ook bij oneven N met een middenkolom die zichzelf spiegelt", () => {
  for (const size of [3, 5, 7, 16, 50]) {
    for (const width of WIDTHS) {
      const board = projectBoard(size, width);
      const middle = size % 2 === 1 ? (size - 1) / 2 : -1;
      for (let row = 0; row < size; row++) {
        for (let col = 0; col < size; col++) {
          const quad = cell(board, row, col);
          const other = cell(board, row, size - 1 - col);
          for (const [from, to] of [[0, 1], [1, 0], [2, 3], [3, 2]] as const) {
            close((quad[from] as Point).x + (other[to] as Point).x, width, `N = ${size}, ${width} breed: x van [${row}, ${col}]`);
            assert.equal((quad[from] as Point).y, (other[to] as Point).y);
          }
          if (col === middle) {
            close(quad[0].x + quad[1].x, width, "de middenkolom ligt in het midden van de tekening");
          }
        }
      }
    }
  }
});

test("UI-VIEW: de speelvloer is een trapezium met een kortere bovenzijde, en elke cel is een convexe vierhoek met een positieve oppervlakte en eindige coordinaten", () => {
  for (const size of SIZES) {
    for (const width of [0.001, 1, 358, 1200, 1e6]) {
      const board = projectBoard(size, width);
      const name = `N = ${size}, ${width} breed`;
      assert.equal(board.width, width, name);
      assert.ok(Number.isFinite(board.height) && board.height > 0, name);
      close(board.cells[0]?.[0]?.[0]?.x ?? Number.NaN, board.project(0, 0).x, name, 0);
      for (const { x } of board.cells.flat().flat()) assert.ok(x > 0 && x < width, `${name}: x = ${x}`);
      for (const quad of board.cells.flat()) {
        for (const { x, y } of quad) assert.ok(Number.isFinite(x) && Number.isFinite(y), name);
        assert.ok(area(quad) > 0, `${name}: oppervlakte`);
        // Convex: bij hoeken met de klok mee draait elke hoek dezelfde kant op.
        for (let index = 0; index < 4; index++) {
          const a = quad[index] as Point;
          const b = quad[(index + 1) % 4] as Point;
          const c = quad[(index + 2) % 4] as Point;
          assert.ok((b.x - a.x) * (c.y - b.y) - (b.y - a.y) * (c.x - b.x) > 0, `${name}: hoek ${index}`);
        }
      }
      const topWidth = cell(board, 0, size - 1)[1].x - cell(board, 0, 0)[0].x;
      const bottomWidth = cell(board, size - 1, size - 1)[2].x - cell(board, size - 1, 0)[3].x;
      assert.ok(topWidth < bottomWidth, name);
    }
  }
});

test("UI-VIEW: het rooster van hoekpunten bedekt de vloer: elk punt in de vloer ligt in precies een cel en elk punt erbuiten in geen", () => {
  for (const size of [2, 3, 6, 7]) {
    for (const width of [358, 588, 1200]) {
      const board = projectBoard(size, width);
      const floor: Quad = [cell(board, 0, 0)[0], cell(board, 0, size - 1)[1], cell(board, size - 1, size - 1)[2], cell(board, size - 1, 0)[3]];
      // Afstand van een punt tot de zijde a-b, positief aan de binnenkant (hoeken staan met de klok mee).
      const side = (a: Point, b: Point, x: number, y: number): number => {
        const length = Math.hypot(b.x - a.x, b.y - a.y);
        return ((b.x - a.x) * (y - a.y) - (b.y - a.y) * (x - a.x)) / length;
      };
      const inside = (quad: Quad, x: number, y: number): number =>
        Math.min(...quad.map((a, index) => side(a, quad[(index + 1) % 4] as Point, x, y)));
      const step = 4.3;
      const all = board.cells.flat().map((quad) => ({
        quad,
        left: Math.min(...quad.map((a) => a.x)) - 1,
        right: Math.max(...quad.map((a) => a.x)) + 1,
        top: quad[0].y - 1,
        bottom: quad[3].y + 1,
      }));
      let samples = 0;
      for (let y = -step; y <= board.height + step; y += step) {
        for (let x = -step; x <= width + step; x += step) {
          const margin = inside(floor, x, y);
          if (Math.abs(margin) < 1e-3) continue;
          // Een punt op minder dan 1e-3 van een celrand telt niet mee: dan is niet te zeggen bij welke cel hij hoort.
          const near = all.filter((c) => x >= c.left && x <= c.right && y >= c.top && y <= c.bottom).map((c) => inside(c.quad, x, y));
          if (near.some((value) => Math.abs(value) <= 1e-3)) continue;
          assert.equal(near.filter((value) => value > 0).length, margin > 0 ? 1 : 0, `N = ${size}, ${width} breed, punt (${x}, ${y})`);
          samples++;
        }
      }
      assert.ok(samples > 100, "het puntraster moet de vloer echt raken");
    }
  }
});

test("UI-MOBILE: bij N <= 6 past op elke bordbreedte van 358 tot en met 1200 in stappen van 0,5 een vierkant van 44 x 44 in elke cel", () => {
  const sweep = [369, 374, 588];
  for (let width = 358; width <= 1200; width += 0.5) sweep.push(width);
  for (let size = 2; size <= 6; size++) {
    for (const width of sweep) {
      const board = projectBoard(size, width);
      for (const quad of board.cells.flat()) {
        assert.ok(largestSquare(quad) >= 44, `N = ${size}, ${width} breed: ${largestSquare(quad)}`);
      }
    }
  }
});

test("UI-VIEW: bij N <= 6 is de bovenste rij op elke bordbreedte van 358 tot en met 1200 minstens 75% zo hoog als de onderste", () => {
  for (let size = 2; size <= 6; size++) {
    for (let width = 358; width <= 1200; width += 0.25) {
      const board = projectBoard(size, width);
      const ratio = rowHeight(board, 0) / rowHeight(board, size - 1);
      assert.ok(ratio >= 0.75, `N = ${size}, ${width} breed: ${ratio}`);
    }
  }
});

test("UI-VIEW: de tekening is op elke breedte tot en met 1200, ook niet-geheel, even breed als gevraagd en elke hoek ligt erin", () => {
  for (const size of [3, 6, 16]) {
    for (const width of [358.5, 479.999, 480.001, 699.3, 1000, 1200.7]) {
      const board = projectBoard(size, width);
      assert.equal(board.width, width);
      for (const { x, y } of [...board.cells.flat().flat(), ...board.plateau.top, ...board.plateau.front]) {
        assert.ok(x > 0 && x < width && y > 0 && y < board.height, `N = ${size}, ${width} breed: (${x}, ${y})`);
      }
    }
  }
});

test("UI-VIEW: project geeft bij elke celhoek op hoogte 0 de hoek van de cel, en de schaal is de breedte van een celzijde langs de rij", () => {
  for (const size of [3, 6, 7]) {
    for (const width of [358, 588]) {
      const board = projectBoard(size, width);
      for (let row = 0; row < size; row++) {
        for (let col = 0; col < size; col++) {
          const quad = cell(board, row, col);
          const corners = [[col, row], [col + 1, row], [col + 1, row + 1], [col, row + 1]] as const;
          for (const [index, [x, y]] of corners.entries()) {
            const point = board.project(x, y);
            assert.equal(point.x, (quad[index] as Point).x);
            assert.equal(point.y, (quad[index] as Point).y);
            assert.deepEqual(board.project(x, y, 0), point);
          }
          close(board.project(col, row).scale, quad[1].x - quad[0].x, `N = ${size}: schaal op rijlijn ${row}`);
          close(board.project(col, row + 1).scale, quad[2].x - quad[3].x, `N = ${size}: schaal op rijlijn ${row + 1}`);
        }
      }
    }
  }
});

test("UI-VIEW: een punt hoger boven de vloer staat hoger op het scherm, dichterbij het beeld en verder van de middenlijn", () => {
  for (const size of [3, 6, 7]) {
    for (const width of [358, 588]) {
      const board = projectBoard(size, width);
      for (const [x, y] of [[0.5, 0.5], [size - 0.5, size - 0.5], [1.5, size / 2]] as const) {
        let previous = board.project(x, y, 0);
        for (const z of [0.1, 0.3, 0.7, 1.5]) {
          const point = board.project(x, y, z);
          assert.ok(point.y < previous.y, `N = ${size}: y bij z = ${z}`);
          assert.ok(point.scale > previous.scale, `N = ${size}: schaal bij z = ${z}`);
          assert.ok(Math.abs(point.x - width / 2) >= Math.abs(previous.x - width / 2) - EPSILON, `N = ${size}: x bij z = ${z}`);
          assert.equal(Math.sign(point.x - width / 2), Math.sign(previous.x - width / 2));
          previous = point;
        }
      }
      // Een punt op de middenlijn van het bord blijft er bij elke hoogte op.
      close(board.project(size / 2, 1.5, 0.8).x, width / 2, "x op de middenlijn");
    }
  }
});

test("UI-VIEW: project geeft voor punten naast de vloer en op de vloer dezelfde rechte lijnen: de lijn x = c loopt ook door de rand", () => {
  for (const size of [3, 6, 7]) {
    const board = projectBoard(size, 374);
    const { rim } = board;
    for (let line = 0; line <= size; line++) {
      const top = board.project(line, -rim);
      const bottom = board.project(line, size + rim);
      for (let row = 0; row <= size; row++) {
        const { x, y } = board.project(line, row);
        close(x, top.x + ((bottom.x - top.x) * (y - top.y)) / (bottom.y - top.y), `kolomlijn ${line}, rij ${row}`);
      }
    }
  }
});

test("ALG: projectBoard is puur: dezelfde invoer geeft gelijke uitkomsten en een gewijzigde uitkomst beïnvloedt een volgende aanroep niet", () => {
  const first = projectBoard(6, 374);
  const copy = JSON.parse(JSON.stringify({ cells: first.cells, plateau: first.plateau, height: first.height })) as unknown;
  assert.deepEqual(JSON.parse(JSON.stringify({ cells: projectBoard(6, 374).cells, plateau: projectBoard(6, 374).plateau, height: projectBoard(6, 374).height })), copy);
  const mutable = first as unknown as { cells: { x: number; y: number }[][][]; plateau: { top: { x: number }[] } };
  try {
    const corner = mutable.cells[0]?.[0]?.[0];
    if (corner) corner.x = -999;
    mutable.cells.length = 0;
    mutable.plateau.top.length = 0;
  } catch {
    // Een bevroren uitkomst is ook goed.
  }
  const again = projectBoard(6, 374);
  assert.deepEqual(JSON.parse(JSON.stringify({ cells: again.cells, plateau: again.plateau, height: again.height })), copy);
  // Een andere aanroep ertussen verandert niets.
  projectBoard(2, 1200);
  assert.deepEqual(projectBoard(6, 374).cells, again.cells);
});

test("R-GRID-2: N = 2 en elke bordbreedte groter dan 0, ook zeer klein of niet geheel, zijn geldig", () => {
  assert.equal(projectBoard(2, 358).cells.length, 2);
  assert.equal(projectBoard(2, 1e-9).cells.length, 2);
  assert.equal(projectBoard(3, 358.5).width, 358.5);
  assert.equal(projectBoard(100, 358).cells.length, 100);
  assert.equal(projectBoard(WIDE_BOARD_MIN_WIDTH, 358).cells.length, WIDE_BOARD_MIN_WIDTH);
});

test("R-GRID-2: een rastergrootte die geen geheel getal van minstens 2 is, geeft een fout en geen coordinaten", () => {
  const invalid: unknown[] = [1, 0, -1, -0, -Infinity, 2.5, 1.9999999, 3.0000001, Number.NaN, Infinity, "6", "", null, undefined, true, [], {}, 6n];
  for (const size of invalid) {
    assert.throws(() => projectBoard(size as number, 358), RangeError, `N = ${String(size)}`);
  }
});

test("ALG: een bordbreedte die geen eindig getal groter dan 0 is, geeft een fout en geen coordinaten", () => {
  const invalid: unknown[] = [0, -0, -1e-9, -Infinity, Infinity, Number.NaN, "358", "", null, undefined, true, [], {}, 358n];
  for (const width of invalid) {
    assert.throws(() => projectBoard(6, width as number), RangeError, `breedte ${String(width)}`);
  }
});
