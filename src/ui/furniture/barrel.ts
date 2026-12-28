import type { Furniture } from "./furniture.js";
import { circle, INK, lift, type Spot, type Spot3 } from "./pen.js";

const CENTER: Spot = [0.5, 0.6];
const HEIGHT = 0.68;
/** Op deze hoogten knikt de wand iets; om elke knik zit een hoepel. */
const LEVELS = [0, 0.16, 0.35, 0.54, HEIGHT];

/** Hoe dik de ton is op hoogte `z`: het dikst in het midden. */
const radius = (z: number): number => 0.27 - 0.06 * ((2 * z) / HEIGHT - 1) ** 2;

/** Een plek op de wand; 0 graden is rechts, 90 is recht naar de speler toe. */
const wall = (degrees: number, z: number): Spot3 => {
  const angle = (degrees * Math.PI) / 180;
  return [CENTER[0] + radius(z) * Math.cos(angle), CENTER[1] + radius(z) * Math.sin(angle), z];
};

/** Een houten ton met drie ijzeren hoepels. */
export const barrel: Furniture = {
  plumb: true,
  draw(pen) {
    pen.shadow(circle(CENTER, 0.24));
    LEVELS.slice(1).forEach((to, index) => {
      const from = LEVELS[index] ?? 0;
      pen.cylinder(CENTER, radius(from), from, to, { top: "#c08a55", side: "#b8834f", taper: radius(to) / radius(from) });
    });
    for (const degrees of [25, 50, 77, 103, 130, 155]) {
      pen.shape(LEVELS.map((z) => wall(degrees, z)), { stroke: "#7a5230", width: 0.012 }, true);
    }
    const front = Array.from({ length: 13 }, (_, step) => step * 15);
    for (const z of LEVELS.slice(1, -1)) {
      pen.shape([...front.map((degrees) => wall(degrees, z - 0.035)), ...[...front].reverse().map((degrees) => wall(degrees, z + 0.035))], { fill: "#5c5a5c", stroke: INK, width: 0.01 });
    }
    // Het deksel ligt iets verdiept in de rand.
    const lid = radius(HEIGHT) - 0.035;
    pen.shape(lift(circle(CENTER, lid), HEIGHT), { fill: "#9a6839", stroke: INK });
    for (const x of [-0.1, -0.03, 0.04, 0.11]) {
      const half = Math.sqrt(lid ** 2 - x ** 2);
      pen.shape(lift([[CENTER[0] + x, CENTER[1] - half], [CENTER[0] + x, CENTER[1] + half]], HEIGHT), { stroke: "#6d4726", width: 0.01 }, true);
    }
  },
};
