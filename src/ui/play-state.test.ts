import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { parsePuzzle, type Cell, type Puzzle } from "../model/puzzle.js";
import { parseSolution, type Solution } from "../model/solution.js";
import { MESSAGE_BLOCKED, clickCell, initialPlayState, showSolution, togglePerson, type PlayState } from "./play-state.js";

/*
 * De speltoestand (spec §9.4: UI-SELECT, UI-PLACE, UI-BLOCKED-CLICK; UI-PREVIEW voor "Toon
 * oplossing"). De toestand is puur: elke stap geeft een nieuwe toestand terug en raakt de
 * puzzel en de vorige toestand niet aan. De koppeling met de pagina test e2e/kiezen-plaatsen.spec.ts.
 *
 * De puzzel is de golden fixture feest-6x6: [1, 1] is een kruk (bezetbaar), [2, 4] een plant
 * en [3, 2] een standbeeld (blokkerend), [0, 0] heeft geen object.
 */

/** `tsc` kopieert geen JSON naar dist/, dus het pad loopt vanuit dist/ui/ terug naar src/. */
function goldenFile(name: string): string {
  return readFileSync(new URL(`../../src/fixtures/golden/${name}`, import.meta.url), "utf8");
}

function feest(): Puzzle {
  const parsed = parsePuzzle(goldenFile("feest-6x6.puzzle.json"));
  assert.ok(parsed.ok);
  return parsed.value;
}

function feestSolution(): Solution {
  const parsed = parseSolution(goldenFile("feest-6x6.solution.json"));
  assert.ok(parsed.ok);
  return parsed.value;
}

const STOOL: Cell = [1, 1];
const EMPTY: Cell = [0, 0];
const PLANT: Cell = [2, 4];
const STATUE: Cell = [3, 2];

/** De plaatsingen als gewoon object, om ze te vergelijken. */
function placed(state: PlayState): Record<string, Cell> {
  return Object.fromEntries(state.placements);
}

/** Kiest een persoon en zet hem op een cel. */
function place(puzzle: Puzzle, state: PlayState, name: string, cell: Cell): PlayState {
  return clickCell(puzzle, togglePerson(puzzle, state, name), cell);
}

/** Bevriest een waarde diep, zodat elke poging tot wijzigen een fout geeft. */
function deepFreeze<T>(value: T): T {
  if (typeof value === "object" && value !== null && !Object.isFrozen(value)) {
    Object.freeze(value);
    for (const child of Object.values(value)) deepFreeze(child);
  }
  return value;
}

// --- Begin ---------------------------------------------------------------------------------

test("UI-SELECT: aan het begin is niemand gekozen, staat niemand op het bord en is er geen melding", () => {
  const state = initialPlayState();
  assert.equal(state.selected, null);
  assert.deepEqual(placed(state), {});
  assert.equal(state.message, null);
});

// --- UI-SELECT -----------------------------------------------------------------------------

test("UI-SELECT: een klik op Femke kiest Femke", () => {
  const state = togglePerson(feest(), initialPlayState(), "Femke");
  assert.equal(state.selected, "Femke");
});

test("UI-SELECT: een klik op Koen terwijl Femke gekozen is, kiest Koen: er is hoogstens één persoon gekozen", () => {
  const puzzle = feest();
  const state = togglePerson(puzzle, togglePerson(puzzle, initialPlayState(), "Femke"), "Koen");
  assert.equal(state.selected, "Koen");
});

test("UI-SELECT: nog een klik op de gekozen persoon heft de keuze op", () => {
  const puzzle = feest();
  const state = togglePerson(puzzle, togglePerson(puzzle, initialPlayState(), "Koen"), "Koen");
  assert.equal(state.selected, null);
});

test("UI-SELECT: kiezen zet niemand op het bord en haalt niemand weg", () => {
  const puzzle = feest();
  const before = place(puzzle, initialPlayState(), "Femke", STOOL);
  const after = togglePerson(puzzle, before, "Koen");
  assert.deepEqual(placed(after), { Femke: STOOL });
});

test("UI-SELECT: ook het slachtoffer en een persoon die al op het bord staat zijn te kiezen", () => {
  const puzzle = feest();
  assert.equal(togglePerson(puzzle, initialPlayState(), "Eva").selected, "Eva");
  const state = togglePerson(puzzle, place(puzzle, initialPlayState(), "Femke", STOOL), "Femke");
  assert.equal(state.selected, "Femke");
  assert.deepEqual(placed(state), { Femke: STOOL });
});

// --- UI-PLACE ------------------------------------------------------------------------------

test("UI-PLACE: een gekozen persoon komt op een cel met een bezetbaar object (kruk), en daarna is niemand gekozen (R-OBJ-2)", () => {
  const state = place(feest(), initialPlayState(), "Femke", STOOL);
  assert.deepEqual(placed(state), { Femke: STOOL });
  assert.equal(state.selected, null);
});

test("UI-PLACE: een gekozen persoon komt op een cel zonder object (R-OBJ-2)", () => {
  const state = place(feest(), initialPlayState(), "Femke", EMPTY);
  assert.deepEqual(placed(state), { Femke: EMPTY });
  assert.equal(state.selected, null);
});

test("UI-PLACE: een geplaatste persoon die opnieuw gekozen is, verhuist naar de nieuwe cel", () => {
  const puzzle = feest();
  const state = place(puzzle, place(puzzle, initialPlayState(), "Femke", STOOL), "Femke", EMPTY);
  assert.deepEqual(placed(state), { Femke: EMPTY });
  assert.equal(state.selected, null);
});

test("UI-PLACE: een ander op dezelfde cel zet de eerste van het bord (R-PLACE-3)", () => {
  const puzzle = feest();
  const state = place(puzzle, place(puzzle, initialPlayState(), "Femke", STOOL), "Koen", STOOL);
  assert.deepEqual(placed(state), { Koen: STOOL });
  assert.equal(state.selected, null);
});

test("UI-PLACE: twee personen staan na geen enkele reeks plaatsingen op dezelfde cel (R-PLACE-3)", () => {
  const puzzle = feest();
  let state = initialPlayState();
  const cells: Cell[] = [STOOL, EMPTY, STOOL, [5, 5], EMPTY, STOOL, [5, 5]];
  puzzle.persons.forEach((person, index) => {
    state = place(puzzle, state, person.name, cells[index % cells.length] ?? EMPTY);
    const keys = [...state.placements.values()].map(([row, col]) => `${row},${col}`);
    assert.equal(new Set(keys).size, keys.length, "twee personen op één cel");
  });
});

test("UI-PLACE: een persoon in een rij of kolom zetten waar al iemand staat mag (UI-DIM: de controle keurt het later af)", () => {
  const puzzle = feest();
  const state = place(puzzle, place(puzzle, initialPlayState(), "Femke", [0, 0]), "Koen", [0, 2]);
  assert.deepEqual(placed(state), { Femke: [0, 0], Koen: [0, 2] });
});

test("UI-PLACE: de gekozen persoon opnieuw op zijn eigen cel zetten laat hem staan en heft de keuze op", () => {
  const puzzle = feest();
  const state = place(puzzle, place(puzzle, initialPlayState(), "Femke", STOOL), "Femke", STOOL);
  assert.deepEqual(placed(state), { Femke: STOOL });
  assert.equal(state.selected, null);
});

test("UI-PLACE: zonder keuze pakt een klik op een cel met een persoon die persoon op: hij gaat van het bord en is gekozen", () => {
  const puzzle = feest();
  const state = clickCell(puzzle, place(puzzle, initialPlayState(), "Femke", STOOL), STOOL);
  assert.deepEqual(placed(state), {});
  assert.equal(state.selected, "Femke");
});

test("UI-PLACE: oppakken laat de anderen op het bord staan", () => {
  const puzzle = feest();
  const both = place(puzzle, place(puzzle, initialPlayState(), "Femke", STOOL), "Koen", EMPTY);
  const state = clickCell(puzzle, both, STOOL);
  assert.deepEqual(placed(state), { Koen: EMPTY });
  assert.equal(state.selected, "Femke");
});

test("UI-PLACE: zonder keuze doet een klik op een vrije cel niets (doorstrepen komt in story F3b)", () => {
  const puzzle = feest();
  const before = place(puzzle, initialPlayState(), "Femke", STOOL);
  for (const cell of [EMPTY, [0, 1], [5, 5]] as Cell[]) {
    assert.deepEqual(clickCell(puzzle, before, cell), before);
  }
});

// --- UI-BLOCKED-CLICK ----------------------------------------------------------------------

test('UI-BLOCKED-CLICK: de melding is letterlijk "Op dit object kan niemand staan."', () => {
  assert.equal(MESSAGE_BLOCKED, "Op dit object kan niemand staan.");
});

test("UI-BLOCKED-CLICK: een cel met een blokkerend object (plant) weigert een gekozen persoon: hij staat nergens, blijft gekozen en de pagina meldt het (R-OBJ-1)", () => {
  const puzzle = feest();
  const state = clickCell(puzzle, togglePerson(puzzle, initialPlayState(), "Femke"), PLANT);
  assert.deepEqual(placed(state), {});
  assert.equal(state.selected, "Femke");
  assert.equal(state.message, "Op dit object kan niemand staan.");
});

test("UI-BLOCKED-CLICK: een gekozen persoon die al op het bord staat, blijft bij een klik op een blokkerende cel staan waar hij stond", () => {
  const puzzle = feest();
  const chosen = togglePerson(puzzle, place(puzzle, initialPlayState(), "Femke", STOOL), "Femke");
  const state = clickCell(puzzle, chosen, STATUE);
  assert.deepEqual(placed(state), { Femke: STOOL });
  assert.equal(state.selected, "Femke");
  assert.equal(state.message, "Op dit object kan niemand staan.");
});

test("UI-BLOCKED-CLICK: zonder keuze verandert een klik op een blokkerende cel (standbeeld) niets, en meldt de pagina het", () => {
  const state = clickCell(feest(), initialPlayState(), STATUE);
  assert.deepEqual(placed(state), {});
  assert.equal(state.selected, null);
  assert.equal(state.message, "Op dit object kan niemand staan.");
});

test("UI-BLOCKED-CLICK: elke cel van een blokkerend object van meer cellen weigert (de tafel op [1, 3] en [1, 4])", () => {
  const puzzle = feest();
  for (const cell of [[1, 3], [1, 4]] as Cell[]) {
    const state = clickCell(puzzle, togglePerson(puzzle, initialPlayState(), "Koen"), cell);
    assert.deepEqual(placed(state), {});
    assert.equal(state.selected, "Koen");
    assert.equal(state.message, MESSAGE_BLOCKED);
  }
});

test("UI-BLOCKED-CLICK: de melding verdwijnt bij de volgende stap die iets doet", () => {
  const puzzle = feest();
  const blocked = clickCell(puzzle, togglePerson(puzzle, initialPlayState(), "Femke"), PLANT);
  assert.equal(togglePerson(puzzle, blocked, "Koen").message, null);
  assert.notEqual(clickCell(puzzle, blocked, STOOL).message, MESSAGE_BLOCKED);
});

// --- UI-KEYS: de melding voor de live-regio --------------------------------------------------

test("UI-KEYS: een plaatsing meldt de persoon en de cel volgens UI-COORD: Femke op [1, 1] is Rij 2, kolom 2", () => {
  const state = place(feest(), initialPlayState(), "Femke", STOOL);
  assert.ok(state.message?.includes("Femke"), state.message ?? "geen melding");
  assert.ok(state.message?.includes("Rij 2, kolom 2"), state.message ?? "geen melding");
});

test("UI-KEYS: een plaatsing die een ander van het bord zet, meldt beide personen", () => {
  const puzzle = feest();
  const state = place(puzzle, place(puzzle, initialPlayState(), "Femke", STOOL), "Koen", STOOL);
  for (const text of ["Koen", "Rij 2, kolom 2", "Femke"]) {
    assert.ok(state.message?.includes(text), `${text} ontbreekt in: ${state.message}`);
  }
});

test("UI-KEYS: oppakken meldt de persoon en de cel waar hij stond", () => {
  const puzzle = feest();
  const state = clickCell(puzzle, place(puzzle, initialPlayState(), "Femke", [3, 0]), [3, 0]);
  assert.ok(state.message?.includes("Femke"), state.message ?? "geen melding");
  assert.ok(state.message?.includes("Rij 4, kolom 1"), state.message ?? "geen melding");
});

// --- UI-PREVIEW: "Toon oplossing" ------------------------------------------------------------

test('UI-PREVIEW: "Toon oplossing" zet alle personen op hun cel uit de oplossing, ook wie ergens anders stond of gekozen was', () => {
  const puzzle = feest();
  const before = togglePerson(puzzle, place(puzzle, initialPlayState(), "Femke", EMPTY), "Koen");
  assert.deepEqual(placed(before), { Femke: EMPTY });
  const state = showSolution(puzzle, feestSolution());
  assert.deepEqual(placed(state), {
    Koen: [0, 3],
    Femke: [1, 1],
    Tess: [2, 5],
    Eva: [3, 0],
    Ruben: [4, 4],
    Joost: [5, 2],
  });
});

test('UI-PREVIEW: na "Toon oplossing" is niemand gekozen, zoals na plaatsen met UI-PLACE', () => {
  assert.equal(showSolution(feest(), feestSolution()).selected, null);
});

test('UI-PREVIEW: "Toon oplossing" zet alleen personen van de puzzel neer, en faalt als de oplossing iemand mist', () => {
  const puzzle = feest();
  const solution = feestSolution();
  const extra: Solution = { ...solution, placements: { ...solution.placements, Onbekend: [5, 5] } };
  assert.deepEqual(Object.keys(placed(showSolution(puzzle, extra))).sort(), ["Eva", "Femke", "Joost", "Koen", "Ruben", "Tess"]);

  const { Koen: _koen, ...rest } = solution.placements;
  assert.throws(() => showSolution(puzzle, { ...solution, placements: rest }), /Koen/);
});

// --- ALG -------------------------------------------------------------------------------------

test("ALG: de speltoestand wijzigt de puzzel niet: na kiezen, plaatsen, verplaatsen, oppakken en de oplossing tonen is hij diepgelijk aan ervoor", () => {
  const puzzle = feest();
  const solution = feestSolution();
  const puzzleBefore = structuredClone(puzzle);
  const solutionBefore = structuredClone(solution);

  let state = initialPlayState();
  state = togglePerson(puzzle, state, "Femke");
  state = clickCell(puzzle, state, STOOL);
  state = togglePerson(puzzle, state, "Femke");
  state = clickCell(puzzle, state, EMPTY);
  state = clickCell(puzzle, state, EMPTY);
  state = clickCell(puzzle, state, PLANT);
  state = clickCell(puzzle, state, STOOL);
  state = place(puzzle, state, "Koen", STOOL);
  state = showSolution(puzzle, solution);

  assert.deepEqual(puzzle, puzzleBefore);
  assert.deepEqual(solution, solutionBefore);
});

test("ALG: elke stap werkt ook op een diep bevroren puzzel, oplossing en toestand, en geeft een nieuwe toestand terug", () => {
  const puzzle = deepFreeze(feest());
  const solution = deepFreeze(feestSolution());
  const freeze = (state: PlayState): PlayState => {
    Object.freeze(state);
    return state;
  };

  const start = freeze(initialPlayState());
  const chosen = freeze(togglePerson(puzzle, start, "Femke"));
  const placedState = freeze(clickCell(puzzle, chosen, STOOL));
  const pickedUp = freeze(clickCell(puzzle, placedState, STOOL));
  const shown = showSolution(puzzle, solution);

  // De eerdere toestanden zijn niet meeveranderd.
  assert.equal(start.selected, null);
  assert.deepEqual(placed(start), {});
  assert.equal(chosen.selected, "Femke");
  assert.deepEqual(placed(chosen), {});
  assert.deepEqual(placed(placedState), { Femke: STOOL });
  assert.deepEqual(placed(pickedUp), {});
  assert.equal(Object.keys(placed(shown)).length, 6);
});

test("ALG: een plaatsing bewaart een eigen kopie van de cel: de cel van de aanroeper achteraf wijzigen verandert de toestand niet", () => {
  const puzzle = feest();
  const cell: Cell = [1, 1];
  const state = place(puzzle, initialPlayState(), "Femke", cell);
  cell[0] = 4;
  assert.deepEqual(placed(state), { Femke: [1, 1] });
});

test("ALG: een onbekende persoon kiezen of een cel buiten het bord aanklikken geeft een fout en geen nieuwe toestand", () => {
  const puzzle = feest();
  assert.throws(() => togglePerson(puzzle, initialPlayState(), "Onbekend"), /Onbekend/);
  for (const cell of [[-1, 0], [0, 6], [6, 0], [0.5, 1], [Number.NaN, 0]] as Cell[]) {
    assert.throws(() => clickCell(puzzle, togglePerson(puzzle, initialPlayState(), "Femke"), cell), /buiten het bord/);
  }
});
