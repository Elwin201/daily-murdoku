import { test } from "node:test";
import assert from "node:assert/strict";
import type { Clue, PersonClue } from "../model/clue.js";
import type { ObjectType } from "../model/catalog.js";
import type { Cell, Gender, Person, Puzzle, PuzzleObject } from "../model/puzzle.js";
import { validateSolution } from "../model/solution.js";
import { REQUIREMENTS, verifyPuzzle, type Requirement, type VerifyResult } from "./verify.js";

/*
 * Aanvullende tests voor de verifier, tegen een eigen orakel. Het orakel telt de oplossingen
 * op een andere manier dan de verifier (alle combinaties van een kolomvolgorde per rij en een
 * rijvolgorde per persoon, in plaats van backtracking) en kent de clue-predicaten uit
 * src/clues/ niet: het leest de spec (§3, §4.1, §4.2) opnieuw. De handgetallen bij de
 * fixtures zijn met dit orakel nagerekend.
 */

// --- Het orakel ---

type Placement = Record<string, Cell>;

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

function holds(puzzle: Puzzle, placement: Placement, person: Person | null, clue: Clue): boolean {
  const cellOf = (name: string): Cell => {
    const cell = placement[name];
    if (cell === undefined) {
      throw new Error(`${name} staat nergens`);
    }
    return cell;
  };
  const roomAt = ([r, c]: Cell): string => at(at(puzzle.roomGrid, r), c);
  const roomOf = (name: string): string => roomAt(cellOf(name));
  const inRoom = (room: string): number => puzzle.persons.filter((q) => roomOf(q.name) === room).length;
  const objectAt = ([r, c]: Cell): string | null =>
    puzzle.objects.find((o) => o.cells.some(([x, y]) => x === r && y === c))?.type ?? null;
  const [r, c] = person === null ? [0, 0] : cellOf(person.name);
  const myRoom = person === null ? "" : roomOf(person.name);
  const truth = ((): boolean => {
    switch (clue.type) {
      case "R-KILL-1":
        return inRoom(myRoom) === 2;
      case "C-ROOM":
        return myRoom === clue.room;
      case "C-ROW":
        return r === clue.k;
      case "C-COL":
        return c === clue.k;
      case "C-ON":
        return objectAt([r, c]) === clue.object;
      case "C-ALONE":
        return inRoom(myRoom) === 1;
      case "C-WITH":
        return roomOf(clue.person) === myRoom;
      case "C-ALONE-WITH":
        return roomOf(clue.person) === myRoom && inRoom(myRoom) === 2;
      case "C-WITH-GENDER":
        return puzzle.persons.some((q) => q.name !== person?.name && roomOf(q.name) === myRoom && q.gender === clue.gender);
      case "C-DIR": {
        const [qr, qc] = cellOf(clue.person);
        return { boven: r < qr, onder: r > qr, links: c < qc, rechts: c > qc }[clue.direction];
      }
      case "G-COUNT-ROOM":
        return inRoom(clue.room) === clue.k;
      case "G-EMPTY-ROOM":
        return inRoom(clue.room) === 0;
      case "G-NO-EMPTY":
        return puzzle.rooms.every((room) => inRoom(room.id) >= 1);
      default:
        throw new Error(`het orakel kent ${clue.type} niet`);
    }
  })();
  return "negated" in clue && clue.negated === true ? !truth : truth;
}

interface OracleResult {
  /** Het aantal plaatsingen dat alle clues waar maakt. */
  count: number;
  /** Het aantal volledige plaatsingen zonder persoon op een blokkerend object (R-PLACE-1, -2, -4). */
  total: number;
  solutions: Placement[];
}

/** Telt alle oplossingen. `ignoreKillRule`: laat R-KILL-1 weg, om te zien dat de moordregel beslist. */
function oracle(puzzle: Puzzle, ignoreKillRule = false): OracleResult {
  const n = puzzle.size;
  const blocked = (r: number, c: number): boolean =>
    puzzle.objects.some((o) => BLOCKING.includes(o.type) && o.cells.some(([x, y]) => x === r && y === c));
  const solutions: Placement[] = [];
  let total = 0;
  for (const colOfRow of permutations(n)) {
    if (colOfRow.some((col, row) => blocked(row, col))) {
      continue;
    }
    for (const rowOfPerson of permutations(n)) {
      total++;
      const placement: Placement = {};
      puzzle.persons.forEach((p, i) => {
        const row = at(rowOfPerson, i);
        placement[p.name] = [row, at(colOfRow, row)];
      });
      const personsOk = puzzle.persons.every((p) =>
        p.clues.every((clue) => (ignoreKillRule && clue.type === "R-KILL-1") || holds(puzzle, placement, p, clue)),
      );
      if (personsOk && puzzle.globalClues.every((clue) => holds(puzzle, placement, null, clue))) {
        solutions.push(placement);
      }
    }
  }
  return { count: solutions.length, total, solutions };
}

/** De moordenaar volgens R-KILL-2: de andere persoon in de kamer van het slachtoffer. */
function oracleKiller(puzzle: Puzzle, placement: Placement): string {
  const victimPerson = puzzle.persons.find((p) => p.role === "victim");
  assert.ok(victimPerson !== undefined);
  const roomOf = (name: string): string => {
    const cell = placement[name];
    assert.ok(cell !== undefined);
    return at(at(puzzle.roomGrid, cell[0]), cell[1]);
  };
  const others = puzzle.persons.filter((p) => p.name !== victimPerson.name && roomOf(p.name) === roomOf(victimPerson.name));
  assert.equal(others.length, 1);
  return at(others, 0).name;
}

// --- Fixtures ---

const ROOM_IDS: Record<string, string> = { K: "keuken", H: "hal", B: "bar", G: "garage" };
const ROOM_NAMES: Record<string, string> = { K: "Keuken", H: "Hal", B: "Bar", G: "Garage" };

/** Een puzzel uit een plattegrond met één letter per kamer; het kamer-id is de kamernaam in kleine letters. */
function build(
  map: string[],
  persons: Person[],
  options: { objects?: PuzzleObject[]; globalClues?: Clue[] } = {},
): Puzzle {
  const letters = [...new Set(map.join(""))];
  return {
    formatVersion: 1,
    size: map.length,
    difficulty: "makkelijk",
    rooms: letters.map((l) => ({ id: ROOM_IDS[l] ?? "?", name: ROOM_NAMES[l] ?? "?" })),
    roomGrid: map.map((row) => [...row].map((l) => ROOM_IDS[l] ?? "?")),
    objects: options.objects ?? [],
    persons,
    globalClues: (options.globalClues ?? []) as Puzzle["globalClues"],
  };
}

const suspect = (name: string, gender: Gender, clues: PersonClue[]): Person => ({ name, gender, role: "suspect", clues });
const victim = (name: string, gender: Gender): Person => ({
  name,
  gender,
  role: "victim",
  clues: [{ type: "R-KILL-1" }],
});

/**
 * UNIQ4: precies één oplossing, Ben(0,0) Anna(1,1) Bas(2,3) Eva(3,2); moordenaar Anna.
 *
 *        c0 c1 c2 c3
 *   r0    K  K  H  H
 *   r1    K  K* H  H        * = stoel op (1,1); tafel op (3,0)
 *   r2    B  B  G  G
 *   r3    B  B  G  G
 *
 * Het slachtoffer staat bewust vooraan en telt mee in rij en kolom: 24 × 18 = 432 plaatsingen
 * (4! kolomvolgordes zonder de tafelcel: 18, keer 4! rijvolgordes).
 */
const QUADRANTS = ["KKHH", "KKHH", "BBGG", "BBGG"];

function uniq4(): Puzzle {
  return build(
    QUADRANTS,
    [
      victim("Ben", "m"),
      suspect("Anna", "v", [
        { type: "C-ROOM", room: "keuken" },
        { type: "C-ON", object: "chair" },
      ]),
      suspect("Bas", "m", [
        { type: "C-COL", k: 3 },
        { type: "C-ROW", k: 2 },
        { type: "C-ROOM", room: "keuken", negated: true },
      ]),
      suspect("Eva", "v", [
        { type: "C-ROOM", room: "garage" },
        { type: "C-DIR", direction: "onder", person: "Ben" },
      ]),
    ],
    {
      objects: [
        { type: "chair", cells: [[1, 1]] },
        { type: "table", cells: [[3, 0]] },
      ],
      globalClues: [{ type: "G-COUNT-ROOM", room: "garage", k: 2 }],
    },
  );
}

const UNIQ4_PLACEMENT: Placement = { Ben: [0, 0], Anna: [1, 1], Bas: [2, 3], Eva: [3, 2] };

/**
 * De overbodige clues van UNIQ4 (V-MINIMAL), met de hand: zonder elk van deze clues volgt de
 * oplossing nog stap voor stap uit de andere.
 * - Anna "was in de keuken": de enige stoel staat al in de keuken.
 * - Bas "was niet in de keuken": rij 2 en kolom 3 leggen hem al vast op (2,3).
 * - Eva "was in de garage": Anna en Bas bezetten rij 1 en 2 en kolom 1 en 3; Eva staat onder
 *   Ben, dus in rij 3, en (3,0) is de tafel: (3,2).
 * - Eva "stond onder Ben": in de garage blijft naast Bas alleen (3,2) over.
 * - Globaal "precies twee in de garage": dat volgt al uit de plekken van Bas en Eva.
 * De andere drie zijn nodig. Zonder de stoelclue kunnen Anna en Ben op vier manieren in de
 * keuken staan; zonder "kolom 3" kan Bas ook op (2,2) met Eva op (3,3); zonder "rij 2" kan Bas
 * ook op (3,3) met Eva op (2,2).
 */
const UNIQ4_REDUNDANT: VerifyResult["redundantClues"] = [
  { scope: "person", person: "Anna", index: 0 },
  { scope: "person", person: "Bas", index: 2 },
  { scope: "person", person: "Eva", index: 0 },
  { scope: "person", person: "Eva", index: 1 },
  { scope: "global", index: 0 },
];

/** De 3×3-plattegrond van de moordregeltests: K = keuken, H = hal, B = bar. */
const N3_MAP = ["KKH", "BKK", "BBK"];

/** Anna, het slachtoffer Ben en Bas op `N3_MAP`, met de gegeven clues voor Anna en Bas. */
function n3(anna: PersonClue[], bas: PersonClue[], objects: PuzzleObject[] = []): Puzzle {
  return build(N3_MAP, [suspect("Anna", "v", anna), victim("Ben", "m"), suspect("Bas", "m", bas)], { objects });
}

/** Het slachtoffer Ben en Anna op een 2×2-plattegrond: K K / K H. */
function n2(anna: PersonClue[]): Puzzle {
  return build(["KK", "KH"], [victim("Ben", "m"), suspect("Anna", "v", anna)]);
}

function withClues(puzzle: Puzzle, personName: string, clues: PersonClue[]): Puzzle {
  const copy = structuredClone(puzzle);
  const person = copy.persons.find((p) => p.name === personName);
  assert.ok(person !== undefined);
  person.clues = clues;
  return copy;
}

/** Vangnet: de handgetallen kloppen met het orakel, zodat een fout in een fixture zichtbaar is. */
function checkOracle(puzzle: Puzzle, count: number, total: number): void {
  const result = oracle(puzzle);
  assert.equal(result.count, count, "aantal oplossingen volgens het orakel");
  assert.equal(result.total, total, "aantal plaatsingen volgens het orakel");
}

// --- V-UNIQUE en V-SOLVABLE: de uitkomst en alle eisen ---

test("V-UNIQUE: een 4×4-puzzel met een slachtoffer, een stoel en een tafel heeft precies de oplossing en moordenaar van het orakel", () => {
  const puzzle = uniq4();
  checkOracle(puzzle, 1, 432);
  assert.deepEqual(oracle(puzzle).solutions, [UNIQ4_PLACEMENT]);
  const result = verifyPuzzle(puzzle);
  assert.deepEqual(result.errors, []);
  assert.equal(result.solutionCount, 1);
  assert.deepEqual(result.solution, { formatVersion: 1, placements: UNIQ4_PLACEMENT });
  assert.equal(result.killer, "Anna");
  assert.equal(oracleKiller(puzzle, UNIQ4_PLACEMENT), "Anna");
});

test("V-UNIQUE: de uitkomst hangt niet af van de volgorde van de personen (alle 24 volgordes)", () => {
  const puzzle = uniq4();
  for (const order of permutations(4)) {
    const shuffled: Puzzle = { ...structuredClone(puzzle), persons: order.map((i) => structuredClone(at(puzzle.persons, i))) };
    const result = verifyPuzzle(shuffled);
    assert.deepEqual(result.errors, [], order.join());
    assert.equal(result.solutionCount, 1, order.join());
    assert.deepEqual(result.solution, { formatVersion: 1, placements: UNIQ4_PLACEMENT }, order.join());
    assert.equal(result.killer, "Anna", order.join());
    assert.equal(result.checkedPlacements, 432, order.join());
  }
});

test("V-KILLER: bij een unieke oplossing staan precies de eisen die de puzzel haalt bij passed en zijn alle 12 eisen verdeeld: UNIQ4 zakt alleen op V-MINIMAL", () => {
  // UNIQ4 is met één clue per denkstap op te lossen: Anna zit op de enige stoel, Bas staat in
  // rij 2 en kolom 3, voor Eva blijft in de garage alleen (3,2) en voor Ben alleen (0,0). De
  // verifier beoordeelt V-LOGIC en V-DIFFICULTY dus als gehaald (S-4). Vijf clues zijn
  // overbodig (zie UNIQ4_REDUNDANT), dus V-MINIMAL is niet gehaald.
  const result = verifyPuzzle(uniq4());
  const expectedPassed: Requirement[] = [
    "V-STRUCT",
    "V-SOLVABLE",
    "V-UNIQUE",
    "V-KILLER",
    "V-LOGIC",
    "V-CLUE-TRUE",
    "V-CLUE-WELLFORMED",
    "V-CLUE-PER-PERSON",
    "V-CLUE-NO-REVEAL",
    "V-CLUE-INFORMATIVE",
    "V-DIFFICULTY",
  ];
  assert.deepEqual(result.passed, expectedPassed);
  assert.deepEqual(result.failed, ["V-MINIMAL"]);
  assert.deepEqual(result.notChecked, []);
  assert.deepEqual(result.redundantClues, UNIQ4_REDUNDANT);
});

test("V-CLUE-TRUE: draait een enkele clue om, dan telt de verifier net zoveel oplossingen als het orakel", () => {
  // Handgetallen (orakel): de verwachte aantallen na het omdraaien van elke clue afzonderlijk.
  const expected: Array<[person: string | null, index: number, solutions: number]> = [
    ["Anna", 0, 0], // niet in de keuken, maar wel op de stoel in de keuken
    ["Anna", 1, 3], // niet op de stoel
    ["Bas", 0, 1], // niet in kolom 3: nu Bas (2,2), Eva (3,3)
    ["Bas", 1, 1], // niet in rij 2: nu Bas (3,3), Eva (2,2)
    ["Bas", 2, 0], // wel in de keuken, maar in rij 2 en kolom 3
    ["Eva", 0, 0], // niet in de garage
    ["Eva", 1, 0], // niet onder Ben
    [null, 0, 0], // het aantal in de garage is niet 2
  ];
  for (const [personName, index, solutions] of expected) {
    const puzzle = uniq4();
    const clue: Clue | undefined =
      personName === null
        ? puzzle.globalClues[index]
        : puzzle.persons.find((p) => p.name === personName)?.clues[index];
    assert.ok(clue !== undefined);
    (clue as { negated?: boolean }).negated = !((clue as { negated?: boolean }).negated ?? false);
    const label = `${personName ?? "globaal"} #${index}`;
    assert.equal(oracle(puzzle).count, solutions, `orakel ${label}`);
    const result = verifyPuzzle(puzzle);
    assert.deepEqual(result.errors, [], label);
    assert.equal(result.solutionCount, solutions === 0 ? 0 : solutions === 1 ? 1 : 2, label);
  }
});

test("V-SOLVABLE: een clue die waar is voor niemand (Eva ook niet in de garage) geeft geen oplossing en geen moordenaar", () => {
  const puzzle = uniq4();
  puzzle.persons[3]?.clues.push({ type: "C-ROOM", room: "garage", negated: true });
  checkOracle(puzzle, 0, 432);
  const result = verifyPuzzle(puzzle);
  assert.deepEqual(result.errors, []);
  assert.equal(result.solutionCount, 0);
  assert.equal(result.solution, undefined);
  assert.equal(result.killer, undefined);
  assert.equal(result.checkedPlacements, 432);
  // Zonder oplossing lossen de denkstappen de puzzel ook niet op: V-LOGIC en V-DIFFICULTY falen (S-4).
  assert.deepEqual(result.failed, ["V-SOLVABLE", "V-UNIQUE", "V-KILLER", "V-LOGIC", "V-DIFFICULTY"]);
  assert.ok(result.notChecked.includes("V-CLUE-TRUE"));
  assert.ok(!result.passed.includes("V-CLUE-TRUE"));
});

test("V-UNIQUE: twee oplossingen met dezelfde moordenaar geven solutionCount 2 en geen moordenaar", () => {
  // Anna: keuken en rij 1, zonder de stoelclue. Ben (0,0) of Ben (0,1), Anna (1,1) of (1,0).
  const puzzle = withClues(uniq4(), "Anna", [
    { type: "C-ROOM", room: "keuken" },
    { type: "C-ROW", k: 1 },
  ]);
  checkOracle(puzzle, 2, 432);
  assert.deepEqual(
    oracle(puzzle).solutions.map((s) => oracleKiller(puzzle, s)),
    ["Anna", "Anna"],
  );
  const result = verifyPuzzle(puzzle);
  assert.equal(result.solutionCount, 2);
  assert.equal(result.solution, undefined);
  assert.equal(result.killer, undefined);
  // Bij twee oplossingen houdt iemand na de denkstappen twee cellen: V-LOGIC en V-DIFFICULTY falen (S-4).
  assert.deepEqual(result.failed, ["V-UNIQUE", "V-KILLER", "V-LOGIC", "V-DIFFICULTY"]);
  assert.ok(result.passed.includes("V-SOLVABLE"));
  assert.ok(result.notChecked.includes("V-CLUE-TRUE"));
});

test("S-1: bij zestien oplossingen stopt de verifier bij de tweede: checkedPlacements ligt tussen 2 en 432", () => {
  const puzzle = withClues(
    withClues(withClues(uniq4(), "Anna", [{ type: "C-ROOM", room: "keuken" }]), "Bas", [{ type: "C-ROOM", room: "garage" }]),
    "Eva",
    [{ type: "C-ROOM", room: "garage" }],
  );
  puzzle.globalClues = [];
  checkOracle(puzzle, 16, 432);
  const result = verifyPuzzle(puzzle);
  assert.equal(result.solutionCount, 2);
  assert.equal(result.solution, undefined);
  assert.ok(result.checkedPlacements >= 2, String(result.checkedPlacements));
  assert.ok(result.checkedPlacements < 432, String(result.checkedPlacements));
});

test("S-1: als elke plaatsing een oplossing is, controleert de verifier er precies twee, wat de volgorde ook is", () => {
  // De keuken is rij 0 en 1, de hal rij 2 en 3: elke rij heeft één persoon, dus elke kamer heeft er precies twee en de
  // moordregel is altijd waar. 'Niet op een stoel' is waar op een bord zonder stoel. Alle (4!)² = 576 plaatsingen zijn oplossingen.
  const alwaysTrue: PersonClue[] = [{ type: "C-ON", object: "chair", negated: true }];
  const puzzle = build(
    ["KKKK", "KKKK", "HHHH", "HHHH"],
    [victim("Ben", "m"), suspect("Anna", "v", alwaysTrue), suspect("Bas", "m", alwaysTrue), suspect("Eva", "v", alwaysTrue)],
  );
  checkOracle(puzzle, 576, 576);
  const result = verifyPuzzle(puzzle);
  assert.deepEqual(result.errors, []);
  assert.equal(result.solutionCount, 2);
  assert.equal(result.solution, undefined);
  assert.equal(result.checkedPlacements, 2);
});

// --- S-1: de telling van volledige plaatsingen ---

test("S-1: checkedPlacements is bij precies één oplossing het volledige aantal plaatsingen van het orakel, ook die de moordregel of clues afkeuren", () => {
  // 432: de verifier moet doorzoeken om een tweede oplossing uit te sluiten, en telt de afgekeurde plaatsingen mee.
  assert.equal(verifyPuzzle(uniq4()).checkedPlacements, oracle(uniq4()).total);
  assert.equal(oracle(uniq4()).total, 432);
});

test("S-1: het slachtoffer telt mee in rij en kolom: bij 3×3 zonder objecten zijn er 3! × 3! = 36 plaatsingen, met een tafel op (0,0) er 24", () => {
  const clues: PersonClue[] = [
    { type: "C-ROOM", room: "keuken" },
    { type: "C-ROOM", room: "keuken", negated: true },
  ];
  const free = n3(clues, [{ type: "C-ROOM", room: "bar" }]);
  checkOracle(free, 0, 36);
  assert.equal(verifyPuzzle(free).checkedPlacements, 36);
  assert.equal(verifyPuzzle(free).solutionCount, 0);

  // Een tafel op (0,0): 2 kolomvolgordes van de 6 zetten een persoon op (0,0), dus 4 × 6 = 24 plaatsingen.
  const blocked = n3(clues, [{ type: "C-ROOM", room: "bar" }], [{ type: "table", cells: [[0, 0]] }]);
  checkOracle(blocked, 0, 24);
  assert.equal(verifyPuzzle(blocked).checkedPlacements, 24);
});

test("S-1: de verifier snoeit niet met clues: een 2×2-puzzel met strijdige clues controleert alle 4 de plaatsingen", () => {
  const puzzle = n2([{ type: "C-ROW", k: 0 }, { type: "C-ROOM", room: "hal" }]);
  checkOracle(puzzle, 0, 4);
  const result = verifyPuzzle(puzzle);
  assert.equal(result.solutionCount, 0);
  assert.equal(result.checkedPlacements, 4);
});

test("S-1: ook bij 3×3 met strijdige clues over rij en kolom worden alle 36 plaatsingen gecontroleerd", () => {
  const puzzle = n3(
    [
      { type: "C-ROW", k: 0 },
      { type: "C-COL", k: 0 },
    ],
    [{ type: "C-ROW", k: 1 }],
  );
  checkOracle(puzzle, 0, 36);
  const result = verifyPuzzle(puzzle);
  assert.equal(result.solutionCount, 0);
  assert.equal(result.checkedPlacements, 36);
});

// --- R-KILL-1: de moordregel beslist ---

test("R-KILL-1: staat het slachtoffer in de ene plaatsing alleen in zijn kamer en in de andere met één verdachte, dan telt alleen de tweede", () => {
  // Anna bovenste rij; Bas onderste rij en eerste kolom. Zonder moordregel zijn er twee plaatsingen:
  // Anna (0,1), Ben (1,2) in de keuken met Bas in de bar, of Anna (0,2), Ben (1,1) alleen in de keuken.
  const puzzle = n3(
    [{ type: "C-ROW", k: 0 }],
    [
      { type: "C-ROW", k: 2 },
      { type: "C-COL", k: 0 },
    ],
  );
  assert.equal(oracle(puzzle, true).count, 2);
  checkOracle(puzzle, 1, 36);
  const result = verifyPuzzle(puzzle);
  assert.equal(result.solutionCount, 1);
  assert.deepEqual(result.solution, { formatVersion: 1, placements: { Anna: [0, 1], Ben: [1, 2], Bas: [2, 0] } });
  assert.equal(result.killer, "Anna");
});

test("R-KILL-1: een kamer van het slachtoffer met drie personen telt niet als oplossing", () => {
  // Zonder moordregel zijn er twee plaatsingen: Anna (0,0), Ben (1,2), Bas (2,1) (Ben met alleen Anna in de keuken)
  // en Anna (0,0), Ben (2,2), Bas (1,1) (alle drie in de keuken).
  const puzzle = n3(
    [
      { type: "C-ROW", k: 0 },
      { type: "C-COL", k: 0 },
    ],
    [{ type: "C-COL", k: 1 }],
  );
  assert.equal(oracle(puzzle, true).count, 2);
  checkOracle(puzzle, 1, 36);
  const result = verifyPuzzle(puzzle);
  assert.equal(result.solutionCount, 1);
  assert.deepEqual(result.solution, { formatVersion: 1, placements: { Anna: [0, 0], Ben: [1, 2], Bas: [2, 1] } });
  assert.equal(result.killer, "Anna");
});

test("R-KILL-1: staat het slachtoffer in elke plaatsing die de clues haalt alleen of met twee anderen, dan is er geen oplossing", () => {
  // De twee plaatsingen: alle drie in de keuken, of Ben alleen in de bar.
  const puzzle = n3(
    [
      { type: "C-ROW", k: 0 },
      { type: "C-COL", k: 0 },
    ],
    [{ type: "C-ROW", k: 1 }],
  );
  assert.equal(oracle(puzzle, true).count, 2);
  checkOracle(puzzle, 0, 36);
  const result = verifyPuzzle(puzzle);
  assert.equal(result.solutionCount, 0);
  assert.deepEqual(result.failed, ["V-SOLVABLE", "V-UNIQUE", "V-KILLER", "V-LOGIC", "V-DIFFICULTY"]);
});

test("R-KILL-1: een 2×2-puzzel waarin de moordregel de tweede van twee plaatsingen afkeurt, geeft Anna als moordenaar", () => {
  // Anna in rij 0: (0,0) met Ben (1,1) in de hal, of (0,1) met Ben (1,0) in de keuken.
  const puzzle = n2([{ type: "C-ROW", k: 0 }]);
  assert.equal(oracle(puzzle, true).count, 2);
  checkOracle(puzzle, 1, 4);
  const result = verifyPuzzle(puzzle);
  assert.deepEqual(result.solution, { formatVersion: 1, placements: { Ben: [1, 0], Anna: [0, 1] } });
  assert.equal(result.killer, "Anna");
  assert.equal(result.checkedPlacements, 4);
});

// --- R-PLACE-4, R-OBJ-1, R-OBJ-2: blokkerende en bezetbare objecten ---

const N3_THREE: PersonClue[][] = [
  [
    { type: "C-ROW", k: 0 },
    { type: "C-COL", k: 0 },
  ],
  [{ type: "C-COL", k: 1 }],
];

test("R-PLACE-4: een piano op de cel van de enige oplossing geeft geen oplossing en 24 plaatsingen", () => {
  // Bas staat op (2,1); met een piano erop blijft er geen plaatsing over.
  const puzzle = n3(at(N3_THREE, 0), at(N3_THREE, 1), [{ type: "piano", cells: [[2, 1]] }]);
  checkOracle(puzzle, 0, 24);
  const result = verifyPuzzle(puzzle);
  assert.deepEqual(result.errors, []);
  assert.equal(result.solutionCount, 0);
  assert.equal(result.checkedPlacements, 24);
});

test("R-OBJ-2: een tapijt op dezelfde cel is bezetbaar: dezelfde oplossing en alle 36 plaatsingen", () => {
  const puzzle = n3(at(N3_THREE, 0), at(N3_THREE, 1), [{ type: "rug", cells: [[2, 1]] }]);
  checkOracle(puzzle, 1, 36);
  const result = verifyPuzzle(puzzle);
  assert.equal(result.solutionCount, 1);
  assert.deepEqual(result.solution, { formatVersion: 1, placements: { Anna: [0, 0], Ben: [1, 2], Bas: [2, 1] } });
  assert.equal(result.checkedPlacements, 36);
});

test("R-OBJ-1: elk blokkerend objecttype uit de catalogus is voor de verifier onbetreedbaar", () => {
  for (const type of BLOCKING) {
    const puzzle = n3(at(N3_THREE, 0), at(N3_THREE, 1), [{ type: type as ObjectType, cells: [[2, 1]] }]);
    const result = verifyPuzzle(puzzle);
    assert.deepEqual(result.errors, [], type);
    assert.equal(result.solutionCount, 0, type);
    assert.equal(result.checkedPlacements, 24, type);
  }
});

test("R-OBJ-2: elk bezetbaar objecttype uit de catalogus laat de oplossing staan", () => {
  for (const type of ["chair", "armchair", "sofa", "stool", "bed", "rug", "puddle"] as const) {
    const puzzle = n3(at(N3_THREE, 0), at(N3_THREE, 1), [{ type, cells: [[2, 1]] }]);
    const result = verifyPuzzle(puzzle);
    assert.equal(result.solutionCount, 1, type);
    assert.equal(result.checkedPlacements, 36, type);
  }
});

test("R-PLACE-4: een blokkerend object op elk van de negen cellen: alleen op een cel van de oplossing verdwijnt de oplossing", () => {
  // De oplossing Anna (0,1), Ben (1,2), Bas (2,0) is niet symmetrisch: de cel (r,c) en de cel (c,r) verschillen.
  const clues = [[{ type: "C-ROW", k: 0 }], [{ type: "C-ROW", k: 2 }, { type: "C-COL", k: 0 }]] as PersonClue[][];
  const solutionCells = ["0,1", "1,2", "2,0"];
  for (let r = 0; r < 3; r++) {
    for (let c = 0; c < 3; c++) {
      const puzzle = n3(at(clues, 0), at(clues, 1), [{ type: "piano", cells: [[r, c]] }]);
      const expected = oracle(puzzle);
      assert.equal(expected.count, solutionCells.includes(`${r},${c}`) ? 0 : 1, `orakel, piano op (${r},${c})`);
      const result = verifyPuzzle(puzzle);
      assert.equal(result.solutionCount, expected.count, `piano op (${r},${c})`);
      assert.equal(result.checkedPlacements, 24, `piano op (${r},${c})`);
      if (expected.count === 1) {
        assert.deepEqual(result.solution?.placements, { Anna: [0, 1], Ben: [1, 2], Bas: [2, 0] }, `piano op (${r},${c})`);
      }
    }
  }
});

test("R-OBJ-1: een object van meer cellen blokkeert al zijn cellen", () => {
  // Een tafel van twee cellen op (2,0) en (2,1): Bas kan (2,1) niet meer bereiken.
  const puzzle = n3(at(N3_THREE, 0), at(N3_THREE, 1), [{ type: "table", cells: [[2, 0], [2, 1]] }]);
  const expected = oracle(puzzle);
  assert.equal(expected.count, 0);
  const result = verifyPuzzle(puzzle);
  assert.equal(result.solutionCount, 0);
  assert.equal(result.checkedPlacements, expected.total);
});

// --- R-GRID-2: elke N ---

test("R-GRID-2: de verifier werkt voor N = 2, 3 en 4 met de aantallen van het orakel", () => {
  for (const [puzzle, solutions, total] of [
    [n2([{ type: "C-ROW", k: 0 }]), 1, 4],
    [n2([{ type: "C-ROOM", room: "keuken" }]), 2, 4],
    [n3(at(N3_THREE, 0), at(N3_THREE, 1)), 1, 36],
    [uniq4(), 1, 432],
  ] as Array<[Puzzle, number, number]>) {
    checkOracle(puzzle, solutions, total);
    const result = verifyPuzzle(puzzle);
    assert.equal(result.solutionCount, solutions === 1 ? 1 : 2, `N = ${puzzle.size}`);
    assert.ok(result.checkedPlacements <= total);
    if (solutions === 1) {
      assert.equal(result.checkedPlacements, total);
    }
  }
});

test("R-GRID-2: de verifier lost een 6×6 met zes personen op: alleen de diagonaal is vrij, dus 6! = 720 plaatsingen", () => {
  // Elke cel buiten de diagonaal is een tafel. Elke verdachte heeft een vaste rij; het slachtoffer Ben staat dan
  // in rij 1. De keuken (rij 0 en 1) bevat Anna en Ben: de moordregel is waar.
  const map = ["KKKKKK", "KKKKKK", "HHHHHH", "HHHHHH", "HHHHHH", "HHHHHH"];
  const rows: Record<string, number> = { Anna: 0, Bas: 2, Eva: 3, Femke: 4, Koen: 5 };
  const persons = ["Anna", "Ben", "Bas", "Eva", "Femke", "Koen"].map((name, i) =>
    name === "Ben" ? victim(name, "m") : suspect(name, i % 2 === 0 ? "v" : "m", [{ type: "C-ROW", k: rows[name] ?? -1 }]),
  );
  const objects: PuzzleObject[] = [];
  for (let r = 0; r < 6; r++) {
    for (let c = 0; c < 6; c++) {
      if (c !== r) {
        objects.push({ type: "table", cells: [[r, c]] });
      }
    }
  }
  const puzzle = build(map, persons, { objects });
  const result = verifyPuzzle(puzzle);
  assert.deepEqual(result.errors, []);
  assert.equal(result.solutionCount, 1);
  assert.deepEqual(result.solution?.placements, {
    Anna: [0, 0],
    Ben: [1, 1],
    Bas: [2, 2],
    Eva: [3, 3],
    Femke: [4, 4],
    Koen: [5, 5],
  });
  assert.equal(result.killer, "Anna");
  assert.equal(result.checkedPlacements, 720);
});

// --- V-STRUCT en verwante eisen: niet doorzocht ---

const STRUCTURAL_REQUIREMENTS: Requirement[] = ["V-STRUCT", "V-CLUE-WELLFORMED", "V-CLUE-PER-PERSON", "V-CLUE-NO-REVEAL"];

test("V-STRUCT: een puzzel die structureel ongeldig is maar waarvan het orakel een unieke oplossing vindt, wordt niet doorzocht", () => {
  // De hal (0,2) en (1,2) en (0,3) en (1,3) en de bar (2,0) enz. blijven; (3,0) hoort bij de keuken en is los (R-ROOM-2).
  const puzzle = uniq4();
  const row = puzzle.roomGrid[3];
  assert.ok(row !== undefined);
  row[0] = "keuken";
  assert.equal(oracle(puzzle).count, 1);
  const result = verifyPuzzle(puzzle);
  assert.deepEqual(
    result.errors.map((e) => [e.rule, e.requirement]),
    [["R-ROOM-2", "V-STRUCT"]],
  );
  assert.equal(result.checkedPlacements, 0);
  assert.equal(result.solutionCount, 0);
  assert.equal(result.solution, undefined);
  assert.equal(result.killer, undefined);
  assert.deepEqual(result.failed, ["V-STRUCT"]);
});

test("R-CLUE-5: een verdachte die ontkend bij zichzelf hoort ('was niet samen met Bas') is niet doorzocht, ook al heeft het orakel één oplossing", () => {
  const puzzle = uniq4();
  puzzle.persons[2]?.clues.push({ type: "C-WITH", person: "Bas", negated: true });
  const result = verifyPuzzle(puzzle);
  assert.deepEqual(
    result.errors.map((e) => [e.rule, e.requirement]),
    [["R-CLUE-5", "V-CLUE-WELLFORMED"]],
  );
  assert.equal(result.checkedPlacements, 0);
  assert.equal(result.solutionCount, 0);
  assert.deepEqual(result.failed, ["V-CLUE-WELLFORMED"]);
});

test("R-CLUE-9: Bas met 'was niet samen met een man' (alleen het slachtoffer is een andere man) wordt niet doorzocht", () => {
  const puzzle = uniq4();
  puzzle.persons[2]?.clues.push({ type: "C-WITH-GENDER", gender: "m", negated: true });
  assert.equal(oracle(puzzle).count, 1);
  const result = verifyPuzzle(puzzle);
  assert.deepEqual(
    result.errors.map((e) => [e.rule, e.requirement]),
    [["R-CLUE-9", "V-CLUE-NO-REVEAL"]],
  );
  assert.equal(result.checkedPlacements, 0);
  assert.deepEqual(result.failed, ["V-CLUE-NO-REVEAL"]);
});

test("R-CLUE-9: grensgeval met twee andere personen van het geslacht is geldig en wordt wel doorzocht", () => {
  // Eva is een man met 'was samen met een man': Ben en Bas zijn de twee anderen.
  const puzzle = uniq4();
  const eva = puzzle.persons[3];
  assert.ok(eva !== undefined);
  eva.gender = "m";
  eva.clues.push({ type: "C-WITH-GENDER", gender: "m" });
  checkOracle(puzzle, 1, 432);
  const result = verifyPuzzle(puzzle);
  assert.deepEqual(result.errors, []);
  assert.equal(result.solutionCount, 1);
  assert.equal(result.killer, "Anna");
});

test("R-CLUE-0: een verdachte zonder clue wordt niet doorzocht", () => {
  const puzzle = withClues(uniq4(), "Anna", []);
  const result = verifyPuzzle(puzzle);
  assert.deepEqual(
    result.errors.map((e) => [e.rule, e.requirement]),
    [["R-CLUE-0", "V-CLUE-PER-PERSON"]],
  );
  assert.equal(result.checkedPlacements, 0);
  assert.deepEqual(result.failed, ["V-CLUE-PER-PERSON"]);
});

test("R-NAME-1: een persoonsnaam met witruimte aan het eind wordt niet doorzocht", () => {
  const puzzle = uniq4();
  const bas = puzzle.persons[2];
  assert.ok(bas !== undefined);
  bas.name = "Bas ";
  const result = verifyPuzzle(puzzle);
  assert.deepEqual(
    result.errors.map((e) => [e.rule, e.requirement]),
    [["R-NAME-1", "V-STRUCT"]],
  );
  assert.equal(result.checkedPlacements, 0);
  assert.deepEqual(result.failed, ["V-STRUCT"]);
});

test("ALG: voor elke structurele fout staan de eisen zonder fout bij passed, de falende bij failed en de oplossingseisen bij notChecked", () => {
  const broken = uniq4();
  const roomRow = broken.roomGrid[3];
  assert.ok(roomRow !== undefined);
  roomRow[0] = "keuken";
  const result = verifyPuzzle(broken);
  for (const id of ["V-SOLVABLE", "V-UNIQUE", "V-KILLER", "V-CLUE-TRUE"] as const) {
    assert.ok(result.notChecked.includes(id), id);
  }
  assert.deepEqual(
    result.passed,
    STRUCTURAL_REQUIREMENTS.filter((id) => id !== "V-STRUCT"),
  );
});

// --- Algemeen ---

test("S-1, V-KILLER: alleen bij precies één oplossing staan solution en killer in het resultaat, en nooit meer dan twee oplossingen", () => {
  const puzzles = [
    uniq4(),
    withClues(uniq4(), "Anna", [{ type: "C-ROOM", room: "keuken" }]),
    n3([{ type: "C-ROW", k: 0 }], [{ type: "C-COL", k: 0 }]),
    n2([{ type: "C-ROW", k: 0 }, { type: "C-ROOM", room: "hal" }]),
  ];
  // UNIQ4 heeft één oplossing; zonder de stoelclue van Anna zijn het er meer, net als bij de
  // 3×3-puzzel; de 2×2-puzzel heeft er geen (de hal is alleen (1,1), in rij 1).
  assert.deepEqual(
    puzzles.map((puzzle) => Math.min(oracle(puzzle).count, 2)),
    [1, 2, 2, 0],
  );
  for (const puzzle of puzzles) {
    const result = verifyPuzzle(puzzle);
    assert.ok(result.solutionCount <= 2);
    assert.equal(result.solution !== undefined, result.solutionCount === 1);
    assert.equal(result.killer !== undefined, result.solutionCount === 1);
    const lists = [...result.passed, ...result.failed, ...result.notChecked];
    assert.deepEqual([...lists].sort(), [...REQUIREMENTS].sort());
    // S-4: V-LOGIC en V-DIFFICULTY zijn bij deze makkelijk-puzzels beoordeeld. UNIQ4 lossen de
    // denkstappen op; zonder unieke oplossing lossen ze een puzzel nooit op.
    const deduced = result.solutionCount === 1 ? result.passed : result.failed;
    for (const id of ["V-LOGIC", "V-DIFFICULTY"] as const) {
      assert.ok(deduced.includes(id), id);
    }
    // V-MINIMAL is alleen beoordeeld als V-DIFFICULTY gehaald is (besluit V36): bij UNIQ4, die
    // overbodige clues heeft. Bij de andere drie staat hij bij notChecked, zonder overbodige clues.
    const minimal = result.solutionCount === 1 ? result.failed : result.notChecked;
    assert.ok(minimal.includes("V-MINIMAL"));
    assert.deepEqual(result.redundantClues, result.solutionCount === 1 ? UNIQ4_REDUNDANT : []);
    assert.ok(!result.notChecked.includes("V-CLUE-INFORMATIVE"));
  }
});

test("S-3: de oplossing van de verifier is volgens validateSolution een geldige plaatsing voor de puzzel", () => {
  for (const puzzle of [uniq4(), n3(at(N3_THREE, 0), at(N3_THREE, 1))]) {
    const { solution } = verifyPuzzle(puzzle);
    assert.ok(solution !== undefined);
    assert.deepEqual(validateSolution(puzzle, solution), []);
  }
});

// --- Differentiële test tegen het orakel, met vaste seed ---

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
  2: [["KK", "KH"], ["KH", "HH"]],
  3: [
    ["KKH", "KKH", "BBB"],
    ["KKH", "BKH", "BKH"],
  ],
  4: [QUADRANTS, ["KKKH", "KBBH", "KBBH", "GGGG"]],
};
const NAMES = ["Anna", "Ben", "Bas", "Eva"];

function randomPuzzle(next: () => number): Puzzle {
  const pick = <T>(list: readonly T[]): T => at(list, Math.floor(next() * list.length));
  const size = pick([2, 3, 3, 4, 4]);
  const map = pick(LAYOUTS[size] ?? []);
  const roomIds = [...new Set(map.join(""))].map((l) => ROOM_IDS[l] ?? "?");
  const victimIndex = Math.floor(next() * size);
  const names = NAMES.slice(0, size);
  const genders = names.map((): Gender => (next() < 0.5 ? "m" : "v"));
  const clueFor = (index: number): PersonClue => {
    const others = names.filter((_, i) => i !== index);
    const negated = next() < 0.3;
    const kind = pick(["room", "on", "row", "col", "alone", "with", "aloneWith", "gender", "dir"] as const);
    switch (kind) {
      case "room":
        return { type: "C-ROOM", room: pick(roomIds), negated };
      case "on":
        return { type: "C-ON", object: pick(["chair", "rug"] as const), negated };
      case "row":
        return { type: "C-ROW", k: Math.floor(next() * size), negated };
      case "col":
        return { type: "C-COL", k: Math.floor(next() * size), negated };
      case "alone":
        return { type: "C-ALONE", negated };
      case "with":
        return { type: "C-WITH", person: pick(others), negated };
      case "aloneWith":
        return { type: "C-ALONE-WITH", person: pick(others), negated };
      case "gender":
        return { type: "C-WITH-GENDER", gender: pick(["m", "v"] as const), negated };
      case "dir":
        return { type: "C-DIR", direction: pick(["boven", "onder", "links", "rechts"] as const), person: pick(others), negated };
    }
  };
  const persons: Person[] = names.map((name, i) =>
    i === victimIndex
      ? victim(name, at(genders, i))
      : suspect(name, at(genders, i), Array.from({ length: 1 + Math.floor(next() * 2) }, () => clueFor(i))),
  );
  const objects: PuzzleObject[] = [];
  const taken = new Set<number>();
  for (let i = Math.floor(next() * 3); i > 0; i--) {
    const cell: Cell = [Math.floor(next() * size), Math.floor(next() * size)];
    if (!taken.has(cell[0] * size + cell[1])) {
      taken.add(cell[0] * size + cell[1]);
      objects.push({ type: pick(["chair", "rug", "table", "piano"] as const), cells: [cell] });
    }
  }
  const globalClues: Clue[] = [];
  if (next() < 0.4) {
    globalClues.push(
      pick([
        { type: "G-COUNT-ROOM", room: pick(roomIds), k: Math.floor(next() * 3) },
        { type: "G-EMPTY-ROOM", room: pick(roomIds) },
        { type: "G-NO-EMPTY" },
      ] as Clue[]),
    );
  }
  return build(map, persons, { objects, globalClues });
}

test("S-1, V-UNIQUE, V-KILLER: voor 150 willekeurige kleine puzzels (vaste seed) geeft de verifier dezelfde aantallen, oplossing en moordenaar als het orakel", () => {
  const next = seeded(20261214);
  const seen = { 0: 0, 1: 0, 2: 0 };
  let compared = 0;
  let rejected = 0;
  for (let i = 0; i < 150; i++) {
    const puzzle = randomPuzzle(next);
    const result = verifyPuzzle(puzzle);
    if (result.errors.length > 0) {
      // Structureel ongeldig (bijvoorbeeld R-CLUE-9): niet doorzocht.
      assert.equal(result.checkedPlacements, 0, `puzzel ${i}`);
      assert.equal(result.solutionCount, 0, `puzzel ${i}`);
      rejected++;
      continue;
    }
    const expected = oracle(puzzle);
    compared++;
    const label = `puzzel ${i}: ${JSON.stringify(puzzle)}`;
    assert.equal(result.solutionCount, Math.min(expected.count, 2), label);
    seen[result.solutionCount]++;
    if (expected.count === 1) {
      assert.deepEqual(result.solution, { formatVersion: 1, placements: expected.solutions[0] }, label);
      assert.equal(result.killer, oracleKiller(puzzle, at(expected.solutions, 0)), label);
      assert.equal(result.checkedPlacements, expected.total, label);
    } else {
      assert.equal(result.solution, undefined, label);
      assert.equal(result.killer, undefined, label);
      assert.ok(result.checkedPlacements <= expected.total, label);
      if (expected.count === 0) {
        assert.equal(result.checkedPlacements, expected.total, label);
      }
    }
  }
  // Het gezaaide aantal is zo gekozen dat elke uitkomst voorkomt; anders vergelijkt de test niets.
  assert.ok(compared >= 60, `alleen ${compared} puzzels vergeleken, ${rejected} afgekeurd`);
  assert.ok(seen[0] >= 5 && seen[1] >= 5 && seen[2] >= 5, JSON.stringify(seen));
});

// --- D-1: een ongeldige difficulty zet V-DIFFICULTY bij failed (besluit product owner, PR #30) ---

const INVALID_DIFFICULTIES: unknown[] = ["Makkelijk", "", "makkelijk ", 1, null, false, undefined];

test("D-1: elke ongeldige difficulty (hoofdletter, leeg, spatie, getal, null, onwaar, ontbrekend) geeft V-DIFFICULTY bij failed en geen doorzoeking, ook als het orakel één oplossing ziet", () => {
  for (const difficulty of INVALID_DIFFICULTIES) {
    const puzzle = uniq4();
    (puzzle as { difficulty: unknown }).difficulty = difficulty;
    assert.equal(oracle(puzzle).count, 1);
    const result = verifyPuzzle(puzzle);
    const label = JSON.stringify(difficulty) ?? "undefined";
    assert.deepEqual(
      result.errors.map((e) => e.rule),
      ["D-1"],
      label,
    );
    assert.deepEqual(result.failed, ["V-DIFFICULTY"], label);
    assert.deepEqual(result.passed, STRUCTURAL_REQUIREMENTS, label);
    assert.equal(result.checkedPlacements, 0, label);
    assert.equal(result.solutionCount, 0, label);
    assert.equal(result.solution, undefined, label);
    assert.equal(result.killer, undefined, label);
    assert.ok(!result.notChecked.includes("V-DIFFICULTY"), label);
  }
});

test("D-1: makkelijk, gemiddeld en moeilijk zijn geldige waarden: de puzzel wordt doorzocht; V-DIFFICULTY van deze makkelijke puzzel is bij makkelijk gehaald, bij gemiddeld niet (D-5) en bij moeilijk niet beoordeeld (S-4)", () => {
  for (const difficulty of ["makkelijk", "gemiddeld", "moeilijk"] as const) {
    const puzzle = uniq4();
    puzzle.difficulty = difficulty;
    const result = verifyPuzzle(puzzle);
    assert.deepEqual(result.errors, [], difficulty);
    assert.equal(result.solutionCount, 1, difficulty);
    // UNIQ4 is met één clue per denkstap op te lossen, dus makkelijk (D-3) en niet gemiddeld (D-5).
    // Als makkelijk zakt hij alleen op V-MINIMAL, door zijn overbodige clues. Bij gemiddeld en
    // moeilijk is V-MINIMAL niet beoordeeld en worden die clues niet gemeld (besluit V36).
    if (difficulty === "makkelijk") {
      assert.deepEqual(result.failed, ["V-MINIMAL"], difficulty);
      assert.deepEqual(result.notChecked, [], difficulty);
      assert.deepEqual(result.redundantClues, UNIQ4_REDUNDANT, difficulty);
    } else if (difficulty === "gemiddeld") {
      assert.ok(result.passed.includes("V-LOGIC"), difficulty);
      assert.deepEqual(result.failed, ["V-DIFFICULTY"], difficulty);
      assert.deepEqual(result.notChecked, ["V-MINIMAL"], difficulty);
      assert.deepEqual(result.redundantClues, [], difficulty);
    } else {
      assert.deepEqual(result.failed, [], difficulty);
      assert.deepEqual(result.notChecked, ["V-LOGIC", "V-MINIMAL", "V-DIFFICULTY"], difficulty);
      assert.deepEqual(result.redundantClues, [], difficulty);
    }
  }
});

test("D-1: een ongeldige difficulty naast een structurele fout (R-ROOM-2) of een ontbrekende clue (R-CLUE-0) zet beide eisen bij failed, in de volgorde van de spec", () => {
  const broken = uniq4();
  const roomRow = broken.roomGrid[3];
  assert.ok(roomRow !== undefined);
  roomRow[0] = "keuken";
  (broken as { difficulty: unknown }).difficulty = "onmogelijk";
  const structResult = verifyPuzzle(broken);
  assert.deepEqual(structResult.errors.map((e) => e.rule).sort(), ["D-1", "R-ROOM-2"]);
  assert.deepEqual(structResult.failed, ["V-STRUCT", "V-DIFFICULTY"]);
  assert.deepEqual(
    structResult.passed,
    STRUCTURAL_REQUIREMENTS.filter((id) => id !== "V-STRUCT"),
  );
  assert.equal(structResult.checkedPlacements, 0);

  const noClue = withClues(uniq4(), "Anna", []);
  (noClue as { difficulty: unknown }).difficulty = undefined;
  const clueResult = verifyPuzzle(noClue);
  assert.deepEqual(clueResult.errors.map((e) => e.rule).sort(), ["D-1", "R-CLUE-0"]);
  assert.deepEqual(clueResult.failed, ["V-CLUE-PER-PERSON", "V-DIFFICULTY"]);
  assert.equal(clueResult.checkedPlacements, 0);
});

test("G-5: een onbekend veld naast een ongeldige difficulty is een formaatfout: niets is gecontroleerd en V-DIFFICULTY staat bij notChecked", () => {
  const puzzle = uniq4();
  (puzzle as { difficulty: unknown }).difficulty = "onmogelijk";
  (puzzle as unknown as Record<string, unknown>)["oplossing"] = "geheim";
  const result = verifyPuzzle(puzzle);
  assert.deepEqual(
    result.errors.map((e) => e.rule),
    ["G-5"],
  );
  assert.deepEqual(result.passed, []);
  assert.deepEqual(result.failed, []);
  assert.deepEqual(result.notChecked, [...REQUIREMENTS]);
  assert.equal(result.checkedPlacements, 0);
});

test("ALG: een fout in errors zonder formaatfout (G-4, G-5) zet minstens één eis bij failed; een formaatfout laat passed en failed leeg; V-DIFFICULTY staat bij failed precies als errors een D-1-fout bevat, of als de denkstappen een puzzel zonder fouten niet oplossen", () => {
  const roomBroken = uniq4();
  const roomRow = roomBroken.roomGrid[3];
  assert.ok(roomRow !== undefined);
  roomRow[0] = "keuken";
  const selfRef = uniq4();
  selfRef.persons[2]?.clues.push({ type: "C-WITH", person: "Bas", negated: true });
  const revealing = uniq4();
  revealing.persons[2]?.clues.push({ type: "C-WITH-GENDER", gender: "m", negated: true });
  const nameBroken = uniq4();
  const bas = nameBroken.persons[2];
  assert.ok(bas !== undefined);
  bas.name = "Bas ";
  const badDifficulty = uniq4();
  (badDifficulty as { difficulty: unknown }).difficulty = "onmogelijk";
  const missingDifficulty = uniq4();
  (missingDifficulty as { difficulty: unknown }).difficulty = undefined;
  const unknownField = uniq4();
  (unknownField as unknown as Record<string, unknown>)["extra"] = 1;
  const notAGrid = uniq4();
  (notAGrid as { roomGrid: unknown }).roomGrid = "geen lijst";
  const puzzles = [
    uniq4(),
    n3(at(N3_THREE, 0), at(N3_THREE, 1)),
    n2([
      { type: "C-ROW", k: 0 },
      { type: "C-ROOM", room: "hal" },
    ]),
    withClues(uniq4(), "Anna", [{ type: "C-ROOM", room: "keuken", negated: true }]),
    roomBroken,
    selfRef,
    revealing,
    withClues(uniq4(), "Anna", []),
    nameBroken,
    badDifficulty,
    missingDifficulty,
    unknownField,
    notAGrid,
  ];
  let withErrors = 0;
  for (const [index, puzzle] of puzzles.entries()) {
    const result = verifyPuzzle(puzzle);
    const formatError = result.errors.some((e) => e.rule === "G-4" || e.rule === "G-5");
    const label = `puzzel ${index}`;
    if (formatError) {
      assert.deepEqual(result.passed, [], label);
      assert.deepEqual(result.failed, [], label);
    } else if (result.errors.length > 0) {
      assert.ok(result.failed.length > 0, label);
    }
    if (result.errors.length > 0) {
      withErrors++;
      assert.equal(result.checkedPlacements, 0, label);
    }
    // Met een fout in errors is de puzzel niet doorzocht, ook niet met de denkstappen (S-1):
    // dan faalt V-DIFFICULTY alleen op D-1. Zonder fouten beslissen de denkstappen (S-4). De
    // eerste twee puzzels hebben één oplossing, die met één clue per denkstap te vinden is;
    // de derde en vierde hebben geen unieke oplossing, en dan lossen de denkstappen niets op.
    const notEasy = index === 2 || index === 3;
    if (index < 4) {
      assert.deepEqual(result.errors, [], label);
      assert.equal(oracle(puzzle).count === 1, !notEasy, label);
    }
    assert.equal(
      result.failed.includes("V-DIFFICULTY"),
      result.errors.some((e) => e.rule === "D-1") || notEasy,
      label,
    );
    assert.equal(result.failed.includes("V-LOGIC"), notEasy, label);
  }
  assert.equal(withErrors, 9);
});
