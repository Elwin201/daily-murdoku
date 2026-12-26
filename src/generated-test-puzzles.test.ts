import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  DAILY_SEED_PREFIX,
  MEDIUM_PREVIEW_SEEDS,
  PREVIEW_SEEDS,
  TEST_SEEDS,
  generateTestPuzzle,
  testSeedDifficulty,
  testSeedName,
} from "./generated-test-puzzles.js";
import { parsePuzzle } from "./model/puzzle.js";
import { parseSolution } from "./model/solution.js";
import { PublicationError, type Published, type RejectedAttempt } from "./publish/generate.js";
import { MEDIUM_SNAPSHOT_SEEDS, SNAPSHOT_SEEDS } from "./publish/snapshot-seeds.js";

/*
 * De gegenereerde testpuzzels van een preview-build (spec UI-PREVIEW, besluit V58): welke
 * seeds testseeds zijn, hoe hun pagina heet, en wat de build van `generate` overneemt. Deze
 * tests gebruiken een vervangende `generate`; de echte generator draait in
 * src/site-builder-gegenereerd.test.ts.
 */

/** Een goedgekeurde puzzel om door te geven: de golden fixture feest-6x6. `tsc` kopieert geen JSON naar dist/. */
function published(attempt: number = 1, rejected: RejectedAttempt[] = []): Published {
  const read = (suffix: string): string => readFileSync(new URL(`../src/fixtures/golden/feest-6x6.${suffix}.json`, import.meta.url), "utf8");
  const puzzle = parsePuzzle(read("puzzle"));
  const solution = parseSolution(read("solution"));
  assert.ok(puzzle.ok && solution.ok);
  return { puzzle: puzzle.value, solution: solution.value, attempt, rejected };
}

const REJECTED: RejectedAttempt[] = [
  { seed: "preview:3", candidate: true, reasons: [{ rule: "V-UNIQUE", message: "de verifier keurt deze eis af" }] },
  { seed: "preview:3:1", candidate: false, reasons: [{ rule: "G-3", message: "D-3: geen puzzel gevonden" }] },
];

// --- De testseeds ------------------------------------------------------------------------

test('UI-PREVIEW: de testseeds zijn de seeds van de makkelijke puzzelsnapshots, in de volgorde van de generatortests, dan "preview:1" tot en met "preview:10" en dan "preview:gemiddeld:1" tot en met "preview:gemiddeld:10" (besluiten V58 en V86, UI-INDEX)', () => {
  assert.deepEqual(PREVIEW_SEEDS, [
    "preview:1",
    "preview:2",
    "preview:3",
    "preview:4",
    "preview:5",
    "preview:6",
    "preview:7",
    "preview:8",
    "preview:9",
    "preview:10",
  ]);
  assert.deepEqual(MEDIUM_PREVIEW_SEEDS, [
    "preview:gemiddeld:1",
    "preview:gemiddeld:2",
    "preview:gemiddeld:3",
    "preview:gemiddeld:4",
    "preview:gemiddeld:5",
    "preview:gemiddeld:6",
    "preview:gemiddeld:7",
    "preview:gemiddeld:8",
    "preview:gemiddeld:9",
    "preview:gemiddeld:10",
  ]);
  assert.deepEqual(TEST_SEEDS, [...SNAPSHOT_SEEDS, ...PREVIEW_SEEDS, ...MEDIUM_PREVIEW_SEEDS]);
  assert.deepEqual(TEST_SEEDS.slice(0, 3), ["snapshot:1", "snapshot:2", "snapshot:3"]);
  assert.equal(new Set(TEST_SEEDS).size, TEST_SEEDS.length, "een testseed staat er twee keer in");
});

test("UI-INDEX: de seed van een gemiddelde puzzelsnapshot is een van de gemiddelde testseeds en staat dus maar één keer in de lijst (UI-PREVIEW, besluit V86)", () => {
  assert.ok(MEDIUM_SNAPSHOT_SEEDS.length > 0);
  for (const seed of MEDIUM_SNAPSHOT_SEEDS) {
    assert.ok(MEDIUM_PREVIEW_SEEDS.includes(seed), seed);
    assert.equal(TEST_SEEDS.filter((other) => other === seed).length, 1, seed);
  }
});

test('UI-PREVIEW: alleen een testseed die begint met "preview:gemiddeld:" is gemiddeld, elke andere is makkelijk (besluit V86)', () => {
  for (const seed of MEDIUM_PREVIEW_SEEDS) assert.equal(testSeedDifficulty(seed), "gemiddeld", seed);
  for (const seed of [...SNAPSHOT_SEEDS, ...PREVIEW_SEEDS]) assert.equal(testSeedDifficulty(seed), "makkelijk", seed);
  for (const seed of ["preview:gemiddeld", "Preview:gemiddeld:1", "snapshot:gemiddeld:1", " preview:gemiddeld:1", "preview:gemiddeldst:1"]) {
    assert.equal(testSeedDifficulty(seed), "makkelijk", seed);
  }
});

test('UI-PREVIEW: geen enkele testseed begint met "daily-murdoku:": een seed van G-2 is nooit een testseed (besluit V65)', () => {
  assert.equal(DAILY_SEED_PREFIX, "daily-murdoku:");
  for (const seed of TEST_SEEDS) {
    assert.ok(!seed.startsWith("daily-murdoku:"), `${seed} is een seed van de puzzel van de dag`);
  }
});

for (const seed of ["daily-murdoku:2026-12-17", "daily-murdoku:", "daily-murdoku:2026-12-17:1"]) {
  test(`UI-PREVIEW: van de seed ${JSON.stringify(seed)} komt geen testpuzzel: generate wordt niet aangeroepen (G-4, besluit V65)`, () => {
    let calls = 0;
    assert.throws(
      () =>
        generateTestPuzzle(seed, () => {
          calls++;
          return published();
        }),
      (error) => error instanceof Error && error.message.includes("daily-murdoku:") && error.message.includes("V65"),
    );
    assert.equal(calls, 0);
  });
}

test("ALG: een seed die alleen op een puzzel van de dag lijkt, is wel een testseed", () => {
  for (const seed of ["Daily-murdoku:2026-12-17", "daily-murdoku", "preview:daily-murdoku:1", " daily-murdoku:1"]) {
    assert.equal(generateTestPuzzle(seed, () => published()).seed, seed);
  }
});

// --- De naam van de pagina ---------------------------------------------------------------

test('UI-PREVIEW: de pagina van een testseed heet naar de seed, met een streepje waar de seed een dubbele punt heeft: "preview:1" wordt "preview-1"', () => {
  assert.equal(testSeedName("preview:1"), "preview-1");
  assert.equal(testSeedName("preview:10"), "preview-10");
  assert.equal(testSeedName("snapshot:3"), "snapshot-3");
  assert.equal(testSeedName("preview:gemiddeld:1"), "preview-gemiddeld-1");
  assert.equal(testSeedName("preview:gemiddeld:10"), "preview-gemiddeld-10");
  assert.equal(testSeedName("a:b:c"), "a-b-c");
  assert.equal(testSeedName("zonder"), "zonder");
});

test("UI-PREVIEW: elke testseed heeft een eigen paginanaam, zonder dubbele punt, schuine streep of teken dat in een adres iets betekent", () => {
  const names = TEST_SEEDS.map(testSeedName);
  assert.equal(new Set(names).size, TEST_SEEDS.length);
  for (const name of names) {
    assert.match(name, /^[a-z0-9-]+$/);
    assert.equal(encodeURIComponent(name), name);
  }
});

// --- Wat de build van generate overneemt -------------------------------------------------

for (const [seed, difficulty] of [["preview:7", "makkelijk"], ["preview:gemiddeld:7", "gemiddeld"]] as const) {
  test(`G-3: generateTestPuzzle roept generate voor ${JSON.stringify(seed)} één keer aan, met de seed en ${JSON.stringify(difficulty)}, en geeft de goedgekeurde puzzel, zijn oplossing en de poging door (UI-PREVIEW, D-1)`, () => {
    const calls: unknown[][] = [];
    const earlier: RejectedAttempt[] = [{ seed, candidate: true, reasons: [{ rule: "V-MINIMAL", message: "afgekeurd" }] }];
    const result = published(2, earlier);
    const generated = generateTestPuzzle(seed, (...args) => {
      calls.push(args);
      return result;
    });
    assert.deepEqual(calls, [[seed, difficulty]]);
    assert.equal(generated.seed, seed);
    assert.equal(generated.published, result);
    assert.deepEqual(generated.rejected, earlier);
  });
}

test("G-3: heeft generate na het maximum aantal pogingen geen goedgekeurde puzzel, dan is er geen puzzel en zijn de afgekeurde pogingen bekend, ook een poging zonder puzzel (besluiten V54 en V60)", () => {
  const generated = generateTestPuzzle("preview:3", (seed) => {
    throw new PublicationError(seed, REJECTED);
  });
  assert.equal(generated.seed, "preview:3");
  assert.equal(generated.published, undefined);
  assert.deepEqual(generated.rejected, REJECTED);
});

const UNEXPECTED: Array<[what: string, thrown: unknown, text: string]> = [
  ["een TypeError", new TypeError("Cannot read properties of undefined (reading 'cells')"), "Cannot read properties of undefined (reading 'cells')"],
  ["een RangeError", new RangeError("maxAttempts moet een geheel getal van 1 of meer zijn"), "maxAttempts moet een geheel getal"],
  ["een fout die alleen op een afkeuring lijkt", Object.assign(new Error("G-3: geen puzzel"), { rule: "G-3", rejected: REJECTED }), "G-3: geen puzzel"],
  ["een waarde die geen fout is", "kapot", "kapot"],
];

for (const [what, thrown, text] of UNEXPECTED) {
  test(`UI-INDEX: alleen een afkeuring van G-3 geeft "Geen puzzel": ${what} uit generate komt naar buiten als fout die de testseed en de melding noemt (besluit van de product owner, 2026-12-17)`, () => {
    assert.throws(
      () =>
        generateTestPuzzle("preview:3", () => {
          throw thrown;
        }),
      (error) => {
        assert.ok(error instanceof Error);
        assert.ok(!(error instanceof PublicationError));
        assert.ok(error.message.includes('"preview:3"'), error.message);
        assert.ok(error.message.includes(text), error.message);
        // De oorspronkelijke fout gaat mee, met haar stack.
        assert.equal(error.cause, thrown);
        return true;
      },
    );
  });
}

test("ALG: generateTestPuzzle meet hoe lang generate over een seed deed, in hele milliseconden", () => {
  const quick = generateTestPuzzle("preview:1", () => published());
  assert.ok(Number.isInteger(quick.ms) && quick.ms >= 0, String(quick.ms));

  const slow = generateTestPuzzle("preview:1", () => {
    const until = performance.now() + 30;
    while (performance.now() < until);
    return published();
  });
  assert.ok(Number.isInteger(slow.ms) && slow.ms >= 29 && slow.ms < 5000, String(slow.ms));

  // Ook zonder puzzel is de tijd bekend.
  const failed = generateTestPuzzle("preview:1", (seed) => {
    throw new PublicationError(seed, REJECTED);
  });
  assert.ok(Number.isInteger(failed.ms) && failed.ms >= 0, String(failed.ms));
});

test("ALG: generateTestPuzzle wijzigt de uitkomst van generate niet", () => {
  const result = published(3, structuredClone(REJECTED));
  const before = JSON.stringify(result);
  generateTestPuzzle("preview:2", () => result);
  assert.equal(JSON.stringify(result), before);
});
