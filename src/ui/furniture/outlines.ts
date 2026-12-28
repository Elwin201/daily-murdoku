import type { Spot } from "./pen.js";

/*
 * De omtrek van een stel cellen, voor wat plat op de vloer ligt: een tapijt en een plas zijn in elke
 * vorm één doorlopend vlak (UI-ICON, R-OBJ-3).
 */

/** Rechts, naar de speler toe, links en naar achteren: elke richting is de vorige, een kwartslag met de klok mee. */
const STEPS = [[1, 0], [0, 1], [-1, 0], [0, -1]] as const;
const step = (direction: number): readonly [number, number] => STEPS[(direction + 4) % 4] ?? STEPS[0];

/**
 * De randen van het vlak over deze cellen, `inset` cellen naar binnen en met ronde hoeken. De
 * buitenste rand loopt met de klok mee, de rand van een gat ertegenin. Cellen die elkaar alleen in
 * een hoek raken, blijven daar los van elkaar.
 */
export function outlines(cells: readonly Spot[], inset: number, radius: number): Spot[][] {
  const key = (x: number, y: number, side: number): string => `${x},${y},${side}`;
  const has = (x: number, y: number): boolean => cells.some((cell) => cell[0] === x && cell[1] === y);
  const seen = new Set<string>();
  const edges: Spot[][] = [];
  for (const cell of cells) {
    for (const start of [0, 1, 2, 3]) {
      let [x, y, side] = [cell[0], cell[1], start];
      const [outX, outY] = step(side - 1);
      if (has(x + outX, y + outY) || seen.has(key(x, y, side))) {
        continue;
      }
      // Loop langs de rand, met de cel aan de rechterhand, tot terug bij het begin.
      const edge: Spot[] = [];
      while (!seen.has(key(x, y, side))) {
        seen.add(key(x, y, side));
        const [[aheadX, aheadY], [awayX, awayY]] = [step(side), step(side - 1)];
        const [middleX, middleY] = [x + 0.5 + (aheadX + awayX) / 2, y + 0.5 + (aheadY + awayY) / 2];
        const before = side;
        if (!has(x + aheadX, y + aheadY)) {
          side += 1;
        } else {
          [x, y] = [x + aheadX, y + aheadY];
          if (has(x + awayX, y + awayY)) {
            [x, y, side] = [x + awayX, y + awayY, side - 1];
          }
        }
        if (side !== before) {
          edge.push(...corner([middleX, middleY], before, side, inset, radius));
        }
        side = (side + 4) % 4;
      }
      edges.push(edge);
    }
  }
  return edges;
}

/** Een binnenhoek is hoogstens zo rond: het vlak bolt daar uit naar de cel ernaast, en moet eruit blijven. */
const MAX_INNER_RADIUS = 0.12;

/** De ronde hoek waar de rand van richting `from` naar richting `to` draait. */
function corner([x, y]: Spot, from: number, to: number, inset: number, radius: number): Spot[] {
  const [[fromX, fromY], [toX, toY], a, b] = [step(from), step(to), step(from + 1), step(to + 1)];
  const reach = to < from ? Math.min(radius, MAX_INNER_RADIUS) : radius;
  const [tipX, tipY] = [x + inset * (a[0] + b[0]), y + inset * (a[1] + b[1])];
  return [0, 0.2, 0.4, 0.6, 0.8, 1].map((t): Spot => {
    const [back, ahead] = [reach * (1 - t) ** 2, reach * t * t];
    return [tipX - fromX * back + toX * ahead, tipY - fromY * back + toY * ahead];
  });
}
