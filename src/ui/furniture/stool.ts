import type { Furniture } from "./furniture.js";
import { circle, rectangle, type Spot } from "./pen.js";

/** Een ronde houten kruk met een rood kussen. */
export const stool: Furniture = {
  draw(pen) {
    const seat: Spot = [0.5, 0.64];
    pen.shadow(circle(seat, 0.23));
    for (const [x, y] of [[-0.16, -0.14], [0.16, -0.14], [-0.16, 0.16], [0.16, 0.16]] as const) {
      pen.prism(rectangle(seat[0] + x - 0.03, seat[1] + y - 0.03, 0.06, 0.06), 0, 0.3, { top: "#5a3f2b", side: "#6b4a32", line: 0.01 });
    }
    pen.cylinder(seat, 0.27, 0.3, 0.36, { top: "#8a6444", side: "#8a6444" });
    pen.cylinder(seat, 0.24, 0.36, 0.43, { top: "#b04a3c", side: "#8f3a2f", taper: 0.9 });
  },
};
