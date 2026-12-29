import { isObjectType, isOccupiable } from "../model/catalog.js";
import type { Puzzle } from "../model/puzzle.js";
import { type BoardProjection, type Point, type Quad, projectBoard } from "./board-projection.js";
import { FLOOR_PATTERNS, type FloorPattern, floorPatternIndex } from "./floor-pattern.js";
import { drawFurniture } from "./furniture/furniture.js";
import { longNameCells } from "./room-name.js";

/*
 * De tekening onder de cellen van het bord (spec UI-VIEW, UI-WALL, UI-ROOM, UI-BLOCK, UI-ICON; besluit
 * V88): het houten plateau met de vloer van elke kamer en haar patroon (floor-pattern.ts), de
 * arcering, de lijnen, de muren en de meubels (furniture/), als één `<svg>`. Alles komt uit het
 * rekenmodel van board-projection.ts, net als de klikvlakken van de cellen (board.ts). Het ontwerp
 * staat in docs/ontwerp/ronde-3/. De tekening hangt alleen van de puzzel af, niet van de speltoestand. Alleen
 * het licht op een kamer komt en gaat (UI-LIGHT, room-light.ts).
 *
 * De camera hangt af van de breedte van het bord (`WIDE_BOARD_MIN_WIDTH`), en die kent `renderBoard`
 * niet. Daarom staat elk bord er in twee beelden op (`BOARD_VIEWS`); board-css.ts toont het beeld
 * dat bij de breedte hoort. Binnen een beeld schaalt alles mee met het bord.
 *
 * Deze code draait ook in de browser: ze importeert alleen uit src/ui/ en src/model/, en bouwt de
 * SVG als tekst, zonder DOM.
 */

/** Een beeld van het bord: een camera, met de breedte in pixels waarop de tekening is gemaakt. */
export interface BoardView {
  readonly name: "narrow" | "wide";
  readonly width: number;
}

/** Een zijde van een cel, van (x0, y0) naar (x1, y1) in cellen: x langs de kolommen en y langs de rijen. */
export type Side = readonly [x0: number, y0: number, x1: number, y1: number];

/** De twee beelden van het bord: dat van een smal bord en dat van een breed bord. */
export const BOARD_VIEWS: readonly [narrow: BoardView, wide: BoardView] = [
  { name: "narrow", width: 400 },
  { name: "wide", width: 600 },
];

/**
 * UI-ROOM: het vaste palet van 8 achtergrondkleuren (besluit V62). Kamer `i`, 0-gebaseerd in
 * de volgorde van `rooms`, krijgt kleur `i mod 8`. De eerste vier komen uit de mock-up v0.1.
 */
export const ROOM_PALETTE: readonly string[] = [
  "#EAD7B4",
  "#D3E2D4",
  "#DAD5E8",
  "#F0D6CA",
  "#CFE0E6",
  "#DDE3B4",
  "#E3C9DC",
  "#D8D4CB",
];

/**
 * UI-ROOM: bij elke kleur uit `ROOM_PALETTE` de toon waarin het vloerpatroon erop ligt: dezelfde kleur, iets
 * donkerder, bij elke kleur met hetzelfde contrast (1,27 : 1). Hij blijft lichter dan een gedimde vloer (UI-DIM).
 */
export const PATTERN_PALETTE: readonly string[] = [
  "#DBBD8C",
  "#B4CCB6",
  "#C4BCD9",
  "#E5BAA8",
  "#AFC9D3",
  "#C3CD85",
  "#D4AFC9",
  "#C2BCB0",
];

/** De zijde van de speelvloer in ontwerpeenheden; de maten hieronder zijn in die eenheden, voor elke N. */
const FLOOR = 600;
/** UI-WALL: de dikte van een muur en van de lijn rond de speelvloer. */
const WALL = 10;
/** UI-WALL: de dikte van de lijn tussen twee cellen van dezelfde kamer. */
const LINE = 1.4;
/** De dikte van de lijn rond het plateau. */
const OUTLINE = 2.4;
/** De afstand van de sierlijn op de houten rand tot de rand van het plateau. */
const TRIM = 7;
/** UI-BLOCK: het aantal strepen op de bovenzijde van een gearceerde cel, en hun dikte. */
const HATCH_LINES = 6;
const HATCH_WIDTH = 3;

const round = (value: number): number => Number(value.toFixed(2));
/** Een punt op een tiende pixel: genoeg voor een vloerpatroon, en het scheelt een vijfde van de tekst. */
const coarse = ({ x, y }: Point): string => `${Number(x.toFixed(1))} ${Number(y.toFixed(1))}`;
const at = ({ x, y }: Point): string => `${round(x)} ${round(y)}`;
const line = (from: Point, to: Point): string => `M${at(from)}L${at(to)}`;
/** Een gesloten vorm als deel van een pad. */
export const shape = (points: readonly Point[]): string => `M${points.map(at).join("L")}Z`;

/**
 * Dezelfde tekening met de rechte lijnen relatief geschreven ("l3.1 0" vanaf het vorige punt in plaats van
 * "L190.9 155.7"). Alle punten blijven precies gelijk, en de meubels zijn een zevende minder tekst. Een pad
 * met een kromme blijft zoals het is.
 */
function relativeLines(svg: string): string {
  return svg.replace(/M([\d.-]+ [\d.-]+(?:L[\d.-]+ [\d.-]+)+)(?=[MZ"])/g, (_, list: string) => {
    const points = list.split("L").map((pair) => pair.split(" ").map(Number) as [number, number]);
    const steps = points.slice(1).map(([x, y], index) => {
      const [fromX, fromY] = points[index] as [number, number];
      return `${Number((x - fromX).toFixed(1))} ${Number((y - fromY).toFixed(1))}`;
    });
    // Een minteken scheidt al: daar hoeft geen spatie voor.
    return `M${points[0]?.join(" ")}l${steps.join(" ").replace(/ -/g, "-")}`;
  });
}

/** De rechthoek op de vloer van (x0, y0) tot (x1, y1), in cellen, zoals hij op het scherm komt. */
function floorQuad(projection: BoardProjection, x0: number, y0: number, x1: number, y1: number): Quad {
  return [projection.project(x0, y0), projection.project(x1, y0), projection.project(x1, y1), projection.project(x0, y1)];
}

/**
 * UI-WALL: een muur van (x0, y0) naar (x1, y1), in cellen, als vlak op de vloer van `thickness` ontwerpeenheden dik.
 * Hij steekt aan beide einden een halve dikte uit, zodat hoeken dicht zijn.
 */
export function wallShape(projection: BoardProjection, [x0, y0, x1, y1]: Side, thickness = WALL): string {
  const half = (thickness / 2) * (projection.cells.length / FLOOR);
  return shape(floorQuad(projection, x0 - half, y0 - half, x1 + half, y1 + half));
}

/**
 * UI-AXIS: het midden van het hout dat op een rand van `rim` cellen te zien is, tussen de lijn rond het
 * plateau en de muur rond de speelvloer: hoe ver het van de speelvloer ligt, in cellen.
 */
export function woodMiddle(size: number, rim: number): number {
  return (rim + ((WALL - OUTLINE) / 2) * (size / FLOOR)) / 2;
}

/**
 * De tekening van het bord in één beeld, als `<svg class="board-drawing view-…">`. Ze is
 * versiering voor een schermlezer (`aria-hidden`): wat ze toont, staat in de naam van de cellen
 * (UI-A11Y).
 *
 * - UI-ROOM: in `g.floor` staat per kamer één `path`, in de volgorde van `rooms`, met de class
 *   `room-color-{i mod 8}` (`ROOM_PALETTE`). Elk deel van het pad is een cel, in leesvolgorde.
 * - UI-ROOM: in `g.floor-patterns` staat per kamer één `path` met het patroon van haar vloer, met de classes
 *   `floor-pattern-{nummer}` (`FLOOR_PATTERNS`) en `pattern-tone-{i mod 8}` (`PATTERN_PALETTE`), en
 *   `filled` bij een patroon van gevulde vormen. Elke cel van de kamer heeft hetzelfde patroon.
 * - UI-BLOCK: `path.hatch` heeft de arcering van elke cel met een blokkerend object.
 * - UI-WALL: `path.lines` heeft de dunne lijnen over het hele bord en `path.walls` de muren: een
 *   vlak langs elke zijde tussen twee kamers en langs de rand van de speelvloer.
 * - UI-ICON: `g.furniture` heeft de meubels van elk object (`drawFurniture`), elk in een `g` met
 *   `data-furniture`. Een meubel blijft binnen de cellen van zijn object en laat de muur eromheen vrij.
 *   In een cel waar de kamernaam op twee regels staat, is het zo klein dat het onder die naam past (UI-ROOM).
 * - UI-LIGHT: `path.light-floor`, `path.light-wall` en `path.light-core` zijn leeg: er licht geen kamer op. De browser
 *   vult ze (`roomLightPaths` in room-light.ts).
 */
export function renderBoardDrawing(puzzle: Puzzle, view: BoardView): string {
  const { size } = puzzle;
  const projection = projectBoard(size, view.width);
  const { cells, plateau, rim, rimBack } = projection;
  // Eén ontwerpeenheid in cellen, en in pixels van de tekening in het midden van de vloer.
  const unit = size / FLOOR;
  const pixels = projection.project(size / 2, size / 2).scale * unit;
  const stroke = (units: number): string => `stroke-width="${round(units * pixels)}"`;
  const indexes = Array.from({ length: size }, (_, index) => index);

  const floors = puzzle.rooms.map((room, index) => {
    const quads = cells.flatMap((row, r) => row.filter((_, c) => puzzle.roomGrid[r]?.[c] === room.id));
    return `<path class="room-color-${index % ROOM_PALETTE.length}" d="${quads.map(shape).join("")}"/>`;
  });

  // Het patroon ligt plat op de vloer: elk punt gaat door de camera, dus een `<pattern>` kan hier niet.
  const patterns = puzzle.rooms.map((room, index) => {
    const number = floorPatternIndex(room.name, index);
    const { shapes, lineWidth } = FLOOR_PATTERNS[number] as FloorPattern;
    const inCell = (r: number, c: number): string[] =>
      shapes.map((points) => `M${points.map(([x, y]) => coarse(projection.project(c + x, r + y))).join("L")}`);
    const drawn = indexes.flatMap((r) => indexes.flatMap((c) => (puzzle.roomGrid[r]?.[c] === room.id ? inCell(r, c) : [])));
    const classes = `floor-pattern-${number} pattern-tone-${index % PATTERN_PALETTE.length}`;
    return lineWidth === 0 ? `<path class="${classes} filled" d="${drawn.join("")}"/>` : `<path class="${classes}" ${stroke(lineWidth / unit)} d="${drawn.join("")}"/>`;
  });

  const [trim, trimBack] = [rim - TRIM * unit, rimBack - TRIM * unit];

  const blocked = puzzle.objects.filter(({ type }) => isObjectType(type) && !isOccupiable(type)).flatMap((object) => object.cells);
  const hatch = blocked.flatMap(([row, col]) => {
    // Strepen op gelijke afstand onder 45 graden, van de boven- of rechterzijde naar de linker- of onderzijde.
    // Een streep stopt een halve streepdikte vóór de zijde: zo steekt haar rechte einde niet in de cel ernaast.
    const end = (HATCH_WIDTH / 2) * unit;
    return Array.from({ length: 2 * HATCH_LINES }, (_, index) => {
      const along = (index + 0.5) / HATCH_LINES;
      const [near, far] = [Math.min(along, 1) - end, Math.max(along - 1, 0) + end];
      return line(projection.project(col + near, row + far), projection.project(col + far, row + near));
    });
  });

  const lines = indexes.slice(1).flatMap((index) => [
    line(projection.project(index, 0), projection.project(index, size)),
    line(projection.project(0, index), projection.project(size, index)),
  ]);

  const wall = (...side: Side): string => wallShape(projection, side);
  const walls = [wall(0, 0, size, 0), wall(0, size, size, size), wall(0, 0, 0, size), wall(size, 0, size, size)];
  for (const r of indexes) {
    for (const c of indexes) {
      const room = puzzle.roomGrid[r]?.[c];
      if (r > 0 && puzzle.roomGrid[r - 1]?.[c] !== room) walls.push(wall(c, r, c + 1, r));
      if (c > 0 && puzzle.roomGrid[r]?.[c - 1] !== room) walls.push(wall(c, r, c, r + 1));
    }
  }

  const lowered = longNameCells(puzzle);
  const furniture = puzzle.objects.flatMap(({ type, cells: on }) => drawFurniture(projection, type, on, lowered).map((piece) => relativeLines(piece.svg)));

  return [
    `<svg class="board-drawing view-${view.name}" aria-hidden="true" viewBox="0 0 ${view.width} ${round(projection.height)}">`,
    `<path class="plateau-shadow" d="${shape([plateau.top[0], plateau.top[1], plateau.front[2], plateau.front[3]])}"/>`,
    `<path class="plateau-front" ${stroke(OUTLINE)} d="${shape(plateau.front)}"/>`,
    `<path class="plateau-top" ${stroke(OUTLINE)} d="${shape(plateau.top)}"/>`,
    `<path class="plateau-trim" ${stroke(LINE)} d="${shape(floorQuad(projection, -trim, -trimBack, size + trim, size + trim))}"/>`,
    `<g class="floor">${floors.join("")}</g>`,
    `<g class="floor-patterns">${patterns.join("")}</g>`,
    '<path class="light-floor" d=""/>',
    `<path class="hatch" ${stroke(HATCH_WIDTH)} d="${hatch.join("")}"/>`,
    `<path class="lines" ${stroke(LINE)} d="${lines.join("")}"/>`,
    `<path class="walls" d="${walls.join("")}"/>`,
    '<path class="light-wall" d=""/>',
    '<path class="light-core" d=""/>',
    `<g class="furniture">${furniture.join("")}</g>`,
    "</svg>",
  ].join("");
}
