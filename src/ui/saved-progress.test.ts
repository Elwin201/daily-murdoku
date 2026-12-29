import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { parsePuzzle, type Cell, type Puzzle } from "../model/puzzle.js";
import { parseSolution, type Solution } from "../model/solution.js";
import {
  checkSolution,
  clickCell,
  initialPlayState,
  restartPuzzle,
  tickClue,
  togglePerson,
  type PlayState,
} from "./play-state.js";
import { dailyProgressKey, progressKey, puzzleFingerprint, restoreProgress, serializeProgress } from "./saved-progress.js";

/** De namen van alle golden fixtures in de map, zodat een nieuwe fixture vanzelf meedoet. `tsc` kopieert geen JSON naar dist/. */
const GOLDEN_NAMES: readonly string[] = readdirSync(new URL("../../src/fixtures/golden/", import.meta.url))
  .filter((file) => file.endsWith(".puzzle.json"))
  .map((file) => file.slice(0, -".puzzle.json".length))
  .sort();
// Vindt de test de map niet goed, dan zou elke lus hieronder leeg en dus groen zijn.
assert.ok(GOLDEN_NAMES.includes("landhuis-6x6"), `geen golden fixtures gevonden: ${JSON.stringify(GOLDEN_NAMES)}`);

/*
 * Voortgang bewaren en teruglezen (spec UI-SAVE, UI-LOCK, UI-RESTART; besluiten V63 en V64).
 * De koppeling met de opslag van de browser test e2e/voortgang-bewaren.spec.ts.
 *
 * De puzzel is meestal de golden fixture feest-6x6: [1, 1] is een kruk (bezetbaar), [2, 4] een
 * plant (blokkerend), [0, 0] heeft geen object. Femke heeft één clue, "Zat op een kruk.", en de
 * puzzel heeft één globale clue.
 */

const SOLVED_MESSAGE = "Opgelost. Joost stond als enige met Eva in de Balzaal: Joost is de moordenaar.";

/** `tsc` kopieert geen JSON naar dist/, dus het pad loopt vanuit dist/ui/ terug naar src/. */
function goldenFile(name: string): string {
  return readFileSync(new URL(`../../src/fixtures/golden/${name}`, import.meta.url), "utf8");
}

function golden(name: string): Puzzle {
  const parsed = parsePuzzle(goldenFile(`${name}.puzzle.json`));
  assert.ok(parsed.ok);
  return parsed.value;
}

function goldenSolution(name: string): Solution {
  const parsed = parseSolution(goldenFile(`${name}.solution.json`));
  assert.ok(parsed.ok);
  return parsed.value;
}

/** Kiest een persoon en zet hem op een cel. */
function place(puzzle: Puzzle, state: PlayState, name: string, cell: Cell): PlayState {
  return clickCell(puzzle, togglePerson(puzzle, state, name), cell);
}

function placeAll(puzzle: Puzzle, state: PlayState, placements: Record<string, Cell>): PlayState {
  return Object.entries(placements).reduce((next, [name, cell]) => place(puzzle, next, name, cell), state);
}

/** feest-6x6 met Femke op [1, 1], [0, 0] doorgestreept, "Zat op een kruk." en de globale clue afgevinkt, en Koen gekozen. */
function progress(puzzle: Puzzle): PlayState {
  let state = place(puzzle, initialPlayState(), "Femke", [1, 1]);
  state = clickCell(puzzle, state, [0, 0]);
  state = tickClue(puzzle, state, "Femke", 0, true);
  state = tickClue(puzzle, state, null, 0, true);
  return togglePerson(puzzle, state, "Koen");
}

/** feest-6x6, met de hand opgelost en opgelost gemeld, met [0, 0] doorgestreept. */
function solvedState(puzzle: Puzzle): PlayState {
  const crossed = clickCell(puzzle, initialPlayState(), [0, 0]);
  const state = checkSolution(puzzle, placeAll(puzzle, crossed, goldenSolution("feest-6x6").placements));
  assert.equal(state.solved, true);
  return state;
}

/** Wat een toestand bevat, in een vorm die `deepEqual` kan vergelijken. */
function content(state: PlayState): unknown {
  return {
    selected: state.selected,
    placements: Object.fromEntries(state.placements),
    crossed: [...state.crossed].sort(),
    ticked: [...state.ticked].sort(),
    message: state.message,
    announcement: state.announcement,
    solved: state.solved,
  };
}

const EMPTY = content(initialPlayState());

/** De bewaarde gegevens van `state`, met de velden van `change` eroverheen. */
function saved(puzzle: Puzzle, state: PlayState, change: Record<string, unknown> = {}): string {
  return JSON.stringify({ ...(JSON.parse(serializeProgress(puzzle, state)) as Record<string, unknown>), ...change });
}

// --- Bewaren en teruglezen ---------------------------------------------------------------------

test("UI-SAVE: plaatsingen, doorstrepingen en vinkjes komen na bewaren en teruglezen precies terug; de keuze, de melding en de aankondiging niet", () => {
  const puzzle = golden("feest-6x6");
  const before = progress(puzzle);
  assert.equal(before.selected, "Koen");

  const after = restoreProgress(puzzle, serializeProgress(puzzle, before));

  assert.deepEqual(content(after), {
    selected: null,
    placements: { Femke: [1, 1] },
    crossed: ["0,0"],
    ticked: [...before.ticked].sort(),
    message: null,
    announcement: null,
    solved: false,
  });
  assert.equal(after.ticked.size, 2);
});

test("UI-SAVE: een melding wordt niet bewaard: na een foute controle komt de plaatsing terug zonder melding", () => {
  const puzzle = golden("feest-6x6");
  const before = checkSolution(puzzle, place(puzzle, initialPlayState(), "Femke", [1, 1]));
  assert.equal(before.message, "Plaats eerst alle zes personen.");

  const after = restoreProgress(puzzle, serializeProgress(puzzle, before));

  assert.equal(after.message, null);
  assert.deepEqual(Object.fromEntries(after.placements), { Femke: [1, 1] });
});

test("UI-SAVE: twee personen in dezelfde rij is geldige voortgang: Sophie op [1, 2] en Julia op [1, 4] in landhuis-6x6 komen terug (UI-DIM)", () => {
  const puzzle = golden("landhuis-6x6");
  const before = place(puzzle, place(puzzle, initialPlayState(), "Sophie", [1, 2]), "Julia", [1, 4]);

  const after = restoreProgress(puzzle, serializeProgress(puzzle, before));

  assert.deepEqual(Object.fromEntries(after.placements), { Sophie: [1, 2], Julia: [1, 4] });
});

test('UI-LOCK: een opgeloste puzzel komt vergrendeld terug, met alle personen op hun cel en de melding "Opgelost. …" (UI-SAVE, besluit V64)', () => {
  const puzzle = golden("feest-6x6");
  const before = solvedState(puzzle);

  const after = restoreProgress(puzzle, serializeProgress(puzzle, before));

  assert.equal(after.solved, true);
  assert.equal(after.message, SOLVED_MESSAGE);
  assert.equal(after.selected, null);
  assert.deepEqual(Object.fromEntries(after.placements), goldenSolution("feest-6x6").placements);
  assert.deepEqual([...after.crossed], ["0,0"]);
});

test("UI-SAVE: een volledige, goede plaatsing die nog niet is gecontroleerd komt niet vergrendeld terug", () => {
  const puzzle = golden("feest-6x6");
  const before = placeAll(puzzle, initialPlayState(), goldenSolution("feest-6x6").placements);

  const after = restoreProgress(puzzle, serializeProgress(puzzle, before));

  assert.equal(after.solved, false);
  assert.equal(after.message, null);
  assert.equal(after.placements.size, 6);
});

test("UI-SAVE: zonder bewaarde gegevens begint het bord leeg", () => {
  assert.deepEqual(content(restoreProgress(golden("feest-6x6"), null)), EMPTY);
});

test("UI-RESTART: na opnieuw beginnen is de toestand die van een leeg bord, en wat daarvan bewaard wordt ook", () => {
  const puzzle = golden("feest-6x6");
  const restarted = restartPuzzle();

  assert.deepEqual(content(restoreProgress(puzzle, serializeProgress(puzzle, restarted))), EMPTY);
});

test("G-4: de bewaarde gegevens van een opgeloste puzzel bevatten alleen wat de speler zelf deed: de versie, de vingerafdruk, plaatsingen, doorstrepingen, notities, vinkjes en opgelost", () => {
  const puzzle = golden("feest-6x6");
  const data = JSON.parse(serializeProgress(puzzle, solvedState(puzzle))) as Record<string, unknown>;

  assert.deepEqual(Object.keys(data).sort(), ["crossed", "fingerprint", "notes", "placements", "solved", "ticked", "version"]);
  assert.deepEqual(data.crossed, [[0, 0]]);
  assert.deepEqual(data.notes, []);
  assert.deepEqual(data.ticked, []);
  assert.equal(data.solved, true);
});

test("ALG: bewaren en teruglezen wijzigen de puzzel en de toestand niet", () => {
  const puzzle = golden("feest-6x6");
  const puzzleBefore = JSON.stringify(puzzle);
  const state = progress(puzzle);
  const stateBefore = content(state);

  restoreProgress(puzzle, serializeProgress(puzzle, state));

  assert.equal(JSON.stringify(puzzle), puzzleBefore);
  assert.deepEqual(content(state), stateBefore);
});

// --- Apart per puzzel --------------------------------------------------------------------------

test("UI-SAVE: elke puzzel heeft een eigen sleutel in de opslag: de titel met een vast voorvoegsel", () => {
  assert.notEqual(progressKey("feest-6x6"), progressKey("atelier-6x6"));
  assert.equal(progressKey("feest-6x6"), progressKey("feest-6x6"));
  assert.ok(progressKey("preview:3").endsWith("preview:3"));
});

test("UI-SAVE: de vingerafdruk is voor dezelfde puzzel steeds gelijk en verschilt tussen de golden fixtures", () => {
  const names = GOLDEN_NAMES;
  const prints = names.map((name) => puzzleFingerprint(golden(name)));

  assert.equal(new Set(prints).size, names.length);
  assert.deepEqual(
    names.map((name) => puzzleFingerprint(golden(name))),
    prints,
  );
});

test("UI-SAVE: een puzzel die op één clue verschilt heeft een andere vingerafdruk, en bewaarde gegevens van de oude puzzel worden genegeerd", () => {
  const puzzle = golden("feest-6x6");
  const changed = structuredClone(puzzle);
  changed.globalClues = [];
  assert.notEqual(puzzleFingerprint(changed), puzzleFingerprint(puzzle));

  // Femke op [1, 1] is ook in de gewijzigde puzzel een geldige plaatsing: alleen de vingerafdruk houdt haar tegen.
  const old = serializeProgress(puzzle, place(puzzle, initialPlayState(), "Femke", [1, 1]));

  assert.deepEqual(content(restoreProgress(changed, old)), EMPTY);
});

test("UI-SAVE: bewaarde gegevens met de vingerafdruk van een andere puzzel worden genegeerd", () => {
  const puzzle = golden("feest-6x6");
  const text = saved(puzzle, progress(puzzle), { fingerprint: puzzleFingerprint(golden("atelier-6x6")) });

  assert.deepEqual(content(restoreProgress(puzzle, text)), EMPTY);
});

// --- Ongeldige gegevens (besluit V63) ----------------------------------------------------------

const INVALID: ReadonlyArray<[what: string, text: (puzzle: Puzzle) => string]> = [
  ["tekst die geen JSON is", () => "dit is geen JSON {"],
  ["een lege tekst", () => ""],
  ["JSON die geen object is: null", () => "null"],
  ["JSON die geen object is: een lijst", () => "[]"],
  ["JSON die geen object is: een getal", () => "42"],
  ["een object zonder velden", () => "{}"],
  ["een andere versie", (puzzle) => saved(puzzle, progress(puzzle), { version: 2 })],
  ["een ontbrekende vingerafdruk", (puzzle) => saved(puzzle, progress(puzzle), { fingerprint: undefined })],
  ["plaatsingen als lijst", (puzzle) => saved(puzzle, progress(puzzle), { placements: [] })],
  ["ontbrekende plaatsingen", (puzzle) => saved(puzzle, progress(puzzle), { placements: undefined })],
  ["doorstrepingen die geen lijst zijn", (puzzle) => saved(puzzle, progress(puzzle), { crossed: {} })],
  ["vinkjes die geen lijst zijn", (puzzle) => saved(puzzle, progress(puzzle), { ticked: {} })],
  ['"opgelost" dat geen boolean is: "nee"', (puzzle) => saved(puzzle, progress(puzzle), { solved: "nee" })],
  ['"opgelost" dat geen boolean is: 0', (puzzle) => saved(puzzle, progress(puzzle), { solved: 0 })],
  ['een ontbrekend "opgelost"', (puzzle) => saved(puzzle, progress(puzzle), { solved: undefined })],
  ['een onbekende persoon "Zoë"', (puzzle) => saved(puzzle, progress(puzzle), { placements: { Zoë: [1, 1] } })],
  ['een "persoon" die alleen op het prototype bestaat: "toString"', (puzzle) => saved(puzzle, progress(puzzle), { placements: { toString: [1, 1] } })],
  ["Femke op [6, 0], buiten het bord", (puzzle) => saved(puzzle, progress(puzzle), { placements: { Femke: [6, 0] } })],
  ["Femke op [0, -1], buiten het bord", (puzzle) => saved(puzzle, progress(puzzle), { placements: { Femke: [0, -1] } })],
  ["Femke op [1.5, 1], geen cel", (puzzle) => saved(puzzle, progress(puzzle), { placements: { Femke: [1.5, 1] } })],
  ["Femke op een cel van drie getallen", (puzzle) => saved(puzzle, progress(puzzle), { placements: { Femke: [1, 1, 1] } })],
  ['Femke op "1,1", geen cel', (puzzle) => saved(puzzle, progress(puzzle), { placements: { Femke: "1,1" } })],
  ["Femke op [2, 4], de plant (R-OBJ-1)", (puzzle) => saved(puzzle, progress(puzzle), { placements: { Femke: [2, 4] } })],
  ["Femke en Koen allebei op [1, 1] (R-PLACE-3)", (puzzle) => saved(puzzle, progress(puzzle), { placements: { Femke: [1, 1], Koen: [1, 1] } })],
  ["een doorstreping op [2, 4], de plant", (puzzle) => saved(puzzle, progress(puzzle), { crossed: [[2, 4]] })],
  ["een doorstreping op [0, 6], buiten het bord", (puzzle) => saved(puzzle, progress(puzzle), { crossed: [[0, 6]] })],
  ["een doorstreping op [1, 1], waar Femke staat", (puzzle) => saved(puzzle, progress(puzzle), { crossed: [[1, 1]] })],
  ['een doorstreping die geen cel is: "0,0"', (puzzle) => saved(puzzle, progress(puzzle), { crossed: ["0,0"] })],
  ["een vinkje bij de tweede clue van Femke, die er maar één heeft", (puzzle) => saved(puzzle, progress(puzzle), { ticked: [["Femke", 1]] })],
  ["een vinkje bij een tweede globale clue, terwijl er maar één is", (puzzle) => saved(puzzle, progress(puzzle), { ticked: [[null, 1]] })],
  ['een vinkje bij een clue van de onbekende persoon "Zoë"', (puzzle) => saved(puzzle, progress(puzzle), { ticked: [["Zoë", 0]] })],
  ["een vinkje bij clue -1", (puzzle) => saved(puzzle, progress(puzzle), { ticked: [["Femke", -1]] })],
  ['een vinkje dat geen paar van persoon en plaats is: "Femke"', (puzzle) => saved(puzzle, progress(puzzle), { ticked: ["Femke"] })],
  ["een vinkje dat geen paar van persoon en plaats is: drie waarden", (puzzle) => saved(puzzle, progress(puzzle), { ticked: [["Femke", 0, 0]] })],
  ['een vinkje met de plaats als tekst: "0"', (puzzle) => saved(puzzle, progress(puzzle), { ticked: [["Femke", "0"]] })],
  ['"opgelost" terwijl alleen Femke op het bord staat', (puzzle) => saved(puzzle, progress(puzzle), { solved: true })],
];

for (const [what, text] of INVALID) {
  test(`UI-SAVE: bewaarde gegevens met ${what} worden genegeerd: het bord begint leeg`, () => {
    const puzzle = golden("feest-6x6");

    assert.deepEqual(content(restoreProgress(puzzle, text(puzzle))), EMPTY);
  });
}

test("UI-SAVE: de geldige gegevens waar de ongeldige gevallen van zijn afgeleid, komen zelf wel terug", () => {
  const puzzle = golden("feest-6x6");

  assert.notDeepEqual(content(restoreProgress(puzzle, saved(puzzle, progress(puzzle)))), EMPTY);
});

test('UI-SAVE: "opgelost" bij een volledige plaatsing die de controle niet haalt wordt genegeerd: het bord begint leeg (besluit V63)', () => {
  const puzzle = golden("feest-6x6");
  const alternative = (JSON.parse(goldenFile("feest-6x6.golden.json")) as { alternativeSolution: Solution }).alternativeSolution.placements;
  const wrong = placeAll(puzzle, initialPlayState(), alternative);
  assert.equal(wrong.placements.size, 6);

  assert.deepEqual(content(restoreProgress(puzzle, saved(puzzle, wrong, { solved: true }))), EMPTY);
  // Zonder "opgelost" is dezelfde plaatsing gewoon voortgang.
  assert.equal(restoreProgress(puzzle, saved(puzzle, wrong)).placements.size, 6);
});

test('UI-SAVE: "opgelost" bij een puzzel waarvan de kamer van het slachtoffer geen zin heeft (T-4) wordt genegeerd: het teruglezen gooit geen fout en het bord begint leeg', () => {
  const feest = golden("feest-6x6");
  // Buiten de kamerlijst: de controle kan voor deze puzzel nooit "Opgelost. …" melden (T-4).
  const puzzle: Puzzle = { ...feest, rooms: feest.rooms.map((room) => (room.name === "Balzaal" ? { ...room, name: "Zolder" } : room)) };
  const placed = placeAll(puzzle, initialPlayState(), goldenSolution("feest-6x6").placements);
  assert.throws(() => checkSolution(puzzle, placed), /T-4/);

  assert.deepEqual(content(restoreProgress(puzzle, saved(puzzle, placed, { solved: true }))), EMPTY);
  // Zonder "opgelost" is dezelfde plaatsing gewoon voortgang.
  assert.equal(restoreProgress(puzzle, saved(puzzle, placed)).placements.size, 6);
});

test("UI-SAVE: de sleutel van de makkelijke puzzel van de dag is letterlijk die van vóór de invoering van gemiddeld, en de gemiddelde van dezelfde datum heeft een andere (besluit V86)", () => {
  const title = "Puzzel van 5 januari 2027";
  // Letterlijk: een andere sleutel gooit de bewaarde voortgang van spelers weg.
  assert.equal(dailyProgressKey(title, "makkelijk"), "murdoku-voortgang:Puzzel van 5 januari 2027");
  assert.equal(dailyProgressKey(title, "gemiddeld"), "murdoku-voortgang:gemiddeld:Puzzel van 5 januari 2027");
  assert.notEqual(dailyProgressKey(title, "gemiddeld"), dailyProgressKey("Puzzel van 6 januari 2027", "gemiddeld"));
});
