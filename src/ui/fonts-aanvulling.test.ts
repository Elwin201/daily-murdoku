import { test, type TestContext } from "node:test";
import assert from "node:assert/strict";
import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { brotliDecompressSync } from "node:zlib";
import type { Generate } from "../generated-test-puzzles.js";
import { buildSite, type BuildResult } from "../site-builder.js";
import { loadTestPuzzles } from "../test-puzzles.js";
import { FONT_DIR, FONTS } from "./fonts.js";

/*
 * Aanvulling op fonts.test.ts en de fonttests in site-builder.test.ts (UI-FONTS, besluit V43,
 * story F8). Die controleren de bronbestanden, de @font-face-tekst en de bestandenlijst van een
 * build. Deze tests kijken naar wat een build echt oplevert, zoals de browser het zou lezen:
 * - elke @font-face in elke gebouwde pagina wijst naar een bestand dat in de build staat, met
 *   de hoofdletters van de bestandsnaam (Vercel draait op Linux);
 * - niets in de gebouwde HTML, CSS en JS vraagt iets aan een andere herkomst, in een
 *   productiebuild en in een preview-build (besluit V71: op productie geen uitzondering);
 * - elke font-family eindigt op een generieke familie, zodat de tekst bij een mislukte
 *   fontdownload niet op de standaardletter van de browser valt;
 * - de fonts bevatten minstens ASCII, "é" (uit "één", T-7) en "×" (uit "6 × 6", UI-HEAD): de
 *   Latin-subset mag, maar niet zo klein dat die tekens uit het fallback-font komen.
 * De productie-deploy wordt in CI nergens in een browser getoetst (E2E draait tegen de
 * preview, besluit V69); deze controles op de productiebuild zijn daarom het enige bewijs.
 */

const GOLDEN_DIR = fileURLToPath(new URL("../../src/fixtures/golden/", import.meta.url));
const FONT_ASSETS_DIR = fileURLToPath(new URL("../../assets/fonts/", import.meta.url));

const BUILDS = [
  { vercelEnv: "production", what: "productiebuild" },
  { vercelEnv: "preview", what: "preview-build" },
] as const;

interface Built {
  outDir: string;
  result: BuildResult;
}

/**
 * Een vervangende `generate` voor de 30 puzzels van de dag die elke build maakt (UI-DAILY):
 * geeft voor elke dagseed landhuis-6x6 terug. De echte generator kost een seconde per seed, en
 * de puzzels van de dag zijn gegevens zonder stijl of adres; ze hebben hun eigen tests in
 * src/site-builder-dagpuzzels.test.ts.
 */
const LANDHUIS = (await loadTestPuzzles(GOLDEN_DIR)).find(({ title }) => title === "landhuis-6x6") ?? assert.fail("landhuis-6x6 ontbreekt");
const dailyStub: Generate = (seed) => {
  assert.ok(seed.startsWith("daily-murdoku:"), `onverwachte seed ${seed}`);
  return { puzzle: LANDHUIS.puzzle, solution: LANDHUIS.solution, attempt: 1, rejected: [] };
};

/** Bouwt de site in een tijdelijke map, zonder gegenereerde testpuzzels (`testSeeds: []`): die kosten een seconde per seed en hebben dezelfde pagina-opmaak. */
async function build(t: TestContext, vercelEnv: string): Promise<Built> {
  const outDir = mkdtempSync(join(tmpdir(), "daily-murdoku-fonts-"));
  t.after(() => rmSync(outDir, { recursive: true, force: true }));
  const result = await buildSite({ vercelEnv, outDir, fixtureDir: GOLDEN_DIR, testSeeds: [], generate: dailyStub });
  return { outDir, result };
}

function filesIn(dir: string): string[] {
  return readdirSync(dir, { recursive: true, encoding: "utf8" })
    .filter((entry) => statSync(join(dir, entry)).isFile())
    .map((entry) => entry.split("\\").join("/"))
    .sort();
}

/** De CSS van een pagina: elk `<style>`-element. */
function styleOf(html: string): string {
  return [...html.matchAll(/<style>([\s\S]*?)<\/style>/g)].map((match) => match[1] ?? "").join("\n");
}

// --- 1 en 27: de fontbestanden in de build ------------------------------------------------

for (const { vercelEnv, what } of BUILDS) {
  test(`UI-FONTS: een ${what} bevat van Fraunces en van Inter een echt woff2-bestand van een redelijke grootte, naast zijn licentie`, async (t) => {
    const { outDir } = await build(t, vercelEnv);
    for (const { family, file, license } of FONTS) {
      const path = join(outDir, FONT_DIR, file);
      assert.ok(existsSync(path), `${family}: ${FONT_DIR}/${file} staat niet in de build`);
      const font = readFileSync(path);
      assert.equal(font.subarray(0, 4).toString("latin1"), "wOF2", `${file} is geen woff2-bestand`);
      assert.ok(font.length > 1024, `${file} is verdacht klein: ${font.length} bytes`);
      assert.ok(existsSync(join(outDir, FONT_DIR, license)), `${family}: ${FONT_DIR}/${license} staat niet naast het font`);
      const text = readFileSync(join(outDir, FONT_DIR, license), "utf8");
      assert.match(text, /SIL OPEN FONT LICENSE/i);
      assert.match(text, /Version 1\.1/);
    }
    // Er zijn precies twee families: de fonts zijn niet per ongeluk dezelfde bytes onder twee namen.
    const [first, second] = FONTS.map(({ file }) => readFileSync(join(outDir, FONT_DIR, file)));
    assert.ok(first !== undefined && second !== undefined && !first.equals(second));
  });
}

// --- 2: @font-face verwijst naar een bestand dat in de build staat ---------------------------

for (const { vercelEnv, what } of BUILDS) {
  test(`UI-FONTS: in een ${what} wijst elke @font-face van elke pagina naar een font op de eigen site dat in de build staat, met precies de hoofdletters van de bestandsnaam`, async (t) => {
    const { outDir } = await build(t, vercelEnv);
    const files = new Set(filesIn(outDir));
    const pages = [...files].filter((file) => file.endsWith(".html"));
    assert.ok(pages.length >= 2, "verwacht minstens de startpagina en de spelregels");
    for (const page of pages) {
      const css = styleOf(readFileSync(join(outDir, page), "utf8"));
      const faces = [...css.matchAll(/@font-face\s*\{([^}]*)\}/g)].map((match) => match[1] ?? "");
      assert.deepEqual(
        faces.map((face) => /font-family:\s*"([^"]+)"/.exec(face)?.[1]).sort(),
        ["Fraunces", "Inter"],
        `${page}: verwacht een @font-face voor Fraunces en een voor Inter`,
      );
      assert.doesNotMatch(css, /@import/i, `${page}: een @import haalt een stylesheet op`);
      for (const face of faces) {
        const sources = [...face.matchAll(/url\(\s*["']?([^"')]*)["']?\s*\)/g)].map((match) => match[1] ?? "");
        assert.equal(sources.length, 1, `${page}: elke @font-face heeft één bron`);
        for (const source of sources) {
          assert.doesNotMatch(source, /^(?:[a-z][a-z0-9+.-]*:|\/\/)/i, `${page}: ${source} is geen pad op de eigen site`);
          // Zoals een browser een relatief adres oplost: vanaf de map van de pagina.
          const target = resolve("/site", dirname(page), source);
          assert.ok(target.startsWith(`/site${sep}`), `${page}: ${source} komt buiten de site uit`);
          const inBuild = target.slice("/site/".length);
          assert.ok(files.has(inBuild), `${page}: ${source} wijst naar ${inBuild}, en dat staat niet in de build (hoofdlettergevoelig)`);
          assert.ok(inBuild.endsWith(".woff2"), `${page}: ${source} is geen woff2-bestand`);
        }
      }
    }
  });
}

// --- 3 en 27: geen verwijzing naar een andere herkomst ---------------------------------------

/** Een HTML-tag met de naam van zijn element en zijn attributen, zoals ze er staan. */
function tags(html: string): Array<{ name: string; attributes: Map<string, string> }> {
  return [...html.matchAll(/<([a-z][a-z0-9-]*)\b([^>]*)>/gi)].map((match) => ({
    name: (match[1] ?? "").toLowerCase(),
    attributes: new Map(
      [...(match[2] ?? "").matchAll(/([a-z][a-z0-9:-]*)\s*=\s*(?:"([^"]*)"|'([^']*)')/gi)].map((attribute) => [
        (attribute[1] ?? "").toLowerCase(),
        attribute[2] ?? attribute[3] ?? "",
      ]),
    ),
  }));
}

const EXTERNAL = /^(?:[a-z][a-z0-9+.-]*:|\/\/)/i;
/** Attributen waarmee een element iets ophaalt of verstuurt. `href` van een `<a>` is een link, geen verzoek, en telt apart. */
const FETCHING_ATTRIBUTES = ["src", "srcset", "href", "action", "formaction", "poster", "data", "ping", "manifest", "imagesrcset"];

for (const { vercelEnv, what } of BUILDS) {
  test(`UI-FONTS: niets in een ${what} (HTML, CSS en JS) vraagt iets aan een andere herkomst dan de eigen site; gewone links mogen wel naar buiten`, async (t) => {
    const { outDir } = await build(t, vercelEnv);
    const files = filesIn(outDir);
    const code = files.filter((file) => /\.(?:html|css|js|mjs)$/.test(file));
    assert.ok(code.some((file) => file.endsWith(".html")));
    for (const file of code) {
      const text = readFileSync(join(outDir, file), "utf8");
      if (file.endsWith(".html")) {
        for (const { name, attributes } of tags(text)) {
          for (const attribute of FETCHING_ATTRIBUTES) {
            const value = attributes.get(attribute);
            if (value === undefined || (name === "a" && attribute === "href")) continue;
            assert.doesNotMatch(value.trim(), EXTERNAL, `${file}: <${name} ${attribute}="${value}"> vraagt iets aan een andere herkomst`);
          }
          const rel = attributes.get("rel");
          assert.ok(
            rel === undefined || !/preconnect|dns-prefetch|prefetch|prerender/i.test(rel),
            `${file}: <${name} rel="${rel}"> legt een verbinding met een andere herkomst`,
          );
        }
        // Inline CSS en inline JS: geen @import en geen url() met een herkomst.
        const css = styleOf(text);
        assert.doesNotMatch(css, /@import/i, `${file}: @import`);
        for (const match of css.matchAll(/url\(\s*["']?([^"')]*)["']?\s*\)/g)) {
          assert.doesNotMatch(match[1] ?? "", EXTERNAL, `${file}: url(${match[1]}) in de stijl`);
        }
        // Een http(s)-adres of protocolloos adres mag in de HTML alleen als de href van een <a>.
        const withoutLinks = text.replace(/<a\b[^>]*>/gi, "<a>");
        assert.doesNotMatch(withoutLinks, /https?:\/\//i, `${file}: een http(s)-adres buiten een link`);
        assert.doesNotMatch(withoutLinks, /(?:["'(=\s])\/\/[a-z0-9]/i, `${file}: een protocolloos adres buiten een link`);
      } else {
        assert.doesNotMatch(text, /https?:\/\//i, `${file}: een http(s)-adres in de code`);
        assert.doesNotMatch(text, /@import/i, `${file}: @import`);
        for (const match of text.matchAll(/url\(\s*["']?([^"')]*)["']?\s*\)/g)) {
          assert.doesNotMatch(match[1] ?? "", EXTERNAL, `${file}: url(${match[1]})`);
        }
      }
    }
  });
}

// --- 5: elke font-family eindigt op een generieke familie ------------------------------------

const GENERIC = ["serif", "sans-serif", "monospace", "cursive", "fantasy", "system-ui", "ui-serif", "ui-sans-serif", "ui-monospace", "ui-rounded"];

for (const { vercelEnv, what } of BUILDS) {
  test(`ALG: in een ${what} eindigt elke font-family-declaratie op een generieke familie, Fraunces op serif en Inter op sans-serif`, async (t) => {
    const { outDir } = await build(t, vercelEnv);
    const pages = filesIn(outDir).filter((file) => file.endsWith(".html"));
    let seen = { fraunces: 0, inter: 0 };
    for (const page of pages) {
      // De @font-face-regels geven één naam, geen lijst met fallback.
      const css = styleOf(readFileSync(join(outDir, page), "utf8")).replace(/@font-face\s*\{[^}]*\}/g, "");
      for (const match of css.matchAll(/font-family\s*:\s*([^;}]+)/g)) {
        const families = (match[1] ?? "").split(",").map((family) => family.trim().replace(/^["']|["']$/g, ""));
        const last = families.at(-1) ?? "";
        assert.ok(GENERIC.includes(last), `${page}: font-family "${match[1]}" eindigt niet op een generieke familie`);
        if (families.includes("Fraunces")) {
          assert.equal(last, "serif", `${page}: Fraunces valt niet terug op serif`);
          seen = { ...seen, fraunces: seen.fraunces + 1 };
        }
        if (families.includes("Inter")) {
          assert.equal(last, "sans-serif", `${page}: Inter valt niet terug op sans-serif`);
          seen = { ...seen, inter: seen.inter + 1 };
        }
      }
      // Een `font`-afkorting zonder eigen familie erft die van de pagina.
      for (const match of css.matchAll(/(?<![-\w])font\s*:\s*([^;}]+)/g)) {
        assert.equal((match[1] ?? "").trim(), "inherit", `${page}: font:${match[1]} zet een eigen familie of reset de familie`);
      }
    }
    assert.ok(seen.fraunces >= 2 && seen.inter >= 2, `te weinig font-family-declaraties met de zelf gehoste fonts: ${JSON.stringify(seen)}`);
  });
}

// --- 12: de fonts dekken de tekens van de pagina ---------------------------------------------

/** De tekens in de cmap van een woff2-bestand (W3C WOFF 2.0, §4 en §5; OpenType cmap, formaat 4 en 12). */
function woff2CodePoints(font: Buffer): Set<number> {
  assert.equal(font.subarray(0, 4).toString("latin1"), "wOF2");
  const numTables = font.readUInt16BE(12);
  const compressedSize = font.readUInt32BE(20);
  // De tabellen met hun tag en de lengte in de gecomprimeerde stroom (WOFF2 §5, UIntBase128 en bekende tags).
  const knownTags = ["cmap", "head", "hhea", "hmtx", "maxp", "name", "OS/2", "post", "cvt ", "fpgm", "glyf", "loca", "prep"];
  let pos = 48;
  const base128 = (): number => {
    let value = 0;
    for (let i = 0; i < 5; i++) {
      const byte = font.readUInt8(pos++);
      value = value * 128 + (byte & 0x7f);
      if ((byte & 0x80) === 0) return value;
    }
    throw new Error("ongeldige UIntBase128");
  };
  const tables: Array<{ tag: string; offset: number; length: number }> = [];
  let offset = 0;
  for (let i = 0; i < numTables; i++) {
    const flags = font.readUInt8(pos++);
    const index = flags & 0x3f;
    const version = flags >> 6;
    let tag: string;
    if (index === 0x3f) {
      tag = font.subarray(pos, pos + 4).toString("latin1");
      pos += 4;
    } else {
      tag = knownTags[index] ?? `#${index}`;
    }
    const original = base128();
    // glyf en loca zijn getransformeerd bij versie 0, hmtx bij versie 1; de rest nooit (versie 0).
    const transformed = tag === "glyf" || tag === "loca" ? version === 0 : tag === "hmtx" ? version === 1 : false;
    const length = transformed ? base128() : original;
    tables.push({ tag, offset, length });
    offset += length;
  }
  const data = brotliDecompressSync(font.subarray(pos, pos + compressedSize));
  const cmapTable = tables.find(({ tag }) => tag === "cmap");
  assert.ok(cmapTable !== undefined, "het font heeft geen cmap");
  const cmap = data.subarray(cmapTable.offset, cmapTable.offset + cmapTable.length);
  const points = new Set<number>();
  const records = cmap.readUInt16BE(2);
  for (let i = 0; i < records; i++) {
    const sub = cmap.subarray(cmap.readUInt32BE(4 + i * 8 + 4));
    const format = sub.readUInt16BE(0);
    if (format === 4) {
      const segments = sub.readUInt16BE(6) / 2;
      const ends = 14;
      const starts = ends + segments * 2 + 2;
      for (let s = 0; s < segments; s++) {
        const end = sub.readUInt16BE(ends + s * 2);
        for (let code = sub.readUInt16BE(starts + s * 2); code <= end && code < 0xffff; code++) points.add(code);
      }
    } else if (format === 12) {
      const groups = sub.readUInt32BE(12);
      for (let g = 0; g < groups; g++) {
        const start = sub.readUInt32BE(16 + g * 12);
        const end = sub.readUInt32BE(16 + g * 12 + 4);
        for (let code = start; code <= end; code++) points.add(code);
      }
    }
  }
  return points;
}

for (const { family, file } of FONTS) {
  test(`UI-FONTS: ${family} bevat ASCII, "é" (uit "één", T-7) en "×" (uit "6 × 6", UI-HEAD), zodat die tekens niet uit een ander font komen`, () => {
    const points = woff2CodePoints(readFileSync(join(FONT_ASSETS_DIR, file)));
    const missing: string[] = [];
    for (let code = 0x20; code <= 0x7e; code++) if (!points.has(code)) missing.push(`U+${code.toString(16).toUpperCase().padStart(4, "0")}`);
    for (const char of ["é", "×"]) if (!points.has(char.codePointAt(0) ?? 0)) missing.push(char);
    assert.deepEqual(missing, [], `${file} mist tekens`);
    // De lezer zelf klopt: een teken dat zeker niet in een Latin-subset zit, staat er niet in.
    assert.ok(!points.has(0x4e2d), "de cmap-lezer meldt een CJK-teken dat er niet kan zijn");
    assert.ok(!points.has(0x0416), "de cmap-lezer meldt een Cyrillisch teken dat er niet kan zijn");
  });
}
