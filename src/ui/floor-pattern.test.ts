import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { ROOM_NAMES } from "../model/names.js";
import { parsePuzzle, type Cell, type Puzzle } from "../model/puzzle.js";
import { BOARD_CSS, FOCUS_COLOR } from "./board-css.js";
import { drawnBoard, type DrawnBoard } from "./board-drawing-fixture.js";
import { BOARD_VIEWS, PATTERN_PALETTE, ROOM_PALETTE } from "./board-drawing.js";
import { renderBoard } from "./board.js";
import { FLOOR_PATTERNS, type FloorPattern, floorPatternIndex } from "./floor-pattern.js";
import { randomBoard } from "./random-board-fixture.js";

/*
 * De vloerpatronen (spec UI-ROOM, besluit V88; story #173). De tests lezen de getekende vloer uit de HTML
 * van `renderBoard`, punt voor punt en plat op de vloer (board-drawing-fixture.ts). Dat arcering,
 * dimmen, kruis en focusrand op elk patroon en elke kleur te zien zijn, meet e2e/vloerpatronen.spec.ts
 * in de pixels.
 */

const GOLDEN_DIR = new URL("../../src/fixtures/golden/", import.meta.url);

function golden(name: string): Puzzle {
  const parsed = parsePuzzle(readFileSync(new URL(`${name}.puzzle.json`, GOLDEN_DIR), "utf8"));
  assert.ok(parsed.ok, `golden fixture ${name} is niet in te lezen`);
  return parsed.value;
}

const GOLDEN_NAMES = readdirSync(GOLDEN_DIR).flatMap((file) => (file.endsWith(".puzzle.json") ? [file.slice(0, -".puzzle.json".length)] : []));

/** De 8 patronen, met de kamernamen uit de kamerlijst (§2.5) erbij: de verdeling uit story #173. */
const EXPECTED: ReadonlyArray<readonly [pattern: string, rooms: readonly string[]]> = [
  ["planken", ["Woonkamer", "Slaapkamer", "Logeerkamer", "Bar"]],
  ["schaakbordtegels", ["Keuken", "Badkamer", "Washok"]],
  ["grote ruiten", ["Balzaal", "Eetkamer"]],
  ["tapijt met kleine ruitjes", ["Hal", "Biljartkamer"]],
  ["blokparket", ["Bibliotheek", "Werkkamer", "Kantoor"]],
  ["natuursteen", ["Kelder", "Wijnkelder", "Garage"]],
  ["grote vierkante tegels", ["Serre"]],
  ["stippen", ["Speelkamer", "Atelier"]],
];

/** Een bord van 4 × 4 met twee kamers, allebei twee kolommen breed. */
function twoRooms(first: string, second: string): Puzzle {
  return {
    ...golden("tuinhuis-4x4"),
    rooms: [{ id: "a", name: first }, { id: "b", name: second }],
    roomGrid: [0, 1, 2, 3].map(() => ["a", "a", "b", "b"]),
    objects: [],
  };
}

/** Een bord van 4 × 4 met één patroon over de hele vloer. */
const onePattern = (pattern: number): Puzzle => {
  const name = EXPECTED[pattern]?.[1][0] ?? "";
  return twoRooms(name, name);
};

const views = (puzzle: Puzzle): DrawnBoard[] => {
  const html = renderBoard(puzzle);
  return BOARD_VIEWS.map((view) => drawnBoard(html, puzzle, view));
};

/** De cellen van een kamer. */
const cellsOf = (puzzle: Puzzle, id: string): Cell[] => puzzle.roomGrid.flatMap((line, row) => line.flatMap((room, col): Cell[] => (room === id ? [[row, col]] : [])));

/** Het patroon in een cel op een raster van 48 × 48 punten, vlak naast de halven, kwarten en zesden van de cel: per punt of het de toon van het patroon heeft. */
function sample(view: DrawnBoard, cell: Cell): boolean[] {
  return Array.from({ length: 48 * 48 }, (_, index) => view.patternAt(cell, ((index % 48) + 0.2) / 48, (Math.floor(index / 48) + 0.2) / 48));
}

/** Het deel van de punten waarop twee cellen verschillen. */
const difference = (a: readonly boolean[], b: readonly boolean[]): number => a.filter((value, index) => value !== b[index]).length / a.length;

test("UI-ROOM: elk van de 20 namen uit de kamerlijst heeft een vast patroon uit de set van 8, op welke plaats de kamer ook in rooms staat (R-NAME-2)", () => {
  assert.equal(FLOOR_PATTERNS.length, 8);
  const byName = new Map(EXPECTED.flatMap(([, rooms], index) => rooms.map((name): [string, number] => [name, index])));
  assert.deepEqual([...byName.keys()].sort(), ROOM_NAMES.map(({ name }) => name).sort());
  assert.equal(byName.size, 20);
  for (const [name, pattern] of byName) {
    for (let index = 0; index < 20; index++) assert.equal(floorPatternIndex(name, index), pattern, `${name} als kamer ${index}`);
  }
});

test("UI-ROOM: de Keuken heeft in elke golden fixture hetzelfde patroon, en elke andere kamer ook dat van haar naam", () => {
  const seen = new Map<string, Set<number>>();
  for (const fixture of GOLDEN_NAMES) {
    const puzzle = golden(fixture);
    const boards = views(puzzle);
    for (const room of puzzle.rooms) {
      for (const cell of cellsOf(puzzle, room.id)) {
        for (const board of boards) {
          const patterns = board.patterns(cell);
          assert.equal(patterns.length, 1, `${fixture}: cel [${cell.join(", ")}] heeft één patroon`);
          seen.set(room.name, (seen.get(room.name) ?? new Set()).add(patterns[0] ?? -1));
        }
      }
    }
  }
  assert.deepEqual([...(seen.get("Keuken") ?? [])], [1]);
  for (const [name, patterns] of seen) assert.deepEqual([...patterns], [EXPECTED.findIndex(([, rooms]) => rooms.includes(name))], name);
});

test('UI-ROOM: een kamer met een naam buiten de kamerlijst krijgt patroon i mod 8: de tweede kamer "Zolder" krijgt patroon 1 (R-NAME-2)', () => {
  for (const board of views(twoRooms("Hal", "Zolder"))) {
    assert.deepEqual(board.patterns([0, 0]), [3]);
    for (const cell of [[0, 2], [3, 3]] as Cell[]) assert.deepEqual(board.patterns(cell), [1]);
  }
  // Ook een naam die toevallig een eigenschap van elk object is, of alleen in hoofdletters verschilt.
  for (const name of ["Zolder", "toString", "constructor", "keuken", ""]) {
    assert.deepEqual([0, 1, 7, 8, 19].map((index) => floorPatternIndex(name, index)), [0, 1, 7, 0, 3], name);
  }
});

test("UI-ROOM: in landhuis-6x6 heeft elke kamer kleur i mod 8 en in al haar cellen dezelfde vloer, ook in de L-vormige Woonkamer: hetzelfde patroon op dezelfde plaats in elke cel, plat op de vloer", () => {
  const puzzle = golden("landhuis-6x6");
  // De Woonkamer is geen rechthoek: ze heeft minder cellen dan het vak eromheen.
  const lounge = cellsOf(puzzle, puzzle.rooms.find(({ name }) => name === "Woonkamer")?.id ?? "");
  const [rows, cols] = [new Set(lounge.map(([row]) => row)), new Set(lounge.map(([, col]) => col))];
  assert.ok(lounge.length > 0 && lounge.length < rows.size * cols.size);
  for (const board of views(puzzle)) {
    puzzle.rooms.forEach((room, index) => {
      const cells = cellsOf(puzzle, room.id);
      const first = sample(board, cells[0] as Cell);
      assert.ok(first.includes(true) && first.includes(false), `${room.name}: kleur en patroon zijn allebei te zien`);
      for (const cell of cells) {
        assert.deepEqual(board.floors(cell), [`room-color-${index % 8}`]);
        assert.deepEqual(board.patterns(cell), board.patterns(cells[0] as Cell), room.name);
        // De tekening is afgerond op een tiende pixel: vlak langs een lijn mag een punt verschillen.
        assert.ok(difference(first, sample(board, cell)) < 0.04, `${room.name}: cel [${cell.join(", ")}] heeft een andere vloer`);
      }
    });
  }
});

test("UI-ROOM: op een willekeurig bord van elke N heeft elke cel precies het patroon van haar kamer", () => {
  for (const [seed, size, rooms] of [[1, 2, 2], [2, 4, 5], [3, 5, 9], [4, 6, 12], [5, 9, 14]] as const) {
    const puzzle = randomBoard(golden("feest-6x6"), seed, size, rooms);
    for (const board of views(puzzle)) {
      for (const room of puzzle.rooms) {
        const pattern = EXPECTED.findIndex(([, names]) => names.includes(room.name));
        for (const cell of cellsOf(puzzle, room.id)) assert.deepEqual(board.patterns(cell), [pattern], `seed ${seed}: ${room.name} op [${cell.join(", ")}]`);
      }
    }
  }
});

test("UI-ROOM: de 8 patronen verschillen duidelijk van elkaar, en elk laat van de kamerkleur minstens de helft zien", () => {
  for (const viewIndex of [0, 1]) {
    const samples = EXPECTED.map((_, pattern) => sample(views(onePattern(pattern))[viewIndex] as DrawnBoard, [1, 1]));
    samples.forEach((a, first) => {
      const share = a.filter(Boolean).length / a.length;
      assert.ok(share > 0.04 && share <= 0.52, `${EXPECTED[first]?.[0]}: ${share}`);
      samples.slice(first + 1).forEach((b, offset) => {
        // Van de plekken waar minstens een van de twee iets tekent, is hoogstens de helft gelijk.
        const either = a.filter((value, index) => value || b[index]).length / a.length;
        assert.ok(difference(a, b) > either / 2, `${EXPECTED[first]?.[0]} en ${EXPECTED[first + 1 + offset]?.[0]}: ${difference(a, b)} van ${either}`);
      });
    });
  }
});

/**
 * De schuine strepen in een cel: rechte stroken van minstens 1,2% van een cel breed (dunner is geen lijn van een patroon),
 * onder een hoek van 20 tot 70 graden, die van de ene zijde van de cel tot een andere zijde doorlopen en overal de
 * toon van het patroon hebben. Een strook die alleen een hoek afsnijdt (korter dan een halve cel), telt niet mee.
 */
function slantedStreaks(ink: (along: number, down: number) => boolean): string[] {
  const step = 0.004;
  /** Heeft de lijn door de cel onder deze hoek, op deze afstand van het midden, overal de toon van het patroon? */
  const solid = (dx: number, dy: number, offset: number): boolean => {
    let count = 0;
    for (let along = -0.75; along <= 0.75; along += step) {
      const [x, y] = [0.5 + along * dx - offset * dy, 0.5 + along * dy + offset * dx];
      if (x <= 0 || x >= 1 || y <= 0 || y >= 1) continue;
      if (!ink(x, y)) return false;
      count++;
    }
    return count * step >= 0.5;
  };
  const found: string[] = [];
  for (let degrees = 20; degrees <= 160; degrees += 5) {
    if (degrees > 70 && degrees < 110) continue;
    const [dx, dy] = [Math.cos((degrees * Math.PI) / 180), Math.sin((degrees * Math.PI) / 180)];
    for (let offset = -0.7; offset <= 0.7; offset += 0.003) {
      if ([-0.006, 0, 0.006].every((side) => solid(dx, dy, offset + side))) found.push(`${degrees} graden, ${offset.toFixed(2)}`);
    }
  }
  return found;
}

test("UI-ROOM: geen patroon heeft een schuine streep die aan twee kanten van de cel doorloopt, zoals de arcering (UI-BLOCK)", () => {
  // De meting bijt: strepen zoals die van de arcering, zes op de zijde van een cel, vindt ze wel, in beide richtingen.
  assert.ok(slantedStreaks((x, y) => ((x + y) * 6 + 0.25) % 1 < 0.5).length > 0);
  assert.ok(slantedStreaks((x, y) => ((x - y + 1) * 6 + 0.25) % 1 < 0.5).length > 0);
  // Ook één dunne lijn van hoek tot hoek.
  assert.ok(slantedStreaks((x, y) => Math.abs(x - y) < 0.0075 * Math.SQRT2).length > 0);
  EXPECTED.forEach(([name], pattern) => {
    const [board] = views(onePattern(pattern));
    assert.ok(board);
    assert.deepEqual(slantedStreaks((x, y) => board.patternAt([1, 1], x, y)), [], name);
  });
});

/**
 * Het grootste aantal evenwijdige schuine lijnen naast elkaar in één cel, min dat in de gespiegelde richting: in een ruit
 * staat tegenover elke lijn naar links er een naar rechts. Schuin is hier 20 tot 70 graden, en evenwijdig op 10 graden na.
 */
function parallelSlants(shapes: FloorPattern["shapes"]): number {
  const pieces = shapes.flatMap((points) =>
    points.slice(1).map(([x1, y1], index) => {
      const [x0, y0] = points[index] ?? [x1, y1];
      const degrees = ((Math.atan2(y1 - y0, x1 - x0) * 180) / Math.PI + 180) % 180;
      return { degrees, x: (x0 + x1) / 2, y: (y0 + y1) / 2 };
    }),
  );
  /** Hoeveel verschillende lijnen er in deze richting zijn: stukken in elkaars verlengde zijn samen één lijn. */
  const count = (degrees: number): number => {
    const [dx, dy] = [Math.cos((degrees * Math.PI) / 180), Math.sin((degrees * Math.PI) / 180)];
    const offsets = pieces.filter((piece) => Math.abs(piece.degrees - degrees) <= 10).map(({ x, y }) => x * dy - y * dx).sort((a, b) => a - b);
    return offsets.filter((offset, index) => index === 0 || offset - (offsets[index - 1] ?? 0) > 0.02).length;
  };
  return Math.max(0, ...pieces.map(({ degrees }) => degrees).filter((degrees) => Math.abs(Math.abs(degrees - 90) - 45) <= 25).map((degrees) => count(degrees) - count(180 - degrees)));
}

test("UI-ROOM: geen patroon heeft een reeks evenwijdige schuine lijnen in één richting; ruiten en een losse schuine voeg mogen (UI-BLOCK)", () => {
  // De meting bijt: drie korte streepjes naast elkaar zijn een reeks, in beide richtingen. Eén losse voeg is dat niet.
  const dashes = [0.2, 0.5, 0.8].map((x): FloorPattern["shapes"][number] => [[x - 0.1, 0.4], [x + 0.1, 0.6]]);
  assert.equal(parallelSlants(dashes), 3);
  assert.equal(parallelSlants(dashes.map((points) => points.map(([x, y]) => [1 - x, y] as const))), 3);
  assert.equal(parallelSlants([[[0.1, 0.31], [0.28, 0.73]]]), 1);
  FLOOR_PATTERNS.forEach(({ shapes }, pattern) => {
    assert.ok(parallelSlants(shapes) < 3, `${EXPECTED[pattern]?.[0]}: ${parallelSlants(shapes)} evenwijdige schuine lijnen`);
  });
});

test("ALG: de tekening van de vloer gebruikt geen id: ze staat twee keer op de pagina", () => {
  for (const [, [name]] of EXPECTED) assert.doesNotMatch(renderBoard(twoRooms(name ?? "", "Zolder")), /\sid="|url\(#/);
});

test("ALG: een patroon kost hoogstens 400 tekens per cel en per beeld, zodat ook een bord met meubels en pionnen onder 200 kB HTML blijft", () => {
  EXPECTED.forEach(([name], pattern) => {
    const html = renderBoard(onePattern(pattern));
    const drawn = [...html.matchAll(/<path class="floor-pattern-[^>]*>/g)].reduce((sum, [path]) => sum + path.length, 0);
    assert.ok(drawn > 0 && drawn <= 400 * 16 * BOARD_VIEWS.length, `${name}: ${drawn / 16 / BOARD_VIEWS.length} tekens`);
  });
});

// --- De tonen -----------------------------------------------------------------------------------------

type Rgb = [number, number, number];
const rgb = (hex: string): Rgb => [1, 3, 5].map((start) => Number.parseInt(hex.slice(start, start + 2), 16)) as Rgb;
/** De relatieve helderheid volgens WCAG: zo licht is een kleur in grijstinten. */
const light = (color: Rgb): number => {
  const [r, g, b] = color.map((value) => (value / 255 <= 0.04045 ? value / 255 / 12.92 : ((value / 255 + 0.055) / 1.055) ** 2.4)) as Rgb;
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
const contrast = (a: Rgb, b: Rgb): number => (Math.max(light(a), light(b)) + 0.05) / (Math.min(light(a), light(b)) + 0.05);

/** Een kleur onder de laag van UI-DIM, met de kleur en de dekking uit de stijl. */
function dimmed(color: Rgb): Rgb {
  const layer = /\.cell\.dimmed::before\{[^}]*background-color:rgba\((\d+),(\d+),(\d+),([\d.]+)\)/.exec(BOARD_CSS);
  assert.ok(layer);
  const [r, g, b, opacity] = layer.slice(1).map(Number) as [number, number, number, number];
  return color.map((value, index) => value * (1 - opacity) + ([r, g, b][index] ?? 0) * opacity) as Rgb;
}

test("UI-ROOM: elke kamerkleur heeft een eigen, donkerder toon voor het patroon, en de stijl gebruikt die", () => {
  assert.equal(PATTERN_PALETTE.length, 8);
  PATTERN_PALETTE.forEach((tone, index) => {
    const color = rgb(ROOM_PALETTE[index] ?? "");
    assert.ok(light(rgb(tone)) < light(color), `toon ${index} is donkerder`);
    assert.ok(contrast(rgb(tone), color) > 1.15, `toon ${index} is te zien: ${contrast(rgb(tone), color)}`);
    assert.match(BOARD_CSS, new RegExp(`\\.pattern-tone-${index}\\{[^}]*${tone}`));
  });
});

test("UI-DIM: bij elke kleur is de lichtste plek van een gedimde vloer in grijstinten nog donkerder dan de donkerste plek van een gewone vloer", () => {
  ROOM_PALETTE.forEach((color, index) => {
    assert.ok(light(dimmed(rgb(color))) < light(rgb(PATTERN_PALETTE[index] ?? "")), `kleur ${index}`);
  });
});

test("UI-A11Y: de focusrand heeft bij elke kleur minstens 3 : 1 met de vloer, met de kamerkleur en met de toon van het patroon, ook in een gedimde cel", () => {
  for (const color of [...ROOM_PALETTE, ...PATTERN_PALETTE].map(rgb)) {
    for (const [what, floor] of [["gewoon", color], ["gedimd", dimmed(color)]] as const) {
      const ratio = contrast(rgb(FOCUS_COLOR), floor);
      assert.ok(ratio >= 3, `${color.join(", ")} ${what}: ${ratio.toFixed(2)}`);
    }
  }
});
