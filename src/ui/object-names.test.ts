import { test } from "node:test";
import assert from "node:assert/strict";
import { OBJECT_CATALOG } from "../model/catalog.js";
import { OBJECT_NAMES } from "./object-names.js";

// De tabel van R-OBJ-CAT uit spec §2.3: Nederlandse naam en identifier, hier uitgeschreven
// uit de spec en niet uit de code.
const occupiable: Array<[type: string, name: string]> = [
  ["chair", "stoel"],
  ["armchair", "fauteuil"],
  ["sofa", "bank"],
  ["stool", "kruk"],
  ["bed", "bed"],
  ["rug", "tapijt"],
  ["puddle", "plas"],
];
const blocking: Array<[type: string, name: string]> = [
  ["table", "tafel"],
  ["plant", "plant"],
  ["cactus", "cactus"],
  ["cabinet", "kast"],
  ["bookshelf", "boekenplank"],
  ["tv", "tv"],
  ["piano", "piano"],
  ["fireplace", "haard"],
  ["statue", "standbeeld"],
  ["barrel", "ton"],
  ["desk", "bureau"],
];
const specNames = [...occupiable, ...blocking];

test("R-OBJ-CAT: de tabel in deze test telt 7 bezetbare en 11 blokkerende typen, samen de 18 van de catalogus", () => {
  assert.equal(new Set(occupiable.map(([type]) => type)).size, 7);
  assert.equal(new Set(blocking.map(([type]) => type)).size, 11);
  assert.deepEqual(specNames.map(([type]) => type).sort(), Object.keys(OBJECT_CATALOG).sort());
});

for (const [type, name] of specNames) {
  test(`R-OBJ-CAT: objecttype ${type} heet in het Nederlands "${name}"`, () => {
    assert.equal((OBJECT_NAMES as Record<string, string>)[type], name);
  });
}

test("R-OBJ-CAT: er is geen Nederlandse naam voor een type buiten de catalogus", () => {
  assert.deepEqual(Object.keys(OBJECT_NAMES).sort(), Object.keys(OBJECT_CATALOG).sort());
  assert.equal(Object.keys(OBJECT_NAMES).length, 18);
});

test("T-5: elke Nederlandse objectnaam begint met een kleine letter en is één woord", () => {
  const names = Object.values(OBJECT_NAMES);
  assert.equal(names.length, 18);
  for (const name of names) {
    assert.match(name, /^[a-z]+$/);
  }
});
