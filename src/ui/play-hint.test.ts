import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { parsePuzzle, type Puzzle } from "../model/puzzle.js";
import { parseSolution, type Solution } from "../model/solution.js";
import { renderDailyScreen } from "./daily-screen.js";
import { firstUnprocessedStep, hintSteps, hintText } from "./hint.js";
import { CHECK_SOLUTION_TEXT, CLEAR_BOARD_TEXT, HINT_TEXT, renderPlay } from "./play-page.js";
import {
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
import { serializeProgress } from "./saved-progress.js";

/*
 * UI-HINT (besluiten V84 en V86) in de speltoestand en op het speelscherm: de knop, de hint als melding
 * (UI-MESSAGE) en wat een hint niet verandert. De keuze van de stap en de teksten staan in
 * hint.test.ts.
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
const VILLA = golden("villa-6x6");
const STEPS = hintSteps(LANDHUIS);
const FIRST_HINT = 'Hint: kijk naar de clue "Stond naast een tafel." bij Henk.';

test("UI-HINT: om een hint vragen zet de hint als melding, zonder aankondiging, en verandert niets aan plaatsingen, doorstrepingen, vinkjes en keuze", () => {
  let state = clickCell(LANDHUIS, initialPlayState(), [3, 3]);
  state = tickClue(LANDHUIS, state, "Henk", 0, true);
  state = togglePerson(LANDHUIS, state, "Henk");
  const next = askHint(LANDHUIS, state, STEPS);
  assert.equal(next.message, FIRST_HINT);
  assert.equal(next.announcement, null);
  assert.equal(next.selected, "Henk");
  assert.equal(next.placements, state.placements);
  assert.equal(next.crossed, state.crossed);
  assert.equal(next.ticked, state.ticked);
  assert.equal(next.solved, false);
  // De vorige toestand blijft zoals hij was.
  assert.equal(state.message, null);
});

test("UI-HINT: de hint hangt alleen af van plaatsingen en doorstrepingen: een andere keuze, andere vinkjes of een andere melding geven dezelfde hint", () => {
  const base = clickCell(LANDHUIS, togglePerson(LANDHUIS, initialPlayState(), "Henk"), [0, 5]);
  const variants: PlayState[] = [
    base,
    togglePerson(LANDHUIS, base, "Julia"),
    tickClue(LANDHUIS, base, null, 0, true),
    clickCell(LANDHUIS, base, [0, 4]),
    checkSolution(LANDHUIS, base),
  ];
  const expected = 'Hint: kijk naar de clue "Was in de Hal." bij Julia.';
  for (const variant of variants) {
    assert.equal(askHint(LANDHUIS, variant, STEPS).message, expected);
  }
  // Nog een keer vragen zonder stap ertussen geeft dezelfde hint.
  const once = askHint(LANDHUIS, base, STEPS);
  assert.equal(askHint(LANDHUIS, once, STEPS).message, expected);
  assert.equal(expected, hintText(LANDHUIS, firstUnprocessedStep(STEPS, base)));
});

test("UI-HINT: een hint vervangt een andere melding (UI-MESSAGE, UI-CHECK)", () => {
  const wrong = checkSolution(LANDHUIS, showSolution(LANDHUIS, initialPlayState(), { formatVersion: 1, placements: { ...goldenSolution("landhuis-6x6").placements, Lucas: [5, 0], Lotte: [4, 1] } }));
  assert.equal(wrong.message, "Dat klopt nog niet. Loop de clues nog eens na.");
  assert.equal(askHint(LANDHUIS, wrong, STEPS).message, 'Hint: kijk naar de clue "Zat in een fauteuil." bij Lucas.');
});

test("UI-HINT: de hint verdwijnt niet vanzelf na de vaste duur (dismissMessage), wel bij een stap op het bord of de keuze, en niet bij een vinkje (UI-MESSAGE)", () => {
  const hinted = askHint(LANDHUIS, initialPlayState(), STEPS);
  assert.equal(dismissMessage(hinted), hinted);
  const noHint = askHint(LANDHUIS, showSolution(LANDHUIS, initialPlayState(), goldenSolution("landhuis-6x6")), STEPS);
  assert.equal(noHint.message, "Er is geen nieuwe hint.");
  assert.equal(dismissMessage(noHint), noHint);

  assert.equal(tickClue(LANDHUIS, hinted, "Henk", 0, true).message, FIRST_HINT);
  const steps: Array<[string, (state: PlayState) => PlayState]> = [
    ["doorstrepen", (state) => clickCell(LANDHUIS, state, [3, 3])],
    ["kiezen", (state) => togglePerson(LANDHUIS, state, "Henk")],
    ["Wis het bord", (state) => clearBoard(state)],
    ["Toon oplossing", (state) => showSolution(LANDHUIS, state, goldenSolution("landhuis-6x6"))],
    ["Begin opnieuw", () => restartPuzzle()],
    ["een nieuwe melding", (state) => clickCell(LANDHUIS, state, [0, 4])],
  ];
  for (const [name, step] of steps) {
    assert.notEqual(step(hinted).message, FIRST_HINT, name);
  }
  // Plaatsen en oppakken, en de keuze opheffen.
  const chosen = askHint(LANDHUIS, togglePerson(LANDHUIS, initialPlayState(), "Henk"), STEPS);
  assert.equal(togglePerson(LANDHUIS, chosen, "Henk").message, null);
  const placed = clickCell(LANDHUIS, chosen, [0, 5]);
  assert.equal(placed.message, null);
  assert.equal(clickCell(LANDHUIS, askHint(LANDHUIS, placed, STEPS), [0, 5]).message, null);
});

test("UI-HINT: op een vergrendeld bord doet om een hint vragen niets (UI-LOCK)", () => {
  const solved = checkSolution(LANDHUIS, showSolution(LANDHUIS, initialPlayState(), goldenSolution("landhuis-6x6")));
  assert.equal(solved.solved, true);
  assert.equal(askHint(LANDHUIS, solved, STEPS), solved);
});

test("UI-HINT: een hint wordt niet bewaard: de bewaarde gegevens zijn gelijk aan die van vóór de hint (UI-SAVE)", () => {
  const state = tickClue(LANDHUIS, clickCell(LANDHUIS, initialPlayState(), [3, 3]), "Henk", 0, true);
  assert.equal(serializeProgress(LANDHUIS, askHint(LANDHUIS, state, STEPS)), serializeProgress(LANDHUIS, state));
});

test('UI-HINT: bij een makkelijke en bij een gemiddelde puzzel staat de knop "Geef een hint" direct na "Wis het bord", vóór de knoppen van de preview, op de pagina van een testpuzzel en op die van de dag (UI-DAILY)', () => {
  assert.equal(HINT_TEXT, "Geef een hint");
  const button = '<button type="button" class="give-hint">Geef een hint</button>';
  const preview = ['<div class="preview-tools">x</div>'];
  const pages = [LANDHUIS, VILLA].flatMap((puzzle) => [renderPlay(puzzle), renderPlay(puzzle, preview), renderDailyScreen("Puzzel van 1 januari 2027", puzzle)]);
  assert.equal(VILLA.difficulty, "gemiddeld");
  for (const html of pages) {
    assert.equal(html.split(button).length - 1, 1);
    const order = [...html.matchAll(/<button type="button" class="(check-placement|clear-board|give-hint)">([^<]*)<\/button>/g)].map((match) => match[2]);
    assert.deepEqual(order, [CHECK_SOLUTION_TEXT, CLEAR_BOARD_TEXT, HINT_TEXT]);
    assert.ok(html.indexOf(button) > html.indexOf(`>${CLEAR_BOARD_TEXT}</button>`));
    if (html.includes("preview-tools")) assert.ok(html.indexOf(button) < html.indexOf("preview-tools"));
  }
});

test('UI-HINT: bij "moeilijk" is er geen knop "Geef een hint" (D-1, D-4)', () => {
  for (const puzzle of [LANDHUIS, VILLA]) {
    const html = renderPlay({ ...puzzle, difficulty: "moeilijk" });
    assert.doesNotMatch(html, /Geef een hint|give-hint/);
    assert.match(html, /class="clear-board"/);
  }
});

test("UI-HINT: bij een gemiddelde puzzel is de hint een melding zoals bij een makkelijke: hij verdwijnt niet vanzelf, verandert het bord niet, en doet op een vergrendeld bord niets (UI-MESSAGE, UI-LOCK)", () => {
  const steps = hintSteps(VILLA);
  const start = initialPlayState();
  const hinted = askHint(VILLA, start, steps);
  assert.equal(hinted.message, 'Hint: kijk naar de clue "Was in de Eetkamer." bij Esther.');
  assert.deepEqual({ ...hinted, message: null }, start);
  assert.equal(dismissMessage(hinted), hinted);
  assert.equal(clickCell(VILLA, hinted, [3, 3]).message, null);

  const solved = checkSolution(VILLA, showSolution(VILLA, start, goldenSolution("villa-6x6")));
  assert.equal(solved.solved, true);
  assert.match(solved.message ?? "", /^Opgelost\. Noor /);
  assert.equal(askHint(VILLA, solved, steps), solved);
});
