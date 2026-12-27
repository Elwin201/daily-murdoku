import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { runDailyGate } from "./daily-gate.js";
import type { Generate } from "./generated-test-puzzles.js";
import { parsePuzzle } from "./model/puzzle.js";
import { parseSolution } from "./model/solution.js";
import { PublicationError, type Published, type RejectedAttempt } from "./publish/generate.js";

/*
 * Aanvullende tests op de poort voor de puzzels van de dag (spec §7, rij "Pipeline-poort"; G-2
 * en G-3; story 6f), vanuit de spec en de story. Wat de poort logt is geen spec-eis (besluit van
 * de product owner): die tests heten ALG. Het script draait hier onder een andere tijdzone
 * van de machine, met een vervangende generate, zoals in daily-gate.test.ts.
 */

function published(attempt = 1): Published {
  const read = (suffix: string): string => readFileSync(new URL(`../src/fixtures/golden/feest-6x6.${suffix}.json`, import.meta.url), "utf8");
  const puzzle = parsePuzzle(read("puzzle"));
  const solution = parseSolution(read("solution"));
  assert.ok(puzzle.ok && solution.ok);
  return { puzzle: puzzle.value, solution: solution.value, attempt, rejected: [] };
}

const REJECTED: RejectedAttempt[] = [{ seed: "x", candidate: false, reasons: [{ rule: "G-3", message: "D-3: geen puzzel gevonden" }] }];

async function gate(instant: string, generate: Generate) {
  const seeds: string[] = [];
  const lines: string[] = [];
  const result = await runDailyGate({
    instant: new Date(instant),
    generate: (seed, difficulty) => {
      seeds.push(`${seed}|${difficulty}`);
      return generate(seed, difficulty);
    },
    log: (line) => lines.push(line),
  });
  return { result, seeds, lines };
}

test("G-2: de poort begint bij de Amsterdamse datum van de run: om 23:30Z op 14 december is dat al 15 december, om 22:30Z nog 14 december", async () => {
  const late = await gate("2026-12-14T23:30:00Z", () => published());
  assert.equal(late.seeds[0], "daily-murdoku:2026-12-15|makkelijk");
  assert.equal(late.seeds[1], "daily-murdoku:gemiddeld:2026-12-15|gemiddeld");
  assert.equal(late.seeds[58], "daily-murdoku:2027-01-13|makkelijk");
  assert.equal(late.seeds[59], "daily-murdoku:gemiddeld:2027-01-13|gemiddeld");
  const early = await gate("2026-12-14T22:30:00Z", () => published());
  assert.equal(early.seeds[0], "daily-murdoku:2026-12-14|makkelijk");
  assert.equal(early.seeds[58], "daily-murdoku:2027-01-12|makkelijk");
});

test("G-2: de poort slaat geen dag over bij de zomertijd en telt geen dag dubbel bij de wintertijd", async () => {
  const spring = await gate("2026-03-28T22:30:00Z", () => published());
  assert.equal(spring.seeds.filter((entry) => entry.startsWith("daily-murdoku:2026-03-29|")).length, 1);
  assert.deepEqual(
    spring.seeds.filter((entry) => entry.endsWith("|makkelijk")).slice(0, 3),
    ["daily-murdoku:2026-03-28|makkelijk", "daily-murdoku:2026-03-29|makkelijk", "daily-murdoku:2026-03-30|makkelijk"],
  );
  const autumn = await gate("2026-10-24T22:30:00Z", () => published());
  assert.equal(autumn.seeds.filter((entry) => entry.startsWith("daily-murdoku:2026-10-25|")).length, 1);
  assert.equal(new Set(autumn.seeds).size, 60);
});

test("G-3: de poort roept generate één keer per datum en graad aan en voegt zelf geen pogingen toe: geen seed met een :1 of :2 erachter", async () => {
  // Een generate die altijd afkeurt: de pogingenlus zit in generate (V53), niet in de poort.
  const { seeds, result } = await gate("2026-12-15T12:00:00Z", (seed) => {
    throw new PublicationError(seed, REJECTED);
  });
  assert.equal(seeds.length, 60);
  assert.equal(new Set(seeds).size, 60);
  assert.equal(result.ok, false);
  for (const entry of seeds) assert.match(entry, /^daily-murdoku:(\d{4}-\d{2}-\d{2}\|makkelijk|gemiddeld:\d{4}-\d{2}-\d{2}\|gemiddeld)$/);
});

test("G-3: de poort is rood als alle 60 puzzels ontbreken, en noemt ze alle 60", async () => {
  const { result, seeds, lines } = await gate("2026-12-15T12:00:00Z", (seed) => {
    throw new PublicationError(seed, REJECTED);
  });
  assert.equal(seeds.length, 60);
  assert.equal(result.ok, false);
  assert.equal(result.days.filter((day) => day.attempt === undefined).length, 60);
  assert.match(lines.at(-1)!, /^Poort rood: 0 van 60 /);
  for (const day of result.days) assert.ok(lines.at(-1)!.includes(`${day.date} (${day.difficulty})`), day.date);
});

test("ALG: een rode datum staat in de log tussen de groene in datumvolgorde, met de datum voor zijn redenen", async () => {
  const { lines } = await gate("2026-12-15T12:00:00Z", (seed) => {
    if (seed === "daily-murdoku:2026-12-20") throw new PublicationError(seed, REJECTED);
    return published();
  });
  const dated = lines.filter((line) => /^\d{4}-\d{2}-\d{2} /.test(line)).map((line) => line.slice(0, 10));
  assert.equal(dated.length, 60);
  assert.deepEqual(dated, [...dated].sort());
  const at = lines.findIndex((line) => line.startsWith("2026-12-20 "));
  assert.ok(lines[at + 1]!.includes("G-3"), lines.join("\n"));
  // Eerst nog de gemiddelde puzzel van die datum, dan de volgende datum.
  assert.ok(lines[at + 2]!.startsWith("2026-12-20 "), lines.join("\n"));
  assert.ok(lines[at + 3]!.startsWith("2026-12-21 "), lines.join("\n"));
});

test("ALG: de poort is zelf deterministisch: dezelfde run met dezelfde vervangende generate geeft dezelfde aanroepen en dezelfde uitkomst, op de duur na", async () => {
  const stub: Generate = (seed) => {
    if (seed.endsWith("2026-12-30")) throw new PublicationError(seed, REJECTED);
    return published(seed.endsWith("2026-12-18") ? 3 : 1);
  };
  const first = await gate("2026-12-15T12:00:00Z", stub);
  const second = await gate("2026-12-15T12:00:00Z", stub);
  assert.deepEqual(first.seeds, second.seeds);
  assert.equal(first.result.ok, second.result.ok);
  const strip = (line: string): string => line.replace(/\d+ ms/, "N ms");
  assert.deepEqual(first.lines.map(strip), second.lines.map(strip));
});

test("ALG: de duur in de log is de duur van generate voor die datum: een trage datum meldt een langere duur dan een snelle", async () => {
  const { result } = await gate("2026-12-15T12:00:00Z", (seed) => {
    if (seed.endsWith("2026-12-16")) {
      const until = performance.now() + 60;
      while (performance.now() < until);
    }
    return published();
  });
  const slow = result.days.find((day) => day.date === "2026-12-16")!;
  assert.ok(slow.ms >= 55, String(slow.ms));
  for (const day of result.days.filter((other) => other.date !== "2026-12-16")) assert.ok(day.ms < 55, `${day.date}: ${day.ms}`);
});

test("ALG: de poort logt geen oplossing: ook niet als generate een fout gooit waar een puzzel met oplossing in zit", async () => {
  const sample = published();
  const secret = JSON.stringify(sample.solution);
  const poisoned = Object.assign(new PublicationError("daily-murdoku:2026-12-20", REJECTED), { candidate: sample.puzzle, solution: sample.solution });
  const { lines, result } = await gate("2026-12-15T12:00:00Z", (seed) => {
    if (seed === "daily-murdoku:2026-12-20") throw poisoned;
    return sample;
  });
  const everything = `${lines.join("\n")}\n${JSON.stringify(result)}`;
  assert.ok(!everything.includes(secret));
  assert.doesNotMatch(everything, /placements/);
  for (const person of sample.puzzle.persons) assert.ok(!everything.includes(person.name), person.name);
});

// --- Het script onder een andere tijdzone van de machine ------------------------------------

/**
 * Draait dist/run-daily-gate.js met een vervangende generate en de tijdzone `TZ`; geeft de aangeroepen
 * seeds en de uitvoer. Met één kern, dus één worker: de vervangende generate telt in zijn geheugen.
 */
function runScriptIn(t: { after: (fn: () => void) => void }, TZ: string) {
  const dir = mkdtempSync(join(tmpdir(), "daily-gate-tz-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const calls = join(dir, "calls.json");
  writeFileSync(
    join(dir, "fake-generate.mjs"),
    `import { writeFileSync } from "node:fs";
const calls = [];
export class PublicationError extends Error { constructor(seed, rejected) { super("G-3"); this.rejected = rejected; } }
export function generate(seed, difficulty) {
  calls.push([seed, difficulty]);
  writeFileSync(${JSON.stringify(calls)}, JSON.stringify(calls));
  return { puzzle: {}, solution: {}, attempt: 1, rejected: [] };
}
`,
  );
  writeFileSync(
    join(dir, "preload.mjs"),
    `import os from "node:os";
import { registerHooks, syncBuiltinESMExports } from "node:module";
os.availableParallelism = () => 1;
syncBuiltinESMExports();
registerHooks({
  resolve(specifier, context, nextResolve) {
    const resolved = nextResolve(specifier, context);
    return resolved.url.endsWith("/dist/publish/generate.js") ? { ...resolved, url: ${JSON.stringify(pathToFileURL(join(dir, "fake-generate.mjs")).href)} } : resolved;
  },
});
`,
  );
  const cwd = join(dir, "werkmap");
  mkdirSync(cwd);
  const amsterdam = new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Amsterdam", calendar: "gregory", numberingSystem: "latn", year: "numeric", month: "2-digit", day: "2-digit" });
  const before = amsterdam.format(new Date());
  const result = spawnSync(
    process.execPath,
    ["--import", pathToFileURL(join(dir, "preload.mjs")).href, fileURLToPath(new URL("./run-daily-gate.js", import.meta.url))],
    { cwd, env: { ...process.env, TZ }, encoding: "utf8", timeout: 60_000, killSignal: "SIGKILL" },
  );
  const after = amsterdam.format(new Date());
  const all = JSON.parse(readFileSync(calls, "utf8")) as Array<[string, string]>;
  assert.equal(all.length, 60);
  // De datums volgen uit de makkelijke seeds; de gemiddelde hebben dezelfde datums (besluit V86).
  const seeds = all.filter(([, difficulty]) => difficulty === "makkelijk").map(([seed]) => seed);
  assert.deepEqual(all.filter(([, difficulty]) => difficulty === "gemiddeld").map(([seed]) => seed), seeds.map((seed) => seed.replace("daily-murdoku:", "daily-murdoku:gemiddeld:")));
  return { result, seeds, before, after };
}

for (const TZ of ["Pacific/Kiritimati", "Pacific/Pago_Pago", "America/Los_Angeles"]) {
  test(`G-2: het script van npm run gate:daily begint bij de Amsterdamse datum van nu, ook als de machine in ${TZ} staat`, (t) => {
    const { result, seeds, before, after } = runScriptIn(t, TZ);
    assert.equal(result.status, 0, result.stderr);
    assert.equal(seeds.length, 30);
    // Draait de test precies rond Amsterdamse middernacht, dan mag het de dag ervoor of erna zijn.
    const first = seeds[0]!.slice("daily-murdoku:".length);
    assert.ok(first === before || first === after, `${first} is niet de Amsterdamse datum van nu (${before})`);
    // Elke datum één dag na de vorige.
    for (let index = 1; index < seeds.length; index++) {
      const gap = (Date.parse(`${seeds[index]!.slice(14)}T00:00:00Z`) - Date.parse(`${seeds[index - 1]!.slice(14)}T00:00:00Z`)) / 86_400_000;
      assert.equal(gap, 1, `${seeds[index - 1]} -> ${seeds[index]}`);
    }
  });
}
