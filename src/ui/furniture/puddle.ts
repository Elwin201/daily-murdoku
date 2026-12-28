import type { Furniture } from "./furniture.js";
import { outlines } from "./outlines.js";
import { INK, lift, type Spot } from "./pen.js";

/** Maakt van een rand een golvende waterlijn, alleen naar binnen: zo blijft de plas binnen haar cellen. */
function wavy(edge: readonly Spot[]): Spot[] {
  const points = edge.flatMap(([x, y], index): Spot[] => {
    const [toX, toY] = edge[(index + 1) % edge.length] ?? [x, y];
    const pieces = Math.max(1, Math.round(Math.hypot(toX - x, toY - y) / 0.06));
    return Array.from({ length: pieces }, (_, piece): Spot => [x + ((toX - x) * piece) / pieces, y + ((toY - y) * piece) / pieces]);
  });
  return points.map(([x, y], index): Spot => {
    const [[aX, aY], [bX, bY]] = [points.at(index - 1) ?? [x, y], points[(index + 1) % points.length] ?? [x, y]];
    const depth = (0.045 * (1 + Math.sin(7 * x + 4 * y + 1) * Math.cos(6 * y - 3 * x))) / (Math.hypot(bX - aX, bY - aY) || 1);
    return [x - (bY - aY) * depth, y + (bX - aX) * depth];
  });
}

/** Een plas water met in elke cel een glinstering. */
export const puddle: Furniture = {
  flat: true,
  draw(pen, _width, _depth, cells) {
    pen.flat(outlines(cells, 0.1, 0.36).map(wavy), { fill: "#8fb9cc", stroke: INK, width: 0.016 });
    pen.flat(outlines(cells, 0.18, 0.3).map(wavy), { fill: "#a9cddb", stroke: "#c9e2ea", width: 0.012 });
    for (const [x, y] of cells) {
      const arc = (radius: number, from: number, to: number): Spot[] =>
        Array.from({ length: 9 }, (_, index): Spot => {
          const angle = ((from + ((to - from) * index) / 8) * Math.PI) / 180;
          return [x + 0.5 + radius * Math.cos(angle), y + 0.5 + radius * 0.8 * Math.sin(angle)];
        });
      pen.shape(lift(arc(0.24, 185, 260), 0), { stroke: "#fffaf0", width: 0.035 }, true);
      pen.shape(lift(arc(0.24, 275, 290), 0), { stroke: "#fffaf0", width: 0.035 }, true);
      pen.shape(lift(arc(0.18, 20, 100), 0), { stroke: "#6d9bb0", width: 0.018 }, true);
    }
  },
};
