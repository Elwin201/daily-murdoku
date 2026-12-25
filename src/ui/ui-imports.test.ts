import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { posix } from "node:path";

/*
 * De code in src/ui/ draait ook in de browser. Ze importeert daarom alleen uit src/ui/, uit
 * het puzzelformaat (src/model/), uit de clue-predicaten (src/clues/) en uit de deductie-solver
 * (src/solver/), en geen enkele ingebouwde Node-module. De clue-predicaten horen erbij sinds
 * story F4: de browser controleert een plaatsing met de clue-predicaten (G-4, besluit V38), en
 * die zijn gedeeld (S-2). De solver hoort erbij sinds story H1: de browser maakt een hint met de
 * denkstappen van §6.2 (UI-HINT, G-4, besluit V84). Uit de verifier en de generator komt niets.
 * Dat geldt ook voor wat ze indirect binnenhaalt: een bestand uit src/model/ of src/solver/ dat
 * "node:fs" of een pakket importeert, werkt in de browser evenmin.
 *
 * Testbestanden (*.test.ts) tellen niet mee: die draaien alleen onder Node.
 *
 * De test leest de bronbestanden: `tsc` laat imports van alleen typen weg uit `dist/`, dus
 * het pad loopt vanuit `dist/ui/` terug naar `src/`.
 */
const SRC = new URL("../../src/", import.meta.url);
const ALLOWED = ["ui", "model", "clues", "solver"];

/** De .ts-bestanden (zonder *.test.ts) van src/ui/, als pad vanaf src/. */
function uiSources(): string[] {
  return readdirSync(new URL("ui/", SRC), { recursive: true, encoding: "utf8" })
    .map((file) => `ui/${file.split("\\").join("/")}`)
    .filter((file) => file.endsWith(".ts") && !file.endsWith(".test.ts"))
    .sort();
}

function read(file: string): string {
  return readFileSync(new URL(file, SRC), "utf8");
}

/** Elke import-specifier in de brontekst: `from "x"`, `import "x"`, `import("x")` en `require("x")`. */
function importSpecifiers(source: string): string[] {
  const patterns = [
    /\bfrom\s*["']([^"']+)["']/g,
    /\bimport\s*["']([^"']+)["']/g,
    /\b(?:import|require)\s*\(\s*["']([^"']+)["']/g,
  ];
  return patterns.flatMap((pattern) => [...source.matchAll(pattern)].map((match) => match[1] ?? ""));
}

/** Het pad vanaf src/ waar een relatieve import van `file` naar wijst, nog met de extensie van de import. */
function pathFromSrc(file: string, specifier: string): string {
  return posix.normalize(posix.join(posix.dirname(file), specifier));
}

/**
 * Waar een import heen wijst: de map onder src/ voor een relatief pad ("ui", "model", ...),
 * en anders de specifier zelf (een "node:"-module, een pakket, een bestand direct in src/ of
 * een pad dat src/ verlaat).
 */
function importTarget(file: string, specifier: string): string {
  if (!specifier.startsWith(".")) {
    return specifier;
  }
  const [area, ...rest] = pathFromSrc(file, specifier).split("/");
  return area === undefined || area === ".." || rest.length === 0 ? specifier : area;
}

/** De imports die niet naar src/ui/, src/model/, src/clues/ of src/solver/ wijzen, als "bestand -> specifier". */
function forbiddenImports(file: string, source: string): string[] {
  return importSpecifiers(source)
    .filter((specifier) => !ALLOWED.includes(importTarget(file, specifier)))
    .map((specifier) => `${file} -> ${specifier}`);
}

/**
 * Alle bronbestanden die vanuit `files` direct of indirect worden geïmporteerd, `files` zelf
 * inbegrepen. `sourceOf` geeft de brontekst van een bestand, of `undefined` als het niet bestaat.
 */
function reachable(files: string[], sourceOf: (file: string) => string | undefined): string[] {
  const seen = new Set<string>();
  const queue = [...files];
  for (let file = queue.pop(); file !== undefined; file = queue.pop()) {
    const source = seen.has(file) ? undefined : sourceOf(file);
    if (source === undefined) {
      continue;
    }
    seen.add(file);
    for (const specifier of importSpecifiers(source)) {
      if (specifier.startsWith(".")) {
        queue.push(pathFromSrc(file, specifier).replace(/\.js$/, ".ts"));
      }
    }
  }
  return [...seen].sort();
}

/**
 * De imports van een Node-module of een pakket in alles wat vanuit `files` bereikbaar is, als
 * "bestand -> specifier". Elke import die niet relatief is, telt: een ingebouwde Node-module
 * (met of zonder "node:") werkt niet in de browser, en een pakket laadt daar zonder bundler niet.
 */
function nodeImports(files: string[], sourceOf: (file: string) => string | undefined): string[] {
  return reachable(files, sourceOf).flatMap((file) =>
    importSpecifiers(sourceOf(file) ?? "")
      .filter((specifier) => !specifier.startsWith("."))
      .map((specifier) => `${file} -> ${specifier}`),
  );
}

function sourceOnDisk(file: string): string | undefined {
  return existsSync(new URL(file, SRC)) ? read(file) : undefined;
}

test("ALG: src/ui/ importeert alleen uit src/ui/, src/model/, de clue-predicaten (src/clues/) en de solver (src/solver/, besluit V84), dus geen node:-module en geen pakket", () => {
  assert.deepEqual(
    uiSources().flatMap((file) => forbiddenImports(file, read(file))),
    [],
  );
});

test("ALG: ook wat src/ui/ indirect importeert, gebruikt geen node:-module en geen pakket: de zinnen zijn browservrij", () => {
  assert.deepEqual(nodeImports(uiSources(), sourceOnDisk), []);
});

test("ALG: de controle ziet de bestanden van de clue-zinnen en hun imports, en slaat testbestanden over", () => {
  const files = uiSources();
  for (const expected of ["ui/clue-sentence.ts", "ui/object-names.ts"]) {
    assert.ok(files.includes(expected), expected);
  }
  assert.deepEqual(
    files.filter((file) => file.endsWith(".test.ts")),
    [],
  );
  const specifiers = importSpecifiers(read("ui/clue-sentence.ts"));
  assert.ok(specifiers.includes("./object-names.js"));
  // De zinnen gebruiken de bestaande validatie en de kamerlijst uit het gedeelde formaat (T-8, T-4).
  assert.ok(specifiers.includes("../model/validate-clues.js"));
  assert.ok(specifiers.includes("../model/names.js"));

  const all = reachable(files, sourceOnDisk);
  // De controle van een plaatsing gebruikt de clue-predicaten (G-4), en die tellen dus mee.
  for (const expected of ["ui/clue-sentence.ts", "model/validate-clues.ts", "model/names.ts", "model/catalog.ts", "ui/check-placement.ts", "clues/holds.ts", "clues/geometry.ts"]) {
    assert.ok(all.includes(expected), `${expected} is bereikbaar vanuit src/ui/`);
  }
  // De hint gebruikt de denkstappen van de solver (UI-HINT, besluit V84), en die tellen dus ook mee.
  for (const expected of ["ui/hint.ts", "solver/solve.ts", "solver/candidates.ts", "solver/clue-step.ts"]) {
    assert.ok(all.includes(expected), `${expected} is bereikbaar vanuit src/ui/`);
  }
});

test("ALG: de controle herkent een import uit node:, uit een andere map, uit src/ zelf, van buiten src/ en uit een pakket, en laat de solver toe (besluit V84)", () => {
  const source = [
    'import type { Puzzle } from "../model/puzzle.js";',
    'import { OBJECT_NAMES } from "./object-names.js";',
    'import { readFileSync } from "node:fs";',
    'import assert from "node:assert/strict";',
    'import { holds } from "../clues/holds.js";',
    'import { verifyPuzzle } from "../verifier/verify.js";',
    'import type { Step } from "../solver/solve.js";',
    'export { generateBoard } from "../generator/generate-board.js";',
    'import "../site.js";',
    'const fc = await import("fast-check");',
    'const legacy = require("../../scripts/tool.js");',
  ].join("\n");
  assert.deepEqual(forbiddenImports("ui/clue-sentence.ts", source), [
    "ui/clue-sentence.ts -> node:fs",
    "ui/clue-sentence.ts -> node:assert/strict",
    "ui/clue-sentence.ts -> ../verifier/verify.js",
    "ui/clue-sentence.ts -> ../generator/generate-board.js",
    "ui/clue-sentence.ts -> ../site.js",
    "ui/clue-sentence.ts -> fast-check",
    "ui/clue-sentence.ts -> ../../scripts/tool.js",
  ]);
});

test("ALG: de controle volgt imports door src/model/ heen en vindt daar een node:-module, ook zonder voorvoegsel, en een pakket", () => {
  const sources: Record<string, string> = {
    "ui/clue-sentence.ts": 'import { clueWellFormedErrors } from "../model/validate-clues.js";',
    "model/validate-clues.ts": 'import type { Puzzle } from "./puzzle.js";\nimport { helper } from "./helper.js";',
    "model/puzzle.ts": 'import { isRecord } from "./format.js";',
    "model/format.ts": 'const fc = await import("fast-check");\nimport { x } from "@scope/pakket/sub";',
    "model/helper.ts": 'import { readFileSync } from "node:fs";\nimport { join } from "path";',
    "model/fixture-loader.ts": 'import { readFileSync } from "node:fs";',
  };
  const sourceOf = (file: string): string | undefined => sources[file];
  assert.deepEqual(reachable(["ui/clue-sentence.ts"], sourceOf), [
    "model/format.ts",
    "model/helper.ts",
    "model/puzzle.ts",
    "model/validate-clues.ts",
    "ui/clue-sentence.ts",
  ]);
  // model/fixture-loader.ts gebruikt node:fs, maar is niet bereikbaar en telt dus niet mee.
  assert.deepEqual(nodeImports(["ui/clue-sentence.ts"], sourceOf), [
    "model/format.ts -> @scope/pakket/sub",
    "model/format.ts -> fast-check",
    "model/helper.ts -> node:fs",
    "model/helper.ts -> path",
  ]);
});
