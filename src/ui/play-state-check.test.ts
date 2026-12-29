import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { parsePuzzle, type Cell, type Puzzle } from "../model/puzzle.js";
import { parseSolution, type Solution } from "../model/solution.js";
import { MESSAGE_NOT_SOLVED } from "./check-placement.js";
import {
  ANNOUNCEMENT_RESTARTED,
  ANNOUNCEMENT_SOLUTION_SHOWN,
  MESSAGE_BLOCKED,
  checkSolution,
  clearBoard,
  clickCell,
  dismissMessage,
  initialPlayState,
  restartPuzzle,
  showSolution,
  tickClue,
  togglePerson,
  type PlayState,
} from "./play-state.js";

/*
 * "Controleer oplossing" en de vergrendeling in de speltoestand (spec UI-CHECK, UI-LOCK,
 * UI-MESSAGE, UI-BLOCKED-CLICK; besluiten V72 en V73). De controle zelf test
 * check-placement.test.ts; de koppeling met de pagina test e2e/controleren-vergrendelen.spec.ts.
 *
 * De puzzel is de golden fixture feest-6x6: [1, 1] is een kruk (bezetbaar), [2, 4] een plant
 * (blokkerend), [0, 0] heeft geen object. In de oplossing staat Femke op [1, 1].
 */

const SOLVED_MESSAGE = "Opgelost. Joost stond als enige met Eva in de Balzaal: Joost is de moordenaar.";
const INCOMPLETE_MESSAGE = "Plaats eerst alle zes personen.";
const PLANT: Cell = [2, 4];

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

function feestAlternative(): Record<string, Cell> {
  return (JSON.parse(goldenFile("feest-6x6.golden.json")) as { alternativeSolution: Solution }).alternativeSolution.placements;
}

/** Kiest een persoon en zet hem op een cel. */
function place(puzzle: Puzzle, state: PlayState, name: string, cell: Cell): PlayState {
  return clickCell(puzzle, togglePerson(puzzle, state, name), cell);
}

/** Zet alle personen met de hand op hun cel uit `placements`, één voor één. */
function placeAll(puzzle: Puzzle, state: PlayState, placements: Record<string, Cell>): PlayState {
  return Object.entries(placements).reduce((next, [name, cell]) => place(puzzle, next, name, cell), state);
}

/**
 * feest-6x6, met de hand opgelost en opgelost gemeld. Vóór de controle is [0, 0] doorgestreept
 * en de eerste clue van Ruben afgevinkt, zodat te zien is dat ook die blijven staan.
 */
function solvedState(puzzle: Puzzle): PlayState {
  const crossed = clickCell(puzzle, initialPlayState(), [0, 0]);
  const ticked = tickClue(puzzle, crossed, "Ruben", 0, true);
  const state = checkSolution(puzzle, placeAll(puzzle, ticked, feestSolution().placements));
  assert.equal(state.solved, true);
  assert.equal(state.message, SOLVED_MESSAGE);
  return state;
}

/** feest-6x6 na een foute controle: de alternatieve plaatsing, met de melding "Dat klopt nog niet. …". */
function wrongState(puzzle: Puzzle): PlayState {
  const state = checkSolution(puzzle, placeAll(puzzle, initialPlayState(), feestAlternative()));
  assert.equal(state.message, MESSAGE_NOT_SOLVED);
  return state;
}

/** Wat UI-LOCK vasthoudt: de plaatsingen en de doorstrepingen. */
function board(state: PlayState): { placements: Record<string, Cell>; crossed: string[] } {
  return { placements: Object.fromEntries(state.placements), crossed: [...state.crossed].sort() };
}

// --- UI-CHECK --------------------------------------------------------------------------------

test("UI-LOCK: bij het openen is de puzzel niet opgelost en het bord niet vergrendeld", () => {
  assert.equal(initialPlayState().solved, false);
});

test('UI-CHECK: staat niet iedereen op het bord, dan meldt de controle "Plaats eerst alle zes personen." en verandert er verder niets (T-7)', () => {
  const puzzle = feest();
  const { Joost: _missing, ...others } = feestSolution().placements;
  const before = togglePerson(puzzle, placeAll(puzzle, initialPlayState(), others), "Joost");
  const after = checkSolution(puzzle, before);

  assert.equal(after.message, INCOMPLETE_MESSAGE);
  assert.equal(after.solved, false);
  assert.deepEqual(board(after), board(before));
  // De controle is geen stap op de keuze: Joost blijft gekozen.
  assert.equal(after.selected, "Joost");
});

test('UI-CHECK: de plaatsing van de oplossing, met de hand gezet, is opgelost: de melding noemt de moordenaar, het slachtoffer en de kamer (R-KILL-1, R-KILL-2, T-4)', () => {
  const puzzle = feest();
  const before = placeAll(puzzle, initialPlayState(), feestSolution().placements);
  const after = checkSolution(puzzle, before);

  assert.equal(after.message, SOLVED_MESSAGE);
  assert.equal(after.solved, true);
  assert.deepEqual(board(after), board(before));
});

test('UI-CHECK: de alternatieve plaatsing is fout: "Dat klopt nog niet. Loop de clues nog eens na.", en de puzzel is niet opgelost (G-4)', () => {
  const state = wrongState(feest());
  assert.equal(state.solved, false);
});

test("UI-MESSAGE: de melding van de controle staat in `message`, niet in de aankondiging voor de schermlezer: de statusregio is zelf een live-regio", () => {
  const puzzle = feest();
  for (const state of [checkSolution(puzzle, place(puzzle, initialPlayState(), "Femke", [1, 1])), wrongState(puzzle), solvedState(puzzle)]) {
    assert.notEqual(state.message, null);
    assert.equal(state.announcement, null);
  }
});

test("UI-MESSAGE: een tweede controle geeft een nieuwe toestand met dezelfde melding: ze staat dan weer de volle duur", () => {
  const puzzle = feest();
  const first = checkSolution(puzzle, initialPlayState());
  const second = checkSolution(puzzle, first);
  assert.notEqual(second, first);
  assert.equal(second.message, INCOMPLETE_MESSAGE);
});

// --- UI-MESSAGE: verdwijnen --------------------------------------------------------------------

test('UI-MESSAGE: "Plaats eerst alle zes personen." en "Dat klopt nog niet. …" verdwijnen na de vaste duur, zoals elke melding (besluit V73)', () => {
  const puzzle = feest();
  for (const state of [checkSolution(puzzle, initialPlayState()), wrongState(puzzle)]) {
    assert.equal(dismissMessage(state).message, null);
  }
});

test('UI-MESSAGE: na een foute controle haalt een stap op de keuze of het bord de melding meteen weg', () => {
  const puzzle = feest();
  const wrong = wrongState(puzzle);
  assert.equal(togglePerson(puzzle, wrong, "Femke").message, null);
  assert.equal(clickCell(puzzle, wrong, [0, 0]).message, null);
  assert.equal(clearBoard(wrong).message, null);
  assert.equal(showSolution(puzzle, wrong, feestSolution()).message, null);
});

test('UI-MESSAGE: "Opgelost. …" verdwijnt niet vanzelf: na de vaste duur staat ze er nog (UI-LOCK, besluit V73)', () => {
  const solved = solvedState(feest());
  assert.equal(dismissMessage(solved), solved);
  assert.equal(dismissMessage(solved).message, SOLVED_MESSAGE);
});

const KEEPS_SOLVED_MESSAGE: ReadonlyArray<[action: string, step: (puzzle: Puzzle, state: PlayState) => PlayState]> = [
  ["een klik op Femke in het dossier", (puzzle, state) => togglePerson(puzzle, state, "Femke")],
  ['"Wis het bord"', (_puzzle, state) => clearBoard(state)],
  ['"Toon oplossing (alleen preview)"', (puzzle, state) => showSolution(puzzle, state, feestSolution())],
  ["een clue afvinken", (puzzle, state) => tickClue(puzzle, state, "Femke", 0, true)],
  ["een klik op een vrije cel", (puzzle, state) => clickCell(puzzle, state, [0, 0])],
  ["een klik op een cel met een persoon", (puzzle, state) => clickCell(puzzle, state, [1, 1])],
  ["een klik op een cel met een blokkerend object", (puzzle, state) => clickCell(puzzle, state, PLANT)],
  ['nog eens "Controleer oplossing"', (puzzle, state) => checkSolution(puzzle, state)],
];

for (const [action, step] of KEEPS_SOLVED_MESSAGE) {
  test(`UI-MESSAGE: op een vergrendeld bord blijft "Opgelost. …" staan na ${action}, en het bord blijft vergrendeld (UI-LOCK, besluit V73)`, () => {
    const puzzle = feest();
    const after = step(puzzle, solvedState(puzzle));
    assert.equal(after.message, SOLVED_MESSAGE);
    assert.equal(after.solved, true);
  });
}

test('UI-BLOCKED-CLICK: op een vergrendeld bord geeft een klik op een cel met een blokkerend object geen melding "Op dit object kan niemand staan." (UI-LOCK, besluit V73)', () => {
  const puzzle = feest();
  const solved = solvedState(puzzle);
  assert.equal(clickCell(puzzle, solved, PLANT), solved);
  assert.notEqual(clickCell(puzzle, solved, PLANT).message, MESSAGE_BLOCKED);
  // Ook na een klik op een persoon in het dossier.
  assert.equal(clickCell(puzzle, togglePerson(puzzle, solved, "Femke"), PLANT).message, SOLVED_MESSAGE);
});

// --- UI-LOCK -----------------------------------------------------------------------------------

const LOCKED_ACTIONS: ReadonlyArray<[action: string, step: (puzzle: Puzzle, state: PlayState) => PlayState]> = [
  ["op Femke in het dossier en dan op [0, 0] klikken (plaatsen)", (puzzle, state) => place(puzzle, state, "Femke", [0, 0])],
  ["zonder keuze op [1, 1] klikken (Femke oppakken)", (puzzle, state) => clickCell(puzzle, state, [1, 1])],
  ["zonder keuze op [0, 0] klikken (de doorstreping weghalen)", (puzzle, state) => clickCell(puzzle, state, [0, 0])],
  ["zonder keuze op [0, 5] klikken (doorstrepen)", (puzzle, state) => clickCell(puzzle, state, [0, 5])],
  ['"Wis het bord"', (_puzzle, state) => clearBoard(state)],
];

for (const [action, step] of LOCKED_ACTIONS) {
  test(`UI-LOCK: na "Opgelost" doet ${action} niets: de plaatsingen en doorstrepingen blijven precies zoals ze waren`, () => {
    const puzzle = feest();
    const solved = solvedState(puzzle);
    assert.deepEqual(board(solved), { placements: feestSolution().placements, crossed: ["0,0"] });

    const after = step(puzzle, solved);
    assert.deepEqual(board(after), board(solved));
    assert.deepEqual([...after.ticked], [...solved.ticked]);
  });
}

test("UI-LOCK: oppakken doet op een vergrendeld bord niets: de persoon op de cel is daarna niet gekozen", () => {
  const puzzle = feest();
  const solved = solvedState(puzzle);
  assert.equal(clickCell(puzzle, solved, [1, 1]).selected, null);
});

test("UI-LOCK: op een vergrendeld bord is niemand te kiezen: een klik op een persoon in het dossier doet niets (besluit V74)", () => {
  const puzzle = feest();
  const solved = solvedState(puzzle);
  for (const { name } of puzzle.persons) {
    assert.equal(togglePerson(puzzle, solved, name), solved, name);
  }
  assert.equal(togglePerson(puzzle, solved, "Femke").selected, null);
});

test("UI-LOCK: wie gekozen was toen de puzzel werd opgelost, is na het vergrendelen niet meer gekozen (besluit V74)", () => {
  const puzzle = feest();
  // Femke staat al op het bord en is daarna in het dossier gekozen (UI-SELECT).
  const chosen = togglePerson(puzzle, placeAll(puzzle, initialPlayState(), feestSolution().placements), "Femke");
  assert.equal(chosen.selected, "Femke");

  const solved = checkSolution(puzzle, chosen);
  assert.equal(solved.solved, true);
  assert.equal(solved.selected, null);
});

test("UI-LOCK: na een foute of onvolledige controle blijft de gekozen persoon gekozen: alleen \"Opgelost\" vergrendelt (besluit V74, negatief)", () => {
  const puzzle = feest();
  const wrong = checkSolution(puzzle, togglePerson(puzzle, placeAll(puzzle, initialPlayState(), feestAlternative()), "Femke"));
  assert.equal(wrong.message, MESSAGE_NOT_SOLVED);
  assert.equal(wrong.selected, "Femke");
  assert.equal(togglePerson(puzzle, wrong, "Koen").selected, "Koen");
});

test('UI-LOCK: "Controleer oplossing" verandert op een vergrendeld bord niets: dezelfde toestand, zonder nieuwe melding of aankondiging (besluit V74)', () => {
  const puzzle = feest();
  const solved = solvedState(puzzle);
  assert.equal(checkSolution(puzzle, solved), solved);
  // Ook na "Toon oplossing (alleen preview)", dat een aankondiging zet: de controle laat haar staan.
  const shown = showSolution(puzzle, solved, feestSolution());
  assert.equal(checkSolution(puzzle, shown), shown);
  assert.equal(checkSolution(puzzle, shown).announcement, ANNOUNCEMENT_SOLUTION_SHOWN);
});

test('UI-LOCK: "Toon oplossing (alleen preview)" en afvinken noemt UI-LOCK niet: ze werken nog, en laten plaatsingen en doorstrepingen zoals ze waren', () => {
  const puzzle = feest();
  const solved = solvedState(puzzle);
  const shown = showSolution(puzzle, solved, feestSolution());
  assert.deepEqual(board(shown), board(solved));
  assert.equal(shown.announcement, ANNOUNCEMENT_SOLUTION_SHOWN);
  const ticked = tickClue(puzzle, solved, "Femke", 0, true);
  assert.deepEqual(board(ticked), board(solved));
  assert.equal(ticked.ticked.size, solved.ticked.size + 1);
});

test("UI-LOCK: na een foute controle is het bord niet vergrendeld: een gekozen persoon komt op een vrije cel te staan", () => {
  const puzzle = feest();
  const after = place(puzzle, wrongState(puzzle), "Femke", [0, 0]);
  assert.deepEqual(after.placements.get("Femke"), [0, 0]);
  assert.equal(after.solved, false);
});

test('UI-LOCK: ook na "Plaats eerst alle zes personen." is het bord niet vergrendeld: doorstrepen en wissen werken', () => {
  const puzzle = feest();
  const incomplete = checkSolution(puzzle, place(puzzle, initialPlayState(), "Femke", [1, 1]));
  assert.deepEqual([...clickCell(puzzle, incomplete, [0, 0]).crossed], ["0,0"]);
  assert.equal(clearBoard(incomplete).placements.size, 0);
});

test('UI-LOCK: "Toon oplossing (alleen preview)" alleen vergrendelt niet: pas de controle meldt "Opgelost"', () => {
  const puzzle = feest();
  const shown = showSolution(puzzle, initialPlayState(), feestSolution());
  assert.equal(shown.solved, false);
  const checked = checkSolution(puzzle, shown);
  assert.equal(checked.solved, true);
  assert.equal(checked.message, SOLVED_MESSAGE);
});

test('UI-RESTART: "Begin opnieuw (alleen preview)" haalt op een vergrendeld bord alles weg: personen, doorstrepingen, vinkjes, de melding "Opgelost. …" en de vergrendeling (UI-LOCK, UI-MESSAGE, besluiten V61 en V73)', () => {
  const puzzle = feest();
  const solved = solvedState(puzzle);
  assert.equal(solved.ticked.size, 1);

  const after = restartPuzzle();

  assert.equal(after.solved, false);
  assert.equal(after.message, null);
  assert.equal(after.selected, null);
  assert.deepEqual(board(after), { placements: {}, crossed: [] });
  assert.equal(after.ticked.size, 0);
  // Het bord is niet meer vergrendeld: plaatsen en doorstrepen werken weer.
  assert.deepEqual(board(clickCell(puzzle, place(puzzle, after, "Femke", [1, 1]), [0, 0])), { placements: { Femke: [1, 1] }, crossed: ["0,0"] });
});

test('UI-RESTART: "Begin opnieuw (alleen preview)" kondigt het alleen voor een schermlezer aan, zonder melding (UI-MESSAGE)', () => {
  const after = restartPuzzle();

  assert.equal(after.message, null);
  assert.equal(after.announcement, ANNOUNCEMENT_RESTARTED);
  assert.equal(ANNOUNCEMENT_RESTARTED, "De puzzel is opnieuw begonnen.");
});

test("ALG: checkSolution wijzigt de puzzel en de vorige toestand niet", () => {
  const puzzle = feest();
  const before = placeAll(puzzle, initialPlayState(), feestSolution().placements);
  const puzzleCopy = structuredClone(puzzle);
  const stateCopy = structuredClone(before);
  checkSolution(puzzle, before);
  assert.deepEqual(puzzle, puzzleCopy);
  assert.deepEqual(before, stateCopy);
});

// --- UI-MESSAGE: de kamermelding (besluit V91) -----------------------------------------------------

test("UI-MESSAGE: de kamermelding verdwijnt niet vanzelf en blijft staan na een vinkje; kiezen, oppakken, een blokkerende cel en wissen halen haar weg, en het bord is niet vergrendeld", () => {
  const parsed = parsePuzzle(goldenFile("villa-6x6.puzzle.json"));
  assert.ok(parsed.ok);
  const villa = parsed.value;
  const state = checkSolution(villa, placeAll(villa, initialPlayState(), { Anna: [4, 1], Noor: [2, 2], Sem: [0, 0], Lars: [1, 4], Esther: [3, 5], Thijs: [5, 3] }));
  const message = "Dat klopt nog niet. In de kamer van Anna staan drie mensen: Anna, Noor en Sem. Het moeten er precies twee zijn.";
  assert.equal(state.message, message);
  assert.equal(state.solved, false);
  assert.equal(state.announcement, null);

  assert.equal(dismissMessage(state), state);
  assert.equal(dismissMessage(tickClue(villa, state, "Anna", 0, true)).message, message);

  assert.equal(togglePerson(villa, state, "Lars").message, null);
  assert.equal(clickCell(villa, state, [2, 2]).message, null);
  assert.equal(clearBoard(state).message, null);
  assert.equal(clickCell(villa, state, [2, 5]).message, MESSAGE_BLOCKED);
});
