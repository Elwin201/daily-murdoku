import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import type { ClueRef } from "../clues/failing-clues.js";
import { holds, holdsGlobal, holdsKillRule } from "../clues/holds.js";
import type { Cell, Puzzle } from "../model/puzzle.js";
import { parseSolution, type Solution } from "../model/solution.js";
import { parsePuzzle } from "../model/puzzle.js";
import { MEDIUM_SNAPSHOT_SEEDS, SNAPSHOT_SEEDS, snapshotName } from "../publish/snapshot-seeds.js";
import { loadGoldenFixtures } from "../verifier/golden-fixtures.js";
import { prepareConsequence } from "./consequence.js";
import { clueRefs, randomCases, startCells } from "./solve-cases-fixture.js";
import { solve } from "./solve.js";

/*
 * Een onafhankelijke referentie van L-12 (brute force, alle deelverzamelingen van de keuze) en
 * een vergelijking met `prepareConsequence` op willekeurige standen met een vaste seed. De
 * referentie deelt met de implementatie alleen de clue-predicaten (S-2: formaat en predicaten
 * zijn gedeeld), en volgt de tekst van L-3, L-4 en L-5 letterlijk: elke plaatsing van alle
 * personen over hun mogelijke cellen wordt opgesomd, R-PLACE geldt alleen tussen de genoemde
 * personen van de gekozen deelverzameling. De referentie is traag en dient alleen voor kleine
 * standen.
 */

const key = (cell: Cell): string => `${cell[0]},${cell[1]}`;

/** De genoemde personen van een clue (L-3), als persoonsnummers. */
function namedPersons(puzzle: Puzzle, ref: ClueRef): number[] {
  if (ref.scope === "global") {
    return [];
  }
  const owner = puzzle.persons.findIndex(({ name }) => name === ref.person);
  const clue = puzzle.persons[owner]!.clues[ref.index]!;
  const other = "person" in clue ? puzzle.persons.findIndex(({ name }) => name === clue.person) : -1;
  return other >= 0 ? [owner, other] : [owner];
}

/** Is de clue waar in een volledige plaatsing? Met de gedeelde predicaten. */
function clueHolds(puzzle: Puzzle, ref: ClueRef, solution: Solution): boolean {
  if (ref.scope === "global") {
    return holdsGlobal(puzzle.globalClues[ref.index]!, puzzle, solution);
  }
  const clue = puzzle.persons.find(({ name }) => name === ref.person)!.clues[ref.index]!;
  return clue.type === "R-KILL-1" ? holdsKillRule(puzzle, solution) : holds(clue, ref.person, puzzle, solution);
}

/** L-5 voor één rij of kolom, op de lijsten van vóór de stap (V52). Geeft de nieuwe lijsten. */
function lineStep(lists: Cell[][], kind: 0 | 1, line: number): Cell[][] {
  const canStand = lists.map((cells) => cells.some((cell) => cell[kind] === line));
  const onlyHere = lists.map((cells) => cells.every((cell) => cell[kind] === line));
  return lists.map((cells, person) => {
    const noOtherCanStand = canStand.every((can, other) => other === person || !can);
    const anotherIsOnlyHere = onlyHere.some((only, other) => other !== person && only);
    return cells.filter((cell) => (cell[kind] === line ? !anotherIsOnlyHere : !noOtherCanStand));
  });
}

/**
 * L-12 letterlijk: herhaal L-5 voor elke rij en kolom en L-4 voor elke niet-lege deelverzameling
 * van `chosen`, tot niets meer wegvalt.
 */
function referenceConsequence(puzzle: Puzzle, state: Cell[][], chosen: ClueRef[]): Cell[][] {
  const size = puzzle.size;
  const subsets: number[][] = [];
  for (let mask = 1; mask < 1 << chosen.length; mask++) {
    subsets.push(chosen.map((_, i) => i).filter((i) => (mask >> i) & 1));
  }
  const named = chosen.map((ref) => namedPersons(puzzle, ref));
  const names = puzzle.persons.map(({ name }) => name);

  let lists = state.map((cells) => [...cells]);
  for (let changed = true; changed; ) {
    const before = lists.map((cells) => cells.length).join();
    for (const kind of [0, 1] as const) {
      for (let line = 0; line < size; line++) {
        lists = lineStep(lists, kind, line);
      }
    }
    if (subsets.length > 0) {
      // Alle plaatsingen: elke persoon op een cel van zijn lijst.
      const supported = subsets.map(() => lists.map(() => new Set<string>()));
      const placement: Cell[] = [];
      const visit = (person: number): void => {
        if (person === lists.length) {
          const solution: Solution = {
            formatVersion: 1,
            placements: Object.fromEntries(names.map((name, i) => [name, placement[i]!])),
          };
          const truths = chosen.map((ref) => clueHolds(puzzle, ref, solution));
          subsets.forEach((subset, s) => {
            if (!subset.every((i) => truths[i])) {
              return;
            }
            // R-PLACE alleen tussen de genoemde personen van deze deelverzameling.
            const people = [...new Set(subset.flatMap((i) => named[i]!))];
            const rows = new Set(people.map((p) => placement[p]![0]));
            const columns = new Set(people.map((p) => placement[p]![1]));
            if (rows.size !== people.length || columns.size !== people.length) {
              return;
            }
            placement.forEach((cell, p) => {
              supported[s]![p]!.add(key(cell));
            });
          });
          return;
        }
        for (const cell of lists[person]!) {
          placement[person] = cell;
          visit(person + 1);
        }
      };
      visit(0);
      lists = lists.map((cells, person) => cells.filter((cell) => subsets.every((_, s) => supported[s]![person]!.has(key(cell)))));
    }
    changed = lists.map((cells) => cells.length).join() !== before;
  }
  return lists;
}

/** Een deterministische reeks getallen in [0, 1) uit een seed (mulberry32). */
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

function snapshot(seed: string): { name: string; puzzle: Puzzle; solution: Solution } {
  const name = snapshotName(seed);
  const file = (suffix: string): string =>
    readFileSync(new URL(`../../src/fixtures/snapshots/${name}.${suffix}.json`, import.meta.url), "utf8");
  const puzzle = parsePuzzle(file("puzzle"));
  assert.ok(puzzle.ok, name);
  const solution = parseSolution(file("solution"));
  assert.ok(solution.ok, name);
  return { name, puzzle: puzzle.value, solution: solution.value };
}

interface Subject {
  name: string;
  puzzle: Puzzle;
  solution: Solution | undefined;
}

const SUBJECTS: Subject[] = [
  ...loadGoldenFixtures().map(({ name, puzzle, solution }): Subject => ({ name, puzzle, solution })),
  ...[...SNAPSHOT_SEEDS, ...MEDIUM_SNAPSHOT_SEEDS].map(snapshot),
  ...randomCases()
    .filter((_, index) => index % 40 === 0)
    .map(({ name, puzzle }): Subject => ({ name, puzzle, solution: undefined })),
];

/** Voor een puzzel zonder bekende oplossing: een willekeurige plaatsing in verschillende rijen en kolommen, als die er is. */
function hiddenPlacement(subject: Subject, all: Cell[], random: () => number): Solution | undefined {
  const { puzzle } = subject;
  const free = new Set(all.map(key));
  for (let attempt = 0; attempt < 50; attempt++) {
    const columns = puzzle.persons.map((_, i) => i);
    for (let i = columns.length - 1; i > 0; i--) {
      const j = Math.floor(random() * (i + 1));
      [columns[i], columns[j]] = [columns[j]!, columns[i]!];
    }
    const cells = puzzle.persons.map((_, row): Cell => [row, columns[row]!]);
    if (cells.every((cell) => free.has(key(cell)))) {
      return { formatVersion: 1, placements: Object.fromEntries(puzzle.persons.map(({ name }, i) => [name, cells[i]!])) };
    }
  }
  return undefined;
}

/**
 * Een willekeurige stand: kleine lijsten, soms een grote, soms leeg. Bij een puzzel met een
 * bekende oplossing staat in de helft van de standen voor bijna iedereen zijn oplossingscel in
 * de lijst; zulke standen zijn niet tegenstrijdig, en daar valt het meest te vangen.
 */
function randomState(subject: Subject, random: () => number): Cell[][] {
  const { puzzle } = subject;
  const all = startCells(puzzle);
  const solution = subject.solution ?? hiddenPlacement(subject, all, random);
  const small = puzzle.size >= 6 ? 4 : 5;
  const withSolution = solution !== undefined && random() < 0.75;
  let big = puzzle.size >= 6 && random() < 0.2;
  return puzzle.persons.map(({ name }) => {
    if (random() < (withSolution ? 0.01 : 0.05)) {
      return [];
    }
    const length = Math.min(all.length, big ? 10 : 1 + Math.floor(random() * small));
    big = false;
    const cells: Cell[] = [];
    const own = solution?.placements[name];
    if (own !== undefined && withSolution && random() < 0.95) {
      cells.push(own);
    }
    while (cells.length < length) {
      const cell = all[Math.floor(random() * all.length)]!;
      if (!cells.some((old) => key(old) === key(cell))) {
        cells.push(cell);
      }
    }
    return cells;
  });
}

function randomChoice(puzzle: Puzzle, random: () => number): ClueRef[] {
  const rest = clueRefs(puzzle);
  const chosen: ClueRef[] = [];
  const size = Math.min(rest.length, Math.floor(random() * 6));
  while (chosen.length < size) {
    chosen.push(...rest.splice(Math.floor(random() * rest.length), 1));
  }
  return chosen;
}

const sorted = (state: Cell[][]): string[][] => state.map((cells) => cells.map(key).sort());

test("L-12: op willekeurige standen (ook met lege lijsten) en keuzes van 0 tot en met 5 clues geeft prepareConsequence precies de referentie met alle deelverzamelingen van de keuze (L-4, L-5, L-6)", () => {
  let cases = 0;
  let struck = 0;
  let empty = 0;
  let needsMoreThanOne = 0;
  const bigChoices = new Set<number>();
  SUBJECTS.forEach((subject, index) => {
    const random = randomSource(1620 + index);
    const consequence = prepareConsequence(subject.puzzle);
    const count = subject.puzzle.size >= 6 ? 400 : 60;
    for (let i = 0; i < count; i++) {
      const state = randomState(subject, random);
      const clues = randomChoice(subject.puzzle, random);
      const label = `${subject.name} #${i}, stand ${JSON.stringify(state)}, clues ${JSON.stringify(clues)}`;
      const expected = sorted(referenceConsequence(subject.puzzle, state, clues));
      assert.deepEqual(sorted(consequence(state, clues)), expected, label);
      cases++;
      bigChoices.add(clues.length);
      struck += expected.flat().length < state.flat().length ? 1 : 0;
      empty += expected.every((cells) => cells.length === 0) ? 1 : 0;
      // Telt elke keuze van één clue apart minder dan de hele keuze samen, dan zijn de clues samen nodig.
      if (clues.length > 1) {
        const apart = clues.reduce((lists, clue) => referenceConsequence(subject.puzzle, lists, [clue]), state);
        needsMoreThanOne += expected.flat().length < apart.flat().length ? 1 : 0;
      }
    }
  });
  assert.ok(cases >= 400, `${cases} gevallen`);
  assert.deepEqual([...bigChoices].sort(), [0, 1, 2, 3, 4, 5]);
  // De gevallen moeten iets te vangen hebben: er valt vaak iets weg, en vaak niet alles.
  assert.ok(struck >= cases / 2, `${struck} keer iets weggestreept`);
  assert.ok(empty >= 10 && empty <= cases * 0.6, `${empty} keer iedereen leeg`);
  assert.ok(needsMoreThanOne >= 10, `${needsMoreThanOne} keer waren de clues samen nodig`);
});

test("L-12: dezelfde functie voor dezelfde puzzel geeft op een reeks aanroepen met wisselende standen en keuzes steeds de referentie (geen sporen van een vorige aanroep)", () => {
  const subject = SUBJECTS.find(({ name }) => name === "villa-6x6")!;
  const consequence = prepareConsequence(subject.puzzle);
  const random = randomSource(8801);
  const calls = Array.from({ length: 24 }, () => ({
    state: randomState(subject, random),
    clues: randomChoice(subject.puzzle, random),
  }));
  // Eerst alle aanroepen achter elkaar, daarna in omgekeerde volgorde: de uitkomst hangt niet van de geschiedenis af.
  const forward = calls.map(({ state, clues }) => sorted(consequence(state, clues)));
  const backward = calls.map(({ state, clues }) => sorted(consequence(state, clues)));
  [...calls].reverse().forEach(({ state, clues }, i) => {
    assert.deepEqual(sorted(consequence(state, clues)), forward[calls.length - 1 - i]);
  });
  assert.deepEqual(backward, forward);
  calls.forEach(({ state, clues }, i) => {
    assert.deepEqual(forward[i], sorted(referenceConsequence(subject.puzzle, state, clues)), JSON.stringify({ state, clues }));
  });
});

test("L-12: vanaf een stand waar solve met k = 0, 1 of 2 op vastloopt geeft prepareConsequence de referentie met alle deelverzamelingen, ook als er clues samen nodig zijn (L-4, L-8)", () => {
  let cases = 0;
  let strikesSomething = 0;
  let needsMoreThanOne = 0;
  SUBJECTS.forEach((subject, index) => {
    const random = randomSource(7700 + index);
    const consequence = prepareConsequence(subject.puzzle);
    for (const k of [0, 1, 2]) {
      const state = solve(subject.puzzle, k).candidates;
      if (state.reduce((product, cells) => product * Math.max(1, cells.length), 1) > 5000) {
        continue;
      }
      for (let i = 0; i < 16; i++) {
        const clues = randomChoice(subject.puzzle, random).slice(0, 4);
        const label = `${subject.name}, k = ${k}, stand ${JSON.stringify(state)}, clues ${JSON.stringify(clues)}`;
        const expected = referenceConsequence(subject.puzzle, state, clues);
        assert.deepEqual(sorted(consequence(state, clues)), sorted(expected), label);
        cases++;
        strikesSomething += expected.flat().length < state.flat().length ? 1 : 0;
        if (clues.length > 1) {
          const apart = clues.reduce((lists, clue) => referenceConsequence(subject.puzzle, lists, [clue]), state);
          needsMoreThanOne += expected.flat().length < apart.flat().length ? 1 : 0;
        }
      }
    }
  });
  console.error(cases, strikesSomething, needsMoreThanOne);
  assert.ok(cases >= 100, `${cases} gevallen`);
  assert.ok(strikesSomething >= 30, `${strikesSomething} keer iets weggestreept`);
  assert.ok(needsMoreThanOne >= 5, `${needsMoreThanOne} keer waren de clues samen nodig`);
});
