import { after, test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { LOCAL_HEAP_MB, LOCAL_SHARDS, localOptions, runLocal, type LocalOptions } from "./local.js";

/*
 * De property-test op de eigen machine: `npm run test:property:local` (local.ts). Hij draait
 * de shards van de property-test tegelijk, elk in een eigen proces, en daarna het rapport over
 * de hele set (report.ts), net als de jobs `property` en `property-report` in CI.
 *
 * Hier draaien in plaats van de echte property-test kleine nagemaakte scripts: een "shard" die
 * opschrijft met welke omgeving hij draaide en een rapport schrijft, en een "rapport" dat
 * opschrijft welke rapporten het kreeg. Zo is te zien wat de runner doet, zonder de minuten
 * van de echte set.
 */

const TMP = mkdtempSync(join(tmpdir(), "daily-murdoku-local-"));
after(() => rmSync(TMP, { recursive: true, force: true }));

/*
 * Een nagemaakte shard. Hij wacht tot alle shards zijn begonnen (dus draaien ze tegelijk; na
 * vijf seconden geeft hij het op en faalt hij), schrijft zijn omgeving weg, schrijft een
 * regel naar stdout en stderr, en schrijft een rapport, behalve als FAKE_FAIL of
 * FAKE_NO_REPORT zijn shard noemt. FAKE_FAIL laat hem daarna falen.
 */
const FAKE_SHARD = `
import { readdirSync, writeFileSync } from "node:fs";
const dir = process.env.FAKE_DIR;
const shard = process.env.PROPERTY_SHARD;
const name = shard.replace("/", "-");
writeFileSync(dir + "/started-" + name, "");
const deadline = Date.now() + 5000;
while (readdirSync(dir).filter((file) => file.startsWith("started-")).length < Number(process.env.FAKE_SHARDS)) {
  if (Date.now() > deadline) {
    console.error("de shards draaien niet tegelijk");
    process.exit(3);
  }
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 10);
}
const seen = Object.fromEntries(Object.entries(process.env).filter(([key]) => /^(PROPERTY_|FAST_CHECK_SEED$|NODE_OPTIONS$)/.test(key)));
writeFileSync(dir + "/env-" + name + ".json", JSON.stringify(seen));
console.log("uit shard " + shard);
console.error("fout uit shard " + shard);
const listed = (variable) => (process.env[variable] ?? "").split(",").includes(shard);
if (!listed("FAKE_FAIL") && !listed("FAKE_NO_REPORT")) {
  writeFileSync(process.env.PROPERTY_REPORT, JSON.stringify({ shard }) + "\\n");
}
process.exit(listed("FAKE_FAIL") ? 1 : 0);
`;

/** Een nagemaakt rapport: schrijft de PROPERTY_-variabelen weg die het kreeg, en eindigt met FAKE_REPORT_STATUS. */
const FAKE_REPORT = `
import { writeFileSync } from "node:fs";
const seen = Object.fromEntries(Object.entries(process.env).filter(([key]) => key.startsWith("PROPERTY_")));
writeFileSync(process.env.FAKE_DIR + "/report-env.json", JSON.stringify(seen));
console.log("rapport over de hele set");
process.exit(Number(process.env.FAKE_REPORT_STATUS ?? "0"));
`;

let counter = 0;

interface Outcome {
  code: number;
  dir: string;
  out: string[];
  err: string[];
  /** De omgeving per shard, op naam ("1-4"), als die shard zover kwam. */
  shards: Record<string, Record<string, string>>;
  /** De PROPERTY_-variabelen van het rapport, als het rapport draaide. */
  report: Record<string, string> | undefined;
}

/** Draait de runner met de nagemaakte scripts in een eigen map. `env` vult de omgeving aan. */
async function run(env: Record<string, string> = {}, overrides: Partial<LocalOptions> = {}): Promise<Outcome> {
  counter += 1;
  const dir = join(TMP, String(counter));
  mkdirSync(dir);
  const shardScript = join(dir, "..", `shard-${counter}.mjs`);
  const reportScript = join(dir, "..", `report-${counter}.mjs`);
  writeFileSync(shardScript, FAKE_SHARD);
  writeFileSync(reportScript, FAKE_REPORT);
  const out: string[] = [];
  const err: string[] = [];
  const shards = overrides.shards ?? LOCAL_SHARDS;
  const code = await runLocal({
    shards,
    shardArgs: [shardScript],
    reportArgs: [reportScript],
    heapMb: LOCAL_HEAP_MB,
    env: { PATH: process.env.PATH ?? "", FAKE_DIR: dir, FAKE_SHARDS: String(shards), ...env },
    out: (line) => out.push(line),
    err: (line) => err.push(line),
    ...overrides,
  });
  const read = (file: string): Record<string, string> => JSON.parse(readFileSync(join(dir, file), "utf8"));
  const shardEnvs = Object.fromEntries(
    readdirSync(dir)
      .filter((file) => file.startsWith("env-"))
      .map((file) => [file.slice("env-".length, -".json".length), read(file)]),
  );
  return {
    code,
    dir,
    out,
    err,
    shards: shardEnvs,
    report: existsSync(join(dir, "report-env.json")) ? read("report-env.json") : undefined,
  };
}

const ALL = ["1-4", "2-4", "3-4", "4-4"];

test("ALG: test:property:local draait vier shards tegelijk, elk met zijn eigen PROPERTY_SHARD, standaard 1000 makkelijke en 200 gemiddelde seeds per N en een eigen rapportbestand, en geeft hun rapporten aan het rapport over de hele set", async () => {
  const result = await run();
  assert.equal(result.code, 0, result.err.join("\n"));
  assert.deepEqual(Object.keys(result.shards).sort(), ALL);

  const files = new Set<string>();
  for (const [name, env] of Object.entries(result.shards)) {
    assert.equal(env.PROPERTY_SHARD, name.replace("-", "/"));
    assert.equal(env.PROPERTY_SEEDS, "1000", name);
    assert.equal(env.PROPERTY_SEEDS_GEMIDDELD, "200", name);
    assert.ok(env.PROPERTY_REPORT, name);
    files.add(env.PROPERTY_REPORT);
  }
  assert.equal(files.size, LOCAL_SHARDS, "twee shards schrijven naar hetzelfde rapportbestand");

  // Het rapport krijgt precies de inhoud van de vier rapportbestanden, onder het nummer van de shard.
  assert.deepEqual(result.report, {
    PROPERTY_REPORT_1: `{"shard":"1/4"}\n`,
    PROPERTY_REPORT_2: `{"shard":"2/4"}\n`,
    PROPERTY_REPORT_3: `{"shard":"3/4"}\n`,
    PROPERTY_REPORT_4: `{"shard":"4/4"}\n`,
  });
  assert.ok(result.out.includes("rapport over de hele set"), result.out.join("\n"));
});

test("ALG: test:property:local zet voor elke regel van een shard het nummer van die shard, op stdout en op stderr, en meldt aan het eind de duur", async () => {
  const result = await run();
  for (const shard of ["1/4", "2/4", "3/4", "4/4"]) {
    assert.ok(result.out.includes(`[shard ${shard}] uit shard ${shard}`), result.out.join("\n"));
    assert.ok(result.err.includes(`[shard ${shard}] fout uit shard ${shard}`), result.err.join("\n"));
  }
  assert.match(result.out.at(-1) ?? "", /^Property-test lokaal geslaagd in \d+ min \d+ s$/);
});

test("ALG: test:property:local geeft PROPERTY_SEEDS, PROPERTY_SEEDS_GEMIDDELD en een vaste FAST_CHECK_SEED door aan elke shard; een lege PROPERTY_SEEDS is 1000 en een lege PROPERTY_SEEDS_GEMIDDELD 200, net als bij npm run test:property", async () => {
  const result = await run({ PROPERTY_SEEDS: "50", PROPERTY_SEEDS_GEMIDDELD: "12", FAST_CHECK_SEED: "7" });
  assert.equal(result.code, 0, result.err.join("\n"));
  for (const env of Object.values(result.shards)) {
    assert.equal(env.PROPERTY_SEEDS, "50");
    assert.equal(env.PROPERTY_SEEDS_GEMIDDELD, "12");
    assert.equal(env.FAST_CHECK_SEED, "7");
  }
  const empty = await run({ PROPERTY_SEEDS: "", PROPERTY_SEEDS_GEMIDDELD: "" });
  for (const env of Object.values(empty.shards)) assert.deepEqual([env.PROPERTY_SEEDS, env.PROPERTY_SEEDS_GEMIDDELD], ["1000", "200"]);
});

test("ALG: met FAST_CHECK_SEED=random krijgen alle shards dezelfde willekeurige fast-check-seed: anders zijn het niet de shards van één run", async () => {
  const result = await run({ FAST_CHECK_SEED: "random" });
  assert.equal(result.code, 0, result.err.join("\n"));
  const seeds = new Set(Object.values(result.shards).map((env) => env.FAST_CHECK_SEED));
  assert.equal(seeds.size, 1);
  const [seed] = seeds;
  assert.match(seed ?? "", /^\d+$/);
});

test("ALG: test:property:local laat geen PROPERTY_SHARD, PROPERTY_REPORT of oud rapport uit de omgeving doorlopen naar de shards of het rapport", async () => {
  const result = await run({ PROPERTY_SHARD: "3/7", PROPERTY_REPORT: "oud.json", PROPERTY_REPORT_9: "oud", PROPERTY_REPORT_1: "oud" });
  assert.equal(result.code, 0, result.err.join("\n"));
  assert.deepEqual(Object.keys(result.shards).sort(), ALL);
  for (const env of Object.values(result.shards)) {
    assert.notEqual(env.PROPERTY_REPORT, "oud.json");
    assert.equal(env.PROPERTY_REPORT_9, undefined);
    assert.equal(env.PROPERTY_REPORT_1, undefined);
  }
  assert.deepEqual(Object.keys(result.report ?? {}).sort(), ["PROPERTY_REPORT_1", "PROPERTY_REPORT_2", "PROPERTY_REPORT_3", "PROPERTY_REPORT_4"]);
  assert.equal(result.report?.PROPERTY_REPORT_1, `{"shard":"1/4"}\n`);
});

test("ALG: een rode shard maakt test:property:local rood: de andere shards draaien door, het rapport draait niet, en de melding noemt de shard", async () => {
  const result = await run({ FAKE_FAIL: "2/4" });
  assert.notEqual(result.code, 0);
  assert.deepEqual(Object.keys(result.shards).sort(), ALL, "een shard is niet afgemaakt");
  assert.equal(result.report, undefined, "het rapport draaide na een rode shard");
  assert.ok(result.err.some((line) => /shard 2\/4/.test(line) && /mislukt/.test(line)), result.err.join("\n"));
  assert.ok(!result.err.some((line) => /shard 1\/4/.test(line) && /mislukt/.test(line)), result.err.join("\n"));
});

test("ALG: een shard die slaagt maar geen rapport schrijft, maakt test:property:local rood zonder rapport", async () => {
  const result = await run({ FAKE_NO_REPORT: "3/4" });
  assert.notEqual(result.code, 0);
  assert.equal(result.report, undefined);
  assert.ok(result.err.some((line) => /shard 3\/4/.test(line)), result.err.join("\n"));
});

test("ALG: een rood rapport over de hele set maakt test:property:local rood", async () => {
  const result = await run({ FAKE_REPORT_STATUS: "1" });
  assert.notEqual(result.code, 0);
  assert.ok(result.report !== undefined, "het rapport draaide niet");
  assert.ok(!result.out.some((line) => /geslaagd/.test(line)), result.out.join("\n"));
});

test("ALG: test:property:local begrenst het geheugen per shard, samen onder 12 GB, en houdt de NODE_OPTIONS van de omgeving", async () => {
  assert.ok(LOCAL_SHARDS * LOCAL_HEAP_MB <= 12 * 1024, `${LOCAL_SHARDS} × ${LOCAL_HEAP_MB} MB`);
  const result = await run({ NODE_OPTIONS: "--no-warnings" });
  assert.equal(result.code, 0, result.err.join("\n"));
  for (const env of Object.values(result.shards)) {
    assert.equal(env.NODE_OPTIONS, `--no-warnings --max-old-space-size=${LOCAL_HEAP_MB}`);
  }
  const plain = await run();
  for (const env of Object.values(plain.shards)) assert.equal(env.NODE_OPTIONS, `--max-old-space-size=${LOCAL_HEAP_MB}`);
});

test("ALG: test:property:local ruimt de rapportbestanden van de shards op, ook na een rode shard", async () => {
  for (const env of [{}, { FAKE_FAIL: "1/4" }] as Record<string, string>[]) {
    const result = await run(env);
    const files = Object.values(result.shards).map((shard) => shard.PROPERTY_REPORT ?? "");
    assert.equal(files.length, LOCAL_SHARDS);
    for (const file of files) assert.equal(existsSync(file), false, file);
  }
});

test("ALG: het aantal shards is een instelling van de runner: met twee shards draaien er twee, als 1/2 en 2/2", async () => {
  const result = await run({}, { shards: 2 });
  assert.equal(result.code, 0, result.err.join("\n"));
  assert.deepEqual(Object.keys(result.shards).sort(), ["1-2", "2-2"]);
  assert.deepEqual(Object.keys(result.report ?? {}).sort(), ["PROPERTY_REPORT_1", "PROPERTY_REPORT_2"]);
});

test("ALG: test:property:local draait standaard vier shards van de echte property-test (node --test) en het echte rapport, uit dist/property/", () => {
  const options = localOptions({ PATH: "x" });
  assert.equal(options.shards, 4);
  assert.equal(LOCAL_SHARDS, 4);
  const here = fileURLToPath(new URL("./", import.meta.url));
  assert.deepEqual(options.shardArgs, ["--test", join(here, "generator-property.test.js")]);
  assert.deepEqual(options.reportArgs, [join(here, "report.js")]);
  for (const file of [...options.shardArgs, ...options.reportArgs].filter((arg) => !arg.startsWith("--"))) {
    assert.ok(existsSync(file), file);
  }
  assert.equal(options.heapMb, LOCAL_HEAP_MB);
  assert.deepEqual(options.env, { PATH: "x" });
});
