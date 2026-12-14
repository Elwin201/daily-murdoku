import { test } from "node:test";
import assert from "node:assert/strict";
import { OBJECT_CATALOG } from "./catalog.js";
import { readFixture } from "./fixture-loader.js";
import type { ValidationError } from "./format.js";
import { parsePuzzle, type Puzzle } from "./puzzle.js";
import { validatePuzzle } from "./validate-puzzle.js";

/*
 * Aanvullende randgevallen voor V-STRUCT (story 1a): combinaties, randen van het raster,
 * kamervormen en tabellen die de tests naast puzzle.test.ts en validate-puzzle.test.ts
 * niet al dekken. Elke ongeldige puzzel is een geldige basis met één mutatie.
 */

/** Een verse kopie van de geldige 6×6-fixture (k = keuken, b = bar, s = salon). */
function fixture(): any {
  const result = parsePuzzle(readFixture("valid-6x6.puzzle.json"));
  assert.ok(result.ok);
  return result.value;
}

/** Personen van een geldige puzzel: Persoon 1 is het slachtoffer (R-KILL-1), de verdachten hebben C-ALONE. */
function personsFor(size: number): Puzzle["persons"] {
  return Array.from({ length: size }, (_, index) => ({
    name: `Persoon ${index + 1}`,
    gender: index % 2 === 0 ? "v" : "m",
    role: index === 0 ? "victim" : "suspect",
    clues: index === 0 ? [{ type: "R-KILL-1" }] : [{ type: "C-ALONE" }],
  }));
}

/**
 * Een geldige puzzel uit een tekenraster: één teken per kamer-id, de naam is `Kamer <teken>`.
 * Het aantal personen volgt uit het raster.
 */
function puzzleFromRows(rows: string[], objects: Puzzle["objects"] = []): any {
  const ids = [...new Set(rows.join(""))];
  return {
    formatVersion: 1,
    size: rows.length,
    difficulty: "makkelijk",
    rooms: ids.map((id) => ({ id, name: `Kamer ${id}` })),
    roomGrid: rows.map((row) => [...row]),
    objects,
    persons: personsFor(rows.length),
    globalClues: [],
  };
}

/** Een geldige N×N-puzzel met twee kamers: rij 0 is "a", de rest is "b". */
function squarePuzzle(size: number): any {
  return puzzleFromRows(Array.from({ length: size }, (_, r) => (r === 0 ? "a" : "b").repeat(size)));
}

/** De gesorteerde regels van de fouten, met dubbelen. */
function rulesOf(errors: ValidationError[]): string[] {
  return errors.map((error) => error.rule).sort();
}

/** De gesorteerde, ontdubbelde regels van de fouten. */
function ruleSet(errors: ValidationError[]): string[] {
  return [...new Set(rulesOf(errors))];
}

function assertOnly(errors: ValidationError[], rule: string, count = 1): void {
  assert.deepEqual(rulesOf(errors), Array(count).fill(rule));
  for (const error of errors) {
    assert.equal(error.requirement, "V-STRUCT");
    assert.ok(error.message.length > 0);
  }
}

// ---------------------------------------------------------------------------
// R-GRID-1, R-GRID-2, R-GRID-3
// ---------------------------------------------------------------------------

const raggedGrids: Array<{ name: string; mutate: (puzzle: any) => void }> = [
  { name: "de eerste rij heeft 5 cellen", mutate: (p) => p.roomGrid[0].pop() },
  { name: "de laatste rij heeft 7 cellen", mutate: (p) => p.roomGrid[5].push("bar") },
  { name: "roomGrid heeft 5 rijen van 6 cellen", mutate: (p) => p.roomGrid.pop() },
  { name: "roomGrid is 7×7", mutate: (p) => {
    p.roomGrid.forEach((row: string[]) => {
      row.push("bar");
    });
    p.roomGrid.push(Array(7).fill("bar"));
  } },
  { name: "roomGrid is leeg", mutate: (p) => (p.roomGrid = []) },
];

for (const { name, mutate } of raggedGrids) {
  test(`R-GRID-1: ${name} geeft precies één fout, zonder vervolgfouten`, () => {
    const puzzle = fixture();
    mutate(puzzle);
    assertOnly(validatePuzzle(puzzle), "R-GRID-1");
  });
}

test("R-GRID-1: bij een 5×5-roomGrid voor size 6 telt een objectcel op [5,5] niet als buiten het raster (R-GRID-3 gaat over size)", () => {
  const puzzle = fixture();
  puzzle.roomGrid = puzzle.roomGrid.slice(0, 5).map((row: string[]) => row.slice(0, 5));
  puzzle.objects = [{ type: "cactus", cells: [[5, 5]] }];
  assertOnly(validatePuzzle(puzzle), "R-GRID-1");
});

for (const size of [3, 5, 7, 12, 16]) {
  test(`R-GRID-2: een geldige ${size}×${size}-puzzel is geldig (geen hardgecodeerde 6, geen even N)`, () => {
    assert.deepEqual(validatePuzzle(squarePuzzle(size)), []);
  });
}

test("R-GRID-2: een 150×150-puzzel met één grote kamer wordt zonder stack overflow gevalideerd", () => {
  const size = 150;
  const rows = Array.from({ length: size }, (_, r) => (r === size - 1 ? "a".repeat(size - 1) + "b" : "a".repeat(size)));
  assert.deepEqual(validatePuzzle(puzzleFromRows(rows)), []);
});

for (const size of [2, 3]) {
  test(`R-ROOM-4: een ${size}×${size}-raster met één kamer schendt precies R-ROOM-4`, () => {
    const puzzle = squarePuzzle(size);
    puzzle.rooms = [puzzle.rooms[0]];
    puzzle.roomGrid = puzzle.roomGrid.map((row: string[]) => row.map(() => "a"));
    assertOnly(validatePuzzle(puzzle), "R-ROOM-4");
  });
}

test("R-ROOM-4: zonder gedeclareerde kamers schenden alle cellen R-ROOM-1 en is er ook R-ROOM-4", () => {
  const puzzle = squarePuzzle(2);
  puzzle.rooms = [];
  assert.deepEqual(ruleSet(validatePuzzle(puzzle)), ["R-ROOM-1", "R-ROOM-4"]);
  assert.equal(rulesOf(validatePuzzle(puzzle)).filter((rule) => rule === "R-ROOM-1").length, 4);
});

const outsideCells: Array<[number, number]> = [[0, 6], [0, -1], [-1, 0], [6, 6], [-1, -1], [5, 6], [6, 5]];
for (const cell of outsideCells) {
  test(`R-GRID-3: een objectcel op [${cell}] ligt buiten het raster`, () => {
    const puzzle = fixture();
    puzzle.objects.push({ type: "cactus", cells: [cell] });
    const errors = validatePuzzle(puzzle);
    assertOnly(errors, "R-GRID-3");
    assert.ok(errors[0]!.message.includes(JSON.stringify(cell)));
  });
}

test("R-GRID-3: objecten op alle vier de hoekcellen van het raster zijn geldig", () => {
  const puzzle = squarePuzzle(6);
  puzzle.objects = [[0, 0], [0, 5], [5, 0], [5, 5]].map((cell) => ({ type: "plant", cells: [cell] }));
  assert.deepEqual(validatePuzzle(puzzle), []);
});

test("R-GRID-3: [r, c] is rij, kolom: een table over een kolommuur is ongeldig, een table over een rij-grens niet", () => {
  const splitByColumns = ["lllrrr", "lllrrr", "lllrrr", "lllrrr", "lllrrr", "lllrrr"];
  const splitByRows = ["llllll", "llllll", "llllll", "rrrrrr", "rrrrrr", "rrrrrr"];
  const acrossColumnWall: Puzzle["objects"] = [{ type: "table", cells: [[0, 2], [0, 3]] }];
  const acrossRowWall: Puzzle["objects"] = [{ type: "table", cells: [[2, 0], [3, 0]] }];

  assertOnly(validatePuzzle(puzzleFromRows(splitByColumns, acrossColumnWall)), "R-OBJ-3");
  assert.deepEqual(validatePuzzle(puzzleFromRows(splitByColumns, acrossRowWall)), []);
  assertOnly(validatePuzzle(puzzleFromRows(splitByRows, acrossRowWall)), "R-OBJ-3");
  assert.deepEqual(validatePuzzle(puzzleFromRows(splitByRows, acrossColumnWall)), []);
});

// ---------------------------------------------------------------------------
// R-ROOM-1 t/m R-ROOM-5
// ---------------------------------------------------------------------------

const wrongRoomReferences: Array<{ name: string; value: string }> = [
  { name: "de naam van de kamer in plaats van haar id", value: "Salon" },
  { name: "het id met een andere hoofdletter", value: "Keuken" },
  { name: "het id met een spatie erachter", value: "keuken " },
  { name: "een lege tekst", value: "" },
];

for (const { name, value } of wrongRoomReferences) {
  test(`R-ROOM-1: een cel die verwijst naar ${name} (${JSON.stringify(value)}) schendt precies R-ROOM-1`, () => {
    const puzzle = fixture();
    puzzle.roomGrid[5][5] = value;
    assertOnly(validatePuzzle(puzzle), "R-ROOM-1");
  });
}

test("R-ROOM-1: alle cellen van één kamer verwijzen naar een niet-gedeclareerde kamer: één fout per cel, plus R-ROOM-5, geen R-ROOM-2", () => {
  const puzzle = fixture();
  puzzle.roomGrid = puzzle.roomGrid.map((row: string[]) => row.map((id) => (id === "bar" ? "garage" : id)));
  const rules = rulesOf(validatePuzzle(puzzle));
  assert.equal(rules.filter((rule) => rule === "R-ROOM-1").length, 11);
  assert.deepEqual([...new Set(rules)], ["R-ROOM-1", "R-ROOM-5"]);
  assert.equal(rules.filter((rule) => rule === "R-ROOM-5").length, 1);
});

test("R-ROOM-2: twee losse dominostenen in één kamer (elke cel heeft wel een buur) zijn niet samenhangend", () => {
  const puzzle = puzzleFromRows(["xxaaaa", "aaaaaa", "aaaaaa", "aaaaaa", "aaaaaa", "aaaaxx"]);
  assertOnly(validatePuzzle(puzzle), "R-ROOM-2");
});

test("R-ROOM-2: het einde van een rij en het begin van de volgende rij zijn geen buren", () => {
  const puzzle = puzzleFromRows(["aaaaax", "xaaaaa", "aaaaaa", "aaaaaa", "aaaaaa", "aaaaaa"]);
  assertOnly(validatePuzzle(puzzle), "R-ROOM-2");
});

test("R-ROOM-2: de linker- en de rechterrand van dezelfde rij zijn geen buren", () => {
  const puzzle = puzzleFromRows(["aaaaaa", "aaaaaa", "xaaaax", "aaaaaa", "aaaaaa", "aaaaaa"]);
  assertOnly(validatePuzzle(puzzle), "R-ROOM-2");
});

test("R-ROOM-2: de bovenrand en de onderrand van dezelfde kolom zijn geen buren", () => {
  const puzzle = puzzleFromRows(["xaaaaa", "aaaaaa", "aaaaaa", "aaaaaa", "aaaaaa", "xaaaaa"]);
  assertOnly(validatePuzzle(puzzle), "R-ROOM-2");
});

test("R-ROOM-2: een slang, een ring en een kamer van één cel zijn geldige kamervormen", () => {
  const snake = puzzleFromRows(["ssssss", "ttttts", "tsssss", "tttttt", "tttttt", "ttttt" + "u"]);
  assert.deepEqual(validatePuzzle(snake), []);
  const ring = puzzleFromRows(["xxxxxx", "xyyyyx", "xyyyyx", "xyyyyx", "xyyyyx", "xxxxxx"]);
  assert.deepEqual(validatePuzzle(ring), []);
});

test("R-ROOM-3: drie kamers met dezelfde naam schenden alleen R-ROOM-3", () => {
  const puzzle = fixture();
  puzzle.rooms[1].name = "Keuken";
  puzzle.rooms[2].name = "Keuken";
  assert.deepEqual(ruleSet(validatePuzzle(puzzle)), ["R-ROOM-3"]);
});

test("R-ROOM-3: kamers 'Bar' en 'BAR' zijn verschillende namen", () => {
  const puzzle = fixture();
  puzzle.rooms[0].name = "BAR";
  assert.deepEqual(validatePuzzle(puzzle), []);
});

// Tot besluit V28 was "Bar " een geldige, andere naam dan "Bar"; nu schendt hij R-NAME-1.
test("R-NAME-1: bij kamers 'Bar', 'BAR' en 'Bar ' is alleen de naam met de spatie erachter fout, niet dubbel", () => {
  const puzzle = fixture();
  puzzle.rooms[0].name = "BAR";
  puzzle.rooms[2].name = "Bar ";
  const errors = validatePuzzle(puzzle);
  assertOnly(errors, "R-NAME-1");
  assert.ok(errors[0]!.message.includes("rooms[2]"), errors[0]!.message);
  assert.ok(errors[0]!.message.includes('"Bar "'), errors[0]!.message);
});

test("R-ROOM-5: een lege gedeclareerde kamer in een 2×2-raster schendt precies R-ROOM-5", () => {
  const puzzle = squarePuzzle(2);
  puzzle.rooms.push({ id: "c", name: "Kamer c" });
  assertOnly(validatePuzzle(puzzle), "R-ROOM-5");
});

// ---------------------------------------------------------------------------
// R-OBJ-0, R-OBJ-3, R-OBJ-CAT
// ---------------------------------------------------------------------------

test("R-OBJ-0: een cel in twee objecten van hetzelfde type schendt precies R-OBJ-0", () => {
  const puzzle = fixture();
  puzzle.objects.push({ type: "plant", cells: [[5, 0]] });
  assertOnly(validatePuzzle(puzzle), "R-OBJ-0");
});

test("R-OBJ-0: een cel in drie objecten schendt alleen R-OBJ-0", () => {
  const puzzle = fixture();
  puzzle.objects.push({ type: "rug", cells: [[5, 0]] }, { type: "bed", cells: [[5, 0]] });
  assert.deepEqual(ruleSet(validatePuzzle(puzzle)), ["R-OBJ-0"]);
});

test("R-OBJ-0: twee aangrenzende objecten van hetzelfde type zijn geldig (V24)", () => {
  const puzzle = fixture();
  puzzle.objects.push({ type: "chair", cells: [[4, 3]] }, { type: "chair", cells: [[4, 4]] });
  assert.deepEqual(validatePuzzle(puzzle), []);
});

test("R-OBJ-3: de volgorde van de cellen in de lijst doet er niet toe", () => {
  const puzzle = fixture();
  puzzle.objects = [{ type: "bed", cells: [[3, 0], [3, 2], [3, 1]] }];
  assert.deepEqual(validatePuzzle(puzzle), []);
});

test("R-OBJ-3: een object van 3 cellen in L-vorm is geldig, en elk type mag meerdere cellen beslaan", () => {
  const puzzle = fixture();
  puzzle.objects = [
    { type: "sofa", cells: [[3, 0], [3, 1], [4, 1]] },
    { type: "plant", cells: [[5, 0], [5, 1]] },
    { type: "piano", cells: [[0, 3], [1, 3]] },
  ];
  assert.deepEqual(validatePuzzle(puzzle), []);
});

test("R-OBJ-3: een object dat een hele kamer vult is geldig", () => {
  const puzzle = squarePuzzle(6);
  puzzle.objects = [{ type: "rug", cells: [[0, 0], [0, 1], [0, 2], [0, 3], [0, 4], [0, 5]] }];
  assert.deepEqual(validatePuzzle(puzzle), []);
});

test("R-OBJ-3: twee aangrenzende cellen plus een losse derde cel in dezelfde kamer", () => {
  const puzzle = fixture();
  puzzle.objects = [{ type: "bed", cells: [[3, 0], [3, 1], [5, 3]] }];
  assertOnly(validatePuzzle(puzzle), "R-OBJ-3");
});

test("R-OBJ-3: het einde van een rij en het begin van de volgende rij zijn geen aaneengesloten cellen", () => {
  const puzzle = puzzleFromRows(["aaaaaa", "aaaaaa", "aaaaaa", "aaaaaa", "aaaaaa", "aaaaab"], [
    { type: "bed", cells: [[0, 5], [1, 0]] },
  ]);
  assertOnly(validatePuzzle(puzzle), "R-OBJ-3");
});

test("R-OBJ-3: diagonale cellen in verschillende kamers geven één R-OBJ-3-fout, niet twee", () => {
  const puzzle = fixture();
  puzzle.objects = [{ type: "bed", cells: [[3, 4], [4, 3]] }];
  assert.deepEqual(rulesOf(validatePuzzle(puzzle)), ["R-OBJ-3"]);
});

const wrongTypes = ["Chair", "CHAIR", " chair", "chair ", "bookcase", "tafel", "", "constructor", "toString", "__proto__", "hasOwnProperty", "valueOf"];
for (const type of wrongTypes) {
  test(`R-OBJ-CAT: het type ${JSON.stringify(type)} is geen identifier uit de catalogus`, () => {
    const puzzle = fixture();
    puzzle.objects[2].type = type;
    assertOnly(validatePuzzle(puzzle), "R-OBJ-CAT");
  });
}

test("R-OBJ-CAT: alle 18 typen uit de catalogus zijn als object geldig, elk in een eigen cel", () => {
  const puzzle = squarePuzzle(6);
  const types = Object.keys(OBJECT_CATALOG);
  assert.equal(types.length, 18);
  puzzle.objects = types.map((type, index) => ({ type, cells: [[1 + Math.floor(index / 6), index % 6]] }));
  assert.deepEqual(validatePuzzle(puzzle), []);
});

// ---------------------------------------------------------------------------
// R-PERS-1, R-PERS-2
// ---------------------------------------------------------------------------

test("R-PERS-1: een lege lijst personen schendt precies R-PERS-1", () => {
  const puzzle = fixture();
  puzzle.persons = [];
  assertOnly(validatePuzzle(puzzle), "R-PERS-1");
});

test("R-PERS-2: een puzzel met alleen mannen of alleen vrouwen is geldig", () => {
  for (const gender of ["m", "v"]) {
    const puzzle = fixture();
    for (const person of puzzle.persons) {
      person.gender = gender;
    }
    assert.deepEqual(validatePuzzle(puzzle), []);
  }
});

test("R-PERS-1: 3 slachtoffers en 3 verdachten schenden precies R-PERS-1", () => {
  const puzzle = fixture();
  // De nieuwe slachtoffers krijgen de clue die bij hun rol hoort, zodat alleen R-PERS-1 geschonden is.
  Object.assign(puzzle.persons[1], { role: "victim", clues: [{ type: "R-KILL-1" }] });
  Object.assign(puzzle.persons[2], { role: "victim", clues: [{ type: "R-KILL-1" }] });
  assertOnly(validatePuzzle(puzzle), "R-PERS-1");
});

const wrongGenders = ["M", "V", "f", "", " m", "man"];
for (const gender of wrongGenders) {
  test(`R-PERS-2: gender ${JSON.stringify(gender)} schendt precies R-PERS-2`, () => {
    const puzzle = fixture();
    puzzle.persons[3].gender = gender;
    assertOnly(validatePuzzle(puzzle), "R-PERS-2");
  });
}

const wrongRoles = ["Victim", "SUSPECT", "suspect ", "", "murderer", "killer"];
for (const role of wrongRoles) {
  test(`R-PERS-2: rol ${JSON.stringify(role)} van een verdachte schendt precies R-PERS-2`, () => {
    const puzzle = fixture();
    puzzle.persons[3].role = role;
    assertOnly(validatePuzzle(puzzle), "R-PERS-2");
  });
}

test("R-PERS-2: drie personen met dezelfde naam schenden alleen R-PERS-2", () => {
  const puzzle = fixture();
  puzzle.persons[2].name = "Bas";
  puzzle.persons[3].name = "Bas";
  assert.deepEqual(ruleSet(validatePuzzle(puzzle)), ["R-PERS-2"]);
});

test("R-PERS-2: namen die ingebouwde eigenschappen zijn, zijn geldig als ze uniek zijn en ongeldig als ze dubbel zijn", () => {
  const puzzle = fixture();
  puzzle.persons[1].name = "__proto__";
  puzzle.persons[2].name = "constructor";
  puzzle.persons[3].name = "toString";
  puzzle.rooms[0].name = "hasOwnProperty";
  assert.deepEqual(validatePuzzle(puzzle), []);

  puzzle.persons[4].name = "__proto__";
  puzzle.rooms[1].name = "hasOwnProperty";
  assert.deepEqual(ruleSet(validatePuzzle(puzzle)), ["R-PERS-2", "R-ROOM-3"]);
});

test("R-PERS-2: een persoon met een ongeldig gender én een dubbele naam levert alleen R-PERS-2-fouten", () => {
  const puzzle = fixture();
  puzzle.persons[2].name = "Bas";
  puzzle.persons[3].gender = "x";
  assert.deepEqual(ruleSet(validatePuzzle(puzzle)), ["R-PERS-2"]);
});

// ---------------------------------------------------------------------------
// V-STRUCT: combinaties, volledigheid en zuiverheid
// ---------------------------------------------------------------------------

test("V-STRUCT: R-ROOM-3, R-PERS-2, R-OBJ-CAT en R-GRID-3 tegelijk geven precies die vier regels, elk onder V-STRUCT", () => {
  const puzzle = fixture();
  puzzle.rooms[2].name = "Bar";
  puzzle.persons[2].name = "Bas";
  puzzle.objects[2].type = "lamp";
  puzzle.objects.push({ type: "cactus", cells: [[6, 0]] });
  const errors = validatePuzzle(puzzle);
  assert.deepEqual(rulesOf(errors), ["R-GRID-3", "R-OBJ-CAT", "R-PERS-2", "R-ROOM-3"]);
  for (const error of errors) {
    assert.equal(error.requirement, "V-STRUCT");
    assert.equal(typeof error.message, "string");
    assert.ok(error.message.length > 0);
  }
});

test("V-STRUCT: een ongeldige difficulty verbergt geen structuurfouten", () => {
  const puzzle = fixture();
  puzzle.difficulty = "easy";
  puzzle.persons.pop();
  puzzle.objects[2].type = "lamp";
  assert.deepEqual(ruleSet(validatePuzzle(puzzle)), ["D-1", "R-OBJ-CAT", "R-PERS-1"]);
});

function deepFreeze<T>(value: T): T {
  if (typeof value === "object" && value !== null) {
    for (const child of Object.values(value)) {
      deepFreeze(child);
    }
    Object.freeze(value);
  }
  return value;
}

test("ALG: validatePuzzle wijzigt zijn invoer niet en geeft bij herhaling hetzelfde resultaat", () => {
  const valid = deepFreeze(fixture());
  assert.deepEqual(validatePuzzle(valid), []);
  assert.deepEqual(validatePuzzle(valid), []);

  const broken = fixture();
  broken.rooms[2].name = "Bar";
  broken.roomGrid[0][5] = "salon";
  broken.objects.push({ type: "lamp", cells: [[5, 0]] });
  const before = JSON.stringify(broken);
  const frozen = deepFreeze(broken);
  const first = validatePuzzle(frozen);
  assert.equal(JSON.stringify(frozen), before);
  assert.deepEqual(validatePuzzle(frozen), first);
});

// ---------------------------------------------------------------------------
// Differentiële eigenschapstests met vaste seed: de validatie tegen een eigen orakel
// ---------------------------------------------------------------------------

/** mulberry32: een kleine, deterministische generator, zodat een falende run reproduceerbaar is. */
function seededRandom(seed: number): () => number {
  let state = seed;
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Orakel: het aantal samenhangende delen van een verzameling cellen, met union-find in plaats van een flood fill. */
function componentCount(cells: Array<[number, number]>): number {
  const parent = cells.map((_, index) => index);
  const find = (x: number): number => {
    if (parent[x] === x) {
      return x;
    }
    const root = find(parent[x]!);
    parent[x] = root;
    return root;
  };
  cells.forEach(([r1, c1], i) => {
    cells.forEach(([r2, c2], j) => {
      if (Math.abs(r1 - r2) + Math.abs(c1 - c2) === 1) {
        parent[find(i)] = find(j);
      }
    });
  });
  return new Set(cells.map((_, index) => find(index))).size;
}

test("R-ROOM-2, R-ROOM-5: voor 2000 willekeurige kamerindelingen (seed 20261212) klopt de validatie met een onafhankelijk orakel", () => {
  const random = seededRandom(20261212);
  for (let round = 0; round < 2000; round++) {
    const size = 2 + Math.floor(random() * 4);
    const roomIds = ["a", "b", "c", "d"];
    const roomGrid = Array.from({ length: size }, () =>
      Array.from({ length: size }, () => roomIds[Math.floor(random() * roomIds.length)]!),
    );
    const puzzle = {
      ...puzzleFromRows(roomGrid.map((row) => row.join(""))),
      rooms: roomIds.map((id) => ({ id, name: `Kamer ${id}` })),
      roomGrid,
    };

    let disconnected = 0;
    let empty = 0;
    for (const id of roomIds) {
      const cells: Array<[number, number]> = [];
      roomGrid.forEach((row, r) => {
        row.forEach((value, c) => {
          if (value === id) {
            cells.push([r, c]);
          }
        });
      });
      if (cells.length === 0) {
        empty++;
      } else if (componentCount(cells) > 1) {
        disconnected++;
      }
    }
    const rules = rulesOf(validatePuzzle(puzzle));
    const context = `ronde ${round}, raster ${JSON.stringify(roomGrid)}`;
    assert.equal(rules.filter((rule) => rule === "R-ROOM-2").length, disconnected, context);
    assert.equal(rules.filter((rule) => rule === "R-ROOM-5").length, empty, context);
    assert.deepEqual(rules.filter((rule) => rule !== "R-ROOM-2" && rule !== "R-ROOM-5"), [], context);
  }
});

test("R-OBJ-3: voor 2000 willekeurige objecten (seed 20261213) klopt de validatie met een onafhankelijk orakel", () => {
  const random = seededRandom(20261213);
  const size = 5;
  // Vijf kamers die elk samenhangend zijn: elke rij is een eigen kamer, behalve dat rij 2 en 3 samen één kamer vormen.
  const rows = ["aaaaa", "bbbbb", "ccccc", "ccccc", "ddddd"];
  for (let round = 0; round < 2000; round++) {
    const cells: Array<[number, number]> = [];
    const count = 1 + Math.floor(random() * 4);
    while (cells.length < count) {
      const cell: [number, number] = [Math.floor(random() * size), Math.floor(random() * size)];
      if (!cells.some(([r, c]) => r === cell[0] && c === cell[1])) {
        cells.push(cell);
      }
    }
    const puzzle = puzzleFromRows(rows, [{ type: "bed", cells }]);
    const sameRoom = new Set(cells.map(([r]) => rows[r]![0])).size === 1;
    const valid = sameRoom && componentCount(cells) === 1;
    assert.deepEqual(
      rulesOf(validatePuzzle(puzzle)),
      valid ? [] : ["R-OBJ-3"],
      `ronde ${round}, cellen ${JSON.stringify(cells)}`,
    );
  }
});
