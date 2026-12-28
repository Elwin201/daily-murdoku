import type { Furniture } from "./furniture.js";
import { front, INK, rectangle } from "./pen.js";

const [BACK, FRONT] = [0.7, 0.86];
/** Per boek: de breedte, de hoogte als deel van het vak en de kleur. */
const BOOKS = [
  [0.07, 0.85, "#b04a3c"], [0.05, 0.7, "#e2c27a"], [0.08, 0.9, "#3f6b73"], [0.05, 0.78, "#f1e6cf"], [0.07, 0.65, "#7f9a55"],
  [0.06, 0.88, "#7a5a86"], [0.08, 0.75, "#d08a3c"], [0.05, 0.9, "#8f3a2f"], [0.07, 0.72, "#6f93a8"],
] as const;

/** Een open boekenplank met drie rijen boeken van verschillende hoogte. */
export const bookshelf: Furniture = {
  plumb: true,
  spansBeside: true,
  draw(pen, width) {
    const [left, right] = [0.17, width - 0.17];
    // Over twee cellen lager: een hoge, brede plank zou te ver moeten krimpen om te passen.
    const height = width > 1 ? 0.95 : 1.15;
    pen.shadow(rectangle(left, BACK, right - left, FRONT - BACK));
    pen.prism(rectangle(left, BACK, right - left, FRONT - BACK), 0, height, { top: "#c99a63", side: "#b98a55" });
    const shelf = (height - 0.06) / 3;
    let next = 0;
    for (let row = 0; row < 3; row++) {
      const floor = 0.05 + row * shelf;
      pen.shape(front(left + 0.045, right - left - 0.09, floor, floor + shelf - 0.045, FRONT), { fill: "#4a3426", stroke: INK });
      const [from, to] = [left + 0.055, right - 0.055];
      const count = Math.round((to - from) / 0.068);
      const books = Array.from({ length: count }, () => BOOKS[next++ % BOOKS.length] ?? BOOKS[0]);
      // Iets dikker of dunner, zodat de rij de plank precies vult.
      const stretch = (to - from) / books.reduce((sum, [thick]) => sum + thick, 0);
      let x = from;
      for (const [thick, tall, color] of books) {
        pen.shape(front(x, thick * stretch - 0.008, floor, floor + (shelf - 0.05) * tall, FRONT), { fill: color });
        x += thick * stretch;
      }
    }
  },
};
