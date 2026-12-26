import { after, test, type TestContext } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { DailyPuzzleError, dailyPuzzleLogLine } from "./daily-puzzles.js";
import { TEST_SEEDS, testSeedDifficulty, testSeedName, type Generate } from "./generated-test-puzzles.js";
import { serializePuzzle, type Puzzle } from "./model/puzzle.js";
import { serializeSolution } from "./model/solution.js";
import { PublicationError, generate as realGenerate, type Published, type RejectedAttempt } from "./publish/generate.js";
import { renderPage, renderPreviewStartPage, renderPuzzlePage, testPuzzlePath } from "./site.js";
import { buildSite } from "./site-builder.js";
import { loadTestPuzzles } from "./test-puzzles.js";

/*
 * De puzzels van de dag als gegevens op de startpagina (story F6a; spec UI-DAILY, G-2, G-3,
 * G-4, UI-PREVIEW, UI-INDEX, UI-CLUE-ERROR, §7 Pipeline-poort; besluit V76). Elke build,
 * productie en preview, maakt de puzzels van een venster van 30 datums met
 * `generate("daily-murdoku:" + datum, "makkelijk")` en zet ze zonder oplossing in
 * `<script type="application/json" id="daily-puzzles">` op de startpagina.
 *
 * De meeste tests geven de build een vervangende `generate` mee, die geen tijd kost. De tests
 * die bewijzen dat de gegevens de echte puzzels van de dag zijn, gebruiken de echte generator,
 * één keer per seed voor het hele bestand (`real`).
 *
 * Dit bestand gaat over de makkelijke puzzels op de startpagina. Sinds story #147 maakt elke build
 * daarna ook de 30 gemiddelde (besluit V86); die hebben hun eigen tests in
 * src/site-builder-gemiddeld.test.ts.
 */
const GOLDEN_DIR = fileURLToPath(new URL("../src/fixtures/golden/", import.meta.url));
const GOLDEN_NAMES = ["atelier-6x6", "feest-6x6", "landhuis-6x6", "tuinhuis-4x4", "villa-6x6"];

/** Het buildmoment van de story: 10:00 UTC is 11:00 in Amsterdam, op 21 december 2026. */
const MOMENT = new Date("2026-12-21T10:00:00Z");

/** De 30 datums van het venster bij `MOMENT`, onafhankelijk van src/daily-seed.ts uitgerekend. */
const WINDOW: string[] = Array.from({ length: 30 }, (_, index) => new Date(Date.UTC(2026, 11, 21 + index)).toISOString().slice(0, 10));

function tempDir(t: TestContext): string {
  const dir = mkdtempSync(join(tmpdir(), "daily-murdoku-dagpuzzels-"));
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

const read = (dir: string, file: string): string => readFileSync(join(dir, file), "utf8");

/** De regel met de puzzels van de dag op de startpagina. */
const DAILY_LINE = /\n *<script type="application\/json" id="daily-puzzles">[\s\S]*?<\/script>(?=\n)/g;

/** De puzzels van de dag op een startpagina, per datum, zoals de browser ze leest. Faalt als er niet precies één element is. */
function dailyData(html: string): Record<string, unknown> {
  const matches = [...html.matchAll(/<script type="application\/json" id="daily-puzzles">([\s\S]*?)<\/script>/g)];
  assert.equal(matches.length, 1, "verwacht precies één element #daily-puzzles");
  const text = matches[0]?.[1] ?? "";
  assert.ok(!text.includes("<"), "een < in de gegevens kan het script-element sluiten");
  return JSON.parse(text) as Record<string, unknown>;
}

/** De startpagina zonder de regel met de puzzels van de dag. */
function withoutDailyData(html: string): string {
  assert.equal(html.match(DAILY_LINE)?.length, 1, "verwacht precies één regel met #daily-puzzles");
  return html.replace(DAILY_LINE, "");
}

const GOLDENS = await loadTestPuzzles(GOLDEN_DIR);
const LANDHUIS = GOLDENS.find(({ title }) => title === "landhuis-6x6") ?? assert.fail("landhuis-6x6 ontbreekt");

const VILLA = GOLDENS.find(({ title }) => title === "villa-6x6") ?? assert.fail("villa-6x6 ontbreekt");

/** De aanroepen van `generate` voor de puzzels van de dag van deze datums, in volgorde: eerst alle makkelijke, dan alle gemiddelde (besluit V86). */
const dailyCalls = (dates: readonly string[]): Array<[string, string]> => [
  ...dates.map((date): [string, string] => [`daily-murdoku:${date}`, "makkelijk"]),
  ...dates.map((date): [string, string] => [`daily-murdoku:gemiddeld:${date}`, "gemiddeld"]),
];

/** Een vervangende `generate`: geeft voor elke seed landhuis-6x6 terug en onthoudt zijn aanroepen. `special` vervangt de uitkomst van één seed. */
function stub(special: Record<string, () => Published> = {}): { generate: Generate; calls: Array<[string, string]> } {
  const calls: Array<[string, string]> = [];
  return {
    calls,
    generate: (seed, difficulty) => {
      calls.push([seed, difficulty]);
      const replaced = special[seed];
      if (replaced !== undefined) return replaced();
      return { puzzle: LANDHUIS.puzzle, solution: LANDHUIS.solution, attempt: 1, rejected: [] };
    },
  };
}

/**
 * De echte generator, met per seed één aanroep voor het hele bestand: de tests lezen de uitkomst
 * alleen. Een gemiddelde puzzel kost een paar seconden; daarvoor geeft hij villa-6x6 terug.
 */
const realResults = new Map<string, Published>();
const real: Generate = (seed, difficulty) => {
  if (difficulty === "gemiddeld") return { puzzle: VILLA.puzzle, solution: VILLA.solution, attempt: 1, rejected: [] };
  const key = `${seed}\n${difficulty}`;
  const known = realResults.get(key);
  if (known !== undefined) return known;
  const result = realGenerate(seed, difficulty);
  realResults.set(key, result);
  return result;
};

const BUILDS = [
  ["production", "productiebuild"],
  ["preview", "preview-build"],
] as const;

// --- Elke build levert de puzzels van 30 datums ------------------------------------------

for (const [vercelEnv, kind] of BUILDS) {
  test(`UI-DAILY: een ${kind} op 2026-12-21T10:00:00Z zet de puzzels van precies 2026-12-21 tot en met 2027-01-19 op de startpagina, elk gelijk aan serializePuzzle(generate("daily-murdoku:" + datum, "makkelijk").puzzle) (G-2, G-3, §7)`, async (t) => {
    const outDir = tempDir(t);
    await buildSite({ vercelEnv, outDir, fixtureDir: GOLDEN_DIR, testSeeds: [], generate: real, now: MOMENT });
    const data = dailyData(read(outDir, "index.html"));
    assert.deepEqual(Object.keys(data), WINDOW);
    assert.equal(WINDOW[0], "2026-12-21");
    assert.equal(WINDOW[29], "2027-01-19");
    for (const date of WINDOW) {
      const { puzzle } = real(`daily-murdoku:${date}`, "makkelijk");
      assert.equal(serializePuzzle(data[date] as Puzzle), serializePuzzle(puzzle), date);
      // De gegevens zijn het puzzelformaat zelf, zonder iets erbij (G-5).
      assert.equal(JSON.stringify(data[date], null, 2), serializePuzzle(puzzle), date);
    }
  });
}

// --- Het venster begint bij de Amsterdamse datum van het buildmoment ----------------------

const STARTS: Array<[moment: string, first: string]> = [
  ["2026-12-21T22:59:59Z", "2026-12-21"],
  ["2026-12-21T23:00:00Z", "2026-12-22"],
  ["2027-06-30T21:59:59Z", "2027-06-30"],
  ["2027-06-30T22:00:00Z", "2027-07-01"],
];

for (const [moment, first] of STARTS) {
  test(`G-2: een build op het moment ${moment} begint het venster bij ${first}, met 30 opeenvolgende datums (UI-DAILY)`, async (t) => {
    const { generate, calls } = stub();
    const outDir = tempDir(t);
    await buildSite({ vercelEnv: "production", outDir, fixtureDir: GOLDEN_DIR, generate, now: new Date(moment) });
    const dates = Object.keys(dailyData(read(outDir, "index.html")));
    const [year, month, day] = first.split("-").map(Number);
    const expected = Array.from({ length: 30 }, (_, index) => new Date(Date.UTC(year ?? 0, (month ?? 0) - 1, (day ?? 0) + index)).toISOString().slice(0, 10));
    assert.deepEqual(dates, expected);
    assert.deepEqual(calls, dailyCalls(expected));
  });
}

test("ALG: zonder buildmoment begint het venster bij de Amsterdamse datum van nu", async (t) => {
  const { generate, calls } = stub();
  const before = Date.now();
  await buildSite({ vercelEnv: "production", outDir: tempDir(t), fixtureDir: GOLDEN_DIR, generate });
  const after = Date.now();
  const amsterdam = (ms: number): string => new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Amsterdam" }).format(new Date(ms));
  assert.equal(calls.length, 60);
  assert.ok([amsterdam(before), amsterdam(after)].map((date) => `daily-murdoku:${date}`).includes(calls[0]?.[0] ?? ""), calls[0]?.[0]);
});

// --- Geen oplossing van een puzzel van de dag, in geen enkele build -----------------------

for (const [vercelEnv, kind] of BUILDS) {
  test(`G-4: in een ${kind} staat de oplossing van geen enkele puzzel van de dag, niet als serializeSolution en niet als JSON-object met de placements, en de startpagina heeft geen #solution-data (UI-PREVIEW)`, async (t) => {
    const outDir = tempDir(t);
    await buildSite({ vercelEnv, outDir, fixtureDir: GOLDEN_DIR, testSeeds: [], generate: real, now: MOMENT });
    const contents = filesIn(outDir).map((file) => [file, read(outDir, file)] as const);
    for (const date of WINDOW) {
      const { solution } = real(`daily-murdoku:${date}`, "makkelijk");
      const forms = [serializeSolution(solution), JSON.stringify(solution.placements), JSON.stringify(solution.placements, null, 2)];
      for (const [file, content] of contents) {
        for (const form of forms) assert.ok(!content.includes(form), `${file} bevat de oplossing van ${date}`);
      }
    }
    const index = read(outDir, "index.html");
    assert.doesNotMatch(index, /id="solution-data"|placements/);
  });
}

test("UI-HINT: een productiebuild met een gemiddelde puzzel van de dag zet geen stappenlog en geen oplossing als gegevens op de pagina: alleen de puzzel zelf (G-4)", async (t) => {
  const villa = VILLA;
  assert.equal(villa.puzzle.difficulty, "gemiddeld");
  const outDir = tempDir(t);
  const generate: Generate = () => ({ puzzle: villa.puzzle, solution: villa.solution, attempt: 1, rejected: [] });
  await buildSite({ vercelEnv: "production", outDir, fixtureDir: GOLDEN_DIR, generate, now: MOMENT });
  const html = read(outDir, "index.html");
  const data = dailyData(html);
  assert.deepEqual(Object.keys(data), WINDOW);
  for (const date of WINDOW) assert.deepEqual(data[date], JSON.parse(serializePuzzle(villa.puzzle)), date);
  // Het enige andere script-element is de browsercode: er is geen element met een log of een oplossing.
  assert.equal([...html.matchAll(/<script\b/g)].length, 2);
  assert.doesNotMatch(html, /struck|"steps"|"kind":|placements|solution-data|candidates/);
});

// --- Een productiebuild bevat nog steeds geen testpuzzel ---------------------------------

test('UI-PREVIEW: een productiebuild roept generate precies 60 keer aan, elke keer met een seed die begint met "daily-murdoku:", 30 keer met "makkelijk" en 30 keer met "gemiddeld", en bevat geen map testpuzzels/, geen naam van een golden fixture en geen testseed (UI-BUILD, G-4)', async (t) => {
  const { generate, calls } = stub();
  const outDir = tempDir(t);
  const result = await buildSite({ vercelEnv: "production", outDir, fixtureDir: GOLDEN_DIR, generate, now: MOMENT });
  assert.equal(result.kind, "production");
  assert.equal(calls.length, 60);
  for (const [seed] of calls) assert.ok(seed.startsWith("daily-murdoku:"), seed);
  assert.deepEqual(calls, dailyCalls(WINDOW));
  assert.ok(!filesIn(outDir).some((file) => file.startsWith("testpuzzels/")));
  for (const file of filesIn(outDir)) {
    // De browsercode van de startpagina (UI-DAILY, js/) is vaste code uit dist/; haar commentaar
    // noemt de knoppen van de preview. Een knop of een testseed staat er niet in.
    const texts = file.startsWith("js/") ? [...GOLDEN_NAMES, ...TEST_SEEDS] : [...GOLDEN_NAMES, ...TEST_SEEDS, "Toon oplossing", "Begin opnieuw"];
    for (const text of texts) {
      assert.ok(!file.includes(text), `de bestandsnaam ${file} bevat ${text}`);
      assert.ok(!read(outDir, file).includes(text), `${file} bevat ${text}`);
    }
    if (file.startsWith("js/")) assert.doesNotMatch(read(outDir, file), /class="(show-solution|restart-puzzle)"/, file);
  }
});

// --- De lijst testpuzzels blijft ongewijzigd ----------------------------------------------

test("UI-INDEX: in een preview-build staan de testpuzzels en de lijst er zoals voor story F6a, en de lijst linkt naar geen puzzel van de dag (UI-PREVIEW, besluit V65)", async (t) => {
  const { generate, calls } = stub();
  const outDir = tempDir(t);
  await buildSite({ vercelEnv: "preview", outDir, fixtureDir: GOLDEN_DIR, generate, now: MOMENT });
  // Eerst de 60 puzzels van de dag, dan de testseeds: elk één keer.
  assert.deepEqual(calls.slice(60), TEST_SEEDS.map((seed) => [seed, testSeedDifficulty(seed)]));

  const index = read(outDir, "index.html");
  const generated = TEST_SEEDS.map((seed) => ({ seed, path: testPuzzlePath(testSeedName(seed)), rejected: [] }));
  assert.equal(withoutDailyData(index), renderPreviewStartPage(GOLDEN_NAMES, generated));
  for (const { title, puzzle, solution } of GOLDENS) assert.equal(read(outDir, testPuzzlePath(title)), renderPuzzlePage(title, puzzle, solution), title);
  const all = [...index.matchAll(/<a href="([^"]*)"/g)].map((match) => match[1] ?? "");
  // Eerst de graadkiezer (UI-LEVEL) en de link naar de spelregels in de kop (UI-RULES), dan de lijst.
  assert.deepEqual(all.slice(0, 3), ["./", "gemiddeld/", "spelregels/"]);
  const hrefs = all.slice(3);
  assert.equal(hrefs.length, GOLDEN_NAMES.length + TEST_SEEDS.length);
  for (const href of hrefs) {
    assert.ok(href.startsWith("testpuzzels/"), href);
    assert.doesNotMatch(href, /daily|\d{4}-\d{2}-\d{2}/, href);
  }
});

test("UI-DAILY: een productiebuild schrijft de startpagina van renderPage, met de puzzels van de dag als gegevens", async (t) => {
  const { generate } = stub();
  const outDir = tempDir(t);
  await buildSite({ vercelEnv: "production", outDir, fixtureDir: GOLDEN_DIR, generate, now: MOMENT });
  const index = read(outDir, "index.html");
  assert.equal(withoutDailyData(index), renderPage());
  assert.equal(
    index,
    renderPage(WINDOW.map((date) => ({ date, puzzle: LANDHUIS.puzzle }))),
  );
});

// --- Geen goedgekeurde puzzel voor een datum in het venster -------------------------------

const REJECTED: RejectedAttempt[] = [
  {
    seed: "daily-murdoku:2027-01-05",
    candidate: true,
    reasons: [
      { rule: "V-UNIQUE", message: "de verifier keurt deze eis af" },
      { rule: "V-MINIMAL", message: "de verifier heeft deze eis niet beoordeeld" },
      { rule: "V-UNIQUE", message: "nog een keer" },
    ],
  },
  { seed: "daily-murdoku:2027-01-05:1", candidate: false, reasons: [{ rule: "G-3", message: "D-3: met de kandidaatclues is geen puzzel gevonden" }] },
  { seed: "daily-murdoku:2027-01-05:2", candidate: true, reasons: [{ rule: "S-3", message: "de deductie-solver vindt een andere oplossing" }] },
];

for (const [vercelEnv, kind] of BUILDS) {
  test(`UI-DAILY: heeft generate voor "daily-murdoku:2027-01-05" geen goedgekeurde puzzel (G-3), dan faalt een ${kind} met de datum, de seed en per poging de regel-ID's, en schrijft hij niets`, async (t) => {
    const { generate } = stub({
      "daily-murdoku:2027-01-05": () => {
        throw new PublicationError("daily-murdoku:2027-01-05", REJECTED);
      },
    });
    const outDir = tempDir(t);
    await assert.rejects(buildSite({ vercelEnv, outDir, fixtureDir: GOLDEN_DIR, testSeeds: [], generate, now: MOMENT }), (error) => {
      assert.ok(error instanceof DailyPuzzleError, String(error));
      assert.equal(error.date, "2027-01-05");
      assert.equal(error.seed, "daily-murdoku:2027-01-05");
      assert.ok(error.message.includes("2027-01-05") && error.message.includes('"daily-murdoku:2027-01-05"'), error.message);
      assert.ok(error.message.includes('"daily-murdoku:2027-01-05": V-UNIQUE, V-MINIMAL'), error.message);
      assert.ok(error.message.includes('"daily-murdoku:2027-01-05:1": G-3'), error.message);
      assert.ok(error.message.includes('"daily-murdoku:2027-01-05:2": S-3'), error.message);
      assert.deepEqual(error.rules, ["G-3"]);
      return true;
    });
    assert.deepEqual(filesIn(outDir), []);
  });
}

// --- Een onverwachte fout van de generator bij een dagseed --------------------------------

for (const [vercelEnv, kind] of BUILDS) {
  test(`G-3: een TypeError van generate bij een dagseed laat een ${kind} falen met de seed in de melding en de oorspronkelijke fout als oorzaak, en hij schrijft niets`, async (t) => {
    const thrown = new TypeError("Cannot read properties of undefined (reading 'cells')");
    const { generate } = stub({
      "daily-murdoku:2026-12-30": () => {
        throw thrown;
      },
    });
    const outDir = tempDir(t);
    await assert.rejects(buildSite({ vercelEnv, outDir, fixtureDir: GOLDEN_DIR, testSeeds: [], generate, now: MOMENT }), (error) => {
      assert.ok(error instanceof Error);
      assert.ok(!(error instanceof DailyPuzzleError), "een bug is geen afkeuring");
      assert.ok(error.message.includes('"daily-murdoku:2026-12-30"'), error.message);
      assert.ok(error.message.includes("Cannot read properties of undefined (reading 'cells')"), error.message);
      assert.equal(error.cause, thrown);
      return true;
    });
    assert.deepEqual(filesIn(outDir), []);
  });
}

// --- Van een puzzel van de dag is geen clue-zin te maken ----------------------------------

for (const [vercelEnv, kind] of BUILDS) {
  test(`UI-CLUE-ERROR: heeft een puzzel van de dag een kamer buiten de kamerlijst, dan faalt een ${kind} met regel-ID T-4 en de datum, en schrijft hij niets (UI-DAILY)`, async (t) => {
    const puzzle: Puzzle = structuredClone(LANDHUIS.puzzle);
    for (const room of puzzle.rooms) room.name = `Zolder ${room.name}`;
    const { generate } = stub({
      "daily-murdoku:2027-01-02": () => ({ puzzle, solution: LANDHUIS.solution, attempt: 1, rejected: [] }),
    });
    const outDir = tempDir(t);
    await assert.rejects(buildSite({ vercelEnv, outDir, fixtureDir: GOLDEN_DIR, testSeeds: [], generate, now: MOMENT }), (error) => {
      assert.ok(error instanceof DailyPuzzleError, String(error));
      assert.deepEqual(error.rules, ["T-4"]);
      assert.equal(error.date, "2027-01-02");
      assert.ok(error.message.includes("2027-01-02") && error.message.includes("T-4"), error.message);
      return true;
    });
    assert.deepEqual(filesIn(outDir), []);
  });
}

// --- De buildlog noemt per datum de poging en de duur -------------------------------------

test("ALG: een build meldt per puzzel van de dag, in volgorde, de datum, de seed, de goedgekeurde poging en de tijd in hele milliseconden", async (t) => {
  const earlier: RejectedAttempt[] = [REJECTED[0] ?? assert.fail(), REJECTED[1] ?? assert.fail()];
  const { generate } = stub({
    "daily-murdoku:2026-12-23": () => {
      const until = performance.now() + 25;
      while (performance.now() < until);
      return { puzzle: LANDHUIS.puzzle, solution: LANDHUIS.solution, attempt: 3, rejected: earlier };
    },
  });
  const result = await buildSite({ vercelEnv: "production", outDir: tempDir(t), fixtureDir: GOLDEN_DIR, generate, now: MOMENT });
  assert.deepEqual(
    result.dailyPuzzles.map(({ date, seed }) => [date, seed]),
    [...WINDOW.map((date) => [date, `daily-murdoku:${date}`]), ...WINDOW.map((date) => [date, `daily-murdoku:gemiddeld:${date}`])],
  );
  for (const report of result.dailyPuzzles) assert.ok(Number.isInteger(report.ms) && report.ms >= 0, `${report.date}: ${report.ms}`);
  const third = result.dailyPuzzles[2];
  assert.deepEqual({ ...third, ms: 0 }, { date: "2026-12-23", seed: "daily-murdoku:2026-12-23", attempt: 3, rejected: 2, ms: 0 });
  assert.ok((third?.ms ?? 0) >= 24);
  // De log staat niet in een bestand: de uitkomst van de build hangt niet af van de tijd.
  assert.equal(result.testSeeds.length, 0);
});

test("ALG: de regel in de buildlog noemt de datum, de seed, de poging en de tijd in milliseconden", () => {
  assert.equal(
    dailyPuzzleLogLine({ date: "2026-12-21", seed: "daily-murdoku:2026-12-21", attempt: 1, rejected: 0, ms: 734 }),
    'Puzzel van de dag 2026-12-21 "daily-murdoku:2026-12-21": poging 1, 734 ms',
  );
  assert.equal(
    dailyPuzzleLogLine({ date: "2027-01-19", seed: "daily-murdoku:2027-01-19", attempt: 3, rejected: 2, ms: 0 }),
    'Puzzel van de dag 2027-01-19 "daily-murdoku:2027-01-19": poging 3, 0 ms',
  );
});

// =========================================================================================
// Aanvullende tests van de tester (fase uitvoeren, story F6a)
// =========================================================================================

/** Eén build per soort met de echte puzzels van de dag, gedeeld door de tests die alleen de uitvoer lezen: dat scheelt builds in CI. */
const sharedBuilds = new Map<string, Promise<string>>();
const sharedDirs: string[] = [];
after(() => {
  for (const dir of sharedDirs) rmSync(dir, { recursive: true, force: true });
});
function sharedBuild(vercelEnv: "production" | "preview"): Promise<string> {
  let build = sharedBuilds.get(vercelEnv);
  if (build === undefined) {
    const outDir = mkdtempSync(join(tmpdir(), "daily-murdoku-dagpuzzels-gedeeld-"));
    sharedDirs.push(outDir);
    build = buildSite({ vercelEnv, outDir, fixtureDir: GOLDEN_DIR, testSeeds: [], generate: real, now: MOMENT }).then(() => outDir);
    sharedBuilds.set(vercelEnv, build);
  }
  return build;
}

/** Alle `<script>`-elementen van een pagina: het type en de inhoud. */
function scriptsOf(html: string): Array<{ type: string | undefined; body: string }> {
  return [...html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/g)].map((match) => ({
    type: /\btype="([^"]*)"/.exec(match[1] ?? "")?.[1],
    body: match[2] ?? "",
  }));
}

// --- G-4: de oplossing komt in geen enkele vorm op de site --------------------------------

for (const [vercelEnv, kind] of BUILDS) {
  test(`G-4: in geen enkel bestand van een ${kind} staat de oplossing van een puzzel van de dag als hash (sha1, sha256) of als base64, en de gegevens hebben alleen de velden van het puzzelformaat (UI-PREVIEW)`, async () => {
    const outDir = await sharedBuild(vercelEnv);
    const contents = filesIn(outDir)
      .filter((file) => !file.endsWith(".woff2"))
      .map((file) => [file, readFileSync(join(outDir, file), "latin1")] as const);
    assert.ok(contents.length > 0);
    for (const date of WINDOW) {
      const { solution } = real(`daily-murdoku:${date}`, "makkelijk");
      for (const text of [serializeSolution(solution), JSON.stringify(solution.placements), JSON.stringify(solution)]) {
        const forms = [
          createHash("sha1").update(text).digest("hex"),
          createHash("sha256").update(text).digest("hex"),
          Buffer.from(text).toString("base64"),
          Buffer.from(text).toString("base64url"),
        ];
        for (const [file, content] of contents) {
          for (const form of forms) assert.ok(!content.includes(form), `${file} bevat een vorm van de oplossing van ${date}`);
        }
      }
    }
    // De velden van §6.5 op puzzelniveau, niet meer en niet minder (G-5).
    const data = dailyData(read(outDir, "index.html"));
    for (const date of WINDOW) {
      assert.deepEqual(Object.keys(data[date] as object).sort(), ["difficulty", "formatVersion", "globalClues", "objects", "persons", "roomGrid", "rooms", "size"], date);
    }
  });
}

test("G-4: in een productiebuild staat geen element #solution-data in welk bestand ook, en buiten de browsercode geen JSON-object met placements (UI-PREVIEW)", async () => {
  const outDir = await sharedBuild("production");
  for (const file of filesIn(outDir).filter((entry) => !entry.endsWith(".woff2"))) {
    const content = read(outDir, file);
    assert.ok(!content.includes("solution-data"), file);
    // De browsercode van de startpagina (UI-DAILY, js/) is vaste code uit dist/: de controle van
    // een plaatsing en de clue-predicaten gebruiken het veld placements, zonder oplossing.
    if (!file.startsWith("js/")) assert.ok(!content.includes("placements"), file);
    if (file.endsWith(".json")) assert.doesNotMatch(content, /placements/, file);
  }
});

// --- De gegevens breken de pagina niet ------------------------------------------------------

for (const [vercelEnv, kind] of BUILDS) {
  test(`ALG: de puzzels van de dag op de startpagina van een ${kind} staan in een niet-uitvoerbaar script (type application/json), en een persoonsnaam met </script> of <!-- breekt de pagina niet`, async (t) => {
    const hostile = "Ben</script><b id=\"x\">&<!--";
    const puzzle = JSON.parse(JSON.stringify(LANDHUIS.puzzle).replaceAll('"Henk"', JSON.stringify(hostile))) as Puzzle;
    assert.ok(puzzle.persons.some(({ name }) => name === hostile), "de testnaam is niet ingevoerd");
    const { generate } = stub({ "daily-murdoku:2026-12-25": () => ({ puzzle, solution: LANDHUIS.solution, attempt: 1, rejected: [] }) });
    const outDir = tempDir(t);
    await buildSite({ vercelEnv, outDir, fixtureDir: GOLDEN_DIR, testSeeds: [], generate, now: MOMENT });
    const html = read(outDir, "index.html");
    const data = dailyData(html);
    assert.equal(serializePuzzle(data["2026-12-25"] as Puzzle), serializePuzzle(puzzle));
    assert.doesNotMatch(html, /<b id="x">/);
    assert.ok(!html.includes("<!--"), "een <!-- in een script kan de pagina breken");
    // De gegevens staan in een script van type application/json; het enige andere script is het
    // entrypunt van de browsercode, zonder inhoud (UI-DAILY).
    const scripts = scriptsOf(html);
    assert.deepEqual(scripts.filter(({ type }) => type !== "application/json"), [{ type: "module", body: "" }]);
    assert.ok(scripts.some(({ type, body }) => type === "application/json" && body.length > 0));
  });
}

// --- Een preview-build maakt geen pagina en geen link voor een puzzel van de dag -------------

test("UI-PREVIEW: een preview-build roept generate eerst 60 keer aan voor de dagseeds (30 per graad), elk één keer, en daarna alleen voor de testseeds, en maakt voor geen datum een bestand (besluit V65)", async (t) => {
  const { generate, calls } = stub();
  const outDir = tempDir(t);
  const result = await buildSite({ vercelEnv: "preview", outDir, fixtureDir: GOLDEN_DIR, generate, now: MOMENT });
  assert.deepEqual(calls.slice(0, 60), dailyCalls(WINDOW));
  assert.deepEqual(calls.slice(60), TEST_SEEDS.map((seed) => [seed, testSeedDifficulty(seed)]));
  assert.equal(calls.filter(([seed]) => seed.startsWith("daily-murdoku:")).length, 60);
  for (const file of [...filesIn(outDir), ...result.files]) {
    // De browsercode van de startpagina (js/ui/daily*.js) heet naar de puzzel van de dag, maar
    // geen bestand heet naar een datum.
    assert.doesNotMatch(file, file.startsWith("js/") ? /\d{4}-\d{2}-\d{2}/ : /\d{4}-\d{2}-\d{2}|daily/i, file);
  }
  // Wel een pagina per golden fixture en per testseed.
  assert.equal(filesIn(outDir).filter((file) => file.startsWith("testpuzzels/")).length, GOLDEN_NAMES.length + TEST_SEEDS.length);
});

// --- Het venster is exact 30 datums breed --------------------------------------------------

for (const [vercelEnv, kind] of BUILDS) {
  for (const [date, built] of [
    ["2026-12-21", false],
    ["2027-01-19", false],
    ["2026-12-20", true],
    ["2027-01-20", true],
  ] as const) {
    test(`UI-DAILY: geeft generate voor "daily-murdoku:${date}" geen puzzel, dan ${built ? "slaagt" : "faalt"} een ${kind} (het venster is 2026-12-21 tot en met 2027-01-19)`, async (t) => {
      const { generate, calls } = stub({
        [`daily-murdoku:${date}`]: () => {
          throw new PublicationError(`daily-murdoku:${date}`, REJECTED);
        },
      });
      const outDir = tempDir(t);
      const build = buildSite({ vercelEnv, outDir, fixtureDir: GOLDEN_DIR, testSeeds: [], generate, now: MOMENT });
      if (built) {
        await build;
        assert.ok(!calls.some(([seed]) => seed === `daily-murdoku:${date}`), "een datum buiten het venster is gegenereerd");
        assert.equal(Object.keys(dailyData(read(outDir, "index.html"))).length, 30);
      } else {
        await assert.rejects(build, (error) => error instanceof DailyPuzzleError && error.date === date);
        assert.deepEqual(filesIn(outDir), []);
      }
    });
  }
}

// --- Falen ruimt niets op en schrijft niets ----------------------------------------------

for (const [vercelEnv, kind] of BUILDS) {
  test(`G-3: een mislukte ${kind} laat een bestaande uitvoermap ongewijzigd: geen bestand erbij, weg of anders (UI-DAILY)`, async (t) => {
    const outDir = tempDir(t);
    const previous = await buildSite({ vercelEnv: "preview", outDir, fixtureDir: GOLDEN_DIR, testSeeds: [], generate: stub().generate, now: MOMENT });
    assert.ok(previous.files.length > 3);
    writeFileSync(join(outDir, "oud.txt"), "van de vorige deploy");
    const snapshot = (): Array<[string, string]> => filesIn(outDir).map((file) => [file, readFileSync(join(outDir, file), "latin1")]);
    const before = snapshot();
    const { generate } = stub({
      "daily-murdoku:2027-01-19": () => {
        throw new PublicationError("daily-murdoku:2027-01-19", REJECTED);
      },
    });
    await assert.rejects(buildSite({ vercelEnv, outDir, fixtureDir: GOLDEN_DIR, testSeeds: [], generate, now: MOMENT }), DailyPuzzleError);
    assert.deepEqual(snapshot(), before);
    assert.equal(existsSync(join(outDir, "oud.txt")), true);
  });
}

// --- Een niet-goedgevormde clue (T-8) laat de build falen ---------------------------------

const MALFORMED: Array<[what: string, rule: string, clue: Record<string, unknown>]> = [
  ["C-ON met een blokkerend objecttype", "R-CLUE-3", { type: "C-ON", object: "table" }],
  ["C-ON met een blokkerend objecttype, ontkend", "R-CLUE-6", { type: "C-ON", object: "table", negated: true }],
  ["C-ROW met k gelijk aan N", "R-CLUE-8", { type: "C-ROW", k: 6 }],
  ["een onbekend clue-type", "V-CLUE-WELLFORMED", { type: "C-ONBEKEND" }],
];

for (const [vercelEnv, kind] of BUILDS) {
  for (const [what, rule, clue] of MALFORMED) {
    test(`UI-CLUE-ERROR: heeft een puzzel van de dag ${what}, dan faalt een ${kind} met regel-ID ${rule} en de datum, en schrijft hij niets (T-8)`, async (t) => {
      const puzzle: Puzzle = structuredClone(LANDHUIS.puzzle);
      const suspect = puzzle.persons.find(({ role }) => role === "suspect") ?? assert.fail("geen verdachte");
      suspect.clues.push(clue as never);
      const { generate } = stub({ "daily-murdoku:2026-12-28": () => ({ puzzle, solution: LANDHUIS.solution, attempt: 1, rejected: [] }) });
      const outDir = tempDir(t);
      await assert.rejects(buildSite({ vercelEnv, outDir, fixtureDir: GOLDEN_DIR, testSeeds: [], generate, now: MOMENT }), (error) => {
        assert.ok(error instanceof DailyPuzzleError, String(error));
        assert.deepEqual(error.rules, [rule]);
        assert.equal(error.date, "2026-12-28");
        assert.ok(error.message.includes(rule) && error.message.includes("2026-12-28"), error.message);
        return true;
      });
      assert.deepEqual(filesIn(outDir), []);
    });
  }
}

// --- Een testseed die faalt is zacht, een dagseed die faalt is hard (V60 tegenover UI-DAILY) --

test("UI-INDEX: in een preview-build maakt een testseed zonder goedgekeurde puzzel de build niet rood, maar een dagseed zonder puzzel wel (besluit V60 tegenover UI-DAILY)", async (t) => {
  const failing = (seed: string) => () => {
    throw new PublicationError(seed, [{ seed, candidate: false, reasons: [{ rule: "G-3", message: "geen puzzel" }] }]);
  };
  const soft = stub({ "preview:3": failing("preview:3") });
  const softDir = tempDir(t);
  await buildSite({ vercelEnv: "preview", outDir: softDir, fixtureDir: GOLDEN_DIR, generate: soft.generate, now: MOMENT });
  assert.match(read(softDir, "index.html"), /preview:3[\s\S]*?Geen puzzel/);
  assert.equal(Object.keys(dailyData(read(softDir, "index.html"))).length, 30);

  const hard = stub({ "daily-murdoku:2027-01-10": failing("daily-murdoku:2027-01-10") });
  const hardDir = tempDir(t);
  await assert.rejects(buildSite({ vercelEnv: "preview", outDir: hardDir, fixtureDir: GOLDEN_DIR, generate: hard.generate, now: MOMENT }), DailyPuzzleError);
  assert.deepEqual(filesIn(hardDir), []);
});

// --- Determinisme (G-2) -------------------------------------------------------------------

test("G-2: twee builds op momenten van dezelfde Amsterdamse dag geven een byte-gelijke uitvoermap, en dezelfde build twee keer ook: de uitvoer hangt alleen af van de Amsterdamse datum van het buildmoment (UI-DAILY)", async (t) => {
  const outputs: Array<Array<[string, string]>> = [];
  for (const moment of ["2026-12-21T00:00:00Z", "2026-12-21T22:59:59Z", "2026-12-21T22:59:59Z"]) {
    const outDir = tempDir(t);
    await buildSite({ vercelEnv: "preview", outDir, fixtureDir: GOLDEN_DIR, testSeeds: [], generate: stub().generate, now: new Date(moment) });
    outputs.push(filesIn(outDir).map((file) => [file, readFileSync(join(outDir, file), "latin1")]));
  }
  assert.ok((outputs[0]?.length ?? 0) > 3);
  assert.deepEqual(outputs[1], outputs[0]);
  assert.deepEqual(outputs[2], outputs[0]);
});

test("G-2: de puzzel van een datum hangt alleen van zijn seed af, niet van de plaats in het venster: een build een dag later geeft voor elke datum dezelfde puzzel", async (t) => {
  const outDir = tempDir(t);
  await buildSite({ vercelEnv: "production", outDir, fixtureDir: GOLDEN_DIR, testSeeds: [], generate: real, now: new Date("2026-12-22T10:00:00Z") });
  const data = dailyData(read(outDir, "index.html"));
  const dates = [...WINDOW.slice(1), "2027-01-20"];
  assert.deepEqual(Object.keys(data), dates);
  for (const date of dates) assert.equal(serializePuzzle(data[date] as Puzzle), serializePuzzle(real(`daily-murdoku:${date}`, "makkelijk").puzzle), date);
});
