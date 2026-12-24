import { test } from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

/*
 * De productiecontrole lost geen puzzel op (spec §7, rij "Productiecontrole"; G-4; besluit V83):
 * productie heeft geen oplossing, dus de controle kent er geen en klikt nooit op "Toon oplossing".
 * Ze haalt ook niets uit de generator, de solver, de verifier of de fixtures. Zo kan een
 * productiecontrole niet ongemerkt de oplossing van een puzzel van de dag nodig hebben, en kan een
 * wijziging die haar daaraan koppelt, niet door de tests heen.
 */
const DIR = fileURLToPath(new URL("../e2e-productie/", import.meta.url));
const files = readdirSync(DIR).filter((name) => name.endsWith(".ts"));

/** De code van een bestand zonder commentaarregels. */
const codeOf = (name: string): string =>
  readFileSync(new URL(name, `file://${DIR}`), "utf8")
    .split("\n")
    .filter((line) => !/^\s*(\/\/|\/\*|\*)/.test(line))
    .join("\n");

/** Wat de bestanden importeren, uit `import ... from "..."` en `import "..."`. */
const importsOf = (code: string): string[] => [...code.matchAll(/\bfrom\s*["']([^"']+)["']/g), ...code.matchAll(/^\s*import\s*["']([^"']+)["']/gm)].map((match) => match[1] ?? "");

test("G-4: de productiecontrole importeert niets uit de generator, de solver, de verifier, de fixtures of de puzzels van de dag", () => {
  assert.ok(files.length >= 2, `e2e-productie/ heeft ${files.length} bestanden`);
  const allowed = new Set(["@playwright/test", "./bewaking.js", "../e2e/paginabewaking.js", "../src/e2e-target.js"]);
  for (const name of files) {
    for (const specifier of importsOf(codeOf(name))) assert.ok(allowed.has(specifier), `${name} importeert ${specifier}`);
    assert.doesNotMatch(codeOf(name), /generate\(|\bsolveUsing|\bsolve\(|verify\(|\bplacements\b|solution-data|serializeSolution|loadTestPuzzles|daily-puzzles|fixtures\/golden/, name);
  }
});

test("G-4: de productiecontrole klikt nooit op \"Toon oplossing (alleen preview)\" of \"Begin opnieuw (alleen preview)\": ze controleert dat die knoppen er niet zijn", () => {
  for (const name of files) {
    for (const line of codeOf(name).split("\n")) {
      if (/Toon oplossing|Begin opnieuw/.test(line)) assert.match(line, /toHaveCount\(0\)/, `${name}: ${line.trim()}`);
    }
  }
  const spec = files.filter((name) => name.endsWith(".spec.ts")).map(codeOf).join("\n");
  assert.match(spec, /Toon oplossing \(alleen preview\)/);
  assert.match(spec, /Begin opnieuw \(alleen preview\)/);
});
