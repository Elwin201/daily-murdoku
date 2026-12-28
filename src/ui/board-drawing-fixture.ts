import type { Cell, Puzzle } from "../model/puzzle.js";
import { BOARD_VIEWS, type BoardView } from "./board-drawing.js";
import { type Point, projectBoard } from "./board-projection.js";
import { SOFT_HYPHEN } from "./room-name.js";

/*
 * Leest in tests wat er op het schuine bord getekend is (board-drawing.ts), uit de HTML van
 * `renderBoard`: de kleur en de arcering van een cel, de lijnen en de muren, en in welke cel een
 * kamernaam staat. Het kijkt naar punten op het scherm, niet naar hoe de tekening is opgebouwd: een
 * cel is gekleurd als haar midden in een vlak met die kleur ligt. Dat de punten van het rekenmodel
 * kloppen, bewijst board-projection.test.ts.
 */

/** Wat er op één beeld van het bord te zien is. */
export interface DrawnBoard {
  /** De classes van de vloeren waar het midden van de cel in ligt; op een goed bord is dat er precies één. */
  floors(cell: Cell): string[];
  /** Ligt er een muur langs de hele grens tussen twee buurcellen? Faalt als de muur er maar deels ligt. */
  thickBetween(a: Cell, b: Cell): boolean;
  /** Loopt er een dunne lijn over de grens tussen twee buurcellen? */
  thinBetween(a: Cell, b: Cell): boolean;
  /** Ligt er een muur langs de hele rand van de speelvloer? */
  outerWall(): boolean;
  /** Het aantal strepen van de arcering met hun midden in de cel. */
  hatchLines(cell: Cell): number;
}

/** Gooit een fout als `condition` niet geldt; zonder `node:assert`, want src/ui/ gebruikt geen Node-module. */
function check(condition: boolean, message: string): asserts condition {
  if (!condition) throw new Error(message);
}

/** De inhoud van attribuut `d` van elk pad in `markup`, met zijn class. */
function paths(markup: string): Array<{ className: string; d: string }> {
  return [...markup.matchAll(/<path class="([^"]*)"[^>]*? d="([^"]*)"\/>/g)].map((match) => ({ className: match[1] ?? "", d: match[2] ?? "" }));
}

/** De delen van een pad: per "M" de punten tot de volgende. */
function parts(d: string): Point[][] {
  return d
    .split("M")
    .filter(Boolean)
    .map((part) =>
      part.replace("Z", "").split("L").map((pair) => {
        const [x = Number.NaN, y = Number.NaN] = pair.split(" ").map(Number);
        check(Number.isFinite(x) && Number.isFinite(y), `geen punt: ${pair}`);
        return { x, y };
      }),
    );
}

/** Ligt het punt in de veelhoek? Even-oneven-regel. */
function inside(points: readonly Point[], { x, y }: Point): boolean {
  let within = false;
  points.forEach((a, index) => {
    const b = points[(index + 1) % points.length] ?? a;
    if (a.y > y !== b.y > y && x < a.x + ((y - a.y) / (b.y - a.y)) * (b.x - a.x)) within = !within;
  });
  return within;
}

/** Leest het beeld `view` van het bord. */
export function drawnBoard(html: string, puzzle: Puzzle, view: BoardView): DrawnBoard {
  const { size } = puzzle;
  const { project } = projectBoard(size, view.width);
  const svg = new RegExp(`<svg class="board-drawing view-${view.name}"[^>]*>([\\s\\S]*?)</svg>`).exec(html)?.[1];
  check(svg !== undefined, `het bord heeft geen beeld ${view.name}`);
  const all = paths(svg);
  const partsOf = (className: string): Point[][] => all.filter((path) => path.className === className).flatMap((path) => parts(path.d));
  const [walls, lines, hatch] = [partsOf("walls"), partsOf("lines"), partsOf("hatch")];
  const floors = all.filter((path) => path.className.startsWith("room-color-")).map(({ className, d }) => ({ className, quads: parts(d) }));

  /** Drie punten op de grens tussen twee buurcellen: het midden en bij beide einden. */
  const border = ([r0, c0]: Cell, [r1, c1]: Cell): Point[] => {
    check(Math.abs(r0 - r1) + Math.abs(c0 - c1) === 1, "de cellen zijn geen buren");
    const [row, col] = [Math.max(r0, r1), Math.max(c0, c1)];
    return [0.2, 0.5, 0.8].map((along) => (r0 === r1 ? project(col, row + along) : project(col + along, row)));
  };
  const covered = (points: readonly Point[]): boolean => {
    const hits = points.filter((point) => walls.some((wall) => inside(wall, point))).length;
    check(hits === 0 || hits === points.length, "de muur ligt maar langs een deel van de grens");
    return hits > 0;
  };
  /** Ligt het punt op een halve pixel na op een van de dunne lijnen? */
  const onLine = (point: Point): boolean =>
    lines.some(([from, to]) => {
      if (from === undefined || to === undefined) return false;
      const length = Math.hypot(to.x - from.x, to.y - from.y);
      const along = ((point.x - from.x) * (to.x - from.x) + (point.y - from.y) * (to.y - from.y)) / length;
      const away = Math.abs((point.x - from.x) * (to.y - from.y) - (point.y - from.y) * (to.x - from.x)) / length;
      return away < 0.5 && along >= 0 && along <= length;
    });

  return {
    floors: ([row, col]) => floors.filter(({ quads }) => quads.some((quad) => inside(quad, project(col + 0.5, row + 0.5)))).map(({ className }) => className),
    thickBetween: (a, b) => covered(border(a, b)),
    thinBetween: (a, b) => border(a, b).every(onLine),
    outerWall: () =>
      Array.from({ length: size }, (_, index) => index + 0.5).every((middle) =>
        [project(middle, 0), project(middle, size), project(0, middle), project(size, middle)].every((point) => walls.some((wall) => inside(wall, point))),
      ),
    hatchLines: ([row, col]) => {
      const quad = [project(col, row), project(col + 1, row), project(col + 1, row + 1), project(col, row + 1)];
      return hatch.filter(([from, to]) => from !== undefined && to !== undefined && inside(quad, { x: (from.x + to.x) / 2, y: (from.y + to.y) / 2 })).length;
    },
  };
}

/** Een kamernaam op het bord, zonder zijn zachte koppelteken, met de cel waarin hij linksboven begint. */
export interface DrawnRoomName {
  /** De HTML van de naam, zonder zacht koppelteken. */
  html: string;
  cell: Cell;
  /** Hoeveel cellen breed de naam mag worden, afgerond. */
  run: number;
}

/** De kamernamen op het bord, in de volgorde van de HTML. De plaats moet in beide beelden dezelfde cel zijn. */
export function drawnRoomNames(html: string, size: number): DrawnRoomName[] {
  return [...html.matchAll(/<span class="room-name" style="([^"]*)">([^<]*)<\/span>/g)].map((match) => {
    const style = Object.fromEntries((match[1] ?? "").split(";").map((pair) => pair.split(":")) as Array<[string, string]>);
    const [narrow, wide] = BOARD_VIEWS.map(({ width }, index) => {
      const projection = projectBoard(size, width);
      const value = (name: string, whole: number): number => (Number.parseFloat(style[`--${index === 0 ? "n" : "w"}-${name}`] ?? "") / 100) * whole;
      const [x, y, w] = [value("x", projection.width), value("y", projection.height), value("w", projection.width)];
      const row = projection.cells.findIndex((cells) => Math.abs((cells[0]?.[0].y ?? Number.NaN) - y) < 0.1);
      const quads = projection.cells[row] ?? [];
      const col = quads.findIndex((quad) => x + 1 > quad[0].x && x + 1 < quad[1].x);
      const first = quads[col];
      check(first !== undefined, `de naam ${match[2]} begint niet linksboven in een cel`);
      return { cell: [row, col] as Cell, run: Math.round(w / (first[1].x - first[0].x)) };
    });
    check(narrow !== undefined, "het bord heeft geen beelden");
    check(JSON.stringify(narrow) === JSON.stringify(wide), `de naam ${match[2]} staat niet in beide beelden in dezelfde cel: ${JSON.stringify([narrow, wide])}`);
    return { html: (match[2] ?? "").replace(SOFT_HYPHEN, ""), ...narrow };
  });
}
