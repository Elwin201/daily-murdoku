import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { posix } from "node:path";

/*
 * S-2: de generator deelt geen code met de verifier. Hij gebruikt het puzzelformaat
 * (src/model/), de clue-predicaten (src/clues/) en eventueel de deductie-solver
 * (src/solver/), maar nooit de verifier en geen testhulp. Alleen de testbestanden van de
 * generator roepen de verifier aan, als onafhankelijk orakel.
 *
 * De test leest de bronbestanden: `tsc` laat imports van alleen typen weg uit `dist/`, dus
 * het pad loopt vanuit `dist/generator/` terug naar `src/`.
 */
const GENERATOR = new URL("../../src/generator/", import.meta.url);
const ALLOWED = ["node:", "generator", "model", "clues", "solver"];

/** De .ts-bestanden van src/generator/ zonder de testbestanden, met hun brontekst. */
function generatorSources(): Array<{ file: string; source: string }> {
  return readdirSync(GENERATOR, { recursive: true, encoding: "utf8" })
    .map((file) => file.split("\\").join("/"))
    .filter((file) => file.endsWith(".ts") && !file.endsWith(".test.ts"))
    .sort()
    .map((file) => ({ file, source: readFileSync(new URL(file, GENERATOR), "utf8") }));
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

/** Het pad van een relatieve import vanaf src/, voor een bestand in src/generator/. */
function pathFromSrc(file: string, specifier: string): string {
  return posix.normalize(posix.join("generator", posix.dirname(file), specifier));
}

/**
 * Waar een import heen wijst: "node:" voor een ingebouwde module, de map onder src/ voor een
 * relatief pad ("model", "clues", ...), en anders de specifier zelf (een pakket, een bestand
 * direct in src/ of een pad dat src/ verlaat).
 */
function importTarget(file: string, specifier: string): string {
  if (specifier.startsWith("node:")) {
    return "node:";
  }
  if (!specifier.startsWith(".")) {
    return specifier;
  }
  const [area, ...rest] = pathFromSrc(file, specifier).split("/");
  return area === undefined || area === ".." || rest.length === 0 ? specifier : area;
}

/** De imports die niet naar een toegestane map wijzen, als "bestand -> specifier". */
function forbiddenImports(file: string, source: string): string[] {
  return importSpecifiers(source)
    .filter((specifier) => !ALLOWED.includes(importTarget(file, specifier)))
    .map((specifier) => `${file} -> ${specifier}`);
}

/** De imports van testhulp: een bestand met "fixture" in de naam, of iets in een map `fixtures/`. */
function fixtureImports(file: string, source: string): string[] {
  return importSpecifiers(source)
    .filter((specifier) => {
      if (!specifier.startsWith(".")) {
        return false;
      }
      const segments = pathFromSrc(file, specifier).split("/");
      return segments.slice(0, -1).includes("fixtures") || (segments.at(-1) ?? "").includes("fixture");
    })
    .map((specifier) => `${file} -> ${specifier}`);
}

test("S-2: src/generator/ importeert alleen uit node:, src/generator/, src/model/, src/clues/ en src/solver/, dus niets uit de verifier", () => {
  assert.deepEqual(
    generatorSources().flatMap(({ file, source }) => forbiddenImports(file, source)),
    [],
  );
});

test("ALG: src/generator/ importeert geen testhulp: geen fixture-bestand en niets uit een map fixtures/", () => {
  assert.deepEqual(
    generatorSources().flatMap(({ file, source }) => fixtureImports(file, source)),
    [],
  );
});

test("S-2: de controle ziet de bestanden van de bordgenerator en hun imports, en slaat testbestanden over", () => {
  const sources = generatorSources();
  const files = sources.map(({ file }) => file);
  for (const expected of ["generate-board.ts", "params.ts", "random.ts"]) {
    assert.ok(files.includes(expected), expected);
  }
  assert.deepEqual(
    files.filter((file) => file.endsWith(".test.ts")),
    [],
  );
  const board = sources.find(({ file }) => file === "generate-board.ts");
  const targets = importSpecifiers(board?.source ?? "").map((specifier) => importTarget("generate-board.ts", specifier));
  // De namenlijsten en de objectcatalogus komen uit het gedeelde formaat (R-NAME-3, R-OBJ-CAT).
  assert.ok(targets.includes("model"));
  assert.ok(targets.includes("generator"));
  assert.ok(importSpecifiers(board?.source ?? "").includes("../model/names.js"));
  assert.ok(importSpecifiers(board?.source ?? "").includes("../model/catalog.js"));
});

test("S-2: de controle herkent een import uit de verifier, uit src/ zelf, van buiten src/ en uit een pakket, en laat de solver toe", () => {
  const source = [
    'import { holds } from "../clues/holds.js";',
    'import type { Puzzle } from "../model/puzzle.js";',
    'import { solve } from "../solver/solve.js";',
    'import { createRandom } from "./random.js";',
    'import { readFileSync } from "node:fs";',
    'import { verifyPuzzle } from "../verifier/verify.js";',
    'import type { Requirement } from "../verifier/verify.js";',
    'export { publicationErrors } from "../verifier/publication.js";',
    'import "../site.js";',
    'const fc = await import("fast-check");',
    'const legacy = require("../../scripts/tool.js");',
  ].join("\n");
  assert.deepEqual(forbiddenImports("generate-board.ts", source), [
    "generate-board.ts -> ../verifier/verify.js",
    "generate-board.ts -> ../verifier/verify.js",
    "generate-board.ts -> ../verifier/publication.js",
    "generate-board.ts -> ../site.js",
    "generate-board.ts -> fast-check",
    "generate-board.ts -> ../../scripts/tool.js",
  ]);
});

test("ALG: de controle op testhulp herkent een fixture-bestand in elke map en een map fixtures/, en laat gewone bestanden door", () => {
  const source = [
    'import { holds } from "../clues/holds.js";',
    'import { createRandom } from "./random.js";',
    'import { board } from "../clues/board-fixture.js";',
    'import { randomPuzzle } from "../solver/random-puzzles-fixture.js";',
    'import { loadGoldenFixtures } from "../verifier/golden-fixtures.js";',
    'import { boards } from "./boards-fixture.js";',
    'import house from "../model/fixtures/house-6x6.puzzle.json" with { type: "json" };',
    'import landhuis from "../fixtures/golden/landhuis-6x6.puzzle.json" with { type: "json" };',
  ].join("\n");
  assert.deepEqual(fixtureImports("generate-board.ts", source), [
    "generate-board.ts -> ../clues/board-fixture.js",
    "generate-board.ts -> ../solver/random-puzzles-fixture.js",
    "generate-board.ts -> ../verifier/golden-fixtures.js",
    "generate-board.ts -> ./boards-fixture.js",
    "generate-board.ts -> ../model/fixtures/house-6x6.puzzle.json",
    "generate-board.ts -> ../fixtures/golden/landhuis-6x6.puzzle.json",
  ]);
});
