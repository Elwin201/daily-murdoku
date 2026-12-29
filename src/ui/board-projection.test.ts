import { test } from "node:test";
import assert from "node:assert/strict";
import { projectBoard, WIDE_BOARD_MIN_WIDTH, type BoardProjection, type Point, type Quad } from "./board-projection.js";

/*
 * Het rekenmodel van het schuine bord (UI-VIEW, UI-MOBILE; story #171). De verwachte maten komen
 * uit de tabel van de story en uit de klasse `Cam` van het ontwerp (docs/ontwerp/ronde-3/gen3.py),
 * niet uit de code die hier getest wordt.
 */

/** Ruimte voor afronding van floats, in CSS-pixels: ver onder de 1 pixel van UI-VIEW. */
const EPSILON = 1e-6;
/** Een brede en een smalle bordbreedte: die van de twee beelden van het ontwerp. */
const WIDTHS = [374, 588];

function close(actual: number, expected: number, message: string, tolerance = EPSILON): void {
  assert.ok(Math.abs(actual - expected) <= tolerance, `${message}: ${actual} in plaats van ${expected}`);
}

/** De hoeken van cel `[row, col]`. */
function cell(board: BoardProjection, row: number, col: number): Quad {
  const quad = board.cells[row]?.[col];
  assert.ok(quad, `cel [${row}, ${col}] ontbreekt`);
  return quad;
}

function cellHeight([topLeft, , , bottomLeft]: Quad): number {
  return bottomLeft.y - topLeft.y;
}

/** De oppervlakte van een vierhoek, positief als de hoeken met de klok mee staan (y loopt naar beneden). */
function area(quad: Quad): number {
  return quad.reduce((sum, a, index) => {
    const b = quad[(index + 1) % quad.length] as Point;
    return sum + (a.x * b.y - b.x * a.y) / 2;
  }, 0);
}

/**
 * De zijde van het grootste vierkant met horizontale en verticale zijden in een cel met een
 * horizontale boven- en onderkant. Het vierkant raakt bij een schuine zijkant met een hoek; de
 * ruimte verandert lineair met de hoogte, dus hij is het grootst met het vierkant bovenin of onderin.
 */
function largestSquare(quad: Quad): number {
  const [topLeft, topRight, bottomRight, bottomLeft] = quad;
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

function smallestSquare(board: BoardProjection): number {
  return Math.min(...board.cells.flat().map(largestSquare));
}

function rowRatio(board: BoardProjection): number {
  return cellHeight(cell(board, 0, 0)) / cellHeight(cell(board, board.cells.length - 1, 0));
}

for (const size of [2, 4, 6, 9]) {
  for (const width of WIDTHS) {
    const name = `N = ${size}, ${width} breed`;

    test(`UI-VIEW: elke rij ligt tussen dezelfde twee horizontale lijnen (${name})`, () => {
      const { cells } = projectBoard(size, width);
      assert.equal(cells.length, size);
      for (const row of cells) {
        assert.equal(row.length, size);
        const [first] = row;
        assert.ok(first);
        for (const [topLeft, topRight, bottomRight, bottomLeft] of row) {
          assert.equal(topLeft.y, first[0].y);
          assert.equal(topRight.y, first[0].y);
          assert.equal(bottomLeft.y, first[3].y);
          assert.equal(bottomRight.y, first[3].y);
          assert.ok(topLeft.y < bottomLeft.y && topLeft.x < topRight.x && bottomLeft.x < bottomRight.x);
        }
      }
    });

    test(`UI-VIEW: elke kolomlijn is recht, en boven liggen de kolomlijnen dichter bij elkaar dan onder (${name})`, () => {
      const board = projectBoard(size, width);
      for (let line = 0; line <= size; line++) {
        const point = (row: number): Point => board.project(line, row);
        const top = point(0);
        const bottom = point(size);
        for (let row = 1; row < size; row++) {
          const { x, y } = point(row);
          close(x, top.x + ((bottom.x - top.x) * (y - top.y)) / (bottom.y - top.y), `kolomlijn ${line} op rijlijn ${row}`);
        }
      }
      for (let col = 0; col < size; col++) {
        const [topLeft, topRight] = cell(board, 0, col);
        const [, , bottomRight, bottomLeft] = cell(board, size - 1, col);
        assert.ok(topRight.x - topLeft.x < bottomRight.x - bottomLeft.x);
      }
    });

    test(`UI-VIEW: geen rij is hoger of breder dan de rij eronder (${name})`, () => {
      const { cells } = projectBoard(size, width);
      const sizes = cells.map((row) => {
        const first = row[0] as Quad;
        const last = row[size - 1] as Quad;
        return { height: cellHeight(first), top: last[1].x - first[0].x, bottom: last[2].x - first[3].x };
      });
      for (const [index, { height, top, bottom }] of sizes.entries()) {
        const below = sizes[index + 1];
        assert.ok(top <= bottom);
        if (below) assert.ok(height <= below.height && top <= below.top && bottom <= below.bottom, `rij ${index}`);
      }
    });

    test(`UI-VIEW: links en rechts zijn elkaars spiegelbeeld, om het midden van de tekening (${name})`, () => {
      const board = projectBoard(size, width);
      const mirrored = (a: Point, b: Point): void => {
        close(a.x + b.x, width, "x");
        assert.equal(a.y, b.y);
      };
      for (let row = 0; row < size; row++) {
        for (let col = 0; col < size; col++) {
          const [topLeft, topRight, bottomRight, bottomLeft] = cell(board, row, col);
          const other = cell(board, row, size - 1 - col);
          mirrored(topLeft, other[1]);
          mirrored(topRight, other[0]);
          mirrored(bottomRight, other[3]);
          mirrored(bottomLeft, other[2]);
        }
      }
      for (const [topLeft, topRight, bottomRight, bottomLeft] of [board.plateau.top, board.plateau.front]) {
        mirrored(topLeft, topRight);
        mirrored(bottomLeft, bottomRight);
      }
    });

    test(`UI-VIEW: twee buurcellen delen precies dezelfde twee hoekpunten (${name})`, () => {
      const board = projectBoard(size, width);
      for (let row = 0; row < size; row++) {
        for (let col = 0; col < size; col++) {
          const [, topRight, bottomRight, bottomLeft] = cell(board, row, col);
          if (col + 1 < size) {
            const right = cell(board, row, col + 1);
            assert.deepEqual([right[0], right[3]], [topRight, bottomRight]);
          }
          if (row + 1 < size) {
            const below = cell(board, row + 1, col);
            assert.deepEqual([below[0], below[1]], [bottomLeft, bottomRight]);
          }
        }
      }
    });

    test(`UI-VIEW: alle cellen samen bedekken precies de speelvloer, zonder overlap of gat (${name})`, () => {
      const board = projectBoard(size, width);
      // De vier hoeken van de vloer liggen op de hoeken van het bord. De cellen sluiten aan (de test
      // hierboven); hebben ze samen ook de oppervlakte van de vloer, dan is er geen overlap en geen gat.
      const floor: Quad = [cell(board, 0, 0)[0], cell(board, 0, size - 1)[1], cell(board, size - 1, size - 1)[2], cell(board, size - 1, 0)[3]];
      const corners = [board.project(0, 0), board.project(size, 0), board.project(size, size), board.project(0, size)];
      for (const [index, corner] of corners.entries()) {
        close(floor[index]?.x ?? Number.NaN, corner.x, `x van hoek ${index}`);
        close(floor[index]?.y ?? Number.NaN, corner.y, `y van hoek ${index}`);
      }
      const areas = board.cells.flat().map(area);
      assert.ok(areas.every((value) => value > 0));
      close(
        areas.reduce((sum, value) => sum + value, 0),
        area(floor),
        "oppervlakte",
      );
    });

    test(`UI-VIEW: het plateau steekt rondom buiten de speelvloer en past in de tekening (${name})`, () => {
      const board = projectBoard(size, width);
      const { top, front } = board.plateau;
      const topLeft = cell(board, 0, 0)[0];
      const bottomRight = cell(board, size - 1, size - 1)[2];
      assert.ok(top[0].y < topLeft.y && top[3].x < cell(board, size - 1, 0)[3].x);
      assert.ok(top[2].x > bottomRight.x && top[2].y > bottomRight.y);
      // De voorkant hangt onder de voorste rand van het bovenvlak.
      assert.deepEqual([front[0], front[1]], [top[3], top[2]]);
      assert.ok(front[2].y > front[1].y);
      assert.equal(board.width, width);
      for (const { x, y } of [...top, ...front]) {
        assert.ok(x > 0 && x < board.width && y > 0 && y < board.height, `(${x}, ${y}) valt buiten de tekening`);
      }
    });
  }
}

// De tabel van de story: hoogte en breedte (bovenaan) van een cel in de achterste rij, op 0,1 CSS-pixel.
for (const [width, height, top] of [
  [374, 47.0, 52.0],
  [358, 45.0, 49.7],
  [369, 46.4, 51.3],
  [588, 58.3, 72.4],
] as const) {
  test(`UI-VIEW: bij N = 6 en een bord van ${width} breed is een cel in de achterste rij ${height} × ${top}, zoals in het ontwerp`, () => {
    const quad = cell(projectBoard(6, width), 0, 0);
    close(cellHeight(quad), height, "hoogte", 0.05);
    close(quad[1].x - quad[0].x, top, "breedte", 0.05);
  });
}

test("UI-MOBILE: bij N ≤ 6 past op elke bordbreedte vanaf 358 in elke cel een vierkant van 44 × 44", () => {
  for (let size = 2; size <= 6; size++) {
    for (let width = 358; width <= 900; width++) {
      const square = smallestSquare(projectBoard(size, width));
      assert.ok(square >= 44, `N = ${size}, ${width} breed: ${square}`);
    }
  }
});

test("UI-VIEW: bij N ≤ 6 is de bovenste rij minstens 75% zo hoog als de onderste", () => {
  for (let size = 2; size <= 6; size++) {
    for (const width of [358, WIDE_BOARD_MIN_WIDTH - 0.5, WIDE_BOARD_MIN_WIDTH, 900]) {
      const ratio = rowRatio(projectBoard(size, width));
      assert.ok(ratio >= 0.75, `N = ${size}, ${width} breed: ${ratio}`);
    }
  }
});

test("ALG: de camera hangt alleen af van de bordbreedte: aan elke kant van de grens schaalt de tekening mee", () => {
  const scaled = (from: number, to: number): void => {
    const a = projectBoard(6, from);
    const b = projectBoard(6, to);
    const factor = to / from;
    close(b.height, a.height * factor, "hoogte");
    for (const [index, quad] of a.cells.flat().entries()) {
      for (const [corner, point] of quad.entries()) {
        const other = b.cells.flat()[index]?.[corner];
        assert.ok(other);
        close(other.x, point.x * factor, "x");
        close(other.y, point.y * factor, "y");
      }
    }
  };
  scaled(358, WIDE_BOARD_MIN_WIDTH - 0.5);
  scaled(WIDE_BOARD_MIN_WIDTH, 900);
  const aspect = (width: number): number => projectBoard(6, width).height / width;
  assert.ok(aspect(WIDE_BOARD_MIN_WIDTH) < aspect(WIDE_BOARD_MIN_WIDTH - 0.5));
});

test("R-GRID-2: het plateau en de verhouding van de tekening zijn voor elke N gelijk", () => {
  for (const width of WIDTHS) {
    const six = projectBoard(6, width);
    for (const size of [2, 4, 9]) {
      const board = projectBoard(size, width);
      close(board.height, six.height, "hoogte");
      for (const side of ["top", "front"] as const) {
        for (const [index, { x, y }] of board.plateau[side].entries()) {
          close(x, six.plateau[side][index]?.x ?? Number.NaN, "x");
          close(y, six.plateau[side][index]?.y ?? Number.NaN, "y");
        }
      }
    }
  }
});

// Berekend met de klasse Cam uit gen3.py: het punt (100x, 100y, 100z) op het bord van het ontwerp.
// De x is vanaf het midden van het bord, de y vanaf de achterrand van het plateau in het ontwerp. Die ligt
// even ver van de speelvloer als de andere randen; op de site is de rand achter breder (`rimBack`), voor
// de kolomnummers (UI-AXIS).
const designBack = ({ project, rim }: BoardProjection): number => project(0, -rim).y;

for (const [width, x, y, z, fromCentre, fromBack, scale] of [
  [358, 4.5, 2.5, 0.33, 76.705, 123.279, 51.136],
  [358, 0.5, 5.5, 0.7, -132.199, 260.635, 52.879],
  [588, 4.5, 2.5, 0.33, 115.453, 162.109, 76.969],
  [588, 0.5, 5.5, 0.7, -207.977, 350.927, 83.191],
] as const) {
  test(`UI-VIEW: het punt (${x}, ${y}) op hoogte ${z} ligt bij ${width} breed waar het ontwerp het zet`, () => {
    const board = projectBoard(6, width);
    const point = board.project(x, y, z);
    close(point.x - width / 2, fromCentre, "x", 0.001);
    close(point.y - designBack(board), fromBack, "y", 0.001);
    close(point.scale, scale, "schaal", 0.001);
  });
}

// Ook uit Cam: de onderrand van de voorkant ligt 30 ontwerpeenheden onder de speelvloer.
for (const [width, fromBack] of [
  [358, 320.951],
  [588, 459.91],
] as const) {
  test(`UI-VIEW: bij ${width} breed is de voorkant van het plateau zo hoog als in het ontwerp`, () => {
    const board = projectBoard(6, width);
    close(board.plateau.front[3].y - designBack(board), fromBack, "onderrand", 0.001);
  });
}

// Berekend met Cam en de marges van de viewBox uit gen3.py, met de bredere rand achter van de site (`rimBack`):
// boven het plateau is er ruimte voor de lijn, eronder ook voor de schaduw.
for (const [width, height, above, below] of [
  [358, 340.691, 3.061, 12.244],
  [588, 495.174, 4.617, 26.165],
] as const) {
  test(`ALG: bij ${width} breed is de tekening ${height} hoog, met ${above} boven het plateau en ${below} eronder`, () => {
    const board = projectBoard(6, width);
    close(board.height, height, "hoogte", 0.001);
    close(board.plateau.top[0].y, above, "ruimte boven", 0.001);
    close(board.height - board.plateau.front[3].y, below, "ruimte onder", 0.001);
  });
}

test("UI-VIEW: project geeft op hoogte 0 de hoeken van de cellen, en met de rand erbij die van het plateau", () => {
  const board = projectBoard(6, 374);
  const at = (x: number, y: number): Point => {
    const point = board.project(x, y);
    return { x: point.x, y: point.y };
  };
  assert.deepEqual(cell(board, 2, 4), [at(4, 2), at(5, 2), at(5, 3), at(4, 3)]);
  const { rim, rimBack } = board;
  assert.ok(rim > 0 && rimBack > 0);
  assert.deepEqual(board.plateau.top, [at(-rim, -rimBack), at(6 + rim, -rimBack), at(6 + rim, 6 + rim), at(-rim, 6 + rim)]);
});

test("UI-VIEW: een punt boven de vloer staat hoger op het scherm dan het punt eronder", () => {
  const board = projectBoard(6, 588);
  for (const [x, y] of [[0, 0], [3, 3], [6, 6]] as const) {
    assert.ok(board.project(x, y, 0.5).y < board.project(x, y).y);
  }
});

for (const size of [1, 2.5, 0, -6, Number.NaN, Number.POSITIVE_INFINITY]) {
  test(`R-GRID-2: N = ${size} geeft een fout en geen coördinaten`, () => {
    assert.throws(() => projectBoard(size, 358), { name: "RangeError", message: /R-GRID-2/ });
  });
}

for (const width of [0, -358, Number.NaN, Number.POSITIVE_INFINITY]) {
  test(`ALG: een bordbreedte van ${width} geeft een fout en geen coördinaten`, () => {
    assert.throws(() => projectBoard(6, width), { name: "RangeError", message: /bordbreedte/ });
  });
}
