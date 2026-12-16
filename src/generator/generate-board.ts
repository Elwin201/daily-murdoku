import { OBJECT_CATALOG, isObjectType, isOccupiable, type ObjectType } from "../model/catalog.js";
import { FORMAT_VERSION } from "../model/format.js";
import { PERSON_NAMES, ROOM_NAMES } from "../model/names.js";
import type { Cell, Person, Puzzle, PuzzleObject, Room } from "../model/puzzle.js";
import type { Solution } from "../model/solution.js";
import { resolveParams, type GeneratorParams } from "./params.js";
import { createRandom, type Random } from "./random.js";

/*
 * Het fundament van de generator (spec §6.1): uit een seed een plattegrond met kamers en
 * objecten, N personen en een verborgen oplossing. Clues kiest een latere stap bij die
 * oplossing; een bord heeft er nog geen, op de moordregel van het slachtoffer na.
 *
 * De volgorde van het werk:
 * 1. Kamers: kies het aantal, zet in elke kamer één willekeurige cel en laat telkens een
 *    willekeurige kamer met één aangrenzende vrije cel groeien tot het raster vol is.
 * 2. Verborgen oplossing: trek een willekeurige plaatsing met één persoon per rij en kolom
 *    (R-PLACE-1, R-PLACE-2). Bevat minstens één kamer precies twee personen, dan wordt een
 *    van die twee het slachtoffer; de ander is de moordenaar (R-KILL-1, R-KILL-2). Zo niet,
 *    dan begint stap 1 opnieuw.
 * 3. Namen: kamers en personen krijgen een willekeurige naam uit de lijsten (R-NAME-2).
 * 4. Objecten: elk object krijgt een willekeurig type en groeit binnen één kamer
 *    (R-OBJ-3). Een blokkerend object komt nooit op de cel van een persoon (R-PLACE-4).
 *
 * Alle keuzes komen uit de toevalsbron van de seed (G-1). Dit bestand gebruikt alleen het
 * gedeelde puzzelformaat (S-2) en valideert zijn eigen uitkomst niet: dat doen de tests.
 *
 * De namenlijst, de kamerlijst en de objectcatalogus komen uit het gedeelde formaat
 * (R-NAME-3, R-OBJ-CAT). De spec legt hun inhoud vast, niet hun volgorde. De generator sorteert
 * ze daarom vóór hij eruit kiest: een herschikking van een gedeelde lijst verandert zo geen
 * enkel bord.
 */

/**
 * Een gedeelde lijst op naam, als nieuwe lijst. De namen in een lijst zijn verschillend. De
 * vergelijking gaat op UTF-16-code-eenheden en is dus op elke machine gelijk, anders dan
 * `localeCompare`.
 */
function byName<T extends { name: string }>(items: readonly T[]): T[] {
  return [...items].sort((a, b) => (a.name < b.name ? -1 : 1));
}

/** Een bord zonder clues, met de verborgen oplossing waar de clues later bij gekozen worden. */
export interface GeneratedBoard {
  /**
   * De plattegrond en de personen. Het slachtoffer heeft alleen de moordregel, de verdachten
   * hebben nog geen clues: de puzzel is structureel geldig op R-CLUE-0 na.
   */
  puzzle: Puzzle;
  /** De verborgen oplossing: voldoet aan R-PLACE-1 tot en met R-PLACE-4 en R-KILL-1. */
  solution: Solution;
}

/**
 * Het maximum aantal pogingen om een kamerindeling met een verborgen oplossing te vinden. Met
 * `DEFAULT_PARAMS` slaagt ruim de helft van de pogingen. Het maximum is een vangnet voor
 * knoppen waarbij bijna geen kamer twee personen kan bevatten, zoals 14 kamers op 4×4.
 */
const MAX_ATTEMPTS = 1000;

/**
 * De generator vond binnen `MAX_ATTEMPTS` pogingen geen bord. Dat is geen fout in de code en
 * geen fout van de aanroeper: bij deze seed en deze knoppen is er geen bord. Een eigen klasse,
 * zodat wie dit opvangt en als afgekeurde poging telt (G-3, besluit V54) geen andere fouten
 * opvangt.
 */
export class NoBoardError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "NoBoardError";
  }
}

/**
 * Maakt het bord van `seed`: een plattegrond, N personen en een verborgen oplossing.
 * Deterministisch (G-1): dezelfde seed en dezelfde `params` geven hetzelfde bord. Elke
 * tekenreeks is een seed.
 *
 * `params` overschrijft knoppen van `DEFAULT_PARAMS` (D-4). Een `size` buiten 4 tot en met 6
 * geeft een `GeneratorError` met regel-ID `R-GRID-2`, elke andere ongeldige knop een
 * `RangeError` (zie `resolveParams`).
 *
 * Vindt de generator binnen `MAX_ATTEMPTS` pogingen geen bord, dan gooit hij een
 * `NoBoardError` en geeft hij geen bord terug. Met `DEFAULT_PARAMS` komt dat niet voor; het
 * kan alleen met knoppen aan de rand van wat mag, waarbij bijna geen kamer twee personen kan
 * bevatten.
 */
export function generateBoard(seed: string, params: Partial<GeneratorParams> = {}): GeneratedBoard {
  const resolved = resolveParams(params);
  const random = createRandom(seed);
  const grid = gridOf(resolved.size);

  const { roomOf, hidden } = layoutWithPlacement(random, grid, resolved);
  const { rooms, roomGrid } = nameRooms(random, grid, roomOf);
  const standing = nameStanding(random, grid, hidden);

  const puzzle: Puzzle = {
    formatVersion: FORMAT_VERSION,
    size: grid.size,
    difficulty: "makkelijk",
    rooms,
    roomGrid,
    objects: placeObjects(random, grid, resolved, roomOf, hidden.cells),
    persons: standing.map(({ person }) => person),
    globalClues: [],
  };
  const solution: Solution = {
    formatVersion: FORMAT_VERSION,
    placements: Object.fromEntries(standing.map(({ person, cell }) => [person.name, cell])),
  };
  return { puzzle, solution };
}

/** De waarde van een cel die nog bij geen kamer hoort. */
const NO_ROOM = -1;

/**
 * Het raster met zijn cellen als nummers in leesvolgorde: cel `(r, c)` heeft nummer
 * `r × N + c`. Zo is een cel een gewone waarde om te vergelijken en te sorteren.
 */
interface Grid {
  size: number;
  /** De getallen 0 tot en met `N − 1`: de rijen, en ook de kolommen. */
  lines: readonly number[];
  /** Alle celnummers, in leesvolgorde. */
  cells: readonly number[];
  toCell(cell: number): Cell;
  /** Liggen de twee cellen direct boven, onder, links of rechts van elkaar? */
  adjacent(a: number, b: number): boolean;
}

function gridOf(size: number): Grid {
  const toCell = (cell: number): Cell => [Math.floor(cell / size), cell % size];
  return {
    size,
    lines: Array.from({ length: size }, (_, index) => index),
    cells: Array.from({ length: size * size }, (_, index) => index),
    toCell,
    adjacent: (a, b) => {
      const [rowA, colA] = toCell(a);
      const [rowB, colB] = toCell(b);
      return Math.abs(rowA - rowB) + Math.abs(colA - colB) === 1;
    },
  };
}

/** De verborgen oplossing in celnummers: per rij de cel van de persoon, en de cel van het slachtoffer. */
interface HiddenPlacement {
  cells: number[];
  victim: number;
}

/**
 * Een kamerindeling (per celnummer een kamernummer) met een verborgen oplossing die erop past.
 *
 * Elke poging maakt een nieuwe indeling en trekt daarbij één willekeurige plaatsing met één
 * persoon per rij en per kolom (R-PLACE-1, R-PLACE-2). De poging slaagt als minstens één
 * kamer precies twee personen bevat: uit zo'n kamer komt het slachtoffer, de ander is dan de
 * moordenaar (R-KILL-1, R-KILL-2). Anders volgt een nieuwe poging. Zo is elke plaatsing die
 * bij een indeling past even waarschijnlijk, en heeft geen rij of kolom een voorkeur.
 *
 * Er staan nog geen objecten: die komen daarna om de personen heen (R-PLACE-4).
 */
function layoutWithPlacement(
  random: Random,
  grid: Grid,
  params: GeneratorParams,
): { roomOf: number[]; hidden: HiddenPlacement } {
  for (let attempt = 0; attempt < MAX_ATTEMPTS; attempt++) {
    const roomOf = growRooms(random, grid, random.between(params.minRooms, params.maxRooms));
    const cells = random.shuffle(grid.lines).map((col, row) => row * grid.size + col);
    // De cellen van de personen per kamer, voor de kamers met precies twee personen.
    const pairs = [...new Set(roomOf)]
      .map((room) => cells.filter((cell) => roomOf[cell] === room))
      .filter((together) => together.length === 2);
    if (pairs.length > 0) {
      return { roomOf, hidden: { cells, victim: random.pick(random.pick(pairs)) } };
    }
  }
  throw new NoBoardError(`geen bord gevonden: ${MAX_ATTEMPTS} pogingen gaven geen kamer met precies twee personen (R-KILL-1)`);
}

/**
 * R-ROOM-1, R-ROOM-2, R-ROOM-5: verdeelt het raster in `roomCount` samenhangende kamers.
 * Elke kamer begint op een eigen willekeurige cel. Daarna groeit telkens een willekeurige
 * kamer die nog kan groeien met één willekeurige vrije cel die aan haar grenst, tot elke
 * cel bij een kamer hoort. De kamer kiezen, en niet de cel, houdt de kamers ongeveer even
 * groot.
 */
function growRooms(random: Random, grid: Grid, roomCount: number): number[] {
  const roomOf = grid.cells.map(() => NO_ROOM);
  random
    .shuffle(grid.cells)
    .slice(0, roomCount)
    .forEach((cell, room) => {
      roomOf[cell] = room;
    });

  for (;;) {
    const free = grid.cells.filter((cell) => roomOf[cell] === NO_ROOM);
    // Per kamer de vrije cellen die aan haar grenzen; alleen de kamers die nog kunnen groeien.
    const growing = Array.from({ length: roomCount }, (_, room) => ({
      room,
      frontier: free.filter((cell) => grid.cells.some((own) => roomOf[own] === room && grid.adjacent(own, cell))),
    })).filter(({ frontier }) => frontier.length > 0);
    // Het raster hangt samen: zolang er een vrije cel is, grenst er een aan een kamer.
    if (growing.length === 0) {
      return roomOf;
    }
    const { room, frontier } = random.pick(growing);
    roomOf[random.pick(frontier)] = room;
  }
}

/**
 * R-ROOM-3, R-NAME-2: geeft elke kamer een eigen willekeurige naam uit de kamerlijst. De
 * kamers staan in de volgorde van hun eerste cel in leesvolgorde; het id is de naam in
 * kleine letters.
 */
function nameRooms(random: Random, grid: Grid, roomOf: readonly number[]): { rooms: Room[]; roomGrid: string[][] } {
  // De kamernummers in de volgorde van hun eerste cel: `rooms[i]` is de kamer met nummer `order[i]`.
  const order = [...new Set(roomOf)];
  const rooms: Room[] = random
    .shuffle(byName(ROOM_NAMES))
    .slice(0, order.length)
    .map(({ name }) => ({ id: name.toLowerCase(), name }));
  const roomGrid = grid.lines.map((row) =>
    grid.lines.map((col) => at(rooms, order.indexOf(at(roomOf, row * grid.size + col))).id),
  );
  return { rooms, roomGrid };
}

/**
 * R-PERS-1, R-PERS-2, R-NAME-2: geeft de persoon op elke cel van de verborgen oplossing een
 * willekeurige naam uit de namenlijst, met het geslacht van de lijst. Het slachtoffer krijgt
 * de moordregel als enige clue (R-CLUE-0); de verdachten hebben nog geen clues.
 *
 * G-8: het slachtoffer staat vooraan, daarna de verdachten op naam. Er wordt met `<`
 * vergeleken, op UTF-16-code-eenheden, zodat de volgorde niet van taal of omgeving afhangt.
 * De volgorde zegt zo niets over wie waar staat.
 */
function nameStanding(random: Random, grid: Grid, hidden: HiddenPlacement): Array<{ person: Person; cell: Cell }> {
  const names = random.shuffle(byName(PERSON_NAMES));
  return hidden.cells
    .map((cell, index) => {
      const { name, gender } = at(names, index);
      const person: Person =
        cell === hidden.victim
          ? { name, gender, role: "victim", clues: [{ type: "R-KILL-1" }] }
          : { name, gender, role: "suspect", clues: [] };
      return { person, cell: grid.toCell(cell) };
    })
    .sort((a, b) => {
      if (a.person.role !== b.person.role) {
        return a.person.role === "victim" ? -1 : 1;
      }
      return a.person.name < b.person.name ? -1 : 1;
    });
}

/**
 * R-OBJ-0, R-OBJ-3, R-OBJ-CAT: zet een willekeurig aantal objecten neer, elk met een
 * willekeurig type uit de catalogus en een willekeurige grootte tot `maxObjectCells`. Een
 * object begint op een vrije cel en groeit met aangrenzende vrije cellen in dezelfde kamer;
 * kan het niet verder groeien, dan blijft het kleiner. Vrij is een cel zonder object en, voor
 * een blokkerend type, zonder persoon (R-OBJ-1, R-PLACE-4). Op een bezetbaar object mag wel
 * een persoon staan (R-OBJ-2).
 *
 * De objecten staan in de volgorde van hun eerste cel in leesvolgorde.
 */
function placeObjects(
  random: Random,
  grid: Grid,
  params: GeneratorParams,
  roomOf: readonly number[],
  personCells: readonly number[],
): PuzzleObject[] {
  // Op identifier, net als de namen: zonder vergelijkingsfunctie sorteert `sort` op code-eenheden.
  const types = Object.keys(OBJECT_CATALOG).filter(isObjectType).sort();
  const taken = new Set<number>();
  const objects: Array<{ type: ObjectType; cells: number[] }> = [];

  const count = random.between(params.minObjects, params.maxObjects);
  for (let index = 0; index < count; index++) {
    const type = random.pick(types);
    const wanted = random.between(1, params.maxObjectCells);
    // `resolveParams` garandeert dat er voor elk object een vrije cel is.
    const free = grid.cells.filter((cell) => !taken.has(cell) && (isOccupiable(type) || !personCells.includes(cell)));
    const start = random.pick(free);
    const cells = [start];
    while (cells.length < wanted) {
      const options = free.filter(
        (cell) =>
          !cells.includes(cell) && roomOf[cell] === roomOf[start] && cells.some((own) => grid.adjacent(own, cell)),
      );
      if (options.length === 0) {
        break;
      }
      cells.push(random.pick(options));
    }
    for (const cell of cells) {
      taken.add(cell);
    }
    objects.push({ type, cells: cells.sort((a, b) => a - b) });
  }
  return objects
    .sort((a, b) => at(a.cells, 0) - at(b.cells, 0))
    .map(({ type, cells }) => ({ type, cells: cells.map(grid.toCell) }));
}

/** `items[index]`, voor een index die binnen de lijst ligt. */
function at<T>(items: readonly T[], index: number): T {
  const item = items[index];
  if (item === undefined) {
    throw new RangeError(`index ${index} ligt buiten een lijst van ${items.length}`);
  }
  return item;
}
