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

/*
 * De generator (src/generator/, spec §6.1) staat ook aan de andere kant van de grens (S-2):
 * hij gebruikt het puzzelformaat, de clue-predicaten en eventueel de deductie-solver, maar
 * nooit de verifier. Wat de verifier beoordeelt (bijvoorbeeld V-CLUE-INFORMATIVE), rekent hij
 * zelf uit. Omgekeerd gebruiken de verifier, de solver, het formaat en de predicaten niets
 * van de generator. Alleen de testbestanden van de generator roepen de verifier aan, als
 * onafhankelijk orakel.
 *
 * Testhulp hoort ook niet in de generator: geen fixture-bestand (`*-fixture.ts`, de
 * fixture-lezers) en niets uit een map `fixtures/`.
 */
const GENERATOR_ALLOWED = ["node:", "generator", "model", "clues", "solver"];

/** De imports van `file` die naar testhulp wijzen: een bestand met "fixture" in de naam of iets in een map `fixtures/`. */
function fixtureImports(file: string, source: string): string[] {
  return importSpecifiers(source)
    .filter((specifier) => {
      if (!specifier.startsWith(".")) {
        return false;
      }
      const segments = posix.normalize(posix.join(posix.dirname(file), specifier)).split("/");
      return segments.slice(0, -1).includes("fixtures") || (segments.at(-1) ?? "").includes("fixture");
    })
    .map((specifier) => `${file} -> ${specifier}`);
}

/** De imports in de niet-testbestanden van `dir` die naar de map `target` onder src/ wijzen. */
function importsInto(target: string, dir: string): string[] {
  return sourceFiles(dir).flatMap((file) =>
    importSpecifiers(readFileSync(new URL(file, SRC), "utf8"))
      .filter((specifier) => importTarget(file, specifier) === target)
      .map((specifier) => `${file} -> ${specifier}`),
  );
}

test("S-2: src/generator/ importeert alleen uit node:, src/generator/, src/model/, src/clues/ en src/solver/, dus niets uit de verifier", () => {
  assert.deepEqual(forbiddenImportsIn("generator", GENERATOR_ALLOWED), []);
});

test("S-2: src/generator/ importeert geen testhulp: geen fixture-bestand en niets uit een map fixtures/", () => {
  const found = sourceFiles("generator").flatMap((file) => fixtureImports(file, readFileSync(new URL(file, SRC), "utf8")));
  assert.deepEqual(found, []);
});

test("S-2: src/verifier/, src/solver/, src/model/ en src/clues/ importeren niets uit src/generator/", () => {
  for (const dir of ["verifier", "solver", "model", "clues"]) {
    assert.deepEqual(importsInto("generator", dir), [], dir);
  }
});

test("S-2: de controle ziet de generator en zijn imports: zijn bestanden bestaan, testbestanden tellen niet mee en de generator gebruikt de gedeelde clue-predicaten, namenlijsten en catalogus, en de solver", () => {
  const files = sourceFiles("generator");
  for (const expected of ["candidate-clues.ts", "generate-board.ts", "generate-candidate.ts", "params.ts", "random.ts"]) {
    assert.ok(files.includes(`generator/${expected}`), expected);
  }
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
  // Een clue betekent voor de generator hetzelfde als overal: het predicaat komt uit src/clues/.
  assert.ok(imports.some(({ specifier }) => specifier === "../clues/holds.js"));
  assert.ok(imports.some(({ target }) => target === "model"));
  assert.ok(imports.some(({ target }) => target === "generator"));

  // De namenlijsten en de objectcatalogus komen uit het gedeelde formaat (R-NAME-3, R-OBJ-CAT).
  const board = importSpecifiers(readFileSync(new URL("generator/generate-board.ts", SRC), "utf8"));
  assert.ok(board.includes("../model/names.js"));
  assert.ok(board.includes("../model/catalog.js"));
  // Of een kandidaat op te lossen is, vraagt de generator aan de deductie-solver, niet aan de verifier.
  const candidate = importSpecifiers(readFileSync(new URL("generator/generate-candidate.ts", SRC), "utf8"));
  assert.ok(candidate.includes("../solver/solve.js"));
  assert.ok(candidate.every((specifier) => importTarget("generator/generate-candidate.ts", specifier) !== "verifier"));
});

test("S-2: de controle op de generator ziet een import uit de verifier, uit src/fixtures/, uit src/ zelf, van buiten src/ en uit een pakket, en laat de solver toe", () => {
  const source = [
    'import { holds } from "../clues/holds.js";',
    'import type { Puzzle } from "../model/puzzle.js";',
    'import { solve } from "../solver/solve.js";',
    'import { readFileSync } from "node:fs";',
    'import { verifyPuzzle } from "../verifier/verify.js";',
    'import type { Requirement } from "../verifier/verify.js";',
    'export { publicationErrors } from "../verifier/publication.js";',
    'import { loadGoldenFixtures } from "../verifier/golden-fixtures.js";',
    'import landhuis from "../fixtures/golden/landhuis-6x6.puzzle.json" with { type: "json" };',
    'import fc from "fast-check";',
    'import "../site.js";',
    'const lazy = await import("fast-check");',
    'const legacy = require("../../scripts/tool.js");',
    'import { placementWitnesses } from "./placement-witnesses.js";',
  ].join("\n");
  assert.deepEqual(forbiddenImports("generator/candidate-clues.ts", source, GENERATOR_ALLOWED), [
    "generator/candidate-clues.ts -> ../verifier/verify.js",
    "generator/candidate-clues.ts -> ../verifier/verify.js",
    "generator/candidate-clues.ts -> ../verifier/publication.js",
    "generator/candidate-clues.ts -> ../verifier/golden-fixtures.js",
    "generator/candidate-clues.ts -> ../fixtures/golden/landhuis-6x6.puzzle.json",
    "generator/candidate-clues.ts -> fast-check",
    "generator/candidate-clues.ts -> ../site.js",
    "generator/candidate-clues.ts -> fast-check",
    "generator/candidate-clues.ts -> ../../scripts/tool.js",
  ]);
});

test("S-2: de controle op testhulp ziet een fixture-bestand in elke map, een fixture-lezer en een map fixtures/, en laat gewone bestanden door", () => {
  const source = [
    'import { holds } from "../clues/holds.js";',
    'import { solve } from "../solver/solve.js";',
    'import { board } from "../clues/board-fixture.js";',
    'import { randomPuzzle } from "../solver/random-puzzles-fixture.js";',
    'import { readFixture } from "../model/fixture-loader.js";',
    'import { loadGoldenFixtures } from "../verifier/golden-fixtures.js";',
    'import { boards } from "./boards-fixture.js";',
    'import house from "../model/fixtures/house-6x6.puzzle.json" with { type: "json" };',
    'import landhuis from "../fixtures/golden/landhuis-6x6.puzzle.json" with { type: "json" };',
    'import { readFileSync } from "node:fs";',
  ].join("\n");
  assert.deepEqual(fixtureImports("generator/candidate-clues.ts", source), [
    "generator/candidate-clues.ts -> ../clues/board-fixture.js",
    "generator/candidate-clues.ts -> ../solver/random-puzzles-fixture.js",
    "generator/candidate-clues.ts -> ../model/fixture-loader.js",
    "generator/candidate-clues.ts -> ../verifier/golden-fixtures.js",
    "generator/candidate-clues.ts -> ./boards-fixture.js",
    "generator/candidate-clues.ts -> ../model/fixtures/house-6x6.puzzle.json",
    "generator/candidate-clues.ts -> ../fixtures/golden/landhuis-6x6.puzzle.json",
  ]);
});

test("S-2: de controle op imports uit de generator ziet ze in de verifier, de solver, het formaat en de predicaten", () => {
  const source = 'import { candidateClues } from "../generator/candidate-clues.js";';
  for (const [file, allowed] of [
    ["verifier/verify.ts", ["node:", "verifier", "model", "clues"]],
    ["solver/solve.ts", SOLVER_ALLOWED],
    ["model/puzzle.ts", ["node:", "model", "clues"]],
    ["clues/holds.ts", ["node:", "model", "clues"]],
  ] as const) {
    assert.deepEqual(forbiddenImports(file, source, [...allowed]), [`${file} -> ../generator/candidate-clues.js`]);
    assert.equal(importTarget(file, "../generator/candidate-clues.js"), "generator");
  }
});

/*
 * De publicatie (src/publish/, spec G-3) is de enige plek waar de generator, de deductie-solver
 * en de verifier samenkomen: `generate` laat de kandidaat van de generator beoordelen door de
 * verifier en vergelijkt de oplossing van de solver ermee (S-3). Hij mag ze dus alle drie
 * gebruiken. Omgekeerd gebruikt niemand van hen de publicatie: zo blijven generator en solver
 * los van de verifier (S-2). Testhulp hoort er niet in, net als bij de generator.
 */
const PUBLISH_ALLOWED = ["node:", "publish", "generator", "verifier", "solver", "model", "clues"];

test("S-2: src/publish/ importeert alleen uit node:, src/publish/, src/generator/, src/verifier/, src/solver/, src/model/ en src/clues/", () => {
  assert.deepEqual(forbiddenImportsIn("publish", PUBLISH_ALLOWED), []);
});

test("S-2: src/publish/ importeert geen testhulp: geen fixture-bestand en niets uit een map fixtures/", () => {
  const found = sourceFiles("publish").flatMap((file) => fixtureImports(file, readFileSync(new URL(file, SRC), "utf8")));
  assert.deepEqual(found, []);
});

test("S-2: src/generator/, src/solver/, src/verifier/, src/model/ en src/clues/ importeren niets uit src/publish/", () => {
  for (const dir of ["generator", "solver", "verifier", "model", "clues"]) {
    assert.deepEqual(importsInto("publish", dir), [], dir);
  }
});

test("S-2: src/solver/ importeert niets uit src/generator/", () => {
  assert.deepEqual(importsInto("generator", "solver"), []);
});

test("S-2: de controle ziet de publicatie en haar imports: generate.ts bestaat, testbestanden tellen niet mee en generate gebruikt de kandidaatgenerator, de solver, de verifier en de publicatiepoort", () => {
  const files = sourceFiles("publish");
  assert.ok(files.includes("publish/generate.ts"));
  assert.ok(files.includes("publish/snapshot-seeds.ts"));
  assert.deepEqual(
    files.filter((file) => file.endsWith(".test.ts")),
    [],
  );
  const generate = importSpecifiers(readFileSync(new URL("publish/generate.ts", SRC), "utf8"));
  for (const expected of [
    "../generator/generate-candidate.js",
    "../solver/solve.js",
    "../verifier/verify.js",
    "../verifier/publication.js",
  ]) {
    assert.ok(generate.includes(expected), expected);
  }
});

test("S-2: de controle op de publicatie laat de generator, de solver en de verifier toe, en ziet een import uit src/ui/, uit src/fixtures/, uit src/ zelf, van buiten src/ en uit een pakket", () => {
  const source = [
    'import { generateCandidate } from "../generator/generate-candidate.js";',
    'import { solve } from "../solver/solve.js";',
    'import { verifyPuzzle } from "../verifier/verify.js";',
    'import type { Puzzle } from "../model/puzzle.js";',
    'import { holds } from "../clues/holds.js";',
    'import { writeFileSync } from "node:fs";',
    'import { SNAPSHOT_SEEDS } from "./snapshot-seeds.js";',
    'import { clueSentence } from "../ui/clue-sentence.js";',
    'import landhuis from "../fixtures/golden/landhuis-6x6.puzzle.json" with { type: "json" };',
    'import "../site.js";',
    'import fc from "fast-check";',
    'const legacy = require("../../scripts/tool.js");',
  ].join("\n");
  assert.deepEqual(forbiddenImports("publish/generate.ts", source, PUBLISH_ALLOWED), [
    "publish/generate.ts -> ../ui/clue-sentence.js",
    "publish/generate.ts -> ../fixtures/golden/landhuis-6x6.puzzle.json",
    "publish/generate.ts -> fast-check",
    "publish/generate.ts -> ../site.js",
    "publish/generate.ts -> ../../scripts/tool.js",
  ]);
  assert.deepEqual(
    fixtureImports("publish/generate.ts", 'import { loadGoldenFixtures } from "../verifier/golden-fixtures.js";'),
    ["publish/generate.ts -> ../verifier/golden-fixtures.js"],
  );
});

test("S-2: de controle op imports uit de publicatie ziet ze in de generator, de solver, de verifier, het formaat en de predicaten", () => {
  const source = 'import { generate } from "../publish/generate.js";';
  for (const [file, allowed] of [
    ["generator/generate-candidate.ts", GENERATOR_ALLOWED],
    ["solver/solve.ts", SOLVER_ALLOWED],
    ["verifier/verify.ts", ["node:", "verifier", "model", "clues"]],
    ["model/puzzle.ts", ["node:", "model", "clues"]],
    ["clues/holds.ts", ["node:", "model", "clues"]],
  ] as const) {
    assert.deepEqual(forbiddenImports(file, source, [...allowed]), [`${file} -> ../publish/generate.js`]);
    assert.equal(importTarget(file, "../publish/generate.js"), "publish");
  }
  // Een import van alleen een type telt ook, en een import uit de generator in de solver net zo.
  assert.deepEqual(
    forbiddenImports("solver/solve.ts", 'import type { Published } from "../publish/generate.js";', SOLVER_ALLOWED),
    ["solver/solve.ts -> ../publish/generate.js"],
  );
  assert.equal(importTarget("solver/solve.ts", "../generator/generate-candidate.js"), "generator");
});

/*
 * De property-test (src/property/, spec §7) is testcode die, net als de publicatie, de
 * generator, de deductie-solver en de verifier naast elkaar gebruikt: hij controleert de
 * kandidaten van de generator met de verifier en vergelijkt de solver ermee. Hij mag ze dus
 * alle drie gebruiken, en ook de publicatie en fast-check. Omgekeerd gebruikt niemand van hen
 * de property-test: zo blijven ze los van elkaar (S-2), en blijft fast-check een dependency
 * van de tests alleen.
 */
const PROPERTY_ALLOWED = ["node:", "property", "publish", "generator", "verifier", "solver", "model", "clues", "fast-check"];

test("S-2: src/property/ importeert alleen uit node:, src/property/, src/publish/, src/generator/, src/verifier/, src/solver/, src/model/, src/clues/ en fast-check", () => {
  assert.deepEqual(forbiddenImportsIn("property", PROPERTY_ALLOWED), []);
});

test("S-2: src/generator/, src/solver/, src/verifier/, src/publish/, src/model/ en src/clues/ importeren niets uit src/property/", () => {
  for (const dir of ["generator", "solver", "verifier", "publish", "model", "clues"]) {
    assert.deepEqual(importsInto("property", dir), [], dir);
  }
});

test("S-2: de controle ziet de property-test en zijn imports: property.ts bestaat, testbestanden tellen niet mee en hij gebruikt de kandidaatgenerator, de solver, de verifier, de publicatie en fast-check", () => {
  const files = sourceFiles("property");
  assert.ok(files.includes("property/property.ts"));
  assert.deepEqual(
    files.filter((file) => file.endsWith(".test.ts")),
    [],
  );
  const property = importSpecifiers(readFileSync(new URL("property/property.ts", SRC), "utf8"));
  for (const expected of [
    "../generator/generate-candidate.js",
    "../solver/solve.js",
    "../verifier/verify.js",
    "../verifier/deduce.js",
    "../publish/generate.js",
    "fast-check",
  ]) {
    assert.ok(property.includes(expected), expected);
  }
});

test("S-2: de controle op imports uit de property-test ziet ze in de generator, de solver, de verifier, de publicatie, het formaat en de predicaten", () => {
  const source = 'import { checkCandidate } from "../property/property.js";';
  for (const [file, allowed] of [
    ["generator/generate-candidate.ts", GENERATOR_ALLOWED],
    ["solver/solve.ts", SOLVER_ALLOWED],
    ["verifier/verify.ts", ["node:", "verifier", "model", "clues"]],
    ["publish/generate.ts", PUBLISH_ALLOWED],
    ["model/puzzle.ts", ["node:", "model", "clues"]],
    ["clues/holds.ts", ["node:", "model", "clues"]],
  ] as const) {
    assert.deepEqual(forbiddenImports(file, source, [...allowed]), [`${file} -> ../property/property.js`]);
    assert.equal(importTarget(file, "../property/property.js"), "property");
  }
  // De property-test zelf mag niet uit de site of uit een ander pakket importeren.
  assert.deepEqual(
    forbiddenImports("property/property.ts", 'import { buildSite } from "../site-builder.js";\nimport ts from "typescript";', PROPERTY_ALLOWED),
    ["property/property.ts -> ../site-builder.js", "property/property.ts -> typescript"],
  );
});
