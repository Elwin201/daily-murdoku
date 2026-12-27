import { test, type TestContext } from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { TEST_SEEDS } from "./generated-test-puzzles.js";
import { MAX_WORKERS, startGenerations, type GenerationJob } from "./generations.js";
import { serializePuzzle } from "./model/puzzle.js";
import { serializeSolution } from "./model/solution.js";
import { generate } from "./publish/generate.js";
import { BROWSER_ENTRY, DAILY_ENTRY } from "./site.js";
import { browserModules } from "./site-builder.js";

/*
 * De build en de poort roepen `generate` tegelijk aan, in worker threads (generations.ts). Wat ze
 * opleveren mag daar niet van afhangen: dezelfde site, dezelfde log en dezelfde fout als wanneer één
 * worker alles na elkaar doet (G-1, UI-DAILY, UI-INDEX).
 *
 * De eerste test gebruikt de echte generator. De andere draaien dist/build-site.js en
 * dist/run-daily-gate.js in een eigen proces, met een `--import` die in elke thread:
 * - dist/publish/generate.js omleidt naar een vervangende `generate` (zoals in daily-gate.test.ts);
 * - het aantal kernen van de machine vastzet;
 * - de klok vastzet op `MOMENT`, zodat twee builds hetzelfde venster hebben.
 */

const DIST = fileURLToPath(new URL("./", import.meta.url));
const GOLDEN_DIR = fileURLToPath(new URL("../src/fixtures/golden/", import.meta.url));

/** Het venster is dan 2026-12-21 tot en met 2027-01-19. */
const MOMENT = "2026-12-21T10:00:00Z";
const EASY_FIRST = "daily-murdoku:2026-12-21";
const EASY_LATER = "daily-murdoku:2026-12-23";
const MEDIUM_FIRST = "daily-murdoku:gemiddeld:2026-12-21";

/** Wat de vervangende `generate` bij een seed doet in plaats van een puzzel geven. */
type Failure = "afkeuring" | "bug" | "eigen fout" | "geen fout" | "niet te versturen" | "exit" | "crash";

interface Scenario {
  /** Het aantal kernen dat de machine zegt te hebben. */
  cores: number;
  /** Per seed hoeveel milliseconden de aanroep extra duurt. */
  slow?: Record<string, number>;
  fail?: Record<string, Failure>;
}

function tempDir(t: TestContext): string {
  const dir = mkdtempSync(join(tmpdir(), "daily-murdoku-workers-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  return dir;
}

/**
 * Schrijft de vervangende `generate` en de `--import` in `dir`. Elke puzzel is een golden fixture met
 * de seed als naam van het slachtoffer, zodat een verwisseling opvalt; de poging hangt van de seed
 * af. Elke aanroep zet een regel met de thread en de seed in het bestand `calls` in `dir`.
 */
function writePreload(dir: string, scenario: Scenario): string {
  const realUrl = new URL("./publish/generate.js", import.meta.url).href;
  const fake = join(dir, "fake-generate.mjs");
  const read = (name: string): string => readFileSync(join(GOLDEN_DIR, name), "utf8");
  writeFileSync(
    fake,
    `import { appendFileSync } from "node:fs";
import { threadId } from "node:worker_threads";
import { PublicationError } from ${JSON.stringify(realUrl)};
export { PublicationError };
const scenario = ${JSON.stringify(scenario)};
const puzzles = { makkelijk: ${read("landhuis-6x6.puzzle.json")}, gemiddeld: ${read("villa-6x6.puzzle.json")} };
const solutions = { makkelijk: ${read("landhuis-6x6.solution.json")}, gemiddeld: ${read("villa-6x6.solution.json")} };
class EigenFout extends Error {
  rule = "D-1";
}
EigenFout.prototype.name = "EigenFout";
const wait = (ms) => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
export function generate(seed, difficulty) {
  appendFileSync(${JSON.stringify(join(dir, "calls"))}, threadId + " " + seed + "\\n");
  const number = [...seed].reduce((sum, char) => sum * 31 + char.charCodeAt(0), 7) % 9;
  wait(number + (scenario.slow?.[seed] ?? 0));
  switch (scenario.fail?.[seed]) {
    case "afkeuring": throw new PublicationError(seed, [{ seed, candidate: true, reasons: [{ rule: "V-UNIQUE", message: "afgekeurd" }] }, { seed: seed + ":1", candidate: false, reasons: [{ rule: "G-3", message: "reden van " + seed }] }]);
    case "bug": throw new TypeError("kapot bij " + seed, { cause: new RangeError("dieper kapot") });
    case "eigen fout": throw new EigenFout("kapot bij " + seed);
    case "geen fout": throw "kapot bij " + seed;
    case "niet te versturen": throw Object.assign(new EigenFout("kapot bij " + seed), { functie() {} });
    case "exit": process.exit(7);
    case "crash": queueMicrotask(() => { throw new TypeError("los kapot bij " + seed); }); break;
  }
  const victim = puzzles[difficulty].persons.find((person) => person.role === "victim").name;
  const withSeed = (value) => JSON.parse(JSON.stringify(value).replaceAll(JSON.stringify(victim), JSON.stringify(seed)));
  const rejected = Array.from({ length: number }, (_, index) => ({ seed: seed + index, candidate: false, reasons: [{ rule: "G-3", message: "eerder" }] }));
  return { puzzle: withSeed(puzzles[difficulty]), solution: withSeed(solutions[difficulty]), attempt: number + 1, rejected };
}
`,
  );
  const preload = join(dir, "preload.mjs");
  writeFileSync(
    preload,
    `import os from "node:os";
import { registerHooks, syncBuiltinESMExports } from "node:module";
os.availableParallelism = () => ${scenario.cores};
syncBuiltinESMExports();
globalThis.Date = class extends Date {
  constructor(...args) {
    super(...(args.length === 0 ? [${JSON.stringify(MOMENT)}] : args));
  }
};
registerHooks({
  resolve(specifier, context, nextResolve) {
    const resolved = nextResolve(specifier, context);
    return resolved.url === ${JSON.stringify(realUrl)} && !context.parentURL.endsWith("/fake-generate.mjs") ? { ...resolved, url: ${JSON.stringify(pathToFileURL(fake).href)} } : resolved;
  },
});
`,
  );
  return pathToFileURL(preload).href;
}

/** Draait een gebouwd script in een eigen proces met de vervangende `generate`. Een script dat blijft hangen, geeft `status: null`. */
async function runScript(t: TestContext, script: string, scenario: Scenario, args: readonly string[] = [], env: NodeJS.ProcessEnv = {}) {
  const dir = tempDir(t);
  const preload = writePreload(dir, scenario);
  const child = spawn(process.execPath, ["--import", preload, join(DIST, script), ...args], { env: { ...process.env, ...env }, timeout: 60_000, killSignal: "SIGKILL" });
  let stdout = "";
  let stderr = "";
  child.stdout.setEncoding("utf8").on("data", (chunk: string) => (stdout += chunk));
  child.stderr.setEncoding("utf8").on("data", (chunk: string) => (stderr += chunk));
  const status = await new Promise<number | null>((resolve, reject) => child.on("error", reject).on("close", resolve));
  const calls = existsSync(join(dir, "calls")) ? readFileSync(join(dir, "calls"), "utf8").trimEnd().split("\n").map((line) => line.split(" ")) : [];
  return {
    status,
    stderr,
    // Alleen de tijden verschillen tussen twee runs.
    log: stdout.replaceAll(/\d+ ms/g, "N ms"),
    threads: new Set(calls.map(([thread]) => thread)),
    seeds: calls.map(([, seed]) => seed ?? ""),
  };
}

async function build(t: TestContext, vercelEnv: "preview" | "production", scenario: Scenario) {
  const outDir = join(tempDir(t), "site");
  const run = await runScript(t, "build-site.js", scenario, ["--out", outDir], { VERCEL_ENV: vercelEnv });
  const files = existsSync(outDir) ? readdirSync(outDir, { recursive: true, encoding: "utf8" }).filter((file) => statSync(join(outDir, file)).isFile()).sort() : [];
  return { ...run, log: run.log.replace(outDir, "OUT"), site: new Map(files.map((file) => [file, readFileSync(join(outDir, file), "latin1")])) };
}

// --- Dezelfde uitkomst -------------------------------------------------------------------

test("G-1: de echte generator geeft in workers voor elke seed bytegelijk dezelfde puzzel, oplossing, poging en afkeuringen als in deze thread, in de volgorde van de lijst", async () => {
  const jobs: GenerationJob[] = [
    ...["preview:1", "preview:2", "preview:3", "preview:4"].map((seed) => ({ seed, difficulty: "makkelijk" as const })),
    // Een gemiddelde puzzel die weinig tijd kost (zie daily-gate.test.ts).
    { seed: "daily-murdoku:gemiddeld:2026-12-31", difficulty: "gemiddeld" },
  ];
  const generations = startGenerations(jobs);
  try {
    for (const { seed, difficulty } of jobs) {
      const generation = await generations.next();
      assert.ok("published" in generation, seed);
      const { published, ms } = generation;
      const expected = generate(seed, difficulty);
      assert.deepEqual(published, expected, seed);
      assert.equal(serializePuzzle(published.puzzle), serializePuzzle(expected.puzzle), seed);
      assert.equal(serializeSolution(published.solution), serializeSolution(expected.solution), seed);
      assert.ok(Number.isInteger(ms) && ms > 0, `${seed}: ${ms}`);
    }
    await assert.rejects(generations.next(), RangeError);
  } finally {
    await generations.close();
  }
});

for (const vercelEnv of ["preview", "production"] as const) {
  test(`G-1: een ${vercelEnv === "preview" ? "preview-build" : "productiebuild"} met vier workers geeft bytegelijk dezelfde site en dezelfde log als met één, ook als de eerste seeds als laatste klaar zijn (UI-DAILY, UI-INDEX)`, async (t) => {
    const fail: Scenario["fail"] = { "preview:2": "afkeuring" };
    const [one, four] = await Promise.all([
      build(t, vercelEnv, { cores: 1, fail }),
      build(t, vercelEnv, { cores: 4, fail, slow: { [EASY_FIRST]: 700, [MEDIUM_FIRST]: 300, "preview:1": 300 } }),
    ]);
    assert.equal(one.status, 0, one.stderr);
    assert.equal(four.status, 0, four.stderr);
    assert.equal(one.threads.size, 1);
    assert.equal(four.threads.size, 4);
    assert.equal(four.seeds.length, 60 + (vercelEnv === "preview" ? TEST_SEEDS.length : 0));
    assert.deepEqual([...four.seeds].sort(), [...one.seeds].sort());

    assert.ok(one.site.size > 10);
    assert.deepEqual([...four.site.keys()], [...one.site.keys()]);
    for (const [file, content] of one.site) assert.ok(four.site.get(file) === content, `${file} verschilt`);
    assert.equal(four.log, one.log);

    // De puzzel van een datum staat bij die datum: de seed is de naam van het slachtoffer.
    const data = /id="daily-puzzles">([\s\S]*?)<\/script>/.exec(four.site.get("index.html") ?? "")?.[1] ?? assert.fail("geen puzzels");
    const daily = Object.entries(JSON.parse(data) as Record<string, { persons: Array<{ name: string }> }>);
    assert.equal(daily.length, 30);
    for (const [date, puzzle] of daily) assert.ok(puzzle.persons.some(({ name }) => name === `daily-murdoku:${date}`), date);
    if (vercelEnv === "preview") {
      assert.match(four.site.get("index.html") ?? "", /Geen puzzel/);
      assert.match(four.log, /^Testseed "preview:2": geen puzzel na 2 pogingen, N ms$/m);
    }
  });
}

test("G-3: de poort geeft met vier workers dezelfde log als met één, in de volgorde van de datums, ook met een rode datum (§7 Pipeline-poort)", async (t) => {
  const fail: Scenario["fail"] = { [EASY_LATER]: "afkeuring" };
  const [one, four] = await Promise.all([
    runScript(t, "run-daily-gate.js", { cores: 1, fail }),
    runScript(t, "run-daily-gate.js", { cores: 4, fail, slow: { [EASY_FIRST]: 700 } }),
  ]);
  assert.equal(one.status, 1, one.stderr);
  assert.equal(four.status, 1, four.stderr);
  assert.equal(four.threads.size, 4);
  assert.equal(four.seeds.length, 60);
  assert.equal(four.log, one.log);
  assert.match(four.log, /Poort rood: 59 van 60 puzzels zijn goedgekeurd; geen puzzel voor 2026-12-23 \(makkelijk\)\n$/);
});

test("ALG: er zijn niet meer workers dan kernen, en nooit meer dan MAX_WORKERS", async (t) => {
  assert.equal(MAX_WORKERS, 4);
  const runs = await Promise.all([2, 64].map((cores) => runScript(t, "run-daily-gate.js", { cores })));
  assert.deepEqual(runs.map(({ status, threads }) => [status, threads.size]), [[0, 2], [0, MAX_WORKERS]]);
});

// --- Dezelfde fout -----------------------------------------------------------------------

/** Elke fout met wat er dan op stderr staat over de seed. */
const FAILURES: Array<[failure: Failure, seed: string, expected: RegExp[]]> = [
  ["afkeuring", EASY_LATER, [/^De build is mislukt: puzzel van de dag 2026-12-23 \(seed "daily-murdoku:2026-12-23"\): G-3: geen goedgekeurde puzzel na 2 pogingen: "daily-murdoku:2026-12-23": V-UNIQUE; "daily-murdoku:2026-12-23:1": G-3$/m]],
  ["bug", EASY_LATER, [/puzzel van de dag "daily-murdoku:2026-12-23": de generator gaf een onverwachte fout: TypeError: kapot bij daily-murdoku:2026-12-23/, /\[cause\]: TypeError: kapot bij/, /\[cause\]: RangeError: dieper kapot/, /fake-generate\.mjs:\d+/]],
  ["bug", "preview:3", [/testseed "preview:3": de generator gaf een onverwachte fout: TypeError: kapot bij preview:3/, /\[cause\]: TypeError: kapot bij/]],
  ["eigen fout", EASY_LATER, [/onverwachte fout: EigenFout: kapot bij daily-murdoku:2026-12-23/, /rule: 'D-1'/]],
  ["geen fout", EASY_LATER, [/onverwachte fout: kapot bij daily-murdoku:2026-12-23/, /\[cause\]: 'kapot bij/]],
  ["niet te versturen", EASY_LATER, [/onverwachte fout: EigenFout: kapot bij daily-murdoku:2026-12-23/]],
  ["exit", EASY_LATER, [/puzzel van de dag "daily-murdoku:2026-12-23": .*de worker stopte voortijdig, met code 7/]],
  ["exit", "preview:3", [/testseed "preview:3": .*de worker stopte voortijdig, met code 7/]],
];

for (const [failure, seed, expected] of FAILURES) {
  test(`UI-DAILY: faalt generate in een worker met "${failure}" bij ${seed}, dan faalt de build met die seed en de oorspronkelijke fout, en schrijft hij niets (G-3, besluit V79)`, async (t) => {
    const { status, stderr, site } = await build(t, "preview", { cores: 4, fail: { [seed]: failure } });
    assert.notEqual(status, null, "de build blijft hangen");
    assert.notEqual(status, 0);
    for (const pattern of expected) assert.match(stderr, pattern);
    assert.equal(site.size, 0);
  });
}

test("ALG: ook een fout die in een worker los van generate ontstaat, laat de build en de poort falen in plaats van hangen", async (t) => {
  // Eén worker: die heeft na de crash zeker nog een seed te doen. Met meer workers kan de lijst dan al leeg zijn.
  const scenario: Scenario = { cores: 1, fail: { [EASY_LATER]: "crash" } };
  const [site, gate] = await Promise.all([build(t, "production", scenario), runScript(t, "run-daily-gate.js", scenario)]);
  for (const { status, stderr } of [site, gate]) {
    assert.notEqual(status, null, "het script blijft hangen");
    assert.notEqual(status, 0);
    assert.match(stderr, /los kapot bij daily-murdoku:2026-12-23/);
    // V79, UI-DAILY: ook zo'n fout hoort bij een seed.
    assert.match(stderr, /"daily-murdoku:[^"]+": de generator gaf een onverwachte fout: TypeError: los kapot/);
  }
  assert.equal(site.site.size, 0);
});

for (const [first, last] of [["afkeuring", "bug"], ["bug", "afkeuring"], ["bug", "exit"], ["exit", "bug"]] as const) {
  test(`UI-DAILY: bij twee fouten tegelijk meldt de build altijd de eerste in de volgorde van de puzzels, ook als die als laatste komt: eerst "${first}", dan "${last}" (G-1)`, async (t) => {
    const { status, stderr, site, seeds } = await build(t, "production", { cores: 4, slow: { [EASY_FIRST]: 500 }, fail: { [EASY_FIRST]: first, [EASY_LATER]: last } });
    assert.notEqual(status, null, "de build blijft hangen");
    assert.notEqual(status, 0);
    assert.match(stderr, first === "afkeuring" ? /^De build is mislukt: puzzel van de dag 2026-12-21 / : /puzzel van de dag "daily-murdoku:2026-12-21": de generator gaf een onverwachte fout/);
    assert.ok(!stderr.includes(EASY_LATER), stderr);
    assert.ok(seeds.includes(EASY_LATER), "de latere fout is niet voorgekomen");
    assert.equal(site.size, 0);
  });
}

test("ALG: na een onverwachte fout deelt de build geen seeds meer uit", async (t) => {
  const { status, seeds } = await build(t, "production", { cores: 4, fail: { [EASY_FIRST]: "bug" }, slow: { [EASY_LATER]: 300 } });
  assert.notEqual(status, 0);
  assert.ok(seeds.length < 60, String(seeds.length));
});

test("UI-DAILY: heeft een datum geen goedgekeurde puzzel, dan wacht de build niet op de seeds die nog lopen", async (t) => {
  const { status, stderr } = await build(t, "production", { cores: 4, fail: { [EASY_FIRST]: "afkeuring" }, slow: { [EASY_LATER]: 3_600_000 } });
  assert.equal(status, 1, stderr);
  assert.match(stderr, /^De build is mislukt: puzzel van de dag 2026-12-21 /);
});

// --- De browser --------------------------------------------------------------------------

test("UI-BUILD: de browsercode van de site bevat geen module met workers: generations.ts en generations-worker.ts blijven in de build", async () => {
  for (const entry of [DAILY_ENTRY, BROWSER_ENTRY]) {
    const modules = await browserModules(DIST, entry);
    assert.ok(modules.size > 1);
    for (const [file, source] of modules) assert.doesNotMatch(`${file}\n${source}`, /generations|worker_threads/, file);
  }
});
