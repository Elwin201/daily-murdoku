import { screenPixels, showBoard } from "./bord.js";
import type { Page } from "./fixtures.js";

/*
 * Het klikvlak tegenover de lijn die de speler ziet, met twee bronnen die niets van elkaar weten
 * (spec UI-VIEW, besluit V88). `schuin-bord.spec.ts` vergelijkt het klikvlak met de vloer uit de
 * tekening; die komen allebei uit hetzelfde rekenmodel. Hier komt de grens van het klikvlak uit
 * `document.elementFromPoint` (wat een klik raakt) en de lijn uit de pixels van een schermafbeelding
 * (wat de speler ziet). Het midden van de lijn of muur is de grens (UI-VIEW).
 */

/** Eén meetpunt: waar het klikvlak wisselt, en wat voor lijn er volgens de pixels ligt. */
export interface LineSample {
  /** `x`: een verticale lijn, gemeten langs een rij; `y`: een horizontale lijn, gemeten langs een kolom. */
  axis: "x" | "y";
  /** De cellen aan weerszijden ("r,c"), of "-" buiten het bord. */
  between: [string, string];
  /** Waar het klikvlak wisselt, langs `axis`, in CSS-pixels vanaf de linkerbovenhoek van het venster. */
  flip: number;
  /** Het punt langs de lijn, op de andere as. */
  at: number;
  /** Is het een muur of de rand van het bord (anders een dunne lijn)? */
  thick: boolean;
  /** Een reden om dit punt niet met de pixels te vergelijken: er ligt iets anders dan de lijn. */
  skip: string | null;
}

/** Wat de pixels op een meetpunt zeggen. */
export interface LineReading extends LineSample {
  /** Het midden van de donkere strook, langs `axis`. */
  center: number;
  /** Hoe breed de strook is, omgerekend naar inkt van de muren (CSS-pixels). */
  inkWidth: number;
}

/** De kamer ("r,c" naar kamer-id) van een puzzel: de orakel voor muur of dunne lijn. */
export type RoomOf = (row: number, col: number) => string | undefined;

/** Zoekt in de browser alle grenzen van klikvlakken: tussen buurcellen en met de buitenwereld. */
export async function clickBoundaries(page: Page, size: number, roomOf: RoomOf): Promise<{ samples: LineSample[]; anomalies: string[] }> {
  await showBoard(page);
  const rooms: string[][] = Array.from({ length: size }, (_, r) => Array.from({ length: size }, (_, c) => roomOf(r, c) ?? "?"));
  return page.evaluate(
    ({ n, rooms }) => {
      const samples: LineSample[] = [];
      const anomalies: string[] = [];
      const cellAt = (x: number, y: number): HTMLElement | null => document.elementFromPoint(x, y)?.closest<HTMLElement>(".cell") ?? null;
      const idAt = (x: number, y: number): string => {
        const cell = cellAt(x, y);
        return cell === null ? "-" : `${cell.dataset.row},${cell.dataset.col}`;
      };
      const frame = document.querySelector(".board")?.getBoundingClientRect();
      if (frame === undefined) throw new Error("geen bord");
      // Wat boven de vloer of op de rand kan liggen en de pixels bij een lijn kan storen: kamernamen, pionnen, kruisen en nummers.
      const covers = [...document.querySelectorAll(".room-name, .chip, .cross, .axis span")].map((element) => element.getBoundingClientRect());
      const blocked = (id: string): boolean => {
        const [row, col] = id.split(",");
        return document.querySelector(`.cell.blocked[data-row="${row}"][data-col="${col}"]`) !== null;
      };
      /** De plek tussen `from` (waar het punt `id` geeft) en `to` (waar iets anders staat), op 1/10^5 pixel. */
      const bisect = (from: number, to: number, at: (t: number) => string): number => {
        const first = at(from);
        let [a, b] = [from, to];
        for (let step = 0; step < 24; step++) {
          const middle = (a + b) / 2;
          if (at(middle) === first) a = middle;
          else b = middle;
        }
        return (a + b) / 2;
      };
      /** Loopt van `from` naar `to` in stappen van een kwart pixel en geeft elke plek waar de cel wisselt. */
      const flips = (from: number, to: number, at: (t: number) => string, max = Number.POSITIVE_INFINITY): Array<{ before: string; after: string; flip: number }> => {
        const result: Array<{ before: string; after: string; flip: number }> = [];
        const direction = Math.sign(to - from);
        let [previous, last] = [at(from), from];
        for (let t = from + direction * 0.25; direction * (to - t) >= 0; t += direction * 0.25) {
          const id = at(t);
          if (id !== previous) result.push({ before: previous, after: id, flip: bisect(last, t, at) });
          if (result.length >= max) break;
          [previous, last] = [id, t];
        }
        return result;
      };
      const underCover = (x: number, y: number): boolean => covers.some((box) => x > box.left - 8 && x < box.right + 8 && y > box.top - 8 && y < box.bottom + 8);
      const note = (axis: "x" | "y", a: string, b: string, flip: number, at: number, thick: boolean): void => {
        const skip = blocked(a) || blocked(b) ? "arcering" : underCover(axis === "x" ? flip : at, axis === "x" ? at : flip) ? "kamernaam, pion, kruis of nummer" : null;
        samples.push({ axis, between: [a, b], flip, at, thick, skip });
      };

      // Verticale lijnen: langs elke rij, op drie hoogtes. Tussen de cellen van een rij ligt precies één wissel.
      const rowScans: Array<{ row: number; y: number; flips: number[] }> = [];
      for (let row = 0; row < n; row++) {
        const box = document.querySelector(`.cell[data-row="${row}"][data-col="0"]`)?.getBoundingClientRect();
        if (box === undefined) throw new Error(`geen cel [${row}, 0]`);
        for (const part of [0.55, 0.75, 0.88]) {
          const y = box.top + part * box.height;
          const found = flips(frame.left - 30, frame.right + 30, (x) => idAt(x, y));
          const expected = ["-", ...Array.from({ length: n }, (_, col) => `${row},${col}`), "-"];
          const order = found.length === 0 ? [] : [found[0]?.before ?? "", ...found.map((step) => step.after)];
          if (order.join(" ") !== expected.join(" ")) anomalies.push(`rij ${row + 1} op y=${y.toFixed(1)}: ${order.join(" ")}`);
          else {
            found.forEach(({ before, after, flip }, index) => {
              const [a, b] = [index === 0 ? "-" : before, index === n ? "-" : after];
              const wall = index === 0 || index === n || rooms[row]?.[index - 1] !== rooms[row]?.[index];
              note("x", a, b, flip, y, wall);
            });
            rowScans.push({ row, y, flips: found.map((step) => step.flip) });
          }
        }
      }

      // Horizontale lijnen: langs elke kolom, op twee plaatsen naast het midden van de kolom.
      for (let col = 0; col < n; col++) {
        for (let line = 0; line <= n; line++) {
          // Het midden van de kolom, vlak boven of onder de lijn, uit de wissels van de rij daar.
          const scan = rowScans.filter(({ row }) => row === Math.min(line === 0 ? 0 : line - 1, n - 1)).at(-1);
          if (scan === undefined) continue;
          const [left, right] = [scan.flips[col] ?? 0, scan.flips[col + 1] ?? 0];
          for (const offset of [-10, 10]) {
            const x = (left + right) / 2 + offset;
            const here = `${line === 0 ? 0 : line - 1},${col}`;
            const toward = line === 0 ? -1 : 1;
            const reach = 140;
            const found = flips(scan.y, scan.y + toward * reach, (y) => idAt(x, y), 1)[0];
            const expected = line === 0 ? "-" : line === n ? "-" : `${line},${col}`;
            if (found === undefined || found.before !== here || found.after !== expected) {
              anomalies.push(`kolom ${col + 1}, lijn ${line} op x=${x.toFixed(1)}: ${found?.before ?? "?"} naar ${found?.after ?? "?"}, verwacht ${here} naar ${expected}`);
              continue;
            }
            const wall = line === 0 || line === n || rooms[line - 1]?.[col] !== rooms[line]?.[col];
            if (line === 0) note("y", "-", here, found.flip, x, wall);
            else note("y", here, expected, found.flip, x, wall);
          }
        }
      }
      return { samples, anomalies };
    },
    { n: size, rooms },
  );
}

const luminance = ([r, g, b]: [number, number, number]): number => 0.2126 * r + 0.7152 * g + 0.0722 * b;

/** De helderheid van de inkt van de muren (#2B2622). */
const INK_LUMINANCE = luminance([0x2b, 0x26, 0x22]);

/**
 * Leest van elk meetpunt het midden en de breedte van de strook in de pixels van het scherm. Het vloerpatroon is
 * dan even weg, en de meubels ook: de meting vergelijkt met een vloer van één kleur, en een tegel, stip of
 * tafelblad naast de lijn verschuift het midden. Dat de lijn ook op elk patroon te zien is, meet
 * vloerpatronen.spec.ts, en dat een meubel geen muur bedekt meubels-op-bord.spec.ts.
 */
export async function readLines(page: Page, samples: readonly LineSample[], reach = 6): Promise<LineReading[]> {
  const plain = await page.addStyleTag({ content: ".floor-patterns,.furniture{visibility:hidden}" });
  const pixels = await screenPixels(page);
  await plain.evaluate((style) => (style as Element).remove());
  return samples
    .filter((sample) => sample.skip === null)
    .map((sample) => {
      const base = Math.round(sample.flip) - reach;
      const lights = Array.from({ length: 2 * reach + 1 }, (_, index) => {
        const along = base + index + 0.5;
        return luminance(sample.axis === "x" ? pixels({ x: along, y: sample.at }) : pixels({ x: sample.at, y: along }));
      });
      // De vloer aan weerszijden: de eerste en de laatste pixel. Wat er donkerder is, is lijn.
      const [before, after] = [lights[0] ?? 0, lights[lights.length - 1] ?? 0];
      // Per pixel hoeveel ervan inkt is (0 tot 1), uit hoe ver hij van zijn vloer naar de inkt is. Het
      // midden van de strook is het zwaartepunt van die dekking.
      const ink = lights.map((light, index) => {
        const floor = index < reach ? before : after;
        return Math.min(1, Math.max(0, (floor - light) / (floor - INK_LUMINANCE)));
      });
      const total = ink.reduce((sum, value) => sum + value, 0);
      const center = total === 0 ? Number.NaN : ink.reduce((sum, value, index) => sum + value * (base + index + 0.5), 0) / total;
      return { ...sample, center, inkWidth: total };
    });
}
