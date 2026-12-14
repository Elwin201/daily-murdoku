import { test } from "node:test";
import assert from "node:assert/strict";
import type { ClueRef } from "../clues/failing-clues.js";
import type { ObjectType } from "../model/catalog.js";
import type { Clue, GlobalClue, PersonClue, SuspectClue } from "../model/clue.js";
import type { Cell, Gender, Person, Puzzle, PuzzleObject } from "../model/puzzle.js";
import { REQUIREMENTS, verifyPuzzle } from "./verify.js";

/*
 * Aanvullende tests voor V-CLUE-INFORMATIVE, tegen een eigen orakel. Het orakel somt alle
 * plaatsingen op (een kolomvolgorde en een rijvolgorde per persoon), houdt de plaatsingen over
 * die voldoen aan R-PLACE (met R-PLACE-4) en R-KILL-1, en leest de clue-predicaten opnieuw uit
 * spec §4.1 en §4.2. Het kent src/clues/ niet. De handgetallen bij de borden zijn met dit
 * orakel nagerekend: elk bord heeft een vangnet dat het orakel de verwachting laat bevestigen.
 */

// --- Het orakel ---

/** De blokkerende objecttypen uit R-OBJ-CAT, apart opgeschreven. */
const BLOCKING = ["table", "plant", "cactus", "cabinet", "bookshelf", "tv", "piano", "fireplace", "statue", "barrel", "desk"];

function at<T>(list: readonly T[], index: number): T {
  const item = list[index];
  if (item === undefined) {
    throw new Error(`geen element op index ${index}`);
  }
  return item;
}

function permutations(n: number): number[][] {
  const out: number[][] = [];
  const build = (prefix: number[], used: boolean[]): void => {
    if (prefix.length === n) {
      out.push(prefix);
      return;
    }
    for (let i = 0; i < n; i++) {
      if (!used[i]) {
        used[i] = true;
        build([...prefix, i], used);
        used[i] = false;
      }
    }
  };
  build([], []);
  return out;
}

interface Analysis {
  /** Het aantal plaatsingen dat voldoet aan R-PLACE (met R-PLACE-4) en R-KILL-1. */
  placements: number;
  /** Het aantal daarvan waarin ook alle clues waar zijn. */
  solutions: number;
  /** De sleutels (zie `refKey`) van de clues die in elke zo'n plaatsing waar zijn, in de volgorde van de puzzel. */
  uninformative: string[];
}

/** De sleutel van een clue in de uitvoer van het orakel: `Anna#1` of `G#0`. */
function refKey(ref: ClueRef): string {
  return ref.scope === "global" ? `G#${ref.index}` : `${ref.person}#${ref.index}`;
}

function analyse(puzzle: Puzzle): Analysis {
  const n = puzzle.size;
  const names = puzzle.persons.map((p) => p.name);
  const victimIndex = puzzle.persons.findIndex((p) => p.role === "victim");
  const roomAt = ([r, c]: Cell): string => at(at(puzzle.roomGrid, r), c);
  const objectAt = ([r, c]: Cell): string | null =>
    puzzle.objects.find((o) => o.cells.some(([x, y]) => x === r && y === c))?.type ?? null;
  const inGrid = ([r, c]: Cell): boolean => r >= 0 && c >= 0 && r < n && c < n;
  const neighbours = ([r, c]: Cell): Cell[] =>
    ([[r - 1, c], [r + 1, c], [r, c - 1], [r, c + 1]] as Cell[]).filter(inGrid);
  /** §4.1: aan minstens één horizontale en één verticale zijde een muur of de rand. */
  const isCorner = (cell: Cell): boolean => {
    const [r, c] = cell;
    const wall = (other: Cell): boolean => !inGrid(other) || roomAt(other) !== roomAt(cell);
    return (wall([r - 1, c]) || wall([r + 1, c])) && (wall([r, c - 1]) || wall([r, c + 1]));
  };

  const holds = (cells: Cell[], who: number | null, clue: Clue): boolean => {
    const cellOf = (name: string): Cell => at(cells, names.indexOf(name));
    const count = (room: string): number => cells.filter((cell) => roomAt(cell) === room).length;
    const me = who === null ? ([0, 0] as Cell) : at(cells, who);
    const myRoom = roomAt(me);
    const truth = ((): boolean => {
      switch (clue.type) {
        case "R-KILL-1":
          return count(myRoom) === 2;
        case "C-ROOM":
          return myRoom === clue.room;
        case "C-ON":
          return objectAt(me) === clue.object;
        case "C-BESIDE":
          return neighbours(me).some((b) => roomAt(b) === myRoom && objectAt(b) === clue.object);
        case "C-ROW":
          return me[0] === clue.k;
        case "C-COL":
          return me[1] === clue.k;
        case "C-ROOM-CORNER":
          return isCorner(me);
        case "C-ALONE":
          return count(myRoom) === 1;
        case "C-WITH":
          return roomAt(cellOf(clue.person)) === myRoom;
        case "C-ALONE-WITH":
          return roomAt(cellOf(clue.person)) === myRoom && count(myRoom) === 2;
        case "C-WITH-GENDER":
          return puzzle.persons.some(
            (q, i) => i !== who && q.gender === clue.gender && roomAt(at(cells, i)) === myRoom,
          );
        case "C-DIR": {
          const [qr, qc] = cellOf(clue.person);
          return { boven: me[0] < qr, onder: me[0] > qr, links: me[1] < qc, rechts: me[1] > qc }[clue.direction];
        }
        case "C-OFFSET": {
          const [qr, qc] = cellOf(clue.person);
          return {
            boven: qr - me[0] === clue.k,
            onder: me[0] - qr === clue.k,
            links: qc - me[1] === clue.k,
            rechts: me[1] - qc === clue.k,
          }[clue.direction];
        }
        case "G-COUNT-ROOM":
          return count(clue.room) === clue.k;
        case "G-EMPTY-ROOM":
          return count(clue.room) === 0;
        case "G-NO-EMPTY":
          return puzzle.rooms.every((room) => count(room.id) >= 1);
      }
    })();
    return "negated" in clue && clue.negated === true ? !truth : truth;
  };

  const blocked = (cell: Cell): boolean =>
    puzzle.objects.some((o) => BLOCKING.includes(o.type) && o.cells.some(([x, y]) => x === cell[0] && y === cell[1]));

  // Alle clues die meedoen aan V-CLUE-INFORMATIVE (niet de moordregel), met hun sleutel.
  const subjects: Array<{ key: string; who: number | null; clue: Clue }> = [];
  for (const [who, person] of puzzle.persons.entries()) {
    for (const [index, clue] of person.clues.entries()) {
      if (clue.type !== "R-KILL-1") {
        subjects.push({ key: `${person.name}#${index}`, who, clue });
      }
    }
  }
  for (const [index, clue] of puzzle.globalClues.entries()) {
    subjects.push({ key: `G#${index}`, who: null, clue });
  }
  const everFalse = new Set<string>();

  let placements = 0;
  let solutions = 0;
  for (const rows of permutations(n)) {
    for (const cols of permutations(n)) {
      const cells: Cell[] = names.map((_, i) => [at(rows, i), at(cols, i)]);
      if (cells.some(blocked)) {
        continue;
      }
      const victimRoom = roomAt(at(cells, victimIndex));
      if (cells.filter((cell) => roomAt(cell) === victimRoom).length !== 2) {
        continue;
      }
      placements++;
      let allTrue = true;
      for (const { key, who, clue } of subjects) {
        if (!holds(cells, who, clue)) {
          everFalse.add(key);
          allTrue = false;
        }
      }
      if (allTrue) {
        solutions++;
      }
    }
  }
  return { placements, solutions, uninformative: subjects.filter((s) => !everFalse.has(s.key)).map((s) => s.key) };
}

/** De clues die meedoen aan V-CLUE-INFORMATIVE (de clues van verdachten en de globale clues), met sleutel en verwijzing. */
function subjectsOf(puzzle: Puzzle): Array<{ key: string; ref: ClueRef; clue: Clue }> {
  const subjects: Array<{ key: string; ref: ClueRef; clue: Clue }> = [];
  for (const person of puzzle.persons) {
    for (const [index, clue] of person.clues.entries()) {
      if (clue.type !== "R-KILL-1") {
        subjects.push({ key: `${person.name}#${index}`, ref: { scope: "person", person: person.name, index }, clue });
      }
    }
  }
  for (const [index, clue] of puzzle.globalClues.entries()) {
    subjects.push({ key: `G#${index}`, ref: { scope: "global", index }, clue });
  }
  return subjects;
}

// --- Borden ---

const ROOM_IDS: Record<string, [id: string, name: string]> = {
  K: ["keuken", "Keuken"],
  H: ["hal", "Hal"],
  B: ["bar", "Bar"],
  G: ["garage", "Garage"],
  S: ["serre", "Serre"],
  X: ["kelder", "Kelder"],
};

function build(
  map: string[],
  persons: Person[],
  options: { objects?: PuzzleObject[]; globalClues?: GlobalClue[] } = {},
): Puzzle {
  const room = (letter: string): { id: string; name: string } => {
    const entry = ROOM_IDS[letter];
    assert.ok(entry !== undefined, `onbekende kamerletter ${letter}`);
    return { id: entry[0], name: entry[1] };
  };
  return {
    formatVersion: 1,
    size: map.length,
    difficulty: "makkelijk",
    rooms: [...new Set(map.join(""))].map(room),
    roomGrid: map.map((row) => [...row].map((letter) => room(letter).id)),
    objects: options.objects ?? [],
    persons,
    globalClues: options.globalClues ?? [],
  };
}

const suspect = (name: string, gender: Gender, clues: SuspectClue[]): Person => ({ name, gender, role: "suspect", clues });
const victim = (name: string, gender: Gender): Person => ({
  name,
  gender,
  role: "victim",
  clues: [{ type: "R-KILL-1" }],
});

/** D2: 2×2, Keuken heeft drie cellen, Hal één. R-KILL-1 laat van de 4 plaatsingen er 2 over: beide personen in de keuken. */
function d2(anna: SuspectClue[], globalClues: GlobalClue[] = []): Puzzle {
  return build(["KK", "HK"], [victim("Ben", "m"), suspect("Anna", "v", anna)], { globalClues });
}

/** L4: 3×3, de keuken is twee cellen in één rij, de hal de overige zeven. Hooguit één persoon in de keuken, dus Ben staat in de hal met één verdachte en de andere verdachte staat alleen in de keuken. 16 plaatsingen. */
function l4(anna: SuspectClue[], bas: SuspectClue[]): Puzzle {
  return build(["KKH", "HHH", "HHH"], [victim("Ben", "m"), suspect("Anna", "v", anna), suspect("Bas", "m", bas)]);
}

/** BLK3: rij 0 heeft alleen blokkerende cellen (twee tafels en een plant), dus R-PLACE-1 is niet te halen: 0 plaatsingen. */
function blk3(): Puzzle {
  return build(
    ["KKH", "KHH", "KHH"],
    [
      victim("Ben", "m"),
      suspect("Anna", "v", [{ type: "C-ROW", k: 0 }, { type: "C-ROOM", room: "hal" }]),
      suspect("Bas", "m", [{ type: "C-ALONE" }]),
    ],
    {
      objects: [
        { type: "table", cells: [[0, 0]] },
        { type: "table", cells: [[0, 1]] },
        { type: "plant", cells: [[0, 2]] },
      ],
      globalClues: [{ type: "G-NO-EMPTY" }],
    },
  );
}

/**
 * W4: 4×4, de kelder is één cel met alleen een plant. Niemand kan in de kelder staan en de
 * plant heeft geen buur in dezelfde kamer.
 *
 *        c0      c1      c2      c3
 *   r0   Keuken  Keuken  Hal     Hal
 *   r1   Keuken  Bar*    Bar     Hal         * = bank (1,1); tafel (2,2); plant (3,3)
 *   r2   Serre   Bar     Bar#    Hal
 *   r3   Serre   Serre   Serre   Kelder
 */
const W4_MAP = ["KKHH", "KBBH", "SBBH", "SSSX"];
const W4_OBJECTS: PuzzleObject[] = [
  { type: "sofa", cells: [[1, 1]] },
  { type: "table", cells: [[2, 2]] },
  { type: "plant", cells: [[3, 3]] },
];

function w4(
  anna: SuspectClue[],
  bas: SuspectClue[] = [{ type: "C-ROW", k: 0 }],
  eva: SuspectClue[] = [{ type: "C-COL", k: 1 }],
  globalClues: GlobalClue[] = [],
): Puzzle {
  return build(
    W4_MAP,
    [victim("Ben", "m"), suspect("Anna", "v", anna), suspect("Bas", "m", bas), suspect("Eva", "v", eva)],
    { objects: W4_OBJECTS, globalClues },
  );
}

/** U4: dezelfde plattegrond met de hal als hele rechterkolom; precies één oplossing: Ben (1,0), Anna (3,2), Bas (2,3), Eva (0,1). */
const U4_MAP = ["KKHH", "KBBH", "SBBH", "SSSH"];
function u4(objects: PuzzleObject[], bas: SuspectClue[], eva: SuspectClue[], anna?: SuspectClue[]): Puzzle {
  return build(
    U4_MAP,
    [
      victim("Ben", "m"),
      suspect("Anna", "v", anna ?? [{ type: "C-ALONE" }, { type: "C-ROOM-CORNER" }]),
      suspect("Bas", "m", bas),
      suspect("Eva", "v", eva),
    ],
    { objects },
  );
}
const U4_OBJECTS = W4_OBJECTS;
const WITHOUT = (type: string): PuzzleObject[] => U4_OBJECTS.filter((o) => o.type !== type);

/** SIX: 6×6, drie kamers van twee rijen. Elke kamer heeft altijd precies twee personen. */
function six(): Puzzle {
  const rows = ["KKKKKK", "KKKKKK", "HHHHHH", "HHHHHH", "BBBBBB", "BBBBBB"];
  return build(rows, [
    victim("Ben", "m"),
    suspect("Anna", "v", [{ type: "C-ROW", k: 0 }, { type: "C-ON", object: "sofa", negated: true }]),
    suspect("Bas", "m", [{ type: "C-COL", k: 2 }]),
    suspect("Eva", "v", [{ type: "C-ROOM", room: "hal" }]),
    suspect("Daan", "m", [{ type: "C-ALONE", negated: true }]),
    suspect("Fleur", "v", [{ type: "C-ROOM-CORNER" }]),
  ]);
}

// --- Handgemaakte gevallen ---

interface BoardCase {
  name: string;
  puzzle: Puzzle;
  /** De verwachte niet-informatieve clues, in de volgorde van de puzzel. */
  expected: ClueRef[];
  /** Het aantal plaatsingen na R-PLACE en R-KILL, volgens de hand en het orakel. */
  placements?: number;
  /** Het aantal oplossingen volgens het orakel. */
  solutions?: number;
}

const p = (person: string, index: number): ClueRef => ({ scope: "person", person, index });
const g = (index: number): ClueRef => ({ scope: "global", index });

const cases: BoardCase[] = [
  {
    // R-PLACE-1, -2, -4 en R-KILL-1 laten 120 plaatsingen over; precies één haalt alle clues.
    name: "U4: een unieke puzzel met C-ALONE, C-ROOM-CORNER, C-BESIDE en C-ROW heeft alleen informatieve clues",
    puzzle: u4(U4_OBJECTS, [{ type: "C-BESIDE", object: "plant" }], [{ type: "C-ROW", k: 0 }]),
    expected: [],
    placements: 120,
    solutions: 1,
  },
  {
    // Zonder plant is "stond niet naast een plant" altijd waar. De puzzel is niet meer uniek.
    name: "U4 zonder plant: 'stond niet naast een plant' (C-BESIDE ontkend) is niet-informatief",
    puzzle: u4(WITHOUT("plant"), [{ type: "C-ROW", k: 3 }, { type: "C-BESIDE", object: "plant", negated: true }], [{ type: "C-ROW", k: 0 }]),
    expected: [p("Bas", 1)],
  },
  {
    name: "U4 zonder bank: 'zat niet op een bank' (C-ON ontkend) is niet-informatief, de rest van de puzzel blijft uniek",
    puzzle: u4(WITHOUT("sofa"), [{ type: "C-BESIDE", object: "plant" }], [{ type: "C-ROW", k: 0 }, { type: "C-ON", object: "sofa", negated: true }]),
    expected: [p("Eva", 1)],
    solutions: 1,
  },
  {
    name: "W4: G-EMPTY-ROOM naar de kelder (één cel, alleen een plant) is niet-informatief (R-PLACE-4)",
    puzzle: w4([{ type: "C-ROW", k: 0 }], [{ type: "C-COL", k: 1 }], [{ type: "C-ROW", k: 1 }], [{ type: "G-EMPTY-ROOM", room: "kelder" }]),
    expected: [g(0)],
  },
  {
    // De plant staat wel op het bord, maar de enige buurcel (2,3) ligt in een andere kamer.
    name: "W4: 'stond niet naast een plant' is niet-informatief, ook al staat er een plant op het bord (C-BESIDE telt alleen buren in dezelfde kamer)",
    puzzle: w4([{ type: "C-BESIDE", object: "plant", negated: true }]),
    expected: [p("Anna", 0)],
    placements: 120,
  },
  {
    name: "W4: 'stond naast een plant' is nooit waar en dus informatief",
    puzzle: w4([{ type: "C-BESIDE", object: "plant" }]),
    expected: [],
  },
  {
    name: "W4: 'zat niet op een bank' met een bezetbare bank op het bord is informatief",
    puzzle: w4([{ type: "C-ON", object: "sofa", negated: true }]),
    expected: [],
  },
  {
    name: "W4: 'zat op een bank' is informatief",
    puzzle: w4([{ type: "C-ON", object: "sofa" }]),
    expected: [],
  },
  {
    name: "W4: 'was niet in de kelder' (C-ROOM ontkend) is niet-informatief",
    puzzle: w4([{ type: "C-ROOM", room: "kelder", negated: true }]),
    expected: [p("Anna", 0)],
  },
  {
    name: "W4: 'was in de kelder' (C-ROOM) is nooit waar en dus informatief",
    puzzle: w4([{ type: "C-ROOM", room: "kelder" }]),
    expected: [],
  },
  {
    name: "W4: 'zat niet op een stoel' op een bord zonder stoel en 'stond niet naast een cactus' op een bord zonder cactus zijn niet-informatief",
    puzzle: w4(
      [{ type: "C-ON", object: "chair", negated: true }, { type: "C-BESIDE", object: "cactus", negated: true }],
    ),
    expected: [p("Anna", 0), p("Anna", 1)],
  },
  {
    name: "W4: een niet-informatieve en een nooit-waar-clue bij dezelfde verdachte: alleen de eerste wordt gemeld",
    puzzle: w4([{ type: "C-BESIDE", object: "plant", negated: true }, { type: "C-ROOM", room: "kelder" }]),
    expected: [p("Anna", 0)],
  },
  {
    // Het slachtoffer staat midden tussen de verdachten; de refs wijzen naar de goede persoon en plek.
    name: "W4: meerdere niet-informatieve clues bij verschillende personen en globaal staan met de juiste ClueRef, ook met het slachtoffer tussen de verdachten",
    puzzle: build(
      W4_MAP,
      [
        suspect("Anna", "v", [{ type: "C-ROW", k: 0 }, { type: "C-BESIDE", object: "plant", negated: true }, { type: "C-ON", object: "sofa", negated: true }]),
        victim("Ben", "m"),
        suspect("Bas", "m", [{ type: "C-COL", k: 1 }]),
        suspect("Eva", "v", [{ type: "C-ROOM", room: "kelder", negated: true }]),
      ],
      { objects: W4_OBJECTS, globalClues: [{ type: "G-COUNT-ROOM", room: "hal", k: 2 }, { type: "G-EMPTY-ROOM", room: "kelder" }] },
    ),
    expected: [p("Anna", 1), p("Eva", 0), g(1)],
  },
  {
    name: "W4: dezelfde informatieve clue tweemaal bij één verdachte blijft tweemaal informatief",
    puzzle: w4([{ type: "C-ROW", k: 0 }, { type: "C-ROW", k: 0 }], [{ type: "C-COL", k: 1 }], [{ type: "C-ALONE" }]),
    expected: [],
  },
  {
    name: "W4: dezelfde niet-informatieve clue tweemaal bij één verdachte staat tweemaal in de lijst",
    puzzle: w4([{ type: "C-ROOM", room: "kelder", negated: true }, { type: "C-ROOM", room: "kelder", negated: true }]),
    expected: [p("Anna", 0), p("Anna", 1)],
  },
  {
    name: "W4: globale clues: G-COUNT-ROOM kelder 0 is niet-informatief; kelder 1, G-NO-EMPTY en G-EMPTY-ROOM ontkend zijn nooit waar en dus informatief",
    puzzle: w4([{ type: "C-ROW", k: 0 }], [{ type: "C-COL", k: 1 }], [{ type: "C-ROW", k: 1 }], [
      { type: "G-COUNT-ROOM", room: "kelder", k: 0 },
      { type: "G-COUNT-ROOM", room: "kelder", k: 1 },
      { type: "G-NO-EMPTY" },
      { type: "G-EMPTY-ROOM", room: "kelder", negated: true },
    ]),
    expected: [g(0)],
  },
  {
    // De puzzel heeft hier meer dan één oplossing en is toch doorzocht.
    name: "W4: een puzzel met meer dan één oplossing en een niet-informatieve clue meldt die clue (V-UNIQUE)",
    puzzle: w4([{ type: "C-BESIDE", object: "cactus", negated: true }]),
    expected: [p("Anna", 0)],
    solutions: 9,
  },
  {
    name: "W4: een puzzel zonder oplossing (V-SOLVABLE) meldt de niet-informatieve clue en niet de nooit-waar-clue",
    puzzle: w4([{ type: "C-BESIDE", object: "plant", negated: true }, { type: "C-ROOM", room: "kelder" }]),
    expected: [p("Anna", 0)],
    solutions: 0,
  },
  {
    // R-KILL-1 beperkt de plaatsingen: zonder de moordregel zijn het er 4 en is Anna soms in de hal.
    name: "D2: 'was in de keuken' is niet-informatief doordat R-KILL-1 beide personen in de keuken dwingt",
    puzzle: d2([{ type: "C-ROW", k: 0 }, { type: "C-ROOM", room: "keuken" }]),
    expected: [p("Anna", 1)],
    placements: 2,
  },
  {
    name: "D2: C-ALONE ontkend en C-ROOM-CORNER zijn niet-informatief, C-ROW 0 niet; de globale clues volgen de kamertelling",
    puzzle: d2(
      [{ type: "C-ROW", k: 0 }, { type: "C-ALONE", negated: true }, { type: "C-ROOM-CORNER" }],
      [
        { type: "G-COUNT-ROOM", room: "keuken", k: 2 },
        { type: "G-COUNT-ROOM", room: "hal", k: 0 },
        { type: "G-EMPTY-ROOM", room: "hal" },
        { type: "G-NO-EMPTY" },
        { type: "G-COUNT-ROOM", room: "keuken", k: 1 },
      ],
    ),
    expected: [p("Anna", 1), p("Anna", 2), g(0), g(1), g(2)],
    placements: 2,
  },
  {
    name: "D2: de ontkende vormen van de nooit-waar-clues zijn niet-informatief, de positieve vormen informatief",
    puzzle: d2(
      [{ type: "C-ROW", k: 0 }, { type: "C-ALONE" }, { type: "C-ROOM", room: "hal" }, { type: "C-ROOM-CORNER", negated: true }],
      [{ type: "G-EMPTY-ROOM", room: "keuken" }, { type: "G-COUNT-ROOM", room: "keuken", k: 2, negated: true }],
    ),
    expected: [],
    placements: 2,
  },
  {
    // Keuken kan door R-PLACE-1 geen twee personen hebben, dus Anna en Bas zijn nooit samen.
    name: "L4: 'was niet samen met Bas' en 'was niet alleen met Bas' zijn niet-informatief als samen zijn onmogelijk is; de positieve vormen informatief",
    puzzle: l4(
      [
        { type: "C-ROW", k: 0 },
        { type: "C-WITH", person: "Bas", negated: true },
        { type: "C-ALONE-WITH", person: "Bas", negated: true },
        { type: "C-WITH", person: "Bas" },
        { type: "C-ALONE-WITH", person: "Bas" },
        { type: "C-ROOM", room: "keuken" },
        { type: "C-ALONE" },
        { type: "C-ALONE", negated: true },
      ],
      [{ type: "C-COL", k: 0 }],
    ),
    expected: [p("Anna", 1), p("Anna", 2)],
    placements: 16,
  },
  {
    name: "BLK3: 0 plaatsingen door blokkerende cellen (R-PLACE-4): alle clues van verdachten en alle globale clues staan in de lijst, de moordregel niet",
    puzzle: blk3(),
    expected: [p("Anna", 0), p("Anna", 1), p("Bas", 0), g(0)],
    placements: 0,
    solutions: 0,
  },
  {
    // Elke kamer heeft altijd twee personen: R-KILL-1 is altijd waar en niemand is alleen.
    // Rij 0 en kolom 2 zijn bijvoorbeeld wel te vermijden. Alleen deze twee zijn altijd waar.
    name: "SIX: een 6×6-bord met drie kamers van twee rijen: alleen 'zat niet op een bank' en 'was niet alleen' zijn niet-informatief",
    puzzle: six(),
    expected: [p("Anna", 1), p("Daan", 0)],
  },
];

function assertVerdict(puzzle: Puzzle, expected: ClueRef[]): void {
  const result = verifyPuzzle(puzzle);
  assert.deepEqual(result.errors, []);
  assert.deepEqual(result.uninformativeClues, expected);
  assert.equal(result.passed.includes("V-CLUE-INFORMATIVE"), expected.length === 0);
  assert.equal(result.failed.includes("V-CLUE-INFORMATIVE"), expected.length > 0);
  assert.ok(!result.notChecked.includes("V-CLUE-INFORMATIVE"));
  assert.deepEqual([...result.passed, ...result.failed, ...result.notChecked].sort(), [...REQUIREMENTS].sort());
  // De moordregel van het slachtoffer staat nooit in de lijst.
  const victimName = puzzle.persons.find((person) => person.role === "victim")?.name;
  assert.ok(result.uninformativeClues.every((ref) => ref.scope === "global" || ref.person !== victimName));
}

for (const { name, puzzle, expected, placements, solutions } of cases) {
  const ids: Record<string, string> = {
    D2: "V-CLUE-INFORMATIVE, R-KILL-1",
    L4: "V-CLUE-INFORMATIVE, R-PLACE-1, R-KILL-1",
    BLK3: "V-CLUE-INFORMATIVE, R-PLACE-4",
    SIX: "V-CLUE-INFORMATIVE, R-GRID-2",
  };
  const id = ids[name.split(":")[0] ?? ""] ?? "V-CLUE-INFORMATIVE";
  test(`${id}: ${name}`, { timeout: 30_000 }, () => {
    // Vangnet: het orakel bevestigt de handgetallen van dit bord (het 6×6-bord is te groot voor het orakel).
    if (puzzle.size <= 4) {
      const oracle = analyse(puzzle);
      assert.deepEqual(
        oracle.uninformative,
        expected.map(refKey),
        "verwachting van het orakel",
      );
      if (placements !== undefined) {
        assert.equal(oracle.placements, placements, "aantal plaatsingen volgens het orakel");
      }
      if (solutions !== undefined) {
        assert.equal(oracle.solutions, solutions, "aantal oplossingen volgens het orakel");
      }
    }
    assertVerdict(puzzle, expected);
    if (solutions !== undefined) {
      assert.equal(verifyPuzzle(puzzle).solutionCount, Math.min(solutions, 2));
    }
  });
}

test("V-CLUE-INFORMATIVE, R-KILL-1: de moordregel staat ook niet in de lijst als hij in elke plaatsing waar is (D2) of bij 0 plaatsingen (BLK3)", () => {
  for (const puzzle of [d2([{ type: "C-ROW", k: 0 }]), blk3(), six()]) {
    const refs = verifyPuzzle(puzzle).uninformativeClues;
    assert.ok(!refs.some((ref) => ref.scope === "person" && ref.person === "Ben"));
  }
});

// --- R-PLACE-1/2, R-KILL-1: een plaatsing die de moordregel schendt, telt niet als tegenvoorbeeld ---

// --- Onafhankelijk orakel als property-test, met een vaste seed ---

/** mulberry32: een kleine, vaste pseudowillekeurige reeks. */
function seeded(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const LAYOUTS: Record<number, string[][]> = {
  2: [["KK", "KH"], ["KH", "KH"], ["KK", "HH"]],
  3: [
    ["KKH", "KKH", "BBB"],
    ["KKK", "HBB", "HHB"],
    ["KHB", "KHB", "KHB"],
    ["KKH", "HHH", "HHH"],
    ["KKK", "KHK", "KKK"],
  ],
  4: [
    ["KKHH", "KKHH", "BBGG", "BBGG"],
    ["KKKH", "KBBH", "KBBH", "GGGG"],
    W4_MAP,
    ["KHBG", "KHBG", "KHBG", "KHBG"],
    ["KKKK", "KHHH", "KHBB", "KHBB"],
  ],
};
const NAMES = ["Ben", "Anna", "Bas", "Eva"];
const OCCUPIABLE = ["chair", "armchair", "sofa", "stool", "bed", "rug", "puddle"] as const;
const BLOCKERS = ["table", "plant", "cactus", "cabinet"] as const;

function randomPuzzle(next: () => number): Puzzle {
  const pick = <T>(list: readonly T[]): T => at(list, Math.floor(next() * list.length));
  const size = pick([2, 3, 3, 4, 4, 4]);
  const map = pick(LAYOUTS[size] ?? []);
  const roomLetters = [...new Set(map.join(""))];
  const roomIds = roomLetters.map((letter) => at(ROOM_IDS[letter] ?? [], 0));
  const names = NAMES.slice(0, size);
  const victimIndex = Math.floor(next() * size);
  const genders = names.map((): Gender => (next() < 0.5 ? "m" : "v"));
  const negation = (): { negated: true } | Record<string, never> => (next() < 0.4 ? { negated: true } : {});

  const objects: PuzzleObject[] = [];
  const taken = new Set<string>();
  const roomOfCell = ([r, c]: Cell): string => at([...at(map, r)], c);
  for (let tries = Math.floor(next() * 4); tries > 0; tries--) {
    const cell: Cell = [Math.floor(next() * size), Math.floor(next() * size)];
    if (taken.has(String(cell))) {
      continue;
    }
    const cells: Cell[] = [cell];
    if (next() < 0.3) {
      const [r, c] = cell;
      const buddy = pick([[r + 1, c], [r, c + 1], [r - 1, c], [r, c - 1]] as Cell[]);
      if (buddy[0] >= 0 && buddy[1] >= 0 && buddy[0] < size && buddy[1] < size && !taken.has(String(buddy)) && roomOfCell(buddy) === roomOfCell(cell)) {
        cells.push(buddy);
      }
    }
    for (const x of cells) {
      taken.add(String(x));
    }
    objects.push({ type: next() < 0.7 ? pick(OCCUPIABLE) : pick(BLOCKERS), cells });
  }

  const onBoard = objects.map((object) => object.type);
  const objectType = (): ObjectType => (onBoard.length > 0 && next() < 0.5 ? (pick(onBoard) as ObjectType) : pick([...OCCUPIABLE, ...BLOCKERS]));

  const clueFor = (who: number): SuspectClue => {
    const self = at(names, who);
    const suspects = names.filter((name, i) => i !== who && i !== victimIndex && name !== self);
    const others = names.filter((_, i) => i !== who);
    const gender = pick(["m", "v"] as const);
    const sameGender = genders.filter((x, i) => i !== who && x === gender).length;
    for (;;) {
      const kind = pick([
        "room", "on", "beside", "row", "col", "corner", "alone", "with", "aloneWith", "gender", "dir", "offset",
      ] as const);
      switch (kind) {
        case "room":
          return { type: "C-ROOM", room: pick(roomIds), ...negation() };
        case "on":
          return { type: "C-ON", object: pick(OCCUPIABLE.filter((type) => onBoard.length === 0 || next() < 0.5 || onBoard.includes(type))), ...negation() };
        case "beside":
          return { type: "C-BESIDE", object: objectType(), ...negation() };
        case "row":
          return { type: "C-ROW", k: Math.floor(next() * size), ...negation() };
        case "col":
          return { type: "C-COL", k: Math.floor(next() * size), ...negation() };
        case "corner":
          return { type: "C-ROOM-CORNER", ...negation() };
        case "alone":
          return { type: "C-ALONE", ...negation() };
        case "with":
          if (suspects.length > 0) {
            return { type: "C-WITH", person: pick(suspects), ...negation() };
          }
          break;
        case "aloneWith":
          if (suspects.length > 0) {
            return { type: "C-ALONE-WITH", person: pick(suspects), ...negation() };
          }
          break;
        case "gender":
          // R-CLUE-9: behalve de eigen persoon minstens twee anderen van dat geslacht.
          if (sameGender >= 2) {
            return { type: "C-WITH-GENDER", gender, ...negation() };
          }
          break;
        case "dir":
          return { type: "C-DIR", direction: pick(["boven", "onder", "links", "rechts"] as const), person: pick(others), ...negation() };
        case "offset":
          return {
            type: "C-OFFSET",
            direction: pick(["boven", "onder", "links", "rechts"] as const),
            person: pick(others),
            k: 1 + Math.floor(next() * (size - 1)),
            ...negation(),
          };
      }
    }
  };

  const persons: Person[] = names.map((name, i) =>
    i === victimIndex
      ? victim(name, at(genders, i))
      : suspect(name, at(genders, i), Array.from({ length: 1 + Math.floor(next() * 2) }, () => clueFor(i))),
  );

  const globalClues: GlobalClue[] = [];
  for (let count = Math.floor(next() * 3); count > 0; count--) {
    const kind = pick(["count", "empty", "none"] as const);
    if (kind === "count") {
      globalClues.push({ type: "G-COUNT-ROOM", room: pick(roomIds), k: Math.floor(next() * (Math.max(2, size - 2) + 1)), ...negation() });
    } else if (kind === "empty") {
      globalClues.push({ type: "G-EMPTY-ROOM", room: pick(roomIds), ...negation() });
    } else {
      globalClues.push({ type: "G-NO-EMPTY" });
    }
  }
  return build(map, persons, { objects, globalClues });
}

const SEED = 20261214;
const RANDOM_COUNT = 600;

/** De willekeurige puzzels van de property-test, elke keer dezelfde. */
function randomPuzzles(count: number, seed = SEED): Puzzle[] {
  const next = seeded(seed);
  return Array.from({ length: count }, () => randomPuzzle(next));
}

test("V-CLUE-INFORMATIVE: voor 600 willekeurige puzzels (N = 2 tot en met 4, vaste seed) meldt de verifier dezelfde clues in dezelfde volgorde als het orakel", { timeout: 120_000 }, () => {
  const stats = { empty: 0, filled: 0, zeroPlacements: 0, manySolutions: 0, oneSolution: 0, noSolution: 0 };
  /** Per cluetype (met `!` bij de ontkende vorm): hoe vaak gemeld en hoe vaak niet, bij minstens één plaatsing. */
  const perType = new Map<string, { reported: number; notReported: number; reportedWithoutPlacements: number }>();
  const puzzles = randomPuzzles(RANDOM_COUNT);
  puzzles.forEach((puzzle, i) => {
    const label = `puzzel ${i}: ${JSON.stringify(puzzle)}`;
    const result = verifyPuzzle(puzzle);
    // Een structurele fout in de generator moet de test laten falen, niet stil overslaan.
    assert.deepEqual(result.errors, [], label);
    const expected = analyse(puzzle);
    assert.deepEqual(result.uninformativeClues.map(refKey), expected.uninformative, label);
    assert.equal(result.failed.includes("V-CLUE-INFORMATIVE"), expected.uninformative.length > 0, label);
    assert.equal(result.passed.includes("V-CLUE-INFORMATIVE"), expected.uninformative.length === 0, label);
    // De uitkomst van de andere eisen verandert niet door de nieuwe opsomming.
    assert.equal(result.solutionCount, Math.min(expected.solutions, 2), label);

    stats[expected.uninformative.length > 0 ? "filled" : "empty"]++;
    if (expected.placements === 0) {
      stats.zeroPlacements++;
    }
    stats[expected.solutions === 0 ? "noSolution" : expected.solutions === 1 ? "oneSolution" : "manySolutions"]++;

    for (const { key, clue } of subjectsOf(puzzle)) {
      const typeKey = `${clue.type}${"negated" in clue && clue.negated === true ? "!" : ""}`;
      const entry = perType.get(typeKey) ?? { reported: 0, notReported: 0, reportedWithoutPlacements: 0 };
      if (expected.uninformative.includes(key)) {
        entry[expected.placements > 0 ? "reported" : "reportedWithoutPlacements"]++;
      } else {
        entry.notReported++;
      }
      perType.set(typeKey, entry);
    }
  });

  // Dekkingsbewaking: anders vergelijkt de test alleen maar lege lijsten.
  assert.ok(stats.filled >= 250, JSON.stringify(stats));
  assert.ok(stats.empty >= 150, JSON.stringify(stats));
  assert.ok(stats.zeroPlacements >= 50, JSON.stringify(stats));
  assert.ok(stats.oneSolution >= 8, JSON.stringify(stats));
  assert.ok(stats.manySolutions >= 30, JSON.stringify(stats));
  assert.ok(stats.noSolution >= 100, JSON.stringify(stats));
  const types = [
    "C-ROOM", "C-ON", "C-BESIDE", "C-ROW", "C-COL", "C-ROOM-CORNER", "C-ALONE", "C-WITH", "C-ALONE-WITH",
    "C-WITH-GENDER", "C-DIR", "C-OFFSET", "G-COUNT-ROOM", "G-EMPTY-ROOM",
  ];
  for (const type of [...types, ...types.map((t) => `${t}!`), "G-NO-EMPTY"]) {
    const entry = perType.get(type);
    assert.ok(entry !== undefined, `${type} komt niet voor`);
    assert.ok(entry.notReported >= 5, `${type}: te weinig niet-gemelde clues: ${JSON.stringify(entry)}`);
    assert.ok(entry.reported + entry.reportedWithoutPlacements >= 3, `${type}: te weinig gemelde clues: ${JSON.stringify(entry)}`);
  }
  // Ook bij minstens één plaatsing worden deze typen gemeld: het pad "waar in elke echte plaatsing", niet alleen "geen plaatsing".
  for (const type of ["C-ROOM-CORNER", "C-ON!", "C-BESIDE!", "C-ALONE!", "C-WITH!", "C-ALONE-WITH!", "C-ROOM!", "G-COUNT-ROOM", "G-COUNT-ROOM!", "G-EMPTY-ROOM", "G-EMPTY-ROOM!", "G-NO-EMPTY"]) {
    const entry = perType.get(type);
    assert.ok(entry !== undefined && entry.reported >= 3, `${type}: te weinig gemeld bij minstens één plaatsing: ${JSON.stringify(entry)}`);
  }
});

// --- Metamorfe eigenschappen ---

/** Een clue van een persoon of globaal, herkenbaar los van zijn positie: persoon (of "G") en de clue als tekst. */
function identity(puzzle: Puzzle, ref: ClueRef): string {
  if (ref.scope === "global") {
    return `G ${JSON.stringify(at(puzzle.globalClues, ref.index))}`;
  }
  const person = puzzle.persons.find((candidate) => candidate.name === ref.person);
  assert.ok(person !== undefined);
  return `${ref.person} ${JSON.stringify(at(person.clues, ref.index))}`;
}

function identities(puzzle: Puzzle): string[] {
  return verifyPuzzle(puzzle)
    .uninformativeClues.map((ref) => identity(puzzle, ref))
    .sort();
}

/** De borden van de handgemaakte gevallen (zonder het 6×6-bord) en een deel van de willekeurige puzzels. */
function metamorphicPuzzles(): Puzzle[] {
  return [...cases.filter((c) => c.puzzle.size <= 4).map((c) => c.puzzle), ...randomPuzzles(60, 424242)];
}

function shuffled<T>(list: readonly T[], next: () => number): T[] {
  const copy = [...list];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(next() * (i + 1));
    [copy[i], copy[j]] = [at(copy, j), at(copy, i)];
  }
  return copy;
}

test("V-CLUE-INFORMATIVE: de volgorde van de personen, van hun clues en van de globale clues verandert niet welke clues gemeld worden, en de ClueRefs wijzen naar de goede clue", () => {
  const next = seeded(7);
  let withReports = 0;
  for (const puzzle of metamorphicPuzzles()) {
    const before = identities(puzzle);
    const permuted = structuredClone(puzzle);
    permuted.persons = shuffled(permuted.persons, next).map((person) =>
      person.role === "victim" ? person : { ...person, clues: shuffled(person.clues, next) },
    );
    permuted.globalClues = shuffled(permuted.globalClues, next);
    assert.deepEqual(identities(permuted), before, JSON.stringify(permuted));
    withReports += before.length > 0 ? 1 : 0;
  }
  assert.ok(withReports >= 20, `alleen ${withReports} puzzels met een gemelde clue`);
});

test("V-CLUE-INFORMATIVE: de andere clues tellen niet mee: haal je alle andere clues weg, dan blijft elke clue even (niet-)informatief", () => {
  let compared = 0;
  let reported = 0;
  for (const puzzle of metamorphicPuzzles()) {
    const expected = new Set(analyse(puzzle).uninformative);
    for (const { key, ref } of subjectsOf(puzzle)) {
      // Alleen deze clue blijft staan; verdachten zonder clue krijgen een nieuwsgierige clue (C-ROW 0), elke
      // verdachte houdt minstens één clue (R-CLUE-0).
      const reduced = structuredClone(puzzle);
      for (const person of reduced.persons) {
        if (person.role === "victim") {
          continue;
        }
        const keep = ref.scope === "person" && ref.person === person.name ? [at(puzzle.persons.find((q) => q.name === person.name)?.clues ?? [], ref.index) as SuspectClue] : [];
        person.clues = keep.length > 0 ? keep : [{ type: "C-ROW", k: 0 }];
      }
      reduced.globalClues = ref.scope === "global" ? [at(puzzle.globalClues, ref.index)] : [];
      const newRef: ClueRef = ref.scope === "global" ? { scope: "global", index: 0 } : { scope: "person", person: ref.person, index: 0 };
      const result = verifyPuzzle(reduced);
      assert.deepEqual(result.errors, [], JSON.stringify(reduced));
      const isReported = result.uninformativeClues.some((x) => refKey(x) === refKey(newRef));
      assert.equal(isReported, expected.has(key), `${key} in ${JSON.stringify(reduced)}`);
      compared++;
      reported += isReported ? 1 : 0;
    }
  }
  assert.ok(compared >= 200 && reported >= 20, `${compared} vergeleken, ${reported} gemeld`);
});

test("V-CLUE-INFORMATIVE, R-CLUE-4: een clue en zijn ontkende vorm zijn nooit allebei niet-informatief, tenzij geen plaatsing aan R-PLACE en R-KILL voldoet", () => {
  let flipped = 0;
  for (const puzzle of randomPuzzles(150, 99)) {
    const { placements } = analyse(puzzle);
    for (const person of puzzle.persons) {
      person.clues.forEach((clue, index) => {
        if (clue.type === "R-KILL-1") {
          return;
        }
        const copy = structuredClone(puzzle);
        const target = copy.persons.find((q) => q.name === person.name);
        assert.ok(target !== undefined);
        target.clues[index] = { ...clue, negated: clue.negated !== true };
        const original = verifyPuzzle(puzzle).uninformativeClues.some((x) => x.scope === "person" && x.person === person.name && x.index === index);
        const opposite = verifyPuzzle(copy).uninformativeClues.some((x) => x.scope === "person" && x.person === person.name && x.index === index);
        assert.ok(!(original && opposite && placements > 0), `${person.name}#${index} in ${JSON.stringify(puzzle)}`);
        if (placements === 0) {
          assert.ok(original && opposite);
        }
        flipped++;
      });
    }
  }
  assert.ok(flipped >= 200, `${flipped}`);
});

/** Transpositie: rij en kolom wisselen, boven met links en onder met rechts, C-ROW met C-COL. */
function transposed(puzzle: Puzzle): Puzzle {
  const swapDirection = { boven: "links", links: "boven", onder: "rechts", rechts: "onder" } as const;
  const mapClue = <T extends Clue>(clue: T): T => {
    switch (clue.type) {
      case "C-ROW":
        return { ...clue, type: "C-COL" };
      case "C-COL":
        return { ...clue, type: "C-ROW" };
      case "C-DIR":
      case "C-OFFSET":
        return { ...clue, direction: swapDirection[clue.direction] };
      default:
        return clue;
    }
  };
  return {
    ...puzzle,
    roomGrid: puzzle.roomGrid.map((_, c) => puzzle.roomGrid.map((row) => at(row, c))),
    objects: puzzle.objects.map((object) => ({ ...object, cells: object.cells.map(([r, c]): Cell => [c, r]) })),
    persons: puzzle.persons.map((person) => ({ ...person, clues: person.clues.map((clue): PersonClue => mapClue(clue)) })),
    globalClues: puzzle.globalClues.map((clue) => mapClue(clue)),
  };
}

test("V-CLUE-INFORMATIVE: een getransponeerd bord (rij en kolom gewisseld, richtingen en C-ROW en C-COL mee) meldt dezelfde clues op dezelfde plaats", () => {
  let withReports = 0;
  for (const puzzle of metamorphicPuzzles()) {
    const result = verifyPuzzle(puzzle);
    const mirror = verifyPuzzle(transposed(puzzle));
    assert.deepEqual(mirror.errors, [], JSON.stringify(puzzle));
    assert.deepEqual(mirror.uninformativeClues, result.uninformativeClues, JSON.stringify(puzzle));
    assert.deepEqual(mirror.solutionCount, result.solutionCount);
    withReports += result.uninformativeClues.length > 0 ? 1 : 0;
  }
  assert.ok(withReports >= 20, `alleen ${withReports} puzzels met een gemelde clue`);
});

// --- De poort: alleen een puzzel zonder validatiefouten wordt doorzocht ---

const ALWAYS_TRUE: SuspectClue = { type: "C-ON", object: "chair", negated: true };

/** Een geldig bord (U4) waarin 'zat niet op een stoel' voor Eva een niet-informatieve clue is. */
function gateBase(): Puzzle {
  return u4(U4_OBJECTS, [{ type: "C-BESIDE", object: "plant" }], [{ type: "C-ROW", k: 0 }, ALWAYS_TRUE]);
}

const gateCases: Array<{ id: string; rule: string; requirement: string; breakPuzzle: (puzzle: Puzzle) => void }> = [
  {
    id: "R-ROOM-2",
    rule: "R-ROOM-2",
    requirement: "V-STRUCT",
    breakPuzzle: (puzzle) => {
      // De keuken valt uiteen: (3,3) hoort er niet bij, maar ligt niet naast de rest.
      puzzle.roomGrid = puzzle.roomGrid.map((row, r) => row.map((room, c) => (r === 3 && c === 3 ? "keuken" : room)));
    },
  },
  {
    id: "R-CLUE-3",
    rule: "R-CLUE-3",
    requirement: "V-CLUE-WELLFORMED",
    breakPuzzle: (puzzle) => {
      // C-ON met een blokkerend objecttype.
      (at(puzzle.persons, 2).clues as unknown[]).push({ type: "C-ON", object: "table" });
    },
  },
  {
    id: "R-CLUE-8",
    rule: "R-CLUE-8",
    requirement: "V-CLUE-WELLFORMED",
    breakPuzzle: (puzzle) => {
      (at(puzzle.persons, 2).clues as unknown[]).push({ type: "C-ROW", k: 4 });
    },
  },
  {
    id: "R-CLUE-5",
    rule: "R-CLUE-5",
    requirement: "V-CLUE-WELLFORMED",
    breakPuzzle: (puzzle) => {
      (at(puzzle.persons, 1).clues as unknown[]).push({ type: "C-DIR", direction: "boven", person: "Anna" });
    },
  },
  {
    id: "G-NO-EMPTY met negated: true",
    rule: "V-CLUE-WELLFORMED",
    requirement: "V-CLUE-WELLFORMED",
    breakPuzzle: (puzzle) => {
      (puzzle.globalClues as unknown[]).push({ type: "G-NO-EMPTY", negated: true });
    },
  },
  {
    id: "R-CLUE-9",
    rule: "R-CLUE-9",
    requirement: "V-CLUE-NO-REVEAL",
    breakPuzzle: (puzzle) => {
      // Behalve Anna is alleen Eva vrouw: één andere persoon van dat geslacht.
      (at(puzzle.persons, 1).clues as unknown[]).push({ type: "C-WITH-GENDER", gender: "v" });
    },
  },
  {
    id: "V-CLUE-NO-REVEAL",
    rule: "V-CLUE-NO-REVEAL",
    requirement: "V-CLUE-NO-REVEAL",
    breakPuzzle: (puzzle) => {
      // Het slachtoffer noemen in C-WITH.
      (at(puzzle.persons, 2).clues as unknown[]).push({ type: "C-WITH", person: "Ben" });
    },
  },
  {
    id: "R-CLUE-0",
    rule: "R-CLUE-0",
    requirement: "V-CLUE-PER-PERSON",
    breakPuzzle: (puzzle) => {
      // Bas heeft geen clue meer.
      at(puzzle.persons, 2).clues = [];
    },
  },
  {
    id: "V-CLUE-WELLFORMED: onbekend clue-type",
    rule: "V-CLUE-WELLFORMED",
    requirement: "V-CLUE-WELLFORMED",
    breakPuzzle: (puzzle) => {
      (at(puzzle.persons, 2).clues as unknown[]).push({ type: "C-ONBEKEND" });
    },
  },
  {
    id: "V-CLUE-WELLFORMED: ontbrekende parameter",
    rule: "V-CLUE-WELLFORMED",
    requirement: "V-CLUE-WELLFORMED",
    breakPuzzle: (puzzle) => {
      (at(puzzle.persons, 2).clues as unknown[]).push({ type: "C-ROOM" });
    },
  },
];

for (const { id, rule, requirement, breakPuzzle } of gateCases) {
  test(`${id}, V-CLUE-INFORMATIVE: een puzzel met deze fout wordt niet op V-CLUE-INFORMATIVE gecontroleerd, ook al staat er een niet-informatieve clue in`, () => {
    // Vangnet: zonder de fout meldt de verifier de clue van Eva, en dat doet het orakel ook.
    const clean = gateBase();
    assert.deepEqual(verifyPuzzle(clean).uninformativeClues, [p("Eva", 1)]);
    assert.deepEqual(analyse(clean).uninformative, ["Eva#1"]);

    const puzzle = gateBase();
    breakPuzzle(puzzle);
    const result = verifyPuzzle(puzzle);
    assert.ok(result.errors.some((error) => error.rule === rule), JSON.stringify(result.errors));
    assert.ok(result.failed.includes(requirement as never), `${requirement} bij failed`);
    assert.deepEqual(result.uninformativeClues, []);
    assert.equal(result.checkedPlacements, 0);
    assert.equal(result.solutionCount, 0);
    assert.ok(result.notChecked.includes("V-CLUE-INFORMATIVE"));
    assert.ok(!result.passed.includes("V-CLUE-INFORMATIVE") && !result.failed.includes("V-CLUE-INFORMATIVE"));
  });
}

test("D-1, V-CLUE-INFORMATIVE: elke ongeldige difficulty laat V-CLUE-INFORMATIVE bij notChecked en de lijst leeg, ook met een niet-informatieve clue", () => {
  for (const value of [undefined, "Makkelijk", "easy", "", "makkelijk ", 1, null]) {
    const puzzle = gateBase();
    (puzzle as unknown as Record<string, unknown>).difficulty = value;
    const result = verifyPuzzle(puzzle);
    assert.ok(result.errors.some((error) => error.rule === "D-1"), String(value));
    assert.deepEqual(result.uninformativeClues, [], String(value));
    assert.equal(result.checkedPlacements, 0);
    assert.ok(result.notChecked.includes("V-CLUE-INFORMATIVE"), String(value));
  }
});

test("D-1, V-CLUE-INFORMATIVE: de andere geldige graden (gemiddeld, moeilijk) worden wel doorzocht", () => {
  for (const difficulty of ["gemiddeld", "moeilijk"] as const) {
    const puzzle = gateBase();
    puzzle.difficulty = difficulty;
    assert.deepEqual(verifyPuzzle(puzzle).uninformativeClues, [p("Eva", 1)]);
  }
});

// --- Prestatie en algemene eigenschappen ---

test("V-CLUE-INFORMATIVE: een 6×6-bord met 518.400 plaatsingen is binnen een redelijke tijd klaar", { timeout: 30_000 }, () => {
  const started = performance.now();
  const result = verifyPuzzle(six());
  assert.deepEqual(result.uninformativeClues, [p("Anna", 1), p("Daan", 0)]);
  assert.ok(performance.now() - started < 15_000, `${performance.now() - started} ms`);
});

test("ALG: verifyPuzzle wijzigt een puzzel niet en geeft twee keer hetzelfde resultaat, ook met een diep bevroren puzzel", () => {
  const deepFreeze = (value: unknown): void => {
    if (typeof value === "object" && value !== null && !Object.isFrozen(value)) {
      Object.freeze(value);
      Object.values(value).forEach(deepFreeze);
    }
  };
  for (const puzzle of [...cases.map((c) => c.puzzle).filter((x) => x.size <= 4), ...randomPuzzles(30, 5)]) {
    const before = structuredClone(puzzle);
    const first = verifyPuzzle(puzzle);
    assert.deepEqual(puzzle, before);
    assert.deepEqual(verifyPuzzle(puzzle), first);
    deepFreeze(puzzle);
    assert.deepEqual(verifyPuzzle(puzzle), first);
  }
});
