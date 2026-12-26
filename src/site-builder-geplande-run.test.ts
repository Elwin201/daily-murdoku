import { test, type TestContext } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { generate } from "./publish/generate.js";
import { buildSite } from "./site-builder.js";
import { loadTestPuzzles } from "./test-puzzles.js";

/*
 * Wat de geplande run van de pipeline (spec §7, rij "Geplande run"; besluit V80) van een build
 * vraagt: elke dag om 03:17 UTC een nieuwe productiebuild van dezelfde commit. Die schuift het
 * venster van de puzzels van de dag een dag op (UI-DAILY), zonder de puzzel van een datum te
 * veranderen (G-1, G-2), zodat de bewaarde voortgang blijft gelden (UI-SAVE). De tests gebruiken
 * de echte generator, één keer per seed, voor de makkelijke puzzels op de startpagina. Een gemiddelde
 * puzzel kost een paar seconden: voor de pagina gemiddeld/ (besluit V86) krijgt de build er een vaste,
 * want die pagina heeft haar eigen tests in src/site-builder-gemiddeld.test.ts.
 */
const GOLDEN_DIR = fileURLToPath(new URL("../src/fixtures/golden/", import.meta.url));

/** De 30 datums vanaf `first` (YYYY-MM-DD), los van src/daily-seed.ts uitgerekend. */
function window(first: string): string[] {
  const [year, month, day] = first.split("-").map(Number);
  return Array.from({ length: 30 }, (_, index) => new Date(Date.UTC(year ?? 0, (month ?? 0) - 1, (day ?? 0) + index)).toISOString().slice(0, 10));
}

const VILLA = (await loadTestPuzzles(GOLDEN_DIR)).find(({ title }) => title === "villa-6x6") ?? assert.fail("villa-6x6 ontbreekt");
const cache = new Map<string, ReturnType<typeof generate>>();
const real: typeof generate = (seed, difficulty) => {
  if (difficulty === "gemiddeld") return { ...VILLA, attempt: 1, rejected: [] };
  const key = `${seed}\n${difficulty}`;
  const known = cache.get(key) ?? generate(seed, difficulty);
  cache.set(key, known);
  return known;
};

/** De puzzels van de dag op de startpagina van een productiebuild op `moment`, per datum, als tekst zoals in de pagina. */
async function dailyTexts(t: TestContext, moment: string, generator: typeof generate = real): Promise<Map<string, string>> {
  const outDir = mkdtempSync(join(tmpdir(), "daily-murdoku-geplande-run-"));
  t.after(() => rmSync(outDir, { recursive: true, force: true }));
  await buildSite({ vercelEnv: "production", outDir, fixtureDir: GOLDEN_DIR, generate: generator, now: new Date(moment) });
  const html = readFileSync(join(outDir, "index.html"), "utf8");
  const matches = [...html.matchAll(/<script type="application\/json" id="daily-puzzles">([\s\S]*?)<\/script>/g)];
  assert.equal(matches.length, 1, "verwacht precies één element #daily-puzzles");
  const data = JSON.parse(matches[0]?.[1] ?? "") as Record<string, unknown>;
  return new Map(Object.entries(data).map(([date, puzzle]) => [date, JSON.stringify(puzzle)]));
}

test("UI-DAILY: een nieuwe build van dezelfde code een dag later, om 03:17 UTC, schuift het venster een dag op en laat de puzzels van de gedeelde datums bytegelijk (V80, G-1, G-2, UI-SAVE)", async (t) => {
  const first = await dailyTexts(t, "2027-01-10T03:17:00Z");
  const second = await dailyTexts(t, "2027-01-11T03:17:00Z");
  assert.deepEqual([...first.keys()], window("2027-01-10"));
  assert.equal(window("2027-01-10")[29], "2027-02-08");
  assert.deepEqual([...second.keys()], window("2027-01-11"));
  assert.equal(window("2027-01-11")[29], "2027-02-09");
  for (const date of window("2027-01-11").slice(0, 29)) assert.equal(second.get(date), first.get(date), date);
  // De puzzels verschillen per datum: anders bewijst de vergelijking hierboven niets.
  assert.equal(new Set(first.values()).size, 30);
});

test("UI-DAILY: een geplande build om 03:17 UTC in de zomertijd (05:17 in Amsterdam) begint het venster bij die dag (V80, G-2)", async (t) => {
  // Hier tellen alleen de datums: elke datum krijgt dezelfde puzzel, zodat de test geen 30 puzzels hoeft te maken.
  const one = real("daily-murdoku:2027-01-10", "makkelijk");
  const dates = [...(await dailyTexts(t, "2027-07-01T03:17:00Z", () => one)).keys()];
  assert.equal(dates[0], "2027-07-01");
  assert.equal(dates[29], "2027-07-30");
  assert.deepEqual(dates, window("2027-07-01"));
});

test("UI-DAILY: het venster begint bij de Amsterdamse datum van het moment van de run, niet bij de UTC-datum: een run om 23:30 UTC in de winter en om 22:30 UTC in de zomer begint op de volgende dag (V80, G-2)", async (t) => {
  const one = real("daily-murdoku:2027-01-10", "makkelijk");
  const first = async (moment: string): Promise<string | undefined> => [...(await dailyTexts(t, moment, () => one)).keys()][0];
  assert.equal(await first("2027-01-10T23:30:00Z"), "2027-01-11");
  assert.equal(await first("2027-01-10T22:59:00Z"), "2027-01-10");
  assert.equal(await first("2027-06-30T22:30:00Z"), "2027-07-01");
  assert.equal(await first("2027-06-30T21:59:00Z"), "2027-06-30");
});

test("UI-DAILY: een venster met de dag van de zomertijd of wintertijd heeft 30 opeenvolgende, verschillende datums, zonder overgeslagen of dubbele dag (V80, G-2)", async (t) => {
  const one = real("daily-murdoku:2027-01-10", "makkelijk");
  // 2027-10-31 is een dag van 25 uur, 2027-03-28 een dag van 23 uur.
  for (const [moment, from] of [["2027-10-15T03:17:00Z", "2027-10-15"], ["2027-03-20T03:17:00Z", "2027-03-20"], ["2027-10-31T03:17:00Z", "2027-10-31"], ["2027-03-28T03:17:00Z", "2027-03-28"], ["2027-10-15T22:30:00Z", "2027-10-16"], ["2027-03-20T22:30:00Z", "2027-03-20"]] as const) {
    const dates = [...(await dailyTexts(t, moment, () => one)).keys()];
    assert.deepEqual(dates, window(from), moment);
    assert.equal(new Set(dates).size, 30, moment);
  }
});

test("UI-DAILY: de puzzel van een datum op de startpagina is die van generate(seed van die datum) zonder oplossing, ongeacht het moment van de build (V80, G-1, G-2, G-4)", async (t) => {
  const published = real("daily-murdoku:2027-01-12", "makkelijk");
  for (const moment of ["2027-01-10T03:17:00Z", "2027-01-12T03:17:00Z"]) {
    const texts = await dailyTexts(t, moment);
    const text = texts.get("2027-01-12") ?? "";
    assert.deepEqual(JSON.parse(text), JSON.parse(JSON.stringify(published.puzzle)), moment);
    assert.doesNotMatch(text, /placements|solution/i, moment);
  }
});
