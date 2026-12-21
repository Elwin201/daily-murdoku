import { test } from "node:test";
import assert from "node:assert/strict";
import { holds, holdsGlobal } from "../clues/holds.js";
import type { ObjectType } from "../model/catalog.js";
import type { GlobalClue, SuspectClue } from "../model/clue.js";
import type { Puzzle } from "../model/puzzle.js";
import { validateSolution } from "../model/solution.js";
import { validatePuzzle } from "../model/validate-puzzle.js";
import { loadGoldenFixtures, type GoldenFixture } from "../verifier/golden-fixtures.js";
import { verifyPuzzle } from "../verifier/verify.js";
import { blockersBoard, crowdBoard, fiveBoard, halvesBoard, tinyBoard, trapBoard, type Board } from "./boards-fixture.js";
import { CANDIDATE_CLUE_TYPES, candidateClues, type CandidateClues } from "./candidate-clues.js";

/*
 * Een tweede, onafhankelijk orakel voor candidateClues (story 6b), rechtstreeks uit de spec
 * en zonder de code van de generator, de solver of de verifier:
 *
 * 1. Alle plaatsingen die voldoen aan R-PLACE-1, R-PLACE-2, R-PLACE-4 en R-KILL-1, zonder
 *    clues. Dat zijn de plaatsingen waarover V-CLUE-INFORMATIVE spreekt (besluit V23).
 * 2. Alle clues uit §4.2 die goedgevormd zijn en niets verraden (R-CLUE-3, R-CLUE-5, R-CLUE-6,
 *    R-CLUE-8, R-CLUE-9, V20, §6.5) en geen G-COUNT-ROOM met k = 0 zijn (G-6), positief en ontkend.
 * 3. De kandidaten zijn de clues die waar zijn in de oplossing (R-CLUE-1) en onwaar in minstens
 *    één plaatsing uit 1. De personen liggen vast, alleen hun cellen variëren (besluit 13 van
 *    de refinement).
 *
 * De predicaten staan hier opnieuw, uit §4.1 en §4.2. Alleen de kruiscontrole (K3) vergelijkt
 * ze met de gedeelde predicaten uit src/clues/. Een testbestand mag de verifier aanroepen.
 */

// --- Het orakel ---

const OCCUPIABLE = ["chair", "armchair", "sofa", "stool", "bed", "rug", "puddle"] as const satisfies readonly ObjectType[];
const BLOCKING = [
  "table",
  "plant",
  "cactus",
  "cabinet",
  "bookshelf",
  "tv",
  "piano",
  "fireplace",
  "statue",
  "barrel",
  "desk",
] as const satisfies readonly ObjectType[];
const CATALOG_TYPES: readonly ObjectType[] = [...OCCUPIABLE, ...BLOCKING];
const DIRECTIONS = ["boven", "onder", "links", "rechts"] as const;

/** Een plaatsing: per persoon de cel (`r * N + c`), zijn kamer, en per kamer het aantal personen. */
interface State {
  cell: number[];
  room: number[];
  count: number[];
}
type Predicate = (state: State) => boolean;

interface Entry<T> {
  clue: T;
  holds: Predicate;
}

interface OracleResult {
  /** Het aantal geldige plaatsingen. */
  placements: number;
  /** Per verdachte de kandidaten: waar in de oplossing en onwaar in minstens één geldige plaatsing. */
  suspects: Map<string, SuspectClue[]>;
  global: GlobalClue[];
  /** Goedgevormde clues die waar zijn in de oplossing en in elke geldige plaatsing. */
  uninformativeSuspects: Map<string, SuspectClue[]>;
  uninformativeGlobal: GlobalClue[];
}

function oracle({ puzzle, solution }: Board): OracleResult {
  const n = puzzle.size;
  const persons = puzzle.persons;
  const roomIds = puzzle.rooms.map((room) => room.id);
  const roomOfCell = puzzle.roomGrid.flat().map((id) => roomIds.indexOf(id));
  const objectAt: Array<ObjectType | null> = new Array<ObjectType | null>(n * n).fill(null);
  for (const object of puzzle.objects) {
    for (const [r, c] of object.cells) {
      objectAt[r * n + c] = object.type;
    }
  }
  const blocked = objectAt.map((type) => type !== null && (BLOCKING as readonly string[]).includes(type));
  const victim = persons.findIndex((person) => person.role === "victim");
  const personIndex = (name: string): number => persons.findIndex((person) => person.name === name);
  const rowOf = (cell: number): number => Math.floor(cell / n);
  const colOf = (cell: number): number => cell % n;
  const orthogonal = (cell: number): number[] => {
    const r = rowOf(cell);
    const c = colOf(cell);
    return [
      [r - 1, c],
      [r + 1, c],
      [r, c - 1],
      [r, c + 1],
    ]
      .filter(([rr, cc]) => rr !== undefined && cc !== undefined && rr >= 0 && rr < n && cc >= 0 && cc < n)
      .map(([rr, cc]) => (rr as number) * n + (cc as number));
  };
  // §4.1: een zijde is een muur als de buurcel buiten het raster ligt of in een andere kamer.
  const wall = (cell: number, dr: number, dc: number): boolean => {
    const r = rowOf(cell) + dr;
    const c = colOf(cell) + dc;
    return r < 0 || r >= n || c < 0 || c >= n || roomOfCell[r * n + c] !== roomOfCell[cell];
  };

  // De predicaten van §4.2.
  const positive = (clue: SuspectClue | GlobalClue, owner: number): Predicate => {
    const q = "person" in clue ? personIndex(clue.person) : -1;
    switch (clue.type) {
      case "C-ROOM":
        return (s) => s.room[owner] === roomIds.indexOf(clue.room);
      case "C-ON":
        return (s) => objectAt[s.cell[owner] as number] === clue.object;
      case "C-BESIDE":
        return (s) => {
          const cell = s.cell[owner] as number;
          return orthogonal(cell).some((b) => roomOfCell[b] === roomOfCell[cell] && objectAt[b] === clue.object);
        };
      case "C-ROW":
        return (s) => rowOf(s.cell[owner] as number) === clue.k;
      case "C-COL":
        return (s) => colOf(s.cell[owner] as number) === clue.k;
      case "C-ROOM-CORNER":
        return (s) => {
          const cell = s.cell[owner] as number;
          return (wall(cell, -1, 0) || wall(cell, 1, 0)) && (wall(cell, 0, -1) || wall(cell, 0, 1));
        };
      case "C-ALONE":
        return (s) => s.count[s.room[owner] as number] === 1;
      case "C-WITH":
        return (s) => s.room[owner] === s.room[q];
      case "C-ALONE-WITH":
        return (s) => s.room[owner] === s.room[q] && s.count[s.room[owner] as number] === 2;
      case "C-WITH-GENDER":
        return (s) =>
          persons.some(
            (person, i) => i !== owner && s.room[i] === s.room[owner] && person.gender === clue.gender,
          );
      case "C-DIR": {
        const [a, b] = [(s: State) => s.cell[owner] as number, (s: State) => s.cell[q] as number];
        switch (clue.direction) {
          case "boven":
            return (s) => rowOf(a(s)) < rowOf(b(s));
          case "onder":
            return (s) => rowOf(a(s)) > rowOf(b(s));
          case "links":
            return (s) => colOf(a(s)) < colOf(b(s));
          case "rechts":
            return (s) => colOf(a(s)) > colOf(b(s));
        }
        break;
      }
      case "C-OFFSET": {
        const [a, b] = [(s: State) => s.cell[owner] as number, (s: State) => s.cell[q] as number];
        switch (clue.direction) {
          case "boven":
            return (s) => rowOf(b(s)) - rowOf(a(s)) === clue.k;
          case "onder":
            return (s) => rowOf(a(s)) - rowOf(b(s)) === clue.k;
          case "links":
            return (s) => colOf(b(s)) - colOf(a(s)) === clue.k;
          case "rechts":
            return (s) => colOf(a(s)) - colOf(b(s)) === clue.k;
        }
        break;
      }
      case "G-COUNT-ROOM":
        return (s) => s.count[roomIds.indexOf(clue.room)] === clue.k;
      case "G-EMPTY-ROOM":
        return (s) => s.count[roomIds.indexOf(clue.room)] === 0;
      case "G-NO-EMPTY":
        return (s) => s.count.every((count) => count >= 1);
    }
    throw new Error("onmogelijk");
  };
  const predicate = (clue: SuspectClue | GlobalClue, owner: number): Predicate => {
    const inner = positive(clue, owner);
    return "negated" in clue && clue.negated === true ? (s) => !inner(s) : inner;
  };
  const both = <T extends SuspectClue | GlobalClue>(clue: T): T[] => [clue, { ...clue, negated: true }];

  // Het universum van goedgevormde clues (stap 2).
  const suspectForms = (owner: number): SuspectClue[] => {
    const me = persons[owner];
    assert.ok(me !== undefined);
    const others = persons.filter((_, i) => i !== owner);
    const otherSuspects = others.filter((person) => person.role === "suspect");
    const ks = Array.from({ length: n }, (_, k) => k);
    const offsets = ks.filter((k) => k >= 1);
    return [
      ...puzzle.rooms.flatMap((room) => both<SuspectClue>({ type: "C-ROOM", room: room.id })),
      ...OCCUPIABLE.flatMap((object) => both<SuspectClue>({ type: "C-ON", object })),
      ...CATALOG_TYPES.flatMap((object) => both<SuspectClue>({ type: "C-BESIDE", object })),
      ...ks.flatMap((k) => both<SuspectClue>({ type: "C-ROW", k })),
      ...ks.flatMap((k) => both<SuspectClue>({ type: "C-COL", k })),
      ...both<SuspectClue>({ type: "C-ROOM-CORNER" }),
      ...both<SuspectClue>({ type: "C-ALONE" }),
      ...otherSuspects.flatMap((person) => both<SuspectClue>({ type: "C-WITH", person: person.name })),
      ...otherSuspects.flatMap((person) => both<SuspectClue>({ type: "C-ALONE-WITH", person: person.name })),
      ...(["m", "v"] as const)
        .filter((gender) => others.filter((person) => person.gender === gender).length >= 2)
        .flatMap((gender) => both<SuspectClue>({ type: "C-WITH-GENDER", gender })),
      ...DIRECTIONS.flatMap((direction) =>
        others.flatMap((person) => both<SuspectClue>({ type: "C-DIR", direction, person: person.name })),
      ),
      ...DIRECTIONS.flatMap((direction) =>
        others.flatMap((person) =>
          offsets.flatMap((k) => both<SuspectClue>({ type: "C-OFFSET", direction, person: person.name, k })),
        ),
      ),
    ];
  };
  const globalForms = (): GlobalClue[] => {
    const maxCount = Math.max(2, n - 2);
    const counts = Array.from({ length: maxCount }, (_, i) => i + 1);
    return [
      ...puzzle.rooms.flatMap((room) =>
        counts.flatMap((k) => both<GlobalClue>({ type: "G-COUNT-ROOM", room: room.id, k })),
      ),
      ...puzzle.rooms.flatMap((room) => both<GlobalClue>({ type: "G-EMPTY-ROOM", room: room.id })),
      { type: "G-NO-EMPTY" },
    ];
  };

  const stateOf = (cells: number[]): State => {
    const room = cells.map((cell) => roomOfCell[cell] as number);
    const count = new Array<number>(puzzle.rooms.length).fill(0);
    for (const r of room) {
      count[r] = (count[r] as number) + 1;
    }
    return { cell: cells, room, count };
  };
  const solutionState = stateOf(
    persons.map((person) => {
      const placed = solution.placements[person.name];
      assert.ok(placed !== undefined);
      return placed[0] * n + placed[1];
    }),
  );

  // Stap 3: waar in de oplossing; daarna schrappen we elke clue die in een geldige plaatsing onwaar is.
  const alive: Array<Entry<SuspectClue | GlobalClue> & { owner: number }> = [];
  persons.forEach((person, owner) => {
    if (person.role === "suspect") {
      for (const clue of suspectForms(owner)) {
        const holdsIn = predicate(clue, owner);
        if (holdsIn(solutionState)) {
          alive.push({ clue, holds: holdsIn, owner });
        }
      }
    }
  });
  for (const clue of globalForms()) {
    const holdsIn = predicate(clue, -1);
    if (holdsIn(solutionState)) {
      alive.push({ clue, holds: holdsIn, owner: -1 });
    }
  }
  const trueInSolution = alive.map((entry) => entry);

  // Stap 1: alle geldige plaatsingen, met de kandidaten als overlevers van de eerste plaatsing waarin ze onwaar zijn.
  let placements = 0;
  const cells = new Array<number>(persons.length).fill(-1);
  const rowUsed = new Array<boolean>(n).fill(false);
  const colUsed = new Array<boolean>(n).fill(false);
  // Eén State voor alle plaatsingen: de predicaten onthouden hem niet.
  const state: State = { cell: cells, room: new Array<number>(persons.length).fill(0), count: new Array<number>(puzzle.rooms.length).fill(0) };
  const visit = (): void => {
    state.count.fill(0);
    for (let i = 0; i < cells.length; i += 1) {
      const room = roomOfCell[cells[i] as number] as number;
      state.room[i] = room;
      state.count[room] = (state.count[room] as number) + 1;
    }
    if (state.count[state.room[victim] as number] !== 2) {
      return;
    }
    placements += 1;
    for (let i = alive.length - 1; i >= 0; i -= 1) {
      if (!(alive[i] as Entry<SuspectClue | GlobalClue>).holds(state)) {
        alive[i] = alive[alive.length - 1] as (typeof alive)[number];
        alive.pop();
      }
    }
  };
  const place = (person: number): void => {
    if (person === persons.length) {
      visit();
      return;
    }
    for (let cell = 0; cell < n * n; cell += 1) {
      const r = rowOf(cell);
      const c = colOf(cell);
      if (blocked[cell] === true || rowUsed[r] === true || colUsed[c] === true) {
        continue;
      }
      rowUsed[r] = true;
      colUsed[c] = true;
      cells[person] = cell;
      place(person + 1);
      rowUsed[r] = false;
      colUsed[c] = false;
    }
  };
  place(0);

  const stillAlive = new Set(alive);
  const result: OracleResult = {
    placements,
    suspects: new Map(),
    global: [],
    uninformativeSuspects: new Map(),
    uninformativeGlobal: [],
  };
  for (const person of persons) {
    if (person.role === "suspect") {
      result.suspects.set(person.name, []);
      result.uninformativeSuspects.set(person.name, []);
    }
  }
  for (const entry of trueInSolution) {
    const informative = !stillAlive.has(entry);
    if (entry.owner === -1) {
      (informative ? result.global : result.uninformativeGlobal).push(entry.clue as GlobalClue);
    } else {
      const name = (persons[entry.owner] as { name: string }).name;
      const map = informative ? result.suspects : result.uninformativeSuspects;
      (map.get(name) as SuspectClue[]).push(entry.clue as SuspectClue);
    }
  }
  return result;
}

// --- Hulp ---

type AnyClue = SuspectClue | GlobalClue;

/** Eén vaste schrijfwijze per clue; een ontbrekende `negated` is `false` (T-9). */
function key(clue: AnyClue): string {
  const fields: Record<string, unknown> = { ...clue };
  return JSON.stringify(
    [fields.type, fields.negated === true, fields.room, fields.object, fields.k, fields.person, fields.gender, fields.direction].map(
      (value) => value ?? null,
    ),
  );
}

function keys(clues: readonly AnyClue[]): string[] {
  return clues.map(key).sort();
}

function cluesOf(candidates: CandidateClues, person: string): SuspectClue[] {
  const entry = candidates.suspects.find((suspect) => suspect.person === person);
  assert.ok(entry !== undefined, `geen kandidaten voor ${person}`);
  return entry.clues;
}

function has(clues: readonly AnyClue[], clue: AnyClue): boolean {
  return keys(clues).includes(key(clue));
}

function allSuspectClues(candidates: CandidateClues): SuspectClue[] {
  return candidates.suspects.flatMap((suspect) => suspect.clues);
}

function bareBoard(puzzle: Puzzle): Puzzle {
  const board = structuredClone(puzzle);
  for (const person of board.persons) {
    if (person.role === "suspect") {
      person.clues = [];
    }
  }
  board.globalClues = [];
  return board;
}

function deepFreeze<T>(value: T): T {
  if (typeof value === "object" && value !== null && !Object.isFrozen(value)) {
    Object.freeze(value);
    for (const inner of Object.values(value)) {
      deepFreeze(inner);
    }
  }
  return value;
}

const GOLDEN = loadGoldenFixtures();

function golden(name: string): Board {
  const found: GoldenFixture | undefined = GOLDEN.find((fixture) => fixture.name === name);
  assert.ok(found !== undefined, `geen golden fixture ${name}`);
  return { puzzle: bareBoard(found.puzzle), solution: found.solution };
}

/**
 * De borden waarop het orakel candidateClues naloopt: de handgebouwde en twee golden 6×6-fixtures.
 * atelier-6x6 (267.840 plaatsingen, geen objecten) kost het orakel ruim 2,5 s en laat de eigen test
 * van de developer al door de verifier nalopen; hier alleen waar candidateClues zelf volstaat.
 */
const BOARDS: Array<{ name: string; board: () => Board }> = [
  { name: "trap-3x3", board: trapBoard },
  { name: "halves-4x4", board: halvesBoard },
  { name: "five-5x5", board: fiveBoard },
  { name: "blockers-6x6", board: blockersBoard },
  { name: "tuinhuis-4x4", board: () => golden("tuinhuis-4x4") },
  { name: "tiny-3x3", board: tinyBoard },
  { name: "crowd-5x5", board: crowdBoard },
  { name: "landhuis-6x6", board: () => golden("landhuis-6x6") },
  { name: "feest-6x6", board: () => golden("feest-6x6") },
];

interface Compared {
  board: Board;
  candidates: CandidateClues;
  expected: OracleResult;
  /** De rekentijd in ms van candidateClues en van het orakel. */
  timings: { candidateClues: number; oracle: number };
}

/** De borden die snel genoeg zijn voor tests die candidateClues of de verifier vaker aanroepen: alles behalve de golden 6×6-borden. */
const SMALL_BOARDS = BOARDS.slice(0, 7);

const cache = new Map<string, Compared>();

/** Eén keer rekenen per bord: het orakel en candidateClues kosten bij 6×6 samen enkele seconden. */
function compare(name: string, board: () => Board): Compared {
  let entry = cache.get(name);
  if (entry === undefined) {
    const b = board();
    const start = performance.now();
    const candidates = candidateClues(b.puzzle, b.solution);
    const middle = performance.now();
    const expected = oracle(b);
    const end = performance.now();
    entry = { board: b, candidates, expected, timings: { candidateClues: middle - start, oracle: end - middle } };
    cache.set(name, entry);
  }
  return entry;
}

function boardNamed(name: string): Compared {
  const found = BOARDS.find((candidate) => candidate.name === name);
  assert.ok(found !== undefined, name);
  return compare(found.name, found.board);
}

// --- Het orakel zelf ---

test("ALG: de oplossingen van de eigen borden voldoen aan R-PLACE en R-KILL, en de borden aan V-STRUCT", () => {
  for (const { name, board } of BOARDS) {
    const { puzzle, solution } = board();
    assert.deepEqual(validateSolution(puzzle, solution), [], name);
    // De borden hebben geen clues bij de verdachten: alleen V-CLUE-PER-PERSON wordt geschonden.
    assert.deepEqual(
      [...new Set(validatePuzzle(puzzle).map((error) => error.rule))],
      ["R-CLUE-0"],
      name,
    );
  }
});

test("ALG: het orakel telt de geldige plaatsingen: 8 (trap), 576 (halves), 8.640 (five), 204 (tuinhuis), 155.520 (landhuis) en 90.960 (feest)", () => {
  // trap: 2 × 2 × 2 (zie boards-fixture.ts) en halves: 4! × 4!; de rest komt uit het handprototype in Python, dat geen code deelt met dit orakel.
  const counts = ["trap-3x3", "halves-4x4", "five-5x5", "tuinhuis-4x4", "landhuis-6x6", "feest-6x6"].map(
    (name) => boardNamed(name).expected.placements,
  );
  assert.deepEqual(counts, [8, 576, 8_640, 204, 155_520, 90_960]);
});

// --- Het orakel tegen candidateClues ---

for (const { name, board } of BOARDS) {
  test(`V-CLUE-INFORMATIVE: ${name}: de kandidaten zijn precies de goedgevormde clues die waar zijn in de oplossing en onwaar in minstens één geldige plaatsing (eigen orakel uit de spec)`, (t) => {
    const { candidates, expected, timings } = compare(name, board);
    t.diagnostic(
      `${name}: ${expected.placements} plaatsingen; candidateClues ${timings.candidateClues.toFixed(0)} ms, orakel ${timings.oracle.toFixed(0)} ms`,
    );
    assert.deepEqual(
      candidates.suspects.map((suspect) => suspect.person),
      [...expected.suspects.keys()],
    );
    for (const [person, clues] of expected.suspects) {
      assert.ok(clues.length > 0, person);
      assert.deepEqual(keys(cluesOf(candidates, person)), keys(clues), `kandidaten van ${person}`);
    }
    assert.deepEqual(keys(candidates.globalClues), keys(expected.global));
  });
}

test("V-CLUE-INFORMATIVE: de aantallen kandidaten van de handbouwde borden komen overeen met het onafhankelijke handprototype: trap 31 + 32 + 0, halves 198 + 0, five 437 met 7 globaal", () => {
  const sizes = (name: string): { perPerson: number[]; global: number } => {
    const { candidates } = boardNamed(name);
    return { perPerson: candidates.suspects.map((suspect) => suspect.clues.length), global: candidates.globalClues.length };
  };
  assert.deepEqual(sizes("trap-3x3"), { perPerson: [31, 32], global: 0 });
  const halves = sizes("halves-4x4");
  assert.equal(halves.perPerson.reduce((a, b) => a + b, 0), 198);
  assert.equal(halves.global, 0);
  const five = sizes("five-5x5");
  assert.equal(five.perPerson.reduce((a, b) => a + b, 0) + five.global, 437);
  assert.equal(five.global, 7);
});

// --- Per regel, met uitkomsten die met de hand zijn afgeleid ---

test("V-CLUE-INFORMATIVE: in trap-3x3 staat in de keuken door R-PLACE nooit iemand: 'in' en 'niet in de keuken', G-EMPTY-ROOM keuken en de ontkende G-COUNT-ROOM voor de keuken zijn geen kandidaat, al is de cel [0,0] vrij", () => {
  const { board, candidates, expected } = boardNamed("trap-3x3");
  // [0,0] heeft geen object: het bord alleen zegt dat de keuken te bezetten is.
  assert.equal(
    board.puzzle.objects.some((object) => object.cells.some(([r, c]) => r === 0 && c === 0)),
    false,
  );
  for (const person of ["Anna", "Bas"]) {
    const clues = cluesOf(candidates, person);
    assert.equal(has(clues, { type: "C-ROOM", room: "k", negated: true }), false, person);
    assert.equal(has(clues, { type: "C-ROOM", room: "k" }), false, person);
  }
  // Wie op [1,0] staat, staat in de hal: dat is wel informatief.
  assert.equal(has(cluesOf(candidates, "Bas"), { type: "C-ROOM", room: "l" }), true);
  assert.equal(has(cluesOf(candidates, "Anna"), { type: "C-ROOM", room: "l", negated: true }), true);
  // De globale clues over de keuken zijn waar in de oplossing en in elke plaatsing; ze zijn dus geen kandidaat.
  for (const clue of [
    { type: "G-EMPTY-ROOM", room: "k" },
    { type: "G-COUNT-ROOM", room: "k", k: 1, negated: true },
    { type: "G-COUNT-ROOM", room: "k", k: 2, negated: true },
  ] as const) {
    assert.equal(holdsGlobal(clue, board.puzzle, board.solution), true, key(clue));
    assert.equal(has(candidates.globalClues, clue), false, key(clue));
  }
  assert.deepEqual(candidates.globalClues, []);
  assert.equal(expected.placements, 8);
});

test("V-CLUE-INFORMATIVE: een clue die alleen door R-KILL-1 altijd waar is, is geen kandidaat: R-KILL-1 gaat over de kamer van het slachtoffer, niet over 'een kamer met twee personen'", () => {
  const tuinhuis = boardNamed("tuinhuis-4x4").candidates;
  // Noor (v) heeft behalve zichzelf twee mannen: R-CLUE-9 laat 'man' toe, maar Noor staat in geen enkele plaatsing met een man in een kamer.
  assert.equal(has(cluesOf(tuinhuis, "Noor"), { type: "C-WITH-GENDER", gender: "m", negated: true }), false);
  assert.equal(has(cluesOf(tuinhuis, "Noor"), { type: "C-WITH-GENDER", gender: "m" }), false);
  // 'Niet alleen met Noor' en 'niet alleen met Bram': waar in de oplossing, altijd waar door R-KILL-1.
  assert.equal(has(cluesOf(tuinhuis, "Bram"), { type: "C-ALONE-WITH", person: "Noor", negated: true }), false);
  assert.equal(has(cluesOf(tuinhuis, "Thijs"), { type: "C-ALONE-WITH", person: "Noor", negated: true }), false);
  // trap-3x3: Anna en Bas delen nooit een kamer (het slachtoffer is er altijd bij een van de twee).
  const trap = boardNamed("trap-3x3").candidates;
  for (const [person, other] of [
    ["Anna", "Bas"],
    ["Bas", "Anna"],
  ] as const) {
    assert.equal(has(cluesOf(trap, person), { type: "C-ALONE-WITH", person: other, negated: true }), false, person);
    assert.equal(has(cluesOf(trap, person), { type: "C-WITH", person: other, negated: true }), false, person);
    assert.equal(has(cluesOf(trap, person), { type: "C-ALONE-WITH", person: other }), false, person);
  }
});

test("V-CLUE-INFORMATIVE: een bord zonder het object geeft geen C-ON en geen C-BESIDE voor dat objecttype: atelier-6x6 heeft geen objecten, halves-4x4 alleen een tapijt", () => {
  const atelier = golden("atelier-6x6");
  const atelierClues = candidateClues(atelier.puzzle, atelier.solution);
  assert.deepEqual(
    allSuspectClues(atelierClues).filter((clue) => clue.type === "C-ON" || clue.type === "C-BESIDE"),
    [],
  );
  const { candidates } = boardNamed("halves-4x4");
  const objectClues = allSuspectClues(candidates).filter((clue) => clue.type === "C-ON" || clue.type === "C-BESIDE");
  assert.deepEqual(
    [...new Set(objectClues.map((clue) => ("object" in clue ? clue.object : "")))],
    ["rug"],
  );
});

test("C-BESIDE: wie op een object van twee cellen staat, stond ook naast dat objecttype: Anna op het tapijt [0,0] van halves-4x4, en Sophie op de bank [1,2] van landhuis-6x6 (V33)", () => {
  const halves = boardNamed("halves-4x4").candidates;
  assert.equal(has(cluesOf(halves, "Anna"), { type: "C-BESIDE", object: "rug" }), true);
  assert.equal(has(cluesOf(halves, "Anna"), { type: "C-BESIDE", object: "rug", negated: true }), false);
  assert.equal(has(cluesOf(halves, "Anna"), { type: "C-ON", object: "rug" }), true);

  const landhuis = golden("landhuis-6x6");
  const sophie = cluesOf(candidateClues(landhuis.puzzle, landhuis.solution), "Sophie");
  assert.equal(has(sophie, { type: "C-BESIDE", object: "sofa" }), true);
  assert.equal(has(sophie, { type: "C-BESIDE", object: "sofa", negated: true }), false);
});

test("C-BESIDE: 'naast' geldt alleen binnen één kamer: Bas op [1,0] van trap-3x3 staat tegen een tafel, over de kamermuur, en Noor op [2,0] van tuinhuis-4x4 tegen een plant (§4.1)", () => {
  const trap = boardNamed("trap-3x3").candidates;
  assert.equal(has(cluesOf(trap, "Bas"), { type: "C-BESIDE", object: "table", negated: true }), true);
  assert.equal(has(cluesOf(trap, "Bas"), { type: "C-BESIDE", object: "table" }), false);

  const { board, candidates } = boardNamed("tuinhuis-4x4");
  assert.deepEqual(board.solution.placements.Noor, [2, 0]);
  const noor = cluesOf(candidates, "Noor");
  assert.equal(has(noor, { type: "C-BESIDE", object: "plant", negated: true }), true);
  assert.equal(has(noor, { type: "C-BESIDE", object: "plant" }), false);
});

test("C-BESIDE: twee aparte objecten van hetzelfde type tellen allebei als 'naast': Femke op een kruk van feest-6x6 stond naast de andere kruk (§4.1)", () => {
  const feest = golden("feest-6x6");
  const femke = cluesOf(candidateClues(feest.puzzle, feest.solution), "Femke");
  assert.equal(has(femke, { type: "C-ON", object: "stool" }), true);
  assert.equal(has(femke, { type: "C-BESIDE", object: "stool" }), true);
});

test("R-CLUE-3: geen kandidaat is C-ON met een van de elf blokkerende typen, ook niet op een bord waar ze alle elf staan; C-BESIDE met die typen kan wel", () => {
  const { board, candidates } = boardNamed("blockers-6x6");
  const onBoard = new Set(board.puzzle.objects.map((object) => object.type));
  for (const type of BLOCKING) {
    assert.ok(onBoard.has(type), type);
  }
  const clues = allSuspectClues(candidates);
  for (const type of BLOCKING) {
    assert.deepEqual(
      clues.filter((clue) => clue.type === "C-ON" && clue.object === type),
      [],
      `C-ON ${type}`,
    );
  }
  // Anna [1,2] staat in de keuken naast het bureau [1,1] (dezelfde kamer): 'naast een bureau' is waar en informatief.
  assert.equal(has(cluesOf(candidates, "Anna"), { type: "C-BESIDE", object: "desk" }), true);
  // C-BESIDE blijft voor elk blokkerend type mogelijk: er is minstens één kandidaat, positief of ontkend.
  for (const type of BLOCKING) {
    assert.ok(
      clues.some((clue) => clue.type === "C-BESIDE" && clue.object === type),
      `C-BESIDE ${type}`,
    );
  }
});

test("R-CLUE-6: geen kandidaat is een ontkende C-ON met een blokkerend type, ook niet voor een type dat op het bord staat", () => {
  const { candidates } = boardNamed("blockers-6x6");
  assert.deepEqual(
    allSuspectClues(candidates).filter(
      (clue) => clue.type === "C-ON" && clue.negated === true && (BLOCKING as readonly string[]).includes(clue.object),
    ),
    [],
  );
  // Een ontkende C-ON met een bezetbaar type kan wel: Anna zat niet in een bed.
  assert.equal(has(cluesOf(candidates, "Anna"), { type: "C-ON", object: "bed", negated: true }), true);
});

test("R-CLUE-5: elke andere persoon wordt genoemd, de eigen persoon nooit, ook niet ontkend", () => {
  for (const { name, board } of BOARDS) {
    const { candidates } = compare(name, board);
    const names = new Set(boardNamed(name).board.puzzle.persons.map((person) => person.name));
    for (const { person, clues } of candidates.suspects) {
      const named = new Set(clues.flatMap((clue) => ("person" in clue ? [clue.person] : [])));
      assert.equal(named.has(person), false, `${name}: ${person}`);
      for (const other of names) {
        if (other !== person) {
          assert.ok(named.has(other), `${name}: ${person} noemt ${other}`);
        }
      }
    }
  }
});

test("V-CLUE-NO-REVEAL: C-WITH en C-ALONE-WITH noemen het slachtoffer nooit, ook niet ontkend, hoewel zulke clues waar en informatief zouden zijn; C-DIR en C-OFFSET noemen het slachtoffer bij elke verdachte", () => {
  for (const { name, board } of BOARDS) {
    const { board: b, candidates } = compare(name, board);
    const victim = b.puzzle.persons.find((person) => person.role === "victim");
    assert.ok(victim !== undefined);
    for (const { person, clues } of candidates.suspects) {
      const naming: SuspectClue[] = clues.filter((clue) => "person" in clue && clue.person === victim.name);
      assert.deepEqual(
        naming.filter((clue) => clue.type === "C-WITH" || clue.type === "C-ALONE-WITH"),
        [],
        `${name}: ${person}`,
      );
      for (const type of ["C-DIR", "C-OFFSET"]) {
        assert.ok(naming.some((clue) => clue.type === type), `${name}: ${person} ${type}`);
      }
    }
  }
  // Zonder het verbod waren deze clues kandidaten: ze zijn waar in de oplossing en onwaar in een plaatsing waarin
  // Anna op [1,0] in de hal staat (Anna met het slachtoffer), respectievelijk Bas in de bar.
  const { board } = boardNamed("trap-3x3");
  assert.equal(holds({ type: "C-WITH", person: "Eva" }, "Anna", board.puzzle, board.solution), true);
  assert.equal(holds({ type: "C-WITH", person: "Eva", negated: true }, "Bas", board.puzzle, board.solution), true);
  const trap = boardNamed("trap-3x3").candidates;
  assert.equal(has(cluesOf(trap, "Anna"), { type: "C-WITH", person: "Eva" }), false);
  assert.equal(has(cluesOf(trap, "Bas"), { type: "C-WITH", person: "Eva", negated: true }), false);
});

test("V-CLUE-NO-REVEAL: C-WITH-GENDER mag bij elke verdachte staan, ook bij de moordenaar, mits R-CLUE-9 het toestaat: in feest-6x6 hebben alle verdachten zo'n kandidaat", () => {
  const feest = golden("feest-6x6");
  const candidates = candidateClues(feest.puzzle, feest.solution);
  for (const { person, clues } of candidates.suspects) {
    assert.ok(
      clues.some((clue) => clue.type === "C-WITH-GENDER"),
      person,
    );
  }
  const tuinhuis = boardNamed("tuinhuis-4x4");
  assert.ok(cluesOf(tuinhuis.candidates, "Bram").some((clue) => clue.type === "C-WITH-GENDER"));
});

test("R-CLUE-9: het slachtoffer telt mee en de verdachte zelf niet; de drempel is precies twee andere personen, ook ontkend", () => {
  // tuinhuis-4x4: Bram (m), Emma (v, slachtoffer), Noor (v), Thijs (m).
  const tuinhuis = boardNamed("tuinhuis-4x4").candidates;
  const genders = (candidates: CandidateClues, person: string): string[] =>
    cluesOf(candidates, person)
      .filter((clue) => clue.type === "C-WITH-GENDER")
      .map((clue) => `${"gender" in clue ? clue.gender : ""}${clue.negated === true ? "-" : "+"}`);
  // Bram: andere vrouwen Emma (slachtoffer) en Noor = 2: 'vrouw' mag, 'man' niet (alleen Thijs).
  assert.deepEqual(
    genders(tuinhuis, "Bram").map((entry) => entry.slice(0, 1)),
    ["v"],
  );
  // Noor: alleen Emma als andere vrouw, dus nooit 'vrouw', ook niet ontkend, hoewel 'niet samen met een vrouw' waar is.
  assert.equal(genders(tuinhuis, "Noor").filter((entry) => entry.startsWith("v")).length, 0);
  assert.equal(genders(tuinhuis, "Thijs").filter((entry) => entry.startsWith("m")).length, 0);
  assert.ok(genders(tuinhuis, "Thijs").some((entry) => entry.startsWith("v")));

  // halves-4x4: Anna (v) heeft alleen Eva als andere vrouw; Bas en Cor hebben elk één andere man; Bas en Cor hebben twee vrouwen.
  const halves = boardNamed("halves-4x4").candidates;
  // Anna staat met Eva in de keuken, Bas en Cor in de hal: 'niet samen met een man' is waar, 'vrouw' mag niet.
  assert.deepEqual(genders(halves, "Anna"), ["m-"]);
  assert.deepEqual(genders(halves, "Bas"), ["v-"]);
  assert.deepEqual(genders(halves, "Cor"), ["v-"]);
  // trap-3x3: Anna (v) heeft alleen Eva; Bas (m) heeft Anna en Eva.
  const trap = boardNamed("trap-3x3").candidates;
  assert.equal(genders(trap, "Anna").filter((entry) => entry.startsWith("v")).length, 0);
  assert.equal(genders(trap, "Bas").filter((entry) => entry.startsWith("m")).length, 0);
  // five-5x5: Anna heeft Femke en Eva (twee) en Bas en Daan (twee): beide mogen; Bas heeft maar één andere man (Daan).
  const five = boardNamed("five-5x5").candidates;
  assert.equal(genders(five, "Bas").filter((entry) => entry.startsWith("m")).length, 0);
  assert.ok(genders(five, "Bas").some((entry) => entry.startsWith("v")));
  assert.ok(genders(five, "Anna").some((entry) => entry.startsWith("m")));
});

test("R-CLUE-8: C-ROW en C-COL komen op beide randen voor (k = 0 en k = N − 1), op het 3×3-, 4×4- en 5×5-bord", () => {
  for (const name of ["trap-3x3", "halves-4x4", "five-5x5"]) {
    const { board, candidates } = boardNamed(name);
    const n = board.puzzle.size;
    for (const type of ["C-ROW", "C-COL"]) {
      const ks = new Set(allSuspectClues(candidates).flatMap((clue) => (clue.type === type && "k" in clue ? [clue.k] : [])));
      assert.ok(ks.has(0), `${name} ${type}`);
      assert.ok(ks.has(n - 1), `${name} ${type}`);
      assert.deepEqual([...ks].filter((k) => k < 0 || k > n - 1), [], `${name} ${type}`);
    }
  }
});

test("R-CLUE-8: C-OFFSET heeft 1 ≤ k ≤ N − 1 en komt met k = N − 1 voor: Thijs staat in tuinhuis-4x4 precies drie rijen boven Bram", () => {
  const { candidates } = boardNamed("tuinhuis-4x4");
  const offsets = allSuspectClues(candidates).filter((clue) => clue.type === "C-OFFSET");
  assert.ok(offsets.every((clue) => "k" in clue && Number.isInteger(clue.k) && clue.k >= 1 && clue.k <= 3));
  assert.equal(has(cluesOf(candidates, "Thijs"), { type: "C-OFFSET", direction: "boven", person: "Bram", k: 3 }), true);
});

test("R-CLUE-8: G-COUNT-ROOM loopt van 1 tot en met max(2, N − 2): 2 bij N = 3 en 4, 3 bij N = 5, 4 bij N = 6, nooit hoger", () => {
  const maxK = (name: string): number[] =>
    [
      ...new Set(
        boardNamed(name).candidates.globalClues.flatMap((clue) => (clue.type === "G-COUNT-ROOM" ? [clue.k] : [])),
      ),
    ].sort();
  // five-5x5: de Hal heeft drie cellen per rij en de Serre drie rijen: k = 3 (N − 2) komt voor als ontkende clue.
  assert.deepEqual(maxK("five-5x5"), [1, 2, 3]);
  assert.equal(
    has(boardNamed("five-5x5").candidates.globalClues, { type: "G-COUNT-ROOM", room: "b", k: 3, negated: true }),
    true,
  );
  // tiny-3x3: max(2, N − 2) = 2, niet N − 2 = 1. In de oplossing staan Eva en Bas in de bar; staat de persoon uit rij 1
  // in de hal, dan staan er twee in de hal, dus 'precies twee in de bar' is informatief.
  assert.equal(has(boardNamed("tiny-3x3").candidates.globalClues, { type: "G-COUNT-ROOM", room: "a", k: 2 }), true);
  assert.deepEqual(maxK("tiny-3x3"), [1, 2]);
  const tuinhuis = maxK("tuinhuis-4x4");
  assert.ok(tuinhuis.every((k) => k >= 1 && k <= 2), String(tuinhuis));
  assert.ok(maxK("blockers-6x6").every((k) => k >= 1 && k <= 4));
  // feest-6x6: de balzaal bevat in de oplossing maximaal drie personen, maar k = 4 is een geldige ontkende clue.
  const feest = golden("feest-6x6");
  const globalFeest = candidateClues(feest.puzzle, feest.solution).globalClues;
  const ks = globalFeest.flatMap((clue) => (clue.type === "G-COUNT-ROOM" ? [clue.k] : []));
  assert.equal(Math.max(...ks), 4);
  assert.equal(Math.min(...ks), 1);
});

test("G-6: geen kandidaat is G-COUNT-ROOM met k = 0; voor een lege kamer staat G-EMPTY-ROOM er wel, ook ontkend ('Er was iemand in …')", () => {
  const landhuis = golden("landhuis-6x6");
  const global = candidateClues(landhuis.puzzle, landhuis.solution).globalClues;
  assert.equal(global.filter((clue) => clue.type === "G-COUNT-ROOM" && clue.k === 0).length, 0);
  assert.equal(has(global, { type: "G-EMPTY-ROOM", room: "eetkamer" }), true);
  assert.ok(global.some((clue) => clue.type === "G-EMPTY-ROOM" && clue.negated === true));
  const atelier = golden("atelier-6x6");
  const atelierGlobal = candidateClues(atelier.puzzle, atelier.solution).globalClues;
  assert.ok(atelierGlobal.some((clue) => clue.type === "G-EMPTY-ROOM" && clue.negated !== true));
  assert.equal(atelierGlobal.filter((clue) => clue.type === "G-COUNT-ROOM" && clue.k === 0).length, 0);
});

test("V-CLUE-WELLFORMED: G-NO-EMPTY heeft geen ontkende vorm en komt alleen voor als er een plaatsing met een lege kamer is en hij waar is in de oplossing", () => {
  for (const { name, board } of BOARDS) {
    const { candidates } = compare(name, board);
    assert.equal(
      candidates.globalClues.filter((clue) => clue.type === "G-NO-EMPTY" && "negated" in clue).length,
      0,
      name,
    );
  }
  // halves-4x4 en trap-3x3: elke kamer is in elke plaatsing gevuld, of in de oplossing leeg.
  assert.equal(has(boardNamed("halves-4x4").candidates.globalClues, { type: "G-NO-EMPTY" }), false);
  assert.equal(has(boardNamed("trap-3x3").candidates.globalClues, { type: "G-NO-EMPTY" }), false);
  const feest = golden("feest-6x6");
  assert.equal(has(candidateClues(feest.puzzle, feest.solution).globalClues, { type: "G-NO-EMPTY" }), true);
});

test("V-CLUE-INFORMATIVE: een globale clue die in elke plaatsing waar is, is geen kandidaat: in five-5x5 heeft de bar altijd twee personen", () => {
  const { candidates } = boardNamed("five-5x5");
  assert.equal(has(candidates.globalClues, { type: "G-COUNT-ROOM", room: "a", k: 2 }), false);
  assert.equal(has(candidates.globalClues, { type: "G-EMPTY-ROOM", room: "a", negated: true }), false);
  assert.equal(has(candidates.globalClues, { type: "G-COUNT-ROOM", room: "a", k: 1, negated: true }), false);
  // Een lege globale lijst is een geldige uitkomst, geen fout.
  assert.deepEqual(boardNamed("halves-4x4").candidates.globalClues, []);
});

test("R-CLUE-4: 'niet boven X' en 'onder X' zijn aparte kandidaten die allebei in de lijst staan zodra ze waar zijn", () => {
  const { candidates } = boardNamed("five-5x5");
  // Anna [0,4] staat boven Eva [4,1]: boven positief en onder ontkend zijn waar; rechts van Eva ook.
  const anna = cluesOf(candidates, "Anna");
  assert.equal(has(anna, { type: "C-DIR", direction: "boven", person: "Eva" }), true);
  assert.equal(has(anna, { type: "C-DIR", direction: "onder", person: "Eva", negated: true }), true);
  assert.equal(has(anna, { type: "C-DIR", direction: "rechts", person: "Eva" }), true);
  assert.equal(has(anna, { type: "C-DIR", direction: "links", person: "Eva", negated: true }), true);
  assert.equal(has(anna, { type: "C-DIR", direction: "boven", person: "Eva", negated: true }), false);
  assert.equal(has(anna, { type: "C-DIR", direction: "onder", person: "Eva" }), false);
});

test("C-ALONE-WITH: 'alleen met' vraagt precies twee personen in de kamer: in crowd-5x5 staan Bas, Cor en Daan samen in de serre, dus 'samen met' is waar en 'alleen met' onwaar", () => {
  const { board, candidates } = boardNamed("crowd-5x5");
  const bas = cluesOf(candidates, "Bas");
  assert.equal(holds({ type: "C-WITH", person: "Cor" }, "Bas", board.puzzle, board.solution), true);
  assert.equal(has(bas, { type: "C-WITH", person: "Cor" }), true);
  assert.equal(has(bas, { type: "C-ALONE-WITH", person: "Cor" }), false);
  assert.equal(has(bas, { type: "C-ALONE-WITH", person: "Cor", negated: true }), true);
  assert.equal(has(bas, { type: "C-WITH", person: "Cor", negated: true }), false);
});

test("R-CLUE-4: een ontkende clue is waar als de verdachte de voorwaarde mist, ook als hij alleen is", () => {
  const tuinhuis = boardNamed("tuinhuis-4x4").candidates;
  // Thijs staat alleen in de keuken (rij 0): 'was niet samen met een vrouw' is waar.
  assert.equal(has(cluesOf(tuinhuis, "Thijs"), { type: "C-WITH-GENDER", gender: "v", negated: true }), true);
  const halves = boardNamed("halves-4x4").candidates;
  assert.equal(has(cluesOf(halves, "Bas"), { type: "C-WITH", person: "Anna", negated: true }), true);
});

test("R-CLUE-1: een clue die onwaar is in de oplossing ontbreekt, ook als hij informatief is, en zijn tegenpool staat er wel in", () => {
  const { board, candidates } = boardNamed("tuinhuis-4x4");
  const unfit: Array<[string, SuspectClue]> = [
    ["Noor", { type: "C-ROOM-CORNER" }],
    ["Thijs", { type: "C-DIR", direction: "boven", person: "Bram", negated: true }],
    ["Bram", { type: "C-BESIDE", object: "plant", negated: true }],
  ];
  for (const [person, clue] of unfit) {
    assert.equal(holds(clue, person, board.puzzle, board.solution), false, person);
    assert.equal(has(cluesOf(candidates, person), clue), false, person);
    const opposite = { ...clue, negated: clue.negated === true ? undefined : true } as SuspectClue;
    if (opposite.negated === undefined) {
      delete opposite.negated;
    }
    assert.equal(has(cluesOf(candidates, person), opposite), true, person);
  }
});

test("R-CLUE-1: voor elke combinatie van type en parameters staat hoogstens één van de twee vormen in de lijst", () => {
  for (const { name, board } of BOARDS) {
    const { candidates } = compare(name, board);
    for (const { person, clues } of candidates.suspects) {
      const stripped = clues.map((clue) => key({ ...clue, negated: false }));
      assert.equal(new Set(stripped).size, clues.length, `${name}: ${person}`);
    }
    const stripped = candidates.globalClues.map((clue) => key({ ...clue, negated: false } as GlobalClue));
    assert.equal(new Set(stripped).size, candidates.globalClues.length, name);
  }
});

test("G-5: een kandidaat heeft alleen type, negated en de parameters van zijn type uit §6.5, met een kamer-id en een persoonsnaam als waarde", () => {
  const parameters: Record<string, string[]> = {
    "C-ROOM": ["room"],
    "C-ON": ["object"],
    "C-BESIDE": ["object"],
    "C-ROW": ["k"],
    "C-COL": ["k"],
    "C-ROOM-CORNER": [],
    "C-ALONE": [],
    "C-WITH": ["person"],
    "C-ALONE-WITH": ["person"],
    "C-WITH-GENDER": ["gender"],
    "C-DIR": ["direction", "person"],
    "C-OFFSET": ["direction", "person", "k"],
    "G-COUNT-ROOM": ["room", "k"],
    "G-EMPTY-ROOM": ["room"],
    "G-NO-EMPTY": [],
  };
  for (const { name, board } of BOARDS) {
    const { board: b, candidates } = compare(name, board);
    const rooms = new Set(b.puzzle.rooms.map((room) => room.id));
    const people = new Set(b.puzzle.persons.map((person) => person.name));
    for (const clue of [...allSuspectClues(candidates), ...candidates.globalClues]) {
      const fields = Object.keys(clue).filter((field) => field !== "type" && field !== "negated");
      assert.deepEqual(fields.sort(), [...(parameters[clue.type] ?? [])].sort(), `${name}: ${key(clue)}`);
      if ("negated" in clue) {
        assert.equal(clue.negated, true, `${name}: ${key(clue)}: negated is alleen aanwezig als hij true is`);
      }
      if ("room" in clue) {
        assert.ok(rooms.has(clue.room), `${name}: ${key(clue)}`);
      }
      if ("person" in clue) {
        assert.ok(people.has(clue.person), `${name}: ${key(clue)}`);
      }
    }
  }
});

test("R-CLUE-7: C-clues staan bij verdachten en G-clues in de globale lijst, het slachtoffer heeft geen lijst en R-KILL-1 komt nergens voor", () => {
  for (const { name, board } of BOARDS) {
    const { board: b, candidates } = compare(name, board);
    const victim = b.puzzle.persons.find((person) => person.role === "victim");
    assert.ok(victim !== undefined);
    assert.equal(candidates.suspects.some((suspect) => suspect.person === victim.name), false, name);
    assert.ok(candidates.suspects.every((suspect) => suspect.clues.length >= 1), name);
    const all: AnyClue[] = [...allSuspectClues(candidates), ...candidates.globalClues];
    assert.equal(all.some((clue) => (clue.type as string) === "R-KILL-1"), false, name);
    assert.ok(allSuspectClues(candidates).every((clue) => clue.type.startsWith("C-")), name);
    assert.ok(candidates.globalClues.every((clue) => clue.type.startsWith("G-")), name);
  }
});

// --- D-4: de clue-typen ---

const SUBSETS: Array<readonly (typeof CANDIDATE_CLUE_TYPES)[number][]> = [
  ["C-ROW"],
  ["C-COL"],
  ["C-ROOM", "C-WITH-GENDER", "G-NO-EMPTY"],
  ["G-COUNT-ROOM", "G-EMPTY-ROOM"],
  ["G-NO-EMPTY"],
  ["C-ALONE-WITH", "C-DIR", "C-OFFSET", "C-BESIDE"],
];

test("D-4: clueTypes geeft precies de kandidaten van die typen uit het orakel: niet minder en niet meer, ook voor C-ROW en C-COL los", () => {
  for (const name of ["halves-4x4", "five-5x5", "tuinhuis-4x4"]) {
    const { board, expected } = boardNamed(name);
    for (const clueTypes of SUBSETS) {
      const actual = candidateClues(board.puzzle, board.solution, { clueTypes });
      for (const [person, clues] of expected.suspects) {
        assert.deepEqual(
          keys(cluesOf(actual, person)),
          keys(clues.filter((clue) => (clueTypes as readonly string[]).includes(clue.type))),
          `${name} ${clueTypes.join(",")}: ${person}`,
        );
      }
      assert.deepEqual(
        keys(actual.globalClues),
        keys(expected.global.filter((clue) => (clueTypes as readonly string[]).includes(clue.type))),
        `${name} ${clueTypes.join(",")}`,
      );
    }
  }
});

test("D-4: een type zonder passende kandidaten geeft een lege lijst en geen fout: G-NO-EMPTY op halves-4x4", () => {
  const { board } = boardNamed("halves-4x4");
  const result = candidateClues(board.puzzle, board.solution, { clueTypes: ["G-NO-EMPTY"] });
  assert.deepEqual(result.globalClues, []);
  assert.deepEqual(
    result.suspects.map((suspect) => suspect.clues),
    [[], [], []],
  );
});

test("D-4: de volgorde en herhaling in clueTypes maken niets uit, en een alles-lijst, een lege parameter-bag en clueTypes: undefined geven de standaard", () => {
  const { board } = boardNamed("five-5x5");
  const a = candidateClues(board.puzzle, board.solution, { clueTypes: ["C-ROW", "C-ROOM"] });
  const b = candidateClues(board.puzzle, board.solution, { clueTypes: ["C-ROOM", "C-ROW", "C-ROW", "C-ROOM"] });
  assert.deepEqual(keys(allSuspectClues(a)), keys(allSuspectClues(b)));
  for (const { clues } of b.suspects) {
    assert.equal(clues.length, new Set(keys(clues)).size);
  }
  assert.ok(allSuspectClues(a).length > 0);

  const standard = candidateClues(board.puzzle, board.solution);
  for (const params of [{}, { clueTypes: undefined }, { clueTypes: [...CANDIDATE_CLUE_TYPES].reverse() }]) {
    assert.deepEqual(
      candidateClues(board.puzzle, board.solution, params).suspects.map((suspect) => keys(suspect.clues)),
      standard.suspects.map((suspect) => keys(suspect.clues)),
    );
  }
});

test("ALG: een onbekend clue-type in clueTypes geeft een RangeError, ook als het een schrijfwijze is van een bekend type of een leeg woord; er blijft geen toestand achter", () => {
  const { board } = boardNamed("halves-4x4");
  const before = candidateClues(board.puzzle, board.solution);
  for (const bad of [["C-HAT"], ["C-ROOM", "C-HAT"], ["c-room"], [""], ["C-ROOM ", "C-ROW"], ["R-KILL-1"], ["C-ROOM", "R-KILL-1"]]) {
    assert.throws(
      () => candidateClues(board.puzzle, board.solution, { clueTypes: bad as unknown as (typeof CANDIDATE_CLUE_TYPES)[number][] }),
      RangeError,
      JSON.stringify(bad),
    );
  }
  assert.deepEqual(candidateClues(board.puzzle, board.solution), before);
});

test("ALG: een clueTypes die geen lijst van typen is, geeft een fout in plaats van een stil resultaat", () => {
  const { board } = boardNamed("halves-4x4");
  for (const bad of ["C-ROOM", [1], [undefined], [null], [["C-ROOM"]], {}]) {
    assert.throws(
      () => candidateClues(board.puzzle, board.solution, { clueTypes: bad as unknown as (typeof CANDIDATE_CLUE_TYPES)[number][] }),
      Error,
      JSON.stringify(bad),
    );
  }
});

// --- ALG ---

test("ALG: candidateClues wijzigt een bevroren bord en oplossing niet en gooit er niet over", () => {
  for (const { name, board } of SMALL_BOARDS) {
    const { puzzle, solution } = board();
    const copy = structuredClone({ puzzle, solution });
    const frozen = deepFreeze({ puzzle, solution });
    const result = candidateClues(frozen.puzzle, frozen.solution, { clueTypes: ["C-ROOM", "C-DIR", "G-EMPTY-ROOM"] });
    assert.deepEqual({ puzzle: frozen.puzzle, solution: frozen.solution }, copy, name);
    assert.ok(result.suspects.length > 0, name);
  }
});

test("ALG: de kandidaten hangen niet af van de clues in de puzzel, ook niet van de moordregel van het slachtoffer", () => {
  for (const { name, board } of SMALL_BOARDS) {
    const { puzzle, solution } = board();
    const expected = candidateClues(puzzle, solution);
    const withoutKill = structuredClone(puzzle);
    for (const person of withoutKill.persons) {
      if (person.role === "victim") {
        person.clues = [];
      }
    }
    assert.deepEqual(candidateClues(withoutKill, solution), expected, name);
    const withClues = structuredClone(puzzle);
    const first = withClues.persons.find((person) => person.role === "suspect");
    assert.ok(first !== undefined);
    first.clues = [{ type: "C-ROW", k: 0 }, { type: "C-ALONE" }];
    withClues.globalClues = [{ type: "G-NO-EMPTY" }];
    assert.deepEqual(candidateClues(withClues, solution), expected, name);
  }
});

test("R-GRID-2: de rastergrootte is niet vastgelegd op 6: borden van 3, 4, 5 en 6 geven kandidaten", () => {
  const sizes = BOARDS.map(({ name, board }) => [name, compare(name, board).board.puzzle.size] as const);
  assert.deepEqual(
    sizes.map(([, size]) => size),
    [3, 4, 5, 6, 4, 3, 5, 6, 6],
  );
  for (const [name] of sizes) {
    assert.ok(boardNamed(name).candidates.suspects.every((suspect) => suspect.clues.length > 0), name);
  }
});

// --- De verifier als tweede orakel (K1 tot en met K4) ---

/** Het bord met `clues` bij de verdachte (en globaal) erbij, op graad `gemiddeld`: de verifier zet dan geen denkstappen (S-4). */
function probe(board: Board, suspects: Map<string, SuspectClue[]>, globalClues: GlobalClue[]): Puzzle {
  const puzzle = structuredClone(board.puzzle);
  puzzle.difficulty = "gemiddeld";
  for (const person of puzzle.persons) {
    if (person.role === "suspect") {
      person.clues = suspects.get(person.name) ?? [];
    }
  }
  puzzle.globalClues = globalClues;
  return puzzle;
}

test("V-CLUE-INFORMATIVE: de verifier en het eigen orakel lezen V-CLUE-INFORMATIVE hetzelfde: van alle goedgevormde ware clues meldt de verifier precies de clues als niet-informatief die in elke geldige plaatsing waar zijn", () => {
  // De verifier doorzoekt een 6×6-bord in seconden: de golden 6×6-fixtures doet de test van de developer al.
  for (const { name, board } of SMALL_BOARDS) {
    const { board: b, expected } = compare(name, board);
    // Alle goedgevormde ware clues, informatief of niet, achter elkaar bij hun verdachte of globaal.
    const suspects = new Map<string, SuspectClue[]>();
    const uninformative = new Set<string>();
    for (const [person, informative] of expected.suspects) {
      const silent = expected.uninformativeSuspects.get(person) ?? [];
      suspects.set(person, [...informative, ...silent]);
      for (const clue of silent) {
        uninformative.add(`${person}|${key(clue)}`);
      }
    }
    const globalClues = [...expected.global, ...expected.uninformativeGlobal];
    for (const clue of expected.uninformativeGlobal) {
      uninformative.add(`|${key(clue)}`);
    }

    const verdict = verifyPuzzle(probe(b, suspects, globalClues));
    assert.deepEqual(verdict.errors, [], name);
    const reported = verdict.uninformativeClues.map((ref) =>
      ref.scope === "global"
        ? `|${key(globalClues[ref.index] as GlobalClue)}`
        : `${ref.person}|${key((suspects.get(ref.person) as SuspectClue[])[ref.index] as SuspectClue)}`,
    );
    assert.deepEqual(reported.sort(), [...uninformative].sort(), name);
    assert.ok(uninformative.size > 0, `${name}: er is minstens één niet-informatieve clue`);
  }
});

test("D-3: elke geldige clue van een golden fixture is een kandidaat, en de omgedraaide clue niet", () => {
  for (const fixture of GOLDEN) {
    const { puzzle, solution } = fixture;
    const candidates = candidateClues(bareBoard(puzzle), solution);
    for (const person of puzzle.persons) {
      if (person.role === "suspect") {
        for (const clue of person.clues as SuspectClue[]) {
          assert.equal(has(cluesOf(candidates, person.name), clue), true, `${fixture.name}: ${person.name}: ${key(clue)}`);
        }
      }
    }
    for (const clue of puzzle.globalClues) {
      assert.equal(has(candidates.globalClues, clue), true, `${fixture.name}: ${key(clue)}`);
    }
    const flipped = fixture.flippedClue;
    const owner = puzzle.persons.find((person) => person.name === flipped.person);
    assert.ok(owner !== undefined);
    const original = owner.clues[flipped.index] as SuspectClue;
    const opposite: SuspectClue = { ...original, negated: original.negated !== true };
    if (opposite.negated === false) {
      delete opposite.negated;
    }
    assert.equal(holds(opposite, owner.name, puzzle, solution), false, fixture.name);
    assert.equal(has(cluesOf(candidates, owner.name), opposite), false, fixture.name);
  }
});

test("G-6: de verifier accepteert G-COUNT-ROOM met k = 0 als goedgevormd en informatief, maar de generator gebruikt hem niet", () => {
  const fixture = GOLDEN.find((candidate) => candidate.name === "landhuis-6x6");
  assert.ok(fixture !== undefined);
  const puzzle = structuredClone(fixture.puzzle);
  const zero: GlobalClue = { type: "G-COUNT-ROOM", room: "eetkamer", k: 0 };
  puzzle.globalClues.push(zero);
  assert.equal(holdsGlobal(zero, puzzle, fixture.solution), true);
  const verdict = verifyPuzzle(puzzle);
  assert.deepEqual(verdict.errors, []);
  assert.deepEqual(verdict.uninformativeClues, []);
  assert.equal(has(candidateClues(bareBoard(puzzle), fixture.solution).globalClues, zero), false);
});

test("R-CLUE-8: de verifier weigert de k-waarden net buiten het bereik en candidateClues gebruikt ze niet: C-ROW k = N, C-OFFSET k = 0 en k = N, G-COUNT-ROOM k = max(2, N − 2) + 1", () => {
  const fixture = GOLDEN.find((candidate) => candidate.name === "landhuis-6x6");
  assert.ok(fixture !== undefined);
  const candidates = candidateClues(bareBoard(fixture.puzzle), fixture.solution);
  const outside: Array<SuspectClue | GlobalClue> = [
    { type: "C-ROW", k: 6 },
    { type: "C-COL", k: -1 },
    { type: "C-OFFSET", direction: "onder", person: "Lucas", k: 0 },
    { type: "C-OFFSET", direction: "onder", person: "Lucas", k: 6 },
    { type: "G-COUNT-ROOM", room: "eetkamer", k: 5 },
  ];
  for (const clue of outside) {
    const puzzle: Puzzle = structuredClone(fixture.puzzle);
    if (clue.type.startsWith("G-")) {
      puzzle.globalClues.push(clue as GlobalClue);
    } else {
      (puzzle.persons.find((person) => person.name === "Henk") as { clues: SuspectClue[] }).clues.push(clue as SuspectClue);
    }
    assert.ok(
      validatePuzzle(puzzle).some((error) => error.rule === "R-CLUE-8"),
      key(clue),
    );
    assert.equal(has(cluesOf(candidates, "Henk"), clue as SuspectClue), false, key(clue));
    assert.equal(has(candidates.globalClues, clue as GlobalClue), false, key(clue));
  }
});

test("ALG: de eigen predicaten van het orakel en de gedeelde clue-predicaten geven op de oplossing dezelfde waarheid voor elke kandidaat en elke tegenpool (K3)", () => {
  for (const { name, board } of BOARDS) {
    const { board: b, candidates } = compare(name, board);
    for (const { person, clues } of candidates.suspects) {
      for (const clue of clues) {
        assert.equal(holds(clue, person, b.puzzle, b.solution), true, `${name}: ${person}: ${key(clue)}`);
        const opposite: SuspectClue = { ...clue, negated: clue.negated !== true };
        assert.equal(holds(opposite, person, b.puzzle, b.solution), false, `${name}: ${person}: ${key(opposite)}`);
      }
    }
    for (const clue of candidates.globalClues) {
      assert.equal(holdsGlobal(clue, b.puzzle, b.solution), true, `${name}: ${key(clue)}`);
    }
  }
});
