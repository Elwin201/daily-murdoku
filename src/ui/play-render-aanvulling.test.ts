import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { parsePuzzle, type Cell, type Puzzle } from "../model/puzzle.js";
import { parseSolution } from "../model/solution.js";
import { renderBoard } from "./board.js";
import { renderDossier } from "./dossier.js";
import { clickCell, initialPlayState, showSolution, togglePerson, type PlayState } from "./play-state.js";

/*
 * Aanvulling op play-render.test.ts: bord en dossier samen, over alle golden fixtures
 * (UI-BOARD, UI-CHIP, UI-COORD, UI-DOSSIER, UI-SELECT, UI-PREVIEW).
 */

const GOLDEN_URL = new URL("../../src/fixtures/golden/", import.meta.url);
const GOLDEN_NAMES: readonly string[] = readdirSync(GOLDEN_URL)
  .filter((file) => file.endsWith(".puzzle.json"))
  .map((file) => file.slice(0, -".puzzle.json".length))
  .sort();

function golden(name: string): Puzzle {
  const parsed = parsePuzzle(readFileSync(new URL(`${name}.puzzle.json`, GOLDEN_URL), "utf8"));
  assert.ok(parsed.ok, `golden fixture ${name} is niet in te lezen`);
  return parsed.value;
}

function shownState(name: string): PlayState {
  const solution = parseSolution(readFileSync(new URL(`${name}.solution.json`, GOLDEN_URL), "utf8"));
  assert.ok(solution.ok);
  return showSolution(golden(name), initialPlayState(), solution.value);
}

function unescapeHtml(text: string): string {
  return text.replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&amp;/g, "&");
}

/** De toegankelijke naam van elke cel van het bord, in leesvolgorde, met haar coördinaat. */
function cellNames(html: string): Array<{ row: number; col: number; name: string; content: string }> {
  return [...html.matchAll(/<button type="button" class="cell[^"]*" data-row="(\d+)" data-col="(\d+)" aria-label="([^"]*)"[^>]*>([\s\S]*?)<\/button>/g)].map(
    (match) => ({ row: Number(match[1]), col: Number(match[2]), name: unescapeHtml(match[3] ?? ""), content: match[4] ?? "" }),
  );
}

/** Wat er in de fiches van een stuk HTML staat, in volgorde. */
function chipLabels(html: string): string[] {
  return [...html.matchAll(/<span class="chip[^"]*"[^>]*role="img" aria-label="[^"]*">([^<]*)<\/span>/g)].map((match) => unescapeHtml(match[1] ?? ""));
}

/** Het fiche van een persoon op zijn kaart in het dossier. */
function dossierChip(html: string, name: string): string {
  const card = html.split('<li class="person-card"').find((part) => part.startsWith(` data-person="${name}"`));
  assert.ok(card, `geen kaart voor ${name}`);
  const found = chipLabels(card);
  assert.equal(found.length, 1, `de kaart van ${name} heeft niet precies één fiche`);
  return found[0] ?? "";
}

function statuses(html: string): string[] {
  return [...html.matchAll(/<p class="person-status">([^<]*)<\/p>/g)].map((match) => unescapeHtml(match[1] ?? ""));
}

test('UI-DOSSIER: voor het plaatsen staat bij elke persoon van elke golden fixture "Nog niet geplaatst" en heeft het bord geen fiche', () => {
  for (const name of GOLDEN_NAMES) {
    const puzzle = golden(name);
    const state = initialPlayState();
    assert.deepEqual(statuses(renderDossier(puzzle, state)), puzzle.persons.map(() => "Nog niet geplaatst"), name);
    assert.deepEqual(chipLabels(renderBoard(puzzle, state)), [], name);
  }
});

test('UI-DOSSIER: na "Toon oplossing" toont elke kaart de cel van zijn persoon volgens UI-COORD, in de volgorde van de puzzel, en geen enkele nog "Nog niet geplaatst"', () => {
  for (const name of GOLDEN_NAMES) {
    const puzzle = golden(name);
    const state = shownState(name);
    const expected = puzzle.persons.map((person) => {
      const cell = state.placements.get(person.name);
      assert.ok(cell, `${name}: ${person.name} staat niet op het bord`);
      return `Rij ${cell[0] + 1}, kolom ${cell[1] + 1}`;
    });
    assert.deepEqual(statuses(renderDossier(puzzle, state)), expected, name);
  }
});

test("UI-CHIP: bord en dossier tonen voor elke persoon van elke golden fixture hetzelfde fiche, en het fiche staat op de cel van die persoon met zijn naam in de toegankelijke naam van de cel", () => {
  for (const name of GOLDEN_NAMES) {
    const puzzle = golden(name);
    const state = shownState(name);
    const board = renderBoard(puzzle, state);
    const dossier = renderDossier(puzzle, state);
    const cells = cellNames(board);
    assert.equal(cells.length, puzzle.size * puzzle.size, name);
    assert.equal(chipLabels(board).length, puzzle.persons.length, name);
    for (const person of puzzle.persons) {
      const at = state.placements.get(person.name);
      assert.ok(at);
      const onCell = cells.find((cell) => cell.row === at[0] && cell.col === at[1]);
      assert.ok(onCell, `${name}: cel ${JSON.stringify(at)}`);
      assert.deepEqual(chipLabels(onCell.content), [dossierChip(dossier, person.name)], `${name}: ${person.name}`);
      assert.ok(onCell.name.endsWith(`, ${person.name}`), `${name}: ${onCell.name}`);
      // Op geen andere cel noemt de naam deze persoon.
      for (const other of cells.filter((cell) => cell !== onCell)) {
        assert.ok(!other.name.endsWith(`, ${person.name}`), `${name}: ${other.name}`);
      }
    }
  }
});

test('UI-SELECT: een geplaatste persoon die opnieuw gekozen is, heeft aria-pressed="true" en toont haar cel nog: kiezen haalt niemand van het bord', () => {
  const puzzle = golden("feest-6x6");
  const state = togglePerson(puzzle, clickCell(puzzle, togglePerson(puzzle, initialPlayState(), "Femke"), [1, 1]), "Femke");
  const dossier = renderDossier(puzzle, state);
  const card = dossier.split('<li class="person-card"').find((part) => part.startsWith(' data-person="Femke"')) ?? "";
  assert.match(card, /aria-pressed="true"/);
  assert.match(card, /<p class="person-status">Rij 2, kolom 2<\/p>/);
  assert.deepEqual(chipLabels(renderBoard(puzzle, state)), ["F"]);
  assert.equal(dossier.match(/aria-pressed="true"/g)?.length, 1);
});

test("UI-BLOCKED-CLICK: een geweigerde klik verandert niets aan bord en dossier, behalve de keuze: de cellen en statussen zijn gelijk aan die van vóór de klik", () => {
  const puzzle = golden("feest-6x6");
  const before = clickCell(puzzle, togglePerson(puzzle, initialPlayState(), "Femke"), [1, 1]);
  const chosen = togglePerson(puzzle, before, "Koen");
  const after = clickCell(puzzle, chosen, [2, 4] as Cell);
  assert.equal(renderBoard(puzzle, after), renderBoard(puzzle, chosen));
  assert.equal(renderDossier(puzzle, after), renderDossier(puzzle, chosen));
});
