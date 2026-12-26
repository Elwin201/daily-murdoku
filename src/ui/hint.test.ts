import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import type { ClueRef } from "../clues/failing-clues.js";
import { parsePuzzle, type Cell, type Difficulty, type Puzzle } from "../model/puzzle.js";
import { parseSolution, type Solution } from "../model/solution.js";
import { solve, type SolveStep } from "../solver/solve.js";
import { cellKey } from "./board.js";
import { NO_NEW_HINT, firstUnprocessedStep, hintK, hintSteps, hintText, isHint } from "./hint.js";
import { isBlocked } from "./play-state.js";

/*
 * UI-HINT (besluiten V84 en V86): de keuze van de stap en de tekst van de hint, zonder DOM. De
 * verwachte hints in de voorbeelden komen uit de stories (issues #134 en #145) en zijn berekend
 * met de solver; de borden zijn gebouwd zoals in de story: personen op hun cel uit de oplossing, en de cellen van
 * eerdere stappen doorgestreept.
 */

const GOLDEN_URL = new URL("../../src/fixtures/golden/", import.meta.url);

const GOLDEN_NAMES: readonly string[] = readdirSync(GOLDEN_URL)
  .filter((file) => file.endsWith(".puzzle.json"))
  .map((file) => file.slice(0, -".puzzle.json".length))
  .sort();

function golden(name: string): Puzzle {
  const parsed = parsePuzzle(readFileSync(new URL(`${name}.puzzle.json`, GOLDEN_URL), "utf8"));
  assert.ok(parsed.ok, `golden fixture ${name} is niet in te lezen`);
  return parsed.value;
}

function goldenSolution(name: string): Solution {
  const parsed = parseSolution(readFileSync(new URL(`${name}.solution.json`, GOLDEN_URL), "utf8"));
  assert.ok(parsed.ok, `oplossing van ${name} is niet in te lezen`);
  return parsed.value;
}

/** De `k` van de graad van een golden fixture (D-3, D-6), los van de code onder test. */
function kOf(puzzle: Puzzle): number {
  const k = { makkelijk: 2, gemiddeld: 3, moeilijk: undefined }[puzzle.difficulty];
  assert.ok(k !== undefined, "geen k voor deze graad");
  return k;
}

interface Board {
  placements: ReadonlyMap<string, Cell>;
  crossed: ReadonlySet<string>;
}

function board(placements: Record<string, Cell> = {}, crossed: readonly Cell[] = []): Board {
  return { placements: new Map(Object.entries(placements)), crossed: new Set(crossed.map(cellKey)) };
}

/** De hint op dit bord, zoals de pagina hem maakt. */
function hintOn(puzzle: Puzzle, on: Board): string {
  return hintText(puzzle, firstUnprocessedStep(hintSteps(puzzle), on));
}

/**
 * De cellen die stap 1 tot en met `upTo` (1-gebaseerd) wegstrepen, behalve `except` en de cellen
 * waar iemand staat: het bord van de story om een latere stap op te roepen.
 */
function crossedBySteps(steps: readonly SolveStep[], upTo: number, except: readonly Cell[], placed: Record<string, Cell>): Cell[] {
  const skip = new Set([...except, ...Object.values(placed)].map(cellKey));
  const cells = new Map<string, Cell>();
  for (const step of steps.slice(0, upTo)) {
    for (const { cells: struck } of step.struck) {
      for (const cell of struck) if (!skip.has(cellKey(cell))) cells.set(cellKey(cell), cell);
    }
  }
  return [...cells.values()];
}

test("UI-HINT: de stappenlog van de hint is bij makkelijk die van solve(puzzel, 2) en bij gemiddeld die van solve(puzzel, 3), vanaf de beginstand (L-8, D-3, D-6)", () => {
  const seen = new Set<Difficulty>();
  for (const name of GOLDEN_NAMES) {
    const puzzle = golden(name);
    seen.add(puzzle.difficulty);
    assert.deepEqual(hintSteps(puzzle), solve(puzzle, kOf(puzzle)).steps, name);
  }
  assert.deepEqual([...seen].sort(), ["gemiddeld", "makkelijk"]);
  // Bij villa-6x6 maakt de k verschil: met k = 2 mist de stap met drie clues.
  const villa = golden("villa-6x6");
  assert.notDeepEqual(hintSteps(villa), solve(villa, 2).steps);
});

test("UI-HINT: de k volgt uit difficulty, niet uit de puzzel zelf: villa-6x6 als makkelijk rekent met k = 2 (D-3, D-6)", () => {
  const villa = golden("villa-6x6");
  assert.deepEqual(hintSteps({ ...villa, difficulty: "makkelijk" }), solve(villa, 2).steps);
});

test("UI-HINT: alleen makkelijk en gemiddeld hebben een k voor de hint; bij moeilijk of een onbekende graad is er geen, en geeft hintSteps een fout (D-3, D-4, D-6)", () => {
  assert.equal(hintK("makkelijk"), 2);
  assert.equal(hintK("gemiddeld"), 3);
  for (const difficulty of ["moeilijk", "Gemiddeld", "", "constructor", undefined]) {
    assert.equal(hintK(difficulty as Difficulty), undefined, String(difficulty));
    assert.throws(() => hintSteps({ ...golden("landhuis-6x6"), difficulty: difficulty as Difficulty }), /graad/, String(difficulty));
  }
});

test("UI-HINT: op een leeg bord noemt de hint de clue van de eerste denkstap (L-1)", () => {
  assert.equal(hintOn(golden("landhuis-6x6"), board()), 'Hint: kijk naar de clue "Stond naast een tafel." bij Henk.');
  assert.equal(hintOn(golden("feest-6x6"), board()), 'Hint: kijk naar de clue "Zat op een kruk." bij Femke.');
  const steps = hintSteps(golden("landhuis-6x6"));
  assert.equal(firstUnprocessedStep(steps, board()), steps[0]);
});

test("UI-HINT: de hint houdt rekening met wie er al op het bord staat (UI-PLACE)", () => {
  assert.equal(hintOn(golden("landhuis-6x6"), board({ Henk: [0, 5] })), 'Hint: kijk naar de clue "Was in de Hal." bij Julia.');
});

test("UI-HINT: doorstrepingen tellen als verwerkt: zijn de cellen van stap 1 voor Henk doorgestreept, dan noemt de hint stap 2 (UI-CROSS)", () => {
  const puzzle = golden("landhuis-6x6");
  const steps = hintSteps(puzzle);
  const first = steps[0];
  assert.ok(first !== undefined && first.struck.length === 1 && first.struck[0]?.person === "Henk");
  const crossed = first.struck[0]?.cells ?? [];
  assert.equal(firstUnprocessedStep(steps, board({}, crossed)), steps[1]);
  assert.equal(hintOn(puzzle, board({}, crossed)), 'Hint: kijk naar de clue "Was in de Hal." bij Julia.');
  // Eén cel minder doorgestreept, en stap 1 is niet verwerkt.
  assert.equal(firstUnprocessedStep(steps, board({}, crossed.slice(1))), first);
});

test("UI-HINT: een foute doorstreping, op de cel van Henk in de oplossing, meldt de hint niet (L-9)", () => {
  const text = hintOn(golden("landhuis-6x6"), board({}, [[0, 5]]));
  assert.equal(text, 'Hint: kijk naar de clue "Stond naast een tafel." bij Henk.');
  assert.doesNotMatch(text, /rij|kolom|doorgestreept/i);
});

test("UI-HINT: een paar is verwerkt als een ander in de rij of kolom van de cel staat, of op de cel zelf (UI-DIM)", () => {
  const steps: SolveStep[] = [{ kind: "row", index: 0, struck: [{ person: "A", cells: [[0, 0]] }] }];
  assert.equal(firstUnprocessedStep(steps, board()), steps[0]);
  // Een ander in dezelfde rij, in dezelfde kolom of op de cel zelf.
  for (const at of [[0, 3], [4, 0], [0, 0]] as Cell[]) {
    assert.equal(firstUnprocessedStep(steps, board({ B: at })), undefined, `B op ${cellKey(at)}`);
  }
  // Een ander die niet in rij 0 en niet in kolom 0 staat, verwerkt niets.
  assert.equal(firstUnprocessedStep(steps, board({ B: [1, 1] })), steps[0]);
  // A zelf op een andere cel, ook buiten rij en kolom: verwerkt.
  assert.equal(firstUnprocessedStep(steps, board({ A: [3, 3] })), undefined);
  // A zelf op de cel: nooit verwerkt, ook niet als de cel doorgestreept is of een ander in de rij staat.
  assert.equal(firstUnprocessedStep(steps, board({ A: [0, 0], B: [0, 3] }, [[0, 0]])), steps[0]);
  // Een stap is pas verwerkt als al zijn paren verwerkt zijn.
  const two: SolveStep[] = [{ kind: "column", index: 2, struck: [{ person: "A", cells: [[0, 0], [5, 5]] }] }];
  assert.equal(firstUnprocessedStep(two, board({}, [[0, 0]])), two[0]);
  assert.equal(firstUnprocessedStep(two, board({}, [[0, 0], [5, 5]])), undefined);
});

test("UI-HINT: een rijstap noemt de rij 1-gebaseerd (L-5, UI-COORD)", () => {
  const puzzle = golden("landhuis-6x6");
  const steps = hintSteps(puzzle);
  const placed: Record<string, Cell> = { Henk: [0, 5], Julia: [2, 3] };
  const on = board(placed, crossedBySteps(steps, 3, [[4, 1]], placed));
  assert.equal(firstUnprocessedStep(steps, on), steps[3]);
  assert.equal(hintOn(puzzle, on), "Hint: in rij 5 staat precies één persoon.");
});

test("UI-HINT: een stap met twee clues noemt beide clues met hun plaats, in de volgorde van de stap (L-4, T-1)", () => {
  const puzzle = golden("feest-6x6");
  const steps = hintSteps(puzzle);
  const placed: Record<string, Cell> = { Femke: [1, 1], Joost: [5, 2], Ruben: [4, 4], Tess: [2, 5] };
  const on = board(placed, crossedBySteps(steps, 13, [[0, 3]], placed));
  assert.equal(firstUnprocessedStep(steps, on), steps[13]);
  assert.equal(
    hintOn(puzzle, on),
    'Hint: combineer de clue "Was alleen met de moordenaar." bij Eva met de clue "Was niet samen met een vrouw." bij Koen.',
  );
});

/** De drie clues van de laatste stap van villa-6x6, in de volgorde van de log. */
const VILLA_CLUES: ClueRef[] = [
  { scope: "person", person: "Anna", index: 0 },
  { scope: "person", person: "Sem", index: 0 },
  { scope: "person", person: "Thijs", index: 0 },
];

test("UI-HINT: een stap met drie clues noemt alle drie de clues met hun plaats, in de volgorde van de stap (L-4, D-6, T-1)", () => {
  const puzzle = golden("villa-6x6");
  const steps = hintSteps(puzzle);
  // Esther, Lars en Noor staan op hun cel; voor Anna, Sem en Thijs is alleen [3, 5] nog open.
  const placed: Record<string, Cell> = { Esther: [0, 3], Lars: [1, 4], Noor: [2, 2] };
  const on = board(placed, crossedBySteps(steps, 16, [[3, 5]], placed));
  const step = firstUnprocessedStep(steps, on);
  assert.equal(step, steps[16]);
  assert.ok(step?.kind === "clues");
  assert.deepEqual(step.clues, VILLA_CLUES);
  assert.equal(
    hintOn(puzzle, on),
    'Hint: combineer de clue "Was alleen met de moordenaar." bij Anna, de clue "Stond niet in een hoek van de kamer." bij Sem en de clue "Was niet alleen met Esther." bij Thijs.',
  );
});

test("UI-HINT: in een stap met drie clues staat een globale clue \"onder Algemeen\", op elke plaats (UI-GLOBAL)", () => {
  const puzzle = golden("villa-6x6");
  const global: ClueRef = { scope: "global", index: 0 };
  const [anna, sem] = VILLA_CLUES;
  assert.ok(anna !== undefined && sem !== undefined);
  const annaText = 'de clue "Was alleen met de moordenaar." bij Anna';
  const semText = 'de clue "Stond niet in een hoek van de kamer." bij Sem';
  const globalText = 'de clue "Er was iemand in het Washok." onder Algemeen';
  const text = (...clues: ClueRef[]): string => hintText(puzzle, { kind: "clues", clues, struck: [] });
  assert.equal(text(anna, global, sem), `Hint: combineer ${annaText}, ${globalText} en ${semText}.`);
  assert.equal(text(global, anna, sem), `Hint: combineer ${globalText}, ${annaText} en ${semText}.`);
  assert.equal(text(sem, anna, global), `Hint: combineer ${semText}, ${annaText} en ${globalText}.`);
});

test("UI-HINT: een globale clue staat \"onder Algemeen\" (UI-GLOBAL)", () => {
  const puzzle = golden("landhuis-6x6");
  const step = hintSteps(puzzle)[13];
  assert.ok(step?.kind === "clues");
  assert.deepEqual(step.clues, [{ scope: "global", index: 0 }]);
  assert.equal(hintText(puzzle, step), 'Hint: kijk naar de clue "Niemand was in de Eetkamer." onder Algemeen.');
});

test("UI-HINT: de teksten van een rij, een kolom, één clue, twee clues en geen stap, letterlijk uit de tabel", () => {
  const puzzle = golden("landhuis-6x6");
  assert.equal(hintText(puzzle, { kind: "row", index: 0, struck: [] }), "Hint: in rij 1 staat precies één persoon.");
  assert.equal(hintText(puzzle, { kind: "column", index: 5, struck: [] }), "Hint: in kolom 6 staat precies één persoon.");
  const victim = puzzle.persons.find((person) => person.role === "victim")?.name ?? "";
  const kill: ClueRef = { scope: "person", person: victim, index: 0 };
  assert.equal(hintText(puzzle, { kind: "clues", clues: [kill], struck: [] }), `Hint: kijk naar de clue "Was alleen met de moordenaar." bij ${victim}.`);
  assert.equal(
    hintText(puzzle, { kind: "clues", clues: [{ scope: "global", index: 0 }, kill], struck: [] }),
    `Hint: combineer de clue "Niemand was in de Eetkamer." onder Algemeen met de clue "Was alleen met de moordenaar." bij ${victim}.`,
  );
  assert.equal(hintText(puzzle, undefined), "Er is geen nieuwe hint.");
  assert.equal(NO_NEW_HINT, "Er is geen nieuwe hint.");
});

test("UI-HINT: een stap met vier of meer clues of zonder clue, of een clue die de puzzel niet heeft, geeft een fout in plaats van een verzonnen tekst", () => {
  const puzzle = golden("landhuis-6x6");
  const ref: ClueRef = { scope: "global", index: 0 };
  assert.throws(() => hintText(puzzle, { kind: "clues", clues: [ref, ref, ref, ref], struck: [] }), /4/);
  assert.throws(() => hintText(puzzle, { kind: "clues", clues: [ref, ref, ref, ref, ref], struck: [] }), /5/);
  assert.throws(() => hintText(puzzle, { kind: "clues", clues: [], struck: [] }));
  assert.throws(() => hintText(puzzle, { kind: "clues", clues: [{ scope: "global", index: 99 }], struck: [] }));
  assert.throws(() => hintText(puzzle, { kind: "clues", clues: [{ scope: "person", person: "Niemand", index: 0 }], struck: [] }));
});

test("UI-HINT: een foute plaatsing komt boven via de stap die haar weerlegt, zonder dat de hint zegt welke (L-9, R-PLACE-1)", () => {
  const placements = { ...goldenSolution("landhuis-6x6").placements, Lucas: [5, 0] as Cell, Lotte: [4, 1] as Cell };
  const text = hintOn(golden("landhuis-6x6"), board(placements));
  assert.equal(text, 'Hint: kijk naar de clue "Zat in een fauteuil." bij Lucas.');
  assert.doesNotMatch(text, /fout|Lotte|rij \d|kolom \d/);
});

test("UI-HINT: bij elke puzzel die de denkstappen van zijn graad oplossen, laat een persoon op een foute cel altijd een stap onverwerkt (L-9)", () => {
  let checked = 0;
  for (const name of GOLDEN_NAMES) {
    const puzzle = golden(name);
    const steps = hintSteps(puzzle);
    if (!solve(puzzle, kOf(puzzle)).solved) continue;
    const solution = goldenSolution(name).placements;
    for (const person of puzzle.persons) {
      for (let row = 0; row < puzzle.size; row++) {
        for (let col = 0; col < puzzle.size; col++) {
          const own = solution[person.name];
          // Op een cel met een blokkerend object zet de pagina niemand (UI-BLOCKED-CLICK).
          if (own === undefined || (own[0] === row && own[1] === col) || isBlocked(puzzle, [row, col])) continue;
          // De anderen op hun cel uit de oplossing, behalve wie op de foute cel zou staan.
          const placements: Record<string, Cell> = {};
          for (const [other, at] of Object.entries(solution)) {
            if (other !== person.name && !(at[0] === row && at[1] === col)) placements[other] = at;
          }
          placements[person.name] = [row, col];
          for (const on of [board(placements), board({ [person.name]: [row, col] })]) {
            assert.notEqual(firstUnprocessedStep(steps, on), undefined, `${name}: ${person.name} op [${row}, ${col}]`);
            checked++;
          }
        }
      }
    }
  }
  assert.ok(checked > 300, `te weinig borden: ${checked}`);
});

test("UI-HINT: met de oplossing op het bord is er geen nieuwe hint", () => {
  for (const name of GOLDEN_NAMES) {
    const puzzle = golden(name);
    if (!solve(puzzle, kOf(puzzle)).solved) continue;
    assert.equal(hintOn(puzzle, board(goldenSolution(name).placements)), "Er is geen nieuwe hint.", name);
  }
});

test("UI-HINT: lopen de denkstappen met k = 2 vast, dan is er met de rest van de oplossing op het bord geen nieuwe hint (V-LOGIC, L-7)", () => {
  const puzzle = golden("atelier-6x6");
  assert.equal(solve(puzzle, 2).solved, false);
  const { Victor: _victor, Maud: _maud, ...rest } = goldenSolution("atelier-6x6").placements;
  assert.equal(hintOn(puzzle, board(rest)), "Er is geen nieuwe hint.");
});

test("UI-HINT: de keuze van de stap wijzigt de log en het bord niet", () => {
  const puzzle = golden("landhuis-6x6");
  const steps = hintSteps(puzzle);
  const before = JSON.stringify(steps);
  const on = board({ Henk: [0, 5] }, [[1, 1]]);
  firstUnprocessedStep(steps, on);
  assert.equal(JSON.stringify(steps), before);
  assert.deepEqual([...on.placements], [["Henk", [0, 5]]]);
  assert.deepEqual([...on.crossed], ["1,1"]);
});

test("UI-HINT: isHint herkent precies de teksten van de hint, niet de andere meldingen (UI-MESSAGE)", () => {
  assert.ok(isHint('Hint: kijk naar de clue "Was alleen." bij Bas.'));
  assert.ok(isHint(hintText(golden("villa-6x6"), { kind: "clues", clues: VILLA_CLUES, struck: [] })));
  assert.ok(isHint("Hint: in rij 1 staat precies één persoon."));
  assert.ok(isHint("Er is geen nieuwe hint."));
  for (const other of [null, "Op dit object kan niemand staan.", "Plaats eerst alle zes personen.", "Dat klopt nog niet. Loop de clues nog eens na.", "Opgelost. Bas stond als enige met Eva in de Hal: Bas is de moordenaar."]) {
    assert.equal(isHint(other), false, String(other));
  }
});
