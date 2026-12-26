import { test, type TestContext } from "node:test";
import assert from "node:assert/strict";
import { copyFileSync, existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { MEDIUM_PREVIEW_SEEDS, TEST_SEEDS, type Generate } from "./generated-test-puzzles.js";
import { serializePuzzle } from "./model/puzzle.js";
import { serializeSolution } from "./model/solution.js";
import { PublicationError, type Published, type RejectedAttempt } from "./publish/generate.js";
import { RULES_PAGE_PATH } from "./rules-page.js";
import { DAILY_ENTRY, renderPage, renderPreviewStartPage, renderPuzzlePage } from "./site.js";
import { browserModules, buildSite as buildSiteAt, testSeedLogLine, type BuildOptions, type BuildResult } from "./site-builder.js";
import { loadTestPuzzles } from "./test-puzzles.js";
import { FONT_DIR, FONTS } from "./ui/fonts.js";

/*
 * De gegenereerde testpuzzels in de build (story F2d; spec UI-PREVIEW, UI-INDEX, UI-HEAD,
 * UI-BUILD, G-1, G-3, G-4; besluiten V58, V59, V60 en V65). Een preview-build maakt naast de
 * golden fixtures een pagina per testseed, uit `generate(seed, "makkelijk")` of, bij een seed die
 * begint met "preview:gemiddeld:", uit `generate(seed, "gemiddeld")` (story #146, besluit V86);
 * een productiebuild roept `generate` niet aan.
 *
 * De tests geven de build een vervangende `generate` mee: die kost geen tijd en kan een
 * afkeuring of een bug nadoen. De echte generator draait één keer, via het script, in
 * src/site-builder.test.ts ("Het script en de map waarin het bouwt").
 *
 * Sinds story F6a roept elke build `generate` ook aan voor de puzzels van de dag (UI-DAILY,
 * besluit V76). Die hebben hun eigen tests in src/site-builder-dagpuzzels.test.ts; hier houdt
 * de vervangende `generate` ze apart (`dailyCalls`), zodat `calls` alleen over de testseeds gaat.
 */

/** Het buildmoment van de tests: het venster van de puzzels van de dag hangt er niet van af (UI-DAILY). */
const MOMENT = new Date("2026-12-21T10:00:00Z");

/** De build op `MOMENT`. */
function buildSite(options: Omit<BuildOptions, "now">): Promise<BuildResult> {
  return buildSiteAt({ ...options, now: MOMENT });
}

/** De regel met de puzzels van de dag op de startpagina (UI-DAILY). */
const DAILY_LINE = /\n *<script type="application\/json" id="daily-puzzles">[\s\S]*?<\/script>(?=\n)/g;

/** De startpagina zonder de regel met de puzzels van de dag: wat er voor story F6a stond. Faalt als die regel er niet precies één keer is. */
function withoutDailyData(html: string): string {
  assert.equal(html.match(DAILY_LINE)?.length, 1, "verwacht precies één regel met #daily-puzzles");
  return html.replace(DAILY_LINE, "");
}

const isDailySeed = (seed: string): boolean => seed.startsWith("daily-murdoku:");
const GOLDEN_DIR = fileURLToPath(new URL("../src/fixtures/golden/", import.meta.url));
const GOLDEN_NAMES = ["atelier-6x6", "feest-6x6", "landhuis-6x6", "tuinhuis-4x4", "villa-6x6"];

/** UI-FONTS: de fonts en hun licenties die elke build in de map fonts/ zet, gesorteerd. */
const FONT_FILES = FONTS.flatMap(({ file, license }) => [file, license])
  .map((file) => `${FONT_DIR}/${file}`)
  .sort();

/**
 * UI-DAILY: de browsercode van de startpagina in elke build: het entrypunt `DAILY_ENTRY` en alles
 * wat het importeert, als pad vanaf de map van de site, gesorteerd. Een productiebuild heeft
 * sinds story F6b alleen deze browsercode.
 */
const DAILY_MODULE_FILES = [...(await browserModules(fileURLToPath(new URL("./", import.meta.url)), DAILY_ENTRY)).keys()].map((file) => `js/${file}`).sort();
const SEED_PAGES: Record<string, string> = {
  "snapshot:1": "testpuzzels/snapshot-1.html",
  "snapshot:2": "testpuzzels/snapshot-2.html",
  "snapshot:3": "testpuzzels/snapshot-3.html",
  "preview:1": "testpuzzels/preview-1.html",
  "preview:2": "testpuzzels/preview-2.html",
  "preview:3": "testpuzzels/preview-3.html",
  "preview:4": "testpuzzels/preview-4.html",
  "preview:5": "testpuzzels/preview-5.html",
  "preview:6": "testpuzzels/preview-6.html",
  "preview:7": "testpuzzels/preview-7.html",
  "preview:8": "testpuzzels/preview-8.html",
  "preview:9": "testpuzzels/preview-9.html",
  "preview:10": "testpuzzels/preview-10.html",
  "preview:gemiddeld:1": "testpuzzels/preview-gemiddeld-1.html",
  "preview:gemiddeld:2": "testpuzzels/preview-gemiddeld-2.html",
  "preview:gemiddeld:3": "testpuzzels/preview-gemiddeld-3.html",
  "preview:gemiddeld:4": "testpuzzels/preview-gemiddeld-4.html",
  "preview:gemiddeld:5": "testpuzzels/preview-gemiddeld-5.html",
  "preview:gemiddeld:6": "testpuzzels/preview-gemiddeld-6.html",
  "preview:gemiddeld:7": "testpuzzels/preview-gemiddeld-7.html",
  "preview:gemiddeld:8": "testpuzzels/preview-gemiddeld-8.html",
  "preview:gemiddeld:9": "testpuzzels/preview-gemiddeld-9.html",
  "preview:gemiddeld:10": "testpuzzels/preview-gemiddeld-10.html",
};

/** UI-PREVIEW: de aanroepen van `generate` voor deze seeds: de graad volgt uit het begin van de seed (besluit V86). */
const callsFor = (seeds: readonly string[]): Array<[string, string]> => seeds.map((seed) => [seed, seed.startsWith("preview:gemiddeld:") ? "gemiddeld" : "makkelijk"]);

function tempDir(t: TestContext): string {
  const dir = mkdtempSync(join(tmpdir(), "daily-murdoku-gegenereerd-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  return dir;
}

/** Alle bestanden onder `dir`, met "/" als scheidingsteken, gesorteerd. */
function filesIn(dir: string): string[] {
  return readdirSync(dir, { recursive: true, encoding: "utf8" })
    .filter((entry) => statSync(join(dir, entry)).isFile())
    .map((entry) => entry.split("\\").join("/"))
    .sort();
}

/** De pagina's van een build: alle bestanden behalve de ES-modules van de browsercode onder js/ en de fonts (UI-FONTS). */
function pagesIn(dir: string): string[] {
  return filesIn(dir).filter((file) => !file.startsWith("js/") && !file.startsWith(`${FONT_DIR}/`));
}

const read = (dir: string, file: string): string => readFileSync(join(dir, file), "utf8");
const goldenPage = (name: string): string => `testpuzzels/${name}.html`;
const seedPage = (seed: string): string => SEED_PAGES[seed] ?? assert.fail(`geen pagina bekend voor ${seed}`);

/**
 * De links van de lijst met testpuzzels op de startpagina, als [href, tekst]. Daarvóór staat in
 * de kop altijd de graadkiezer (UI-LEVEL) en de link naar de spelregels (UI-RULES); die horen niet
 * bij de lijst.
 */
function links(html: string): Array<[href: string, text: string]> {
  const all = [...html.matchAll(/<a href="([^"]*)"[^>]*>([^<]*)<\/a>/g)].map((match): [string, string] => [match[1] ?? "", match[2] ?? ""]);
  assert.deepEqual(all.slice(0, 3), [["./", "Makkelijk"], ["gemiddeld/", "Gemiddeld"], ["spelregels/", "Spelregels"]], "de startpagina begint niet met de graadkiezer en de link naar de spelregels");
  return all.slice(3);
}

/** De tekst in het ene `<script type="application/json">` met dit id. */
function jsonData(html: string, id: string): string {
  const matches = [...html.matchAll(new RegExp(`<script type="application/json" id="${id}">([\\s\\S]*?)</script>`, "g"))];
  assert.equal(matches.length, 1, `verwacht precies één script met id ${id}`);
  return matches[0]?.[1] ?? "";
}

/**
 * Een vervangende `generate`: geeft voor elke testseed een golden fixture terug als
 * goedgekeurde puzzel (per seed een andere, om de beurt), en onthoudt zijn aanroepen in
 * `calls`. Een dagseed (UI-DAILY) krijgt altijd de eerste golden fixture en komt in
 * `dailyCalls`. `special` vervangt de uitkomst van één seed.
 */
async function stub(
  special: Record<string, () => Published> = {},
): Promise<{ generate: Generate; calls: Array<[string, string]>; dailyCalls: Array<[string, string]>; published: Map<string, Published> }> {
  const goldens = await loadTestPuzzles(GOLDEN_DIR);
  const calls: Array<[string, string]> = [];
  const dailyCalls: Array<[string, string]> = [];
  const published = new Map<string, Published>();
  return {
    calls,
    dailyCalls,
    published,
    generate: (seed, difficulty) => {
      if (isDailySeed(seed)) {
        dailyCalls.push([seed, difficulty]);
        const first = goldens[0] ?? assert.fail("geen golden fixtures");
        return { puzzle: first.puzzle, solution: first.solution, attempt: 1, rejected: [] };
      }
      calls.push([seed, difficulty]);
      const replaced = special[seed];
      if (replaced !== undefined) return replaced();
      const golden = goldens[calls.length % goldens.length];
      assert.ok(golden !== undefined);
      const result: Published = { puzzle: golden.puzzle, solution: golden.solution, attempt: 1, rejected: [] };
      published.set(seed, result);
      return result;
    },
  };
}

const REJECTED: RejectedAttempt[] = [
  {
    seed: "preview:3",
    candidate: true,
    reasons: [
      { rule: "V-UNIQUE", message: "de verifier keurt deze eis af" },
      { rule: "V-MINIMAL", message: "de verifier heeft deze eis niet beoordeeld" },
    ],
  },
  { seed: "preview:3:1", candidate: false, reasons: [{ rule: "G-3", message: "D-3: met de kandidaatclues is geen puzzel gevonden" }] },
  { seed: "preview:3:2", candidate: true, reasons: [{ rule: "S-3", message: "de deductie-solver vindt een andere oplossing dan de verifier" }] },
];

// --- Preview-build: een pagina per testseed ----------------------------------------------

test('UI-PREVIEW: een preview-build heeft naast de golden fixtures een pagina per testseed, met de puzzel en de oplossing uit generate(seed, "makkelijk") of, bij "preview:gemiddeld:1" tot en met "preview:gemiddeld:10", generate(seed, "gemiddeld"), en de seed als titel (UI-HEAD, besluiten V58 en V86)', async (t) => {
  const { generate: fake, calls, published } = await stub();
  const outDir = tempDir(t);
  const result = await buildSite({ vercelEnv: "preview", outDir, fixtureDir: GOLDEN_DIR, generate: fake });

  // Elke testseed één keer, in de volgorde van de testseeds, met zijn eigen graad (D-1).
  assert.deepEqual(calls, callsFor(TEST_SEEDS));
  assert.equal(calls.filter(([, difficulty]) => difficulty === "gemiddeld").length, 10);
  assert.equal(TEST_SEEDS.length, 23);

  assert.deepEqual(pagesIn(outDir), ["gemiddeld/index.html", "index.html", RULES_PAGE_PATH, ...GOLDEN_NAMES.map(goldenPage), ...TEST_SEEDS.map(seedPage)].sort());
  assert.deepEqual([...result.files].sort(), filesIn(outDir));
  for (const seed of TEST_SEEDS) {
    const { puzzle, solution } = published.get(seed) ?? assert.fail(seed);
    const html = read(outDir, seedPage(seed));
    assert.equal(html, renderPuzzlePage(seed, puzzle, solution), seed);
    assert.ok(html.includes(`<h1 class="puzzle-title">${seed}</h1>`), seed);
    assert.equal(jsonData(html, "puzzle-data"), serializePuzzle(puzzle).replaceAll("<", "\\u003c"), seed);
    // UI-RESTART: ook "Begin opnieuw (alleen preview)".
    assert.equal(html.match(/<button type="button" class="restart-puzzle">Begin opnieuw \(alleen preview\)<\/button>/g)?.length, 1, seed);
    // "Toon oplossing (alleen preview)" staat ook bij een gegenereerde testpuzzel (G-4, besluit V58).
    assert.equal(html.match(/<button type="button" class="show-solution">Toon oplossing \(alleen preview\)<\/button>/g)?.length, 1, seed);
    assert.equal(jsonData(html, "solution-data"), serializeSolution(solution).replaceAll("<", "\\u003c"), seed);
  }
});

test("UI-PREVIEW: de pagina van een testseed heeft geen dubbele punt in haar bestandsnaam, en de pagina's van de golden fixtures zijn dezelfde als zonder testseeds", async (t) => {
  const { generate: fake } = await stub();
  const withSeeds = tempDir(t);
  await buildSite({ vercelEnv: "preview", outDir: withSeeds, fixtureDir: GOLDEN_DIR, generate: fake });
  for (const file of filesIn(withSeeds)) assert.ok(!file.includes(":"), file);

  const without = tempDir(t);
  await buildSite({ vercelEnv: "preview", outDir: without, fixtureDir: GOLDEN_DIR, testSeeds: [], generate: fake });
  assert.deepEqual(pagesIn(without), ["gemiddeld/index.html", "index.html", RULES_PAGE_PATH, ...GOLDEN_NAMES.map(goldenPage)]);
  for (const name of GOLDEN_NAMES) assert.equal(read(withSeeds, goldenPage(name)), read(without, goldenPage(name)), name);
  assert.equal(withoutDailyData(read(without, "index.html")), renderPreviewStartPage(GOLDEN_NAMES));
});

test("UI-INDEX: de startpagina van een preview-build toont eerst de golden fixtures op naam en dan de testseeds in hun volgorde, met de seed als linktekst; elke link wijst naar een pagina van de build (besluit V59)", async (t) => {
  const { generate: fake } = await stub();
  const fixtureDir = tempDir(t);
  // Een fixture die op naam ná "preview" en "snapshot" komt, staat toch vóór de testseeds.
  for (const name of ["zzz-laatste", "feest-6x6"]) {
    for (const suffix of [".puzzle.json", ".solution.json"]) copyFileSync(join(GOLDEN_DIR, `feest-6x6${suffix}`), join(fixtureDir, `${name}${suffix}`));
  }
  const outDir = tempDir(t);
  await buildSite({ vercelEnv: "preview", outDir, fixtureDir, generate: fake });

  const found = links(read(outDir, "index.html"));
  assert.deepEqual(found.map(([, text]) => text), [
    "feest-6x6",
    "zzz-laatste",
    "snapshot:1",
    "snapshot:2",
    "snapshot:3",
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
  for (const [href, text] of found) {
    assert.ok(existsSync(join(outDir, decodeURIComponent(href))), `${href} wijst naar een pagina die er niet is`);
    assert.ok(read(outDir, decodeURIComponent(href)).includes(`<h1 class="puzzle-title">${text}</h1>`), `${href} is niet de pagina van ${text}`);
  }
  assert.deepEqual(found.slice(2).map(([href]) => href), TEST_SEEDS.map(seedPage));
});

test("UI-PREVIEW: de build maakt alleen een pagina voor de testseeds die hij meekrijgt, in die volgorde", async (t) => {
  const { generate: fake, calls } = await stub();
  const outDir = tempDir(t);
  await buildSite({ vercelEnv: "preview", outDir, fixtureDir: GOLDEN_DIR, testSeeds: ["preview:9", "snapshot:2"], generate: fake });
  assert.deepEqual(calls, [["preview:9", "makkelijk"], ["snapshot:2", "makkelijk"]]);
  assert.deepEqual(pagesIn(outDir), ["gemiddeld/index.html", "index.html", RULES_PAGE_PATH, ...GOLDEN_NAMES.map(goldenPage), "testpuzzels/preview-9.html", "testpuzzels/snapshot-2.html"].sort());
  assert.deepEqual(links(read(outDir, "index.html")).slice(GOLDEN_NAMES.length), [
    ["testpuzzels/preview-9.html", "preview:9"],
    ["testpuzzels/snapshot-2.html", "snapshot:2"],
  ]);
});

// --- Productiebuild: geen gegenereerde testpuzzel ----------------------------------------

// Story F6a: een productiebuild roept generate nu wel aan, alleen voor de 30 puzzels van de
// dag (UI-DAILY, besluit V76). Voor een testseed nog steeds nul keer.
for (const vercelEnv of [undefined, "", "production", "development", "Preview", "preview "]) {
  const shown = vercelEnv === undefined ? "niet gezet" : JSON.stringify(vercelEnv);
  test(`G-4: een productiebuild (VERCEL_ENV ${shown}) roept generate voor geen enkele testseed aan, alleen voor de 60 puzzels van de dag, en bevat geen pagina van een testseed (UI-PREVIEW, UI-BUILD, UI-DAILY)`, async (t) => {
    const { generate: fake, calls, dailyCalls } = await stub();
    const outDir = tempDir(t);
    const result = await buildSite({ vercelEnv, outDir, fixtureDir: GOLDEN_DIR, generate: fake });
    assert.equal(result.kind, "production");
    assert.deepEqual(calls, []);
    // 30 datums in beide graden (besluit V86).
    assert.equal(dailyCalls.length, 60);
    for (const [seed, difficulty] of dailyCalls) assert.equal(difficulty, seed.startsWith("daily-murdoku:gemiddeld:") ? "gemiddeld" : "makkelijk");
    assert.equal(dailyCalls.filter(([, difficulty]) => difficulty === "gemiddeld").length, 30);
    assert.deepEqual(result.testSeeds, []);
    assert.deepEqual(filesIn(outDir), [...FONT_FILES, "gemiddeld/index.html", "index.html", ...DAILY_MODULE_FILES, RULES_PAGE_PATH]);
    assert.equal(withoutDailyData(read(outDir, "index.html")), renderPage());
    assert.doesNotMatch(read(outDir, "index.html"), /preview:|snapshot:|placements|Geen puzzel/);
  });
}

test("G-4: een productiebuild in een map waar een preview-build met testseeds stond, laat geen pagina van een testseed achter en roept generate voor geen testseed aan", async (t) => {
  const { generate: fake, calls } = await stub();
  const outDir = tempDir(t);
  await buildSite({ vercelEnv: "preview", outDir, fixtureDir: GOLDEN_DIR, generate: fake });
  for (const seed of ["preview:1", ...MEDIUM_PREVIEW_SEEDS]) assert.ok(existsSync(join(outDir, seedPage(seed))), seed);
  calls.length = 0;

  await buildSite({ vercelEnv: "production", outDir, fixtureDir: GOLDEN_DIR, generate: fake });
  assert.deepEqual(calls, []);
  assert.deepEqual(filesIn(outDir), [...FONT_FILES, "gemiddeld/index.html", "index.html", ...DAILY_MODULE_FILES, RULES_PAGE_PATH]);
});

test("G-4: een productiebuild faalt niet op een testseed van de puzzel van de dag of een generate die voor elke testseed een fout gooit: hij gebruikt geen van beide, alleen generate voor de puzzels van de dag", async (t) => {
  const { generate: daily } = await stub();
  const outDir = tempDir(t);
  await buildSite({
    vercelEnv: "production",
    outDir,
    fixtureDir: GOLDEN_DIR,
    testSeeds: ["daily-murdoku:2026-12-17"],
    generate: (seed, difficulty) => {
      // 2026-12-17 ligt voor het venster van MOMENT: ook die seed is hier een testseed.
      if (!isDailySeed(seed) || seed === "daily-murdoku:2026-12-17") throw new TypeError("niet aanroepen");
      return daily(seed, difficulty);
    },
  });
  assert.deepEqual(filesIn(outDir), [...FONT_FILES, "gemiddeld/index.html", "index.html", ...DAILY_MODULE_FILES, RULES_PAGE_PATH]);
});

// --- De generator heeft geen puzzel (G-3, besluit V60) -----------------------------------

test('UI-INDEX: heeft generate voor "preview:3" geen goedgekeurde puzzel (G-3), dan slaagt de preview-build: de lijst toont bij die seed "Geen puzzel" met de regel-ID\'s per poging, en de andere testpuzzels staan er gewoon (besluit V60)', async (t) => {
  const { generate: fake, published } = await stub({
    "preview:3": () => {
      throw new PublicationError("preview:3", REJECTED);
    },
  });
  const outDir = tempDir(t);
  const result = await buildSite({ vercelEnv: "preview", outDir, fixtureDir: GOLDEN_DIR, generate: fake });
  assert.equal(result.kind, "preview");

  // Geen pagina voor "preview:3"; alle andere testseeds en alle golden fixtures wel.
  const others = TEST_SEEDS.filter((seed) => seed !== "preview:3");
  assert.equal(others.length, 22);
  assert.deepEqual(pagesIn(outDir), ["gemiddeld/index.html", "index.html", RULES_PAGE_PATH, ...GOLDEN_NAMES.map(goldenPage), ...others.map(seedPage)].sort());
  for (const seed of others) {
    const { puzzle, solution } = published.get(seed) ?? assert.fail(seed);
    assert.equal(read(outDir, seedPage(seed)), renderPuzzlePage(seed, puzzle, solution), seed);
  }

  const index = read(outDir, "index.html");
  assert.deepEqual(links(index).map(([, text]) => text), [...GOLDEN_NAMES, ...others]);
  assert.equal(
    withoutDailyData(index),
    renderPreviewStartPage(
      GOLDEN_NAMES,
      TEST_SEEDS.map((seed) => (seed === "preview:3" ? { seed, path: undefined, rejected: REJECTED } : { seed, path: seedPage(seed), rejected: [] })),
    ),
  );
  // De seed zonder puzzel staat op zijn plaats in de lijst, tussen "preview:2" en "preview:4".
  const item = /<li>preview:3: Geen puzzel[\s\S]*?<\/ol>/.exec(index)?.[0] ?? "";
  assert.ok(index.indexOf(">preview:2</a>") < index.indexOf(item) && index.indexOf(item) < index.indexOf(">preview:4</a>"));
  // Per poging de regel-ID's van de afkeuring, of bij een poging zonder puzzel de reden van de generator (V54).
  assert.deepEqual(
    [...item.matchAll(/<li>([^<]*)<\/li>/g)].map((match) => match[1]),
    ["V-UNIQUE, V-MINIMAL", "D-3: met de kandidaatclues is geen puzzel gevonden", "S-3"],
  );
  assert.equal(index.match(/Geen puzzel/g)?.length, 1);

  // De build meldt de seed zonder puzzel ook in zijn uitkomst.
  const report = result.testSeeds.find(({ seed }) => seed === "preview:3");
  assert.equal(report?.attempt, undefined);
  assert.equal(report?.rejected, 3);
});

test('UI-INDEX: heeft generate voor "preview:gemiddeld:3" geen goedgekeurde puzzel (G-3), dan slaagt de preview-build: "Geen puzzel" met de regel-ID\'s per poging staat bij die seed, en de andere testpuzzels staan er gewoon (besluiten V60 en V86)', async (t) => {
  const failed = "preview:gemiddeld:3";
  const { generate: fake, published } = await stub({
    [failed]: () => {
      throw new PublicationError(failed, REJECTED);
    },
  });
  const outDir = tempDir(t);
  await buildSite({ vercelEnv: "preview", outDir, fixtureDir: GOLDEN_DIR, generate: fake });

  const others = TEST_SEEDS.filter((seed) => seed !== failed);
  assert.deepEqual(pagesIn(outDir), ["gemiddeld/index.html", "index.html", RULES_PAGE_PATH, ...GOLDEN_NAMES.map(goldenPage), ...others.map(seedPage)].sort());
  for (const seed of others) {
    const { puzzle, solution } = published.get(seed) ?? assert.fail(seed);
    assert.equal(read(outDir, seedPage(seed)), renderPuzzlePage(seed, puzzle, solution), seed);
  }
  const index = read(outDir, "index.html");
  assert.deepEqual(links(index).map(([, text]) => text), [...GOLDEN_NAMES, ...others]);
  const item = /<li>preview:gemiddeld:3: Geen puzzel[\s\S]*?<\/ol>/.exec(index)?.[0] ?? assert.fail("geen regel voor de seed zonder puzzel");
  assert.ok(index.indexOf(">preview:gemiddeld:2</a>") < index.indexOf(item) && index.indexOf(item) < index.indexOf(">preview:gemiddeld:4</a>"));
  assert.deepEqual(
    [...item.matchAll(/<li>([^<]*)<\/li>/g)].map((match) => match[1]),
    ["V-UNIQUE, V-MINIMAL", "D-3: met de kandidaatclues is geen puzzel gevonden", "S-3"],
  );
});

test("UI-INDEX: heeft generate voor geen enkele testseed een goedgekeurde puzzel, dan slaagt de preview-build met alleen de pagina's van de golden fixtures", async (t) => {
  const { generate: dailyOnly } = await stub();
  const outDir = tempDir(t);
  await buildSite({
    vercelEnv: "preview",
    outDir,
    fixtureDir: GOLDEN_DIR,
    generate: (seed, difficulty) => {
      // De puzzels van de dag lukken wel: zonder die faalt elke build (UI-DAILY).
      if (isDailySeed(seed)) return dailyOnly(seed, difficulty);
      throw new PublicationError(seed, [{ seed, candidate: false, reasons: [{ rule: "G-3", message: "G-7: geen puzzel" }] }]);
    },
  });
  assert.deepEqual(pagesIn(outDir), ["gemiddeld/index.html", "index.html", RULES_PAGE_PATH, ...GOLDEN_NAMES.map(goldenPage)]);
  const index = read(outDir, "index.html");
  assert.deepEqual(links(index).map(([, text]) => text), GOLDEN_NAMES);
  assert.equal(index.match(/Geen puzzel/g)?.length, TEST_SEEDS.length);
  for (const seed of TEST_SEEDS) assert.ok(index.includes(`<li>${seed}: Geen puzzel`), seed);
});

// --- Een onverwachte fout van de generator (besluit van de product owner, 2026-12-17) ----

const BUGS: Array<[what: string, thrown: unknown, text: string]> = [
  ["een TypeError door een bug in de generator", new TypeError("Cannot read properties of undefined (reading 'cells')"), "Cannot read properties of undefined (reading 'cells')"],
  ["een fout met regel-ID G-3 die geen afkeuring van generate is", Object.assign(new Error("G-3: iets anders"), { rule: "G-3" }), "G-3: iets anders"],
];

for (const [seed, what, thrown, text] of [...BUGS.map((bug) => ["preview:3", ...bug] as const), ...BUGS.map((bug) => ["preview:gemiddeld:2", ...bug] as const)]) {
  test(`UI-INDEX: alleen een afkeuring van G-3 geeft "Geen puzzel": ${what} bij ${JSON.stringify(seed)} laat de preview-build falen met de seed en de foutmelding, en de build schrijft niets (besluit V79)`, async (t) => {
    const { generate: fake } = await stub({
      [seed]: () => {
        throw thrown;
      },
    });
    const outDir = tempDir(t);
    await assert.rejects(buildSite({ vercelEnv: "preview", outDir, fixtureDir: GOLDEN_DIR, generate: fake }), (error) => {
      assert.ok(error instanceof Error);
      assert.ok(error.message.includes(JSON.stringify(seed)), error.message);
      assert.ok(error.message.includes(text), error.message);
      assert.equal(error.cause, thrown);
      return true;
    });
    // Geen halve site: ook de pagina's van de golden fixtures en van de eerdere seeds staan er niet.
    assert.deepEqual(filesIn(outDir), []);
  });
}

test('UI-PREVIEW: een preview-build weigert een testseed die begint met "daily-murdoku:", roept generate er niet voor aan en schrijft niets (G-4, besluit V65)', async (t) => {
  const { generate: fake, calls, dailyCalls } = await stub();
  const outDir = tempDir(t);
  await assert.rejects(
    buildSite({ vercelEnv: "preview", outDir, fixtureDir: GOLDEN_DIR, testSeeds: ["preview:1", "daily-murdoku:2026-12-17"], generate: fake }),
    /daily-murdoku:2026-12-17/,
  );
  assert.ok(!calls.some(([seed]) => isDailySeed(seed)));
  // De seed 2026-12-17 ligt voor het venster van MOMENT: ook als puzzel van de dag niet aangeroepen.
  assert.ok(!dailyCalls.some(([seed]) => seed === "daily-murdoku:2026-12-17"));
  assert.deepEqual(filesIn(outDir), []);
});

test("UI-PREVIEW: twee testpuzzels met dezelfde pagina laten de preview-build falen met beide in de melding: een golden fixture die heet als de pagina van een testseed, of twee seeds met dezelfde paginanaam", async (t) => {
  const { generate: fake } = await stub();
  const fixtureDir = tempDir(t);
  for (const suffix of [".puzzle.json", ".solution.json"]) copyFileSync(join(GOLDEN_DIR, `feest-6x6${suffix}`), join(fixtureDir, `preview-1${suffix}`));
  const outDir = tempDir(t);
  await assert.rejects(buildSite({ vercelEnv: "preview", outDir, fixtureDir, generate: fake }), (error) => {
    assert.ok(error instanceof Error);
    assert.ok(error.message.includes('"preview:1"') && error.message.includes("testpuzzels/preview-1.html"), error.message);
    return true;
  });
  assert.deepEqual(filesIn(outDir), []);

  await assert.rejects(
    buildSite({ vercelEnv: "preview", outDir, fixtureDir: GOLDEN_DIR, testSeeds: ["a:1", "a-1"], generate: fake }),
    (error) => error instanceof Error && error.message.includes('"a-1"') && error.message.includes("testpuzzels/a-1.html"),
  );
  assert.deepEqual(filesIn(outDir), []);
});

// --- De bouwtijd is zichtbaar ------------------------------------------------------------

test("ALG: een preview-build meldt per testseed, in volgorde, de goedgekeurde poging, het aantal afgekeurde pogingen en de tijd in hele milliseconden", async (t) => {
  const earlier: RejectedAttempt[] = [REJECTED[0] ?? assert.fail(), REJECTED[1] ?? assert.fail()];
  const { generate: fake, published } = await stub({
    "preview:2": () => {
      const until = performance.now() + 25;
      while (performance.now() < until);
      const first = published.get("preview:1") ?? assert.fail();
      return { ...first, attempt: 3, rejected: earlier };
    },
    "preview:3": () => {
      throw new PublicationError("preview:3", REJECTED);
    },
  });
  const result = await buildSite({ vercelEnv: "preview", outDir: tempDir(t), fixtureDir: GOLDEN_DIR, generate: fake });

  assert.deepEqual(result.testSeeds.map(({ seed }) => seed), TEST_SEEDS);
  for (const report of result.testSeeds) {
    assert.ok(Number.isInteger(report.ms) && report.ms >= 0, `${report.seed}: ${report.ms}`);
  }
  const bySeed = new Map(result.testSeeds.map((report) => [report.seed, report]));
  assert.deepEqual({ ...bySeed.get("preview:1"), ms: 0 }, { seed: "preview:1", attempt: 1, rejected: 0, ms: 0 });
  assert.deepEqual({ ...bySeed.get("preview:2"), ms: 0 }, { seed: "preview:2", attempt: 3, rejected: 2, ms: 0 });
  assert.ok((bySeed.get("preview:2")?.ms ?? 0) >= 24);
  assert.deepEqual({ ...bySeed.get("preview:3"), ms: 0 }, { seed: "preview:3", attempt: undefined, rejected: 3, ms: 0 });
});

test("G-1: twee preview-builds met dezelfde generate geven bytegelijke bestanden, ook als generate de ene keer langzamer is: geen tijd, poging of logregel staat in een bestand", async (t) => {
  const pause = (ms: number): void => {
    const until = performance.now() + ms;
    while (performance.now() < until);
  };
  const first = await stub();
  const slow = await stub();
  const a = tempDir(t);
  const b = tempDir(t);
  await buildSite({ vercelEnv: "preview", outDir: a, fixtureDir: GOLDEN_DIR, generate: first.generate });
  await buildSite({
    vercelEnv: "preview",
    outDir: b,
    fixtureDir: GOLDEN_DIR,
    generate: (seed, difficulty) => {
      pause(8);
      return slow.generate(seed, difficulty);
    },
  });
  assert.deepEqual(filesIn(a), filesIn(b));
  for (const file of filesIn(a)) {
    assert.equal(read(a, file), read(b, file), file);
    assert.doesNotMatch(read(a, file), /Testseed|\b\d+ ms\b/, file);
  }
});

test("ALG: de regel in de buildlog noemt de testseed, de poging en de tijd in milliseconden, of dat er geen puzzel is", () => {
  assert.equal(testSeedLogLine({ seed: "preview:1", attempt: 1, rejected: 0, ms: 458 }), 'Testseed "preview:1": poging 1, 458 ms');
  assert.equal(testSeedLogLine({ seed: "snapshot:2", attempt: 3, rejected: 2, ms: 0 }), 'Testseed "snapshot:2": poging 3, 0 ms');
  assert.equal(testSeedLogLine({ seed: "preview:3", attempt: undefined, rejected: 10, ms: 12034 }), 'Testseed "preview:3": geen puzzel na 10 pogingen, 12034 ms');
  assert.equal(testSeedLogLine({ seed: "preview:3", attempt: undefined, rejected: 1, ms: 7 }), 'Testseed "preview:3": geen puzzel na 1 poging, 7 ms');
});
