import type { Furniture } from "./furniture.js";
import { rectangle, rounded } from "./pen.js";

const LEATHER = { top: "#c98f4e", side: "#ad7439", smooth: true };

/** Een dikke fauteuil met een hoge, ronde rug en brede armleuningen. */
export const armchair: Furniture = {
  draw(pen) {
    pen.shadow(rounded(0.18, 0.46, 0.64, 0.42, 0.1));
    for (const x of [0.2, 0.74]) {
      pen.prism(rectangle(x, 0.82, 0.06, 0.05), 0, 0.07, { top: "#5a3f2b", side: "#5a3f2b", line: 0.01 });
    }
    pen.prism(rounded(0.2, 0.42, 0.6, 0.18, 0.08), 0.06, 0.74, { ...LEATHER, taper: 0.94 });
    pen.prism(rounded(0.24, 0.5, 0.52, 0.36, 0.05), 0.06, 0.24, LEATHER);
    pen.prism(rounded(0.3, 0.54, 0.4, 0.34, 0.07), 0.24, 0.35, { ...LEATHER, top: "#d9a463" });
    for (const x of [0.15, 0.67]) {
      pen.prism(rounded(x, 0.46, 0.18, 0.42, 0.08), 0.06, 0.46, LEATHER);
    }
  },
};
