import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { DAILY_GATE_DAYS, checkDailyPuzzle, runDailyGate, type DailyGateDay } from "./daily-gate.js";
import { dailyDates } from "./daily-seed.js";
import type { Generate } from "./generated-test-puzzles.js";
import { parsePuzzle } from "./model/puzzle.js";
import { parseSolution } from "./model/solution.js";
import { PublicationError, generate, type Published, type RejectedAttempt } from "./publish/generate.js";

/*
 * De pipeline-poort voor de puzzels van de dag (spec §7, rij "Pipeline-poort"; G-2 en G-3;
 * story 6f): voor de Amsterdamse datum van de run en de 29 dagen erna moet
 * `generate(seed, "makkelijk")` een goedgekeurde puzzel geven.
 *
 * Deze tests gebruiken een vervangende `generate`, op één na: die laat de echte generator één
 * vaste datum maken. Ook het script zelf draait hier met een vervangende `generate` (onderaan).
 * Alle 30 datums van vandaag met de echte generator maakt alleen `npm run gate:daily`, in de
 * job daily-gate van de pipeline; de opbouw van die job staat in e2e-pipeline.test.ts. Zo hangt
 * de uitkomst van `npm test` niet af van de dag waarop hij draait.
 */

const MOMENT = new Date("2026-12-15T12:00:00Z");
const DATES = dailyDates(MOMENT, 30);

/** De 60 aanroepen van de poort, in volgorde: per datum eerst de makkelijke puzzel, dan de gemiddelde (besluit V86). */
const callsFor = (dates: readonly string[]): Array<[seed: string, difficulty: string]> =>
  dates.flatMap((date): Array<[string, string]> => [
    [`daily-murdoku:${date}`, "makkelijk"],
    [`daily-murdoku:gemiddeld:${date}`, "gemiddeld"],
  ]);

/** Een goedgekeurde puzzel om door te geven: de golden fixture feest-6x6. `tsc` kopieert geen JSON naar dist/. */
function published(attempt: number = 1, rejected: RejectedAttempt[] = []): Published {
  const read = (suffix: string): string => readFileSync(new URL(`../src/fixtures/golden/feest-6x6.${suffix}.json`, import.meta.url), "utf8");
  const puzzle = parsePuzzle(read("puzzle"));
  const solution = parseSolution(read("solution"));
  assert.ok(puzzle.ok && solution.ok);
  return { puzzle: puzzle.value, solution: solution.value, attempt, rejected };
}

const REJECTED: RejectedAttempt[] = [
  { seed: "daily-murdoku:2027-01-10", candidate: true, reasons: [{ rule: "V-UNIQUE", message: "de verifier keurt deze eis af" }, { rule: "S-3", message: "de deductie-solver lost de puzzel niet op" }] },
  { seed: "daily-murdoku:2027-01-10:1", candidate: false, reasons: [{ rule: "G-3", message: "D-3: geen puzzel gevonden" }] },
];

/** Een `generate` die bijhoudt waarmee hij is aangeroepen en voor de seeds in `failing` een G-3-fout gooit. */
function recorder(failing: Record<string, RejectedAttempt[]> = {}, attempts: Record<string, number> = {}) {
  const calls: Array<[seed: string, difficulty: string]> = [];
  const fake: Generate = (seed, difficulty) => {
    calls.push([seed, difficulty]);
    const rejected = failing[seed];
    if (rejected !== undefined) throw new PublicationError(seed, rejected);
    return published(attempts[seed] ?? 1);
  };
  return { calls, fake };
}

async function run(fake: Generate, moment: Date = MOMENT) {
  const lines: string[] = [];
  const result = await runDailyGate({ instant: moment, generate: fake, log: (line) => lines.push(line) });
  return { result, lines, text: lines.join("\n") };
}

// --- De poort slaagt ---------------------------------------------------------------------

test('G-3: de poort roept generate precies één keer aan voor elk van de 30 datums in beide graden, in volgorde, met de seed van die datum en graad (G-2, §7 Pipeline-poort, besluit V86)', async () => {
  const { calls, fake } = recorder();
  await run(fake);
  assert.equal(DAILY_GATE_DAYS, 30);
  assert.equal(calls.length, 60);
  assert.deepEqual(calls, callsFor(DATES));
  assert.deepEqual(calls.slice(0, 2), [["daily-murdoku:2026-12-15", "makkelijk"], ["daily-murdoku:gemiddeld:2026-12-15", "gemiddeld"]]);
  assert.deepEqual(calls.slice(58), [["daily-murdoku:2027-01-13", "makkelijk"], ["daily-murdoku:gemiddeld:2027-01-13", "gemiddeld"]]);
});

test("G-2: de poort begint bij de Amsterdamse datum van de run, niet bij de UTC-datum, en telt kalenderdagen over de wisseling van de klok", async () => {
  // 00:30 Amsterdamse tijd op 2026-10-25, de dag van 25 uur; in UTC is het nog 24 oktober.
  const { calls, fake } = recorder();
  const { result } = await run(fake, new Date("2026-10-24T22:30:00Z"));
  assert.equal(calls[0]?.[0], "daily-murdoku:2026-10-25");
  assert.equal(calls[2]?.[0], "daily-murdoku:2026-10-26");
  assert.equal(calls[58]?.[0], "daily-murdoku:2026-11-23");
  assert.equal(new Set(calls.map(([seed]) => seed)).size, 60);
  assert.deepEqual(result.days.map((day) => day.date), dailyDates(new Date("2026-10-24T22:30:00Z"), 30).flatMap((date) => [date, date]));
});

test("G-3: de poort slaagt als elke datum een goedgekeurde puzzel heeft, en meldt per datum de seed, de poging en de duur", async () => {
  const { fake } = recorder({}, { "daily-murdoku:2026-12-20": 4 });
  const { result } = await run(fake);
  assert.equal(result.ok, true);
  assert.equal(result.days.length, 60);
  for (const [index, day] of result.days.entries()) {
    const [seed, difficulty] = callsFor(DATES)[index]!;
    assert.equal(day.date, DATES[Math.floor(index / 2)]);
    assert.equal(day.seed, seed);
    assert.equal(day.difficulty, difficulty);
    assert.equal(day.attempt, day.seed === "daily-murdoku:2026-12-20" ? 4 : 1);
    assert.ok(Number.isInteger(day.ms) && day.ms >= 0, String(day.ms));
  }
});

test("ALG: de log van een geslaagde poort heeft per datum en graad één regel met de datum, de seed, de poging en de duur in milliseconden, en eindigt met het oordeel", async () => {
  const { fake } = recorder({}, { "daily-murdoku:2026-12-20": 4 });
  const { lines } = await run(fake);
  for (const date of DATES) {
    const mine = lines.filter((line) => line.includes(date) && /poging/.test(line));
    assert.equal(mine.length, 2, `${date}: ${mine.join(" | ")}`);
    assert.match(mine[0]!, new RegExp(`^${date} "daily-murdoku:${date}": poging ${date === "2026-12-20" ? 4 : 1}, \\d+ ms$`));
    assert.match(mine[1]!, new RegExp(`^${date} "daily-murdoku:gemiddeld:${date}": poging 1, \\d+ ms$`));
  }
  assert.equal(lines.at(-1), "Poort groen: 60 van 60 puzzels zijn goedgekeurd (30 datums, makkelijk en gemiddeld)");
  assert.doesNotMatch(lines.join("\n"), /rood|geen puzzel/i);
});

test("G-3: een puzzel die pas bij een latere poging is goedgekeurd, houdt de poort niet tegen: de afgekeurde pogingen daarvoor horen bij G-3", async () => {
  const earlier: RejectedAttempt[] = [{ seed: "daily-murdoku:2026-12-15", candidate: true, reasons: [{ rule: "V-MINIMAL", message: "afgekeurd" }] }];
  const { result } = await run((seed) => published(seed === "daily-murdoku:2026-12-15" ? 2 : 1, seed === "daily-murdoku:2026-12-15" ? earlier : []));
  assert.equal(result.ok, true);
  assert.equal(result.days[0]?.attempt, 2);
  assert.deepEqual(result.days[0]?.rejected, earlier);
});

// --- De poort faalt ----------------------------------------------------------------------

test("G-3: gooit generate voor de 27e datum een G-3-fout, dan controleert de poort toch alle 60 puzzels en is hij rood", async () => {
  const seed27 = `daily-murdoku:${DATES[26]}`;
  assert.equal(seed27, "daily-murdoku:2027-01-10");
  const { calls, fake } = recorder({ [seed27]: REJECTED });
  const { result } = await run(fake);
  assert.equal(result.ok, false);
  assert.equal(calls.length, 60, "de poort stopt bij de eerste rode datum");
  assert.deepEqual(calls, callsFor(DATES));
  assert.equal(result.days.length, 60);
  assert.deepEqual(
    result.days.filter((day) => day.attempt === undefined).map((day) => [day.date, day.difficulty]),
    [["2027-01-10", "makkelijk"]],
  );
  assert.deepEqual(result.days[52]?.rejected, REJECTED);
  // De gemiddelde puzzel van die datum en de andere datums zijn gewoon goedgekeurd.
  assert.equal(result.days[53]?.attempt, 1);
  assert.equal(result.days[59]?.attempt, 1);
});

test("ALG: de log van een rode poort noemt de datum zonder puzzel, het aantal pogingen en per poging de seed en de redenen met hun regel-ID, ook een poging zonder puzzel (V54)", async () => {
  const { fake } = recorder({ "daily-murdoku:2027-01-10": REJECTED });
  const { lines, text } = await run(fake);
  const at = lines.findIndex((line) => line.startsWith("2027-01-10 "));
  assert.notEqual(at, -1, text);
  assert.match(lines[at]!, /^2027-01-10 "daily-murdoku:2027-01-10": geen puzzel na 2 pogingen, \d+ ms$/);
  assert.equal(lines[at + 1], '  "daily-murdoku:2027-01-10": V-UNIQUE: de verifier keurt deze eis af; S-3: de deductie-solver lost de puzzel niet op');
  assert.equal(lines[at + 2], '  "daily-murdoku:2027-01-10:1": G-3: D-3: geen puzzel gevonden');
  // De gemiddelde puzzel van die datum en de datums erna staan er ook: de poort is doorgegaan.
  assert.match(lines[at + 3]!, /^2027-01-10 "daily-murdoku:gemiddeld:2027-01-10": poging 1, \d+ ms$/);
  assert.match(lines[at + 4]!, /^2027-01-11 "daily-murdoku:2027-01-11": poging 1, \d+ ms$/);
  assert.equal(lines.at(-1), "Poort rood: 59 van 60 puzzels zijn goedgekeurd; geen puzzel voor 2027-01-10 (makkelijk)");
  assert.doesNotMatch(text, /Poort groen/);
});

test("G-3: de poort is ook rood bij één rode puzzel, makkelijk of gemiddeld, op de eerste of laatste datum, en bij meer rode puzzels noemt het oordeel ze allemaal met datum en graad (§7 Pipeline-poort, besluit V86)", async () => {
  // De index in de 60 aanroepen: even is makkelijk, oneven is gemiddeld.
  for (const red of [[0], [1], [58], [59], [0, 1, 27, 59]]) {
    const failing = Object.fromEntries(red.map((index) => [callsFor(DATES)[index]![0], [REJECTED[1]!]]));
    const { calls, fake } = recorder(failing);
    const { result, lines } = await run(fake);
    assert.equal(result.ok, false, String(red));
    assert.equal(calls.length, 60, String(red));
    assert.deepEqual(result.days.flatMap((day, index) => (day.attempt === undefined ? [index] : [])), red);
    assert.equal(
      lines.at(-1),
      `Poort rood: ${60 - red.length} van 60 puzzels zijn goedgekeurd; geen puzzel voor ${red.map((index) => `${DATES[Math.floor(index / 2)]} (${callsFor(DATES)[index]![1]})`).join(", ")}`,
    );
    for (const index of red) {
      assert.ok(lines.some((line) => line.startsWith(`${DATES[Math.floor(index / 2)]} "${callsFor(DATES)[index]![0]}": geen puzzel na 1 poging,`)), String(index));
    }
  }
});

const UNEXPECTED: Array<[what: string, thrown: unknown, text: string]> = [
  ["een TypeError", new TypeError("Cannot read properties of undefined (reading 'cells')"), "Cannot read properties of undefined (reading 'cells')"],
  ["een fout die alleen op een afkeuring lijkt", Object.assign(new Error("G-3: geen puzzel"), { rule: "G-3", rejected: REJECTED }), "G-3: geen puzzel"],
  ["een waarde die geen fout is", "kapot", "kapot"],
];

for (const [what, thrown, text] of UNEXPECTED) {
  test(`G-3: alleen een afkeuring van G-3 is een rode datum: ${what} uit generate is een bug en komt naar buiten als fout die de datum en de melding noemt`, async () => {
    await assert.rejects(
      () =>
        run((seed) => {
          if (seed === "daily-murdoku:2026-12-17") throw thrown;
          return published();
        }),
      (error) => {
        assert.ok(error instanceof Error);
        assert.ok(!(error instanceof PublicationError));
        assert.ok(error.message.includes('"daily-murdoku:2026-12-17"'), error.message);
        assert.ok(error.message.includes(text), error.message);
        assert.equal(error.cause, thrown);
        return true;
      },
    );
  });
}

// --- De poort controleert alleen: een beknopte log en geen bestand ---------------------------

// Wat de log wel en niet toont is een bouwkeuze en geen eis uit de spec (antwoord van de product
// owner bij story 6f): deze tests heten daarom ALG.

test("ALG: de log en de uitkomst van de poort zijn beknopt en bevatten geen puzzel en geen oplossing: alleen datum, graad, seed, poging, duur en bij een rode datum de redenen", async () => {
  const sample = published();
  const { fake } = recorder({ "daily-murdoku:2027-01-10": REJECTED }, { "daily-murdoku:2026-12-20": 3 });
  const { result, text } = await run(fake);
  const everything = `${text}\n${JSON.stringify(result)}`;
  for (const person of sample.puzzle.persons) assert.ok(!everything.includes(person.name), person.name);
  for (const room of sample.puzzle.rooms) assert.ok(!everything.includes(room.name), room.name);
  assert.doesNotMatch(everything, /placements|roomGrid|persons|clues|formatVersion/);
  // De uitkomst heeft per datum en graad precies deze velden: er is geen veld waar een puzzel in kan staan.
  for (const day of result.days) assert.deepEqual(Object.keys(day).sort(), ["attempt", "date", "difficulty", "ms", "rejected", "seed"]);
  assert.deepEqual(Object.keys(result).sort(), ["days", "ok"]);
});

test("ALG: de poort schrijft geen bestand, dus ook niets naar public/: zijn modules importeren alleen de seed van de dag, de publicatie en de workers die generate aanroepen, van node: alleen os en worker_threads, en niets van de site (story 6f)", () => {
  const imports = (file: string): string[] =>
    [...readFileSync(new URL(`../src/${file}`, import.meta.url), "utf8").matchAll(/\b(?:from|import)\s*\(?\s*["']([^"']+)["']/g)].map((match) => match[1]!).sort();
  assert.deepEqual(imports("daily-seed.ts"), []);
  assert.deepEqual(imports("daily-gate.ts"), ["./daily-seed.js", "./generated-test-puzzles.js", "./generations.js", "./publish/generate.js"]);
  assert.deepEqual(imports("generations.ts"), ["./generated-test-puzzles.js", "./model/puzzle.js", "./publish/generate.js", "node:os", "node:worker_threads"]);
  assert.deepEqual(imports("generations-worker.ts"), ["./generations.js", "node:worker_threads"]);
  assert.deepEqual(imports("run-daily-gate.ts"), ["./daily-gate.js"]);
  // Van de testpuzzels alleen het type van generate: zonder `import type` zou de site meekomen.
  for (const file of ["daily-gate.ts", "generations.ts"]) {
    assert.match(readFileSync(new URL(`../src/${file}`, import.meta.url), "utf8"), /import type \{ Generate \} from "\.\/generated-test-puzzles\.js";/);
  }

  const { scripts } = JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8")) as { scripts: Record<string, string> };
  // Alleen compileren en de poort draaien: geen build van de site.
  assert.equal(scripts["gate:daily"], "tsc && node dist/run-daily-gate.js");
});

// --- Eén datum, met de echte generator ----------------------------------------------------

test("G-3: zonder vervangende generate maakt de poort de puzzel van een datum met de echte generate(seed, \"makkelijk\"): dezelfde poging en dezelfde afgekeurde pogingen (G-1)", () => {
  const date = "2026-12-15";
  const expected = generate(`daily-murdoku:${date}`, "makkelijk");
  const day: DailyGateDay = checkDailyPuzzle(date, "makkelijk");
  assert.equal(day.date, date);
  assert.equal(day.seed, "daily-murdoku:2026-12-15");
  assert.equal(day.attempt, expected.attempt);
  assert.deepEqual(day.rejected, expected.rejected);
  assert.ok(Number.isInteger(day.ms) && day.ms > 0, String(day.ms));
});

test('G-3: ook bij "gemiddeld" maakt de poort zonder vervangende generate de puzzel met de echte generate(seed, "gemiddeld"), met de seed van die graad (G-2, §7 Pipeline-poort, besluit V86)', () => {
  // Een datum waarvan de gemiddelde puzzel weinig tijd kost: een halve seconde in plaats van enkele seconden.
  const date = "2026-12-31";
  const expected = generate(`daily-murdoku:gemiddeld:${date}`, "gemiddeld");
  assert.equal(expected.puzzle.difficulty, "gemiddeld");
  const day = checkDailyPuzzle(date, "gemiddeld");
  assert.deepEqual({ ...day, ms: 0 }, { date, difficulty: "gemiddeld", seed: "daily-murdoku:gemiddeld:2026-12-31", attempt: expected.attempt, rejected: expected.rejected, ms: 0 });
});

test("ALG: de poort meet per datum hoe lang generate erover deed, in hele milliseconden, ook bij een datum zonder puzzel", () => {
  const slow: Generate = (seed) => {
    const until = performance.now() + 30;
    while (performance.now() < until);
    if (seed.endsWith("2026-12-16")) throw new PublicationError(seed, REJECTED);
    return published();
  };
  for (const date of ["2026-12-15", "2026-12-16"]) {
    const day = checkDailyPuzzle(date, "makkelijk", slow);
    assert.ok(Number.isInteger(day.ms) && day.ms >= 29 && day.ms < 5000, String(day.ms));
  }
});

test("ALG: de poort wijzigt de uitkomst van generate en het moment niet", async () => {
  const result = published(3, structuredClone(REJECTED));
  const before = JSON.stringify(result);
  const moment = new Date(MOMENT);
  await runDailyGate({ instant: moment, generate: () => result });
  assert.equal(JSON.stringify(result), before);
  assert.equal(moment.getTime(), MOMENT.getTime());
});

// --- Het script: npm run gate:daily ---------------------------------------------------------

/*
 * Het script zelf (dist/run-daily-gate.js), met de datum van nu. Om de uitkomst niet van de dag
 * en van de echte generator te laten afhangen, laadt de test het script met een vervangende
 * module voor src/publish/generate.ts: een `--import` die de import van dat ene bestand omleidt
 * (`registerHooks` van node:module). Het script en de poort zelf zijn de echte.
 *
 * De vervangende `generate` telt zijn aanroepen in het geheugen van de worker. Daarom doet de
 * `--import` alsof de machine één kern heeft: dan is er één worker. De tests met meer workers staan
 * in generations.test.ts.
 *
 * `mode` zegt wat de vervangende `generate` doet: "groen" keurt alles goed, "rood" gooit bij
 * de 54e aanroep, de gemiddelde puzzel van de 27e datum, een G-3-fout en "bug" gooit daar een TypeError.
 */
function runScript(t: { after: (fn: () => void) => void }, mode: "groen" | "rood" | "bug") {
  const dir = mkdtempSync(join(tmpdir(), "daily-gate-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const calls = join(dir, "calls.json");
  writeFileSync(
    join(dir, "fake-generate.mjs"),
    `import { writeFileSync } from "node:fs";
const calls = [];
export class PublicationError extends Error {
  constructor(seed, rejected) {
    super("G-3: geen goedgekeurde puzzel voor " + seed);
    this.rejected = rejected;
  }
}
export function generate(seed, difficulty) {
  calls.push([seed, difficulty]);
  writeFileSync(${JSON.stringify(calls)}, JSON.stringify(calls));
  if (calls.length === 54 && process.env.FAKE_MODE === "rood") {
    throw new PublicationError(seed, [{ seed, candidate: false, reasons: [{ rule: "G-3", message: "D-3: geen puzzel gevonden" }] }]);
  }
  if (calls.length === 54 && process.env.FAKE_MODE === "bug") throw new TypeError("kapot in de generator");
  return { puzzle: { geheim: "PUZZEL" }, solution: { geheim: "OPLOSSING" }, attempt: 1, rejected: [] };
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
  const before = dailyDates(new Date(), 30);
  const result = spawnSync(
    process.execPath,
    ["--import", pathToFileURL(join(dir, "preload.mjs")).href, fileURLToPath(new URL("./run-daily-gate.js", import.meta.url))],
    { cwd, env: { ...process.env, FAKE_MODE: mode }, encoding: "utf8", timeout: 60_000, killSignal: "SIGKILL" },
  );
  const after = dailyDates(new Date(), 30);
  const seeds = (JSON.parse(readFileSync(calls, "utf8")) as Array<[string, string]>).map(([seed]) => seed);
  return { result, seeds, lines: result.stdout.trimEnd().split("\n"), before, after, written: readdirSync(cwd) };
}

test("G-3: het script van npm run gate:daily maakt de 30 datums vanaf de Amsterdamse datum van nu in beide graden, logt per puzzel de poging en de duur, schrijft niets in de werkmap en eindigt met code 0", (t) => {
  const { result, seeds, lines, before, after, written } = runScript(t, "groen");
  assert.equal(result.status, 0, result.stderr);
  assert.equal(result.stderr, "");
  assert.equal(seeds.length, 60);
  // Vandaag in Amsterdam; draait de test precies rond middernacht, dan de dag ervoor of erna.
  const dates = seeds[0] === `daily-murdoku:${before[0]}` ? before : after;
  assert.deepEqual(seeds, callsFor(dates).map(([seed]) => seed));
  assert.equal(lines.length, 61, result.stdout);
  for (const [index, seed] of seeds.entries()) {
    assert.match(lines[index]!, new RegExp(`^${dates[Math.floor(index / 2)]} "${seed}": poging 1, \\d+ ms$`));
  }
  assert.equal(lines[60], "Poort groen: 60 van 60 puzzels zijn goedgekeurd (30 datums, makkelijk en gemiddeld)");
  assert.doesNotMatch(result.stdout, /PUZZEL|OPLOSSING|geheim/);
  assert.deepEqual(written, []);
});

test("G-3: het script eindigt met een code die niet 0 is als de 27e datum geen goedgekeurde gemiddelde puzzel heeft, na alle 60 puzzels, en noemt de datum met zijn redenen", (t) => {
  const { result, seeds, lines } = runScript(t, "rood");
  assert.equal(result.status, 1, result.stderr);
  assert.equal(seeds.length, 60, "het script stopt bij de rode datum");
  const red = seeds[53]!.slice("daily-murdoku:gemiddeld:".length);
  assert.match(lines[53]!, new RegExp(`^${red} "daily-murdoku:gemiddeld:${red}": geen puzzel na 1 poging, \\d+ ms$`));
  assert.equal(lines[54], `  "daily-murdoku:gemiddeld:${red}": G-3: D-3: geen puzzel gevonden`);
  assert.equal(lines.at(-1), `Poort rood: 59 van 60 puzzels zijn goedgekeurd; geen puzzel voor ${red} (gemiddeld)`);
  assert.equal(lines.length, 62, result.stdout);
});

test("G-3: het script eindigt met een code die niet 0 is bij een onverwachte fout van de generator, en de fout noemt de seed van de datum", (t) => {
  const { result, seeds } = runScript(t, "bug");
  assert.notEqual(result.status, 0);
  assert.notEqual(result.status, null, "het script is afgebroken door de tijdslimiet");
  assert.equal(seeds.length, 54);
  assert.ok(result.stderr.includes(`puzzel van de dag ${JSON.stringify(seeds[53])}: de generator gaf een onverwachte fout: TypeError: kapot in de generator`), result.stderr);
  assert.doesNotMatch(result.stdout, /Poort groen/);
});
