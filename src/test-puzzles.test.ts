import { test, type TestContext } from "node:test";
import assert from "node:assert/strict";
import { copyFileSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { PERSON_NAMES, ROOM_NAMES } from "./model/names.js";
import { TestPuzzleError, loadTestPuzzles } from "./test-puzzles.js";

/*
 * De testpuzzels van een preview-build (spec UI-PREVIEW): de golden fixtures uit
 * src/fixtures/golden/. `tsc` kopieert geen JSON naar dist/, dus het pad loopt vanuit dist/
 * terug naar src/.
 */
const GOLDEN_DIR = fileURLToPath(new URL("../src/fixtures/golden/", import.meta.url));
const GOLDEN_NAMES = ["atelier-6x6", "feest-6x6", "landhuis-6x6", "tuinhuis-4x4", "villa-6x6"];

function tempDir(t: TestContext): string {
  const dir = mkdtempSync(join(tmpdir(), "daily-murdoku-testpuzzels-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  return dir;
}

/** Kopieert de puzzel en de oplossing van een golden fixture naar `dir`, onder de naam `as`. */
function copyGolden(dir: string, name: string, as: string = name): void {
  for (const suffix of [".puzzle.json", ".solution.json"]) {
    copyFileSync(join(GOLDEN_DIR, `${name}${suffix}`), join(dir, `${as}${suffix}`));
  }
}

test("UI-PREVIEW: de testpuzzels zijn de golden fixtures uit src/fixtures/golden/, elk met zijn naam als titel, zijn puzzel en zijn oplossing", async () => {
  const testPuzzles = await loadTestPuzzles(GOLDEN_DIR);
  const onDisk = readdirSync(GOLDEN_DIR)
    .filter((file) => file.endsWith(".puzzle.json"))
    .map((file) => file.slice(0, -".puzzle.json".length))
    .sort();
  assert.deepEqual(onDisk, GOLDEN_NAMES);
  assert.deepEqual(
    testPuzzles.map((testPuzzle) => testPuzzle.title),
    GOLDEN_NAMES,
  );
  for (const testPuzzle of testPuzzles) {
    const read = (suffix: string): unknown => JSON.parse(readFileSync(join(GOLDEN_DIR, `${testPuzzle.title}${suffix}`), "utf8"));
    assert.deepEqual(testPuzzle.puzzle, read(".puzzle.json"), testPuzzle.title);
    assert.deepEqual(testPuzzle.solution, read(".solution.json"), testPuzzle.title);
  }
});

test("R-NAME-2: elke golden fixture gebruikt alleen persoonsnamen uit de namenlijst, met het geslacht van de lijst, en kamernamen uit de kamerlijst (UI-PREVIEW)", async () => {
  const testPuzzles = await loadTestPuzzles(GOLDEN_DIR);
  assert.equal(testPuzzles.length, GOLDEN_NAMES.length);
  for (const { title, puzzle } of testPuzzles) {
    for (const person of puzzle.persons) {
      const listed = PERSON_NAMES.find((candidate) => candidate.name === person.name);
      assert.notEqual(listed, undefined, `${title}: de persoonsnaam ${JSON.stringify(person.name)} staat niet in de namenlijst (§2.5)`);
      assert.equal(person.gender, listed?.gender, `${title}: ${person.name} heeft een ander geslacht dan in de namenlijst (§2.5)`);
    }
    for (const room of puzzle.rooms) {
      assert.ok(
        ROOM_NAMES.some((candidate) => candidate.name === room.name),
        `${title}: de kamernaam ${JSON.stringify(room.name)} staat niet in de kamerlijst (§2.5)`,
      );
    }
  }
});

test("UI-PREVIEW: elke *.puzzle.json in de fixturemap is een testpuzzel; andere bestanden zijn dat niet", async (t) => {
  const dir = tempDir(t);
  copyGolden(dir, "tuinhuis-4x4");
  copyGolden(dir, "feest-6x6", "nieuw-6x6");
  writeFileSync(join(dir, "tuinhuis-4x4.md"), "# deductie");
  writeFileSync(join(dir, "tuinhuis-4x4.golden.json"), "{}");
  writeFileSync(join(dir, "README.md"), "# uitleg");
  assert.deepEqual(
    (await loadTestPuzzles(dir)).map((testPuzzle) => testPuzzle.title),
    ["nieuw-6x6", "tuinhuis-4x4"],
  );
});

test("UI-INDEX: de testpuzzels staan op naam, gesorteerd volgens de UTF-16-code-eenheden en niet volgens een taal", async (t) => {
  const dir = tempDir(t);
  // Volgens een taal komt "a-klein" voor "B-groot" en "é-accent" voor "z-laatst"; volgens de code-eenheden niet.
  for (const name of ["z-laatst", "a-klein", "é-accent", "B-groot", "a10", "a9"]) {
    copyGolden(dir, "tuinhuis-4x4", name);
  }
  assert.deepEqual(
    (await loadTestPuzzles(dir)).map((testPuzzle) => testPuzzle.title),
    ["B-groot", "a-klein", "a10", "a9", "z-laatst", "é-accent"],
  );
});

test("UI-INDEX: een teken boven U+FFFF (twee code-eenheden, de eerste D800–DBFF) komt vóór een teken in U+E000–U+FFFF: de volgorde is die van de code-eenheden, niet die van de codepunten", async (t) => {
  const dir = tempDir(t);
  // Op codepunt: U+E000 < U+FF01 < U+1F600. Op UTF-16-code-eenheden: 0xD83D (begin van U+1F600) < 0xE000 < 0xFF01.
  const emoji = "\u{1F600}-lach";
  const privateUse = "\uE000-prive";
  const fullWidth = "\uFF01-breed";
  for (const name of [fullWidth, privateUse, emoji]) {
    copyGolden(dir, "tuinhuis-4x4", name);
  }
  assert.deepEqual(
    (await loadTestPuzzles(dir)).map((testPuzzle) => testPuzzle.title),
    [emoji, privateUse, fullWidth],
  );
});

test("UI-PREVIEW: een fixturemap zonder puzzels geeft geen testpuzzels, een fixturemap die niet bestaat een fout", async (t) => {
  const dir = tempDir(t);
  assert.deepEqual(await loadTestPuzzles(dir), []);
  await assert.rejects(loadTestPuzzles(join(dir, "bestaat-niet")));
});

/** Zet een kopie van een golden fixture in `dir` en past de puzzel of de oplossing aan. */
function brokenCopy(dir: string, name: string, as: string, edit: { puzzle?: (puzzle: any) => void; solution?: (solution: any) => void }): void {
  copyGolden(dir, name, as);
  for (const [suffix, change] of [[".puzzle.json", edit.puzzle], [".solution.json", edit.solution]] as const) {
    if (change === undefined) continue;
    const file = join(dir, `${as}${suffix}`);
    const value: unknown = JSON.parse(readFileSync(file, "utf8"));
    change(value);
    writeFileSync(file, JSON.stringify(value));
  }
}

async function loadError(dir: string): Promise<TestPuzzleError> {
  try {
    await loadTestPuzzles(dir);
  } catch (error) {
    assert.ok(error instanceof TestPuzzleError, `geen TestPuzzleError: ${String(error)}`);
    return error;
  }
  return assert.fail("loadTestPuzzles gaf geen fout");
}

const INVALID: Array<{ what: string; id: string; rule: string; puzzle?: (puzzle: any) => void; solution?: (solution: any) => void }> = [
  { what: 'een onbekend veld "title" in de puzzel', id: "G-5", rule: "G-5", puzzle: (puzzle) => { puzzle.title = "Feest"; } },
  { what: "een kamer zonder cellen", id: "R-ROOM-5", rule: "R-ROOM-5", puzzle: (puzzle) => { puzzle.rooms.push({ id: "garage", name: "Garage" }); } },
  { what: 'een C-ON "table" bij een verdachte', id: "R-CLUE-3", rule: "R-CLUE-3", puzzle: (puzzle) => { puzzle.persons[1].clues = [{ type: "C-ON", object: "table" }]; } },
  { what: "twee personen in dezelfde rij in de oplossing", id: "R-PLACE-1", rule: "R-PLACE-1", solution: (solution) => { solution.placements.Koen = [1, 3]; } },
  { what: "een ontbrekende difficulty", id: "V-DIFFICULTY", rule: "D-1", puzzle: (puzzle) => { delete puzzle.difficulty; } },
  { what: 'de difficulty "easy"', id: "V-DIFFICULTY", rule: "D-1", puzzle: (puzzle) => { puzzle.difficulty = "easy"; } },
  { what: 'de difficulty "Makkelijk" met een hoofdletter', id: "V-DIFFICULTY", rule: "D-1", puzzle: (puzzle) => { puzzle.difficulty = "Makkelijk"; } },
];

for (const { what, id, rule, puzzle, solution } of INVALID) {
  test(`${id}: een testpuzzel met ${what} wordt geweigerd, met de fixturenaam en het regel-ID in de melding`, async (t) => {
    const dir = tempDir(t);
    copyGolden(dir, "tuinhuis-4x4");
    brokenCopy(dir, "feest-6x6", "kapot-6x6", { puzzle, solution });
    const error = await loadError(dir);
    assert.equal(error.title, "kapot-6x6");
    assert.ok(error.rules.includes(rule), `de regels ${JSON.stringify(error.rules)} noemen ${rule} niet`);
    assert.match(error.message, /kapot-6x6/);
    assert.ok(error.message.includes(id), `de melding noemt ${id} niet: ${error.message}`);
    assert.doesNotMatch(error.message, /tuinhuis-4x4/);
  });
}

for (const suffix of [".puzzle.json", ".solution.json"]) {
  test(`G-4: een testpuzzel waarvan ${suffix} geen geldige JSON is, wordt geweigerd, met de fixturenaam en het bestand in de melding`, async (t) => {
    const dir = tempDir(t);
    copyGolden(dir, "feest-6x6", "kapot-6x6");
    writeFileSync(join(dir, `kapot-6x6${suffix}`), "{ geen json");
    const error = await loadError(dir);
    assert.equal(error.title, "kapot-6x6");
    assert.deepEqual(error.rules, ["G-4"]);
    assert.ok(error.message.includes(`kapot-6x6${suffix}`), error.message);
    assert.match(error.message, /G-4/);
  });
}

test("UI-PREVIEW: een golden fixture zonder oplossingsbestand wordt geweigerd, met de fixturenaam en het bestand in de melding", async (t) => {
  const dir = tempDir(t);
  copyGolden(dir, "tuinhuis-4x4");
  rmSync(join(dir, "tuinhuis-4x4.solution.json"));
  const error = await loadError(dir);
  assert.equal(error.title, "tuinhuis-4x4");
  assert.match(error.message, /tuinhuis-4x4\.solution\.json/);
});

test("ALG: de melding van een geweigerde testpuzzel noemt elke fout, niet alleen de eerste", async (t) => {
  const dir = tempDir(t);
  brokenCopy(dir, "feest-6x6", "kapot-6x6", {
    puzzle: (puzzle) => {
      puzzle.rooms.push({ id: "garage", name: "Garage" });
      puzzle.persons[1].clues = [{ type: "C-ON", object: "table" }];
    },
  });
  const error = await loadError(dir);
  assert.deepEqual(error.rules, ["R-ROOM-5", "R-CLUE-3"]);
  assert.match(error.message, /R-ROOM-5 \(V-STRUCT\)/);
  assert.match(error.message, /R-CLUE-3 \(V-CLUE-WELLFORMED\)/);
});
