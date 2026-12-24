import { test, type TestContext } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, posix } from "node:path";
import { fileURLToPath } from "node:url";
import { PublicationError, type Published } from "./publish/generate.js";
import type { Generate } from "./generated-test-puzzles.js";
import { buildSite } from "./site-builder.js";
import { loadTestPuzzles } from "./test-puzzles.js";

/*
 * Aanvulling op src/site-relatief.test.ts (spec UI-BUILD, UI-FONTS, besluit V83): de site staat
 * op GitHub Pages onder de submap /daily-murdoku/ en verwijst alleen relatief naar haar eigen
 * bestanden. De eerste test leest alleen href, src en url(...). Deze leest elke plek waar een
 * verwijzing kan staan (ook srcset, action, <base>, meta refresh, @import, inline scripts,
 * dynamische imports en tekst in de browsercode die op een pad lijkt), voor een productiebuild
 * én een preview-build mét de pagina's van de gegenereerde testpuzzels, en lost elke
 * verwijzing op vanaf de submap én vanaf de root.
 */
const GOLDEN_DIR = fileURLToPath(new URL("../src/fixtures/golden/", import.meta.url));
const MOMENT = new Date("2026-12-21T10:00:00Z");
const SUBMAP = new URL("https://voorbeeld.test/daily-murdoku/");
const ROOT = new URL("https://voorbeeld.test/");

const LANDHUIS = (await loadTestPuzzles(GOLDEN_DIR)).find(({ title }) => title === "landhuis-6x6") ?? assert.fail("landhuis-6x6 ontbreekt");
const published = (): Published => ({ puzzle: LANDHUIS.puzzle, solution: LANDHUIS.solution, attempt: 1, rejected: [] });
/** Elke seed geeft landhuis-6x6, behalve "preview:3": die wordt afgekeurd (de lijst toont dan "Geen puzzel"). */
const generate: Generate = (seed) => {
  if (seed === "preview:3") throw new PublicationError(seed, [{ seed, candidate: false, reasons: [{ rule: "G-3", message: "geen puzzel" }] }]);
  return published();
};

// --- Waar een verwijzing kan staan ------------------------------------------------------------

const URL_ATTRIBUTES = ["href", "src", "action", "formaction", "poster", "data", "cite", "background", "manifest", "longdesc", "xlink:href"];

/** De adressen in `srcset`-waarden: het eerste woord van elk kandidaat-adres. */
function srcsetUrls(value: string): string[] {
  return value.split(",").flatMap((candidate) => candidate.trim().split(/\s+/).slice(0, 1));
}

/** De adressen in `url(...)` en `@import` in een stuk CSS. */
function cssReferences(css: string): string[] {
  const urls = [...css.matchAll(/\burl\(\s*(?:"([^"]*)"|'([^']*)'|([^)\s]*))\s*\)/gi)].map((match) => match[1] ?? match[2] ?? match[3] ?? "");
  const imports = [...css.matchAll(/@import\s*(?:url\(\s*)?(?:"([^"]*)"|'([^']*)')/gi)].map((match) => match[1] ?? match[2] ?? "");
  return [...urls, ...imports];
}

/** De specifiers van statische en dynamische imports en `export ... from` in JavaScript. */
function importSpecifiers(code: string): string[] {
  return [
    ...code.matchAll(/(?:^|[\s;}])(?:import|export)\b[^;'"`]*?\bfrom\s*["'`]([^"'`]+)["'`]/g),
    ...code.matchAll(/(?:^|[\s;}])import\s*["'`]([^"'`]+)["'`]/g),
    ...code.matchAll(/\bimport\s*\(\s*["'`]([^"'`]+)["'`]/g),
  ].map((match) => match[1] ?? "");
}

/** Tekst in JavaScript die op een adres lijkt: een string die met `/`, `//` of een schema begint. */
function pathLikeStrings(code: string): string[] {
  return [...code.matchAll(/(["'`])((?:\/[A-Za-z0-9._~-]|\/\/|https?:)[^"'`\s]*)\1/g)].map((match) => match[2] ?? "");
}

/** Alles in een HTML-bestand dat naar een ander bestand kan verwijzen, als verwijzing of als bevinding. */
function htmlReferences(html: string): { references: string[]; findings: string[] } {
  const references: string[] = [];
  const findings: string[] = [];
  for (const name of URL_ATTRIBUTES) {
    const pattern = new RegExp(`(?<![\\w:-])${name.replace(":", "\\:")}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s>"']+))`, "gi");
    for (const match of html.matchAll(pattern)) references.push(match[1] ?? match[2] ?? match[3] ?? "");
  }
  for (const match of html.matchAll(/\bsrcset\s*=\s*(?:"([^"]*)"|'([^']*)')/gi)) references.push(...srcsetUrls(match[1] ?? match[2] ?? ""));
  for (const match of html.matchAll(/\bping\s*=\s*(?:"([^"]*)"|'([^']*)')/gi)) references.push(...(match[1] ?? match[2] ?? "").split(/\s+/).filter(Boolean));
  if (/<base[\s>]/i.test(html)) findings.push("<base> in de pagina");
  for (const match of html.matchAll(/<meta\b[^>]*>/gi)) {
    if (/http-equiv\s*=\s*["']?refresh/i.test(match[0])) findings.push(`meta refresh: ${match[0]}`);
  }
  for (const match of html.matchAll(/<style\b[^>]*>([\s\S]*?)<\/style>/gi)) references.push(...cssReferences(match[1] ?? ""));
  for (const match of html.matchAll(/\bstyle\s*=\s*(?:"([^"]*)"|'([^']*)')/gi)) references.push(...cssReferences(match[1] ?? match[2] ?? ""));
  for (const match of html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/gi)) {
    if (/type\s*=\s*["']?application\/json/i.test(match[1] ?? "")) continue;
    const code = match[2] ?? "";
    references.push(...importSpecifiers(code));
    for (const text of pathLikeStrings(code)) findings.push(`inline script: ${text}`);
  }
  return { references, findings };
}

/** Het bestand van de site waar een URL naartoe wijst, gezien vanaf `site`; `undefined` buiten de site. */
function fileOf(url: URL, site: URL): string | undefined {
  if (url.origin !== site.origin || !url.pathname.startsWith(site.pathname)) return undefined;
  const path = decodeURIComponent(url.pathname.slice(site.pathname.length));
  return path === "" || path.endsWith("/") ? `${path}index.html` : path;
}

const pageUrl = (file: string, site: URL): URL => new URL(file.replace(/(^|\/)index\.html$/, "$1"), site);

/**
 * Elke plek in de site waar een verwijzing niet relatief is, buiten de site uitkomt of naar een
 * bestand wijst dat de build niet schreef, als "bestand: tekst (reden)". De verwijzingen worden
 * vanaf de submap en vanaf de root opgelost. Telt hoeveel verwijzingen ze zag in `seen`.
 */
function problemsIn(files: ReadonlyMap<string, string>, seen: { count: number } = { count: 0 }): string[] {
  const problems: string[] = [];
  for (const [file, text] of files) {
    const extension = posix.extname(file);
    let references: string[] = [];
    if (extension === ".html") {
      const found = htmlReferences(text);
      references = found.references;
      problems.push(...found.findings.map((finding) => `${file}: ${finding}`));
    } else if (extension === ".css") references = cssReferences(text);
    else if (extension === ".js") {
      references = importSpecifiers(text);
      problems.push(...pathLikeStrings(text).map((found) => `${file}: ${found} (tekst die op een adres lijkt)`));
    }
    for (const reference of references) {
      seen.count += 1;
      if (/^(\/|[a-z][a-z0-9+.-]*:)/i.test(reference)) {
        problems.push(`${file}: ${reference} (geen relatief adres)`);
        continue;
      }
      if (extension === ".js" && !/^\.\.?\//.test(reference)) {
        problems.push(`${file}: ${reference} (een import begint niet met ./ of ../)`);
        continue;
      }
      for (const site of [SUBMAP, ROOT]) {
        const target = fileOf(new URL(reference, pageUrl(file, site)), site);
        if (target === undefined) problems.push(`${file}: ${reference} (komt buiten ${site.pathname} uit)`);
        else if (!files.has(target)) problems.push(`${file}: ${reference} (wijst vanaf ${site.pathname} naar ${target}, dat de build niet schreef)`);
      }
    }
  }
  return problems;
}

// --- De controle zelf: ze vangt elke vorm -----------------------------------------------------

const BAD_FILES: ReadonlyArray<readonly [what: string, files: ReadonlyArray<readonly [string, string]>, expected: RegExp]> = [
  ["een absolute link", [["index.html", '<a href="/spelregels/">x</a>']], /index\.html: \/spelregels\/ \(geen relatief adres\)/],
  ["een srcset met een absoluut adres", [["index.html", '<img srcset="a.png 1x, /b.png 2x" alt="">'], ["a.png", ""]], /index\.html: \/b\.png/],
  ["een formulier met een absolute action", [["index.html", "<form action='/zoek'></form>"]], /index\.html: \/zoek/],
  ["een poster met een schema", [["index.html", '<video poster="https://x.test/p.png"></video>']], /index\.html: https:\/\/x\.test\/p\.png/],
  ["een <base>", [["index.html", '<base href="spelregels/">']], /index\.html: <base> in de pagina/],
  ["een meta refresh", [["index.html", '<meta http-equiv="refresh" content="0; url=/nieuw/">']], /index\.html: meta refresh/],
  ["een @import in een stijl in de pagina", [["index.html", '<style>@import "/stijl.css";</style>']], /index\.html: \/stijl\.css/],
  ["een url() in een style-attribuut", [["index.html", '<div style="background:url(/a.png)"></div>']], /index\.html: \/a\.png/],
  ["een @import in een CSS-bestand", [["stijl.css", "@import url('/x.css');"]], /stijl\.css: \/x\.css/],
  ["een url() in een CSS-bestand", [["stijl.css", '@font-face { src: url("/fonts/x.woff2"); }']], /stijl\.css: \/fonts\/x\.woff2/],
  ["een dynamische import", [["js/a.js", 'const m = await import("/js/b.js");'], ["js/b.js", ""]], /js\/a\.js: \/js\/b\.js/],
  ["een kale import", [["js/a.js", 'import { b } from "b";']], /js\/a\.js: b \(een import begint niet met \.\/ of \.\.\/\)/],
  ["een pad in een tekst van de browsercode", [["js/a.js", 'link.href = "/spelregels/";']], /js\/a\.js: \/spelregels\/ \(tekst die op een adres lijkt\)/],
  ["een fetch naar een absoluut adres", [["js/a.js", "fetch(`/data/puzzels.json`);"]], /js\/a\.js: \/data\/puzzels\.json/],
  ["een import in een inline module", [["index.html", '<script type="module">import "/js/x.js";</script>'], ["js/x.js", ""]], /index\.html: \/js\/x\.js/],
  ["een tekst in een inline script", [["index.html", '<script>location = "/spelregels/";</script>']], /index\.html: inline script: \/spelregels\//],
  ["een verwijzing die uit de submap ontsnapt", [["spelregels/index.html", '<a href="../../">x</a>']], /spelregels\/index\.html: \.\.\/\.\.\/ \(komt buiten \/daily-murdoku\/ uit\)/],
  ["een verwijzing naar een bestand dat er niet is", [["index.html", '<script src="js/weg.js"></script>']], /index\.html: js\/weg\.js \(wijst vanaf \/daily-murdoku\/ naar js\/weg\.js/],
];

for (const [what, files, expected] of BAD_FILES) {
  test(`UI-BUILD: de controle op verwijzingen vangt ${what}, en noemt bestand en tekst`, () => {
    const problems = problemsIn(new Map(files));
    assert.ok(problems.some((problem) => expected.test(problem)), `geen bevinding die ${expected} past in: ${JSON.stringify(problems)}`);
  });
}

test("UI-BUILD: de controle op verwijzingen laat een goede kleine site door en telt wat ze zag, zodat een lege controle opvalt", () => {
  const seen = { count: 0 };
  const files = new Map([
    ["index.html", '<link rel="stylesheet" href="stijl.css"><a href="spelregels/">x</a><script type="module" src="js/a.js"></script><script type="application/json" id="d">{"a":"/geen/adres"}</script>'],
    ["spelregels/index.html", '<a href="../">terug</a><style>@font-face { src: url(../fonts/f.woff2); }</style>'],
    ["stijl.css", "@import 'fonts.css'; body { background: url('a.png'); }"],
    ["fonts.css", ""],
    ["a.png", ""],
    ["fonts/f.woff2", ""],
    ["js/a.js", 'import { b } from "./b.js"; const t = "geen / pad"; const re = /^\\/x/; export { c } from "./c.js"; const m = await import("./c.js");'],
    ["js/b.js", ""],
    ["js/c.js", ""],
  ]);
  assert.deepEqual(problemsIn(files, seen), []);
  // 2 links + stijl + script + font + 2 imports ... elke verwijzing wordt geteld, ook die in CSS en JS.
  assert.ok(seen.count >= 10, `de controle zag maar ${seen.count} verwijzingen`);
});

// --- De gebouwde site ------------------------------------------------------------------------

function tempDir(t: TestContext): string {
  const dir = mkdtempSync(join(tmpdir(), "site-relatief-aanvulling-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  return dir;
}

async function built(t: TestContext, vercelEnv: string | undefined): Promise<Map<string, string>> {
  const outDir = tempDir(t);
  const result = await buildSite({ vercelEnv, outDir, fixtureDir: GOLDEN_DIR, generate, now: MOMENT });
  // Alle bestanden van de build, zodat een verwijzing naar een font ook een bestand vindt; alleen HTML, CSS en JavaScript worden gelezen.
  return new Map(result.files.map((file) => [file, /\.(html|css|js)$/.test(file) ? readFileSync(join(outDir, file), "utf8") : ""]));
}

test("UI-BUILD: in een productiebuild is elke verwijzing, in HTML, CSS en browsercode, relatief en komt ze vanaf de submap en vanaf de root bij een bestand van de build (V83, UI-FONTS)", async (t) => {
  const files = await built(t, undefined);
  const seen = { count: 0 };
  assert.deepEqual(problemsIn(files, seen), []);
  assert.ok(seen.count >= 40, `de controle zag maar ${seen.count} verwijzingen`);
  assert.ok(!files.has("testpuzzels/landhuis-6x6.html") && ![...files.keys()].some((file) => file.startsWith("testpuzzels/")));
});

test("UI-BUILD: in een preview-build is elke verwijzing relatief, ook op de pagina van elke golden fixture en van elke gegenereerde testpuzzel, en in de lijst met 'Geen puzzel' (V83, UI-PREVIEW)", async (t) => {
  const files = await built(t, "preview");
  const pages = [...files.keys()].filter((file) => file.startsWith("testpuzzels/"));
  // 4 golden fixtures en 13 testseeds, waarvan één zonder puzzel.
  assert.equal(pages.length, 4 + 12, pages.join(", "));
  assert.ok(files.get("index.html")?.includes("Geen puzzel"), "de startpagina toont de afgekeurde seed niet");
  const seen = { count: 0 };
  assert.deepEqual(problemsIn(files, seen), []);
  assert.ok(seen.count >= 100, `de controle zag maar ${seen.count} verwijzingen`);
  // Een pagina in testpuzzels/ verwijst één map omhoog naar de fonts en de browsercode.
  const page = files.get("testpuzzels/preview-1.html") ?? assert.fail("preview-1 ontbreekt");
  assert.ok(htmlReferences(page).references.includes("../fonts/inter-latin.woff2"), "de testpuzzel verwijst niet relatief naar de fonts");
});
