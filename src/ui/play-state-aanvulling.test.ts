import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { parsePuzzle, type Cell, type Puzzle } from "../model/puzzle.js";
import { parseSolution, type Solution } from "../model/solution.js";
import { MESSAGE_BLOCKED, clickCell, initialPlayState, showSolution, togglePerson, type PlayState } from "./play-state.js";

/*
 * Aanvulling op play-state.test.ts: eigenschappen die over alle golden fixtures of over een
 * lange reeks stappen gelden (UI-SELECT, UI-PLACE, UI-BLOCKED-CLICK, UI-PREVIEW, R-OBJ-1,
 * R-OBJ-2, R-PLACE-3, R-GRID-2). Wat een cel blokkeert, staat hier uit spec §2.3 (R-OBJ-CAT)
 * en niet uit de catalogus van de code: zo controleert de test de catalogus ook.
 */

const GOLDEN_URL = new URL("../../src/fixtures/golden/", import.meta.url);

/** De namen van de golden fixtures; `tsc` kopieert geen JSON naar dist/, dus het pad loopt vanuit dist/ui/ terug naar src/. */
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

/** R-OBJ-CAT: de blokkerende objecttypen, letterlijk uit de spec. */
const BLOCKING = new Set(["table", "plant", "cactus", "cabinet", "bookshelf", "tv", "piano", "fireplace", "statue", "barrel", "desk"]);

/** Alle cellen van een puzzel met hun blokkade volgens R-OBJ-CAT. */
function cellsOf(puzzle: Puzzle): Array<{ cell: Cell; blocked: boolean }> {
  const result: Array<{ cell: Cell; blocked: boolean }> = [];
  for (let row = 0; row < puzzle.size; row++) {
    for (let col = 0; col < puzzle.size; col++) {
      const blocked = puzzle.objects.some((object) => BLOCKING.has(object.type) && object.cells.some(([r, c]) => r === row && c === col));
      result.push({ cell: [row, col], blocked });
    }
  }
  return result;
}

function placed(state: PlayState): Record<string, Cell> {
  return Object.fromEntries(state.placements);
}

function place(puzzle: Puzzle, state: PlayState, name: string, cell: Cell): PlayState {
  return clickCell(puzzle, togglePerson(puzzle, state, name), cell);
}

// --- R-OBJ-1, R-OBJ-2 ------------------------------------------------------------------------

test("R-OBJ-1: elke cel met een blokkerend object, op elke golden fixture, weigert een gekozen persoon: niemand komt erop te staan, de keuze blijft en de pagina meldt het (UI-BLOCKED-CLICK)", () => {
  let blockedCells = 0;
  for (const name of GOLDEN_NAMES) {
    const puzzle = golden(name);
    const chosen = puzzle.persons[1]?.name ?? "";
    for (const { cell, blocked } of cellsOf(puzzle)) {
      if (!blocked) continue;
      blockedCells++;
      const before = togglePerson(puzzle, initialPlayState(), chosen);
      const after = clickCell(puzzle, before, cell);
      assert.deepEqual(placed(after), {}, `${name} ${JSON.stringify(cell)}`);
      assert.equal(after.selected, chosen, `${name} ${JSON.stringify(cell)}`);
      assert.equal(after.message, MESSAGE_BLOCKED, `${name} ${JSON.stringify(cell)}`);
    }
  }
  // De proef bewijst niets op fixtures zonder blokkerende cellen.
  assert.ok(blockedCells >= 6, `te weinig blokkerende cellen: ${blockedCells}`);
});

test("R-OBJ-2: elke cel zonder blokkerend object, ook met een bezetbaar object, op elke golden fixture, neemt een gekozen persoon aan (UI-PLACE)", () => {
  let occupiable = 0;
  for (const name of GOLDEN_NAMES) {
    const puzzle = golden(name);
    const chosen = puzzle.persons[1]?.name ?? "";
    for (const { cell, blocked } of cellsOf(puzzle)) {
      if (blocked) continue;
      const after = place(puzzle, initialPlayState(), chosen, cell);
      assert.deepEqual(placed(after), { [chosen]: cell }, `${name} ${JSON.stringify(cell)}`);
      assert.equal(after.selected, null);
      if (puzzle.objects.some((object) => !BLOCKING.has(object.type) && object.cells.some(([r, c]) => r === cell[0] && c === cell[1]))) occupiable++;
    }
  }
  assert.ok(occupiable >= 5, `te weinig bezetbare objectcellen: ${occupiable}`);
});

test("R-OBJ-1: een klik op een blokkerende cel zonder keuze pakt niemand op en wijzigt de plaatsingen niet, ook als er een persoon op het bord staat", () => {
  for (const name of GOLDEN_NAMES) {
    const puzzle = golden(name);
    const cells = cellsOf(puzzle);
    const free = cells.find((candidate) => !candidate.blocked)?.cell ?? [0, 0];
    const start = place(puzzle, initialPlayState(), puzzle.persons[1]?.name ?? "", free);
    for (const { cell } of cells.filter((candidate) => candidate.blocked)) {
      const after = clickCell(puzzle, start, cell);
      assert.deepEqual(placed(after), placed(start), `${name} ${JSON.stringify(cell)}`);
      assert.equal(after.selected, null);
    }
  }
});

// --- UI-PLACE --------------------------------------------------------------------------------

test("UI-PLACE: een object van meer cellen telt per cel: Sophie op de ene cel van de bank laat de andere cel vrij voor Lucas (landhuis-6x6)", () => {
  const puzzle = golden("landhuis-6x6");
  const state = place(puzzle, place(puzzle, initialPlayState(), "Sophie", [1, 2]), "Lucas", [1, 1]);
  assert.deepEqual(placed(state), { Sophie: [1, 2], Lucas: [1, 1] });
});

test("UI-PLACE: een gekozen persoon die al op het bord staat, verhuist naar de cel van een ander: de ander gaat van het bord en de oude cel is vrij (R-PLACE-3)", () => {
  const puzzle = golden("feest-6x6");
  const both = place(puzzle, place(puzzle, initialPlayState(), "Femke", [1, 1]), "Koen", [0, 0]);
  const state = place(puzzle, both, "Femke", [0, 0]);
  assert.deepEqual(placed(state), { Femke: [0, 0] });
  assert.equal(state.selected, null);
  // De oude cel is werkelijk vrij: een klik erop zonder keuze pakt niemand op, maar streept
  // haar door (UI-CROSS, sinds story F3b).
  const after = clickCell(puzzle, state, [1, 1]);
  assert.deepEqual(placed(after), placed(state));
  assert.equal(after.selected, null);
  assert.deepEqual([...after.crossed], ["1,1"]);
});

test("R-GRID-2: de grenzen van het bord komen uit de puzzel, niet uit een vaste 6: op een 4×4-bord kan [3, 3] wel en [4, 0] niet", () => {
  const puzzle = golden("tuinhuis-4x4");
  assert.equal(puzzle.size, 4);
  const free = cellsOf(puzzle).find((candidate) => !candidate.blocked && candidate.cell[0] === 3 && candidate.cell[1] === 3);
  assert.ok(free, "[3, 3] is in tuinhuis-4x4 geen vrije cel: kies een andere cel");
  const chosen = togglePerson(puzzle, initialPlayState(), puzzle.persons[0]?.name ?? "");
  assert.deepEqual(Object.values(placed(clickCell(puzzle, chosen, [3, 3]))), [[3, 3]]);
  for (const cell of [[4, 0], [0, 4], [5, 5]] as Cell[]) {
    assert.throws(() => clickCell(puzzle, chosen, cell), /buiten het bord/, JSON.stringify(cell));
  }
});

test("UI-COORD: de aankondiging van een plaatsing noemt de cel 1-gebaseerd en in de juiste volgorde: rij eerst, dan kolom", () => {
  const puzzle = golden("feest-6x6");
  const table: Array<[Cell, string]> = [
    [[0, 0], "Rij 1, kolom 1"],
    [[0, 5], "Rij 1, kolom 6"],
    [[5, 5], "Rij 6, kolom 6"],
    [[3, 0], "Rij 4, kolom 1"],
    [[4, 4], "Rij 5, kolom 5"],
  ];
  for (const [cell, text] of table) {
    const state = place(puzzle, initialPlayState(), "Koen", cell);
    assert.ok(state.announcement?.includes("Koen"), state.announcement ?? "geen aankondiging");
    assert.ok(state.announcement?.includes(text), `${state.announcement} bevat niet ${text}`);
  }
});

// --- Model --------------------------------------------------------------------------------------

/** Een kleine vaste pseudo-random reeks (LCG): zo is elke falende reeks reproduceerbaar. */
function rng(seed: number): () => number {
  let value = seed >>> 0;
  return () => {
    value = (Math.imul(value, 1664525) + 1013904223) >>> 0;
    return value / 0x100000000;
  };
}

/** Het model van §9.4 in de eenvoudigste vorm: een record en een keuze, zonder deelcode met play-state.ts. */
interface Model {
  selected: string | null;
  at: Record<string, Cell>;
}

function modelClick(model: Model, cell: Cell, blocked: boolean): Model {
  if (blocked) return model;
  const occupant = Object.entries(model.at).find(([, [r, c]]) => r === cell[0] && c === cell[1])?.[0];
  const at = { ...model.at };
  if (model.selected !== null) {
    if (occupant !== undefined) delete at[occupant];
    at[model.selected] = cell;
    return { selected: null, at };
  }
  if (occupant !== undefined) {
    delete at[occupant];
    return { selected: occupant, at };
  }
  return model;
}

test("ALG: een lange vaste reeks kiezen en klikken geeft elke stap dezelfde toestand als het eenvoudige model van UI-SELECT, UI-PLACE en UI-BLOCKED-CLICK, met geen twee personen op één cel (R-PLACE-3)", () => {
  for (const name of ["feest-6x6", "landhuis-6x6", "tuinhuis-4x4", "atelier-6x6"]) {
    const puzzle = golden(name);
    const cells = cellsOf(puzzle);
    const random = rng(20261217);
    let state = initialPlayState();
    let model: Model = { selected: null, at: {} };
    for (let step = 0; step < 400; step++) {
      const label = `${name} stap ${step}`;
      if (random() < 0.4) {
        const person = puzzle.persons[Math.floor(random() * puzzle.persons.length)]?.name ?? "";
        state = togglePerson(puzzle, state, person);
        model = { ...model, selected: model.selected === person ? null : person };
      } else {
        const target = cells[Math.floor(random() * cells.length)];
        assert.ok(target);
        state = clickCell(puzzle, state, target.cell);
        model = modelClick(model, target.cell, target.blocked);
      }
      assert.equal(state.selected, model.selected, label);
      assert.deepEqual(placed(state), model.at, label);
      // R-PLACE-3, R-OBJ-1: elke cel hoogstens één keer, nooit een blokkerende cel, altijd op het bord.
      const keys = [...state.placements.values()].map(([row, col]) => `${row},${col}`);
      assert.equal(new Set(keys).size, keys.length, label);
      for (const [row, col] of state.placements.values()) {
        assert.ok(row >= 0 && row < puzzle.size && col >= 0 && col < puzzle.size, label);
        assert.equal(cells[row * puzzle.size + col]?.blocked, false, label);
      }
    }
  }
});

// --- UI-PREVIEW ---------------------------------------------------------------------------------

test('UI-PREVIEW: "Toon oplossing" zet op elke golden fixture precies de oplossing op het bord en kiest niemand', () => {
  for (const name of GOLDEN_NAMES) {
    const puzzle = golden(name);
    const solution = goldenSolution(name);
    const shown = showSolution(puzzle, initialPlayState(), solution);
    assert.deepEqual(placed(shown), solution.placements, name);
    assert.equal(shown.selected, null, name);
    assert.equal(shown.placements.size, puzzle.size, name);
  }
});

test("UI-PREVIEW: na \"Toon oplossing\" werkt het bord als na plaatsen met UI-PLACE: een klik op een cel van de oplossing pakt die persoon op, en plaatsen op een bezette cel verdringt", () => {
  const puzzle = golden("feest-6x6");
  const shown = showSolution(puzzle, initialPlayState(), goldenSolution("feest-6x6"));
  const pickedUp = clickCell(puzzle, shown, [0, 3]);
  assert.equal(pickedUp.selected, "Koen");
  assert.equal(pickedUp.placements.has("Koen"), false);
  assert.equal(pickedUp.placements.size, 5);

  const displaced = place(puzzle, shown, "Koen", [1, 1]);
  assert.equal(displaced.placements.has("Femke"), false);
  assert.deepEqual(displaced.placements.get("Koen"), [1, 1]);
  assert.equal(displaced.placements.size, 5);
});

test("UI-PREVIEW: de plaatsingen na \"Toon oplossing\" staan op bezetbare cellen en delen geen rij of kolom (de oplossing voldoet aan R-PLACE)", () => {
  for (const name of GOLDEN_NAMES) {
    const puzzle = golden(name);
    const cells = cellsOf(puzzle);
    const shown = showSolution(puzzle, initialPlayState(), goldenSolution(name));
    const rows = new Set<number>();
    const cols = new Set<number>();
    for (const [row, col] of shown.placements.values()) {
      assert.equal(cells[row * puzzle.size + col]?.blocked, false, name);
      rows.add(row);
      cols.add(col);
    }
    assert.equal(rows.size, puzzle.size, name);
    assert.equal(cols.size, puzzle.size, name);
  }
});
