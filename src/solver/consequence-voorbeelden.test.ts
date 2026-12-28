import { test } from "node:test";
import assert from "node:assert/strict";
import type { ClueRef } from "../clues/failing-clues.js";
import type { Cell, Puzzle } from "../model/puzzle.js";
import { loadGoldenFixtures } from "../verifier/golden-fixtures.js";
import { prepareConsequence } from "./consequence.js";
import { startCells } from "./solve-cases-fixture.js";

/*
 * Met de hand nagerekende voorbeelden van L-12 op de golden fixtures `landhuis-6x6` en
 * `villa-6x6` (hun `.md` en `.solution.json`). De verwachte cellen zijn uit de spec en de
 * plattegrond afgeleid, niet uit de uitkomst van de implementatie.
 */

function puzzleOf(name: string): Puzzle {
  const found = loadGoldenFixtures().find((fixture) => fixture.name === name);
  assert.ok(found, name);
  return found.puzzle;
}

const clueOf = (person: string, index = 0): ClueRef => ({ scope: "person", person, index });
const globalClue = (index: number): ClueRef => ({ scope: "global", index });

const key = (cell: Cell): string => `${cell[0]},${cell[1]}`;

/** Een stand: iedereen de beginstand, behalve wie in `own` staat. */
function stateOf(puzzle: Puzzle, own: Record<string, Cell[]> = {}): Cell[][] {
  return puzzle.persons.map(({ name }) => own[name] ?? startCells(puzzle));
}

/** Het gevolg als `naam → gesorteerde cellen`, om met de hand genoemde cellen te vergelijken. */
function consequenceOf(puzzle: Puzzle, state: Cell[][], clues: ClueRef[]): Record<string, string[]> {
  const result = prepareConsequence(puzzle)(state, clues);
  return Object.fromEntries(puzzle.persons.map(({ name }, i) => [name, result[i]!.map(key).sort()]));
}

const cells = (...list: Cell[]): string[] => list.map(key).sort();

/** Alle cellen van `rows` × `columns` zonder `except`. */
function grid(rows: number[], columns: number[], except: Cell[] = []): string[] {
  const out = new Set(except.map(key));
  return rows.flatMap((r) => columns.map((c): Cell => [r, c])).filter((cell) => !out.has(key(cell))).map(key).sort();
}

const LANDHUIS_TABLES: Cell[] = [[0, 4], [5, 3]];
const VILLA_BLOCKED: Cell[] = [[2, 5], [4, 0]];

test("L-12: één clue vanaf de beginstand: \"Zat in een fauteuil.\" zet Lucas in landhuis-6x6 op [4, 1] en haalt rij 4 en kolom 1 weg bij de vijf anderen (L-4, L-5)", () => {
  const puzzle = puzzleOf("landhuis-6x6");
  const others = grid([0, 1, 2, 3, 5], [0, 2, 3, 4, 5], LANDHUIS_TABLES);
  assert.equal(others.length, 23);
  assert.deepEqual(consequenceOf(puzzle, stateOf(puzzle), [clueOf("Lucas")]), {
    Henk: others,
    Julia: others,
    Lotte: others,
    Lucas: cells([4, 1]),
    Pieter: others,
    Sophie: others,
  });
});

test("L-12: drie clues die samen nodig zijn: vanaf de stand uit villa-6x6.md na 15 stappen zet alleen de keuze van moordregel, Sem en Thijs de laatste drie neer (L-4, k = 3)", () => {
  const puzzle = puzzleOf("villa-6x6");
  const stand: Record<string, Cell[]> = {
    Anna: [[3, 0], [3, 5], [4, 1], [4, 5]],
    Esther: [[0, 3]],
    Lars: [[1, 4]],
    Noor: [[2, 2]],
    Sem: [[3, 5], [5, 1]],
    Thijs: [[3, 5], [4, 5], [5, 0], [5, 1]],
  };
  const state = stateOf(puzzle, stand);
  const unchanged = Object.fromEntries(Object.entries(stand).map(([name, list]) => [name, cells(...list)]));
  const kill = clueOf("Anna");
  const sem = clueOf("Sem");
  const thijs = clueOf("Thijs");
  assert.deepEqual(consequenceOf(puzzle, state, [kill, sem, thijs]), {
    Anna: cells([4, 1]),
    Esther: cells([0, 3]),
    Lars: cells([1, 4]),
    Noor: cells([2, 2]),
    Sem: cells([3, 5]),
    Thijs: cells([5, 0]),
  });
  // Elke keuze van minder clues laat de stand zoals hij is: ook niet één stap met twee clues.
  for (const clues of [[], [kill], [sem], [thijs], [kill, sem], [kill, thijs], [sem, thijs]]) {
    assert.deepEqual(consequenceOf(puzzle, state, clues), unchanged, JSON.stringify(clues));
  }
});

test("L-12: twee clues in één stap: vanaf de stand na stap 12 van villa-6x6.md verliest Anna met de moordregel en Sems clue samen [3, 1] en [5, 5], en met één van de twee niet (L-4, L-3)", () => {
  const puzzle = puzzleOf("villa-6x6");
  const stand: Record<string, Cell[]> = {
    Esther: [[0, 3]],
    Lars: [[1, 4]],
    Noor: [[2, 2]],
    Sem: [[3, 5], [5, 1]],
    Anna: [[3, 0], [3, 1], [3, 5], [4, 1], [4, 5], [5, 0], [5, 1], [5, 5]],
    Thijs: [[3, 5], [4, 5], [5, 0], [5, 1], [5, 5]],
  };
  const state = stateOf(puzzle, stand);
  const anna = (clues: ClueRef[]): string[] => consequenceOf(puzzle, state, clues).Anna!;
  const both = anna([clueOf("Anna"), clueOf("Sem")]);
  assert.ok(!both.includes(key([3, 1])) && !both.includes(key([5, 5])), both.join(" "));
  assert.ok(anna([clueOf("Anna")]).includes(key([3, 1])) && anna([clueOf("Anna")]).includes(key([5, 5])));
  assert.ok(anna([clueOf("Sem")]).includes(key([3, 1])) && anna([clueOf("Sem")]).includes(key([5, 5])));
});

test("L-12: L-5 gaat door tot er niets meer wegvalt: in landhuis-6x6 zet Henk op [0, 5] eerst Sophie op [1, 2] en daarna Julia op [2, 3] vast (L-5, L-6)", () => {
  const puzzle = puzzleOf("landhuis-6x6");
  const state = stateOf(puzzle, {
    Henk: [[0, 5]],
    Sophie: [[0, 2], [1, 2]],
    Julia: [[1, 3], [2, 3]],
  });
  const rest = grid([3, 4, 5], [0, 1, 4], LANDHUIS_TABLES);
  assert.equal(rest.length, 9);
  assert.deepEqual(consequenceOf(puzzle, state, []), {
    Henk: cells([0, 5]),
    Julia: cells([2, 3]),
    Lotte: rest,
    Lucas: rest,
    Pieter: rest,
    Sophie: cells([1, 2]),
  });
});

test("L-12: een globale clue noemt niemand maar werkt op iedereen: \"Niemand was in de Eetkamer.\" haalt de vier cellen van de Eetkamer weg bij alle zes, \"precies één in de Keuken\" haalt niets weg (L-3, L-4)", () => {
  const puzzle = puzzleOf("landhuis-6x6");
  const start = stateOf(puzzle);
  const withoutDining = grid([0, 1, 2, 3, 4, 5], [0, 1, 2, 3, 4, 5], [...LANDHUIS_TABLES, [4, 3], [4, 4], [5, 2], [5, 4]]);
  assert.equal(withoutDining.length, 30);
  const result = consequenceOf(puzzle, start, [globalClue(0)]);
  for (const { name } of puzzle.persons) {
    assert.deepEqual(result[name], withoutDining, name);
  }
  const all = grid([0, 1, 2, 3, 4, 5], [0, 1, 2, 3, 4, 5], LANDHUIS_TABLES);
  const count = consequenceOf(puzzle, start, [globalClue(1)]);
  for (const { name } of puzzle.persons) {
    assert.deepEqual(count[name], all, name);
  }
});

test("L-12: R-PLACE geldt alleen tussen de genoemde personen: drie personen die samen in twee rijen en twee kolommen moeten staan, blijven staan als ze niet genoemd worden (L-4, L-5)", () => {
  const puzzle = puzzleOf("landhuis-6x6");
  const crowded: Cell[] = [[2, 0], [3, 2]];
  const state = stateOf(puzzle, { Henk: crowded, Julia: crowded, Pieter: crowded });
  const rest = grid([0, 1, 2, 3, 5], [0, 2, 3, 4, 5], LANDHUIS_TABLES);
  const result = consequenceOf(puzzle, state, [clueOf("Lucas")]);
  assert.deepEqual(result.Lucas, cells([4, 1]));
  for (const name of ["Henk", "Julia", "Pieter"]) {
    assert.deepEqual(result[name], cells(...crowded), name);
  }
  // Rij 4 en kolom 1 vallen af voor Lotte en Sophie; Henk, Julia en Pieter zijn niet genoemd en tellen niet mee.
  for (const name of ["Lotte", "Sophie"]) {
    assert.deepEqual(result[name], rest, name);
  }
});

test("L-12: de ontkende vorm met R-PLACE tussen de genoemde personen: \"Stond niet rechts van Lars.\" haalt kolom 5 weg bij Esther en kolom 0 bij Lars in villa-6x6 (R-CLUE-4, L-4)", () => {
  const puzzle = puzzleOf("villa-6x6");
  const all = grid([0, 1, 2, 3, 4, 5], [0, 1, 2, 3, 4, 5], VILLA_BLOCKED);
  const result = consequenceOf(puzzle, stateOf(puzzle), [clueOf("Esther", 1)]);
  assert.deepEqual(result.Esther, grid([0, 1, 2, 3, 4, 5], [0, 1, 2, 3, 4], VILLA_BLOCKED));
  assert.deepEqual(result.Lars, grid([0, 1, 2, 3, 4, 5], [1, 2, 3, 4, 5], VILLA_BLOCKED));
  for (const name of ["Anna", "Noor", "Sem", "Thijs"]) {
    assert.deepEqual(result[name], all, name);
  }
});

test("L-12: een clue met een persoon zonder cellen: heeft Noor in villa-6x6 geen cel, dan heeft ook met Lars' clue niemand er een (L-4, L-10)", () => {
  const puzzle = puzzleOf("villa-6x6");
  const nobody = Object.fromEntries(puzzle.persons.map(({ name }) => [name, []]));
  assert.deepEqual(consequenceOf(puzzle, stateOf(puzzle, { Noor: [] }), [clueOf("Lars")]), nobody);
  assert.deepEqual(consequenceOf(puzzle, stateOf(puzzle, { Noor: [] }), []), nobody);
});

test("L-12: de randen van het bord zijn geldig: [0, 0] en [5, 5] in een stand geven geen fout, en cellen vlak buiten het bord wel (L-1)", () => {
  const puzzle = puzzleOf("landhuis-6x6");
  const consequence = prepareConsequence(puzzle);
  const result = consequence(stateOf(puzzle, { Henk: [[0, 0], [5, 5]] }), []);
  assert.deepEqual(result[puzzle.persons.findIndex(({ name }) => name === "Henk")]!.map(key).sort(), cells([0, 0], [5, 5]));
  for (const cell of [[0, 6], [6, 0], [5, 6], [6, 5], [-1, 5], [5, -1]] as Cell[]) {
    assert.throws(() => consequence(stateOf(puzzle, { Henk: [cell] }), []), RangeError, key(cell));
  }
});

test("L-12: een cel met een blokkerend object in de stand is een fout, op elk van de blokkerende cellen van landhuis-6x6 en villa-6x6, maar een cel met een bezetbaar object niet (L-1, R-OBJ-1)", () => {
  const landhuis = puzzleOf("landhuis-6x6");
  const villa = puzzleOf("villa-6x6");
  for (const [puzzle, blocked] of [[landhuis, LANDHUIS_TABLES], [villa, VILLA_BLOCKED]] as const) {
    for (const cell of blocked) {
      assert.throws(() => prepareConsequence(puzzle)(stateOf(puzzle, { Henk: [cell], Esther: [cell] }), []), RangeError, key(cell));
    }
  }
  // De bank van Sophie ligt op [1, 1] en [1, 2]: bezetbaar.
  const result = prepareConsequence(landhuis)(stateOf(landhuis, { Sophie: [[1, 1], [1, 2]] }), []);
  assert.deepEqual(result[landhuis.persons.findIndex(({ name }) => name === "Sophie")]!.map(key).sort(), cells([1, 1], [1, 2]));
});
