import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { parsePuzzle, type Cell, type Puzzle } from "../model/puzzle.js";
import { renderBoard } from "./board.js";
import { renderDossier } from "./dossier.js";
import { clickCell, initialPlayState, togglePerson, type PlayState } from "./play-state.js";

/*
 * Bord en dossier met de speltoestand erbij (spec §9: UI-BOARD, UI-CHIP, UI-COORD, UI-DOSSIER
 * en UI-SELECT). Zonder toestand tekenen `renderBoard` en `renderDossier` het lege bord van
 * de stories F2a en F2b; die tests staan in board.test.ts en dossier.test.ts. Hier staat wat
 * er verandert als er iemand gekozen is of op het bord staat.
 */

/** Een golden fixture. `tsc` kopieert geen JSON naar dist/, dus het pad loopt vanuit dist/ui/ terug naar src/. */
function golden(name: string): Puzzle {
  const parsed = parsePuzzle(readFileSync(new URL(`../../src/fixtures/golden/${name}.puzzle.json`, import.meta.url), "utf8"));
  assert.ok(parsed.ok, `golden fixture ${name} is niet in te lezen`);
  return parsed.value;
}

/** Kiest een persoon en zet hem op een cel. */
function place(puzzle: Puzzle, state: PlayState, name: string, cell: Cell): PlayState {
  return clickCell(puzzle, togglePerson(puzzle, state, name), cell);
}

const ENTITIES: Record<string, string> = { "&amp;": "&", "&lt;": "<", "&gt;": ">", "&quot;": '"', "&#39;": "'" };

function unescapeHtml(text: string): string {
  return text.replace(/&(?:amp|lt|gt|quot|#39);/g, (entity) => ENTITIES[entity] ?? entity);
}

interface BoardCell {
  /** De toegankelijke naam van de cel. */
  name: string;
  /** De HTML binnen de knop. */
  content: string;
}

/** De cel `[r, c]` van een bord; faalt als ze er niet precies één keer is. */
function cellAt(html: string, [row, col]: Cell): BoardCell {
  const pattern = new RegExp(
    `<button type="button" class="cell[^"]*" data-row="${row}" data-col="${col}" aria-label="([^"]*)">([\\s\\S]*?)</button>`,
    "g",
  );
  const found = [...html.matchAll(pattern)];
  assert.equal(found.length, 1, `verwacht precies één cel [${row}, ${col}]`);
  return { name: unescapeHtml(found[0]?.[1] ?? ""), content: found[0]?.[2] ?? "" };
}

interface Chip {
  /** De toegankelijke naam van het fiche. */
  name: string;
  /** Wat er op het fiche staat. */
  label: string;
  victim: boolean;
}

/** De fiches in een stuk HTML, in volgorde. */
function chips(html: string): Chip[] {
  return [...html.matchAll(/<span class="(chip(?: chip-victim)?)"[^>]*role="img" aria-label="([^"]*)">([^<]*)<\/span>/g)].map((match) => ({
    name: unescapeHtml(match[2] ?? ""),
    label: unescapeHtml(match[3] ?? ""),
    victim: match[1] === "chip chip-victim",
  }));
}

/** De kaart van een persoon in het dossier, als HTML. */
function cardOf(html: string, name: string): string {
  const found = html.split('<li class="person-card"').filter((part) => part.startsWith(` data-person="${name}"`));
  assert.equal(found.length, 1, `verwacht precies één kaart van ${name}`);
  return found[0] ?? "";
}

function statusOf(html: string, name: string): string {
  const found = [...cardOf(html, name).matchAll(/<p class="person-status">([^<]*)<\/p>/g)];
  assert.equal(found.length, 1, `verwacht precies één status op de kaart van ${name}`);
  return unescapeHtml(found[0]?.[1] ?? "");
}

/** De waarde van `aria-pressed` op de knop van een persoon; faalt als de kaart niet precies één knop heeft. */
function pressedOf(html: string, name: string): string {
  const found = [...cardOf(html, name).matchAll(/<button type="button" class="person-select" aria-pressed="([^"]*)">/g)];
  assert.equal(found.length, 1, `verwacht precies één knop op de kaart van ${name}`);
  assert.equal(cardOf(html, name).match(/<button\b/g)?.length, 1, `de kaart van ${name} heeft meer dan één knop`);
  return found[0]?.[1] ?? "";
}

const FEEST_NAMES = ["Eva", "Femke", "Joost", "Koen", "Ruben", "Tess"];

// --- Het bord --------------------------------------------------------------------------------

test("UI-BOARD: zonder toestand en met de begintoestand is het bord hetzelfde lege bord", () => {
  for (const name of ["feest-6x6", "landhuis-6x6", "tuinhuis-4x4"]) {
    const puzzle = golden(name);
    assert.equal(renderBoard(puzzle, initialPlayState()), renderBoard(puzzle));
    assert.deepEqual(chips(renderBoard(puzzle)), []);
  }
});

test('UI-CHIP: staat Femke op [1, 1], dan staat het fiche "F" op die cel, naast het icoon van de kruk, en op geen andere cel', () => {
  const puzzle = golden("feest-6x6");
  const html = renderBoard(puzzle, place(puzzle, initialPlayState(), "Femke", [1, 1]));
  const cell = cellAt(html, [1, 1]);
  assert.deepEqual(chips(cell.content), [{ name: "Femke", label: "F", victim: false }]);
  assert.match(cell.content, /data-icon="stool"/);
  assert.deepEqual(chips(html), [{ name: "Femke", label: "F", victim: false }]);
});

test('UI-BOARD: de toegankelijke naam van [1, 1] met Femke erop noemt coördinaat, kamer, object en persoon: "Rij 2, kolom 2, Bar, kruk, Femke" (UI-COORD)', () => {
  const puzzle = golden("feest-6x6");
  const html = renderBoard(puzzle, place(puzzle, initialPlayState(), "Femke", [1, 1]));
  assert.equal(cellAt(html, [1, 1]).name, "Rij 2, kolom 2, Bar, kruk, Femke");
});

test('UI-BOARD: op een cel zonder object volgt de persoon op de kamer: "Rij 1, kolom 1, Bar, Femke"', () => {
  const puzzle = golden("feest-6x6");
  const html = renderBoard(puzzle, place(puzzle, initialPlayState(), "Femke", [0, 0]));
  assert.equal(cellAt(html, [0, 0]).name, "Rij 1, kolom 1, Bar, Femke");
});

test("UI-BOARD: alleen de cel waar iemand staat verandert: elke andere cel is gelijk aan die van het lege bord", () => {
  const puzzle = golden("feest-6x6");
  const empty = renderBoard(puzzle);
  const html = renderBoard(puzzle, place(puzzle, initialPlayState(), "Femke", [1, 1]));
  for (let row = 0; row < puzzle.size; row++) {
    for (let col = 0; col < puzzle.size; col++) {
      if (row === 1 && col === 1) continue;
      assert.deepEqual(cellAt(html, [row, col]), cellAt(empty, [row, col]), `cel [${row}, ${col}]`);
    }
  }
  assert.notDeepEqual(cellAt(html, [1, 1]), cellAt(empty, [1, 1]));
});

test("UI-BOARD: de kamernaam blijft in de eerste cel van de kamer staan als daar iemand staat (UI-ROOM)", () => {
  const puzzle = golden("feest-6x6");
  const html = renderBoard(puzzle, place(puzzle, initialPlayState(), "Femke", [0, 0]));
  assert.match(cellAt(html, [0, 0]).content, /<span class="room-name"[^>]*>Bar<\/span>/);
});

test("UI-CHIP: op het bord heeft het fiche van het slachtoffer de slachtofferkleur, en dat van een verdachte niet", () => {
  const puzzle = golden("feest-6x6");
  let state = place(puzzle, initialPlayState(), "Eva", [3, 0]);
  state = place(puzzle, state, "Koen", [0, 3]);
  const html = renderBoard(puzzle, state);
  assert.deepEqual(chips(cellAt(html, [3, 0]).content), [{ name: "Eva", label: "E", victim: true }]);
  assert.deepEqual(chips(cellAt(html, [0, 3]).content), [{ name: "Koen", label: "K", victim: false }]);
});

test("UI-CHIP: het fiche op het bord toont hetzelfde beginstuk als in het dossier: Lotte en Lucas zijn Lo en Lu", () => {
  const puzzle = golden("landhuis-6x6");
  let state = place(puzzle, initialPlayState(), "Lotte", [0, 0]);
  state = place(puzzle, state, "Lucas", [5, 5]);
  const html = renderBoard(puzzle, state);
  // Lotte is in landhuis-6x6 het slachtoffer.
  assert.deepEqual(chips(cellAt(html, [0, 0]).content), [{ name: "Lotte", label: "Lo", victim: true }]);
  assert.deepEqual(chips(cellAt(html, [5, 5]).content), [{ name: "Lucas", label: "Lu", victim: false }]);
  const inDossier = new Map(chips(renderDossier(puzzle)).map((chip) => [chip.name, chip.label]));
  assert.equal(inDossier.get("Lotte"), "Lo");
  assert.equal(inDossier.get("Lucas"), "Lu");
});

test("UI-BOARD: staan alle zes personen op het bord, dan heeft het bord zes fiches, elk op zijn eigen cel", () => {
  const puzzle = golden("feest-6x6");
  const cells: Array<[name: string, cell: Cell]> = [
    ["Koen", [0, 3]],
    ["Femke", [1, 1]],
    ["Tess", [2, 5]],
    ["Eva", [3, 0]],
    ["Ruben", [4, 4]],
    ["Joost", [5, 2]],
  ];
  let state = initialPlayState();
  for (const [name, cell] of cells) state = place(puzzle, state, name, cell);
  const html = renderBoard(puzzle, state);
  assert.equal(chips(html).length, 6);
  for (const [name, cell] of cells) {
    assert.deepEqual(
      chips(cellAt(html, cell).content).map((chip) => chip.name),
      [name],
    );
    assert.ok(cellAt(html, cell).name.endsWith(`, ${name}`), cellAt(html, cell).name);
  }
});

test("ALG: een persoonsnaam met tekens uit HTML staat ge-escapet in de naam van de cel en op het fiche", () => {
  const puzzle = golden("feest-6x6");
  const hostile: Puzzle = {
    ...puzzle,
    persons: puzzle.persons.map((person) => (person.name === "Femke" ? { ...person, name: '<b>"Fe"</b>' } : person)),
  };
  const html = renderBoard(hostile, place(hostile, initialPlayState(), '<b>"Fe"</b>', [1, 1]));
  assert.ok(!html.includes("<b>"));
  assert.equal(cellAt(html, [1, 1]).name, 'Rij 2, kolom 2, Bar, kruk, <b>"Fe"</b>');
});

test("ALG: renderBoard en renderDossier wijzigen de puzzel en de toestand niet", () => {
  const puzzle = golden("feest-6x6");
  const state = togglePerson(puzzle, place(puzzle, initialPlayState(), "Femke", [1, 1]), "Koen");
  const puzzleBefore = structuredClone(puzzle);
  const placementsBefore = [...state.placements];
  renderBoard(puzzle, state);
  renderDossier(puzzle, state);
  assert.deepEqual(puzzle, puzzleBefore);
  assert.deepEqual([...state.placements], placementsBefore);
  assert.equal(state.selected, "Koen");
});

// --- Het dossier -----------------------------------------------------------------------------

test("UI-DOSSIER: zonder toestand en met de begintoestand is het dossier hetzelfde", () => {
  for (const name of ["feest-6x6", "landhuis-6x6", "tuinhuis-4x4"]) {
    const puzzle = golden(name);
    assert.equal(renderDossier(puzzle, initialPlayState()), renderDossier(puzzle));
  }
});

test('UI-SELECT: elke kaart heeft één knop met het fiche erin, en zonder keuze heeft elke knop aria-pressed="false"', () => {
  const html = renderDossier(golden("feest-6x6"));
  for (const name of FEEST_NAMES) {
    assert.equal(pressedOf(html, name), "false");
    // Het fiche in de knop geeft de knop zijn toegankelijke naam: de volledige naam (UI-CHIP).
    const button = cardOf(html, name).match(/<button type="button" class="person-select"[^>]*>([\s\S]*?)<\/button>/)?.[1] ?? "";
    assert.deepEqual(
      chips(button).map((chip) => chip.name),
      [name],
    );
  }
});

test('UI-SELECT: is Femke gekozen, dan heeft alleen de knop van Femke aria-pressed="true"', () => {
  const puzzle = golden("feest-6x6");
  const html = renderDossier(puzzle, togglePerson(puzzle, initialPlayState(), "Femke"));
  for (const name of FEEST_NAMES) {
    assert.equal(pressedOf(html, name), name === "Femke" ? "true" : "false", name);
  }
});

test('UI-SELECT: na wisselen naar Koen heeft Koen aria-pressed="true" en Femke "false"; na nog een klik op Koen niemand', () => {
  const puzzle = golden("feest-6x6");
  const koen = togglePerson(puzzle, togglePerson(puzzle, initialPlayState(), "Femke"), "Koen");
  assert.equal(pressedOf(renderDossier(puzzle, koen), "Koen"), "true");
  assert.equal(pressedOf(renderDossier(puzzle, koen), "Femke"), "false");
  const nobody = renderDossier(puzzle, togglePerson(puzzle, koen, "Koen"));
  for (const name of FEEST_NAMES) assert.equal(pressedOf(nobody, name), "false", name);
});

test('UI-DOSSIER: de status van een geplaatste persoon is zijn cel volgens UI-COORD: Femke op [1, 1] is "Rij 2, kolom 2"', () => {
  const puzzle = golden("feest-6x6");
  const html = renderDossier(puzzle, place(puzzle, initialPlayState(), "Femke", [1, 1]));
  assert.equal(statusOf(html, "Femke"), "Rij 2, kolom 2");
  for (const name of FEEST_NAMES.filter((other) => other !== "Femke")) {
    assert.equal(statusOf(html, name), "Nog niet geplaatst", name);
  }
});

test('UI-DOSSIER: na verplaatsen toont de status de nieuwe cel, en na oppakken weer "Nog niet geplaatst"', () => {
  const puzzle = golden("feest-6x6");
  const placed = place(puzzle, initialPlayState(), "Femke", [1, 1]);
  const moved = place(puzzle, placed, "Femke", [3, 0]);
  assert.equal(statusOf(renderDossier(puzzle, moved), "Femke"), "Rij 4, kolom 1");
  const pickedUp = clickCell(puzzle, moved, [3, 0]);
  assert.equal(statusOf(renderDossier(puzzle, pickedUp), "Femke"), "Nog niet geplaatst");
  assert.equal(pressedOf(renderDossier(puzzle, pickedUp), "Femke"), "true");
});

test("UI-DOSSIER: de toestand verandert alleen de knop en de status: naam, rol, geslacht en clues blijven gelijk", () => {
  const puzzle = golden("feest-6x6");
  const state = togglePerson(puzzle, place(puzzle, initialPlayState(), "Femke", [1, 1]), "Koen");
  const strip = (html: string): string =>
    html.replace(/aria-pressed="[^"]*"/g, "").replace(/<p class="person-status">[^<]*<\/p>/g, "");
  assert.equal(strip(renderDossier(puzzle, state)), strip(renderDossier(puzzle)));
  assert.notEqual(renderDossier(puzzle, state), renderDossier(puzzle));
});
