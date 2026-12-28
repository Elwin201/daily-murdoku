import type { Furniture } from "./furniture.js";
import { front, INK, rectangle, type Spot3 } from "./pen.js";

const [BOTTOM, TOP] = [0.16, 0.88];
const [BACK, FRONT] = [0.66, 0.86];

/** Een ouderwetse televisie in een houten kast op pootjes, met een spriet. */
export const tv: Furniture = {
  plumb: true,
  draw(pen) {
    pen.shadow(rectangle(0.14, BACK, 0.7, FRONT - BACK));
    for (const [x, y] of [[0.2, BACK + 0.02], [0.74, BACK + 0.02], [0.2, FRONT - 0.07], [0.74, FRONT - 0.07]] as const) {
      pen.prism(rectangle(x, y, 0.06, 0.06), 0, BOTTOM, { top: "#5a3f2b", side: "#5a3f2b", line: 0.01 });
    }
    pen.prism(rectangle(0.13, BACK, 0.74, FRONT - BACK), BOTTOM, TOP, { top: "#b57c4e", side: "#a06a40" });
    pen.shape(front(0.17, 0.5, BOTTOM + 0.05, TOP - 0.05, FRONT), { fill: "#e9dfc8", stroke: INK });
    const [x, wide, low, high] = [0.2, 0.44, BOTTOM + 0.09, TOP - 0.09];
    // Een bol scherm: de hoeken zijn afgerond.
    const screen: Spot3[] = ([[0.08, 1], [0.92, 1], [1, 0.85], [1, 0.15], [0.92, 0], [0.08, 0], [0, 0.15], [0, 0.85]] as const).map(([u, v]) => [x + u * wide, FRONT, low + v * (high - low)]);
    pen.shape(screen, { fill: "#4f7a80", stroke: INK });
    pen.shape([[x + 0.05, FRONT, high - 0.05], [x + 0.2, FRONT, high - 0.05], [x + 0.1, FRONT, low + 0.08], [x + 0.05, FRONT, low + 0.08]], { fill: "#a9cdca" });
    for (const z of [0.7, 0.54]) {
      pen.shape(front(0.735, 0.07, z, z + 0.1, FRONT), { fill: "#e3c06a", stroke: INK, width: 0.01 });
    }
    for (const z of [0.44, 0.37, 0.3]) {
      pen.shape([[0.72, FRONT, z], [0.82, FRONT, z]], { stroke: "#5a3a22", width: 0.014 }, true);
    }
    pen.upright([0.5, 0.76, TOP], "M0 0L-18 -26M0 0L18 -26", { stroke: INK, width: 0.024 });
    pen.ball([0.5, 0.76, TOP + 0.02], 0.045, "#4b3a30");
  },
};
