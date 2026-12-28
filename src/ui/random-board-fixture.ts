import { OBJECT_CATALOG, type ObjectType } from "../model/catalog.js";
import { ROOM_NAMES } from "../model/names.js";
import type { Puzzle, PuzzleObject } from "../model/puzzle.js";

/*
 * Willekeurige borden voor de tests van de plattegrond (spec UI-VIEW: "elke N ≥ 2 en elke indeling
 * van kamers", R-ROOM-2). Elk bord komt uit een vaste seed, zodat een falende test te herhalen is.
 * De kamers zijn orthogonaal samenhangend (R-ROOM-2), hebben minstens één cel (R-ROOM-5) en staan in
 * `rooms` in een volgorde die niets met hun plaats op het bord te maken heeft. Een bord is geen
 * oplosbare puzzel: de personen en clues zijn die van een andere puzzel en doen voor de plattegrond
 * niet mee.
 */

/** Een kleine, vaste pseudo-toevalsreeks (mulberry32): hetzelfde getal geeft dezelfde reeks. */
export function seededRandom(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let value = state;
    value = Math.imul(value ^ (value >>> 15), value | 1);
    value ^= value + Math.imul(value ^ (value >>> 7), value | 61);
    return ((value ^ (value >>> 14)) >>> 0) / 4294967296;
  };
}

/** De cellen van een rooster naast elkaar in leesvolgorde. */
function neighbours(row: number, col: number, size: number): Array<[number, number]> {
  return ([[row - 1, col], [row + 1, col], [row, col - 1], [row, col + 1]] as Array<[number, number]>).filter(
    ([r, c]) => r >= 0 && r < size && c >= 0 && c < size,
  );
}

/**
 * Verdeelt een bord van `size × size` in `count` samenhangende kamers, in een willekeurige vorm: elke
 * kamer begint op een eigen cel en groeit steeds met een buurcel. Geeft de kamer-id's per cel.
 */
export function randomRoomGrid(random: () => number, size: number, count: number): string[][] {
  const cells = size * size;
  const rooms = Math.min(count, cells);
  const grid: Array<number | undefined> = new Array<number | undefined>(cells).fill(undefined);
  const order = Array.from({ length: cells }, (_, index) => index);
  for (let index = cells - 1; index > 0; index--) {
    const other = Math.floor(random() * (index + 1));
    [order[index], order[other]] = [order[other] as number, order[index] as number];
  }
  for (const [room, cell] of order.slice(0, rooms).entries()) grid[cell] = room;
  for (let left = cells - rooms; left > 0; left--) {
    // Een cel zonder kamer naast een cel met een kamer; welke, en bij welke buur, bepaalt het toeval.
    const open = order.filter((cell) => grid[cell] === undefined && neighbours(Math.floor(cell / size), cell % size, size).some(([r, c]) => grid[r * size + c] !== undefined));
    const cell = open[Math.floor(random() * open.length)] as number;
    const near = neighbours(Math.floor(cell / size), cell % size, size).filter(([r, c]) => grid[r * size + c] !== undefined);
    const [r, c] = near[Math.floor(random() * near.length)] as [number, number];
    grid[cell] = grid[r * size + c];
  }
  return Array.from({ length: size }, (_, row) => Array.from({ length: size }, (_, col) => `k${grid[row * size + col]}`));
}

/** Enkele objecten van één cel op willekeurige cellen, van willekeurige typen uit de catalogus (R-OBJ-0). */
export function randomObjects(random: () => number, size: number, share: number): PuzzleObject[] {
  const types = Object.keys(OBJECT_CATALOG) as ObjectType[];
  const objects: PuzzleObject[] = [];
  for (let row = 0; row < size; row++) {
    for (let col = 0; col < size; col++) {
      if (random() < share) objects.push({ type: types[Math.floor(random() * types.length)] as ObjectType, cells: [[row, col]] });
    }
  }
  return objects;
}

/**
 * Een bord van `size × size` met `count` kamers uit de kamerlijst (R-NAME-2) in een willekeurige
 * volgorde, en objecten op `objectShare` van de cellen. `base` levert de personen en de rest.
 */
export function randomBoard(base: Puzzle, seed: number, size: number, count: number, objectShare = 0.15): Puzzle {
  const random = seededRandom(seed);
  const roomGrid = randomRoomGrid(random, size, count);
  const rooms = Math.min(count, size * size);
  // De namen komen willekeurig uit de lijst, zonder herhaling.
  const names = ROOM_NAMES.map(({ name }) => name);
  for (let index = names.length - 1; index > 0; index--) {
    const other = Math.floor(random() * (index + 1));
    [names[index], names[other]] = [names[other] as string, names[index] as string];
  }
  return {
    ...base,
    size,
    rooms: Array.from({ length: rooms }, (_, index) => ({ id: `k${index}`, name: names[index % names.length] as string })),
    roomGrid,
    objects: randomObjects(random, size, objectShare),
  };
}
