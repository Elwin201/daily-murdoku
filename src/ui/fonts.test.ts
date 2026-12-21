import { test } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync, readdirSync } from "node:fs";
import { FONT_DIR, FONTS, fontFaceCss } from "./fonts.js";

/*
 * De fonts van de site (spec UI-FONTS, besluit V43): Fraunces en Inter als woff2 in de repo,
 * met hun SIL Open Font License ernaast, en `@font-face`-regels die alleen naar de eigen site
 * verwijzen. De test leest assets/fonts/ vanuit dist/ui/.
 */
const ASSETS = new URL("../../assets/fonts/", import.meta.url);

/** Elke `@font-face { ... }` in `css`. */
function fontFaces(css: string): string[] {
  return [...css.matchAll(/@font-face\s*\{([^}]*)\}/g)].map((match) => match[1] ?? "");
}

test("UI-FONTS: de site heeft Fraunces voor de koppen en Inter voor de tekst, elk in één eigen woff2-bestand", () => {
  assert.deepEqual(
    FONTS.map(({ family }) => family),
    ["Fraunces", "Inter"],
  );
  assert.equal(new Set(FONTS.map(({ file }) => file)).size, FONTS.length);
  for (const { file } of FONTS) assert.match(file, /^[a-z0-9-]+\.woff2$/);
});

test("UI-FONTS: elk font staat als echt woff2-bestand in assets/fonts, met zijn SIL Open Font License ernaast", () => {
  for (const { family, file, license } of FONTS) {
    const font = readFileSync(new URL(file, ASSETS));
    // Een woff2-bestand begint met de handtekening "wOF2" (W3C WOFF 2.0, §3).
    assert.equal(font.subarray(0, 4).toString("latin1"), "wOF2", `${file} is geen woff2-bestand`);
    // Het veld `length` van de kop (bytes 8 tot en met 11) is de lengte van het hele bestand.
    assert.equal(font.readUInt32BE(8), font.length, `${file} is niet volledig`);
    const text = readFileSync(new URL(license, ASSETS), "utf8");
    assert.match(text, new RegExp(`^Copyright \\d{4} The ${family} Project Authors`));
    assert.match(text, /SIL Open Font License, Version 1\.1/);
  }
});

test("UI-FONTS: in assets/fonts staan alleen de fonts van de site en hun licenties", () => {
  const expected = FONTS.flatMap(({ file, license }) => [file, license]);
  const found = readdirSync(ASSETS).filter((file) => file !== "README.md");
  assert.deepEqual(found.sort(), [...new Set(expected)].sort());
});

for (const toRoot of ["", "../"]) {
  test(`UI-FONTS: elke @font-face verwijst alleen naar een font in ${FONT_DIR}/ van de eigen site, met een relatief pad (vanaf "${toRoot}")`, () => {
    const css = fontFaceCss(toRoot);
    const faces = fontFaces(css);
    assert.deepEqual(
      faces.map((face) => /font-family:\s*"([^"]+)"/.exec(face)?.[1]),
      FONTS.map(({ family }) => family),
    );
    for (const [index, face] of faces.entries()) {
      const font = FONTS[index];
      assert.ok(font !== undefined);
      const urls = [...face.matchAll(/url\(\s*"?([^")]*)"?\s*\)/g)].map((match) => match[1]);
      assert.deepEqual(urls, [`${toRoot}${FONT_DIR}/${font.file}`]);
      assert.match(face, /format\("woff2"\)/);
      assert.match(face, new RegExp(`font-weight:\\s*${font.weight}`));
    }
    // Buiten de @font-face-regels staat er niets, en nergens een herkomst of een import.
    assert.equal(css.replace(/@font-face\s*\{[^}]*\}/g, "").trim(), "");
    assert.doesNotMatch(css, /https?:|\/\/|@import|local\(/i);
  });
}

test("ALG: de README van assets/fonts noemt bij elk font de sha256 van het bestand in de repo", () => {
  const readme = readFileSync(new URL("README.md", ASSETS), "utf8");
  for (const { file } of FONTS) {
    const hash = createHash("sha256").update(readFileSync(new URL(file, ASSETS))).digest("hex");
    const row = readme.split("\n").find((line) => line.startsWith(`| \`${file}\``));
    assert.ok(row, `geen rij voor ${file} in de README`);
    assert.ok(row.includes(`\`${hash}\``), `de README noemt voor ${file} niet de sha256 ${hash}`);
  }
});

test("ALG: fontFaceCss geeft twee keer dezelfde tekst", () => {
  assert.equal(fontFaceCss("../"), fontFaceCss("../"));
});
