import { test } from "node:test";
import assert from "node:assert/strict";
import type { Puzzle } from "../model/puzzle.js";
import { loadGoldenFixtures } from "../verifier/golden-fixtures.js";
import { renderDailyScreen } from "./daily-screen.js";
import { prepareHint } from "./hint-choice.js";
import { PENCIL_TEXT, renderPlay } from "./play-page.js";
import { askHint, clickCell, initialPlayState, leavesHint, tickClue, togglePencil, togglePerson, type PlayState } from "./play-state.js";

/*
 * De knop "Potlood" (story #207; spec UI-PENCIL, besluit V90): de knop op het speelscherm, en wanneer een
 * hint die blijft staan geen nieuwe melding is. Wat het potlood op het bord doet, bewijst
 * play-state-potlood.test.ts; de knop in de browser e2e/potlood-knop.spec.ts.
 */

const golden = (wanted: string): Puzzle => (loadGoldenFixtures().find(({ name }) => name === wanted) ?? assert.fail(`geen ${wanted}`)).puzzle;
const FEEST = golden("feest-6x6");
const source = prepareHint(FEEST);

test('UI-PENCIL: elke puzzel heeft onder het bord precies één knop "Potlood", en die staat uit, ook bij "moeilijk", waar de hint-knop ontbreekt, en op het scherm van de dag (UI-HINT, UI-DAILY)', () => {
  assert.equal(PENCIL_TEXT, "Potlood");
  const button = '<button type="button" class="toggle-pencil" aria-pressed="false">Potlood</button>';
  const buttons = (html: string): string[] => [...(html.split('<div class="board-tools">')[1]?.split("</div>")[0] ?? "").matchAll(/>([^<]+)<\/button>/g)].map((match) => match[1] ?? "");
  for (const { puzzle } of loadGoldenFixtures()) {
    for (const html of [renderPlay(puzzle), renderDailyScreen("Puzzel van 1 januari 2027", puzzle)]) assert.equal(html.split(button).length - 1, 1);
  }
  assert.deepEqual(buttons(renderPlay({ ...FEEST, difficulty: "moeilijk" })), ["Controleer oplossing", "Potlood", "Wis het bord"]);
});

test("UI-MESSAGE: een hint die met het potlood aan blijft staan, is geen nieuwe melding; opnieuw om dezelfde hint vragen, een andere melding of geen melding wel (UI-PENCIL, UI-HINT)", () => {
  const ask = (state: PlayState): PlayState => askHint(FEEST, state, source);
  const choose = (state: PlayState): PlayState => togglePerson(FEEST, state, "Koen");
  const note = (state: PlayState): PlayState => clickCell(FEEST, state, [0, 0]);
  const hinted = ask(initialPlayState());
  // Deze stappen laten de hint staan: een schermlezer hoeft hem niet nog eens te horen.
  let state = hinted;
  for (const step of [togglePencil, choose, note, note, choose, togglePencil]) {
    const next = step(state);
    assert.equal(leavesHint(state, next), true);
    state = next;
  }
  assert.equal(leavesHint(hinted, tickClue(FEEST, hinted, "Koen", 0, true)), true);

  // Dezelfde tekst, maar de speler vroeg er opnieuw om: het laatste niveau van een plaatshint.
  const landhuis = golden("landhuis-6x6");
  const landhuisSource = prepareHint(landhuis);
  let last = initialPlayState();
  for (let click = 0; click < 3; click++) last = askHint(landhuis, last, landhuisSource);
  const again = askHint(landhuis, last, landhuisSource);
  assert.equal(again.message, last.message);
  assert.equal(leavesHint(last, again), false);

  // Een volgend niveau, een hint die verdwijnt, een andere melding en geen melding.
  assert.equal(leavesHint(hinted, ask(hinted)), false);
  assert.equal(leavesHint(hinted, choose(hinted)), false);
  const pencil = togglePencil(hinted);
  assert.equal(leavesHint(pencil, note(pencil)), false, "Kies eerst een persoon in het dossier.");
  const told = note(pencil);
  assert.equal(note(told).message, told.message);
  assert.equal(leavesHint(told, note(told)), false, "dezelfde melding opnieuw is nieuw");
  assert.equal(leavesHint(initialPlayState(), togglePencil(initialPlayState())), false);
});
