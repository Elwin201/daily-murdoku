import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { TEST_SEEDS, testSeedJob } from "../generated-test-puzzles.js";
import { startGenerations } from "../generations.js";
import { parsePuzzle, type Cell, type Difficulty, type Puzzle } from "../model/puzzle.js";
import { parseSolution } from "../model/solution.js";
import { MEDIUM_SNAPSHOT_SEEDS, SNAPSHOT_SEEDS, snapshotName } from "../publish/snapshot-seeds.js";
import { prepareConsequence, type Consequence } from "../solver/consequence.js";
import { clueRefs, startCells } from "../solver/solve-cases-fixture.js";
import { solve } from "../solver/solve.js";
import { loadGoldenFixtures } from "../verifier/golden-fixtures.js";
import { cellKey } from "./board.js";
import { clueSentence } from "./clue-sentence.js";
import type { HintBoard } from "./hint.js";
import { prepareHint, type Hint, type HintFinder, type PreviousHint } from "./hint-choice.js";

/*
 * De keuze van de hint (UI-HINT, besluit V87): de scenario's van issue #163, en een vergelijking
 * met een eenvoudig orakel op elke testpuzzel. Het orakel somt alle keuzes van hoogstens `k`
 * clues op, in een andere volgorde dan die van de spec, en sorteert daarna op de regels van
 * "Keuze". Het deelt met de code onder test alleen het gevolg van L-12, dat eigen tests heeft.
 */

interface Subject {
  name: string;
  puzzle: Puzzle;
  solution: Record<string, Cell>;
  /** De `k` van de graad (D-3, D-6), los van de code onder test. */
  k: number;
  solved: boolean;
  hint: HintFinder;
  consequence: Consequence;
}

function subjectOf(name: string, puzzle: Puzzle, solution: Record<string, Cell>): Subject {
  const k = puzzle.difficulty === "gemiddeld" ? 3 : 2;
  return {
    name,
    puzzle,
    solution,
    k,
    solved: solve(puzzle, k).solved,
    hint: prepareHint(puzzle),
    consequence: prepareConsequence(puzzle),
  };
}

const SNAPSHOTS: readonly string[] = [...SNAPSHOT_SEEDS, ...MEDIUM_SNAPSHOT_SEEDS];

/** De golden fixtures en de puzzelsnapshots: die staan in de repo. */
const STORED: readonly Subject[] = [
  ...loadGoldenFixtures().map(({ name, puzzle, solution }) => subjectOf(name, puzzle, solution.placements)),
  ...SNAPSHOTS.map((seed) => {
    const read = (suffix: string): string =>
      readFileSync(new URL(`../../src/fixtures/snapshots/${snapshotName(seed)}.${suffix}.json`, import.meta.url), "utf8");
    const puzzle = parsePuzzle(read("puzzle"));
    const solution = parseSolution(read("solution"));
    assert.ok(puzzle.ok && solution.ok, seed);
    return subjectOf(seed, puzzle.value, solution.value.placements);
  }),
];

/** Elke testpuzzel (UI-PREVIEW) die de denkstappen van zijn graad oplossen: ook die van de overige testseeds. */
async function generateSolvable(): Promise<readonly Subject[]> {
  const seeds = TEST_SEEDS.filter((seed) => !SNAPSHOTS.includes(seed));
  const generations = startGenerations(seeds.map(testSeedJob));
  try {
    const generated: Subject[] = [];
    for (const seed of seeds) {
      const generation = await generations.next();
      assert.ok("published" in generation, seed);
      generated.push(subjectOf(seed, generation.published.puzzle, generation.published.solution.placements));
    }
    return [...STORED, ...generated].filter(({ solved }) => solved);
  } finally {
    await generations.close();
  }
}

let solvableSubjects: Promise<readonly Subject[]> | undefined;

function solvable(): Promise<readonly Subject[]> {
  solvableSubjects ??= generateSolvable();
  return solvableSubjects;
}

function stored(name: string): Subject {
  const found = STORED.find((subject) => subject.name === name);
  assert.ok(found, name);
  return found;
}

function board(placements: Record<string, Cell> = {}, crossed: readonly Cell[] = []): HintBoard {
  return { placements: new Map(Object.entries(placements)), crossed: new Set(crossed.map(cellKey)) };
}

/** De zinnen van de clues van een hint, met de persoon erbij. */
function sentences(puzzle: Puzzle, hint: Hint): string[] {
  assert.ok(hint.kind === "place" || hint.kind === "narrow", hint.kind);
  return hint.clues.map((ref) => {
    const clue = ref.scope === "global" ? puzzle.globalClues[ref.index] : puzzle.persons.find(({ name }) => name === ref.person)?.clues[ref.index];
    assert.ok(clue);
    const owner = ref.scope === "global" ? null : ref.person;
    return `${owner ?? "Algemeen"}: ${clueSentence(clue, owner, puzzle)}`;
  });
}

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

/** Een bord zonder fout: een deel van de oplossing, en doorstrepingen op vrije cellen die niet bij de oplossing horen. */
function goodBoard({ puzzle, solution }: Subject, random: () => number, placeRate: number, crossRate: number): HintBoard {
  const own = new Set(Object.values(solution).map(cellKey));
  return board(
    Object.fromEntries(Object.entries(solution).filter(() => random() < placeRate)),
    startCells(puzzle).filter((cell) => !own.has(cellKey(cell)) && random() < crossRate),
  );
}

/** UI-HINT, "Bordstand", en met `previous` de "Stand van de hint". */
function stateOf({ puzzle }: Subject, { placements, crossed }: HintBoard, previous: readonly PreviousHint[] = []): Cell[][] {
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
function oracle(subject: Subject, on: HintBoard, previous: readonly PreviousHint[]): Hint {
  const { puzzle, k, consequence } = subject;
  const refs = clueRefs(puzzle);
  const state = stateOf(subject, on, previous);
  const options: Array<{ choice: number[]; person: number; remaining: Cell[]; gain: number }> = [];
  // Van achter naar voren, zodat de volgorde van de spec alleen uit het sorteren komt.
  const visit = (choice: number[], before: number): void => {
    const result = consequence(state, choice.map((index) => refs[index]!));
    puzzle.persons.forEach(({ name }, person) => {
      if (!on.placements.has(name)) {
        const remaining = result[person]!;
        options.push({ choice, person, remaining, gain: state[person]!.length - remaining.length });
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
    const at = a.choice.findIndex((index, i) => index !== b.choice[i]);
    return at < 0 ? 0 : a.choice[at]! - b.choice[at]!;
  };
  const byGain = (a: Option, b: Option): number => b.gain - a.gain;
  const places = options.filter(({ remaining }) => remaining.length === 1);
  const narrows = options.filter(({ remaining, gain }) => remaining.length >= 2 && gain > 0);
  const [best] =
    places.length > 0
      ? places.sort((a, b) => byClues(a, b) || byPerson(a, b) || byChoice(a, b))
      : narrows.sort((a, b) => byGain(a, b) || byClues(a, b) || byPerson(a, b) || byChoice(a, b));
  if (best === undefined) return { kind: "none" };
  const clues = best.choice.map((index) => refs[index]!);
  const kept = new Set(best.remaining.map(cellKey));
  return {
    kind: places.length > 0 ? "place" : "narrow",
    person: puzzle.persons[best.person]!.name,
    clues,
    remaining: best.remaining,
    struck: state[best.person]!.filter((cell) => !kept.has(cellKey(cell))),
    usesPrevious: consequence(stateOf(subject, on), clues)[best.person]!.length > best.remaining.length,
  };
}

interface Step {
  board: HintBoard;
  previous: PreviousHint[];
  hint: Hint;
}

/**
 * Volgt elke hint op vanaf `start`: een staphint hoort daarna bij de vorige hints, en na een
 * plaatshint staat de persoon op zijn cel. Stopt bij elke andere hint, en bij `limit` hints.
 */
function follow({ hint: find }: Subject, start: HintBoard, limit = 100): Step[] {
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
      placements.set(hint.person, hint.remaining[0]!);
      crossed.delete(cellKey(hint.remaining[0]!));
    } else {
      break;
    }
  }
  return steps;
}

test('UI-HINT: iemand plaatsen met één clue: landhuis-6x6, leeg bord: Lucas op [4, 1] met "Zat in een fauteuil." (keuze 4, L-12)', () => {
  const { puzzle, hint: find } = stored("landhuis-6x6");
  const hint = find(board(), []);
  assert.ok(hint.kind === "place");
  assert.equal(hint.person, "Lucas");
  assert.deepEqual(hint.remaining, [[4, 1]]);
  assert.deepEqual(hint.struck, startCells(puzzle).filter((cell) => String(cell) !== "4,1"));
  assert.deepEqual(sentences(puzzle, hint), ["Lucas: Zat in een fauteuil."]);
  assert.equal(hint.usesPrevious, false);
});

test("UI-HINT: iemand plaatsen met twee clues: villa-6x6, leeg bord: Noor op [2, 2] met een clue van Lars en een van Noor (keuze 4, L-12)", () => {
  const { puzzle, hint: find } = stored("villa-6x6");
  const hint = find(board(), []);
  assert.ok(hint.kind === "place");
  assert.equal(hint.person, "Noor");
  assert.deepEqual(hint.remaining, [[2, 2]]);
  assert.deepEqual(sentences(puzzle, hint), ["Lars: Stond in de tweede rij.", "Noor: Zat op een bank."]);
});

test('UI-HINT: niemand te plaatsen, dan de grootste winst: preview:gemiddeld:1, leeg bord: Anna met "Stond naast een stoel." op [2, 4] of [2, 5] (keuze 5)', () => {
  const { puzzle, hint: find } = stored("preview:gemiddeld:1");
  const hint = find(board(), []);
  assert.ok(hint.kind === "narrow");
  assert.equal(hint.person, "Anna");
  assert.deepEqual(hint.remaining, [[2, 4], [2, 5]]);
  assert.deepEqual(sentences(puzzle, hint), ["Anna: Stond naast een stoel."]);
});

test("UI-HINT: zonder clues gelden de rijen en kolommen: staat in landhuis-6x6 iedereen behalve Sophie goed, dan is het een plaatshint voor Sophie zonder clues (keuze 4, L-5)", () => {
  const { solution, hint: find } = stored("landhuis-6x6");
  const { Sophie, ...others } = solution;
  assert.deepEqual(find(board(others), []), { kind: "place", person: "Sophie", clues: [], remaining: [Sophie], struck: [], usesPrevious: false });
});

test("UI-HINT: een verkeerde plaatsing gaat voor een verkeerde doorstreping: Henk op [0, 1] en een streep op [4, 1] in landhuis-6x6 (keuze 1)", () => {
  const { hint: find } = stored("landhuis-6x6");
  assert.deepEqual(find(board({ Henk: [0, 1] }, [[4, 1]]), []), { kind: "wrongPerson", person: "Henk" });
});

test("UI-HINT: van twee verkeerde doorstrepingen telt de eerste in leesvolgorde, en een streep op een andere cel is niet verkeerd (keuze 2)", () => {
  const { hint: find, solution } = stored("landhuis-6x6");
  assert.deepEqual(find(board({}, [[5, 0], [4, 1]]), []), { kind: "wrongCross", cell: [4, 1] });
  const all = Object.values(solution).sort(([r], [s]) => s - r);
  assert.deepEqual(find(board({}, all), []), { kind: "wrongCross", cell: all.at(-1) });
});

test("UI-HINT: iedereen op zijn cel uit de oplossing geeft de hint om te controleren, ook met vorige hints (keuze 3)", () => {
  const { hint: find, solution } = stored("landhuis-6x6");
  assert.deepEqual(find(board(solution), []), { kind: "allPlaced" });
  assert.deepEqual(find(board(solution, [[0, 0]]), [{ person: "Lucas", remaining: [[4, 1]] }]), { kind: "allPlaced" });
});

test("UI-HINT: lossen de denkstappen de puzzel niet op, dan is er nooit een nieuwe hint: atelier-6x6 (V-LOGIC)", () => {
  const { hint: find, solution, solved } = stored("atelier-6x6");
  assert.equal(solved, false);
  for (const on of [board(), board({ Bas: [5, 1] }), board(solution), board({}, Object.values(solution))]) {
    assert.deepEqual(find(on, []), { kind: "none" });
  }
});

test("UI-HINT: de vorige hints zijn nodig als de hint zonder die hints meer cellen overlaat: feest-6x6, na Femke op [0, 1] of [1, 1] (vorige hints)", () => {
  const { puzzle, hint: find } = stored("feest-6x6");
  const femke = find(board(), []);
  assert.ok(femke.kind === "narrow" && !femke.usesPrevious);
  assert.deepEqual([femke.person, femke.remaining], ["Femke", [[0, 1], [1, 1]]]);
  const joost = find(board(), [{ person: "Femke", remaining: [[0, 1], [1, 1]] }]);
  assert.ok(joost.kind === "narrow");
  assert.deepEqual([joost.person, joost.remaining], ["Joost", [[5, 0], [5, 2]]]);
  assert.deepEqual(sentences(puzzle, joost), ["Joost: Stond naast een piano."]);
  assert.equal(joost.usesPrevious, true);
});

test("UI-HINT: er zijn vorige hints, maar ze zijn niet nodig: preview:gemiddeld:1 na de hints voor Anna en Joost en een streep op [2, 0] geeft Emma met 4 cellen (vorige hints)", () => {
  const subject = stored("preview:gemiddeld:1");
  const [anna, joost] = follow(subject, board(), 2).map(({ hint }) => hint);
  assert.ok(anna?.kind === "narrow" && joost?.kind === "narrow");
  assert.deepEqual([anna.person, joost.person], ["Anna", "Joost"]);
  const emma = subject.hint(board({}, [[2, 0]]), [anna, joost]);
  assert.ok(emma.kind === "narrow");
  assert.deepEqual([emma.person, emma.remaining.length, emma.usesPrevious], ["Emma", 4, false]);
});

test("UI-HINT: de keuze is die van de definitie: soort, clues, persoon, cellen en vorige hints gelijk aan het orakel, op elke testpuzzel met een leeg bord en met willekeurige foutloze borden (keuze 4 en 5, gelijke stand)", async () => {
  const subjects = await solvable();
  assert.ok(subjects.length >= 27, `${subjects.length} puzzels`);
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
  assert.ok(seen.place >= 100 && seen.narrow >= 50, JSON.stringify(seen));
});

test("UI-HINT: ook in een reeks met vorige hints is elke hint die van het orakel (keuze, reeks)", async () => {
  const seen = { needed: 0, notNeeded: 0 };
  for (const subject of await solvable()) {
    for (const { board: on, previous, hint } of follow(subject, board()).slice(1, -1)) {
      assert.deepEqual(hint, oracle(subject, on, previous), `${subject.name}, ${JSON.stringify([[...on.placements], previous])}`);
      if (previous.length > 0 && "usesPrevious" in hint) seen[hint.usesPrevious ? "needed" : "notNeeded"]++;
    }
  }
  assert.ok(seen.needed >= 20 && seen.notNeeded >= 20, JSON.stringify(seen));
});

test("UI-HINT: een hint is altijd waar en noemt hoogstens 2 clues bij makkelijk en 3 bij gemiddeld; een goed bord geeft nooit een fouthint; de reeks eindigt met iedereen op zijn cel (L-9, D-3, D-6)", async () => {
  const most = { makkelijk: 0, gemiddeld: 0, moeilijk: 0 };
  for (const [index, subject] of (await solvable()).entries()) {
    const { name, puzzle, solution, k } = subject;
    const random = randomSource(1630 + index);
    for (const start of [board(), goodBoard(subject, random, 0, 0.3), goodBoard(subject, random, 0.3, 0.3), goodBoard(subject, random, 0.5, 0)]) {
      const steps = follow(subject, start);
      for (const { board: on, previous, hint } of steps.slice(0, -1)) {
        assert.ok(hint.kind === "place" || hint.kind === "narrow", `${name}: ${hint.kind}`);
        assert.ok(hint.clues.length <= k, `${name}: ${hint.clues.length} clues`);
        most[puzzle.difficulty] = Math.max(most[puzzle.difficulty], hint.clues.length);
        assert.ok(hint.remaining.some((cell) => cellKey(cell) === cellKey(solution[hint.person]!)), `${name}: ${hint.person}`);
        assert.equal(hint.remaining.length === 1, hint.kind === "place", name);
        // Overblijven en wegvallen vormen samen de stand van de hint, allebei in leesvolgorde.
        const person = puzzle.persons.findIndex((candidate) => candidate.name === hint.person);
        const inReadingOrder = (cells: readonly Cell[]): Cell[] => [...cells].sort(([r, c], [s, d]) => r - s || c - d);
        assert.deepEqual(inReadingOrder([...hint.remaining, ...hint.struck]), stateOf(subject, on, previous)[person], name);
        assert.deepEqual(hint.struck, inReadingOrder(hint.struck), name);
      }
      const last = steps.at(-1)!;
      assert.deepEqual(last.hint, { kind: "allPlaced" }, name);
      assert.deepEqual(Object.fromEntries(puzzle.persons.map((person) => [person.name, last.board.placements.get(person.name)])), solution, name);
    }
  }
  assert.deepEqual(most, { makkelijk: 2, gemiddeld: 3, moeilijk: 0 });
});

test("UI-HINT: op een willekeurig bord met fouten noemt de hint de eerste verkeerde persoon in de volgorde van persons, en anders de eerste verkeerde streep (fout op het bord, L-7)", () => {
  const seen = { wrongPerson: 0, wrongCross: 0 };
  STORED.filter(({ solved }) => solved).forEach((subject, index) => {
    const { name, puzzle, solution, hint: find } = subject;
    const random = randomSource(16300 + index);
    for (let i = 0; i < 60; i++) {
      const free = startCells(puzzle);
      const wrongRate = i % 2 === 0 ? 0 : 0.6;
      const placements: Record<string, Cell> = {};
      for (const person of [...puzzle.persons].reverse()) {
        if (random() < 0.5) continue;
        const own = free.findIndex((cell) => cellKey(cell) === cellKey(solution[person.name]!));
        const [cell] = free.splice(own < 0 || random() < wrongRate ? Math.floor(random() * free.length) : own, 1);
        placements[person.name] = cell!;
      }
      const crossed = free.filter(() => random() < 0.2).reverse();
      const wrong = puzzle.persons.find((person) => person.name in placements && cellKey(placements[person.name]!) !== cellKey(solution[person.name]!));
      const own = new Set(Object.values(solution).map(cellKey));
      const wrongCross = [...crossed].reverse().find((cell) => own.has(cellKey(cell)));
      if (wrong === undefined && wrongCross === undefined) continue;
      const expected: Hint = wrong !== undefined ? { kind: "wrongPerson", person: wrong.name } : { kind: "wrongCross", cell: wrongCross! };
      assert.deepEqual(find(board(placements, crossed), []), expected, `${name}: ${JSON.stringify([placements, crossed])}`);
      seen[wrong !== undefined ? "wrongPerson" : "wrongCross"]++;
    }
  });
  assert.ok(seen.wrongPerson >= 100 && seen.wrongCross >= 50, JSON.stringify(seen));
});

test("UI-HINT: een puzzel met graad moeilijk of een onbekende graad heeft geen hint en geeft een fout (D-4)", () => {
  for (const difficulty of ["moeilijk", "onbekend"]) {
    assert.throws(() => prepareHint({ ...stored("landhuis-6x6").puzzle, difficulty: difficulty as Difficulty }), /graad/, difficulty);
  }
});

test("ALG: een hint zoeken wijzigt puzzel, bord en vorige hints niet, deelt er geen cellen mee, en hangt niet af van een vorige aanroep of van de volgorde van plaatsingen en strepen", () => {
  const { puzzle, solution, hint: find } = stored("feest-6x6");
  const on = board({ Ruben: solution.Ruben!, Koen: solution.Koen! }, [[5, 5], [0, 0]]);
  const femke: PreviousHint = { person: "Femke", remaining: [[0, 1], [1, 1]] };
  const joost: PreviousHint = { person: "Joost", remaining: [[5, 0], [5, 2]] };
  const input = structuredClone({ puzzle, on, femke, joost });
  const first = find(on, [femke, joost]);
  const second = find(board(), [femke]);
  const copy = structuredClone([first, second]);
  assert.deepEqual({ puzzle, on, femke, joost }, input);
  // Wie een hint aanpast, verandert geen volgende hint.
  for (const hint of [first, second]) {
    assert.ok(hint.kind === "place" || hint.kind === "narrow");
    assert.ok(hint === first || hint.struck.length > 0);
    for (const cell of [...hint.remaining, ...hint.struck]) cell[0] = -1;
  }
  const reversed = board({ Koen: solution.Koen!, Ruben: solution.Ruben! }, [[0, 0], [5, 5]]);
  assert.deepEqual([find(reversed, [joost, femke]), find(board(), [femke])], copy);
});
