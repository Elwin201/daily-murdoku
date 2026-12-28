import type { Furniture } from "./furniture.js";
import { circle, INK, lift, rectangle } from "./pen.js";

const HEIGHT = 0.4;

/** Een houten tafel met een fruitschaal in het midden; een tafel over twee cellen is aan beide kanten gedekt. */
export const table: Furniture = {
  spansBeside: true,
  spansBehind: true,
  draw(pen, width, depth) {
    const [left, right, back, front] = [0.15, width - 0.15, 0.36, depth - 0.14];
    const [x, y] = [width / 2, (back + front) / 2];
    pen.shadow(rectangle(left + 0.04, back + 0.02, right - left - 0.06, front - back - 0.02));
    for (const [legX, legY] of [[left + 0.04, back + 0.04], [right - 0.12, back + 0.04], [left + 0.04, front - 0.12], [right - 0.12, front - 0.12]] as const) {
      pen.prism(rectangle(legX, legY, 0.08, 0.08), 0, HEIGHT - 0.07, { top: "#5a3f2b", side: "#7a5638", line: 0.01 });
    }
    pen.prism(rectangle(left, back, right - left, front - back), HEIGHT - 0.07, HEIGHT, { top: "#b98a5e", side: "#8f6540" });
    for (const part of [0.25, 0.5, 0.75]) {
      // De planken lopen in de lengte van de tafel.
      const plank = depth > width
        ? [[left + part * (right - left), back + 0.03], [left + part * (right - left), front - 0.03]] as const
        : [[left + 0.03, back + part * (front - back)], [right - 0.03, back + part * (front - back)]] as const;
      pen.shape(lift(plank, HEIGHT), { stroke: "#9c7048" }, true);
    }
    for (const side of [-1, 1]) {
      const plate = [x + side * (width - 1) * 0.52, y + side * (depth - 1) * 0.5] as const;
      if (width > 1 || depth > 1) {
        pen.shape(lift(circle(plate, 0.18), HEIGHT + 0.01), { fill: "#fffaf0", stroke: INK });
        pen.shape(lift(circle(plate, 0.11), HEIGHT + 0.01), { stroke: "#c9b9a0" });
      }
    }
    pen.cylinder([x, y], 0.12, HEIGHT, HEIGHT + 0.06, { top: "#e8dcc4", side: "#d3c3a4", taper: 1.35, line: 0.012 });
    pen.ball([x - 0.06, y - 0.01, HEIGHT + 0.1], 0.075, "#b8443a");
    pen.ball([x + 0.065, y - 0.02, HEIGHT + 0.1], 0.075, "#d09a3c");
    pen.ball([x + 0.01, y + 0.05, HEIGHT + 0.1], 0.07, "#7f9a55");
  },
};
