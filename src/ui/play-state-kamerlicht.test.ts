import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { parsePuzzle, type Cell, type Puzzle } from "../model/puzzle.js";
import { isRoomMessage } from "./check-placement.js";
import { askHint, checkSolution, clickCell, initialPlayState, roomMessageCell, tickClue, togglePerson, type PlayState } from "./play-state.js";
import { prepareHint } from "./hint-choice.js";

/*
 * De cel van het slachtoffer zolang de kamermelding er staat (story #209; spec UI-LIGHT, UI-CHECK, besluiten V91 en
 * V92): haar kamer licht dan op. Dat het licht er op de pagina ook is, bewijst e2e/kamer-bij-melding.spec.ts.
 */

const VILLA: Puzzle = (() => {
  const parsed = parsePuzzle(readFileSync(new URL("../../src/fixtures/golden/villa-6x6.puzzle.json", import.meta.url), "utf8"));
  assert.ok(parsed.ok);
  return parsed.value;
})();

/** Plaatsing P: voldoet aan R-PLACE, met drie personen in de Balzaal, de kamer van Anna. */
const THREE: ReadonlyArray<[string, Cell]> = [["Anna", [4, 1]], ["Noor", [2, 2]], ["Sem", [0, 0]], ["Lars", [1, 4]], ["Esther", [3, 5]], ["Thijs", [5, 3]]];
const checked = (placements: ReadonlyArray<[string, Cell]>): PlayState => checkSolution(VILLA, { ...initialPlayState(), placements: new Map(placements) });

test("UI-LIGHT: bij de kamermelding is het de cel van het slachtoffer, ook na een afgevinkte clue, en na de volgende stap niet meer (UI-CHECK, UI-TICK)", () => {
  const state = checked(THREE);
  assert.ok(isRoomMessage(state.message));
  assert.deepEqual(roomMessageCell(VILLA, state), [4, 1]);
  assert.deepEqual(roomMessageCell(VILLA, tickClue(VILLA, state, "Anna", 0, true)), [4, 1]);
  assert.equal(roomMessageCell(VILLA, togglePerson(VILLA, state, "Lars")), undefined);
});

test("UI-LIGHT: bij geen melding en bij elke andere melding is er geen cel (UI-MESSAGE)", () => {
  const solution = (JSON.parse(readFileSync(new URL("../../src/fixtures/golden/villa-6x6.solution.json", import.meta.url), "utf8")) as { placements: Record<string, Cell> }).placements;
  const others = [
    { ...initialPlayState(), placements: new Map(THREE) },
    checked(THREE.slice(0, 5)),
    checked([...THREE.slice(0, 5), ["Thijs", [4, 2]]]),
    checked(Object.entries(solution)),
    clickCell(VILLA, checked(THREE), [2, 5]),
    askHint(VILLA, checked(THREE), prepareHint(VILLA)),
  ];
  assert.equal(new Set(others.map(({ message }) => message)).size, others.length);
  for (const state of others) assert.equal(roomMessageCell(VILLA, state), undefined, String(state.message));
});
