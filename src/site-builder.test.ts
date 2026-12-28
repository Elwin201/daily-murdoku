import { test, type TestContext } from "node:test";
import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, posix } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { MEDIUM_PREVIEW_SEEDS, PREVIEW_SEEDS, TEST_SEEDS, testSeedName } from "./generated-test-puzzles.js";
import { checkTrue, compareChoices, compareSeries, subjectOf, type Subject } from "./hint-oracle-fixture.js";
import { parsePuzzle, serializePuzzle, type Puzzle } from "./model/puzzle.js";
import { parseSolution, serializeSolution, type Solution } from "./model/solution.js";
import { generate } from "./publish/generate.js";
import { RULES_PAGE_PATH, renderRulesPage } from "./rules-page.js";
import { MEDIUM_SNAPSHOT_SEEDS, SNAPSHOT_SEEDS, snapshotName } from "./publish/snapshot-seeds.js";
import { checkPlacement } from "./ui/check-placement.js";
import { DAILY_ENTRY, renderPage, renderPreviewStartPage, renderPuzzlePage } from "./site.js";
import { browserModules, buildKind, buildSite as buildSiteWithTestSeeds, type BuildOptions, type BuildResult } from "./site-builder.js";
import { loadTestPuzzles } from "./test-puzzles.js";
import type { Generate } from "./generated-test-puzzles.js";
import { FONT_DIR, FONTS } from "./ui/fonts.js";

/*
 * De build van de site (spec UI-BUILD, UI-PREVIEW, UI-INDEX; §7, rij "Speelscherm"): een
 * productiebuild bevat geen testpuzzel en geen oplossing, een preview-build een pagina per
 * golden fixture en een overzicht. De tests bouwen in een tijdelijke map en, waar ze een
 * fixture toevoegen of stukmaken, uit een tijdelijke fixturemap: src/fixtures/golden/ en
 * public/ blijven ongemoeid. `tsc` kopieert geen JSON naar dist/, dus het pad loopt vanuit
 * dist/ terug naar src/.
 */
const GOLDEN_DIR = fileURLToPath(new URL("../src/fixtures/golden/", import.meta.url));
const MODEL_FIXTURES_DIR = fileURLToPath(new URL("../src/model/fixtures/", import.meta.url));
const BUILD_SCRIPT = fileURLToPath(new URL("./build-site.js", import.meta.url));
const GOLDEN_NAMES = ["atelier-6x6", "feest-6x6", "landhuis-6x6", "tuinhuis-4x4", "villa-6x6"];
const FONT_ASSETS_DIR = fileURLToPath(new URL("../assets/fonts/", import.meta.url));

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

/** Het buildmoment van de tests die `buildSite` aanroepen: het venster van de puzzels van de dag hangt er niet van af (UI-DAILY). */
const MOMENT = new Date("2026-12-21T10:00:00Z");

/**
 * Een vervangende `generate` voor de puzzels van de dag (UI-DAILY): geeft voor elke dagseed
 * landhuis-6x6 terug, zonder tijd te kosten. Een andere seed is in deze tests een fout.
 */
const LANDHUIS = (await loadTestPuzzles(GOLDEN_DIR)).find(({ title }) => title === "landhuis-6x6") ?? assert.fail("landhuis-6x6 ontbreekt");
const dailyStub: Generate = (seed) => {
  assert.ok(seed.startsWith("daily-murdoku:"), `onverwachte seed ${seed}`);
  return { puzzle: LANDHUIS.puzzle, solution: LANDHUIS.solution, attempt: 1, rejected: [] };
};

/**
 * De build zonder gegenereerde testpuzzels (`testSeeds: []`) en met een vervangende `generate`
 * voor de puzzels van de dag (`dailyStub`). De tests in dit bestand gaan over de golden
 * fixtures en de browsercode; de generator kost ongeveer een seconde per seed. De gegenereerde
 * testpuzzels (besluit V58) hebben hun eigen tests in src/site-builder-gegenereerd.test.ts, de
 * puzzels van de dag in src/site-builder-dagpuzzels.test.ts. Het script (`BUILD_SCRIPT`) bouwt
 * wel met de testseeds en de echte generator: zie `previewBuildByScript`.
 */
function buildSite(options: Omit<BuildOptions, "testSeeds" | "generate" | "now">): Promise<BuildResult> {
  return buildSiteWithTestSeeds({ ...options, testSeeds: [], generate: dailyStub, now: MOMENT });
}

/** De regel met de puzzels van de dag op de startpagina (UI-DAILY). */
const DAILY_LINE = /\n *<script type="application\/json" id="daily-puzzles">[\s\S]*?<\/script>(?=\n)/g;

/** De startpagina zonder de regel met de puzzels van de dag: wat er voor story F6a stond. Faalt als die regel er niet precies één keer is. */
function withoutDailyData(html: string): string {
  assert.equal(html.match(DAILY_LINE)?.length, 1, "verwacht precies één regel met #daily-puzzles");
  return html.replace(DAILY_LINE, "");
}

/** De datums van de puzzels van de dag op een startpagina, in volgorde (UI-DAILY). */
function dailyDatesOn(html: string): string[] {
  const data = /<script type="application\/json" id="daily-puzzles">([\s\S]*?)<\/script>/.exec(html)?.[1];
  assert.ok(data !== undefined, "de startpagina heeft geen #daily-puzzles");
  return Object.keys(JSON.parse(data) as object);
}

function tempDir(t: TestContext): string {
  const dir = mkdtempSync(join(tmpdir(), "daily-murdoku-build-"));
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

/** De ES-modules van de browsercode in een build, als pad vanaf js/. */
function modulesIn(dir: string): string[] {
  return filesIn(dir)
    .filter((file) => file.startsWith("js/"))
    .map((file) => file.slice("js/".length));
}

const read = (dir: string, file: string): string => readFileSync(join(dir, file), "utf8");

/** Kopieert de puzzel en de oplossing van een golden fixture naar `dir`, onder de naam `as`, en past ze zo nodig aan. */
function copyGolden(
  dir: string,
  name: string,
  as: string = name,
  edit: { puzzle?: (puzzle: any) => void; solution?: (solution: any) => void } = {},
): void {
  for (const [suffix, change] of [[".puzzle.json", edit.puzzle], [".solution.json", edit.solution]] as const) {
    const target = join(dir, `${as}${suffix}`);
    copyFileSync(join(GOLDEN_DIR, `${name}${suffix}`), target);
    if (change === undefined) continue;
    const value: unknown = JSON.parse(readFileSync(target, "utf8"));
    change(value);
    writeFileSync(target, JSON.stringify(value));
  }
}

/** Een fixturemap met alle golden fixtures. */
function goldenCopy(t: TestContext): string {
  const dir = tempDir(t);
  for (const name of GOLDEN_NAMES) copyGolden(dir, name);
  return dir;
}

const page = (name: string): string => `testpuzzels/${name}.html`;

// --- UI-BUILD: welke build is het? ------------------------------------------------------

const KINDS: Array<[vercelEnv: string | undefined, kind: "preview" | "production"]> = [
  ["preview", "preview"],
  ["production", "production"],
  [undefined, "production"],
  ["", "production"],
  ["Preview", "production"],
  ["PREVIEW", "production"],
  ["development", "production"],
  [" preview", "production"],
  ["preview ", "production"],
  ["preview\n", "production"],
];

for (const [vercelEnv, kind] of KINDS) {
  const shown = vercelEnv === undefined ? "niet gezet" : JSON.stringify(vercelEnv);
  test(`UI-BUILD: met VERCEL_ENV ${shown} is het een ${kind === "preview" ? "preview-build" : "productiebuild"}`, async (t) => {
    assert.equal(buildKind(vercelEnv), kind);
    const outDir = tempDir(t);
    const result = await buildSite({ vercelEnv, outDir, fixtureDir: GOLDEN_DIR });
    assert.equal(result.kind, kind);
    assert.equal(existsSync(join(outDir, "testpuzzels")), kind === "preview");
  });
}

// --- UI-FONTS: de fonts staan op de eigen site ------------------------------------------

for (const vercelEnv of ["preview", "production"]) {
  test(`UI-FONTS: een ${vercelEnv === "preview" ? "preview-build" : "productiebuild"} zet elk font met zijn licentie in ${FONT_DIR}/, byte-gelijk aan assets/fonts`, async (t) => {
    const outDir = tempDir(t);
    const result = await buildSite({ vercelEnv, outDir, fixtureDir: GOLDEN_DIR });
    const expected = FONTS.flatMap(({ file, license }) => [file, license]).map((file) => `${FONT_DIR}/${file}`);
    assert.deepEqual(filesIn(outDir).filter((file) => file.startsWith(`${FONT_DIR}/`)), [...expected].sort());
    for (const file of expected) {
      assert.ok(result.files.includes(file), `${file} ontbreekt in result.files`);
      assert.deepEqual(readFileSync(join(outDir, file)), readFileSync(join(FONT_ASSETS_DIR, file.slice(FONT_DIR.length + 1))));
    }
  });
}

// --- Productiebuild: geen testpuzzel en geen oplossing ----------------------------------

test("UI-PREVIEW: een productiebuild in een lege map bevat alleen de startpagina en de pagina van de gemiddelde puzzel, met de puzzels van de dag, en de spelregels: geen pagina van een testpuzzel en geen overzicht (UI-RULES, UI-DAILY)", async (t) => {
  const outDir = tempDir(t);
  const result = await buildSite({ vercelEnv: "production", outDir, fixtureDir: GOLDEN_DIR });
  assert.deepEqual(filesIn(outDir), [...FONT_FILES, "gemiddeld/index.html", "index.html", ...DAILY_MODULE_FILES, RULES_PAGE_PATH]);
  assert.deepEqual([...result.files].sort(), [...FONT_FILES, "gemiddeld/index.html", "index.html", ...DAILY_MODULE_FILES, RULES_PAGE_PATH]);
  // Story F6a: de startpagina is die van ervoor, met de puzzels van de dag erbij.
  assert.equal(withoutDailyData(read(outDir, "index.html")), renderPage());
  // Eerst de 30 makkelijke puzzels, dan de 30 gemiddelde (besluit V86).
  assert.equal(result.dailyPuzzles.length, 60);
  assert.deepEqual(dailyDatesOn(read(outDir, "index.html")), result.dailyPuzzles.slice(0, 30).map(({ date }) => date));
  assert.deepEqual(dailyDatesOn(read(outDir, "gemiddeld/index.html")), result.dailyPuzzles.slice(30).map(({ date }) => date));
});

test('G-4: in een productiebuild bevat geen enkel bestand de naam van een golden fixture, en geen bestand buiten de browsercode de tekst "placements"', async (t) => {
  const outDir = tempDir(t);
  await buildSite({ vercelEnv: "production", outDir, fixtureDir: GOLDEN_DIR });
  for (const file of filesIn(outDir)) {
    const content = read(outDir, file);
    // De browsercode van de startpagina (UI-DAILY) is vaste code uit dist/: de controle van een
    // plaatsing en de clue-predicaten gebruiken het veld placements, zonder oplossing (G-4).
    const texts = DAILY_MODULE_FILES.includes(file) ? GOLDEN_NAMES : ["placements", ...GOLDEN_NAMES];
    for (const text of texts) {
      assert.ok(!content.includes(text), `${file} bevat ${JSON.stringify(text)}`);
      assert.ok(!file.includes(text), `de bestandsnaam ${file} bevat ${JSON.stringify(text)}`);
    }
  }
});

test("G-4: een productiebuild leest geen testpuzzel: de naam, de personen en de oplossing van een sentinel-fixture komen in geen enkel bestand", async (t) => {
  const fixtureDir = goldenCopy(t);
  // Een geldige fixture met een naam, een persoon en een kamer die nergens anders voorkomen.
  copyGolden(fixtureDir, "tuinhuis-4x4", "sentinel-zzqx", {
    puzzle: (puzzle) => {
      puzzle.persons[0].name = "Zzqxpersoon";
      puzzle.persons[3].clues[0].person = "Zzqxpersoon";
      puzzle.rooms[0].name = "Zzqxkamer";
    },
    solution: (solution) => {
      solution.placements.Zzqxpersoon = solution.placements.Bram;
      delete solution.placements.Bram;
    },
  });
  const outDir = tempDir(t);
  await buildSite({ vercelEnv: "production", outDir, fixtureDir });
  assert.deepEqual(filesIn(outDir), [...FONT_FILES, "gemiddeld/index.html", "index.html", ...DAILY_MODULE_FILES, RULES_PAGE_PATH]);
  for (const file of filesIn(outDir)) {
    // De browsercode van de startpagina gebruikt het veld placements van een plaatsing (UI-DAILY).
    assert.doesNotMatch(read(outDir, file), DAILY_MODULE_FILES.includes(file) ? /zzqx/i : /zzqx|placements/i, file);
  }

  // De sentinel is echt een testpuzzel: een preview-build uit dezelfde map toont hem wel.
  const previewDir = tempDir(t);
  await buildSite({ vercelEnv: "preview", outDir: previewDir, fixtureDir });
  assert.match(read(previewDir, "index.html"), /sentinel-zzqx/);
  assert.match(read(previewDir, page("sentinel-zzqx")), /Zzqxpersoon/);
});

test("G-4: een productiebuild raakt de fixturemap niet aan: een ongeldige fixture of een map die niet bestaat breekt hem niet", async (t) => {
  const fixtureDir = tempDir(t);
  writeFileSync(join(fixtureDir, "kapot.puzzle.json"), "{ geen json");
  for (const dir of [fixtureDir, join(fixtureDir, "bestaat-niet")]) {
    const outDir = tempDir(t);
    await buildSite({ vercelEnv: "production", outDir, fixtureDir: dir });
    assert.deepEqual(filesIn(outDir), [...FONT_FILES, "gemiddeld/index.html", "index.html", ...DAILY_MODULE_FILES, RULES_PAGE_PATH]);
    assert.equal(withoutDailyData(read(outDir, "index.html")), renderPage());
  }
  // Dezelfde mappen laten een preview-build wel falen.
  for (const dir of [fixtureDir, join(fixtureDir, "bestaat-niet")]) {
    await assert.rejects(buildSite({ vercelEnv: "preview", outDir: tempDir(t), fixtureDir: dir }));
  }
});

// --- Preview-build: een pagina per testpuzzel en een overzicht --------------------------

test("UI-PREVIEW: een preview-build heeft een pagina voor elk van atelier-6x6, feest-6x6, landhuis-6x6, tuinhuis-4x4 en villa-6x6, en verder alleen de startpagina, de pagina van de gemiddelde puzzel, de spelregels en de browsercode onder js/ (UI-RULES)", async (t) => {
  const outDir = tempDir(t);
  const result = await buildSite({ vercelEnv: "preview", outDir, fixtureDir: GOLDEN_DIR });
  const expected = ["gemiddeld/index.html", "index.html", RULES_PAGE_PATH, ...GOLDEN_NAMES.map(page)];
  assert.deepEqual(pagesIn(outDir), expected);
  // `files` noemt elk bestand dat de build schreef, en niets anders.
  assert.deepEqual([...result.files].sort(), filesIn(outDir));

  const testPuzzles = await loadTestPuzzles(GOLDEN_DIR);
  assert.equal(withoutDailyData(read(outDir, "index.html")), renderPreviewStartPage(GOLDEN_NAMES));
  for (const { title, puzzle, solution } of testPuzzles) {
    assert.equal(read(outDir, page(title)), renderPuzzlePage(title, puzzle, solution));
  }
});

test('UI-PREVIEW: in een preview-build heeft de pagina van elke testpuzzel de knop "Toon oplossing (alleen preview)" en de oplossing van die puzzel', async (t) => {
  const outDir = tempDir(t);
  await buildSite({ vercelEnv: "preview", outDir, fixtureDir: GOLDEN_DIR });
  for (const name of GOLDEN_NAMES) {
    const html = read(outDir, page(name));
    assert.equal(html.match(/<button type="button" class="show-solution">Toon oplossing \(alleen preview\)<\/button>/g)?.length, 1, name);
    const data = /<script type="application\/json" id="solution-data">([\s\S]*?)<\/script>/.exec(html)?.[1];
    assert.ok(data !== undefined, `${name}: de oplossing staat niet op de pagina`);
    assert.deepEqual(JSON.parse(data), JSON.parse(readFileSync(join(GOLDEN_DIR, `${name}.solution.json`), "utf8")));
  }
  // De startpagina van de preview heeft geen knop en geen oplossing.
  assert.doesNotMatch(read(outDir, "index.html"), /Toon oplossing|placements/);
});

test("UI-PREVIEW: een preview-build heeft geen pagina voor een puzzel uit src/model/fixtures/", async (t) => {
  const outDir = tempDir(t);
  await buildSite({ vercelEnv: "preview", outDir, fixtureDir: GOLDEN_DIR });
  const others = readdirSync(MODEL_FIXTURES_DIR)
    .filter((file) => file.endsWith(".puzzle.json"))
    .map((file) => file.slice(0, -".puzzle.json".length));
  assert.ok(others.includes("valid-6x6") && others.length >= 5, "src/model/fixtures/ heeft niet de verwachte puzzels");
  const everything = filesIn(outDir).map((file) => `${file}\n${read(outDir, file)}`).join("\n");
  for (const name of others) {
    assert.ok(!everything.includes(name), `de preview-build noemt ${name} uit src/model/fixtures/`);
  }
});

test("UI-PREVIEW: een nieuwe *.puzzle.json in de fixturemap krijgt zonder codewijziging een pagina en een link op de startpagina", async (t) => {
  const fixtureDir = goldenCopy(t);
  copyGolden(fixtureDir, "landhuis-6x6", "nieuw-6x6");
  const outDir = tempDir(t);
  await buildSite({ vercelEnv: "preview", outDir, fixtureDir });
  assert.deepEqual(pagesIn(outDir), ["gemiddeld/index.html", "index.html", RULES_PAGE_PATH, ...[...GOLDEN_NAMES, "nieuw-6x6"].sort().map(page)]);
  assert.match(read(outDir, "index.html"), /<a href="testpuzzels\/nieuw-6x6\.html">nieuw-6x6<\/a>/);
  assert.match(read(outDir, page("nieuw-6x6")), /<h1 class="puzzle-title">nieuw-6x6<\/h1>/);
});

test("UI-INDEX: de startpagina van een preview-build linkt naar elke testpuzzel, met de titel als linktekst, op titel gesorteerd, en elke link wijst naar een pagina van de build", async (t) => {
  const fixtureDir = tempDir(t);
  for (const name of ["z-laatst", "a-klein", "B-groot", "midden 6x6"]) copyGolden(fixtureDir, "tuinhuis-4x4", name);
  const outDir = tempDir(t);
  await buildSite({ vercelEnv: "preview", outDir, fixtureDir });
  const all = [...read(outDir, "index.html").matchAll(/<a href="([^"]*)"[^>]*>([^<]*)<\/a>/g)].map((match) => [match[1] ?? "", match[2] ?? ""]);
  // Eerst de graadkiezer (UI-LEVEL) en de link naar de spelregels in de kop (UI-RULES), dan de lijst.
  assert.deepEqual(all.slice(0, 3), [["./", "Makkelijk"], ["gemiddeld/", "Gemiddeld"], ["spelregels/", "Spelregels"]]);
  const links = all.slice(3);
  // Gesorteerd volgens de UTF-16-code-eenheden: hoofdletters voor kleine letters.
  assert.deepEqual(links.map(([, text]) => text), ["B-groot", "a-klein", "midden 6x6", "z-laatst"]);
  for (const [href, text] of links) {
    assert.equal(decodeURIComponent(href ?? ""), page(text ?? ""));
    assert.ok(existsSync(join(outDir, decodeURIComponent(href ?? ""))), `${href} wijst naar een pagina die er niet is`);
  }
});

test("UI-INDEX: de startpagina van een productiebuild toont geen lijst en geen link, behalve die van de graadkiezer (UI-LEVEL) en die naar de spelregels (UI-RULES)", async (t) => {
  const outDir = tempDir(t);
  await buildSite({ vercelEnv: "production", outDir, fixtureDir: GOLDEN_DIR });
  const index = read(outDir, "index.html");
  assert.deepEqual([...index.matchAll(/<a\b[^>]*>[\s\S]*?<\/a>/gi)].map((match) => match[0]), [
    '<a href="./" aria-current="page">Makkelijk</a>',
    '<a href="gemiddeld/">Gemiddeld</a>',
    '<a href="spelregels/">Spelregels</a>',
  ]);
  assert.doesNotMatch(index, /<ul|<li|testpuzzel/i);
});

const HEADS: Array<{ name: string; from: string; difficulty?: string; title: string; text: string; size: string }> = [
  { name: "tuinhuis-4x4", from: "tuinhuis-4x4", title: "tuinhuis-4x4", text: "Makkelijk", size: "4 × 4" },
  { name: "feest-6x6", from: "feest-6x6", title: "feest-6x6", text: "Makkelijk", size: "6 × 6" },
  { name: "een-gemiddelde", from: "landhuis-6x6", difficulty: "gemiddeld", title: "een-gemiddelde", text: "Gemiddeld", size: "6 × 6" },
  { name: "een-moeilijke", from: "atelier-6x6", difficulty: "moeilijk", title: "een-moeilijke", text: "Moeilijk", size: "6 × 6" },
];

test('UI-HEAD: in een preview-build toont de kop van elke pagina de titel, de graad in woorden ("Makkelijk", "Gemiddeld" of "Moeilijk") en de rastergrootte', async (t) => {
  const fixtureDir = tempDir(t);
  for (const { name, from, difficulty } of HEADS) {
    copyGolden(fixtureDir, from, name, difficulty === undefined ? {} : { puzzle: (puzzle) => { puzzle.difficulty = difficulty; } });
  }
  const outDir = tempDir(t);
  await buildSite({ vercelEnv: "preview", outDir, fixtureDir });
  for (const { name, title, text, size } of HEADS) {
    const header = /<header[^>]*>([\s\S]*?)<\/header>/.exec(read(outDir, page(name)))?.[1] ?? "";
    assert.match(header, new RegExp(`<h1 class="puzzle-title">${title}</h1>`), name);
    assert.match(header, new RegExp(`<span class="puzzle-difficulty">${text}</span>`), name);
    assert.match(header, new RegExp(`<span class="puzzle-size">${size}</span>`), name);
  }
});

// --- UI-RULES: de pagina met de spelregels ----------------------------------------------

/** Waar de link "Spelregels" van de pagina `file` in de build uitkomt, als bestand vanaf de map van de site. */
function rulesLinkTarget(outDir: string, file: string): string {
  const hrefs = [...read(outDir, file).matchAll(/<a\b[^>]*\bhref="([^"]*)"[^>]*>Spelregels<\/a>/g)].map((match) => match[1] ?? "");
  assert.equal(hrefs.length, 1, `${file}: verwacht precies één link Spelregels`);
  const target = posix.normalize(posix.join(posix.dirname(file), hrefs[0] ?? ""));
  // Een adres dat op "/" eindigt, wijst naar de index.html van die map.
  return target.endsWith("/") ? `${target}index.html` : target;
}

for (const vercelEnv of ["production", "preview", undefined]) {
  const shown = vercelEnv === undefined ? "zonder VERCEL_ENV" : `met VERCEL_ENV ${JSON.stringify(vercelEnv)}`;
  test(`UI-RULES: een build ${shown} bevat de pagina met de spelregels, spelregels/index.html`, async (t) => {
    const outDir = tempDir(t);
    const result = await buildSite({ vercelEnv, outDir, fixtureDir: GOLDEN_DIR });
    assert.equal(RULES_PAGE_PATH, "spelregels/index.html");
    assert.ok(result.files.includes(RULES_PAGE_PATH));
    // In een productiebuild en in een preview-build dezelfde pagina: ze hangt niet van de build af.
    assert.equal(read(outDir, RULES_PAGE_PATH), renderRulesPage());
  });
}

test("UI-RULES: in een preview-build wijst de link Spelregels van de pagina van elke golden fixture naar de pagina met de spelregels in de build", async (t) => {
  const outDir = tempDir(t);
  await buildSite({ vercelEnv: "preview", outDir, fixtureDir: GOLDEN_DIR });
  for (const name of GOLDEN_NAMES) {
    assert.equal(rulesLinkTarget(outDir, page(name)), RULES_PAGE_PATH, name);
  }
  assert.ok(existsSync(join(outDir, RULES_PAGE_PATH)));
});

test("G-4: de pagina met de spelregels in een preview-build bevat geen testpuzzel en geen oplossing: geen naam van een golden fixture, geen persoon uit een oplossing en geen script", async (t) => {
  const outDir = tempDir(t);
  await buildSite({ vercelEnv: "preview", outDir, fixtureDir: GOLDEN_DIR });
  const rules = read(outDir, RULES_PAGE_PATH);
  assert.doesNotMatch(rules, /<script\b|placements|puzzle-data|solution-data|testpuzzel/i);
  for (const name of GOLDEN_NAMES) assert.ok(!rules.includes(name), name);
});

// --- Een ongeldige testpuzzel laat de preview-build falen -------------------------------

const INVALID: Array<{ what: string; id: string; puzzle?: (puzzle: any) => void; solution?: (solution: any) => void }> = [
  { what: 'een onbekend veld "title" in de puzzel', id: "G-5", puzzle: (puzzle) => { puzzle.title = "Feest"; } },
  { what: "een kamer zonder cellen", id: "R-ROOM-5", puzzle: (puzzle) => { puzzle.rooms.push({ id: "garage", name: "Garage" }); } },
  { what: 'een C-ON "table" bij een verdachte', id: "R-CLUE-3", puzzle: (puzzle) => { puzzle.persons[1].clues = [{ type: "C-ON", object: "table" }]; } },
  {
    what: 'een kamer met naam "Zolder" in een C-ROOM',
    id: "T-4",
    puzzle: (puzzle) => {
      puzzle.rooms[3].name = "Zolder";
      puzzle.persons[1].clues.push({ type: "C-ROOM", room: puzzle.rooms[3].id, negated: true });
    },
  },
  { what: "twee personen in dezelfde rij in de oplossing", id: "R-PLACE-1", solution: (solution) => { solution.placements.Koen = [1, 3]; } },
  { what: "een ontbrekende difficulty", id: "V-DIFFICULTY", puzzle: (puzzle) => { delete puzzle.difficulty; } },
  { what: 'de difficulty "easy"', id: "V-DIFFICULTY", puzzle: (puzzle) => { puzzle.difficulty = "easy"; } },
];

for (const { what, id, puzzle, solution } of INVALID) {
  test(`${id}: een extra golden fixture met ${what} laat de preview-build falen met de fixturenaam en het regel-ID, en de build schrijft niets (UI-CLUE-ERROR)`, async (t) => {
    const fixtureDir = goldenCopy(t);
    copyGolden(fixtureDir, "feest-6x6", "kapot-6x6", { puzzle, solution });
    const outDir = tempDir(t);
    await assert.rejects(buildSite({ vercelEnv: "preview", outDir, fixtureDir }), (error) => {
      assert.ok(error instanceof Error);
      assert.match(error.message, /kapot-6x6/);
      assert.ok(error.message.includes(id), `de melding noemt ${id} niet: ${error.message}`);
      return true;
    });
    // Geen halve site: ook de pagina's van de geldige fixtures staan er niet.
    assert.deepEqual(filesIn(outDir), []);

    // Het script zelf eindigt met een code die niet 0 is en zet de melding op stderr.
    const run = spawnSync(process.execPath, [BUILD_SCRIPT, "--out", outDir, "--fixtures", fixtureDir], {
      encoding: "utf8",
      env: { ...process.env, VERCEL_ENV: "preview" },
      timeout: 60_000,
    });
    assert.notEqual(run.status, 0, run.stdout);
    assert.notEqual(run.status, null, "het script is afgebroken");
    assert.match(run.stderr, /kapot-6x6/);
    assert.ok(run.stderr.includes(id), `stderr noemt ${id} niet: ${run.stderr}`);
    assert.deepEqual(filesIn(outDir), []);
  });
}

test("G-4: een fixturemap met elke kapotte golden fixture hierboven breekt een productiebuild van het script niet: die leest geen testpuzzel", async (t) => {
  // Sinds story F6a maakt een productiebuild de 30 puzzels van de dag met de echte generator
  // (UI-DAILY). Daarom één productiebuild voor alle kapotte fixtures samen, in plaats van één
  // per fixture: ook dan leest hij er geen enkele. Het is de productiebuild van het script die
  // ook de test van UI-BUILD hieronder controleert (`productionBuildByScript`).
  const { outDir, fixtureDir, run: production } = await productionBuildByScript();
  assert.equal(production.status, 0, production.stderr);
  assert.deepEqual(filesIn(outDir), [...FONT_FILES, "gemiddeld/index.html", "index.html", ...DAILY_MODULE_FILES, RULES_PAGE_PATH]);
  assert.doesNotMatch(read(outDir, "index.html"), /kapot/);
  // De fixturemap is echt kapot: een preview-build uit dezelfde map faalt.
  await assert.rejects(buildSite({ vercelEnv: "preview", outDir: tempDir(t), fixtureDir }), /kapot-/);
});

test("V-DIFFICULTY: geen pagina van een preview-build toont een lege graad, undefined of null in de kop (UI-HEAD)", async (t) => {
  const outDir = tempDir(t);
  await buildSite({ vercelEnv: "preview", outDir, fixtureDir: GOLDEN_DIR });
  for (const name of GOLDEN_NAMES) {
    const header = /<header[^>]*>([\s\S]*?)<\/header>/.exec(read(outDir, page(name)))?.[1] ?? "";
    assert.match(header, /<span class="puzzle-difficulty">(Makkelijk|Gemiddeld|Moeilijk)<\/span>/, name);
    assert.doesNotMatch(header, /undefined|null|NaN/, name);
  }
});

// --- Het script en de map waarin het bouwt ----------------------------------------------

/**
 * De opties waarmee node het script draait: een `--import` die de import van
 * dist/publish/generate.js omleidt, zoals in daily-gate.test.ts. De makkelijke puzzels van de dag en
 * de testpuzzels komen uit de echte generator; een gemiddelde puzzel van de dag kost die een paar
 * seconden, dus geeft de omleiding daar meteen villa-6x6 voor terug. Zonder dat zou elke build van
 * het script er 30 maken. De echte generator maakt ze in `npm run build` en in
 * `npm run gate:daily`, en e2e/gemiddelde-puzzel.spec.ts bekijkt de echte gebouwde pagina.
 */
const SCRIPT_NODE_ARGS: readonly string[] = (() => {
  const dir = mkdtempSync(join(tmpdir(), "daily-murdoku-build-generate-"));
  process.on("exit", () => rmSync(dir, { recursive: true, force: true }));
  const realUrl = new URL("./publish/generate.js", import.meta.url).href;
  const wrapper = join(dir, "generate.mjs");
  const [puzzle, solution] = ["puzzle", "solution"].map((suffix) => readFileSync(join(GOLDEN_DIR, `villa-6x6.${suffix}.json`), "utf8"));
  writeFileSync(
    wrapper,
    `import { generate as real } from ${JSON.stringify(realUrl)};
export * from ${JSON.stringify(realUrl)};
const medium = { puzzle: ${puzzle}, solution: ${solution}, attempt: 1, rejected: [] };
export function generate(seed, difficulty) {
  return seed.startsWith("daily-murdoku:gemiddeld:") && difficulty === "gemiddeld" ? medium : real(seed, difficulty);
}
`,
  );
  const preload = join(dir, "preload.mjs");
  const wrapperUrl = pathToFileURL(wrapper).href;
  writeFileSync(
    preload,
    `import { registerHooks } from "node:module";
registerHooks({
  resolve(specifier, context, nextResolve) {
    const resolved = nextResolve(specifier, context);
    return resolved.url === ${JSON.stringify(realUrl)} && context.parentURL !== ${JSON.stringify(wrapperUrl)} ? { ...resolved, url: ${JSON.stringify(wrapperUrl)} } : resolved;
  },
});
`,
  );
  return ["--import", pathToFileURL(preload).href];
})();

/** Draait het script met deze waarde van `VERCEL_ENV` (`undefined`: niet gezet) en bouwt in `outDir`. */
function runBuildScript(vercelEnv: string | undefined, outDir: string) {
  const env: NodeJS.ProcessEnv = { ...process.env };
  delete env.VERCEL_ENV;
  if (vercelEnv !== undefined) env.VERCEL_ENV = vercelEnv;
  // Een preview-build genereert ook een testpuzzel per testseed (besluiten V58 en V86): dat kost
  // tijd, in CI met de gemiddelde seeds erbij enkele minuten.
  return spawnSync(process.execPath, [...SCRIPT_NODE_ARGS, BUILD_SCRIPT, "--out", outDir], { encoding: "utf8", env, timeout: 600_000 });
}

/**
 * Draait het script zoals `runBuildScript`, maar zonder te wachten, zodat meer builds tegelijk
 * kunnen lopen: elke build maakt de 30 makkelijke puzzels van de dag met de echte generator (UI-DAILY).
 */
function runBuildScriptAsync(vercelEnv: string | undefined, outDir: string, extra: readonly string[] = []): Promise<{ status: number | null; stdout: string; stderr: string }> {
  const env: NodeJS.ProcessEnv = { ...process.env };
  delete env.VERCEL_ENV;
  if (vercelEnv !== undefined) env.VERCEL_ENV = vercelEnv;
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [...SCRIPT_NODE_ARGS, BUILD_SCRIPT, "--out", outDir, ...extra], { env, timeout: 300_000 });
    let stdout = "";
    let stderr = "";
    child.stdout.setEncoding("utf8").on("data", (chunk: string) => (stdout += chunk));
    child.stderr.setEncoding("utf8").on("data", (chunk: string) => (stderr += chunk));
    child.on("error", reject);
    child.on("close", (status) => resolve({ status, stdout, stderr }));
  });
}

/**
 * Eén preview-build van het script, met de echte generator, gedeeld door de tests hieronder: de
 * generator kost ongeveer een seconde per makkelijke testseed en enkele seconden per gemiddelde, in
 * CI meer. De tests lezen de build alleen.
 */
let scriptPreview: { outDir: string; run: ReturnType<typeof runBuildScript> } | undefined;
function previewBuildByScript(): { outDir: string; stdout: string } {
  if (scriptPreview === undefined) {
    const outDir = mkdtempSync(join(tmpdir(), "daily-murdoku-build-"));
    process.on("exit", () => rmSync(outDir, { recursive: true, force: true }));
    scriptPreview = { outDir, run: runBuildScript("preview", outDir) };
  }
  assert.equal(scriptPreview.run.status, 0, scriptPreview.run.stderr);
  return { outDir: scriptPreview.outDir, stdout: scriptPreview.run.stdout };
}

/**
 * Eén productiebuild van het script, zonder `VERCEL_ENV`, gedeeld door de test van UI-BUILD en die
 * met de kapotte fixtures: elke productiebuild maakt de 30 makkelijke puzzels van de dag met de echte
 * generator (UI-DAILY). De build krijgt met `--fixtures` een map met alle golden fixtures en elke
 * kapotte fixture uit `INVALID`; een productiebuild leest geen testpuzzel, dus de uitvoer is
 * dezelfde als met de gewone fixturemap. Hoe elke waarde van `VERCEL_ENV` op het soort build
 * uitkomt, testen `KINDS` en `NOT_PREVIEW` (site-builder-aanvulling.test.ts) zonder script; het
 * script geeft `process.env.VERCEL_ENV` alleen door. De tests lezen de build alleen.
 */
let scriptProduction: Promise<{ outDir: string; fixtureDir: string; run: Awaited<ReturnType<typeof runBuildScriptAsync>> }> | undefined;
function productionBuildByScript(): NonNullable<typeof scriptProduction> {
  if (scriptProduction === undefined) {
    const fixtureDir = mkdtempSync(join(tmpdir(), "daily-murdoku-fixtures-"));
    const outDir = mkdtempSync(join(tmpdir(), "daily-murdoku-build-"));
    process.on("exit", () => {
      rmSync(fixtureDir, { recursive: true, force: true });
      rmSync(outDir, { recursive: true, force: true });
    });
    for (const name of GOLDEN_NAMES) copyGolden(fixtureDir, name);
    for (const [index, { puzzle, solution }] of INVALID.entries()) copyGolden(fixtureDir, "feest-6x6", `kapot-${index}`, { puzzle, solution });
    scriptProduction = runBuildScriptAsync(undefined, outDir, ["--fixtures", fixtureDir]).then((run) => ({ outDir, fixtureDir, run }));
  }
  return scriptProduction;
}

test("UI-BUILD: node dist/build-site.js bouwt met VERCEL_ENV=preview een preview-build en zonder VERCEL_ENV een productiebuild, in de map van --out", async () => {
  const { outDir: previewDir } = previewBuildByScript();
  assert.deepEqual(pagesIn(previewDir), ["gemiddeld/index.html", "index.html", RULES_PAGE_PATH, ...[...GOLDEN_NAMES, ...TEST_SEEDS.map(testSeedName)].sort().map(page)]);
  assert.ok(modulesIn(previewDir).includes("ui/play.js"), "de preview-build van het script heeft geen browsercode");

  const { outDir, run: production } = await productionBuildByScript();
  assert.equal(production.status, 0, production.stderr);
  assert.deepEqual(filesIn(outDir), [...FONT_FILES, "gemiddeld/index.html", "index.html", ...DAILY_MODULE_FILES, RULES_PAGE_PATH]);
  assert.equal(withoutDailyData(read(outDir, "index.html")), renderPage());
  // G-4: een productiebuild genereert geen testpuzzel, dus logt hij ook geen testseed.
  assert.doesNotMatch(production.stdout, /Testseed|preview:|snapshot:/);
  // UI-DAILY: hij maakt wel de puzzels van de dag, en logt per datum de poging en de duur.
  assertDailyLog(production.stdout, dailyDatesOn(read(outDir, "index.html")));
});

/**
 * UI-DAILY: de buildlog van het script heeft per puzzel van de dag, in de volgorde van `dates` en
 * eerst alle makkelijke, dan alle gemiddelde (besluit V86), een regel met de datum, de seed, de poging en de tijd in milliseconden. `dates` zijn de 30
 * opeenvolgende datums op de startpagina van die build.
 */
function assertDailyLog(stdout: string, dates: readonly string[]): void {
  assert.equal(dates.length, 30);
  for (const [index, date] of dates.entries()) {
    const next = new Date(`${dates[0]}T12:00:00Z`);
    next.setUTCDate(next.getUTCDate() + index);
    assert.equal(date, next.toISOString().slice(0, 10), "de datums volgen elkaar niet op");
  }
  const logged = stdout.split("\n").filter((line) => line.startsWith("Puzzel van de dag "));
  assert.equal(logged.length, 60, stdout);
  for (const [index, line] of logged.entries()) {
    const date = dates[index % 30] ?? "";
    assert.match(line, new RegExp(`^Puzzel van de dag ${date} "daily-murdoku:${index < 30 ? "" : "gemiddeld:"}${date}": poging [1-9]\\d*, \\d+ ms$`));
  }
}

test("ALG: node dist/build-site.js logt in een preview-build per puzzel van de dag de datum, de seed, de poging en de tijd in milliseconden (UI-DAILY)", () => {
  const { outDir, stdout } = previewBuildByScript();
  assertDailyLog(stdout, dailyDatesOn(read(outDir, "index.html")));
});

test('G-1: node dist/build-site.js maakt met VERCEL_ENV=preview voor elke makkelijke testseed de pagina van generate(seed, "makkelijk"), met de seed als titel, en logt per testseed de poging en de tijd in milliseconden (UI-PREVIEW, UI-HEAD, UI-INDEX)', () => {
  const { outDir, stdout } = previewBuildByScript();
  const seedPage = (seed: string): string => page(testSeedName(seed));
  assert.equal(seedPage("preview:1"), "testpuzzels/preview-1.html");

  // Na de graadkiezer (UI-LEVEL) en de link naar de spelregels de lijst: eerst de golden fixtures, dan de testseeds, elk met een link naar zijn pagina.
  const index = read(outDir, "index.html");
  assert.deepEqual(
    [...index.matchAll(/<a href="([^"]*)"[^>]*>([^<]*)<\/a>/g)].map((match) => [match[1], match[2]]),
    [["./", "Makkelijk"], ["gemiddeld/", "Gemiddeld"], ["spelregels/", "Spelregels"], ...GOLDEN_NAMES.map((name) => [page(name), name]), ...TEST_SEEDS.map((seed) => [seedPage(seed), seed])],
  );
  assert.doesNotMatch(index, /Geen puzzel/);

  const logged = stdout.split("\n").filter((line) => line.startsWith("Testseed "));
  assert.equal(logged.length, TEST_SEEDS.length, stdout);
  assert.equal(TEST_SEEDS.length, 23);
  for (const [position, seed] of [...SNAPSHOT_SEEDS, ...PREVIEW_SEEDS].entries()) {
    // De echte generator, nog een keer: dezelfde seed geeft dezelfde puzzel (G-1).
    const { puzzle, solution, attempt } = generate(seed, "makkelijk");
    const html = read(outDir, seedPage(seed));
    assert.equal(html, renderPuzzlePage(seed, puzzle, solution), seed);
    assert.ok(html.includes(`<script type="application/json" id="puzzle-data">${serializePuzzle(puzzle)}</script>`), seed);
    assert.ok(html.includes(`<script type="application/json" id="solution-data">${serializeSolution(solution)}</script>`), seed);
    assert.ok(html.includes(`<h1 class="puzzle-title">${seed}</h1>`), seed);
    // Uit generate(seed, "makkelijk") en dus door de publicatiepoort: makkelijk en 6 × 6 (G-3).
    assert.ok(html.includes('<span class="puzzle-difficulty">Makkelijk</span>') && html.includes('<span class="puzzle-size">6 × 6</span>'), seed);

    const line = logged[position] ?? "";
    const match = /^Testseed "([^"]*)": poging (\d+), (\d+) ms$/.exec(line);
    assert.ok(match !== null, `onverwachte regel voor ${seed}: ${line}`);
    assert.equal(match[1], seed);
    assert.equal(Number(match[2]), attempt, seed);
  }
});

// Dat de build voor deze seeds precies generate(seed, "gemiddeld") aanroept, bewijst
// site-builder-gegenereerd.test.ts. De echte generator draait hier niet nog een keer: dat kost bij
// de tien gemiddelde seeds in CI ongeveer twee minuten. De snapshottest hieronder vergelijkt
// "preview:gemiddeld:1" wel bytegelijk.
test('UI-HEAD: node dist/build-site.js maakt met VERCEL_ENV=preview voor "preview:gemiddeld:1" tot en met "preview:gemiddeld:10" een pagina met een gemiddelde puzzel van 6 × 6, met de seed als titel en de graad "Gemiddeld", en logt per seed de poging en de tijd (UI-PREVIEW, besluit V86)', () => {
  const { outDir, stdout } = previewBuildByScript();
  const logged = stdout.split("\n").filter((line) => line.startsWith("Testseed ")).slice(-MEDIUM_PREVIEW_SEEDS.length);
  assert.equal(MEDIUM_PREVIEW_SEEDS.length, 10);
  const puzzles = new Set<string>();
  for (const [position, seed] of MEDIUM_PREVIEW_SEEDS.entries()) {
    const html = read(outDir, page(testSeedName(seed)));
    const data = (id: string): string => new RegExp(`<script type="application/json" id="${id}">([\\s\\S]*?)</script>`).exec(html)?.[1] ?? assert.fail(`${seed}: geen ${id}`);
    const puzzle = parsePuzzle(data("puzzle-data"));
    const solution = parseSolution(data("solution-data"));
    assert.ok(puzzle.ok && solution.ok, seed);
    assert.equal(puzzle.value.difficulty, "gemiddeld", seed);
    assert.equal(html, renderPuzzlePage(seed, puzzle.value, solution.value), seed);
    assert.ok(html.includes(`<h1 class="puzzle-title">${seed}</h1>`), seed);
    assert.ok(html.includes('<span class="puzzle-difficulty">Gemiddeld</span>') && html.includes('<span class="puzzle-size">6 × 6</span>'), seed);
    assert.match(logged[position] ?? "", new RegExp(`^Testseed "${seed}": poging [1-9]\\d*, \\d+ ms$`));
    puzzles.add(data("puzzle-data"));
  }
  assert.equal(puzzles.size, MEDIUM_PREVIEW_SEEDS.length, "twee gemiddelde testseeds geven dezelfde puzzel");
});

/** De puzzel en de oplossing op de pagina van een testseed in de preview-build van het script. */
function testPuzzleOf(seed: string): { puzzle: Puzzle; solution: Solution } {
  const html = read(previewBuildByScript().outDir, page(testSeedName(seed)));
  const data = (id: string): string => new RegExp(`<script type="application/json" id="${id}">([\\s\\S]*?)</script>`).exec(html)?.[1] ?? assert.fail(`${seed}: geen ${id}`);
  const puzzle = parsePuzzle(data("puzzle-data"));
  const solution = parseSolution(data("solution-data"));
  assert.ok(puzzle.ok && solution.ok, seed);
  return { puzzle: puzzle.value, solution: solution.value };
}

test('UI-PREVIEW: in de preview-build van het script is de oplossing op de pagina van elke gegenereerde testpuzzel, ook van "preview:gemiddeld:1" tot en met "preview:gemiddeld:10", een oplossing van de puzzel op diezelfde pagina: de controle van het speelscherm meldt "Opgelost." (G-4, UI-CHECK, besluit V86)', () => {
  for (const seed of TEST_SEEDS) {
    const { puzzle, solution } = testPuzzleOf(seed);
    const placements = new Map(Object.entries(solution.placements));
    assert.equal(placements.size, puzzle.size, seed);
    const result = checkPlacement(puzzle, placements);
    assert.equal(result.solved, true, `${seed}: ${result.message}`);
    assert.match(result.message, /^Opgelost\. /, seed);
  }
});

/*
 * UI-HINT: de keuze van de hint op elke gegenereerde testpuzzel die niet in de repo staat. De
 * puzzels uit de repo hebben dezelfde vergelijkingen in src/ui/hint-choice.test.ts. Ze staan hier
 * omdat deze build de puzzels al maakt: ze in dat bestand nog eens maken kostte in CI bijna twee
 * minuten.
 */
let hintSubjects: Subject[] | undefined;
function generatedSubjects(): readonly Subject[] {
  const stored: readonly string[] = [...SNAPSHOT_SEEDS, ...MEDIUM_SNAPSHOT_SEEDS];
  hintSubjects ??= TEST_SEEDS.filter((seed) => !stored.includes(seed)).map((seed) => {
    const { puzzle, solution } = testPuzzleOf(seed);
    return subjectOf(seed, puzzle, solution.placements);
  });
  // V-LOGIC: een gepubliceerde puzzel is op te lossen, dus telt elke testpuzzel mee.
  assert.ok(hintSubjects.length >= 19 && hintSubjects.every(({ solved }) => solved), `${hintSubjects.length} puzzels`);
  return hintSubjects;
}

test("UI-HINT: op elke gegenereerde testpuzzel is de keuze van de hint die van de definitie: soort, clues, persoon, cellen en vorige hints gelijk aan het orakel, met een leeg bord en met willekeurige foutloze borden (keuze 4 en 5, gelijke stand)", () => {
  const seen = compareChoices(generatedSubjects());
  assert.ok(seen.place >= 70 && seen.narrow >= 35, JSON.stringify(seen));
});

test("UI-HINT: op elke gegenereerde testpuzzel is ook in een reeks met vorige hints elke hint die van het orakel (keuze, reeks)", () => {
  const seen = compareSeries(generatedSubjects());
  assert.ok(seen.needed >= 15 && seen.notNeeded >= 15, JSON.stringify(seen));
});

test("UI-HINT: op elke gegenereerde testpuzzel is een hint altijd waar en noemt hij hoogstens 2 clues bij makkelijk en 3 bij gemiddeld; een goed bord geeft nooit een fouthint; de reeks eindigt met iedereen op zijn cel (L-9, D-3, D-6)", () => {
  assert.deepEqual(checkTrue(generatedSubjects()), { makkelijk: 2, gemiddeld: 3, moeilijk: 0 });
});

test("UI-RULES: in de preview-build van het script wijst de link Spelregels van elke testpuzzelpagina, golden fixture of gegenereerd, naar de pagina met de spelregels in de build", () => {
  const { outDir } = previewBuildByScript();
  const puzzlePages = pagesIn(outDir).filter((file) => file.startsWith("testpuzzels/"));
  assert.equal(puzzlePages.length, GOLDEN_NAMES.length + TEST_SEEDS.length);
  for (const file of puzzlePages) assert.equal(rulesLinkTarget(outDir, file), RULES_PAGE_PATH, file);
  assert.equal(read(outDir, RULES_PAGE_PATH), renderRulesPage());
});

const SNAPSHOT_DIR = fileURLToPath(new URL("../src/fixtures/snapshots/", import.meta.url));

test("G-1: de pagina van een snapshotseed in de preview-build toont bytegelijk de puzzel en de oplossing van de vaste snapshot van de generatortests (UI-PREVIEW, §7 Determinisme)", () => {
  const { outDir } = previewBuildByScript();
  assert.ok(SNAPSHOT_SEEDS.length >= 3);
  assert.ok(MEDIUM_SNAPSHOT_SEEDS.length >= 1);
  for (const seed of [...SNAPSHOT_SEEDS, ...MEDIUM_SNAPSHOT_SEEDS]) {
    const html = read(outDir, page(testSeedName(seed)));
    for (const [id, suffix] of [["puzzle-data", ".puzzle.json"], ["solution-data", ".solution.json"]] as const) {
      const snapshot = readFileSync(join(SNAPSHOT_DIR, `${snapshotName(seed)}${suffix}`), "utf8").trimEnd();
      assert.ok(html.includes(`<script type="application/json" id="${id}">${snapshot.replaceAll("<", "\\u003c")}</script>`), `${seed}: ${id}`);
    }
  }
});

test('G-4: geen bestand van een preview-build, ook de browsercode niet, bevat een seed van de puzzel van de dag ("daily-murdoku:" met een datum), en geen bestandsnaam bevat een dubbele punt (G-2, besluit V65)', () => {
  const { outDir } = previewBuildByScript();
  for (const file of filesIn(outDir)) {
    assert.ok(!file.includes(":"), file);
    assert.doesNotMatch(read(outDir, file), /daily-murdoku:\s*\d{4}-\d{2}-\d{2}/, file);
  }
});

test("UI-BUILD: de browsercode van een preview-build kent de testseeds, de generator en de afkeuring van G-3 niet: die blijven in de build (G-4)", () => {
  const { outDir } = previewBuildByScript();
  const modules = filesIn(outDir).filter((file) => file.startsWith("js/"));
  assert.ok(modules.length > 0);
  for (const file of modules) {
    assert.doesNotMatch(read(outDir, file), /preview:\d|preview:gemiddeld|snapshot:\d|PublicationError|generateTestPuzzle|TEST_SEEDS/, file);
  }
});

test("G-8: het dossier op de pagina van een testseed toont eerst het slachtoffer en dan de verdachten op naam, gesorteerd op UTF-16-code-eenheden (UI-DOSSIER)", () => {
  const { outDir } = previewBuildByScript();
  for (const seed of TEST_SEEDS) {
    const html = read(outDir, page(testSeedName(seed)));
    const cards = [...html.matchAll(/<li class="person-card" data-person="([^"]*)">[\s\S]*?<span class="person-role">([^<]*)<\/span>/g)];
    assert.equal(cards.length, 6, seed);
    assert.deepEqual(cards.map((card) => card[2]), ["Slachtoffer", ...Array(5).fill("Verdachte")], seed);
    const suspects = cards.slice(1).map((card) => card[1] ?? "");
    assert.deepEqual(suspects, [...suspects].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0)), seed);
  }
});

test("ALG: node dist/build-site.js weigert een optie die het niet kent, en bouwt dan niets", (t) => {
  const outDir = tempDir(t);
  const run = spawnSync(process.execPath, [BUILD_SCRIPT, "--out", outDir, "--uit", outDir], { encoding: "utf8", timeout: 60_000 });
  assert.notEqual(run.status, 0);
  assert.deepEqual(filesIn(outDir), []);
});

test("UI-PREVIEW: een productiebuild in een map waar een preview-build stond, laat geen pagina van een testpuzzel achter", async (t) => {
  const outDir = tempDir(t);
  await buildSite({ vercelEnv: "preview", outDir, fixtureDir: GOLDEN_DIR });
  assert.ok(filesIn(outDir).length > 1);
  await buildSite({ vercelEnv: "production", outDir, fixtureDir: GOLDEN_DIR });
  assert.deepEqual(filesIn(outDir), [...FONT_FILES, "gemiddeld/index.html", "index.html", ...DAILY_MODULE_FILES, RULES_PAGE_PATH]);
  assert.equal(withoutDailyData(read(outDir, "index.html")), renderPage());
});

test("UI-PREVIEW: een preview-build na het verwijderen van een fixture laat de pagina van die fixture niet achter", async (t) => {
  const fixtureDir = goldenCopy(t);
  copyGolden(fixtureDir, "tuinhuis-4x4", "tijdelijk");
  const outDir = tempDir(t);
  await buildSite({ vercelEnv: "preview", outDir, fixtureDir });
  assert.ok(existsSync(join(outDir, page("tijdelijk"))));
  rmSync(join(fixtureDir, "tijdelijk.puzzle.json"));
  await buildSite({ vercelEnv: "preview", outDir, fixtureDir });
  assert.deepEqual(pagesIn(outDir), ["gemiddeld/index.html", "index.html", RULES_PAGE_PATH, ...GOLDEN_NAMES.map(page)]);
});

test("ALG: de build laat andere bestanden in de uitvoermap staan en maakt de map aan als ze er niet is", async (t) => {
  const base = tempDir(t);
  const outDir = join(base, "nog", "niet");
  await buildSite({ vercelEnv: "preview", outDir, fixtureDir: GOLDEN_DIR });
  assert.ok(existsSync(join(outDir, "index.html")));
  // Een eigen map, en een eigen bestand in de map met fonts die de build zelf vult (UI-FONTS).
  mkdirSync(join(outDir, "eigen"));
  writeFileSync(join(outDir, "eigen", "bestand.txt"), "eigen");
  writeFileSync(join(outDir, FONT_DIR, "eigen.woff2"), "font");
  await buildSite({ vercelEnv: "production", outDir, fixtureDir: GOLDEN_DIR });
  assert.deepEqual(filesIn(outDir), ["eigen/bestand.txt", `${FONT_DIR}/eigen.woff2`, ...FONT_FILES, "gemiddeld/index.html", "index.html", ...DAILY_MODULE_FILES, RULES_PAGE_PATH].sort());
});

test("ALG: de build wijzigt de fixturemap niet", async (t) => {
  const fixtureDir = goldenCopy(t);
  const before = filesIn(fixtureDir).map((file) => [file, read(fixtureDir, file)]);
  await buildSite({ vercelEnv: "preview", outDir: tempDir(t), fixtureDir });
  assert.deepEqual(filesIn(fixtureDir).map((file) => [file, read(fixtureDir, file)]), before);
});

// --- De browsercode: ES-modules uit dist/ in js/ ------------------------------------------

/** De map met de gebouwde modules: de tests draaien zelf uit dist/. */
const DIST_DIR = fileURLToPath(new URL("./", import.meta.url));
const ENTRY = "ui/play.js";
const DAILY = "ui/daily.js";

/** Elke import-specifier in de tekst van een module: `from "x"`, `import "x"` en `import("x")`. */
function importSpecifiers(source: string): string[] {
  const patterns = [/\bfrom\s*["']([^"']+)["']/g, /\bimport\s*["']([^"']+)["']/g, /\bimport\s*\(\s*["']([^"']+)["']/g];
  return patterns.flatMap((pattern) => [...source.matchAll(pattern)].map((match) => match[1] ?? ""));
}

/** Waar een relatieve import van `file` naar wijst, als pad vanaf de map met modules. */
function importedFile(file: string, specifier: string): string {
  return posix.normalize(posix.join(posix.dirname(file), specifier));
}

/** Zet de bestanden van een module-map neer, voor een proef met `browserModules`. */
function writeModules(dir: string, sources: Record<string, string>): void {
  for (const [file, source] of Object.entries(sources)) {
    mkdirSync(join(dir, posix.dirname(file)), { recursive: true });
    writeFileSync(join(dir, file), source);
  }
}

/** Vanaf `entries` de imports volgen, in de bestanden van de build zelf: de bereikbare modules, als pad vanaf js/. */
function reachableIn(outDir: string, entries: readonly string[]): string[] {
  const modules = modulesIn(outDir);
  const reachable = new Set<string>();
  const queue = [...entries];
  for (let file = queue.pop(); file !== undefined; file = queue.pop()) {
    if (reachable.has(file)) continue;
    assert.ok(modules.includes(file), `${file} wordt geïmporteerd maar staat niet in de build`);
    reachable.add(file);
    for (const specifier of importSpecifiers(read(outDir, `js/${file}`))) {
      assert.match(specifier, /^\.\.?\//, `${file} importeert ${specifier}: geen relatief pad`);
      queue.push(importedFile(file, specifier));
    }
  }
  return [...reachable].sort();
}

test("ALG: een preview-build bevat de entrypunten van de browsercode, van de testpuzzels en van de startpagina, en elke module die ze importeren, en geen andere", async (t) => {
  const outDir = tempDir(t);
  await buildSite({ vercelEnv: "preview", outDir, fixtureDir: GOLDEN_DIR });
  const modules = modulesIn(outDir);
  for (const entry of [ENTRY, DAILY]) assert.ok(modules.includes(entry), `het entrypunt ${entry} ontbreekt`);
  assert.deepEqual(reachableIn(outDir, [ENTRY, DAILY]), modules);
  // De speltoestand, het bord, het dossier en het puzzelformaat horen erbij.
  for (const expected of ["ui/play-state.js", "ui/board.js", "ui/dossier.js", "model/puzzle.js", "model/solution.js"]) {
    assert.ok(modules.includes(expected), `${expected} ontbreekt in de build`);
  }
});

for (const vercelEnv of ["preview", "production"]) {
  test(`G-4: in een ${vercelEnv === "preview" ? "preview-build" : "productiebuild"} importeert geen module van de startpagina, direct of indirect, de browsercode van een testpuzzel of iets uit verifier/, generator/ of publish/; de solver wel, voor de hint (UI-DAILY, UI-PREVIEW, UI-HINT, besluit V84)`, async (t) => {
    const outDir = tempDir(t);
    await buildSite({ vercelEnv, outDir, fixtureDir: GOLDEN_DIR });
    const html = read(outDir, "index.html");
    const sources = [...html.matchAll(/<script type="module" src="([^"]*)"><\/script>/g)].map((match) => match[1] ?? "");
    assert.deepEqual(sources, [`js/${DAILY}`]);
    const reachable = reachableIn(outDir, [DAILY]);
    assert.ok(reachable.length >= 10 && reachable.includes("ui/play-session.js") && reachable.includes("ui/check-placement.js"), "te weinig modules: de proef bewijst niets");
    assert.ok(!reachable.includes(ENTRY), "de startpagina laadt de browsercode van een testpuzzel");
    for (const file of reachable) assert.doesNotMatch(file, /^(verifier|generator|publish)\//, file);
    // UI-HINT: de browser maakt de hint met de denkstappen van de solver (G-4, besluit V84). De
    // solver controleert R-PLACE met model/solution.js (S-2): dat is code van het formaat, geen
    // oplossing. Dat de pagina geen oplossing bevat, bewijzen de G-4-tests van de HTML.
    assert.ok(reachable.includes("solver/solve.js"), "de startpagina laadt de solver niet");
    // Een productiebuild heeft alleen de browsercode van de startpagina.
    if (vercelEnv === "production") assert.deepEqual(modulesIn(outDir), reachable);
  });
}

test("ALG: de modulegraaf vanaf het browser-entrypunt bevat geen node:-import en geen bestand uit src/verifier/, src/generator/ of src/publish/: alleen src/ui/, src/model/, de clue-predicaten en de solver (G-4, besluit V84)", async (t) => {
  const outDir = tempDir(t);
  await buildSite({ vercelEnv: "preview", outDir, fixtureDir: GOLDEN_DIR });
  const modules = modulesIn(outDir);
  assert.ok(modules.length >= 5, "te weinig modules: de proef bewijst niets");
  for (const file of modules) {
    assert.doesNotMatch(file, /^(verifier|generator|publish)\//, `${file} hoort niet in de browser`);
    // De clue-predicaten horen erbij: de browser controleert er een plaatsing mee (G-4, besluit V38).
    // De solver ook: de browser maakt er een hint mee (UI-HINT, G-4, besluit V84).
    assert.match(file, /^(ui|ui\/furniture|model|clues|solver)\/[\w-]+\.js$/, `${file} komt niet uit src/ui/, src/model/, src/clues/ of src/solver/`);
    assert.doesNotMatch(file, /\.test\.js$/);
    for (const specifier of importSpecifiers(read(outDir, `js/${file}`))) {
      assert.ok(!specifier.startsWith("node:"), `${file} importeert ${specifier}`);
      assert.match(specifier, /^\.\.?\/[\w./-]+\.js$/, `${file} importeert ${specifier}: geen module van de site`);
      assert.doesNotMatch(importedFile(file, specifier), /^(\.\.|verifier|generator|publish)\//, `${file} importeert ${specifier}`);
    }
  }
});

test("ALG: elke module in de build is de gebouwde module uit dist/, zonder de verwijzing naar een sourcemap die er niet is", async (t) => {
  const outDir = tempDir(t);
  await buildSite({ vercelEnv: "preview", outDir, fixtureDir: GOLDEN_DIR });
  for (const file of modulesIn(outDir)) {
    const built = read(DIST_DIR, file);
    const shipped = read(outDir, `js/${file}`);
    assert.doesNotMatch(shipped, /sourceMappingURL/, file);
    assert.equal(shipped, built.replace(/\n\/\/# sourceMappingURL=.*\n?$/, "\n"), file);
  }
  assert.deepEqual(filesIn(outDir).filter((file) => file.endsWith(".map") || file.endsWith(".d.ts") || file.endsWith(".ts")), []);
});

test("ALG: de pagina van een testpuzzel verwijst naar het entrypunt met een adres dat vanaf die pagina in de build uitkomt", async (t) => {
  const outDir = tempDir(t);
  await buildSite({ vercelEnv: "preview", outDir, fixtureDir: GOLDEN_DIR });
  for (const name of GOLDEN_NAMES) {
    const sources = [...read(outDir, page(name)).matchAll(/<script type="module" src="([^"]*)"><\/script>/g)].map((match) => match[1] ?? "");
    assert.equal(sources.length, 1, name);
    const file = posix.normalize(posix.join(posix.dirname(page(name)), sources[0] ?? ""));
    assert.equal(file, `js/${ENTRY}`);
    assert.ok(existsSync(join(outDir, file)), `${file} staat niet in de build`);
  }
});

test("G-4: een productiebuild bevat alleen de browsercode van de startpagina, zonder die van een testpuzzel, ook in een map waar een preview-build stond (UI-DAILY)", async (t) => {
  const outDir = tempDir(t);
  const fresh = await buildSite({ vercelEnv: "production", outDir, fixtureDir: GOLDEN_DIR });
  assert.deepEqual([...fresh.files].sort(), [...FONT_FILES, "gemiddeld/index.html", "index.html", ...DAILY_MODULE_FILES, RULES_PAGE_PATH]);
  assert.ok(!existsSync(join(outDir, "js", ENTRY)));
  // UI-HINT: de solver staat erin, voor de hint (G-4, besluit V84).
  assert.ok(existsSync(join(outDir, "js", "solver", "solve.js")));

  await buildSite({ vercelEnv: "preview", outDir, fixtureDir: GOLDEN_DIR });
  assert.ok(existsSync(join(outDir, "js", ENTRY)));
  await buildSite({ vercelEnv: "production", outDir, fixtureDir: GOLDEN_DIR });
  assert.ok(!existsSync(join(outDir, "js", ENTRY)));
  assert.deepEqual(filesIn(outDir), [...FONT_FILES, "gemiddeld/index.html", "index.html", ...DAILY_MODULE_FILES, RULES_PAGE_PATH]);
});

test("UI-HINT: een productiebuild zet geen stappenlog, oplossing of plaatsing op de startpagina: de browser berekent de hint zelf (G-4, besluit V84)", async (t) => {
  const outDir = tempDir(t);
  await buildSite({ vercelEnv: "production", outDir, fixtureDir: GOLDEN_DIR });
  const html = read(outDir, "index.html");
  assert.match(html, /id="daily-puzzles"/);
  assert.doesNotMatch(html, /struck|"steps"|"kind":|placements|solution-data|candidates/);
});

test("ALG: een preview-build laat geen module van een eerdere build achter", async (t) => {
  const outDir = tempDir(t);
  mkdirSync(join(outDir, "js", "verifier"), { recursive: true });
  writeFileSync(join(outDir, "js", "verifier", "oud.js"), "export {};\n");
  await buildSite({ vercelEnv: "preview", outDir, fixtureDir: GOLDEN_DIR });
  assert.ok(!existsSync(join(outDir, "js", "verifier")));
  assert.ok(existsSync(join(outDir, "js", ENTRY)));
});

test("ALG: browserModules volgt import, export-from en import zonder naam, ook over meer regels, en slaat over wat niet bereikbaar is", async (t) => {
  const dir = tempDir(t);
  writeModules(dir, {
    "ui/play.js": 'import { a } from "./a.js";\nimport {\n  b,\n  c,\n} from "../model/b.js";\nimport "./side.js";\nexport const text = "geen import from \\"./nep.js\\"";\n//# sourceMappingURL=play.js.map\n',
    "ui/a.js": 'export { d } from "../model/d.js";\nexport const a = 1;\n',
    "ui/side.js": "export {};\n",
    "model/b.js": 'import { d } from "./d.js";\nexport const b = d;\nexport const c = d;\n',
    "model/d.js": "export const d = 1;\n",
    "model/unused.js": 'import { readFileSync } from "node:fs";\n',
    "verifier/verify.js": "export {};\n",
  });
  const modules = await browserModules(dir, "ui/play.js");
  assert.deepEqual([...modules.keys()].sort(), ["model/b.js", "model/d.js", "ui/a.js", "ui/play.js", "ui/side.js"]);
  assert.equal(modules.get("ui/a.js"), 'export { d } from "../model/d.js";\nexport const a = 1;\n');
  // De verwijzing naar de sourcemap gaat niet mee: de map komt niet in de build.
  assert.doesNotMatch(modules.get("ui/play.js") ?? "", /sourceMappingURL/);
});

const BAD_GRAPHS: Array<[what: string, sources: Record<string, string>, message: RegExp]> = [
  ["een node:-module importeert", { "ui/play.js": 'import { readFileSync } from "node:fs";\n' }, /node:fs/],
  ["indirect een node:-module importeert", { "ui/play.js": 'import "./a.js";\n', "ui/a.js": 'import { join } from "node:path";\n' }, /node:path in ui\/a\.js/],
  ["een pakket importeert", { "ui/play.js": 'import fc from "fast-check";\n' }, /fast-check/],
  ["een module met import() laadt", { "ui/play.js": 'const later = await import("./a.js");\n', "ui/a.js": "export {};\n" }, /import\(/],
  ["een module buiten de map importeert", { "ui/play.js": 'import "../../buiten.js";\n' }, /buiten/],
  ["een module importeert die er niet is", { "ui/play.js": 'import "./weg.js";\n' }, /ui\/weg\.js/],
  ["uit src/verifier/ importeert", { "ui/play.js": 'import "../verifier/verify.js";\n', "verifier/verify.js": "export {};\n" }, /verifier\/verify\.js/],
  ["uit src/generator/ importeert", { "ui/play.js": 'import "../generator/gen.js";\n', "generator/gen.js": "export {};\n" }, /generator\/gen\.js/],
  ["indirect uit src/publish/ importeert", { "ui/play.js": 'import "../model/a.js";\n', "model/a.js": 'export * from "../publish/generate.js";\n', "publish/generate.js": "export {};\n" }, /publish\/generate\.js/],
];

for (const [what, sources, message] of BAD_GRAPHS) {
  test(`ALG: browserModules weigert browsercode die ${what}`, async (t) => {
    const dir = tempDir(t);
    writeModules(dir, sources);
    await assert.rejects(browserModules(dir, "ui/play.js"), message);
  });
}

test("ALG: browserModules neemt een module uit src/solver/ mee: de browser maakt er de hint mee (UI-HINT, G-4, besluit V84)", async (t) => {
  const dir = tempDir(t);
  writeModules(dir, { "ui/play.js": 'import "../solver/solve.js";\n', "solver/solve.js": 'export * from "../model/a.js";\n', "model/a.js": "export {};\n" });
  const modules = await browserModules(dir, "ui/play.js");
  assert.deepEqual([...modules.keys()].sort(), ["model/a.js", "solver/solve.js", "ui/play.js"]);
  // Wat de solver uit de verifier of de generator zou halen, blijft geweigerd.
  writeModules(dir, { "solver/solve.js": 'import "../verifier/verify.js";\n', "verifier/verify.js": "export {};\n" });
  await assert.rejects(browserModules(dir, "ui/play.js"), /verifier\/verify\.js/);
});

test("UI-DAILY: node dist/build-site.js begint het venster van de puzzels van de dag bij de Amsterdamse datum van nu: het script geeft het moment van de build mee (G-2)", () => {
  const amsterdam = (ms: number): string => new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Amsterdam" }).format(new Date(ms));
  const before = Date.now();
  const { outDir } = previewBuildByScript();
  const after = Date.now();
  // De gedeelde build is eerder gemaakt dan `before`: hij mag niet ouder zijn dan deze testrun.
  const first = dailyDatesOn(read(outDir, "index.html"))[0] ?? "";
  const startedAfter = amsterdam(performance.timeOrigin + 0);
  assert.ok(first >= startedAfter && first <= amsterdam(after), `${first} valt buiten ${startedAfter} tot ${amsterdam(after)} (voor ${amsterdam(before)})`);
});
