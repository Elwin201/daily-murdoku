import { test } from "node:test";
import assert from "node:assert/strict";
import { OBJECT_CATALOG, type ObjectType } from "../model/catalog.js";
import type { Cell, Puzzle } from "../model/puzzle.js";
import { validatePuzzle } from "../model/validate-puzzle.js";
import { puzzleFromMap, suspect, victim } from "../verifier/small-puzzles-fixture.js";
import { solve } from "./solve.js";

/*
 * De deductie-solver (spec §6.2) op kleine puzzels waarvan de uitkomst met de hand is
 * uitgewerkt, los van de solver, uitkomsten.json en het orakel in solve-stappenlog.test.ts.
 * Elke puzzel heeft een redenering bij de verwachting.
 */

const BLOCKING: ObjectType[] = [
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
];
const OCCUPIABLE: ObjectType[] = ["chair", "armchair", "sofa", "stool", "bed", "rug", "puddle"];

/** 3×3 met één object van `type` op [1,1]; de clues doen er hier niet toe, want k is 0. */
function withObject(type: ObjectType, cells: Cell[] = [[1, 1]]): Puzzle {
  return puzzleFromMap(
    ["KKB", "KKB", "HHH"],
    [suspect("Anna", "v", [{ type: "C-ROW", k: 0 }]), suspect("Bas", "m", [{ type: "C-ROW", k: 1 }]), victim("Iris", "v")],
    [],
    [{ type, cells }],
  );
}

test("R-OBJ-1: de lijst blokkerende en bezetbare typen van deze tests is de catalogus (R-OBJ-CAT)", () => {
  assert.deepEqual([...BLOCKING, ...OCCUPIABLE].sort(), Object.keys(OBJECT_CATALOG).sort());
  assert.equal(BLOCKING.length, 11);
  assert.equal(OCCUPIABLE.length, 7);
});

for (const type of [...BLOCKING, ...OCCUPIABLE]) {
  const blocking = BLOCKING.includes(type);
  test(`R-OBJ-1: ${type} is ${blocking ? "blokkerend: zijn cel valt vooraf weg" : "bezetbaar: zijn cel blijft mogelijk"} (L-1, R-OBJ-2)`, () => {
    const result = solve(withObject(type), 0);
    const expected: Cell[] = [
      [0, 0],
      [0, 1],
      [0, 2],
      [1, 0],
      ...(blocking ? [] : [[1, 1] as Cell]),
      [1, 2],
      [2, 0],
      [2, 1],
      [2, 2],
    ];
    assert.deepEqual(result.candidates, [expected, expected, expected]);
    assert.deepEqual(result.steps, []);
  });
}

test("L-1: een blokkerend object van twee cellen sluit allebei zijn cellen uit, een bezetbaar object van twee cellen geen van beide", () => {
  const two: Cell[] = [
    [1, 0],
    [1, 1],
  ];
  const withTable = solve(withObject("table", two), 0).candidates[0]!;
  assert.deepEqual(withTable, [
    [0, 0],
    [0, 1],
    [0, 2],
    [1, 2],
    [2, 0],
    [2, 1],
    [2, 2],
  ]);
  assert.equal(solve(withObject("sofa", two), 0).candidates[0]!.length, 9);
});

/*
 * E1: 2×2, een tafel op [1,0] en [1,1]. Anna en Iris kunnen alleen nog [0,0] of [0,1] staan.
 *
 *        c0 c1
 *   r0    K  K
 *   r1    B* B*       * = tafel
 *
 * Zonder clues (k = 0): in rij 0 liggen al Anna's mogelijke cellen en ook al die van Iris.
 * "Liggen alle mogelijke cellen van een persoon in rij r, dan valt rij r af voor alle
 * anderen": rij 0 valt af voor Iris én voor Anna. Een stap met rij 0 streept dus alle vier
 * de cellen weg, en daarna is er niets meer te strepen (L-5, L-10).
 */
test("L-5: E1: twee personen die alleen nog dezelfde rij kunnen staan strepen elkaar in één rijstap helemaal weg", () => {
  const puzzle = puzzleFromMap(
    ["KK", "BB"],
    [suspect("Anna", "v", [{ type: "C-ROW", k: 0 }]), victim("Iris", "v")],
    [],
    [{ type: "table", cells: [[1, 0], [1, 1]] }],
  );
  for (const k of [0, 1, 2]) {
    const result = solve(puzzle, k);
    assert.equal(result.solved, false, `k = ${k}`);
    assert.deepEqual(result.candidates, [[], []], `k = ${k}`);
    assert.deepEqual(
      result.steps.slice(0, 1),
      [
        {
          kind: "row",
          index: 0,
          struck: [
            { person: "Anna", cells: [[0, 0], [0, 1]] },
            { person: "Iris", cells: [[0, 0], [0, 1]] },
          ],
        },
      ],
      `k = ${k}`,
    );
    // Daarna is niemand nog iets kwijt te raken: de log heeft precies deze ene stap.
    assert.equal(result.steps.length, 1, `k = ${k}`);
  }
});

/* E2: E1 gedraaid: de tafel staat in kolom 1, dus de kolomstap met kolom 0 doet hetzelfde. */
test("L-5: E2: hetzelfde met kolommen: twee personen die alleen nog dezelfde kolom kunnen staan strepen elkaar in één kolomstap weg", () => {
  const puzzle = puzzleFromMap(
    ["KB", "KB"],
    [suspect("Anna", "v", [{ type: "C-COL", k: 0 }]), victim("Iris", "v")],
    [],
    [{ type: "table", cells: [[0, 1], [1, 1]] }],
  );
  const result = solve(puzzle, 0);
  assert.equal(result.solved, false);
  assert.deepEqual(result.candidates, [[], []]);
  assert.deepEqual(result.steps, [
    {
      kind: "column",
      index: 0,
      struck: [
        { person: "Anna", cells: [[0, 0], [1, 0]] },
        { person: "Iris", cells: [[0, 0], [1, 0]] },
      ],
    },
  ]);
});

/*
 * E3: 3×3 met drie tafels in rij 0. Niemand kan nog in rij 0 staan, dus voor elke persoon
 * geldt "geen ander dan hij kan nog in rij 0 staan" en vallen zijn cellen buiten rij 0 weg:
 * iedereen verliest alles (L-5; een rij zonder bezetbare cel is onoplosbaar, R-PLACE-1).
 */
test("L-5: E3: een rij waar niemand meer kan staan laat in één rijstap iedereen al zijn cellen verliezen", () => {
  const puzzle = puzzleFromMap(
    ["KKK", "BBB", "BBB"],
    [suspect("Anna", "v", [{ type: "C-ROW", k: 1 }]), suspect("Bas", "m", [{ type: "C-ROW", k: 2 }]), victim("Iris", "v")],
    [],
    [
      { type: "table", cells: [[0, 0]] },
      { type: "table", cells: [[0, 1]] },
      { type: "table", cells: [[0, 2]] },
    ],
  );
  const rest: Cell[] = [
    [1, 0],
    [1, 1],
    [1, 2],
    [2, 0],
    [2, 1],
    [2, 2],
  ];
  const result = solve(puzzle, 0);
  assert.equal(result.solved, false);
  assert.deepEqual(result.candidates, [[], [], []]);
  assert.deepEqual(result.steps, [
    {
      kind: "row",
      index: 0,
      struck: [
        { person: "Anna", cells: rest },
        { person: "Bas", cells: rest },
        { person: "Iris", cells: rest },
      ],
    },
  ]);
});

/*
 * E4: een rij- en een kolomstap na een stap met één clue, en daarna de moordregel. 3×3, tafels op [0,1] en [0,2]:
 *
 *        c0 c1 c2
 *   r0    K  K* K*     rij 0 en 1: keuken, rij 2: hal
 *   r1    K  K  K
 *   r2    H  H  H
 *
 * Anna "stond in de bovenste rij", Bas "stond niet in de bovenste rij", Iris is het
 * slachtoffer. Met k = 1:
 * 1. Rij- en kolomstappen doen nog niets: elke persoon heeft nog 7 cellen.
 * 2. Eén clue, die van Anna: ze staat in rij 0 en daar is alleen [0,0] bezetbaar. Anna verliest
 *    de 6 cellen in rij 1 en 2.
 * 3. Rij 0: alle cellen van Anna liggen nu in rij 0, dus rij 0 valt af voor Bas en Iris: ze
 *    verliezen [0,0].
 * 4. Kolom 0: Anna's enige cel [0,0] ligt in kolom 0, dus kolom 0 valt af voor Bas en Iris: [1,0] en [2,0].
 * 5. Bas' clue ("niet in de bovenste rij") streept niets meer. De moordregel R-KILL-1 noemt alleen
 *    Iris, maar telt wel wie er in haar kamer staat: Anna staat in de keuken. Staat Bas in de
 *    keuken ([1,1] of [1,2]), dan heeft Iris in de keuken 3 personen en in de hal alleen zichzelf:
 *    nergens precies 2. Bas verliest [1,1] en [1,2].
 * 6. Rij 1: alleen Iris heeft er nog cellen ([1,1] en [1,2]), dus ze verliest haar cellen buiten
 *    rij 1: [2,1] en [2,2].
 * 7. Verder niets: Iris houdt [1,1] en [1,2] en Bas [2,1] en [2,2]. Elke kolom en rij blijft
 *    door twee personen te bereiken, en de moordregel is waar met Anna en Iris in de keuken en
 *    Bas in de hal.
 */
test("L-8: E4: een clue-stap met één clue, dan een rijstap en dan een kolomstap, en geen stap met meer clues dan k", () => {
  const puzzle = puzzleFromMap(
    ["KKK", "KKK", "HHH"],
    [
      suspect("Anna", "v", [{ type: "C-ROW", k: 0 }]),
      suspect("Bas", "m", [{ type: "C-ROW", k: 0, negated: true }]),
      victim("Iris", "v"),
    ],
    [],
    [
      { type: "table", cells: [[0, 1]] },
      { type: "table", cells: [[0, 2]] },
    ],
  );
  const result = solve(puzzle, 1);
  assert.deepEqual(result.steps, [
    {
      kind: "clues",
      clues: [{ scope: "person", person: "Anna", index: 0 }],
      struck: [
        {
          person: "Anna",
          cells: [
            [1, 0],
            [1, 1],
            [1, 2],
            [2, 0],
            [2, 1],
            [2, 2],
          ],
        },
      ],
    },
    {
      kind: "row",
      index: 0,
      struck: [
        { person: "Bas", cells: [[0, 0]] },
        { person: "Iris", cells: [[0, 0]] },
      ],
    },
    {
      kind: "column",
      index: 0,
      struck: [
        {
          person: "Bas",
          cells: [
            [1, 0],
            [2, 0],
          ],
        },
        {
          person: "Iris",
          cells: [
            [1, 0],
            [2, 0],
          ],
        },
      ],
    },
    {
      kind: "clues",
      clues: [{ scope: "person", person: "Iris", index: 0 }],
      struck: [
        {
          person: "Bas",
          cells: [
            [1, 1],
            [1, 2],
          ],
        },
      ],
    },
    {
      kind: "row",
      index: 1,
      struck: [
        {
          person: "Iris",
          cells: [
            [2, 1],
            [2, 2],
          ],
        },
      ],
    },
  ]);
  assert.equal(result.solved, false);
  assert.deepEqual(result.candidates, [
    [[0, 0]],
    [
      [2, 1],
      [2, 2],
    ],
    [
      [1, 1],
      [1, 2],
    ],
  ]);
  // Met k = 0 is er geen clue-stap, en dus ook geen rij of kolom die iets doet.
  const zero = solve(puzzle, 0);
  assert.deepEqual(zero.steps, []);
  assert.equal(zero.candidates[0]!.length, 7);
});

/*
 * E5: een persoon zonder mogelijke cellen, naast iemand die er nog wel heeft (besluit V49).
 * 3×3, de bar is [1,1] en [1,2]:
 *
 *        c0 c1 c2
 *   r0    K  K  K
 *   r1    K  B  B
 *   r2    K  K  K
 *
 * Anna "was in de Keuken" en "was alleen", Bas "stond niet in de bovenste rij" (zijn clue komt
 * niet aan bod), Iris is het slachtoffer. Met k = 1:
 * 1. Rij- en kolomstappen doen nog niets: iedereen heeft alle 9 cellen.
 * 2. Anna's eerste clue: ze verliest de bar, [1,1] en [1,2]. Daarna doet geen rij of kolom
 *    iets: in elke rij en kolom kan iedereen nog staan, en niemand zit vast in één rij of kolom.
 * 3. Anna's tweede clue ("was alleen") noemt alleen Anna, maar telt wie er in haar kamer staat.
 *    Anna staat in de keuken, dus Bas en Iris staan daar niet: ze verliezen elk de 7 cellen van
 *    de keuken en houden [1,1] en [1,2]. Anna verliest niets: op elke keukencel kan ze alleen zijn.
 * 4. Rij 0: geen ander dan Anna kan er nog staan, dus Anna verliest haar cellen buiten rij 0:
 *    [1,0], [2,0], [2,1] en [2,2].
 * 5. Rij 0 doet nu niets meer. Rij 1: alle cellen van Bas liggen in rij 1 en alle cellen van
 *    Iris ook, dus rij 1 valt af voor allebei (zoals in E1): ze verliezen [1,1] en [1,2].
 * 6. De stand is nu gemengd: Bas en Iris hebben geen cel meer, Anna nog [0,0], [0,1] en [0,2].
 *    Rij 0: Bas heeft geen mogelijke cellen, dus ze liggen allemaal in rij 0, en rij 0 valt af
 *    voor Anna (V49). Zonder V49 streept rij 0 hier niets weg: Anna is de enige die er kan
 *    staan en ze kan nergens anders meer staan. De solver komt dan pas bij rij 1 iets tegen
 *    (niemand kan er nog staan, dus Anna verliest alles buiten rij 1).
 * 7. Iedereen is leeg (L-10) en er valt niets meer weg te strepen.
 *
 * V49 is hier aan de log te zien (stap 6 is rij 0, niet rij 1) en niet aan de eindstand. Dat kan
 * bij deze solver niet anders. Een clue-stap zonder plaatsing streept bij iedereen alles weg
 * (L-4), dus naast iemand met cellen raakt een persoon alleen leeg in een rij- of kolomstap, en
 * dan met minstens twee tegelijk (stap 5). In die rij of kolom kan daarna niemand meer staan,
 * en dan verliest iedereen de rest ook volgens de eerste zin van L-5 (zoals in E3).
 */
test("L-5: E5: een persoon zonder mogelijke cellen laat een rij afvallen voor wie nog cellen heeft: zijn Bas en Iris leeg, dan streept de rijstap met rij 0 de laatste cellen van Anna weg (besluit V49)", () => {
  const puzzle = puzzleFromMap(
    ["KKK", "KBB", "KKK"],
    [
      suspect("Anna", "v", [{ type: "C-ROOM", room: "keuken" }, { type: "C-ALONE" }]),
      suspect("Bas", "m", [{ type: "C-ROW", k: 0, negated: true }]),
      victim("Iris", "v"),
    ],
  );
  assert.deepEqual(validatePuzzle(puzzle), []);
  const kitchen: Cell[] = [
    [0, 0],
    [0, 1],
    [0, 2],
    [1, 0],
    [2, 0],
    [2, 1],
    [2, 2],
  ];
  const bar: Cell[] = [
    [1, 1],
    [1, 2],
  ];
  const topRow: Cell[] = [
    [0, 0],
    [0, 1],
    [0, 2],
  ];
  for (const k of [1, 2]) {
    const result = solve(puzzle, k);
    assert.deepEqual(
      result.steps,
      [
        { kind: "clues", clues: [{ scope: "person", person: "Anna", index: 0 }], struck: [{ person: "Anna", cells: bar }] },
        {
          kind: "clues",
          clues: [{ scope: "person", person: "Anna", index: 1 }],
          struck: [
            { person: "Bas", cells: kitchen },
            { person: "Iris", cells: kitchen },
          ],
        },
        {
          kind: "row",
          index: 0,
          struck: [
            {
              person: "Anna",
              cells: [
                [1, 0],
                [2, 0],
                [2, 1],
                [2, 2],
              ],
            },
          ],
        },
        {
          kind: "row",
          index: 1,
          struck: [
            { person: "Bas", cells: bar },
            { person: "Iris", cells: bar },
          ],
        },
        // V49: Bas en Iris zijn leeg, Anna heeft alleen de bovenste rij nog.
        { kind: "row", index: 0, struck: [{ person: "Anna", cells: topRow }] },
      ],
      `k = ${k}`,
    );
    assert.equal(result.solved, false, `k = ${k}`);
    assert.deepEqual(result.candidates, [[], [], []], `k = ${k}`);
  }
});
