import { test, type TestContext } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdtempSync, readFileSync, readdirSync, rmSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { DailyPuzzleError } from "./daily-puzzles.js";
import type { Generate } from "./generated-test-puzzles.js";
import { serializePuzzle, type Puzzle } from "./model/puzzle.js";
import { serializeSolution } from "./model/solution.js";
import { PublicationError, generate as realGenerate, type Published } from "./publish/generate.js";
import { MEDIUM_PAGE_PATH, renderMediumPage, renderPage } from "./site.js";
import { buildSite } from "./site-builder.js";
import { loadTestPuzzles } from "./test-puzzles.js";

/*
 * De gemiddelde puzzel van de dag op de pagina gemiddeld/ (story #147; spec UI-DAILY, UI-HEAD,
 * UI-RULES, UI-BUILD, G-2, G-3, G-4; besluit V86). Elke build maakt naast de makkelijke puzzels
 * ook de gemiddelde van hetzelfde venster, met `generate("daily-murdoku:gemiddeld:" + datum,
 * "gemiddeld")`, en zet ze zonder oplossing als gegevens op die pagina.
 *
 * Een gemiddelde puzzel kost de echte generator een paar seconden. Daarom krijgt de build hier een
 * vervangende `generate`; de echte maakt alleen twee datums waarvan de puzzel weinig tijd kost. Dat
 * de echte build ze alle 30 maakt, bewijst e2e/gemiddelde-puzzel.spec.ts op de gebouwde site.
 */
const GOLDEN_DIR = fileURLToPath(new URL("../src/fixtures/golden/", import.meta.url));

/** Het buildmoment van de story: 2027-01-05 in Amsterdam; het venster loopt tot en met 2027-02-03. */
const MOMENT = new Date("2027-01-05T09:00:00Z");
const WINDOW = Array.from({ length: 30 }, (_, index) => new Date(Date.UTC(2027, 0, 5 + index)).toISOString().slice(0, 10));

const BUILDS = [
  ["production", "productiebuild"],
  ["preview", "preview-build"],
] as const;

const GOLDENS = await loadTestPuzzles(GOLDEN_DIR);
const golden = (name: string) => GOLDENS.find(({ title }) => title === name) ?? assert.fail(`${name} ontbreekt`);
const EASY = golden("landhuis-6x6");
const MEDIUM = golden("villa-6x6");
assert.equal(MEDIUM.puzzle.difficulty, "gemiddeld");

/** Een vervangende `generate`: per graad een golden fixture. Onthoudt zijn aanroepen; `special` vervangt de uitkomst van één seed. */
function stub(special: Record<string, () => Published> = {}): { generate: Generate; calls: Array<[string, string]> } {
  const calls: Array<[string, string]> = [];
  return {
    calls,
    generate: (seed, difficulty) => {
      calls.push([seed, difficulty]);
      const { puzzle, solution } = difficulty === "gemiddeld" ? MEDIUM : EASY;
      return special[seed]?.() ?? { puzzle, solution, attempt: 1, rejected: [] };
    },
  };
}

function tempDir(t: TestContext): string {
  const dir = mkdtempSync(join(tmpdir(), "daily-murdoku-gemiddeld-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  return dir;
}

const read = (dir: string, file: string): string => readFileSync(join(dir, file), "utf8");
const filesIn = (dir: string): string[] => readdirSync(dir, { recursive: true, encoding: "utf8" }).filter((entry) => statSync(join(dir, entry)).isFile());

const DAILY_DATA = /<script type="application\/json" id="daily-puzzles">([\s\S]*?)<\/script>/g;

/** De puzzels van de dag op een pagina, per datum. Faalt als er niet precies één element is. */
function dailyData(html: string): Record<string, unknown> {
  const matches = [...html.matchAll(DAILY_DATA)];
  assert.equal(matches.length, 1, "verwacht precies één element #daily-puzzles");
  return JSON.parse(matches[0]?.[1] ?? "") as Record<string, unknown>;
}

for (const [vercelEnv, kind] of BUILDS) {
  test(`UI-DAILY: een ${kind} op 2027-01-05 maakt per datum tot en met 2027-02-03 de makkelijke en de gemiddelde puzzel, en zet de gemiddelde op gemiddeld/ en de makkelijke op de startpagina (G-2, besluit V86)`, async (t) => {
    const { generate, calls } = stub();
    const outDir = tempDir(t);
    const result = await buildSite({ vercelEnv, outDir, fixtureDir: GOLDEN_DIR, testSeeds: [], generate, now: MOMENT });
    assert.equal(WINDOW[29], "2027-02-03");
    // Eerst de goedkope makkelijke puzzels, dan de gemiddelde: elk één keer.
    const expected = [
      ...WINDOW.map((date) => [`daily-murdoku:${date}`, "makkelijk"]),
      ...WINDOW.map((date) => [`daily-murdoku:gemiddeld:${date}`, "gemiddeld"]),
    ];
    assert.deepEqual(calls, expected);
    assert.deepEqual(result.dailyPuzzles.map(({ date, seed }) => [date, seed]), expected.map(([seed], index) => [WINDOW[index % 30], seed]));

    assert.equal(MEDIUM_PAGE_PATH, "gemiddeld/index.html");
    assert.ok(result.files.includes(MEDIUM_PAGE_PATH));
    const html = read(outDir, MEDIUM_PAGE_PATH);
    assert.equal(html, renderMediumPage(WINDOW.map((date) => ({ date, puzzle: MEDIUM.puzzle }))));
    const medium = dailyData(html);
    const easy = dailyData(read(outDir, "index.html"));
    assert.deepEqual(Object.keys(medium), WINDOW);
    assert.deepEqual(Object.keys(easy), WINDOW);
    for (const date of WINDOW) {
      assert.equal(serializePuzzle(medium[date] as Puzzle), serializePuzzle(MEDIUM.puzzle), date);
      assert.equal(serializePuzzle(easy[date] as Puzzle), serializePuzzle(EASY.puzzle), date);
    }
  });

  test(`UI-INDEX: in een ${kind} staat op gemiddeld/ geen lijst met testpuzzels en geen knop van de preview (UI-DAILY, UI-PREVIEW)`, async (t) => {
    const outDir = tempDir(t);
    await buildSite({ vercelEnv, outDir, fixtureDir: GOLDEN_DIR, generate: stub().generate, now: MOMENT });
    const html = read(outDir, MEDIUM_PAGE_PATH);
    assert.deepEqual([...html.matchAll(/<a\b[^>]*>[\s\S]*?<\/a>/g)].map((match) => match[0]), [
      '<a href="../">Makkelijk</a>',
      '<a href="./" aria-current="page">Gemiddeld</a>',
      '<a href="../spelregels/">Spelregels</a>',
    ]);
    assert.doesNotMatch(html, /<ul|<li|<section|testpuzzels\/|Testpuzzels|Toon oplossing|Begin opnieuw|<button/);
  });

  test(`G-3: heeft generate voor "daily-murdoku:gemiddeld:2027-01-20" geen goedgekeurde puzzel, dan faalt een ${kind} met de datum, de seed en regel-ID G-3, en schrijft hij niets (UI-DAILY)`, async (t) => {
    const seed = "daily-murdoku:gemiddeld:2027-01-20";
    const { generate } = stub({
      [seed]: () => {
        throw new PublicationError(seed, [{ seed, candidate: true, reasons: [{ rule: "V-DIFFICULTY", message: "afgekeurd" }] }]);
      },
    });
    const outDir = tempDir(t);
    await assert.rejects(buildSite({ vercelEnv, outDir, fixtureDir: GOLDEN_DIR, testSeeds: [], generate, now: MOMENT }), (error) => {
      assert.ok(error instanceof DailyPuzzleError, String(error));
      assert.deepEqual([error.date, error.seed, error.rules], ["2027-01-20", seed, ["G-3"]]);
      for (const text of ["2027-01-20", `"${seed}"`, "G-3", "V-DIFFICULTY"]) assert.ok(error.message.includes(text), error.message);
      return true;
    });
    assert.deepEqual(filesIn(outDir), []);
  });
}

test("UI-CLUE-ERROR: heeft een gemiddelde puzzel van de dag een kamer buiten de kamerlijst, dan faalt de build met regel-ID T-4, de datum en de seed, en schrijft hij niets (UI-DAILY)", async (t) => {
  const puzzle: Puzzle = structuredClone(MEDIUM.puzzle);
  for (const room of puzzle.rooms) room.name = `Zolder ${room.name}`;
  const seed = "daily-murdoku:gemiddeld:2027-01-07";
  const { generate } = stub({ [seed]: () => ({ puzzle, solution: MEDIUM.solution, attempt: 1, rejected: [] }) });
  const outDir = tempDir(t);
  await assert.rejects(buildSite({ vercelEnv: "production", outDir, fixtureDir: GOLDEN_DIR, generate, now: MOMENT }), (error) => {
    assert.ok(error instanceof DailyPuzzleError, String(error));
    assert.deepEqual([error.date, error.seed, error.rules], ["2027-01-07", seed, ["T-4"]]);
    return true;
  });
  assert.deepEqual(filesIn(outDir), []);
});

test("G-4: met de echte generator staat van de gemiddelde puzzel van 2027-01-08 en 2027-01-09 alleen de puzzel zelf op gemiddeld/, en in geen bestand van de site zijn oplossing, ook niet als hash of base64 (G-1, G-2, G-5)", async (t) => {
  const real = new Map(["2027-01-08", "2027-01-09"].map((date) => [date, realGenerate(`daily-murdoku:gemiddeld:${date}`, "gemiddeld")] as const));
  const { generate } = stub(Object.fromEntries([...real].map(([date, published]) => [`daily-murdoku:gemiddeld:${date}`, () => published])));
  const outDir = tempDir(t);
  await buildSite({ vercelEnv: "production", outDir, fixtureDir: GOLDEN_DIR, generate, now: MOMENT });
  const data = dailyData(read(outDir, MEDIUM_PAGE_PATH));
  const contents = filesIn(outDir).map((file) => [file, readFileSync(join(outDir, file), "latin1")] as const);
  for (const [date, { puzzle, solution }] of real) {
    assert.equal(puzzle.difficulty, "gemiddeld");
    assert.equal(JSON.stringify(data[date], null, 2), serializePuzzle(puzzle), date);
    for (const text of [serializeSolution(solution), JSON.stringify(solution), JSON.stringify(solution.placements), JSON.stringify(Object.values(solution.placements))]) {
      const forms = [text, createHash("sha1").update(text).digest("hex"), createHash("sha256").update(text).digest("hex"), Buffer.from(text).toString("base64")];
      for (const [file, content] of contents) for (const form of forms) assert.ok(!content.includes(form), `${file} bevat de oplossing van ${date}`);
    }
  }
});

test("G-4: op gemiddeld/ staat naast de puzzels niets dat van de puzzels afhangt: geen oplossing en geen stappenlog (UI-HINT)", async (t) => {
  const outDir = tempDir(t);
  await buildSite({ vercelEnv: "preview", outDir, fixtureDir: GOLDEN_DIR, testSeeds: [], generate: stub().generate, now: MOMENT });
  const html = read(outDir, MEDIUM_PAGE_PATH);
  // Zonder de regel met de puzzels is het de vaste pagina zonder puzzels.
  assert.equal(html.replace(/\n *<script type="application\/json" id="daily-puzzles">[\s\S]*?<\/script>(?=\n)/, ""), renderMediumPage());
  assert.doesNotMatch(html, /struck|"steps"|"kind":|placements|solution|candidates/);
  assert.equal([...html.matchAll(/<script\b/g)].length, 2);
});

test('UI-DAILY: gemiddeld/ is de startpagina één map dieper: zonder JavaScript kop en documenttitel "Daily Murdoku" en "Zet JavaScript aan om de puzzel te spelen.", met relatieve adressen en de eigen graad in de graadkiezer (UI-RULES, UI-BUILD, UI-FONTS, UI-LEVEL)', () => {
  const html = renderMediumPage();
  assert.match(html, /<title>Daily Murdoku<\/title>/);
  assert.match(html, /<h1 class="puzzle-title">Daily Murdoku<\/h1>/);
  assert.match(html, /<noscript><p class="daily-note">Zet JavaScript aan om de puzzel te spelen\.<\/p><\/noscript>/);
  assert.ok(html.includes('<script type="module" src="../js/ui/daily.js"></script>'));
  // Met de adressen vanaf de root is het precies de startpagina van productie: die verandert niet.
  const fromRoot = html
    .replaceAll("../fonts/", "fonts/")
    .replace('href="../spelregels/"', 'href="spelregels/"').replace('src="../js/', 'src="js/')
    // De graadkiezer kiest hier de andere graad (UI-LEVEL).
    .replace('<a href="../">Makkelijk</a>', '<a href="./" aria-current="page">Makkelijk</a>')
    .replace('<a href="./" aria-current="page">Gemiddeld</a>', '<a href="gemiddeld/">Gemiddeld</a>');
  assert.equal(fromRoot, renderPage());
});
