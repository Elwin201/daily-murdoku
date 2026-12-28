import type { Furniture } from "./furniture.js";
import { INK, rectangle } from "./pen.js";

/** Een marmeren borstbeeld op een sokkel. */
export const statue: Furniture = {
  draw(pen) {
    const [x, y] = [0.5, 0.74];
    // De sokkel is ondiep: zo verdwijnt het bovenblad achter de schouders.
    const block = (half: number, from: number, to: number, top: string, side: string): void =>
      pen.prism(rectangle(x - half, y - half * 0.4, 2 * half, 0.8 * half), from, to, { top, side, line: 0.014 });
    pen.shadow(rectangle(x - 0.27, y - 0.11, 0.54, 0.23));
    block(0.28, 0, 0.1, "#efe8da", "#cfc4b0");
    block(0.21, 0.1, 0.42, "#ece4d5", "#ddd3c1");
    block(0.22, 0.42, 0.5, "#f3ecdf", "#d9d0c0");

    const bust = (path: string, fill: string): void => pen.upright([x, y + 0.05, 0.5], path, { fill });
    const [marble, light, dark] = ["#d9d0c0", "#f3ecdf", "#bdb3a2"];
    pen.upright(
      [x, y + 0.05, 0.5],
      "M-24 0C-24 -14 -12 -16 -7 -19L-8 -23C-14 -29 -14 -36 -14 -40C-16 -56 2 -59 10 -53C14 -48 13 -42 13 -38C13 -30 10 -25 7 -23L7 -19C12 -16 24 -14 24 0Z",
      { fill: light, stroke: INK, width: 0.04 },
    );
    bust("M-24 0C-24 -14 -12 -16 -7 -19L-7 -26L7 -26L7 -19C12 -16 24 -14 24 0Z", light);
    bust("M7 -26L7 -19C12 -16 24 -14 24 0L6 0C8 -10 4 -18 2 -26Z", dark);
    bust("M-13 -38C-13 -56 13 -56 13 -38C13 -27 7 -21 0 -21C-7 -21 -13 -27 -13 -38Z", light);
    bust("M0 -51C12 -51 13 -44 13 -38C13 -27 7 -21 0 -21C6 -30 5 -42 0 -51Z", dark);
    bust("M-14 -40C-16 -56 2 -58 10 -53C4 -49 -6 -48 -14 -40Z", marble);
    pen.upright([x, y + 0.05, 0.5], "M-6 -37L-2 -37M3 -37L7 -37M0 -36L0 -30M-4 -26L4 -26", { stroke: "#8d8373", width: 0.018 });
  },
};
