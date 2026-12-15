import { OBJECT_CATALOG, isOccupiable, type ObjectType } from "../model/catalog.js";
import { DIRECTIONS, type Direction, type GlobalClue, type SuspectClue } from "../model/clue.js";
import { PERSON_NAMES, ROOM_NAMES } from "../model/names.js";
import { GENDERS, type Cell, type Gender, type Person, type Puzzle, type PuzzleObject } from "../model/puzzle.js";

/*
 * Willekeurige kleine puzzels voor de tests van de deductie-solver (spec §7, Kruiscontrole).
 * Alleen voor tests. Dit is niet de generator van §6.1: de puzzels zijn structureel geldig
 * (ze komen door `puzzleFormatErrors` en `validatePuzzle`), maar hebben vaak geen of meer dan
 * één oplossing. Dat is de bedoeling: de solver moet op elke geldige puzzel hetzelfde doen
 * als de denkstappen van de verifier.
 *
 * Het bestand importeert alleen uit `src/model/` en kent de clue-predicaten dus niet. Voor
 * de meeste clue-typen rekent het zelf uit of de clue waar is in een verborgen plaatsing,
 * zodat er genoeg puzzels bij zijn met een oplossing. Klopt die eigen rekensom niet met de
 * predicaten, dan heeft zo'n puzzel hooguit geen oplossing: de tests vergelijken de solver
 * met de verifier en met een letterlijke denkstap, niet met de verborgen plaatsing.
 */

/** Een deterministische reeks getallen in [0, 1) uit een seed (mulberry32). */
function randomSource(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

interface Dice {
  /** Een geheel getal van 0 tot en met `n − 1`. */
  int(n: number): number;
  chance(probability: number): boolean;
  pick<T>(items: readonly T[]): T;
  shuffled<T>(items: readonly T[]): T[];
}

function diceFrom(seed: number): Dice {
  const random = randomSource(seed);
  const int = (n: number): number => Math.floor(random() * n);
  const pick = <T>(items: readonly T[]): T => {
    const item = items[int(items.length)];
    if (item === undefined) {
      throw new Error("kiezen uit een lege lijst");
    }
    return item;
  };
  return {
    int,
    chance: (probability) => random() < probability,
    pick,
    shuffled: <T>(items: readonly T[]): T[] => {
      const rest = [...items];
      const result: T[] = [];
      while (rest.length > 0) {
        result.push(...rest.splice(int(rest.length), 1));
      }
      return result;
    },
  };
}

/** Het bord met een verborgen plaatsing: per persoon (in de volgorde van `persons`) een cel. */
interface Board {
  size: number;
  roomIds: string[];
  roomGrid: string[][];
  objects: PuzzleObject[];
  persons: Array<{ name: string; gender: Gender; isVictim: boolean }>;
  cells: Cell[];
}

const OBJECT_TYPES = Object.keys(OBJECT_CATALOG) as ObjectType[];
const OCCUPIABLE_TYPES = OBJECT_TYPES.filter(isOccupiable);

function allCells(size: number): Cell[] {
  const cells: Cell[] = [];
  for (let r = 0; r < size; r++) {
    for (let c = 0; c < size; c++) {
      cells.push([r, c]);
    }
  }
  return cells;
}

function neighbours([r, c]: Cell, size: number): Cell[] {
  const around: Cell[] = [
    [r - 1, c],
    [r + 1, c],
    [r, c - 1],
    [r, c + 1],
  ];
  return around.filter(([row, col]) => row >= 0 && row < size && col >= 0 && col < size);
}

function roomOf(board: Pick<Board, "roomGrid">, [r, c]: Cell): string {
  const room = board.roomGrid[r]?.[c];
  if (room === undefined) {
    throw new Error(`cel [${r},${c}] ligt buiten het bord`);
  }
  return room;
}

/** R-ROOM-1, R-ROOM-2: kamers die vanuit een startcel groeien, en dus samenhangend zijn. */
function randomRoomGrid(dice: Dice, size: number, roomIds: string[]): string[][] {
  const grid: Array<Array<string | undefined>> = Array.from({ length: size }, () => new Array(size).fill(undefined));
  const cells = dice.shuffled(allCells(size));
  roomIds.forEach((id, index) => {
    const [r, c] = cells[index] ?? [0, 0];
    (grid[r] ?? [])[c] = id;
  });
  for (;;) {
    const open = cells.flatMap((cell) => {
      if (grid[cell[0]]?.[cell[1]] !== undefined) {
        return [];
      }
      const rooms = neighbours(cell, size).flatMap(([r, c]) => grid[r]?.[c] ?? []);
      return rooms.length > 0 ? [{ cell, rooms }] : [];
    });
    if (open.length === 0) {
      break;
    }
    const { cell, rooms } = dice.pick(open);
    (grid[cell[0]] ?? [])[cell[1]] = dice.pick(rooms);
  }
  return grid.map((row) => row.map((id) => id ?? ""));
}

/** R-OBJ-0, R-OBJ-3: hooguit twee objecten van één of twee cellen, in één kamer en op vrije cellen. */
function randomObjects(dice: Dice, size: number, roomGrid: string[][]): PuzzleObject[] {
  const objects: PuzzleObject[] = [];
  const taken = new Set<string>();
  const count = dice.int(size === 2 ? 2 : 3);
  for (let i = 0; i < count; i++) {
    const first = dice.pick(allCells(size));
    if (taken.has(String(first))) {
      continue;
    }
    const cells = [first];
    const beside = neighbours(first, size).filter(
      (cell) => !taken.has(String(cell)) && roomOf({ roomGrid }, cell) === roomOf({ roomGrid }, first),
    );
    if (beside.length > 0 && dice.chance(0.3)) {
      cells.push(dice.pick(beside));
    }
    for (const cell of cells) {
      taken.add(String(cell));
    }
    objects.push({ type: dice.pick(OBJECT_TYPES), cells });
  }
  return objects;
}

function isBlocked(objects: PuzzleObject[], [r, c]: Cell): boolean {
  return objects.some((object) => !isOccupiable(object.type) && object.cells.some((cell) => cell[0] === r && cell[1] === c));
}

function personsInRoom(board: Board, room: string): number {
  return board.cells.filter((cell) => roomOf(board, cell) === room).length;
}

/** Staat het slachtoffer in de verborgen plaatsing met precies één ander in zijn kamer (R-KILL-1)? */
function killRuleHolds(board: Board): boolean {
  const victim = board.persons.findIndex((person) => person.isVictim);
  const cell = board.cells[victim];
  return cell !== undefined && personsInRoom(board, roomOf(board, cell)) === 2;
}

function randomBoard(dice: Dice, size: number): Board {
  const roomCount = 2 + dice.int(Math.min(size, 4));
  const roomIds = ROOM_NAMES.slice(0, roomCount).map((room) => room.name.toLowerCase());
  const roomGrid = randomRoomGrid(dice, size, roomIds);
  const objects = randomObjects(dice, size, roomGrid);
  const victim = dice.int(size);
  const persons = dice
    .shuffled(PERSON_NAMES)
    .slice(0, size)
    .map(({ name, gender }, index) => ({ name, gender, isVictim: index === victim }));
  // Eén persoon per rij en per kolom (R-PLACE); liefst op cellen zonder blokkerend object.
  let cells: Cell[] = [];
  for (let attempt = 0; attempt < 20; attempt++) {
    const rows = dice.shuffled(Array.from({ length: size }, (_, index) => index));
    const cols = dice.shuffled(rows);
    cells = rows.map((r, index): Cell => [r, cols[index] ?? 0]);
    if (cells.every((cell) => !isBlocked(objects, cell))) {
      break;
    }
  }
  return { size, roomIds, roomGrid, objects, persons, cells };
}

/** Hoeveel stappen `a` in de richting `direction` van `b` ligt; positief betekent dat hij daar ligt (§4.1). */
function steps(direction: Direction, a: Cell, b: Cell): number {
  switch (direction) {
    case "boven":
      return b[0] - a[0];
    case "onder":
      return a[0] - b[0];
    case "links":
      return b[1] - a[1];
    case "rechts":
      return a[1] - b[1];
  }
}

/** De clue zelf als hij waar is in de verborgen plaatsing, en anders zijn ontkende vorm (R-CLUE-4). */
function madeTrue<T extends object>(clue: T, isTrue: boolean): T & { negated?: boolean } {
  return isTrue ? clue : { ...clue, negated: true };
}

/** R-CLUE-9: de geslachten waarvan er behalve `owner` minstens twee anderen zijn. */
function gendersFor(board: Board, owner: number): Gender[] {
  return GENDERS.filter(
    (gender) => board.persons.filter((person, index) => index !== owner && person.gender === gender).length >= 2,
  );
}

/**
 * Een clue die waar is in de verborgen plaatsing, van een type waarvan dit bestand de
 * betekenis zelf kan uitrekenen: rij, kolom, kamer, object op de eigen cel, richting, afstand
 * en de clues over wie er in de kamer is. C-WITH en C-ALONE-WITH noemen nooit het slachtoffer
 * (V-CLUE-NO-REVEAL). Met `relational` noemt de clue nooit met opzet de eigen rij of kolom,
 * zodat de puzzel vaker pas met twee of drie clues tegelijk valt.
 */
function trueClue(dice: Dice, board: Board, owner: number, relational: boolean): SuspectClue {
  const cell = board.cells[owner] ?? [0, 0];
  const room = roomOf(board, cell);
  const others = board.persons.map((_, index) => index).filter((index) => index !== owner);
  const other = dice.pick(others);
  const otherCell = board.cells[other] ?? [0, 0];
  const otherName = board.persons[other]?.name ?? "";
  const suspects = others.filter((index) => board.persons[index]?.isVictim === false);
  /** De anderen in de kamer van `owner`; het slachtoffer telt mee (§4.1). */
  const roommates = others.filter((index) => roomOf(board, board.cells[index] ?? [0, 0]) === room);
  const genders = gendersFor(board, owner);
  const kinds = [
    "row",
    "col",
    "room",
    "on",
    "dir",
    "dir",
    "offset",
    "offset",
    "alone",
    ...(suspects.length > 0 ? ["with", "alone-with"] : []),
    ...(genders.length > 0 ? ["with-gender"] : []),
  ];
  switch (dice.pick(kinds)) {
    case "row": {
      const k = dice.chance(relational ? 0 : 0.4) ? cell[0] : dice.int(board.size);
      return madeTrue<SuspectClue>({ type: "C-ROW", k }, cell[0] === k);
    }
    case "col": {
      const k = dice.chance(relational ? 0 : 0.4) ? cell[1] : dice.int(board.size);
      return madeTrue<SuspectClue>({ type: "C-COL", k }, cell[1] === k);
    }
    case "room": {
      const named = dice.chance(0.6) ? room : dice.pick(board.roomIds);
      return madeTrue<SuspectClue>({ type: "C-ROOM", room: named }, room === named);
    }
    case "on": {
      const here = board.objects.find((object) => object.cells.some(([r, c]) => r === cell[0] && c === cell[1]))?.type;
      const object = here !== undefined && isOccupiable(here) ? here : dice.pick(OCCUPIABLE_TYPES);
      return madeTrue<SuspectClue>({ type: "C-ON", object }, here === object);
    }
    case "dir": {
      const direction = dice.pick(DIRECTIONS);
      return madeTrue<SuspectClue>({ type: "C-DIR", direction, person: otherName }, steps(direction, cell, otherCell) > 0);
    }
    case "offset": {
      const direction = dice.pick(DIRECTIONS);
      const distance = steps(direction, cell, otherCell);
      const k = distance > 0 && dice.chance(0.8) ? distance : 1 + dice.int(board.size - 1);
      return madeTrue<SuspectClue>({ type: "C-OFFSET", direction, person: otherName, k }, distance === k);
    }
    case "alone":
      return madeTrue<SuspectClue>({ type: "C-ALONE" }, roommates.length === 0);
    case "with-gender": {
      const gender = dice.pick(genders);
      const isTrue = roommates.some((index) => board.persons[index]?.gender === gender);
      return madeTrue<SuspectClue>({ type: "C-WITH-GENDER", gender }, isTrue);
    }
    case "alone-with": {
      const suspect = dice.pick(suspects);
      const person = board.persons[suspect]?.name ?? "";
      const isTrue = roommates.length === 1 && roommates[0] === suspect;
      return madeTrue<SuspectClue>({ type: "C-ALONE-WITH", person }, isTrue);
    }
    default: {
      const suspect = dice.pick(suspects);
      const person = board.persons[suspect]?.name ?? "";
      return madeTrue<SuspectClue>({ type: "C-WITH", person }, roommates.includes(suspect));
    }
  }
}

/** Een clue van een willekeurig type uit §4.2, goedgevormd maar niet per se waar. */
function anyClue(dice: Dice, board: Board, owner: number): SuspectClue {
  const others = board.persons.filter((_, index) => index !== owner);
  const suspects = others.filter((person) => !person.isVictim);
  const genders = gendersFor(board, owner);
  const kinds = [
    "C-ROOM",
    "C-ON",
    "C-BESIDE",
    "C-ROW",
    "C-COL",
    "C-ROOM-CORNER",
    "C-ALONE",
    "C-DIR",
    "C-OFFSET",
    ...(suspects.length > 0 ? ["C-WITH", "C-ALONE-WITH"] : []),
    ...(genders.length > 0 ? ["C-WITH-GENDER"] : []),
  ];
  const clue = ((): SuspectClue => {
    switch (dice.pick(kinds)) {
      case "C-ROOM":
        return { type: "C-ROOM", room: dice.pick(board.roomIds) };
      case "C-ON":
        return { type: "C-ON", object: dice.pick(OCCUPIABLE_TYPES) };
      case "C-BESIDE":
        return { type: "C-BESIDE", object: dice.pick(OBJECT_TYPES) };
      case "C-ROW":
        return { type: "C-ROW", k: dice.int(board.size) };
      case "C-COL":
        return { type: "C-COL", k: dice.int(board.size) };
      case "C-ROOM-CORNER":
        return { type: "C-ROOM-CORNER" };
      case "C-ALONE":
        return { type: "C-ALONE" };
      case "C-DIR":
        return { type: "C-DIR", direction: dice.pick(DIRECTIONS), person: dice.pick(others).name };
      case "C-OFFSET":
        return {
          type: "C-OFFSET",
          direction: dice.pick(DIRECTIONS),
          person: dice.pick(others).name,
          k: 1 + dice.int(board.size - 1),
        };
      case "C-WITH":
        return { type: "C-WITH", person: dice.pick(suspects).name };
      case "C-ALONE-WITH":
        return { type: "C-ALONE-WITH", person: dice.pick(suspects).name };
      default:
        return { type: "C-WITH-GENDER", gender: dice.pick(genders) };
    }
  })();
  return dice.chance(0.3) ? { ...clue, negated: true } : clue;
}

/** Een globale clue. Met `mustBeTrue` is hij waar in de verborgen plaatsing. */
function globalClue(dice: Dice, board: Board, mustBeTrue: boolean): GlobalClue {
  const room = dice.pick(board.roomIds);
  const count = personsInRoom(board, room);
  // R-CLUE-8: 0 ≤ k ≤ max(2, N − 2).
  const maxK = Math.max(2, board.size - 2);
  if (mustBeTrue) {
    if (dice.chance(0.15) && board.roomIds.every((id) => personsInRoom(board, id) > 0)) {
      return { type: "G-NO-EMPTY" };
    }
    if (dice.chance(0.3)) {
      return madeTrue<GlobalClue>({ type: "G-EMPTY-ROOM", room }, count === 0);
    }
    const k = count <= maxK && dice.chance(0.8) ? count : dice.int(maxK + 1);
    return madeTrue<GlobalClue>({ type: "G-COUNT-ROOM", room, k }, count === k);
  }
  switch (dice.int(4)) {
    case 0:
      return { type: "G-NO-EMPTY" };
    case 1:
      return madeTrue<GlobalClue>({ type: "G-EMPTY-ROOM", room }, dice.chance(0.6));
    default:
      return madeTrue<GlobalClue>({ type: "G-COUNT-ROOM", room, k: dice.int(maxK + 1) }, dice.chance(0.7));
  }
}

/**
 * Een willekeurige, structureel geldige puzzel van `size` × `size`; dezelfde `seed` en `size`
 * geven dezelfde puzzel. Er zijn drie soorten:
 * - `gemengd` en `relaties` (samen ruim twee derde): alleen clues die waar zijn in een verborgen
 *   plaatsing die aan R-PLACE en R-KILL voldoet, met af en toe één clue van een willekeurig type
 *   erbij. Bij `relaties` noemt geen clue rechtstreeks een rij of kolom en zijn er meer clues;
 * - `willekeurig`: clues van een willekeurig type, meestal tegenstrijdig of met veel oplossingen.
 */
export function randomPuzzle(seed: number, size: number): Puzzle {
  const dice = diceFrom(seed * 31 + size);
  const sort = dice.pick(["willekeurig", "gemengd", "gemengd", "relaties", "relaties", "relaties"] as const);
  const consistent = sort !== "willekeurig";
  let board = randomBoard(dice, size);
  for (let attempt = 0; consistent && attempt < 40 && !killRuleHolds(board); attempt++) {
    board = randomBoard(dice, size);
  }

  const persons = board.persons.map((person, index): Person => {
    if (person.isVictim) {
      return { name: person.name, gender: person.gender, role: "victim", clues: [{ type: "R-KILL-1" }] };
    }
    const clues: SuspectClue[] = [];
    if (consistent) {
      const count = sort === "relaties" ? 3 + dice.int(size) : 1 + dice.int(size);
      for (let i = 0; i < count; i++) {
        clues.push(trueClue(dice, board, index, sort === "relaties"));
      }
      if (dice.chance(0.1)) {
        clues.push(anyClue(dice, board, index));
      }
    } else {
      const count = 1 + dice.int(2);
      for (let i = 0; i < count; i++) {
        clues.push(anyClue(dice, board, index));
      }
    }
    return { name: person.name, gender: person.gender, role: "suspect", clues };
  });

  const globalClues: GlobalClue[] = [];
  const globalCount = dice.int(3);
  for (let i = 0; i < globalCount; i++) {
    globalClues.push(globalClue(dice, board, consistent));
  }

  return {
    formatVersion: 1,
    size,
    difficulty: "makkelijk",
    rooms: board.roomIds.map((id, index) => ({ id, name: ROOM_NAMES[index]?.name ?? id })),
    roomGrid: board.roomGrid,
    objects: board.objects,
    persons,
    globalClues,
  };
}
