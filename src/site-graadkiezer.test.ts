import { test, type TestContext } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, sep } from "node:path";
import { fileURLToPath } from "node:url";
import type { Generate } from "./generated-test-puzzles.js";
import { buildSite } from "./site-builder.js";
import { loadTestPuzzles } from "./test-puzzles.js";

/*
 * De graadkiezer in de gebouwde site (story #148; spec UI-LEVEL, UI-DAILY, UI-BUILD; besluit V86):
 * op welke pagina's hij staat, waar, en waar zijn links heen wijzen. De build schrijft hem zelf op
 * de pagina, dus hij staat er ook zonder JavaScript. Wat de browser ervan maakt, bewijst
 * e2e/graadkiezer.spec.ts. De build krijgt een vervangende `generate`: dat kost geen tijd.
 */
const GOLDEN_DIR = fileURLToPath(new URL("../src/fixtures/golden/", import.meta.url));
const GOLDENS = await loadTestPuzzles(GOLDEN_DIR);
const golden = (name: string) => GOLDENS.find(({ title }) => title === name) ?? assert.fail(`${name} ontbreekt`);
const stub: Generate = (_seed, difficulty) => {
  const { puzzle, solution } = golden(difficulty === "gemiddeld" ? "villa-6x6" : "landhuis-6x6");
  return { puzzle, solution, attempt: 1, rejected: [] };
};

/** De HTML-bestanden van een build, als pad vanaf de map van de site. */
async function pagesOf(t: TestContext, vercelEnv: string): Promise<Map<string, string>> {
  const outDir = mkdtempSync(join(tmpdir(), "daily-murdoku-graadkiezer-"));
  t.after(() => rmSync(outDir, { recursive: true, force: true }));
  await buildSite({ vercelEnv, outDir, fixtureDir: GOLDEN_DIR, testSeeds: ["preview:1", "preview:gemiddeld:1"], generate: stub, now: new Date("2027-01-05T09:00:00Z") });
  const files = readdirSync(outDir, { recursive: true, encoding: "utf8" }).filter((file) => file.endsWith(".html"));
  return new Map(files.map((file) => [file.split(sep).join("/"), readFileSync(join(outDir, file), "utf8")]));
}

/** De graadkiezers op een pagina: de inhoud van elke `nav` met de naam "Graad". */
const pickers = (html: string): string[] => [...html.matchAll(/<nav\b[^>]*\baria-label="Graad"[^>]*>([\s\S]*?)<\/nav>/g)].map((match) => match[1] ?? "");

/** De links in een stuk HTML: het adres, de tekst en de waarde van `aria-current`. */
function links(html: string): Array<{ href: string | undefined; text: string; current: string | undefined }> {
  return [...html.matchAll(/<a\b([^>]*)>([\s\S]*?)<\/a>/g)].map(([, attributes = "", text = ""]) => ({
    href: /\bhref="([^"]*)"/.exec(attributes)?.[1],
    text,
    current: /\baria-current="([^"]*)"/.exec(attributes)?.[1],
  }));
}

const EXPECTED = {
  "index.html": [
    { href: "./", text: "Makkelijk", current: "page" },
    { href: "gemiddeld/", text: "Gemiddeld", current: undefined },
  ],
  "gemiddeld/index.html": [
    { href: "../", text: "Makkelijk", current: undefined },
    { href: "./", text: "Gemiddeld", current: "page" },
  ],
};

for (const vercelEnv of ["production", "preview"]) {
  test(`UI-LEVEL: met VERCEL_ENV=${vercelEnv} staan op de startpagina en op gemiddeld/ in één nav "Graad" de links "Makkelijk" en "Gemiddeld", relatief, met aria-current="page" alleen bij de graad van de pagina, boven de kop en buiten <noscript> (UI-BUILD, UI-DAILY)`, async (t) => {
    const pages = await pagesOf(t, vercelEnv);
    for (const [file, expected] of Object.entries(EXPECTED)) {
      const html = pages.get(file) ?? assert.fail(`${file} ontbreekt`);
      const found = pickers(html);
      assert.equal(found.length, 1, `${file}: ${found.length} graadkiezers`);
      assert.deepEqual(links(found[0] ?? ""), expected, file);
      assert.ok(html.indexOf('aria-label="Graad"') < html.indexOf("<h1"), `${file}: de graadkiezer staat niet boven de kop`);
      for (const [noscript] of html.matchAll(/<noscript>[\s\S]*?<\/noscript>/g)) assert.doesNotMatch(noscript, /<nav/);
    }
  });

  test(`UI-LEVEL: met VERCEL_ENV=${vercelEnv} heeft geen enkele andere pagina een graadkiezer: niet de spelregels en niet de pagina's van testpuzzels`, async (t) => {
    const others = [...(await pagesOf(t, vercelEnv))].filter(([file]) => !Object.hasOwn(EXPECTED, file));
    // In een preview-build: de spelregels, elke golden fixture en de twee testseeds.
    assert.equal(others.length, vercelEnv === "preview" ? 1 + GOLDENS.length + 2 : 1);
    for (const [file, html] of others) assert.doesNotMatch(html, /<nav|aria-current|Graad/, file);
  });
}
