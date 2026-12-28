import { after, test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import type { Generate } from "./generated-test-puzzles.js";
import { OUT_DIR_VARIABLE, SCREENSHOTS, SCREENSHOT_WIDTHS, SITE_DIR_VARIABLE, clearOutDir, screenshotFile } from "./screenshots.js";
import { buildSite } from "./site-builder.js";
import { loadTestPuzzles } from "./test-puzzles.js";

/*
 * Veiligheid van `npm run screenshots` (story #167): het commando wist alleen zijn eigen beelden en
 * nooit iets anders, ook niet bij een vreemde uitvoermap. Aanvulling op src/screenshots.test.ts;
 * geen browser nodig.
 */
const ROOT = fileURLToPath(new URL("../", import.meta.url));
const GOLDEN_DIR = join(ROOT, "src/fixtures/golden/");
const LANDHUIS = (await loadTestPuzzles(GOLDEN_DIR)).find(({ title }) => title === "landhuis-6x6") ?? assert.fail("landhuis-6x6 ontbreekt");
/** Een vaste puzzel in plaats van de generator: hier tellen alleen de bestanden van de build. */
const generate: Generate = () => ({ ...LANDHUIS, attempt: 1, rejected: [] });
const TMP = mkdtempSync(join(tmpdir(), "daily-murdoku-schermafbeeldingen-veilig-"));
after(() => rmSync(TMP, { recursive: true, force: true }));

/** Alle paden onder `dir`, recursief, met de inhoud van bestanden: om "er is niets veranderd" te bewijzen. */
function snapshot(dir: string, prefix = ""): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = `${prefix}${entry.name}`;
    if (entry.isDirectory()) return [`${path}/`, ...snapshot(join(dir, entry.name), `${path}/`)];
    return [`${path}:${entry.isSymbolicLink() ? "symlink" : readFileSync(join(dir, entry.name), "utf8")}`];
  });
}

const allFiles = SCREENSHOTS.flatMap((shot) => SCREENSHOT_WIDTHS.map((width) => screenshotFile(shot, width)));

test("ALG: elke bestandsnaam van de reeks is uniek, geldig op elk systeem en wordt door clearOutDir als eigen beeld herkend", () => {
  assert.equal(new Set(allFiles).size, allFiles.length);
  for (const file of allFiles) assert.match(file, /^[a-z0-9._-]+\.png$/, file);
  // Anders weigert de volgende run zijn eigen beelden.
  const out = mkdtempSync(join(TMP, "eigen-"));
  for (const file of allFiles) writeFileSync(join(out, file), "beeld");
  clearOutDir(out);
  assert.deepEqual(readdirSync(out), []);
});

test("ALG: clearOutDir wist niets via een symlink: een koppeling met de naam van een beeld wordt geweigerd en haar doel blijft staan", () => {
  const elsewhere = mkdtempSync(join(TMP, "elders-"));
  writeFileSync(join(elsewhere, "belangrijk.txt"), "van iemand anders");

  for (const [index, link] of [
    ["bestand", join(elsewhere, "belangrijk.txt")],
    ["map", elsewhere],
    ["kapot", join(TMP, "bestaat-niet")],
  ].entries()) {
    const out = mkdtempSync(join(TMP, `link-${index}-`));
    writeFileSync(join(out, "feest-6x6_leeg_390.png"), "oud");
    symlinkSync(link[1] as string, join(out, "feest-6x6_leeg_900.png"));
    const before = snapshot(out);
    assert.throws(() => clearOutDir(out), /feest-6x6_leeg_900\.png/, String(link[0]));
    assert.deepEqual(snapshot(out), before, String(link[0]));
  }
  assert.equal(readFileSync(join(elsewhere, "belangrijk.txt"), "utf8"), "van iemand anders");
});

test("ALG: clearOutDir weigert een uitvoermap die zelf een symlink is, ook als er alleen beelden in de doelmap staan of als het doel niet bestaat", () => {
  const targetDir = mkdtempSync(join(TMP, "doelmap-"));
  writeFileSync(join(targetDir, "feest-6x6_leeg_390.png"), "van iemand anders");
  const missing = join(TMP, "doel-bestaat-niet");

  for (const [index, target] of [targetDir, missing].entries()) {
    const out = join(TMP, `uitvoermap-link-${index}`);
    symlinkSync(target, out);
    assert.throws(() => clearOutDir(out), /symlink/, target);
  }
  assert.deepEqual(snapshot(targetDir), ["feest-6x6_leeg_390.png:van iemand anders"]);
  assert.equal(existsSync(missing), false);
});

test("ALG: clearOutDir wist niets in een bovenliggende map, in de repo-root of in een site: een map met onderliggende beelden telt niet als beeld", () => {
  // Een map boven de uitvoermap, met daarin screenshots/ vol beelden.
  const parent = mkdtempSync(join(TMP, "boven-"));
  mkdirSync(join(parent, "screenshots"));
  writeFileSync(join(parent, "screenshots", "feest-6x6_leeg_390.png"), "oud");
  writeFileSync(join(parent, "feest-6x6_leeg_900.png"), "oud");
  // Een kleine nabootsing van de repo-root en van public/, met een beeld erin.
  const site = mkdtempSync(join(TMP, "site-"));
  mkdirSync(join(site, "testpuzzels"));
  writeFileSync(join(site, "index.html"), "<html></html>");
  writeFileSync(join(site, "testpuzzels", "feest-6x6.html"), "<html></html>");
  writeFileSync(join(site, "feest-6x6_leeg_1280.png"), "oud");

  for (const dir of [parent, site]) {
    const before = snapshot(dir);
    assert.throws(() => clearOutDir(dir), Error, dir);
    assert.deepEqual(snapshot(dir), before, dir);
  }
});

test("ALG: clearOutDir wist niets als de uitvoermap een bestand is", () => {
  const file = join(TMP, "geen-map.png");
  writeFileSync(file, "inhoud");
  assert.throws(() => clearOutDir(file));
  assert.equal(readFileSync(file, "utf8"), "inhoud");
});

test("ALG: npm run screenshots met als uitvoermap de site zelf, de repo-root of een leeg pad wist niets en maakt geen beeld", async () => {
  // Alleen een complete preview-build komt voorbij de voorcontrole en bereikt het wissen.
  const site = join(TMP, "complete-site");
  await buildSite({ vercelEnv: "preview", outDir: site, fixtureDir: GOLDEN_DIR, testSeeds: ["preview:9"], generate });
  writeFileSync(join(site, "feest-6x6_leeg_390.png"), "een beeld tussen de bestanden van de site");
  const siteBefore = snapshot(site);
  const git = (): string => spawnSync("git", ["status", "--porcelain"], { cwd: ROOT, encoding: "utf8" }).stdout;
  const rootBefore = git();

  for (const outDir of [site, ".", ""]) {
    const result = spawnSync("npm", ["run", "screenshots"], {
      cwd: ROOT,
      env: { ...process.env, [SITE_DIR_VARIABLE]: site, [OUT_DIR_VARIABLE]: outDir },
      encoding: "utf8",
      timeout: 60_000,
      killSignal: "SIGKILL",
    });
    assert.equal(result.signal, null, outDir);
    assert.equal(result.status, 1, `${outDir}: ${result.stdout}${result.stderr}`);
    assert.deepEqual(snapshot(site), siteBefore, outDir);
    assert.equal(git(), rootBefore, outDir);
  }
});
