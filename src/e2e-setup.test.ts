import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";

/*
 * De opzet van de E2E-tests (spec §7, rij "E2E"; UI-BUILD; besluiten V69 en V70): een eigen
 * job in de pipeline die Playwright loslaat op de preview-deploy van de run, los van
 * `npm test`. Lokaal draaien dezelfde tests tegen een preview-build in public/. De tests
 * lezen de bestanden uit de repo; het pad loopt vanuit dist/ terug naar de root.
 */
const ROOT = new URL("../", import.meta.url);
const DIST = new URL("./", import.meta.url);

const pipeline = readFileSync(new URL(".github/workflows/pipeline.yml", ROOT), "utf8");
const scripts: Record<string, string> = JSON.parse(
  readFileSync(new URL("package.json", ROOT), "utf8"),
).scripts;

/** De regels van één job uit de pipeline: alles onder `  <job>:` tot de volgende job. */
function jobLines(job: string): string[] {
  const lines = pipeline.split("\n");
  const start = lines.indexOf(`  ${job}:`);
  assert.notEqual(start, -1, `de pipeline heeft geen job "${job}"`);
  const rest = lines.slice(start + 1);
  const end = rest.findIndex((line) => /^ {0,2}\S/.test(line));
  return end === -1 ? rest : rest.slice(0, end);
}

/** De commando's van de `run`-stappen van een job, in volgorde. */
function runSteps(job: string): string[] {
  return jobLines(job).flatMap((line) => {
    const command = /^\s+- run:\s*(.+)$/.exec(line)?.[1];
    return command === undefined ? [] : [command.trim()];
  });
}

/** De jobs waar een job op wacht. De pipeline schrijft `needs` als lijst op één regel. */
function needs(job: string): string[] {
  const list = jobLines(job)
    .map((line) => /^\s+needs:\s*\[([^\]]*)\]\s*$/.exec(line)?.[1])
    .find((match) => match !== undefined);
  assert.notEqual(list, undefined, `de job "${job}" heeft geen needs-lijst op één regel`);
  return (list ?? "").split(",").map((name) => name.trim());
}

test("UI-BUILD: de job e2e draait de E2E-tests tegen de preview-deploy en maakt zelf geen preview-build (V69)", () => {
  const steps = runSteps("e2e");
  assert.ok(steps.includes("npm run test:e2e"), `de job e2e draait "npm run test:e2e" niet: ${steps.join(" | ")}`);
  assert.ok(!steps.includes("npm run build:preview"), "de job e2e bouwt nog een preview-build in public/");
  assert.ok(
    jobLines("e2e").some((line) => line.trim() === `E2E_BASE_URL: \${{ needs.deploy-preview.outputs.url }}`),
    "de job e2e krijgt de URL van de preview-deploy niet mee",
  );
});

test("UI-BUILD: build:preview is de gewone build met VERCEL_ENV=preview, voor de E2E-tests op de eigen machine", () => {
  assert.equal(scripts["build:preview"], "VERCEL_ENV=preview npm run build");
  assert.equal(scripts["test:e2e"], "playwright test");
});

test("ALG: de preview-deploy wacht op quality, static en de poort voor de puzzels van de dag, de E2E op de preview-deploy en productie op de E2E, op de property-test met zijn rapport en op de poort (V70, story 6e, story 6f)", () => {
  assert.deepEqual(needs("deploy-preview").sort(), ["daily-gate", "quality", "static"]);
  assert.deepEqual(needs("e2e"), ["deploy-preview"]);
  assert.deepEqual(needs("deploy-production"), ["e2e", "property", "property-report", "daily-gate"]);
});

test("ALG: npm test draait geen E2E-tests: niets in dist/ gebruikt Playwright", () => {
  const playwrightImport = /(?:\bfrom|\bimport)\s*\(?\s*["']@?playwright(?:\/[^"']*)?["']/;
  const offenders = readdirSync(DIST, { recursive: true, encoding: "utf8" })
    .filter((file) => file.endsWith(".js"))
    .filter((file) => playwrightImport.test(readFileSync(new URL(file, DIST), "utf8")))
    .sort();
  assert.deepEqual(offenders, []);
  assert.equal(scripts.test, "tsc && node --test dist/");
});
