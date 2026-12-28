import { OBJECT_CATALOG, type ObjectType } from "../src/model/catalog.js";
import type { Cell } from "../src/model/puzzle.js";
import { projectBoard, type BoardProjection, type Point, type Quad } from "../src/ui/board-projection.js";
import { drawFurniture } from "../src/ui/furniture/furniture.js";
import { expect, test, type Page } from "./fixtures.js";

/*
 * De meubels (UI-ICON, story #175) in echte pixels. De unit-tests in src/ui/furniture/ lezen de
 * getekende SVG terug en rekenen met punten; deze test laat Chromium elk meubel tekenen en kijkt
 * waar de pixels liggen. Zo telt alles mee wat een speler ziet: lijndikte, kromming, schaduw, een
 * transformatie op de groep, en wat een lezer van de SVG zou kunnen missen. De test is niet aan een
 * lijst van typen gebonden: hij loopt over elk type uit de catalogus (R-OBJ-CAT) waarvoor
 * `drawFurniture` een tekening heeft, en pakt dus elk type mee dat er later bij komt. De pagina
 * waar de meubels in staan, doet er niet toe: de test zet ze in een lege pagina en doet geen
 * verzoek naar de site. De viewport doet er dus ook niet toe: dit bestand draait in één project
 * (playwright.config.ts).
 */

const WIDTHS = [374, 588];
/** Tekeningen die plat liggen (UI-ICON, UI-VIEW): hun hoogte en plek in de cel zijn niet die van een rechtopstaand meubel. */
const FLAT: readonly string[] = ["rug", "puddle"];
/** De vijf typen van #175. */
const FIVE: readonly string[] = ["stool", "table", "plant", "statue", "piano"];
/**
 * Hoe hoog en breed een meubel minstens is, als deel van zijn cel, en hoeveel van de cel het vult. De
 * spec noemt geen maat. Voor de vijf typen van #175 ligt de grens ruim onder wat ze halen (hoogte
 * vanaf 0,70, breedte vanaf 0,42, vulling vanaf 0,20); voor elk ander type vangt ze alleen een lege
 * of piepkleine tekening, zodat een slanke cactus of een lage tv ook slaagt.
 */
const smallest = (type: string): { height: number; width: number; filled: number } =>
  FIVE.includes(type) ? { height: 0.4, width: 0.3, filled: 0.08 } : { height: 0.2, width: 0.2, filled: 0.04 };
/** Vanaf dit verschil in helderheid (van 255) ziet een blokje van `Ink.sketch` er anders uit. */
const VISIBLE = 24;

/** Een pixel telt als tekening vanaf deze dekking (van 255); met `solid` volledig. De rand van een lijn is half dekkend. */
const SETTINGS = { faint: 8, solid: 128, tolerance: 0.75 };

interface Item {
  readonly svg: string;
  /** Het gebied waar de tekening in moet blijven. */
  readonly quad: Quad;
  /** Een lijn over het bord; `onLine` telt hoeveel pixels met volle dekking binnen 1,5 pixel ervan liggen. */
  readonly line?: readonly [Point, Point];
}

interface Ink {
  /** Pixels met enige dekking buiten het gebied, met `tolerance` pixel speling. */
  readonly outside: number;
  /** Pixels met volle dekking in het gebied. */
  readonly solid: number;
  readonly box: { readonly minX: number; readonly maxX: number; readonly minY: number; readonly maxY: number } | null;
  /** Het aantal verschillende kleuren met volle dekking, op 4 bits per kanaal. */
  readonly colors: number;
  readonly onLine: number;
  /**
   * Een grof beeld voor de vergelijking tussen typen, ook binnen de omtrek: de gemiddelde helderheid
   * per blokje van 4 × 4 pixels, van 0 tot 255, of -255 waar minder dan de helft getekend is.
   */
  readonly sketch: readonly number[];
}

/** Tekent elke SVG in de pagina en meet de pixels. Draait in de browser, dus zonder verwijzingen naar buiten. */
async function measure(items: readonly Item[], width: number, height: number, settings: typeof SETTINGS): Promise<Ink[]> {
  const canvas = new OffscreenCanvas(width, height);
  const context = canvas.getContext("2d", { willReadFrequently: true });
  if (context === null) {
    throw new Error("geen canvas");
  }
  const results: Ink[] = [];
  for (const { svg, quad, line } of items) {
    const image = new Image();
    image.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">${svg}</svg>`)}`;
    await image.decode();
    context.clearRect(0, 0, width, height);
    context.drawImage(image, 0, 0, width, height);
    const { data } = context.getImageData(0, 0, width, height);
    const alphaAt = (x: number, y: number): number => data[(y * width + x) * 4 + 3] ?? 0;
    let [outside, solid, onLine] = [0, 0, 0];
    let box: { minX: number; maxX: number; minY: number; maxY: number } | null = null;
    const colors = new Set<number>();
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        const alpha = alphaAt(x, y);
        if (alpha <= settings.faint) {
          continue;
        }
        const [px, py] = [x + 0.5, y + 0.5];
        const within = quad.every((from, index) => {
          const to = quad[(index + 1) % 4] ?? from;
          return ((to.x - from.x) * (py - from.y) - (to.y - from.y) * (px - from.x)) / Math.hypot(to.x - from.x, to.y - from.y) >= -settings.tolerance;
        });
        if (!within) {
          outside++;
          continue;
        }
        box = box === null ? { minX: x, maxX: x, minY: y, maxY: y } : { minX: Math.min(box.minX, x), maxX: Math.max(box.maxX, x), minY: Math.min(box.minY, y), maxY: Math.max(box.maxY, y) };
        if (alpha > settings.solid) {
          solid++;
          const at = (y * width + x) * 4;
          colors.add(((data[at] ?? 0) >> 4) * 256 + ((data[at + 1] ?? 0) >> 4) * 16 + ((data[at + 2] ?? 0) >> 4));
          if (line !== undefined) {
            const [a, b] = line;
            const along = Math.max(0, Math.min(1, ((px - a.x) * (b.x - a.x) + (py - a.y) * (b.y - a.y)) / ((b.x - a.x) ** 2 + (b.y - a.y) ** 2)));
            if (Math.hypot(px - (a.x + along * (b.x - a.x)), py - (a.y + along * (b.y - a.y))) <= 1.5) {
              onLine++;
            }
          }
        }
      }
    }
    const sketch: number[] = [];
    for (let y = 0; y < height; y += 4) {
      for (let x = 0; x < width; x += 4) {
        let [drawn, light] = [0, 0];
        for (let index = 0; index < 16; index++) {
          const [px, py] = [x + (index % 4), y + Math.floor(index / 4)];
          if (px < width && py < height && alphaAt(px, py) > settings.solid) {
            const at = (py * width + px) * 4;
            drawn++;
            light += 0.299 * (data[at] ?? 0) + 0.587 * (data[at + 1] ?? 0) + 0.114 * (data[at + 2] ?? 0);
          }
        }
        sketch.push(drawn < 8 ? -255 : Math.round(light / drawn));
      }
    }
    results.push({ outside, solid, box, colors: colors.size, onLine, sketch });
  }
  return results;
}

async function ink(page: Page, board: BoardProjection, items: readonly Item[]): Promise<Ink[]> {
  return (await page.evaluate(`(${measure.toString()})(${JSON.stringify(items)}, ${board.width}, ${Math.ceil(board.height)}, ${JSON.stringify(SETTINGS)})`)) as Ink[];
}

function at<T>(list: readonly T[], index: number): T {
  const value = list[index];
  if (value === undefined) {
    throw new Error(`geen element ${index}`);
  }
  return value;
}

const quadOf = (board: BoardProjection, [row, col]: Cell): Quad => at(at(board.cells, row), col);

/** De typen waarvoor `drawFurniture` een tekening heeft; elke andere fout is een fout van de test. */
function drawableTypes(board: BoardProjection): ObjectType[] {
  return (Object.keys(OBJECT_CATALOG) as ObjectType[]).filter((type) => {
    try {
      drawFurniture(board, type, [[0, 0]]);
      return true;
    } catch (error) {
      if (!(error instanceof RangeError) || /R-OBJ-CAT/.test(error.message)) {
        throw error;
      }
      return false;
    }
  });
}

const area = ([a, b, c, d]: Quad): number => Math.abs((a.x * b.y - b.x * a.y + b.x * c.y - c.x * b.y + c.x * d.y - d.x * c.y + d.x * a.y - a.x * d.y) / 2);

/**
 * De cellen van een bord van 6 × 6 die de test tekent: elke tweede, als een schaakbord, en de twee
 * andere hoeken. Zo komt elke rij en kolom aan bod en blijft de test kort; de unit-tests lopen over
 * alle 36 cellen.
 */
const SPOTS: readonly Cell[] = Array.from({ length: 36 }, (_, index): Cell => [Math.floor(index / 6), index % 6]).filter(([row, col]) => (row + col) % 2 === 0 || (row + col) % 5 === 0);

const TYPES = drawableTypes(projectBoard(6, 374));

test("UI-ICON: de vijf typen van #175 hebben een tekening", () => {
  expect(TYPES).toEqual(expect.arrayContaining([...FIVE]));
});

for (const width of WIDTHS) {
  // Eén test per type: samen duren ze te lang voor de tijdslimiet van één test.
  for (const type of TYPES) {
    test(`UI-ICON: ${type} op één cel staat met schaduw en lijnen in zijn cel en is groot genoeg te zien, bij een bord van ${width} pixels`, async ({ page }) => {
      const board = projectBoard(6, width);
      await page.goto("about:blank");
      const items = SPOTS.map((spot): Item => ({ svg: at(drawFurniture(board, type, [spot]), 0).svg, quad: quadOf(board, spot) }));
      const found = await ink(page, board, items);
      found.forEach((one, index) => {
        const spot = at(SPOTS, index);
        const quad = quadOf(board, spot);
        const label = `${type} op [${spot.join(", ")}] bij ${width}`;
        expect(one.outside, `${label}: pixels buiten de cel`).toBe(0);
        expect(one.box, `${label}: niets getekend`).not.toBeNull();
        if (FLAT.includes(type) || one.box === null) {
          return;
        }
        const [cellHeight, cellWidth] = [quad[3].y - quad[0].y, quad[2].x - quad[3].x];
        expect((one.box.maxY - one.box.minY + 1) / cellHeight, `${label}: te laag`).toBeGreaterThanOrEqual(smallest(type).height);
        expect((one.box.maxX - one.box.minX + 1) / cellWidth, `${label}: te smal`).toBeGreaterThanOrEqual(smallest(type).width);
        expect(one.solid / area(quad), `${label}: te weinig vulling`).toBeGreaterThanOrEqual(smallest(type).filled);
        expect(one.colors, `${label}: te weinig kleuren, een plaatshouder`).toBeGreaterThanOrEqual(8);
        // Onderaan in de cel, met de schaduw erbij: de onderste pixel ligt in de onderste 15% van de cel.
        expect((one.box.maxY + 1 - quad[0].y) / cellHeight, `${label}: zweeft`).toBeGreaterThanOrEqual(0.85);
      });
    });
  }

  test(`UI-ICON: elk type heeft een eigen beeld, bij een bord van ${width} pixels`, async ({ page }) => {
    const board = projectBoard(6, width);
    await page.goto("about:blank");
    const sketches: (readonly number[])[] = [];
    for (const type of TYPES) {
      const [one] = await ink(page, board, [{ svg: at(drawFurniture(board, type, [[1, 1]]), 0).svg, quad: quadOf(board, [1, 1]) }]);
      sketches.push(one?.sketch ?? []);
    }
    TYPES.forEach((a, i) => {
      TYPES.slice(i + 1).forEach((b, j) => {
        const [x, y] = [at(sketches, i), at(sketches, i + 1 + j)];
        expect(Math.max(...x), `${a} is leeg`).toBeGreaterThanOrEqual(0);
        const either = x.filter((light, index) => light >= 0 || at(y, index) >= 0).length;
        const differ = x.filter((light, index) => Math.abs(light - at(y, index)) > VISIBLE).length;
        expect(differ / either, `${a} en ${b} lijken te veel op elkaar`).toBeGreaterThan(0.05);
      });
    });
  });

  test(`UI-ICON: een tafel over twee cellen is één doorlopend meubel in beide cellen; twee krukken laten ertussen ruimte, bij een bord van ${width} pixels`, async ({ page }) => {
    const board = projectBoard(6, width);
    await page.goto("about:blank");
    const [a, b] = [quadOf(board, [1, 3]), quadOf(board, [1, 4])];
    const both: Quad = [a[0], b[1], b[2], a[3]];
    const border: [Point, Point] = [board.project(4, 1), board.project(4, 2)];
    const [table, stools] = await ink(page, board, [
      { svg: drawFurniture(board, "table", [[1, 3], [1, 4]]).map((piece) => piece.svg).join(""), quad: both, line: border },
      { svg: drawFurniture(board, "stool", [[1, 3], [1, 4]]).map((piece) => piece.svg).join(""), quad: both, line: border },
    ]);
    expect(table?.outside).toBe(0);
    expect(table?.onLine, "de tafel loopt over de grens tussen de cellen").toBeGreaterThanOrEqual(8);
    expect(stools?.outside).toBe(0);
    expect(stools?.onLine, "twee krukken raken elkaar niet").toBe(0);
  });
}

test("ALG: de pixelmeting vangt wat buiten de cel valt: een schaduw, een lijn langs de rand, een lege tekening", async ({ page }) => {
  const board = projectBoard(6, 588);
  // De meting heeft 0,75 pixel speling, dus of ze een uitstekende pixel ziet, hangt af van waar de rand tussen twee
  // pixelrijen ligt. Hier ligt de bovenrand vast op een halve pixel, los van de maten van het bord.
  const drawn = quadOf(board, [2, 2]);
  const shift = Math.floor(drawn[0].y) + 0.5 - drawn[0].y;
  const quad = drawn.map(({ x, y }) => ({ x, y: y + shift })) as unknown as Quad;
  const [x, y] = [(quad[0].x + quad[1].x) / 2, quad[3].y - 8];
  await page.goto("about:blank");
  const [inside, shadow, edge, line, empty] = await ink(page, board, [
    { svg: `<ellipse cx="${x}" cy="${y}" rx="10" ry="4" fill="#000"/>`, quad },
    { svg: `<ellipse cx="${x}" cy="${y}" rx="10" ry="4" fill="#000" opacity="0.2" transform="translate(${quad[1].x - quad[0].x} 0)"/>`, quad },
    { svg: `<path d="M${quad[3].x} ${quad[3].y}L${quad[2].x} ${quad[2].y}" stroke="#000" stroke-width="6" fill="none"/>`, quad },
    { svg: `<path d="M${quad[0].x} ${quad[0].y}L${quad[1].x} ${quad[1].y}" stroke="#000" stroke-width="2" fill="none"/>`, quad },
    { svg: "<g/>", quad },
  ]);
  expect(inside?.outside).toBe(0);
  expect(inside?.solid).toBeGreaterThan(50);
  expect(shadow?.outside, "een doorschijnende schaduw naast de cel").toBeGreaterThan(0);
  expect(edge?.outside, "een lijn van 6 pixels over de onderrand steekt 3 pixels uit").toBeGreaterThan(0);
  expect(line?.outside, "een lijn van 2 pixels op de bovenrand steekt 1 pixel uit").toBeGreaterThan(0);
  expect(empty?.box).toBeNull();
});
