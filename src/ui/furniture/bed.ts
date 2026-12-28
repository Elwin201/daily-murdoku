import type { Furniture } from "./furniture.js";
import { INK, lift, rectangle, rounded, type Spot } from "./pen.js";

const WOOD = { top: "#a5774f", side: "#8a6040" };
const LINEN = { top: "#fffaf0", side: "#d9cfbd", smooth: true };
const BLANKET = { top: "#93799c", side: "#75607e", smooth: true };

/** Een opgemaakt bed. Het hoofdeind is achteraan, en bij twee cellen naast elkaar links. */
export const bed: Furniture = {
  spansBeside: true,
  spansBehind: true,
  draw(pen, width, depth) {
    const sideways = width > depth;
    // Eerst langs het bed vanaf het hoofdeind, dan de breedte: zo is er maar één tekening nodig.
    const [length, breadth] = sideways ? [width - 0.24, 0.5] : [depth - 0.4, 0.68];
    const place = (along: number, across: number, long: number, wide: number, radius = 0): Spot[] => {
      const box = sideways ? ([0.12 + along, 0.36 + across, long, wide] as const) : ([0.16 + across, 0.28 + along, wide, long] as const);
      return radius > 0 ? rounded(...box, radius) : rectangle(...box);
    };
    pen.shadow(place(0.04, 0.02, length - 0.06, breadth - 0.04));
    pen.prism(place(0, 0, 0.06, breadth), 0, 0.4, WOOD);
    if (sideways) {
      pen.prism(place(length - 0.06, 0, 0.06, breadth), 0, 0.3, WOOD);
    }
    pen.prism(place(0.05, 0.02, length - 0.1, breadth - 0.04), 0.06, 0.16, WOOD);
    pen.prism(place(0.06, 0.03, length - 0.12, breadth - 0.06, 0.04), 0.16, 0.26, LINEN);
    const pillow = place(0.1, 0.09, 0.17, breadth - 0.18, 0.05);
    pen.prism(pillow, 0.26, 0.32, { ...LINEN, taper: 0.9 });
    pen.prism(place(0.32, 0.01, length - 0.37, breadth - 0.02, 0.04), 0.13, 0.29, BLANKET);
    pen.shape(lift(place(0.32, 0.015, 0.08, breadth - 0.03, 0.02), 0.295), { fill: "#e9dfcb", stroke: INK });
    pen.shape(lift(place(length - 0.2, 0.02, 0.07, breadth - 0.04), 0.29), { fill: "#b59fbc" });
    if (!sideways) {
      pen.prism(place(length - 0.05, 0, 0.06, breadth), 0, 0.13, WOOD);
    }
  },
};
