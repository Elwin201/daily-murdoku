import type { Furniture } from "./furniture.js";
import { rectangle, rounded } from "./pen.js";

const FABRIC = { top: "#7fa0a6", side: "#5f8087", smooth: true };

/** Een lage, brede bank met losse kussens: twee op één cel, drie over twee cellen. */
export const sofa: Furniture = {
  spansBeside: true,
  draw(pen, width) {
    const [left, right] = [0.1, width - 0.1];
    const seats = width + 1;
    const [inner, seat] = [left + 0.1, (right - left - 0.2) / seats];
    pen.shadow(rounded(left + 0.02, 0.52, right - left - 0.06, 0.36, 0.06));
    for (const x of [left + 0.03, right - 0.08]) {
      pen.prism(rectangle(x, 0.82, 0.05, 0.05), 0, 0.07, { top: "#5a3f2b", side: "#5a3f2b", line: 0.01 });
    }
    pen.prism(rounded(left + 0.03, 0.48, right - left - 0.06, 0.12, 0.05), 0.06, 0.57, FABRIC);
    for (let index = 0; index < seats; index++) {
      pen.prism(rounded(inner + index * seat, 0.56, seat, 0.1, 0.04), 0.22, 0.53, { ...FABRIC, top: "#93b2b6", side: "#6f9096" });
    }
    pen.prism(rectangle(inner, 0.62, right - left - 0.2, 0.24), 0.06, 0.2, { ...FABRIC, smooth: false });
    for (let index = 0; index < seats; index++) {
      pen.prism(rounded(inner + index * seat, 0.62, seat, 0.26, 0.04), 0.2, 0.29, { ...FABRIC, top: "#93b2b6" });
    }
    pen.prism(rounded(inner + 0.02, 0.62, 0.17, 0.09, 0.03), 0.29, 0.47, { top: "#e0ae55", side: "#d09a3c", smooth: true });
    for (const x of [left, right - 0.11]) {
      pen.prism(rounded(x, 0.5, 0.11, 0.38, 0.05), 0.06, 0.38, FABRIC);
    }
  },
};
