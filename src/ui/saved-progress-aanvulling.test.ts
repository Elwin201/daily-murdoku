import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import * as fc from "fast-check";
import { parsePuzzle, serializePuzzle, type Cell, type Puzzle } from "../model/puzzle.js";
import { parseSolution, type Solution } from "../model/solution.js";
import { checkPlacement } from "./check-placement.js";
import {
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
import { progressKey, puzzleFingerprint, restoreProgress, serializeProgress } from "./saved-progress.js";

/** De namen van alle golden fixtures in de map, zodat een nieuwe fixture vanzelf meedoet. `tsc` kopieert geen JSON naar dist/. */
const GOLDEN_NAMES: readonly string[] = readdirSync(new URL("../../src/fixtures/golden/", import.meta.url))
  .filter((file) => file.endsWith(".puzzle.json"))
  .map((file) => file.slice(0, -".puzzle.json".length))
  .sort();
// Vindt de test de map niet goed, dan zou elke lus hieronder leeg en dus groen zijn.
assert.ok(GOLDEN_NAMES.includes("landhuis-6x6"), `geen golden fixtures gevonden: ${JSON.stringify(GOLDEN_NAMES)}`);

/*
 * Aanvulling op saved-progress.test.ts: randgevallen en eigenschappen van het bewaren en
 * teruglezen van voortgang (spec UI-SAVE, UI-LOCK, UI-CLEAR, UI-RESTART, G-4; besluiten V63 en V64).
 *
 * feest-6x6: blokkerend zijn [1, 3], [1, 4] (tafel), [2, 4] (plant), [3, 2] (standbeeld) en
 * [5, 1] (piano); [0, 1] en [1, 1] zijn een kruk (bezetbaar). landhuis-6x6: tafel op [0, 4] en
 * [5, 3], bank op [1, 1] en [1, 2].
 */

const SOLVED_MESSAGE = "Opgelost. Joost stond als enige met Eva in de Balzaal: Joost is de moordenaar.";
const FEEST_BLOCKED: readonly Cell[] = [
  [1, 3],
  [1, 4],
  [2, 4],
  [3, 2],
  [5, 1],
];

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

function place(puzzle: Puzzle, state: PlayState, name: string, cell: Cell): PlayState {
  return clickCell(puzzle, togglePerson(puzzle, state, name), cell);
}

function placeAll(puzzle: Puzzle, state: PlayState, placements: Record<string, Cell>): PlayState {
  return Object.entries(placements).reduce((next, [name, cell]) => place(puzzle, next, name, cell), state);
}

const isFeestBlocked = ([r, c]: Cell): boolean => FEEST_BLOCKED.some(([br, bc]) => br === r && bc === c);

/** Alle cellen van een raster van `size` × `size`. */
function allCells(size: number): Cell[] {
  return Array.from({ length: size * size }, (_, index): Cell => [Math.floor(index / size), index % size]);
}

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

/** feest-6x6 met Femke op [1, 1], [0, 0] doorgestreept en "Zat op een kruk." afgevinkt. */
function progress(puzzle: Puzzle): PlayState {
  let state = place(puzzle, initialPlayState(), "Femke", [1, 1]);
  state = clickCell(puzzle, state, [0, 0]);
  return tickClue(puzzle, state, "Femke", 0, true);
}

function savedWith(puzzle: Puzzle, state: PlayState, change: Record<string, unknown>): string {
  return JSON.stringify({ ...(JSON.parse(serializeProgress(puzzle, state)) as Record<string, unknown>), ...change });
}

function solvedFeest(puzzle: Puzzle): PlayState {
  const state = checkSolution(puzzle, placeAll(puzzle, initialPlayState(), goldenSolution("feest-6x6").placements));
  assert.equal(state.solved, true);
  return state;
}

// --- Randen van het bord (UI-SAVE, R-OBJ-1, UI-CROSS) ----------------------------------------------

test("UI-SAVE: elke cel zonder blokkerend object, ook de hoeken [0, 0] en [5, 5], is een geldige plaatsing en een geldige doorstreping die terugkomt", () => {
  const puzzle = golden("feest-6x6");
  for (const cell of allCells(6).filter((candidate) => !isFeestBlocked(candidate))) {
    const placed = place(puzzle, initialPlayState(), "Femke", cell);
    assert.deepEqual(
      Object.fromEntries(restoreProgress(puzzle, serializeProgress(puzzle, placed)).placements),
      { Femke: cell },
      `plaatsing op [${cell}] komt niet terug`,
    );
    const crossed = clickCell(puzzle, initialPlayState(), cell);
    assert.deepEqual(
      [...restoreProgress(puzzle, serializeProgress(puzzle, crossed)).crossed],
      [`${cell[0]},${cell[1]}`],
      `doorstreping op [${cell}] komt niet terug`,
    );
  }
});

test("UI-SAVE: een plaatsing of doorstreping op elke blokkerende cel van feest-6x6 wordt genegeerd (R-OBJ-1, UI-CROSS)", () => {
  const puzzle = golden("feest-6x6");
  for (const cell of FEEST_BLOCKED) {
    assert.deepEqual(content(restoreProgress(puzzle, savedWith(puzzle, progress(puzzle), { placements: { Femke: cell } }))), EMPTY, `plaatsing op [${cell}]`);
    assert.deepEqual(content(restoreProgress(puzzle, savedWith(puzzle, progress(puzzle), { crossed: [cell] }))), EMPTY, `doorstreping op [${cell}]`);
  }
});

test("UI-SAVE: een plaatsing of doorstreping op elke cel buiten het bord of zonder geheel getal wordt genegeerd", () => {
  const puzzle = golden("feest-6x6");
  const bad: unknown[] = [
    [6, 0],
    [0, 6],
    [6, 6],
    [-1, 0],
    [0, -1],
    [100, 100],
    [1e9, 0],
    [null, 2],
    ["1", 2],
    [true, 1],
    [1.0000001, 1],
    [1],
    [],
    [1, 2, 3],
    { r: 1, c: 2 },
    "1,2",
    null,
    7,
  ];
  for (const cell of bad) {
    assert.deepEqual(content(restoreProgress(puzzle, savedWith(puzzle, progress(puzzle), { placements: { Femke: cell } }))), EMPTY, `plaatsing op ${JSON.stringify(cell)}`);
    assert.deepEqual(content(restoreProgress(puzzle, savedWith(puzzle, progress(puzzle), { crossed: [cell] }))), EMPTY, `doorstreping op ${JSON.stringify(cell)}`);
  }
});

test("UI-SAVE: landhuis-6x6: een plaatsing op de tafel [0, 4] of een doorstreping erop wordt genegeerd, en een doorstreping op de gedimde bankcel [1, 1] naast Sophie op [1, 2] komt terug (UI-DIM, UI-CROSS)", () => {
  const puzzle = golden("landhuis-6x6");
  const sophie = place(puzzle, initialPlayState(), "Sophie", [1, 2]);

  assert.deepEqual(content(restoreProgress(puzzle, savedWith(puzzle, sophie, { placements: { Sophie: [0, 4] } }))), EMPTY);
  assert.deepEqual(content(restoreProgress(puzzle, savedWith(puzzle, sophie, { crossed: [[0, 4]] }))), EMPTY);

  const crossedBank = clickCell(puzzle, sophie, [1, 1]);
  const restored = restoreProgress(puzzle, serializeProgress(puzzle, crossedBank));
  assert.deepEqual([...restored.crossed], ["1,1"]);
  assert.deepEqual(Object.fromEntries(restored.placements), { Sophie: [1, 2] });
});

test("UI-SAVE: een doorstreping op een cel waar een persoon staat wordt genegeerd, voor elke persoon en cel", () => {
  const puzzle = golden("feest-6x6");
  const solution = goldenSolution("feest-6x6").placements;
  const placed = placeAll(puzzle, initialPlayState(), solution);
  for (const cell of Object.values(solution)) {
    assert.deepEqual(content(restoreProgress(puzzle, savedWith(puzzle, placed, { crossed: [cell] }))), EMPTY, `doorstreping op [${cell}]`);
  }
});

// --- Namen die op het prototype bestaan (UI-SAVE, onbekende persoon) --------------------------------

test("UI-SAVE: een persoon die alleen als eigenschap van Object bestaat (constructor, __proto__, hasOwnProperty, valueOf) is onbekend: de gegevens worden genegeerd en Object.prototype blijft heel", () => {
  const puzzle = golden("feest-6x6");
  const base = serializeProgress(puzzle, progress(puzzle));
  assert.ok(base.includes('"Femke":[1,1]'));
  for (const name of ["constructor", "__proto__", "hasOwnProperty", "valueOf", "toString"]) {
    const text = base.replace('"Femke":[1,1]', `"${name}":[1,1]`);
    assert.deepEqual(content(restoreProgress(puzzle, text)), EMPTY, name);
    // Ook als naam van een vinkje.
    const tick = base.replace('"ticked":[["Femke",0]]', `"ticked":[["${name}",0]]`);
    assert.notEqual(tick, base);
    assert.deepEqual(content(restoreProgress(puzzle, tick)), EMPTY, `vinkje bij ${name}`);
  }
  assert.equal(({} as Record<string, unknown>).polluted, undefined);
  assert.deepEqual(Object.keys(Object.prototype), []);
  assert.equal(Object.getPrototypeOf({}), Object.prototype);
});

// --- Vinkjes (UI-SAVE, UI-TICK) ----------------------------------------------------------------------

test("UI-TICK: elke clue van de puzzel (ook die van het slachtoffer, de tweede van Ruben en de globale) komt na bewaren als vinkje terug", () => {
  const puzzle = golden("feest-6x6");
  let state = initialPlayState();
  const all: Array<[string | null, number]> = [];
  for (const person of puzzle.persons) person.clues.forEach((_, index) => void all.push([person.name, index]));
  puzzle.globalClues.forEach((_, index) => void all.push([null, index]));
  for (const [person, index] of all) state = tickClue(puzzle, state, person, index, true);
  assert.equal(state.ticked.size, all.length);

  const restored = restoreProgress(puzzle, serializeProgress(puzzle, state));

  assert.deepEqual([...restored.ticked].sort(), [...state.ticked].sort());
  // Eén vinkje per keer: precies dat vinkje, en geen ander.
  for (const [person, index] of all) {
    const single = tickClue(puzzle, initialPlayState(), person, index, true);
    assert.deepEqual([...restoreProgress(puzzle, serializeProgress(puzzle, single)).ticked], [...single.ticked], `${person}/${index}`);
  }
});

test("UI-SAVE: een vinkje bij een clue die de puzzel niet heeft wordt genegeerd: elke persoon zonder die plaats, een globale clue die er niet is, en een plaats die geen geheel getal is", () => {
  const puzzle = golden("feest-6x6");
  const bad: unknown[] = [
    ["Femke", 1],
    ["Ruben", 2],
    ["Eva", 1],
    ["Koen", 999],
    ["Femke", -1],
    ["Femke", 0.5],
    ["Femke", "0"],
    ["Femke", null],
    ["Femke", true],
    ["Zoë", 0],
    ["constructor", 0],
    [null, 1],
    [null, -1],
    [null, "0"],
    [0, 0],
    [[], 0],
    ["Femke"],
    [],
    "Femke",
    null,
    7,
  ];
  for (const tick of bad) {
    assert.deepEqual(content(restoreProgress(puzzle, savedWith(puzzle, progress(puzzle), { ticked: [tick] }))), EMPTY, JSON.stringify(tick));
  }
});

test("UI-SAVE: (V63) een enkel ongeldig element naast geldige gegevens maakt alles ongeldig: ook de geldige plaatsingen, doorstrepingen en vinkjes zijn weg", () => {
  const puzzle = golden("feest-6x6");
  const solution = goldenSolution("feest-6x6").placements;
  const full = placeAll(puzzle, clickCell(puzzle, initialPlayState(), [0, 0]), solution);
  const withTick = tickClue(puzzle, full, "Femke", 0, true);
  // Eén fout per keer, aan het einde van een lijst met alleen geldige elementen.
  const broken: Array<Record<string, unknown>> = [
    { placements: { ...solution, Zoë: [0, 0] } },
    { crossed: [[0, 0], [6, 6]] },
    { ticked: [["Femke", 0], ["Femke", 5]] },
  ];
  for (const change of broken) {
    assert.deepEqual(content(restoreProgress(puzzle, savedWith(puzzle, withTick, change))), EMPTY, JSON.stringify(change));
  }
  // De geldige tegenhanger bevat dezelfde elementen zonder de fout.
  assert.equal(restoreProgress(puzzle, savedWith(puzzle, withTick, {})).placements.size, 6);
});

// --- "Opgelost" (UI-SAVE, UI-LOCK, V63) --------------------------------------------------------------

test('UI-SAVE: (V63) "opgelost" bij een leeg bord, bij 3 van 6 personen en bij 5 van 6 personen wordt genegeerd', () => {
  const puzzle = golden("feest-6x6");
  const solution = Object.entries(goldenSolution("feest-6x6").placements);
  for (const count of [0, 3, 5]) {
    const state = placeAll(puzzle, initialPlayState(), Object.fromEntries(solution.slice(0, count)));
    assert.equal(state.placements.size, count);
    assert.deepEqual(content(restoreProgress(puzzle, savedWith(puzzle, state, { solved: true }))), EMPTY, `${count} personen`);
  }
});

test('UI-SAVE: (V63) "opgelost" bij een volledige plaatsing die R-PLACE schendt (Tess in een kolom of rij met een ander) wordt genegeerd, en dezelfde plaatsing zonder "opgelost" is gewone voortgang', () => {
  const puzzle = golden("feest-6x6");
  const solution = goldenSolution("feest-6x6").placements;
  // Tess in kolom 0 naast Eva [3, 0]; Tess in rij 4 naast Ruben [4, 4].
  for (const tess of [[2, 0], [4, 5]] satisfies Cell[]) {
    const wrong = placeAll(puzzle, initialPlayState(), { ...solution, Tess: tess });
    assert.equal(wrong.placements.size, 6);
    assert.equal(checkPlacement(puzzle, wrong.placements).solved, false);
    assert.deepEqual(content(restoreProgress(puzzle, savedWith(puzzle, wrong, { solved: true }))), EMPTY, `Tess op [${tess}]`);
    assert.equal(restoreProgress(puzzle, savedWith(puzzle, wrong, { solved: false })).placements.size, 6);
  }
});

test('V64: een bewaarde, opgeloste puzzel geeft bij teruglezen de zin van de controle: de moordenaar, het slachtoffer en de kamer komen uit de bewaarde plaatsing, niet uit een bewaard veld', () => {
  const puzzle = golden("feest-6x6");
  const data = JSON.parse(serializeProgress(puzzle, solvedFeest(puzzle))) as Record<string, unknown>;
  // Wat er bewaard wordt: geen zin, geen moordenaar, geen kamer.
  assert.equal(JSON.stringify(data).includes("Opgelost"), false);
  assert.equal(JSON.stringify(data).includes("Balzaal"), false);
  assert.equal(JSON.stringify(data).includes("moordenaar"), false);

  assert.equal(restoreProgress(puzzle, JSON.stringify(data)).message, SOLVED_MESSAGE);
  // Een veld met een andere zin verandert niets aan de melding van het teruglezen.
  assert.equal(restoreProgress(puzzle, JSON.stringify({ ...data, message: "Opgelost. Eva is de moordenaar." })).message, SOLVED_MESSAGE);
});

test('UI-LOCK: een teruggelezen opgeloste puzzel is vergrendeld: plaatsen, oppakken, doorstrepen, kiezen, wissen, nog eens controleren en een klik op een blokkerende cel veranderen niets, en de melding "Opgelost. …" blijft (UI-SAVE, V73, V74)', () => {
  const puzzle = golden("feest-6x6");
  const restored = restoreProgress(puzzle, serializeProgress(puzzle, solvedFeest(puzzle)));
  const before = content(restored);

  const after = [
    clickCell(puzzle, restored, [0, 0]),
    clickCell(puzzle, restored, [1, 1]),
    clickCell(puzzle, restored, [2, 4]),
    clickCell(puzzle, restored, [0, 3]),
    togglePerson(puzzle, restored, "Koen"),
    clearBoard(restored),
    checkSolution(puzzle, restored),
    dismissMessage(restored),
  ];

  for (const state of after) assert.deepEqual(content(state), before);
  assert.equal(restored.message, SOLVED_MESSAGE);
  assert.equal(restored.announcement, null);
});

test("UI-TICK: (UI-LOCK) op een teruggelezen vergrendeld bord is afvinken wel mogelijk, laat de melding staan en wordt bewaard (afgeleid: UI-LOCK noemt vinkjes niet, V73)", () => {
  const puzzle = golden("feest-6x6");
  const restored = restoreProgress(puzzle, serializeProgress(puzzle, solvedFeest(puzzle)));

  const ticked = tickClue(puzzle, restored, "Koen", 0, true);
  const again = restoreProgress(puzzle, serializeProgress(puzzle, ticked));

  assert.equal(ticked.message, SOLVED_MESSAGE);
  assert.equal(ticked.solved, true);
  assert.deepEqual([...again.ticked], [...ticked.ticked]);
  assert.equal(again.solved, true);
  assert.equal(again.message, SOLVED_MESSAGE);
});

test('UI-RESTART: (UI-LOCK) een teruggelezen vergrendeld bord is met "Begin opnieuw" weer leeg en niet vergrendeld, en dat leeg bord komt ook terug na bewaren', () => {
  const puzzle = golden("feest-6x6");
  const restored = restoreProgress(puzzle, serializeProgress(puzzle, solvedFeest(puzzle)));
  assert.equal(restored.solved, true);

  const restarted = restartPuzzle();

  assert.equal(restarted.solved, false);
  assert.deepEqual(content(restoreProgress(puzzle, serializeProgress(puzzle, restarted))), EMPTY);
  assert.equal(clickCell(puzzle, restarted, [0, 0]).crossed.size, 1);
});

test('UI-PREVIEW: (UI-SAVE) "Toon oplossing" bewaart de plaatsing als gewone voortgang en zet "opgelost" niet zelf; pas "Controleer oplossing" doet dat', () => {
  const puzzle = golden("feest-6x6");
  const shown = showSolution(puzzle, tickClue(puzzle, clickCell(puzzle, initialPlayState(), [0, 0]), "Femke", 0, true), goldenSolution("feest-6x6"));

  const restored = restoreProgress(puzzle, serializeProgress(puzzle, shown));

  assert.deepEqual(Object.fromEntries(restored.placements), goldenSolution("feest-6x6").placements);
  assert.equal(restored.solved, false);
  assert.equal(restored.message, null);
  assert.deepEqual([...restored.crossed], ["0,0"]);
  assert.equal(restored.ticked.size, 1);
  assert.equal(restoreProgress(puzzle, serializeProgress(puzzle, checkSolution(puzzle, shown))).solved, true);
});

// --- Wis het bord (UI-CLEAR, UI-SAVE) ----------------------------------------------------------------

test("UI-CLEAR: (UI-SAVE) na het wissen van het bord zijn de bewaarde plaatsingen en doorstrepingen weg, maar de vinkjes blijven; wissen van een leeg bord met vinkjes laat de vinkjes", () => {
  const puzzle = golden("feest-6x6");
  const cleared = clearBoard(tickClue(puzzle, progress(puzzle), null, 0, true));
  const data = JSON.parse(serializeProgress(puzzle, cleared)) as { placements: unknown; crossed: unknown; ticked: unknown; solved: unknown };

  assert.deepEqual(data.placements, {});
  assert.deepEqual(data.crossed, []);
  assert.deepEqual(data.ticked, [["Femke", 0], [null, 0]]);
  assert.equal(data.solved, false);

  const onlyTick = tickClue(puzzle, initialPlayState(), "Femke", 0, true);
  const restored = restoreProgress(puzzle, serializeProgress(puzzle, clearBoard(onlyTick)));
  assert.deepEqual([...restored.ticked], [...onlyTick.ticked]);
});

// --- Wat niet in de opslag komt (UI-SAVE, UI-SELECT, UI-MESSAGE, G-4) -------------------------------

test("UI-SAVE: de keuze en de melding veranderen de bewaarde tekst niet: wie gekozen is en welke melding er staat komt er in geen enkele vorm in voor", () => {
  const puzzle = golden("feest-6x6");
  const base = progress(puzzle);
  const text = serializeProgress(puzzle, base);

  const chosen = togglePerson(puzzle, base, "Koen");
  const blocked = clickCell(puzzle, chosen, [2, 4]);
  const wrong = checkSolution(puzzle, base);
  assert.equal(chosen.selected, "Koen");
  assert.ok(blocked.message !== null && wrong.message !== null);

  assert.equal(serializeProgress(puzzle, chosen), text);
  assert.equal(serializeProgress(puzzle, blocked), text);
  assert.equal(serializeProgress(puzzle, wrong), text);
  for (const word of ["Koen", "Op dit object", "Plaats eerst", "Dat klopt nog niet", "gekozen", "selected", "message", "announcement"]) {
    assert.equal(text.includes(word), false, word);
  }
});

test("G-4: de bewaarde tekst noemt alleen de personen die de speler plaatste of waarvan een clue is afgevinkt, en geen cel van iemand die niet op het bord staat; een leeg bord bewaart geen persoon en geen cel", () => {
  const puzzle = golden("feest-6x6");
  const text = serializeProgress(puzzle, place(puzzle, initialPlayState(), "Femke", [1, 1]));
  const data = JSON.parse(text) as { placements: Record<string, unknown> };

  assert.deepEqual(Object.keys(data.placements), ["Femke"]);
  for (const other of ["Koen", "Joost", "Tess", "Ruben", "Eva"]) assert.equal(text.includes(other), false, other);

  const empty = JSON.parse(serializeProgress(puzzle, initialPlayState())) as Record<string, unknown>;
  assert.deepEqual(empty.placements, {});
  assert.deepEqual(empty.crossed, []);
  assert.deepEqual(empty.ticked, []);
  assert.equal(empty.solved, false);
});

test("G-4: de vingerafdruk van een puzzel is acht hexadecimale tekens, bevat geen persoon en geen cel, en hangt alleen van de puzzel af", () => {
  for (const name of GOLDEN_NAMES) {
    const puzzle = golden(name);
    const print = puzzleFingerprint(puzzle);
    assert.match(print, /^[0-9a-f]{8}$/);
    assert.equal(puzzleFingerprint(structuredClone(puzzle)), print);
    // Wat de speler doet verandert de vingerafdruk in de bewaarde tekst niet.
    const solved = JSON.parse(serializeProgress(puzzle, placeAll(puzzle, initialPlayState(), goldenSolution(name).placements))) as { fingerprint: string };
    assert.equal(solved.fingerprint, print);
  }
});

test("ALG: bewaren is deterministisch en de inhoud hangt niet af van de volgorde waarin de speler dingen deed", () => {
  const puzzle = golden("feest-6x6");
  const a = tickClue(puzzle, clickCell(puzzle, place(puzzle, place(puzzle, initialPlayState(), "Femke", [1, 1]), "Koen", [0, 3]), [0, 0]), "Femke", 0, true);
  let b = tickClue(puzzle, initialPlayState(), "Femke", 0, true);
  b = clickCell(puzzle, b, [0, 0]);
  b = place(puzzle, place(puzzle, b, "Koen", [0, 3]), "Femke", [1, 1]);

  assert.deepEqual(JSON.parse(serializeProgress(puzzle, a)), JSON.parse(serializeProgress(puzzle, b)));
  assert.equal(serializeProgress(puzzle, a), serializeProgress(puzzle, a));
});

test("ALG: teruglezen geeft een toestand die niet aan de bewaarde tekst of aan een eerdere toestand hangt: wijzigen van het resultaat verandert een tweede teruglezen niet", () => {
  const puzzle = golden("feest-6x6");
  const text = serializeProgress(puzzle, progress(puzzle));
  const first = restoreProgress(puzzle, text);
  (first.placements as Map<string, Cell>).set("Koen", [0, 3]);
  (first.crossed as Set<string>).add("5,5");
  (first.ticked as Set<string>).clear();

  assert.deepEqual(content(restoreProgress(puzzle, text)), content(restoreProgress(puzzle, serializeProgress(puzzle, progress(puzzle)))));
  assert.equal(restoreProgress(puzzle, text).placements.size, 1);
  // Ook het lege bord is steeds een nieuwe toestand.
  const empty = restoreProgress(puzzle, null);
  (empty.placements as Map<string, Cell>).set("Koen", [0, 3]);
  assert.equal(restoreProgress(puzzle, null).placements.size, 0);
  assert.equal(initialPlayState().placements.size, 0);
});

// --- Een andere puzzel (UI-SAVE, vingerafdruk) --------------------------------------------------------

/** Een kopie van feest-6x6 met één wijziging. */
function changedFeest(change: (puzzle: Puzzle) => void): Puzzle {
  const puzzle = structuredClone(golden("feest-6x6"));
  change(puzzle);
  return puzzle;
}

const CHANGES: ReadonlyArray<[what: string, change: (puzzle: Puzzle) => void]> = [
  [
    "een omgedraaide ontkende clue",
    (p) => {
      (p.persons[3]?.clues[0] as { negated?: boolean }).negated = false;
    },
  ],
  [
    "een andere parameter k",
    (p) => {
      (p.persons[4]?.clues[1] as { k: number }).k = 3;
    },
  ],
  [
    "een objectcel die verschuift",
    (p) => {
      (p.objects[0] as { cells: Cell[] }).cells = [[0, 2]];
    },
  ],
  [
    "een ander objecttype",
    (p) => {
      (p.objects[5] as { type: string }).type = "cabinet";
    },
  ],
  [
    "een cel van de plattegrond in een andere kamer",
    (p) => {
      (p.roomGrid[0] as string[])[0] = "hal";
    },
  ],
  [
    "een andere kamernaam",
    (p) => {
      (p.rooms[0] as { name: string }).name = "Eetkamer";
    },
  ],
  [
    "een ander geslacht",
    (p) => {
      (p.persons[1] as { gender: string }).gender = "m";
    },
  ],
  [
    "een andere rol",
    (p) => {
      (p.persons[1] as { role: string }).role = "victim";
    },
  ],
  [
    "een andere persoonsnaam",
    (p) => {
      (p.persons[1] as { name: string }).name = "Fleur";
    },
  ],
  [
    "een andere graad",
    (p) => {
      (p as { difficulty: string }).difficulty = "gemiddeld";
    },
  ],
  [
    "een persoon minder",
    (p) => {
      p.persons.pop();
    },
  ],
  [
    "een globale clue minder",
    (p) => {
      p.globalClues.length = 0;
    },
  ],
  [
    "de twee clues van Ruben in andere volgorde",
    (p) => {
      p.persons[4]?.clues.reverse();
    },
  ],
  [
    "twee personen in andere volgorde",
    (p) => {
      p.persons.splice(1, 2, ...p.persons.slice(1, 3).reverse());
    },
  ],
  [
    "een extra object",
    (p) => {
      p.objects.push({ type: "rug", cells: [[4, 0]] });
    },
  ],
];

for (const [what, change] of CHANGES) {
  test(`UI-SAVE: een puzzel met ${what} heeft een andere vingerafdruk, en bewaarde gegevens van de oude puzzel worden genegeerd`, () => {
    const puzzle = golden("feest-6x6");
    const changed = changedFeest(change);
    assert.notEqual(serializePuzzle(changed), serializePuzzle(puzzle));

    assert.notEqual(puzzleFingerprint(changed), puzzleFingerprint(puzzle));
    assert.deepEqual(content(restoreProgress(changed, serializeProgress(puzzle, progress(puzzle)))), EMPTY);
  });
}

test("UI-SAVE: de vingerafdruk is stabiel: een puzzel die uit JSON met de velden in omgekeerde volgorde is ingelezen heeft dezelfde vingerafdruk, en een puzzel die de generator twee keer maakt ook", () => {
  const reversed = (value: unknown): unknown =>
    Array.isArray(value)
      ? value.map(reversed)
      : value !== null && typeof value === "object"
        ? Object.fromEntries(Object.entries(value).reverse().map(([key, inner]) => [key, reversed(inner)]))
        : value;
  for (const name of GOLDEN_NAMES) {
    const parsed = parsePuzzle(JSON.stringify(reversed(JSON.parse(goldenFile(`${name}.puzzle.json`)))));
    assert.ok(parsed.ok, name);
    assert.equal(puzzleFingerprint(parsed.value), puzzleFingerprint(golden(name)), name);
  }
});

test("UI-SAVE: de sleutel van elke puzzel is anders, ook bij titels die op elkaar lijken (preview:1 en preview:10, hoofdletters, spaties)", () => {
  const titles = ["preview:1", "preview:10", "preview:11", "preview:2", "feest-6x6", "Feest-6x6", "feest-6x6 ", " feest-6x6", "atelier-6x6", "", "a:b", "a", "b"];
  assert.equal(new Set(titles.map(progressKey)).size, titles.length);
  assert.notEqual(progressKey("preview:1"), progressKey("preview:10"));
  // Dezelfde titel geeft steeds dezelfde sleutel, en geen sleutel is het begin van een andere zonder dat de titel dat is.
  assert.equal(progressKey("preview:1"), progressKey("preview:1"));
});

// --- Wat uit de opslag komt is niet altijd een tekst (UI-SAVE) -----------------------------------------

test("UI-SAVE: teruglezen gooit geen fout en geeft het lege bord, ook als de opslag geen tekst teruggeeft (undefined, een getal, een object, een lijst)", () => {
  const puzzle = golden("feest-6x6");
  for (const value of [undefined, 42, {}, [], true, "tekst"]) {
    const input = value as unknown as string | null;
    assert.deepEqual(content(restoreProgress(puzzle, input)), EMPTY, String(value));
  }
});

// --- Eigenschappen (ALG), met een vaste seed ---------------------------------------------------------

const SEED = 20261220;

const feest = golden("feest-6x6");
const cellArb = fc.tuple(fc.integer({ min: 0, max: 5 }), fc.integer({ min: 0, max: 5 })).map(([r, c]): Cell => [r, c]);
const nameArb = fc.constantFrom(...feest.persons.map((person) => person.name));
const tickArb = fc.constantFrom<[string | null, number]>(
  ...feest.persons.flatMap((person) => person.clues.map((_, index): [string | null, number] => [person.name, index])),
  ...feest.globalClues.map((_, index): [string | null, number] => [null, index]),
);

type Action =
  | { kind: "toggle"; name: string }
  | { kind: "click"; cell: Cell }
  | { kind: "tick"; clue: [string | null, number]; on: boolean }
  | { kind: "clear" }
  | { kind: "check" }
  | { kind: "show" }
  | { kind: "restart" }
  | { kind: "dismiss" };

const actionArb: fc.Arbitrary<Action> = fc.oneof(
  { weight: 5, arbitrary: nameArb.map((name): Action => ({ kind: "toggle", name })) },
  { weight: 8, arbitrary: cellArb.map((cell): Action => ({ kind: "click", cell })) },
  { weight: 2, arbitrary: fc.record({ clue: tickArb, on: fc.boolean() }).map(({ clue, on }): Action => ({ kind: "tick", clue, on })) },
  { weight: 1, arbitrary: fc.constant<Action>({ kind: "clear" }) },
  { weight: 2, arbitrary: fc.constant<Action>({ kind: "check" }) },
  { weight: 1, arbitrary: fc.constant<Action>({ kind: "show" }) },
  { weight: 1, arbitrary: fc.constant<Action>({ kind: "restart" }) },
  { weight: 1, arbitrary: fc.constant<Action>({ kind: "dismiss" }) },
);

function apply(state: PlayState, action: Action): PlayState {
  switch (action.kind) {
    case "toggle":
      return togglePerson(feest, state, action.name);
    case "click":
      return clickCell(feest, state, action.cell);
    case "tick":
      return tickClue(feest, state, action.clue[0], action.clue[1], action.on);
    case "clear":
      return clearBoard(state);
    case "check":
      return checkSolution(feest, state);
    case "show":
      return showSolution(feest, state, goldenSolution("feest-6x6"));
    case "restart":
      return restartPuzzle();
    case "dismiss":
      return dismissMessage(state);
  }
}

test("UI-SAVE: na elke reeks handelingen geeft bewaren en teruglezen de plaatsingen, doorstrepingen, vinkjes en vergrendeling van de toestand terug, zonder keuze en zonder aankondiging (vaste seed)", () => {
  fc.assert(
    fc.property(fc.array(actionArb, { maxLength: 40 }), (actions) => {
      let state = initialPlayState();
      for (const action of actions) {
        state = apply(state, action);
        const restored = restoreProgress(feest, serializeProgress(feest, state));
        assert.deepEqual(content(restored), {
          selected: null,
          placements: Object.fromEntries(state.placements),
          crossed: [...state.crossed].sort(),
          ticked: [...state.ticked].sort(),
          message: state.solved ? state.message : null,
          announcement: null,
          solved: state.solved,
        });
      }
    }),
    { seed: SEED, numRuns: 400 },
  );
});

test("UI-SAVE: teruglezen gooit nooit een fout voor willekeurige JSON, willekeurige tekst of een willekeurig gewijzigde geldige tekst, en geeft altijd een toestand die aan de regels voldoet (vaste seed)", () => {
  const valid = JSON.parse(serializeProgress(feest, solvedFeest(feest))) as Record<string, unknown>;
  const mutated = fc.tuple(fc.constantFrom(...Object.keys(valid)), fc.jsonValue()).map(([key, value]) => JSON.stringify({ ...valid, [key]: value }));
  const texts = fc.oneof(fc.jsonValue().map((value) => JSON.stringify(value)), fc.string(), mutated, mutated);
  const blocked = new Set(FEEST_BLOCKED.map(([r, c]) => `${r},${c}`));
  const names = new Set(feest.persons.map((person) => person.name));

  fc.assert(
    fc.property(texts, (text) => {
      const state = restoreProgress(feest, text);
      assert.equal(state.selected, null);
      assert.equal(state.announcement, null);
      const cells = new Set<string>();
      for (const [name, [r, c]] of state.placements) {
        assert.ok(names.has(name));
        assert.ok(r >= 0 && r < 6 && c >= 0 && c < 6 && Number.isInteger(r) && Number.isInteger(c));
        assert.ok(!blocked.has(`${r},${c}`));
        assert.ok(!cells.has(`${r},${c}`));
        cells.add(`${r},${c}`);
      }
      for (const key of state.crossed) {
        assert.ok(!blocked.has(key) && !cells.has(key), `doorstreping ${key}`);
        const [r, c] = key.split(",").map(Number);
        assert.ok(r! >= 0 && r! < 6 && c! >= 0 && c! < 6);
      }
      if (state.solved) {
        assert.equal(state.placements.size, 6);
        assert.equal(checkPlacement(feest, state.placements).solved, true);
        assert.equal(state.message, SOLVED_MESSAGE);
      } else {
        assert.equal(state.message, null);
      }
    }),
    { seed: SEED, numRuns: 1500 },
  );
});

test("UI-SAVE: teruglezen van een willekeurige geldige voortgang op elk golden-bord geeft precies die voortgang terug (vaste seed)", () => {
  for (const name of GOLDEN_NAMES) {
    const puzzle = golden(name);
    const personNames = puzzle.persons.map((person) => person.name);
    const clueRefs: Array<[string | null, number]> = [
      ...puzzle.persons.flatMap((person) => person.clues.map((_, index): [string | null, number] => [person.name, index])),
      ...puzzle.globalClues.map((_, index): [string | null, number] => [null, index]),
    ];
    const free = allCells(puzzle.size).filter((cell) => clickCell(puzzle, initialPlayState(), cell).message === null);
    const arb = fc.record({
      cells: fc.shuffledSubarray(free, { maxLength: personNames.length }),
      who: fc.shuffledSubarray(personNames),
      ticks: fc.subarray(clueRefs),
      crossCount: fc.nat(8),
    });
    fc.assert(
      fc.property(arb, ({ cells, who, ticks, crossCount }) => {
        let state = initialPlayState();
        const pairs = who.slice(0, cells.length).map((person, index): [string, Cell] => [person, cells[index]!]);
        for (const [person, cell] of pairs) state = place(puzzle, state, person, cell);
        const used = new Set(pairs.map(([, cell]) => `${cell[0]},${cell[1]}`));
        for (const cell of free.filter((candidate) => !used.has(`${candidate[0]},${candidate[1]}`)).slice(0, crossCount)) state = clickCell(puzzle, state, cell);
        for (const [person, index] of ticks) state = tickClue(puzzle, state, person, index, true);

        const restored = restoreProgress(puzzle, serializeProgress(puzzle, state));

        assert.deepEqual(content(restored), content({ ...state, selected: null, message: null, announcement: null }));
      }),
      { seed: SEED, numRuns: 150 },
    );
  }
});
