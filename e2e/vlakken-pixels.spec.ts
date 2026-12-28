import type { Cell } from "../src/model/puzzle.js";
import { projectBoard, type BoardProjection, type Point, type Quad } from "../src/ui/board-projection.js";
import { drawFurniture } from "../src/ui/furniture/furniture.js";
import { expect, test } from "./fixtures.js";

/*
 * Tapijt en plas in willekeurige samenhangende vormen, in echte pixels (UI-ICON uitzondering 1,
 * R-OBJ-3, story #176). src/ui/furniture/vlakken-vormen.test.ts rekent met de getekende SVG;
 * hier laat Chromium het vlak tekenen en kijkt waar de pixels liggen. Per vorm geldt: geen pixel
 * buiten de cellen van het object (ook niet in het gat van een ring of in een cel ernaast), en
 * een gevulde pixel op elk midden, elke gedeelde zijde en elk gedeeld hoekpunt: één doorlopend
 * vlak, zonder naad. De vormen komen uit een vaste seed. De pagina doet er niet toe: de test
 * tekent in een lege pagina en doet geen verzoek naar de site.
 *
 * Dit bestand tekent op een canvas van vaste breedte; de viewport van het project doet er niet toe,
 * dus het draait alleen in chromium-1280x800.
 */

const FLAT = ["rug", "puddle"] as const;
const WIDTHS = [374, 588];
/** Een pixel telt als tekening vanaf deze dekking (van 255); met `solid` volledig. */
const SETTINGS = { faint: 8, solid: 128, tolerance: 0.75 };

// De vormen van src/ui/furniture/vlakken-vormen.test.ts, in een kleinere set: dezelfde vaste seed.
function random(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const key = ([row, col]: Cell): string => `${row},${col}`;
const NEIGHBOURS: readonly Cell[] = [[0, 1], [1, 0], [0, -1], [-1, 0]];

function connected(cells: readonly Cell[]): boolean {
  const mine = new Set(cells.map(key));
  const seen = new Set<string>();
  const todo: Cell[] = cells.slice(0, 1) as Cell[];
  while (todo.length > 0) {
    const [row, col] = todo.pop() as Cell;
    if (!seen.has(key([row, col]))) {
      seen.add(key([row, col]));
      todo.push(...NEIGHBOURS.map(([dr, dc]): Cell => [row + dr, col + dc]).filter((cell) => mine.has(key(cell))));
    }
  }
  return seen.size === mine.size;
}

function shapes(): Cell[][] {
  const next = random(1762);
  const n = 6;
  const result: Cell[][] = [];
  for (let index = 0; index < 60; index++) {
    let cells: Cell[];
    if (index % 3 === 0) {
      const [height, width] = [3 + Math.floor(next() * 4), 3 + Math.floor(next() * 4)];
      const [top, left] = [Math.floor(next() * (n - height + 1)), Math.floor(next() * (n - width + 1))];
      cells = [];
      for (let row = top; row < top + height; row++) {
        for (let col = left; col < left + width; col++) {
          if (row === top || col === left || row === top + height - 1 || col === left + width - 1) {
            cells.push([row, col]);
          }
        }
      }
      const without = cells.filter((_, at) => at !== Math.floor(next() * cells.length));
      cells = next() < 0.6 && connected(without) ? without : cells;
    } else {
      cells = [[Math.floor(next() * n), Math.floor(next() * n)]];
      const size = 1 + Math.floor(next() * 12);
      while (cells.length < size) {
        const [row, col] = cells[Math.floor(next() * cells.length)] as Cell;
        const [dr, dc] = NEIGHBOURS[Math.floor(next() * 4)] as Cell;
        const [r, c] = [row + dr, col + dc];
        if (r >= 0 && c >= 0 && r < n && c < n && !cells.some((cell) => key(cell) === key([r, c]))) {
          cells.push([r, c]);
        }
      }
    }
    result.push(cells);
  }
  return result;
}
const SHAPES = shapes();

interface Item {
  readonly svg: string;
  /** De cellen van het object, als vierhoek op het scherm. */
  readonly inside: readonly Quad[];
  /** Plekken op het scherm waar de pixel met volle dekking gevuld moet zijn. */
  readonly must: readonly Point[];
  /** Plekken vlak naast het object, in de buurcel, waar niets mag liggen: langs de muur om het object. */
  readonly free: readonly Point[];
}

interface Ink {
  /** Pixels met enige dekking buiten de cellen van het object, met `tolerance` pixel speling. */
  readonly outside: number;
  readonly drawn: number;
  /** Plekken van `must` waar de pixel niet volledig gevuld is. */
  readonly gaps: readonly Point[];
  /** Plekken van `free` waar toch iets getekend is. */
  readonly stains: readonly Point[];
}

/** Tekent elke SVG in de pagina en meet de pixels. Draait in de browser, dus zonder verwijzingen naar buiten. */
async function measure(items: readonly Item[], width: number, height: number, settings: typeof SETTINGS): Promise<Ink[]> {
  const canvas = new OffscreenCanvas(width, height);
  const context = canvas.getContext("2d", { willReadFrequently: true });
  const maskCanvas = new OffscreenCanvas(width, height);
  const mask = maskCanvas.getContext("2d", { willReadFrequently: true });
  if (context === null || mask === null) {
    throw new Error("geen canvas");
  }
  const results: Ink[] = [];
  for (const { svg, inside, must, free } of items) {
    const image = new Image();
    image.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">${svg}</svg>`)}`;
    await image.decode();
    context.clearRect(0, 0, width, height);
    context.drawImage(image, 0, 0, width, height);
    const { data } = context.getImageData(0, 0, width, height);

    // Het masker: de cellen van het object, met `tolerance` pixel eromheen.
    mask.clearRect(0, 0, width, height);
    mask.fillStyle = "#000";
    mask.strokeStyle = "#000";
    mask.lineWidth = settings.tolerance * 2;
    mask.lineJoin = "miter";
    for (const quad of inside) {
      mask.beginPath();
      quad.forEach((point, index) => {
        if (index === 0) {
          mask.moveTo(point.x, point.y);
        } else {
          mask.lineTo(point.x, point.y);
        }
      });
      mask.closePath();
      mask.fill();
      mask.stroke();
    }
    const allowed = mask.getImageData(0, 0, width, height).data;

    let [outside, drawn] = [0, 0];
    for (let at = 0; at < width * height; at++) {
      if ((data[at * 4 + 3] ?? 0) > settings.faint) {
        if ((allowed[at * 4 + 3] ?? 0) === 0) {
          outside++;
        } else {
          drawn++;
        }
      }
    }
    const gaps = must.filter(({ x, y }) => (data[(Math.floor(y) * width + Math.floor(x)) * 4 + 3] ?? 0) <= settings.solid);
    const stains = free.filter(({ x, y }) => (data[(Math.floor(y) * width + Math.floor(x)) * 4 + 3] ?? 0) > settings.faint);
    results.push({ outside, drawn, gaps, stains });
  }
  return results;
}

// Eén project is genoeg; de andere slaat over.
test.skip(({ viewport }) => viewport?.width !== 1280, "meet tekeningen op een canvas van vaste breedte; de viewport doet er niet toe");

function plan(board: BoardProjection, type: string, cells: readonly Cell[]): Item {
  const pieces = drawFurniture(board, type, cells);
  if (pieces.length !== 1) {
    throw new Error(`${pieces.length} meubels`);
  }
  const mine = new Set(cells.map(key));
  const has = (row: number, col: number): boolean => mine.has(key([row, col]));
  const must: Point[] = [];
  const free: Point[] = [];
  for (const [row, col] of cells) {
    // De muur om het object blijft over zijn hele lengte vrij (UI-WALL): vlak naast elke zijde die geen buur in het object heeft.
    for (const part of [0.1, 0.3, 0.5, 0.7, 0.9]) {
      if (!has(row, col - 1)) free.push(board.project(col - 0.02, row + part));
      if (!has(row, col + 1)) free.push(board.project(col + 1.02, row + part));
      if (!has(row - 1, col)) free.push(board.project(col + part, row - 0.02));
      if (!has(row + 1, col)) free.push(board.project(col + part, row + 1.02));
    }
    must.push(board.project(col + 0.5, row + 0.5));
    for (const part of [0.3, 0.4, 0.5, 0.6, 0.7]) {
      if (has(row, col + 1)) {
        must.push(board.project(col + 1, row + part));
      }
      if (has(row + 1, col)) {
        must.push(board.project(col + part, row + 1));
      }
    }
    if (has(row, col + 1) && has(row + 1, col) && has(row + 1, col + 1)) {
      must.push(board.project(col + 1, row + 1));
    }
  }
  // En elke andere cel van het bord blijft leeg, ook vlak bij haar hoeken: daar bolt een binnenhoek uit.
  for (const [row, quads] of board.cells.entries()) {
    for (const col of quads.keys()) {
      if (!has(row, col)) {
        for (const [dx, dy] of [[0.5, 0.5], [0.03, 0.03], [0.97, 0.03], [0.03, 0.97], [0.97, 0.97], [0.5, 0.03], [0.5, 0.97], [0.03, 0.5], [0.97, 0.5]] as const) {
          free.push(board.project(col + dx, row + dy));
        }
      }
    }
  }
  return { svg: (pieces[0] as { svg: string }).svg, inside: cells.map(([row, col]) => (board.cells[row] as readonly Quad[])[col] as Quad), must, free };
}

for (const width of WIDTHS) {
  for (const type of FLAT) {
    test(`UI-ICON: ${type} (R-OBJ-3) in ${SHAPES.length} willekeurige vormen is in pixels één doorlopend vlak zonder naad en komt in geen cel buiten het object, bij een bord van ${width} pixels`, async ({ page }) => {
      const board = projectBoard(6, width);
      await page.goto("about:blank");
      const items = SHAPES.map((cells) => plan(board, type, cells));
      const found = (await page.evaluate(`(${measure.toString()})(${JSON.stringify(items)}, ${board.width}, ${Math.ceil(board.height)}, ${JSON.stringify(SETTINGS)})`)) as Ink[];
      found.forEach((one, index) => {
        const label = `${type} op ${(SHAPES[index] as Cell[]).map(key).join(" ")} bij ${width}`;
        expect(one.outside, `${label}: pixels buiten de cellen van het object`).toBe(0);
        expect(one.drawn, `${label}: niets getekend`).toBeGreaterThan(50);
        expect(one.gaps, `${label}: een gat of naad op de zijde of het midden`).toEqual([]);
        expect(one.stains, `${label}: iets over de muur of in de cel naast het object`).toEqual([]);
      });
    });
  }
}

test("ALG: de pixelmeting van vlakken vangt wat buiten het object valt en een naad tussen twee cellen", async ({ page }) => {
  const board = projectBoard(6, 588);
  await page.goto("about:blank");
  const cells: Cell[] = [[2, 2], [2, 3]];
  const [good] = [plan(board, "rug", cells)];
  // Hetzelfde object, maar het vlak per cel getekend: ertussen ligt een naad.
  const apart = { ...good as Item, svg: cells.map((cell) => plan(board, "rug", [cell]).svg).join("") };
  // En een vlak dat over de buurcel doorloopt, terwijl het object daar niet is.
  const spill = { ...good as Item, inside: [(good as Item).inside[0] as Quad] };
  const [fine, seam, over] = (await page.evaluate(`(${measure.toString()})(${JSON.stringify([good, apart, spill])}, ${board.width}, ${Math.ceil(board.height)}, ${JSON.stringify(SETTINGS)})`)) as Ink[];
  expect(fine?.outside).toBe(0);
  expect(fine?.gaps).toEqual([]);
  expect(seam?.gaps.length, "een naad tussen twee cellen").toBeGreaterThan(0);
  expect(over?.outside, "een vlak in een cel die er niet bij hoort").toBeGreaterThan(0);
});
