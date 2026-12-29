import { after, test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import type { Generate } from "./generated-test-puzzles.js";
import { OUT_DIR_VARIABLE, SCREENSHOTS, SCREENSHOT_WIDTHS, SITE_DIR_VARIABLE, clearOutDir, previewBuildProblem, screenshotDirs, screenshotFile } from "./screenshots.js";
import { buildSite } from "./site-builder.js";
import { loadTestPuzzles } from "./test-puzzles.js";

/*
 * `npm run screenshots` (story #167): een vaste reeks schermafbeeldingen van de preview-build, om
 * naar te kijken. Deze tests bewijzen de lijst, de namen en de weigering zonder preview-build, en
 * starten geen browser. Dat het commando de beelden echt maakt, bewijst e2e/schermafbeeldingen.spec.ts.
 */
const ROOT = fileURLToPath(new URL("../", import.meta.url));
const GOLDEN_DIR = join(ROOT, "src/fixtures/golden/");
const TMP = mkdtempSync(join(tmpdir(), "daily-murdoku-schermafbeeldingen-"));
after(() => rmSync(TMP, { recursive: true, force: true }));

const LANDHUIS = (await loadTestPuzzles(GOLDEN_DIR)).find(({ title }) => title === "landhuis-6x6") ?? assert.fail("landhuis-6x6 ontbreekt");
/** Een vaste puzzel in plaats van de generator: hier tellen alleen de bestanden van de build. */
const generate: Generate = () => ({ ...LANDHUIS, attempt: 1, rejected: [] });

async function build(name: string, vercelEnv: string | undefined): Promise<string> {
  const outDir = join(TMP, name);
  await buildSite({ vercelEnv, outDir, fixtureDir: GOLDEN_DIR, testSeeds: ["preview:9"], generate });
  return outDir;
}

test("UI-MOBILE: de reeks heeft precies de acht beelden van de story, elk op 390, 900 en 1280 CSS-pixels, met pagina, toestand en breedte in de naam (UI-PREVIEW)", () => {
  assert.deepEqual(SCREENSHOT_WIDTHS, [390, 900, 1280]);
  const files = SCREENSHOTS.flatMap((shot) => SCREENSHOT_WIDTHS.map((width) => screenshotFile(shot, width)));
  const expected = [
    "feest-6x6_leeg",
    "feest-6x6_begonnen",
    "feest-6x6_oplossing",
    "villa-6x6_oplossing",
    "preview-9_oplossing",
    "startpagina_leeg",
    "startpagina_buiten-venster",
    "spelregels_standaard",
  ].flatMap((name) => [`${name}_390.png`, `${name}_900.png`, `${name}_1280.png`]);
  assert.deepEqual(files, expected);
});

test("G-4: van een pagina met een puzzel van de dag is er alleen een beeld van het lege bord, nooit van een oplossing", () => {
  const daily = SCREENSHOTS.filter(({ path }) => !path.startsWith("testpuzzels/") && path !== "spelregels/");
  assert.deepEqual(daily.map(({ path, state }) => [path, state]), [["", "leeg"], ["", "buiten-venster"]]);
});

test("UI-BUILD: een preview-build is compleet; een productiebuild, een lege map, een map die er niet is en een preview-build zonder preview:9 zijn dat niet", async () => {
  const preview = await build("preview", "preview");
  assert.equal(previewBuildProblem(preview), undefined);

  const empty = join(TMP, "leeg");
  mkdirSync(empty);
  for (const dir of [await build("productie", undefined), empty, join(TMP, "bestaat-niet")]) {
    assert.match(previewBuildProblem(dir) ?? "", /npm run build:preview/, dir);
  }

  rmSync(join(preview, "testpuzzels/preview-9.html"));
  const problem = previewBuildProblem(preview) ?? "";
  assert.match(problem, /npm run build:preview/);
  assert.match(problem, /testpuzzels\/preview-9\.html/);
});

test('UI-BUILD: npm run screenshots stopt zonder preview-build met een foutcode en de melding dat eerst "npm run build:preview" nodig is, maakt geen beeld en wijzigt niets in de uitvoermap', async () => {
  for (const siteDir of [join(TMP, "bestaat-niet"), await build("productie-commando", undefined)]) {
    const out = mkdtempSync(join(TMP, "uitvoer-"));
    writeFileSync(join(out, "feest-6x6_leeg_390.png"), "van een vorige keer");
    const result = spawnSync("npm", ["run", "screenshots"], {
      cwd: ROOT,
      env: { ...process.env, [SITE_DIR_VARIABLE]: siteDir, [OUT_DIR_VARIABLE]: out },
      encoding: "utf8",
      timeout: 60_000,
      killSignal: "SIGKILL",
    });
    assert.equal(result.signal, null);
    assert.equal(result.status, 1, result.stdout + result.stderr);
    assert.match(result.stdout + result.stderr, /Draai eerst "npm run build:preview"/);
    assert.deepEqual(readdirSync(out), ["feest-6x6_leeg_390.png"]);
    assert.equal(readFileSync(join(out, "feest-6x6_leeg_390.png"), "utf8"), "van een vorige keer");
  }
});

test("ALG: de site komt uit public/ en de beelden komen in screenshots/, en beide zijn met een omgevingsvariabele te kiezen", () => {
  assert.deepEqual(screenshotDirs({}), { siteDir: join(ROOT, "public"), outDir: join(ROOT, "screenshots") });
  assert.deepEqual(screenshotDirs({ [SITE_DIR_VARIABLE]: join(TMP, "a"), [OUT_DIR_VARIABLE]: join(TMP, "b") }), { siteDir: join(TMP, "a"), outDir: join(TMP, "b") });
});

test("ALG: clearOutDir haalt alle beelden van een vorige keer weg, ook met een naam die niet meer in de reeks staat, en doet niets bij een map die er niet is", () => {
  const out = mkdtempSync(join(TMP, "wissen-"));
  for (const file of ["feest-6x6_leeg_390.png", "oude-pagina_oude-toestand_768.png"]) writeFileSync(join(out, file), "oud");
  clearOutDir(out);
  assert.deepEqual(readdirSync(out), []);
  clearOutDir(join(TMP, "uitvoer-die-er-niet-is"));
  assert.ok(!existsSync(join(TMP, "uitvoer-die-er-niet-is")));
});

test("ALG: clearOutDir weigert een map met iets anders dan schermafbeeldingen en wist er dan niets uit", () => {
  for (const [index, other] of ["index.html", "logo.png", ".git", "map_met_390.png"].entries()) {
    const out = mkdtempSync(join(TMP, `vreemd-${index}-`));
    writeFileSync(join(out, "feest-6x6_leeg_390.png"), "oud");
    // Ook een map met de naam van een beeld is geen beeld.
    if (other.startsWith("map_")) mkdirSync(join(out, other));
    else writeFileSync(join(out, other), "van iemand anders");
    const before = readdirSync(out).sort();
    assert.throws(() => clearOutDir(out), (error: Error) => error.message.includes(out) && error.message.includes(other), other);
    assert.deepEqual(readdirSync(out).sort(), before, other);
  }
});

test("ALG: git negeert de map met schermafbeeldingen, en niet de code die ze maakt", () => {
  const ignored = (path: string): number | null => spawnSync("git", ["check-ignore", "-q", path], { cwd: ROOT }).status;
  assert.equal(ignored("screenshots/feest-6x6_leeg_390.png"), 0);
  assert.equal(ignored("src/screenshots.ts"), 1);
  assert.equal(ignored("e2e-screenshots/screenshots.spec.ts"), 1);
});

test("ALG: npm run screenshots heeft geen vaste poort, zodat hij niet botst met een server die al draait", () => {
  const config = readFileSync(join(ROOT, "playwright.screenshots.config.ts"), "utf8");
  assert.doesNotMatch(config, /webServer:|\bport\b|baseURL/);
  assert.match(readFileSync(join(ROOT, "e2e-screenshots/setup.ts"), "utf8"), /\.listen\(0, "127\.0\.0\.1"/);
});
