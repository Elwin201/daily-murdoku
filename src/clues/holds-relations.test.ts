import { test } from "node:test";
import assert from "node:assert/strict";
import type { Direction, SuspectClue } from "../model/clue.js";
import type { Cell } from "../model/puzzle.js";
import { validateSolution, type Solution } from "../model/solution.js";
import { validatePuzzle } from "../model/validate-puzzle.js";
import { allCells } from "./board-fixture.js";
import { holds } from "./holds.js";
import { pairsSolution, relationCluesPuzzle, trioSolution } from "./relation-clues-fixture.js";

// De plattegrond en de twee oplossingen ("trio" en "paren") staan getekend in relation-clues-fixture.ts.
const puzzle = relationCluesPuzzle();
const trio = trioSolution();
const pairs = pairsSolution();

/** Een oplossing met alleen Tim (de eigenaar van de clue) en Anna: genoeg voor C-DIR en C-OFFSET, die de rest niet lezen. */
function timAndAnna(tim: Cell, anna: Cell): Solution {
  return { formatVersion: 1, placements: { Tim: tim, Anna: anna } };
}

test("ALG: de fixture voor de relatieclues is een geldige puzzel met twee geldige oplossingen", () => {
  assert.deepEqual(validatePuzzle(puzzle), []);
  assert.deepEqual(validateSolution(puzzle, trio), []);
  assert.deepEqual(validateSolution(puzzle, pairs), []);
});

// ---------------------------------------------------------------------------
// Waar en onwaar per clue-type (§4.2), en de ontkende vorm (R-CLUE-4)
// ---------------------------------------------------------------------------

interface Case {
  /** De clue in de gewone vorm. */
  clue: SuspectClue;
  /** De parameters van de clue zoals ze in de testnaam komen, bijvoorbeeld "Bas" of "boven Anna"; leeg als het type er geen heeft. */
  parameter: string;
  owner: string;
  /** Waar de persoon staat en met wie, bijvoorbeeld "als enige in de hal staat (trio)". */
  situation: string;
  solution: Solution;
  expected: boolean;
}

const withBas: SuspectClue = { type: "C-WITH", person: "Bas" };
const aloneWithBas: SuspectClue = { type: "C-ALONE-WITH", person: "Bas" };
const withWoman: SuspectClue = { type: "C-WITH-GENDER", gender: "v" };
const withMan: SuspectClue = { type: "C-WITH-GENDER", gender: "m" };

const roomCases: Case[] = [
  // C-ALONE: #personen in room(p) = 1
  { clue: { type: "C-ALONE" }, parameter: "", owner: "Lotte", situation: "als enige in de hal staat (trio)", solution: trio, expected: true },
  { clue: { type: "C-ALONE" }, parameter: "", owner: "Tim", situation: "met één verdachte, Bas, in de keuken staat (paren)", solution: pairs, expected: false },
  { clue: { type: "C-ALONE" }, parameter: "", owner: "Daan", situation: "met het slachtoffer in de serre staat (trio)", solution: trio, expected: false },
  { clue: { type: "C-ALONE" }, parameter: "", owner: "Tim", situation: "met twee verdachten in de keuken staat (trio)", solution: trio, expected: false },

  // C-WITH: room(p) = room(q), anderen mogen erbij zijn.
  // C-ALONE-WITH: room(p) = room(q) en #personen in room(p) = 2.
  // De beslistabel: zelfde kamer ja/nee, en het aantal personen in de kamer van p.
  { clue: withBas, parameter: "Bas", owner: "Tim", situation: "met Bas met z'n tweeën in de keuken staat (paren)", solution: pairs, expected: true },
  { clue: aloneWithBas, parameter: "Bas", owner: "Tim", situation: "met Bas met z'n tweeën in de keuken staat (paren)", solution: pairs, expected: true },
  { clue: withBas, parameter: "Bas", owner: "Tim", situation: "met Bas en Anna met z'n drieën in de keuken staat (trio)", solution: trio, expected: true },
  { clue: aloneWithBas, parameter: "Bas", owner: "Tim", situation: "met Bas en Anna met z'n drieën in de keuken staat (trio)", solution: trio, expected: false },
  { clue: withBas, parameter: "Bas", owner: "Lotte", situation: "als enige in de hal staat, met Bas in de keuken (trio)", solution: trio, expected: false },
  { clue: aloneWithBas, parameter: "Bas", owner: "Lotte", situation: "als enige in de hal staat, met Bas in de keuken (trio)", solution: trio, expected: false },
  { clue: withBas, parameter: "Bas", owner: "Anna", situation: "met z'n tweeën met Daan in de bar staat, met Bas in de keuken (paren)", solution: pairs, expected: false },
  { clue: aloneWithBas, parameter: "Bas", owner: "Anna", situation: "met z'n tweeën met Daan in de bar staat, met Bas in de keuken (paren)", solution: pairs, expected: false },
  { clue: withBas, parameter: "Bas", owner: "Daan", situation: "met z'n tweeën met het slachtoffer in de serre staat, met Bas in de keuken (trio)", solution: trio, expected: false },
  { clue: aloneWithBas, parameter: "Bas", owner: "Daan", situation: "met z'n tweeën met het slachtoffer in de serre staat, met Bas in de keuken (trio)", solution: trio, expected: false },

  // C-WITH-GENDER: ∃ q ≠ p met room(q) = room(p) en geslacht(q) = g. Het slachtoffer telt mee.
  { clue: withWoman, parameter: "v", owner: "Tim", situation: "een man is en met een vrouw (Anna) en een man (Bas) in één kamer staat (trio)", solution: trio, expected: true },
  { clue: withWoman, parameter: "v", owner: "Daan", situation: "een man is en alleen met het slachtoffer (v) staat (trio)", solution: trio, expected: true },
  { clue: withWoman, parameter: "v", owner: "Tim", situation: "een man is en alleen met een man (Bas) staat (paren)", solution: pairs, expected: false },
  { clue: withWoman, parameter: "v", owner: "Anna", situation: "zelf een vrouw is en alleen met een man (Daan) staat (paren)", solution: pairs, expected: false },
  { clue: withWoman, parameter: "v", owner: "Lotte", situation: "een vrouw is en alleen staat (trio)", solution: trio, expected: false },
  { clue: withMan, parameter: "m", owner: "Anna", situation: "een vrouw is en alleen met een man (Daan) staat (paren)", solution: pairs, expected: true },
  { clue: withMan, parameter: "m", owner: "Tim", situation: "een man is en alleen met een andere man (Bas) staat (paren)", solution: pairs, expected: true },
  { clue: withMan, parameter: "m", owner: "Daan", situation: "zelf een man is en alleen met het slachtoffer (v) staat (trio)", solution: trio, expected: false },
  { clue: withMan, parameter: "m", owner: "Lotte", situation: "een vrouw is en alleen met het slachtoffer (v) staat (paren)", solution: pairs, expected: false },
];

// C-DIR: boven is rij(p) < rij(q), onder rij(p) > rij(q), links kol(p) < kol(q), rechts
// kol(p) > kol(q). De andere coördinaat maakt niet uit (besluit V3).
const dirCases: Array<{ tim: Cell; anna: Cell; direction: Direction; expected: boolean }> = [
  { tim: [0, 5], anna: [3, 0], direction: "boven", expected: true }, // hogere rij, ook al staat Tim rechts van Anna
  { tim: [4, 1], anna: [3, 2], direction: "boven", expected: false },
  { tim: [4, 1], anna: [3, 2], direction: "onder", expected: true },
  { tim: [0, 5], anna: [3, 0], direction: "onder", expected: false },
  { tim: [2, 0], anna: [5, 4], direction: "links", expected: true }, // lagere kolom, ook al staat Tim boven Anna
  { tim: [2, 5], anna: [5, 4], direction: "links", expected: false },
  { tim: [2, 5], anna: [5, 4], direction: "rechts", expected: true },
  { tim: [2, 0], anna: [5, 4], direction: "rechts", expected: false },
];

// C-OFFSET met k = 2: precies 2 rijen of kolommen, in de juiste richting. Bij boven en
// onder liggen de kolommen 4 uit elkaar, bij links en rechts de rijen: die tellen niet mee.
const offsetCases: Array<{ tim: Cell; anna: Cell; direction: Direction; expected: boolean; distance: string }> = [
  { tim: [1, 4], anna: [3, 0], direction: "boven", expected: true, distance: "2 rijen boven" },
  { tim: [3, 4], anna: [1, 0], direction: "boven", expected: false, distance: "2 rijen onder" },
  { tim: [2, 4], anna: [3, 0], direction: "boven", expected: false, distance: "1 rij boven" },
  { tim: [0, 4], anna: [3, 0], direction: "boven", expected: false, distance: "3 rijen boven" },

  { tim: [3, 0], anna: [1, 4], direction: "onder", expected: true, distance: "2 rijen onder" },
  { tim: [1, 0], anna: [3, 4], direction: "onder", expected: false, distance: "2 rijen boven" },
  { tim: [3, 0], anna: [2, 4], direction: "onder", expected: false, distance: "1 rij onder" },
  { tim: [3, 0], anna: [0, 4], direction: "onder", expected: false, distance: "3 rijen onder" },

  { tim: [4, 1], anna: [0, 3], direction: "links", expected: true, distance: "2 kolommen links" },
  { tim: [4, 3], anna: [0, 1], direction: "links", expected: false, distance: "2 kolommen rechts" },
  { tim: [4, 2], anna: [0, 3], direction: "links", expected: false, distance: "1 kolom links" },
  { tim: [4, 0], anna: [0, 3], direction: "links", expected: false, distance: "3 kolommen links" },

  { tim: [0, 3], anna: [4, 1], direction: "rechts", expected: true, distance: "2 kolommen rechts" },
  { tim: [0, 1], anna: [4, 3], direction: "rechts", expected: false, distance: "2 kolommen links" },
  { tim: [0, 3], anna: [4, 2], direction: "rechts", expected: false, distance: "1 kolom rechts" },
  { tim: [0, 3], anna: [4, 0], direction: "rechts", expected: false, distance: "3 kolommen rechts" },
];

const cases: Case[] = [
  ...roomCases,
  ...dirCases.map(({ tim, anna, direction, expected }): Case => ({
    clue: { type: "C-DIR", direction, person: "Anna" },
    parameter: `${direction} Anna`,
    owner: "Tim",
    situation: `op [${tim}] staat, met Anna op [${anna}]`,
    solution: timAndAnna(tim, anna),
    expected,
  })),
  ...offsetCases.map(({ tim, anna, direction, expected, distance }): Case => ({
    clue: { type: "C-OFFSET", direction, person: "Anna", k: 2 },
    parameter: `precies 2 ${direction} Anna`,
    owner: "Tim",
    situation: `op [${tim}] staat, met Anna op [${anna}] (${distance})`,
    solution: timAndAnna(tim, anna),
    expected,
  })),
];

const truth = (value: boolean): string => (value ? "waar" : "onwaar");

for (const { clue, parameter, owner, situation, solution, expected } of cases) {
  const who = `voor ${owner}, die ${situation}`;

  test(`${clue.type}: ${parameter === "" ? "de clue" : parameter} is ${truth(expected)} ${who}`, () => {
    assert.equal(holds(clue, owner, puzzle, solution), expected);
  });

  test(`R-CLUE-4: ${`${clue.type} ${parameter}`.trim()} ontkend is ${truth(!expected)} ${who}`, () => {
    assert.equal(holds({ ...clue, negated: true }, owner, puzzle, solution), !expected);
  });
}

test("R-CLUE-4: negated: false is de gewone vorm, voor elke regel uit de tabel", () => {
  for (const { clue, owner, solution, expected } of cases) {
    assert.equal(holds({ ...clue, negated: false }, owner, puzzle, solution), expected, `${clue.type} voor ${owner}`);
  }
});

// ---------------------------------------------------------------------------
// C-OFFSET met een andere k dan 2
// ---------------------------------------------------------------------------

test("C-OFFSET: k = 1 is waar voor de rij of kolom direct ernaast, k = N - 1 voor de overkant van het raster", () => {
  const offset = (direction: Direction, k: number): SuspectClue => ({ type: "C-OFFSET", direction, person: "Anna", k });
  // Tim [2,3] en Anna [3,0]: 1 rij boven, 3 kolommen rechts.
  const near = timAndAnna([2, 3], [3, 0]);
  assert.equal(holds(offset("boven", 1), "Tim", puzzle, near), true);
  assert.equal(holds(offset("rechts", 1), "Tim", puzzle, near), false);
  assert.equal(holds(offset("rechts", 3), "Tim", puzzle, near), true);
  // Tim [5,0] en Anna [0,5]: 5 rijen onder, 5 kolommen links.
  const far = timAndAnna([5, 0], [0, 5]);
  assert.equal(holds(offset("onder", 5), "Tim", puzzle, far), true);
  assert.equal(holds(offset("links", 5), "Tim", puzzle, far), true);
  assert.equal(holds(offset("boven", 5), "Tim", puzzle, far), false);
  assert.equal(holds(offset("onder", 4), "Tim", puzzle, far), false);
});

// ---------------------------------------------------------------------------
// §4.2: C-DIR en C-OFFSET mogen het slachtoffer noemen
// ---------------------------------------------------------------------------

test("C-DIR: een verdachte in rij 1 staat boven het slachtoffer in rij 4", () => {
  // Paren: Tim [1,1] en Iris [4,0].
  assert.equal(puzzle.persons.find((person) => person.name === "Iris")?.role, "victim");
  assert.equal(puzzle.persons.find((person) => person.name === "Tim")?.role, "suspect");
  assert.equal(holds({ type: "C-DIR", direction: "boven", person: "Iris" }, "Tim", puzzle, pairs), true);
  assert.equal(holds({ type: "C-DIR", direction: "onder", person: "Iris" }, "Tim", puzzle, pairs), false);
});

test("C-OFFSET: een verdachte in rij 1 staat precies 3 rijen boven het slachtoffer in rij 4", () => {
  assert.equal(holds({ type: "C-OFFSET", direction: "boven", person: "Iris", k: 3 }, "Tim", puzzle, pairs), true);
  assert.equal(holds({ type: "C-OFFSET", direction: "boven", person: "Iris", k: 2 }, "Tim", puzzle, pairs), false);
  assert.equal(holds({ type: "C-OFFSET", direction: "onder", person: "Iris", k: 3 }, "Tim", puzzle, pairs), false);
});

// ---------------------------------------------------------------------------
// R-CLUE-4: de genoemde gevolgen van de ontkende vorm
// ---------------------------------------------------------------------------

test("R-CLUE-4: 'was niet samen met een vrouw' is waar voor wie alleen staat", () => {
  // Trio: Lotte staat als enige in de hal.
  assert.equal(holds({ type: "C-WITH-GENDER", gender: "v", negated: true }, "Lotte", puzzle, trio), true);
});

test("R-CLUE-4: 'was niet alleen met Bas' is waar als p en Bas in verschillende kamers staan", () => {
  // Trio: Lotte staat in de hal, Daan in de serre en Bas in de keuken.
  assert.equal(holds({ type: "C-ALONE-WITH", person: "Bas", negated: true }, "Lotte", puzzle, trio), true);
  assert.equal(holds({ type: "C-ALONE-WITH", person: "Bas", negated: true }, "Daan", puzzle, trio), true);
});

const OPPOSITES: Array<[Direction, Direction]> = [
  ["boven", "onder"],
  ["onder", "boven"],
  ["links", "rechts"],
  ["rechts", "links"],
];

test("R-CLUE-4: 'niet boven q' is 'onder q' en 'niet links van q' is 'rechts van q', voor elk paar personen in beide oplossingen", () => {
  for (const solution of [trio, pairs]) {
    const names = Object.keys(solution.placements);
    for (const p of names) {
      for (const q of names.filter((name) => name !== p)) {
        for (const [direction, opposite] of OPPOSITES) {
          assert.equal(
            holds({ type: "C-DIR", direction, person: q, negated: true }, p, puzzle, solution),
            holds({ type: "C-DIR", direction: opposite, person: q }, p, puzzle, solution),
            `niet ${direction} tegenover ${opposite}, voor ${p} en ${q}`,
          );
        }
      }
    }
  }
});

test("R-CLUE-4: 'niet boven' is 'onder' en 'niet links' is 'rechts' voor elk paar cellen in verschillende rijen en kolommen (R-PLACE-1, R-PLACE-2)", () => {
  let cellPairs = 0;
  for (const tim of allCells(6)) {
    for (const anna of allCells(6)) {
      if (tim[0] === anna[0] || tim[1] === anna[1]) {
        continue;
      }
      cellPairs++;
      const solution = timAndAnna(tim, anna);
      for (const [direction, opposite] of OPPOSITES) {
        assert.equal(
          holds({ type: "C-DIR", direction, person: "Anna", negated: true }, "Tim", puzzle, solution),
          holds({ type: "C-DIR", direction: opposite, person: "Anna" }, "Tim", puzzle, solution),
          `niet ${direction} tegenover ${opposite}, Tim [${tim}] en Anna [${anna}]`,
        );
      }
    }
  }
  assert.equal(cellPairs, 36 * 25);
});

test("R-CLUE-4: 'niet boven' is de negatie van 'boven', niet 'onder': in dezelfde rij is alleen 'niet boven' waar", () => {
  // Dezelfde rij komt in een geldige oplossing niet voor (R-PLACE-1). Juist daardoor is te
  // zien dat de ontkende vorm ¬P is, en dat "niet boven = onder" pas uit R-PLACE-1 volgt.
  const sameRow = timAndAnna([2, 0], [2, 5]);
  assert.equal(holds({ type: "C-DIR", direction: "boven", person: "Anna" }, "Tim", puzzle, sameRow), false);
  assert.equal(holds({ type: "C-DIR", direction: "onder", person: "Anna" }, "Tim", puzzle, sameRow), false);
  assert.equal(holds({ type: "C-DIR", direction: "boven", person: "Anna", negated: true }, "Tim", puzzle, sameRow), true);
});

// ---------------------------------------------------------------------------
// R-CLUE-1 op de fixture, en algemene eigenschappen
// ---------------------------------------------------------------------------

test("R-CLUE-1: de clues van de verdachten in de fixture zijn waar in de oplossing trio, en ontkend onwaar", () => {
  let checked = 0;
  for (const person of puzzle.persons) {
    for (const clue of person.clues) {
      if (clue.type === "R-KILL-1") {
        continue;
      }
      checked++;
      const label = `${clue.type} van ${person.name}`;
      assert.equal(holds(clue, person.name, puzzle, trio), true, label);
      assert.equal(holds({ ...clue, negated: clue.negated !== true }, person.name, puzzle, trio), false, `${label}, omgedraaid`);
    }
  }
  assert.equal(checked, 6);
});

test("ALG: holds wijzigt de clue, de puzzel en de oplossing niet bij een relatieclue", () => {
  const usedPuzzle = relationCluesPuzzle();
  for (const { clue, owner, solution } of cases) {
    const negated: SuspectClue = { ...clue, negated: true };
    const copies = structuredClone([clue, negated, solution]);
    holds(clue, owner, usedPuzzle, solution);
    holds(negated, owner, usedPuzzle, solution);
    assert.deepEqual([clue, negated, solution], copies);
  }
  assert.deepEqual(usedPuzzle, relationCluesPuzzle());
  assert.deepEqual(trio, trioSolution());
  assert.deepEqual(pairs, pairsSolution());
});

test("ALG: holds gooit een fout als de genoemde persoon geen cel in de oplossing heeft", () => {
  const unknown: SuspectClue[] = [
    { type: "C-WITH", person: "Zoë" },
    { type: "C-ALONE-WITH", person: "Zoë" },
    { type: "C-DIR", direction: "boven", person: "Zoë" },
    { type: "C-OFFSET", direction: "links", person: "Zoë", k: 1 },
  ];
  for (const clue of unknown) {
    assert.throws(() => holds(clue, "Tim", puzzle, trio), /Zoë/, clue.type);
    assert.throws(() => holds({ ...clue, negated: true }, "Tim", puzzle, trio), /Zoë/, `${clue.type} ontkend`);
  }
});

test("ALG: holds gooit een fout als een clue over de kamerbezetting een persoon van de puzzel zonder cel tegenkomt", () => {
  // Wie er in een kamer staan, is alleen te tellen als iedereen een cel heeft.
  const onlyTim: Solution = { formatVersion: 1, placements: { Tim: [0, 2] } };
  assert.throws(() => holds({ type: "C-ALONE" }, "Tim", puzzle, onlyTim), /geen cel/);
  assert.throws(() => holds({ type: "C-WITH-GENDER", gender: "v", negated: true }, "Tim", puzzle, onlyTim), /geen cel/);
});
