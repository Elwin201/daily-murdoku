import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { CLUE_PARAMETERS, type Clue } from "../model/clue.js";
import { parsePuzzle, type Cell, type Puzzle } from "../model/puzzle.js";
import { validatePuzzle } from "../model/validate-puzzle.js";
import { measureCpuTime } from "./cpu-time-fixture.js";
import { deduce, type DeduceResult } from "./deduce.js";
import { loadGoldenFixtures, withClueNegated, withoutClue } from "./golden-fixtures.js";
import { verifyPuzzle } from "./verify.js";

/*
 * De uitkomsten van de denkstappen (spec §6.2, S-4) tegen een tweede, onafhankelijke
 * berekening: een letterlijke uitvoering van §6.2 die de tester buiten de repo schreef, rechtstreeks
 * uit de spectekst (niet uit src/). De uitkomsten staan als gegevens in
 * src/fixtures/denkstappen/uitkomsten.json, per puzzel en per maxClues 0 tot en met 3. Dat
 * bestand is niet van `deduce.ts` afgeleid: lopen ze uiteen, dan is een van beide fout.
 *
 * Elke puzzel in dat bestand komt hier door `validatePuzzle` en `verifyPuzzle` (een puzzel die
 * daar valt, is een fout in de fixture, niet in `deduce`).
 */

interface Expected {
  solved: boolean;
  candidates: Record<string, Cell[]>;
}
interface Design {
  puzzle: unknown;
  solutionsBruteForce: Array<Record<string, Cell>>;
  expected: Record<"k0" | "k1" | "k2" | "k3", Expected>;
}
interface Outcomes {
  designs: Record<string, Design>;
  golden: Record<string, Record<"k0" | "k1" | "k2" | "k3", Expected>>;
  perf: { puzzle: unknown; knownSolution: Record<string, Cell> };
}

const OUTCOMES = JSON.parse(readFileSync(new URL("../../src/fixtures/denkstappen/uitkomsten.json", import.meta.url), "utf8")) as Outcomes;
const KS = [0, 1, 2, 3] as const;
const GOLDEN = loadGoldenFixtures();

function parse(raw: unknown, label: string): Puzzle {
  const result = parsePuzzle(JSON.stringify(raw));
  assert.ok(result.ok, `${label}: ${result.ok ? "" : result.errors.map((error) => error.message).join("; ")}`);
  return result.value;
}

/** De puzzel van een ontwerp uit uitkomsten.json, elke keer vers. */
function design(name: string): Puzzle {
  const entry = OUTCOMES.designs[name];
  assert.ok(entry !== undefined, `geen ontwerp ${name}`);
  return parse(entry.puzzle, name);
}
const DESIGNS = Object.keys(OUTCOMES.designs);

function expectedOf(name: string, k: number): Expected {
  const entry = OUTCOMES.designs[name];
  assert.ok(entry !== undefined);
  const expected = entry.expected[`k${k as 0 | 1 | 2 | 3}`];
  assert.ok(expected !== undefined);
  return expected;
}

function byName(puzzle: Puzzle, result: DeduceResult): Record<string, Cell[]> {
  return Object.fromEntries(puzzle.persons.map((person, index) => [person.name, result.candidates[index] ?? []]));
}

const cellKey = ([r, c]: Cell): string => `${r},${c}`;
const sortCells = (cells: Cell[]): Cell[] => [...cells].sort(([r1, c1], [r2, c2]) => r1 - r2 || c1 - c2);

/**
 * Vergelijkt een uitkomst met de verwachte: `solved`, en de mogelijke cellen per persoonsnaam.
 * Is er in de verwachting iemand zonder cel (een puzzel zonder oplossing), dan vergelijkt zij
 * alleen dat `solved` false is en dat minstens één persoon geen cel heeft: wat de anderen dan
 * overhouden legt de spec niet vast (besluit hoofdsessie, vraag V-1 van het testontwerp).
 */
function assertOutcome(puzzle: Puzzle, result: DeduceResult, expected: Expected, label: string): void {
  const emptied = Object.values(expected.candidates).some((cells) => cells.length === 0);
  if (emptied) {
    assert.equal(result.solved, false, label);
    assert.ok(
      result.candidates.some((cells) => cells.length === 0),
      `${label}: er hoort minstens één persoon zonder cel te zijn`,
    );
    return;
  }
  assert.equal(result.solved, expected.solved, label);
  assert.deepEqual(byName(puzzle, result), expected.candidates, label);
}

function deepFreeze<T>(value: T): T {
  if (typeof value === "object" && value !== null) {
    for (const child of Object.values(value)) {
      deepFreeze(child);
    }
    Object.freeze(value);
  }
  return value;
}

test("ALG: elke puzzel van uitkomsten.json is structureel geldig, door de verifier doorzocht, en het aantal oplossingen komt overeen met de brute-force-lijst", () => {
  for (const name of DESIGNS) {
    const puzzle = design(name);
    assert.deepEqual(validatePuzzle(puzzle), [], name);
    const verdict = verifyPuzzle(puzzle);
    assert.deepEqual(verdict.errors, [], name);
    const entry = OUTCOMES.designs[name];
    assert.equal(verdict.solutionCount, Math.min(entry?.solutionsBruteForce.length ?? -1, 2), name);
  }
  const perf = parse(OUTCOMES.perf.puzzle, "perf");
  assert.deepEqual(validatePuzzle(perf), []);
  assert.deepEqual(verifyPuzzle(perf).errors, []);
});

// --- De hele uitkomstentabel, per ontwerp ---

const TITLES: Record<string, string> = {
  piano3: "R-OBJ-1: piano en tapijt op een 3×3-bord, Anna in de keuken",
  kill4: "R-KILL-1: de moordregel als clue op een 4×4-bord met twee oplossingen",
  garage3: "G-EMPTY-ROOM: een globale clue en C-ROOM-CORNER op een 3×3-bord",
  tworows2: "D-3: twee personen samen vullen twee rijen, een derde kan er niets mee",
  n2: "S-4: een 2×2-bord (N is geen 6)",
  k1puz: "D-5: een puzzel waar één clue per stap volstaat",
  k2puz: "D-3: een puzzel die precies twee clues tegelijk vraagt",
  k3puz: "D-3: een puzzel die drie clues tegelijk vraagt",
  rule1: "S-4: de rij- en kolomregel 'verborgen enkelvoud' lost de puzzel op bij één clue per stap",
  rule2: "S-4: de rij- en kolomregel 'alle cellen in één rij'",
  k2puz4: "D-3: een 4×4-puzzel die precies twee clues tegelijk vraagt",
  k3puz4: "D-3: een 4×4-puzzel die drie clues tegelijk vraagt",
  zero: "V-LOGIC: een puzzel zonder oplossing is nooit opgelost",
  two: "V-LOGIC: een puzzel met twee oplossingen is nooit opgelost",
  zerowipe: "V-LOGIC: een tegenstrijdige puzzel laat niemand een cel",
};

for (const name of DESIGNS) {
  test(`${TITLES[name] ?? `S-4: ${name}`} (${name}): deduce geeft voor maxClues 0 tot en met 3 solved en de mogelijke cellen van een onafhankelijke uitvoering van §6.2`, () => {
    const puzzle = design(name);
    for (const k of KS) {
      assertOutcome(puzzle, deduce(puzzle, k), expectedOf(name, k), `${name}, k = ${k}`);
    }
  });
}

for (const fixture of GOLDEN) {
  test(`S-4: golden ${fixture.name}: deduce geeft voor maxClues 0 tot en met 3 solved en de mogelijke cellen van een onafhankelijke uitvoering van §6.2`, () => {
    const table = OUTCOMES.golden[fixture.name];
    assert.ok(table !== undefined, `geen uitkomsten voor ${fixture.name}`);
    for (const k of KS) {
      assertOutcome(fixture.puzzle, deduce(fixture.puzzle, k), table[`k${k}`], `${fixture.name}, k = ${k}`);
    }
  });
}

test("D-5: een puzzel die al met maxClues 1 is opgelost, is dat ook met 2 en 3, met dezelfde plaatsing; met 0 is niets opgelost", () => {
  const solvedAtOne = ["n2", "k1puz", "rule1"];
  for (const name of solvedAtOne) {
    const puzzle = design(name);
    const brute = OUTCOMES.designs[name]?.solutionsBruteForce[0];
    assert.equal(OUTCOMES.designs[name]?.solutionsBruteForce.length, 1);
    assert.equal(deduce(puzzle, 0).solved, false, name);
    for (const k of [1, 2, 3]) {
      const result = deduce(puzzle, k);
      assert.equal(result.solved, true, `${name}, k = ${k}`);
      assert.deepEqual(result.solution, { formatVersion: 1, placements: brute }, `${name}, k = ${k}`);
    }
  }
  for (const fixture of GOLDEN.filter((candidate) => ["tuinhuis-4x4", "landhuis-6x6"].includes(candidate.name))) {
    assert.equal(deduce(fixture.puzzle, 0).solved, false, fixture.name);
    for (const k of [1, 2, 3]) {
      assert.deepEqual(deduce(fixture.puzzle, k).solution, fixture.solution, `${fixture.name}, k = ${k}`);
    }
  }
});

test("S-4: bij maxClues 0 is geen enkele puzzel opgelost en heeft elke persoon dezelfde cellen: zonder denkstap met clues verschilt niets tussen personen", () => {
  const puzzles = [...DESIGNS.map(design), ...GOLDEN.map((fixture) => fixture.puzzle)];
  for (const puzzle of puzzles) {
    const result = deduce(puzzle, 0);
    assert.equal(result.solved, false);
    assert.equal(result.solution, undefined);
    const [first, ...others] = result.candidates;
    assert.ok(first !== undefined && first.length > 0);
    for (const cells of others) {
      assert.deepEqual(cells, first);
    }
  }
});

test("S-4: opgelost betekent één cel per persoon en solution is die plaatsing; is het niet opgelost, dan heeft het resultaat geen solution", () => {
  const puzzles = [...DESIGNS.map(design), ...GOLDEN.map((fixture) => fixture.puzzle)];
  for (const puzzle of puzzles) {
    for (const k of KS) {
      const result = deduce(puzzle, k);
      if (result.solved) {
        assert.ok(result.solution !== undefined);
        puzzle.persons.forEach((person, index) => {
          assert.deepEqual(result.candidates[index], [result.solution?.placements[person.name]]);
        });
      } else {
        assert.equal(result.solution, undefined);
        assert.equal("solution" in result, false);
      }
    }
  }
});

// --- Het begin: alle blokkerende en geen enkel bezetbaar objecttype (R-OBJ-1, R-OBJ-CAT) ---

// Letterlijk uit spec R-OBJ-CAT, niet uit src/model/catalog.ts.
const BLOCKING = ["table", "plant", "cactus", "cabinet", "bookshelf", "tv", "piano", "fireplace", "statue", "barrel", "desk"];
const OCCUPIABLE = ["chair", "armchair", "sofa", "stool", "bed", "rug", "puddle"];

/** 3×3: kamer a is rij 0, kamer b rij 1 en 2; één object op de opgegeven cellen (kamer b). */
function withObject(type: string, cells: Cell[]): Puzzle {
  return parse(
    {
      formatVersion: 1,
      size: 3,
      difficulty: "makkelijk",
      rooms: [
        { id: "a", name: "Kamer a" },
        { id: "b", name: "Kamer b" },
      ],
      roomGrid: [
        ["a", "a", "a"],
        ["b", "b", "b"],
        ["b", "b", "b"],
      ],
      objects: [{ type, cells }],
      persons: [
        { name: "Anna", gender: "v", role: "suspect", clues: [{ type: "C-ROOM", room: "a" }] },
        { name: "Bas", gender: "m", role: "suspect", clues: [{ type: "C-ROOM", room: "b" }] },
        { name: "Eva", gender: "v", role: "victim", clues: [{ type: "R-KILL-1" }] },
      ],
      globalClues: [],
    },
    type,
  );
}

const ALL_CELLS: Cell[] = [0, 1, 2].flatMap((r) => [0, 1, 2].map((c): Cell => [r, c]));

test("R-OBJ-1: elk blokkerend objecttype uit catalogus v1 sluit zijn cel uit: bij maxClues 0 heeft elke persoon de andere 8 cellen", () => {
  for (const type of BLOCKING) {
    const puzzle = withObject(type, [[1, 1]]);
    assert.deepEqual(validatePuzzle(puzzle), [], type);
    const expected = ALL_CELLS.filter((cell) => cellKey(cell) !== "1,1");
    assert.deepEqual(deduce(puzzle, 0).candidates, [expected, expected, expected], type);
  }
});

test("R-OBJ-2: elk bezetbaar objecttype uit catalogus v1 laat zijn cel staan: bij maxClues 0 heeft elke persoon alle 9 cellen", () => {
  for (const type of OCCUPIABLE) {
    const puzzle = withObject(type, [[1, 1]]);
    assert.deepEqual(validatePuzzle(puzzle), [], type);
    assert.deepEqual(deduce(puzzle, 0).candidates, [ALL_CELLS, ALL_CELLS, ALL_CELLS], type);
  }
});

test("R-OBJ-1: een blokkerend object van twee cellen sluit beide cellen uit, een bezetbaar object van twee cellen geen van beide", () => {
  const table = withObject("table", [
    [1, 0],
    [1, 1],
  ]);
  assert.deepEqual(validatePuzzle(table), []);
  const without = ALL_CELLS.filter((cell) => !["1,0", "1,1"].includes(cellKey(cell)));
  assert.deepEqual(deduce(table, 0).candidates, [without, without, without]);

  // Een tweede object (bank) op twee andere cellen naast de tafel blijft bezetbaar.
  const both = parse(
    {
      ...JSON.parse(JSON.stringify(table)),
      objects: [
        { type: "table", cells: [[1, 0], [1, 1]] },
        { type: "sofa", cells: [[2, 0], [2, 1]] },
      ],
    },
    "table en sofa",
  );
  assert.deepEqual(validatePuzzle(both), []);
  assert.deepEqual(deduce(both, 0).candidates, [without, without, without]);
  assert.ok(without.some((cell) => cellKey(cell) === "2,0") && without.some((cell) => cellKey(cell) === "2,1"));
});

// --- Globale clues als denkstap (S-4) ---

function withoutGlobals(puzzle: Puzzle): Puzzle {
  const copy = structuredClone(puzzle);
  copy.globalClues = [];
  return copy;
}

test("S-4: G-COUNT-ROOM en G-EMPTY-ROOM werken als denkstap: landhuis-6x6 zonder zijn globale clues is met maxClues 1 tot en met 3 niet opgelost, met zijn globale clues wel", () => {
  const fixture = GOLDEN.find((candidate) => candidate.name === "landhuis-6x6");
  assert.ok(fixture !== undefined);
  assert.deepEqual(
    fixture.puzzle.globalClues.map((clue) => clue.type),
    ["G-EMPTY-ROOM", "G-COUNT-ROOM"],
  );
  const stripped = withoutGlobals(fixture.puzzle);
  assert.deepEqual(validatePuzzle(stripped), []);
  for (const k of [1, 2, 3]) {
    const result = deduce(stripped, k);
    assert.equal(result.solved, false, `k = ${k}`);
    assert.deepEqual(
      result.candidates.map((cells) => cells.length),
      [1, 2, 3, 1, 3, 1],
      `k = ${k}`,
    );
    assert.equal(deduce(fixture.puzzle, k).solved, true, `k = ${k}`);
  }
});

test("S-4: G-NO-EMPTY werkt als denkstap: feest-6x6 zonder zijn globale clue is met maxClues 2 en 3 niet opgelost, met wel", () => {
  const fixture = GOLDEN.find((candidate) => candidate.name === "feest-6x6");
  assert.ok(fixture !== undefined);
  assert.deepEqual(
    fixture.puzzle.globalClues.map((clue) => clue.type),
    ["G-NO-EMPTY"],
  );
  const stripped = withoutGlobals(fixture.puzzle);
  assert.deepEqual(validatePuzzle(stripped), []);
  for (const k of [2, 3]) {
    const result = deduce(stripped, k);
    assert.equal(result.solved, false, `k = ${k}`);
    assert.deepEqual(
      result.candidates.map((cells) => cells.length),
      [5, 2, 2, 2, 1, 1],
      `k = ${k}`,
    );
    assert.equal(deduce(fixture.puzzle, k).solved, true, `k = ${k}`);
  }
});

test("S-4: elk clue-type uit de catalogus komt in minstens één puzzel van de uitkomstentabel voor, dus is in een denkstap getoetst", () => {
  const puzzles = [...DESIGNS.map(design), ...GOLDEN.map((fixture) => fixture.puzzle)];
  const types = new Set<string>();
  const negated = new Set<string>();
  for (const puzzle of puzzles) {
    const clues: Clue[] = [...puzzle.persons.flatMap((person) => person.clues), ...puzzle.globalClues];
    for (const clue of clues) {
      types.add(clue.type);
      if ("negated" in clue && clue.negated === true) {
        negated.add(clue.type);
      }
    }
  }
  // De catalogus uit het puzzelformaat (§4.2 en R-KILL-1): een nieuw clue-type telt hier vanzelf mee.
  const catalogue = Object.keys(CLUE_PARAMETERS);
  for (const type of ["C-ROOM", "G-NO-EMPTY", "R-KILL-1"]) {
    assert.ok(catalogue.includes(type), `${type} ontbreekt in de catalogus`);
  }
  assert.deepEqual(catalogue.filter((type) => !types.has(type)), []);
  // De ontkende vorm komt in elk geval voor bij deze typen.
  for (const type of ["C-ROOM-CORNER", "C-WITH-GENDER", "C-DIR", "C-ALONE-WITH", "C-ALONE", "C-OFFSET"]) {
    assert.ok(negated.has(type), `${type} komt niet ontkend voor`);
  }
});

// --- Symmetrie: transpositie en spiegeling (rij en kolom zijn gelijkwaardig) ---

const SWAP_AXIS = { boven: "links", links: "boven", onder: "rechts", rechts: "onder" } as const;
const FLIP_ROWS = { boven: "onder", onder: "boven", links: "links", rechts: "rechts" } as const;

type Direction = keyof typeof SWAP_AXIS;

/** Een kopie van de puzzel met de rijen en kolommen verwisseld (transpositie). */
function transposed(puzzle: Puzzle): Puzzle {
  const copy = structuredClone(puzzle);
  copy.roomGrid = puzzle.roomGrid.map((_, c) => puzzle.roomGrid.map((row) => row[c] as string));
  for (const object of copy.objects) {
    object.cells = object.cells.map(([r, c]): Cell => [c, r]);
  }
  for (const clue of allClues(copy)) {
    const loose = clue as { type: string; direction?: Direction };
    if (loose.type === "C-ROW") {
      loose.type = "C-COL";
    } else if (loose.type === "C-COL") {
      loose.type = "C-ROW";
    }
    if (loose.direction !== undefined) {
      loose.direction = SWAP_AXIS[loose.direction];
    }
  }
  return copy;
}

/** Een kopie van de puzzel met de volgorde van de rijen omgekeerd. */
function mirrored(puzzle: Puzzle): Puzzle {
  const copy = structuredClone(puzzle);
  const n = puzzle.size;
  copy.roomGrid = [...puzzle.roomGrid].reverse();
  for (const object of copy.objects) {
    object.cells = object.cells.map(([r, c]): Cell => [n - 1 - r, c]);
  }
  for (const clue of allClues(copy)) {
    const loose = clue as { type: string; k?: number; direction?: Direction };
    if (loose.type === "C-ROW" && loose.k !== undefined) {
      loose.k = n - 1 - loose.k;
    }
    if (loose.direction !== undefined) {
      loose.direction = FLIP_ROWS[loose.direction];
    }
  }
  return copy;
}

function allClues(puzzle: Puzzle): Clue[] {
  return [...puzzle.persons.flatMap((person) => person.clues), ...puzzle.globalClues];
}

const SET: Array<{ name: string; puzzle: Puzzle; ks: readonly number[] }> = [
  ...DESIGNS.map((name) => ({ name, puzzle: design(name), ks: KS })),
  ...GOLDEN.map((fixture) => ({ name: fixture.name, puzzle: fixture.puzzle, ks: fixture.puzzle.size <= 4 ? KS : [0, 1, 2] })),
];

test("S-4: transpositie verandert de uitkomst niet: rij- en kolomregels zijn gelijkwaardig, ook bij C-ROW, C-COL, C-DIR en C-OFFSET", () => {
  for (const { name, puzzle, ks } of SET) {
    const other = transposed(puzzle);
    assert.deepEqual(validatePuzzle(other), [], name);
    for (const k of ks) {
      const original = deduce(puzzle, k);
      const result = deduce(other, k);
      assert.equal(result.solved, original.solved, `${name}, k = ${k}`);
      assert.deepEqual(
        result.candidates,
        original.candidates.map((cells) => sortCells(cells.map(([r, c]): Cell => [c, r]))),
        `${name}, k = ${k}`,
      );
    }
  }
});

test("S-4: spiegeling in de rijen verandert de uitkomst niet, behalve dat de cellen meespiegelen", () => {
  for (const { name, puzzle, ks } of SET) {
    const other = mirrored(puzzle);
    assert.deepEqual(validatePuzzle(other), [], name);
    const n = puzzle.size;
    for (const k of ks) {
      const original = deduce(puzzle, k);
      const result = deduce(other, k);
      assert.equal(result.solved, original.solved, `${name}, k = ${k}`);
      assert.deepEqual(
        result.candidates,
        original.candidates.map((cells) => sortCells(cells.map(([r, c]): Cell => [n - 1 - r, c]))),
        `${name}, k = ${k}`,
      );
    }
  }
});

// --- Algemene eigenschappen ---

test("S-4: een denkstap streept nooit een cel van een echte oplossing weg: elke plaatsing die aan alle regels voldoet blijft voor maxClues 0 tot en met 3 in de candidates", () => {
  for (const name of DESIGNS) {
    const puzzle = design(name);
    const solutions = OUTCOMES.designs[name]?.solutionsBruteForce ?? [];
    for (const k of KS) {
      const result = deduce(puzzle, k);
      for (const placements of solutions) {
        for (const person of puzzle.persons) {
          const cell = placements[person.name];
          assert.ok(cell !== undefined);
          const index = puzzle.persons.indexOf(person);
          assert.ok(
            (result.candidates[index] ?? []).some((candidate) => cellKey(candidate) === cellKey(cell)),
            `${name}, k = ${k}: ${person.name} mist [${cellKey(cell)}]`,
          );
        }
      }
    }
  }
});

test("V-LOGIC: opgelost betekent de unieke oplossing van de verifier: bij elke puzzel waar deduce met maxClues 2 solved geeft, is solutionCount 1 en is de plaatsing gelijk (S-3)", () => {
  let solved = 0;
  for (const puzzle of [...DESIGNS.map(design), ...GOLDEN.map((fixture) => fixture.puzzle)]) {
    const result = deduce(puzzle, 2);
    if (!result.solved) {
      continue;
    }
    solved++;
    const verdict = verifyPuzzle(puzzle);
    assert.equal(verdict.solutionCount, 1);
    assert.deepEqual(result.solution, verdict.solution);
  }
  assert.ok(solved >= 8, `alleen ${solved} puzzels opgelost`);
});

test("V-LOGIC: bij twee oplossingen houdt minstens één persoon twee cellen: two bij maxClues 3 heeft Anna op [1,2] en [2,2] en Bas op [1,0] en [2,0]", () => {
  const puzzle = design("two");
  const result = deduce(puzzle, 3);
  assert.equal(result.solved, false);
  assert.equal(result.solution, undefined);
  assert.deepEqual(byName(puzzle, result), {
    Anna: [
      [1, 2],
      [2, 2],
    ],
    Ben: [[0, 1]],
    Bas: [
      [1, 0],
      [2, 0],
    ],
  });
});

test("V-LOGIC: een tegenstrijdige puzzel of een zonder oplossing is nooit opgelost, wat maxClues ook is (tot en met 4)", () => {
  for (const name of ["zero", "zerowipe", "two"]) {
    const puzzle = design(name);
    for (const k of [0, 1, 2, 3, 4]) {
      const result = deduce(puzzle, k);
      assert.equal(result.solved, false, `${name}, k = ${k}`);
      assert.equal(result.solution, undefined, `${name}, k = ${k}`);
    }
  }
  for (const k of [1, 2, 3]) {
    const result = deduce(design("zerowipe"), k);
    assert.ok(result.candidates.some((cells) => cells.length === 0), `zerowipe, k = ${k}`);
  }
});

test("S-4: een puzzel waarin een persoon de naam __proto__ heeft werkt gewoon: de uitkomst is die van n2 en de plaatsing heeft een eigen sleutel __proto__", () => {
  const raw = JSON.parse(JSON.stringify(OUTCOMES.designs.n2?.puzzle).replaceAll('"Anna"', '"__proto__"')) as Record<string, unknown>;
  const puzzle = parse(raw, "n2 met __proto__");
  assert.deepEqual(validatePuzzle(puzzle), []);
  assert.equal(puzzle.persons[0]?.name, "__proto__");
  const result = deduce(puzzle, 1);
  const plain = deduce(design("n2"), 1);
  assert.equal(result.solved, true);
  assert.deepEqual(result.candidates, plain.candidates);
  assert.equal(Object.hasOwn(result.solution?.placements ?? {}, "__proto__"), true);
  assert.deepEqual(Object.getOwnPropertyDescriptor(result.solution?.placements ?? {}, "__proto__")?.value, [0, 0]);
});

test("ALG: deduce werkt op een diep bevroren puzzel en geeft hetzelfde resultaat als op een kopie", () => {
  for (const { name, puzzle, ks } of SET) {
    const frozen = deepFreeze(structuredClone(puzzle));
    for (const k of ks.filter((candidate) => candidate <= 2)) {
      assert.deepEqual(deduce(frozen, k), deduce(puzzle, k), `${name}, k = ${k}`);
    }
  }
});

test("S-4: een maxClues groter dan het aantal clues werkt als dat aantal, ook bij Number.MAX_SAFE_INTEGER, 2 ** 31 en 2 ** 53, zonder time-out", () => {
  // n2 heeft twee clues (de rij van Anna en de moordregel); k3puz heeft er drie.
  for (const [name, count] of [["n2", 2], ["k3puz", 3]] as const) {
    const puzzle = design(name);
    const expected = deduce(puzzle, count);
    for (const k of [count + 1, 50, 1000, 2 ** 31, Number.MAX_SAFE_INTEGER, 2 ** 53]) {
      assert.deepEqual(deduce(puzzle, k), expected, `${name}, k = ${k}`);
    }
  }
});

test("ALG: een maxClues die geen geheel getal van 0 of groter is, geeft een RangeError: -1, 1.5, NaN, Infinity, -Infinity en -1e-9", () => {
  const puzzle = design("k1puz");
  for (const maxClues of [-1, 1.5, Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY, -1e-9, 0.5]) {
    assert.throws(() => deduce(puzzle, maxClues), RangeError, String(maxClues));
  }
});

test("ALG: een geldige maxClues geeft geen fout: 0, 1, 2, 3, -0 en grote gehele getallen; -0 geeft hetzelfde als 0", () => {
  const puzzle = design("k1puz");
  for (const maxClues of [0, 1, 2, 3, -0, 2 ** 31, Number.MAX_SAFE_INTEGER]) {
    assert.doesNotThrow(() => deduce(puzzle, maxClues), String(maxClues));
  }
  assert.deepEqual(deduce(puzzle, -0), deduce(puzzle, 0));
});

// --- Mutanten van de golden fixtures (§7, Mutatie) ---

const MUTANTS = GOLDEN.flatMap((fixture) => [
  { label: `${fixture.name} zonder de nodige clue`, fixture, puzzle: withoutClue(fixture.puzzle, fixture.neededClue), dropped: true },
  { label: `${fixture.name} met de omgedraaide clue`, fixture, puzzle: withClueNegated(fixture.puzzle, fixture.flippedClue), dropped: false },
]);

test("V-LOGIC: de mutanten van de golden fixtures (nodige clue weg, clue omgedraaid) worden met maxClues 2 nooit opgelost", () => {
  assert.equal(MUTANTS.length, 2 * GOLDEN.length);
  for (const { label, puzzle } of MUTANTS) {
    assert.deepEqual(validatePuzzle(puzzle), [], label);
    const result = deduce(puzzle, 2);
    assert.equal(result.solved, false, label);
    assert.equal(result.solution, undefined, label);
  }
});

test("S-4: bij een mutant zonder de nodige clue blijven de bekende en de alternatieve oplossing mogelijk, en een omgedraaide clue geeft nooit de oorspronkelijke oplossing terug", () => {
  for (const { label, fixture, puzzle, dropped } of MUTANTS) {
    for (const k of KS.filter((candidate) => candidate <= (fixture.puzzle.size <= 4 ? 3 : 2))) {
      const result = deduce(puzzle, k);
      if (dropped) {
        for (const solution of [fixture.solution, fixture.alternativeSolution]) {
          puzzle.persons.forEach((person, index) => {
            const cell = solution.placements[person.name];
            assert.ok(cell !== undefined);
            assert.ok(
              (result.candidates[index] ?? []).some((candidate) => cellKey(candidate) === cellKey(cell)),
              `${label}, k = ${k}: ${person.name} mist [${cellKey(cell)}]`,
            );
          });
        }
      } else {
        assert.notDeepEqual(result.solution, fixture.solution, `${label}, k = ${k}`);
      }
    }
  }
});

// --- Snelheid: een ruim vangnet (hoogstens 5 s per aanroep) ---

const LIMIT_MS = 5000;

test("ALG: de denkstappen zijn snel genoeg voor 6×6: elke golden fixture met maxClues 2, en atelier-6x6 en villa-6x6 met maxClues 3, duurt hoogstens 5 seconden", { timeout: 60_000 }, (t) => {
  for (const fixture of GOLDEN) {
    const ks = ["atelier-6x6", "villa-6x6"].includes(fixture.name) ? [2, 3] : [2];
    for (const k of ks) {
      const start = performance.now();
      deduce(fixture.puzzle, k);
      const elapsed = performance.now() - start;
      t.diagnostic(`${fixture.name}, k = ${k}: ${elapsed.toFixed(1)} ms`);
      assert.ok(elapsed <= LIMIT_MS, `${fixture.name}, k = ${k}: ${Math.round(elapsed)} ms`);
    }
  }
});

test("ALG: een zware, niet-unieke 6×6-puzzel met vooral zwakke clues kost met maxClues 2 hoogstens 5 seconden rekentijd en laat de bekende plaatsing mogelijk", { timeout: 60_000 }, (t) => {
  const puzzle = parse(OUTCOMES.perf.puzzle, "perf");
  // Rekentijd, geen kloktijd: deze aanroep is zwaar genoeg om op een drukke machine de grens te halen door wachten.
  const { result, cpuMs, wallMs } = measureCpuTime(() => deduce(puzzle, 2));
  t.diagnostic(`perf, k = 2: ${cpuMs.toFixed(1)} ms rekentijd, ${wallMs.toFixed(1)} ms kloktijd`);
  assert.ok(cpuMs <= LIMIT_MS, `${Math.round(cpuMs)} ms rekentijd`);
  assert.equal(result.solved, false);
  puzzle.persons.forEach((person, index) => {
    const cell = OUTCOMES.perf.knownSolution[person.name];
    assert.ok(cell !== undefined);
    assert.ok((result.candidates[index] ?? []).some((candidate) => cellKey(candidate) === cellKey(cell)), person.name);
  });
});
