import type { Furniture } from "./furniture.js";
import { front, INK, rectangle, type Spot3 } from "./pen.js";

const [BACK, FRONT] = [0.74, 0.86];

/** Een smalle, hoge en gesloten linnenkast met een gebogen kuif; over twee cellen is ze lager en heeft ze vier deuren. */
export const cabinet: Furniture = {
  plumb: true,
  spansBeside: true,
  draw(pen, width) {
    const [left, right] = [0.18, width - 0.18];
    const height = width > 1 ? 0.92 : 1.2;
    pen.shadow(rectangle(left, BACK, right - left, FRONT - BACK));
    for (const x of [left + 0.01, right - 0.09]) {
      pen.prism(rectangle(x, FRONT - 0.1, 0.08, 0.08), 0, 0.09, { top: "#4b3324", side: "#5f4230", line: 0.01 });
    }
    pen.prism(rectangle(left, BACK, right - left, FRONT - BACK), 0.08, height, { top: "#8a5f43", side: "#8a5f43" });
    const doors = 2 * width;
    const door = (right - left - 0.06) / doors;
    for (let index = 0; index < doors; index++) {
      const x = left + 0.03 + index * door;
      pen.shape(front(x, door, 0.13, height - 0.04, FRONT), { fill: "#a87650", stroke: INK });
      for (const [from, to] of [[0.2, height / 2 - 0.04], [height / 2 + 0.04, height - 0.11]] as const) {
        pen.shape(front(x + 0.05, door - 0.1, from, to, FRONT), { fill: "#c08d62", stroke: "#6d4a33", width: 0.01 });
      }
      // De knoppen van een paar deuren zitten naast elkaar.
      pen.shape(front(index % 2 === 0 ? x + door - 0.045 : x + 0.01, 0.035, height / 2 - 0.05, height / 2 + 0.05, FRONT), { fill: "#e3c06a", stroke: INK, width: 0.008 });
    }

    // De kuif staat achterop, achter de kroonlijst: zo is ook het silhouet anders dan dat van een boekenplank.
    const [middle, half, top] = [width / 2, (right - left) / 2, height + 0.06];
    const crest = Array.from({ length: 13 }, (_, step): Spot3 => {
      const angle = (Math.PI * step) / 12;
      return [middle - half * Math.cos(angle), BACK, top + (width > 1 ? 0.14 : 0.18) * Math.sin(angle)];
    });
    pen.prism(rectangle(left - 0.04, BACK, right - left + 0.08, FRONT - BACK + 0.02), height, top, { top: "#9a6b4b", side: "#8a5f43" });
    pen.shape(crest, { fill: "#a87650", stroke: INK, width: 0.016 });
    pen.shape(front(middle - 0.05, 0.1, top + 0.04, top + 0.11, BACK), { fill: "#e3c06a", stroke: INK, width: 0.01 });
  },
};
