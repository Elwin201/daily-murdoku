import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { parsePuzzle, type Cell, type Puzzle } from "../model/puzzle.js";
import { parseSolution, type Solution } from "../model/solution.js";
import { cellKey } from "./board.js";
import {
  MESSAGE_BLOCKED,
  clearBoard,
  clickCell,
  clueKey,
  dismissMessage,
  initialPlayState,
  showSolution,
  tickClue,
  togglePerson,
  type PlayState,
} from "./play-state.js";

/*
 * Aanvulling op play-state.test.ts voor story F3b: eigenschappen van doorstrepen, afvinken en
 * wissen die over alle golden fixtures of over een lange reeks stappen gelden (UI-CROSS,
 * UI-TICK, UI-CLEAR, UI-PLACE, UI-PREVIEW, UI-BLOCKED-CLICK). Wat een cel blokkeert, staat hier
 * uit spec §2.3 (R-OBJ-CAT) en niet uit de catalogus van de code. Het model van de lange reeks
 * is een eenvoudig record zonder deelcode met play-state.ts, met een vaste seed.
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

function crossed(state: PlayState): string[] {
  return [...state.crossed].sort();
}

function ticked(state: PlayState): string[] {
  return [...state.ticked].sort();
}

function place(puzzle: Puzzle, state: PlayState, name: string, cell: Cell): PlayState {
  return clickCell(puzzle, togglePerson(puzzle, state, name), cell);
}

/** Alle clues van een puzzel als [persoon of null, plaats]. */
function cluesOf(puzzle: Puzzle): Array<[string | null, number]> {
  const all: Array<[string | null, number]> = [];
  for (const person of puzzle.persons) {
    for (let index = 0; index < person.clues.length; index++) all.push([person.name, index]);
  }
  for (let index = 0; index < puzzle.globalClues.length; index++) all.push([null, index]);
  return all;
}

// --- UI-CROSS --------------------------------------------------------------------------------

test("UI-CROSS: een klik op een blokkerende cel, op elke golden fixture, streept niets door en laat plaatsingen, doorstrepingen en vinkjes staan, met of zonder keuze", () => {
  let blockedCells = 0;
  for (const name of GOLDEN_NAMES) {
    const puzzle = golden(name);
    const cells = cellsOf(puzzle);
    const free = cells.filter((candidate) => !candidate.blocked).map((candidate) => candidate.cell);
    const [first, second, third] = free;
    assert.ok(first && second && third);
    const [person, other] = puzzle.persons;
    assert.ok(person && other);
    // Een bord met een persoon, een doorstreping en een vinkje.
    let start = place(puzzle, initialPlayState(), person.name, first);
    start = clickCell(puzzle, start, second);
    start = tickClue(puzzle, start, person.name, 0, true);
    assert.deepEqual(crossed(start), [cellKey(second)]);

    for (const { cell } of cells.filter((candidate) => candidate.blocked)) {
      blockedCells++;
      for (const chosen of [null, other.name] as Array<string | null>) {
        const before: PlayState = chosen === null ? start : togglePerson(puzzle, start, chosen);
        const after: PlayState = clickCell(puzzle, before, cell);
        const label: string = `${name} ${cellKey(cell)} keuze ${chosen}`;
        assert.deepEqual(crossed(after), [cellKey(second)], label);
        assert.deepEqual(placed(after), placed(before), label);
        assert.deepEqual(ticked(after), ticked(before), label);
        assert.equal(after.selected, before.selected, label);
        assert.equal(after.message, MESSAGE_BLOCKED, label);
      }
    }
    // De derde vrije cel is nog gewoon door te strepen: de proef hierboven bewijst niet dat strepen kapot is.
    assert.deepEqual(crossed(clickCell(puzzle, start, third)), [cellKey(second), cellKey(third)].sort());
  }
  assert.ok(blockedCells >= 6, `te weinig blokkerende cellen: ${blockedCells}`);
});

test("UI-CROSS: elke vrije cel van elke golden fixture, met of zonder bezetbaar object, is door te strepen en weer vrij te geven", () => {
  let occupiable = 0;
  for (const name of GOLDEN_NAMES) {
    const puzzle = golden(name);
    for (const { cell, blocked } of cellsOf(puzzle)) {
      if (blocked) continue;
      const on = clickCell(puzzle, initialPlayState(), cell);
      assert.deepEqual(crossed(on), [cellKey(cell)], `${name} ${cellKey(cell)}`);
      assert.deepEqual(crossed(clickCell(puzzle, on, cell)), [], `${name} ${cellKey(cell)}`);
      if (puzzle.objects.some((object) => !BLOCKING.has(object.type) && object.cells.some(([r, c]) => r === cell[0] && c === cell[1]))) occupiable++;
    }
  }
  assert.ok(occupiable >= 5, `te weinig bezetbare objectcellen: ${occupiable}`);
});

test("UI-CROSS: een object van meer cellen wordt per cel doorgestreept: de bank in landhuis-6x6 op [1, 1] en [1, 2]", () => {
  const puzzle = golden("landhuis-6x6");
  const state = clickCell(puzzle, initialPlayState(), [1, 1]);
  assert.deepEqual(crossed(state), ["1,1"]);
  assert.equal(state.crossed.has(cellKey([1, 2])), false);
});

test("UI-PLACE: de opgepakte persoon opnieuw op zijn oude cel zetten brengt hem terug zonder doorstreping, en nog een klik pakt hem weer op", () => {
  const puzzle = golden("landhuis-6x6");
  const picked = clickCell(puzzle, place(puzzle, initialPlayState(), "Sophie", [1, 2]), [1, 2]);
  assert.equal(picked.selected, "Sophie");
  const back = clickCell(puzzle, picked, [1, 2]);
  assert.deepEqual(placed(back), { Sophie: [1, 2] });
  assert.equal(back.selected, null);
  assert.deepEqual(crossed(back), []);
  const again = clickCell(puzzle, back, [1, 2]);
  assert.equal(again.selected, "Sophie");
  assert.deepEqual(placed(again), {});
  assert.deepEqual(crossed(again), []);
});

test("UI-CROSS: een gekozen persoon die al op het bord staat, op zijn eigen cel klikken streept niets door en laat hem staan", () => {
  const puzzle = golden("landhuis-6x6");
  const chosen = togglePerson(puzzle, place(puzzle, initialPlayState(), "Henk", [0, 5]), "Henk");
  const state = clickCell(puzzle, chosen, [0, 5]);
  assert.deepEqual(placed(state), { Henk: [0, 5] });
  assert.equal(state.selected, null);
  assert.deepEqual(crossed(state), []);
});

test("UI-CROSS: een persoon plaatsen op de plek van een ander laat de leeggekomen cel niet doorgestreept en haalt de streep op de nieuwe cel weg", () => {
  const puzzle = golden("landhuis-6x6");
  let state = place(puzzle, initialPlayState(), "Sophie", [1, 2]);
  state = clickCell(puzzle, state, [2, 2]);
  state = clickCell(puzzle, state, [4, 4]);
  assert.deepEqual(crossed(state), ["2,2", "4,4"]);
  // Julia vervangt Sophie: Sophie gaat van het bord, [1, 2] is niet doorgestreept.
  state = place(puzzle, state, "Julia", [1, 2]);
  assert.deepEqual(placed(state), { Julia: [1, 2] });
  assert.deepEqual(crossed(state), ["2,2", "4,4"]);
  // Julia op een doorgestreepte cel: alleen die streep verdwijnt.
  state = place(puzzle, state, "Julia", [2, 2]);
  assert.deepEqual(crossed(state), ["4,4"]);
});

// --- UI-TICK ---------------------------------------------------------------------------------

test("UI-TICK: op elke golden fixture heeft elke clue een eigen sleutel, en afvinken van één clue zet precies die sleutel aan en niets anders", () => {
  for (const name of GOLDEN_NAMES) {
    const puzzle = golden(name);
    const clues = cluesOf(puzzle);
    const keys = clues.map(([person, index]) => clueKey(person, index));
    assert.equal(new Set(keys).size, keys.length, `${name}: twee clues met dezelfde sleutel`);
    // Het slachtoffer heeft de moordregel als enige clue en die is afvinkbaar (R-CLUE-0).
    assert.ok(clues.length >= puzzle.persons.length, name);
    for (const [person, index] of clues) {
      const on = tickClue(puzzle, initialPlayState(), person, index, true);
      assert.deepEqual(ticked(on), [clueKey(person, index)], `${name} ${person ?? "globaal"} ${index}`);
      assert.deepEqual(ticked(tickClue(puzzle, on, person, index, false)), []);
    }
    // Alles tegelijk afvinken geeft evenveel vinkjes als clues.
    let all = initialPlayState();
    for (const [person, index] of clues) all = tickClue(puzzle, all, person, index, true);
    assert.equal(all.ticked.size, clues.length, name);
  }
});

test("UI-TICK: vinkjes blijven bij plaatsen, verplaatsen, oppakken, doorstrepen, kiezen en de oplossing tonen op elke golden fixture staan", () => {
  for (const name of GOLDEN_NAMES) {
    const puzzle = golden(name);
    const clues = cluesOf(puzzle);
    let state = initialPlayState();
    for (const [person, index] of clues) state = tickClue(puzzle, state, person, index, true);
    const all = ticked(state);
    const person = puzzle.persons[1]?.name ?? "";
    const free = cellsOf(puzzle).filter((candidate) => !candidate.blocked);
    const [first, second, third] = free.map((candidate) => candidate.cell);
    assert.ok(first && second && third);
    const steps: Array<[string, PlayState]> = [];
    state = togglePerson(puzzle, state, person);
    steps.push(["kiezen", state]);
    state = clickCell(puzzle, state, first);
    steps.push(["plaatsen", state]);
    state = place(puzzle, state, person, second);
    steps.push(["verplaatsen", state]);
    state = clickCell(puzzle, state, second);
    steps.push(["oppakken", state]);
    state = clickCell(puzzle, state, third);
    steps.push(["doorstrepen", state]);
    state = showSolution(puzzle, state, goldenSolution(name));
    steps.push(["oplossing tonen", state]);
    for (const [step, after] of steps) assert.deepEqual(ticked(after), all, `${name} na ${step}`);
  }
});

// --- UI-CLEAR --------------------------------------------------------------------------------

test("UI-CLEAR: wissen op een leeg bord, en twee keer achter elkaar, geeft de begintoestand met dezelfde vinkjes en dezelfde aankondiging", () => {
  const puzzle = golden("landhuis-6x6");
  const empty = clearBoard(initialPlayState());
  assert.deepEqual(placed(empty), {});
  assert.deepEqual(crossed(empty), []);
  assert.equal(empty.selected, null);
  assert.equal(empty.message, null);
  assert.deepEqual(ticked(empty), []);

  const withTick = tickClue(puzzle, initialPlayState(), "Lucas", 0, true);
  const once = clearBoard(withTick);
  const twice = clearBoard(once);
  assert.deepEqual(twice, once);
  assert.deepEqual(ticked(twice), [clueKey("Lucas", 0)]);
});

test("UI-CLEAR: wissen haalt op elke golden fixture een bord met de oplossing, doorstrepingen en een melding leeg, en laat de vinkjes staan", () => {
  for (const name of GOLDEN_NAMES) {
    const puzzle = golden(name);
    const first = cluesOf(puzzle)[0];
    assert.ok(first);
    let state = tickClue(puzzle, initialPlayState(), first[0], first[1], true);
    state = showSolution(puzzle, state, goldenSolution(name));
    const solutionCells = new Set([...state.placements.values()].map(cellKey));
    const free = cellsOf(puzzle).find((candidate) => !candidate.blocked && !solutionCells.has(cellKey(candidate.cell)));
    assert.ok(free, name);
    state = clickCell(puzzle, state, free.cell);
    state = togglePerson(puzzle, state, puzzle.persons[0]?.name ?? "");
    // Een fixture zonder objecten (atelier-6x6) heeft geen blokkerende cel en dus geen melding.
    const blockedCell = cellsOf(puzzle).find((candidate) => candidate.blocked);
    if (blockedCell !== undefined) {
      state = clickCell(puzzle, state, blockedCell.cell);
      assert.equal(state.message, MESSAGE_BLOCKED);
    }
    assert.equal(state.crossed.size, 1);

    const cleared = clearBoard(state);
    assert.equal(cleared.placements.size, 0, name);
    assert.equal(cleared.crossed.size, 0, name);
    assert.equal(cleared.selected, null, name);
    assert.equal(cleared.message, null, name);
    assert.deepEqual(ticked(cleared), [clueKey(first[0], first[1])], name);
  }
});

// --- UI-PREVIEW ------------------------------------------------------------------------------

test('UI-PREVIEW: "Toon oplossing" haalt, op elke golden fixture, de doorstreping weg op precies de cellen van de oplossing en laat alle andere strepen staan', () => {
  for (const name of GOLDEN_NAMES) {
    const puzzle = golden(name);
    const solution = goldenSolution(name);
    // Alle vrije cellen doorgestreept.
    let state = initialPlayState();
    for (const { cell, blocked } of cellsOf(puzzle)) if (!blocked) state = clickCell(puzzle, state, cell);
    const everyFree = cellsOf(puzzle)
      .filter((candidate) => !candidate.blocked)
      .map((candidate) => cellKey(candidate.cell));
    assert.deepEqual(crossed(state), [...everyFree].sort(), name);

    const shown = showSolution(puzzle, state, solution);
    const onSolution = new Set(Object.values(solution.placements).map(([row, col]) => cellKey([row, col])));
    assert.equal(onSolution.size, puzzle.size, name);
    assert.deepEqual(
      crossed(shown),
      everyFree.filter((key) => !onSolution.has(key)).sort(),
      name,
    );
    for (const key of onSolution) assert.equal(shown.crossed.has(key), false, `${name} ${key}`);
  }
});

test('UI-PREVIEW: "Toon oplossing" haalt een zichtbare melding weg, net als plaatsen, en laat de vinkjes staan', () => {
  const puzzle = golden("landhuis-6x6");
  let state = clickCell(puzzle, initialPlayState(), [0, 4]);
  state = tickClue(puzzle, state, "Lucas", 0, true);
  assert.equal(state.message, MESSAGE_BLOCKED);
  const shown = showSolution(puzzle, state, goldenSolution("landhuis-6x6"));
  assert.equal(shown.message, null);
  assert.deepEqual(ticked(shown), [clueKey("Lucas", 0)]);
});

// --- Melding: wat haalt haar weg, wat laat haar staan (besluiten bij PR #88 en #90) ------------

test("UI-BLOCKED-CLICK: kiezen, opheffen, plaatsen, oppakken, doorstrepen, wissen en de oplossing tonen halen de melding weg; afvinken laat haar staan", () => {
  const puzzle = golden("landhuis-6x6");
  const solution = goldenSolution("landhuis-6x6");
  const refused = clickCell(puzzle, place(puzzle, initialPlayState(), "Sophie", [1, 2]), [0, 4]);
  assert.equal(refused.message, MESSAGE_BLOCKED);
  const withChosen = clickCell(puzzle, togglePerson(puzzle, place(puzzle, initialPlayState(), "Sophie", [1, 2]), "Henk"), [0, 4]);
  assert.equal(withChosen.message, MESSAGE_BLOCKED);

  const clears: Array<[string, PlayState]> = [
    ["kiezen", togglePerson(puzzle, refused, "Henk")],
    ["de keuze opheffen", togglePerson(puzzle, withChosen, "Henk")],
    ["plaatsen", clickCell(puzzle, withChosen, [0, 5])],
    ["oppakken", clickCell(puzzle, refused, [1, 2])],
    ["doorstrepen", clickCell(puzzle, refused, [0, 0])],
    ["wissen", clearBoard(refused)],
    ["de oplossing tonen", showSolution(puzzle, refused, solution)],
    ["de vaste duur", dismissMessage(refused)],
  ];
  for (const [step, next] of clears) assert.equal(next.message, null, step);

  const keeps: Array<[string, PlayState]> = [
    ["aanvinken", tickClue(puzzle, refused, "Lucas", 0, true)],
    ["aanvinken van een globale clue", tickClue(puzzle, refused, null, 1, true)],
    ["uitvinken", tickClue(puzzle, refused, "Lucas", 0, false)],
  ];
  for (const [step, next] of keeps) assert.equal(next.message, MESSAGE_BLOCKED, step);
});

// --- Model met vaste seed --------------------------------------------------------------------

/** Een kleine vaste pseudo-random reeks (LCG): zo is elke falende reeks reproduceerbaar. */
function rng(seed: number): () => number {
  let value = seed >>> 0;
  return () => {
    value = (Math.imul(value, 1664525) + 1013904223) >>> 0;
    return value / 0x100000000;
  };
}

interface Model {
  selected: string | null;
  at: Record<string, Cell>;
  crossed: Set<string>;
  ticked: Set<string>;
  message: boolean;
}

function copy(model: Model): Model {
  return { selected: model.selected, at: { ...model.at }, crossed: new Set(model.crossed), ticked: new Set(model.ticked), message: model.message };
}

test("ALG: een lange vaste reeks van kiezen, klikken, afvinken, wissen en de oplossing tonen geeft elke stap dezelfde toestand als het eenvoudige model van UI-SELECT, UI-PLACE, UI-CROSS, UI-TICK en UI-CLEAR", () => {
  for (const name of GOLDEN_NAMES) {
    const puzzle = golden(name);
    const solution = goldenSolution(name);
    const cells = cellsOf(puzzle);
    const clues = cluesOf(puzzle);
    const random = rng(20261217);
    let state = initialPlayState();
    let model: Model = { selected: null, at: {}, crossed: new Set(), ticked: new Set(), message: false };

    for (let step = 0; step < 500; step++) {
      const label = `${name} stap ${step}`;
      const roll = random();
      let next = copy(model);
      if (roll < 0.25) {
        const person = puzzle.persons[Math.floor(random() * puzzle.persons.length)]?.name ?? "";
        state = togglePerson(puzzle, state, person);
        next.selected = next.selected === person ? null : person;
        next.message = false;
      } else if (roll < 0.75) {
        const target = cells[Math.floor(random() * cells.length)];
        assert.ok(target);
        const key = cellKey(target.cell);
        state = clickCell(puzzle, state, target.cell);
        const occupant = Object.entries(next.at).find(([, at]) => cellKey(at) === key)?.[0];
        if (target.blocked) {
          next.message = true;
        } else {
          next.message = false;
          if (next.selected !== null) {
            if (occupant !== undefined) delete next.at[occupant];
            next.at[next.selected] = target.cell;
            next.crossed.delete(key);
            next.selected = null;
          } else if (occupant !== undefined) {
            delete next.at[occupant];
            next.selected = occupant;
          } else if (!next.crossed.delete(key)) {
            next.crossed.add(key);
          }
        }
      } else if (roll < 0.9) {
        const [person, index] = clues[Math.floor(random() * clues.length)] ?? [null, 0];
        const on = random() < 0.6;
        state = tickClue(puzzle, state, person, index, on);
        if (on) next.ticked.add(clueKey(person, index));
        else next.ticked.delete(clueKey(person, index));
      } else if (roll < 0.95) {
        state = clearBoard(state);
        next = { selected: null, at: {}, crossed: new Set(), ticked: next.ticked, message: false };
      } else if (roll < 0.98) {
        state = showSolution(puzzle, state, solution);
        next.at = Object.fromEntries(puzzle.persons.map((person) => [person.name, solution.placements[person.name] as Cell]));
        for (const at of Object.values(next.at)) next.crossed.delete(cellKey(at));
        next.selected = null;
        next.message = false;
      } else {
        state = dismissMessage(state);
        next.message = false;
      }
      model = next;

      assert.equal(state.selected, model.selected, label);
      assert.deepEqual(placed(state), model.at, label);
      assert.deepEqual(crossed(state), [...model.crossed].sort(), label);
      assert.deepEqual(ticked(state), [...model.ticked].sort(), label);
      assert.equal(state.message !== null, model.message, label);

      // Altijd: een doorstreping staat nooit op een blokkerende cel of op een cel met een persoon, hoogstens één persoon per cel.
      const occupied = [...state.placements.values()].map(cellKey);
      assert.equal(new Set(occupied).size, occupied.length, label);
      for (const key of state.crossed) {
        assert.equal(occupied.includes(key), false, `${label}: ${key} is bezet`);
        const [row = 0, col = 0] = key.split(",").map(Number);
        assert.equal(cells[row * puzzle.size + col]?.blocked, false, `${label}: ${key} is geblokkeerd`);
      }
    }
  }
});
