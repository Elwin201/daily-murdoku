import { test } from "node:test";
import assert from "node:assert/strict";
import type { Cell, Puzzle } from "../model/puzzle.js";
import type { Solution } from "../model/solution.js";
import { loadGoldenFixtures } from "../verifier/golden-fixtures.js";
import { renderBoard } from "./board.js";
import { renderDossier } from "./dossier.js";
import { isHint } from "./hint.js";
import { prepareHint } from "./hint-choice.js";
import { noteKey, visibleNotes } from "./notes.js";
import {
  MESSAGE_BLOCKED,
  MESSAGE_CHOOSE_PERSON,
  MESSAGE_NOT_FREE,
  askHint,
  checkSolution,
  clearBoard,
  clickCell,
  hintMark,
  initialPlayState,
  isBlocked,
  restartPuzzle,
  showSolution,
  tickClue,
  togglePencil,
  togglePerson,
  type PlayState,
} from "./play-state.js";
import { restoreProgress, serializeProgress } from "./saved-progress.js";

/*
 * Aanvulling op play-state-potlood.test.ts (spec UI-PENCIL, UI-NOTE, UI-MESSAGE, UI-HINT, UI-LOCK,
 * UI-CHECK; besluit V90): wat de eerste tests niet vangen. De namen van de personen staan in de
 * volgorde van `persons` en niet alfabetisch (een variant met een andere volgorde), een hint
 * verdwijnt bij een nieuwe melding van het potlood, de zichtbaarheid van een notitie in de hele
 * beslistabel, het dossier verandert niet door notities of het potlood en het bord alleen door de gezichtjes, en een lange reeks stappen met
 * een vast zaad. De puzzel is landhuis-6x6: [0, 4] en [5, 3] zijn een tafel (blokkerend).
 */

const LANDHUIS = loadGoldenFixtures().find(({ name }) => name === "landhuis-6x6") ?? assert.fail("geen landhuis-6x6");
const PUZZLE: Puzzle = LANDHUIS.puzzle;
const SOLUTION: Solution = LANDHUIS.solution;
const NAMES = PUZZLE.persons.map(({ name }) => name);
const CELLS: Cell[] = PUZZLE.roomGrid.flatMap((row, r) => row.map((_, c): Cell => [r, c]));
const FREE = CELLS.filter((cell) => !isBlocked(PUZZLE, cell));
const source = prepareHint(PUZZLE);

type Step = (state: PlayState) => PlayState;
const click = (row: number, col: number): Step => (state) => clickCell(PUZZLE, state, [row, col]);
const choose = (name: string): Step => (state) => togglePerson(PUZZLE, state, name);
const pencil: Step = togglePencil;
const check: Step = (state) => checkSolution(PUZZLE, state);
const hint: Step = (state) => askHint(PUZZLE, state, source);

function play(...steps: Step[]): PlayState {
  return after(initialPlayState(), ...steps);
}
function after(state: PlayState, ...steps: Step[]): PlayState {
  return steps.reduce((next, step) => step(next), state);
}
const note = (name: string, ...cells: Cell[]): Step => (state) => after(state, pencil, choose(name), ...cells.map(([r, c]) => click(r, c)), pencil);
const solutionCell = (name: string): Cell => SOLUTION.placements[name] ?? assert.fail(name);
const placeAll = (...names: string[]): Step[] => names.flatMap((name) => [choose(name), click(...solutionCell(name))]);

function visible(state: PlayState, puzzle: Puzzle = PUZZLE): Record<string, string[]> {
  return Object.fromEntries(
    CELLS.map((cell): [string, string[]] => [String(cell), [...visibleNotes(puzzle, state, cell)]]).filter(([, names]) => names.length > 0),
  );
}

// --- UI-PENCIL: de namen in de volgorde van persons --------------------------------------------

test("UI-PENCIL: de namen in de melding staan in de volgorde van persons, ook als die niet alfabetisch is, en niet in de volgorde van noteren (UI-NOTE)", () => {
  const [henk, julia, lotte, lucas, pieter, sophie] = PUZZLE.persons;
  assert.ok(henk && julia && lotte && lucas && pieter && sophie);
  const other: Puzzle = { ...PUZZLE, persons: [sophie, henk, lotte, julia, lucas, pieter] };
  const noted = (puzzle: Puzzle, ...names: string[]): PlayState =>
    names.reduce((state, name) => togglePencil(clickCell(puzzle, togglePerson(puzzle, togglePencil(state), name), [2, 3])), initialPlayState());
  const state = togglePencil(noted(other, "Julia", "Sophie", "Henk"));
  assert.deepEqual(visibleNotes(other, state, [2, 3]), ["Sophie", "Henk", "Julia"]);
  assert.equal(clickCell(other, state, [2, 3]).message, "Rij 3, kolom 4: Sophie, Henk en Julia.");
  // Dezelfde notities in de gewone volgorde.
  const plain = togglePencil(noted(PUZZLE, "Sophie", "Julia", "Henk"));
  assert.equal(clickCell(PUZZLE, plain, [2, 3]).message, "Rij 3, kolom 4: Henk, Julia en Sophie.");
});

test("UI-PENCIL: de melding noemt de rij en kolom van een cel die niet vierkant is, 1-gebaseerd (UI-COORD)", () => {
  const state = after(play(note("Henk", [0, 5]), note("Julia", [0, 5])), pencil, click(0, 5));
  assert.equal(state.message, "Rij 1, kolom 6: Henk en Julia.");
  assert.equal(after(play(note("Julia", [4, 0]), pencil), click(4, 0)).message, "Rij 5, kolom 1: Julia.");
});

test("UI-PENCIL: alle zes de personen met een notitie op één cel staan in de melding, met \"en\" voor de laatste", () => {
  const state = after(play(...[...NAMES].reverse().map((name) => note(name, [2, 3]))), pencil, click(2, 3));
  assert.equal(state.message, "Rij 3, kolom 4: Henk, Julia, Lotte, Lucas, Pieter en Sophie.");
});

// --- UI-PENCIL: weigeren raakt verborgen notities niet -----------------------------------------------

test("UI-PENCIL: een geweigerde klik op een doorgestreepte cel haalt een verborgen notitie niet weg, en ze is weer te zien zodra de doorstreping weg is (UI-NOTE)", () => {
  const crossed = after(play(note("Julia", [2, 2])), click(2, 2));
  assert.deepEqual(visible(crossed), {});
  assert.equal(crossed.notes.size, 1);
  const refused = after(crossed, pencil, choose("Julia"), click(2, 2));
  assert.equal(refused.message, MESSAGE_NOT_FREE);
  assert.deepEqual([...refused.notes], [noteKey("Julia", [2, 2])]);
  assert.deepEqual(visible(after(refused, pencil, click(2, 2))), { "2,2": ["Julia"] });
});

// --- UI-MESSAGE en UI-HINT: een nieuwe melding vervangt de hint ------------------------------------------

/** Vraag hints tot er een markering op het bord staat (UI-MARK). */
function markedHint(board: PlayState): PlayState {
  let state = board;
  for (let asked = 0; asked < 40 && hintMark(state) === null; asked++) state = hint(state);
  assert.notEqual(hintMark(state), null, "geen markering gevonden");
  assert.ok(isHint(state.message));
  return state;
}

for (const [name, board, steps, text] of [
  ["een klik op een blokkerende cel", play(), [pencil, click(0, 4)], MESSAGE_BLOCKED],
  ["een klik op een vrije cel zonder notities, met niemand gekozen", play(), [pencil, click(3, 3)], MESSAGE_CHOOSE_PERSON],
  ["een klik op een cel met een notitie, met niemand gekozen", play(note("Lucas", [2, 3])), [pencil, click(2, 3)], "Rij 3, kolom 4: Lucas."],
  ["een klik op een bezette cel, met iemand gekozen", play(choose("Sophie"), click(1, 2)), [pencil, choose("Henk"), click(1, 2)], MESSAGE_NOT_FREE],
] satisfies Array<[string, PlayState, Step[], string]>) {
  test(`UI-MESSAGE: met het potlood aan vervangt ${name} een hint, en haalt de markering weg (UI-HINT, UI-MARK)`, () => {
    const withHint = markedHint(board);
    const state = after(withHint, ...steps);
    assert.equal(state.message, text);
    assert.equal(hintMark(state), null);
    assert.equal(state.announcement, null);
    assert.deepEqual(state.hints, withHint.hints);
    // Een melding van het potlood zelf blijft niet staan als de speler daarna iets kiest of noteert.
    assert.equal(after(state, choose("Julia")).message, null);
  });
}

// --- UI-NOTE: wat te zien is -----------------------------------------------------------------------------

test("UI-NOTE: een notitie op een doorgestreepte cel blijft verborgen als er daarna iemand op de cel wordt gezet, en komt terug als hij wordt opgepakt (UI-PLACE, UI-CROSS)", () => {
  const crossed = after(play(note("Julia", [2, 2])), click(2, 2));
  assert.deepEqual(visible(crossed), {});
  const placed = after(crossed, choose("Lotte"), click(2, 2));
  assert.equal(placed.crossed.size, 0);
  assert.deepEqual(visible(placed), {});
  assert.deepEqual(visible(after(placed, click(2, 2))), { "2,2": ["Julia"] });
});

test("UI-NOTE: staat iedereen op het bord, dan is geen enkele notitie te zien; ze zijn er nog, en oppakken brengt alleen de notities van die persoon terug (UI-PLACE)", () => {
  const notes = play(...NAMES.map((name) => note(name, ...FREE)));
  assert.equal(notes.notes.size, NAMES.length * FREE.length);
  assert.equal(Object.keys(visible(notes)).length, FREE.length);
  const full = after(notes, ...placeAll(...NAMES));
  assert.equal(full.placements.size, NAMES.length);
  assert.deepEqual(visible(full), {});
  assert.equal(full.notes.size, NAMES.length * FREE.length);
  // Henk oppakken: alleen zijn eigen notities zijn weg, de cel van Henk is vrij.
  const picked = after(full, click(...solutionCell("Henk")));
  const occupied = new Set(NAMES.filter((name) => name !== "Henk").map((name) => String(solutionCell(name))));
  assert.deepEqual(visible(picked), Object.fromEntries(FREE.filter((cell) => !occupied.has(String(cell))).map((cell) => [String(cell), ["Henk"]])));
});

test("UI-NOTE: een notitie van de gekozen persoon is op elke vrije cel te zetten, ook op alle cellen achter elkaar; er is geen maximum", () => {
  const state = play(note("Lotte", ...FREE));
  assert.equal(FREE.length, 34);
  assert.equal(state.notes.size, 34);
  assert.deepEqual(Object.keys(visible(state)).length, 34);
  assert.deepEqual(new Set(Object.values(visible(state)).flat()), new Set(["Lotte"]));
});

test("UI-NOTE: een notitie dimt niet en verandert de gedimde cellen niet; een notitie op een gedimde cel blijft te zien (UI-DIM)", () => {
  const board = play(choose("Sophie"), click(1, 2), choose("Henk"), click(0, 5));
  const withNotes = after(board, note("Julia", [1, 0], [3, 2], [2, 2]));
  assert.deepEqual(visible(withNotes), { "1,0": ["Julia"], "2,2": ["Julia"], "3,2": ["Julia"] });
  // Alleen welke cellen gedimd zijn, naar hun naam en naar hun klasse: de naam noemt ook de notities (UI-BOARD).
  const dim = (state: PlayState): string[] => {
    const cells = [...renderBoard(PUZZLE, state).matchAll(/<button type="button" class="([^"]*)" [^>]*aria-label="([^",]*, [^",]*)([^"]*)"/g)];
    assert.equal(cells.length, CELLS.length);
    for (const [, classes = "", at = "", rest = ""] of cells) assert.equal(rest.includes("rij of kolom bezet"), classes.split(" ").includes("dimmed"), at);
    return cells.filter(([, , , rest = ""]) => rest.includes("rij of kolom bezet")).map(([, , at = ""]) => at);
  };
  assert.ok(dim(board).length > 0, "de test ziet het dimmen niet");
  assert.deepEqual(dim(withNotes), dim(board));
});

// --- UI-NOTE, UI-CHECK: een notitie is geen plaatsing ----------------------------------------------------------

test("UI-CHECK: een volledige foute plaatsing blijft fout en een volledige goede blijft goed, met notities op alle juiste cellen of overal", () => {
  const everywhere = NAMES.map((name) => note(name, ...FREE));
  // Sophie in de rij van Julia: twee personen in één rij.
  const bad = [...placeAll("Henk", "Julia", "Lotte", "Lucas", "Pieter"), choose("Sophie"), click(2, 5)];
  assert.equal(play(...bad, check).message, "Dat klopt nog niet. Loop de clues nog eens na.");
  assert.equal(play(...everywhere, ...bad, check).message, "Dat klopt nog niet. Loop de clues nog eens na.");
  const good = play(...placeAll(...NAMES), check);
  assert.match(good.message ?? "", /^Opgelost\. /);
  const noted = play(...everywhere, ...placeAll(...NAMES), check);
  assert.equal(noted.message, good.message);
  assert.equal(noted.solved, true);
});

test("UI-LOCK: een opgelost bord heeft het potlood uit, niemand gekozen en geen enkele notitie te zien, terwijl de notities bestaan (UI-PENCIL, UI-NOTE)", () => {
  const before = play(...NAMES.map((name) => note(name, ...FREE)), ...placeAll(...NAMES), pencil, choose("Julia"));
  assert.equal(before.pencil, true);
  assert.equal(before.selected, "Julia");
  const solved = check(before);
  assert.equal(solved.solved, true);
  assert.equal(solved.pencil, false);
  assert.equal(solved.selected, null);
  assert.deepEqual(visible(solved), {});
  assert.equal(solved.notes.size, NAMES.length * FREE.length);
});

test("UI-CHECK: een onvolledige controle met het potlood aan meldt het en laat het potlood aan en de keuze staan (UI-PENCIL)", () => {
  const state = after(play(...placeAll("Henk", "Julia"), pencil, choose("Lotte")), check);
  assert.equal(state.message, "Plaats eerst alle zes personen.");
  assert.equal(state.pencil, true);
  assert.equal(state.selected, "Lotte");
});

test("UI-PENCIL: \"Wis het bord\" haalt ook de melding weg en laat de vinkjes staan, met het potlood aan (UI-CLEAR)", () => {
  const state = play(pencil, choose("Julia"), click(0, 4), (s) => tickClue(PUZZLE, s, "Henk", 0, true));
  assert.equal(state.message, MESSAGE_BLOCKED);
  const cleared = clearBoard(state);
  assert.equal(cleared.message, null);
  assert.equal(cleared.pencil, false);
  assert.equal(cleared.ticked.size, 1);
});

// --- Wat er op de pagina verandert ---------------------------------------------------------------------------------

test("UI-NOTE: het dossier is gelijk met en zonder notities, met en zonder potlood, en op het bord komen er alleen gezichtjes en hun namen bij", () => {
  const bare = play(...placeAll("Sophie", "Henk"), click(2, 2), choose("Julia"));
  const noted = after(bare, pencil, ...FREE.map(([r, c]) => click(r, c)), choose("Lotte"), ...FREE.map(([r, c]) => click(r, c)));
  assert.equal(noted.notes.size > 0, true);
  assert.equal(noted.pencil, true);
  // Het bord zonder de gezichtjes en zonder "met potlood: …" in de namen van de cellen.
  const withoutNotes = (html: string): string => html.replace(/<span class="notes" .*?<\/span>(?=<\/button>)/g, "").replaceAll(", met potlood: Julia en Lotte", "");
  assert.notEqual(renderBoard(PUZZLE, noted), renderBoard(PUZZLE, bare));
  const same = (state: PlayState): void => {
    assert.equal(withoutNotes(renderBoard(PUZZLE, state)), renderBoard(PUZZLE, bare));
    assert.equal(renderDossier(PUZZLE, state), renderDossier(PUZZLE, bare));
  };
  same({ ...noted, pencil: false, selected: bare.selected });
  same({ ...noted, selected: bare.selected });
  same({ ...bare, pencil: true });
  assert.equal(renderBoard(PUZZLE, { ...bare, pencil: true }), renderBoard(PUZZLE, bare));
  assert.doesNotMatch(renderDossier(PUZZLE, noted), /notitie|potlood/i);
});

// --- ALG: pure functies ---------------------------------------------------------------------------------------------------

test("ALG: elke klik met het potlood aan, op elke cel, wijzigt de vorige toestand niet", () => {
  const base = play(...placeAll("Sophie"), click(2, 2), note("Lotte", [4, 4]), pencil);
  for (const chosen of [null, "Sophie", "Julia", "Lotte"]) {
    const before = chosen === null ? base : togglePerson(PUZZLE, base, chosen);
    const snapshot = structuredClone(before);
    for (const cell of CELLS) clickCell(PUZZLE, before, cell);
    assert.deepEqual(before, snapshot, `gekozen: ${chosen}`);
  }
  const snapshot = structuredClone(base);
  for (const step of [pencil, check, clearBoard, restartPuzzle, (s: PlayState) => showSolution(PUZZLE, s, SOLUTION)]) step(base);
  assert.deepEqual(base, snapshot);
});

test("ALG: een notitie zetten en weghalen laat dezelfde toestand en dezelfde bewaarde gegevens achter als nooit noteren", () => {
  const start = play(...placeAll("Sophie"), click(2, 2));
  const toggled = after(start, note("Julia", [2, 3]), note("Julia", [2, 3]));
  assert.deepEqual(toggled.notes, start.notes);
  assert.equal(serializeProgress(PUZZLE, toggled), serializeProgress(PUZZLE, start));
  assert.equal(JSON.parse(serializeProgress(PUZZLE, toggled)).notes.length, 0);
});

test("UI-SAVE: bewaren, teruglezen en weer bewaren geeft dezelfde tekst, met alle notities van alle personen op alle vrije cellen (UI-NOTE)", () => {
  const state = play(...NAMES.map((name) => note(name, ...FREE)), ...placeAll("Sophie", "Henk"), click(2, 2));
  const text = serializeProgress(PUZZLE, state);
  const restored = restoreProgress(PUZZLE, text);
  assert.equal(restored.notes.size, NAMES.length * FREE.length);
  assert.equal(serializeProgress(PUZZLE, restored), text);
});

// --- Willekeurige reeksen met een vast zaad --------------------------------------------------------------

/** mulberry32: een kleine generator met een vast zaad, zodat elke mislukte reeks te herhalen is. */
function random(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let value = Math.imul(state ^ (state >>> 15), 1 | state);
    value = (value + Math.imul(value ^ (value >>> 7), 61 | value)) ^ value;
    return ((value ^ (value >>> 14)) >>> 0) / 4294967296;
  };
}

const visibleOccupied = (state: PlayState, [row, col]: Cell): boolean => [...state.placements.values()].some(([r, c]) => r === row && c === col);
const cellOf = (draw: () => number): Cell => CELLS[Math.floor(draw() * CELLS.length)] ?? assert.fail("geen cel");
const nameOf = (draw: () => number): string => NAMES[Math.floor(draw() * NAMES.length)] ?? assert.fail("geen naam");

/** UI-NOTE: wat er volgens de spec te zien is, onafhankelijk van `visibleNotes` uitgerekend. */
function expectedVisible(state: PlayState): Record<string, string[]> {
  const result: Record<string, string[]> = {};
  for (const cell of CELLS) {
    const occupied = [...state.placements.values()].some(([r, c]) => r === cell[0] && c === cell[1]);
    if (occupied || state.crossed.has(`${cell[0]},${cell[1]}`)) continue;
    const names = NAMES.filter((name) => !state.placements.has(name) && state.notes.has(JSON.stringify([name, cell[0], cell[1]])));
    if (names.length > 0) result[String(cell)] = names;
  }
  return result;
}

test("UI-NOTE: in elke stap van 600 willekeurige stappen (vast zaad) staat niemand twee keer op het bord, ligt geen notitie op een blokkerende cel en is te zien wat de spec zegt", () => {
  for (const seed of [1, 2, 3, 4, 5, 6]) {
    const draw = random(seed);
    let state = initialPlayState();
    for (let index = 0; index < 100; index++) {
      const kind = Math.floor(draw() * 8);
      if (kind === 0) state = pencil(state);
      else if (kind === 1) state = choose(nameOf(draw))(state);
      else if (kind === 2 && draw() < 0.3) state = hint(state);
      else state = clickCell(PUZZLE, state, cellOf(draw));

      const cells = [...state.placements.values()].map((cell) => String(cell));
      assert.equal(new Set(cells).size, cells.length, `seed ${seed} stap ${index}: twee personen op één cel`);
      for (const key of state.notes) {
        const [person, row, col] = JSON.parse(key) as [string, number, number];
        assert.ok(NAMES.includes(person));
        assert.equal(isBlocked(PUZZLE, [row, col]), false, `seed ${seed} stap ${index}: notitie op een blokkerende cel`);
      }
      assert.deepEqual(visible(state), expectedVisible(state), `seed ${seed} stap ${index}`);
      if (state.solved) assert.equal(state.pencil, false);
    }
  }
});

test("UI-NOTE: notities zetten en weghalen tussen de stappen van een reeks verandert plaatsingen, doorstrepingen, vinkjes, hints en markering niet (vast zaad, UI-HINT)", () => {
  for (const seed of [11, 12, 13, 14, 15, 16, 17, 18, 19, 20]) {
    const draw = random(seed);
    let plain = initialPlayState();
    let noted = initialPlayState();
    for (let index = 0; index < 40; index++) {
      // Alleen als niemand gekozen is: het potlood uitzetten heft de keuze op en zou een hint wegnemen.
      // Noteren zonder melding: een persoon die niet op het bord staat, op een vrije cel zonder kruis.
      const open = FREE.filter((cell) => !noted.crossed.has(String(cell)) && !visibleOccupied(noted, cell));
      const people = NAMES.filter((name) => !noted.placements.has(name));
      if (noted.selected === null && !noted.solved && open.length > 0 && people.length > 0 && draw() < 0.5) {
        const cells = [0, 1, 2].map(() => open[Math.floor(draw() * open.length)] ?? assert.fail("geen cel"));
        const person = people[Math.floor(draw() * people.length)] ?? assert.fail("geen persoon");
        noted = after(noted, note(person, ...cells));
        if (draw() < 0.5) noted = after(noted, note(person, ...cells));
      }
      const kind = Math.floor(draw() * 6);
      const step: Step =
        kind === 0 ? choose(nameOf(draw)) : kind === 1 ? hint : kind === 2 ? hint : click(...cellOf(draw));
      [plain, noted] = [step(plain), step(noted)];
      const context = `seed ${seed} stap ${index}`;
      assert.deepEqual([...noted.placements], [...plain.placements], context);
      assert.deepEqual([...noted.crossed], [...plain.crossed], context);
      assert.deepEqual([...noted.ticked], [...plain.ticked], context);
      assert.deepEqual(noted.hints, plain.hints, context);
      assert.equal(noted.selected, plain.selected, context);
      assert.deepEqual(hintMark(noted), hintMark(plain), context);
      if (isHint(plain.message)) assert.equal(noted.message, plain.message, context);
    }
  }
});
