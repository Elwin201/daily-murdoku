import type { Furniture } from "./furniture.js";
import { circle, INK, lift, type Spot } from "./pen.js";

/** Een zuilcactus met twee armen en een bloem, in een geglazuurde pot: rond en glad waar de plant uitwaaiert. */
export const cactus: Furniture = {
  plumb: true,
  draw(pen) {
    const pot: Spot = [0.5, 0.68];
    pen.shadow(circle(pot, 0.22));
    pen.cylinder(pot, 0.17, 0, 0.28, { top: "#4f7f86", side: "#4f7f86", taper: 1.15 });
    pen.shape(lift(circle(pot, 0.155), 0.28), { fill: "#d8b883", stroke: "#33565c" });
    const foot = [pot[0], pot[1] + 0.04, 0.28] as const;
    pen.upright(
      foot,
      "M-11 0L-11 -12C-24 -12 -30 -16.5 -30 -25L-30 -34.5C-30 -41.5 -18 -41.5 -18 -34.5L-18 -27.5C-18 -24 -16 -22.5 -11 -22.5L-11 -48C-11 -61 11 -61 11 -48L11 -29C16 -29 18 -31 18 -34.5L18 -43C18 -50 30 -50 30 -43L30 -32.5C30 -23 24 -19 11 -19L11 0C6 2.5 -6 2.5 -11 0Z",
      { fill: "#5f9468", stroke: INK, width: 0.022 },
    );
    pen.upright(foot, "M4 -1L4 -53.5C8 -53.5 9.5 -50.5 9.5 -47.5L9.5 -1ZM11 -20.5C22 -20.5 28.5 -24 28.5 -32.5L28.5 -43C28.5 -45.5 26 -46.5 25 -46.5L25 -34.5C25 -26.5 20 -24 11 -24Z", { fill: "#467350" });
    pen.upright(foot, "M-4 -3.5L-4 -51.5M4 -3.5L4 -52.5M-24 -26L-24 -35.5", { stroke: "#3b6145", width: 0.014 });
    pen.upright(foot, "M0 -8.5L0 -11M0 -19L0 -21.5M0 -29L0 -32M0 -39.5L0 -42M-8 -7L-8 -9.5M-8 -28.5L-8 -31M-8 -38.5L-8 -41.5", { stroke: "#f2ecd2", width: 0.018 });
    pen.upright(foot, "M0 -55C-9 -55 -11 -61 -8 -64.5C-5 -64.5 -3 -63 -2 -61C-2 -64.5 -1 -67 0 -68C1 -67 2 -64.5 2 -61C3 -63 5 -64.5 8 -64.5C11 -61 9 -55 0 -55Z", { fill: "#d4708a", stroke: INK });
  },
};
