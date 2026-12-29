import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

/*
 * De commandotabel van CLAUDE.md (story F12, besluit V83): de productiecontrole heeft een eigen
 * commando, en elk `npm run`-commando in de tabel bestaat echt in package.json.
 */
const claude = readFileSync(fileURLToPath(new URL("../CLAUDE.md", import.meta.url)), "utf8");
const scripts = (JSON.parse(readFileSync(fileURLToPath(new URL("../package.json", import.meta.url)), "utf8")) as { scripts: Record<string, string> }).scripts;

/** De rijen van de commandotabel: [doel, commando]. */
const rows = claude
  .split("\n")
  .filter((line) => /^\|.*\|\s*`npm [^`]+`\s*\|$/.test(line))
  .map((line): [string, string] => {
    const match = /^\|(.*)\|\s*`(npm [^`]+)`\s*\|$/.exec(line);
    return [match?.[1]?.trim() ?? "", match?.[2] ?? ""];
  });

test("V83: de commandotabel van CLAUDE.md heeft een rij voor npm run test:e2e:productie, met het doel, lokaal en met E2E_PRODUCTION_URL", () => {
  const row = rows.find(([, command]) => command === "npm run test:e2e:productie");
  assert.ok(row, "CLAUDE.md heeft geen rij voor npm run test:e2e:productie");
  assert.match(row[0], /productiecontrole/i);
  assert.match(row[0], /E2E_PRODUCTION_URL/);
  assert.match(row[0], /\/daily-murdoku\//);
  assert.match(row[0], /npm run build/);
  assert.ok(!/VERCEL_AUTOMATION_BYPASS_SECRET/.test(row[0]), "de productiecontrole gebruikt geen geheim");
});

test("UI-PREVIEW: de commandotabel van CLAUDE.md heeft een rij voor npm run screenshots, met de map, de breedtes en de build die eerst nodig is", () => {
  const row = rows.find(([, command]) => command === "npm run screenshots");
  assert.ok(row, "CLAUDE.md heeft geen rij voor npm run screenshots");
  for (const part of ["`screenshots/`", "390", "900", "1280", "`npm run build:preview`"]) assert.ok(row[0].includes(part), part);
});

test("ALG: elk npm-commando in de commandotabel van CLAUDE.md bestaat in package.json", () => {
  assert.ok(rows.length >= 10, `de tabel heeft maar ${rows.length} rijen met een npm-commando`);
  for (const [, command] of rows) {
    const name = /^npm (?:run )?([\w:-]+)$/.exec(command)?.[1];
    assert.ok(name !== undefined, command);
    assert.ok(name === "test" || name in scripts, `${command} staat niet in package.json`);
  }
});
