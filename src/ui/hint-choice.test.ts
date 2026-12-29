import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { board, checkTrue, compareChoices, compareSeries, follow, randomSource, subjectOf, type Subject } from "../hint-oracle-fixture.js";
import { parsePuzzle, type Cell, type Difficulty, type Puzzle } from "../model/puzzle.js";
import { parseSolution } from "../model/solution.js";
import { MEDIUM_SNAPSHOT_SEEDS, SNAPSHOT_SEEDS, snapshotName } from "../publish/snapshot-seeds.js";
import { startCells } from "../solver/solve-cases-fixture.js";
import { solve } from "../solver/solve.js";
import { loadGoldenFixtures } from "../verifier/golden-fixtures.js";
import { cellKey } from "./cell-key.js";
import { clueSentence } from "./clue-sentence.js";
import { prepareHint, type Hint, type PreviousHint } from "./hint-choice.js";

/*
 * De keuze van de hint (UI-HINT, besluit V87): de scenario's van issue #163, en een vergelijking
 * met een eenvoudig orakel (src/hint-oracle-fixture.ts) op de puzzels uit de repo. Dezelfde
 * vergelijking op de overige testpuzzels staat in src/site-builder.test.ts: die maakt ze al.
 */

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

function stored(name: string): Subject {
  const found = STORED.find((subject) => subject.name === name);
  assert.ok(found, name);
  return found;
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

/** De puzzels uit de repo die de denkstappen van hun graad oplossen. */
const SOLVABLE = STORED.filter(({ solved }) => solved);

test("UI-HINT: de keuze is die van de definitie: soort, clues, persoon, cellen en vorige hints gelijk aan het orakel, op de puzzels uit de repo, met een leeg bord en met willekeurige foutloze borden (keuze 4 en 5, gelijke stand)", () => {
  assert.equal(SOLVABLE.length, 8);
  const seen = compareChoices(SOLVABLE);
  assert.ok(seen.place >= 30 && seen.narrow >= 15, JSON.stringify(seen));
});

test("UI-HINT: ook in een reeks met vorige hints is elke hint die van het orakel, op de puzzels uit de repo (keuze, reeks)", () => {
  const seen = compareSeries(SOLVABLE);
  assert.ok(seen.needed >= 5 && seen.notNeeded >= 5, JSON.stringify(seen));
});

test("UI-HINT: een hint is altijd waar en noemt hoogstens 2 clues bij makkelijk en 3 bij gemiddeld; een goed bord geeft nooit een fouthint; de reeks eindigt met iedereen op zijn cel (L-9, D-3, D-6)", () => {
  assert.deepEqual(checkTrue(SOLVABLE), { makkelijk: 2, gemiddeld: 3, moeilijk: 0 });
});

test("UI-HINT: een persoon staat verkeerd als hij niet op zijn cel uit de oplossing staat, en een doorstreping is verkeerd op een cel uit de oplossing: elke persoon en elke cel van elke puzzel uit de repo die de denkstappen oplossen (fout op het bord, L-6, L-7)", () => {
  for (const { name, puzzle, solution, isWrong } of SOLVABLE) {
    const own = new Set(Object.values(solution).map(cellKey));
    for (const cell of startCells(puzzle)) {
      assert.equal(isWrong({ person: null, cell }), own.has(cellKey(cell)), `${name}: streep op ${cellKey(cell)}`);
      for (const person of puzzle.persons) {
        assert.equal(isWrong({ person: person.name, cell }), cellKey(solution[person.name]!) !== cellKey(cell), `${name}: ${person.name} op ${cellKey(cell)}`);
      }
    }
  }
});

test("UI-HINT: lossen de denkstappen de puzzel niet op, dan telt de eindstand: een persoon staat verkeerd buiten zijn eindstand, en een doorstreping is alleen verkeerd op de enige cel van een persoon: villa-6x6 met k = 2 (fout op het bord, L-6)", () => {
  const puzzle: Puzzle = { ...stored("villa-6x6").puzzle, difficulty: "makkelijk" };
  const { isWrong } = prepareHint(puzzle);
  const { solved, candidates } = solve(puzzle, 2);
  assert.ok(!solved && candidates.some((cells) => cells.length === 1) && candidates.some((cells) => cells.length > 1));
  for (const cell of startCells(puzzle)) {
    const has = (cells: readonly Cell[]): boolean => cells.some((other) => cellKey(other) === cellKey(cell));
    assert.equal(isWrong({ person: null, cell }), candidates.some((cells) => cells.length === 1 && has(cells)), `streep op ${cellKey(cell)}`);
    for (const [person, { name }] of puzzle.persons.entries()) assert.equal(isWrong({ person: name, cell }), !has(candidates[person]!), `${name} op ${cellKey(cell)}`);
  }
});

test("UI-HINT: op een willekeurig bord met fouten noemt de hint de eerste verkeerde persoon in de volgorde van persons, en anders de eerste verkeerde streep (fout op het bord, L-7)", () => {
  const seen = { wrongPerson: 0, wrongCross: 0 };
  SOLVABLE.forEach((subject, index) => {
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
