import type { Furniture } from "./furniture.js";
import { rectangle, rounded } from "./pen.js";

const WOOD = { top: "#a5774f", side: "#8a6040", line: 0.012 };

/** Een houten eetkamerstoel met een open rugleuning van spijlen. */
export const chair: Furniture = {
  draw(pen) {
    const [left, right, back, front] = [0.25, 0.75, 0.5, 0.86];
    pen.shadow(rectangle(left, back, right - left, front - back));
    for (const x of [left, right - 0.07]) {
      pen.prism(rectangle(x, back, 0.07, 0.06), 0, 0.82, WOOD);
    }
    for (const part of [0.25, 0.5, 0.75]) {
      pen.prism(rectangle(left + part * (right - left) - 0.02, back + 0.015, 0.04, 0.03), 0.34, 0.74, WOOD);
    }
    pen.prism(rectangle(left - 0.02, back, right - left + 0.04, 0.06), 0.69, 0.84, WOOD);
    for (const x of [left, right - 0.07]) {
      pen.prism(rectangle(x, front - 0.07, 0.07, 0.07), 0, 0.34, WOOD);
    }
    pen.prism(rectangle(left - 0.02, back + 0.04, right - left + 0.04, front - back - 0.03), 0.34, 0.4, WOOD);
    pen.prism(rounded(left + 0.02, back + 0.08, right - left - 0.04, front - back - 0.1, 0.06), 0.4, 0.45, { top: "#8fa07a", side: "#71825e", smooth: true });
  },
};
