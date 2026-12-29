import assert from "node:assert/strict";
import type { Cell, Difficulty, Puzzle } from "./model/puzzle.js";
import { at } from "./solver/candidates.js";
import { prepareConsequence, type Consequence } from "./solver/consequence.js";
import { clueRefs, startCells } from "./solver/solve-cases-fixture.js";
import { solve } from "./solver/solve.js";
import { cellKey } from "./ui/cell-key.js";
import type { HintBoard } from "./ui/hint.js";
import { prepareHint, type Hint, type HintSource, type PreviousHint } from "./ui/hint-choice.js";

/*
 * Gedeelde hulp voor de tests van de hint (UI-HINT, besluit V87): een eenvoudig orakel, borden en
 * reeksen hints, en drie vergelijkingen die voor elke testpuzzel gelden. src/ui/hint-choice.test.ts
 * draait ze op de puzzels uit de repo, en src/site-builder.test.ts op de gegenereerde testpuzzels
 * uit zijn preview-build: zo maakt geen test die puzzels een tweede keer. Alleen voor tests.
 *
 * Het orakel somt alle keuzes van hoogstens `k` clues op, in een andere volgorde dan die van de
 * spec, en sorteert daarna op de regels van "Keuze". Het deelt met de code onder test alleen het
 * gevolg van L-12, dat eigen tests heeft.
 */

export interface Subject {
  name: string;
  puzzle: Puzzle;
  solution: Record<string, Cell>;
  /** De `k` van de graad (D-3, D-6), los van de code onder test. */
  k: number;
  solved: boolean;
  hint: HintSource["find"];
  isWrong: HintSource["isWrong"];
  consequence: Consequence;
}

export function subjectOf(name: string, puzzle: Puzzle, solution: Record<string, Cell>): Subject {
  const k = puzzle.difficulty === "gemiddeld" ? 3 : 2;
  const { find, isWrong } = prepareHint(puzzle);
  return {
    name,
    puzzle,
    solution,
    k,
    solved: solve(puzzle, k).solved,
    hint: find,
    isWrong,
    consequence: prepareConsequence(puzzle),
  };
}

export function board(placements: Record<string, Cell> = {}, crossed: readonly Cell[] = []): HintBoard {
  return { placements: new Map(Object.entries(placements)), crossed: new Set(crossed.map(cellKey)) };
}

/** Een deterministische reeks getallen in [0, 1) uit een vaste seed (mulberry32). */
export function randomSource(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Een bord zonder fout: een deel van de oplossing, en doorstrepingen op vrije cellen die niet bij de oplossing horen. */
export function goodBoard({ puzzle, solution }: Subject, random: () => number, placeRate: number, crossRate: number): HintBoard {
  const own = new Set(Object.values(solution).map(cellKey));
  return board(
    Object.fromEntries(Object.entries(solution).filter(() => random() < placeRate)),
    startCells(puzzle).filter((cell) => !own.has(cellKey(cell)) && random() < crossRate),
  );
}

/** UI-HINT, "Bordstand", en met `previous` de "Stand van de hint". */
export function stateOf({ puzzle }: Subject, { placements, crossed }: HintBoard, previous: readonly PreviousHint[] = []): Cell[][] {
  const placed = [...placements.values()];
  const open = startCells(puzzle).filter(
    (cell) => !crossed.has(cellKey(cell)) && placed.every(([r, c]) => r !== cell[0] && c !== cell[1]),
  );
  return puzzle.persons.map(({ name }) => {
    const own = placements.get(name);
    return (own === undefined ? open : [own]).filter((cell) =>
      previous.every((hint) => hint.person !== name || hint.remaining.some((other) => cellKey(other) === cellKey(cell))),
    );
  });
}

/** Het orakel voor een bord zonder fout waar nog iemand ontbreekt: de keuze van UI-HINT, punt 4 tot en met 6, letterlijk. */
export function oracle(subject: Subject, on: HintBoard, previous: readonly PreviousHint[]): Hint {
  const { puzzle, k, consequence } = subject;
  const refs = clueRefs(puzzle);
  const state = stateOf(subject, on, previous);
  const options: Array<{ choice: number[]; person: number; remaining: Cell[]; gain: number }> = [];
  // Van achter naar voren, zodat de volgorde van de spec alleen uit het sorteren komt.
  const visit = (choice: number[], before: number): void => {
    const result = consequence(state, choice.map((index) => at(refs, index)));
    puzzle.persons.forEach(({ name }, person) => {
      if (!on.placements.has(name)) {
        const remaining = at(result, person);
        options.push({ choice, person, remaining, gain: at(state, person).length - remaining.length });
      }
    });
    if (choice.length < k) {
      for (let index = before - 1; index >= 0; index--) visit([index, ...choice], index);
    }
  };
  visit([], refs.length);

  type Option = (typeof options)[number];
  const byClues = (a: Option, b: Option): number => a.choice.length - b.choice.length;
  const byPerson = (a: Option, b: Option): number => a.person - b.person;
  const byChoice = (a: Option, b: Option): number => {
    const first = a.choice.findIndex((index, i) => index !== b.choice[i]);
    return first < 0 ? 0 : at(a.choice, first) - at(b.choice, first);
  };
  const byGain = (a: Option, b: Option): number => b.gain - a.gain;
  const places = options.filter(({ remaining }) => remaining.length === 1);
  const narrows = options.filter(({ remaining, gain }) => remaining.length >= 2 && gain > 0);
  const [best] =
    places.length > 0
      ? places.sort((a, b) => byClues(a, b) || byPerson(a, b) || byChoice(a, b))
      : narrows.sort((a, b) => byGain(a, b) || byClues(a, b) || byPerson(a, b) || byChoice(a, b));
  if (best === undefined) return { kind: "none" };
  const clues = best.choice.map((index) => at(refs, index));
  const kept = new Set(best.remaining.map(cellKey));
  return {
    kind: places.length > 0 ? "place" : "narrow",
    person: at(puzzle.persons, best.person).name,
    clues,
    remaining: best.remaining,
    struck: at(state, best.person).filter((cell) => !kept.has(cellKey(cell))),
    usesPrevious: at(consequence(stateOf(subject, on), clues), best.person).length > best.remaining.length,
  };
}

export interface Step {
  board: HintBoard;
  previous: PreviousHint[];
  hint: Hint;
}

/**
 * Volgt elke hint op vanaf `start`: een staphint hoort daarna bij de vorige hints, en na een
 * plaatshint staat de persoon op zijn cel. Stopt bij elke andere hint, en bij `limit` hints.
 */
export function follow({ hint: find }: Subject, start: HintBoard, limit = 100): Step[] {
  const steps: Step[] = [];
  const placements = new Map(start.placements);
  const crossed = new Set(start.crossed);
  const previous: PreviousHint[] = [];
  while (steps.length < limit) {
    const on = { placements: new Map(placements), crossed: new Set(crossed) };
    const hint = find(on, previous);
    steps.push({ board: on, previous: [...previous], hint });
    if (hint.kind === "narrow") {
      previous.push(hint);
    } else if (hint.kind === "place") {
      const cell = at(hint.remaining, 0);
      placements.set(hint.person, cell);
      crossed.delete(cellKey(cell));
    } else {
      break;
    }
  }
  return steps;
}

/**
 * UI-HINT, keuze 4 en 5 met de gelijke stand: soort, clues, persoon, cellen en vorige hints zijn die
 * van het orakel, op een leeg bord en op willekeurige foutloze borden. Geeft terug hoeveel hints van
 * elke soort er vergeleken zijn.
 */
export function compareChoices(subjects: readonly Subject[]): { place: number; narrow: number } {
  const seen = { place: 0, narrow: 0 };
  subjects.forEach((subject, index) => {
    const random = randomSource(163 + index);
    const boards = [board(), ...[0, 0.15, 0.3, 0.5, 0.75].flatMap((rate) => [0, 0.2, 0.5].map((cross) => goodBoard(subject, random, rate, cross)))];
    for (const on of boards) {
      if (on.placements.size === subject.puzzle.persons.length) continue;
      const hint = subject.hint(on, []);
      assert.deepEqual(hint, oracle(subject, on, []), `${subject.name}, ${JSON.stringify([[...on.placements], [...on.crossed]])}`);
      assert.ok(hint.kind === "place" || hint.kind === "narrow", hint.kind);
      seen[hint.kind]++;
    }
  });
  return seen;
}

/**
 * UI-HINT, "Reeks": ook met vorige hints is elke hint die van het orakel. Geeft terug bij hoeveel
 * hints de vorige hints wel en niet nodig waren.
 */
export function compareSeries(subjects: readonly Subject[]): { needed: number; notNeeded: number } {
  const seen = { needed: 0, notNeeded: 0 };
  for (const subject of subjects) {
    for (const { board: on, previous, hint } of follow(subject, board()).slice(1, -1)) {
      assert.deepEqual(hint, oracle(subject, on, previous), `${subject.name}, ${JSON.stringify([[...on.placements], previous])}`);
      if (previous.length > 0 && "usesPrevious" in hint) seen[hint.usesPrevious ? "needed" : "notNeeded"]++;
    }
  }
  return seen;
}

/**
 * UI-HINT, "Waar" (L-9): elke hint van een reeks klopt met de oplossing, noemt hoogstens `k` clues en
 * noemt precies de stand van de hint; een goed bord geeft nooit een fouthint, en de reeks eindigt met
 * iedereen op zijn cel. Geeft het grootste aantal clues in één hint terug, per graad.
 */
export function checkTrue(subjects: readonly Subject[]): Record<Difficulty, number> {
  const most: Record<Difficulty, number> = { makkelijk: 0, gemiddeld: 0, moeilijk: 0 };
  for (const [index, subject] of subjects.entries()) {
    const { name, puzzle, solution, k } = subject;
    const random = randomSource(1630 + index);
    for (const start of [board(), goodBoard(subject, random, 0, 0.3), goodBoard(subject, random, 0.3, 0.3), goodBoard(subject, random, 0.5, 0)]) {
      const steps = follow(subject, start);
      for (const { board: on, previous, hint } of steps.slice(0, -1)) {
        assert.ok(hint.kind === "place" || hint.kind === "narrow", `${name}: ${hint.kind}`);
        assert.ok(hint.clues.length <= k, `${name}: ${hint.clues.length} clues`);
        most[puzzle.difficulty] = Math.max(most[puzzle.difficulty], hint.clues.length);
        assert.ok(hint.remaining.some((cell) => String(cell) === String(solution[hint.person])), `${name}: ${hint.person}`);
        assert.equal(hint.remaining.length === 1, hint.kind === "place", name);
        // Overblijven en wegvallen vormen samen de stand van de hint, allebei in leesvolgorde.
        const person = puzzle.persons.findIndex((candidate) => candidate.name === hint.person);
        const inReadingOrder = (cells: readonly Cell[]): Cell[] => [...cells].sort(([r, c], [s, d]) => r - s || c - d);
        assert.deepEqual(inReadingOrder([...hint.remaining, ...hint.struck]), stateOf(subject, on, previous)[person], name);
        assert.deepEqual(hint.struck, inReadingOrder(hint.struck), name);
      }
      const last = at(steps, steps.length - 1);
      assert.deepEqual(last.hint, { kind: "allPlaced" }, name);
      assert.deepEqual(Object.fromEntries(puzzle.persons.map((person) => [person.name, last.board.placements.get(person.name)])), solution, name);
    }
  }
  return most;
}
