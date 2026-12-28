import { inflateSync } from "node:zlib";
import { colorDistance, type DrawnCell, type Point, type Rgb } from "./bord.js";
import type { Page } from "./fixtures.js";

/*
 * Hulpfuncties voor de pixelmetingen van de meubels op het bord (story #178): wat de tests in
 * meubels-op-bord.spec.ts en meubels-op-bord-aanvulling.spec.ts delen.
 */

export type Pixels = (point: Point) => Rgb;

/** Een verschil dat Chromium zelf maakt als hij hetzelfde bord opnieuw tekent: gemeten hoogstens 4 van de 255. */
export const NOISE = 8;

/** Hoe donker een pixel is, van 0 tot 255. */
export const gray = ([r, g, b]: Rgb): number => 0.2126 * r + 0.7152 * g + 0.0722 * b;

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
  const width = page.viewportSize()?.width ?? 0;
  const points: Point[] = [];
  for (let y = Math.max(0, Math.floor(box.y)); y < box.y + box.height; y++) {
    for (let x = Math.max(0, Math.floor(box.x)); x < Math.min(box.x + box.width, width); x++) points.push({ x: x + 0.5, y: y + 0.5 });
  }
  return points;
}

/** De punten waar twee schermafbeeldingen verschillen. */
export const changed = (points: readonly Point[], a: Pixels, b: Pixels): Point[] => points.filter((point) => colorDistance(a(point), b(point)) > NOISE);

/**
 * De punten waar twee schermafbeeldingen echt verschillen. Chromium rastert een dunne lijn van het vloerpatroon soms
 * een tikje anders na een stap op de pagina: een handvol pixels, tot ruim 15 van de 255. Een echte verandering raakt
 * er veel meer of is groter; die telt hier wel.
 */
export const differing = (points: readonly Point[], a: Pixels, b: Pixels): Point[] => {
  const moved = changed(points, a, b);
  return moved.length <= 12 && moved.every((point) => colorDistance(a(point), b(point)) <= 40) ? [] : moved;
};

/** De pixels van een cel, los van de lijn of muur eromheen. */
export function pixelsOf(points: readonly Point[], drawn: DrawnCell): Point[] {
  // Eerst de rechthoek om de cel: dat scheelt bijna alle punten een berekening.
  const [left, right] = [Math.min(...drawn.quad.map(({ x }) => x)), Math.max(...drawn.quad.map(({ x }) => x))];
  const [top, bottom] = [Math.min(...drawn.quad.map(({ y }) => y)), Math.max(...drawn.quad.map(({ y }) => y))];
  return points.filter((point) => point.x > left && point.x < right && point.y > top && point.y < bottom && depth(drawn, point) > 4);
}

/** Verbergt wat `selector` kiest, voert `measure` uit en laat het weer zien. */
export async function without<T>(page: Page, selector: string, measure: () => Promise<T>): Promise<T> {
  const style = await page.addStyleTag({ content: `${selector}{visibility:hidden}` });
  const result = await measure();
  await style.evaluate((element) => (element as Element).remove());
  return result;
}

/** Haalt de focus en de muis weg: de focusrand of een aanwijzer hoort niet bij wat het bord toont. */
export async function settle(page: Page): Promise<void> {
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
  await page.mouse.move(0, 0);
}

/** Leest een PNG van 8 bits per kleur, zonder interlace, zoals Chromium hem maakt: breedte, hoogte en de kleuren per pixel. */
function decodePng(png: Buffer): { width: number; height: number; at: (x: number, y: number) => Rgb } {
  let width = 0;
  let height = 0;
  let channels = 3;
  const parts: Buffer[] = [];
  for (let offset = 8; offset < png.length; ) {
    const length = png.readUInt32BE(offset);
    const type = png.toString("latin1", offset + 4, offset + 8);
    const body = png.subarray(offset + 8, offset + 8 + length);
    if (type === "IHDR") {
      width = body.readUInt32BE(0);
      height = body.readUInt32BE(4);
      channels = body[9] === 6 ? 4 : 3;
      if (body[8] !== 8 || (body[9] !== 6 && body[9] !== 2) || body[12] !== 0) throw new Error("een PNG die deze lezer niet kent");
    } else if (type === "IDAT") parts.push(body);
    offset += length + 12;
  }
  const raw = inflateSync(Buffer.concat(parts));
  const stride = width * channels;
  const out = Buffer.alloc(stride * height);
  for (let y = 0; y < height; y++) {
    const filter = raw[y * (stride + 1)] ?? 0;
    for (let x = 0; x < stride; x++) {
      const value = raw[y * (stride + 1) + 1 + x] ?? 0;
      const left = x >= channels ? (out[y * stride + x - channels] ?? 0) : 0;
      const up = y > 0 ? (out[(y - 1) * stride + x] ?? 0) : 0;
      const upLeft = y > 0 && x >= channels ? (out[(y - 1) * stride + x - channels] ?? 0) : 0;
      let predicted = 0;
      if (filter === 1) predicted = left;
      else if (filter === 2) predicted = up;
      else if (filter === 3) predicted = (left + up) >> 1;
      else if (filter === 4) {
        const estimate = left + up - upLeft;
        const [dLeft, dUp, dUpLeft] = [Math.abs(estimate - left), Math.abs(estimate - up), Math.abs(estimate - upLeft)];
        predicted = dLeft <= dUp && dLeft <= dUpLeft ? left : dUp <= dUpLeft ? up : upLeft;
      }
      out[y * stride + x] = (value + predicted) & 255;
    }
  }
  return { width, height, at: (x, y) => [out[y * stride + x * channels] ?? 0, out[y * stride + x * channels + 1] ?? 0, out[y * stride + x * channels + 2] ?? 0] };
}

/**
 * De pixels van het bord zoals ze nu op het scherm staan, in de coördinaten van het venster, als `screenPixels`
 * in bord.ts, maar alleen van het bord en gelezen in Node: dat scheelt veel tijd bij een breed venster. Een punt
 * buiten het bord geeft zwart.
 */
export async function boardShot(page: Page): Promise<Pixels> {
  const box = await page.locator(".board").boundingBox();
  if (box === null) throw new Error("geen bord");
  const viewport = page.viewportSize();
  const left = Math.max(0, Math.floor(box.x));
  const top = Math.max(0, Math.floor(box.y));
  const right = Math.min(viewport?.width ?? 0, Math.ceil(box.x + box.width));
  const bottom = Math.min(viewport?.height ?? 0, Math.ceil(box.y + box.height));
  const image = decodePng(await page.screenshot({ scale: "css", animations: "disabled", clip: { x: left, y: top, width: right - left, height: bottom - top } }));
  return ({ x, y }) => {
    const [col, row] = [Math.floor(x) - left, Math.floor(y) - top];
    return col < 0 || row < 0 || col >= image.width || row >= image.height ? [0, 0, 0] : image.at(col, row);
  };
}
