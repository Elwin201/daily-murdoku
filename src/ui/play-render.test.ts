import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { parsePuzzle, type Cell, type Puzzle } from "../model/puzzle.js";
import { BOARD_CSS } from "./board-css.js";
import { drawnRoomNames } from "./board-drawing-fixture.js";
import { renderBoard } from "./board.js";
import { DOSSIER_CSS } from "./dossier-css.js";
import { renderDossier } from "./dossier.js";
import { clearBoard, clickCell, initialPlayState, tickClue, togglePerson, type PlayState } from "./play-state.js";

/*
 * Bord en dossier met de speltoestand erbij (spec §9: UI-BOARD, UI-CHIP, UI-COORD, UI-DOSSIER,
 * UI-SELECT, UI-DIM, UI-CROSS en UI-TICK). Zonder toestand tekenen `renderBoard` en
 * `renderDossier` het lege bord van de stories F2a en F2b; die tests staan in board.test.ts en
 * dossier.test.ts. Hier staat wat er verandert als er iemand gekozen is of op het bord staat,
 * als een cel is doorgestreept of als een clue is afgevinkt.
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
  /** De klassen van de knop. */
  classes: string[];
  /** De toegankelijke naam van de cel. */
  name: string;
  /** De HTML binnen de knop. */
  content: string;
}

/** De cel `[r, c]` van een bord; faalt als ze er niet precies één keer is. */
function cellAt(html: string, [row, col]: Cell): BoardCell {
  const pattern = new RegExp(
    `<button type="button" class="(cell[^"]*)" data-row="${row}" data-col="${col}" aria-label="([^"]*)"[^>]*>([\\s\\S]*?)</button>`,
    "g",
  );
  const found = [...html.matchAll(pattern)];
  assert.equal(found.length, 1, `verwacht precies één cel [${row}, ${col}]`);
  return { classes: (found[0]?.[1] ?? "").split(" "), name: unescapeHtml(found[0]?.[2] ?? ""), content: found[0]?.[3] ?? "" };
}

interface Chip {
  /** De toegankelijke naam van de pion. */
  name: string;
  /** De letters op zijn badge. */
  label: string;
  victim: boolean;
}

/** De pionnen in een stuk HTML, in volgorde. */
function chips(html: string): Chip[] {
  return [...html.matchAll(/<span class="(chip(?: chip-victim)?)"[^>]*role="img" aria-label="([^"]*)">.*?<span class="chip-badge">([^<]*)<\/span><\/span>/g)].map((match) => ({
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
  const found = [...cardOf(html, name).matchAll(/<button type="button" class="person-select" aria-pressed="([^"]*)" /g)];
  assert.equal(found.length, 1, `verwacht precies één knop op de kaart van ${name}`);
  assert.equal(cardOf(html, name).match(/<button\b/g)?.length, 1, `de kaart van ${name} heeft meer dan één knop`);
  return found[0]?.[1] ?? "";
}

/** De cellen `[r, c]` van het bord met deze class, als "r,c", in leesvolgorde. */
function cellsWithClass(html: string, size: number, className: string): string[] {
  const found: string[] = [];
  for (let row = 0; row < size; row++) {
    for (let col = 0; col < size; col++) {
      if (cellAt(html, [row, col]).classes.includes(className)) found.push(`${row},${col}`);
    }
  }
  return found;
}

/** De teksten van de legenda, in volgorde. */
function legendItems(html: string): string[] {
  const legend = /<ul class="legend">([\s\S]*?)<\/ul>/.exec(html)?.[1] ?? "";
  return [...legend.matchAll(/<li>(?:<span[^>]*><\/span>)?([^<]*)<\/li>/g)].map((match) => unescapeHtml(match[1] ?? ""));
}

/** De regel van een selector in een stylesheet; faalt als hij er niet is. */
function cssRule(css: string, selector: string): string {
  const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const match = new RegExp(`(?:^|\\})\\s*${escaped}\\s*\\{([^}]*)\\}`).exec(css);
  assert.ok(match, `de stijl heeft geen regel voor ${selector}`);
  return match[1] ?? "";
}

interface Tick {
  /** De plaats van de clue in de lijst van zijn persoon, of in de globale clues. */
  index: number;
  checked: boolean;
  /** De zin naast het vakje: het label, en dus de toegankelijke naam van het vakje. */
  sentence: string;
}

/**
 * De clues in een stuk HTML, in volgorde: elke clue is een `li` met precies één vakje in een
 * `label` dat verder alleen de zin bevat. Faalt als een clue anders is opgebouwd.
 */
function ticks(html: string): Tick[] {
  const items = [...html.matchAll(/<li class="clue">([\s\S]*?)<\/li>/g)].map((match) => match[1] ?? "");
  return items.map((item) => {
    const match =
      /^<label class="clue-label"><input type="checkbox" class="clue-tick" data-clue-index="(\d+)"( checked)?><span class="clue-text">([^<]*)<\/span><\/label>$/.exec(
        item,
      );
    assert.ok(match, `onverwachte opbouw van een clue: ${item}`);
    return { index: Number(match[1]), checked: match[2] !== undefined, sentence: unescapeHtml(match[3] ?? "") };
  });
}

/** De clues op de kaart van een persoon. De laatste kaart loopt in `cardOf` door tot het eind van het dossier: het blok "Algemeen" hoort er niet bij. */
function ticksOf(html: string, name: string): Tick[] {
  return ticks(cardOf(html, name).split('<div class="global-clues">')[0] ?? "");
}

/** Het blok "Algemeen" van het dossier, als HTML. */
function globalBlock(html: string): string {
  const start = html.indexOf('<div class="global-clues">');
  assert.ok(start >= 0, 'het dossier heeft geen blok "Algemeen"');
  return html.slice(start);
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

test('UI-CHIP: staat Femke op [1, 1], dan staat het fiche "F" op die cel, boven het meubel van de kruk, en op geen andere cel (UI-ICON)', () => {
  const puzzle = golden("feest-6x6");
  const html = renderBoard(puzzle, place(puzzle, initialPlayState(), "Femke", [1, 1]));
  const cell = cellAt(html, [1, 1]);
  assert.deepEqual(chips(cell.content), [{ name: "Femke", label: "F", victim: false }]);
  // De kruk staat er nog, in beide beelden, en ligt onder de cellen.
  assert.equal(html.match(/data-furniture="stool"/g)?.length, renderBoard(puzzle).match(/data-furniture="stool"/g)?.length);
  assert.ok(html.lastIndexOf('data-furniture="stool"') < html.indexOf('class="cells"'));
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

test("UI-BOARD: buiten de rij en de kolom van de persoon verandert alleen de cel waar hij staat: elke andere cel is gelijk aan die van het lege bord (UI-DIM)", () => {
  const puzzle = golden("feest-6x6");
  const empty = renderBoard(puzzle);
  const html = renderBoard(puzzle, place(puzzle, initialPlayState(), "Femke", [1, 1]));
  for (let row = 0; row < puzzle.size; row++) {
    for (let col = 0; col < puzzle.size; col++) {
      if (row === 1 || col === 1) continue;
      assert.deepEqual(cellAt(html, [row, col]), cellAt(empty, [row, col]), `cel [${row}, ${col}]`);
    }
  }
  assert.notDeepEqual(cellAt(html, [1, 1]), cellAt(empty, [1, 1]));
});

test("UI-DIM: een gedimde cel houdt haar inhoud: alleen de class en de toegankelijke naam veranderen", () => {
  const puzzle = golden("feest-6x6");
  const empty = renderBoard(puzzle);
  const html = renderBoard(puzzle, place(puzzle, initialPlayState(), "Femke", [1, 1]));
  for (const cell of [[1, 0], [1, 3], [0, 1], [5, 1]] as Cell[]) {
    const dimmed = cellAt(html, cell);
    const plain = cellAt(empty, cell);
    assert.equal(dimmed.content, plain.content, `cel [${cell}]`);
    assert.deepEqual(dimmed.classes.filter((name) => name !== "dimmed"), plain.classes, `cel [${cell}]`);
  }
});

test("UI-BOARD: de kamernaam blijft in de eerste cel van de kamer staan als daar iemand staat (UI-ROOM)", () => {
  const puzzle = golden("feest-6x6");
  const html = renderBoard(puzzle, place(puzzle, initialPlayState(), "Femke", [0, 0]));
  assert.deepEqual(drawnRoomNames(html, 6).find((label) => label.html === "Bar")?.cell, [0, 0]);
});

test("UI-CHIP: op het bord heeft het fiche van het slachtoffer de slachtofferkleur, en dat van een verdachte niet", () => {
  const puzzle = golden("feest-6x6");
  let state = place(puzzle, initialPlayState(), "Eva", [3, 0]);
  state = place(puzzle, state, "Koen", [0, 3]);
  const html = renderBoard(puzzle, state);
  assert.deepEqual(chips(cellAt(html, [3, 0]).content), [{ name: "Eva", label: "E", victim: true }]);
  assert.deepEqual(chips(cellAt(html, [0, 3]).content), [{ name: "Koen", label: "K", victim: false }]);
});

test("UI-CHIP: het fiche op het bord toont het beginstuk van de naam: Lotte en Lucas zijn Lo en Lu; het dossier toont geen fiche", () => {
  const puzzle = golden("landhuis-6x6");
  let state = place(puzzle, initialPlayState(), "Lotte", [0, 0]);
  state = place(puzzle, state, "Lucas", [5, 5]);
  const html = renderBoard(puzzle, state);
  // Lotte is in landhuis-6x6 het slachtoffer.
  assert.deepEqual(chips(cellAt(html, [0, 0]).content), [{ name: "Lotte", label: "Lo", victim: true }]);
  assert.deepEqual(chips(cellAt(html, [5, 5]).content), [{ name: "Lucas", label: "Lu", victim: false }]);
  assert.deepEqual(chips(renderDossier(puzzle, state)), []);
});

test("UI-PORTRAIT: een pion heeft precies de tekening van de kaart van die persoon, ook als hij alleen op het bord staat (UI-CHIP)", () => {
  for (const name of ["feest-6x6", "landhuis-6x6", "tuinhuis-4x4"]) {
    const puzzle = golden(name);
    for (const person of puzzle.persons) {
      const state = place(puzzle, initialPlayState(), person.name, [0, 0]);
      const onCard = /<svg class="portrait"[\s\S]*?<\/svg>/.exec(cardOf(renderDossier(puzzle, state), person.name))?.[0];
      assert.ok(onCard);
      assert.ok(cellAt(renderBoard(puzzle, state), [0, 0]).content.includes(`<span class="chip-face">${onCard}</span>`), `${name}: ${person.name}`);
    }
  }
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

// --- UI-DIM ----------------------------------------------------------------------------------

/** Alle andere cellen in de rij en de kolom van een cel, als "r,c", in leesvolgorde. */
function rowAndColumnOf([row, col]: Cell, size: number): string[] {
  const found: string[] = [];
  for (let r = 0; r < size; r++) {
    for (let c = 0; c < size; c++) {
      if ((r === row) !== (c === col)) found.push(`${r},${c}`);
    }
  }
  return found;
}

test("UI-DIM: met Sophie op [1, 2] in landhuis-6x6 zijn alle andere cellen in rij 1 en in kolom 2 gedimd, ook [1, 1] (de andere cel van haar bank), en geen andere cel, en [1, 2] zelf ook niet", () => {
  const puzzle = golden("landhuis-6x6");
  const html = renderBoard(puzzle, place(puzzle, initialPlayState(), "Sophie", [1, 2]));
  const dimmed = cellsWithClass(html, puzzle.size, "dimmed");
  assert.deepEqual(dimmed, rowAndColumnOf([1, 2], puzzle.size));
  assert.equal(dimmed.length, 10);
  assert.ok(dimmed.includes("1,1"));
  assert.equal(dimmed.includes("1,2"), false);
});

test('UI-DIM: de toegankelijke naam van elke gedimde cel bevat "rij of kolom bezet", en die van geen andere cel (UI-A11Y)', () => {
  const puzzle = golden("landhuis-6x6");
  const html = renderBoard(puzzle, place(puzzle, initialPlayState(), "Sophie", [1, 2]));
  const dimmed = new Set(rowAndColumnOf([1, 2], puzzle.size));
  for (let row = 0; row < puzzle.size; row++) {
    for (let col = 0; col < puzzle.size; col++) {
      const name = cellAt(html, [row, col]).name;
      assert.equal(name.includes("rij of kolom bezet"), dimmed.has(`${row},${col}`), `cel [${row}, ${col}]: ${name}`);
    }
  }
  assert.equal(cellAt(html, [1, 1]).name, "Rij 2, kolom 2, Woonkamer, bank, rij of kolom bezet");
  assert.equal(cellAt(html, [1, 2]).name, "Rij 2, kolom 3, Woonkamer, bank, Sophie");
});

test('UI-DIM: de legenda verklaart het dimmen met "Rij of kolom al bezet", ook op een bord zonder personen', () => {
  for (const name of ["landhuis-6x6", "feest-6x6", "tuinhuis-4x4"]) {
    const puzzle = golden(name);
    assert.deepEqual(legendItems(renderBoard(puzzle)), ["Hier kan niemand staan", "Muur tussen kamers", "Rij of kolom al bezet"], name);
  }
  const puzzle = golden("landhuis-6x6");
  const html = renderBoard(puzzle, place(puzzle, initialPlayState(), "Sophie", [1, 2]));
  assert.deepEqual(legendItems(html), ["Hier kan niemand staan", "Muur tussen kamers", "Rij of kolom al bezet"]);
});

test('UI-DIM: een gedimde cel met een blokkerend object blijft gearceerd: met Henk op [0, 5] is de tafel op [0, 4] gedimd en gearceerd, en haar naam bevat "rij of kolom bezet" en eindigt op "hier kan niemand staan" (UI-BLOCK)', () => {
  const puzzle = golden("landhuis-6x6");
  const html = renderBoard(puzzle, place(puzzle, initialPlayState(), "Henk", [0, 5]));
  const table = cellAt(html, [0, 4]);
  assert.ok(table.classes.includes("dimmed"));
  assert.ok(table.classes.includes("blocked"));
  assert.equal(table.name, "Rij 1, kolom 5, Keuken, tafel, rij of kolom bezet, hier kan niemand staan");
  // De andere tafel, op [5, 3], staat in geen bezette rij of kolom: gearceerd, niet gedimd.
  const other = cellAt(html, [5, 3]);
  assert.ok(other.classes.includes("blocked"));
  assert.equal(other.classes.includes("dimmed"), false);
});

test("UI-DIM: staan twee personen in dezelfde rij, dan zijn ze elk een andere cel in de rij van de ander: Sophie op [1, 2] en Julia op [1, 4] zijn allebei gedimd", () => {
  const puzzle = golden("landhuis-6x6");
  const html = renderBoard(puzzle, place(puzzle, place(puzzle, initialPlayState(), "Sophie", [1, 2]), "Julia", [1, 4]));
  assert.deepEqual(chips(cellAt(html, [1, 4]).content), [{ name: "Julia", label: "J", victim: false }]);
  for (const cell of [[1, 2], [1, 4]] as Cell[]) {
    assert.ok(cellAt(html, cell).classes.includes("dimmed"), `cel [${cell}]`);
    assert.match(cellAt(html, cell).name, /rij of kolom bezet/);
  }
  // Gedimd is de vereniging van beide rijen en kolommen: rij 1 helemaal, en kolom 2 en kolom 4.
  const expected = new Set([...rowAndColumnOf([1, 2], puzzle.size), ...rowAndColumnOf([1, 4], puzzle.size)]);
  assert.deepEqual(new Set(cellsWithClass(html, puzzle.size, "dimmed")), expected);
});

test("UI-DIM: twee personen in verschillende rijen en kolommen zijn zelf niet gedimd; de cellen waar hun rij en kolom kruisen wel", () => {
  const puzzle = golden("landhuis-6x6");
  const html = renderBoard(puzzle, place(puzzle, place(puzzle, initialPlayState(), "Sophie", [1, 2]), "Henk", [0, 5]));
  assert.equal(cellAt(html, [1, 2]).classes.includes("dimmed"), false);
  assert.equal(cellAt(html, [0, 5]).classes.includes("dimmed"), false);
  assert.ok(cellAt(html, [0, 2]).classes.includes("dimmed"));
  assert.ok(cellAt(html, [1, 5]).classes.includes("dimmed"));
  assert.equal(cellAt(html, [3, 3]).classes.includes("dimmed"), false);
});

test("UI-DIM: zonder personen is niets gedimd: na oppakken van Sophie is het bord weer het lege bord", () => {
  const puzzle = golden("landhuis-6x6");
  const placedState = place(puzzle, initialPlayState(), "Sophie", [1, 2]);
  const pickedUp = clickCell(puzzle, placedState, [1, 2]);
  const html = renderBoard(puzzle, pickedUp);
  assert.deepEqual(cellsWithClass(html, puzzle.size, "dimmed"), []);
  assert.doesNotMatch(html, /rij of kolom bezet/);
  assert.equal(html, renderBoard(puzzle));
});

test("UI-DIM: de stijl dimt een gedimde cel met een laag over de cel heen, zodat de arcering van een blokkerende cel eronder blijft staan (UI-BLOCK)", () => {
  assert.match(cssRule(BOARD_CSS, ".cell.dimmed::before"), /background-color:/);
  // De arcering staat in de tekening onder de cel; de laag van het dimmen is doorzichtig.
  assert.match(cssRule(BOARD_CSS, ".cell.dimmed::before"), /rgba\(\d+,\d+,\d+,\.\d+\)/);
  assert.doesNotMatch(cssRule(BOARD_CSS, ".cell.dimmed::before"), /background-image/);
  assert.match(cssRule(BOARD_CSS, ".legend-dimmed"), /background-color:/);
});

// --- UI-CROSS --------------------------------------------------------------------------------

test('UI-CROSS: een doorgestreepte cel heeft de class crossed, en haar toegankelijke naam eindigt op "doorgestreept" (UI-A11Y)', () => {
  const puzzle = golden("landhuis-6x6");
  const html = renderBoard(puzzle, clickCell(puzzle, initialPlayState(), [0, 0]));
  assert.deepEqual(cellsWithClass(html, puzzle.size, "crossed"), ["0,0"]);
  assert.equal(cellAt(html, [0, 0]).name, "Rij 1, kolom 1, Woonkamer, doorgestreept");
  // Geen andere cel noemt een doorstreping.
  assert.equal(html.match(/doorgestreept/g)?.length, 1);
});

test("UI-CROSS: een doorgestreepte cel houdt haar inhoud, met het kruis erna, en na nog een klik is het bord weer het lege bord", () => {
  const puzzle = golden("landhuis-6x6");
  const on = clickCell(puzzle, initialPlayState(), [0, 0]);
  assert.equal(cellAt(renderBoard(puzzle, on), [0, 0]).content.replace(/<svg class="cross".*?<\/svg>$/, ""), cellAt(renderBoard(puzzle), [0, 0]).content);
  assert.equal(renderBoard(puzzle, clickCell(puzzle, on, [0, 0])), renderBoard(puzzle));
});

test('UI-CROSS: een gedimde cel met een bezetbaar object is door te strepen: [1, 1] (bank) naast Sophie is gedimd en doorgestreept, en haar naam eindigt op "doorgestreept" (UI-DIM)', () => {
  const puzzle = golden("landhuis-6x6");
  const state = clickCell(puzzle, place(puzzle, initialPlayState(), "Sophie", [1, 2]), [1, 1]);
  const cell = cellAt(renderBoard(puzzle, state), [1, 1]);
  assert.ok(cell.classes.includes("crossed"));
  assert.ok(cell.classes.includes("dimmed"));
  assert.equal(cell.name, "Rij 2, kolom 2, Woonkamer, bank, rij of kolom bezet, doorgestreept");
});

test("UI-CROSS: een klik op een blokkerende cel streept niets door: het bord is gelijk aan het lege bord (UI-BLOCKED-CLICK)", () => {
  const puzzle = golden("landhuis-6x6");
  const html = renderBoard(puzzle, clickCell(puzzle, initialPlayState(), [0, 4]));
  assert.deepEqual(cellsWithClass(html, puzzle.size, "crossed"), []);
  assert.equal(html, renderBoard(puzzle));
});

test("UI-PLACE: na plaatsen op een doorgestreepte cel staat het fiche erop en is de cel niet meer doorgestreept", () => {
  const puzzle = golden("landhuis-6x6");
  const state = place(puzzle, clickCell(puzzle, initialPlayState(), [0, 0]), "Henk", [0, 0]);
  const cell = cellAt(renderBoard(puzzle, state), [0, 0]);
  assert.equal(cell.classes.includes("crossed"), false);
  assert.equal(cell.name, "Rij 1, kolom 1, Woonkamer, Henk");
  assert.deepEqual(chips(cell.content), [{ name: "Henk", label: "H", victim: false }]);
});

test("UI-CROSS: een doorgestreepte cel, en alleen die, bevat een kruis, boven het meubel van een bezetbaar object (UI-ICON)", () => {
  const puzzle = golden("landhuis-6x6");
  const html = renderBoard(puzzle, clickCell(puzzle, initialPlayState(), [1, 1]));
  assert.match(cellAt(html, [1, 1]).content, /^<svg class="cross" aria-hidden="true"/);
  assert.ok(html.lastIndexOf('data-furniture="sofa"') < html.indexOf('class="cells"'));
  assert.equal(html.match(/class="cross"/g)?.length, 1);
  assert.match(cssRule(BOARD_CSS, ".cross"), /position:absolute.*stroke:#/);
});

test("UI-CLEAR: na wissen is het bord weer het lege bord: geen fiche, niets gedimd en niets doorgestreept", () => {
  const puzzle = golden("landhuis-6x6");
  let state = place(puzzle, initialPlayState(), "Sophie", [1, 2]);
  state = clickCell(puzzle, state, [0, 0]);
  state = clickCell(puzzle, state, [1, 1]);
  assert.equal(renderBoard(puzzle, clearBoard(state)), renderBoard(puzzle));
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

test('UI-SELECT: elke kaart heeft één knop met het portret erin, en zonder keuze heeft elke knop aria-pressed="false"', () => {
  const html = renderDossier(golden("feest-6x6"));
  for (const name of FEEST_NAMES) {
    assert.equal(pressedOf(html, name), "false");
    // De toegankelijke naam van de knop is de volledige naam (UI-PORTRAIT); in de knop staat alleen de tekening.
    const [, attributes = "", content = ""] = cardOf(html, name).match(/<button type="button" class="person-select"([^>]*)>([\s\S]*?)<\/button>/) ?? [];
    assert.equal(/ aria-label="([^"]*)"/.exec(attributes)?.[1], name);
    assert.equal(content.match(/<svg class="portrait" aria-hidden="true"/g)?.length, 1);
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

test("UI-DOSSIER: de toestand verandert alleen de knop en de status: portret, naam, rol, geslacht en clues blijven gelijk (UI-PORTRAIT)", () => {
  const puzzle = golden("feest-6x6");
  const state = togglePerson(puzzle, place(puzzle, initialPlayState(), "Femke", [1, 1]), "Koen");
  const strip = (html: string): string =>
    html.replace(/aria-pressed="[^"]*"/g, "").replace(/<p class="person-status">[^<]*<\/p>/g, "");
  assert.equal(strip(renderDossier(puzzle, state)), strip(renderDossier(puzzle)));
  assert.notEqual(renderDossier(puzzle, state), renderDossier(puzzle));
});

// --- UI-TICK ---------------------------------------------------------------------------------

test("UI-TICK: elke clue-zin in het dossier van landhuis-6x6 heeft een afvinkvakje met de zin als label, ook de moordregel van Lotte en beide zinnen onder Algemeen; geen vakje staat aan", () => {
  const puzzle = golden("landhuis-6x6");
  const html = renderDossier(puzzle);
  assert.deepEqual(ticksOf(html, "Lotte"), [{ index: 0, checked: false, sentence: "Was alleen met de moordenaar." }]);
  assert.deepEqual(ticksOf(html, "Lucas"), [{ index: 0, checked: false, sentence: "Zat in een fauteuil." }]);
  assert.deepEqual(ticks(globalBlock(html)), [
    { index: 0, checked: false, sentence: "Niemand was in de Eetkamer." },
    { index: 1, checked: false, sentence: "Er was precies één persoon in de Keuken." },
  ]);
  // Elke clue van de puzzel heeft precies één vakje: zes personen met elk één clue, en twee globale.
  assert.equal(ticks(html).length, 8);
  assert.equal(html.match(/<input\b/g)?.length, 8);
});

test("UI-TICK: de vakjes van een persoon met meer clues zijn genummerd in de volgorde van zijn clues", () => {
  const puzzle = golden("feest-6x6");
  for (const person of puzzle.persons) {
    const found = ticksOf(renderDossier(puzzle), person.name);
    assert.deepEqual(
      found.map((tick) => tick.index),
      person.clues.map((_, index) => index),
      person.name,
    );
  }
  assert.ok(puzzle.persons.some((person) => person.clues.length > 1), "feest-6x6 heeft een persoon met meer dan één clue");
});

test('UI-TICK: is "Zat in een fauteuil." afgevinkt, dan staat alleen dat vakje aan; na uitvinken is het dossier weer het dossier van het begin', () => {
  const puzzle = golden("landhuis-6x6");
  const on = tickClue(puzzle, initialPlayState(), "Lucas", 0, true);
  const html = renderDossier(puzzle, on);
  assert.deepEqual(ticksOf(html, "Lucas"), [{ index: 0, checked: true, sentence: "Zat in een fauteuil." }]);
  assert.equal(ticks(html).filter((tick) => tick.checked).length, 1);

  assert.equal(renderDossier(puzzle, tickClue(puzzle, on, "Lucas", 0, false)), renderDossier(puzzle));
});

test("UI-TICK: een afgevinkte globale clue staat aan onder Algemeen, en op geen kaart", () => {
  const puzzle = golden("landhuis-6x6");
  const html = renderDossier(puzzle, tickClue(puzzle, initialPlayState(), null, 1, true));
  assert.deepEqual(
    ticks(globalBlock(html)).map((tick) => tick.checked),
    [false, true],
  );
  assert.equal(ticks(html).filter((tick) => tick.checked).length, 1);
});

test("UI-TICK: een afgevinkte zin is doorgehaald: de stijl haalt de zin naast een aangevinkt vakje door, en geen andere", () => {
  assert.match(cssRule(DOSSIER_CSS, ".clue-tick:checked+.clue-text"), /text-decoration:line-through/);
  assert.equal(DOSSIER_CSS.match(/line-through/g)?.length, 1);
});

test("UI-CLEAR: na wissen staan de vinkjes er nog, en is elke status weer Nog niet geplaatst en niemand gekozen", () => {
  const puzzle = golden("landhuis-6x6");
  let state = place(puzzle, initialPlayState(), "Sophie", [1, 2]);
  state = tickClue(puzzle, state, "Lucas", 0, true);
  state = togglePerson(puzzle, state, "Henk");
  const html = renderDossier(puzzle, clearBoard(state));
  assert.deepEqual(ticksOf(html, "Lucas"), [{ index: 0, checked: true, sentence: "Zat in een fauteuil." }]);
  assert.equal(statusOf(html, "Sophie"), "Nog niet geplaatst");
  assert.equal(pressedOf(html, "Henk"), "false");
});

test("ALG: een clue-zin met tekens uit HTML staat ge-escapet naast zijn vakje", () => {
  const base = golden("feest-6x6");
  const weird = 'A<b>&"c\'';
  const puzzle: Puzzle = {
    ...base,
    persons: base.persons.map((person) =>
      person.name === "Tess"
        ? { ...person, name: weird }
        : { ...person, clues: person.clues.map((clue) => ("person" in clue && clue.person === "Tess" ? { ...clue, person: weird } : clue)) },
    ),
  };
  const html = renderDossier(puzzle);
  const named = ticks(html).filter((tick) => tick.sentence.includes(weird));
  assert.ok(named.length > 0, "geen clue noemt de hernoemde persoon");
  assert.equal(html.includes("<b>"), false);
});
