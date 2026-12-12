import { test } from "node:test";
import assert from "node:assert/strict";
import { OBJECT_CATALOG, isObjectType, isOccupiable, type ObjectType } from "./catalog.js";

// Catalogus v1 uit spec §2.3 (R-OBJ-CAT), met de Engelse identifiers (besluit V9).
const occupiable: ObjectType[] = ["chair", "armchair", "sofa", "stool", "bed", "rug", "puddle"];
const blocking: ObjectType[] = [
  "table",
  "plant",
  "cactus",
  "cabinet",
  "bookshelf",
  "tv",
  "piano",
  "fireplace",
  "statue",
  "barrel",
  "desk",
];

for (const type of occupiable) {
  test(`R-OBJ-2: objecttype ${type} is bezetbaar`, () => {
    assert.ok(isObjectType(type), `${type} hoort in de catalogus`);
    assert.equal(OBJECT_CATALOG[type], "occupiable");
    assert.equal(isOccupiable(type), true);
  });
}

for (const type of blocking) {
  test(`R-OBJ-1: objecttype ${type} is blokkerend`, () => {
    assert.ok(isObjectType(type), `${type} hoort in de catalogus`);
    assert.equal(OBJECT_CATALOG[type], "blocking");
    assert.equal(isOccupiable(type), false);
  });
}

test("R-OBJ-CAT: de catalogus bevat precies de 18 typen uit de spec", () => {
  assert.deepEqual(Object.keys(OBJECT_CATALOG).sort(), [...occupiable, ...blocking].sort());
});

test("R-OBJ-CAT: een Nederlandse naam of een onbekend type is geen objecttype", () => {
  for (const value of ["stoel", "lamp", "Chair", "", "constructor", "toString", 7, null, undefined]) {
    assert.equal(isObjectType(value), false, `${String(value)} is geen objecttype`);
  }
});
