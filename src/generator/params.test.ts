import { test } from "node:test";
import assert from "node:assert/strict";
import { ROOM_NAMES } from "../model/names.js";
import { validateSolution } from "../model/solution.js";
import { validatePuzzle } from "../model/validate-puzzle.js";
import { generateCandidate, type CandidateParams } from "./generate-candidate.js";
import { generateBoard, NoBoardError } from "./generate-board.js";
import { DEFAULT_PARAMS, GeneratorError, type GeneratorParams } from "./params.js";

/*
 * De knoppen van de generator (D-4): de rastergrootte, het aantal kamers en het aantal en
 * de grootte van de objecten. Ze staan in DEFAULT_PARAMS en zijn per aanroep te overschrijven.
 */

const SEEDS = Array.from({ length: 20 }, (_, index) => `params:${index + 1}`);

function boards(params: Partial<GeneratorParams>) {
  return SEEDS.map((seed) => generateBoard(seed, params));
}

/** De regels van de fouten die validatePuzzle meldt, zonder de verwachte R-CLUE-0 per verdachte. */
function unexpectedRules(board: ReturnType<typeof generateBoard>): string[] {
  return validatePuzzle(board.puzzle)
    .map((error) => error.rule)
    .filter((rule) => rule !== "R-CLUE-0");
}

test("D-4: DEFAULT_PARAMS bevat alle knoppen: de rastergrootte, het aantal kamers en het aantal en de grootte van objecten", () => {
  assert.deepEqual(Object.keys(DEFAULT_PARAMS).sort(), [
    "maxObjectCells",
    "maxObjects",
    "maxRooms",
    "minObjects",
    "minRooms",
    "size",
  ]);
  for (const [knob, value] of Object.entries(DEFAULT_PARAMS)) {
    assert.ok(Number.isInteger(value), `${knob} is ${value}`);
  }
});

test("R-GRID-2: de standaardgrootte is 6, de rastergrootte van v1", () => {
  assert.equal(DEFAULT_PARAMS.size, 6);
  assert.equal(generateBoard("params:1").puzzle.size, 6);
});

test("D-4: zonder params, met een leeg object en met DEFAULT_PARAMS zelf komt hetzelfde bord terug", () => {
  for (const seed of SEEDS) {
    const expected = generateBoard(seed);
    assert.deepEqual(generateBoard(seed, {}), expected);
    assert.deepEqual(generateBoard(seed, DEFAULT_PARAMS), expected);
    assert.deepEqual(generateBoard(seed, { ...DEFAULT_PARAMS }), expected);
  }
});

test("ALG: DEFAULT_PARAMS is niet te wijzigen, en generateBoard wijzigt de meegegeven params niet", () => {
  assert.ok(Object.isFrozen(DEFAULT_PARAMS));
  const params = Object.freeze({ size: 5, minRooms: 3 });
  generateBoard("params:1", params);
  assert.deepEqual(params, { size: 5, minRooms: 3 });
});

test("R-GRID-2: de generator accepteert N = 4, 5 en 6 en maakt een bord van die grootte", () => {
  for (const size of [4, 5, 6]) {
    for (const board of boards({ size })) {
      const { puzzle, solution } = board;
      assert.equal(puzzle.size, size);
      assert.equal(puzzle.roomGrid.length, size);
      assert.equal(puzzle.persons.length, size);
      assert.deepEqual(unexpectedRules(board), []);
      assert.deepEqual(validateSolution(puzzle, solution), []);
    }
  }
});

test("R-GRID-2: een rastergrootte buiten 4 tot en met 6 geeft een fout met regel-ID R-GRID-2", () => {
  const sizes: unknown[] = [1, 3, 7, 0, 2, -6, 100, 5.5, Number.NaN, Number.POSITIVE_INFINITY, "6", null, undefined];
  for (const size of sizes) {
    assert.throws(
      () => generateBoard("6a:1", { size: size as number }),
      (error: unknown) => {
        assert.ok(error instanceof GeneratorError, `size ${String(size)} gaf ${String(error)}`);
        assert.equal(error.rule, "R-GRID-2");
        assert.match(error.message, /R-GRID-2/);
        return true;
      },
    );
  }
});

test("D-4: het aantal kamers ligt tussen minRooms en maxRooms, en elk aantal daartussen komt voor", () => {
  const { minRooms, maxRooms } = DEFAULT_PARAMS;
  const counts = new Set(boards({}).map(({ puzzle }) => puzzle.rooms.length));
  const expected = Array.from({ length: maxRooms - minRooms + 1 }, (_, index) => minRooms + index);
  assert.deepEqual([...counts].sort((a, b) => a - b), expected);
});

test("D-4: met minRooms gelijk aan maxRooms heeft elk bord precies dat aantal kamers", () => {
  for (const [size, rooms] of [
    [6, 2],
    [6, 3],
    [6, 9],
    [5, 8],
    [4, 2],
    [4, 7],
    // Het uiterste: dertien kamers van één cel en één kamer van drie cellen in een hoek.
    [4, 14],
  ] as const) {
    for (const board of boards({ size, minRooms: rooms, maxRooms: rooms })) {
      assert.equal(board.puzzle.rooms.length, rooms, `N = ${size}`);
      assert.deepEqual(unexpectedRules(board), []);
      assert.deepEqual(validateSolution(board.puzzle, board.solution), []);
    }
  }
});

test("D-4: het aantal objecten ligt tussen minObjects en maxObjects, en elk aantal daartussen komt voor", () => {
  const { minObjects, maxObjects } = DEFAULT_PARAMS;
  const counts = new Set(boards({}).map(({ puzzle }) => puzzle.objects.length));
  const expected = Array.from({ length: maxObjects - minObjects + 1 }, (_, index) => minObjects + index);
  assert.deepEqual([...counts].sort((a, b) => a - b), expected);
});

test("D-4: met minObjects gelijk aan maxObjects heeft elk bord precies dat aantal objecten, ook nul", () => {
  for (const objects of [0, 1, 7]) {
    for (const board of boards({ minObjects: objects, maxObjects: objects })) {
      assert.equal(board.puzzle.objects.length, objects);
      assert.deepEqual(unexpectedRules(board), []);
    }
  }
});

test("D-4: geen object is groter dan maxObjectCells, en de grootste toegestane grootte komt voor", () => {
  for (const maxObjectCells of [1, 2, 3]) {
    const sizes = boards({ maxObjectCells }).flatMap(({ puzzle }) => puzzle.objects.map((object) => object.cells.length));
    assert.equal(Math.max(...sizes), maxObjectCells);
    assert.equal(Math.min(...sizes), 1);
  }
});

test("R-PLACE-4: ook op een vol bord (N = 4, zes objecten van twee cellen) staat niemand op een blokkerend object", () => {
  for (const board of boards({ size: 4, minObjects: 6, maxObjects: 6, maxObjectCells: 2 })) {
    assert.equal(board.puzzle.objects.length, 6);
    assert.deepEqual(unexpectedRules(board), []);
    assert.deepEqual(validateSolution(board.puzzle, board.solution), []);
  }
});

/**
 * De aanroep geeft een RangeError waarvan de melding de knop noemt. De melding telt mee: een
 * RangeError die toevallig dieper in de generator ontstaat, is geen controle van de knoppen.
 */
function assertRangeError(params: Partial<GeneratorParams>, message: RegExp): void {
  assert.throws(
    () => generateBoard("6a:1", params),
    (error: unknown) => {
      assert.ok(error instanceof RangeError, `${JSON.stringify(params)} gaf ${String(error)}`);
      assert.match(error.message, message, JSON.stringify(params));
      return true;
    },
  );
}

test("ALG: een minimum aantal kamers boven het maximum geeft een RangeError", () => {
  assertRangeError({ minRooms: 6, maxRooms: 5 }, /minRooms \(6\) is groter dan maxRooms \(5\)/);
  assertRangeError({ minRooms: DEFAULT_PARAMS.maxRooms + 1 }, /minRooms .* is groter dan maxRooms/);
  assertRangeError({ minRooms: 3, maxRooms: 2 }, /minRooms .* is groter dan maxRooms/);
});

test("ALG: minder dan 2 kamers geeft een RangeError (R-ROOM-4)", () => {
  for (const minRooms of [1, 0, -2]) {
    assertRangeError({ minRooms }, /minRooms is -?\d; een bord heeft minstens 2 kamers/);
    assertRangeError({ minRooms, maxRooms: minRooms }, /minRooms is -?\d; een bord heeft minstens 2 kamers/);
  }
  // Ook een maximum onder de 2 kan niet: dan ligt het minimum erboven of zelf onder de 2.
  assertRangeError({ maxRooms: 1 }, /minRooms .* is groter dan maxRooms/);
});

test("ALG: meer kamers dan er namen zijn of dan er op het raster passen geeft een RangeError", () => {
  assertRangeError({ maxRooms: ROOM_NAMES.length + 1 }, /maxRooms is 21; bij N = 6 zijn er hooguit 20 kamers mogelijk/);
  // De kamer van het slachtoffer heeft twee personen in verschillende rijen en kolommen, en
  // dus minstens drie cellen (R-KILL-1, R-PLACE-1, R-PLACE-2, R-ROOM-2): hooguit N² − 2 kamers.
  assertRangeError({ size: 4, maxRooms: 15 }, /maxRooms is 15; bij N = 4 zijn er hooguit 14 kamers mogelijk/);
  assert.doesNotThrow(() => generateBoard("6a:1", { size: 4, maxRooms: 14 }));
  assert.doesNotThrow(() => generateBoard("6a:1", { maxRooms: ROOM_NAMES.length }));
});

test("ALG: vindt de generator binnen zijn maximum aantal pogingen geen bord, dan gooit hij een NoBoardError en geeft hij geen bord", () => {
  // Op 4×4 met 14 kamers kan alleen een kamer van drie cellen in een hoek twee personen
  // bevatten (R-KILL-1). Bij ongeveer 1 op de 300 seeds komt zo'n indeling met een passende
  // plaatsing niet voor binnen het maximum. De test zoekt de eerste seed waarbij dat gebeurt,
  // zodat hij niet aan één toevallige seed hangt.
  const params = { size: 4, minRooms: 14, maxRooms: 14 };
  let failure: { seed: string; error: unknown } | undefined;
  for (let index = 1; index <= 2000 && failure === undefined; index++) {
    const seed = `geen-bord:${index}`;
    let board: ReturnType<typeof generateBoard>;
    try {
      board = generateBoard(seed, params);
    } catch (error) {
      failure = { seed, error };
      continue;
    }
    // Geeft de generator wel een bord, dan is het een geldig bord.
    assert.equal(board.puzzle.rooms.length, 14, seed);
    assert.deepEqual(unexpectedRules(board), [], seed);
    assert.deepEqual(validateSolution(board.puzzle, board.solution), [], seed);
  }
  assert.ok(failure !== undefined, "geen van de 2000 seeds gaf een fout");
  const { seed, error } = failure;
  // Een eigen foutklasse: wie "geen bord" opvangt (G-3, besluit V54), vangt zo geen andere fouten op.
  assert.ok(error instanceof NoBoardError, `${seed}: ${String(error)}`);
  assert.ok(!(error instanceof RangeError) && !(error instanceof GeneratorError), `${seed}: ${String(error)}`);
  assert.equal(error.name, "NoBoardError", seed);
  assert.match(error.message, /^geen bord gevonden/, seed);

  // Dezelfde seed geeft dezelfde fout (G-1), en met de standaardknoppen gewoon een bord.
  assert.throws(() => generateBoard(seed, params), /^NoBoardError: geen bord gevonden/);
  assert.doesNotThrow(() => generateBoard(seed));
  assert.doesNotThrow(() => generateBoard(seed, { size: 4 }));
});

test("ALG: een ongeldig aantal of een ongeldige grootte van objecten geeft een RangeError", () => {
  assertRangeError({ minObjects: 5, maxObjects: 4 }, /minObjects \(5\) is groter dan maxObjects \(4\)/);
  assertRangeError({ minObjects: DEFAULT_PARAMS.maxObjects + 1 }, /minObjects .* is groter dan maxObjects/);
  assertRangeError({ minObjects: -1 }, /minObjects is -1/);
  assertRangeError({ maxObjectCells: 0 }, /maxObjectCells is 0/);
  assertRangeError({ maxObjectCells: -2 }, /maxObjectCells is -2/);
  // Meer objectcellen dan er cellen zonder persoon zijn: 4 × 4 − 4 = 12 en 6 × 6 − 6 = 30.
  assertRangeError({ size: 4, maxObjects: 7, maxObjectCells: 2 }, /maxObjects × maxObjectCells is 14; bij N = 4 .* 12 cellen/);
  assertRangeError({ size: 6, minObjects: 31, maxObjects: 31, maxObjectCells: 1 }, /is 31; bij N = 6 .* 30 cellen/);
  assert.doesNotThrow(() => generateBoard("6a:1", { size: 6, minObjects: 30, maxObjects: 30, maxObjectCells: 1 }));
  assert.doesNotThrow(() => generateBoard("6a:1", { size: 4, maxObjects: 6, maxObjectCells: 2 }));
});

test("ALG: een knop die geen geheel getal is geeft een RangeError", () => {
  const knobs = ["minRooms", "maxRooms", "minObjects", "maxObjects", "maxObjectCells"] as const;
  for (const knob of knobs) {
    for (const value of [2.5, Number.NaN, Number.POSITIVE_INFINITY, "3", null, undefined]) {
      assertRangeError({ [knob]: value as number }, new RegExp(`^${knob} moet een geheel getal zijn`));
    }
  }
});

test("ALG: een onbekende knop geeft een RangeError die de knop noemt, ook naast geldige knoppen", () => {
  for (const params of [{ maxRoom: 3 }, { size: 5, rooms: 4 }, { minRooms: 2, clueTypes: ["C-ALONE"] }]) {
    const key = Object.keys(params).find((name) => !(name in DEFAULT_PARAMS))!;
    assertRangeError(params as Partial<GeneratorParams>, new RegExp(`onbekende knop ${JSON.stringify(key)}`));
  }
});

test("ALG: generateCandidate geeft bij een onbekende knop een RangeError, en clueTypes is geen onbekende knop", () => {
  assert.throws(() => generateCandidate("6a:1", "makkelijk", { clueType: ["C-ALONE"] } as CandidateParams), RangeError);
  assert.doesNotThrow(() => generateCandidate("6a:1", "makkelijk", { size: 4, clueTypes: ["C-ALONE"] }));
});
