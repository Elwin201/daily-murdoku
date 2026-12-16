import { test } from "node:test";
import assert from "node:assert/strict";
import { OBJECT_CATALOG } from "../model/catalog.js";
import { PERSON_NAMES, ROOM_NAMES } from "../model/names.js";
import { serializePuzzle } from "../model/puzzle.js";
import { serializeSolution } from "../model/solution.js";
import { generateBoard } from "./generate-board.js";

/*
 * De namenlijst, de kamerlijst en de objectcatalogus horen bij het gedeelde puzzelformaat
 * (R-NAME-3, R-OBJ-CAT). Hun inhoud ligt vast in de spec, hun volgorde niet: de tests van het
 * formaat vergelijken ze gesorteerd. Het bord van een seed mag daarom niet van die volgorde
 * afhangen, anders verandert een herschikking van een lijst ongemerkt elke puzzel (G-1).
 *
 * Deze test draait de gedeelde lijsten om. Hij staat in een eigen bestand, en dus in een eigen
 * proces, zodat geen andere test de omgedraaide lijsten ziet.
 */

const SEEDS = ["6a:1", "6a:2", "6a:3", "volgorde", "daily-murdoku:2026-12-16"];
const SIZES = [4, 5, 6];

function boards(): string[] {
  return SEEDS.flatMap((seed) =>
    SIZES.map((size) => {
      const { puzzle, solution } = generateBoard(seed, { size });
      return `${serializePuzzle(puzzle)}\n${serializeSolution(solution)}`;
    }),
  );
}

/** Draait de volgorde van de sleutels van een object om, in het object zelf. */
function reverseKeys(record: Record<string, unknown>): void {
  const entries = Object.entries(record).reverse();
  for (const [key] of entries) {
    delete record[key];
  }
  for (const [key, value] of entries) {
    record[key] = value;
  }
}

test("ALG: het bord hangt niet af van de volgorde van de gedeelde namenlijst, kamerlijst en objectcatalogus", () => {
  const before = boards();
  const firstNames = [PERSON_NAMES[0]?.name, ROOM_NAMES[0]?.name, Object.keys(OBJECT_CATALOG)[0]];
  const types = Object.keys(OBJECT_CATALOG).sort();

  const lists = [PERSON_NAMES as unknown[], ROOM_NAMES as unknown[]];
  const reverseAll = (): void => {
    for (const list of lists) {
      list.reverse();
    }
    reverseKeys(OBJECT_CATALOG);
  };
  reverseAll();
  let after: string[];
  try {
    // De lijsten staan nu echt andersom, met dezelfde inhoud.
    assert.notDeepEqual([PERSON_NAMES[0]?.name, ROOM_NAMES[0]?.name, Object.keys(OBJECT_CATALOG)[0]], firstNames);
    assert.equal(PERSON_NAMES.at(-1)?.name, firstNames[0]);
    assert.equal(ROOM_NAMES.at(-1)?.name, firstNames[1]);
    assert.equal(Object.keys(OBJECT_CATALOG).at(-1), firstNames[2]);
    assert.deepEqual(Object.keys(OBJECT_CATALOG).sort(), types);
    after = boards();
  } finally {
    reverseAll();
  }
  assert.deepEqual([PERSON_NAMES[0]?.name, ROOM_NAMES[0]?.name, Object.keys(OBJECT_CATALOG)[0]], firstNames);
  assert.deepEqual(after, before);

  // De borden gebruiken de lijsten wel: over de seeds heen komen veel namen en objecttypen voor.
  const used = new Set(before.flatMap((board) => board.match(/"(name|type)": ?"[^"]+"/g) ?? []));
  assert.ok(used.size >= 40, `${used.size} verschillende namen en typen`);
});
