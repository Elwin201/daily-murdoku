import type { BoardProjection, Point, ProjectedPoint } from "../board-projection.js";

/*
 * De basis van de ruimtelijke meubels (UI-ICON, besluit V88): blokken, cilinders, bollen en een
 * schaduw, getekend met het rekenmodel van het schuine bord, en het passend maken in een cel. Zie
 * `prism`, `cyl`, `shadow` en `fit` in het ontwerp (docs/ontwerp/ronde-3/gen3.py). Het licht komt
 * van linksachter: de rechterkant van een meubel is donkerder en de schaduw valt naar rechts.
 *
 * Een tekening gebruikt eigen coördinaten in cellen, vanaf de hoek linksachter van haar vloer: x
 * naar rechts, y naar de speler toe en z omhoog. De uitvoer heeft alleen absolute coördinaten, geen
 * transformatie en geen id: zo blijft na te gaan dat een meubel in zijn cel blijft, en mag dezelfde
 * tekening vaker op een pagina staan.
 *
 * Deze code draait ook in de browser: ze bouwt tekst en gebruikt geen DOM.
 */

/** De kleur van de lijnen. */
export const INK = "#2b2622";
const SHADE = "#1a1210";

/** Een plek op de vloer, in cellen. */
export type Spot = readonly [x: number, y: number];
/** Een plek in de ruimte, in cellen. */
export type Spot3 = readonly [x: number, y: number, z: number];

/** Vulling en lijn van een vorm. Zonder `fill` of `stroke` is die er niet; `width` is in cellen. */
export interface Paint {
  readonly fill?: string;
  readonly stroke?: string;
  readonly width?: number;
  readonly opacity?: number;
}

export interface SolidStyle {
  readonly top: string;
  readonly side: string;
  /** Hoe groot het bovenvlak is ten opzichte van het grondvlak. */
  readonly taper?: number;
  /** De dikte van de lijn, in cellen. */
  readonly line?: number;
  /** Een ronde, bolle omtrek: de zijkant heeft geen lijnen tussen de vlakjes en loopt in stappen van licht naar donker. */
  readonly smooth?: boolean;
}

export interface Pen {
  /** Een vlak door deze hoeken, of met `open` een lijn erlangs. */
  shape(spots: readonly Spot3[], paint: Paint, open?: boolean): void;
  /** Eén vlak plat op de vloer, met deze randen; een rand de andere kant op is een gat (`outlines`). */
  flat(edges: readonly (readonly Spot[])[], paint: Paint): void;
  /** Een recht blok op dit grondvlak, van hoogte `from` tot `to`. Het grondvlak hoeft niet bol te zijn. */
  prism(base: readonly Spot[], from: number, to: number, style: SolidStyle): void;
  /** Een ronde zuil, of met `taper` een pot of schaal. */
  cylinder(center: Spot, radius: number, from: number, to: number, style: SolidStyle): void;
  ball(center: Spot3, radius: number, fill: string): void;
  /** De schaduw op de vloer van iets met dit grondvlak. */
  shadow(base: readonly Spot[]): void;
  /**
   * Een platte tekening die rechtop staat, zoals een blad van een plant: een pad met absolute
   * M, L, C en Z, in honderdsten van een cel vanaf `foot` en met y naar beneden. `turn` draait hem om
   * `foot`, in graden met de klok mee.
   */
  upright(foot: Spot3, path: string, paint: Paint, turn?: number): void;
}

/**
 * Tekent een meubel op een vloer van `width` cellen naast en `depth` cellen achter elkaar. `cells`
 * zijn de hoeken linksachter van de cellen van het object; is dat geen rechthoek, dan houdt de
 * tekening zelf de andere cellen vrij.
 */
export type Drawing = (pen: Pen, width: number, depth: number, cells: readonly Spot[]) => void;

export function rectangle(x: number, y: number, width: number, depth: number): Spot[] {
  return [[x, y], [x + width, y], [x + width, y + depth], [x, y + depth]];
}

export function circle([x, y]: Spot, radius: number, corners = 24): Spot[] {
  return Array.from({ length: corners }, (_, index): Spot => {
    const angle = (2 * Math.PI * index) / corners;
    return [x + radius * Math.cos(angle), y + radius * Math.sin(angle)];
  });
}

/** Een rechthoek met ronde hoeken. */
export function rounded(x: number, y: number, width: number, depth: number, radius: number): Spot[] {
  const corners = [[x + width - radius, y + depth - radius], [x + radius, y + depth - radius], [x + radius, y + radius], [x + width - radius, y + radius]] as const;
  return corners.flatMap(([cornerX, cornerY], corner) =>
    [0, 1, 2, 3].map((step): Spot => {
      const angle = ((corner + step / 3) * Math.PI) / 2;
      return [cornerX + radius * Math.cos(angle), cornerY + radius * Math.sin(angle)];
    }),
  );
}

/** Zet een plat figuur op hoogte `z`. */
export function lift(spots: readonly Spot[], z: number): Spot3[] {
  return spots.map(([x, y]) => [x, y, z]);
}

/** Een rechthoek in een vlak dat naar de speler toe staat, op diepte `y`: een deur, een plank of een la. */
export function front(x: number, width: number, from: number, to: number, y: number): Spot3[] {
  return [[x, y, to], [x + width, y, to], [x + width, y, from], [x, y, from]];
}

function mix(from: string, to: string, part: number): string {
  const channel = (color: string, at: number): number => Number.parseInt(color.slice(at, at + 2), 16);
  return `#${[1, 3, 5].map((at) => Math.round(channel(from, at) + (channel(to, at) - channel(from, at)) * part).toString(16).padStart(2, "0")).join("")}`;
}

/** De oppervlakte van een veelhoek: positief als de hoeken met de klok mee staan (y loopt naar beneden). */
function area(points: readonly Point[]): number {
  return points.reduce((sum, a, index) => {
    const b = points[(index + 1) % points.length] ?? a;
    return sum + (a.x * b.y - b.x * a.y) / 2;
  }, 0);
}

const round = (value: number): number => Math.round(value * 10) / 10;

/** Een hoek van een blok: onderaan en bovenaan. */
interface Edge {
  readonly low: Point;
  readonly high: Point;
}

/** De omtrek van een bol blok op het scherm: de kleinste bolle veelhoek om alle hoeken heen. */
function silhouette(edges: readonly Edge[]): Point[] {
  const points = edges.flatMap(({ low, high }) => [low, high]).sort((a, b) => a.x - b.x || a.y - b.y);
  /** De ene helft van de omtrek, langs de punten in deze volgorde, zonder haar laatste punt. */
  const half = (sorted: readonly Point[]): Point[] => {
    const chain: Point[] = [];
    for (const point of sorted) {
      for (let last = chain.at(-1), before = chain.at(-2); last !== undefined && before !== undefined && area([before, last, point]) <= 0; last = chain.at(-1), before = chain.at(-2)) chain.pop();
      chain.push(point);
    }
    return chain.slice(0, -1);
  };
  return [...half(points), ...half([...points].reverse())];
}

/** Een punt waar de tekening komt, met de halve lijndikte eromheen, in CSS-pixels. */
interface Mark extends Point {
  readonly reach: number;
}

type Project = (x: number, y: number, z: number) => ProjectedPoint;

/** Een pen die met `project` tekent; `cell` is de lengte van een cel in CSS-pixels, voor de lijndikte. */
function createPen(project: Project, cell: number): { pen: Pen; parts: string[]; marks: Mark[] } {
  const parts: string[] = [];
  const marks: Mark[] = [];

  const add = (tag: string, geometry: string, { fill, stroke, width = 0.012, opacity }: Paint): void => {
    const line = stroke === undefined ? "" : ` stroke="${stroke}" stroke-width="${Math.round(width * cell * 100) / 100}"`;
    parts.push(`<${tag} ${geometry}${fill === undefined ? "" : ` fill="${fill}"`}${line}${opacity === undefined ? "" : ` opacity="${opacity}"`}/>`);
  };
  const mark = (points: readonly Point[], { stroke, width = 0.012 }: Paint): void => {
    marks.push(...points.map(({ x, y }) => ({ x, y, reach: stroke === undefined ? 0 : (width * cell) / 2 })));
  };
  const outline = (polygons: readonly (readonly Point[])[], paint: Paint, end = "Z"): void => {
    for (const points of polygons) {
      mark(points, paint);
    }
    add("path", `d="${polygons.map((points) => `M${points.map(({ x, y }) => `${round(x)} ${round(y)}`).join("L")}${end}`).join("")}"`, paint);
  };
  const place = (spots: readonly Spot3[]): Point[] => spots.map((spot) => project(...spot));

  const solid = (corners: readonly Spot[], from: number, to: number, { top, side, taper = 1, line = 0.016, smooth = false }: SolidStyle): void => {
    const base = area(corners.map(([x, y]) => ({ x, y }))) < 0 ? [...corners].reverse() : corners;
    const midX = base.reduce((sum, [x]) => sum + x, 0) / base.length;
    const midY = base.reduce((sum, [, y]) => sum + y, 0) / base.length;
    const edges = base.map(([x, y]) => ({ x, y, low: project(x, y, from), high: project(midX + (x - midX) * taper, midY + (y - midY) * taper, to) }));
    const roof = edges.map((edge) => edge.high);

    const faces: { points: Point[]; depth: number; color: string }[] = [];
    edges.forEach((start, index) => {
      const end = edges[(index + 1) % edges.length] ?? start;
      const points = [start.low, end.low, end.high, start.high];
      // Alleen een vlak dat naar de speler toe staat, is te zien.
      if (area(points) <= 0) {
        return;
      }
      const dark = 0.04 + (0.3 * Math.max(0, (end.y - start.y) * 0.85 - (end.x - start.x) * 0.2)) / Math.hypot(end.x - start.x, end.y - start.y);
      const color = mix(side, SHADE, smooth ? Math.ceil(dark * 16) / 16 : dark);
      const last = faces.at(-1);
      if (smooth && last?.color === color) {
        // Eén vlak met het vorige: eerst de hoeken onderlangs, dan die bovenlangs terug.
        last.points.splice(last.points.length / 2, 0, end.low, end.high);
      } else {
        faces.push({ points, depth: start.y + end.y, color });
      }
    });
    faces.sort((a, b) => a.depth - b.depth);

    if (smooth) {
      outline([silhouette(edges)], { fill: side, stroke: INK, width: line });
      for (const { points, color } of faces) {
        outline([points], { fill: color, stroke: color, width: 0.004 });
      }
      outline([roof], { fill: top, stroke: mix(top, SHADE, 0.45), width: line * 0.7 });
    } else {
      for (const { points, color } of faces) {
        outline([points], { fill: color, stroke: INK, width: line });
      }
      outline([roof], { fill: top, stroke: INK, width: line });
    }
  };

  const pen: Pen = {
    shape: (spots, paint, open = false) => outline([place(spots)], paint, open ? "" : "Z"),
    flat: (edges, paint) => outline(edges.map((edge) => place(lift(edge, 0))), paint),
    prism: solid,
    cylinder: (center, radius, from, to, style) => solid(circle(center, radius), from, to, { ...style, smooth: true }),
    ball: (center, radius, fill) => {
      const { x, y, scale } = project(...center);
      const r = radius * scale;
      const paint = { fill, stroke: INK };
      mark([{ x: x - r, y }, { x: x + r, y }, { x, y: y - r }, { x, y: y + r }], paint);
      add("circle", `cx="${round(x)}" cy="${round(y)}" r="${round(r)}"`, paint);
      add("circle", `cx="${round(x - r * 0.3)}" cy="${round(y - r * 0.35)}" r="${round(r * 0.28)}"`, { fill: "#fff", opacity: 0.6 });
    },
    shadow: (base) => outline([place(lift(base.map(([x, y]): Spot => [x + 0.09, y + 0.04]), 0))], { fill: SHADE, opacity: 0.2 }),
    upright: (foot, path, paint, turn = 0) => {
      const { x, y, scale } = project(...foot);
      const [sin, cos] = [Math.sin((turn * Math.PI) / 180) * (scale / 100), Math.cos((turn * Math.PI) / 180) * (scale / 100)];
      const points: Point[] = [];
      const d = path.replace(/(-?[\d.]+) (-?[\d.]+)/g, (_, u: string, v: string) => {
        const point = { x: x + Number(u) * cos - Number(v) * sin, y: y + Number(u) * sin + Number(v) * cos };
        points.push(point);
        return `${round(point.x)} ${round(point.y)}`;
      });
      mark(points, paint);
      add("path", `d="${d}"`, paint);
    },
  };
  return { pen, parts, marks };
}

/** Zoveel vloer blijft er aan elke kant vrij, in cellen: genoeg voor de muur en een rand vloer met arcering of dimmen. */
const MARGIN = 0.08;
/** Het punt waarnaar een te grote tekening krimpt, in cellen vanaf de voorste lijn: zo blijft ze onderaan staan. */
const ANCHOR = 0.14;

/** Een vloer op het bord: de cel linksachter en het aantal cellen naast en achter elkaar. */
export interface Floor {
  readonly row: number;
  readonly col: number;
  readonly width: number;
  readonly depth: number;
  /** De cellen van het object, vanaf de cel linksachter; samen hoeven ze geen rechthoek te zijn. */
  readonly cells: readonly Spot[];
  /**
   * Hoeveel er achterin vrij blijft, in cellen; standaard zoveel als aan de andere kanten. Is het meer, dan
   * wordt het meubel een stuk kleiner, en worden zijn lijnen ook dunner.
   */
  readonly free?: number | undefined;
}

/**
 * UI-ICON: de vormen van een meubel op deze vloer. Een meubel dat, met zijn schaduw, niet binnen de
 * vloer past, krimpt net zo ver tot het past. Een tekening die al past, blijft zoals ze is.
 *
 * UI-VIEW: alles wat rechtop staat, loopt op het scherm recht omhoog. De camera kijkt omlaag en trekt
 * een hoog punt naar de zijkant van het bord, waardoor een kast in een buitenste kolom lijkt om te
 * vallen. Daarom staat elk punt hier recht boven zijn plek op de vloer; de vloer zelf, de hoogte en de
 * schaal blijven zoals ze zijn.
 */
export function drawOnFloor(board: BoardProjection, { row, col, width, depth, cells, free = MARGIN }: Floor, drawing: Drawing): string {
  const project: Project = (x, y, z) => ({ ...board.project(col + x, row + y, z), x: board.project(col + x, row + y, 0).x });
  const anchor = project(width / 2, depth - ANCHOR, 0);
  const trial = createPen(project, anchor.scale);
  drawing(trial.pen, width, depth, cells);

  // Langs elke zijde: hoeveel ruimte is er vanaf het ankerpunt, en hoeveel heeft de tekening nodig?
  let factor = 1;
  const corners = rectangle(MARGIN, free, width - 2 * MARGIN, depth - MARGIN - free).map(([x, y]) => project(x, y, 0));
  corners.forEach((from, index) => {
    const to = corners[(index + 1) % corners.length] ?? from;
    const length = Math.hypot(to.x - from.x, to.y - from.y);
    const outwards = (a: Point, b: Point): number => ((b.x - a.x) * (to.y - from.y) - (b.y - a.y) * (to.x - from.x)) / length;
    for (const mark of trial.marks) {
      const needed = outwards(anchor, mark);
      if (needed > 0) {
        factor = Math.min(factor, (outwards(anchor, from) - mark.reach) / needed);
      }
    }
  });

  const { pen, parts } = createPen((x, y, z) => {
    const point = project(x, y, z);
    return { x: anchor.x + (point.x - anchor.x) * factor, y: anchor.y + (point.y - anchor.y) * factor, scale: point.scale * factor };
  }, free > MARGIN ? anchor.scale * factor : anchor.scale);
  drawing(pen, width, depth, cells);
  return parts.join("");
}
