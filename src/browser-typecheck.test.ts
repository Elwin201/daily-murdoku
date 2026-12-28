import { test, type TestContext } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { BROWSER_ENTRY, DAILY_ENTRY } from "./site.js";

/*
 * De typecheck van de browsercode (story F3a): tsconfig.browser.json controleert het
 * entrypunt src/ui/play.ts en alles wat het importeert, met de typen van de DOM en zonder die
 * van Node. De tests draaien uit dist/, dus de paden lopen terug naar de map van de repo.
 */
const ROOT = fileURLToPath(new URL("../", import.meta.url));
const TSC = join(ROOT, "node_modules", ".bin", "tsc");
const CONFIG = "tsconfig.browser.json";
/** De bron van het entrypunt: `BROWSER_ENTRY` is het gebouwde bestand, als pad vanaf dist/. */
const ENTRY_SOURCE = `src/${BROWSER_ENTRY.replace(/\.js$/, ".ts")}`;
const DAILY_ENTRY_SOURCE = `src/${DAILY_ENTRY.replace(/\.js$/, ".ts")}`;

function tsc(args: string[]): { status: number | null; output: string } {
  const result = spawnSync(TSC, args, { cwd: ROOT, encoding: "utf8", maxBuffer: 64 * 1024 * 1024, timeout: 120_000, killSignal: "SIGKILL" });
  return { status: result.status, output: `${result.stdout}${result.stderr}` };
}

/** De bestanden van de repo (buiten node_modules) die de typecheck van de browsercode leest, als pad vanaf de map van de repo. */
function checkedSources(): string[] {
  const result = tsc(["-p", CONFIG, "--listFiles"]);
  assert.equal(result.status, 0, result.output);
  return result.output
    .split("\n")
    .map((line) => line.trim())
    .filter((line) => line !== "" && !line.includes("node_modules"))
    .map((file) => relative(ROOT, file).split("\\").join("/"))
    .sort();
}

test("ALG: npm run typecheck controleert ook de browsercode, met een eigen configuratie die niets wegschrijft", () => {
  const pkg = JSON.parse(readFileSync(join(ROOT, "package.json"), "utf8")) as { scripts: Record<string, string> };
  assert.match(pkg.scripts.typecheck ?? "", /tsc --noEmit/);
  assert.match(pkg.scripts.typecheck ?? "", /tsc -p tsconfig\.browser\.json/);
  const config = readFileSync(join(ROOT, CONFIG), "utf8");
  assert.match(config, /"noEmit":\s*true/);
  assert.match(config, /"lib":\s*\[[^\]]*"DOM"/);
  // Zonder de typen van Node: `types` is leeg.
  assert.match(config, /"types":\s*\[\s*\]/);
});

test("ALG: de typecheck van de browsercode begint bij de entrypunten van de pagina's en leest geen typen van Node", () => {
  const result = tsc(["-p", CONFIG, "--listFiles"]);
  assert.equal(result.status, 0, result.output);
  assert.doesNotMatch(result.output, /@types\/node/);
  assert.match(result.output, /lib\.dom\.d\.ts/);
  const sources = checkedSources();
  assert.ok(sources.includes(ENTRY_SOURCE), `${ENTRY_SOURCE} ontbreekt in ${sources.join(", ")}`);
  // UI-DAILY: ook het entrypunt van de startpagina.
  assert.ok(sources.includes(DAILY_ENTRY_SOURCE), `${DAILY_ENTRY_SOURCE} ontbreekt in ${sources.join(", ")}`);
  assert.ok(sources.includes("src/ui/play-state.ts"));
});

test("ALG: de modulegraaf vanaf het browser-entrypunt, met de imports van alleen typen erbij, bevat geen bestand uit src/verifier/, src/generator/ of src/publish/ en geen testbestand", () => {
  const sources = checkedSources();
  assert.ok(sources.length >= 5, "te weinig bestanden: de proef bewijst niets");
  // UI-HINT: de solver hoort erbij en wordt dus ook met de typen van de DOM gecontroleerd (besluit V84).
  assert.ok(sources.includes("src/solver/solve.ts"), `src/solver/solve.ts ontbreekt in ${sources.join(", ")}`);
  for (const file of sources) {
    // De clue-predicaten horen erbij: de browser controleert er een plaatsing mee (G-4, besluit V38).
    // De solver ook: de browser maakt er een hint mee (UI-HINT, G-4, besluit V84).
    assert.match(file, /^src\/(ui|ui\/furniture|model|clues|solver)\/[\w-]+\.ts$/, `${file} hoort niet bij de browsercode`);
    assert.doesNotMatch(file, /^src\/(verifier|generator|publish)\//);
    assert.doesNotMatch(file, /\.test\.ts$/);
  }
});

/** Een tijdelijke configuratie in de map van de repo die één eigen bestand controleert zoals tsconfig.browser.json dat doet. */
function checkSnippet(t: TestContext, source: string): { status: number | null; output: string } {
  const dir = mkdtempSync(join(tmpdir(), "daily-murdoku-browser-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  writeFileSync(join(dir, "snippet.ts"), source);
  writeFileSync(
    join(dir, "tsconfig.json"),
    JSON.stringify({ extends: join(ROOT, CONFIG), compilerOptions: { rootDir: dir, typeRoots: [join(ROOT, "node_modules", "@types")] }, include: ["snippet.ts"] }),
  );
  return tsc(["-p", join(dir, "tsconfig.json")]);
}

test("ALG: met de configuratie van de browsercode is de DOM bekend en Node niet: process, Buffer en node:fs geven een typefout", (t) => {
  const dom = checkSnippet(t, 'export const cell: HTMLElement | null = document.querySelector(".cell");\n');
  assert.equal(dom.status, 0, dom.output);

  for (const source of [
    "export const env = process.env.VERCEL_ENV;\n",
    'export const bytes = Buffer.from("x");\n',
    'import { readFileSync } from "node:fs";\nexport const text = readFileSync("x", "utf8");\n',
  ]) {
    const node = checkSnippet(t, source);
    assert.notEqual(node.status, 0, `geen typefout voor: ${source}`);
    assert.match(node.output, /error TS/);
  }
});
