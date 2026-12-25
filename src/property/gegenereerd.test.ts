import { test } from "node:test";
import assert from "node:assert/strict";
import { failingClues } from "../clues/failing-clues.js";
import { generateCandidate } from "../generator/generate-candidate.js";
import { OBJECT_CATALOG } from "../model/catalog.js";
import type { Cell, Puzzle } from "../model/puzzle.js";
import type { Solution } from "../model/solution.js";
import { solve } from "../solver/solve.js";
import { clueSentence } from "../ui/clue-sentence.js";
import { deduce } from "../verifier/deduce.js";
import { verifyPuzzle } from "../verifier/verify.js";
import { randomSeeds } from "./property.js";

/*
 * Aanvullingen op de property-test van story 6e (spec §7: Property-based en Kruiscontrole),
 * met kandidaten van de generator uit een eigen reeks willekeurige seeds (vaste fast-check-seed).
 * De controles in property.ts gebruiken de verifier, de solver en `failingClues` om een
 * kandidaat te beoordelen. Dit bestand controleert wat daar niet onafhankelijk gebeurt:
 * - een eigen orakel voor R-PLACE en R-KILL, dat geen code van de verifier of de solver gebruikt;
 * - brute force over alle plaatsingen (N = 4 en 5): de generator, de verifier en de brute force
 *   vinden dezelfde enige oplossing, ook als een clue ontbreekt (S-1);
 * - de kruiscontrole van solver en denkstappen van de verifier bij k = 0, 1 en 3, en op
 *   puzzels met een clue weggelaten of omgedraaid, waar de stand niet triviaal is (L-6, L-10);
 * - de zinnen van alle clues van een kandidaat (T-1, T-9).
 *
 * Deze controles zijn een steekproef: de volle set draait in de job `property`.
 */

const SAMPLE_FAST_CHECK_SEED = 551;
const SAMPLE_SEEDS = await randomSeeds(SAMPLE_FAST_CHECK_SEED, 60);

interface Candidate {
  seed: string;
  puzzle: Puzzle;
  solution: Solution;
}

const CACHE = new Map<number, Candidate[]>();

/** De eerste `count` kandidaten van rastergrootte `size` uit de seeds van de steekproef. */
function candidates(size: number, count: number): Candidate[] {
  const found = CACHE.get(size) ?? [];
  CACHE.set(size, found);
  for (let index = 0; found.length < count && index < SAMPLE_SEEDS.length; index++) {
    const seed = SAMPLE_SEEDS[index];
    if (seed === undefined || found.some((candidate) => candidate.seed === seed)) {
      continue;
    }
    const result = generateCandidate(seed, "makkelijk", { size });
    if (result.ok) {
      found.push({ seed, puzzle: result.puzzle, solution: result.solution });
    }
  }
  assert.ok(found.length >= count, `minder dan ${count} kandidaten van ${size}×${size} in de seeds van de steekproef`);
  return found.slice(0, count);
}

const SIZES = [
  { size: 4, count: 12 },
  { size: 5, count: 6 },
  { size: 6, count: 3 },
] as const;

// --- Een eigen orakel voor R-PLACE en R-KILL ---------------------------------------------------

/** De namen van de regels die een plaatsing (één cel per persoon, in de volgorde van `persons`) schendt. */
function orakel(puzzle: Puzzle): (cells: readonly Cell[]) => string[] {
  const blocked = new Set(
    puzzle.objects.filter((object) => OBJECT_CATALOG[object.type] === "blocking").flatMap((object) => object.cells.map((cell) => cell.join())),
  );
  const victim = puzzle.persons.findIndex((person) => person.role === "victim");
  const roomOf = ([row, col]: Cell): string | undefined => puzzle.roomGrid[row]?.[col];
  return (cells) => {
    const broken: string[] = [];
    if (new Set(cells.map(([row]) => row)).size !== cells.length) broken.push("R-PLACE-1");
    if (new Set(cells.map(([, col]) => col)).size !== cells.length) broken.push("R-PLACE-2");
    if (new Set(cells.map((cell) => cell.join())).size !== cells.length) broken.push("R-PLACE-3");
    if (cells.some((cell) => blocked.has(cell.join()))) broken.push("R-PLACE-4");
    const victimCell = cells[victim];
    const together = victimCell === undefined ? [] : cells.filter((cell) => roomOf(cell) === roomOf(victimCell));
    if (together.length !== 2) broken.push("R-KILL-1");
    return broken;
  };
}

function placementOf(puzzle: Puzzle, solution: Solution): Cell[] {
  return puzzle.persons.map((person) => {
    const cell = solution.placements[person.name];
    assert.ok(cell !== undefined, `geen cel voor ${person.name}`);
    return cell;
  });
}

function solutionOf(puzzle: Puzzle, cells: readonly Cell[]): Solution {
  return { formatVersion: 1, placements: Object.fromEntries(puzzle.persons.map((person, index) => [person.name, cells[index] as Cell])) };
}

for (const { size, count } of SIZES) {
  test(`R-GRID-2: elke kandidaat van N = ${size} uit willekeurige seeds heeft precies dat raster: size, roomGrid ${size}×${size} en ${size} personen met één slachtoffer`, () => {
    for (const { seed, puzzle } of candidates(size, count)) {
      assert.equal(puzzle.size, size, seed);
      assert.equal(puzzle.roomGrid.length, size, seed);
      assert.ok(
        puzzle.roomGrid.every((row) => row.length === size),
        seed,
      );
      assert.equal(puzzle.persons.length, size, seed);
      assert.equal(puzzle.persons.filter((person) => person.role === "victim").length, 1, seed);
    }
  });

  test(`R-PLACE-1: de oplossing van elke kandidaat van N = ${size} haalt een eigen orakel zonder verifier of solver (R-PLACE-2, R-PLACE-3, R-PLACE-4, R-KILL-1, R-KILL-2) en maakt elke clue waar`, () => {
    for (const { seed, puzzle, solution } of candidates(size, count)) {
      const cells = placementOf(puzzle, solution);
      assert.deepEqual(orakel(puzzle)(cells), [], seed);
      assert.deepEqual(Object.keys(solution.placements).sort(), puzzle.persons.map((person) => person.name).sort(), seed);

      // R-KILL-2: de moordenaar is de enige verdachte in de kamer van het slachtoffer, en de verifier noemt dezelfde.
      const victim = puzzle.persons.findIndex((person) => person.role === "victim");
      const room = (cell: Cell | undefined): string | undefined => (cell === undefined ? undefined : puzzle.roomGrid[cell[0]]?.[cell[1]]);
      const killers = puzzle.persons.filter((_, index) => index !== victim && room(cells[index]) === room(cells[victim]));
      assert.equal(killers.length, 1, seed);
      assert.equal(verifyPuzzle(puzzle).killer, killers[0]?.name, seed);

      assert.deepEqual(failingClues(puzzle, solution), [], seed);
    }
  });
}

test("ALG: het eigen orakel ziet elke schending: twee personen in één rij, in één kolom, in één cel, op een blokkerend object, en een kamer van het slachtoffer met drie of één persoon", () => {
  const { puzzle, solution } = candidates(4, 1)[0] as Candidate;
  const base = placementOf(puzzle, solution);
  const check = orakel(puzzle);
  assert.deepEqual(check(base), []);

  const move = (index: number, cell: Cell): Cell[] => base.map((old, other) => (other === index ? cell : old));
  const [first, second] = base as [Cell, Cell];
  assert.ok(check(move(1, [first[0], second[1]])).includes("R-PLACE-1"));
  assert.ok(check(move(1, [second[0], first[1]])).includes("R-PLACE-2"));
  assert.ok(check(move(1, first)).includes("R-PLACE-3"));
  const wall = puzzle.objects.find((object) => OBJECT_CATALOG[object.type] === "blocking")?.cells[0];
  assert.ok(wall !== undefined, "de kandidaat heeft geen blokkerend object");
  assert.ok(check(move(0, wall)).includes("R-PLACE-4"));

  // Een persoon erbij of eruit in de kamer van het slachtoffer.
  const victim = puzzle.persons.findIndex((person) => person.role === "victim");
  const victimCell = base[victim] as Cell;
  const victimRoom = puzzle.roomGrid[victimCell[0]]?.[victimCell[1]] as string;
  const inRoom = (index: number): boolean => puzzle.roomGrid[(base[index] as Cell)[0]]?.[(base[index] as Cell)[1]] === victimRoom;
  const outside = base.findIndex((_, index) => !inRoom(index));
  assert.ok(outside >= 0, "alle personen staan in de kamer van het slachtoffer");
  const three = structuredClone(puzzle);
  const [outsideRow, outsideCol] = base[outside] as Cell;
  (three.roomGrid[outsideRow] as string[])[outsideCol] = victimRoom;
  assert.ok(orakel(three)(base).includes("R-KILL-1"));
  const alone = structuredClone(puzzle);
  const killer = base.findIndex((_, index) => index !== victim && inRoom(index));
  const [killerRow, killerCol] = base[killer] as Cell;
  const other = puzzle.roomGrid.flat().find((room) => room !== victimRoom) as string;
  (alone.roomGrid[killerRow] as string[])[killerCol] = other;
  assert.ok(orakel(alone)(base).includes("R-KILL-1"));
});

// --- Brute force over alle plaatsingen (N = 4 en 5) --------------------------------------------

function permutations(size: number): number[][] {
  const result: number[][] = [];
  const build = (prefix: number[], rest: number[]): void => {
    if (rest.length === 0) {
      result.push(prefix);
      return;
    }
    rest.forEach((value, index) => {
      build([...prefix, value], rest.filter((_, other) => other !== index));
    });
  };
  build([], Array.from({ length: size }, (_, index) => index));
  return result;
}

const PERMUTATIONS = new Map<number, number[][]>();

/** Alle plaatsingen van de personen over rijen en kolommen (n! × n!) die het orakel en alle clues halen. */
function bruteForce(puzzle: Puzzle): Solution[] {
  const perms = PERMUTATIONS.get(puzzle.size) ?? permutations(puzzle.size);
  PERMUTATIONS.set(puzzle.size, perms);
  const check = orakel(puzzle);
  const found: Solution[] = [];
  for (const rows of perms) {
    for (const cols of perms) {
      const cells = puzzle.persons.map((_, person): Cell => [rows[person] as number, cols[person] as number]);
      if (check(cells).length > 0) continue;
      const solution = solutionOf(puzzle, cells);
      if (failingClues(puzzle, solution).length === 0) found.push(solution);
    }
  }
  return found;
}

/** Elke puzzel waarin één clue van een verdachte of één globale clue ontbreekt, met de verwijzing naar die clue. */
function withoutOneClue(puzzle: Puzzle): Array<{ label: string; puzzle: Puzzle }> {
  const result: Array<{ label: string; puzzle: Puzzle }> = [];
  puzzle.persons.forEach((person, owner) => {
    if (person.role === "victim") return;
    person.clues.forEach((_, index) => {
      const copy = structuredClone(puzzle);
      copy.persons[owner]?.clues.splice(index, 1);
      result.push({ label: `clue ${index} van ${person.name}`, puzzle: copy });
    });
  });
  puzzle.globalClues.forEach((_, index) => {
    const copy = structuredClone(puzzle);
    copy.globalClues.splice(index, 1);
    result.push({ label: `globale clue ${index}`, puzzle: copy });
  });
  return result;
}

test("V-UNIQUE: brute force over alle n! × n! plaatsingen vindt bij elke kandidaat van N = 4 en N = 5 precies één oplossing: die van de generator en van de verifier", () => {
  for (const { size, count } of [
    { size: 4, count: 12 },
    { size: 5, count: 4 },
  ]) {
    for (const { seed, puzzle, solution } of candidates(size, count)) {
      const found = bruteForce(puzzle);
      assert.equal(found.length, 1, `${seed} bij N = ${size}`);
      assert.deepEqual(found[0], solution, `${seed} bij N = ${size}`);
      assert.deepEqual(verifyPuzzle(puzzle).solution, solution, `${seed} bij N = ${size}`);
    }
  }
});

test("S-1: ook zonder een clue telt de verifier even veel oplossingen als brute force (1, of twee of meer), en met minstens één clue weg zijn het er meerdere", () => {
  let multiple = 0;
  let compared = 0;
  for (const { size, count } of [
    { size: 4, count: 12 },
    { size: 5, count: 3 },
  ]) {
    for (const { seed, puzzle } of candidates(size, count)) {
      for (const { label, puzzle: mutant } of withoutOneClue(puzzle)) {
        const verdict = verifyPuzzle(mutant);
        // Heeft een verdachte geen clue meer (R-CLUE-0), dan doorzoekt de verifier de puzzel niet (S-1).
        if (verdict.errors.length > 0) continue;
        const expected = Math.min(bruteForce(mutant).length, 2);
        assert.equal(verdict.solutionCount, expected, `${seed} zonder ${label} bij N = ${size}`);
        compared += 1;
        if (expected === 2) multiple += 1;
      }
    }
  }
  assert.ok(compared >= 20, `te weinig puzzels vergeleken: ${compared}`);
  assert.ok(multiple >= 5, "te weinig puzzels zonder clue met meerdere oplossingen: de vergelijking bewijst niets over S-1");
});

// --- Kruiscontrole van solver en denkstappen van de verifier ---------------------------------

type Candidates = Cell[][];

const hasCell = (cells: Cell[], [row, col]: Cell): boolean => cells.some(([r, c]) => r === row && c === col);

/** Is `inner` per persoon een deel van `outer`? */
const isSubset = (inner: Candidates, outer: Candidates): boolean =>
  inner.every((cells, person) => cells.every((cell) => hasCell(outer[person] ?? [], cell)));

function assertSameAfterSteps(puzzle: Puzzle, ks: readonly number[], label: string): Map<number, Candidates> {
  const byK = new Map<number, Candidates>();
  for (const k of ks) {
    const solver = solve(puzzle, k);
    const steps = deduce(puzzle, k);
    assert.equal(steps.solved, solver.solved, `${label}, k = ${k}: opgelost`);
    assert.deepEqual(steps.candidates, solver.candidates, `${label}, k = ${k}: mogelijke cellen`);
    assert.deepEqual(steps.solution, solver.solution, `${label}, k = ${k}: oplossing`);
    // L-10: heeft één persoon geen cel meer, dan niemand.
    if (solver.candidates.some((cells) => cells.length === 0)) {
      assert.ok(
        solver.candidates.every((cells) => cells.length === 0),
        `${label}, k = ${k}: een persoon zonder cel, de anderen niet`,
      );
    }
    byK.set(k, solver.candidates);
  }
  return byK;
}

for (const { size, count, ks } of [
  { size: 4, count: 8, ks: [0, 1, 2, 3] },
  { size: 5, count: 5, ks: [0, 1, 2, 3] },
  { size: 6, count: 3, ks: [0, 1] },
]) {
  test(`L-6: bij elke kandidaat van N = ${size} houden de deductie-solver en de denkstappen van de verifier bij k = ${ks.join(", ")} dezelfde mogelijke cellen over, die bij een grotere k alleen kleiner worden (L-6) en de oplossing nooit wegstrepen (L-9)`, { timeout: 300_000 }, () => {
    let unsolved = 0;
    for (const { seed, puzzle, solution } of candidates(size, count)) {
      const byK = assertSameAfterSteps(puzzle, ks, `${seed} bij N = ${size}`);
      const cells = placementOf(puzzle, solution);
      let previous: Candidates | undefined;
      for (const k of ks) {
        const current = byK.get(k) as Candidates;
        // L-9: de cel van de oplossing blijft voor elke persoon mogelijk.
        cells.forEach((cell, person) => {
          assert.ok(hasCell(current[person] ?? [], cell), `${seed}, k = ${k}: de oplossing van persoon ${person} is weggestreept`);
        });
        // L-6: meer clues in een denkstap laat nooit meer cellen over.
        if (previous !== undefined) assert.ok(isSubset(current, previous), `${seed}: bij k = ${k} zijn er cellen bijgekomen`);
        previous = current;
        if (k < 2 && current.some((person) => person.length > 1)) unsolved += 1;
      }
    }
    // Bij k < 2 is de stand niet triviaal: er blijft bij minstens één kandidaat iets te kiezen.
    assert.ok(unsolved >= 1, "bij k = 0 en 1 is elke kandidaat al opgelost: de vergelijking bewijst niets over de tussenstanden");
  });
}

for (const { size, count, ks } of [
  { size: 4, count: 5, ks: [0, 1, 2] },
  // Bij N = 5 laat pas de vierde kandidaat van de steekproef met een omgedraaide clue een persoon zonder cel.
  { size: 5, count: 4, ks: [0, 1, 2] },
]) {
  test(`L-10: bij puzzels van N = ${size} zonder een clue en met een omgedraaide clue, de standen waar de denkstappen vastlopen of een persoon geen cel houdt, komen de solver en de denkstappen van de verifier op hetzelfde uit`, { timeout: 300_000 }, () => {
    let emptied = 0;
    let stuck = 0;
    for (const { seed, puzzle, solution } of candidates(size, count)) {
      const cells = placementOf(puzzle, solution);
      for (const { label, puzzle: mutant } of withoutOneClue(puzzle)) {
        const byK = assertSameAfterSteps(mutant, ks, `${seed} zonder ${label}`);
        // L-9: de oplossing van de oorspronkelijke puzzel is ook een oplossing zonder die clue.
        for (const k of ks) {
          cells.forEach((cell, person) => {
            assert.ok(hasCell(byK.get(k)?.[person] ?? [], cell), `${seed} zonder ${label}, k = ${k}`);
          });
        }
        if ((byK.get(2) ?? []).some((person) => person.length > 1)) stuck += 1;
      }

      // Eén clue omgedraaid: de oorspronkelijke oplossing is dan verworpen.
      const flips: Array<{ label: string; puzzle: Puzzle }> = [];
      puzzle.persons.forEach((person, owner) => {
        person.clues.forEach((clue, index) => {
          if (person.role === "victim" || clue.type === "R-KILL-1") return;
          const copy = structuredClone(puzzle);
          const target = copy.persons[owner]?.clues;
          if (target !== undefined) target[index] = { ...clue, negated: clue.negated !== true };
          flips.push({ label: `clue ${index} van ${person.name} omgedraaid`, puzzle: copy });
        });
      });
      for (const { label, puzzle: mutant } of flips) {
        const byK = assertSameAfterSteps(mutant, ks, `${seed}, ${label}`);
        if ((byK.get(2) ?? []).some((person) => person.length === 0)) emptied += 1;
      }
    }
    assert.ok(stuck >= 1, "geen enkele puzzel zonder clue loopt vast met k = 2");
    assert.ok(emptied >= 1, "geen enkele omgedraaide clue laat een persoon zonder cel: L-10 is niet getoetst");
  });
}

// --- De zinnen (T-1, T-9, UI-CLUE-ERROR) -------------------------------------------------------

for (const { size, count } of SIZES) {
  test(`T-1: elke clue van elke kandidaat van N = ${size} heeft een zin, en twee clues die verschillen geven nooit dezelfde zin (T-9)`, () => {
    for (const { seed, puzzle } of candidates(size, count)) {
      const bySentence = new Map<string, string>();
      const add = (clue: Parameters<typeof clueSentence>[0], owner: string | null): void => {
        const sentence = clueSentence(clue, owner, puzzle);
        assert.match(sentence, /^\p{Lu}.*\.$/u, `${seed}: ${sentence}`);
        const key = JSON.stringify({ ...clue, negated: (clue as { negated?: boolean }).negated === true });
        // Dezelfde zin hoort bij dezelfde clue: dezelfde clue bij twee personen mag.
        assert.equal(bySentence.get(sentence) ?? key, key, `${seed}: twee verschillende clues met de zin ${JSON.stringify(sentence)}`);
        bySentence.set(sentence, key);
      };
      for (const person of puzzle.persons) {
        for (const clue of person.clues) add(clue, person.name);
      }
      for (const clue of puzzle.globalClues) add(clue, null);
      assert.ok(bySentence.size >= puzzle.persons.length, seed);
    }
  });
}
