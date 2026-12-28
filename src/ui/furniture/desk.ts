import type { Furniture } from "./furniture.js";
import { circle, front, INK, lift, rectangle } from "./pen.js";

const HEIGHT = 0.5;
const PEDESTAL = 0.24;

/** Een schrijfbureau: twee ladeblokken tot op de grond, een groen vloeiblad met papier en een bankierslamp. */
export const desk: Furniture = {
  plumb: true,
  spansBeside: true,
  spansBehind: true,
  draw(pen, width, depth) {
    const [left, right, back, edge] = [0.14, width - 0.14, 0.42, depth - 0.14];
    const [bodyBack, bodyFront] = [back + 0.03, edge - 0.03];
    const under = HEIGHT - 0.06;
    pen.shadow(rectangle(left + 0.02, bodyBack, right - left - 0.04, bodyFront - bodyBack));
    // Tussen de ladeblokken sluit een schot de voetenruimte af.
    pen.prism(rectangle(left + 0.1, bodyBack, right - left - 0.2, 0.05), 0, under, { top: "#4e2f22", side: "#4e2f22" });
    for (const x of [left + 0.02, right - 0.02 - PEDESTAL]) {
      pen.prism(rectangle(x, bodyBack, PEDESTAL, bodyFront - bodyBack), 0, under, { top: "#7a4632", side: "#7a4632" });
      for (const z of [0.04, 0.18, 0.32]) {
        pen.shape(front(x + 0.025, PEDESTAL - 0.05, z, z + 0.115, bodyFront), { fill: "#96593f", stroke: INK, width: 0.01 });
        pen.shape(front(x + PEDESTAL / 2 - 0.03, 0.06, z + 0.045, z + 0.075, bodyFront), { fill: "#e3c06a" });
      }
    }
    pen.prism(rectangle(left, back, right - left, edge - back), under, HEIGHT, { top: "#8e5139", side: "#7a4632" });
    // Een vloeiblad per cel: over twee cellen onder of naast elkaar is het een bureau voor twee.
    const [wide, deep] = [(right - left - 0.06) / width, (edge - back - 0.04) / depth];
    for (let row = 0; row < depth; row++) {
      for (let col = 0; col < width; col++) {
        pen.shape(lift(rectangle(left + 0.05 + col * wide, back + 0.04 + row * deep, wide - 0.04, deep - 0.04), HEIGHT), { fill: "#4f7358", stroke: "#d3b160", width: 0.014 });
      }
    }

    const [x, y] = [right - 0.34, edge - 0.21];
    pen.shape(lift([[x - 0.08, y - 0.08], [x + 0.12, y - 0.11], [x + 0.16, y + 0.1], [x - 0.04, y + 0.13]], HEIGHT + 0.005), { fill: "#fffaf0", stroke: INK, width: 0.01 });
    for (const line of [-0.04, 0.01, 0.06]) {
      pen.shape(lift([[x - 0.03 + line * 0.2, y + line], [x + 0.11 + line * 0.2, y + line - 0.02]], HEIGHT + 0.005), { stroke: "#8d8378", width: 0.012 }, true);
    }

    const lamp = [left + 0.17, back + 0.13] as const;
    pen.shape(lift(circle(lamp, 0.07), HEIGHT), { fill: "#c79a45", stroke: INK });
    pen.upright([...lamp, HEIGHT], "M0 0L0 -16", { stroke: "#c79a45", width: 0.03 });
    pen.upright([...lamp, HEIGHT], "M-14 -13C-14 -27 14 -27 14 -13Z", { fill: "#5f9a72", stroke: INK });
  },
};
