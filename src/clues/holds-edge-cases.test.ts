import { test } from "node:test";
import assert from "node:assert/strict";
import type { ObjectType } from "../model/catalog.js";
import type { Cell, Puzzle } from "../model/puzzle.js";
import { validateSolution } from "../model/solution.js";
import { HOUSE_MAP, allCells, boardFromMap, houseSolution, housePuzzle, ownerAt } from "./board-fixture.js";
import { holds, type CellClue } from "./holds.js";

/*
 * Aanvullende tests voor de clues over de eigen cel (§4.2) op het huis uit board-fixture.ts
 * en op kleine borden, en voor de ontkende vorm (R-CLUE-4). De verwachte waarden staan
 * met de hand uitgeschreven, afgeleid uit de plattegrond en niet uit de code.
 */

// De catalogus uit R-OBJ-CAT, hier opnieuw uitgeschreven zodat deze tests niet op de code zelf leunen.
const OCCUPIABLE: ObjectType[] = ["chair", "armchair", "sofa", "stool", "bed", "rug", "puddle"];
const BLOCKING: ObjectType[] = [
  "table", "plant", "cactus", "cabinet", "bookshelf", "tv", "piano", "fireplace", "statue", "barrel", "desk",
];
const ALL_TYPES: ObjectType[] = [...OCCUPIABLE, ...BLOCKING];

const puzzle = housePuzzle();
const solution = houseSolution();

// Wie staat waar: Sem [0,5], Fleur [1,1], Koen [2,4], Iris [3,0], Maud [4,2], Ruben [5,3].
const PEOPLE = ["Sem", "Fleur", "Koen", "Iris", "Maud", "Ruben"];

test("ALG: de oplossing van het huis is geldig", () => {
  assert.deepEqual(validateSolution(puzzle, solution), []);
});

// ---------------------------------------------------------------------------
// De waarheidsmatrix van het huis: per clue welke van de zes personen hem waarmaakt
// ---------------------------------------------------------------------------

// "T" = waar voor de persoon op die plek van PEOPLE, "." = onwaar.
const matrix: Array<{ clue: CellClue; truth: string; why: string }> = [
  { clue: { type: "C-ROOM", room: "b" }, truth: "T.....", why: "Sem staat als enige in de bar" },
  { clue: { type: "C-ROOM", room: "k" }, truth: ".T....", why: "alleen Fleur staat in de keuken" },
  { clue: { type: "C-ROOM", room: "h" }, truth: "..T...", why: "alleen Koen staat in de hal" },
  { clue: { type: "C-ROOM", room: "w" }, truth: "...TT.", why: "Iris en Maud staan samen in de woonkamer" },
  { clue: { type: "C-ROOM", room: "g" }, truth: ".....T", why: "alleen Ruben staat in de garage" },
  { clue: { type: "C-ROOM", room: "s" }, truth: "......", why: "niemand staat in de serre" },
  { clue: { type: "C-ON", object: "chair" }, truth: "...T..", why: "Iris staat op een chair" },
  { clue: { type: "C-ON", object: "armchair" }, truth: "....T.", why: "Maud staat op een armchair" },
  { clue: { type: "C-ON", object: "plant" }, truth: "......", why: "niemand staat op een plant" },
  { clue: { type: "C-BESIDE", object: "plant" }, truth: ".T...T", why: "Fleur: plant [1,2]; Ruben: plant [5,2]; Iris, Maud en Sem niet" },
  { clue: { type: "C-BESIDE", object: "table" }, truth: "....T.", why: "Maud staat onder een cel van de table; Ruben staat achter een muur" },
  { clue: { type: "C-BESIDE", object: "chair" }, truth: "....T.", why: "Maud: chair [4,3]; Iris staat zelf op een chair; Ruben heeft de chair achter een muur" },
  { clue: { type: "C-BESIDE", object: "armchair" }, truth: "......", why: "Maud staat zelf op de armchair; niemand heeft er een naast zich" },
  { clue: { type: "C-ROW", k: 0 }, truth: "T.....", why: "rij 0" },
  { clue: { type: "C-ROW", k: 1 }, truth: ".T....", why: "rij 1" },
  { clue: { type: "C-ROW", k: 2 }, truth: "..T...", why: "rij 2" },
  { clue: { type: "C-ROW", k: 3 }, truth: "...T..", why: "rij 3" },
  { clue: { type: "C-ROW", k: 4 }, truth: "....T.", why: "rij 4" },
  { clue: { type: "C-ROW", k: 5 }, truth: ".....T", why: "rij 5" },
  { clue: { type: "C-COL", k: 0 }, truth: "...T..", why: "kolom 0" },
  { clue: { type: "C-COL", k: 1 }, truth: ".T....", why: "kolom 1" },
  { clue: { type: "C-COL", k: 2 }, truth: "....T.", why: "kolom 2" },
  { clue: { type: "C-COL", k: 3 }, truth: ".....T", why: "kolom 3" },
  { clue: { type: "C-COL", k: 4 }, truth: "..T...", why: "kolom 4" },
  { clue: { type: "C-COL", k: 5 }, truth: "T.....", why: "kolom 5" },
  { clue: { type: "C-ROOM-CORNER" }, truth: "T.T...", why: "Sem [0,5] en Koen [2,4] staan op een hoek; de rest niet" },
];

const describe = (clue: CellClue): string =>
  [clue.type, ...Object.entries(clue).filter(([key]) => key !== "type" && key !== "negated").map(([key, value]) => `${key}=${value}`)].join(" ");

for (const { clue, truth, why } of matrix) {
  test(`${clue.type}: ${describe(clue)} op het huis (${why})`, () => {
    PEOPLE.forEach((person, i) => {
      assert.equal(holds(clue, person, puzzle, solution), truth[i] === "T", person);
    });
  });

  test(`R-CLUE-4: ${describe(clue)} ontkend is waar voor precies de anderen`, () => {
    PEOPLE.forEach((person, i) => {
      assert.equal(holds({ ...clue, negated: true }, person, puzzle, solution), truth[i] !== "T", person);
    });
  });
}

test("C-BESIDE: op het huis is elk ander objecttype dan plant, table en chair onwaar voor iedereen", () => {
  const besideTypes = new Set(["plant", "table", "chair"]);
  for (const type of ALL_TYPES.filter((candidate) => !besideTypes.has(candidate))) {
    for (const person of PEOPLE) {
      assert.equal(holds({ type: "C-BESIDE", object: type }, person, puzzle, solution), false, `${type} voor ${person}`);
    }
  }
});

// ---------------------------------------------------------------------------
// Een persoon op een andere plek van het huis (de oplossing wordt hier niet gevalideerd)
// ---------------------------------------------------------------------------

const movedCases: Array<{ clue: CellClue; at: Cell; expected: boolean; why: string }> = [
  { clue: { type: "C-BESIDE", object: "armchair" }, at: [4, 1], expected: true, why: "de armchair [4,2] ligt rechts ernaast" },
  { clue: { type: "C-BESIDE", object: "chair" }, at: [4, 1], expected: false, why: "de chair [4,3] ligt twee cellen verder" },
  { clue: { type: "C-BESIDE", object: "table" }, at: [4, 3], expected: true, why: "de table [3,3] ligt erboven" },
  { clue: { type: "C-BESIDE", object: "armchair" }, at: [4, 3], expected: true, why: "de armchair [4,2] ligt links" },
  { clue: { type: "C-ON", object: "chair" }, at: [4, 3], expected: true, why: "[4,3] is een chair" },
  { clue: { type: "C-BESIDE", object: "chair" }, at: [4, 3], expected: false, why: "alleen de eigen cel is een chair; de andere chair [3,0] ligt ver weg" },
  { clue: { type: "C-BESIDE", object: "plant" }, at: [2, 2], expected: true, why: "plant [2,1] ligt links, in dezelfde kamer; plant [1,2] erboven ligt achter de muur" },
  { clue: { type: "C-BESIDE", object: "table" }, at: [2, 2], expected: true, why: "table [3,2] ligt eronder" },
  { clue: { type: "C-BESIDE", object: "plant" }, at: [2, 0], expected: true, why: "plant [2,1] ligt rechts" },
  { clue: { type: "C-BESIDE", object: "plant" }, at: [3, 1], expected: true, why: "plant [2,1] ligt erboven" },
  { clue: { type: "C-BESIDE", object: "plant" }, at: [2, 3], expected: false, why: "plant [1,2] ligt alleen diagonaal en plant [2,1] twee cellen verder" },
  { clue: { type: "C-BESIDE", object: "plant" }, at: [5, 3], expected: true, why: "plant [5,2] ligt links, in de garage" },
  { clue: { type: "C-BESIDE", object: "plant" }, at: [5, 1], expected: false, why: "plant [5,2] ligt rechts maar in de garage, hij staat in de serre" },
  { clue: { type: "C-BESIDE", object: "plant" }, at: [4, 2], expected: false, why: "plant [5,2] ligt eronder, achter de muur van de garage" },
  { clue: { type: "C-ON", object: "armchair" }, at: [4, 2], expected: true, why: "[4,2] is een armchair" },
  { clue: { type: "C-ON", object: "chair" }, at: [3, 0], expected: true, why: "[3,0] is een chair, net als [4,3]" },
  { clue: { type: "C-ROOM", room: "g" }, at: [5, 2], expected: true, why: "[5,2] is garage" },
  { clue: { type: "C-ROOM", room: "s" }, at: [5, 1], expected: true, why: "[5,1] is serre" },
  { clue: { type: "C-ROOM", room: "b" }, at: [5, 5], expected: true, why: "de bar loopt door tot de onderste rij" },
  { clue: { type: "C-ROOM", room: "k" }, at: [0, 0], expected: true, why: "[0,0] is keuken" },
  { clue: { type: "C-ROOM", room: "w" }, at: [2, 3], expected: true, why: "[2,3] is woonkamer, naast de hal" },
  { clue: { type: "C-ROOM", room: "h" }, at: [2, 3], expected: false, why: "[2,3] is woonkamer" },
  { clue: { type: "C-ROOM-CORNER" }, at: [5, 5], expected: true, why: "hoek van het raster" },
  { clue: { type: "C-ROOM-CORNER" }, at: [3, 4], expected: false, why: "midden in de gang" },
  { clue: { type: "C-ROOM-CORNER" }, at: [4, 4], expected: true, why: "doodlopend eind van de gang" },
];

for (const { clue, at, expected, why } of movedCases) {
  test(`${clue.type}: ${describe(clue)} voor iemand op ${JSON.stringify(at)} is ${expected ? "waar" : "onwaar"} (${why})`, () => {
    const moved = { formatVersion: 1 as const, placements: { ...solution.placements, Fleur: at } };
    assert.equal(holds(clue, "Fleur", puzzle, moved), expected);
    assert.equal(holds({ ...clue, negated: true }, "Fleur", puzzle, moved), !expected, "ontkend");
  });
}

// ---------------------------------------------------------------------------
// Sweep over alle bezetbare cellen van het huis tegen een orakel uit de plattegrond
// ---------------------------------------------------------------------------

const HOUSE_OBJECTS = new Map<string, ObjectType>([
  ["1,2", "plant"], ["2,1", "plant"], ["5,2", "plant"],
  ["3,0", "chair"], ["4,3", "chair"], ["4,2", "armchair"],
  ["3,2", "table"], ["3,3", "table"],
]);
const HOUSE_ROOM_IDS = new Map([["K", "k"], ["B", "b"], ["W", "w"], ["H", "h"], ["S", "s"], ["G", "g"]]);
const HOUSE_CORNERS = ["X.XX.X", "X.XX..", "X..XX.", "......", "X..XX.", "XXX.XX"];

const roomLetter = ([r, c]: Cell): string | undefined => HOUSE_MAP[r]?.[c];
const objectOf = ([r, c]: Cell): ObjectType | undefined => HOUSE_OBJECTS.get(`${r},${c}`);

/** De cellen waar een persoon mag staan (R-OBJ-1): niet op een blokkerend object. */
const occupiableCells = allCells(6).filter((cell) => {
  const type = objectOf(cell);
  return type === undefined || OCCUPIABLE.includes(type);
});

function besideOf(cell: Cell, type: ObjectType): boolean {
  const [r, c] = cell;
  const neighbours: Cell[] = [[r - 1, c], [r + 1, c], [r, c - 1], [r, c + 1]];
  return neighbours.some((n) => roomLetter(n) !== undefined && roomLetter(n) === roomLetter(cell) && objectOf(n) === type);
}

test("ALG: het huis heeft 31 bezetbare cellen", () => {
  // 36 cellen, waarvan 3 planten en 2 tafelcellen blokkeren.
  assert.equal(occupiableCells.length, 31);
});

test("C-ROOM: op elke bezetbare cel van het huis is C-ROOM waar voor precies de eigen kamer", () => {
  for (const cell of occupiableCells) {
    const own = HOUSE_ROOM_IDS.get(roomLetter(cell) ?? "");
    for (const room of HOUSE_ROOM_IDS.values()) {
      assert.equal(holds({ type: "C-ROOM", room }, "P", puzzle, ownerAt("P", cell)), room === own, `${room} op ${JSON.stringify(cell)}`);
    }
  }
});

test("C-ON en C-BESIDE: op elke bezetbare cel van het huis kloppen ze met de plattegrond, voor alle 18 objecttypen", () => {
  for (const cell of occupiableCells) {
    for (const type of ALL_TYPES) {
      const where = `${type} op ${JSON.stringify(cell)}`;
      assert.equal(holds({ type: "C-ON", object: type }, "P", puzzle, ownerAt("P", cell)), objectOf(cell) === type, `C-ON ${where}`);
      assert.equal(holds({ type: "C-BESIDE", object: type }, "P", puzzle, ownerAt("P", cell)), besideOf(cell, type), `C-BESIDE ${where}`);
    }
  }
});

test("C-ROW, C-COL en C-ROOM-CORNER: op elke bezetbare cel van het huis kloppen ze met de plattegrond", () => {
  for (const cell of occupiableCells) {
    const [r, c] = cell;
    const at = ownerAt("P", cell);
    for (let k = 0; k < 6; k++) {
      assert.equal(holds({ type: "C-ROW", k }, "P", puzzle, at), r === k, `C-ROW ${k} op ${JSON.stringify(cell)}`);
      assert.equal(holds({ type: "C-COL", k }, "P", puzzle, at), c === k, `C-COL ${k} op ${JSON.stringify(cell)}`);
    }
    assert.equal(holds({ type: "C-ROOM-CORNER" }, "P", puzzle, at), HOUSE_CORNERS[r]?.[c] === "X", `hoek op ${JSON.stringify(cell)}`);
  }
});

// ---------------------------------------------------------------------------
// R-CLUE-4: de ontkende vorm is de logische negatie, voor elke cel en elk type
// ---------------------------------------------------------------------------

const everyClue: CellClue[] = [
  ...[...HOUSE_ROOM_IDS.values()].map((room): CellClue => ({ type: "C-ROOM", room })),
  ...ALL_TYPES.map((object): CellClue => ({ type: "C-ON", object })),
  ...ALL_TYPES.map((object): CellClue => ({ type: "C-BESIDE", object })),
  ...[0, 1, 2, 3, 4, 5].map((k): CellClue => ({ type: "C-ROW", k })),
  ...[0, 1, 2, 3, 4, 5].map((k): CellClue => ({ type: "C-COL", k })),
  { type: "C-ROOM-CORNER" },
];

test("R-CLUE-4: voor elke bezetbare cel en elke clue is de ontkende vorm het tegenovergestelde van de gewone", () => {
  for (const cell of occupiableCells) {
    const at = ownerAt("P", cell);
    for (const clue of everyClue) {
      const plain = holds(clue, "P", puzzle, at);
      assert.equal(holds({ ...clue, negated: true }, "P", puzzle, at), !plain, `${describe(clue)} op ${JSON.stringify(cell)}`);
      assert.equal(holds({ ...clue, negated: false }, "P", puzzle, at), plain, `${describe(clue)} (negated: false) op ${JSON.stringify(cell)}`);
    }
  }
});

test("R-CLUE-4: elk clue-type is zowel waar als onwaar te krijgen, in gewone en in ontkende vorm", () => {
  // Zonder deze controle zou een holds die altijd false of altijd true geeft de sweep hierboven doorstaan.
  for (const type of ["C-ROOM", "C-ON", "C-BESIDE", "C-ROW", "C-COL", "C-ROOM-CORNER"]) {
    const results = new Set<boolean>();
    for (const cell of occupiableCells) {
      for (const clue of everyClue.filter((candidate) => candidate.type === type)) {
        results.add(holds(clue, "P", puzzle, ownerAt("P", cell)));
      }
    }
    assert.deepEqual([...results].sort(), [false, true], type);
  }
});

// ---------------------------------------------------------------------------
// C-ON en C-BESIDE per objecttype
// ---------------------------------------------------------------------------

test("C-ON: elk bezetbaar objecttype is alleen waar voor de persoon die erop staat", () => {
  // Zeven personen langs de diagonaal van een bord van 7×7, elk op een ander bezetbaar type.
  const objects = OCCUPIABLE.map((type, i) => ({ type, cells: [[i, i]] as Cell[] }));
  const board = boardFromMap(Array.from({ length: 7 }, () => "AAAAAAA"), objects);
  OCCUPIABLE.forEach((onType, i) => {
    for (const asked of ALL_TYPES) {
      assert.equal(holds({ type: "C-ON", object: asked }, "P", board, ownerAt("P", [i, i])), asked === onType, `${asked} voor iemand op ${onType}`);
      assert.equal(
        holds({ type: "C-ON", object: asked, negated: true }, "P", board, ownerAt("P", [i, i])),
        asked !== onType,
        `${asked} ontkend voor iemand op ${onType}`,
      );
    }
  });
});

test("C-ON: iemand op een lege cel zit op geen enkel objecttype, ook niet ontkend op elk type", () => {
  const board = boardFromMap(["AA", "AA"]);
  for (const type of ALL_TYPES) {
    assert.equal(holds({ type: "C-ON", object: type }, "P", board, ownerAt("P", [0, 0])), false, type);
    assert.equal(holds({ type: "C-ON", object: type, negated: true }, "P", board, ownerAt("P", [0, 0])), true, type);
  }
});

test("C-ON: een blokkerend objecttype is bij een geldige oplossing onwaar, en ontkend waar", () => {
  for (const type of BLOCKING) {
    for (const person of PEOPLE) {
      assert.equal(holds({ type: "C-ON", object: type }, person, puzzle, solution), false, `${type} voor ${person}`);
      assert.equal(holds({ type: "C-ON", object: type, negated: true }, person, puzzle, solution), true, `${type} ontkend voor ${person}`);
    }
  }
});

test("C-BESIDE: elk objecttype wordt aan alle vier de kanten herkend en niet verward met een ander type", () => {
  const sides: Cell[] = [[0, 1], [2, 1], [1, 0], [1, 2]];
  for (const side of sides) {
    for (const present of ALL_TYPES) {
      const board = boardFromMap(["AAA", "AAA", "AAA"], [{ type: present, cells: [side] }]);
      for (const asked of ALL_TYPES) {
        assert.equal(
          holds({ type: "C-BESIDE", object: asked }, "P", board, ownerAt("P", [1, 1])),
          asked === present,
          `${asked} gevraagd, ${present} op ${JSON.stringify(side)}`,
        );
      }
    }
  }
});

test("C-BESIDE: een object diagonaal, twee cellen verder of achter een muur telt niet, voor elk objecttype", () => {
  const cases: Array<{ map: string[]; objectAt: Cell; owner: Cell; why: string }> = [
    { map: ["AAA", "AAA", "AAA"], objectAt: [0, 0], owner: [1, 1], why: "diagonaal" },
    { map: ["AAA", "AAA", "AAA"], objectAt: [0, 1], owner: [2, 1], why: "twee cellen boven" },
    { map: ["AAA", "AAA", "AAA"], objectAt: [1, 0], owner: [1, 2], why: "twee cellen links" },
    { map: ["BBB", "AAA", "AAA"], objectAt: [0, 1], owner: [1, 1], why: "achter een muur boven" },
    { map: ["AAA", "AAA", "BBB"], objectAt: [2, 1], owner: [1, 1], why: "achter een muur onder" },
    { map: ["ABA", "ABA", "ABA"], objectAt: [1, 0], owner: [1, 1], why: "achter een muur links" },
    { map: ["ABA", "ABA", "ABA"], objectAt: [1, 2], owner: [1, 1], why: "achter een muur rechts" },
  ];
  for (const { map, objectAt, owner, why } of cases) {
    for (const type of ALL_TYPES) {
      const board = boardFromMap(map, [{ type, cells: [objectAt] }]);
      assert.equal(holds({ type: "C-BESIDE", object: type }, "P", board, ownerAt("P", owner)), false, `${type} ${why}`);
      assert.equal(holds({ type: "C-BESIDE", object: type, negated: true }, "P", board, ownerAt("P", owner)), true, `${type} ${why}, ontkend`);
    }
  }
});

test("C-BESIDE: de eigen cel telt niet mee, ook niet als de persoon op een object van het gevraagde type zit", () => {
  const board = boardFromMap(["AA", "AA"], [{ type: "sofa", cells: [[0, 0]] }]);
  assert.equal(holds({ type: "C-BESIDE", object: "sofa" }, "P", board, ownerAt("P", [0, 0])), false, "alleen de eigen cel");
});

test("C-BESIDE: een andere cel van een object van meer cellen telt wel, want de clue kijkt naar het type van de buurcel", () => {
  const twoCells = boardFromMap(["AA", "AA"], [{ type: "sofa", cells: [[0, 0], [0, 1]] }]);
  assert.equal(holds({ type: "C-BESIDE", object: "sofa" }, "P", twoCells, ownerAt("P", [0, 0])), true, "de andere cel van de sofa ligt ernaast");
});

// ---------------------------------------------------------------------------
// C-ROW en C-COL op kleine borden: k loopt van 0 tot en met N - 1
// ---------------------------------------------------------------------------

test("C-ROW en C-COL: op een bord van 2×2 is k = N - 1 de onderste rij en de rechterkolom, en k = N komt nooit voor", () => {
  const board = boardFromMap(["AB", "AB"]);
  const at = (cell: Cell) => ownerAt("P", cell);
  assert.equal(holds({ type: "C-ROW", k: 1 }, "P", board, at([1, 0])), true);
  assert.equal(holds({ type: "C-ROW", k: 1 }, "P", board, at([0, 1])), false);
  assert.equal(holds({ type: "C-COL", k: 1 }, "P", board, at([0, 1])), true);
  assert.equal(holds({ type: "C-COL", k: 1 }, "P", board, at([1, 0])), false);
  for (const cell of allCells(2)) {
    assert.equal(holds({ type: "C-ROW", k: 2 }, "P", board, at(cell)), false, `rij 2 op ${JSON.stringify(cell)}`);
    assert.equal(holds({ type: "C-COL", k: 2 }, "P", board, at(cell)), false, `kolom 2 op ${JSON.stringify(cell)}`);
  }
});

test("C-ROW en C-COL: op een bord van 3×3 is k = 2 de laatste rij en kolom, ook als rij en kolom verschillen", () => {
  const board = boardFromMap(["AAA", "AAA", "AAA"]);
  assert.equal(holds({ type: "C-ROW", k: 2 }, "P", board, ownerAt("P", [2, 0])), true);
  assert.equal(holds({ type: "C-COL", k: 2 }, "P", board, ownerAt("P", [2, 0])), false);
  assert.equal(holds({ type: "C-ROW", k: 0 }, "P", board, ownerAt("P", [0, 2])), true);
  assert.equal(holds({ type: "C-COL", k: 0 }, "P", board, ownerAt("P", [0, 2])), false);
  assert.equal(holds({ type: "C-COL", k: 2 }, "P", board, ownerAt("P", [0, 2])), true);
});

// ---------------------------------------------------------------------------
// Algemene eigenschappen en R-CLUE-1
// ---------------------------------------------------------------------------

function deepFreeze<T>(value: T): T {
  if (typeof value === "object" && value !== null && !Object.isFrozen(value)) {
    Object.freeze(value);
    Object.values(value).forEach(deepFreeze);
  }
  return value;
}

test("ALG: holds werkt op een diep bevroren puzzel, oplossing en clue, dus hij wijzigt niets", () => {
  const frozenPuzzle: Puzzle = deepFreeze(housePuzzle());
  const frozenSolution = deepFreeze(houseSolution());
  for (const clue of everyClue) {
    for (const person of PEOPLE) {
      holds(deepFreeze({ ...clue }), person, frozenPuzzle, frozenSolution);
      holds(deepFreeze({ ...clue, negated: true }), person, frozenPuzzle, frozenSolution);
    }
  }
  assert.deepEqual(frozenPuzzle, housePuzzle());
  assert.deepEqual(frozenSolution, houseSolution());
});

test("ALG: holds geeft hetzelfde antwoord bij herhaling en de clues over de eigen cel (C-ROOM, C-ON, C-BESIDE, C-ROW, C-COL, C-ROOM-CORNER) hangen niet af van de plek van de anderen", () => {
  for (const clue of everyClue) {
    for (const person of PEOPLE) {
      const first = holds(clue, person, puzzle, solution);
      assert.equal(holds(clue, person, puzzle, solution), first);
      // Zonder de anderen: alleen de plek van de eigenaar telt.
      const own = solution.placements[person] as Cell;
      const alone = ownerAt(person, own);
      assert.equal(holds(clue, person, puzzle, alone), first, `${describe(clue)} voor ${person}`);
    }
  }
});

test("ALG: holds hangt niet af van het geslacht of de rol van de eigenaar", () => {
  const swapped = housePuzzle();
  for (const person of swapped.persons) {
    person.gender = person.gender === "m" ? "v" : "m";
    person.role = person.role === "victim" ? "suspect" : "victim";
  }
  for (const clue of everyClue) {
    for (const person of PEOPLE) {
      assert.equal(holds(clue, person, swapped, solution), holds(clue, person, puzzle, solution), `${describe(clue)} voor ${person}`);
    }
  }
});

test("R-CLUE-1: de clues van de verdachten in het huis zijn waar in de oplossing, ontkend zijn ze onwaar", () => {
  const suspects = puzzle.persons.filter((person) => person.role === "suspect");
  assert.equal(suspects.length, 5);
  for (const person of suspects) {
    for (const clue of person.clues) {
      assert.ok(clue.type !== "R-KILL-1");
      const cellClue = clue as CellClue;
      assert.equal(holds(cellClue, person.name, puzzle, solution), true, `${person.name}: ${describe(cellClue)}`);
      assert.equal(holds({ ...cellClue, negated: true }, person.name, puzzle, solution), false, `${person.name}: ${describe(cellClue)} ontkend`);
    }
  }
});
