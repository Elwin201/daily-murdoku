import type { Furniture } from "./furniture.js";
import { INK, lift, rectangle, type Spot } from "./pen.js";

/** De kast van een vleugel van boven gezien: links de lange, lage snaren, rechtsvoor de korte. */
const BODY: readonly Spot[] = [
  [0.12, 0.86], [0.12, 0.36], [0.15, 0.22], [0.25, 0.14], [0.37, 0.15], [0.46, 0.24], [0.54, 0.36], [0.68, 0.42], [0.8, 0.47], [0.86, 0.58], [0.86, 0.86],
];
const KEYS = { left: 0.15, right: 0.83, back: 0.75, front: 0.85 };
const HEIGHT = 0.44;
/** Voor dit deel ligt het deksel; ervoor zit het toetsenbord. */
const LID_FRONT = 0.7;

/** Een vleugel met de klep open en het toetsenbord naar de speler toe. */
export const piano: Furniture = {
  draw(pen) {
    pen.shadow(BODY.map(([x, y]): Spot => [x - 0.03, y]));
    for (const [x, y] of [[0.2, 0.28], [0.18, 0.8], [0.8, 0.8]] as const) {
      pen.prism(rectangle(x - 0.03, y - 0.03, 0.06, 0.06), 0, 0.26, { top: "#2f2723", side: "#3a302b", line: 0.01 });
    }
    pen.prism(BODY, 0.26, HEIGHT, { top: "#4a3f38", side: "#3a302b" });

    pen.shape(lift(BODY.map(([x, y]): Spot => [0.49 + (x - 0.49) * 0.82, 0.48 + (y - 0.48) * 0.72]), HEIGHT), { fill: "#b98a4e", stroke: INK });
    for (const [x, back] of [[0.24, 0.28], [0.32, 0.26], [0.4, 0.31], [0.48, 0.4], [0.56, 0.45], [0.64, 0.48], [0.72, 0.52]] as const) {
      pen.shape(lift([[x, back], [x, LID_FRONT]], HEIGHT), { stroke: "#f0dcae", width: 0.01 }, true);
    }

    const { left, right, back, front } = KEYS;
    const key = (right - left) / 10;
    pen.shape(lift(rectangle(left, back, right - left, front - back), HEIGHT), { fill: "#fffaf0", stroke: INK });
    for (let index = 1; index < 10; index++) {
      const x = left + index * key;
      pen.shape(lift([[x, back], [x, front]], HEIGHT), { stroke: "#8d8378", width: 0.009 }, true);
      if (index !== 3 && index !== 7) {
        pen.shape(lift(rectangle(x - 0.02, back, 0.04, 0.055), HEIGHT), { fill: INK });
      }
    }

    // De klep scharniert langs de linkerkant en rust op een stok.
    const lid = (x: number, y: number): readonly [number, number, number] => [0.12 + (x - 0.12) * 0.55, y, HEIGHT + (x - 0.12) * 0.5];
    pen.shape([...BODY.filter(([, y]) => y < LID_FRONT).map(([x, y]) => lid(x, y)), lid(0.86, LID_FRONT), lid(0.12, LID_FRONT)], {
      fill: "#5d5048",
      stroke: INK,
      width: 0.018,
    });
    pen.shape([[0.7, 0.6, HEIGHT], lid(0.8, 0.6)], { stroke: INK, width: 0.02 }, true);
  },
};
