import { test } from "node:test";
import assert from "node:assert/strict";
import type { Cell } from "../model/puzzle.js";
import { loadGoldenFixtures } from "../verifier/golden-fixtures.js";
import { noteKey } from "./notes.js";
import { clickCell, initialPlayState, togglePencil, togglePerson, type PlayState } from "./play-state.js";
import { restoreProgress, serializeProgress } from "./saved-progress.js";

/*
 * Aanvulling op saved-progress-notities.test.ts (spec UI-SAVE, UI-NOTE, UI-LOCK; besluit V90): oude
 * gegevens als letterlijke tekst, elke ongeldige notitie apart, en wat wel geldig is. De puzzel is
 * landhuis-6x6: [0, 4] en [5, 3] zijn een tafel (blokkerend); Henk staat op [0, 5].
 */

const LANDHUIS = loadGoldenFixtures().find(({ name }) => name === "landhuis-6x6") ?? assert.fail("geen landhuis-6x6");
const PUZZLE = LANDHUIS.puzzle;
const EMPTY = initialPlayState();

/*
 * Letterlijk wat `serializeProgress` op `main` schreef, vóór besluit V90 (commit 69f74a6): zonder veld
 * `notes`. Niet door de huidige serializer gemaakt: ze bewijzen dat bewaarde gegevens van spelers die
 * de pagina al open hadden, geldig blijven. Een bord met Henk op [0, 5], Sophie op [1, 2], [0, 0] en [3, 3]
 * doorgestreept en de eerste clue van Henk afgevinkt, en een opgelost bord (plaatsing van de oplossing).
 */
const OLD_PARTIAL =
  '{"version":1,"fingerprint":"465d9340","placements":{"Henk":[0,5],"Sophie":[1,2]},"crossed":[[0,0],[3,3]],"ticked":[["Henk",0]],"solved":false}';
const OLD_SOLVED =
  '{"version":1,"fingerprint":"465d9340","placements":{"Henk":[0,5],"Julia":[2,3],"Lotte":[5,0],"Lucas":[4,1],"Pieter":[3,4],"Sophie":[1,2]},"crossed":[[0,0]],"ticked":[],"solved":true}';

test("UI-SAVE: een bewaarde tekst van vóór besluit V90, letterlijk van main, is geldig: plaatsingen, doorstrepingen en vinkjes staan er en er zijn geen notities", () => {
  const state = restoreProgress(PUZZLE, OLD_PARTIAL);
  assert.deepEqual([...state.placements], [["Henk", [0, 5]], ["Sophie", [1, 2]]]);
  assert.deepEqual([...state.crossed], ["0,0", "3,3"]);
  assert.equal(state.ticked.size, 1);
  assert.equal(state.notes.size, 0);
  assert.equal(state.pencil, false);
  assert.equal(state.selected, null);
  assert.equal(state.solved, false);
});

test("UI-SAVE: een opgelost bord van vóór besluit V90, letterlijk van main, blijft opgelost en vergrendeld, met het potlood uit (UI-LOCK)", () => {
  const state = restoreProgress(PUZZLE, OLD_SOLVED);
  assert.equal(state.solved, true);
  assert.equal(state.pencil, false);
  assert.match(state.message ?? "", /^Opgelost\. /);
  assert.equal(state.placements.size, 6);
  assert.equal(state.notes.size, 0);
  // Het bord is vergrendeld: ook het potlood gaat niet aan.
  assert.equal(togglePencil(state), state);
});

test("UI-SAVE: een oude bewaarde tekst wordt bij het volgende bewaren een tekst met een lege lijst notities, en blijft dan geldig", () => {
  const rewritten = serializeProgress(PUZZLE, restoreProgress(PUZZLE, OLD_PARTIAL));
  assert.deepEqual(JSON.parse(rewritten), { ...JSON.parse(OLD_PARTIAL), notes: [] });
  assert.equal(restoreProgress(PUZZLE, rewritten).placements.size, 2);
});

/** De bewaarde gegevens van een bord met een geldige plaatsing, met `change` eroverheen. */
function saved(change: Record<string, unknown>): string {
  return JSON.stringify({ ...JSON.parse(OLD_PARTIAL), ...change });
}

for (const [name, notes] of [
  ["een naam in andere hoofdletters", [["julia", [2, 3]]]],
  ["een naam met een spatie erachter", [["Julia ", [2, 3]]]],
  ["een lege naam", [["", [2, 3]]]],
  ["de naam constructor", [["constructor", [2, 3]]]],
  ["de naam __proto__", [["__proto__", [2, 3]]]],
  ["de naam hasOwnProperty", [["hasOwnProperty", [2, 3]]]],
  ["een naam die een getal is", [[1, [2, 3]]]],
  ["de tweede tafel [5, 3]", [["Julia", [5, 3]]]],
  ["een kolom buiten het bord [0, 6]", [["Julia", [0, 6]]]],
  ["een rij buiten het bord [6, 0]", [["Julia", [6, 0]]]],
  ["een negatieve rij [-1, 0]", [["Julia", [-1, 0]]]],
  ["een cel van één getal [2]", [["Julia", [2]]]],
  ["een cel van drie getallen [2, 3, 4]", [["Julia", [2, 3, 4]]]],
  ["een cel als tekst", [["Julia", "2,3"]]],
  ["een cel die null is", [["Julia", null]]],
  ["een cel met een tekst als getal", [["Julia", ["2", "3"]]]],
  ["een notitie die null is", [null]],
  ["een lege notitie", [[]]],
  ["notities die een tekst zijn", "Julia"],
  ["notities die een getal zijn", 3],
  ["notities die waar zijn", true],
  ["notities als object", {}],
] satisfies Array<[string, unknown]>) {
  test(`UI-SAVE: ${name} maakt de bewaarde gegevens ongeldig, ook met geldige plaatsingen en doorstrepingen: het bord begint helemaal leeg (UI-NOTE)`, () => {
    assert.equal(restoreProgress(PUZZLE, saved({ notes: [["Julia", [2, 3]]] })).notes.size, 1);
    assert.deepEqual(restoreProgress(PUZZLE, saved({ notes })), EMPTY);
  });
}

test("UI-SAVE: een ongeldig vinkje maakt de gegevens ongeldig, ook met geldige notities (V63)", () => {
  assert.deepEqual(restoreProgress(PUZZLE, saved({ notes: [["Julia", [2, 3]]], ticked: [["Henk", 99]] })), EMPTY);
  assert.deepEqual(restoreProgress(PUZZLE, saved({ notes: [["Julia", [2, 3]]], crossed: [[0, 4]] })), EMPTY);
});

test("UI-SAVE: een notitie van de persoon op zijn eigen cel, van het slachtoffer, en van elke persoon op elke vrije cel is geldig en blijft staan (UI-NOTE)", () => {
  const free: Cell[] = PUZZLE.roomGrid.flatMap((row, r) => row.map((_, c): Cell => [r, c])).filter(([r, c]) => !(r === 0 && c === 4) && !(r === 5 && c === 3));
  assert.equal(free.length, 34);
  const everyone = PUZZLE.persons.flatMap(({ name }) => free.map((cell) => [name, cell]));
  const state = restoreProgress(PUZZLE, saved({ notes: everyone }));
  assert.equal(state.notes.size, 6 * 34);
  assert.ok(state.notes.has(noteKey("Henk", [0, 5])), "Henk op zijn eigen cel");
  assert.ok(state.notes.has(noteKey("Lotte", [3, 3])), "het slachtoffer");
  assert.equal(state.placements.size, 2);
});

test("UI-SAVE: de bewaarde notities van een puzzel zijn voor een andere puzzel ongeldig: het bord begint leeg (UI-SAVE, V63)", () => {
  const other = loadGoldenFixtures().find(({ name }) => name !== "landhuis-6x6") ?? assert.fail("geen tweede fixture");
  const noted = clickCell(PUZZLE, togglePerson(PUZZLE, togglePencil(EMPTY), "Julia"), [2, 3]);
  const text = serializeProgress(PUZZLE, noted);
  assert.equal(restoreProgress(PUZZLE, text).notes.size, 1);
  assert.deepEqual(restoreProgress(other.puzzle, text), initialPlayState());
});

test("UI-SAVE: een notitie die verborgen is door een persoon op haar cel, of door een doorstreping, wordt wel bewaard en komt terug (UI-NOTE)", () => {
  const notes: Array<[string, Cell]> = [["Julia", [0, 0]], ["Lotte", [0, 5]], ["Sophie", [1, 2]]];
  const state: PlayState = restoreProgress(PUZZLE, saved({ notes }));
  assert.equal(state.notes.size, 3);
  assert.equal(JSON.parse(serializeProgress(PUZZLE, state)).notes.length, 3);
});
