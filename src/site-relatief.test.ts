import { test, type TestContext } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, posix } from "node:path";
import { fileURLToPath } from "node:url";
import type { Generate } from "./generated-test-puzzles.js";
import { buildSite } from "./site-builder.js";
import { loadTestPuzzles } from "./test-puzzles.js";

/*
 * De gebouwde site werkt onder een submap (spec UI-BUILD, besluit V83): op GitHub Pages staat
 * productie op https://elwin201.github.io/daily-murdoku/. Daarom verwijst de site alleen met
 * relatieve adressen naar haar eigen pagina's, scripts, stijlen en fonts. Deze tests bouwen een
 * productiebuild en een preview-build en lezen elke verwijzing uit de HTML, de CSS en de
 * imports van de browsercode.
 */
const GOLDEN_DIR = fileURLToPath(new URL("../src/fixtures/golden/", import.meta.url));
const MOMENT = new Date("2026-12-21T10:00:00Z");

/** De submap waaronder de site in deze tests staat, zoals op GitHub Pages. */
const SITE = new URL("https://voorbeeld.test/daily-murdoku/");

/** Een vervangende `generate`: elke dagseed geeft landhuis-6x6, zonder tijd te kosten. */
const LANDHUIS = (await loadTestPuzzles(GOLDEN_DIR)).find(({ title }) => title === "landhuis-6x6") ?? assert.fail("landhuis-6x6 ontbreekt");
const dailyStub: Generate = () => ({ puzzle: LANDHUIS.puzzle, solution: LANDHUIS.solution, attempt: 1, rejected: [] });

/** De waarden van `href` en `src` en de adressen in `url(...)` in een HTML- of CSS-bestand. */
function htmlReferences(text: string): string[] {
  const attributes = [...text.matchAll(/\b(?:href|src)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>"']+))/gi)].map(
    (match) => match[1] ?? match[2] ?? match[3] ?? "",
  );
  const urls = [...text.matchAll(/\burl\(\s*(?:"([^"]*)"|'([^']*)'|([^)\s]*))\s*\)/gi)].map((match) => match[1] ?? match[2] ?? match[3] ?? "");
  return [...attributes, ...urls];
}

/** De specifiers van `import ... from "..."`, `export ... from "..."` en `import "..."` in een module. */
function moduleSpecifiers(text: string): string[] {
  return [
    ...text.matchAll(/^\s*(?:import|export)\b[^;'"]*?\bfrom\s*["']([^"']+)["']/gm),
    ...text.matchAll(/^\s*import\s*["']([^"']+)["']/gm),
  ].map((match) => match[1] ?? "");
}

/** De URL van een bestand van de site onder `SITE`: een index.html is de URL van haar map. */
function pageUrl(file: string): URL {
  return new URL(file.replace(/(^|\/)index\.html$/, "$1"), SITE);
}

/** Het bestand van de site waar een URL onder `SITE` naar wijst, of `undefined` als hij buiten de submap valt. */
function fileOf(url: URL): string | undefined {
  if (url.origin !== SITE.origin || !url.pathname.startsWith(SITE.pathname)) return undefined;
  const path = decodeURIComponent(url.pathname.slice(SITE.pathname.length));
  return path === "" || path.endsWith("/") ? `${path}index.html` : path;
}

/**
 * UI-BUILD: elke verwijzing in de site die niet relatief is of niet uitkomt bij een bestand dat
 * de build schreef, als "bestand: verwijzing (reden)". `files` zijn de bestanden van de site,
 * als pad vanaf de map van de site, met hun inhoud; alleen HTML, CSS en JavaScript worden gelezen.
 */
function referenceProblems(files: ReadonlyMap<string, string>): string[] {
  const problems: string[] = [];
  for (const [file, text] of files) {
    const extension = posix.extname(file);
    const references = extension === ".html" || extension === ".css" ? htmlReferences(text) : extension === ".js" ? moduleSpecifiers(text) : [];
    for (const reference of references) {
      if (/^(\/|[a-z][a-z0-9+.-]*:)/i.test(reference)) {
        problems.push(`${file}: ${reference} (geen relatief adres)`);
        continue;
      }
      if (extension === ".js" && !/^\.\.?\//.test(reference)) {
        problems.push(`${file}: ${reference} (een import begint niet met ./ of ../)`);
        continue;
      }
      const target = fileOf(new URL(reference, pageUrl(file)));
      if (target === undefined) problems.push(`${file}: ${reference} (komt buiten ${SITE.pathname} uit)`);
      else if (!files.has(target)) problems.push(`${file}: ${reference} (wijst naar ${target}, dat de build niet schreef)`);
    }
  }
  return problems;
}

function tempDir(t: TestContext): string {
  const dir = mkdtempSync(join(tmpdir(), "site-relatief-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  return dir;
}

/** Bouwt de site en geeft al haar bestanden met hun inhoud als tekst. */
async function built(t: TestContext, vercelEnv: string | undefined): Promise<Map<string, string>> {
  const outDir = tempDir(t);
  const result = await buildSite({ vercelEnv, outDir, fixtureDir: GOLDEN_DIR, testSeeds: [], generate: dailyStub, now: MOMENT });
  return new Map(result.files.map((file) => [file, readFileSync(join(outDir, file), "utf8")]));
}

// --- De controle zelf ------------------------------------------------------------------------

test("UI-BUILD: de controle op verwijzingen noemt bestand en pad bij een absoluut pad in een link of in url(...)", () => {
  const files = new Map([
    ["index.html", '<a href="/spelregels/">Spelregels</a><a href="spelregels/">Spelregels</a>'],
    ["spelregels/index.html", '<style>@font-face { src: url("/fonts/inter-latin.woff2"); }</style>'],
    ["fonts/inter-latin.woff2", ""],
  ]);
  assert.deepEqual(referenceProblems(files), [
    "index.html: /spelregels/ (geen relatief adres)",
    "spelregels/index.html: /fonts/inter-latin.woff2 (geen relatief adres)",
  ]);
});

test("UI-BUILD: de controle op verwijzingen weigert een schema, een adres zonder schema en een import die niet met ./ of ../ begint", () => {
  const files = new Map([
    ["index.html", `<script src="https://cdn.example/x.js"></script><link href='//cdn.example/x.css'><img src=http://x.example/a.png><a href="mailto:x@example.test">x</a>`],
    ["stijl.css", "body { background: url(https://x.example/a.png); }"],
    ["js/ui/a.js", 'import { b } from "/js/ui/b.js";\nimport "ui/c.js";\nexport { d } from "./d.js";'],
    ["js/ui/b.js", ""],
    ["js/ui/d.js", ""],
  ]);
  assert.deepEqual(referenceProblems(files), [
    "index.html: https://cdn.example/x.js (geen relatief adres)",
    "index.html: //cdn.example/x.css (geen relatief adres)",
    "index.html: http://x.example/a.png (geen relatief adres)",
    "index.html: mailto:x@example.test (geen relatief adres)",
    "stijl.css: https://x.example/a.png (geen relatief adres)",
    "js/ui/a.js: /js/ui/b.js (geen relatief adres)",
    "js/ui/a.js: ui/c.js (een import begint niet met ./ of ../)",
  ]);
});

test("UI-BUILD: de controle op verwijzingen weigert een relatief adres dat buiten de submap uitkomt of naar een bestand wijst dat er niet is", () => {
  const files = new Map([
    ["index.html", '<a href="../spelregels/">x</a><script src="js/weg.js"></script><a href="spelregels/">x</a>'],
    ["spelregels/index.html", '<a href="../">terug</a><a href="../../">te ver</a>'],
  ]);
  assert.deepEqual(referenceProblems(files), [
    "index.html: ../spelregels/ (komt buiten /daily-murdoku/ uit)",
    "index.html: js/weg.js (wijst naar js/weg.js, dat de build niet schreef)",
    "spelregels/index.html: ../../ (komt buiten /daily-murdoku/ uit)",
  ]);
});

// --- De gebouwde site ------------------------------------------------------------------------

for (const [vercelEnv, kind] of [[undefined, "productiebuild"], ["preview", "preview-build"]] as const) {
  test(`UI-BUILD: in een ${kind} verwijst elke href, src en url(...) relatief naar een bestand van de build, ook onder de submap /daily-murdoku/ (V83, UI-FONTS, UI-RULES, UI-DAILY)`, async (t) => {
    const files = await built(t, vercelEnv);
    assert.deepEqual(referenceProblems(files), []);
    // De controle had ook echt iets te controleren: de startpagina linkt naar de spelregels en
    // laadt haar browsercode, en elke pagina laadt de fonts.
    const references = [...files].filter(([file]) => file.endsWith(".html")).flatMap(([file, text]) => htmlReferences(text).map((reference) => `${file} ${reference}`));
    assert.ok(references.includes("index.html spelregels/"), references.join("\n"));
    assert.ok(references.includes("index.html js/ui/daily.js"), references.join("\n"));
    assert.ok(references.includes("spelregels/index.html ../fonts/inter-latin.woff2"), references.join("\n"));
    if (kind === "preview-build") assert.ok(references.includes("index.html testpuzzels/landhuis-6x6.html"), references.join("\n"));
  });

  test(`UI-BUILD: in een ${kind} begint elke import van de browsercode met ./ of ../ en wijst ze naar een module die de build schreef (V83)`, async (t) => {
    const files = await built(t, vercelEnv);
    const modules = [...files.keys()].filter((file) => file.endsWith(".js"));
    assert.ok(modules.length > 1, "de build schreef geen browsercode");
    const imports = modules.flatMap((file) => moduleSpecifiers(files.get(file) ?? ""));
    assert.ok(imports.length > 0, "de browsercode heeft geen enkele import");
    for (const specifier of imports) assert.match(specifier, /^\.\.?\//);
    assert.deepEqual(referenceProblems(new Map(modules.map((file) => [file, files.get(file) ?? ""]))), []);
  });
}
