import { test } from "node:test";
import assert from "node:assert/strict";
import type { GlobalClue } from "../model/clue.js";
import type { Cell, Person, Puzzle } from "../model/puzzle.js";
import { validatePuzzle } from "../model/validate-puzzle.js";
import { validateSolution, type Solution } from "../model/solution.js";
import {
  MAP_X,
  MAP_Y,
  MAP_Z,
  ROOM_ID,
  W1,
  W2,
  X1,
  X2,
  X3,
  X4,
  X5,
  Z1,
  Y1,
  Y2,
  boardW,
  boardX,
  boardY,
  boardZ,
  person,
  personsW,
  personsX,
  personsY,
  solutionOf,
} from "./count-boards-fixture.js";
import { holdsGlobal, holdsKillRule, killer } from "./holds.js";

// De borden X, Y en W en de oplossingen staan getekend in count-boards-fixture.ts.
// Kamer-id's zijn er "r-bar" enzovoort: nooit gelijk aan de index of de naam van de kamer.

const puzzleX = boardX(personsX());
const puzzleY = boardY(personsY());
const puzzleW = boardW(personsW());
const puzzleZ = boardZ(personsY());

test("ALG: de borden X, Y en W en hun oplossingen zijn geldig voor structuur en R-PLACE", () => {
  // De verdachten hebben hier geen clues (R-CLUE-0): de borden zijn alleen om te tellen.
  for (const puzzle of [puzzleX, puzzleY, puzzleZ, puzzleW]) {
    assert.deepEqual(validatePuzzle(puzzle).filter((error) => error.rule !== "R-CLUE-0"), []);
  }
  for (const solution of [X1, X2, X3, X4, X5]) {
    assert.deepEqual(validateSolution(puzzleX, solution), []);
  }
  for (const solution of [Y1, Y2]) {
    assert.deepEqual(validateSolution(puzzleY, solution), []);
  }
  assert.deepEqual(validateSolution(puzzleZ, Z1), []);
  for (const solution of [W1, W2]) {
    assert.deepEqual(validateSolution(puzzleW, solution), []);
  }
});

// ---------------------------------------------------------------------------
// Handgemaakte gevallen
// ---------------------------------------------------------------------------

interface CountCase {
  board: "X" | "Y" | "Z" | "W";
  solution: Solution;
  name: string;
  room: string;
  k: number;
  expected: boolean;
}

const boards: Record<"X" | "Y" | "Z" | "W", Puzzle> = { X: puzzleX, Y: puzzleY, Z: puzzleZ, W: puzzleW };
const truth = (value: boolean): string => (value ? "waar" : "onwaar");

const countCases: CountCase[] = [
  { board: "X", solution: X1, name: "X1", room: ROOM_ID.bar, k: 3, expected: true },
  { board: "X", solution: X1, name: "X1", room: ROOM_ID.bar, k: 2, expected: false },
  { board: "X", solution: X1, name: "X1", room: ROOM_ID.garage, k: 2, expected: true },
  { board: "X", solution: X1, name: "X1", room: ROOM_ID.garage, k: 3, expected: false },
  { board: "X", solution: X1, name: "X1", room: ROOM_ID.hal, k: 0, expected: true },
  { board: "X", solution: X2, name: "X2", room: ROOM_ID.bar, k: 2, expected: true },
  { board: "X", solution: X2, name: "X2", room: ROOM_ID.hal, k: 0, expected: false },
  { board: "X", solution: X2, name: "X2", room: ROOM_ID.hal, k: 1, expected: true },
  { board: "X", solution: X3, name: "X3", room: ROOM_ID.hal, k: 1, expected: true },
  { board: "X", solution: X3, name: "X3", room: ROOM_ID.hal, k: 0, expected: false },
  { board: "Y", solution: Y1, name: "Y1", room: ROOM_ID.keuken, k: 2, expected: true },
  { board: "Y", solution: Y1, name: "Y1", room: ROOM_ID.garage, k: 0, expected: true },
  { board: "Z", solution: Z1, name: "Z1", room: ROOM_ID.bar, k: 1, expected: true },
  { board: "Z", solution: Z1, name: "Z1", room: ROOM_ID.hal, k: 1, expected: true },
  { board: "Z", solution: Z1, name: "Z1", room: ROOM_ID.garage, k: 2, expected: true },
  { board: "W", solution: W2, name: "W2", room: ROOM_ID.b, k: 2, expected: true },
  { board: "W", solution: W2, name: "W2", room: ROOM_ID.a, k: 0, expected: true },
];

for (const { board, solution, name, room, k, expected } of countCases) {
  const clue: GlobalClue = { type: "G-COUNT-ROOM", room, k };
  const label = `${room} k=${k} bij ${name}`;
  test(`G-COUNT-ROOM: ${label} is ${truth(expected)}`, () => {
    assert.equal(holdsGlobal(clue, boards[board], solution), expected);
  });
  test(`R-CLUE-4: G-COUNT-ROOM ${label} ontkend is ${truth(!expected)}`, () => {
    assert.equal(holdsGlobal({ ...clue, negated: true }, boards[board], solution), !expected);
  });
}

test("G-COUNT-ROOM: het slachtoffer telt mee: in de hal staat bij X3 alleen het slachtoffer en dat is 1 persoon", () => {
  assert.equal(holdsGlobal({ type: "G-COUNT-ROOM", room: ROOM_ID.hal, k: 1 }, puzzleX, X3), true);
});

interface EmptyCase {
  board: "X" | "Y" | "Z" | "W";
  solution: Solution;
  name: string;
  room: string;
  expected: boolean;
}

const emptyCases: EmptyCase[] = [
  { board: "X", solution: X1, name: "X1", room: ROOM_ID.hal, expected: true },
  { board: "X", solution: X1, name: "X1", room: ROOM_ID.garage, expected: false },
  { board: "X", solution: X3, name: "X3 (alleen het slachtoffer)", room: ROOM_ID.hal, expected: false },
  { board: "Y", solution: Y2, name: "Y2", room: ROOM_ID.bar, expected: false },
  { board: "Y", solution: Y2, name: "Y2", room: ROOM_ID.hal, expected: false },
  { board: "Y", solution: Y2, name: "Y2", room: ROOM_ID.garage, expected: false },
  { board: "Y", solution: Y2, name: "Y2", room: ROOM_ID.keuken, expected: false },
  { board: "Y", solution: Y1, name: "Y1", room: ROOM_ID.hal, expected: true },
  { board: "Y", solution: Y1, name: "Y1", room: ROOM_ID.garage, expected: true },
  { board: "Y", solution: Y1, name: "Y1", room: ROOM_ID.bar, expected: false },
  { board: "Y", solution: Y1, name: "Y1", room: ROOM_ID.keuken, expected: false },
  { board: "Z", solution: Z1, name: "Z1", room: ROOM_ID.hal, expected: false },
  { board: "W", solution: W2, name: "W2", room: ROOM_ID.a, expected: true },
  { board: "W", solution: W1, name: "W1", room: ROOM_ID.a, expected: false },
];

for (const { board, solution, name, room, expected } of emptyCases) {
  const clue: GlobalClue = { type: "G-EMPTY-ROOM", room };
  test(`G-EMPTY-ROOM: ${room} is ${truth(expected)} bij ${name}`, () => {
    assert.equal(holdsGlobal(clue, boards[board], solution), expected);
  });
  test(`R-CLUE-4: G-EMPTY-ROOM ${room} ontkend is ${truth(!expected)} bij ${name}`, () => {
    assert.equal(holdsGlobal({ ...clue, negated: true }, boards[board], solution), !expected);
  });
}

const noEmpty: GlobalClue = { type: "G-NO-EMPTY" };

for (const [board, solution, name] of [
  ["X", X2, "X2"],
  ["X", X3, "X3"],
  ["Y", Y2, "Y2"],
  ["Z", Z1, "Z1"],
  ["W", W1, "W1"],
] as const) {
  test(`G-NO-EMPTY: waar bij ${name}: elke kamer bevat minstens 1 persoon`, () => {
    assert.equal(holdsGlobal(noEmpty, boards[board], solution), true);
  });
}

for (const [board, solution, name] of [
  ["X", X1, "X1 (de hal is leeg)"],
  ["X", X4, "X4 (de hal is leeg)"],
  ["Y", Y1, "Y1 (hal en garage zijn leeg)"],
  ["W", W2, "W2 (kamer a is leeg)"],
] as const) {
  test(`G-NO-EMPTY: onwaar bij ${name}`, () => {
    assert.equal(holdsGlobal(noEmpty, boards[board], solution), false);
  });
}

test("G-NO-EMPTY: de lege kamer wordt gevonden op elke plek in de lijst met kamers", () => {
  const orders = [
    [ROOM_ID.hal, ROOM_ID.bar, ROOM_ID.garage],
    [ROOM_ID.bar, ROOM_ID.hal, ROOM_ID.garage],
    [ROOM_ID.bar, ROOM_ID.garage, ROOM_ID.hal],
  ];
  for (const order of orders) {
    assert.equal(holdsGlobal(noEmpty, boardX(personsX(), [], order), X1), false, order.join(","));
    assert.equal(holdsGlobal(noEmpty, boardX(personsX(), [], order), X2), true, order.join(","));
  }
});

// ---------------------------------------------------------------------------
// De moordregel en de moordenaar
// ---------------------------------------------------------------------------

interface KillCase {
  board: "X" | "Y" | "Z" | "W";
  solution: Solution;
  name: string;
  killer: string | null;
  why: string;
}

const killCases: KillCase[] = [
  { board: "X", solution: X1, name: "X1", killer: "Bas", why: "Bas staat alleen met het slachtoffer in de garage" },
  { board: "X", solution: X2, name: "X2", killer: "Bas", why: "twee kamers hebben 2 personen, maar alleen in de garage staat het slachtoffer" },
  { board: "X", solution: X3, name: "X3", killer: null, why: "het slachtoffer staat alleen in de hal" },
  { board: "X", solution: X4, name: "X4", killer: null, why: "het slachtoffer staat met twee verdachten in de bar" },
  { board: "X", solution: X5, name: "X5", killer: "Eva", why: "Eva, de laatste persoon in de lijst, staat bij het slachtoffer" },
  { board: "Y", solution: Y1, name: "Y1", killer: "Bas", why: "Bas staat met het slachtoffer in de bar" },
  { board: "Y", solution: Y2, name: "Y2", killer: null, why: "het slachtoffer staat alleen in de bar" },
  { board: "Z", solution: Z1, name: "Z1", killer: null, why: "het slachtoffer staat alleen in de hal" },
  { board: "W", solution: W1, name: "W1", killer: null, why: "het slachtoffer staat alleen in kamer a" },
  { board: "W", solution: W2, name: "W2", killer: "Bas", why: "Bas staat met het slachtoffer in kamer b" },
];

for (const { board, solution, name, killer: expected, why } of killCases) {
  test(`R-KILL-1: de moordregel is ${truth(expected !== null)} bij ${name}: ${why}`, () => {
    assert.equal(holdsKillRule(boards[board], solution), expected !== null);
  });
  test(`R-KILL-2: de moordenaar bij ${name} is ${expected ?? "niemand (null)"}: ${why}`, () => {
    assert.equal(killer(boards[board], solution), expected);
  });
}

test("R-KILL-2: dezelfde puzzel met Bas en Eva verwisseld geeft een andere moordenaar: de moordenaar volgt uit de oplossing", () => {
  assert.equal(killer(puzzleX, X2), "Bas");
  assert.equal(killer(puzzleX, X5), "Eva");
});

test("R-KILL-3: kamers met 3 personen, met 2 personen en een lege kamer laten de moordregel waar bij X1", () => {
  // Bij X1 heeft de bar 3 personen en is de hal leeg.
  assert.equal(holdsGlobal({ type: "G-COUNT-ROOM", room: ROOM_ID.bar, k: 3 }, puzzleX, X1), true);
  assert.equal(holdsGlobal({ type: "G-EMPTY-ROOM", room: ROOM_ID.hal }, puzzleX, X1), true);
  assert.equal(holdsKillRule(puzzleX, X1), true);
  assert.equal(killer(puzzleX, X1), "Bas");
});

test("R-KILL-3: een andere kamer met precies twee personen laat de moordregel waar bij X2", () => {
  // Bij X2 hebben de bar en de garage allebei 2 personen; alleen de garage heeft het slachtoffer.
  assert.equal(holdsGlobal({ type: "G-COUNT-ROOM", room: ROOM_ID.bar, k: 2 }, puzzleX, X2), true);
  assert.equal(holdsKillRule(puzzleX, X2), true);
});

test("R-KILL-3: een lege kamer en een kamer met 2 personen laten de moordregel waar bij Y1", () => {
  assert.equal(holdsGlobal({ type: "G-COUNT-ROOM", room: ROOM_ID.keuken, k: 2 }, puzzleY, Y1), true);
  assert.equal(holdsGlobal({ type: "G-EMPTY-ROOM", room: ROOM_ID.hal }, puzzleY, Y1), true);
  assert.equal(holdsKillRule(puzzleY, Y1), true);
});

test("ALG: killer en holdsKillRule hangen niet af van de volgorde van de sleutels in de oplossing", () => {
  const reversed: Solution = {
    formatVersion: 1,
    placements: Object.fromEntries(Object.entries(X5.placements).reverse()),
  };
  assert.deepEqual(Object.keys(reversed.placements), Object.keys(X5.placements).reverse());
  assert.equal(killer(puzzleX, reversed), "Eva");
  assert.equal(holdsKillRule(puzzleX, reversed), true);
});

// ---------------------------------------------------------------------------
// Orakel over alle plaatsingen (ALG)
// ---------------------------------------------------------------------------

/** Alle permutaties van `items`, in een vaste volgorde. */
function permutations<T>(items: T[]): T[][] {
  if (items.length <= 1) {
    return [items];
  }
  return items.flatMap((item, i) =>
    permutations([...items.slice(0, i), ...items.slice(i + 1)]).map((rest) => [item, ...rest]),
  );
}

const LETTER_OF_ROOM: Record<string, string> = {
  [ROOM_ID.bar]: "B",
  [ROOM_ID.hal]: "H",
  [ROOM_ID.garage]: "G",
  [ROOM_ID.keuken]: "K",
};

interface OracleBoard {
  map: string[];
  rooms: string[];
  personsOf: (victimIndex: number) => Person[];
  board: (persons: Person[]) => Puzzle;
}

const NAMES_X = ["Ben", "Daan", "Anna", "Bas", "Eva"];
const NAMES_Y = ["Ben", "Daan", "Anna", "Bas"];

function people(names: string[], victimIndex: number): Person[] {
  return names.map((name, i) => person(name, i % 2 === 0 ? "m" : "v", i === victimIndex ? "victim" : "suspect"));
}

const oracleBoards: OracleBoard[] = [
  {
    map: MAP_Z,
    rooms: [ROOM_ID.bar, ROOM_ID.hal, ROOM_ID.garage],
    personsOf: (v) => people(NAMES_Y, v),
    board: (persons) => boardZ(persons),
  },
  { map: MAP_X, rooms: [ROOM_ID.bar, ROOM_ID.hal, ROOM_ID.garage], personsOf: (v) => people(NAMES_X, v), board: (persons) => boardX(persons) },
  {
    map: MAP_Y,
    rooms: [ROOM_ID.bar, ROOM_ID.hal, ROOM_ID.garage, ROOM_ID.keuken],
    personsOf: (v) => people(NAMES_Y, v),
    board: (persons) => boardY(persons),
  },
];

/**
 * Elke plaatsing op een bord: elke permutatie van de kolommen, met de personen in de rijen op elke
 * rotatie, en elke persoon een keer het slachtoffer. Dat zijn 3000 plaatsingen op bord X en 384 op elk van de borden Y en Z.
 */
function* everyPlacement(oracle: OracleBoard): Generator<{ puzzle: Puzzle; solution: Solution; victim: string }> {
  const n = oracle.map.length;
  const names = oracle.personsOf(0).map((p) => p.name);
  const columns = permutations([...Array(n).keys()]);
  for (let victimIndex = 0; victimIndex < n; victimIndex++) {
    const puzzle = oracle.board(oracle.personsOf(victimIndex));
    for (let shift = 0; shift < n; shift++) {
      for (const perm of columns) {
        const placements: Record<string, Cell> = {};
        names.forEach((name, i) => {
          placements[name] = [(i + shift) % n, perm[i] as number];
        });
        yield { puzzle, solution: solutionOf(placements), victim: names[victimIndex] as string };
      }
    }
  }
}

/** Het aantal personen per kamer, geteld rechtstreeks op de plattegrond met letters. */
function oracleCounts(oracle: OracleBoard, solution: Solution): Map<string, string[]> {
  const inRoom = new Map<string, string[]>(oracle.rooms.map((room) => [room, []]));
  for (const [name, [r, c]] of Object.entries(solution.placements)) {
    const letter = (oracle.map[r] as string)[c] as string;
    const room = oracle.rooms.find((candidate) => LETTER_OF_ROOM[candidate] === letter) as string;
    inRoom.get(room)?.push(name);
  }
  return inRoom;
}

test("G-COUNT-ROOM, G-EMPTY-ROOM, G-NO-EMPTY, R-CLUE-4: voor elke plaatsing op de borden X, Y en Z komen G-COUNT-ROOM, G-EMPTY-ROOM en G-NO-EMPTY (ook ontkend) overeen met een telling op de plattegrond", () => {
  for (const oracle of oracleBoards) {
    const n = oracle.map.length;
    const maxK = Math.max(2, n - 2);
    for (const { puzzle, solution } of everyPlacement(oracle)) {
      const inRoom = oracleCounts(oracle, solution);
      const total = [...inRoom.values()].reduce((sum, names) => sum + names.length, 0);
      assert.equal(total, n);
      for (const [room, names] of inRoom) {
        for (let k = 0; k <= maxK; k++) {
          const clue: GlobalClue = { type: "G-COUNT-ROOM", room, k };
          const expected = names.length === k;
          assert.equal(holdsGlobal(clue, puzzle, solution), expected, JSON.stringify([clue, solution]));
          assert.equal(holdsGlobal({ ...clue, negated: true }, puzzle, solution), !expected, JSON.stringify([clue, solution]));
        }
        const empty: GlobalClue = { type: "G-EMPTY-ROOM", room };
        assert.equal(holdsGlobal(empty, puzzle, solution), names.length === 0, JSON.stringify([empty, solution]));
        assert.equal(holdsGlobal({ ...empty, negated: true }, puzzle, solution), names.length !== 0, JSON.stringify([empty, solution]));
      }
      const allFilled = [...inRoom.values()].every((names) => names.length >= 1);
      assert.equal(holdsGlobal(noEmpty, puzzle, solution), allFilled, JSON.stringify(solution));
    }
  }
});

test("G-EMPTY-ROOM, G-NO-EMPTY: G-EMPTY-ROOM K is voor elke plaatsing gelijk aan G-COUNT-ROOM K met k=0, en G-NO-EMPTY is waar precies als geen enkele G-EMPTY-ROOM waar is", () => {
  for (const oracle of oracleBoards) {
    for (const { puzzle, solution } of everyPlacement(oracle)) {
      let anyEmpty = false;
      for (const room of oracle.rooms) {
        const empty = holdsGlobal({ type: "G-EMPTY-ROOM", room }, puzzle, solution);
        assert.equal(empty, holdsGlobal({ type: "G-COUNT-ROOM", room, k: 0 }, puzzle, solution));
        anyEmpty ||= empty;
      }
      assert.equal(holdsGlobal(noEmpty, puzzle, solution), !anyEmpty);
    }
  }
});

test("R-KILL-1, R-KILL-2: voor elke plaatsing op de borden X, Y en Z komen de moordregel en de moordenaar overeen met een telling op de plattegrond", () => {
  for (const oracle of oracleBoards) {
    for (const { puzzle, solution, victim } of everyPlacement(oracle)) {
      const inRoom = oracleCounts(oracle, solution);
      const victimRoom = [...inRoom.values()].find((names) => names.includes(victim)) as string[];
      const expected = victimRoom.length === 2 ? (victimRoom.find((name) => name !== victim) as string) : null;
      assert.equal(killer(puzzle, solution), expected, JSON.stringify([victim, solution]));
      assert.equal(holdsKillRule(puzzle, solution), expected !== null, JSON.stringify([victim, solution]));
      assert.notEqual(killer(puzzle, solution), victim);
    }
  }
});
