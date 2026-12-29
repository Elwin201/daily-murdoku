import { test } from "node:test";
import assert from "node:assert/strict";
import type { Cell } from "../model/puzzle.js";
import { loadGoldenFixtures } from "../verifier/golden-fixtures.js";
import { noteKey, visibleNotes } from "./notes.js";
import { checkSolution, clearBoard, clickCell, initialPlayState, showSolution, tickClue, togglePencil, togglePerson, type PlayState } from "./play-state.js";
import { puzzleFingerprint, restoreProgress, serializeProgress } from "./saved-progress.js";

/*
 * Notities bewaren en teruglezen (spec UI-SAVE, UI-NOTE, UI-PENCIL; besluit V90). De scenario's komen
 * uit issue #204. De puzzel is landhuis-6x6: [0, 4] en [5, 3] zijn een tafel (blokkerend).
 */

const LANDHUIS = loadGoldenFixtures().find(({ name }) => name === "landhuis-6x6") ?? assert.fail("geen landhuis-6x6");
const PUZZLE = LANDHUIS.puzzle;

function note(state: PlayState, name: string, ...cells: Cell[]): PlayState {
  const chosen = togglePerson(PUZZLE, togglePencil(state), name);
  return togglePencil(cells.reduce((next, cell) => clickCell(PUZZLE, next, cell), chosen));
}

/** Henk op [0, 5], [0, 0] doorgestreept, een vinkje, en notities van Henk (verborgen), Julia (zichtbaar en, op [0, 0], verborgen) en Lotte. */
function progress(): PlayState {
  let state = note(note(note(initialPlayState(), "Henk", [2, 3]), "Lotte", [2, 3]), "Julia", [3, 2], [0, 0]);
  state = clickCell(PUZZLE, togglePerson(PUZZLE, state, "Henk"), [0, 5]);
  state = clickCell(PUZZLE, state, [0, 0]);
  return tickClue(PUZZLE, state, "Henk", 0, true);
}

const NOTES = [noteKey("Henk", [2, 3]), noteKey("Julia", [0, 0]), noteKey("Julia", [3, 2]), noteKey("Lotte", [2, 3])];

/** De bewaarde gegevens van `state` als object, met de velden van `change` eroverheen. */
function data(state: PlayState, change: Record<string, unknown> = {}): Record<string, unknown> {
  return { ...(JSON.parse(serializeProgress(PUZZLE, state)) as Record<string, unknown>), ...change };
}

function restore(saved: unknown): PlayState {
  return restoreProgress(PUZZLE, JSON.stringify(saved));
}

test("UI-SAVE: zichtbare en verborgen notities komen na bewaren en teruglezen precies terug; het potlood staat uit en niemand is gekozen (UI-NOTE, UI-PENCIL)", () => {
  const before = togglePerson(PUZZLE, togglePencil(progress()), "Sophie");
  assert.equal(before.pencil, true);
  const after = restoreProgress(PUZZLE, serializeProgress(PUZZLE, before));
  assert.deepEqual([...after.notes].sort(), [...NOTES].sort());
  assert.deepEqual(visibleNotes(PUZZLE, after, [2, 3]), ["Lotte"]);
  assert.equal(after.pencil, false);
  assert.equal(after.selected, null);
  assert.deepEqual(after.placements, before.placements);
  assert.deepEqual(after.crossed, before.crossed);
  assert.deepEqual(after.ticked, before.ticked);
});

test("UI-SAVE: de volgorde van noteren, de keuze en het potlood veranderen de bewaarde gegevens niet", () => {
  const one = note(note(initialPlayState(), "Lotte", [2, 3], [1, 0]), "Julia", [2, 3]);
  const other = note(note(initialPlayState(), "Julia", [2, 3]), "Lotte", [1, 0], [2, 3]);
  const text = serializeProgress(PUZZLE, one);
  assert.equal(serializeProgress(PUZZLE, other), text);
  assert.equal(serializeProgress(PUZZLE, togglePerson(PUZZLE, togglePencil(one), "Henk")), text);
});

test("UI-SAVE: bewaarde gegevens van vóór besluit V90, zonder notities, blijven geldig: plaatsingen, doorstrepingen en vinkjes staan er, zonder notities", () => {
  // De vorm van vóór V90, letterlijk: het veld met notities bestond niet.
  const old = {
    version: 1,
    fingerprint: puzzleFingerprint(PUZZLE),
    placements: { Henk: [0, 5] },
    crossed: [[0, 0]],
    ticked: [["Henk", 0], [null, 1]],
    solved: false,
  };
  const state = restore(old);
  assert.deepEqual([...state.placements], [["Henk", [0, 5]]]);
  assert.deepEqual([...state.crossed], ["0,0"]);
  assert.equal(state.ticked.size, 2);
  assert.equal(state.notes.size, 0);
});

test("UI-SAVE: een opgeloste puzzel van vóór besluit V90 is na teruglezen nog opgelost, en een opgeloste puzzel met notities houdt ze (UI-LOCK)", () => {
  const solved = checkSolution(PUZZLE, showSolution(PUZZLE, progress(), LANDHUIS.solution));
  assert.equal(solved.solved, true);
  const after = restore(data(solved));
  assert.equal(after.solved, true);
  assert.equal(after.message, solved.message);
  assert.deepEqual([...after.notes].sort(), [...NOTES].sort());

  const { notes: _, ...old } = data(solved);
  const restored = restore(old);
  assert.equal(restored.solved, true);
  assert.equal(restored.notes.size, 0);
});

test("UI-SAVE: \"Wis het bord\" wist ook de bewaarde notities (UI-CLEAR)", () => {
  const cleared = clearBoard(progress());
  assert.deepEqual(data(cleared).notes, []);
  assert.equal(restore(data(cleared)).notes.size, 0);
});

test("UI-SAVE: een notitie bij een persoon die op het bord staat, of op een bezette of doorgestreepte cel, is geldig; een notitie die er twee keer staat telt één keer (UI-NOTE)", () => {
  const notes = [["Henk", [2, 3]], ["Julia", [0, 5]], ["Julia", [0, 0]], ["Julia", [0, 0]]];
  const state = restore(data(progress(), { notes }));
  assert.deepEqual([...state.notes], [noteKey("Henk", [2, 3]), noteKey("Julia", [0, 5]), noteKey("Julia", [0, 0])]);
  assert.equal(state.placements.size, 1);
});

for (const [name, notes] of [
  ["een notitie van een onbekende persoon", [["Bram", [2, 3]]]],
  ["een notitie van een naam uit het prototype", [["toString", [2, 3]]]],
  ["een notitie op de tafel [0, 4]", [["Julia", [0, 4]]]],
  ["een notitie op [6, 0]", [["Julia", [6, 0]]]],
  ["een notitie op [0, -1]", [["Julia", [0, -1]]]],
  ["een notitie op een halve cel", [["Julia", [0.5, 0]]]],
  ["een ongeldige notitie na een geldige", [["Julia", [2, 3]], ["Bram", [2, 3]]]],
  ["een notitie zonder cel", [["Julia"]]],
  ["een notitie met iets erbij", [["Julia", [2, 3], 1]]],
  ["een notitie zonder persoon", [[null, [2, 3]]]],
  ["een notitie die geen lijst is", ["Julia"]],
  ["notities die geen lijst zijn", { Julia: [[2, 3]] }],
  ["notities die null zijn", null],
] satisfies Array<[string, unknown]>) {
  test(`UI-SAVE: ${name} maakt de bewaarde gegevens ongeldig: het bord begint leeg (UI-NOTE)`, () => {
    assert.equal(restore(data(progress())).placements.size, 1);
    assert.deepEqual(restore(data(progress(), { notes })), initialPlayState());
  });
}
