import { test } from "node:test";
import assert from "node:assert/strict";
import { createRandom } from "./random.js";

/*
 * De toevalsbron van de generator: een eigen reeks uit de seed, zonder dependency (G-1).
 * Dezelfde seed geeft altijd dezelfde reeks; de klok en `Math.random` spelen geen rol.
 */

/** De eerste `count` trekkingen `int(bound)` van een verse bron met deze seed. */
function draws(seed: string, count: number, bound = 1000): number[] {
  const random = createRandom(seed);
  return Array.from({ length: count }, () => random.int(bound));
}

test("G-1: dezelfde seed geeft dezelfde reeks getallen", () => {
  for (const seed of ["", "6a:1", "daily-murdoku:2026-12-15", "🔍 ü"]) {
    assert.deepEqual(draws(seed, 200), draws(seed, 200), JSON.stringify(seed));
  }
});

test("G-1: de reeks van een vaste seed ligt vast, ook op een andere machine of een andere dag", () => {
  // Vastgelegd uit de eerste versie (een snapshot, geen handberekening). Verandert deze reeks,
  // dan verandert elke gegenereerde puzzel.
  assert.deepEqual(draws("daily-murdoku:2026-12-15", 8), [321, 505, 658, 546, 528, 692, 998, 246]);
  assert.deepEqual(draws("", 8), [563, 771, 7, 953, 973, 677, 476, 292]);
});

test("ALG: verschillende seeds geven verschillende reeksen, ook als ze maar één teken schelen", () => {
  const seeds = [
    "",
    " ",
    "a",
    "b",
    "ab",
    "ba",
    "6a:1",
    "6a:2",
    "6a:10",
    "daily-murdoku:2026-12-15",
    "daily-murdoku:2026-12-16",
    "🔍 ü",
    "🔍 u",
  ];
  const sequences = new Set(seeds.map((seed) => draws(seed, 20).join(",")));
  assert.equal(sequences.size, seeds.length);
});

test("ALG: int(bound) geeft gehele getallen van 0 tot en met bound − 1, elk ongeveer even vaak", () => {
  const random = createRandom("verdeling");
  const counts = [0, 0, 0, 0, 0, 0];
  for (let i = 0; i < 6000; i++) {
    const value = random.int(6);
    assert.ok(Number.isInteger(value) && value >= 0 && value < 6, `int(6) gaf ${value}`);
    counts[value]! += 1;
  }
  for (const [value, count] of counts.entries()) {
    assert.ok(count > 900 && count < 1100, `${value} kwam ${count} keer voor in 6000 trekkingen`);
  }
});

test("ALG: int(1) is altijd 0", () => {
  const random = createRandom("één");
  assert.deepEqual(
    Array.from({ length: 20 }, () => random.int(1)),
    new Array(20).fill(0),
  );
});

test("ALG: int weigert een grens die geen positief geheel getal is", () => {
  const random = createRandom("grens");
  for (const bound of [0, -1, 1.5, Number.NaN, Number.POSITIVE_INFINITY]) {
    assert.throws(() => random.int(bound), RangeError, `int(${bound})`);
  }
});

test("ALG: between(min, max) geeft gehele getallen van min tot en met max, beide grenzen inbegrepen", () => {
  const random = createRandom("tussen");
  const seen = new Set(Array.from({ length: 300 }, () => random.between(3, 6)));
  assert.deepEqual([...seen].sort(), [3, 4, 5, 6]);
  assert.deepEqual(
    Array.from({ length: 10 }, () => random.between(4, 4)),
    new Array(10).fill(4),
  );
});

test("ALG: pick kiest een element uit de lijst en weigert een lege lijst", () => {
  const random = createRandom("kies");
  const items = ["a", "b", "c"];
  const seen = new Set(Array.from({ length: 100 }, () => random.pick(items)));
  assert.deepEqual([...seen].sort(), ["a", "b", "c"]);
  assert.throws(() => random.pick([]), RangeError);
});

test("ALG: shuffle geeft dezelfde elementen in een nieuwe lijst en wijzigt zijn invoer niet", () => {
  const random = createRandom("schud");
  const items = [1, 2, 3, 4, 5, 6];
  const shuffled = random.shuffle(items);
  assert.deepEqual(items, [1, 2, 3, 4, 5, 6]);
  assert.notEqual(shuffled, items);
  assert.deepEqual([...shuffled].sort(), items);
  assert.deepEqual(random.shuffle([]), []);
});

test("ALG: shuffle geeft elke volgorde van drie elementen ongeveer even vaak", () => {
  const random = createRandom("volgordes");
  const counts = new Map<string, number>();
  for (let i = 0; i < 6000; i++) {
    const order = random.shuffle(["a", "b", "c"]).join("");
    counts.set(order, (counts.get(order) ?? 0) + 1);
  }
  assert.deepEqual([...counts.keys()].sort(), ["abc", "acb", "bac", "bca", "cab", "cba"]);
  for (const [order, count] of counts) {
    assert.ok(count > 900 && count < 1100, `${order} kwam ${count} keer voor in 6000 keer schudden`);
  }
});
