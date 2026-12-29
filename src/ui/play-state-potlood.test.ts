import { test } from "node:test";
import assert from "node:assert/strict";
import type { Cell, Puzzle } from "../model/puzzle.js";
import type { Solution } from "../model/solution.js";
import { loadGoldenFixtures } from "../verifier/golden-fixtures.js";
import { renderBoard } from "./board.js";
import { isRoomMessage } from "./check-placement.js";
import { renderDossier } from "./dossier.js";
import { isHint } from "./hint.js";
import { prepareHint } from "./hint-choice.js";
import { nameList, noteKey, visibleNotes } from "./notes.js";
import {
  MESSAGE_BLOCKED,
  MESSAGE_CHOOSE_PERSON,
  MESSAGE_NOT_FREE,
  askHint,
  checkSolution,
  clearBoard,
  clickCell,
  dismissMessage,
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

/*
 * Het potlood en de notities in de speltoestand (spec §9.4, UI-PENCIL en UI-NOTE, besluit V90). De
 * scenario's komen uit issue #204. Bewaren test saved-progress-notities.test.ts.
 *
 * De puzzel is landhuis-6x6: [0, 4] is een tafel (blokkerend), [1, 2] een bank. De personen staan in
 * deze volgorde in `persons`: Henk, Julia, Lotte (slachtoffer), Lucas, Pieter, Sophie.
 */

const golden = (wanted: string) => loadGoldenFixtures().find(({ name }) => name === wanted) ?? assert.fail(`geen ${wanted}`);
const LANDHUIS = golden("landhuis-6x6");
const PUZZLE: Puzzle = LANDHUIS.puzzle;
const SOLUTION: Solution = LANDHUIS.solution;
const NAMES = PUZZLE.persons.map(({ name }) => name);
const CELLS: Cell[] = PUZZLE.roomGrid.flatMap((row, r) => row.map((_, c): Cell => [r, c]));

/** Een stap van de speler. */
type Step = (state: PlayState) => PlayState;
const click = (row: number, col: number): Step => (state) => clickCell(PUZZLE, state, [row, col]);
const choose = (name: string): Step => (state) => togglePerson(PUZZLE, state, name);
const pencil: Step = togglePencil;
const check: Step = (state) => checkSolution(PUZZLE, state);
const show: Step = (state) => showSolution(PUZZLE, state, SOLUTION);
const source = prepareHint(PUZZLE);
const hint: Step = (state) => askHint(PUZZLE, state, source);

/** De toestand na deze stappen, te beginnen bij een leeg bord of bij `state`. */
function play(...steps: Step[]): PlayState {
  return after(initialPlayState(), ...steps);
}
function after(state: PlayState, ...steps: Step[]): PlayState {
  return steps.reduce((next, step) => step(next), state);
}

/** Zet met het potlood uit een notitie van `name` op elk van deze cellen; daarna staat het potlood weer uit. */
const note = (name: string, ...cells: Cell[]): Step => (state) =>
  after(state, pencil, choose(name), ...cells.map(([r, c]) => click(r, c)), pencil);

/** De zichtbare notities, per cel de namen: `{ "2,3": ["Julia"] }`. */
function visible(state: PlayState): Record<string, string[]> {
  return Object.fromEntries(CELLS.map((cell): [string, string[]] => [String(cell), [...visibleNotes(PUZZLE, state, cell)]]).filter(([, names]) => names.length > 0));
}

/** Alles wat een klik met het potlood aan nooit verandert, op de notities na. */
function board({ placements, crossed, ticked, selected, pencil: on, solved, hints }: PlayState): unknown {
  return { placements: [...placements], crossed: [...crossed], ticked: [...ticked], selected, on, solved, hints };
}

const JULIA_LOTTE = play(note("Julia", [2, 3], [3, 2]), note("Lotte", [2, 3], [2, 0]));
const ALL_FOUR = { "2,0": ["Lotte"], "2,3": ["Julia", "Lotte"], "3,2": ["Julia"] };

// --- Noteren -----------------------------------------------------------------------------------

test("UI-PENCIL: bij het openen staat het potlood uit en zijn er geen notities (UI-NOTE)", () => {
  const state = initialPlayState();
  assert.equal(state.pencil, false);
  assert.equal(state.notes.size, 0);
});

test("UI-PENCIL: met het potlood aan zet een klik een notitie van de gekozen persoon, en haalt nog een klik haar weg; de persoon blijft gekozen en er staat niemand op het bord (UI-NOTE)", () => {
  const noted = play(pencil, choose("Julia"), click(2, 3));
  assert.deepEqual([...noted.notes], [noteKey("Julia", [2, 3])]);
  assert.deepEqual(visible(noted), { "2,3": ["Julia"] });
  assert.equal(noted.selected, "Julia");
  assert.equal(noted.pencil, true);
  assert.equal(noted.placements.size, 0);
  assert.equal(noted.crossed.size, 0);
  assert.equal(noted.message, null);

  const more = after(noted, click(3, 2));
  assert.deepEqual(visible(more), { "2,3": ["Julia"], "3,2": ["Julia"] });

  const erased = after(more, click(2, 3));
  assert.deepEqual(visible(erased), { "3,2": ["Julia"] });
  assert.equal(erased.notes.size, 1);
  assert.equal(erased.selected, "Julia");
});

test("UI-NOTE: een cel kan van elke persoon een notitie hebben, en uitgummen raakt alleen die van de gekozen persoon; de namen staan in de volgorde van persons", () => {
  const all = play(...[...NAMES].reverse().map((name) => note(name, [2, 3])));
  assert.deepEqual(visible(all), { "2,3": NAMES });
  assert.deepEqual(visible(after(all, note("Lucas", [2, 3]))), { "2,3": NAMES.filter((name) => name !== "Lucas") });
});

test("UI-PENCIL: ook op een gedimde vrije cel en op een cel met een bezetbaar object kan een notitie (UI-NOTE, UI-DIM)", () => {
  const state = play(choose("Sophie"), click(1, 2), note("Julia", [1, 1], [1, 5]));
  assert.deepEqual(visible(state), { "1,1": ["Julia"], "1,5": ["Julia"] });
});

test("UI-ANNOUNCE: een notitie zetten of weghalen noemt de persoon en de cel, en zegt of ze erbij komt of weggaat; het is geen melding (UI-COORD, UI-MESSAGE)", () => {
  const noted = play(pencil, choose("Julia"), click(2, 3));
  assert.equal(noted.announcement, "Notitie van Julia gezet op Rij 3, kolom 4.");
  const erased = after(noted, click(2, 3));
  assert.equal(erased.announcement, "Notitie van Julia weggehaald van Rij 3, kolom 4.");
  assert.equal(erased.message, null);
  // De volgende stap zonder aankondiging laat de oude niet staan.
  assert.equal(after(erased, click(0, 4)).announcement, null);
  assert.equal(after(erased, pencil).announcement, null);
});

// --- Aan en uit --------------------------------------------------------------------------------

test("UI-PENCIL: het potlood aanzetten laat de keuze staan; uitzetten heft haar op en laat plaatsingen, doorstrepingen, notities en vinkjes staan (UI-SELECT)", () => {
  const start = play(choose("Sophie"), click(1, 2), click(2, 2), note("Lotte", [2, 0]), (state) => tickClue(PUZZLE, state, "Henk", 0, true), choose("Julia"));
  const on = after(start, pencil);
  assert.equal(on.pencil, true);
  assert.equal(on.selected, "Julia");

  const off = after(on, pencil);
  assert.equal(off.pencil, false);
  assert.equal(off.selected, null);
  for (const key of ["placements", "crossed", "ticked", "notes"] as const) assert.deepEqual(off[key], start[key], key);
  // De volgende klik plaatst dus niemand.
  assert.equal(after(off, click(3, 3)).placements.has("Julia"), false);
});

test("UI-SELECT: met het potlood aan werkt kiezen hetzelfde: een ander kiezen, en nog een klik heft de keuze op (UI-PENCIL)", () => {
  const state = play(pencil, choose("Julia"), choose("Lotte"));
  assert.equal(state.selected, "Lotte");
  assert.equal(after(state, choose("Lotte")).selected, null);
});

// --- Te zien of niet ---------------------------------------------------------------------------

test("UI-NOTE: plaatsen verbergt de notities van de persoon en die op zijn cel, en oppakken brengt ze terug; notities van anderen in dezelfde rij of kolom blijven te zien (UI-PLACE)", () => {
  assert.deepEqual(visible(JULIA_LOTTE), ALL_FOUR);
  const placed = after(JULIA_LOTTE, choose("Julia"), click(2, 3));
  // [2, 0] ligt in de rij van Julia: de notitie van Lotte blijft.
  assert.deepEqual(visible(placed), { "2,0": ["Lotte"] });
  assert.equal(placed.notes.size, 4);
  assert.deepEqual(visible(after(placed, click(2, 3))), ALL_FOUR);
});

test("UI-NOTE: verplaatsen en verdringen laten zien wat er weer toe doet (UI-PLACE)", () => {
  const placed = after(JULIA_LOTTE, choose("Julia"), click(2, 3));
  assert.deepEqual(visible(after(placed, choose("Julia"), click(4, 4))), { "2,0": ["Lotte"], "2,3": ["Lotte"] });
  // Henk verdringt Julia: haar notitie op [3, 2] komt terug, die op [2, 3] ligt nog onder Henk.
  assert.deepEqual(visible(after(placed, choose("Henk"), click(2, 3))), { "2,0": ["Lotte"], "3,2": ["Julia"] });
});

test("UI-NOTE: doorstrepen verbergt de notities op die cel, en de doorstreping weghalen brengt ze terug (UI-CROSS)", () => {
  const crossed = after(JULIA_LOTTE, click(2, 3));
  assert.deepEqual([...crossed.crossed], ["2,3"]);
  assert.deepEqual(visible(crossed), { "2,0": ["Lotte"], "3,2": ["Julia"] });
  assert.deepEqual(visible(after(crossed, click(2, 3))), ALL_FOUR);
});

// --- Noteren kan niet ----------------------------------------------------------------------------

const BUSY = play(choose("Sophie"), click(1, 2), click(2, 2), note("Lotte", [1, 3], [4, 0]), pencil);

for (const [chosen, cell, message] of [
  [null, [0, 4], "Op dit object kan niemand staan."],
  ["Julia", [0, 4], "Op dit object kan niemand staan."],
  ["Sophie", [0, 4], "Op dit object kan niemand staan."],
  [null, [2, 3], "Kies eerst een persoon in het dossier."],
  [null, [1, 2], "Kies eerst een persoon in het dossier."],
  [null, [2, 2], "Kies eerst een persoon in het dossier."],
  ["Sophie", [2, 3], "Sophie staat al op het bord."],
  ["Sophie", [1, 2], "Sophie staat al op het bord."],
  ["Sophie", [2, 2], "Sophie staat al op het bord."],
  ["Julia", [1, 2], "Noteren kan alleen op een vrij vak zonder kruis."],
  ["Julia", [2, 2], "Noteren kan alleen op een vrij vak zonder kruis."],
] satisfies Array<[string | null, Cell, string]>) {
  test(`UI-PENCIL: met ${chosen ?? "niemand"} gekozen geeft een klik op [${cell}] de melding "${message}", en verandert er verder niets (UI-MESSAGE)`, () => {
    const before = chosen === null ? BUSY : after(BUSY, choose(chosen));
    const state = after(before, click(cell[0], cell[1]));
    assert.equal(state.message, message);
    assert.equal(state.announcement, null);
    assert.deepEqual(board(state), board(before));
    assert.deepEqual(state.notes, before.notes);
    // Een gewone melding: ze verdwijnt vanzelf na de vaste duur.
    assert.equal(dismissMessage(state).message, null);
  });
}

test("UI-PENCIL: op een cel waar alleen notities staan die niet te zien zijn, is de melding met niemand gekozen \"Kies eerst een persoon in het dossier.\" (UI-NOTE)", () => {
  const crossed = after(JULIA_LOTTE, click(2, 3), pencil);
  assert.equal(after(crossed, click(2, 3)).message, MESSAGE_CHOOSE_PERSON);
  const placed = after(JULIA_LOTTE, choose("Julia"), click(5, 5), pencil);
  assert.equal(after(placed, click(3, 2)).message, MESSAGE_CHOOSE_PERSON);
});

test("UI-PENCIL: met niemand gekozen noemt een klik op een cel de namen van alle zichtbare notities, in de volgorde van persons, en verandert er niets (UI-MESSAGE, UI-COORD)", () => {
  const before = after(play(note("Lotte", [2, 3]), note("Julia", [2, 3]), note("Henk", [2, 3])), pencil);
  const state = after(before, click(2, 3));
  assert.equal(state.message, "Rij 3, kolom 4: Henk, Julia en Lotte.");
  assert.equal(state.announcement, null);
  assert.deepEqual(board(state), board(before));
  assert.deepEqual(state.notes, before.notes);
  // Staat Julia op het bord, dan is haar notitie niet te zien en noemt de melding haar niet.
  assert.equal(after(before, pencil, choose("Julia"), click(5, 5), pencil, click(2, 3)).message, "Rij 3, kolom 4: Henk en Lotte.");
  assert.equal(after(JULIA_LOTTE, pencil, click(3, 2)).message, "Rij 4, kolom 3: Julia.");
});

test("UI-PENCIL: is er wel iemand gekozen, dan zet of haalt een klik op een cel met notities die van hem, zonder de namen te noemen", () => {
  const state = after(JULIA_LOTTE, pencil, choose("Henk"), click(2, 3));
  assert.equal(state.message, null);
  assert.deepEqual(visible(state)["2,3"], ["Henk", "Julia", "Lotte"]);
});

test("UI-NOTE: de namen staan achter elkaar met komma's en \"en\" voor de laatste (UI-PENCIL)", () => {
  assert.equal(nameList(["Bas"]), "Bas");
  assert.equal(nameList(["Bas", "Iris"]), "Bas en Iris");
  assert.equal(nameList(["Bas", "Iris", "Ruben"]), "Bas, Iris en Ruben");
  assert.equal(nameList(["Bas", "Iris", "Ruben", "Sem"]), "Bas, Iris, Ruben en Sem");
});

test("ALG: met het potlood aan geeft een klik buiten het bord een fout", () => {
  assert.throws(() => play(pencil, choose("Julia"), click(6, 0)), /buiten het bord/);
});

// --- Meldingen en hints --------------------------------------------------------------------------

/*
 * landhuis-6x6 begint met een plaatshint; feest-6x6 met een staphint, die op niveau 2 cellen markeert.
 * In feest-6x6 is [0, 0] een cel zonder object, [1, 1] een kruk en [2, 4] een plant.
 */
const FEEST = golden("feest-6x6").puzzle;
const feestSource = prepareHint(FEEST);
const feest = {
  hint: ((state) => askHint(FEEST, state, feestSource)) satisfies Step,
  choose: (name: string): Step => (state) => togglePerson(FEEST, state, name),
  click: (row: number, col: number): Step => (state) => clickCell(FEEST, state, [row, col]),
};

/** feest-6x6 met een leeg bord en een staphint op niveau 2. */
function narrowHint(): PlayState {
  const state = play(feest.hint, feest.hint);
  assert.deepEqual([state.hints.shown?.hint.kind, state.hints.shown?.level], ["narrow", 2]);
  return state;
}

test("UI-MESSAGE: met het potlood aan laten kiezen, de keuze opheffen, noteren en het potlood aan- en uitzetten een hint en zijn markering staan (UI-MARK, UI-HINT)", () => {
  const start = narrowHint();
  const mark = hintMark(start);
  assert.notEqual(mark, null);
  let state = start;
  for (const [name, step] of [
    ["potlood aan", pencil],
    ["kiezen", feest.choose("Koen")],
    ["noteren", feest.click(0, 0)],
    ["uitgummen", feest.click(0, 0)],
    ["keuze opheffen", feest.choose("Koen")],
    ["weer kiezen", feest.choose("Eva")],
    ["weer noteren", feest.click(1, 1)],
    ["potlood uit", pencil],
  ] satisfies Array<[string, Step]>) {
    state = step(state);
    assert.equal(state.message, start.message, name);
    assert.deepEqual(hintMark(state), mark, name);
    assert.deepEqual(state.hints, start.hints, name);
  }
  // De volgende hint is die zonder notities.
  assert.equal(state.notes.size, 1);
  assert.equal(feest.hint(state).message, feest.hint(start).message);
  // Met het potlood uit haalt kiezen de hint weg, zoals altijd.
  assert.equal(after(state, feest.choose("Koen")).message, null);
});

test("UI-MESSAGE: een andere melding dan een hint verdwijnt met het potlood aan bij kiezen, noteren en het potlood aan- of uitzetten (UI-PENCIL)", () => {
  const blocked = play(pencil, choose("Julia"), click(0, 4));
  assert.equal(blocked.message, MESSAGE_BLOCKED);
  for (const step of [choose("Julia"), choose("Lotte"), click(2, 3), pencil]) assert.equal(after(blocked, step).message, null);
  assert.equal(play(click(0, 4), pencil).message, null);
  assert.equal(play(check, pencil).message, null);
});

test("UI-MESSAGE: ook de kamermelding verdwijnt met het potlood aan bij kiezen, en bij het potlood aan- of uitzetten; alleen een hint blijft dan staan (UI-CHECK, UI-PENCIL, besluit V91)", () => {
  // Lotte, het slachtoffer, staat alleen in haar kamer.
  const alone: ReadonlyArray<[string, Cell]> = [["Lotte", [5, 0]], ["Lucas", [2, 1]], ["Sophie", [1, 2]], ["Julia", [3, 3]], ["Pieter", [4, 4]], ["Henk", [0, 5]]];
  const full = play(...alone.flatMap(([name, [r, c]]) => [choose(name), click(r, c)]));
  const pencilOff = after(full, check);
  assert.ok(isRoomMessage(pencilOff.message));
  assert.equal(after(pencilOff, pencil).message, null);
  const pencilOn = after(full, pencil, check);
  assert.ok(isRoomMessage(pencilOn.message));
  for (const step of [choose("Julia"), pencil]) assert.equal(after(pencilOn, step).message, null);
});

test("UI-MESSAGE: een nieuwe melding met het potlood aan vervangt een hint; het niveau blijft staan (UI-HINT, UI-PENCIL)", () => {
  const start = narrowHint();
  const state = after(start, pencil, feest.click(0, 0));
  assert.equal(state.message, MESSAGE_CHOOSE_PERSON);
  assert.equal(hintMark(state), null);
  assert.equal(feest.hint(state).message, feest.hint(start).message);
});

test("UI-NOTE: notities veranderen de hint niet, bij elke stap van een reeks tot en met de laatste plaatsing, ook niet op de foute cel (UI-HINT)", () => {
  const wrong = NAMES.map((name) => note(name, ...CELLS.filter((cell) => !isBlocked(PUZZLE, cell))));
  let [plain, noted] = [play(), play(...wrong)];
  let asked = 0;
  while (plain.placements.size < NAMES.length && asked < 200) {
    [plain, noted] = [hint(plain), hint(noted)];
    asked++;
    assert.ok(isHint(plain.message));
    assert.equal(noted.message, plain.message, `hint ${asked}`);
    // Een plaatshint op zijn laatste niveau volgen.
    const { shown } = plain.hints;
    if (shown?.hint.kind !== "place" || shown.level !== 3) continue;
    const { person, remaining } = shown.hint;
    const [cell] = remaining;
    assert.ok(cell);
    [plain, noted] = [plain, noted].map((state) => after(state, choose(person), click(cell[0], cell[1]))) as [PlayState, PlayState];
  }
  assert.equal(plain.placements.size, NAMES.length);
  assert.equal(check(noted).message, check(plain).message);
});

// --- Een notitie is geen plaatsing ---------------------------------------------------------------

test("UI-NOTE: een notitie van elke persoon op zijn cel uit de oplossing is geen plaatsing: \"Plaats eerst alle zes personen.\", geen gedimde cel en hetzelfde dossier (UI-CHECK, UI-DIM, UI-PLACED)", () => {
  const notes = play(...NAMES.map((name) => note(name, SOLUTION.placements[name] ?? assert.fail(name))));
  assert.equal(notes.notes.size, 6);
  const state = check(notes);
  assert.equal(state.message, "Plaats eerst alle zes personen.");
  assert.equal(state.solved, false);
  assert.doesNotMatch(renderBoard(PUZZLE, state), /rij of kolom bezet|dimmed/);
  assert.equal(renderDossier(PUZZLE, state), renderDossier(PUZZLE, initialPlayState()));
});

test("UI-CHECK: een onvolledige controle laat het potlood, de keuze en de notities staan (UI-PENCIL)", () => {
  const before = after(JULIA_LOTTE, pencil, choose("Henk"));
  const state = check(before);
  assert.deepEqual(board(state), board(before));
  assert.deepEqual(state.notes, before.notes);
});

// --- Wissen, opnieuw, oplossing tonen en vergrendelen ----------------------------------------------

/** Zichtbare en verborgen notities, het potlood aan en Lucas gekozen. */
const MIXED = after(JULIA_LOTTE, choose("Julia"), click(2, 3), pencil, choose("Lucas"));

for (const [name, step] of [["Wis het bord (UI-CLEAR)", clearBoard], ["Begin opnieuw (UI-RESTART)", restartPuzzle]] satisfies Array<[string, Step]>) {
  test(`UI-NOTE: ${name} haalt alle notities weg, ook die niet te zien zijn, en zet het potlood uit (UI-PENCIL)`, () => {
    assert.ok(MIXED.notes.size > Object.values(visible(MIXED)).flat().length);
    const state = step(MIXED);
    assert.equal(state.notes.size, 0);
    assert.equal(state.pencil, false);
    assert.equal(state.selected, null);
  });
}

test("UI-PREVIEW: \"Toon oplossing\" laat alle notities bestaan, zonder dat er een te zien is, en zet het potlood uit (UI-NOTE, UI-PENCIL)", () => {
  const state = show(MIXED);
  assert.deepEqual(state.notes, MIXED.notes);
  assert.deepEqual(visible(state), {});
  assert.equal(state.pencil, false);
  assert.equal(state.selected, null);
});

test("UI-LOCK: raakt het bord vergrendeld, dan gaat het potlood uit; het gaat niet meer aan, een klik noteert niets en \"Opgelost. …\" blijft staan (UI-PENCIL)", () => {
  const solved = after(show(JULIA_LOTTE), pencil, check);
  assert.equal(solved.solved, true);
  assert.equal(solved.pencil, false);
  assert.match(solved.message ?? "", /^Opgelost\. /);
  assert.deepEqual(solved.notes, JULIA_LOTTE.notes);
  for (const step of [pencil, click(2, 3), click(0, 4), click(0, 0), choose("Julia")]) assert.equal(step(solved), solved);
  // "Toon oplossing" op een vergrendeld bord laat het potlood uit en de melding staan.
  assert.equal(show(solved).pencil, false);
  assert.equal(show(solved).message, solved.message);
});

// --- Puur --------------------------------------------------------------------------------------

test("ALG: noteren en het potlood wijzigen de vorige toestand niet", () => {
  const before = play(pencil, choose("Julia"), click(2, 3));
  const notes = [...before.notes];
  after(before, click(2, 3), click(3, 2), pencil);
  assert.deepEqual([...before.notes], notes);
  assert.equal(before.pencil, true);
  assert.equal(before.selected, "Julia");
});

test("UI-MESSAGE: de twee vaste meldingen van het potlood luiden zoals in de spec (UI-PENCIL)", () => {
  assert.equal(MESSAGE_CHOOSE_PERSON, "Kies eerst een persoon in het dossier.");
  assert.equal(MESSAGE_NOT_FREE, "Noteren kan alleen op een vrij vak zonder kruis.");
});
