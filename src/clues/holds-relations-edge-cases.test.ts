import { test } from "node:test";
import assert from "node:assert/strict";
import type { Direction, SuspectClue } from "../model/clue.js";
import type { Cell, Person, Puzzle } from "../model/puzzle.js";
import type { Solution } from "../model/solution.js";
import { boardFromMap } from "./board-fixture.js";
import { holds } from "./holds.js";

/*
 * Aanvullende tests voor C-ALONE, C-WITH, C-ALONE-WITH, C-WITH-GENDER, C-DIR en C-OFFSET
 * (story 2b): handgemaakte borden met een kamer van drie of vier personen, een diagonale
 * buur over een kamergrens en een lege kamer, en uitputtende controles op kleine rasters.
 *
 * Kamerindeling L1 (6×6): A en B bovenaan, C en D eronder, rij 5 helemaal C.
 *
 *        c0 c1 c2 c3 c4 c5
 *   r0    A  A  A  B  B  B
 *   r1    A  A  A  B  B  B
 *   r2    A  A  A  B  B  B
 *   r3    C  C  C  D  D  D
 *   r4    C  C  C  D  D  D
 *   r5    C  C  C  C  C  C
 *
 * Personen: Ben (m), Bas (m), Eva (v), Daan (m), Lisa (v), Anna (v, slachtoffer).
 * De borden hieronder zijn handgetekend; de verwachte uitkomsten zijn per bord uit de
 * kamerindeling afgelezen, niet uit de code.
 */

const L1 = ["AAABBB", "AAABBB", "AAABBB", "CCCDDD", "CCCDDD", "CCCCCC"];

function person(name: string, gender: "m" | "v", role: "victim" | "suspect"): Person {
  return { name, gender, role, clues: [] };
}

function boardWith(map: string[], persons: Person[]): Puzzle {
  return { ...boardFromMap(map), persons };
}

const STANDARD_PERSONS = [
  person("Ben", "m", "suspect"),
  person("Bas", "m", "suspect"),
  person("Eva", "v", "suspect"),
  person("Daan", "m", "suspect"),
  person("Lisa", "v", "suspect"),
  person("Anna", "v", "victim"),
];

function placed(placements: Record<string, Cell>): Solution {
  return { formatVersion: 1, placements };
}

interface Board {
  name: string;
  puzzle: Puzzle;
  solution: Solution;
  /** De personen per kamer, met de hand afgelezen van het bord. */
  rooms: string[][];
  /** Per persoon: staat een vrouw / een man in zijn kamer (slachtoffer telt mee, hij zelf niet). */
  withWoman: Record<string, boolean>;
  withMan: Record<string, boolean>;
}

// Bord M: A = {Ben, Bas, Eva} (drie), D = {Anna, Daan} (twee), C = {Lisa} (alleen), B leeg.
// Eva [2,2] en Anna [3,3] zijn diagonale buren over een kamergrens.
const boardM: Board = {
  name: "M",
  puzzle: boardWith(L1, STANDARD_PERSONS),
  solution: placed({ Ben: [0, 0], Bas: [1, 1], Eva: [2, 2], Anna: [3, 3], Daan: [4, 4], Lisa: [5, 5] }),
  rooms: [["Ben", "Bas", "Eva"], ["Anna", "Daan"], ["Lisa"]],
  withWoman: { Ben: true, Bas: true, Eva: false, Anna: false, Daan: true, Lisa: false },
  withMan: { Ben: true, Bas: true, Eva: true, Anna: true, Daan: false, Lisa: false },
};

// Bord T: A = {Ben, Bas} (twee), B = {Eva} (alleen), D = {Anna, Daan}, C = {Lisa} (alleen).
// Eva [2,3] en Anna [3,4] zijn diagonale buren over de grens van B en D.
const boardT: Board = {
  name: "T",
  puzzle: boardWith(L1, STANDARD_PERSONS),
  solution: placed({ Ben: [0, 0], Bas: [1, 1], Eva: [2, 3], Anna: [3, 4], Daan: [4, 5], Lisa: [5, 2] }),
  rooms: [["Ben", "Bas"], ["Eva"], ["Anna", "Daan"], ["Lisa"]],
  withWoman: { Ben: false, Bas: false, Eva: false, Anna: false, Daan: true, Lisa: false },
  withMan: { Ben: true, Bas: true, Eva: false, Anna: true, Daan: false, Lisa: false },
};

// Bord Tv: als T, maar Sanne (v) staat op [1,1] in plaats van Bas: A = {Ben (m), Sanne (v)}.
const boardTv: Board = {
  name: "Tv",
  puzzle: boardWith(L1, [
    person("Ben", "m", "suspect"),
    person("Sanne", "v", "suspect"),
    person("Eva", "v", "suspect"),
    person("Daan", "m", "suspect"),
    person("Lisa", "v", "suspect"),
    person("Anna", "v", "victim"),
  ]),
  solution: placed({ Ben: [0, 0], Sanne: [1, 1], Eva: [2, 3], Anna: [3, 4], Daan: [4, 5], Lisa: [5, 2] }),
  rooms: [["Ben", "Sanne"], ["Eva"], ["Anna", "Daan"], ["Lisa"]],
  withWoman: { Ben: true, Sanne: false, Eva: false, Anna: false, Daan: true, Lisa: false },
  withMan: { Ben: false, Sanne: true, Eva: false, Anna: true, Daan: false, Lisa: false },
};

// Bord Q: twee kamers, L (kolom 0 tot en met 3) en R (kolom 4 en 5).
// L = {Ben, Bas, Eva, Daan} (vier), R = {Lisa, Anna} (twee, met het slachtoffer).
const boardQ: Board = {
  name: "Q",
  puzzle: boardWith(Array.from({ length: 6 }, () => "LLLLRR"), STANDARD_PERSONS),
  solution: placed({ Ben: [0, 0], Bas: [1, 1], Eva: [2, 2], Daan: [3, 3], Lisa: [4, 4], Anna: [5, 5] }),
  rooms: [["Ben", "Bas", "Eva", "Daan"], ["Lisa", "Anna"]],
  withWoman: { Ben: true, Bas: true, Eva: false, Daan: true, Lisa: true, Anna: true },
  withMan: { Ben: true, Bas: true, Eva: true, Daan: true, Lisa: false, Anna: false },
};

const boards = [boardM, boardT, boardTv, boardQ];

const truth = (value: boolean): string => (value ? "waar" : "onwaar");

function roomMates(board: Board, name: string): string[] {
  const room = board.rooms.find((members) => members.includes(name));
  assert.ok(room, `${name} staat in een kamer van bord ${board.name}`);
  return room.filter((member) => member !== name);
}

const allNames = (board: Board): string[] => board.rooms.flat();

test("ALG: de borden M, T, Tv en Q kloppen met hun tekening: kamers, rijen en kolommen, en de kamer van het slachtoffer", () => {
  for (const board of boards) {
    for (const members of board.rooms) {
      const roomIds = new Set(
        members.map((name) => {
          const [r, c] = board.solution.placements[name] as Cell;
          return board.puzzle.roomGrid[r]?.[c];
        }),
      );
      assert.equal(roomIds.size, 1, `kamer van ${members.join(", ")} op bord ${board.name}`);
    }
    // Twee personen uit verschillende groepen staan in verschillende kamers.
    const roomIdOf = (name: string): string | undefined => {
      const [r, c] = board.solution.placements[name] as Cell;
      return board.puzzle.roomGrid[r]?.[c];
    };
    assert.equal(new Set(board.rooms.map((members) => roomIdOf(members[0] as string))).size, board.rooms.length, board.name);
    // R-PLACE-1/2: elke rij en elke kolom precies één keer.
    const cells = Object.values(board.solution.placements);
    assert.deepEqual(cells.map(([r]) => r).sort(), [0, 1, 2, 3, 4, 5], `rijen van ${board.name}`);
    assert.deepEqual(cells.map(([, c]) => c).sort(), [0, 1, 2, 3, 4, 5], `kolommen van ${board.name}`);
    // R-KILL-1: de kamer van het slachtoffer bevat precies twee personen.
    assert.equal(board.rooms.find((members) => members.includes("Anna"))?.length, 2, `bord ${board.name}`);
  }
});

// ---------------------------------------------------------------------------
// C-ALONE
// ---------------------------------------------------------------------------

const aloneExpectations: Array<[Board, string, boolean, string]> = [
  [boardT, "Lisa", true, "als enige in C staat"],
  [boardT, "Eva", true, "alleen staat, met het slachtoffer als diagonale buur in een andere kamer"],
  [boardT, "Ben", false, "met Bas in A staat"],
  [boardT, "Daan", false, "met het slachtoffer in D staat"],
  [boardT, "Anna", false, "als slachtoffer met Daan in D staat"],
  [boardM, "Ben", false, "met twee anderen in A staat"],
  [boardM, "Eva", false, "met Ben en Bas in A staat, ook al is Anna een diagonale buur in D"],
  [boardM, "Lisa", true, "als enige in C staat"],
  [boardQ, "Eva", false, "met drie anderen in L staat"],
  [boardQ, "Lisa", false, "met het slachtoffer in R staat"],
];

for (const [board, owner, expected, why] of aloneExpectations) {
  test(`C-ALONE: op bord ${board.name} is "was alleen" ${truth(expected)} voor ${owner}, die ${why}`, () => {
    assert.equal(holds({ type: "C-ALONE" }, owner, board.puzzle, board.solution), expected);
  });
  test(`R-CLUE-4: op bord ${board.name} is "was niet alleen" ${truth(!expected)} voor ${owner}, die ${why}`, () => {
    assert.equal(holds({ type: "C-ALONE", negated: true }, owner, board.puzzle, board.solution), !expected);
  });
}

test("C-ALONE: op elk bord is hij waar voor precies de personen die de enige van hun kamer zijn", () => {
  for (const board of boards) {
    for (const name of allNames(board)) {
      assert.equal(
        holds({ type: "C-ALONE" }, name, board.puzzle, board.solution),
        roomMates(board, name).length === 0,
        `${name} op bord ${board.name}`,
      );
    }
  }
});

// ---------------------------------------------------------------------------
// C-WITH en C-ALONE-WITH: elk geordend paar verschillende personen, op elk bord
// ---------------------------------------------------------------------------

test("C-WITH: waar voor precies de personen in dezelfde kamer, voor elk geordend paar op elk bord, ook als q het slachtoffer is", () => {
  let pairs = 0;
  for (const board of boards) {
    for (const p of allNames(board)) {
      for (const q of allNames(board).filter((name) => name !== p)) {
        pairs++;
        const expected = roomMates(board, p).includes(q);
        assert.equal(holds({ type: "C-WITH", person: q }, p, board.puzzle, board.solution), expected, `${p} met ${q} op bord ${board.name}`);
        assert.equal(
          holds({ type: "C-WITH", person: q, negated: true }, p, board.puzzle, board.solution),
          !expected,
          `${p} niet met ${q} op bord ${board.name}`,
        );
      }
    }
  }
  assert.equal(pairs, 4 * 30);
});

test("C-ALONE-WITH: waar voor precies de paren die samen de hele kamer vormen, voor elk geordend paar op elk bord, ook als q het slachtoffer is", () => {
  let truePairs = 0;
  for (const board of boards) {
    for (const p of allNames(board)) {
      for (const q of allNames(board).filter((name) => name !== p)) {
        const mates = roomMates(board, p);
        const expected = mates.length === 1 && mates[0] === q;
        truePairs += expected ? 1 : 0;
        assert.equal(holds({ type: "C-ALONE-WITH", person: q }, p, board.puzzle, board.solution), expected, `${p} alleen met ${q} op bord ${board.name}`);
        assert.equal(
          holds({ type: "C-ALONE-WITH", person: q, negated: true }, p, board.puzzle, board.solution),
          !expected,
          `${p} niet alleen met ${q} op bord ${board.name}`,
        );
      }
    }
  }
  // M: Anna-Daan (2 geordende paren). T en Tv: Ben-Bas resp. Ben-Sanne en Anna-Daan (4 elk). Q: Lisa-Anna (2).
  assert.equal(truePairs, 2 + 4 + 4 + 2);
});

const beslistabel: Array<[Board, string, string, boolean, boolean, string]> = [
  [boardT, "Ben", "Bas", true, true, "zelfde kamer, de kamer heeft 2 personen"],
  [boardM, "Ben", "Bas", true, false, "zelfde kamer, de kamer heeft 3 personen"],
  [boardQ, "Ben", "Bas", true, false, "zelfde kamer, de kamer heeft 4 personen"],
  [boardM, "Ben", "Eva", true, false, "zelfde kamer met drie personen, ook al staan ze niet naast elkaar"],
  [boardT, "Eva", "Bas", false, false, "verschillende kamers, Eva staat alleen"],
  [boardT, "Daan", "Bas", false, false, "verschillende kamers, de kamer van Daan heeft 2 personen"],
  [boardT, "Eva", "Daan", false, false, "verschillende kamers, Eva en Daan staan op één kolom afstand"],
  [boardT, "Eva", "Anna", false, false, "verschillende kamers, diagonale buren over de kamergrens"],
  [boardT, "Daan", "Anna", true, true, "q is het slachtoffer, de kamer heeft 2 personen"],
  [boardM, "Daan", "Anna", true, true, "q is het slachtoffer, de kamer heeft 2 personen"],
];

for (const [board, p, q, expectedWith, expectedAloneWith, why] of beslistabel) {
  test(`C-WITH en C-ALONE-WITH: op bord ${board.name} is ${p} samen met ${q} ${truth(expectedWith)} en alleen met ${q} ${truth(expectedAloneWith)} (${why})`, () => {
    assert.equal(holds({ type: "C-WITH", person: q }, p, board.puzzle, board.solution), expectedWith, "C-WITH");
    assert.equal(holds({ type: "C-ALONE-WITH", person: q }, p, board.puzzle, board.solution), expectedAloneWith, "C-ALONE-WITH");
    assert.equal(holds({ type: "C-WITH", person: q, negated: true }, p, board.puzzle, board.solution), !expectedWith, "C-WITH ontkend");
    assert.equal(
      holds({ type: "C-ALONE-WITH", person: q, negated: true }, p, board.puzzle, board.solution),
      !expectedAloneWith,
      "C-ALONE-WITH ontkend",
    );
  });
}

test("R-CLUE-4: 'was niet alleen met Bas' is waar in een kamer van drie en bij een andere kamer, en onwaar als ze alleen samen zijn", () => {
  // Bord M: Ben, Bas en Eva in A. "Niet alleen met Bas" is waar omdat de kamer er drie telt.
  assert.equal(holds({ type: "C-ALONE-WITH", person: "Bas", negated: true }, "Ben", boardM.puzzle, boardM.solution), true);
  // Bord T: Eva staat in een andere kamer dan Bas.
  assert.equal(holds({ type: "C-ALONE-WITH", person: "Bas", negated: true }, "Eva", boardT.puzzle, boardT.solution), true);
  // Bord T: Ben en Bas staan alleen samen, dus de ontkenning is onwaar.
  assert.equal(holds({ type: "C-ALONE-WITH", person: "Bas", negated: true }, "Ben", boardT.puzzle, boardT.solution), false);
});

// ---------------------------------------------------------------------------
// C-WITH-GENDER
// ---------------------------------------------------------------------------

for (const board of boards) {
  for (const name of allNames(board)) {
    for (const gender of ["v", "m"] as const) {
      const expected = (gender === "v" ? board.withWoman : board.withMan)[name] as boolean;
      const word = gender === "v" ? "vrouw" : "man";
      const others = roomMates(board, name).join(", ") || "niemand";
      test(`C-WITH-GENDER: op bord ${board.name} is "samen met een ${word}" ${truth(expected)} voor ${name} (anderen in de kamer: ${others})`, () => {
        assert.equal(holds({ type: "C-WITH-GENDER", gender }, name, board.puzzle, board.solution), expected);
      });
      test(`R-CLUE-4: op bord ${board.name} is "niet samen met een ${word}" ${truth(!expected)} voor ${name}`, () => {
        assert.equal(holds({ type: "C-WITH-GENDER", gender, negated: true }, name, board.puzzle, board.solution), !expected);
      });
    }
  }
}

test("ALG: de tabellen withWoman en withMan van de borden kloppen met de kamerindeling en de geslachten", () => {
  for (const board of boards) {
    const genderOf = new Map(board.puzzle.persons.map((p) => [p.name, p.gender]));
    for (const name of allNames(board)) {
      const genders = roomMates(board, name).map((mate) => genderOf.get(mate));
      assert.equal(genders.includes("v"), board.withWoman[name], `vrouw bij ${name} op ${board.name}`);
      assert.equal(genders.includes("m"), board.withMan[name], `man bij ${name} op ${board.name}`);
    }
  }
});

// ---------------------------------------------------------------------------
// C-DIR en C-OFFSET: handgemaakte cellen op een 6×6-bord, ook getransponeerd
// ---------------------------------------------------------------------------

const flat = boardFromMap(L1);

function twoPeople(p: Cell, q: Cell): Solution {
  return placed({ Tim: p, Anna: q });
}

const transpose = ([r, c]: Cell): Cell => [c, r];
const TRANSPOSED: Record<Direction, Direction> = { boven: "links", onder: "rechts", links: "boven", rechts: "onder" };

interface OffsetCase {
  p: Cell;
  q: Cell;
  direction: Direction;
  k: number;
  expected: boolean;
  why: string;
}

// Voor boven: rij(p) < rij(q) en rij(q) - rij(p) = k. Kolommen tellen niet mee (V3).
const offsetCases: OffsetCase[] = [
  { p: [1, 4], q: [3, 0], direction: "boven", k: 2, expected: true, why: "2 rijen boven, 4 kolommen ernaast" },
  { p: [1, 4], q: [3, 0], direction: "onder", k: 2, expected: false, why: "wel 2 rijen, maar boven" },
  { p: [3, 0], q: [1, 4], direction: "boven", k: 2, expected: false, why: "wel 2 rijen, maar onder" },
  { p: [3, 0], q: [1, 4], direction: "onder", k: 2, expected: true, why: "2 rijen onder, 4 kolommen ernaast" },
  { p: [2, 1], q: [3, 3], direction: "boven", k: 2, expected: false, why: "maar 1 rij boven" },
  { p: [2, 1], q: [3, 3], direction: "boven", k: 1, expected: true, why: "1 rij boven" },
  { p: [0, 5], q: [3, 1], direction: "boven", k: 2, expected: false, why: "3 rijen boven" },
  { p: [0, 5], q: [3, 1], direction: "boven", k: 3, expected: true, why: "3 rijen boven" },
  { p: [0, 5], q: [5, 0], direction: "boven", k: 5, expected: true, why: "k = N - 1: de hele hoogte" },
  { p: [0, 5], q: [5, 0], direction: "onder", k: 5, expected: false, why: "k = N - 1, maar boven" },
  { p: [5, 0], q: [0, 5], direction: "onder", k: 5, expected: true, why: "k = N - 1: de hele hoogte" },
  { p: [5, 0], q: [0, 5], direction: "onder", k: 4, expected: false, why: "5 rijen, niet 4" },
  // De vier regels uit de acceptatiecriteria van de story (rij p en rij Anna, k = 2, boven).
  { p: [1, 2], q: [3, 4], direction: "boven", k: 2, expected: true, why: "rij 1 en 3" },
  { p: [3, 2], q: [1, 4], direction: "boven", k: 2, expected: false, why: "rij 3 en 1" },
  { p: [2, 2], q: [3, 4], direction: "boven", k: 2, expected: false, why: "rij 2 en 3" },
  { p: [0, 2], q: [3, 4], direction: "boven", k: 2, expected: false, why: "rij 0 en 3" },
  // Dezelfde vier gespiegeld voor onder.
  { p: [3, 2], q: [1, 4], direction: "onder", k: 2, expected: true, why: "rij 3 en 1" },
  { p: [1, 2], q: [3, 4], direction: "onder", k: 2, expected: false, why: "rij 1 en 3" },
  { p: [2, 2], q: [1, 4], direction: "onder", k: 2, expected: false, why: "rij 2 en 1" },
  { p: [3, 2], q: [0, 4], direction: "onder", k: 2, expected: false, why: "rij 3 en 0" },
];

// Elke tabelregel ook getransponeerd: boven wordt links en onder wordt rechts, rijen worden kolommen.
const allOffsetCases: OffsetCase[] = [
  ...offsetCases,
  ...offsetCases.map((c) => ({ ...c, p: transpose(c.p), q: transpose(c.q), direction: TRANSPOSED[c.direction], why: `${c.why}, getransponeerd` })),
];

for (const { p, q, direction, k, expected, why } of allOffsetCases) {
  const clue: SuspectClue = { type: "C-OFFSET", direction, person: "Anna", k };
  const situation = `Tim [${p}] en Anna [${q}] (${why})`;
  test(`C-OFFSET: precies ${k} ${direction} Anna is ${truth(expected)} voor ${situation}`, () => {
    assert.equal(holds(clue, "Tim", flat, twoPeople(p, q)), expected);
  });
  test(`R-CLUE-4: niet precies ${k} ${direction} Anna is ${truth(!expected)} voor ${situation}`, () => {
    assert.equal(holds({ ...clue, negated: true }, "Tim", flat, twoPeople(p, q)), !expected);
  });
}

const dirCases: Array<{ p: Cell; q: Cell; direction: Direction; expected: boolean; why: string }> = [
  { p: [0, 5], q: [3, 0], direction: "boven", expected: true, why: "lagere rij, ook al staat p rechts van q" },
  { p: [4, 1], q: [3, 2], direction: "boven", expected: false, why: "p staat onder q, en direct links ernaast" },
  { p: [4, 1], q: [3, 2], direction: "onder", expected: true, why: "p staat onder q" },
  { p: [2, 0], q: [5, 4], direction: "links", expected: true, why: "lagere kolom, ook al staat p boven q" },
  { p: [2, 5], q: [5, 4], direction: "links", expected: false, why: "hogere kolom" },
  { p: [2, 5], q: [5, 4], direction: "rechts", expected: true, why: "hogere kolom" },
  { p: [0, 1], q: [1, 0], direction: "boven", expected: true, why: "diagonale buur: een rij boven" },
  { p: [0, 1], q: [1, 0], direction: "rechts", expected: true, why: "diagonale buur: een kolom rechts" },
  { p: [0, 1], q: [1, 0], direction: "links", expected: false, why: "diagonale buur: een kolom rechts" },
  { p: [0, 1], q: [1, 0], direction: "onder", expected: false, why: "diagonale buur: een rij boven" },
  // Dezelfde rij of kolom (geen geldige oplossing, maar de ontkenning is ¬P, R-CLUE-4).
  { p: [2, 0], q: [2, 4], direction: "boven", expected: false, why: "dezelfde rij" },
  { p: [2, 0], q: [2, 4], direction: "onder", expected: false, why: "dezelfde rij" },
  { p: [2, 0], q: [2, 4], direction: "links", expected: true, why: "dezelfde rij, kolom 0 < 4" },
  { p: [0, 3], q: [4, 3], direction: "links", expected: false, why: "dezelfde kolom" },
  { p: [0, 3], q: [4, 3], direction: "rechts", expected: false, why: "dezelfde kolom" },
  { p: [0, 3], q: [4, 3], direction: "boven", expected: true, why: "dezelfde kolom, rij 0 < 4" },
];

for (const { p, q, direction, expected, why } of dirCases) {
  const clue: SuspectClue = { type: "C-DIR", direction, person: "Anna" };
  test(`C-DIR: ${direction} Anna is ${truth(expected)} voor Tim [${p}] en Anna [${q}] (${why})`, () => {
    assert.equal(holds(clue, "Tim", flat, twoPeople(p, q)), expected);
  });
  test(`R-CLUE-4: niet ${direction} Anna is ${truth(!expected)} voor Tim [${p}] en Anna [${q}] (${why})`, () => {
    assert.equal(holds({ ...clue, negated: true }, "Tim", flat, twoPeople(p, q)), !expected);
  });
}

test("C-DIR en C-OFFSET: een verdachte op [1,0] met het slachtoffer op [4,3] staat boven en links van het slachtoffer, op 3 rijen en 3 kolommen", () => {
  const puzzle = boardM.puzzle;
  const solution = placed({ Ben: [1, 0], Anna: [4, 3] });
  assert.equal(puzzle.persons.find((p) => p.name === "Anna")?.role, "victim");
  const check = (clue: SuspectClue, expected: boolean): void => assert.equal(holds(clue, "Ben", puzzle, solution), expected, JSON.stringify(clue));
  check({ type: "C-DIR", direction: "boven", person: "Anna" }, true);
  check({ type: "C-DIR", direction: "onder", person: "Anna" }, false);
  check({ type: "C-DIR", direction: "links", person: "Anna" }, true);
  check({ type: "C-DIR", direction: "rechts", person: "Anna" }, false);
  check({ type: "C-OFFSET", direction: "boven", person: "Anna", k: 3 }, true);
  check({ type: "C-OFFSET", direction: "boven", person: "Anna", k: 2 }, false);
  check({ type: "C-OFFSET", direction: "onder", person: "Anna", k: 3 }, false);
  check({ type: "C-OFFSET", direction: "links", person: "Anna", k: 3 }, true);
  check({ type: "C-OFFSET", direction: "links", person: "Anna", k: 1 }, false);
  check({ type: "C-OFFSET", direction: "rechts", person: "Anna", k: 3 }, false);
});

test("C-DIR en C-OFFSET: de uitkomst hangt niet af van de kamers of van wie er verder staat: alleen de twee cellen tellen", () => {
  for (const board of boards) {
    const ben = board.solution.placements["Ben"] as Cell;
    const eva = board.solution.placements["Eva"] as Cell;
    const bare = placed({ Ben: ben, Eva: eva });
    for (const direction of DIRECTIONS) {
      const dir: SuspectClue = { type: "C-DIR", direction, person: "Eva" };
      const off: SuspectClue = { type: "C-OFFSET", direction, person: "Eva", k: 2 };
      assert.equal(holds(dir, "Ben", board.puzzle, board.solution), holds(dir, "Ben", flat, bare), `${direction} op ${board.name}`);
      assert.equal(holds(off, "Ben", board.puzzle, board.solution), holds(off, "Ben", flat, bare), `${direction} k=2 op ${board.name}`);
    }
  }
});

// ---------------------------------------------------------------------------
// Uitputtende controles op kleine rasters (R-PLACE-1 en R-PLACE-2: plaatsingen zijn permutaties)
// ---------------------------------------------------------------------------

function permutations(n: number): number[][] {
  if (n === 0) {
    return [[]];
  }
  return permutations(n - 1).flatMap((rest) => Array.from({ length: n }, (_, at) => [...rest.slice(0, at), n - 1, ...rest.slice(at)]));
}

/** Persoon i staat in rij i en kolom perm[i]. */
function permutationSolution(perm: number[]): Solution {
  return placed(Object.fromEntries(perm.map((col, row) => [`P${row}`, [row, col] as Cell])));
}

const DIRECTIONS: Direction[] = ["boven", "onder", "links", "rechts"];

/** Het orakel voor C-DIR, rechtstreeks uit §4.2: boven rij(p) < rij(q), onder rij(p) > rij(q), links kol(p) < kol(q), rechts kol(p) > kol(q). */
function expectedDir(direction: Direction, p: Cell, q: Cell): boolean {
  switch (direction) {
    case "boven":
      return p[0] < q[0];
    case "onder":
      return p[0] > q[0];
    case "links":
      return p[1] < q[1];
    case "rechts":
      return p[1] > q[1];
  }
}

/** Het orakel voor C-OFFSET, rechtstreeks uit §4.2: |rij(p) − rij(q)| = k met de juiste richting. */
function expectedOffset(direction: Direction, p: Cell, q: Cell, k: number): boolean {
  switch (direction) {
    case "boven":
      return p[0] < q[0] && q[0] - p[0] === k;
    case "onder":
      return p[0] > q[0] && p[0] - q[0] === k;
    case "links":
      return p[1] < q[1] && q[1] - p[1] === k;
    case "rechts":
      return p[1] > q[1] && p[1] - q[1] === k;
  }
}

for (const size of [4, 5]) {
  const board = boardFromMap(Array.from({ length: size }, () => "A".repeat(size)));
  const perms = permutations(size);

  test(`C-DIR: op een ${size}×${size}-raster klopt hij met §4.2 voor elke plaatsing, elk paar en elke richting; 'niet boven' is 'onder' en 'niet links' is 'rechts' (R-CLUE-4)`, () => {
    let evaluated = 0;
    let trues = 0;
    for (const perm of perms) {
      const solution = permutationSolution(perm);
      for (let i = 0; i < size; i++) {
        for (let j = 0; j < size; j++) {
          if (i === j) {
            continue;
          }
          const p = solution.placements[`P${i}`] as Cell;
          const q = solution.placements[`P${j}`] as Cell;
          for (const direction of DIRECTIONS) {
            const clue: SuspectClue = { type: "C-DIR", direction, person: `P${j}` };
            const expected = expectedDir(direction, p, q);
            evaluated++;
            trues += expected ? 1 : 0;
            assert.equal(holds(clue, `P${i}`, board, solution), expected, `${direction}: [${p}] en [${q}]`);
            assert.equal(holds({ ...clue, negated: true }, `P${i}`, board, solution), !expected, `niet ${direction}: [${p}] en [${q}]`);
          }
          // R-CLUE-4 met R-PLACE: in een geldige plaatsing is "niet boven" gelijk aan "onder", "niet links" aan "rechts".
          assert.equal(
            holds({ type: "C-DIR", direction: "boven", person: `P${j}`, negated: true }, `P${i}`, board, solution),
            holds({ type: "C-DIR", direction: "onder", person: `P${j}` }, `P${i}`, board, solution),
          );
          assert.equal(
            holds({ type: "C-DIR", direction: "links", person: `P${j}`, negated: true }, `P${i}`, board, solution),
            holds({ type: "C-DIR", direction: "rechts", person: `P${j}` }, `P${i}`, board, solution),
          );
        }
      }
    }
    assert.equal(evaluated, perms.length * size * (size - 1) * 4);
    assert.equal(trues * 2, evaluated, "precies de helft van de uitkomsten is waar");
  });

  test(`C-OFFSET: op een ${size}×${size}-raster klopt hij met §4.2 voor elke plaatsing, elk paar, elke richting en elke k van 1 tot en met N - 1, ook ontkend`, () => {
    let evaluated = 0;
    let trues = 0;
    for (const perm of perms) {
      const solution = permutationSolution(perm);
      for (let i = 0; i < size; i++) {
        for (let j = 0; j < size; j++) {
          if (i === j) {
            continue;
          }
          const p = solution.placements[`P${i}`] as Cell;
          const q = solution.placements[`P${j}`] as Cell;
          for (const direction of DIRECTIONS) {
            for (let k = 1; k <= size - 1; k++) {
              const clue: SuspectClue = { type: "C-OFFSET", direction, person: `P${j}`, k };
              const expected = expectedOffset(direction, p, q, k);
              evaluated++;
              trues += expected ? 1 : 0;
              assert.equal(holds(clue, `P${i}`, board, solution), expected, `${direction} ${k}: [${p}] en [${q}]`);
              assert.equal(holds({ ...clue, negated: true }, `P${i}`, board, solution), !expected, `niet ${direction} ${k}: [${p}] en [${q}]`);
            }
          }
        }
      }
    }
    assert.equal(evaluated, perms.length * size * (size - 1) * 4 * (size - 1));
    assert.ok(trues > 0 && trues < evaluated);
  });
}

// Twee plattegronden voor het uitputtende R-CLUE-4 en de kamerbezetting op 4×4.
const LAYOUTS: Array<[string, string[]]> = [
  ["blokken van 2×2", ["AABB", "AABB", "CCDD", "CCDD"]],
  ["ongelijke kamers", ["AAAA", "BBAA", "BBCC", "DDCC"]],
];
const PERSONS4: Person[] = [
  person("P0", "m", "suspect"),
  person("P1", "v", "suspect"),
  person("P2", "m", "suspect"),
  person("P3", "v", "victim"),
];

for (const [layoutName, map] of LAYOUTS) {
  const puzzle = boardWith(map, PERSONS4);

  function roomOf(solution: Solution, name: string): string {
    const [r, c] = solution.placements[name] as Cell;
    return map[r]?.[c] as string;
  }
  /** Het orakel voor de kamerbezetting: tel de personen per kamer uit de plattegrond, inclusief p zelf. */
  function peopleInRoomOf(solution: Solution, name: string): string[] {
    return PERSONS4.map((g) => g.name).filter((other) => roomOf(solution, other) === roomOf(solution, name));
  }

  test(`C-ALONE, C-WITH, C-ALONE-WITH, C-WITH-GENDER: op het 4×4-bord met ${layoutName} klopt elke clue met een telling van de personen per kamer, voor alle 24 plaatsingen`, () => {
    let checks = 0;
    const seen = new Set<string>();
    for (const perm of permutations(4)) {
      const solution = permutationSolution(perm);
      for (const { name: p } of PERSONS4) {
        const inRoom = peopleInRoomOf(solution, p);
        seen.add(`alone:${inRoom.length === 1}`);
        assert.equal(holds({ type: "C-ALONE" }, p, puzzle, solution), inRoom.length === 1, `C-ALONE ${p}`);
        for (const gender of ["m", "v"] as const) {
          const expected = PERSONS4.some((g) => g.name !== p && g.gender === gender && inRoom.includes(g.name));
          seen.add(`gender:${expected}`);
          assert.equal(holds({ type: "C-WITH-GENDER", gender }, p, puzzle, solution), expected, `C-WITH-GENDER ${gender} ${p}`);
        }
        for (const { name: q } of PERSONS4.filter((g) => g.name !== p)) {
          const withQ = inRoom.includes(q);
          const aloneWithQ = withQ && inRoom.length === 2;
          seen.add(`with:${withQ}`);
          seen.add(`alonewith:${aloneWithQ}`);
          assert.equal(holds({ type: "C-WITH", person: q }, p, puzzle, solution), withQ, `C-WITH ${p} ${q}`);
          assert.equal(holds({ type: "C-ALONE-WITH", person: q }, p, puzzle, solution), aloneWithQ, `C-ALONE-WITH ${p} ${q}`);
          checks++;
        }
      }
    }
    assert.equal(checks, 24 * 4 * 3);
    // Elke clue komt in deze verzameling zowel waar als onwaar voor.
    assert.equal(seen.size, 8, [...seen].join(", "));
  });

  test(`R-CLUE-4: op het 4×4-bord met ${layoutName} is de ontkende vorm van elke clue het omgekeerde, voor alle 24 plaatsingen, alle eigenaren en alle clue-typen`, () => {
    let checks = 0;
    for (const perm of permutations(4)) {
      const solution = permutationSolution(perm);
      for (const { name: p } of PERSONS4) {
        const clues: SuspectClue[] = [{ type: "C-ALONE" }, { type: "C-WITH-GENDER", gender: "m" }, { type: "C-WITH-GENDER", gender: "v" }];
        for (const { name: q } of PERSONS4.filter((g) => g.name !== p)) {
          clues.push({ type: "C-WITH", person: q }, { type: "C-ALONE-WITH", person: q });
          for (const direction of DIRECTIONS) {
            clues.push({ type: "C-DIR", direction, person: q });
            for (let k = 1; k <= 3; k++) {
              clues.push({ type: "C-OFFSET", direction, person: q, k });
            }
          }
        }
        for (const clue of clues) {
          checks++;
          const positive = holds(clue, p, puzzle, solution);
          assert.equal(holds({ ...clue, negated: true }, p, puzzle, solution), !positive, `${JSON.stringify(clue)} voor ${p}`);
          assert.equal(holds({ ...clue, negated: false }, p, puzzle, solution), positive, `${JSON.stringify(clue)} voor ${p}, negated: false`);
        }
      }
    }
    assert.equal(checks, 24 * 4 * (3 + 3 * (2 + 4 * 4)));
  });
}

// ---------------------------------------------------------------------------
// Algemene eigenschappen
// ---------------------------------------------------------------------------

function deepFreeze<T>(value: T): T {
  if (typeof value === "object" && value !== null && !Object.isFrozen(value)) {
    Object.freeze(value);
    Object.values(value).forEach(deepFreeze);
  }
  return value;
}

/** Elke clue over relaties en kamerbezetting, met elke gegeven persoon als partner, gewoon en ontkend. */
function relationClues(partners: readonly string[]): SuspectClue[] {
  const clues: SuspectClue[] = [{ type: "C-ALONE" }, { type: "C-WITH-GENDER", gender: "m" }, { type: "C-WITH-GENDER", gender: "v" }];
  for (const person of partners) {
    clues.push({ type: "C-WITH", person }, { type: "C-ALONE-WITH", person });
    for (const direction of DIRECTIONS) {
      clues.push({ type: "C-DIR", direction, person });
      for (const k of [1, 2, 3, 5]) {
        clues.push({ type: "C-OFFSET", direction, person, k });
      }
    }
  }
  return clues.flatMap((clue): SuspectClue[] => [clue, { ...clue, negated: true }]);
}

test("ALG: holds wijzigt de invoer niet bij clues over relaties en kamerbezetting: puzzel, oplossing en clue zijn diep bevroren", () => {
  for (const board of boards) {
    const puzzle = deepFreeze(structuredClone(board.puzzle));
    const solution = deepFreeze(structuredClone(board.solution));
    for (const owner of allNames(board)) {
      for (const clue of relationClues(allNames(board).filter((name) => name !== owner))) {
        holds(deepFreeze(structuredClone(clue)), owner, puzzle, solution);
      }
    }
    assert.deepEqual(puzzle, board.puzzle);
    assert.deepEqual(solution, board.solution);
  }
});

test("ALG: holds hangt niet af van de volgorde van de personen in de puzzel of van de sleutels van de oplossing", () => {
  for (const board of boards) {
    const reorderedPuzzle: Puzzle = { ...board.puzzle, persons: [...board.puzzle.persons].reverse() };
    const reorderedSolution = placed(Object.fromEntries(Object.entries(board.solution.placements).reverse()));
    assert.notDeepEqual(Object.keys(reorderedSolution.placements), Object.keys(board.solution.placements));
    for (const owner of allNames(board)) {
      for (const clue of relationClues(allNames(board).filter((name) => name !== owner))) {
        assert.equal(
          holds(clue, owner, reorderedPuzzle, reorderedSolution),
          holds(clue, owner, board.puzzle, board.solution),
          `${JSON.stringify(clue)} voor ${owner} op bord ${board.name}`,
        );
      }
    }
  }
});

test("ALG: holds geeft bij herhaling hetzelfde antwoord voor clues over relaties en kamerbezetting", () => {
  for (const board of boards) {
    for (const owner of allNames(board)) {
      for (const clue of relationClues(allNames(board).filter((name) => name !== owner))) {
        assert.equal(holds(clue, owner, board.puzzle, board.solution), holds(clue, owner, board.puzzle, board.solution));
      }
    }
  }
});

test("ALG: holds gooit een fout als de eigenaar van een relatieclue geen cel in de oplossing heeft", () => {
  for (const clue of relationClues(["Bas"])) {
    assert.throws(() => holds(clue, "Zoë", boardT.puzzle, boardT.solution), /Zoë/, JSON.stringify(clue));
  }
});
