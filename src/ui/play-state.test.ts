import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { parsePuzzle, type Cell, type Puzzle } from "../model/puzzle.js";
import { parseSolution, type Solution } from "../model/solution.js";
import { cellKey } from "./board.js";
import {
  ANNOUNCEMENT_BOARD_CLEARED,
  ANNOUNCEMENT_SOLUTION_SHOWN,
  MESSAGE_BLOCKED,
  MESSAGE_DURATION_MS,
  clearBoard,
  clickCell,
  clueKey,
  dismissMessage,
  initialPlayState,
  showSolution,
  tickClue,
  togglePerson,
  type PlayState,
} from "./play-state.js";

/*
 * De speltoestand (spec §9.4: UI-SELECT, UI-PLACE, UI-BLOCKED-CLICK, UI-CROSS, UI-TICK en
 * UI-CLEAR; UI-PREVIEW voor "Toon oplossing"). De toestand is puur: elke stap geeft een nieuwe toestand terug en raakt de
 * puzzel en de vorige toestand niet aan. De koppeling met de pagina test e2e/kiezen-plaatsen.spec.ts.
 *
 * De toestand kent twee teksten (besluit van de product owner bij PR #88): `message` is de
 * melding die de speler ziet (UI-BLOCKED-CLICK), `announcement` is wat alleen een schermlezer
 * hoort (UI-KEYS: plaatsen, verplaatsen, verdringen en oppakken).
 *
 * De puzzel is de golden fixture feest-6x6: [1, 1] is een kruk (bezetbaar), [2, 4] een plant
 * en [3, 2] een standbeeld (blokkerend), [0, 0] heeft geen object. De voorbeelden van UI-DIM
 * en UI-CROSS uit de spec gebruiken landhuis-6x6: [1, 1] en [1, 2] zijn één bank (bezetbaar),
 * [0, 4] is een tafel (blokkerend).
 */

/** `tsc` kopieert geen JSON naar dist/, dus het pad loopt vanuit dist/ui/ terug naar src/. */
function goldenFile(name: string): string {
  return readFileSync(new URL(`../../src/fixtures/golden/${name}`, import.meta.url), "utf8");
}

function feest(): Puzzle {
  const parsed = parsePuzzle(goldenFile("feest-6x6.puzzle.json"));
  assert.ok(parsed.ok);
  return parsed.value;
}

function landhuis(): Puzzle {
  const parsed = parsePuzzle(goldenFile("landhuis-6x6.puzzle.json"));
  assert.ok(parsed.ok);
  return parsed.value;
}

function feestSolution(): Solution {
  const parsed = parseSolution(goldenFile("feest-6x6.solution.json"));
  assert.ok(parsed.ok);
  return parsed.value;
}

const STOOL: Cell = [1, 1];
const EMPTY: Cell = [0, 0];
const PLANT: Cell = [2, 4];
const STATUE: Cell = [3, 2];

/** De plaatsingen als gewoon object, om ze te vergelijken. */
function placed(state: PlayState): Record<string, Cell> {
  return Object.fromEntries(state.placements);
}

/** De doorgestreepte cellen als gesorteerde lijst sleutels ("r,c"), om ze te vergelijken. */
function crossed(state: PlayState): string[] {
  return [...state.crossed].sort();
}

/** Kiest een persoon en zet hem op een cel. */
function place(puzzle: Puzzle, state: PlayState, name: string, cell: Cell): PlayState {
  return clickCell(puzzle, togglePerson(puzzle, state, name), cell);
}

/** Bevriest een waarde diep, zodat elke poging tot wijzigen een fout geeft. */
function deepFreeze<T>(value: T): T {
  if (typeof value === "object" && value !== null && !Object.isFrozen(value)) {
    Object.freeze(value);
    for (const child of Object.values(value)) deepFreeze(child);
  }
  return value;
}

// --- Begin ---------------------------------------------------------------------------------

test("UI-SELECT: aan het begin is niemand gekozen, staat niemand op het bord, is niets doorgestreept of afgevinkt en is er geen melding en geen aankondiging", () => {
  const state = initialPlayState();
  assert.equal(state.selected, null);
  assert.deepEqual(placed(state), {});
  assert.deepEqual(crossed(state), []);
  assert.deepEqual([...state.ticked], []);
  assert.equal(state.message, null);
  assert.equal(state.announcement, null);
});

// --- UI-SELECT -----------------------------------------------------------------------------

test("UI-SELECT: een klik op Femke kiest Femke", () => {
  const state = togglePerson(feest(), initialPlayState(), "Femke");
  assert.equal(state.selected, "Femke");
});

test("UI-SELECT: een klik op Koen terwijl Femke gekozen is, kiest Koen: er is hoogstens één persoon gekozen", () => {
  const puzzle = feest();
  const state = togglePerson(puzzle, togglePerson(puzzle, initialPlayState(), "Femke"), "Koen");
  assert.equal(state.selected, "Koen");
});

test("UI-SELECT: nog een klik op de gekozen persoon heft de keuze op", () => {
  const puzzle = feest();
  const state = togglePerson(puzzle, togglePerson(puzzle, initialPlayState(), "Koen"), "Koen");
  assert.equal(state.selected, null);
});

test("UI-SELECT: kiezen zet niemand op het bord en haalt niemand weg", () => {
  const puzzle = feest();
  const before = place(puzzle, initialPlayState(), "Femke", STOOL);
  const after = togglePerson(puzzle, before, "Koen");
  assert.deepEqual(placed(after), { Femke: STOOL });
});

test("UI-SELECT: ook het slachtoffer en een persoon die al op het bord staat zijn te kiezen", () => {
  const puzzle = feest();
  assert.equal(togglePerson(puzzle, initialPlayState(), "Eva").selected, "Eva");
  const state = togglePerson(puzzle, place(puzzle, initialPlayState(), "Femke", STOOL), "Femke");
  assert.equal(state.selected, "Femke");
  assert.deepEqual(placed(state), { Femke: STOOL });
});

// --- UI-PLACE ------------------------------------------------------------------------------

test("UI-PLACE: een gekozen persoon komt op een cel met een bezetbaar object (kruk), en daarna is niemand gekozen (R-OBJ-2)", () => {
  const state = place(feest(), initialPlayState(), "Femke", STOOL);
  assert.deepEqual(placed(state), { Femke: STOOL });
  assert.equal(state.selected, null);
});

test("UI-PLACE: een gekozen persoon komt op een cel zonder object (R-OBJ-2)", () => {
  const state = place(feest(), initialPlayState(), "Femke", EMPTY);
  assert.deepEqual(placed(state), { Femke: EMPTY });
  assert.equal(state.selected, null);
});

test("UI-PLACE: een geplaatste persoon die opnieuw gekozen is, verhuist naar de nieuwe cel", () => {
  const puzzle = feest();
  const state = place(puzzle, place(puzzle, initialPlayState(), "Femke", STOOL), "Femke", EMPTY);
  assert.deepEqual(placed(state), { Femke: EMPTY });
  assert.equal(state.selected, null);
});

test("UI-PLACE: een ander op dezelfde cel zet de eerste van het bord (R-PLACE-3)", () => {
  const puzzle = feest();
  const state = place(puzzle, place(puzzle, initialPlayState(), "Femke", STOOL), "Koen", STOOL);
  assert.deepEqual(placed(state), { Koen: STOOL });
  assert.equal(state.selected, null);
});

test("UI-PLACE: twee personen staan na geen enkele reeks plaatsingen op dezelfde cel (R-PLACE-3)", () => {
  const puzzle = feest();
  let state = initialPlayState();
  const cells: Cell[] = [STOOL, EMPTY, STOOL, [5, 5], EMPTY, STOOL, [5, 5]];
  puzzle.persons.forEach((person, index) => {
    state = place(puzzle, state, person.name, cells[index % cells.length] ?? EMPTY);
    const keys = [...state.placements.values()].map(([row, col]) => `${row},${col}`);
    assert.equal(new Set(keys).size, keys.length, "twee personen op één cel");
  });
});

test("UI-PLACE: een persoon in een rij of kolom zetten waar al iemand staat mag (UI-DIM: de controle keurt het later af)", () => {
  const puzzle = feest();
  const state = place(puzzle, place(puzzle, initialPlayState(), "Femke", [0, 0]), "Koen", [0, 2]);
  assert.deepEqual(placed(state), { Femke: [0, 0], Koen: [0, 2] });
});

test("UI-PLACE: de gekozen persoon opnieuw op zijn eigen cel zetten laat hem staan en heft de keuze op", () => {
  const puzzle = feest();
  const state = place(puzzle, place(puzzle, initialPlayState(), "Femke", STOOL), "Femke", STOOL);
  assert.deepEqual(placed(state), { Femke: STOOL });
  assert.equal(state.selected, null);
});

test("UI-PLACE: zonder keuze pakt een klik op een cel met een persoon die persoon op: hij gaat van het bord en is gekozen", () => {
  const puzzle = feest();
  const state = clickCell(puzzle, place(puzzle, initialPlayState(), "Femke", STOOL), STOOL);
  assert.deepEqual(placed(state), {});
  assert.equal(state.selected, "Femke");
});

test("UI-PLACE: oppakken laat de anderen op het bord staan", () => {
  const puzzle = feest();
  const both = place(puzzle, place(puzzle, initialPlayState(), "Femke", STOOL), "Koen", EMPTY);
  const state = clickCell(puzzle, both, STOOL);
  assert.deepEqual(placed(state), { Koen: EMPTY });
  assert.equal(state.selected, "Femke");
});

// --- UI-CROSS ------------------------------------------------------------------------------

test("UI-CROSS: zonder keuze zet een klik op een vrije cel een doorstreping aan, en nog een klik zet haar weer uit", () => {
  const puzzle = landhuis();
  const on = clickCell(puzzle, initialPlayState(), [0, 0]);
  assert.deepEqual(crossed(on), ["0,0"]);
  assert.equal(on.selected, null);
  assert.deepEqual(placed(on), {});

  const off = clickCell(puzzle, on, [0, 0]);
  assert.deepEqual(crossed(off), []);
});

test("UI-CROSS: de sleutel van een doorgestreepte cel is cellKey: rij en kolom, 0-gebaseerd", () => {
  assert.equal(cellKey([3, 0]), "3,0");
  const state = clickCell(landhuis(), initialPlayState(), [3, 0]);
  assert.ok(state.crossed.has(cellKey([3, 0])));
});

test("UI-CROSS: elke vrije cel heeft haar eigen doorstreping: een tweede cel doorstrepen laat de eerste staan", () => {
  const puzzle = landhuis();
  let state = clickCell(puzzle, initialPlayState(), [0, 0]);
  state = clickCell(puzzle, state, [5, 5]);
  assert.deepEqual(crossed(state), ["0,0", "5,5"]);
  state = clickCell(puzzle, state, [0, 0]);
  assert.deepEqual(crossed(state), ["5,5"]);
});

test("UI-CROSS: een gedimde cel met een bezetbaar object is door te strepen: met Sophie op [1, 2] de andere cel van haar bank, [1, 1] (UI-DIM)", () => {
  const puzzle = landhuis();
  const sophie = place(puzzle, initialPlayState(), "Sophie", [1, 2]);
  const state = clickCell(puzzle, sophie, [1, 1]);
  assert.deepEqual(crossed(state), ["1,1"]);
  assert.deepEqual(placed(state), { Sophie: [1, 2] });
  assert.equal(state.selected, null);
});

test("UI-CROSS: een cel met een blokkerend object is nooit door te strepen: de tafel op [0, 4] blijft vrij van strepen en de pagina meldt het (UI-BLOCKED-CLICK)", () => {
  const puzzle = landhuis();
  const state = clickCell(puzzle, initialPlayState(), [0, 4]);
  assert.deepEqual(crossed(state), []);
  assert.equal(state.message, MESSAGE_BLOCKED);
  // Ook een tweede klik en een klik met een gekozen persoon strepen niets door.
  assert.deepEqual(crossed(clickCell(puzzle, state, [0, 4])), []);
  assert.deepEqual(crossed(clickCell(puzzle, togglePerson(puzzle, state, "Henk"), [0, 4])), []);
});

test("UI-CROSS: een cel met een persoon wordt niet doorgestreept maar opgepakt (UI-PLACE)", () => {
  const puzzle = landhuis();
  const sophie = place(puzzle, initialPlayState(), "Sophie", [1, 2]);
  const state = clickCell(puzzle, sophie, [1, 2]);
  assert.deepEqual(crossed(state), []);
  assert.equal(state.selected, "Sophie");
  assert.deepEqual(placed(state), {});
});

test("UI-CROSS: met een gekozen persoon streept een klik op een vrije cel niets door: de persoon komt er te staan (UI-PLACE)", () => {
  const puzzle = landhuis();
  const state = place(puzzle, initialPlayState(), "Henk", [0, 0]);
  assert.deepEqual(crossed(state), []);
  assert.deepEqual(placed(state), { Henk: [0, 0] });
});

test("UI-CROSS: doorstrepen en weer vrijgeven worden alleen voor een schermlezer aangekondigd, met de cel volgens UI-COORD, zonder zichtbare melding (UI-KEYS)", () => {
  const puzzle = landhuis();
  const on = clickCell(puzzle, initialPlayState(), [3, 0]);
  assert.equal(on.announcement, "Rij 4, kolom 1 is doorgestreept.");
  assert.equal(on.message, null);
  const off = clickCell(puzzle, on, [3, 0]);
  assert.equal(off.announcement, "Rij 4, kolom 1 is niet meer doorgestreept.");
  assert.equal(off.message, null);
});

test("UI-CROSS: doorstrepen haalt een eerdere zichtbare melding weg, net als elke andere stap", () => {
  const puzzle = landhuis();
  const refused = clickCell(puzzle, initialPlayState(), [0, 4]);
  assert.equal(refused.message, MESSAGE_BLOCKED);
  assert.equal(clickCell(puzzle, refused, [0, 0]).message, null);
});

test("UI-CROSS: kiezen, de keuze opheffen en een persoon elders plaatsen of oppakken laten de doorstrepingen staan", () => {
  const puzzle = landhuis();
  let state = clickCell(puzzle, initialPlayState(), [0, 0]);
  state = togglePerson(puzzle, state, "Henk");
  assert.deepEqual(crossed(state), ["0,0"]);
  state = togglePerson(puzzle, state, "Henk");
  assert.deepEqual(crossed(state), ["0,0"]);
  state = place(puzzle, state, "Henk", [0, 5]);
  assert.deepEqual(crossed(state), ["0,0"]);
  state = clickCell(puzzle, state, [0, 5]);
  assert.equal(state.selected, "Henk");
  assert.deepEqual(crossed(state), ["0,0"]);
});

test("UI-PLACE: plaatsen op een doorgestreepte cel haalt de streep weg: Henk staat op [0, 0] en [0, 0] is niet doorgestreept", () => {
  const puzzle = landhuis();
  let state = clickCell(puzzle, initialPlayState(), [0, 0]);
  state = clickCell(puzzle, state, [5, 5]);
  state = place(puzzle, state, "Henk", [0, 0]);
  assert.deepEqual(placed(state), { Henk: [0, 0] });
  // Alleen de streep op die cel verdwijnt.
  assert.deepEqual(crossed(state), ["5,5"]);
});

test("UI-PLACE: na oppakken van een persoon die op een doorgestreepte cel was gezet, is die cel vrij en niet doorgestreept", () => {
  const puzzle = landhuis();
  let state = clickCell(puzzle, initialPlayState(), [0, 0]);
  state = place(puzzle, state, "Henk", [0, 0]);
  state = clickCell(puzzle, state, [0, 0]);
  assert.equal(state.selected, "Henk");
  assert.deepEqual(crossed(state), []);
});

test("UI-CROSS: een doorgestreepte cel is altijd een vrije cel: na een reeks klikken staat op geen doorgestreepte cel een persoon of een blokkerend object", () => {
  const puzzle = landhuis();
  let state = initialPlayState();
  const cells: Cell[] = [[0, 0], [0, 4], [1, 1], [1, 2], [5, 3], [0, 0], [2, 2], [1, 1], [4, 1]];
  for (const [index, cell] of cells.entries()) {
    if (index % 3 === 1) state = togglePerson(puzzle, state, puzzle.persons[index % puzzle.persons.length]?.name ?? "");
    state = clickCell(puzzle, state, cell);
    const occupied = new Set([...state.placements.values()].map(cellKey));
    for (const key of state.crossed) {
      assert.equal(occupied.has(key), false, `stap ${index}: op ${key} staat iemand`);
      assert.ok(key !== "0,4" && key !== "5,3", `stap ${index}: ${key} is een tafel`);
    }
  }
});

// --- UI-TICK -------------------------------------------------------------------------------

test("UI-TICK: een clue van een persoon afvinken en weer uitvinken: de sleutel is clueKey van de persoon en de plaats in zijn clues", () => {
  const puzzle = landhuis();
  const on = tickClue(puzzle, initialPlayState(), "Lucas", 0, true);
  assert.deepEqual([...on.ticked], [clueKey("Lucas", 0)]);
  const off = tickClue(puzzle, on, "Lucas", 0, false);
  assert.deepEqual([...off.ticked], []);
});

test("UI-TICK: ook de moordregel van het slachtoffer en elke globale clue zijn af te vinken, los van elkaar", () => {
  const puzzle = landhuis();
  let state = tickClue(puzzle, initialPlayState(), "Lotte", 0, true);
  state = tickClue(puzzle, state, null, 1, true);
  assert.deepEqual([...state.ticked].sort(), [clueKey("Lotte", 0), clueKey(null, 1)].sort());
  assert.equal(state.ticked.has(clueKey(null, 0)), false);
  state = tickClue(puzzle, state, null, 0, true);
  state = tickClue(puzzle, state, "Lotte", 0, false);
  assert.deepEqual([...state.ticked].sort(), [clueKey(null, 0), clueKey(null, 1)].sort());
});

test("UI-TICK: de sleutels van twee verschillende clues zijn verschillend, ook tussen een persoon en de globale clues", () => {
  const keys = [clueKey("Lucas", 0), clueKey("Lucas", 1), clueKey("Lotte", 0), clueKey(null, 0), clueKey(null, 1), clueKey("null", 0)];
  assert.equal(new Set(keys).size, keys.length);
});

test("UI-TICK: een clue die al is afgevinkt nog eens afvinken, of een niet afgevinkte uitvinken, verandert de vinkjes niet", () => {
  const puzzle = landhuis();
  const on = tickClue(puzzle, initialPlayState(), "Lucas", 0, true);
  assert.deepEqual([...tickClue(puzzle, on, "Lucas", 0, true).ticked], [clueKey("Lucas", 0)]);
  assert.deepEqual([...tickClue(puzzle, initialPlayState(), "Lucas", 0, false).ticked], []);
});

test("UI-TICK: afvinken raakt de keuze, de plaatsingen en de doorstrepingen niet, en kiezen, plaatsen, oppakken en doorstrepen laten de vinkjes staan", () => {
  const puzzle = landhuis();
  let state = place(puzzle, initialPlayState(), "Sophie", [1, 2]);
  state = clickCell(puzzle, state, [0, 0]);
  state = togglePerson(puzzle, state, "Henk");
  const ticked = tickClue(puzzle, state, "Lucas", 0, true);
  assert.equal(ticked.selected, "Henk");
  assert.deepEqual(placed(ticked), { Sophie: [1, 2] });
  assert.deepEqual(crossed(ticked), ["0,0"]);

  let later = clickCell(puzzle, ticked, [0, 5]);
  later = clickCell(puzzle, later, [5, 5]);
  later = clickCell(puzzle, later, [1, 2]);
  later = clickCell(puzzle, later, [0, 4]);
  assert.deepEqual([...later.ticked], [clueKey("Lucas", 0)]);
});

test("UI-TICK: afvinken laat een melding staan: de zichtbare melding van een weigering blijft bij aanvinken en bij uitvinken, van een clue van een persoon en van een globale clue", () => {
  // Besluit van de product owner bij PR #90: vinkjes zijn notities naast het bord.
  const puzzle = landhuis();
  const refused = clickCell(puzzle, togglePerson(puzzle, initialPlayState(), "Henk"), [0, 4]);
  assert.equal(refused.message, MESSAGE_BLOCKED);

  const on = tickClue(puzzle, refused, "Lucas", 0, true);
  assert.equal(on.message, MESSAGE_BLOCKED);
  assert.deepEqual([...on.ticked], [clueKey("Lucas", 0)]);
  const off = tickClue(puzzle, on, "Lucas", 0, false);
  assert.equal(off.message, MESSAGE_BLOCKED);
  assert.deepEqual([...off.ticked], []);
  assert.equal(tickClue(puzzle, refused, null, 0, true).message, MESSAGE_BLOCKED);
  // De keuze van de weigering staat er ook nog (UI-BLOCKED-CLICK).
  assert.equal(on.selected, "Henk");
});

test("UI-TICK: na afvinken haalt de volgende stap de melding wel weg, en dismissMessage ook: de vinkjes blijven dan staan", () => {
  const puzzle = landhuis();
  const refused = clickCell(puzzle, togglePerson(puzzle, initialPlayState(), "Henk"), [0, 4]);
  const ticked = tickClue(puzzle, refused, "Lucas", 0, true);
  assert.equal(ticked.message, MESSAGE_BLOCKED);

  for (const [step, next] of [
    ["de keuze opheffen", togglePerson(puzzle, ticked, "Henk")],
    ["plaatsen", clickCell(puzzle, ticked, [0, 5])],
    ["wissen", clearBoard(ticked)],
    ["de vaste duur", dismissMessage(ticked)],
  ] as const) {
    assert.equal(next.message, null, step);
    assert.deepEqual([...next.ticked], [clueKey("Lucas", 0)], step);
  }
});

test("UI-TICK: afvinken geeft zelf geen zichtbare melding en geen aankondiging: het vakje zelf zegt of het aan staat", () => {
  const puzzle = landhuis();
  const state = tickClue(puzzle, initialPlayState(), "Lucas", 0, true);
  assert.equal(state.message, null);
  assert.equal(state.announcement, null);
  // Na een weigering komt er ook geen aankondiging bij: alleen de melding staat er nog.
  const refused = clickCell(puzzle, initialPlayState(), [0, 4]);
  assert.equal(tickClue(puzzle, refused, "Lucas", 0, true).announcement, null);
});

test("UI-TICK: afvinken laat ook de aankondiging van een eerdere stap ongemoeid: er komt geen nieuwe en de oude verdwijnt niet", () => {
  const puzzle = landhuis();
  const placedState = place(puzzle, initialPlayState(), "Sophie", [1, 2]);
  assert.ok(placedState.announcement?.includes("Sophie"), placedState.announcement ?? "geen aankondiging");

  const ticked = tickClue(puzzle, placedState, "Lucas", 0, true);
  assert.equal(ticked.announcement, placedState.announcement);
  assert.equal(ticked.message, null);
});

test("UI-TICK: een clue die de puzzel niet heeft is niet af te vinken: een onbekende persoon of een plaats buiten zijn clues geeft een fout", () => {
  const puzzle = landhuis();
  assert.throws(() => tickClue(puzzle, initialPlayState(), "Onbekend", 0, true), /Onbekend/);
  for (const index of [-1, 1, 0.5, Number.NaN]) {
    assert.throws(() => tickClue(puzzle, initialPlayState(), "Lucas", index, true), /Lucas/);
  }
  for (const index of [-1, 2, 0.5]) {
    assert.throws(() => tickClue(puzzle, initialPlayState(), null, index, true), /globale clue/);
  }
  // Een puzzel zonder globale clues heeft er geen om af te vinken.
  assert.throws(() => tickClue({ ...puzzle, globalClues: [] }, initialPlayState(), null, 0, true), /globale clue/);
});

// --- UI-CLEAR ------------------------------------------------------------------------------

test("UI-CLEAR: wissen haalt alle personen, alle doorstrepingen, de keuze en de melding weg, en laat de vinkjes staan", () => {
  const puzzle = landhuis();
  let state = place(puzzle, initialPlayState(), "Sophie", [1, 2]);
  state = place(puzzle, state, "Julia", [2, 3]);
  state = place(puzzle, state, "Lotte", [3, 0]);
  state = clickCell(puzzle, state, [0, 0]);
  state = clickCell(puzzle, state, [5, 5]);
  state = tickClue(puzzle, state, "Lucas", 0, true);
  state = togglePerson(puzzle, state, "Henk");
  state = clickCell(puzzle, state, [0, 4]);
  // Vooraf: drie personen, twee strepen, Henk gekozen, een melding en één vinkje.
  assert.equal(state.placements.size, 3);
  assert.deepEqual(crossed(state), ["0,0", "5,5"]);
  assert.equal(state.selected, "Henk");
  assert.equal(state.message, MESSAGE_BLOCKED);

  const cleared = clearBoard(state);
  assert.deepEqual(placed(cleared), {});
  assert.deepEqual(crossed(cleared), []);
  assert.equal(cleared.selected, null);
  assert.equal(cleared.message, null);
  assert.deepEqual([...cleared.ticked], [clueKey("Lucas", 0)]);
});

test('UI-CLEAR: wissen wordt alleen voor een schermlezer aangekondigd: "Het bord is gewist." (UI-KEYS)', () => {
  assert.equal(ANNOUNCEMENT_BOARD_CLEARED, "Het bord is gewist.");
  const puzzle = landhuis();
  const cleared = clearBoard(place(puzzle, initialPlayState(), "Sophie", [1, 2]));
  assert.equal(cleared.announcement, ANNOUNCEMENT_BOARD_CLEARED);
  assert.equal(cleared.message, null);
});

test("UI-CLEAR: na wissen is het bord weer gewoon te bespelen: plaatsen en doorstrepen werken", () => {
  const puzzle = landhuis();
  let state = clearBoard(place(puzzle, initialPlayState(), "Sophie", [1, 2]));
  state = place(puzzle, state, "Henk", [0, 5]);
  state = clickCell(puzzle, state, [0, 0]);
  assert.deepEqual(placed(state), { Henk: [0, 5] });
  assert.deepEqual(crossed(state), ["0,0"]);
});

// --- UI-BLOCKED-CLICK ----------------------------------------------------------------------

test('UI-BLOCKED-CLICK: de melding is letterlijk "Op dit object kan niemand staan."', () => {
  assert.equal(MESSAGE_BLOCKED, "Op dit object kan niemand staan.");
});

test("UI-BLOCKED-CLICK: een cel met een blokkerend object (plant) weigert een gekozen persoon: hij staat nergens, blijft gekozen en de pagina meldt het (R-OBJ-1)", () => {
  const puzzle = feest();
  const state = clickCell(puzzle, togglePerson(puzzle, initialPlayState(), "Femke"), PLANT);
  assert.deepEqual(placed(state), {});
  assert.equal(state.selected, "Femke");
  assert.equal(state.message, "Op dit object kan niemand staan.");
  // De melding is zichtbaar en staat in de statusregio; een aparte aankondiging is er niet.
  assert.equal(state.announcement, null);
});

test("UI-BLOCKED-CLICK: een gekozen persoon die al op het bord staat, blijft bij een klik op een blokkerende cel staan waar hij stond", () => {
  const puzzle = feest();
  const chosen = togglePerson(puzzle, place(puzzle, initialPlayState(), "Femke", STOOL), "Femke");
  const state = clickCell(puzzle, chosen, STATUE);
  assert.deepEqual(placed(state), { Femke: STOOL });
  assert.equal(state.selected, "Femke");
  assert.equal(state.message, "Op dit object kan niemand staan.");
});

test("UI-BLOCKED-CLICK: zonder keuze verandert een klik op een blokkerende cel (standbeeld) niets, en meldt de pagina het", () => {
  const state = clickCell(feest(), initialPlayState(), STATUE);
  assert.deepEqual(placed(state), {});
  assert.equal(state.selected, null);
  assert.equal(state.message, "Op dit object kan niemand staan.");
});

test("UI-BLOCKED-CLICK: elke cel van een blokkerend object van meer cellen weigert (de tafel op [1, 3] en [1, 4])", () => {
  const puzzle = feest();
  for (const cell of [[1, 3], [1, 4]] as Cell[]) {
    const state = clickCell(puzzle, togglePerson(puzzle, initialPlayState(), "Koen"), cell);
    assert.deepEqual(placed(state), {});
    assert.equal(state.selected, "Koen");
    assert.equal(state.message, MESSAGE_BLOCKED);
  }
});

test("UI-BLOCKED-CLICK: de melding verdwijnt bij de volgende stap die iets doet: kiezen, plaatsen en oppakken laten geen zichtbare melding achter", () => {
  const puzzle = feest();
  const blocked = clickCell(puzzle, togglePerson(puzzle, initialPlayState(), "Femke"), PLANT);
  assert.equal(togglePerson(puzzle, blocked, "Koen").message, null);
  const placedState = clickCell(puzzle, blocked, STOOL);
  assert.equal(placedState.message, null);
  // Oppakken na een weigering zonder keuze.
  const refused = clickCell(puzzle, placedState, PLANT);
  assert.equal(refused.message, MESSAGE_BLOCKED);
  assert.equal(clickCell(puzzle, refused, STOOL).message, null);
});

test("UI-BLOCKED-CLICK: een weigering haalt de aankondiging van een eerdere plaatsing weg: de schermlezer hoort alleen de melding", () => {
  const puzzle = feest();
  const placedState = place(puzzle, initialPlayState(), "Femke", STOOL);
  assert.notEqual(placedState.announcement, null);
  const refused = clickCell(puzzle, placedState, PLANT);
  assert.equal(refused.message, MESSAGE_BLOCKED);
  assert.equal(refused.announcement, null);
});

// --- De zichtbare melding verdwijnt vanzelf (besluit van de product owner bij PR #88) ----------

test("UI-BLOCKED-CLICK: dismissMessage haalt de zichtbare melding weg en laat de keuze, de plaatsingen en de aankondiging staan", () => {
  const puzzle = feest();
  const chosen = togglePerson(puzzle, place(puzzle, initialPlayState(), "Koen", EMPTY), "Femke");
  const refused = clickCell(puzzle, chosen, PLANT);
  assert.equal(refused.message, MESSAGE_BLOCKED);

  const dismissed = dismissMessage(refused);
  assert.equal(dismissed.message, null);
  assert.equal(dismissed.selected, "Femke");
  assert.deepEqual(placed(dismissed), { Koen: EMPTY });
  assert.equal(dismissed.announcement, refused.announcement);
  // De vorige toestand is niet meeveranderd.
  assert.equal(refused.message, MESSAGE_BLOCKED);
});

test("UI-BLOCKED-CLICK: dismissMessage zonder zichtbare melding geeft dezelfde toestand terug, met de aankondiging van de plaatsing er nog in", () => {
  const puzzle = feest();
  const start = initialPlayState();
  assert.equal(dismissMessage(start), start);
  const placedState = place(puzzle, start, "Femke", STOOL);
  assert.equal(dismissMessage(placedState), placedState);
  assert.ok(dismissMessage(placedState).announcement?.includes("Femke"));
});

test("UI-BLOCKED-CLICK: een zichtbare melding blijft een paar seconden staan: de vaste duur is 5 seconden", () => {
  assert.equal(MESSAGE_DURATION_MS, 5000);
});

// --- UI-KEYS: de aankondiging voor de live-regio, alleen voor schermlezers --------------------

test("UI-KEYS: een plaatsing meldt de persoon en de cel volgens UI-COORD: Femke op [1, 1] is Rij 2, kolom 2", () => {
  const state = place(feest(), initialPlayState(), "Femke", STOOL);
  assert.ok(state.announcement?.includes("Femke"), state.announcement ?? "geen aankondiging");
  assert.ok(state.announcement?.includes("Rij 2, kolom 2"), state.announcement ?? "geen aankondiging");
});

test("UI-KEYS: plaatsen, verplaatsen, verdringen en oppakken worden aangekondigd maar geven geen zichtbare melding", () => {
  const puzzle = feest();
  const placedState = place(puzzle, initialPlayState(), "Femke", STOOL);
  const moved = place(puzzle, placedState, "Femke", EMPTY);
  const displaced = place(puzzle, moved, "Koen", EMPTY);
  const pickedUp = clickCell(puzzle, displaced, EMPTY);
  for (const [step, state] of Object.entries({ plaatsen: placedState, verplaatsen: moved, verdringen: displaced, oppakken: pickedUp })) {
    assert.equal(state.message, null, step);
    assert.ok(state.announcement !== null && state.announcement.length > 0, step);
  }
  assert.ok(moved.announcement?.includes("Femke") && moved.announcement.includes("Rij 1, kolom 1"), moved.announcement ?? "");
});

test("UI-KEYS: een persoon kiezen of de keuze opheffen haalt de aankondiging van de vorige stap weg", () => {
  const puzzle = feest();
  const placedState = place(puzzle, initialPlayState(), "Femke", STOOL);
  const chosen = togglePerson(puzzle, placedState, "Koen");
  assert.equal(chosen.announcement, null);
  assert.equal(togglePerson(puzzle, chosen, "Koen").announcement, null);
});

test("UI-KEYS: een plaatsing die een ander van het bord zet, meldt beide personen", () => {
  const puzzle = feest();
  const state = place(puzzle, place(puzzle, initialPlayState(), "Femke", STOOL), "Koen", STOOL);
  for (const text of ["Koen", "Rij 2, kolom 2", "Femke"]) {
    assert.ok(state.announcement?.includes(text), `${text} ontbreekt in: ${state.announcement}`);
  }
});

test("UI-KEYS: oppakken meldt de persoon en de cel waar hij stond", () => {
  const puzzle = feest();
  const state = clickCell(puzzle, place(puzzle, initialPlayState(), "Femke", [3, 0]), [3, 0]);
  assert.ok(state.announcement?.includes("Femke"), state.announcement ?? "geen aankondiging");
  assert.ok(state.announcement?.includes("Rij 4, kolom 1"), state.announcement ?? "geen aankondiging");
});

// --- UI-PREVIEW: "Toon oplossing" ------------------------------------------------------------

test('UI-PREVIEW: "Toon oplossing" zet alle personen op hun cel uit de oplossing, ook wie ergens anders stond of gekozen was', () => {
  const puzzle = feest();
  const before = togglePerson(puzzle, place(puzzle, initialPlayState(), "Femke", EMPTY), "Koen");
  assert.deepEqual(placed(before), { Femke: EMPTY });
  const state = showSolution(puzzle, before, feestSolution());
  assert.deepEqual(placed(state), {
    Koen: [0, 3],
    Femke: [1, 1],
    Tess: [2, 5],
    Eva: [3, 0],
    Ruben: [4, 4],
    Joost: [5, 2],
  });
});

test('UI-PREVIEW: na "Toon oplossing" is niemand gekozen, zoals na plaatsen met UI-PLACE', () => {
  const puzzle = feest();
  assert.equal(showSolution(puzzle, togglePerson(puzzle, initialPlayState(), "Koen"), feestSolution()).selected, null);
});

test('UI-PREVIEW: "Toon oplossing" wordt aangekondigd zoals een plaatsing (UI-KEYS): alleen voor schermlezers, zonder zichtbare melding', () => {
  const state = showSolution(feest(), initialPlayState(), feestSolution());
  assert.equal(state.announcement, ANNOUNCEMENT_SOLUTION_SHOWN);
  assert.equal(ANNOUNCEMENT_SOLUTION_SHOWN, "De oplossing staat op het bord.");
  assert.equal(state.message, null);
});

test('UI-PREVIEW: "Toon oplossing" zet alleen personen van de puzzel neer, en faalt als de oplossing iemand mist', () => {
  const puzzle = feest();
  const solution = feestSolution();
  const extra: Solution = { ...solution, placements: { ...solution.placements, Onbekend: [5, 5] } };
  assert.deepEqual(Object.keys(placed(showSolution(puzzle, initialPlayState(), extra))).sort(), ["Eva", "Femke", "Joost", "Koen", "Ruben", "Tess"]);

  const { Koen: _koen, ...rest } = solution.placements;
  assert.throws(() => showSolution(puzzle, initialPlayState(), { ...solution, placements: rest }), /Koen/);
});

test('UI-PREVIEW: "Toon oplossing" haalt de doorstreping weg op elke cel waar nu een persoon staat, zoals plaatsen met UI-PLACE, en laat de andere strepen en de vinkjes staan', () => {
  const puzzle = feest();
  let state = clickCell(puzzle, initialPlayState(), STOOL);
  state = clickCell(puzzle, state, [0, 3]);
  state = clickCell(puzzle, state, EMPTY);
  state = tickClue(puzzle, state, "Femke", 0, true);
  assert.deepEqual(crossed(state), ["0,0", "0,3", "1,1"]);

  // In de oplossing staat Femke op [1, 1] en Koen op [0, 3]; op [0, 0] staat niemand.
  const shown = showSolution(puzzle, state, feestSolution());
  assert.deepEqual(crossed(shown), ["0,0"]);
  assert.deepEqual([...shown.ticked], [clueKey("Femke", 0)]);
});

// --- ALG -------------------------------------------------------------------------------------

test("ALG: de speltoestand wijzigt de puzzel niet: na kiezen, plaatsen, verplaatsen, oppakken, doorstrepen, afvinken, wissen en de oplossing tonen is hij diepgelijk aan ervoor", () => {
  const puzzle = feest();
  const solution = feestSolution();
  const puzzleBefore = structuredClone(puzzle);
  const solutionBefore = structuredClone(solution);

  let state = initialPlayState();
  state = togglePerson(puzzle, state, "Femke");
  state = clickCell(puzzle, state, STOOL);
  state = togglePerson(puzzle, state, "Femke");
  state = clickCell(puzzle, state, EMPTY);
  state = clickCell(puzzle, state, EMPTY);
  state = clickCell(puzzle, state, PLANT);
  state = clickCell(puzzle, state, STOOL);
  state = place(puzzle, state, "Koen", STOOL);
  state = clickCell(puzzle, state, EMPTY);
  state = tickClue(puzzle, state, "Femke", 0, true);
  state = clearBoard(state);
  state = clickCell(puzzle, state, EMPTY);
  state = showSolution(puzzle, state, solution);

  assert.deepEqual(puzzle, puzzleBefore);
  assert.deepEqual(solution, solutionBefore);
});

test("ALG: elke stap werkt ook op een diep bevroren puzzel, oplossing en toestand, en geeft een nieuwe toestand terug", () => {
  // `Object.freeze` op de toestand bevriest de Map en de Sets erin niet: dat een stap ze niet
  // wijzigt, blijkt uit de controles onderaan.
  const puzzle = deepFreeze(feest());
  const solution = deepFreeze(feestSolution());
  const freeze = (state: PlayState): PlayState => {
    Object.freeze(state);
    return state;
  };

  const start = freeze(initialPlayState());
  const chosen = freeze(togglePerson(puzzle, start, "Femke"));
  const placedState = freeze(clickCell(puzzle, chosen, STOOL));
  const pickedUp = freeze(clickCell(puzzle, placedState, STOOL));
  const crossedState = freeze(clickCell(puzzle, togglePerson(puzzle, pickedUp, "Femke"), EMPTY));
  const tickedState = freeze(tickClue(puzzle, crossedState, "Femke", 0, true));
  const cleared = freeze(clearBoard(tickedState));
  const shown = showSolution(puzzle, tickedState, solution);

  // De eerdere toestanden zijn niet meeveranderd.
  assert.equal(start.selected, null);
  assert.deepEqual(placed(start), {});
  assert.equal(chosen.selected, "Femke");
  assert.deepEqual(placed(chosen), {});
  assert.deepEqual(placed(placedState), { Femke: STOOL });
  assert.deepEqual(placed(pickedUp), {});
  assert.deepEqual(crossed(pickedUp), []);
  assert.deepEqual(crossed(crossedState), [cellKey(EMPTY)]);
  assert.deepEqual([...crossedState.ticked], []);
  assert.deepEqual([...tickedState.ticked], [clueKey("Femke", 0)]);
  assert.deepEqual(crossed(tickedState), [cellKey(EMPTY)]);
  assert.deepEqual(crossed(cleared), []);
  assert.equal(Object.keys(placed(shown)).length, 6);
});

test("ALG: een plaatsing bewaart een eigen kopie van de cel: de cel van de aanroeper achteraf wijzigen verandert de toestand niet", () => {
  const puzzle = feest();
  const cell: Cell = [1, 1];
  const state = place(puzzle, initialPlayState(), "Femke", cell);
  cell[0] = 4;
  assert.deepEqual(placed(state), { Femke: [1, 1] });
});

test("ALG: een onbekende persoon kiezen of een cel buiten het bord aanklikken geeft een fout en geen nieuwe toestand", () => {
  const puzzle = feest();
  assert.throws(() => togglePerson(puzzle, initialPlayState(), "Onbekend"), /Onbekend/);
  for (const cell of [[-1, 0], [0, 6], [6, 0], [0.5, 1], [Number.NaN, 0]] as Cell[]) {
    assert.throws(() => clickCell(puzzle, togglePerson(puzzle, initialPlayState(), "Femke"), cell), /buiten het bord/);
  }
});
