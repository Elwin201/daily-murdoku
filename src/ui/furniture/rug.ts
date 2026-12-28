import type { Furniture } from "./furniture.js";
import { outlines } from "./outlines.js";
import { INK, type Spot } from "./pen.js";

/** Een geweven tapijt met een sierrand, in elke cel een ruit en een kleine ruit ertussen. */
export const rug: Furniture = {
  flat: true,
  draw(pen, _width, _depth, cells) {
    pen.flat(outlines(cells, 0.13, 0.05), { fill: "#a2473b", stroke: INK, width: 0.016 });
    pen.flat(outlines(cells, 0.175, 0.03), { stroke: "#e6c98f", width: 0.022 });
    pen.flat(outlines(cells, 0.215, 0.02), { fill: "#8a372e", stroke: "#6d2a24", width: 0.008 });
    const diamond = (x: number, y: number, half: number): Spot[] => [[x, y - half], [x + half, y], [x, y + half], [x - half, y]];
    for (const [x, y] of cells) {
      pen.flat([diamond(x + 0.5, y + 0.5, 0.23)], { fill: "#e6c98f", stroke: INK, width: 0.008 });
      pen.flat([diamond(x + 0.5, y + 0.5, 0.17)], { fill: "#5f7d78" });
      pen.flat([diamond(x + 0.5, y + 0.5, 0.07)], { fill: "#e6c98f" });
      for (const [stepX, stepY] of [[1, 0], [0, 1]] as const) {
        if (cells.some((cell) => cell[0] === x + stepX && cell[1] === y + stepY)) {
          pen.flat([diamond(x + 0.5 + stepX / 2, y + 0.5 + stepY / 2, 0.09)], { fill: "#c98f4e" });
        }
      }
    }
  },
};
