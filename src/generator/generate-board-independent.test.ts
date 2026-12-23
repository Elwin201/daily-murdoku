import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { fileURLToPath } from "node:url";
import { holdsKillRule, killer } from "../clues/holds.js";
import { puzzleFormatErrors, serializePuzzle, type Cell, type Puzzle } from "../model/puzzle.js";
import { serializeSolution, validateSolution, type Solution } from "../model/solution.js";
import { validatePuzzle } from "../model/validate-puzzle.js";
import { publicationErrors } from "../verifier/publication.js";
import { generateBoard, type GeneratedBoard } from "./generate-board.js";
import { DEFAULT_PARAMS, GeneratorError, type GeneratorParams } from "./params.js";

/*
 * Story 6a, onafhankelijke controle van generateBoard. De gedeelde validators (src/model/,
 * src/clues/, src/verifier/) delen hun catalogus en lijsten met de generator. Deze tests
 * controleren het bord daarom ook met `checkBoard`: een eigen controle, alleen uit de spec
 * gebouwd, met een letterlijke kopie van de objectcatalogus (§2.3), de namenlijst en de
 * kamerlijst (§2.5). De checker is zelf getest met mutaties op een handgemaakt bord, zodat
 * "geen fouten" geen leeg oordeel is. Alle seeds zijn vast; elke melding noemt seed en knoppen.
 */

// ---------------------------------------------------------------------------------------
// Letterlijke kopie uit de spec (v1.13)
// ---------------------------------------------------------------------------------------

const OCCUPIABLE = ["chair", "armchair", "sofa", "stool", "bed", "rug", "puddle"];
const BLOCKING = [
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
const MEN = "Ben, Bas, Daan, Sem, Lucas, Milan, Thijs, Ruben, Jeroen, Tim, Lars, Bram, Koen, Joost, Pieter, Wouter, Henk, Kees, Frank, Victor".split(", ");
const WOMEN = "Anna, Eva, Emma, Julia, Sophie, Lotte, Sanne, Fleur, Iris, Noor, Lisa, Femke, Marieke, Ingrid, Petra, Esther, Karin, Maud, Tess, Roos".split(", ");
const ROOMS = "Woonkamer, Keuken, Eetkamer, Slaapkamer, Badkamer, Hal, Bibliotheek, Speelkamer, Kelder, Wijnkelder, Serre, Garage, Werkkamer, Logeerkamer, Bar, Biljartkamer, Balzaal, Kantoor, Atelier, Washok".split(", ");

// ---------------------------------------------------------------------------------------
// De onafhankelijke checker
// ---------------------------------------------------------------------------------------

interface Finding {
  rule: string;
  detail: string;
}

const key = (cell: readonly number[]): string => `${cell[0]},${cell[1]}`;

/** Zijn de cellen orthogonaal samenhangend? Een lege lijst telt als samenhangend. */
function connected(cells: ReadonlyArray<readonly number[]>): boolean {
  if (cells.length === 0) {
    return true;
  }
  const todo = new Set(cells.map(key));
  const first = cells[0]!;
  const stack: Array<readonly number[]> = [first];
  todo.delete(key(first));
  while (stack.length > 0) {
    const [r, c] = stack.pop()!;
    for (const next of [
      [r! - 1, c!],
      [r! + 1, c!],
      [r!, c! - 1],
      [r!, c! + 1],
    ] as const) {
      if (todo.delete(key(next))) {
        stack.push(next);
      }
    }
  }
  return todo.size === 0;
}

const isIndex = (value: unknown, size: number): boolean =>
  typeof value === "number" && Number.isInteger(value) && value >= 0 && value < size;

const sortedKeys = (value: object): string => Object.keys(value).sort().join(",");

/** Controleert bord en oplossing tegen de spec. Geeft elke schending met haar regel-ID. */
function checkBoard(puzzle: Puzzle, solution: Solution): Finding[] {
  const found: Finding[] = [];
  const add = (rule: string, detail: string): void => {
    found.push({ rule, detail });
  };
  const n = puzzle.size;

  // G-5: het formaat is gesloten; er loopt geen oplossing of ander veld mee.
  if (sortedKeys(puzzle) !== "difficulty,formatVersion,globalClues,objects,persons,roomGrid,rooms,size") {
    add("G-5", `velden van de puzzel: ${sortedKeys(puzzle)}`);
  }
  if (sortedKeys(solution) !== "formatVersion,placements") {
    add("G-5", `velden van de oplossing: ${sortedKeys(solution)}`);
  }
  for (const room of puzzle.rooms) {
    if (sortedKeys(room) !== "id,name") {
      add("G-5", `velden van een kamer: ${sortedKeys(room)}`);
    }
  }
  for (const object of puzzle.objects) {
    if (sortedKeys(object) !== "cells,type") {
      add("G-5", `velden van een object: ${sortedKeys(object)}`);
    }
  }
  for (const person of puzzle.persons) {
    if (sortedKeys(person) !== "clues,gender,name,role") {
      add("G-5", `velden van ${person.name}: ${sortedKeys(person)}`);
    }
  }
  if (puzzle.formatVersion !== 1 || solution.formatVersion !== 1) {
    add("G-4", "formatVersion is niet 1");
  }
  if (puzzle.difficulty !== "makkelijk") {
    add("D-1", `difficulty is ${String(puzzle.difficulty)}`);
  }

  // R-GRID-1: vierkant, en geen gedeelde rij-array (aliasing).
  if (!Number.isInteger(n) || n < 2) {
    add("R-GRID-1", `size is ${String(n)}`);
    return found;
  }
  if (puzzle.roomGrid.length !== n || puzzle.roomGrid.some((row) => row.length !== n)) {
    add("R-GRID-1", "roomGrid is niet N x N");
  }
  if (new Set(puzzle.roomGrid).size !== puzzle.roomGrid.length) {
    add("R-GRID-1", "twee rijen van roomGrid zijn dezelfde array");
  }

  // R-ROOM-1, R-ROOM-3, R-ROOM-4, R-ROOM-5, R-ROOM-2.
  const roomIds = puzzle.rooms.map((room) => room.id);
  if (new Set(roomIds).size !== roomIds.length) {
    add("R-ROOM-1", "twee kamers met hetzelfde id");
  }
  const cellsOf = new Map<string, number[][]>(roomIds.map((id) => [id, []]));
  const roomAt = (r: number, c: number): string | undefined => puzzle.roomGrid[r]?.[c];
  for (let r = 0; r < n; r++) {
    for (let c = 0; c < n; c++) {
      const id = roomAt(r, c);
      const list = typeof id === "string" ? cellsOf.get(id) : undefined;
      if (list === undefined) {
        add("R-ROOM-1", `cel (${r},${c}) hoort bij geen bestaande kamer: ${String(id)}`);
      } else {
        list.push([r, c]);
      }
    }
  }
  if (puzzle.rooms.length < 2) {
    add("R-ROOM-4", `${puzzle.rooms.length} kamers`);
  }
  if (new Set(puzzle.rooms.map((room) => room.name)).size !== puzzle.rooms.length) {
    add("R-ROOM-3", "twee kamers met dezelfde naam");
  }
  for (const room of puzzle.rooms) {
    const cells = cellsOf.get(room.id) ?? [];
    if (cells.length === 0) {
      add("R-ROOM-5", `kamer ${room.id} heeft geen cel`);
    }
    if (!connected(cells)) {
      add("R-ROOM-2", `kamer ${room.id} hangt niet samen`);
    }
    if (room.name.length === 0 || room.name !== room.name.trim()) {
      add("R-NAME-1", `kamernaam ${JSON.stringify(room.name)}`);
    }
    if (!ROOMS.includes(room.name)) {
      add("R-NAME-2", `kamernaam ${JSON.stringify(room.name)} staat niet in de lijst`);
    }
  }

  // R-OBJ-0, R-OBJ-CAT, R-OBJ-3.
  const taken = new Set<string>();
  const blocked = new Set<string>();
  for (const object of puzzle.objects) {
    const isBlocking = BLOCKING.includes(object.type);
    if (!isBlocking && !OCCUPIABLE.includes(object.type)) {
      add("R-OBJ-CAT", `type ${JSON.stringify(object.type)}`);
    }
    if (object.cells.length === 0) {
      add("R-OBJ-3", "object zonder cellen");
    }
    const inside = object.cells.filter(([r, c]) => isIndex(r, n) && isIndex(c, n));
    if (inside.length !== object.cells.length) {
      add("R-GRID-3", `objectcel buiten het raster: ${JSON.stringify(object.cells)}`);
    }
    for (const cell of inside) {
      if (taken.has(key(cell))) {
        add("R-OBJ-0", `cel ${key(cell)} zit in twee objecten (of twee keer in één)`);
      }
      taken.add(key(cell));
      if (isBlocking) {
        blocked.add(key(cell));
      }
    }
    if (new Set(inside.map(([r, c]) => roomAt(r!, c!))).size > 1) {
      add("R-OBJ-3", `object ${object.type} ligt in meer dan één kamer`);
    }
    if (!connected(inside)) {
      add("R-OBJ-3", `object ${object.type} hangt niet orthogonaal samen`);
    }
  }

  // R-PERS-1, R-PERS-2, R-NAME-1, R-NAME-2, R-CLUE-0.
  const victims = puzzle.persons.filter((person) => person.role === "victim");
  const suspects = puzzle.persons.filter((person) => person.role === "suspect");
  if (puzzle.persons.length !== n || victims.length !== 1 || suspects.length !== n - 1) {
    add("R-PERS-1", `${puzzle.persons.length} personen, ${victims.length} slachtoffers, ${suspects.length} verdachten`);
  }
  const names = puzzle.persons.map((person) => person.name);
  if (new Set(names).size !== names.length) {
    add("R-PERS-2", "twee personen met dezelfde naam");
  }
  for (const person of puzzle.persons) {
    if (person.gender !== "m" && person.gender !== "v") {
      add("R-PERS-2", `${person.name}: geslacht ${String(person.gender)}`);
    }
    if (person.name.length === 0 || person.name !== person.name.trim()) {
      add("R-NAME-1", `persoonsnaam ${JSON.stringify(person.name)}`);
    }
    const list = person.gender === "m" ? MEN : WOMEN;
    if (!list.includes(person.name)) {
      add("R-NAME-2", `${JSON.stringify(person.name)} staat niet in de lijst voor geslacht ${person.gender}`);
    }
    const expected = person.role === "victim" ? [{ type: "R-KILL-1" }] : [];
    if (JSON.stringify(person.clues) !== JSON.stringify(expected)) {
      add("R-CLUE-0", `${person.name}: clues ${JSON.stringify(person.clues)}`);
    }
  }
  if (puzzle.globalClues.length !== 0) {
    add("R-CLUE-0", "een bord van 6a heeft geen globale clues");
  }

  // R-PLACE-1 tot en met R-PLACE-4, R-GRID-3.
  if (sortedKeys(solution.placements) !== [...names].sort().join(",")) {
    add("ALG:oplossing", "de sleutels van placements zijn niet de persoonsnamen");
  }
  const cells = puzzle.persons.flatMap((person) => {
    const cell: readonly unknown[] | undefined = solution.placements[person.name];
    if (cell === undefined || cell.length !== 2 || !isIndex(cell[0], n) || !isIndex(cell[1], n)) {
      add("R-GRID-3", `${person.name}: cel ${JSON.stringify(cell)}`);
      return [];
    }
    return [{ person, cell: cell as Cell }];
  });
  const line = (pick: (cell: Cell) => number): string => cells.map(({ cell }) => pick(cell)).sort().join(",");
  const expectedLine = Array.from({ length: n }, (_, index) => index).join(",");
  if (line((cell) => cell[0]) !== expectedLine) {
    add("R-PLACE-1", `rijen ${line((cell) => cell[0])}`);
  }
  if (line((cell) => cell[1]) !== expectedLine) {
    add("R-PLACE-2", `kolommen ${line((cell) => cell[1])}`);
  }
  if (new Set(cells.map(({ cell }) => key(cell))).size !== cells.length) {
    add("R-PLACE-3", "twee personen in dezelfde cel");
  }
  for (const { person, cell } of cells) {
    if (blocked.has(key(cell))) {
      add("R-PLACE-4", `${person.name} staat op een blokkerend object`);
    }
  }

  // R-KILL-1, R-KILL-2: alleen als er precies één slachtoffer is (anders meldt R-PERS-1 het al).
  const victim = cells.find(({ person }) => person.role === "victim" && victims.length === 1);
  if (victim !== undefined) {
    const room = roomAt(victim.cell[0], victim.cell[1]);
    const together = cells.filter(({ cell }) => roomAt(cell[0], cell[1]) === room);
    if (together.length !== 2) {
      add("R-KILL-1", `${together.length} personen in de kamer van het slachtoffer`);
    } else if (together.find(({ person }) => person !== victim.person)?.person.role !== "suspect") {
      add("R-KILL-2", "de tweede persoon in de kamer van het slachtoffer is geen verdachte");
    }
  }
  return found;
}

const rulesOf = (findings: Finding[]): string[] => [...new Set(findings.map(({ rule }) => rule))].sort();

// ---------------------------------------------------------------------------------------
// Zelftest van de checker: mutaties op een handgemaakt bord van 4 x 4
// ---------------------------------------------------------------------------------------

/*
 *   kolom:  0 1 2 3
 *   rij 0:  k k h h     Daan op (0,1); tafel op (0,0)
 *   rij 1:  k k h h     Eva op (1,3); bank op (1,2) en (1,3)
 *   rij 2:  b b b h     Anna (slachtoffer) op (2,0)
 *   rij 3:  b b b b     Ben (moordenaar) op (3,2); tapijt op (3,0) en (3,1)
 */
function baseline(): { puzzle: Puzzle; solution: Solution } {
  const puzzle: Puzzle = {
    formatVersion: 1,
    size: 4,
    difficulty: "makkelijk",
    rooms: [
      { id: "k", name: "Keuken" },
      { id: "h", name: "Hal" },
      { id: "b", name: "Bar" },
    ],
    roomGrid: [
      ["k", "k", "h", "h"],
      ["k", "k", "h", "h"],
      ["b", "b", "b", "h"],
      ["b", "b", "b", "b"],
    ],
    objects: [
      { type: "table", cells: [[0, 0]] },
      { type: "sofa", cells: [[1, 2], [1, 3]] },
      { type: "rug", cells: [[3, 0], [3, 1]] },
    ],
    persons: [
      { name: "Anna", gender: "v", role: "victim", clues: [{ type: "R-KILL-1" }] },
      { name: "Ben", gender: "m", role: "suspect", clues: [] },
      { name: "Daan", gender: "m", role: "suspect", clues: [] },
      { name: "Eva", gender: "v", role: "suspect", clues: [] },
    ],
    globalClues: [],
  };
  const solution: Solution = {
    formatVersion: 1,
    placements: { Anna: [2, 0], Ben: [3, 2], Daan: [0, 1], Eva: [1, 3] },
  };
  return { puzzle, solution };
}

type Mutation = [name: string, apply: (puzzle: Puzzle, solution: Solution) => void, expected: string[], mode?: "includes"];

const relabel = (puzzle: Puzzle, from: string[], to: string): void => {
  puzzle.roomGrid = puzzle.roomGrid.map((row) => row.map((id) => (from.includes(id) ? to : id)));
};
const person = (puzzle: Puzzle, name: string) => puzzle.persons.find((candidate) => candidate.name === name)!;
const rename = (puzzle: Puzzle, solution: Solution, from: string, to: string): void => {
  person(puzzle, from).name = to;
  solution.placements = Object.fromEntries(Object.entries(solution.placements).map(([name, cell]) => [name === from ? to : name, cell]));
};

const MUTATIONS: Mutation[] = [
  ["R-ROOM-1: een cel met een onbekend kamer-id", (p) => { p.roomGrid[0]![0] = "x"; }, ["R-ROOM-1"]],
  ["R-ROOM-1: twee kamers met hetzelfde id", (p) => { p.rooms[1]!.id = "k"; }, ["R-ROOM-1"]],
  ["R-ROOM-1: een rij van roomGrid met een cel te weinig", (p) => { p.roomGrid[3]!.pop(); }, ["R-GRID-1", "R-ROOM-1"]],
  ["R-ROOM-2: een kamer valt in twee stukken", (p) => { p.roomGrid[0]![2] = "b"; }, ["R-ROOM-2"]],
  ["R-ROOM-3: twee kamers met dezelfde naam", (p) => { p.rooms[1]!.name = "Keuken"; }, ["R-ROOM-3"]],
  ["R-NAME-2: Bar en bar zijn verschillende namen, en bar staat niet in de lijst", (p) => { p.rooms[2]!.name = "bar"; }, ["R-NAME-2"]],
  ["R-ROOM-4: één kamer (en dan staan alle personen samen)", (p) => { p.rooms = [{ id: "k", name: "Keuken" }]; relabel(p, ["h", "b"], "k"); }, ["R-KILL-1", "R-ROOM-4"]],
  ["R-ROOM-5: een kamer zonder cel", (p) => { p.rooms.push({ id: "w", name: "Washok" }); }, ["R-ROOM-5"]],
  ["R-OBJ-0: twee objecten op één cel", (p) => { p.objects.push({ type: "stool", cells: [[0, 0]] }); }, ["R-OBJ-0"]],
  ["R-OBJ-3: een object over een muur", (p) => { p.objects[1]!.cells = [[1, 1], [1, 2]]; }, ["R-OBJ-3"]],
  ["R-OBJ-3: een object met een diagonale cel", (p) => { p.objects[1]!.cells = [[1, 2], [2, 3]]; }, ["R-OBJ-3"]],
  ["R-OBJ-3: een object zonder cellen", (p) => { p.objects[1]!.cells = []; }, ["R-OBJ-3"]],
  ["R-OBJ-CAT: een Nederlandse typenaam", (p) => { p.objects[0]!.type = "Tafel" as never; }, ["R-OBJ-CAT"]],
  ["R-OBJ-CAT: een type buiten de catalogus", (p) => { p.objects[0]!.type = "wardrobe" as never; }, ["R-OBJ-CAT"]],
  ["R-GRID-3: een objectcel buiten het raster", (p) => { p.objects[1]!.cells = [[1, 2], [1, 3], [1, 4]]; }, ["R-GRID-3"]],
  ["R-GRID-3: een persoon buiten het raster", (_, s) => { s.placements.Eva = [1, 6]; }, ["R-GRID-3", "R-PLACE-1", "R-PLACE-2"]],
  ["R-GRID-1: twee rijen van roomGrid zijn dezelfde array", (p) => { p.roomGrid[1] = p.roomGrid[0]!; }, ["R-GRID-1"]],
  ["R-PLACE-1: twee personen in dezelfde rij", (_, s) => { s.placements.Eva = [2, 3]; }, ["R-PLACE-1"]],
  ["R-PLACE-2: twee personen in dezelfde kolom", (_, s) => { s.placements.Eva = [1, 0]; }, ["R-PLACE-2"]],
  ["R-PLACE-3: twee personen in dezelfde cel", (_, s) => { s.placements.Ben = [2, 0]; }, ["R-PLACE-1", "R-PLACE-2", "R-PLACE-3"]],
  ["R-PLACE-4: een persoon op een tafel", (p) => { p.objects[0]!.cells = [[0, 1]]; }, ["R-PLACE-4"]],
  ["R-KILL-1: het slachtoffer is alleen in zijn kamer", (p) => { p.roomGrid[3]![2] = "h"; p.roomGrid[3]![3] = "h"; }, ["R-KILL-1"]],
  ["R-KILL-1: drie personen in de kamer van het slachtoffer", (p) => { relabel(p, ["k"], "b"); }, ["R-KILL-1", "R-ROOM-5"]],
  ["R-NAME-2: een naam buiten de lijst", (p, s) => { rename(p, s, "Eva", "Dfkjshd"); }, ["R-NAME-2"]],
  ["R-NAME-2: een naam uit de lijst met het geslacht van de andere kolom", (p) => { person(p, "Anna").gender = "m"; }, ["R-NAME-2"]],
  ["R-NAME-1: witruimte aan het eind van een persoonsnaam", (p, s) => { rename(p, s, "Ben", "Ben "); }, ["R-NAME-1", "R-NAME-2"]],
  ["R-NAME-1: een lege kamernaam", (p) => { p.rooms[0]!.name = ""; }, ["R-NAME-1", "R-NAME-2"]],
  ["R-PERS-2: twee personen met dezelfde naam", (p, s) => { rename(p, s, "Eva", "Daan"); person(p, "Daan").gender = "m"; }, ["R-PERS-2"], "includes"],
  ["R-PERS-1: twee slachtoffers", (p) => { person(p, "Ben").role = "victim"; person(p, "Ben").clues = [{ type: "R-KILL-1" }]; }, ["R-PERS-1"]],
  ["R-PERS-1: geen slachtoffer", (p) => { person(p, "Anna").role = "suspect"; person(p, "Anna").clues = []; }, ["R-PERS-1"]],
  ["R-PERS-1: N − 1 personen", (p, s) => { p.persons.pop(); delete s.placements.Eva; }, ["R-PERS-1", "R-PLACE-1", "R-PLACE-2"]],
  ["R-CLUE-0: een verdachte met een clue", (p) => { person(p, "Ben").clues = [{ type: "C-ALONE" }]; }, ["R-CLUE-0"]],
  ["R-CLUE-0: een globale clue", (p) => { p.globalClues = [{ type: "G-NO-EMPTY" }]; }, ["R-CLUE-0"]],
  ["R-CLUE-0: een ontkende moordregel", (p) => { person(p, "Anna").clues = [{ type: "R-KILL-1", negated: true } as never]; }, ["R-CLUE-0"]],
  ["R-CLUE-0: een slachtoffer zonder clue", (p) => { person(p, "Anna").clues = []; }, ["R-CLUE-0"]],
  ["G-5: de oplossing in de puzzel", (p, s) => { Object.assign(p, { solution: s }); }, ["G-5"]],
  ["G-5: een extra veld bij een persoon", (p) => { Object.assign(person(p, "Ben"), { killer: true }); }, ["G-5"]],
  ["D-1: een andere difficulty", (p) => { p.difficulty = "gemiddeld"; }, ["D-1"]],
];

test("ALG: de checker keurt het handgemaakte bord goed, ook met de gedeelde validators", () => {
  const { puzzle, solution } = baseline();
  assert.deepEqual(checkBoard(puzzle, solution), []);
  assert.deepEqual(puzzleFormatErrors(puzzle), []);
  assert.deepEqual(validateSolution(puzzle, solution), []);
  assert.equal(holdsKillRule(puzzle, solution), true);
  assert.equal(killer(puzzle, solution), "Ben");
});

test("ALG: de checker meldt bij elke mutatie van het handgemaakte bord precies de geschonden regel", () => {
  for (const [name, apply, expected, mode] of MUTATIONS) {
    const { puzzle, solution } = baseline();
    apply(puzzle, solution);
    const rules = rulesOf(checkBoard(puzzle, solution));
    if (mode === "includes") {
      assert.ok(expected.every((rule) => rules.includes(rule)), `${name}: ${rules.join(",")}`);
    } else {
      assert.deepEqual(rules, expected, name);
    }
  }
  assert.ok(MUTATIONS.length >= 30);
});

// ---------------------------------------------------------------------------------------
// De borden
// ---------------------------------------------------------------------------------------

interface Case {
  seed: string;
  label: string;
  params: Partial<GeneratorParams>;
  board: GeneratedBoard;
  roomLimit: number;
}

const short = (seed: string): string => JSON.stringify(seed.length > 30 ? `${seed.slice(0, 30)}... (${seed.length} tekens)` : seed);

function makeCase(seed: string, params: Partial<GeneratorParams> = {}): Case {
  const size = params.size ?? DEFAULT_PARAMS.size;
  return {
    seed,
    label: `seed ${short(seed)} knoppen ${JSON.stringify(params)}`,
    params,
    board: generateBoard(seed, params),
    roomLimit: Math.min(ROOMS.length, size * size - 2),
  };
}

const range = (count: number): number[] => Array.from({ length: count }, (_, index) => index + 1);

const DEFAULT_CASES = range(40).map((i) => makeCase(`onafh:${i}`));
const SIZE_CASES = [4, 5].flatMap((size) => range(40).map((i) => makeCase(`onafh:n${size}:${i}`, { size })));

/** De uiterste waarden van de knoppen per N: 2 of het maximum aantal kamers, 0 of het maximum aantal objecten, grootte 1 of 4. */
const SWEEP_CASES = [4, 5, 6].flatMap((size) => {
  const roomLimit = Math.min(ROOMS.length, size * size - 2);
  return [2, roomLimit].flatMap((rooms) =>
    [1, 4].flatMap((maxObjectCells) => {
      const maxObjects = Math.floor((size * size - size) / maxObjectCells);
      return [0, maxObjects].flatMap((objects) =>
        range(3).map((i) =>
          makeCase(`onafh:sweep:${size}:${rooms}:${maxObjectCells}:${objects}:${i}`, {
            size,
            minRooms: rooms,
            maxRooms: rooms,
            minObjects: objects,
            maxObjects: objects,
            maxObjectCells,
          }),
        ),
      );
    }),
  );
});

const SPECIAL_SEEDS = ["", "daily-murdoku:2026-12-15", "🔍 ü", "__proto__", "constructor", "\ud800", "\u0000", "   ", "a".repeat(100000)];
const SPECIAL_CASES = SPECIAL_SEEDS.map((seed) => makeCase(seed));

const ALL_CASES = [...DEFAULT_CASES, ...SIZE_CASES, ...SWEEP_CASES, ...SPECIAL_CASES];

const FINDINGS = ALL_CASES.map((entry) => ({ entry, findings: checkBoard(entry.board.puzzle, entry.board.solution) }));

/** Geen enkele schending van `rules` in de borden, met seed en knoppen in de melding. */
function assertNoFindings(rules: string[]): void {
  for (const { entry, findings } of FINDINGS) {
    const bad = findings.filter(({ rule }) => rules.includes(rule));
    assert.deepEqual(bad, [], entry.label);
  }
}

test("ALG: de set bestaat uit 40 + 80 + 72 + 9 borden, met alle drie de rastergroottes", () => {
  assert.equal(DEFAULT_CASES.length, 40);
  assert.equal(SIZE_CASES.length, 80);
  assert.equal(SWEEP_CASES.length, 72);
  assert.equal(SPECIAL_CASES.length, 9);
  assert.deepEqual([...new Set(ALL_CASES.map(({ board }) => board.puzzle.size))].sort(), [4, 5, 6]);
});

test("R-GRID-1: het bord is N × N voor N = 4, 5 en 6, met een eigen array per rij", () => {
  assertNoFindings(["R-GRID-1"]);
  for (const { params, board } of ALL_CASES) {
    assert.equal(board.puzzle.size, params.size ?? 6);
    assert.equal(board.puzzle.roomGrid.length, board.puzzle.size);
  }
});

test("R-GRID-2: de standaardgrootte is 6 en alleen dan komt het bord door de publicatiepoort; bij N = 4 en 5 is R-GRID-2 de enige reden om te weigeren", () => {
  for (const { label, board } of [...DEFAULT_CASES, ...SIZE_CASES, ...SPECIAL_CASES]) {
    const errors = publicationErrors(board.puzzle);
    if (board.puzzle.size === 6) {
      assert.deepEqual(errors, [], label);
    } else {
      assert.deepEqual(
        errors.map(({ rule }) => rule),
        ["R-GRID-2"],
        label,
      );
    }
  }
});

test("R-GRID-2: een rastergrootte buiten 4 tot en met 6 geeft direct een GeneratorError, ook bij een enorme N", () => {
  for (const size of [0, 1, 2, 3, 7, 8, -1, 1e9, Number.MAX_SAFE_INTEGER]) {
    const started = Date.now();
    assert.throws(
      () => generateBoard("onafh:1", { size }),
      (error: unknown) => error instanceof GeneratorError && error.rule === "R-GRID-2",
      `size ${size}`,
    );
    assert.ok(Date.now() - started < 1000, `size ${size} duurde te lang`);
  }
  for (const size of [4, 6]) {
    assert.equal(generateBoard("onafh:1", { size }).puzzle.size, size);
  }
});

test("R-GRID-3: elke cel is [rij, kolom] binnen het raster, voor objecten en oplossing", () => {
  assertNoFindings(["R-GRID-3"]);
});

test("R-ROOM-1: elke cel hoort bij precies één bestaande kamer", () => {
  assertNoFindings(["R-ROOM-1"]);
});

test("R-ROOM-2: elke kamer is orthogonaal samenhangend, ook bij het maximum aantal kamers", () => {
  assertNoFindings(["R-ROOM-2"]);
});

test("R-ROOM-3: kamernamen zijn uniek, ook bij het maximum aantal kamers", () => {
  assertNoFindings(["R-ROOM-3"]);
  const maximum = SWEEP_CASES.filter(({ params, roomLimit }) => params.minRooms === roomLimit);
  assert.ok(maximum.length >= 36);
  for (const { label, board } of maximum) {
    assert.equal(new Set(board.puzzle.rooms.map(({ name }) => name)).size, board.puzzle.rooms.length, label);
  }
});

test("R-ROOM-4: een bord heeft minstens twee kamers en met minRooms = maxRooms = 2 precies twee, waarin beide kamers voorkomen", () => {
  assertNoFindings(["R-ROOM-4"]);
  const two = SWEEP_CASES.filter(({ params }) => params.minRooms === 2);
  assert.ok(two.length >= 36);
  for (const { label, board } of two) {
    assert.equal(board.puzzle.rooms.length, 2, label);
    assert.equal(new Set(board.puzzle.roomGrid.flat()).size, 2, label);
  }
});

test("R-ROOM-5: elke kamer heeft minstens één cel", () => {
  assertNoFindings(["R-ROOM-5"]);
});

test("D-4: het aantal kamers volgt de knoppen, op het minimum en op het maximum per N", () => {
  for (const { label, params, board } of SWEEP_CASES) {
    assert.equal(board.puzzle.rooms.length, params.minRooms, label);
  }
  for (const { label, board } of DEFAULT_CASES) {
    const count = board.puzzle.rooms.length;
    assert.ok(count >= DEFAULT_PARAMS.minRooms && count <= DEFAULT_PARAMS.maxRooms, `${label}: ${count} kamers`);
  }
});

test("R-OBJ-0: een cel bevat nul of één object, en het aantal objecten volgt de knoppen, ook nul", () => {
  assertNoFindings(["R-OBJ-0"]);
  for (const { label, params, board } of SWEEP_CASES) {
    assert.equal(board.puzzle.objects.length, params.minObjects, label);
  }
});

test("R-OBJ-CAT: elk objecttype staat in catalogus v1 (eigen kopie van de spec)", () => {
  assertNoFindings(["R-OBJ-CAT"]);
});

test("R-OBJ-3: een object heeft minstens één en hoogstens maxObjectCells cellen, in één kamer en orthogonaal samenhangend", () => {
  assertNoFindings(["R-OBJ-3"]);
  for (const { label, params, board } of SWEEP_CASES) {
    for (const object of board.puzzle.objects) {
      assert.ok(object.cells.length >= 1 && object.cells.length <= params.maxObjectCells!, `${label}: ${JSON.stringify(object)}`);
    }
    if (params.maxObjectCells === 1) {
      assert.ok(board.puzzle.objects.every(({ cells }) => cells.length === 1), label);
    }
  }
});

test("R-OBJ-1: bij het maximum aantal en de maximale grootte van objecten staat niemand op een blokkerend object, en die objecten komen voor", () => {
  assertNoFindings(["R-PLACE-4"]);
  const full = SWEEP_CASES.filter(({ params }) => params.minObjects! > 0);
  assert.ok(full.length >= 36);
  const blockingCells = full.flatMap(({ board }) => board.puzzle.objects.filter(({ type }) => BLOCKING.includes(type)).flatMap(({ cells }) => cells));
  assert.ok(blockingCells.length >= 100, `${blockingCells.length} blokkerende cellen`);
});

test("R-PERS-1: een bord heeft N personen: één slachtoffer en N − 1 verdachten", () => {
  assertNoFindings(["R-PERS-1"]);
});

test("R-PERS-2: namen zijn uniek en het geslacht is m of v", () => {
  assertNoFindings(["R-PERS-2"]);
});

test("R-NAME-1: geen enkele naam is leeg of heeft witruimte aan het begin of eind", () => {
  assertNoFindings(["R-NAME-1"]);
});

test("R-NAME-2: elke naam staat in de lijsten uit de spec (eigen kopie), met het geslacht uit de lijst, op elk bord", () => {
  assertNoFindings(["R-NAME-2"]);
});

test("R-CLUE-0: het slachtoffer heeft precies de moordregel, de verdachten en het bord zelf hebben geen clues", () => {
  assertNoFindings(["R-CLUE-0"]);
});

test("D-1: elk bord heeft difficulty makkelijk, en de puzzel bevat alleen de velden van het formaat (G-5)", () => {
  assertNoFindings(["D-1", "G-4", "G-5"]);
  for (const { board } of ALL_CASES) {
    assert.ok(!JSON.stringify(board.puzzle).includes("placements"));
  }
});

test("R-PLACE-1: elke rij heeft precies één persoon, en de oplossing hoort bij het bord", () => {
  assertNoFindings(["R-PLACE-1", "ALG:oplossing"]);
});

test("R-PLACE-2: elke kolom heeft precies één persoon", () => {
  assertNoFindings(["R-PLACE-2"]);
});

test("R-PLACE-3: geen twee personen in dezelfde cel", () => {
  assertNoFindings(["R-PLACE-3"]);
});

test("R-PLACE-4: geen persoon staat op een cel met een blokkerend object (eigen catalogus)", () => {
  assertNoFindings(["R-PLACE-4"]);
});

test("R-KILL-1: de kamer van het slachtoffer bevat precies twee personen en heeft minstens drie cellen, ook bij twee kamers en bij het maximum", () => {
  assertNoFindings(["R-KILL-1"]);
  for (const { label, board } of ALL_CASES) {
    const { puzzle, solution } = board;
    const victim = puzzle.persons.find(({ role }) => role === "victim")!;
    const [r, c] = solution.placements[victim.name]!;
    const room = puzzle.roomGrid[r]![c]!;
    assert.ok(puzzle.roomGrid.flat().filter((id) => id === room).length >= 3, label);
  }
});

test("R-KILL-2: de andere persoon in de kamer van het slachtoffer is een verdachte, en killer() wijst hem aan", () => {
  assertNoFindings(["R-KILL-2"]);
  for (const { label, board } of ALL_CASES) {
    const { puzzle, solution } = board;
    const victim = puzzle.persons.find(({ role }) => role === "victim")!;
    const [r, c] = solution.placements[victim.name]!;
    const room = puzzle.roomGrid[r]![c];
    const others = puzzle.persons.filter(
      (person) => person !== victim && puzzle.roomGrid[solution.placements[person.name]![0]]![solution.placements[person.name]![1]] === room,
    );
    assert.equal(others.length, 1, label);
    assert.equal(killer(puzzle, solution), others[0]!.name, label);
  }
});

test("R-KILL-3: andere kamers mogen elk aantal personen bevatten: met twee kamers staan N − 2 personen in de andere kamer", () => {
  for (const { label, params, board } of SWEEP_CASES.filter(({ params }) => params.minRooms === 2)) {
    const size = board.puzzle.size;
    const victim = board.puzzle.persons.find(({ role }) => role === "victim")!;
    const [r, c] = board.solution.placements[victim.name]!;
    const room = board.puzzle.roomGrid[r]![c];
    const elsewhere = Object.values(board.solution.placements).filter(([pr, pc]) => board.puzzle.roomGrid[pr]![pc] !== room);
    assert.equal(elsewhere.length, size - 2, `${label} ${JSON.stringify(params)}`);
  }
});

test("V-STRUCT: de gedeelde validators geven hetzelfde oordeel als de eigen checker, op alle borden", () => {
  for (const { entry, findings } of FINDINGS) {
    const { puzzle, solution } = entry.board;
    assert.deepEqual(findings, [], entry.label);
    assert.deepEqual(puzzleFormatErrors(puzzle), [], entry.label);
    assert.deepEqual(validateSolution(puzzle, solution), [], entry.label);
    assert.equal(holdsKillRule(puzzle, solution), true, entry.label);
    // validatePuzzle meldt alleen R-CLUE-0 (V-CLUE-PER-PERSON), één keer per verdachte.
    assert.deepEqual(
      validatePuzzle(puzzle).map(({ rule, requirement }) => `${rule}/${requirement}`),
      new Array(puzzle.size - 1).fill("R-CLUE-0/V-CLUE-PER-PERSON"),
      entry.label,
    );
  }
});

test("ALG: de seeds uit SPECIAL (leeg, spaties, NUL, enkel surrogaat, __proto__, 100000 tekens) geven elk een geldig bord", () => {
  const prints = new Set(SPECIAL_CASES.map(({ board }) => fingerprint(board)));
  assert.equal(prints.size, SPECIAL_CASES.length);
});

// ---------------------------------------------------------------------------------------
// Variatie
// ---------------------------------------------------------------------------------------

test("ALG: de personen zijn gevarieerd: veel namen, en beide geslachten voor slachtoffer en verdachten", () => {
  const boards = DEFAULT_CASES.map(({ board }) => board.puzzle);
  assert.ok(new Set(boards.flatMap(({ persons }) => persons.map(({ name }) => name))).size >= 25);
  for (const role of ["victim", "suspect"]) {
    const genders = new Set(boards.flatMap(({ persons }) => persons.filter((p) => p.role === role).map((p) => p.gender)));
    assert.deepEqual([...genders].sort(), ["m", "v"], role);
  }
});

test("ALG: de oplossingen zijn gevarieerd: slachtoffer en moordenaar staan over de borden heen in veel verschillende rijen en kolommen", () => {
  const rows = { victim: new Set<number>(), killer: new Set<number>() };
  const columns = { victim: new Set<number>(), killer: new Set<number>() };
  for (const { board } of DEFAULT_CASES) {
    const victim = board.puzzle.persons.find(({ role }) => role === "victim")!;
    const murderer = killer(board.puzzle, board.solution)!;
    const cells = { victim: board.solution.placements[victim.name]!, killer: board.solution.placements[murderer]! };
    for (const who of ["victim", "killer"] as const) {
      rows[who].add(cells[who][0]);
      columns[who].add(cells[who][1]);
    }
  }
  for (const who of ["victim", "killer"] as const) {
    assert.equal(rows[who].size, 6, `${who}: rijen`);
    assert.equal(columns[who].size, 6, `${who}: kolommen`);
  }
});

test("ALG: de kamers zijn gevarieerd: veel kamernamen, en de kamer van het slachtoffer wisselt in naam en grootte", () => {
  const names = new Set(DEFAULT_CASES.flatMap(({ board }) => board.puzzle.rooms.map(({ name }) => name)));
  assert.ok(names.size >= 15, `${names.size} kamernamen`);
  const victimRooms = DEFAULT_CASES.map(({ board: { puzzle, solution } }) => {
    const victim = puzzle.persons.find(({ role }) => role === "victim")!;
    const [r, c] = solution.placements[victim.name]!;
    const id = puzzle.roomGrid[r]![c]!;
    return { name: puzzle.rooms.find((room) => room.id === id)!.name, size: puzzle.roomGrid.flat().filter((x) => x === id).length };
  });
  assert.ok(new Set(victimRooms.map(({ name }) => name)).size >= 10);
  assert.ok(new Set(victimRooms.map(({ size }) => size)).size >= 4);
});

// ---------------------------------------------------------------------------------------
// Determinisme (G-1) en toevalsbron
// ---------------------------------------------------------------------------------------

function fingerprint(board: GeneratedBoard): string {
  return `${serializePuzzle(board.puzzle)}\n${serializeSolution(board.solution)}`;
}

test("ALG: de seed wordt volledig gebruikt: anagrammen, spaties, hoofdletters, normalisatie en lange seeds geven verschillende borden", () => {
  const permutations = (items: string[]): string[][] =>
    items.length <= 1 ? [items] : items.flatMap((item, index) => permutations([...items.slice(0, index), ...items.slice(index + 1)]).map((rest) => [item, ...rest]));
  const long = "x".repeat(5000);
  const groups: string[][] = [
    ["ab", "ba"],
    permutations(["a", "b", "c", "d"]).map((letters) => letters.join("")),
    ["x", "x ", " x", "x  ", "x\n", "\nx", "x\t"],
    range(10).map((count) => `a${" ".repeat(count)}`),
    ["A", "a"],
    ["é", "é"],
    ["6a:1", "6a:2", "6a:1:1", "6a:10", "6a:11"],
    ["😀", "😁"],
    [long, `${long.slice(0, -1)}y`, `y${long.slice(1)}`, `${long.slice(0, 2500)}y${long.slice(2501)}`, `${long}x`, long.slice(1)],
    ["a".repeat(100000), `${"a".repeat(99999)}b`, `b${"a".repeat(99999)}`, "a".repeat(99999)],
  ];
  for (const group of groups) {
    const prints = group.map((seed) => fingerprint(generateBoard(seed)));
    assert.equal(new Set(prints).size, group.length, group.map(short).join(" | "));
  }
});

test("G-1: de uitkomst hangt niet af van eerdere aanroepen: omgekeerde volgorde, tussendoor andere knoppen en mislukte aanroepen", () => {
  const seeds = DEFAULT_CASES.map(({ seed }) => seed);
  const expected = DEFAULT_CASES.map(({ board }) => fingerprint(board));
  const reversed = [...seeds.keys()].reverse().map((index) => [index, fingerprint(generateBoard(seeds[index]!))] as const);
  for (const [index, print] of reversed) {
    assert.equal(print, expected[index], seeds[index]);
  }
  seeds.forEach((seed, index) => {
    generateBoard(`${seed}:storing`, { size: 4 + (index % 3), minRooms: 2 + (index % 3) });
    assert.throws(() => generateBoard(seed, { size: 9 }), GeneratorError);
    assert.throws(() => generateBoard(seed, { minRooms: 1 }), RangeError);
    assert.equal(fingerprint(generateBoard(seed)), expected[index], seed);
  });
});

const KNOB_VARIANTS: Array<Partial<GeneratorParams>> = [
  {},
  { size: 4 },
  { size: 5 },
  { minRooms: 2, maxRooms: 2 },
  { minObjects: 0, maxObjects: 0 },
  { maxObjectCells: 1 },
  { maxObjectCells: 3 },
];

test("D-4: dezelfde seed met andere knoppen geeft een ander bord", () => {
  // Elke knop verandert het bord voor minstens één van vijf seeds (bij één seed kan een knop toevallig niets uitmaken).
  const seeds = ["onafh:1", "onafh:2", "onafh:3", "onafh:4", "onafh:5"];
  for (const params of KNOB_VARIANTS.slice(1)) {
    const differs = seeds.some((seed) => fingerprint(generateBoard(seed, params)) !== fingerprint(generateBoard(seed)));
    assert.ok(differs, JSON.stringify(params));
  }
  const prints = KNOB_VARIANTS.map((params) => fingerprint(generateBoard("onafh:2", params)));
  assert.equal(new Set(prints).size, KNOB_VARIANTS.length);
});

test("G-1: dezelfde seed met dezelfde knoppen geeft bytegelijk hetzelfde bord", () => {
  for (const params of KNOB_VARIANTS) {
    const print = fingerprint(generateBoard("onafh:2", params));
    assert.equal(fingerprint(generateBoard("onafh:2", { ...params })), print, JSON.stringify(params));
  }
});

test("D-4: een gedeeltelijke params wordt met DEFAULT_PARAMS samengevoegd en wijzigt niets: ook niet na een fout", () => {
  const before = structuredClone(DEFAULT_PARAMS);
  const partial = Object.freeze({ size: 5 });
  assert.equal(fingerprint(generateBoard("onafh:2", partial)), fingerprint(generateBoard("onafh:2", { ...DEFAULT_PARAMS, size: 5 })));
  const bad = { size: 7, minRooms: 3 };
  assert.throws(() => generateBoard("onafh:2", bad), GeneratorError);
  assert.deepEqual(bad, { size: 7, minRooms: 3 });
  assert.deepEqual(DEFAULT_PARAMS, before);
  assert.equal(fingerprint(generateBoard("onafh:2")), fingerprint(DEFAULT_CASES[1]!.board));
});

test("ALG: elke aanroep levert verse objecten: wijzigen van een bord verandert het volgende niet, en bord en oplossing delen geen cel-arrays", () => {
  const first = generateBoard("onafh:3");
  const expected = fingerprint(first);
  first.puzzle.persons.push({ name: "Zed", gender: "m", role: "suspect", clues: [] });
  first.puzzle.roomGrid[0]![0] = "x";
  first.puzzle.objects[0]?.cells.push([9, 9]);
  first.solution.placements.Zed = [9, 9];
  const second = generateBoard("onafh:3");
  assert.equal(fingerprint(second), expected);
  assert.notEqual(second.puzzle, first.puzzle);
  assert.notEqual(second.solution, first.solution);

  assert.deepEqual(Object.keys(second).sort(), ["puzzle", "solution"]);
  const cellArrays = new Set<unknown>(second.puzzle.objects.flatMap(({ cells }) => cells));
  for (const cell of Object.values(second.solution.placements)) {
    assert.ok(!cellArrays.has(cell));
  }
  assert.equal(new Set(second.puzzle.roomGrid).size, second.puzzle.size);
});

/**
 * Vervangt een eigenschap door een functie die een aanroep noteert en een fout gooit. Geeft
 * de functie terug die de eigenschap herstelt.
 */
function stub(target: object, name: string, calls: string[]): () => void {
  const own = Object.getOwnPropertyDescriptor(target, name);
  const trap = Object.assign(
    () => {
      calls.push(name);
      throw new Error(`${name} is aangeroepen`);
    },
    { now: () => {
      calls.push(`${name}.now`);
      throw new Error(`${name}.now is aangeroepen`);
    }, bigint: () => {
      calls.push(`${name}.bigint`);
      throw new Error(`${name}.bigint is aangeroepen`);
    } },
  );
  Object.defineProperty(target, name, { configurable: true, writable: true, enumerable: own?.enumerable ?? false, value: trap });
  return () => {
    if (own === undefined) {
      Reflect.deleteProperty(target, name);
    } else {
      Object.defineProperty(target, name, own);
    }
  };
}

test("ALG: de generator gebruikt op geen enkel bord een toevalsbron of klok buiten de seed (Math.random, Date, performance, hrtime, crypto)", async () => {
  const crypto = await import("node:crypto");
  const calls: string[] = [];
  const restore = [
    stub(Math, "random", calls),
    stub(globalThis, "Date", calls),
    stub(globalThis.performance, "now", calls),
    stub(process, "hrtime", calls),
    stub(globalThis.crypto, "getRandomValues", calls),
    stub(globalThis.crypto, "randomUUID", calls),
    stub(crypto.default, "randomInt", calls),
    stub(crypto.default, "randomBytes", calls),
    stub(crypto.default, "randomUUID", calls),
    stub(crypto.default, "randomFillSync", calls),
  ];
  const probe: string[] = [];
  let again: string[] = [];
  try {
    for (const name of ["random", "Date"] as const) {
      try {
        if (name === "random") {
          Math.random();
        } else {
          new Date();
        }
      } catch {
        probe.push(name);
      }
    }
    calls.length = 0;
    again = ALL_CASES.map(({ seed, params }) => fingerprint(generateBoard(seed, params)));
  } finally {
    for (const undo of restore) {
      undo();
    }
  }
  assert.deepEqual(probe, ["random", "Date"], "de stubs werken");
  assert.deepEqual(calls, [], "de generator riep een toevalsbron of klok aan");
  ALL_CASES.forEach(({ label, board }, index) => {
    assert.equal(again[index], fingerprint(board), label);
  });
});

test("ALG: de uitkomst hangt niet af van tijdzone of taal: kindprocessen met andere TZ en LANG geven dezelfde borden", () => {
  const module = new URL("./generate-board.js", import.meta.url).href;
  const model = new URL("../model/puzzle.js", import.meta.url).href;
  const solutionModule = new URL("../model/solution.js", import.meta.url).href;
  const seeds = ["onafh:1", "onafh:2", "", "🔍 ü", "daily-murdoku:2026-12-15"];
  const script = `
    import { createHash } from "node:crypto";
    import { generateBoard } from ${JSON.stringify(module)};
    import { serializePuzzle } from ${JSON.stringify(model)};
    import { serializeSolution } from ${JSON.stringify(solutionModule)};
    const hash = createHash("sha256");
    for (const seed of ${JSON.stringify(seeds)}) {
      const { puzzle, solution } = generateBoard(seed);
      hash.update(serializePuzzle(puzzle) + "\\n" + serializeSolution(solution));
    }
    process.stdout.write(hash.digest("hex"));
  `;
  const hash = createHash("sha256");
  for (const seed of seeds) {
    hash.update(fingerprint(generateBoard(seed)));
  }
  const expected = hash.digest("hex");
  for (const env of [
    { TZ: "Pacific/Auckland", LANG: "tr_TR.UTF-8", LC_ALL: "tr_TR.UTF-8" },
    { TZ: "UTC", LANG: "C", LC_ALL: "C" },
  ]) {
    const run = spawnSync(process.execPath, ["--input-type=module", "-e", script], {
      env: { ...process.env, ...env },
      encoding: "utf8",
      cwd: fileURLToPath(new URL(".", import.meta.url)),
    });
    assert.equal(run.status, 0, run.stderr);
    assert.equal(run.stdout, expected, JSON.stringify(env));
  }
});
