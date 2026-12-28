import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import type { ClueRef } from "../clues/failing-clues.js";
import { parsePuzzle, type Cell, type Puzzle } from "../model/puzzle.js";
import { parseSolution, type Solution } from "../model/solution.js";
import { MEDIUM_SNAPSHOT_SEEDS, SNAPSHOT_SEEDS, snapshotName } from "../publish/snapshot-seeds.js";
import { loadGoldenFixtures } from "../verifier/golden-fixtures.js";
import { prepareConsequence } from "./consequence.js";
import { solve } from "./solve.js";
import { clueRefs, randomCases, startCells } from "./solve-cases-fixture.js";

/*
 * Het gevolg van een stand en een keuze van clues (L-12): de scenario's van issue #162, en de
 * eigenschappen (a), (b) en (c) van L-12 op de golden fixtures en de puzzelsnapshots.
 */

/** Een puzzel met zijn bekende oplossing. */
interface SolvedCase {
  name: string;
  puzzle: Puzzle;
  solution: Solution;
}

function loadSnapshot(seed: string): SolvedCase {
  const name = snapshotName(seed);
  const read = (suffix: string): string =>
    readFileSync(new URL(`../../src/fixtures/snapshots/${name}.${suffix}.json`, import.meta.url), "utf8");
  const puzzle = parsePuzzle(read("puzzle"));
  const solution = parseSolution(read("solution"));
  assert.ok(puzzle.ok && solution.ok, name);
  return { name, puzzle: puzzle.value, solution: solution.value };
}

const ALL: SolvedCase[] = [
  ...loadGoldenFixtures().map(({ name, puzzle, solution }) => ({ name, puzzle, solution })),
  ...[...SNAPSHOT_SEEDS, ...MEDIUM_SNAPSHOT_SEEDS].map(loadSnapshot),
];

/** De puzzels die de denkstappen van hun graad oplossen (D-3, D-6). */
const SOLVABLE = ALL.filter(({ puzzle }) => solve(puzzle, puzzle.difficulty === "gemiddeld" ? 3 : 2).solved);

function golden(name: string): SolvedCase {
  const found = ALL.find((testCase) => testCase.name === name);
  assert.ok(found, name);
  return found;
}

/** `items` met `item` op plek `index`. */
function replaced<T>(items: T[], index: number, item: T): T[] {
  return items.map((old, i) => (i === index ? item : old));
}

/** De beginstand van L-1. */
function startState(puzzle: Puzzle): Cell[][] {
  return puzzle.persons.map(() => startCells(puzzle));
}

function indexOf(puzzle: Puzzle, person: string): number {
  const index = puzzle.persons.findIndex(({ name }) => name === person);
  assert.ok(index >= 0, person);
  return index;
}

const clueOf = (person: string, index = 0): ClueRef => ({ scope: "person", person, index });

/** Een deterministische reeks getallen in [0, 1) uit een vaste seed (mulberry32). */
function randomSource(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

interface Sample {
  label: string;
  testCase: SolvedCase;
  state: Cell[][];
  clues: ClueRef[];
  random: () => number;
}

/** Per puzzel 60 willekeurige standen met voor iedereen zijn cel uit de oplossing, en een keuze van 0 tot en met 3 clues. */
function samples(): Sample[] {
  return SOLVABLE.flatMap((testCase, caseIndex) => {
    const random = randomSource(162 + caseIndex);
    return Array.from({ length: 60 }, (_, index): Sample => {
      const keep = [1, 0.8, 0.5, 0.25][index % 4]!;
      const state = testCase.puzzle.persons.map(({ name }) => {
        const own = String(testCase.solution.placements[name]);
        return startCells(testCase.puzzle).filter((cell) => String(cell) === own || random() < keep);
      });
      const rest = clueRefs(testCase.puzzle);
      const clues: ClueRef[] = [];
      for (let size = Math.floor(random() * 4); clues.length < size; ) {
        clues.push(...rest.splice(Math.floor(random() * rest.length), 1));
      }
      return { label: `${testCase.name} #${index}, clues ${JSON.stringify(clues)}`, testCase, state, clues, random };
    });
  });
}

/** Is `part` per persoon een deel van `whole`? */
function assertPart(part: Cell[][], whole: Cell[][], label: string): void {
  assert.equal(part.length, whole.length, label);
  part.forEach((cells, person) => {
    const allowed = new Set(whole[person]!.map(String));
    assert.ok(cells.every((cell) => allowed.has(String(cell))), `${label}, persoon ${person}`);
  });
}

const countCells = (state: Cell[][]): number => state.reduce((sum, cells) => sum + cells.length, 0);

test("L-12: één clue vanaf de beginstand: met alleen \"Zat in een fauteuil.\" heeft Lucas in landhuis-6x6 precies één cel, [4, 1] (L-4)", () => {
  const { puzzle } = golden("landhuis-6x6");
  const result = prepareConsequence(puzzle)(startState(puzzle), [clueOf("Lucas")]);
  assert.deepEqual(result[indexOf(puzzle, "Lucas")], [[4, 1]]);
});

test("L-12: twee clues van verschillende personen laten voor Noor in villa-6x6 precies [2, 2] over, en elk apart meer dan één cel (L-4, L-5)", () => {
  const { puzzle } = golden("villa-6x6");
  const consequence = prepareConsequence(puzzle);
  const noorWith = (...clues: ClueRef[]): Cell[] => consequence(startState(puzzle), clues)[indexOf(puzzle, "Noor")]!;
  assert.deepEqual(noorWith(clueOf("Lars"), clueOf("Noor")), [[2, 2]]);
  assert.ok(noorWith(clueOf("Lars")).length > 1);
  assert.ok(noorWith(clueOf("Noor")).length > 1);
});

test("L-12: zonder clues gelden de rijen en kolommen: staat in landhuis-6x6 iedereen behalve Sophie vast, dan heeft Sophie precies [1, 2] (L-5)", () => {
  const { puzzle, solution } = golden("landhuis-6x6");
  const state = puzzle.persons.map(({ name }) => (name === "Sophie" ? startCells(puzzle) : [solution.placements[name]!]));
  const result = prepareConsequence(puzzle)(state, []);
  assert.deepEqual(result[indexOf(puzzle, "Sophie")], [[1, 2]]);
});

test("L-12: (a) staat voor iedereen zijn cel uit de oplossing in de stand, dan staat die ook in het gevolg van 0 tot en met 3 clues (L-9)", () => {
  assert.ok(SOLVABLE.length >= 7, `${SOLVABLE.length} puzzels`);
  let struck = 0;
  for (const { label, testCase, state, clues } of samples()) {
    const result = prepareConsequence(testCase.puzzle)(state, clues);
    testCase.puzzle.persons.forEach(({ name }, person) => {
      const own = String(testCase.solution.placements[name]);
      assert.ok(result[person]!.some((cell) => String(cell) === own), `${label}: ${name}`);
    });
    assertPart(result, state, label);
    struck += countCells(result) < countCells(state) ? 1 : 0;
  }
  assert.ok(struck >= 100, `${struck} keer iets weggestreept`);
});

test("L-12: (b) een clue erbij of een cel minder in de stand geeft per persoon een deel van het oude gevolg (L-6)", () => {
  const seen = { clue: 0, cell: 0 };
  for (const { label, testCase, state, clues, random } of samples()) {
    const consequence = prepareConsequence(testCase.puzzle);
    const before = consequence(state, clues);

    const others = clueRefs(testCase.puzzle).filter((ref) => !clues.some((clue) => JSON.stringify(clue) === JSON.stringify(ref)));
    const extra = others[Math.floor(random() * others.length)]!;
    const withClue = consequence(state, [...clues, extra]);
    assertPart(withClue, before, `${label}, met ${JSON.stringify(extra)}`);
    seen.clue += countCells(withClue) < countCells(before) ? 1 : 0;

    // Elke cel mag weg, ook die van de oplossing: dan blijft er misschien niets over.
    const person = Math.floor(random() * state.length);
    const gone = Math.floor(random() * state[person]!.length);
    const smaller = state.map((cells, index) => (index === person ? cells.filter((_, cell) => cell !== gone) : cells));
    const withoutCell = consequence(smaller, clues);
    assertPart(withoutCell, before, `${label}, zonder cel ${gone} van persoon ${person}`);
    seen.cell += countCells(withoutCell) < countCells(before) ? 1 : 0;
  }
  assert.ok(seen.clue >= 100 && seen.cell >= 100, JSON.stringify(seen));
});

test("L-12: (c) het gevolg van de beginstand en alle clues is de eindstand van solve met k = het aantal clues (L-6)", () => {
  for (const { name, puzzle } of ALL) {
    const refs = clueRefs(puzzle);
    assert.deepEqual(prepareConsequence(puzzle)(startState(puzzle), refs), solve(puzzle, refs.length).candidates, name);
  }
});

/** De puzzel met alleen de clues van `refs`; de solver vraagt geen clue per persoon (zie solve.ts). */
function withOnly(puzzle: Puzzle, refs: ClueRef[]): Puzzle {
  const chosen = new Set(refs.map((ref) => JSON.stringify(ref)));
  const copy = structuredClone(puzzle);
  for (const person of copy.persons) {
    person.clues = person.clues.filter((_, index) => chosen.has(JSON.stringify(clueOf(person.name, index))));
  }
  copy.globalClues = copy.globalClues.filter((_, index) => chosen.has(JSON.stringify({ scope: "global", index })));
  return copy;
}

test("L-12: de gekozen clues tellen los en samen: elke keuze van 1 tot en met 3 clues geeft de eindstand van solve op de puzzel met alleen die clues, ook als k = 1 minder wegstreept (L-4, L-6)", () => {
  let needsMore = 0;
  const small = randomCases().filter((_, index) => index % 10 === 0);
  for (const { name, puzzle } of [...ALL.filter((testCase) => testCase.puzzle.size <= 4 || testCase.name === "villa-6x6"), ...small]) {
    const consequence = prepareConsequence(puzzle);
    const refs = clueRefs(puzzle);
    refs.forEach((first, i) => {
      for (const clues of [[first], ...refs.slice(i + 1).map((second) => [first, second]), refs.slice(i, i + 3)]) {
        const only = withOnly(puzzle, clues);
        const result = consequence(startState(puzzle), clues);
        assert.deepEqual(result, solve(only, clues.length).candidates, `${name}, ${JSON.stringify(clues)}`);
        needsMore += countCells(result) < countCells(solve(only, 1).candidates) ? 1 : 0;
      }
    });
  }
  assert.ok(needsMore >= 50, `${needsMore} keer waren de clues samen nodig`);
});

test("L-12: het gevolg is het eindpunt: vanaf het gevolg streept geen enkel deel van de keuze nog iets weg (L-6)", () => {
  for (const { label, testCase, state, clues } of samples()) {
    const consequence = prepareConsequence(testCase.puzzle);
    const result = consequence(state, clues);
    for (const part of [clues, [], ...clues.map((clue) => [clue]), clues.slice(1)]) {
      assert.deepEqual(consequence(result, part), result, `${label}, daarna ${JSON.stringify(part)}`);
    }
  }
});

test("L-12: een clue buiten de keuze telt niet mee: zonder clues valt er in villa-6x6 vanaf de beginstand niets weg, ook niet door de moordregel van Anna (R-KILL-1)", () => {
  const { puzzle } = golden("villa-6x6");
  const consequence = prepareConsequence(puzzle);
  const start = startState(puzzle);
  assert.deepEqual(consequence(start, []), start);
  // Ook niet als alle clues, met de moordregel, net zijn gebruikt.
  consequence(start, clueRefs(puzzle));
  assert.deepEqual(consequence(start, []), start);
});

test("L-12: de moordregel telt alleen mee als hij gekozen is: staat Anna in villa-6x6 vast en kan alleen Esther bij haar in de kamer staan, dan staat Esther daar met R-KILL-1 en is dat zonder nog open", () => {
  const { puzzle, solution } = golden("villa-6x6");
  const roomOf = ([r, c]: Cell): string => puzzle.roomGrid[r]![c]!;
  const anna = solution.placements.Anna!;
  const state = puzzle.persons.map(({ name }) => {
    const cells = startCells(puzzle);
    if (name === "Anna") return [anna];
    return name === "Esther" ? cells : cells.filter((cell) => roomOf(cell) !== roomOf(anna));
  });
  const esther = (clues: ClueRef[]): Cell[] => prepareConsequence(puzzle)(state, clues)[indexOf(puzzle, "Esther")]!;
  const inside = (cell: Cell): boolean => roomOf(cell) === roomOf(anna);
  assert.ok(esther([clueOf("Anna")]).length > 0 && esther([clueOf("Anna")]).every(inside));
  assert.ok(esther([]).some(inside) && !esther([]).every(inside));
});

test("L-12: een stand waar geen oplossing bij past, laat niemand een cel: Henk en Julia allebei alleen op [0, 5] in landhuis-6x6 (L-5, L-10)", () => {
  const { puzzle } = golden("landhuis-6x6");
  const state = puzzle.persons.map(({ name }): Cell[] => (name === "Henk" || name === "Julia" ? [[0, 5]] : startCells(puzzle)));
  const nobody = puzzle.persons.map(() => []);
  assert.deepEqual(prepareConsequence(puzzle)(state, []), nobody);
  // Ook een stand waarin iemand al geen cel heeft, is een stand.
  assert.deepEqual(prepareConsequence(puzzle)(replaced(startState(puzzle), 0, []), [clueOf("Lucas")]), nobody);
});

test("L-12: ongeldige invoer geeft een fout: een cel met een blokkerend object of buiten het bord, een onbekende clue, of een stand met te veel of te weinig personen", () => {
  const { puzzle } = golden("landhuis-6x6");
  const consequence = prepareConsequence(puzzle);
  const start = startState(puzzle);
  // [0, 4] en [5, 3] zijn tafels; bij [0, 6] en [1, -1] zou het celnummer op een andere cel uitkomen.
  for (const cell of [[0, 4], [5, 3], [0, 6], [6, 0], [-1, 0], [1, -1], [0.5, 0], [Number.NaN, 0]] as Cell[]) {
    assert.throws(() => consequence(replaced(start, 2, [[0, 0], cell]), []), RangeError, `cel ${JSON.stringify(cell)}`);
  }
  const unknown: ClueRef[] = [
    clueOf("Lucas", 1),
    clueOf("Lucas", -1),
    clueOf("Bas"),
    { scope: "global", index: 2 },
    { scope: "global", index: -1 },
  ];
  for (const ref of unknown) {
    assert.throws(() => consequence(start, [clueOf("Lucas"), ref]), RangeError, JSON.stringify(ref));
  }
  assert.throws(() => consequence(start.slice(1), []), RangeError);
  assert.throws(() => consequence([...start, []], []), RangeError);
  // Een geweigerde aanroep laat geen sporen na.
  assert.deepEqual(consequence(start, []), start);
});

test("ALG: het gevolg wijzigt puzzel, stand en keuze niet, deelt geen cellen met de invoer en onthoudt niets van een vorige aanroep", () => {
  for (const { label, testCase, state, clues } of samples().filter((_, index) => index % 5 === 0)) {
    const input = structuredClone({ puzzle: testCase.puzzle, state, clues });
    const consequence = prepareConsequence(testCase.puzzle);
    const first = consequence(state, clues);
    const copy = structuredClone(first);
    assert.deepEqual({ puzzle: testCase.puzzle, state, clues }, input, label);
    const given = new Set(state.flat());
    assert.ok(first.flat().every((cell) => !given.has(cell)), label);

    consequence(startState(testCase.puzzle), clueRefs(testCase.puzzle));
    for (const cell of first.flat()) {
      cell[0] = -1;
    }
    assert.deepEqual(consequence(state, clues), copy, label);
  }
});

test("ALG: de volgorde en herhaling van cellen en clues in de invoer maken niet uit; het gevolg staat op rij en dan kolom", () => {
  for (const { label, testCase, state, clues } of samples().filter((_, index) => index % 5 === 0)) {
    const consequence = prepareConsequence(testCase.puzzle);
    const shuffled = state.map((cells) => [...cells, ...cells].reverse());
    assert.deepEqual(consequence(shuffled, [...clues, ...clues].reverse()), consequence(state, clues), label);
  }
});
