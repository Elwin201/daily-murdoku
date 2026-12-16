import { test, type TestContext } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { renderPage, renderPreviewStartPage, renderPuzzlePage } from "./site.js";
import { buildKind, buildSite } from "./site-builder.js";
import { loadTestPuzzles } from "./test-puzzles.js";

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
const GOLDEN_NAMES = ["atelier-6x6", "feest-6x6", "landhuis-6x6", "tuinhuis-4x4"];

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

// --- Productiebuild: geen testpuzzel en geen oplossing ----------------------------------

test("UI-PREVIEW: een productiebuild in een lege map bevat alleen de startpagina: geen pagina van een testpuzzel en geen overzicht", async (t) => {
  const outDir = tempDir(t);
  const result = await buildSite({ vercelEnv: "production", outDir, fixtureDir: GOLDEN_DIR });
  assert.deepEqual(filesIn(outDir), ["index.html"]);
  assert.deepEqual(result.files, ["index.html"]);
  assert.equal(read(outDir, "index.html"), renderPage());
});

test('G-4: in een productiebuild bevat geen enkel bestand de tekst "placements" of de naam van een golden fixture', async (t) => {
  const outDir = tempDir(t);
  await buildSite({ vercelEnv: "production", outDir, fixtureDir: GOLDEN_DIR });
  for (const file of filesIn(outDir)) {
    const content = read(outDir, file);
    for (const text of ["placements", ...GOLDEN_NAMES]) {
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
  assert.deepEqual(filesIn(outDir), ["index.html"]);
  assert.doesNotMatch(read(outDir, "index.html"), /zzqx|placements/i);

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
    assert.deepEqual(filesIn(outDir), ["index.html"]);
    assert.equal(read(outDir, "index.html"), renderPage());
  }
  // Dezelfde mappen laten een preview-build wel falen.
  for (const dir of [fixtureDir, join(fixtureDir, "bestaat-niet")]) {
    await assert.rejects(buildSite({ vercelEnv: "preview", outDir: tempDir(t), fixtureDir: dir }));
  }
});

// --- Preview-build: een pagina per testpuzzel en een overzicht --------------------------

test("UI-PREVIEW: een preview-build heeft een pagina voor elk van atelier-6x6, feest-6x6, landhuis-6x6 en tuinhuis-4x4, en verder alleen de startpagina", async (t) => {
  const outDir = tempDir(t);
  const result = await buildSite({ vercelEnv: "preview", outDir, fixtureDir: GOLDEN_DIR });
  const expected = ["index.html", ...GOLDEN_NAMES.map(page)];
  assert.deepEqual(filesIn(outDir), expected);
  assert.deepEqual([...result.files].sort(), expected);

  const testPuzzles = await loadTestPuzzles(GOLDEN_DIR);
  assert.equal(read(outDir, "index.html"), renderPreviewStartPage(GOLDEN_NAMES));
  for (const { title, puzzle } of testPuzzles) {
    assert.equal(read(outDir, page(title)), renderPuzzlePage(title, puzzle));
  }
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
  assert.deepEqual(filesIn(outDir), ["index.html", ...[...GOLDEN_NAMES, "nieuw-6x6"].sort().map(page)]);
  assert.match(read(outDir, "index.html"), /<a href="testpuzzels\/nieuw-6x6\.html">nieuw-6x6<\/a>/);
  assert.match(read(outDir, page("nieuw-6x6")), /<h1 class="puzzle-title">nieuw-6x6<\/h1>/);
});

test("UI-INDEX: de startpagina van een preview-build linkt naar elke testpuzzel, met de titel als linktekst, op titel gesorteerd, en elke link wijst naar een pagina van de build", async (t) => {
  const fixtureDir = tempDir(t);
  for (const name of ["z-laatst", "a-klein", "B-groot", "midden 6x6"]) copyGolden(fixtureDir, "tuinhuis-4x4", name);
  const outDir = tempDir(t);
  await buildSite({ vercelEnv: "preview", outDir, fixtureDir });
  const links = [...read(outDir, "index.html").matchAll(/<a href="([^"]*)">([^<]*)<\/a>/g)].map((match) => [match[1] ?? "", match[2] ?? ""]);
  // Gesorteerd volgens de UTF-16-code-eenheden: hoofdletters voor kleine letters.
  assert.deepEqual(links.map(([, text]) => text), ["B-groot", "a-klein", "midden 6x6", "z-laatst"]);
  for (const [href, text] of links) {
    assert.equal(decodeURIComponent(href ?? ""), page(text ?? ""));
    assert.ok(existsSync(join(outDir, decodeURIComponent(href ?? ""))), `${href} wijst naar een pagina die er niet is`);
  }
});

test("UI-INDEX: de startpagina van een productiebuild toont geen lijst en geen link", async (t) => {
  const outDir = tempDir(t);
  await buildSite({ vercelEnv: "production", outDir, fixtureDir: GOLDEN_DIR });
  assert.doesNotMatch(read(outDir, "index.html"), /<a\b|<ul|<li|testpuzzel/i);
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

    // Dezelfde fixturemap breekt een productiebuild niet (G-4: die leest geen testpuzzel).
    const production = spawnSync(process.execPath, [BUILD_SCRIPT, "--out", outDir, "--fixtures", fixtureDir], {
      encoding: "utf8",
      env: { ...process.env, VERCEL_ENV: "production" },
      timeout: 60_000,
    });
    assert.equal(production.status, 0, production.stderr);
    assert.deepEqual(filesIn(outDir), ["index.html"]);
  });
}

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

test("UI-BUILD: node dist/build-site.js bouwt met VERCEL_ENV=preview een preview-build en zonder VERCEL_ENV een productiebuild, in de map van --out", async (t) => {
  const run = (vercelEnv: string | undefined, outDir: string) => {
    const env: NodeJS.ProcessEnv = { ...process.env };
    delete env.VERCEL_ENV;
    if (vercelEnv !== undefined) env.VERCEL_ENV = vercelEnv;
    return spawnSync(process.execPath, [BUILD_SCRIPT, "--out", outDir], { encoding: "utf8", env, timeout: 60_000 });
  };
  const previewDir = tempDir(t);
  const preview = run("preview", previewDir);
  assert.equal(preview.status, 0, preview.stderr);
  assert.deepEqual(filesIn(previewDir), ["index.html", ...GOLDEN_NAMES.map(page)]);

  for (const vercelEnv of [undefined, "production", "Preview"]) {
    const outDir = tempDir(t);
    const production = run(vercelEnv, outDir);
    assert.equal(production.status, 0, production.stderr);
    assert.deepEqual(filesIn(outDir), ["index.html"]);
    assert.equal(read(outDir, "index.html"), renderPage());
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
  assert.deepEqual(filesIn(outDir), ["index.html"]);
  assert.equal(read(outDir, "index.html"), renderPage());
});

test("UI-PREVIEW: een preview-build na het verwijderen van een fixture laat de pagina van die fixture niet achter", async (t) => {
  const fixtureDir = goldenCopy(t);
  copyGolden(fixtureDir, "tuinhuis-4x4", "tijdelijk");
  const outDir = tempDir(t);
  await buildSite({ vercelEnv: "preview", outDir, fixtureDir });
  assert.ok(existsSync(join(outDir, page("tijdelijk"))));
  rmSync(join(fixtureDir, "tijdelijk.puzzle.json"));
  await buildSite({ vercelEnv: "preview", outDir, fixtureDir });
  assert.deepEqual(filesIn(outDir), ["index.html", ...GOLDEN_NAMES.map(page)]);
});

test("ALG: de build laat andere bestanden in de uitvoermap staan en maakt de map aan als ze er niet is", async (t) => {
  const base = tempDir(t);
  const outDir = join(base, "nog", "niet");
  await buildSite({ vercelEnv: "preview", outDir, fixtureDir: GOLDEN_DIR });
  assert.ok(existsSync(join(outDir, "index.html")));
  mkdirSync(join(outDir, "fonts"));
  writeFileSync(join(outDir, "fonts", "eigen.woff2"), "font");
  await buildSite({ vercelEnv: "production", outDir, fixtureDir: GOLDEN_DIR });
  assert.deepEqual(filesIn(outDir), ["fonts/eigen.woff2", "index.html"]);
});

test("ALG: de build wijzigt de fixturemap niet", async (t) => {
  const fixtureDir = goldenCopy(t);
  const before = filesIn(fixtureDir).map((file) => [file, read(fixtureDir, file)]);
  await buildSite({ vercelEnv: "preview", outDir: tempDir(t), fixtureDir });
  assert.deepEqual(filesIn(fixtureDir).map((file) => [file, read(fixtureDir, file)]), before);
});
