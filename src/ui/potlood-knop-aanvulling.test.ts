import { test } from "node:test";
import assert from "node:assert/strict";
import type { Cell, Puzzle } from "../model/puzzle.js";
import { loadGoldenFixtures } from "../verifier/golden-fixtures.js";
import { isHint } from "./hint.js";
import { prepareHint } from "./hint-choice.js";
import { PAGE_CSS } from "../site.js";
import { INK } from "./style.js";
import { PENCIL_TEXT, renderPlay } from "./play-page.js";
import { askHint, clickCell, initialPlayState, isBlocked, leavesHint, showSolution, togglePencil, togglePerson, type PlayState } from "./play-state.js";

/*
 * Aanvulling op src/ui/potlood-knop.test.ts (story #207; spec UI-PENCIL, besluit V90): welke hints blijven met het
 * potlood aan staan zonder dat een schermlezer ze opnieuw hoort, en wat de knop op de pagina moet zijn om bruikbaar
 * te zijn (UI-A11Y). Wat het potlood op het bord doet bewijst play-state-potlood.test.ts.
 */

const LANDHUIS = loadGoldenFixtures().find(({ name }) => name === "landhuis-6x6") ?? assert.fail("geen landhuis-6x6");
const PUZZLE: Puzzle = LANDHUIS.puzzle;
const SOLUTION = LANDHUIS.solution;
const source = prepareHint(PUZZLE);
const ask = (state: PlayState): PlayState => askHint(PUZZLE, state, source);

/** Een cel zonder blokkerend object waar `name` volgens de oplossing niet staat. */
function wrongCellFor(name: string): Cell {
  const own = SOLUTION.placements[name] ?? assert.fail(`geen oplossing voor ${name}`);
  const cells = PUZZLE.roomGrid.flatMap((row, r) => row.map((_, c): Cell => [r, c]));
  return cells.find((cell) => !isBlocked(PUZZLE, cell) && (cell[0] !== own[0] || cell[1] !== own[1])) ?? assert.fail("geen foute cel");
}

/** Elke stap met het potlood die een hint laat staan: aan, kiezen, weer kiezen, noteren en uit. */
const KEEPING: Array<[string, (state: PlayState) => PlayState]> = [
  ["potlood aan", togglePencil],
  ["kiezen", (state) => togglePerson(PUZZLE, state, "Julia")],
  ["een ander kiezen", (state) => togglePerson(PUZZLE, state, "Lotte")],
  ["noteren", (state) => clickCell(PUZZLE, state, [2, 3])],
  ["uitgummen", (state) => clickCell(PUZZLE, state, [2, 3])],
  ["keuze opheffen", (state) => togglePerson(PUZZLE, state, "Lotte")],
  ["potlood uit", togglePencil],
];

test("UI-MESSAGE: bij elke soort hint, ook een fouthint en 'iedereen staat goed', is een stap met het potlood geen nieuwe melding, en opnieuw om een hint vragen wel, ook als de tekst gelijk blijft (UI-HINT, UI-PENCIL)", () => {
  const wrongPerson = clickCell(PUZZLE, togglePerson(PUZZLE, initialPlayState(), "Henk"), wrongCellFor("Henk"));
  const everyoneRight = showSolution(PUZZLE, initialPlayState(), SOLUTION);
  // Staat iedereen op het bord, dan is er niemand meer om te noteren: "{X} staat al op het bord." (UI-PENCIL).
  for (const [what, board, expected, steps] of [
    ["een fouthint voor een persoon", wrongPerson, /^Hint: er staat iemand op een verkeerd vak\.$/, KEEPING],
    ["iedereen staat goed", everyoneRight, /^Hint: iedereen staat goed\. Klik op "Controleer oplossing"\.$/, KEEPING.filter(([step]) => step !== "noteren" && step !== "uitgummen")],
  ] as const) {
    const hinted = ask(board);
    assert.match(hinted.message ?? "", expected, what);
    let state = hinted;
    for (const [step, move] of steps) {
      const next = move(state);
      assert.equal(next.message, hinted.message, `${what}: ${step} laat de tekst staan`);
      assert.equal(leavesHint(state, next), true, `${what}: ${step} is geen nieuwe melding`);
      state = next;
    }
    // Opnieuw vragen: eerst het volgende niveau of een volgende hint, en na het laatste niveau dezelfde tekst als nieuwe melding.
    let last = hinted;
    for (let clicks = 0; clicks < 4; clicks++) {
      const next = ask(last);
      assert.equal(leavesHint(last, next), false, `${what}: opnieuw vragen is een nieuwe melding`);
      last = next;
    }
    assert.ok(isHint(last.message));
    const repeated = ask(last);
    assert.equal(repeated.message, last.message, `${what}: het laatste niveau komt met dezelfde tekst terug`);
    assert.equal(leavesHint(last, repeated), false, `${what}: ook met dezelfde tekst is het een nieuwe melding`);
  }
});

test("UI-MESSAGE: een klik met het potlood die zelf een melding geeft (zonder keuze, of op een tafel), laat een hint nooit staan (UI-PENCIL, UI-MESSAGE)", () => {
  const hinted = ask(initialPlayState());
  assert.ok(isHint(hinted.message));
  const pencilOn = togglePencil(hinted);
  // Zonder keuze: "Kies eerst een persoon in het dossier."; op een tafel: "Op dit object kan niemand staan.".
  for (const cell of [[2, 3], [0, 4]] as Cell[]) {
    const next = clickCell(PUZZLE, pencilOn, cell);
    assert.equal(isHint(next.message), false);
    assert.equal(leavesHint(pencilOn, next), false);
  }
});

test("UI-A11Y: de knop Potlood is de enige knop onder het bord die aan of uit staat: alleen hij heeft aria-pressed, ook bij een graad zonder hint-knop", () => {
  for (const html of [renderPlay(PUZZLE), renderPlay({ ...PUZZLE, difficulty: "moeilijk" })]) {
    const tools = html.split('<div class="board-tools">')[1]?.split("</div>")[0] ?? assert.fail("geen knoppen");
    assert.equal(tools.split("aria-pressed").length - 1, 1);
    assert.match(tools, new RegExp(`<button [^>]*aria-pressed="false">${PENCIL_TEXT}</button>`));
  }
});

/** De relatieve helderheid van een kleur "#RRGGBB" (WCAG). */
function luminance(hex: string): number {
  const [r = 0, g = 0, b = 0] = [1, 3, 5].map((at) => parseInt(hex.slice(at, at + 2), 16) / 255).map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

test("UI-A11Y: de tekst van de knop Potlood heeft ook als het potlood aan staat een contrast van minstens 4,5 : 1 met haar achtergrond, en geeft de aan-stand een eigen achtergrond", () => {
  const on = /\.board-tools \.toggle-pencil\[aria-pressed="true"\]\{background-color:(#[0-9A-Fa-f]{6})/.exec(PAGE_CSS)?.[1];
  assert.ok(on !== undefined, "de aan-stand heeft een eigen achtergrondkleur");
  const [light, dark] = [luminance(on), luminance(INK)].sort((a, b) => b - a) as [number, number];
  assert.ok((light + 0.05) / (dark + 0.05) >= 4.5, `contrast ${(light + 0.05) / (dark + 0.05)}`);
});
