import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { parsePuzzle, type Cell, type Puzzle } from "../model/puzzle.js";
import { parseSolution, type Solution } from "../model/solution.js";
import { renderDailyScreen } from "./daily-screen.js";
import { prepareHint } from "./hint-choice.js";
import { HINT_TEXT, renderPlay } from "./play-page.js";
import {
  MESSAGE_BLOCKED,
  MESSAGE_DURATION_MS,
  askHint,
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
import { restoreProgress, serializeProgress } from "./saved-progress.js";

/*
 * UI-HINT (besluiten V84 en V87), aanvulling op play-hint.test.ts: de volledige tabel van stappen
 * die een hint laten verdwijnen (UI-MESSAGE), de hint na herladen, en de knop bij andere graden en
 * rasters.
 */

const GOLDEN_URL = new URL("../../src/fixtures/golden/", import.meta.url);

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

const LANDHUIS = golden("landhuis-6x6");
const SOLUTION = goldenSolution("landhuis-6x6");
const SOURCE = prepareHint(LANDHUIS);
const NO_NEW_HINT = "Er is geen nieuwe hint.";
const PLACE_ALL = "Plaats eerst alle zes personen.";
const NOT_YET = "Dat klopt nog niet. Loop de clues nog eens na.";

function isHintMessage(message: string | null): boolean {
  return message !== null && (message.startsWith("Hint: ") || message === NO_NEW_HINT);
}

/** De oplossing met Lucas en Lotte verwisseld: volledig, maar fout. */
function wrongSolution(): Solution {
  return { formatVersion: 1, placements: { ...SOLUTION.placements, Lucas: [5, 0], Lotte: [4, 1] } };
}

/** Een toestand met een hint erin, en daarop de plaatsingen van `placed` (door te plaatsen, zoals een speler). */
function hinted(placed: Record<string, Cell> = {}): PlayState {
  let state = initialPlayState();
  for (const [name, cell] of Object.entries(placed)) state = clickCell(LANDHUIS, togglePerson(LANDHUIS, state, name), cell);
  return askHint(LANDHUIS, state, SOURCE);
}

test("UI-HINT: elke stap uit de tabel van UI-MESSAGE laat de hint verdwijnen, met precies de melding die erbij hoort: niets bij kiezen, plaatsen, verplaatsen, verdringen, oppakken, doorstrepen, wissen, tonen en opnieuw beginnen", () => {
  const table: Array<[string, PlayState, string | null]> = [
    ["kiezen", togglePerson(LANDHUIS, hinted(), "Henk"), null],
    ["de keuze opheffen", togglePerson(LANDHUIS, askHint(LANDHUIS, togglePerson(LANDHUIS, initialPlayState(), "Henk"), SOURCE), "Henk"), null],
    ["plaatsen", clickCell(LANDHUIS, askHint(LANDHUIS, togglePerson(LANDHUIS, initialPlayState(), "Henk"), SOURCE), [0, 5]), null],
    ["verplaatsen", clickCell(LANDHUIS, askHint(LANDHUIS, togglePerson(LANDHUIS, clickCell(LANDHUIS, togglePerson(LANDHUIS, initialPlayState(), "Henk"), [0, 5]), "Henk"), SOURCE), [1, 1]), null],
    [
      "verdringen",
      clickCell(LANDHUIS, askHint(LANDHUIS, togglePerson(LANDHUIS, clickCell(LANDHUIS, togglePerson(LANDHUIS, initialPlayState(), "Henk"), [0, 5]), "Julia"), SOURCE), [0, 5]),
      null,
    ],
    ["oppakken", clickCell(LANDHUIS, hinted({ Henk: [0, 5] }), [0, 5]), null],
    ["doorstrepen", clickCell(LANDHUIS, hinted(), [3, 3]), null],
    ["een doorstreping weghalen", clickCell(LANDHUIS, askHint(LANDHUIS, clickCell(LANDHUIS, initialPlayState(), [3, 3]), SOURCE), [3, 3]), null],
    ["Wis het bord", clearBoard(hinted()), null],
    ["Toon oplossing", showSolution(LANDHUIS, hinted(), SOLUTION), null],
    ["Begin opnieuw", restartPuzzle(), null],
    ["een klik op een blokkerend object", clickCell(LANDHUIS, hinted(), [0, 4]), MESSAGE_BLOCKED],
    ["Controleer oplossing met een onvolledig bord", checkSolution(LANDHUIS, hinted()), PLACE_ALL],
    ["Controleer oplossing met een foute plaatsing", checkSolution(LANDHUIS, askHint(LANDHUIS, showSolution(LANDHUIS, initialPlayState(), wrongSolution()), SOURCE)), NOT_YET],
  ];
  for (const [what, after, message] of table) {
    assert.equal(after.message, message, what);
    assert.ok(!isHintMessage(after.message), what);
  }
  assert.ok(isHintMessage(hinted().message), "de proef gaat uit van een hint");
});

test("UI-HINT: een hint verdwijnt niet na de vaste duur, ook niet na elke duur: de andere meldingen verdwijnen wel (UI-MESSAGE)", () => {
  assert.ok(MESSAGE_DURATION_MS >= 3000 && MESSAGE_DURATION_MS <= 10_000);
  const other: Array<[string, PlayState]> = [
    ["blokkerende cel", clickCell(LANDHUIS, initialPlayState(), [0, 4])],
    ["onvolledig bord", checkSolution(LANDHUIS, initialPlayState())],
    ["foute plaatsing", checkSolution(LANDHUIS, showSolution(LANDHUIS, initialPlayState(), wrongSolution()))],
  ];
  for (const [what, state] of other) {
    assert.notEqual(state.message, null, what);
    assert.equal(dismissMessage(state).message, null, what);
  }
  for (const state of [hinted(), askHint(LANDHUIS, showSolution(LANDHUIS, initialPlayState(), SOLUTION), SOURCE)]) {
    let later = state;
    // Een hint blijft staan, hoe vaak de pagina de duur ook laat verlopen.
    for (let round = 0; round < 3; round++) later = dismissMessage(later);
    assert.equal(later, state);
    assert.ok(isHintMessage(later.message));
  }
});

test("UI-HINT: een clue afvinken en weer uitvinken laat de hint staan, en een nieuwe hint vervangt een eerdere hint met de tekst van het nieuwe bord (UI-TICK, UI-MESSAGE)", () => {
  const state = hinted();
  const ticked = tickClue(LANDHUIS, state, "Henk", 0, true);
  assert.equal(ticked.message, state.message);
  assert.equal(tickClue(LANDHUIS, ticked, "Henk", 0, false).message, state.message);
  assert.equal(tickClue(LANDHUIS, ticked, null, 0, true).message, state.message);
  // Een hint, een plaatsing, een nieuwe hint: de tweede hint is die van het nieuwe bord.
  const placed = clickCell(LANDHUIS, togglePerson(LANDHUIS, state, "Lucas"), [4, 1]);
  assert.equal(placed.message, null);
  const next = askHint(LANDHUIS, placed, SOURCE);
  assert.notEqual(next.message, state.message);
  assert.match(next.message ?? "", /^Hint: /);
});

test("UI-HINT: om een hint vragen wijzigt de bewaarde gegevens niet, ook niet bij een foute plaatsing en bij een bord met doorstrepingen en vinkjes (UI-SAVE)", () => {
  let state = showSolution(LANDHUIS, initialPlayState(), wrongSolution());
  state = clickCell(LANDHUIS, state, [3, 3]);
  state = tickClue(LANDHUIS, state, "Henk", 0, true);
  const after = askHint(LANDHUIS, state, SOURCE);
  assert.match(after.message ?? "", /^Hint: /);
  assert.equal(serializeProgress(LANDHUIS, after), serializeProgress(LANDHUIS, state));
  // Na herladen met die gegevens is er geen hint; een nieuwe hint geeft dezelfde tekst.
  const restored = restoreProgress(LANDHUIS, serializeProgress(LANDHUIS, after));
  assert.equal(restored.message, null);
  assert.equal(restored.announcement, null);
  assert.equal(askHint(LANDHUIS, restored, SOURCE).message, after.message);
});

test("UI-HINT: na herladen van een opgelost bord is de knop een no-op: \"Opgelost. …\" blijft en de toestand is dezelfde (UI-LOCK, besluit V64)", () => {
  const solved = checkSolution(LANDHUIS, showSolution(LANDHUIS, initialPlayState(), SOLUTION));
  assert.equal(solved.solved, true);
  const restored = restoreProgress(LANDHUIS, serializeProgress(LANDHUIS, solved));
  assert.equal(restored.solved, true);
  assert.match(restored.message ?? "", /^Opgelost\. /);
  const after = askHint(LANDHUIS, restored, SOURCE);
  assert.equal(after, restored);
  assert.equal(after.announcement, null);
  assert.match(after.message ?? "", /^Opgelost\. /);
});

test("UI-HINT: bij een raster van 4 × 4 staat de hint met de tekst voor dat raster: de knop en de hint werken ook als N niet 6 is (R-GRID-2)", () => {
  const puzzle = golden("tuinhuis-4x4");
  assert.equal(puzzle.size, 4);
  const text = askHint(puzzle, initialPlayState(), prepareHint(puzzle)).message ?? "";
  assert.match(text, /^Hint: (kijk naar|combineer) de clue "[^"]+" (bij \S+|onder Algemeen).*\. Daarmee (weet je waar \S+ stond|kan \S+ nog op \d+ vakken staan)\.$/);
  assert.match(renderPlay(puzzle), /class="give-hint">Geef een hint<\/button>/);
});

test("UI-HINT: alleen een puzzel met difficulty exact \"makkelijk\" of \"gemiddeld\" heeft de knop: niet bij \"moeilijk\", een andere schrijfwijze, een lege waarde of een ontbrekende waarde (D-1)", () => {
  const variants = ["moeilijk", "Makkelijk", "MAKKELIJK", "makkelijk ", " makkelijk", "Gemiddeld", "gemiddeld ", "", "easy"];
  for (const difficulty of variants) {
    const html = renderPlay({ ...LANDHUIS, difficulty } as unknown as Puzzle);
    assert.doesNotMatch(html, /give-hint|Geef een hint/, JSON.stringify(difficulty));
    assert.match(html, /class="clear-board"/);
  }
  const { difficulty: _difficulty, ...without } = LANDHUIS;
  assert.doesNotMatch(renderPlay(without as unknown as Puzzle), /give-hint|Geef een hint/);
  assert.match(renderPlay(LANDHUIS), /give-hint/);
  assert.match(renderPlay({ ...LANDHUIS, difficulty: "gemiddeld" }), /give-hint/);
});

test("UI-HINT: op de pagina van een testpuzzel en op die van de dag staat de knop direct tussen \"Controleer oplossing\" en \"Potlood\", en de knoppen van de preview staan daar alleen bij een testpuzzel achter (UI-PREVIEW, UI-DAILY)", () => {
  const previewTools = ['<div class="preview-tools"><button type="button" class="show-solution">Toon oplossing (alleen preview)</button><button type="button" class="restart">Begin opnieuw (alleen preview)</button></div>'];
  const buttons = (html: string): string[] => [...html.slice(html.indexOf('<div class="board-tools">'), html.indexOf('<section class="dossier"')).matchAll(/<button[^>]*>([^<]*)<\/button>/g)].map((match) => match[1] ?? "");
  const own = ["Controleer oplossing", "Geef een hint", "Potlood", "Wis het bord"];
  assert.deepEqual(buttons(renderPlay(LANDHUIS, previewTools)), [...own, "Toon oplossing (alleen preview)", "Begin opnieuw (alleen preview)"]);
  assert.deepEqual(buttons(renderDailyScreen("Puzzel van 1 januari 2027", LANDHUIS)), own);
  assert.equal(HINT_TEXT, "Geef een hint");
});
