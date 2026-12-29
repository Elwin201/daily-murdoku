import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";

/*
 * De opzet van de E2E-tests (spec §7, rij "E2E"; UI-BUILD; besluiten V69, V70 en V82): los
 * van `npm test` in de pipeline. De job e2e-shard draait de volledige suite, verdeeld over twee
 * machines, tegen een preview-build die hij zelf bouwt en lokaal serveert; de job e2e geeft de
 * uitkomst van alle shards samen. De job e2e-rooktest draait de rooktest
 * tegen de preview-deploy van de run. Lokaal draaien dezelfde tests tegen een preview-build in
 * public/. De tests lezen de bestanden uit de repo; het pad loopt vanuit dist/ terug naar de root.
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

test("V82: de job e2e-shard bouwt zelf een preview-build en draait haar deel van de volledige suite daarop, zonder E2E_BASE_URL", () => {
  const suite = `npm run test:e2e -- --shard=\${{ matrix.shard }}/2`;
  const steps = runSteps("e2e-shard");
  assert.ok(steps.includes(suite), `de job e2e-shard draait "${suite}" niet: ${steps.join(" | ")}`);
  assert.ok(steps.includes("npm run build:preview"), "de job e2e-shard bouwt geen preview-build in public/");
  assert.ok(steps.indexOf("npm run build:preview") < steps.indexOf(suite), "de job e2e-shard test vóór de build");
  assert.ok(!jobLines("e2e-shard").some((line) => /E2E_BASE_URL|VERCEL_|secrets\./.test(line)), "de job e2e-shard test tegen Vercel of krijgt een geheim");
});

test("V82: de job e2e-rooktest draait de rooktest tegen de preview-deploy en maakt zelf geen preview-build (V69)", () => {
  const steps = runSteps("e2e-rooktest");
  assert.ok(steps.includes("npm run test:e2e:rooktest"), `de job e2e-rooktest draait "npm run test:e2e:rooktest" niet: ${steps.join(" | ")}`);
  assert.ok(!steps.includes("npm run build:preview"), "de job e2e-rooktest bouwt een preview-build in public/");
  assert.ok(
    jobLines("e2e-rooktest").some((line) => line.trim() === `E2E_BASE_URL: \${{ needs.deploy-preview.outputs.url }}`),
    "de job e2e-rooktest krijgt de URL van de preview-deploy niet mee",
  );
});

test("V82: de rooktest is één vast bestand in één viewport, op één plek gekozen in package.json", () => {
  assert.equal(scripts["test:e2e:rooktest"], "playwright test --project=chromium-1280x800 e2e/rooktest.spec.ts");
});

test("UI-CHECK: de rooktest lost zijn testpuzzel met de hand op: hij gebruikt de knop \"Toon oplossing (alleen preview)\" niet (V82, G-4)", () => {
  const rooktest = readFileSync(new URL("e2e/rooktest.spec.ts", ROOT), "utf8");
  assert.doesNotMatch(rooktest, /Toon oplossing/);
  assert.match(rooktest, /Controleer oplossing/);
  assert.match(rooktest, /Opgelost/);
});

test("UI-BUILD: build:preview is de gewone build met VERCEL_ENV=preview, voor de E2E-tests op de eigen machine", () => {
  assert.equal(scripts["build:preview"], "VERCEL_ENV=preview npm run build");
  assert.equal(scripts["test:e2e"], "playwright test");
});

test("ALG: in CI draait de E2E met vier workers, één per kern van de runner; lokaal geldt de standaard van Playwright", () => {
  const config = readFileSync(new URL("playwright.config.ts", ROOT), "utf8");
  const workers = config.split("\n").filter((line) => /^\s*workers\s*:/.test(line)).map((line) => line.trim());
  assert.deepEqual(workers, ["workers: process.env.CI !== undefined ? 4 : undefined,"]);
});

test("ALG: het brede project staat eerst, zodat het lange, seriële productiecontrole-valt-om.spec.ts niet als laatste op één worker overblijft", () => {
  const config = readFileSync(new URL("playwright.config.ts", ROOT), "utf8");
  const projects = [...config.matchAll(/^\s*\{ name: "([^"]+)"/gm)].map((match) => match[1]);
  assert.deepEqual(projects, ["chromium-1280x800", "chromium-390x844"]);
});

test("V82: de preview-deploy wacht op quality, static en de poort, de rooktest op de preview-deploy, de volledige suite op niets, en productie op quality, static, de poort, de property-test met zijn rapport en beide E2E-delen (V70, V83, story 6e, story 6f)", () => {
  assert.deepEqual(needs("deploy-preview").sort(), ["daily-gate", "quality", "static"]);
  assert.ok(!jobLines("e2e-shard").some((line) => /^\s+needs:/.test(line)), "de volledige suite wacht op een andere job");
  assert.deepEqual(needs("e2e"), ["e2e-shard"]);
  assert.deepEqual(needs("e2e-rooktest"), ["deploy-preview"]);
  // Of productie met Vercel uit op de rooktest wacht, regelt zijn voorwaarde (V83, zie pipeline-semantiek.test.ts).
  assert.deepEqual(needs("deploy-production"), ["quality", "static", "daily-gate", "property", "property-report", "e2e", "e2e-rooktest"]);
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
