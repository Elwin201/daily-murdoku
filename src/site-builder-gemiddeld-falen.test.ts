import { test, type TestContext } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { DailyPuzzleError } from "./daily-puzzles.js";
import type { Generate } from "./generated-test-puzzles.js";
import type { Puzzle } from "./model/puzzle.js";
import { PublicationError, type Published, type RejectedAttempt } from "./publish/generate.js";
import { buildSite } from "./site-builder.js";
import { loadTestPuzzles } from "./test-puzzles.js";

/*
 * Een build die faalt op een gemiddelde puzzel van de dag laat de uitvoermap van de vorige build
 * ongemoeid (story #147; spec UI-DAILY, G-3, UI-CLUE-ERROR; besluit V86). "Schrijft niets" is meer
 * dan "maakt geen bestand": ook een bestaande map met de site van de vorige deploy blijft zoals
 * ze was. De gemiddelde puzzels komen ná de makkelijke, dus een fout bij een gemiddelde puzzel is
 * de laatste kans voor de build om iets te wissen of te schrijven voordat hij faalt.
 *
 * De tests geven de build een vervangende `generate` (geen tijd); de pagina's komen uit golden
 * fixtures.
 */
const GOLDEN_DIR = fileURLToPath(new URL("../src/fixtures/golden/", import.meta.url));

/** Het buildmoment van de story: 2027-01-05 in Amsterdam; het venster loopt tot en met 2027-02-03. */
const MOMENT = new Date("2027-01-05T09:00:00Z");

const BUILDS = [
  ["production", "productiebuild"],
  ["preview", "preview-build"],
] as const;

const GOLDENS = await loadTestPuzzles(GOLDEN_DIR);
const golden = (name: string) => GOLDENS.find(({ title }) => title === name) ?? assert.fail(`${name} ontbreekt`);
const EASY = golden("landhuis-6x6");
const MEDIUM = golden("villa-6x6");

const REJECTED: RejectedAttempt[] = [{ seed: "x", candidate: true, reasons: [{ rule: "V-DIFFICULTY", message: "afgekeurd" }] }];

/** Een vervangende `generate`: per graad een golden fixture. `special` vervangt de uitkomst van één seed. */
function stub(special: Record<string, () => Published> = {}): Generate {
  return (seed, difficulty) => {
    const { puzzle, solution } = difficulty === "gemiddeld" ? MEDIUM : EASY;
    return special[seed]?.() ?? { puzzle, solution, attempt: 1, rejected: [] };
  };
}

function tempDir(t: TestContext): string {
  const dir = mkdtempSync(join(tmpdir(), "daily-murdoku-gemiddeld-falen-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  return dir;
}

const filesIn = (dir: string): string[] => readdirSync(dir, { recursive: true, encoding: "utf8" }).filter((entry) => statSync(join(dir, entry)).isFile());

/** Elke manier waarop de gemiddelde puzzel van één datum de build kan laten falen. */
const FAILURES: Array<{ what: string; date: string; special: () => Published; check: (error: unknown) => void }> = [
  ...[
    ["op een datum midden in het venster", "2027-01-20"],
    ["op de eerste datum van het venster", "2027-01-05"],
    ["op de laatste datum van het venster", "2027-02-03"],
  ].map(([what, date]) => ({
    what: `geen goedgekeurde puzzel (G-3) ${what}`,
    date: date ?? "",
    special: (): Published => {
      throw new PublicationError(`daily-murdoku:gemiddeld:${date}`, REJECTED);
    },
    check: (error: unknown): void => {
      assert.ok(error instanceof DailyPuzzleError, String(error));
      assert.deepEqual([error.date, error.seed, error.rules], [date, `daily-murdoku:gemiddeld:${date}`, ["G-3"]]);
    },
  })),
  {
    what: "een clue zonder zin (T-4)",
    date: "2027-01-07",
    special: (): Published => {
      const puzzle: Puzzle = structuredClone(MEDIUM.puzzle);
      for (const room of puzzle.rooms) room.name = `Zolder ${room.name}`;
      return { puzzle, solution: MEDIUM.solution, attempt: 1, rejected: [] };
    },
    check: (error: unknown): void => {
      assert.ok(error instanceof DailyPuzzleError, String(error));
      assert.deepEqual([error.date, error.seed, error.rules], ["2027-01-07", "daily-murdoku:gemiddeld:2027-01-07", ["T-4"]]);
    },
  },
  {
    what: "een andere fout van generate dan een afkeuring",
    date: "2027-01-12",
    special: (): Published => {
      throw new TypeError("kapot in de generator");
    },
    check: (error: unknown): void => {
      assert.ok(error instanceof Error && error.message.includes('"daily-murdoku:gemiddeld:2027-01-12"') && error.message.includes("kapot in de generator"), String(error));
    },
  },
];

for (const [vercelEnv, kind] of BUILDS) {
  for (const { what, date, special, check } of FAILURES) {
    test(`G-3: faalt een ${kind} op de gemiddelde puzzel van de dag (${what}), dan blijft een bestaande uitvoermap ongewijzigd: geen bestand erbij, weg of anders (UI-DAILY, UI-CLUE-ERROR)`, async (t) => {
      const outDir = tempDir(t);
      // De site van de vorige deploy: een preview-build, dus met testpuzzels en browsercode, plus een vreemd bestand.
      const previous = await buildSite({ vercelEnv: "preview", outDir, fixtureDir: GOLDEN_DIR, testSeeds: [], generate: stub(), now: MOMENT });
      assert.ok(previous.files.length > 3);
      writeFileSync(join(outDir, "oud.txt"), "van de vorige deploy");
      const snapshot = (): Array<[string, string]> => filesIn(outDir).map((file) => [file, readFileSync(join(outDir, file), "latin1")]);
      const before = snapshot();
      assert.ok(before.some(([file]) => file.startsWith("testpuzzels/")), "de vorige build heeft testpuzzels");
      assert.ok(before.some(([file]) => file.startsWith("js/")), "de vorige build heeft browsercode");

      const generate = stub({ [`daily-murdoku:gemiddeld:${date}`]: special });
      await assert.rejects(buildSite({ vercelEnv, outDir, fixtureDir: GOLDEN_DIR, testSeeds: [], generate, now: MOMENT }), (error) => {
        check(error);
        return true;
      });
      assert.deepEqual(snapshot(), before);
    });
  }
}
