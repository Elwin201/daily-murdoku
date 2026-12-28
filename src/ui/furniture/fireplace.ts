import type { Furniture } from "./furniture.js";
import { front, INK, rectangle, type Spot3 } from "./pen.js";

const [BACK, FRONT] = [0.68, 0.84];
const FLAME = "M0 0C-14 0 -13 -14 -6 -21C-5 -16 -3 -15 -2 -17C-3 -25 0 -31 4 -36C4 -26 13 -20 11 -9C10 -3 6 0 0 0Z";

function scaled(path: string, size: number): string {
  return path.replace(/-?[\d.]+/g, (value) => String(Number(value) * size));
}

/** Een bakstenen haard met een brandend vuur onder een boog, een klok en twee kaarsen op de schouw. */
export const fireplace: Furniture = {
  plumb: true,
  spansBeside: true,
  draw(pen, width) {
    // Over twee cellen lager en tot dichter bij de rand, met kleinere spullen: zo blijft hij na het passend maken breed.
    const [side, height, size] = width > 1 ? [0.13, 0.72, 0.75] : [0.19, 0.84, 1];
    const [left, right, middle] = [side, width - side, width / 2];
    pen.shadow(rectangle(left, BACK, right - left, FRONT - BACK + 0.04));
    pen.prism(rectangle(left - 0.03, FRONT - 0.04, right - left + 0.06, 0.08), 0, 0.05, { top: "#cfc4b0", side: "#b5aa96", line: 0.012 });
    pen.prism(rectangle(left, BACK, right - left, FRONT - BACK), 0.04, height, { top: "#a85a42", side: "#b8654a" });

    // De voegen: per laag een halve steen verschoven.
    const layers = 7;
    const layer = (height - 0.05) / layers;
    for (let index = 0; index < layers; index++) {
      const z = 0.05 + index * layer;
      if (index > 0) {
        pen.shape([[left, FRONT, z], [right, FRONT, z]], { stroke: "#e0b59a", width: 0.01 }, true);
      }
      for (let x = left + (index % 2 === 0 ? 0.14 : 0.07); x < right - 0.02; x += 0.14) {
        pen.shape([[x, FRONT, z], [x, FRONT, z + layer]], { stroke: "#e0b59a", width: 0.01 }, true);
      }
    }

    const half = 0.21 + (width - 1) * 0.35;
    const arch = Array.from({ length: 13 }, (_, step): Spot3 => {
      const angle = (Math.PI * step) / 12;
      return [middle - half * Math.cos(angle), FRONT, height - 0.36 + 0.26 * Math.sin(angle)];
    });
    pen.shape([[middle - half, FRONT, 0.05], ...arch, [middle + half, FRONT, 0.05]], { fill: "#2f2320", stroke: INK, width: 0.024 });
    for (const x of width > 1 ? [middle - 0.3, middle + 0.3, middle] : [middle]) {
      pen.upright([x, FRONT, 0.09], scaled(FLAME, size), { fill: "#d9622b" });
      pen.upright([x, FRONT, 0.09], scaled(FLAME, size * 0.65), { fill: "#f2b33d" });
      pen.shape(front(x - 0.15, 0.3, 0.05, 0.11, FRONT), { fill: "#7a5236", stroke: INK, width: 0.01 });
    }

    pen.prism(rectangle(left - 0.05, BACK, right - left + 0.1, FRONT - BACK + 0.05), height, height + 0.08, { top: "#efe4cd", side: "#dccdb0" });
    const [mantel, top] = [FRONT - 0.07, height + 0.08];
    for (const x of [left + 0.05, right - 0.05]) {
      pen.upright([x, mantel, top], scaled("M-3 0L-3 -15L3 -15L3 0Z", size), { fill: "#f7efdc", stroke: INK });
      pen.upright([x, mantel, top], scaled("M0 -16C-4 -19 -2 -22 0 -26C2 -22 4 -19 0 -16Z", size), { fill: "#f2b33d", stroke: INK, width: 0.008 });
    }
    const clock = [middle, mantel, top] as const;
    pen.upright(clock, scaled("M-15 0L-15 -5L-12 -7L-12 -17C-12 -33 12 -33 12 -17L12 -7L15 -5L15 0Z", size), { fill: "#7a4632", stroke: INK, width: 0.016 });
    pen.upright(clock, scaled("M-8.5 -17C-8.5 -28.5 8.5 -28.5 8.5 -17C8.5 -5.5 -8.5 -5.5 -8.5 -17Z", size), { fill: "#fffaf0", stroke: INK, width: 0.01 });
    pen.upright(clock, scaled("M0 -23L0 -17L4 -15", size), { stroke: INK, width: 0.014 });
  },
};
