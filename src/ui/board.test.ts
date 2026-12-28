import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { OBJECT_CATALOG, type ObjectType } from "../model/catalog.js";
import { parsePuzzle, type Cell, type Puzzle } from "../model/puzzle.js";
import { validatePuzzle } from "../model/validate-puzzle.js";
import { BOARD_CSS } from "./board-css.js";
import { drawnBoard, drawnRoomNames, furnitureLayer, furniturePieces, type DrawnBoard, type DrawnPiece } from "./board-drawing-fixture.js";
import { BOARD_VIEWS, ROOM_PALETTE } from "./board-drawing.js";
import { WIDE_BOARD_MIN_WIDTH, projectBoard } from "./board-projection.js";
import { generateBoard } from "../generator/generate-board.js";
import { cellCoordinate, renderBoard, renderCells, renderLegend } from "./board.js";
import { drawFurniture } from "./furniture/furniture.js";
import { renderPlay } from "./play-page.js";
import { initialPlayState } from "./play-state.js";
import { longNameCells } from "./room-name.js";

/*
 * De plattegrond (spec §9.2: UI-BOARD, UI-COORD, UI-AXIS, UI-ROOM, UI-WALL, UI-ICON en
 * UI-BLOCK). De verwachtingen in dit bestand zijn uitgeschreven uit de spec, de story (#64)
 * en de golden fixtures, niet uit de code. Deze tests lezen de HTML die `renderBoard`
 * teruggeeft, ook wat er op het schuine bord getekend is (UI-VIEW, board-drawing-fixture.ts).
 * Dat een speler dat in een echte browser ziet en aanklikt, bewijzen e2e/plattegrond.spec.ts en
 * e2e/schuin-bord.spec.ts.
 */

// ---------------------------------------------------------------------------
// Puzzels
// ---------------------------------------------------------------------------

const GOLDEN_DIR = new URL("../../src/fixtures/golden/", import.meta.url);
const PUZZLE_SUFFIX = ".puzzle.json";

/** Een golden fixture, ingelezen met het puzzelformaat. `tsc` kopieert geen JSON naar dist/. */
function golden(name: string): Puzzle {
  const parsed = parsePuzzle(readFileSync(new URL(`${name}${PUZZLE_SUFFIX}`, GOLDEN_DIR), "utf8"));
  assert.ok(parsed.ok, `golden fixture ${name} is niet in te lezen`);
  return parsed.value;
}

/** De namen van alle golden fixtures, zodat een nieuwe fixture vanzelf meedoet. */
const GOLDEN_NAMES = readdirSync(GOLDEN_DIR)
  .filter((file) => file.endsWith(PUZZLE_SUFFIX))
  .map((file) => file.slice(0, -PUZZLE_SUFFIX.length))
  .sort();

/**
 * Een geldige 2×2-puzzel (V-STRUCT en de structurele clue-eisen). De Hal is een L van drie
 * cellen, de Kelder één cel. Enige oplossing: Bas op [0, 0] en Eva op [1, 1].
 */
function puzzle2x2(): Puzzle {
  return {
    formatVersion: 1,
    size: 2,
    difficulty: "makkelijk",
    rooms: [
      { id: "hal", name: "Hal" },
      { id: "kelder", name: "Kelder" },
    ],
    roomGrid: [
      ["hal", "hal"],
      ["kelder", "hal"],
    ],
    objects: [],
    persons: [
      { name: "Eva", gender: "v", role: "victim", clues: [{ type: "R-KILL-1" }] },
      { name: "Bas", gender: "m", role: "suspect", clues: [{ type: "C-ROW", k: 0 }] },
    ],
    globalClues: [],
  };
}

/** Het bord van tuinhuis-4x4, met als enige object één object van `type` op `cells`. */
function puzzleWithObject(type: ObjectType, cells: Cell[] = [[1, 1]]): Puzzle {
  return { ...golden("tuinhuis-4x4"), objects: [{ type, cells }] };
}

/** Een 4×4-bord met zestien kamers van één cel: kamer `i` ligt op cel `i` in leesvolgorde. */
function puzzleWithSixteenRooms(): Puzzle {
  const names = [
    "Woonkamer", "Keuken", "Eetkamer", "Slaapkamer", "Badkamer", "Hal", "Bibliotheek", "Speelkamer",
    "Kelder", "Wijnkelder", "Serre", "Garage", "Werkkamer", "Logeerkamer", "Bar", "Biljartkamer",
  ];
  return {
    ...golden("tuinhuis-4x4"),
    rooms: names.map((name, index) => ({ id: `k${index}`, name })),
    roomGrid: [0, 1, 2, 3].map((r) => [0, 1, 2, 3].map((c) => `k${r * 4 + c}`)),
    objects: [],
  };
}

// ---------------------------------------------------------------------------
// De HTML lezen
// ---------------------------------------------------------------------------

interface Element {
  attrs: Record<string, string>;
  classes: string[];
  /** De HTML binnen het element. */
  inner: string;
}

const ENTITIES: Record<string, string> = { "&amp;": "&", "&lt;": "<", "&gt;": ">", "&quot;": '"', "&#39;": "'" };

function unescapeHtml(text: string): string {
  return text.replace(/&(?:amp|lt|gt|quot|#39);/g, (entity) => ENTITIES[entity] ?? entity);
}

/** Alle elementen `<tag ...>...</tag>` in de HTML, in volgorde. Alleen voor tags die niet in zichzelf nesten. */
function elements(html: string, tag: string): Element[] {
  const pattern = new RegExp(`<(${tag})\\b([^>]*)>([\\s\\S]*?)</\\1>`, "g");
  return [...html.matchAll(pattern)].map((match) => {
    const attrs: Record<string, string> = {};
    for (const [, name, value] of (match[2] ?? "").matchAll(/([\w:-]+)="([^"]*)"/g)) {
      attrs[name ?? ""] = unescapeHtml(value ?? "");
    }
    return { attrs, classes: (attrs.class ?? "").split(/\s+/).filter(Boolean), inner: match[3] ?? "" };
  });
}

/**
 * De elementen met deze class, welke tag ze ook hebben. Een element loopt tot de eerste
 * sluittag van zijn eigen tag; het mag dus andere tags bevatten, maar niet zijn eigen tag.
 */
function withClass(html: string, className: string): Element[] {
  const opening = new RegExp(`<(\\w+)\\b[^>]*\\bclass="[^"]*(?<![\\w-])${className}(?![\\w-])[^"]*"[^>]*>`, "g");
  return [...html.matchAll(opening)].flatMap((match) => {
    const rest = html.slice(match.index);
    const end = rest.indexOf(`</${match[1]}>`);
    return elements(rest.slice(0, end + `</${match[1]}>`.length), match[1] ?? "").slice(0, 1);
  });
}

/** De zichtbare tekst: alles buiten de tags, dus geen attributen zoals aria-label. */
function visibleText(html: string): string {
  return unescapeHtml(html.replace(/<[^>]*>/g, "\n"));
}

function count(haystack: string, needle: string): number {
  return haystack.split(needle).length - 1;
}

/** De celknoppen van het bord, in de volgorde van de HTML. */
function cells(html: string): Element[] {
  return elements(html, "button");
}

/** De knop van cel `[r, c]`, gevonden op zijn plek in leesvolgorde. */
function cellAt(html: string, size: number, [r, c]: Cell): Element {
  const cell = cells(html)[r * size + c];
  assert.ok(cell, `geen knop voor cel [${r}, ${c}]`);
  return cell;
}

/** De twee beelden van het bord van `puzzle`: dat van een smal en dat van een breed bord (UI-VIEW). */
function views(html: string, puzzle: Puzzle): DrawnBoard[] {
  return BOARD_VIEWS.map((view) => drawnBoard(html, puzzle, view));
}

function nameOf(cell: Element): string {
  return cell.attrs["aria-label"] ?? "";
}

/** De declaraties van de CSS-regel met precies deze selector. */
function cssRule(selector: string): string {
  const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const match = new RegExp(`(?:^|\\})\\s*${escaped}\\s*\\{([^}]*)\\}`).exec(BOARD_CSS);
  assert.ok(match, `BOARD_CSS heeft geen regel voor ${selector}`);
  return match[1] ?? "";
}

// ---------------------------------------------------------------------------
// UI-BOARD
// ---------------------------------------------------------------------------

const BOARD_SIZES: Array<[name: string, puzzle: () => Puzzle, cellCount: number]> = [
  ["golden fixture feest-6x6", () => golden("feest-6x6"), 36],
  ["golden fixture tuinhuis-4x4", () => golden("tuinhuis-4x4"), 16],
  ["een geldige testpuzzel 2×2", puzzle2x2, 4],
];

for (const [name, puzzle, cellCount] of BOARD_SIZES) {
  test(`UI-BOARD: het bord van ${name} heeft ${cellCount} knoppen, in leesvolgorde`, () => {
    const source = puzzle();
    const html = renderBoard(source);
    const buttons = cells(html);
    assert.equal(buttons.length, cellCount);
    assert.equal(cellCount, source.size * source.size);
    assert.equal(count(html, "<button"), cellCount, "er zijn knoppen die geen cel zijn");
    // Rij 0 eerst, binnen een rij kolom 0 eerst: de naam van knop i noemt cel (i div N, i mod N).
    buttons.forEach((button, index) => {
      const cell: Cell = [Math.floor(index / source.size), index % source.size];
      assert.ok(nameOf(button).startsWith(`${cellCoordinate(cell)}, `), `knop ${index}: ${nameOf(button)}`);
      assert.equal(button.attrs["data-row"], String(cell[0]));
      assert.equal(button.attrs["data-col"], String(cell[1]));
      assert.equal(button.attrs.type, "button");
    });
  });
}

test("UI-BOARD: de testpuzzel 2×2 is structureel geldig", () => {
  assert.deepEqual(validatePuzzle(puzzle2x2()), []);
});

test("UI-BOARD: de toegankelijke naam noemt coördinaat, kamer en object, in die volgorde, en niets anders", () => {
  const html = renderBoard(golden("feest-6x6"));
  assert.equal(nameOf(cellAt(html, 6, [0, 0])), "Rij 1, kolom 1, Bar");
  assert.equal(nameOf(cellAt(html, 6, [0, 1])), "Rij 1, kolom 2, Bar, kruk");
  assert.equal(nameOf(cellAt(html, 6, [5, 1])), "Rij 6, kolom 2, Balzaal, piano, hier kan niemand staan");
});

// ---------------------------------------------------------------------------
// UI-COORD
// ---------------------------------------------------------------------------

const COORDINATES: Array<[cell: Cell, coordinate: string, room: string]> = [
  [[0, 0], "Rij 1, kolom 1", "Bar"],
  [[0, 3], "Rij 1, kolom 4", "Keuken"],
  [[3, 0], "Rij 4, kolom 1", "Balzaal"],
  [[5, 5], "Rij 6, kolom 6", "Hal"],
];

for (const [cell, coordinate, room] of COORDINATES) {
  test(`UI-COORD: de naam van cel [${cell.join(", ")}] in feest-6x6 noemt "${coordinate}" en "${room}"`, () => {
    const name = nameOf(cellAt(renderBoard(golden("feest-6x6")), 6, cell));
    assert.ok(name.includes(coordinate), name);
    assert.ok(name.includes(room), name);
    assert.equal(cellCoordinate(cell), coordinate);
  });
}

test("UI-COORD: geen enkele cel heet 0-gebaseerd of als R1C1 (R-GRID-3, besluit V39)", () => {
  const buttons = cells(renderBoard(golden("feest-6x6")));
  assert.equal(buttons.length, 36);
  for (const cell of buttons) {
    assert.match(nameOf(cell), /^Rij [1-6], kolom [1-6], /);
    assert.doesNotMatch(nameOf(cell), /R\dC\d/);
  }
});

// ---------------------------------------------------------------------------
// UI-AXIS
// ---------------------------------------------------------------------------

/** De nummers van een as, in de volgorde van de HTML. */
function axisNumbers(html: string, className: string): string[] {
  const axis = withClass(html, className);
  assert.equal(axis.length, 1, `precies één element met class ${className}`);
  return elements(axis[0]?.inner ?? "", "span").map((span) => span.inner);
}

const AXES: Array<[name: string, puzzle: () => Puzzle, numbers: string[]]> = [
  ["tuinhuis-4x4", () => golden("tuinhuis-4x4"), ["1", "2", "3", "4"]],
  ["feest-6x6", () => golden("feest-6x6"), ["1", "2", "3", "4", "5", "6"]],
  ["de testpuzzel 2×2", puzzle2x2, ["1", "2"]],
];

for (const [name, puzzle, numbers] of AXES) {
  test(`UI-AXIS: langs de rand van ${name} staan de rij- en kolomnummers ${numbers.join(", ")}, en het zijn geen knoppen`, () => {
    const html = renderBoard(puzzle());
    assert.deepEqual(axisNumbers(html, "axis-cols"), numbers);
    assert.deepEqual(axisNumbers(html, "axis-rows"), numbers);
    // Geen knoppen: elke knop is een cel, en geen knop bevat een as.
    assert.equal(count(html, "<button"), numbers.length * numbers.length);
    for (const cell of cells(html)) {
      assert.doesNotMatch(cell.inner, /axis/);
    }
    // De nummers zijn zichtbare tekst.
    const text = visibleText(html).split("\n").filter((line) => /^\d+$/.test(line));
    assert.deepEqual(text, [...numbers, ...numbers]);
  });
}

test("UI-AXIS: elk kolomnummer staat boven het midden van zijn kolom, midden op het hout tussen de buitenrand en de muur, en elk rijnummer zo links van het midden van zijn rij, in beide beelden", () => {
  for (const puzzle of [golden("tuinhuis-4x4"), twoRoomBoard(5), golden("feest-6x6")]) {
    const html = renderBoard(puzzle);
    BOARD_VIEWS.forEach(({ width }, view) => {
      const { project, height, rim, rimBack } = projectBoard(puzzle.size, width);
      // Het hout dat te zien is, in cellen vanaf de speelvloer: van de buitenkant van de muur tot de lijn
      // rond het plateau. De vloer is 600 eenheden, de muur 10 dik en die lijn 2,4: allebei voor de helft.
      const wall = (5 * puzzle.size) / 600;
      const outline = (1.2 * puzzle.size) / 600;
      const between = (a: number, b: number, value: number, message: string): void => assert.ok(Math.abs(value - (a + b) / 2) < 0.25, `${message}: ${value} in plaats van ${(a + b) / 2}`);
      const prefix = view === 0 ? "n" : "w";
      const places = (className: string) =>
        elements(withClass(html, className)[0]?.inner ?? "", "span").map(({ attrs }) => {
          const value = (name: string): number => Number.parseFloat(new RegExp(`--${prefix}-${name}:([-\\d.]+)%`).exec(attrs.style ?? "")?.[1] ?? "") / 100;
          return { x: value("x") * width, y: value("y") * height };
        });
      places("axis-cols").forEach(({ x, y }, col) => {
        const middle = project(col + 0.5, -rimBack / 2);
        assert.ok(Math.abs(x - middle.x) < 1, `kolom ${col + 1}: ${x} en ${middle.x}`);
        between(project(0, -rimBack + outline).y, project(0, -wall).y, y, `kolom ${col + 1} staat midden op het hout`);
      });
      places("axis-rows").forEach(({ x, y }, row) => {
        const middle = project(-rim / 2, row + 0.5);
        assert.ok(Math.abs(y - middle.y) < 1, `rij ${row + 1}: ${y} en ${middle.y}`);
        between(project(-rim + outline, row + 0.5).x, project(-wall, row + 0.5).x, x, `rij ${row + 1} staat midden op het hout`);
      });
    });
  }
});

// ---------------------------------------------------------------------------
// UI-ROOM
// ---------------------------------------------------------------------------

test("UI-ROOM: elke maat in cqw heeft in dezelfde regel eerst een vaste maat, voor een browser zonder container queries: een kamernaam is daar 10 pixels", () => {
  const rules = [...BOARD_CSS.matchAll(/([^{}]+)\{([^{}]*)\}/g)].map(([, selector = "", body = ""]) => ({ selector: selector.trim(), declarations: body.split(";") }));
  const scaled = rules.flatMap(({ selector, declarations }) =>
    declarations.flatMap((declaration, index) => {
      if (!declaration.includes("cqw")) return [];
      const property = `${declaration.split(":")[0]}:`;
      return [{ selector, fallback: declarations.slice(0, index).find((earlier) => earlier.startsWith(property) && !earlier.includes("cqw")) }];
    }),
  );
  assert.ok(scaled.length >= 4);
  assert.deepEqual(scaled.filter(({ fallback }) => fallback === undefined), []);
  assert.equal(scaled.find(({ selector }) => selector === ".room-name")?.fallback, "font-size:10px");
});

const ROOM_NAME_CELLS: Array<[fixture: string, room: string, cell: Cell]> = [
  ["feest-6x6", "Bar", [0, 0]],
  ["feest-6x6", "Keuken", [0, 3]],
  ["feest-6x6", "Balzaal", [2, 0]],
  // [2, 4] in feest-6x6 heeft een plant: de naam staat er toch.
  ["feest-6x6", "Hal", [2, 4]],
  ["atelier-6x6", "Werkkamer", [2, 1]],
  ["atelier-6x6", "Garage", [3, 0]],
  ["atelier-6x6", "Kelder", [3, 5]],
];

/** De cellen (als "r,c") waarin de zichtbare naam `room` linksboven begint. */
function cellsShowing(html: string, size: number, room: string): string[] {
  return drawnRoomNames(html, size)
    .filter((label) => unescapeHtml(label.html) === room)
    .map(({ cell }) => cell.join(","));
}

for (const [fixture, room, cell] of ROOM_NAME_CELLS) {
  test(`UI-ROOM: in ${fixture} staat de naam "${room}" precies één keer zichtbaar, in cel [${cell.join(", ")}]`, () => {
    const puzzle = golden(fixture);
    const html = renderBoard(puzzle);
    assert.deepEqual(cellsShowing(html, puzzle.size, room), [cell.join(",")]);
    assert.equal(visibleText(html).replaceAll("\u00AD", "").split("\n").filter((line) => line === room).length, 1);
  });
}

for (const fixture of GOLDEN_NAMES) {
  test(`UI-ROOM: in ${fixture} staat elke kamernaam precies één keer, in de eerste cel van de kamer in leesvolgorde`, () => {
    const puzzle = golden(fixture);
    const html = renderBoard(puzzle);
    for (const room of puzzle.rooms) {
      const flat = puzzle.roomGrid.flat();
      const first = flat.indexOf(room.id);
      assert.notEqual(first, -1);
      assert.deepEqual(
        cellsShowing(html, puzzle.size, room.name),
        [`${Math.floor(first / puzzle.size)},${first % puzzle.size}`],
        room.name,
      );
    }
    assert.equal(withClass(html, "room-name").length, puzzle.rooms.length);
  });
}

test("UI-ROOM: de naam mag zo breed worden als de cellen van zijn kamer rechts van de eerste cel, en niet breder", () => {
  // landhuis-6x6: Woonkamer [0, 0] loopt 3 cellen door, Hal [2, 2] 2, Bibliotheek [3, 0] 2, Serre [3, 4] 2,
  // Eetkamer [4, 3] 2 en Keuken [0, 3] 3. tuinhuis-4x4: Serre [1, 2] 2; de Hal [1, 0] 2; de Keuken 4.
  const runs = (puzzle: Puzzle): Record<string, number> =>
    Object.fromEntries(drawnRoomNames(renderBoard(puzzle), puzzle.size).map((label) => [unescapeHtml(label.html), label.run]));
  assert.deepEqual(runs(golden("landhuis-6x6")), {
    Woonkamer: 3,
    Keuken: 3,
    Hal: 2,
    Bibliotheek: 2,
    Serre: 2,
    Eetkamer: 2,
  });
  assert.deepEqual(runs(golden("tuinhuis-4x4")), {
    Keuken: 4,
    Hal: 2,
    Serre: 2,
  });
  // Een kamer van één cel breed, en een kamer die rechts aan een andere kamer grenst: alleen de eigen cel.
  assert.deepEqual(runs(puzzle2x2()), { Hal: 2, Kelder: 1 });
});

test("UI-ROOM: een kamernaam breekt op zijn vaste plek met een zacht koppelteken; de toegankelijke naam van de cellen heeft dat teken niet", () => {
  const puzzle: Puzzle = { ...puzzle2x2(), rooms: [{ id: "hal", name: "Biljartkamer" }, { id: "kelder", name: "Bibliotheek" }] };
  const html = renderBoard(puzzle);
  assert.deepEqual(withClass(html, "room-name").map((label) => label.inner), ["Biljart\u00ADkamer", "Biblio\u00ADtheek"]);
  assert.deepEqual(cells(html).map(nameOf), [
    "Rij 1, kolom 1, Biljartkamer",
    "Rij 1, kolom 2, Biljartkamer",
    "Rij 2, kolom 1, Bibliotheek",
    "Rij 2, kolom 2, Biljartkamer",
  ]);
  // De zichtbare namen zijn versiering: een schermlezer hoort ze van de cellen (UI-A11Y).
  assert.equal(withClass(html, "room-names")[0]?.attrs["aria-hidden"], "true");
});

/** Per cel, in leesvolgorde, de kleurklassen (`room-color-i`) van de vloer op haar midden. Beide beelden zijn gelijk. */
function floorColors(puzzle: Puzzle): string[][] {
  const [narrow, wide] = views(renderBoard(puzzle), puzzle).map((view) =>
    puzzle.roomGrid.flatMap((line, row) => line.map((_, col) => view.floors([row, col]))),
  );
  assert.ok(narrow);
  assert.deepEqual(narrow, wide);
  return narrow;
}

test("UI-ROOM: het palet heeft 8 verschillende kleuren, en elke kleurklasse krijgt in de stijl haar kleur uit het palet", () => {
  assert.equal(ROOM_PALETTE.length, 8);
  assert.equal(new Set(ROOM_PALETTE.map((color) => color.toLowerCase())).size, 8);
  ROOM_PALETTE.forEach((color, index) => {
    assert.match(color, /^#[0-9a-f]{6}$/i);
    assert.equal(cssRule(`.room-color-${index}`), `fill:${color}`);
  });
  assert.doesNotMatch(BOARD_CSS, /\.room-color-8\b/);
});

test("UI-ROOM: in landhuis-6x6 met zes kamers hebben alle cellen van één kamer dezelfde kleur: kamer i krijgt kleur i (besluit V62)", () => {
  const puzzle = golden("landhuis-6x6");
  assert.equal(puzzle.rooms.length, 6);
  const colors = floorColors(puzzle);
  const flat = puzzle.roomGrid.flat();
  assert.equal(colors.length, 36);
  colors.forEach((color, index) => {
    const roomIndex = puzzle.rooms.findIndex((room) => room.id === flat[index]);
    assert.deepEqual(color, [`room-color-${roomIndex}`], `cel ${index}`);
  });
  // Zes kamers, zes verschillende kleuren.
  assert.equal(new Set(colors.map(String)).size, 6);
});

test("UI-ROOM: met meer dan 8 kamers begint het palet opnieuw: kamer i krijgt kleur i mod 8 (besluit V62)", () => {
  const expected = Array.from({ length: 16 }, (_, index) => [`room-color-${index % 8}`]);
  assert.deepEqual(floorColors(puzzleWithSixteenRooms()), expected);
});

test("UI-ROOM: de kleur volgt de volgorde van rooms, niet de plaats op het bord", () => {
  const puzzle = golden("tuinhuis-4x4");
  // Zelfde bord, kamers in omgekeerde volgorde: Serre is nu kamer 0, Keuken kamer 2.
  const reversed: Puzzle = { ...puzzle, rooms: [...puzzle.rooms].reverse() };
  assert.deepEqual(floorColors(puzzle)[0], ["room-color-0"]);
  assert.deepEqual(floorColors(reversed)[0], ["room-color-2"]);
  assert.deepEqual(floorColors(reversed)[15], ["room-color-0"]);
});

// ---------------------------------------------------------------------------
// UI-WALL
// ---------------------------------------------------------------------------

/** Is de lijn tussen twee orthogonaal aangrenzende cellen dik? In beide beelden hetzelfde. */
function thickBetween(puzzle: Puzzle, a: Cell, b: Cell): boolean {
  const [narrow, wide] = views(renderBoard(puzzle), puzzle).map((view) => view.thickBetween(a, b));
  assert.equal(narrow, wide, "een muur staat maar in één beeld");
  return narrow === true;
}

for (const fixture of GOLDEN_NAMES) {
  test(`UI-WALL: in ${fixture} is de lijn tussen twee buurcellen dik als en alleen als ze in verschillende kamers liggen`, () => {
    const puzzle = golden(fixture);
    const drawn = views(renderBoard(puzzle), puzzle);
    const thick = (a: Cell, b: Cell): boolean[] => drawn.map((view) => view.thickBetween(a, b));
    const n = puzzle.size;
    let walls = 0;
    for (let r = 0; r < n; r++) {
      for (let c = 0; c < n; c++) {
        const room = puzzle.roomGrid[r]?.[c];
        if (c + 1 < n) {
          const differs = puzzle.roomGrid[r]?.[c + 1] !== room;
          assert.deepEqual(thick([r, c], [r, c + 1]), [differs, differs], `[${r}, ${c}] en [${r}, ${c + 1}]`);
          walls += differs ? 1 : 0;
        }
        if (r + 1 < n) {
          const differs = puzzle.roomGrid[r + 1]?.[c] !== room;
          assert.deepEqual(thick([r, c], [r + 1, c]), [differs, differs], `[${r}, ${c}] en [${r + 1}, ${c}]`);
          walls += differs ? 1 : 0;
        }
      }
    }
    assert.ok(walls > 0, "de fixture heeft geen enkele muur");
    assert.deepEqual(drawn.map((view) => view.outerWall()), [true, true], "de dikke lijn rond het bord");
  });
}

test("UI-WALL: in feest-6x6 dik tussen [0, 2] en [0, 3], [1, 0] en [2, 0], [2, 3] en [2, 4]; dun tussen [0, 0] en [0, 1]", () => {
  const puzzle = golden("feest-6x6");
  assert.equal(thickBetween(puzzle, [0, 2], [0, 3]), true);
  assert.equal(thickBetween(puzzle, [1, 0], [2, 0]), true);
  assert.equal(thickBetween(puzzle, [2, 3], [2, 4]), true);
  assert.equal(thickBetween(puzzle, [0, 0], [0, 1]), false);
});

test("UI-WALL: een muur is minstens drie keer zo dik als de lijn binnen een kamer, bij elke N", () => {
  for (const puzzle of [puzzle2x2(), golden("feest-6x6"), twoRoomBoard(12)]) {
    const html = renderBoard(puzzle);
    for (const { name, width } of BOARD_VIEWS) {
      const svg = withClass(html, `view-${name}`)[0]?.inner ?? "";
      // Het eerste vlak is de muur langs de bovenrand; hij loopt horizontaal.
      const ys = [.../class="walls" d="M([^Z]*)Z/.exec(svg)?.[1]?.matchAll(/ ([\d.]+)/g) ?? []].map((match) => Number(match[1]));
      const line = Number(/class="lines" stroke-width="([\d.]+)"/.exec(svg)?.[1]);
      const wall = Math.max(...ys) - Math.min(...ys);
      assert.ok(line > 0.5, `${name}: lijn ${line}`);
      assert.ok(wall >= 3 * line && wall < width / 60, `${name}: muur ${wall}, lijn ${line}`);
    }
  }
});

test("UI-WALL: een object van meer cellen is geen muur: de lijn tussen de tafelcellen [1, 3] en [1, 4] in feest-6x6 is dun", () => {
  const puzzle = golden("feest-6x6");
  assert.deepEqual(
    puzzle.objects.find((object) => object.type === "table"),
    { type: "table", cells: [[1, 3], [1, 4]] },
  );
  assert.equal(thickBetween(puzzle, [1, 3], [1, 4]), false);
  for (const view of views(renderBoard(puzzle), puzzle)) assert.equal(view.thinBetween([1, 3], [1, 4]), true);
});

test("UI-WALL: objecten veranderen niets aan de muren: zonder objecten staan dezelfde lijnen dik", () => {
  const puzzle = golden("feest-6x6");
  const walls = (html: string): string[] => [...html.matchAll(/<path class="walls" d="([^"]*)"/g)].map((match) => match[1] ?? "");
  assert.equal(walls(renderBoard(puzzle)).length, 2);
  assert.deepEqual(walls(renderBoard(puzzle)), walls(renderBoard({ ...puzzle, objects: [] })));
});

// ---------------------------------------------------------------------------
// UI-ICON
// ---------------------------------------------------------------------------

/** De cel van een puzzel met het type dat er volgens de puzzel op staat, of `[]`: wat `DrawnBoard.furniture` hoort te geven. */
function expectedFurniture(puzzle: Puzzle, [row, col]: Cell): string[] {
  return puzzle.objects.filter((object) => object.cells.some(([r, c]) => r === row && c === col)).map((object) => object.type);
}

/** Staat in beide beelden in elke cel precies het meubel van het object op die cel? */
function assertFurniture(puzzle: Puzzle, html = renderBoard(puzzle)): void {
  views(html, puzzle).forEach((view, index) => {
    puzzle.roomGrid.forEach((line, row) => {
      line.forEach((_, col) => {
        assert.deepEqual(view.furniture([row, col]), expectedFurniture(puzzle, [row, col]), `UI-ICON: meubel op [${row}, ${col}], beeld ${index}`);
      });
    });
  });
}

/** De tekeningen van de meubels op het bord in één beeld. */
function pieces(html: string, view: (typeof BOARD_VIEWS)[number]): DrawnPiece[] {
  return furniturePieces(furnitureLayer(html, view));
}

test("UI-ICON: de tafel op [1, 3] en [1, 4] in feest-6x6 is één meubel over beide cellen, en beide cellen heten tafel", () => {
  const puzzle = golden("feest-6x6");
  const html = renderBoard(puzzle);
  for (const view of BOARD_VIEWS) {
    assert.equal(pieces(html, view).filter((piece) => piece.type === "table").length, 1, view.name);
  }
  for (const view of views(html, puzzle)) {
    for (const cell of [[1, 3], [1, 4]] as Cell[]) assert.deepEqual(view.furniture(cell), ["table"]);
  }
  for (const cell of [[1, 3], [1, 4]] as Cell[]) assert.ok(nameOf(cellAt(html, 6, cell)).includes("tafel"));
});

for (const name of GOLDEN_NAMES) {
  test(`UI-ICON: in ${name} staat in precies elke cel met een object een meubel van zijn type`, () => {
    // atelier-6x6 heeft geen objecten, en dus geen enkel meubel.
    assertFurniture(golden(name));
  });
}

test("UI-ICON: het bord heeft van elk object precies de meubels van drawFurniture, met de camera van elk beeld (UI-VIEW)", () => {
  const boards = [...GOLDEN_NAMES.map(golden), puzzleWithEveryType(), ...SPEC_OBJECTS.map(([type]) => everyTypeAsTwoCellObject(type))];
  for (const puzzle of boards) {
    for (const view of BOARD_VIEWS) {
      const board = projectBoard(puzzle.size, view.width);
      assert.deepEqual(
        pieces(renderBoard(puzzle), view),
        puzzle.objects.flatMap((object) => drawFurniture(board, object.type, object.cells, longNameCells(puzzle)).flatMap((piece) => furniturePieces(piece.svg))),
        `${puzzle.objects[0]?.type}, ${view.name}`,
      );
    }
  }
});

test("UI-ICON: in elk beeld liggen de meubels boven de vloer, de arcering, de lijnen en de muren, en onder de cellen, waar het dimmen, het fiche, het kruis en de focusrand in liggen (UI-DIM, UI-CROSS, UI-CHIP)", () => {
  const html = renderBoard(golden("feest-6x6"));
  for (const { name } of BOARD_VIEWS) {
    const svg = html.slice(html.indexOf(`view-${name}`), html.indexOf("</svg>", html.indexOf(`view-${name}`)));
    const order = ['<g class="floor">', '<g class="floor-patterns">', '<path class="hatch"', '<path class="lines"', '<path class="walls"', '<g class="furniture">'].map((marker) => svg.indexOf(marker));
    assert.ok(order.every((at) => at >= 0), `een laag ontbreekt: ${order.join(", ")}`);
    assert.deepEqual([...order].sort((a, b) => a - b), order);
  }
  const layers = ['class="furniture"', 'class="cells"', 'class="room-names"'].map((marker) => html.lastIndexOf(marker));
  assert.ok(layers.every((at) => at >= 0));
  assert.deepEqual([...layers].sort((a, b) => a - b), layers);
});

test("UI-DIM: het dimmen is een laag in de cel zelf, dus boven een meubel dat over twee cellen staat", () => {
  assert.match(cssRule(".cell.dimmed::before"), /inset:-1px;background-color:rgba\(/);
  assert.doesNotMatch(cssRule(".cell"), /z-index/);
});

test("UI-BOARD: renderCells geeft precies de cellen van het bord: de tekening eromheen verandert niet met de speltoestand", () => {
  const puzzle = golden("feest-6x6");
  const placed = { ...initialPlayState(), placements: new Map<string, Cell>([["Femke", [1, 1]], ["Ruben", [4, 4]]]), crossed: new Set(["0,2"]) };
  const [empty, played] = [renderBoard(puzzle), renderBoard(puzzle, placed, [2, 3])];
  assert.notEqual(played, empty);
  assert.equal(count(played, renderCells(puzzle, placed, [2, 3])), 1);
  assert.equal(played.replace(renderCells(puzzle, placed, [2, 3]), ""), empty.replace(renderCells(puzzle), ""));
});

// R-OBJ-CAT uit spec §2.3: identifier, Nederlandse naam en soort, uitgeschreven uit de spec.
const SPEC_OBJECTS: Array<[type: ObjectType, name: string, blocking: boolean]> = [
  ["chair", "stoel", false],
  ["armchair", "fauteuil", false],
  ["sofa", "bank", false],
  ["stool", "kruk", false],
  ["bed", "bed", false],
  ["rug", "tapijt", false],
  ["puddle", "plas", false],
  ["table", "tafel", true],
  ["plant", "plant", true],
  ["cactus", "cactus", true],
  ["cabinet", "kast", true],
  ["bookshelf", "boekenplank", true],
  ["tv", "tv", true],
  ["piano", "piano", true],
  ["fireplace", "haard", true],
  ["statue", "standbeeld", true],
  ["barrel", "ton", true],
  ["desk", "bureau", true],
];

test("UI-ICON: de tabel in deze test heeft de 18 typen van R-OBJ-CAT", () => {
  assert.equal(SPEC_OBJECTS.length, 18);
  assert.deepEqual(SPEC_OBJECTS.map(([type]) => type).sort(), Object.keys(OBJECT_CATALOG).sort());
});

for (const [type, name, blocking] of SPEC_OBJECTS) {
  test(`UI-ICON: een cel met een object van type ${type} toont zijn meubel en heet "${name}"`, () => {
    const puzzle = puzzleWithObject(type);
    const html = renderBoard(puzzle);
    assert.equal(
      nameOf(cellAt(html, 4, [1, 1])),
      blocking ? `Rij 2, kolom 2, Hal, ${name}, hier kan niemand staan` : `Rij 2, kolom 2, Hal, ${name}`,
    );
    // Alleen in die ene cel staat een meubel, in elk van de twee beelden één.
    assertFurniture(puzzle, html);
    assert.equal(count(html, "data-furniture="), 2);
  });
}

/** Elk van de 18 typen op een eigen cel van een bord van 6 × 6. */
function puzzleWithEveryType(): Puzzle {
  return { ...golden("feest-6x6"), objects: SPEC_OBJECTS.map(([type], index) => ({ type, cells: [[Math.floor(index / 6) * 2, index % 6]] })) };
}

test("UI-ICON: op een bord met alle 18 typen staat in elk van die cellen het juiste meubel en in een andere cel geen, en noemt elke cel de Nederlandse naam (R-OBJ-CAT)", () => {
  const puzzle = puzzleWithEveryType();
  const html = renderBoard(puzzle);
  assertFurniture(puzzle, html);
  SPEC_OBJECTS.forEach(([, name], index) => {
    assert.equal(nameOf(cellAt(html, 6, [Math.floor(index / 6) * 2, index % 6])).split(", ")[3], name);
  });
  for (const view of BOARD_VIEWS) {
    // Geen twee dezelfde tekeningen; dat elke tekening ook iets anders laat zien, meet e2e/meubels-pixels.spec.ts.
    assert.equal(new Set(pieces(html, view).map((piece) => JSON.stringify(piece.shapes))).size, 18);
  }
});

test("UI-ICON: een meubel is versiering: de naam van het object staat in de toegankelijke naam van de cel (UI-A11Y)", () => {
  // Alleen de tekening van het bord, in twee beelden: een cel zonder kruis heeft geen eigen tekening.
  const drawings = elements(renderBoard(golden("feest-6x6")), "svg");
  assert.equal(drawings.length, 2);
  for (const drawing of drawings) {
    assert.equal(drawing.attrs["aria-hidden"], "true");
    assert.doesNotMatch(drawing.inner, /<title|<desc|<text|aria-label|role=|tabindex/);
  }
});

test("UI-FONTS: een meubel haalt niets van buiten op en voert niets uit (ALG)", () => {
  for (const view of BOARD_VIEWS) {
    assert.doesNotMatch(furnitureLayer(renderBoard(puzzleWithEveryType()), view), /href|url\(|<script|<image|<use|<style|\son\w+=/i);
  }
});

test("ALG: de HTML van een bord met alle 18 typen en zes pionnen is hoogstens 200 kB, de tekening in beide beelden meegeteld", () => {
  const puzzle = puzzleWithEveryType();
  const free: Cell[] = [[1, 0], [1, 1], [3, 2], [3, 3], [5, 4], [5, 5]];
  const state = { ...initialPlayState(), placements: new Map(puzzle.persons.map((person, index) => [person.name, free[index] as Cell])) };
  const html = renderBoard(puzzle, state);
  assert.equal(withClass(html, "chip").length, 6);
  const bytes = Buffer.byteLength(html);
  assert.ok(bytes <= 200_000, `${bytes} bytes`);
});

// ---------------------------------------------------------------------------
// UI-BLOCK
// ---------------------------------------------------------------------------

const BLOCKED_CELLS: Array<[cell: Cell, object: string]> = [
  [[2, 4], "plant"],
  [[1, 3], "tafel"],
  [[3, 2], "standbeeld"],
  [[5, 1], "piano"],
];

for (const [cell, object] of BLOCKED_CELLS) {
  test(`UI-BLOCK: cel [${cell.join(", ")}] in feest-6x6 (${object}) is gearceerd en haar naam eindigt op "hier kan niemand staan"`, () => {
    const button = cellAt(renderBoard(golden("feest-6x6")), 6, cell);
    assert.ok(button.classes.includes("blocked"), nameOf(button));
    for (const view of views(renderBoard(golden("feest-6x6")), golden("feest-6x6"))) assert.ok(view.hatchLines(cell) >= 5, nameOf(button));
    assert.ok(nameOf(button).endsWith(`, ${object}, hier kan niemand staan`), nameOf(button));
  });
}

test("UI-BLOCK: de krukcellen [0, 1] en [1, 1] en de cel zonder object [0, 0] in feest-6x6 zijn niet gearceerd (R-OBJ-2)", () => {
  const html = renderBoard(golden("feest-6x6"));
  for (const cell of [[0, 1], [1, 1], [0, 0]] as Cell[]) {
    const button = cellAt(html, 6, cell);
    assert.ok(!button.classes.includes("blocked"), nameOf(button));
    assert.ok(!nameOf(button).includes("hier kan niemand staan"), nameOf(button));
  }
});

test("UI-BLOCK: in feest-6x6 zijn precies de vijf cellen met een blokkerend object gearceerd (R-OBJ-1)", () => {
  const html = renderBoard(golden("feest-6x6"));
  const blocked = cells(html).flatMap((cell, index) =>
    cell.classes.includes("blocked") ? [`${Math.floor(index / 6)},${index % 6}`] : [],
  );
  assert.deepEqual(blocked, ["1,3", "1,4", "2,4", "3,2", "5,1"]);
  for (const cell of cells(html)) {
    assert.equal(nameOf(cell).endsWith("hier kan niemand staan"), cell.classes.includes("blocked"), nameOf(cell));
  }
});

for (const [type, , blocking] of SPEC_OBJECTS) {
  test(`UI-BLOCK: een cel met een object van type ${type} is ${blocking ? "gearceerd (blokkerend)" : "niet gearceerd (bezetbaar)"}`, () => {
    const html = renderBoard(puzzleWithObject(type));
    assert.equal(withClass(html, "blocked").length, blocking ? 1 : 0);
    assert.equal(cellAt(html, 4, [1, 1]).classes.includes("blocked"), blocking);
  });
}

test("UI-BLOCK: de tekening arceert precies de cellen met een blokkerend object, en het vakje in de legenda is ook gearceerd", () => {
  const puzzle = golden("feest-6x6");
  for (const view of views(renderBoard(puzzle), puzzle)) {
    const hatched = puzzle.roomGrid.flatMap((line, row) => line.flatMap((_, col) => (view.hatchLines([row, col]) > 0 ? [`${row},${col}`] : [])));
    assert.deepEqual(hatched, ["1,3", "1,4", "2,4", "3,2", "5,1"]);
  }
  assert.match(cssRule(".hatch"), /(^|;)stroke:/);
  assert.match(cssRule(".legend-blocked"), /background-image:repeating-linear-gradient\(/);
});

test('UI-BLOCK: bij het bord staat een legenda met "Hier kan niemand staan" en "Muur tussen kamers", en daarna "Rij of kolom al bezet" (UI-DIM)', () => {
  for (const puzzle of [golden("feest-6x6"), golden("atelier-6x6"), puzzle2x2()]) {
    const html = renderPlay(puzzle);
    const legend = withClass(html, "legend");
    assert.equal(legend.length, 1);
    const items = elements(legend[0]?.inner ?? "", "li").map((item) => visibleText(item.inner).trim());
    assert.deepEqual(items, ["Hier kan niemand staan", "Muur tussen kamers", "Rij of kolom al bezet"]);
    // De legenda staat bij het bord, niet erin: ze volgt in dezelfde kolom na de knoppen en de melding, en staat vóór
    // het dossier.
    const order = ['class="board-frame"', 'class="board-tools"', 'class="message"', 'class="legend"', 'class="dossier"'].map((part) => html.indexOf(part));
    assert.ok(!order.includes(-1));
    assert.deepEqual(order, [...order].sort((a, b) => a - b));
  }
});

test("UI-BLOCK: het vakje van de muur in de legenda is een dikke lijn in de kleur van de muren", () => {
  assert.match(cssRule(".legend-wall"), /(^|;)height:6px(;|$)/);
  const wall = /fill:([^;]+)/.exec(cssRule(".walls"))?.[1];
  assert.ok(wall);
  assert.ok(cssRule(".legend-wall").includes(`background-color:${wall}`));
});

// ---------------------------------------------------------------------------
// UI-VIEW
// ---------------------------------------------------------------------------

test("UI-VIEW: de twee beelden gebruiken elk hun eigen camera, en de stijl wisselt op de breedte van het bord", () => {
  const [narrow, wide] = BOARD_VIEWS;
  assert.ok(narrow.width < WIDE_BOARD_MIN_WIDTH && wide.width >= WIDE_BOARD_MIN_WIDTH);
  assert.match(cssRule(".board-frame"), /container-type:inline-size/);
  assert.ok(BOARD_CSS.includes(`@container (min-width:${WIDE_BOARD_MIN_WIDTH}px){`));
});

for (const size of [2, 4, 6, 12]) {
  test(`UI-VIEW: op een bord van ${size} × ${size} heeft elke knop de vorm van haar getekende cel, op een tiende pixel na, zonder gat met haar buren`, () => {
    const buttons = cells(renderBoard(twoRoomBoard(size)));
    BOARD_VIEWS.forEach(({ width }, view) => {
      const projection = projectBoard(size, width);
      buttons.forEach((button, index) => {
        const [row, col] = [Math.floor(index / size), index % size];
        const value = (name: string): number => Number.parseFloat(new RegExp(`--${view === 0 ? "n" : "w"}-${name}:([-\\d.]+)%`).exec(button.attrs.style ?? "")?.[1] ?? "") / 100;
        const [x, y, w, h] = [value("x") * width, value("y") * projection.height, value("w") * width, value("h") * projection.height];
        const quad = projection.cells[row]?.[col];
        assert.ok(quad);
        const shape = [[x + value("tl") * w, y], [x + value("tr") * w, y], [x + value("br") * w, y + h], [x + value("bl") * w, y + h]] as const;
        shape.forEach(([px, py], corner) => {
          const drawn = quad[corner];
          assert.ok(drawn);
          // Rechts en onder loopt een cel een fractie door onder haar buur, links en boven niet:
          // daar is haar rand de grens. Aan de rand van de speelvloer loopt ze naar buiten door.
          const [dx, dy] = [px - drawn.x, py - drawn.y];
          const outward = (value: number): boolean => value > 0.03 && value < 0.15;
          const exact = (value: number): boolean => Math.abs(value) < 0.02;
          const right = corner === 1 || corner === 2;
          assert.ok(right ? outward(dx) : col === 0 ? outward(-dx) : exact(dx), `[${row}, ${col}] hoek ${corner}: x ${dx}`);
          assert.ok(corner >= 2 ? outward(dy) : row === 0 ? outward(-dy) : exact(dy), `[${row}, ${col}] hoek ${corner}: y ${dy}`);
        });
      });
    });
  });
}

// ---------------------------------------------------------------------------
// ALG
// ---------------------------------------------------------------------------

test("ALG: een kamernaam wordt ge-escapet, in de zichtbare naam en in de toegankelijke naam", () => {
  const evil = "<script>alert(1)</script>";
  const puzzle = puzzle2x2();
  puzzle.rooms[0] = { id: "hal", name: evil };
  const html = renderBoard(puzzle);
  assert.ok(!html.includes("<script"), "de HTML bevat een script-tag");
  assert.ok(!html.includes("</script"));
  const escaped = "&lt;script&gt;alert(1)&lt;/script&gt;";
  // Eén keer zichtbaar in de eerste cel, en in de naam van elk van de drie cellen van de kamer.
  assert.equal(count(html, escaped), 4);
  assert.equal(nameOf(cellAt(html, 2, [0, 0])), `Rij 1, kolom 1, ${evil}`);
  assert.deepEqual(cellsShowing(html, 2, evil), ["0,0"]);
});

test("ALG: een kamernaam met aanhalingstekens breekt niet uit het attribuut", () => {
  const evil = `Bar" onclick="alert(1)' x='`;
  const puzzle = puzzle2x2();
  puzzle.rooms[0] = { id: "hal", name: evil };
  const html = renderBoard(puzzle);
  assert.equal(cells(html).length, 4);
  const first = cellAt(html, 2, [0, 0]);
  assert.equal(nameOf(first), `Rij 1, kolom 1, ${evil}`);
  // De knop heeft alleen zijn eigen attributen: de naam heeft er geen toegevoegd.
  assert.deepEqual(Object.keys(first.attrs).sort(), ["aria-label", "class", "data-col", "data-row", "style", "tabindex", "type"]);
  assert.ok(!html.includes('onclick="'), html);
  assert.ok(!html.includes("x='"), html);
  assert.deepEqual(cellsShowing(html, 2, evil), ["0,0"]);
});

test("ALG: renderen wijzigt de puzzel niet", () => {
  for (const name of GOLDEN_NAMES) {
    const puzzle = golden(name);
    const before = structuredClone(puzzle);
    renderBoard(puzzle);
    assert.deepEqual(puzzle, before, name);
  }
});

test("ALG: twee keer renderen geeft dezelfde HTML", () => {
  const puzzle = golden("landhuis-6x6");
  assert.equal(cells(renderBoard(puzzle)).length, 36);
  assert.equal(renderBoard(puzzle), renderBoard(puzzle));
});

test("ALG: een cel met een kamer-id dat niet in rooms staat geeft een fout en geen half bord", () => {
  const puzzle = puzzle2x2();
  puzzle.roomGrid = [
    ["hal", "hal"],
    ["zolder", "hal"],
  ];
  assert.throws(() => renderBoard(puzzle), /\[1, 0\].*"zolder"/);
});

test("ALG: een object met een type buiten de catalogus geeft een fout en geen half bord", () => {
  const puzzle = puzzle2x2();
  puzzle.objects = [{ type: "lamp" as ObjectType, cells: [[0, 1]] }];
  assert.throws(() => renderBoard(puzzle), /"lamp"/);
});

// ---------------------------------------------------------------------------
// Aanvulling van de tester (story F2a): eigenschappen over veel borden
//
// Eén orakel, uitgeschreven uit de spec en de roomGrid en objecten van de puzzel zelf, dat
// elk bord naast de golden fixtures legt: handgemaakte borden met randgevallen, en borden
// van de generator uit testseeds ("preview:1" tot en met "preview:10", nooit een seed van
// G-2, V58). `generateBoard` is hier alleen een bron van afwisselende, structureel geldige
// plattegronden; hij maakt de borden, niet de verwachting.
// ---------------------------------------------------------------------------

/** Een bord met deze kamers, deze indeling en deze objecten; de personen doen voor de plattegrond niet mee. */
function boardOf(rooms: Array<[id: string, name: string]>, roomGrid: string[][], objects: Puzzle["objects"] = []): Puzzle {
  return {
    ...puzzle2x2(),
    size: roomGrid.length,
    rooms: rooms.map(([id, name]) => ({ id, name })),
    roomGrid,
    objects,
  };
}

/** Links de kamer "w", rechts de kamer "e", op een bord van N × N (N ≥ 2). */
function twoRoomBoard(size: number, objects: Puzzle["objects"] = []): Puzzle {
  const half = Math.floor(size / 2);
  const row = Array.from({ length: size }, (_, c) => (c < half ? "w" : "e"));
  return boardOf([["w", "West"], ["e", "Oost"]], Array.from({ length: size }, () => [...row]), objects);
}

/**
 * Een L-vormige kamer A waarvan de eerste cel in leesvolgorde, [0, 2], niet in de eerste
 * kolom ligt: in kolomvolgorde is [1, 0] de eerste. Binnenhoek van de L: [0, 1] is van B.
 */
function lShapedBoard(): Puzzle {
  return boardOf(
    [["a", "Atelier"], ["b", "Bar"], ["c", "Hal"], ["d", "Garage"]],
    [
      ["b", "b", "a", "c"],
      ["a", "a", "a", "c"],
      ["d", "d", "d", "c"],
      ["d", "d", "d", "c"],
    ],
  );
}

/**
 * Negen kamers van één cel, in `rooms` in een andere volgorde dan hun eerste cel, met ids
 * die niet oplopen. De negende kamer krijgt weer kleur 0 (V62).
 */
function nineRoomsBoard(): Puzzle {
  const ids = ["z9", "y8", "x7", "w6", "v5", "u4", "t3", "s2", "r1"];
  const names = ["Keuken", "Hal", "Bar", "Serre", "Kelder", "Garage", "Atelier", "Washok", "Kantoor"];
  // Kamer i ligt op cel (8 - i) in leesvolgorde.
  const grid = [0, 1, 2].map((r) => [0, 1, 2].map((c) => ids[8 - (r * 3 + c)] ?? ""));
  return boardOf(ids.map((id, index) => [id, names[index] ?? ""]), grid);
}

/** Kamernamen waar HTML en attributen over struikelen: elk teken dat escapen vraagt. */
function hostileNamesBoard(): Puzzle {
  return boardOf(
    [["a", "A&B"], ["b", "Tom's"], ["c", 'Bar" onclick="alert(1)'], ["d", "<b>vet</b>"]],
    [
      ["a", "a", "b", "b"],
      ["a", "a", "b", "b"],
      ["c", "c", "d", "d"],
      ["c", "c", "d", "d"],
    ],
  );
}

/** Op elke cel van tuinhuis-4x4 hoogstens één object; meer cellen bij elkaar in één kamer. */
function everyTypeAsTwoCellObject(type: ObjectType): Puzzle {
  // [2, 0] en [2, 1] liggen allebei in de Hal.
  return puzzleWithObject(type, [[2, 0], [2, 1]]);
}

const SPEC_TYPE = new Map(SPEC_OBJECTS.map(([type, name, blocking]) => [type, { name, blocking }]));

/** Alle borden waar het orakel op wordt losgelaten, met een naam voor in de testnaam. */
function boardsUnderTest(): Array<[name: string, puzzle: Puzzle]> {
  const boards: Array<[string, Puzzle]> = GOLDEN_NAMES.map((name) => [name, golden(name)]);
  boards.push(["testpuzzel 2×2", puzzle2x2()]);
  boards.push(["L-vormige kamer", lShapedBoard()]);
  boards.push(["negen kamers van één cel", nineRoomsBoard()]);
  boards.push(["kamernamen met HTML-tekens", hostileNamesBoard()]);
  for (const size of [2, 3, 5, 7, 10, 12]) boards.push([`twee kamers op ${size}×${size}`, twoRoomBoard(size)]);
  // Twee aangrenzende objecten van hetzelfde type in één kamer, en een blokkerend object naast een andere kamer.
  boards.push(["twee aangrenzende kasten in één kamer", { ...golden("tuinhuis-4x4"), objects: [{ type: "cabinet", cells: [[2, 0]] }, { type: "cabinet", cells: [[2, 1]] }] }]);
  boards.push(["blokkerend object aan een muur", { ...golden("tuinhuis-4x4"), objects: [{ type: "tv", cells: [[1, 1], [2, 1]] }] }]);
  boards.push(["object op de eerste cel van een kamer", { ...golden("tuinhuis-4x4"), objects: [{ type: "bed", cells: [[1, 0]] }, { type: "barrel", cells: [[0, 0]] }] }]);
  for (const [type] of SPEC_OBJECTS) boards.push([`tweecellig object van type ${type}`, everyTypeAsTwoCellObject(type)]);
  for (const size of [4, 5, 6]) {
    for (let index = 1; index <= 10; index++) {
      boards.push([`generator preview:${index} op ${size}×${size}`, generateBoard(`preview:${index}`, { size }).puzzle]);
    }
  }
  return boards;
}

const BOARDS = boardsUnderTest();

/** Alles wat het orakel van één bord eist, in één keer; elke eis noemt zijn spec-ID in de melding. */
function assertBoardMatchesSpec(puzzle: Puzzle): void {
  const n = puzzle.size;
  const html = renderBoard(puzzle);
  const buttons = cells(html);
  const drawn = views(html, puzzle);
  const labels = drawnRoomNames(html, n);

  // UI-BOARD: N² knoppen, en niets anders is een knop; leesvolgorde.
  assert.equal(buttons.length, n * n, "UI-BOARD: aantal cellen");
  assert.equal(count(html, "<button"), n * n, "UI-BOARD: alleen cellen zijn knoppen");

  const typeAt = new Map<string, ObjectType>();
  for (const object of puzzle.objects) for (const [r, c] of object.cells) typeAt.set(`${r},${c}`, object.type);
  const roomIndex = (r: number, c: number): number => puzzle.rooms.findIndex((room) => room.id === puzzle.roomGrid[r]?.[c]);

  const seenRooms = new Set<number>();
  const firstCellOf = new Map<number, string>();
  const names = new Set<string>();
  buttons.forEach((button, index) => {
    const r = Math.floor(index / n);
    const c = index % n;
    const at = `[${r}, ${c}]`;
    assert.equal(button.attrs["data-row"], String(r), `UI-BOARD: data-row van ${at}`);
    assert.equal(button.attrs["data-col"], String(c), `UI-BOARD: data-col van ${at}`);

    // UI-BOARD, UI-COORD, UI-BLOCK: de volledige toegankelijke naam, uitgeschreven uit de spec.
    const room = puzzle.rooms[roomIndex(r, c)];
    assert.ok(room, `de kamer van ${at}`);
    const type = typeAt.get(`${r},${c}`);
    const spec = type === undefined ? undefined : SPEC_TYPE.get(type);
    const expected = [`Rij ${r + 1}, kolom ${c + 1}`, room.name];
    if (spec !== undefined) expected.push(spec.name);
    if (spec?.blocking) expected.push("hier kan niemand staan");
    assert.equal(nameOf(button), expected.join(", "), `UI-BOARD/UI-COORD/UI-BLOCK: naam van ${at}`);
    assert.ok(!names.has(nameOf(button)), `UI-COORD: dubbele naam ${nameOf(button)}`);
    names.add(nameOf(button));

    // UI-BLOCK: gearceerd precies bij een blokkerend object (R-OBJ-1, R-OBJ-2).
    assert.equal(button.classes.includes("blocked"), spec?.blocking === true, `UI-BLOCK: arcering van ${at}`);
    for (const view of drawn) assert.equal(view.hatchLines([r, c]) > 0, spec?.blocking === true, `UI-BLOCK: getekende arcering van ${at}`);

    // UI-ICON: een meubel van het eigen type op elke cel met een object, anders geen.
    for (const view of drawn) assert.deepEqual(view.furniture([r, c]), type === undefined ? [] : [type], `UI-ICON: meubel op ${at}`);

    // UI-ROOM: kleur i mod 8 op de plaats van de kamer in rooms.
    for (const view of drawn) assert.deepEqual(view.floors([r, c]), [`room-color-${roomIndex(r, c) % 8}`], `UI-ROOM: kleur van ${at}`);

    // UI-ROOM: de zichtbare naam staat op de eerste cel van de kamer in leesvolgorde, en alleen daar.
    const shown = labels.filter(({ cell }) => cell[0] === r && cell[1] === c);
    const isFirst = !seenRooms.has(roomIndex(r, c));
    seenRooms.add(roomIndex(r, c));
    if (isFirst) firstCellOf.set(roomIndex(r, c), at);
    assert.deepEqual(shown.map((label) => unescapeHtml(label.html)), isFirst ? [room.name] : [], `UI-ROOM: naam op ${at}`);

    // UI-WALL: dik precies als de buur in een andere kamer ligt, anders dun.
    for (const view of drawn) {
      for (const [other, room] of [[[r - 1, c], puzzle.roomGrid[r - 1]?.[c]], [[r, c - 1], puzzle.roomGrid[r]?.[c - 1]]] as Array<[Cell, string | undefined]>) {
        if (room === undefined) continue;
        const differs = room !== puzzle.roomGrid[r]?.[c];
        assert.equal(view.thickBetween(other, [r, c]), differs, `UI-WALL: tussen [${other}] en ${at}`);
        assert.ok(differs || view.thinBetween(other, [r, c]), `UI-WALL: geen dunne lijn tussen [${other}] en ${at}`);
      }
    }
    // Daar staat een pion hoger (op een meubel) of is hij kleiner (onder een kamernaam).
    assert.equal(button.classes.includes("furnished"), type !== undefined, `UI-CHIP: furnished op ${at}`);
    assert.equal(button.classes.includes("named"), isFirst, `UI-CHIP: named op ${at}`);
    assert.deepEqual(button.classes.filter((name) => !["cell", "blocked", "furnished", "named", "long-name"].includes(name)), [], `ALG: onverwachte klasse op ${at}`);
  });
  assert.equal(seenRooms.size, puzzle.rooms.length, "UI-ROOM: elke kamer heeft een cel");
  assert.equal(withClass(html, "room-name").length, puzzle.rooms.length, "UI-ROOM: elke naam precies één keer");

  for (const view of drawn) assert.ok(view.outerWall(), "UI-WALL: de dikke lijn rond het bord");

  // UI-AXIS: 1 tot en met N, in volgorde, geen tekstsortering.
  const numbers = Array.from({ length: n }, (_, index) => String(index + 1));
  assert.deepEqual(axisNumbers(html, "axis-cols"), numbers, "UI-AXIS: kolommen");
  assert.deepEqual(axisNumbers(html, "axis-rows"), numbers, "UI-AXIS: rijen");

  // UI-BLOCK: de legenda staat er altijd, ook zonder objecten.
  const legend = withClass(renderLegend(), "legend");
  assert.equal(legend.length, 1, "UI-BLOCK: legenda");
  assert.deepEqual(
    elements(legend[0]?.inner ?? "", "li").map((item) => visibleText(item.inner).trim()),
    ["Hier kan niemand staan", "Muur tussen kamers", "Rij of kolom al bezet"],
  );

  // ALG: niets dat uitvoert of iets van buiten ophaalt, en geen dubbele id's.
  // De waarden van attributen en de tekst tussen de tags zijn data (een kamernaam mag "onclick=" zeggen, ge-escapet);
  // alleen de tags en de namen van hun attributen mogen niets uitvoeren of ophalen.
  const markup = [...html.matchAll(/<[^>]*>/g)].map((tag) => tag[0].replace(/="[^"]*"/g, '=""')).join("");
  assert.doesNotMatch(markup, /<script|<iframe|<img|<link|<style|<use|<image|\son\w+\s*=|\bhref=|\bsrc=|\bxlink/i, "ALG: geen script of extern verzoek");
  assert.doesNotMatch(html.replace(/="[^"]*"/g, '=""'), /https?:|javascript:|\/\//i, "ALG: geen URL");
  const ids = [...html.matchAll(/\sid="([^"]*)"/g)].map((match) => match[1]);
  assert.equal(new Set(ids).size, ids.length, "ALG: dubbele id's");
}

for (const [name, puzzle] of BOARDS) {
  test(`UI-BOARD: ${name}: elke cel, naam, kleur, muur, meubel, arcering en nummer klopt met de puzzel (orakel uit de spec)`, () => {
    assertBoardMatchesSpec(puzzle);
  });
}

test("UI-BOARD: het orakel dekt borden van 2 tot en met 12 cellen breed, met 1 tot en met 18 objecttypen en tot en met 9 kamers", () => {
  const sizes = new Set(BOARDS.map(([, puzzle]) => puzzle.size));
  for (const size of [2, 3, 4, 5, 6, 7, 10, 12]) assert.ok(sizes.has(size), `geen bord van ${size}`);
  const types = new Set(BOARDS.flatMap(([, puzzle]) => puzzle.objects.map((object) => object.type)));
  assert.equal(types.size, 18);
  assert.ok(BOARDS.some(([, puzzle]) => puzzle.rooms.length === 9));
  assert.ok(BOARDS.filter(([name]) => name.startsWith("generator")).length === 30);
});

test("UI-COORD: op een bord van 10 × 10 heet de laatste cel 'Rij 10, kolom 10' en is 'kolom 1' geen beginstuk van 'kolom 10'", () => {
  const puzzle = twoRoomBoard(10);
  const buttons = cells(renderBoard(puzzle));
  assert.equal(nameOf(buttons[0] as Element), "Rij 1, kolom 1, West");
  assert.equal(nameOf(buttons[9] as Element), "Rij 1, kolom 10, Oost");
  assert.equal(nameOf(buttons[90] as Element), "Rij 10, kolom 1, West");
  assert.equal(nameOf(buttons[99] as Element), "Rij 10, kolom 10, Oost");
  assert.equal(cellCoordinate([9, 9]), "Rij 10, kolom 10");
  assert.equal(cellCoordinate([0, 0]), "Rij 1, kolom 1");
  assert.equal(cellCoordinate([3, 0]), "Rij 4, kolom 1");
});

test("UI-AXIS: bij N = 10 staan de nummers numeriek gesorteerd (1, 2, ... 9, 10), niet als tekst (1, 10, 2, ...)", () => {
  const html = renderBoard(twoRoomBoard(10));
  assert.deepEqual(axisNumbers(html, "axis-cols"), ["1", "2", "3", "4", "5", "6", "7", "8", "9", "10"]);
  assert.deepEqual(axisNumbers(html, "axis-rows"), ["1", "2", "3", "4", "5", "6", "7", "8", "9", "10"]);
});

test("UI-ROOM: de eerste cel van een L-vormige kamer is de eerste in leesvolgorde, [0, 2], niet de eerste in kolomvolgorde, [1, 0]", () => {
  const html = renderBoard(lShapedBoard());
  assert.deepEqual(cellsShowing(html, 4, "Atelier"), ["0,2"]);
  assert.deepEqual(cellsShowing(html, 4, "Bar"), ["0,0"]);
  assert.deepEqual(cellsShowing(html, 4, "Garage"), ["2,0"]);
  assert.deepEqual(cellsShowing(html, 4, "Hal"), ["0,3"]);
});

test("UI-WALL: een muur loopt alleen langs een zijde: in een L-vormige kamer is de binnenhoek diagonaal geen muur", () => {
  const puzzle = lShapedBoard();
  // Atelier [0, 2] en [1, 1] raken elkaar alleen diagonaal; [0, 1] (Bar) ligt in de binnenhoek van de L.
  assert.equal(thickBetween(puzzle, [0, 1], [0, 2]), true);
  assert.equal(thickBetween(puzzle, [0, 1], [1, 1]), true);
  assert.equal(thickBetween(puzzle, [0, 2], [1, 2]), false);
  assert.equal(thickBetween(puzzle, [1, 1], [1, 2]), false);
  // Elke cel van de rij eronder, [2, 0] tot en met [2, 2], heeft een muur boven zich, de Garage niet onderling.
  for (const c of [0, 1, 2]) assert.equal(thickBetween(puzzle, [1, c], [2, c]), true);
  assert.equal(thickBetween(puzzle, [2, 0], [3, 0]), false);
});

test("UI-WALL: een kamer van één cel heeft aan elke zijde die niet de rand is een muur", () => {
  const puzzle = nineRoomsBoard();
  // Het midden [1, 1]: vier buren, vier muren.
  assert.equal(thickBetween(puzzle, [0, 1], [1, 1]), true);
  assert.equal(thickBetween(puzzle, [1, 0], [1, 1]), true);
  assert.equal(thickBetween(puzzle, [1, 1], [1, 2]), true);
  assert.equal(thickBetween(puzzle, [1, 1], [2, 1]), true);
});

test("UI-ROOM: negen kamers in een andere volgorde dan hun eerste cel: kleur volgt rooms, de negende krijgt weer kleur 0", () => {
  const puzzle = nineRoomsBoard();
  // Kamer i (index in rooms) ligt op cel 8 - i in leesvolgorde.
  const expected = Array.from({ length: 9 }, (_, cell) => [`room-color-${(8 - cell) % 8}`]);
  const colors = floorColors(puzzle);
  assert.deepEqual(colors, expected);
  assert.deepEqual(colors[8], ["room-color-0"], "kamer 0");
  assert.deepEqual(colors[0], ["room-color-0"], "kamer 8 deelt kleur 0 met kamer 0");
  assert.deepEqual(colors[1], ["room-color-7"], "kamer 7");
});

test("UI-ICON: een object van twee cellen toont in beide cellen een meubel van zijn type en noemt zijn naam, en is geen muur (R-OBJ-3, UI-WALL)", () => {
  for (const [type, name, blocking] of SPEC_OBJECTS) {
    const puzzle = everyTypeAsTwoCellObject(type);
    const html = renderBoard(puzzle);
    assertFurniture(puzzle, html);
    for (const button of [cellAt(html, 4, [2, 0]), cellAt(html, 4, [2, 1])]) {
      assert.ok(nameOf(button).includes(`, ${name}`), nameOf(button));
      assert.equal(nameOf(button).endsWith(", hier kan niemand staan"), blocking, nameOf(button));
    }
    assert.equal(thickBetween(puzzle, [2, 0], [2, 1]), false, type);
  }
});

test("UI-BLOCK: de legenda staat er ook bij een bord zonder enig object, en bevat geen knop", () => {
  const html = renderPlay(twoRoomBoard(3));
  const legend = withClass(html, "legend");
  assert.equal(legend.length, 1);
  assert.equal(count(legend[0]?.inner ?? "", "<button"), 0);
  assert.equal(count(html, "data-furniture="), 0);
});

test("UI-BOARD: er staat geen persoon op het bord: geen naam of fiche van een persoon in de HTML", () => {
  for (const name of GOLDEN_NAMES) {
    const puzzle = golden(name);
    const html = renderBoard(puzzle);
    for (const person of puzzle.persons) {
      assert.doesNotMatch(html, new RegExp(`(?<![\\p{L}])${person.name}(?![\\p{L}])`, "u"), `${name}: ${person.name}`);
    }
    assert.doesNotMatch(html, /aria-pressed|chip|fiche/i);
  }
});

test("ALG: kamernamen met & ' \" < > komen ongeschonden terug na het lezen van de HTML, zonder extra elementen of attributen", () => {
  const puzzle = hostileNamesBoard();
  const html = renderBoard(puzzle);
  assert.equal(cells(html).length, 16);
  assert.ok(!html.includes("<b>"), "een naam is als HTML in de pagina gekomen");
  assert.ok(!html.includes('onclick="'));
  for (const room of puzzle.rooms) {
    assert.equal(cellsShowing(html, 4, room.name).length, 1, room.name);
  }
  for (const cell of cells(html)) {
    assert.deepEqual(Object.keys(cell.attrs).sort(), ["aria-label", "class", "data-col", "data-row", "style", "tabindex", "type"], nameOf(cell));
  }
  assert.equal(nameOf(cellAt(html, 4, [0, 0])), "Rij 1, kolom 1, A&B");
  assert.equal(nameOf(cellAt(html, 4, [0, 2])), "Rij 1, kolom 3, Tom's");
  assert.equal(nameOf(cellAt(html, 4, [2, 0])), 'Rij 3, kolom 1, Bar" onclick="alert(1)');
  assert.equal(nameOf(cellAt(html, 4, [2, 2])), "Rij 3, kolom 3, <b>vet</b>");
});

/** Maakt een object en alles erin onveranderbaar, zodat elke wijziging een TypeError geeft. */
function deepFreeze<T>(value: T): T {
  if (typeof value === "object" && value !== null) {
    for (const inner of Object.values(value)) deepFreeze(inner);
    Object.freeze(value);
  }
  return value;
}

test("ALG: renderBoard wijzigt zijn invoer niet: ook een diep bevroren puzzel geeft dezelfde HTML als een gewone", () => {
  for (const [name, puzzle] of BOARDS) {
    const plain = renderBoard(puzzle);
    assert.equal(renderBoard(deepFreeze(structuredClone(puzzle))), plain, name);
  }
});

test("ALG: de kamers hoeven niet gesorteerd of in de volgorde van het bord te staan: renderBoard sorteert rooms niet", () => {
  const puzzle = nineRoomsBoard();
  const before = puzzle.rooms.map((room) => room.id);
  renderBoard(puzzle);
  assert.deepEqual(puzzle.rooms.map((room) => room.id), before);
});
