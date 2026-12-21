import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { OBJECT_CATALOG, type ObjectType } from "../model/catalog.js";
import { parsePuzzle, type Cell, type Puzzle } from "../model/puzzle.js";
import { validatePuzzle } from "../model/validate-puzzle.js";
import { BOARD_CSS, LINE_WIDTH_PX, ROOM_PALETTE, WALL_WIDTH_PX } from "./board-css.js";
import { generateBoard } from "../generator/generate-board.js";
import { cellCoordinate, renderBoard } from "./board.js";

/*
 * De plattegrond (spec §9.2: UI-BOARD, UI-COORD, UI-AXIS, UI-ROOM, UI-WALL, UI-ICON en
 * UI-BLOCK). De verwachtingen in dit bestand zijn uitgeschreven uit de spec, de story (#64)
 * en de golden fixtures, niet uit de code. Deze tests lezen de HTML die `renderBoard`
 * teruggeeft; dat de stijlen in een echte browser ook dikke lijnen, arcering en kleuren
 * geven, bewijst e2e/plattegrond.spec.ts.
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

test("UI-AXIS: de kolomnummers staan in een rij boven het bord en de rijnummers in een kolom links ervan", () => {
  // De stijl legt de richting vast; e2e/plattegrond.spec.ts meet de plaats in de browser.
  assert.match(cssRule(".axis-cols"), /grid-template-columns:repeat\(var\(--board-size\)/);
  assert.match(cssRule(".axis-rows"), /grid-template-rows:repeat\(var\(--board-size\)/);
  assert.match(renderBoard(golden("tuinhuis-4x4")), /style="--board-size:4"/);
  assert.match(renderBoard(golden("feest-6x6")), /style="--board-size:6"/);
});

// ---------------------------------------------------------------------------
// UI-ROOM
// ---------------------------------------------------------------------------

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

/** De cellen (als "r,c") waarin de zichtbare naam `room` staat. */
function cellsShowing(html: string, size: number, room: string): string[] {
  return cells(html).flatMap((cell, index) =>
    visibleText(cell.inner).split("\n").includes(room) ? [`${Math.floor(index / size)},${index % size}`] : [],
  );
}

for (const [fixture, room, cell] of ROOM_NAME_CELLS) {
  test(`UI-ROOM: in ${fixture} staat de naam "${room}" precies één keer zichtbaar, in cel [${cell.join(", ")}]`, () => {
    const puzzle = golden(fixture);
    const html = renderBoard(puzzle);
    assert.deepEqual(cellsShowing(html, puzzle.size, room), [cell.join(",")]);
    assert.equal(visibleText(html).split("\n").filter((line) => line === room).length, 1);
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
  const runs = (html: string): Record<string, string> =>
    Object.fromEntries(withClass(html, "room-name").map((label) => [unescapeHtml(label.inner), label.attrs.style ?? ""]));
  assert.deepEqual(runs(renderBoard(golden("landhuis-6x6"))), {
    Woonkamer: "--room-run:3",
    Keuken: "--room-run:3",
    Hal: "--room-run:2",
    Bibliotheek: "--room-run:2",
    Serre: "--room-run:2",
    Eetkamer: "--room-run:2",
  });
  assert.deepEqual(runs(renderBoard(golden("tuinhuis-4x4"))), {
    Keuken: "--room-run:4",
    Hal: "--room-run:2",
    Serre: "--room-run:2",
  });
  // Een kamer van één cel breed, en een kamer die rechts aan een andere kamer grenst: alleen de eigen cel.
  assert.deepEqual(runs(renderBoard(puzzle2x2())), { Hal: "--room-run:2", Kelder: "--room-run:1" });
  assert.match(cssRule(".room-name"), /max-width:calc\(var\(--room-run,1\)\*100% - \d+px\)/);
  assert.match(cssRule(".room-name"), /overflow-wrap:anywhere/);
});

/** De kleurklassen (`room-color-i`) van een cel. */
function colorClasses(cell: Element): string[] {
  return cell.classes.filter((name) => name.startsWith("room-color-"));
}

test("UI-ROOM: het palet heeft 8 verschillende kleuren, en elke kleurklasse krijgt in de stijl haar kleur uit het palet", () => {
  assert.equal(ROOM_PALETTE.length, 8);
  assert.equal(new Set(ROOM_PALETTE.map((color) => color.toLowerCase())).size, 8);
  ROOM_PALETTE.forEach((color, index) => {
    assert.match(color, /^#[0-9a-f]{6}$/i);
    assert.equal(cssRule(`.room-color-${index}`), `background-color:${color}`);
  });
  assert.doesNotMatch(BOARD_CSS, /\.room-color-8\b/);
});

test("UI-ROOM: in landhuis-6x6 met zes kamers hebben alle cellen van één kamer dezelfde kleur: kamer i krijgt kleur i (besluit V62)", () => {
  const puzzle = golden("landhuis-6x6");
  assert.equal(puzzle.rooms.length, 6);
  const html = renderBoard(puzzle);
  const flat = puzzle.roomGrid.flat();
  cells(html).forEach((cell, index) => {
    const roomIndex = puzzle.rooms.findIndex((room) => room.id === flat[index]);
    assert.deepEqual(colorClasses(cell), [`room-color-${roomIndex}`], nameOf(cell));
  });
  // Zes kamers, zes verschillende kleuren.
  assert.equal(new Set(cells(html).map((cell) => colorClasses(cell).join())).size, 6);
});

test("UI-ROOM: met meer dan 8 kamers begint het palet opnieuw: kamer i krijgt kleur i mod 8 (besluit V62)", () => {
  const html = renderBoard(puzzleWithSixteenRooms());
  const expected = Array.from({ length: 16 }, (_, index) => [`room-color-${index % 8}`]);
  assert.deepEqual(cells(html).map(colorClasses), expected);
});

test("UI-ROOM: de kleur volgt de volgorde van rooms, niet de plaats op het bord", () => {
  const puzzle = golden("tuinhuis-4x4");
  // Zelfde bord, kamers in omgekeerde volgorde: Serre is nu kamer 0, Keuken kamer 2.
  const reversed: Puzzle = { ...puzzle, rooms: [...puzzle.rooms].reverse() };
  assert.deepEqual(colorClasses(cellAt(renderBoard(puzzle), 4, [0, 0])), ["room-color-0"]);
  assert.deepEqual(colorClasses(cellAt(renderBoard(reversed), 4, [0, 0])), ["room-color-2"]);
  assert.deepEqual(colorClasses(cellAt(renderBoard(reversed), 4, [3, 3])), ["room-color-0"]);
});

// ---------------------------------------------------------------------------
// UI-WALL
// ---------------------------------------------------------------------------

/** Is de lijn tussen twee orthogonaal aangrenzende cellen dik? De lijn hoort bij de onderste of de rechtercel. */
function thickBetween(html: string, size: number, a: Cell, b: Cell): boolean {
  const [first, second] = a[0] < b[0] || a[1] < b[1] ? [a, b] : [b, a];
  const side = first[0] === second[0] ? "wall-left" : "wall-top";
  assert.equal(Math.abs(first[0] - second[0]) + Math.abs(first[1] - second[1]), 1, "de cellen zijn geen buren");
  return cellAt(html, size, second).classes.includes(side);
}

for (const fixture of GOLDEN_NAMES) {
  test(`UI-WALL: in ${fixture} is de lijn tussen twee buurcellen dik als en alleen als ze in verschillende kamers liggen`, () => {
    const puzzle = golden(fixture);
    const html = renderBoard(puzzle);
    const n = puzzle.size;
    let walls = 0;
    for (let r = 0; r < n; r++) {
      for (let c = 0; c < n; c++) {
        const room = puzzle.roomGrid[r]?.[c];
        if (c + 1 < n) {
          const differs = puzzle.roomGrid[r]?.[c + 1] !== room;
          assert.equal(thickBetween(html, n, [r, c], [r, c + 1]), differs, `[${r}, ${c}] en [${r}, ${c + 1}]`);
          walls += differs ? 1 : 0;
        }
        if (r + 1 < n) {
          const differs = puzzle.roomGrid[r + 1]?.[c] !== room;
          assert.equal(thickBetween(html, n, [r, c], [r + 1, c]), differs, `[${r}, ${c}] en [${r + 1}, ${c}]`);
          walls += differs ? 1 : 0;
        }
      }
    }
    assert.ok(walls > 0, "de fixture heeft geen enkele muur");
    // De rand van het bord is van het bord zelf: de bovenste rij en de linkerkolom tekenen daar geen lijn.
    for (const cell of cells(html)) {
      assert.ok(cell.attrs["data-row"] !== "0" || !cell.classes.includes("wall-top"), nameOf(cell));
      assert.ok(cell.attrs["data-col"] !== "0" || !cell.classes.includes("wall-left"), nameOf(cell));
    }
  });
}

test("UI-WALL: in feest-6x6 dik tussen [0, 2] en [0, 3], [1, 0] en [2, 0], [2, 3] en [2, 4]; dun tussen [0, 0] en [0, 1]", () => {
  const html = renderBoard(golden("feest-6x6"));
  assert.equal(thickBetween(html, 6, [0, 2], [0, 3]), true);
  assert.equal(thickBetween(html, 6, [1, 0], [2, 0]), true);
  assert.equal(thickBetween(html, 6, [2, 3], [2, 4]), true);
  assert.equal(thickBetween(html, 6, [0, 0], [0, 1]), false);
});

test("UI-WALL: de stijl tekent een muur en de rand rond het bord dik, en de lijn binnen een kamer dun", () => {
  assert.ok(WALL_WIDTH_PX >= 3 * LINE_WIDTH_PX, "een muur is duidelijk dikker dan een gewone lijn");
  assert.ok(LINE_WIDTH_PX >= 1);
  const wall = new RegExp(`:${WALL_WIDTH_PX}px solid `);
  const line = new RegExp(`:${LINE_WIDTH_PX}px solid `);
  assert.match(cssRule(".board"), new RegExp(`(^|;)border${wall.source}`));
  assert.match(cssRule(".cell.wall-top"), new RegExp(`^border-top${wall.source}`));
  assert.match(cssRule(".cell.wall-left"), new RegExp(`^border-left${wall.source}`));
  assert.match(cssRule(".cell"), new RegExp(`(^|;)border-top${line.source}`));
  assert.match(cssRule(".cell"), new RegExp(`(^|;)border-left${line.source}`));
  // Aan de rand van het bord tekent de cel zelf geen lijn: daar staat de rand van het bord.
  assert.equal(cssRule('.cell[data-row="0"]'), "border-top:0");
  assert.equal(cssRule('.cell[data-col="0"]'), "border-left:0");
});

test("UI-WALL: een object van meer cellen is geen muur: de lijn tussen de tafelcellen [1, 3] en [1, 4] in feest-6x6 is dun", () => {
  const puzzle = golden("feest-6x6");
  assert.deepEqual(
    puzzle.objects.find((object) => object.type === "table"),
    { type: "table", cells: [[1, 3], [1, 4]] },
  );
  assert.equal(thickBetween(renderBoard(puzzle), 6, [1, 3], [1, 4]), false);
});

test("UI-WALL: objecten veranderen niets aan de muren: zonder objecten staan dezelfde lijnen dik", () => {
  const puzzle = golden("feest-6x6");
  const walls = (html: string): string[][] => cells(html).map((cell) => cell.classes.filter((name) => name.startsWith("wall-")));
  assert.equal(walls(renderBoard(puzzle)).length, 36);
  assert.deepEqual(walls(renderBoard(puzzle)), walls(renderBoard({ ...puzzle, objects: [] })));
});

// ---------------------------------------------------------------------------
// UI-ICON
// ---------------------------------------------------------------------------

/** De typen van de iconen in een cel (`data-icon`). */
function iconsIn(cell: Element): string[] {
  return elements(cell.inner, "svg").map((svg) => svg.attrs["data-icon"] ?? "");
}

test("UI-ICON: beide cellen van de tafel op [1, 3] en [1, 4] in feest-6x6 tonen het icoon van table en heten tafel", () => {
  const html = renderBoard(golden("feest-6x6"));
  for (const cell of [[1, 3], [1, 4]] as Cell[]) {
    const button = cellAt(html, 6, cell);
    assert.deepEqual(iconsIn(button), ["table"]);
    assert.ok(nameOf(button).includes("tafel"), nameOf(button));
  }
  // De twee cellen tonen hetzelfde icoon.
  assert.equal(
    elements(cellAt(html, 6, [1, 3]).inner, "svg")[0]?.inner,
    elements(cellAt(html, 6, [1, 4]).inner, "svg")[0]?.inner,
  );
});

test("UI-ICON: in feest-6x6 heeft precies elke cel met een object een icoon van zijn type", () => {
  const puzzle = golden("feest-6x6");
  const expected = new Map<string, string>();
  for (const object of puzzle.objects) {
    for (const [r, c] of object.cells) expected.set(`${r},${c}`, object.type);
  }
  assert.equal(expected.size, 7);
  const buttons = cells(renderBoard(puzzle));
  assert.equal(buttons.length, 36);
  buttons.forEach((cell, index) => {
    const type = expected.get(`${Math.floor(index / 6)},${index % 6}`);
    assert.deepEqual(iconsIn(cell), type === undefined ? [] : [type], nameOf(cell));
  });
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
  test(`UI-ICON: een cel met een object van type ${type} toont zijn icoon en heet "${name}"`, () => {
    const html = renderBoard(puzzleWithObject(type));
    const cell = cellAt(html, 4, [1, 1]);
    assert.deepEqual(iconsIn(cell), [type]);
    assert.equal(
      nameOf(cell),
      blocking ? `Rij 2, kolom 2, Hal, ${name}, hier kan niemand staan` : `Rij 2, kolom 2, Hal, ${name}`,
    );
    // Alleen die ene cel heeft een icoon.
    assert.equal(count(html, "<svg"), 1);
  });
}

test("UI-ICON: elk van de 18 objecttypen heeft een ander icoon", () => {
  const drawings = SPEC_OBJECTS.map(([type]) => {
    const svg = elements(cellAt(renderBoard(puzzleWithObject(type)), 4, [1, 1]).inner, "svg")[0];
    assert.ok(svg, type);
    assert.ok(/<(path|rect|circle|ellipse)\b/.test(svg.inner), `het icoon van ${type} tekent niets`);
    return svg.inner;
  });
  assert.equal(new Set(drawings).size, 18);
});

test("UI-ICON: een icoon is versiering: de naam van het object staat in de toegankelijke naam van de cel", () => {
  const html = renderBoard(golden("feest-6x6"));
  const icons = elements(html, "svg");
  assert.equal(icons.length, 7);
  for (const icon of icons) {
    assert.equal(icon.attrs["aria-hidden"], "true");
  }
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

test("UI-BLOCK: de stijl arceert een geblokkeerde cel, en alleen die", () => {
  assert.match(cssRule(".cell.blocked"), /^background-image:repeating-linear-gradient\(/);
  assert.equal(count(BOARD_CSS, "repeating-linear-gradient("), 2, "alleen de cel en het vakje in de legenda zijn gearceerd");
  assert.match(cssRule(".legend-blocked"), /background-image:repeating-linear-gradient\(/);
});

test('UI-BLOCK: bij het bord staat een legenda met "Hier kan niemand staan" en "Muur tussen kamers", en daarna "Rij of kolom al bezet" (UI-DIM)', () => {
  for (const puzzle of [golden("feest-6x6"), golden("atelier-6x6"), puzzle2x2()]) {
    const html = renderBoard(puzzle);
    const legend = withClass(html, "legend");
    assert.equal(legend.length, 1);
    const items = elements(legend[0]?.inner ?? "", "li").map((item) => visibleText(item.inner).trim());
    assert.deepEqual(items, ["Hier kan niemand staan", "Muur tussen kamers", "Rij of kolom al bezet"]);
    // De legenda staat bij het bord, niet erin: ze volgt na de laatste cel.
    assert.ok(html.indexOf('class="legend"') > html.lastIndexOf("</button>"));
  }
});

test("UI-BLOCK: het vakje van de muur in de legenda is even dik als een muur", () => {
  assert.match(cssRule(".legend-wall"), new RegExp(`(^|;)height:${WALL_WIDTH_PX}px(;|$)`));
});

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
  assert.deepEqual(Object.keys(first.attrs).sort(), ["aria-label", "class", "data-col", "data-row", "tabindex", "type"]);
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

    // UI-ICON: een icoon van het eigen type op elke cel met een object, anders geen.
    assert.deepEqual(iconsIn(button), type === undefined ? [] : [type], `UI-ICON: iconen van ${at}`);

    // UI-ROOM: kleur i mod 8 op de plaats van de kamer in rooms.
    assert.deepEqual(colorClasses(button), [`room-color-${roomIndex(r, c) % 8}`], `UI-ROOM: kleur van ${at}`);

    // UI-ROOM: de zichtbare naam staat op de eerste cel van de kamer in leesvolgorde, en alleen daar.
    const shown = withClass(button.inner, "room-name");
    const isFirst = !seenRooms.has(roomIndex(r, c));
    seenRooms.add(roomIndex(r, c));
    if (isFirst) firstCellOf.set(roomIndex(r, c), at);
    assert.deepEqual(shown.map((label) => unescapeHtml(label.inner)), isFirst ? [room.name] : [], `UI-ROOM: naam op ${at}`);

    // UI-WALL: dik boven/links precies als de buur in een andere kamer ligt; aan de rand niets.
    const above = r > 0 && puzzle.roomGrid[r - 1]?.[c] !== puzzle.roomGrid[r]?.[c];
    const left = c > 0 && puzzle.roomGrid[r]?.[c - 1] !== puzzle.roomGrid[r]?.[c];
    assert.equal(button.classes.includes("wall-top"), above, `UI-WALL: boven ${at}`);
    assert.equal(button.classes.includes("wall-left"), left, `UI-WALL: links van ${at}`);
    assert.deepEqual(
      button.classes.filter((name) => !["cell", "blocked", "wall-top", "wall-left"].includes(name) && !name.startsWith("room-color-")),
      [],
      `ALG: onverwachte klasse op ${at}`,
    );
  });
  assert.equal(seenRooms.size, puzzle.rooms.length, "UI-ROOM: elke kamer heeft een cel");
  assert.equal(withClass(html, "room-name").length, puzzle.rooms.length, "UI-ROOM: elke naam precies één keer");

  // UI-AXIS: 1 tot en met N, in volgorde, geen tekstsortering.
  const numbers = Array.from({ length: n }, (_, index) => String(index + 1));
  assert.deepEqual(axisNumbers(html, "axis-cols"), numbers, "UI-AXIS: kolommen");
  assert.deepEqual(axisNumbers(html, "axis-rows"), numbers, "UI-AXIS: rijen");

  // UI-BLOCK: de legenda staat er altijd, ook zonder objecten.
  const legend = withClass(html, "legend");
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
  test(`UI-BOARD: ${name}: elke cel, naam, kleur, muur, icoon, arcering en nummer klopt met de puzzel (orakel uit de spec)`, () => {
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
  const html = renderBoard(lShapedBoard());
  // Atelier [0, 2] en [1, 1] raken elkaar alleen diagonaal; [0, 1] (Bar) ligt in de binnenhoek van de L.
  assert.equal(thickBetween(html, 4, [0, 1], [0, 2]), true);
  assert.equal(thickBetween(html, 4, [0, 1], [1, 1]), true);
  assert.equal(thickBetween(html, 4, [0, 2], [1, 2]), false);
  assert.equal(thickBetween(html, 4, [1, 1], [1, 2]), false);
  // Elke cel van de rij eronder, [2, 0] tot en met [2, 2], heeft een muur boven zich, de Garage niet onderling.
  for (const c of [0, 1, 2]) assert.equal(thickBetween(html, 4, [1, c], [2, c]), true);
  assert.equal(thickBetween(html, 4, [2, 0], [3, 0]), false);
});

test("UI-WALL: een kamer van één cel heeft aan elke zijde die niet de rand is een muur", () => {
  const html = renderBoard(nineRoomsBoard());
  // Het midden [1, 1]: vier buren, vier muren.
  assert.equal(thickBetween(html, 3, [0, 1], [1, 1]), true);
  assert.equal(thickBetween(html, 3, [1, 0], [1, 1]), true);
  assert.equal(thickBetween(html, 3, [1, 1], [1, 2]), true);
  assert.equal(thickBetween(html, 3, [1, 1], [2, 1]), true);
});

test("UI-ROOM: negen kamers in een andere volgorde dan hun eerste cel: kleur volgt rooms, de negende krijgt weer kleur 0", () => {
  const puzzle = nineRoomsBoard();
  const html = renderBoard(puzzle);
  // Kamer i (index in rooms) ligt op cel 8 - i in leesvolgorde.
  const expected = Array.from({ length: 9 }, (_, cell) => [`room-color-${(8 - cell) % 8}`]);
  assert.deepEqual(cells(html).map(colorClasses), expected);
  assert.deepEqual(colorClasses(cellAt(html, 3, [2, 2])), ["room-color-0"], "kamer 0");
  assert.deepEqual(colorClasses(cellAt(html, 3, [0, 0])), ["room-color-0"], "kamer 8 deelt kleur 0 met kamer 0");
  assert.deepEqual(colorClasses(cellAt(html, 3, [0, 1])), ["room-color-7"], "kamer 7");
});

test("UI-ICON: een tweecellig object toont op beide cellen hetzelfde icoon en zijn naam, en de lijn ertussen is dun (R-OBJ-3)", () => {
  for (const [type, name, blocking] of SPEC_OBJECTS) {
    const html = renderBoard(everyTypeAsTwoCellObject(type));
    const first = cellAt(html, 4, [2, 0]);
    const second = cellAt(html, 4, [2, 1]);
    for (const button of [first, second]) {
      assert.deepEqual(iconsIn(button), [type], type);
      assert.ok(nameOf(button).includes(`, ${name}`), nameOf(button));
      assert.equal(nameOf(button).endsWith(", hier kan niemand staan"), blocking, nameOf(button));
    }
    assert.equal(elements(first.inner, "svg")[0]?.inner, elements(second.inner, "svg")[0]?.inner, type);
    assert.equal(thickBetween(html, 4, [2, 0], [2, 1]), false, type);
  }
});

test("UI-ICON: het icoon van een type is op elke plek op het bord hetzelfde", () => {
  const drawing = (cell: Cell): string | undefined =>
    elements(cellAt(renderBoard(puzzleWithObject("fireplace", [cell])), 4, cell).inner, "svg")[0]?.inner;
  assert.ok(drawing([0, 0]));
  for (const cell of [[0, 3], [1, 1], [3, 0], [3, 3]] as Cell[]) assert.equal(drawing(cell), drawing([0, 0]), cell.join());
});

test("UI-BLOCK: de legenda staat er ook bij een bord zonder enig object, en bevat geen knop", () => {
  const html = renderBoard(twoRoomBoard(3));
  const legend = withClass(html, "legend");
  assert.equal(legend.length, 1);
  assert.equal(count(legend[0]?.inner ?? "", "<button"), 0);
  assert.equal(count(html, "<svg"), 0);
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
    assert.deepEqual(Object.keys(cell.attrs).sort(), ["aria-label", "class", "data-col", "data-row", "tabindex", "type"], nameOf(cell));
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
