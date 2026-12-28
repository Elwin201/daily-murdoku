/*
 * De vloerpatronen van de kamers (spec UI-ROOM, besluit V88): een vaste set van 8, en welk patroon bij
 * welke kamernaam hoort. Een patroon is hier de vloer van één cel, van boven gezien;
 * board-drawing.ts legt het in elke cel van de kamer plat op het schuine bord, in de toon die bij
 * de kamerkleur hoort. De patronen lijken op die van het ontwerp in docs/ontwerp/ronde-3/.
 *
 * Geen patroon heeft een schuine streep die van zijde tot zijde doorloopt: dat is de arcering van
 * UI-BLOCK. De enige schuine lijnen zijn die van losse ruiten en de voegen van natuursteen.
 *
 * Deze code draait ook in de browser: ze importeert niets.
 */

/** Een plek in de cel, van (0, 0) linksachter tot (1, 1) rechtsvoor. */
export type FloorPoint = readonly [along: number, down: number];

/** Het patroon van één cel. */
export interface FloorPattern {
  /** De dikte van de lijnen, in cellen; 0 betekent: de vormen zijn gevuld. */
  readonly lineWidth: number;
  /** Lijnen van punt naar punt. Waar twee gevulde vormen over elkaar liggen, is de vloer weer te zien (evenodd). */
  readonly shapes: ReadonlyArray<readonly FloorPoint[]>;
}

/** Een horizontale lijn op hoogte `y`, en een verticale op `x`. */
const across = (y: number, from = 0, to = 1): FloorPoint[] => [[from, y], [to, y]];
const along = (x: number, from = 0, to = 1): FloorPoint[] => [[x, from], [x, to]];
const rectangle = (x0: number, y0: number, x1: number, y1: number): FloorPoint[] => [[x0, y0], [x1, y0], [x1, y1], [x0, y1], [x0, y0]];
/** Een ruit met een halve breedte en hoogte van `r`. */
const diamond = (x: number, y: number, r: number): FloorPoint[] => [[x, y - r], [x + r, y], [x, y + r], [x - r, y], [x, y - r]];
/** Een stip: een lijntje met ronde uiteinden, iets breder dan hoog, zodat hij plat ligt. */
const dot = (x: number, y: number): FloorPoint[] => across(y, x - 0.012, x + 0.012);

/** De middens van de vier kwarten van een cel. */
const QUARTERS: readonly FloorPoint[] = [[0.25, 0.25], [0.75, 0.25], [0.25, 0.75], [0.75, 0.75]];

const PLANKS: FloorPattern = {
  lineWidth: 0.015,
  shapes: [across(0.25), across(0.5), across(0.75), along(0.62, 0, 0.25), along(0.2, 0.25, 0.5), along(0.82, 0.5, 0.75), along(0.4, 0.75, 1)],
};

/** Vier banen, twee elke kant op: waar ze kruisen is de vloer weer te zien, en zo ontstaan de tegels. */
const CHECKERBOARD: FloorPattern = {
  lineWidth: 0,
  shapes: [rectangle(0, 0, 1, 0.25), rectangle(0, 0.5, 1, 0.75), rectangle(0, 0, 0.25, 1), rectangle(0.5, 0, 0.75, 1)],
};

const LARGE_DIAMONDS: FloorPattern = { lineWidth: 0, shapes: QUARTERS.map(([x, y]) => diamond(x, y, 0.25)) };

const CARPET: FloorPattern = { lineWidth: 0.024, shapes: QUARTERS.map(([x, y]) => diamond(x, y, 0.13)) };

/** Vier blokken van drie latjes, om en om liggend en staand. */
const PARQUET: FloorPattern = {
  lineWidth: 0.015,
  shapes: [
    across(0.5),
    along(0.5),
    ...[1 / 6, 1 / 3].flatMap((slat) => [across(slat, 0, 0.5), along(0.5 + slat, 0, 0.5), along(slat, 0.5, 1), across(0.5 + slat, 0.5, 1)]),
  ],
};

/** Onregelmatige stenen. De voegen sluiten aan op die van de cel ernaast. */
const NATURAL_STONE: FloorPattern = {
  lineWidth: 0.024,
  shapes: [
    [[0, 0.32], [0.34, 0.28], [0.66, 0.36], [1, 0.32]],
    [[0, 0.7], [0.42, 0.74], [0.74, 0.66], [1, 0.7]],
    [[0.38, 0], [0.34, 0.28]],
    [[0.82, 0], [0.8, 0.34]],
    [[0.16, 0.3], [0.2, 0.72]],
    [[0.62, 0.35], [0.58, 0.7]],
    [[0.42, 0.74], [0.44, 1]],
    [[0.86, 0.68], [0.84, 1]],
  ],
};

const SQUARE_TILES: FloorPattern = { lineWidth: 0.024, shapes: QUARTERS.map(([x, y]) => rectangle(x - 0.21, y - 0.21, x + 0.21, y + 0.21)) };

/** Vier rijen stippen, om en om verschoven. */
const DOTS: FloorPattern = {
  lineWidth: 0.085,
  shapes: [0.125, 0.375, 0.625, 0.875].flatMap((y, row) => [dot(row % 2 === 0 ? 0.125 : 0.375, y), dot(row % 2 === 0 ? 0.625 : 0.875, y)]),
};

/** UI-ROOM: de vaste set van 8 vloerpatronen. */
export const FLOOR_PATTERNS: readonly FloorPattern[] = [PLANKS, CHECKERBOARD, LARGE_DIAMONDS, CARPET, PARQUET, NATURAL_STONE, SQUARE_TILES, DOTS];

/** Per patroon de namen uit de kamerlijst (§2.5) die het krijgen, in de volgorde van `FLOOR_PATTERNS`. */
const ROOMS_BY_PATTERN: ReadonlyArray<readonly string[]> = [
  ["Woonkamer", "Slaapkamer", "Logeerkamer", "Bar"],
  ["Keuken", "Badkamer", "Washok"],
  ["Balzaal", "Eetkamer"],
  ["Hal", "Biljartkamer"],
  ["Bibliotheek", "Werkkamer", "Kantoor"],
  ["Kelder", "Wijnkelder", "Garage"],
  ["Serre"],
  ["Speelkamer", "Atelier"],
];

/**
 * UI-ROOM: het nummer van het vloerpatroon in `FLOOR_PATTERNS` voor een kamer. Een naam uit de kamerlijst heeft
 * altijd hetzelfde patroon. Een andere naam (alleen in testpuzzels, R-NAME-2) krijgt patroon `i mod 8`,
 * met `i` de plaats van de kamer in `rooms`, 0-gebaseerd.
 */
export function floorPatternIndex(roomName: string, roomIndex: number): number {
  const listed = ROOMS_BY_PATTERN.findIndex((names) => names.includes(roomName));
  return listed === -1 ? roomIndex % FLOOR_PATTERNS.length : listed;
}
