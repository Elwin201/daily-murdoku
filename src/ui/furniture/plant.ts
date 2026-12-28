import type { Furniture } from "./furniture.js";
import { circle, INK, type Spot } from "./pen.js";

const GREENS = ["#6f8f68", "#87a67a", "#5c7d58"];

/** Een struik met puntige bladeren in een aardewerken pot. */
export const plant: Furniture = {
  draw(pen) {
    const pot: Spot = [0.5, 0.66];
    pen.shadow(circle(pot, 0.22));
    pen.cylinder(pot, 0.15, 0, 0.26, { top: "#4a3426", side: "#b5674a", taper: 1.3 });
    pen.cylinder(pot, 0.21, 0.26, 0.32, { top: "#5a4030", side: "#c47a5a" });
    // Per blad: hoe ver het overhelt, de lengte en de breedte. De voorste bladeren komen het laatst.
    const leaves = [[-72, 46, 11], [72, 46, 11], [-48, 54, 12], [48, 54, 12], [-24, 60, 12], [24, 60, 12], [0, 63, 12], [-60, 34, 10], [60, 34, 10], [-14, 42, 11], [16, 40, 11]] as const;
    leaves.forEach(([lean, length, width], index) => {
      const leaf = `M0 0C${-width} ${-length * 0.35} ${-width} ${-length * 0.75} 0 ${-length}C${width} ${-length * 0.75} ${width} ${-length * 0.35} 0 0Z`;
      pen.upright([...pot, 0.32], leaf, { fill: GREENS[index % GREENS.length] ?? "", stroke: INK }, lean);
      pen.upright([...pot, 0.32], `M0 -4L0 ${-length * 0.8}`, { stroke: "#3f5a3d" }, lean);
    });
  },
};
