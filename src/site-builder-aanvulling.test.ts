import { test, type TestContext } from "node:test";
import assert from "node:assert/strict";
import { copyFileSync, existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { RULES_PAGE_PATH, renderRulesPage } from "./rules-page.js";
import { DAILY_ENTRY, renderPage } from "./site.js";
import { browserModules, buildSite as buildSiteWithTestSeeds, type BuildOptions, type BuildResult } from "./site-builder.js";
import { FONT_DIR, FONTS } from "./ui/fonts.js";
import type { Generate } from "./generated-test-puzzles.js";
import { parsePuzzle } from "./model/puzzle.js";

/*
 * Aanvulling op src/site-builder.test.ts voor story F2c (UI-BUILD, UI-PREVIEW, UI-INDEX,
 * UI-HEAD, G-4, V-DIFFICULTY): de eis dat een productiebuild niets van een testpuzzel bevat,
 * bewezen over alle bestanden en alle waarden van VERCEL_ENV; de pagina's van alle golden
 * fixtures uit de map zelf; moeilijke titels end-to-end; verborgen fouten in een fixture.
 * Alle bouwsels staan in tijdelijke mappen: src/fixtures/golden/ en public/ blijven ongemoeid.
 */
const GOLDEN_DIR = fileURLToPath(new URL("../src/fixtures/golden/", import.meta.url));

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

/** Het buildmoment van de tests: het venster van de puzzels van de dag hangt er niet van af (UI-DAILY). */
const MOMENT = new Date("2026-12-21T10:00:00Z");

/**
 * De puzzel die de vervangende `generate` voor elke dagseed teruggeeft (UI-DAILY): landhuis-6x6,
 * met een oplossing die in deze tests niet wordt gelezen.
 */
const DAILY_PUZZLE_RESULT = parsePuzzle(readFileSync(join(GOLDEN_DIR, "landhuis-6x6.puzzle.json"), "utf8"));
if (!DAILY_PUZZLE_RESULT.ok) throw new Error("landhuis-6x6 is niet in te lezen");
const DAILY_PUZZLE = DAILY_PUZZLE_RESULT.value;
const dailyStub: Generate = (seed) => {
  assert.ok(seed.startsWith("daily-murdoku:"), `onverwachte seed ${seed}`);
  return { puzzle: DAILY_PUZZLE, solution: { formatVersion: 1, placements: {} }, attempt: 1, rejected: [] };
};

/**
 * De build zonder gegenereerde testpuzzels (`testSeeds: []`) en met een vervangende `generate`
 * voor de puzzels van de dag (`dailyStub`). De tests in dit bestand gaan over de golden
 * fixtures; de generator kost ongeveer een seconde per seed. De gegenereerde testpuzzels
 * (besluit V58) hebben hun eigen tests in src/site-builder-gegenereerd.test.ts, de puzzels van
 * de dag in src/site-builder-dagpuzzels.test.ts.
 */
function buildSite(options: Omit<BuildOptions, "testSeeds" | "generate" | "now">): Promise<BuildResult> {
  return buildSiteWithTestSeeds({ ...options, testSeeds: [], generate: dailyStub, now: MOMENT });
}

/** De regel met de puzzels van de dag op de startpagina (UI-DAILY). */
const DAILY_LINE = /\n *<script type="application\/json" id="daily-puzzles">[\s\S]*?<\/script>(?=\n)/g;

/**
 * Een bestand van de build, en bij de startpagina en de pagina van de gemiddelde puzzel zonder de regel met de puzzels van de dag
 * (UI-DAILY): die komen uit `generate` met een dagseed, niet uit een testpuzzel, en noemen
 * namen uit dezelfde lijsten als de golden fixtures (R-NAME-2). Faalt als zo'n pagina die
 * regel niet precies één keer heeft.
 */
function readWithoutDaily(dir: string, file: string): string {
  const content = readFileSync(join(dir, file), "utf8");
  if (file !== "index.html" && file !== "gemiddeld/index.html") return content;
  assert.equal(content.match(DAILY_LINE)?.length, 1, "verwacht precies één regel met #daily-puzzles");
  return content.replace(DAILY_LINE, "");
}

/** De startpagina die een build met `dailyStub` op `MOMENT` schrijft. */
function expectedStartPage(): string {
  const dates = Array.from({ length: 30 }, (_, index) => new Date(Date.UTC(2026, 11, 21 + index)).toISOString().slice(0, 10));
  return renderPage(dates.map((date) => ({ date, puzzle: DAILY_PUZZLE })));
}

function tempDir(t: TestContext): string {
  const dir = mkdtempSync(join(tmpdir(), "daily-murdoku-aanvulling-"));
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

/** De pagina's van een build: alle bestanden behalve de browsercode onder js/ (story F3a) en de fonts (UI-FONTS). */
function pagesIn(dir: string): string[] {
  return filesIn(dir).filter((file) => !file.startsWith("js/") && !file.startsWith(`${FONT_DIR}/`));
}

const read = (dir: string, file: string): string => readFileSync(join(dir, file), "utf8");
const json = (dir: string, file: string): any => JSON.parse(read(dir, file));

/** De namen van de golden fixtures in de echte map, uit de bestandsnamen. */
const GOLDEN_NAMES = readdirSync(GOLDEN_DIR)
  .filter((file) => file.endsWith(".puzzle.json"))
  .map((file) => file.slice(0, -".puzzle.json".length))
  .sort();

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

function goldenCopy(t: TestContext): string {
  const dir = tempDir(t);
  for (const name of GOLDEN_NAMES) copyGolden(dir, name);
  return dir;
}

const unescapeHtml = (text: string): string =>
  text.replaceAll("&lt;", "<").replaceAll("&gt;", ">").replaceAll("&quot;", '"').replaceAll("&#39;", "'").replaceAll("&amp;", "&");

// --- UI-BUILD en G-4: een productiebuild bevat niets van een testpuzzel ------------------

const NOT_PREVIEW: Array<string | undefined> = [undefined, "", "production", "development", "Preview", "PREVIEW", " preview", "preview ", "previews", "prod", "preview\u0000"];

for (const vercelEnv of NOT_PREVIEW) {
  const shown = vercelEnv === undefined ? "niet gezet" : JSON.stringify(vercelEnv);
  test(`UI-BUILD: met VERCEL_ENV ${shown} bevat de build alleen de gewone startpagina en de spelregels: geen lijst, geen link behalve die van de graadkiezer en die naar de spelregels, geen pagina van een testpuzzel (UI-LEVEL, UI-RULES)`, async (t) => {
    const outDir = tempDir(t);
    const result = await buildSite({ vercelEnv, outDir, fixtureDir: GOLDEN_DIR });
    assert.equal(result.kind, "production");
    assert.deepEqual(filesIn(outDir), [...FONT_FILES, "gemiddeld/index.html", "index.html", ...DAILY_MODULE_FILES, RULES_PAGE_PATH]);
    // Story F6a: de startpagina van ervoor, met de puzzels van de dag erbij (UI-DAILY).
    assert.equal(read(outDir, "index.html"), expectedStartPage());
    assert.equal(readWithoutDaily(outDir, "index.html"), renderPage());
    const index = read(outDir, "index.html");
    assert.deepEqual([...index.matchAll(/<a\b[^>]*>[\s\S]*?<\/a>/gi)].map((match) => match[0]), [
      '<a href="./" aria-current="page">Makkelijk</a>',
      '<a href="gemiddeld/">Gemiddeld</a>',
      '<a href="spelregels/">Spelregels</a>',
    ]);
    assert.equal(index.match(/href=/gi)?.length, 3);
    assert.doesNotMatch(index, /<ul|<li/i);
    // UI-RULES: de spelregels zijn een vaste pagina, in elke build dezelfde.
    assert.equal(read(outDir, RULES_PAGE_PATH), renderRulesPage());
  });
}

test("G-4: een productiebuild bevat geen enkele naam, oplossing of knop van een testpuzzel, in geen bestand en in geen bestandsnaam", async (t) => {
  const outDir = tempDir(t);
  await buildSite({ vercelEnv: "production", outDir, fixtureDir: GOLDEN_DIR });
  // De vaste pagina's: de startpagina en de spelregels (UI-RULES). Ze hebben geen invoer, dus
  // wat erin staat komt niet uit een testpuzzel. De voorbeeldzinnen van de spelregels noemen
  // Anna en Bas, namen uit de namenlijst die ook in een golden fixture voorkomen. De puzzels
  // van de dag op de startpagina komen uit `generate` met een dagseed (UI-DAILY): hier de
  // vervangende, die landhuis-6x6 teruggeeft. Ze blijven buiten de vergelijking hieronder.
  // De browsercode van de startpagina (UI-DAILY) is vaste code uit dist/, net zo zonder invoer: ze
  // kent de namen- en kamerlijst (R-NAME-3) en het veld placements van een plaatsing. Ook die
  // blijft buiten de vergelijking; dat ze uit dist/ komt, bewijst src/site-builder.test.ts.
  const modules = DAILY_MODULE_FILES.map((file) => read(outDir, file)).join("\n");
  const baseline = renderPage() + renderRulesPage() + modules;
  assert.equal(read(outDir, "index.html"), expectedStartPage());
  assert.equal(readWithoutDaily(outDir, "index.html"), renderPage());
  assert.equal(read(outDir, RULES_PAGE_PATH), renderRulesPage());

  // Alles wat uit de golden fixtures komt, uit de bestanden van de fixtures zelf gelezen.
  const markers = new Set<string>(["Toon oplossing", "Begin opnieuw", "preview:", "placements", "formatVersion", "testpuzzels"]);
  for (const name of GOLDEN_NAMES) {
    markers.add(name);
    const puzzle = json(GOLDEN_DIR, `${name}.puzzle.json`);
    for (const person of puzzle.persons) markers.add(person.name);
    for (const room of puzzle.rooms) markers.add(room.name);
  }
  assert.ok(markers.size > 30, "te weinig markeringen: lezen de fixtures niet?");
  for (const marker of markers) {
    if (baseline.includes(marker)) continue;
    for (const file of filesIn(outDir)) {
      assert.ok(!file.includes(marker), `de bestandsnaam ${file} bevat ${JSON.stringify(marker)}`);
      assert.ok(!readWithoutDaily(outDir, file).includes(marker), `${file} bevat ${JSON.stringify(marker)}`);
    }
  }
});

test("G-4: een sentinel-fixture met unieke namen en een unieke oplossing staat in een preview-build en in geen enkele productiebuild, ook niet na een preview-build in dezelfde map", async (t) => {
  const fixtureDir = goldenCopy(t);
  const victim: string = json(GOLDEN_DIR, "feest-6x6.puzzle.json").persons[0].name;
  copyGolden(fixtureDir, "feest-6x6", "sentinel-qv7k", {
    puzzle: (puzzle) => {
      puzzle.persons[0].name = "Qvkvictim";
      for (const person of puzzle.persons) {
        for (const clue of person.clues) if (clue.person === victim) clue.person = "Qvkvictim";
      }
      puzzle.rooms[0].name = "Qvkroom";
    },
    solution: (solution) => {
      solution.placements.Qvkvictim = solution.placements[victim];
      delete solution.placements[victim];
    },
  });

  const markers = ["qv7k", "Qvkvictim", "Qvkroom"];
  const previewDir = tempDir(t);
  await buildSite({ vercelEnv: "preview", outDir: previewDir, fixtureDir });
  const previewText = filesIn(previewDir).map((file) => `${file}\n${read(previewDir, file)}`).join("\n");
  for (const marker of markers) assert.ok(previewText.includes(marker), `de preview-build bevat ${marker} niet: de proef bewijst niets`);

  // Productie in een lege map, en productie in de map waar de preview-build stond.
  const emptyDir = tempDir(t);
  await buildSite({ vercelEnv: "production", outDir: emptyDir, fixtureDir });
  await buildSite({ vercelEnv: "production", outDir: previewDir, fixtureDir });
  for (const outDir of [emptyDir, previewDir]) {
    assert.deepEqual(filesIn(outDir), [...FONT_FILES, "gemiddeld/index.html", "index.html", ...DAILY_MODULE_FILES, RULES_PAGE_PATH]);
    const text = filesIn(outDir).map((file) => `${file}\n${read(outDir, file)}`).join("\n");
    for (const marker of markers) assert.ok(!text.includes(marker), `de productiebuild bevat ${marker}`);
    // De browsercode van de startpagina (UI-DAILY) is vaste code uit dist/ en gebruikt het veld
    // placements van een plaatsing; in de andere bestanden staat het niet.
    const pages = filesIn(outDir).filter((file) => !DAILY_MODULE_FILES.includes(file));
    assert.doesNotMatch(pages.map((file) => read(outDir, file)).join("\n"), /placements/);
    // Alleen de puzzels van de dag zijn een puzzel in het formaat (UI-DAILY).
    const withoutDaily = pages.map((file) => readWithoutDaily(outDir, file)).join("\n");
    assert.doesNotMatch(withoutDaily, /formatVersion/);
  }
});

// --- UI-PREVIEW, UI-HEAD, UI-INDEX: alle golden fixtures uit de map zelf -----------------

const DIFFICULTY_WORDS: Record<string, string> = { makkelijk: "Makkelijk", gemiddeld: "Gemiddeld", moeilijk: "Moeilijk" };

test("UI-INDEX: de preview-build uit de echte map heeft een unieke link per *.puzzle.json, met de bestandsnaam als linktekst, en elke link wijst naar een bestaande pagina", async (t) => {
  const outDir = tempDir(t);
  await buildSite({ vercelEnv: "preview", outDir, fixtureDir: GOLDEN_DIR });
  const all = [...read(outDir, "index.html").matchAll(/<a href="([^"]*)"[^>]*>([^<]*)<\/a>/g)].map((match) => [match[1] ?? "", unescapeHtml(match[2] ?? "")] as const);
  // Eerst de graadkiezer (UI-LEVEL) en de link naar de spelregels in de kop (UI-RULES), dan de lijst.
  assert.deepEqual(all.slice(0, 3), [["./", "Makkelijk"], ["gemiddeld/", "Gemiddeld"], ["spelregels/", "Spelregels"]]);
  const links = all.slice(3);
  assert.deepEqual(links.map(([, text]) => text), GOLDEN_NAMES);
  assert.equal(new Set(links.map(([href]) => href)).size, GOLDEN_NAMES.length);
  for (const [href] of links) {
    assert.ok(existsSync(join(outDir, decodeURIComponent(href))), `${href} wijst naar een pagina die er niet is`);
  }
  assert.deepEqual(pagesIn(outDir), ["gemiddeld/index.html", "index.html", RULES_PAGE_PATH, ...GOLDEN_NAMES.map((name) => `testpuzzels/${name}.html`)]);
});

test("UI-HEAD: de kop van elke golden fixture uit de echte map toont zijn naam, zijn graad in woorden uit het veld difficulty en zijn rastergrootte uit het veld size", async (t) => {
  const outDir = tempDir(t);
  await buildSite({ vercelEnv: "preview", outDir, fixtureDir: GOLDEN_DIR });
  for (const name of GOLDEN_NAMES) {
    const puzzle = json(GOLDEN_DIR, `${name}.puzzle.json`);
    const header = /<header[^>]*>([\s\S]*?)<\/header>/.exec(read(outDir, `testpuzzels/${name}.html`))?.[1] ?? "";
    assert.match(header, new RegExp(`<h1 class="puzzle-title">${name}</h1>`), name);
    assert.match(header, new RegExp(`<span class="puzzle-difficulty">${DIFFICULTY_WORDS[puzzle.difficulty]}</span>`), name);
    assert.match(header, new RegExp(`<span class="puzzle-size">${puzzle.size} \u00d7 ${puzzle.size}</span>`), name);
  }
});

test("UI-HEAD: elke pagina van een golden fixture heeft N × N celknoppen en N kaarten in het dossier, met N uit het veld size", async (t) => {
  const outDir = tempDir(t);
  await buildSite({ vercelEnv: "preview", outDir, fixtureDir: GOLDEN_DIR });
  for (const name of GOLDEN_NAMES) {
    const puzzle = json(GOLDEN_DIR, `${name}.puzzle.json`);
    const html = read(outDir, `testpuzzels/${name}.html`);
    const board = /<div class="board"[\s\S]*?<\/div>/.exec(html);
    assert.ok(board !== null, `${name}: geen bord`);
    assert.equal(html.match(/<button\b[^>]*aria-label="Rij \d+, kolom \d+/g)?.length, puzzle.size * puzzle.size, `${name}: aantal celknoppen`);
    for (const person of puzzle.persons) {
      assert.ok(html.includes(`>${person.name}</h3>`), `${name}: geen kaart voor ${person.name}`);
    }
  }
});

test("UI-INDEX: titels met tekens die in een adres of in HTML iets betekenen, geven een pagina die de link bereikt en een kop met de titel zelf", async (t) => {
  const titles = ["a&b", "100%", "a#b", "a b", "é-accent", "a<b", "a'b"];
  const fixtureDir = tempDir(t);
  for (const title of titles) copyGolden(fixtureDir, "tuinhuis-4x4", title);
  const outDir = tempDir(t);
  await buildSite({ vercelEnv: "preview", outDir, fixtureDir });
  const all = [...read(outDir, "index.html").matchAll(/<a href="([^"]*)"[^>]*>([^<]*)<\/a>/g)].map((match) => [match[1] ?? "", unescapeHtml(match[2] ?? "")] as const);
  // Eerst de graadkiezer (UI-LEVEL) en de link naar de spelregels in de kop (UI-RULES), dan de lijst.
  assert.deepEqual(all.slice(0, 3), [["./", "Makkelijk"], ["gemiddeld/", "Gemiddeld"], ["spelregels/", "Spelregels"]]);
  const links = all.slice(3);
  assert.deepEqual(links.map(([, text]) => text).sort(), [...titles].sort());
  for (const [rawHref, text] of links) {
    // Het attribuut is HTML (een apostrof staat als &#39;); de browser decodeert het voor hij het adres leest.
    const href = unescapeHtml(rawHref);
    assert.ok(!/[#?\s<>"]/.test(href), `de link ${href} bevat een teken dat in een adres iets betekent`);
    const file = decodeURIComponent(href);
    assert.equal(file, `testpuzzels/${text}.html`);
    assert.ok(existsSync(join(outDir, file)), `${href} wijst naar een pagina die er niet is`);
    const heading = /<h1 class="puzzle-title">([^<]*)<\/h1>/.exec(read(outDir, file))?.[1];
    assert.equal(unescapeHtml(heading ?? ""), text);
  }
});

// --- V-DIFFICULTY: een ongeldige of ontbrekende graad laat de preview-build falen --------

const BAD_DIFFICULTY: Array<[what: string, edit: (puzzle: any) => void]> = [
  ["ontbrekend", (puzzle) => { delete puzzle.difficulty; }],
  ['"easy"', (puzzle) => { puzzle.difficulty = "easy"; }],
  ['"Makkelijk"', (puzzle) => { puzzle.difficulty = "Makkelijk"; }],
  ['"makkelijk " met een spatie', (puzzle) => { puzzle.difficulty = "makkelijk "; }],
  ["een lege tekst", (puzzle) => { puzzle.difficulty = ""; }],
  ["het getal 1", (puzzle) => { puzzle.difficulty = 1; }],
  ["null", (puzzle) => { puzzle.difficulty = null; }],
  ["een lijst", (puzzle) => { puzzle.difficulty = ["makkelijk"]; }],
];

for (const [what, edit] of BAD_DIFFICULTY) {
  test(`V-DIFFICULTY: een golden fixture met difficulty ${what} laat de preview-build falen met D-1 en V-DIFFICULTY in de melding en de fixturenaam, en schrijft niets (besluit V34)`, async (t) => {
    const fixtureDir = goldenCopy(t);
    copyGolden(fixtureDir, "tuinhuis-4x4", "graad-fout", { puzzle: edit });
    const outDir = tempDir(t);
    await assert.rejects(buildSite({ vercelEnv: "preview", outDir, fixtureDir }), (error) => {
      assert.ok(error instanceof Error);
      assert.match(error.message, /graad-fout/);
      assert.ok(error.message.includes("V-DIFFICULTY"), error.message);
      assert.ok(error.message.includes("D-1"), error.message);
      return true;
    });
    assert.deepEqual(filesIn(outDir), []);
    // Een productiebuild uit dezelfde map slaagt: hij leest geen testpuzzel.
    await buildSite({ vercelEnv: "production", outDir, fixtureDir });
    assert.deepEqual(filesIn(outDir), [...FONT_FILES, "gemiddeld/index.html", "index.html", ...DAILY_MODULE_FILES, RULES_PAGE_PATH]);
  });
}

test("V-DIFFICULTY: de geldige graden makkelijk, gemiddeld en moeilijk laten de preview-build slagen", async (t) => {
  for (const difficulty of ["makkelijk", "gemiddeld", "moeilijk"]) {
    const fixtureDir = tempDir(t);
    copyGolden(fixtureDir, "tuinhuis-4x4", "graad", { puzzle: (puzzle) => { puzzle.difficulty = difficulty; } });
    const outDir = tempDir(t);
    await buildSite({ vercelEnv: "preview", outDir, fixtureDir });
    assert.deepEqual(pagesIn(outDir), ["gemiddeld/index.html", "index.html", RULES_PAGE_PATH, "testpuzzels/graad.html"]);
  }
});

// --- Een ongeldige testpuzzel, waar hij ook zit, laat de preview-build falen --------------

const HIDDEN: Array<{ what: string; id: string; puzzle?: (puzzle: any) => void; solution?: (solution: any) => void }> = [
  { what: "een onbekend veld in een clue", id: "G-5", puzzle: (puzzle) => { puzzle.persons[1].clues[0].tekst = "Was in de Keuken."; } },
  { what: "een onbekend veld in een persoon", id: "G-5", puzzle: (puzzle) => { puzzle.persons[1].hoed = true; } },
  { what: "een onbekend veld in een kamer", id: "G-5", puzzle: (puzzle) => { puzzle.rooms[0].kleur = "rood"; } },
  { what: "een onbekend veld in een object", id: "G-5", puzzle: (puzzle) => { puzzle.objects[0].naam = "x"; } },
  { what: "een onbekend veld in de oplossing", id: "G-5", solution: (solution) => { solution.killer = "Joost"; } },
  { what: "een onbekende persoon in de oplossing", id: "G-4", solution: (solution) => { solution.placements.Onbekend = [0, 0]; } },
  { what: "een persoon zonder plaats in de oplossing", id: "G-4", solution: (solution) => { delete solution.placements.Koen; } },
];

for (const { what, id, puzzle, solution } of HIDDEN) {
  test(`${id}: een golden fixture met ${what} laat de preview-build falen met de fixturenaam en een regel-ID in de melding`, async (t) => {
    const fixtureDir = goldenCopy(t);
    copyGolden(fixtureDir, "feest-6x6", "verborgen-fout", { puzzle, solution });
    const outDir = tempDir(t);
    await assert.rejects(buildSite({ vercelEnv: "preview", outDir, fixtureDir }), (error) => {
      assert.ok(error instanceof Error);
      assert.match(error.message, /verborgen-fout/);
      assert.ok(error.message.includes(id), `de melding noemt ${id} niet: ${error.message}`);
      return true;
    });
    assert.deepEqual(filesIn(outDir), []);
  });
}

for (const [where, name] of [["voor", "aaa-kapot"], ["na", "zzz-kapot"]] as const) {
  test(`UI-CLUE-ERROR: een kapotte fixture die alfabetisch ${where} de goede fixtures komt, laat de hele preview-build falen`, async (t) => {
    const fixtureDir = goldenCopy(t);
    copyGolden(fixtureDir, "feest-6x6", name, { puzzle: (puzzle) => { puzzle.rooms.push({ id: "garage", name: "Garage" }); } });
    const outDir = tempDir(t);
    await assert.rejects(buildSite({ vercelEnv: "preview", outDir, fixtureDir }), new RegExp(name));
    assert.deepEqual(filesIn(outDir), []);
  });
}
