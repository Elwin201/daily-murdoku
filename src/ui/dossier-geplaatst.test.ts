import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { parsePuzzle, type Cell, type Puzzle } from "../model/puzzle.js";
import { parseSolution, type Solution } from "../model/solution.js";
import { renderDossier } from "./dossier.js";
import { checkSolution, clearBoard, clickCell, initialPlayState, restartPuzzle, showSolution, tickClue, togglePerson, type PlayState } from "./play-state.js";
import { restoreProgress, serializeProgress } from "./saved-progress.js";

/*
 * De afgevinkte kaart van een persoon die op het bord staat (spec UI-PLACED, besluit V89; story
 * #202). Hier staat bij welke stap het vinkje er is; hoe een afgevinkte kaart eruitziet, meet
 * e2e/geplaatst-afvinken.spec.ts in de browser.
 */

/** De tekst van een golden fixture. `tsc` kopieert geen JSON naar dist/, dus het pad loopt vanuit dist/ui/ terug naar src/. */
function fixtureText(file: string): string {
  return readFileSync(new URL(`../../src/fixtures/golden/${file}.json`, import.meta.url), "utf8");
}

function golden(name: string): Puzzle {
  const parsed = parsePuzzle(fixtureText(`${name}.puzzle`));
  assert.ok(parsed.ok, `golden fixture ${name} is niet in te lezen`);
  return parsed.value;
}

function goldenSolution(name: string): Solution {
  const parsed = parseSolution(fixtureText(`${name}.solution`));
  assert.ok(parsed.ok, `de oplossing van ${name} is niet in te lezen`);
  return parsed.value;
}

const LANDHUIS = golden("landhuis-6x6");
/** Een cel op de bank: daar staat Sophie in de oplossing van landhuis-6x6. */
const BANK: Cell = [1, 2];

function place(state: PlayState, name: string, cell: Cell, puzzle = LANDHUIS): PlayState {
  return clickCell(puzzle, togglePerson(puzzle, state, name), cell);
}

/** De kaart van elke persoon, op naam, zonder het blok "Algemeen". */
function cards(state: PlayState | undefined, puzzle = LANDHUIS): Map<string, string> {
  const list = /<ul class="person-cards">\n([\s\S]*?)\n<\/ul>\n(?:<div class="global-clues">|<\/section>)/.exec(renderDossier(puzzle, state))?.[1];
  assert.ok(list, "het dossier heeft geen lijst met kaarten");
  return new Map(list.split(/\n(?=<li class="person-card")/).map((card) => [/ data-person="([^"]*)"/.exec(card)?.[1] ?? "", card]));
}

function cardOf(state: PlayState | undefined, name: string, puzzle = LANDHUIS): string {
  const card = cards(state, puzzle).get(name);
  assert.ok(card, `geen kaart van ${name}`);
  return card;
}

const MARK = '<span class="placed-mark" aria-hidden="true"></span>';

/** Wie een afgevinkte kaart heeft, in de volgorde van de kaarten. */
function placed(state: PlayState | undefined, puzzle = LANDHUIS): string[] {
  return [...cards(state, puzzle)].filter(([, card]) => card.includes("placed-mark")).map(([name]) => name);
}

function statusOf(state: PlayState, name: string): string | undefined {
  return /<p class="person-status">([^<]*)<\/p>/.exec(cardOf(state, name))?.[1];
}

test("UI-PLACED: op een leeg bord is geen kaart afgevinkt, zonder toestand en met de begintoestand", () => {
  assert.deepEqual(placed(undefined), []);
  assert.deepEqual(placed(initialPlayState()), []);
});

test('UI-PLACED: Sophie op [1, 2] zetten vinkt alleen haar kaart af, met status "Rij 2, kolom 3" (UI-DOSSIER)', () => {
  const chosen = togglePerson(LANDHUIS, initialPlayState(), "Sophie");
  assert.deepEqual(placed(chosen), [], "kiezen alleen vinkt niet af");
  const state = clickCell(LANDHUIS, chosen, BANK);
  assert.deepEqual(placed(state), ["Sophie"]);
  assert.equal(statusOf(state, "Sophie"), "Rij 2, kolom 3");
});

test("UI-PLACED: verplaatsen houdt het vinkje, ook terwijl Sophie gekozen is; oppakken haalt het weg en dan is ze gekozen (UI-PLACE)", () => {
  const chosen = togglePerson(LANDHUIS, place(initialPlayState(), "Sophie", BANK), "Sophie");
  assert.deepEqual(placed(chosen), ["Sophie"]);
  const moved = clickCell(LANDHUIS, chosen, [2, 2]);
  assert.deepEqual(placed(moved), ["Sophie"]);
  assert.equal(statusOf(moved, "Sophie"), "Rij 3, kolom 3");

  const pickedUp = clickCell(LANDHUIS, moved, [2, 2]);
  assert.deepEqual(placed(pickedUp), []);
  assert.match(cardOf(pickedUp, "Sophie"), /aria-pressed="true"/);
});

test("UI-PLACED: verdringt Henk Sophie van [1, 2], dan heeft Henk het vinkje en Sophie niet (UI-PLACE)", () => {
  assert.deepEqual(placed(place(place(initialPlayState(), "Sophie", BANK), "Henk", BANK)), ["Henk"]);
});

test('UI-PLACED: "Wis het bord" en "Begin opnieuw (alleen preview)" halen elk vinkje weg (UI-CLEAR, UI-RESTART)', () => {
  const state = place(place(initialPlayState(), "Sophie", BANK), "Lotte", [5, 0]);
  assert.deepEqual(placed(state), ["Lotte", "Sophie"]);
  assert.deepEqual(placed(clearBoard(state)), []);
  assert.deepEqual(placed(restartPuzzle()), []);
});

test("UI-PLACED: na bewaren en teruglezen heeft alleen Sophie het vinkje (UI-SAVE)", () => {
  const saved = serializeProgress(LANDHUIS, place(initialPlayState(), "Sophie", BANK));
  assert.deepEqual(placed(restoreProgress(LANDHUIS, saved)), ["Sophie"]);
});

test('UI-PLACED: "Toon oplossing (alleen preview)" vinkt iedereen af, en dat blijft zo na "Opgelost" (UI-PREVIEW, UI-LOCK)', () => {
  const everyone = LANDHUIS.persons.map(({ name }) => name);
  const shown = showSolution(LANDHUIS, initialPlayState(), goldenSolution("landhuis-6x6"));
  assert.deepEqual(placed(shown), everyone);
  const solved = checkSolution(LANDHUIS, shown);
  assert.equal(solved.solved, true);
  assert.deepEqual(placed(solved), everyone);
});

test("UI-PLACED: het vinkje verklapt niets: Sophie op een foute cel geeft dezelfde kaart als op [1, 2], op de status na", () => {
  const withoutStatus = (state: PlayState): string => cardOf(state, "Sophie").replace(/<p class="person-status">[^<]*<\/p>/, "");
  const right = place(initialPlayState(), "Sophie", BANK);
  assert.deepEqual(goldenSolution("landhuis-6x6").placements.Sophie, BANK);
  for (const wrong of [[0, 0], [1, 1], [5, 5]] satisfies Cell[]) {
    assert.equal(withoutStatus(place(initialPlayState(), "Sophie", wrong)), withoutStatus(right), `[${wrong.join(", ")}]`);
  }
});

test("UI-PLACED: doorstrepen, een klik op een blokkerend object en een clue afvinken vinken niemand af (UI-CROSS, UI-BLOCKED-CLICK, UI-TICK)", () => {
  const crossed = clickCell(LANDHUIS, initialPlayState(), [1, 1]);
  assert.equal(crossed.crossed.size, 1);
  assert.deepEqual(placed(crossed), []);
  assert.deepEqual(placed(clickCell(LANDHUIS, togglePerson(LANDHUIS, initialPlayState(), "Sophie"), [0, 4])), []);
  assert.deepEqual(placed(tickClue(LANDHUIS, initialPlayState(), "Sophie", 0, true)), []);
});

test("UI-PLACED: het afvinken verandert op elke kaart alleen het vinkje in de knop en de status: tekening, lijst van het slachtoffer, namen, clues en volgorde blijven gelijk (UI-PORTRAIT)", () => {
  for (const name of ["landhuis-6x6", "feest-6x6", "atelier-6x6"]) {
    const puzzle = golden(name);
    const before = cards(undefined, puzzle);
    const after = cards(showSolution(puzzle, initialPlayState(), goldenSolution(name)), puzzle);
    assert.deepEqual([...after.keys()], [...before.keys()], name);
    for (const [person, card] of after) {
      // Het vinkje staat één keer in de knop, na de lijst met de tekening, en is leeg voor een schermlezer (UI-A11Y).
      assert.equal(card.split(MARK).length, 2, person);
      assert.ok(card.includes(`</svg></span>${MARK}</button>`), person);
      const stripped = card.replace(MARK, "").replace(/<p class="person-status">Rij \d, kolom \d<\/p>/, '<p class="person-status">Nog niet geplaatst</p>');
      assert.equal(stripped, before.get(person), person);
    }
  }
});
