import { FOCUS_COLOR } from "../src/ui/board-css.js";
import { expect, type Page } from "./fixtures.js";

/*
 * Meten op het schuine bord (spec UI-VIEW, besluit V88). De rechthoek om een schuine cel is groter
 * dan de cel zelf; daarom meten de specs hier het klikvlak (`elementFromPoint`), de getekende cel
 * (de vloeren in de tekening van het bord) en de pixels van het scherm. Coördinaten zijn CSS-pixels
 * vanaf de linkerbovenhoek van het venster. Eerst komt het bord in beeld (`showBoard`).
 */

export interface Point {
  x: number;
  y: number;
}

/** Een getekende cel: haar toegankelijke naam en haar hoeken: linksboven, rechtsboven, rechtsonder, linksonder. */
export interface DrawnCell {
  name: string;
  quad: [Point, Point, Point, Point];
}

/** Scrolt tot het hele bord in beeld is. Een punt buiten het venster is niet aan te klikken en niet te zien. */
export async function showBoard(page: Page): Promise<void> {
  const fits = await page.locator(".board").evaluate((board) => {
    board.scrollIntoView({ block: "center" });
    const { top, bottom } = board.getBoundingClientRect();
    return top >= 0 && bottom <= window.innerHeight;
  });
  expect(fits, "het hele bord past in het venster").toBe(true);
}

/**
 * De cellen in leesvolgorde, zoals ze getekend zijn: de vlakken van de vloer in de zichtbare
 * tekening, omgerekend naar het venster. Dit kijkt niet naar de knoppen, behalve voor de namen.
 */
export async function drawnCells(page: Page): Promise<DrawnCell[]> {
  await showBoard(page);
  const cells = await page.locator(".board").evaluate((board) => {
    const drawing = [...board.querySelectorAll<SVGSVGElement>(".board-drawing")].find((svg) => getComputedStyle(svg).display !== "none");
    const matrix = drawing?.getScreenCTM();
    if (drawing === undefined || matrix === null || matrix === undefined) throw new Error("het bord heeft geen zichtbare tekening");
    const quads = [...drawing.querySelectorAll(".floor path")].flatMap((path) =>
      (path.getAttribute("d") ?? "").split("M").filter(Boolean).map((part) =>
        part.replace("Z", "").split("L").map((pair) => {
          const [x, y] = pair.split(" ").map(Number);
          const point = new DOMPoint(x, y).matrixTransform(matrix);
          return { x: point.x, y: point.y };
        }),
      ),
    );
    quads.sort((a, b) => {
      const [first, second] = [a[0] ?? { x: 0, y: 0 }, b[0] ?? { x: 0, y: 0 }];
      return Math.abs(first.y - second.y) > 1 ? first.y - second.y : first.x - second.x;
    });
    const names = [...board.querySelectorAll(".cell")].map((cell) => cell.getAttribute("aria-label") ?? "");
    if (names.length !== quads.length) throw new Error(`${names.length} knoppen en ${quads.length} getekende cellen`);
    return quads.map((quad, index) => ({ name: names[index] ?? "", quad }));
  });
  return cells as DrawnCell[];
}

/** De getekende cel `[row, col]`. */
export async function drawnCell(page: Page, [row, col]: readonly [number, number]): Promise<DrawnCell> {
  const cells = await drawnCells(page);
  const cell = cells[row * Math.sqrt(cells.length) + col];
  if (cell === undefined) throw new Error(`geen getekende cel [${row}, ${col}]`);
  return cell;
}

/** Het punt in een getekende cel op `along` van links naar rechts en `down` van boven naar beneden, van 0 tot 1. */
export function pointIn({ quad: [tl, tr, br, bl] }: DrawnCell, along: number, down: number): Point {
  const mix = (a: number, b: number, part: number): number => a + (b - a) * part;
  return { x: mix(mix(tl.x, tr.x, along), mix(bl.x, br.x, along), down), y: mix(mix(tl.y, tr.y, along), mix(bl.y, br.y, along), down) };
}

/** Wat er langs een raster van punten over de speelvloer mis is (UI-VIEW). */
export interface ClickCheck {
  /** Het aantal gemeten punten. */
  points: number;
  /** Punten waar geen cel wordt aangeklikt. */
  holes: string[];
  /** Punten waar een andere cel wordt aangeklikt dan er getekend is, verder dan 1 CSS-pixel van de getekende grens. */
  wrong: string[];
}

/** Kijkt op elk punt van een raster van `step` CSS-pixels over de speelvloer welke cel daar wordt aangeklikt. */
export async function checkClickAreas(page: Page, step = 2): Promise<ClickCheck> {
  const cells = await drawnCells(page);
  return page.evaluate(
    ({ drawn, step }) => {
      const result = { points: 0, holes: [] as string[], wrong: [] as string[] };
      /** Hoe ver het punt binnen de cel ligt: de kleinste afstand tot een zijde, negatief erbuiten. */
      const depth = (quad: Array<{ x: number; y: number }>, x: number, y: number): number =>
        Math.min(
          ...quad.map((a, index) => {
            const b = quad[(index + 1) % quad.length] ?? a;
            return ((b.x - a.x) * (y - a.y) - (b.y - a.y) * (x - a.x)) / Math.hypot(b.x - a.x, b.y - a.y);
          }),
        );
      const corners = drawn.flatMap(({ quad }) => quad);
      const [left, right] = [Math.min(...corners.map(({ x }) => x)), Math.max(...corners.map(({ x }) => x))];
      const [top, bottom] = [Math.min(...corners.map(({ y }) => y)), Math.max(...corners.map(({ y }) => y))];
      for (let y = Math.ceil(top); y < bottom; y += step) {
        for (let x = Math.ceil(left); x < right; x += step) {
          if (!drawn.some(({ quad }) => depth(quad, x, y) >= 0)) continue;
          result.points++;
          const clicked = document.elementFromPoint(x, y)?.closest(".cell")?.getAttribute("aria-label");
          if (clicked === undefined || clicked === null) result.holes.push(`(${x}, ${y})`);
          else if (!drawn.some(({ name, quad }) => name === clicked && depth(quad, x, y) >= -1)) result.wrong.push(`(${x}, ${y}): ${clicked}`);
        }
      }
      return result;
    },
    { drawn: cells, step },
  );
}

/**
 * UI-MOBILE: de cellen waar geen vierkant van `side` bij `side` CSS-pixels in het klikvlak past, met
 * horizontale en verticale zijden. Elke cel is per pixel gemeten; een lege lijst is goed.
 */
export async function cellsWithoutSquare(page: Page, side = 44): Promise<string[]> {
  await showBoard(page);
  return page.locator(".board .cell").evaluateAll((cells, side) => {
    /** De kant van het grootste vierkant van aanklikbare punten in deze cel, vanaf (left, top) in stappen van een pixel. */
    const largest = (cell: Element, left: number, top: number, width: number, height: number): number => {
      let best = 0;
      let above = new Array<number>(width + 1).fill(0);
      for (let y = 0; y < height; y++) {
        const row = [0];
        for (let x = 0; x < width; x++) {
          const hit = document.elementFromPoint(left + x, top + y)?.closest(".cell") === cell;
          row.push(hit ? 1 + Math.min(row[x] ?? 0, above[x] ?? 0, above[x + 1] ?? 0) : 0);
          best = Math.max(best, row[x + 1] ?? 0);
        }
        above = row;
      }
      // `best` punten op een rij beslaan `best - 1` pixels.
      return best - 1;
    };
    return cells.flatMap((cell) => {
      const box = cell.getBoundingClientRect();
      const found = largest(cell, box.left + 0.25, box.top + 0.25, Math.ceil(box.width), Math.ceil(box.height));
      return found >= side ? [] : [`${cell.getAttribute("aria-label")}: ${found}`];
    });
  }, side);
}

/** Een kleur als [rood, groen, blauw], elk 0 tot en met 255. */
export type Rgb = [number, number, number];

/**
 * De pixels van het venster zoals ze nu op het scherm staan, met `perPixel` pixels per CSS-pixel. Is dat
 * er meer dan één, dan moet de test zelf `deviceScaleFactor` op die waarde zetten.
 */
export async function screenPixels(page: Page, perPixel = 1): Promise<(point: Point) => Rgb> {
  const shot = await page.screenshot({ scale: perPixel === 1 ? "css" : "device", animations: "disabled" });
  const { width, binary } = await page.evaluate(async (base64) => {
    const bytes = Uint8Array.from(atob(base64), (char) => char.charCodeAt(0));
    const image = await createImageBitmap(new Blob([bytes], { type: "image/png" }));
    const context = new OffscreenCanvas(image.width, image.height).getContext("2d");
    if (context === null) throw new Error("geen canvas");
    context.drawImage(image, 0, 0);
    const { data } = context.getImageData(0, 0, image.width, image.height);
    let binary = "";
    for (let start = 0; start < data.length; start += 8192) binary += String.fromCharCode(...data.subarray(start, start + 8192));
    return { width: image.width, binary: btoa(binary) };
  }, shot.toString("base64"));
  const data = Buffer.from(binary, "base64");
  return ({ x, y }) => {
    const at = (Math.floor(y * perPixel) * width + Math.floor(x * perPixel)) * 4;
    return [data[at] ?? 0, data[at + 1] ?? 0, data[at + 2] ?? 0];
  };
}

/** `#RRGGBB` als `Rgb`. */
export function hexToRgb(hex: string): Rgb {
  const value = Number.parseInt(hex.slice(1), 16);
  return [value >> 16, (value >> 8) & 255, value & 255];
}

/** Het grootste verschil tussen twee kleuren in een van de drie kanalen. */
export function colorDistance(a: Rgb, b: Rgb): number {
  return Math.max(Math.abs(a[0] - b[0]), Math.abs(a[1] - b[1]), Math.abs(a[2] - b[2]));
}

/** Verbergt een deel van de tekening, voer `measure` uit en laat het weer zien. */
export async function without<T>(page: Page, selector: string, measure: () => Promise<T>): Promise<T> {
  const style = await page.addStyleTag({ content: `${selector}{visibility:hidden}` });
  const result = await measure();
  await style.evaluate((element) => (element as Element).remove());
  return result;
}

/** Hoe ver het punt binnen de cel ligt, in CSS-pixels; negatief is erbuiten. */
export function depth({ quad }: DrawnCell, { x, y }: Point): number {
  return Math.min(
    ...quad.map((a, index) => {
      const b = quad[(index + 1) % 4] ?? a;
      return ((b.x - a.x) * (y - a.y) - (b.y - a.y) * (x - a.x)) / Math.hypot(b.x - a.x, b.y - a.y);
    }),
  );
}

/** Elke pixel van het venster rond het bord. */
export async function boardPoints(page: Page): Promise<Point[]> {
  const box = await page.locator(".board").boundingBox();
  if (box === null) throw new Error("geen bord");
  const points: Point[] = [];
  for (let y = Math.max(0, Math.floor(box.y)); y < box.y + box.height; y++) for (let x = Math.max(0, Math.floor(box.x)); x < Math.min(box.x + box.width, page.viewportSize()?.width ?? 0); x++) points.push({ x: x + 0.5, y: y + 0.5 });
  return points;
}

/** De pixels van een schermafbeelding (`screenPixels`). */
export type Pixels = (point: Point) => Rgb;

/** Een verschil dat Chromium zelf maakt als hij hetzelfde bord opnieuw tekent: gemeten hoogstens 4 van de 255. */
export const NOISE = 8;

/** De punten waar twee schermafbeeldingen verschillen. */
export const changed = (points: readonly Point[], a: Pixels, b: Pixels): Point[] => points.filter((point) => colorDistance(a(point), b(point)) > NOISE);

/**
 * UI-A11Y: is de focusrand van cel `at` te zien, in de vorm van de cel? Kijkt naar de pixels vlak binnen
 * alle vier de zijden, in het midden en dicht bij het eind (daar loopt nooit een kamernaam over de rand).
 */
export async function hasFocusRing(page: Page, at: readonly [number, number]): Promise<boolean> {
  const cell = await drawnCell(page, at);
  const pixels = await screenPixels(page);
  const blue = hexToRgb(FOCUS_COLOR);
  return [0.5, 0.85].every((along) =>
    [
      { edge: pointIn(cell, along, 0), dx: 0, dy: 2 },
      { edge: pointIn(cell, along, 1), dx: 0, dy: -2 },
      { edge: pointIn(cell, 0, along), dx: 2, dy: 0 },
      { edge: pointIn(cell, 1, along), dx: -2, dy: 0 },
    ].every(({ edge, dx, dy }) => colorDistance(pixels({ x: edge.x + dx, y: edge.y + dy }), blue) < 40),
  );
}

/** UI-BLOCK: de cellen ("r,c") die op het scherm gearceerd zijn: strepen van de zichtbare tekening met hun midden in de cel. */
export async function hatchedCells(page: Page): Promise<string[]> {
  const cells = await drawnCells(page);
  const size = Math.sqrt(cells.length);
  const middles = await page.locator(".board").evaluate((board) => {
    const hatch = [...board.querySelectorAll<SVGPathElement>(".board-drawing .hatch")].find((path) => path.checkVisibility());
    const matrix = hatch?.getScreenCTM();
    if (hatch === undefined || matrix === null || matrix === undefined) throw new Error("geen zichtbare arcering");
    const style = getComputedStyle(hatch);
    if (style.stroke === "none" || Number(style.opacity) < 0.1) return [];
    return (hatch.getAttribute("d") ?? "").split("M").filter(Boolean).map((line) => {
      const [x0 = 0, y0 = 0, x1 = 0, y1 = 0] = line.split(/[L ]/).map(Number);
      const point = new DOMPoint((x0 + x1) / 2, (y0 + y1) / 2).matrixTransform(matrix);
      return { x: point.x, y: point.y };
    });
  });
  return cells.flatMap(({ quad: [tl, tr, br, bl] }, index) => {
    const left = Math.max(tl.x, bl.x);
    const right = Math.min(tr.x, br.x);
    const lines = middles.filter(({ x, y }) => x > left && x < right && y > tl.y && y < bl.y).length;
    return lines >= 3 ? [`${Math.floor(index / size)},${index % size}`] : [];
  });
}
