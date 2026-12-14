import { readFileSync, readdirSync } from "node:fs";

/*
 * Een onafhankelijk orakel voor de golden fixtures (spec §3, §4.1, §4.2, §7), alleen voor
 * tests. Het importeert niets uit src/model/, src/clues/ of src/verifier/: het leest de
 * fixtures als ruwe JSON en rekent de regels uit de spec zelf na. Zo kan een fout in de
 * reader, de predicaten of de verifier het orakel niet meetrekken.
 *
 * Het werkt in twee lagen, zodat het ook op honderden mutanten snel blijft:
 * - laag 1 (per bord): alle plaatsingen die voldoen aan R-PLACE-1 tot en met R-PLACE-4 en
 *   R-KILL-1 (de "ruimte");
 * - laag 2 (per clue): een waarheidstabel over die ruimte. Een puzzel oplossen is dan het
 *   doorsnijden van de tabellen van zijn clues; de tabellen worden per clue onthouden.
 *
 * Met een `Variant` rekent het orakel bewust met één fout predicaat, om te meten of de set
 * fixtures zo'n fout opmerkt (zie golden-gevoeligheid.test.ts).
 */

export type Cell = [number, number];

export interface RawClue {
  type: string;
  negated?: boolean;
  [key: string]: unknown;
}

export interface RawPerson {
  name: string;
  gender: string;
  role: string;
  clues: RawClue[];
}

export interface RawPuzzle {
  formatVersion: number;
  size: number;
  difficulty: string;
  rooms: { id: string; name: string }[];
  roomGrid: string[][];
  objects: { type: string; cells: Cell[] }[];
  persons: RawPerson[];
  globalClues: RawClue[];
}

export interface RawSolution {
  formatVersion: number;
  placements: Record<string, Cell>;
}

export type RawRef = { scope: "person"; person: string; index: number } | { scope: "global"; index: number };

export interface RawGolden {
  killer: string;
  neededClue: RawRef;
  alternativeSolution: RawSolution;
  flippedClue: RawRef;
}

export interface RawFixture {
  name: string;
  puzzle: RawPuzzle;
  solution: RawSolution;
  golden: RawGolden;
}

// --- De fixtures als ruwe JSON ---

const GOLDEN_DIR = new URL("../../src/fixtures/golden/", import.meta.url);

/** Alle bestanden in de map met de fixtures. */
export function goldenDirectoryFiles(): string[] {
  return readdirSync(GOLDEN_DIR).sort();
}

/** De namen van alle fixtures: elk bestand `<naam>.puzzle.json`. */
export function rawFixtureNames(): string[] {
  return goldenDirectoryFiles()
    .filter((file) => file.endsWith(".puzzle.json"))
    .map((file) => file.slice(0, -".puzzle.json".length));
}

function readJson<T>(file: string): T {
  return JSON.parse(readFileSync(new URL(file, GOLDEN_DIR), "utf8")) as T;
}

export function readRawFixtures(): RawFixture[] {
  return rawFixtureNames().map((name) => ({
    name,
    puzzle: readJson<RawPuzzle>(`${name}.puzzle.json`),
    solution: readJson<RawSolution>(`${name}.solution.json`),
    golden: readJson<RawGolden>(`${name}.golden.json`),
  }));
}

/** Een diepe kopie van een puzzel of een ander JSON-object, zonder de typen van src/model/. */
export function toRaw<T>(value: unknown): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

// --- Verwijzingen naar clues en mutaties op de ruwe puzzel ---

export function refKey(ref: RawRef): string {
  return ref.scope === "global" ? `global#${ref.index}` : `${ref.person}#${ref.index}`;
}

/** Elke clue van de puzzel als verwijzing: eerst per persoon (ook de moordregel), dan de globale clues. */
export function allRefs(puzzle: RawPuzzle): RawRef[] {
  return [
    ...puzzle.persons.flatMap((person) =>
      person.clues.map((_, index): RawRef => ({ scope: "person", person: person.name, index })),
    ),
    ...puzzle.globalClues.map((_, index): RawRef => ({ scope: "global", index })),
  ];
}

export function clueAt(puzzle: RawPuzzle, ref: RawRef): RawClue {
  const clue =
    ref.scope === "global"
      ? puzzle.globalClues[ref.index]
      : puzzle.persons.find((person) => person.name === ref.person)?.clues[ref.index];
  if (clue === undefined) {
    throw new Error(`geen clue op ${refKey(ref)}`);
  }
  return clue;
}

function cluesOf(puzzle: RawPuzzle, ref: RawRef): RawClue[] {
  if (ref.scope === "global") {
    return puzzle.globalClues;
  }
  const person = puzzle.persons.find((candidate) => candidate.name === ref.person);
  if (person === undefined) {
    throw new Error(`geen persoon ${ref.person}`);
  }
  return person.clues;
}

/** Een kopie zonder de clue waar `ref` naar wijst. */
export function rawWithout(puzzle: RawPuzzle, ref: RawRef): RawPuzzle {
  const copy = toRaw<RawPuzzle>(puzzle);
  clueAt(copy, ref);
  cluesOf(copy, ref).splice(ref.index, 1);
  return copy;
}

/** Een kopie met de clue omgedraaid: ontkend wordt positief (`negated` weg), positief wordt ontkend. */
export function rawFlipped(puzzle: RawPuzzle, ref: RawRef): RawPuzzle {
  const copy = toRaw<RawPuzzle>(puzzle);
  const clue = clueAt(copy, ref);
  if (clue.negated === true) {
    delete clue.negated;
  } else {
    clue.negated = true;
  }
  return copy;
}

/** Een kopie met een extra clue bij een verdachte (`person`) of, zonder naam, bij de globale clues. */
export function rawWithAdded(puzzle: RawPuzzle, clue: RawClue, person?: string): RawPuzzle {
  const copy = toRaw<RawPuzzle>(puzzle);
  const target = person === undefined ? copy.globalClues : copy.persons.find((p) => p.name === person)?.clues;
  if (target === undefined) {
    throw new Error(`geen persoon ${String(person)}`);
  }
  target.push(clue);
  return copy;
}

/** Heeft deze clue een ontkende vorm (spec §4.2)? G-NO-EMPTY en de moordregel niet. */
export function hasNegatedForm(clue: RawClue): boolean {
  return clue.type !== "G-NO-EMPTY" && clue.type !== "R-KILL-1";
}

// --- Varianten: bewust foute predicaten ---

export const VARIANTS = [
  "naast-zonder-kamer",
  "naast-diagonaal",
  "hoek-binnenhoek",
  "hoek-exact-een-muur",
  "hoek-alleen-rand",
  "hoek-eenkamer-niet",
  "boven-alleen-direct",
  "offset-zonder-richting",
  "offset-plus-een",
  "offset-min-een",
  "alone-with-als-with",
  "alone-with-zonder-partner",
  "gender-zonder-slachtoffer",
  "gender-met-zichzelf",
  "beside-zonder-eigen-object",
  "beside-met-eigen-cel",
  "neg-gender-ander-geslacht",
  "neg-alone-with-niet-twee",
  "count-minstens",
  "no-empty-slaat-eerste-kamer-over",
  "kill-minstens-twee",
  "blokkerend-toegestaan",
  "on-elk-object",
  "rij-kolom-een-gebaseerd",
] as const;
export type Variant = (typeof VARIANTS)[number];

// --- Het bord ---

/** De blokkerende objecttypen uit R-OBJ-CAT, apart opgeschreven. */
const BLOCKING = ["table", "plant", "cactus", "cabinet", "bookshelf", "tv", "piano", "fireplace", "statue", "barrel", "desk"];

const ORTH: Cell[] = [
  [-1, 0],
  [1, 0],
  [0, -1],
  [0, 1],
];
const DIAGONAL: Cell[] = [
  [-1, -1],
  [-1, 1],
  [1, -1],
  [1, 1],
];

interface Board {
  n: number;
  /** Per cel (r * n + c) het nummer van de kamer. */
  room: number[];
  roomCount: number;
  roomSize: number[];
  /** Per cel het type van het object, of null. */
  objectType: (string | null)[];
  /** Per cel het nummer van de objectinstantie, of -1. */
  objectInstance: number[];
  personIndex: Map<string, number>;
  victim: number;
  roomIds: string[];
}

function buildBoard(puzzle: RawPuzzle): Board {
  const n = puzzle.size;
  const roomIds = puzzle.rooms.map((room) => room.id);
  const room: number[] = [];
  const roomSize = roomIds.map(() => 0);
  for (let r = 0; r < n; r++) {
    for (let c = 0; c < n; c++) {
      const index = roomIds.indexOf(puzzle.roomGrid[r]?.[c] ?? "");
      room.push(index);
      roomSize[index] = (roomSize[index] ?? 0) + 1;
    }
  }
  const objectType: (string | null)[] = Array.from({ length: n * n }, () => null);
  const objectInstance: number[] = Array.from({ length: n * n }, () => -1);
  puzzle.objects.forEach((object, instance) => {
    for (const [r, c] of object.cells) {
      objectType[r * n + c] = object.type;
      objectInstance[r * n + c] = instance;
    }
  });
  return {
    n,
    room,
    roomCount: roomIds.length,
    roomSize,
    objectType,
    objectInstance,
    personIndex: new Map(puzzle.persons.map((person, index) => [person.name, index])),
    victim: puzzle.persons.findIndex((person) => person.role === "victim"),
    roomIds,
  };
}

/** Een plaatsing: per persoon (in de volgorde van `persons`) het celnummer r * n + c. */
type Placement = Uint8Array;

/**
 * Laag 1: alle plaatsingen met één persoon per rij en per kolom (R-PLACE-1 tot en met 3), op
 * bezetbare cellen (R-PLACE-4, R-OBJ-1) en met precies twee personen in de kamer van het
 * slachtoffer (R-KILL-1).
 */
function enumerate(board: Board, variant: Variant | undefined): Placement[] {
  const { n, room, objectType, victim } = board;
  const personCount = n;
  const blockedAllowed = variant === "blokkerend-toegestaan";
  const killAtLeastTwo = variant === "kill-minstens-twee";
  const found: Placement[] = [];
  const current = new Uint8Array(personCount);
  const place = (person: number, rows: number, cols: number): void => {
    if (person === personCount) {
      const victimRoom = room[current[victim] ?? 0];
      let inRoom = 0;
      for (const cell of current) {
        if (room[cell] === victimRoom) {
          inRoom++;
        }
      }
      if (killAtLeastTwo ? inRoom >= 2 : inRoom === 2) {
        found.push(current.slice());
      }
      return;
    }
    for (let r = 0; r < n; r++) {
      if ((rows & (1 << r)) !== 0) {
        continue;
      }
      for (let c = 0; c < n; c++) {
        if ((cols & (1 << c)) !== 0) {
          continue;
        }
        const type = objectType[r * n + c];
        if (!blockedAllowed && type !== null && type !== undefined && BLOCKING.includes(type)) {
          continue;
        }
        current[person] = r * n + c;
        place(person + 1, rows | (1 << r), cols | (1 << c));
      }
    }
  };
  place(0, 0, 0);
  return found;
}

// --- Clues ---

type Table = Uint8Array;

/** Per variant de clue-typen waarvan de uitkomst verandert; "ruimte" betekent dat de plaatsingen zelf anders zijn. */
const VARIANT_AFFECTS: Record<Variant, readonly string[] | "ruimte"> = {
  "naast-zonder-kamer": ["C-BESIDE"],
  "naast-diagonaal": ["C-BESIDE"],
  "hoek-binnenhoek": ["C-ROOM-CORNER"],
  "hoek-exact-een-muur": ["C-ROOM-CORNER"],
  "hoek-alleen-rand": ["C-ROOM-CORNER"],
  "hoek-eenkamer-niet": ["C-ROOM-CORNER"],
  "boven-alleen-direct": ["C-DIR"],
  "offset-zonder-richting": ["C-OFFSET"],
  "offset-plus-een": ["C-OFFSET"],
  "offset-min-een": ["C-OFFSET"],
  "alone-with-als-with": ["C-ALONE-WITH"],
  "alone-with-zonder-partner": ["C-ALONE-WITH"],
  "gender-zonder-slachtoffer": ["C-WITH-GENDER"],
  "gender-met-zichzelf": ["C-WITH-GENDER"],
  "beside-zonder-eigen-object": ["C-BESIDE"],
  "beside-met-eigen-cel": ["C-BESIDE"],
  "neg-gender-ander-geslacht": ["C-WITH-GENDER"],
  "neg-alone-with-niet-twee": ["C-ALONE-WITH"],
  "count-minstens": ["G-COUNT-ROOM"],
  "no-empty-slaat-eerste-kamer-over": ["G-NO-EMPTY"],
  "kill-minstens-twee": "ruimte",
  "blokkerend-toegestaan": "ruimte",
  "on-elk-object": ["C-ON"],
  "rij-kolom-een-gebaseerd": ["C-ROW", "C-COL"],
};

/** De plaatsingen hangen alleen af van het bord en, bij twee varianten, van die variant. */
const placementCache = new Map<string, Placement[]>();

class Space {
  readonly board: Board;
  readonly persons: RawPerson[];
  readonly placements: Placement[];
  readonly variant: Variant | undefined;
  private readonly tables = new Map<string, Table>();

  /** `base` is de ruimte zonder variant van hetzelfde bord: voor clues die de variant niet raakt. */
  constructor(
    puzzle: RawPuzzle,
    variant: Variant | undefined,
    private readonly base?: Space,
  ) {
    this.board = buildBoard(puzzle);
    this.persons = puzzle.persons;
    this.variant = variant;
    const kind = variant !== undefined && VARIANT_AFFECTS[variant] === "ruimte" ? variant : "basis";
    const key = `${boardKey(puzzle)}|${kind}`;
    let placements = placementCache.get(key);
    if (placements === undefined) {
      placements = enumerate(this.board, variant);
      placementCache.set(key, placements);
    }
    this.placements = placements;
  }

  /** De waarheidstabel van een clue, ontkende vorm inbegrepen (R-CLUE-4), voor persoon `owner` (-1: globaal). */
  table(owner: number, clue: RawClue): Table {
    const affects = this.variant === undefined ? undefined : VARIANT_AFFECTS[this.variant];
    if (this.base !== undefined && affects !== "ruimte" && !affects?.includes(clue.type)) {
      return this.base.table(owner, clue);
    }
    const key = `${owner}|${JSON.stringify(clue)}`;
    let table = this.tables.get(key);
    if (table === undefined) {
      table = new Uint8Array(this.placements.length);
      for (let i = 0; i < this.placements.length; i++) {
        table[i] = this.evaluate(owner, clue, this.placements[i] as Placement) ? 1 : 0;
      }
      this.tables.set(key, table);
    }
    return table;
  }

  private evaluate(owner: number, clue: RawClue, placement: Placement): boolean {
    const negated = clue.negated === true;
    if (negated && this.variant === "neg-gender-ander-geslacht" && clue.type === "C-WITH-GENDER") {
      const other = clue.gender === "m" ? "v" : "m";
      return this.withGender(owner, other, placement);
    }
    if (negated && this.variant === "neg-alone-with-niet-twee" && clue.type === "C-ALONE-WITH") {
      const q = this.personOf(clue.person);
      const same = this.roomOf(owner, placement) === this.roomOf(q, placement);
      return same && this.roomCount(this.roomOf(owner, placement), placement) !== 2;
    }
    return this.positive(owner, clue, placement) !== negated;
  }

  private personOf(name: unknown): number {
    const index = this.board.personIndex.get(String(name));
    if (index === undefined) {
      throw new Error(`geen persoon ${String(name)}`);
    }
    return index;
  }

  private roomOf(person: number, placement: Placement): number {
    return this.board.room[placement[person] as number] as number;
  }

  private roomCount(room: number, placement: Placement): number {
    let count = 0;
    for (const cell of placement) {
      if (this.board.room[cell] === room) {
        count++;
      }
    }
    return count;
  }

  private withGender(owner: number, gender: string, placement: Placement): boolean {
    const mine = this.roomOf(owner, placement);
    return this.persons.some((person, q) => {
      if (q === owner && this.variant !== "gender-met-zichzelf") {
        return false;
      }
      if (q === this.board.victim && this.variant === "gender-zonder-slachtoffer") {
        return false;
      }
      return person.gender === gender && this.roomOf(q, placement) === mine;
    });
  }

  /** §4.1 "naast": een orthogonale buur in dezelfde kamer (de varianten laten dat los). */
  private neighbours(cell: number): number[] {
    const { n, room } = this.board;
    const r = Math.floor(cell / n);
    const c = cell % n;
    const offsets = this.variant === "naast-diagonaal" ? [...ORTH, ...DIAGONAL] : ORTH;
    const out: number[] = [];
    for (const [dr, dc] of offsets) {
      const nr = r + dr;
      const nc = c + dc;
      if (nr < 0 || nc < 0 || nr >= n || nc >= n) {
        continue;
      }
      if (this.variant === "naast-zonder-kamer" || room[nr * n + nc] === room[cell]) {
        out.push(nr * n + nc);
      }
    }
    return out;
  }

  /** §4.1 "hoek van een kamer" en besluit V18. */
  private isCorner(cell: number): boolean {
    const { n, room, roomSize } = this.board;
    if (this.variant === "hoek-eenkamer-niet" && roomSize[room[cell] as number] === 1) {
      return false;
    }
    const r = Math.floor(cell / n);
    const c = cell % n;
    const edgeOnly = this.variant === "hoek-alleen-rand";
    const wall = (dr: number, dc: number): boolean => {
      const nr = r + dr;
      const nc = c + dc;
      if (nr < 0 || nc < 0 || nr >= n || nc >= n) {
        return true;
      }
      return !edgeOnly && room[nr * n + nc] !== room[cell];
    };
    const up = wall(-1, 0);
    const down = wall(1, 0);
    const left = wall(0, -1);
    const right = wall(0, 1);
    if (this.variant === "hoek-exact-een-muur") {
      return up !== down && left !== right;
    }
    if ((up || down) && (left || right)) {
      return true;
    }
    if (this.variant === "hoek-binnenhoek") {
      return DIAGONAL.some(([dr, dc]) => {
        const nr = r + dr;
        const nc = c + dc;
        return nr >= 0 && nc >= 0 && nr < n && nc < n && room[nr * n + nc] !== room[cell];
      });
    }
    return false;
  }

  private positive(owner: number, clue: RawClue, placement: Placement): boolean {
    const { n, room, objectType, objectInstance } = this.board;
    const variant = this.variant;
    const cell = owner >= 0 ? (placement[owner] as number) : -1;
    const r = Math.floor(cell / n);
    const c = cell % n;
    const partner = (): { r: number; c: number } => {
      const q = placement[this.personOf(clue.person)] as number;
      return { r: Math.floor(q / n), c: q % n };
    };
    switch (clue.type) {
      case "C-ROOM":
        return this.board.roomIds[room[cell] as number] === clue.room;
      case "C-ON":
        return variant === "on-elk-object"
          ? objectType[cell] !== null
          : objectType[cell] === clue.object && !BLOCKING.includes(String(clue.object));
      case "C-BESIDE": {
        const cells = this.neighbours(cell);
        const eigen = objectInstance[cell] as number;
        return (
          cells.some((b) => {
            if (variant === "beside-zonder-eigen-object" && eigen >= 0 && objectInstance[b] === eigen) {
              return false;
            }
            return objectType[b] === clue.object;
          }) ||
          (variant === "beside-met-eigen-cel" && objectType[cell] === clue.object)
        );
      }
      case "C-ROW":
        return r === (variant === "rij-kolom-een-gebaseerd" ? Number(clue.k) - 1 : clue.k);
      case "C-COL":
        return c === (variant === "rij-kolom-een-gebaseerd" ? Number(clue.k) - 1 : clue.k);
      case "C-ROOM-CORNER":
        return this.isCorner(cell);
      case "C-ALONE":
        return this.roomCount(room[cell] as number, placement) === 1;
      case "C-WITH":
        return this.roomOf(owner, placement) === this.roomOf(this.personOf(clue.person), placement);
      case "C-ALONE-WITH": {
        const count = this.roomCount(room[cell] as number, placement);
        if (variant === "alone-with-als-with") {
          return this.roomOf(owner, placement) === this.roomOf(this.personOf(clue.person), placement);
        }
        if (variant === "alone-with-zonder-partner") {
          return count === 2;
        }
        return this.roomOf(owner, placement) === this.roomOf(this.personOf(clue.person), placement) && count === 2;
      }
      case "C-WITH-GENDER":
        return this.withGender(owner, String(clue.gender), placement);
      case "C-DIR": {
        const q = partner();
        const direct = variant === "boven-alleen-direct";
        switch (clue.direction) {
          case "boven":
            return direct ? q.r - r === 1 : r < q.r;
          case "onder":
            return direct ? r - q.r === 1 : r > q.r;
          case "links":
            return direct ? q.c - c === 1 : c < q.c;
          default:
            return direct ? c - q.c === 1 : c > q.c;
        }
      }
      case "C-OFFSET": {
        const q = partner();
        const k = Number(clue.k) + (variant === "offset-plus-een" ? 1 : variant === "offset-min-een" ? -1 : 0);
        if (variant === "offset-zonder-richting") {
          const vertical = clue.direction === "boven" || clue.direction === "onder";
          return (vertical ? Math.abs(r - q.r) : Math.abs(c - q.c)) === k;
        }
        switch (clue.direction) {
          case "boven":
            return q.r - r === k;
          case "onder":
            return r - q.r === k;
          case "links":
            return q.c - c === k;
          default:
            return c - q.c === k;
        }
      }
      case "G-COUNT-ROOM": {
        const roomIndex = this.board.roomIds.indexOf(String(clue.room));
        const count = this.roomCount(roomIndex, placement);
        return variant === "count-minstens" ? count >= Number(clue.k) : count === clue.k;
      }
      case "G-EMPTY-ROOM":
        return this.roomCount(this.board.roomIds.indexOf(String(clue.room)), placement) === 0;
      case "G-NO-EMPTY": {
        const skip = variant === "no-empty-slaat-eerste-kamer-over" ? 1 : 0;
        for (let roomIndex = skip; roomIndex < this.board.roomCount; roomIndex++) {
          if (this.roomCount(roomIndex, placement) === 0) {
            return false;
          }
        }
        return true;
      }
      default:
        throw new Error(`het orakel kent clue-type ${clue.type} niet`);
    }
  }
}

// --- Het orakel ---

export interface OracleSolution {
  placements: Record<string, Cell>;
  killer: string;
}

/**
 * Het orakel voor één bord. De plaatsingen (laag 1) hangen alleen af van het bord en de
 * personen, niet van de clues: mutanten die alleen clues veranderen delen dus dezelfde ruimte.
 */
export class Oracle {
  private readonly space: Space;
  private readonly boardKey: string;

  constructor(puzzle: RawPuzzle, variant?: Variant, base?: Oracle) {
    this.space = new Space(puzzle, variant, base?.space);
    this.boardKey = boardKey(puzzle);
  }

  /** Het aantal plaatsingen dat aan R-PLACE en R-KILL voldoet. */
  get placementCount(): number {
    return this.space.placements.length;
  }

  private check(puzzle: RawPuzzle): void {
    if (boardKey(puzzle) !== this.boardKey) {
      throw new Error("deze puzzel heeft een ander bord dan het orakel");
    }
  }

  private tableOf(puzzle: RawPuzzle, ref: RawRef): Table {
    const owner = ref.scope === "global" ? -1 : this.space.board.personIndex.get(ref.person);
    if (owner === undefined) {
      throw new Error(`geen persoon ${ref.scope === "person" ? ref.person : ""}`);
    }
    return this.space.table(owner, clueAt(puzzle, ref));
  }

  /** Alle oplossingen: de plaatsingen waarin elke clue van de puzzel waar is (V-SOLVABLE, V-UNIQUE). */
  solutions(puzzle: RawPuzzle): OracleSolution[] {
    this.check(puzzle);
    const tables = allRefs(puzzle)
      .filter((ref) => clueAt(puzzle, ref).type !== "R-KILL-1")
      .map((ref) => this.tableOf(puzzle, ref));
    const out: OracleSolution[] = [];
    const { placements, persons, board } = this.space;
    for (let i = 0; i < placements.length; i++) {
      if (tables.every((table) => table[i] === 1)) {
        out.push(describe(placements[i] as Placement, persons, board));
      }
    }
    return out;
  }

  /**
   * V-CLUE-INFORMATIVE: de clues van verdachten en de globale clues die waar zijn in elke
   * plaatsing die aan R-PLACE en R-KILL voldoet. De moordregel zelf telt niet mee.
   */
  uninformative(puzzle: RawPuzzle): RawRef[] {
    this.check(puzzle);
    return allRefs(puzzle).filter((ref) => {
      if (clueAt(puzzle, ref).type === "R-KILL-1") {
        return false;
      }
      return this.tableOf(puzzle, ref).every((value) => value === 1);
    });
  }

  /**
   * De oplossingen van de puzzel zelf, van elke puzzel met één clue weggelaten (`weglaten:<clue>`)
   * en van elke puzzel met één clue omgedraaid (`omdraaien:<clue>`, alleen clues met een ontkende
   * vorm), elk als gesorteerde lijst plaatsingen. Dit doet in één ronde over de ruimte wat
   * `solutions` voor elke mutant apart zou doen.
   */
  mutantSolutionSets(puzzle: RawPuzzle): Map<string, string[]> {
    this.check(puzzle);
    const { placements } = this.space;
    const entries = allRefs(puzzle)
      .filter((ref) => clueAt(puzzle, ref).type !== "R-KILL-1")
      .map((ref) => {
        const clue = clueAt(puzzle, ref);
        const owner = ref.scope === "global" ? -1 : (this.space.board.personIndex.get(ref.person) as number);
        const flipped = toRaw<RawClue>(clue);
        if (flipped.negated === true) {
          delete flipped.negated;
        } else {
          flipped.negated = true;
        }
        return {
          ref,
          table: this.space.table(owner, clue),
          flippedTable: hasNegatedForm(clue) ? this.space.table(owner, flipped) : undefined,
        };
      });
    // Per plaatsing het aantal clues dat er onwaar is; alleen plaatsingen met hooguit één zijn interessant.
    const candidates: { index: number; failing: number }[] = [];
    for (let i = 0; i < placements.length; i++) {
      let failing = 0;
      for (const { table } of entries) {
        if (table[i] === 0 && ++failing > 1) {
          break;
        }
      }
      if (failing <= 1) {
        candidates.push({ index: i, failing });
      }
    }
    const keyOf = (index: number): string => Array.from(placements[index] as Placement).join(",");
    const result = new Map<string, string[]>();
    result.set(
      "origineel",
      candidates.filter(({ failing }) => failing === 0).map(({ index }) => keyOf(index)).sort(),
    );
    for (const { ref, table, flippedTable } of entries) {
      // Zonder deze clue: de plaatsingen waarvan alle andere clues waar zijn.
      result.set(
        `weglaten:${refKey(ref)}`,
        candidates
          .filter(({ index, failing }) => failing === 0 || (failing === 1 && table[index] === 0))
          .map(({ index }) => keyOf(index))
          .sort(),
      );
      if (flippedTable !== undefined) {
        result.set(
          `omdraaien:${refKey(ref)}`,
          candidates
            .filter(({ index, failing }) => flippedTable[index] === 1 && failing - (table[index] === 0 ? 1 : 0) === 0)
            .map(({ index }) => keyOf(index))
            .sort(),
        );
      }
    }
    return result;
  }

  /** Is deze plaatsing een plaatsing van de ruimte (R-PLACE, R-KILL)? */
  isPlacement(solution: RawSolution): boolean {
    const { placements, persons, board } = this.space;
    return placements.some((placement) => {
      const found = describe(placement, persons, board).placements;
      return persons.every((person) => {
        const a = found[person.name];
        const b = solution.placements[person.name];
        return a !== undefined && b !== undefined && a[0] === b[0] && a[1] === b[1];
      });
    });
  }
}

function boardKey(puzzle: RawPuzzle): string {
  return JSON.stringify([
    puzzle.size,
    puzzle.rooms,
    puzzle.roomGrid,
    puzzle.objects,
    puzzle.persons.map(({ name, gender, role }) => [name, gender, role]),
  ]);
}

function describe(placement: Placement, persons: RawPerson[], board: Board): OracleSolution {
  const placements: Record<string, Cell> = {};
  persons.forEach((person, index) => {
    const cell = placement[index] as number;
    placements[person.name] = [Math.floor(cell / board.n), cell % board.n];
  });
  const victimRoom = board.room[placement[board.victim] as number];
  const murderer = persons.find((_, index) => index !== board.victim && board.room[placement[index] as number] === victimRoom);
  return { placements, killer: murderer?.name ?? "" };
}

/** De oplossing als `Solution`-achtig object zonder de typen van src/model/, voor vergelijkingen. */
export function placementsKey(placements: Record<string, Cell>): string {
  return JSON.stringify(Object.entries(placements).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)));
}

/**
 * Een nietszeggende clue (V-CLUE-INFORMATIVE): de eerste verdachte "stond niet naast een X", met
 * X een type uit R-OBJ-CAT dat niet op het bord staat. De clue is structureel geldig, want het
 * type staat in de catalogus (besluit V14), maar is waar in elke plaatsing.
 */
export function withMeaninglessClue(fixture: RawFixture): { puzzle: RawPuzzle; added: RawRef } {
  const catalog = [
    "chair", "armchair", "sofa", "stool", "bed", "rug", "puddle",
    "table", "plant", "cactus", "cabinet", "bookshelf", "tv", "piano", "fireplace", "statue", "barrel", "desk",
  ];
  const onBoard = new Set(fixture.puzzle.objects.map((object) => object.type));
  const missing = catalog.find((type) => !onBoard.has(type));
  const owner = fixture.puzzle.persons.find((person) => person.role === "suspect");
  if (missing === undefined || owner === undefined) {
    throw new Error(`fixture ${fixture.name}: geen objecttype of verdachte voor de nietszeggende clue`);
  }
  return {
    puzzle: rawWithAdded(fixture.puzzle, { type: "C-BESIDE", object: missing, negated: true }, owner.name),
    added: { scope: "person", person: owner.name, index: owner.clues.length },
  };
}
