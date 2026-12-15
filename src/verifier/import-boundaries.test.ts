import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { posix } from "node:path";

/*
 * S-2: de verifier deelt geen code met de generator of de deductie-solver. Alleen het
 * puzzelformaat (src/model/) en de clue-predicaten (src/clues/) zijn gedeeld, en die
 * mogen op hun beurt niets van elders gebruiken.
 *
 * De test leest de bronbestanden: `tsc` laat imports van alleen typen weg uit `dist/`,
 * dus het pad loopt vanuit `dist/verifier/` terug naar `src/`.
 */
const SRC = new URL("../../src/", import.meta.url);

/** De .ts-bestanden (zonder *.test.ts) in een map onder src/, als pad vanaf src/. */
function sourceFiles(dir: string): string[] {
  return readdirSync(new URL(`${dir}/`, SRC), { recursive: true, encoding: "utf8" })
    .map((file) => `${dir}/${file.split("\\").join("/")}`)
    .filter((file) => file.endsWith(".ts") && !file.endsWith(".test.ts"))
    .sort();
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

/**
 * Waar een import heen wijst: "node:" voor een ingebouwde module, de map onder src/ voor
 * een relatief pad ("model", "clues", ...), en anders de specifier zelf (een pakket, of
 * een pad dat src/ verlaat).
 */
function importTarget(file: string, specifier: string): string {
  if (specifier.startsWith("node:")) {
    return "node:";
  }
  if (!specifier.startsWith(".")) {
    return specifier;
  }
  const path = posix.normalize(posix.join(posix.dirname(file), specifier));
  const [area, ...rest] = path.split("/");
  return area === undefined || area === ".." || rest.length === 0 ? specifier : area;
}

/** De imports van `file` die niet naar een van de `allowed` doelen wijzen, als "bestand -> specifier". */
function forbiddenImports(file: string, source: string, allowed: string[]): string[] {
  return importSpecifiers(source)
    .filter((specifier) => !allowed.includes(importTarget(file, specifier)))
    .map((specifier) => `${file} -> ${specifier}`);
}

function forbiddenImportsIn(dir: string, allowed: string[]): string[] {
  return sourceFiles(dir).flatMap((file) => forbiddenImports(file, readFileSync(new URL(file, SRC), "utf8"), allowed));
}

test("S-2: src/verifier/ importeert alleen uit node:, src/verifier/, src/model/ en src/clues/", () => {
  assert.deepEqual(forbiddenImportsIn("verifier", ["node:", "verifier", "model", "clues"]), []);
});

test("S-2: src/model/ en src/clues/ importeren alleen uit node:, src/model/ en src/clues/", () => {
  assert.deepEqual(forbiddenImportsIn("model", ["node:", "model", "clues"]), []);
  assert.deepEqual(forbiddenImportsIn("clues", ["node:", "model", "clues"]), []);
});

test("S-2: de controle ziet de bestanden en hun imports: de verifier gebruikt de validatie en de predicaten", () => {
  assert.ok(sourceFiles("verifier").includes("verifier/verify.ts"));
  assert.ok(sourceFiles("model").includes("model/validate-puzzle.ts"));
  assert.ok(sourceFiles("clues").includes("clues/holds.ts"));
  assert.deepEqual(
    sourceFiles("verifier").filter((file) => file.endsWith(".test.ts")),
    [],
  );

  const source = readFileSync(new URL("verifier/verify.ts", SRC), "utf8");
  const targets = importSpecifiers(source).map((specifier) => importTarget("verifier/verify.ts", specifier));
  assert.ok(targets.includes("model"));
  assert.ok(targets.includes("clues"));
});

test("S-2: de controle herkent een import uit een andere map, uit src/ zelf, van buiten src/ en uit een pakket", () => {
  const source = [
    'import { validatePuzzle } from "../model/validate-puzzle.js";',
    'import type { Step } from "../solver/steps.js";',
    'export { generate } from "../generator/generate.js";',
    'import "../site.js";',
    'const fc = await import("fast-check");',
    'const legacy = require("../../scripts/tool.js");',
    'import { readFileSync } from "node:fs";',
    'import { helper } from "./helper.js";',
  ].join("\n");
  assert.deepEqual(forbiddenImports("verifier/verify.ts", source, ["node:", "verifier", "model", "clues"]), [
    "verifier/verify.ts -> ../solver/steps.js",
    "verifier/verify.ts -> ../generator/generate.js",
    "verifier/verify.ts -> ../site.js",
    "verifier/verify.ts -> fast-check",
    "verifier/verify.ts -> ../../scripts/tool.js",
  ]);
});

test("S-2: de publicatiecontrole importeert alleen uit node:, src/model/ en src/clues/, en gebruikt de gedeelde namenlijsten (R-NAME-3)", () => {
  assert.ok(sourceFiles("verifier").includes("verifier/publication.ts"));
  const source = readFileSync(new URL("verifier/publication.ts", SRC), "utf8");
  assert.deepEqual(forbiddenImports("verifier/publication.ts", source, ["node:", "model", "clues"]), []);
  assert.ok(importSpecifiers(source).includes("../model/names.js"));
});

test("S-2: de denkstappen van de verifier (S-4) importeren alleen uit node:, src/verifier/, src/model/ en src/clues/, en gebruiken de gedeelde clue-predicaten", () => {
  assert.ok(sourceFiles("verifier").includes("verifier/deduce.ts"));
  const source = readFileSync(new URL("verifier/deduce.ts", SRC), "utf8");
  assert.deepEqual(forbiddenImports("verifier/deduce.ts", source, ["node:", "verifier", "model", "clues"]), []);
  // Een clue betekent in een denkstap hetzelfde als overal: het predicaat komt uit src/clues/.
  assert.ok(importSpecifiers(source).includes("../clues/holds.js"));
});

test("S-2: de controle op de denkstappen ziet een import uit een deductie-solver of een generator", () => {
  const source = [
    'import { holds } from "../clues/holds.js";',
    'import { solve } from "../solver/solve.js";',
    'import type { Step } from "../solver/steps.js";',
    'import { generate } from "../generator/generate.js";',
  ].join("\n");
  assert.deepEqual(forbiddenImports("verifier/deduce.ts", source, ["node:", "verifier", "model", "clues"]), [
    "verifier/deduce.ts -> ../solver/solve.js",
    "verifier/deduce.ts -> ../solver/steps.js",
    "verifier/deduce.ts -> ../generator/generate.js",
  ]);
});

test("S-2: src/model/ mag niet uit src/verifier/ importeren", () => {
  const source = 'import { verifyPuzzle } from "../verifier/verify.js";';
  assert.deepEqual(forbiddenImports("model/puzzle.ts", source, ["node:", "model", "clues"]), [
    "model/puzzle.ts -> ../verifier/verify.js",
  ]);
});

test("ALG: het orakel van de golden fixtures importeert alleen uit node:, dus niets uit src/clues/, src/model/ of de verifier zelf", () => {
  assert.ok(sourceFiles("verifier").includes("verifier/golden-orakel.ts"));
  const source = readFileSync(new URL("verifier/golden-orakel.ts", SRC), "utf8");
  assert.deepEqual(forbiddenImports("verifier/golden-orakel.ts", source, ["node:"]), []);
});

test("ALG: de controle op het orakel ziet een import uit src/clues/, src/model/ en de verifier", () => {
  const source = [
    'import { holds } from "../clues/holds.js";',
    'import { validatePuzzle } from "../model/validate-puzzle.js";',
    'import { verifyPuzzle } from "./verify.js";',
    'import { readFileSync } from "node:fs";',
  ].join("\n");
  assert.deepEqual(forbiddenImports("verifier/golden-orakel.ts", source, ["node:"]), [
    "verifier/golden-orakel.ts -> ../clues/holds.js",
    "verifier/golden-orakel.ts -> ../model/validate-puzzle.js",
    "verifier/golden-orakel.ts -> ./verify.js",
  ]);
});

/*
 * De deductie-solver (src/solver/, spec §6.2) staat aan de andere kant van dezelfde grens
 * (S-2): hij gebruikt alleen het puzzelformaat en de clue-predicaten, en de verifier, het
 * formaat en de predicaten gebruiken niets van hem. Alleen de testbestanden van de solver
 * roepen de verifier aan, voor de kruiscontrole (§7).
 */
const SOLVER_ALLOWED = ["node:", "solver", "model", "clues"];

test("S-2: src/solver/ importeert alleen uit node:, src/solver/, src/model/ en src/clues/, dus niets uit de verifier", () => {
  assert.deepEqual(forbiddenImportsIn("solver", SOLVER_ALLOWED), []);
});

test("S-2: de controle ziet de solver en zijn imports: solve.ts bestaat, testbestanden tellen niet mee en de solver gebruikt de gedeelde clue-predicaten", () => {
  const files = sourceFiles("solver");
  assert.ok(files.includes("solver/solve.ts"));
  assert.deepEqual(
    files.filter((file) => file.endsWith(".test.ts")),
    [],
  );
  const imports = files.flatMap((file) =>
    importSpecifiers(readFileSync(new URL(file, SRC), "utf8")).map((specifier) => ({
      specifier,
      target: importTarget(file, specifier),
    })),
  );
  // Een clue betekent in een denkstap hetzelfde als overal: het predicaat komt uit src/clues/.
  assert.ok(imports.some(({ specifier }) => specifier === "../clues/holds.js"));
  assert.ok(imports.some(({ target }) => target === "clues"));
  assert.ok(imports.some(({ target }) => target === "model"));
});

test("S-2: de controle op de solver ziet een import uit de verifier, uit een generator en uit een pakket", () => {
  const source = [
    'import { holds } from "../clues/holds.js";',
    'import type { Puzzle } from "../model/puzzle.js";',
    'import { deduce } from "../verifier/deduce.js";',
    'import type { VerifyResult } from "../verifier/verify.js";',
    'import { generate } from "../generator/generate.js";',
    'import fc from "fast-check";',
    'import { helper } from "./helper.js";',
  ].join("\n");
  assert.deepEqual(forbiddenImports("solver/solve.ts", source, SOLVER_ALLOWED), [
    "solver/solve.ts -> ../verifier/deduce.js",
    "solver/solve.ts -> ../verifier/verify.js",
    "solver/solve.ts -> ../generator/generate.js",
    "solver/solve.ts -> fast-check",
  ]);
});

test("S-2: src/model/ en src/clues/ mogen niet uit src/solver/ importeren", () => {
  const source = 'import { solve } from "../solver/solve.js";';
  assert.deepEqual(forbiddenImports("model/puzzle.ts", source, ["node:", "model", "clues"]), [
    "model/puzzle.ts -> ../solver/solve.js",
  ]);
  assert.deepEqual(forbiddenImports("clues/holds.ts", source, ["node:", "model", "clues"]), [
    "clues/holds.ts -> ../solver/solve.js",
  ]);
});

test("ALG: de willekeurige puzzels voor de solvertests importeren alleen uit src/model/, dus niet uit de solver, de predicaten of de verifier", () => {
  assert.ok(sourceFiles("solver").includes("solver/random-puzzles-fixture.ts"));
  const source = readFileSync(new URL("solver/random-puzzles-fixture.ts", SRC), "utf8");
  assert.deepEqual(forbiddenImports("solver/random-puzzles-fixture.ts", source, ["model"]), []);
  assert.ok(importSpecifiers(source).length > 0);
});
