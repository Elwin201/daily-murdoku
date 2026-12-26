import { spawn } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createInterface } from "node:readline";
import { fileURLToPath } from "node:url";

/*
 * De volle property-test op de eigen machine: `npm run test:property:local` (run-local.ts).
 *
 * In de pipeline draait de volle set bij elke push: de job `property`, verdeeld over shards op
 * eigen runners, en daarna de job `property-report` over alle seeds. Deze runner controleert
 * dezelfde seeds op één machine, in vier shards. Hij start ze tegelijk, elk als eigen proces met
 * `node --test` op de property-test (`PROPERTY_SHARD=1/4` tot en met `4/4`, elk met een eigen
 * `PROPERTY_REPORT`), en geeft daarna de rapporten van de shards aan `report.js`, net zoals de
 * job `property-report` dat met `PROPERTY_REPORT_1`, `PROPERTY_REPORT_2`, enzovoort doet. Wat
 * de shards en het rapport controleren, staat in property.ts; hier staat alleen het draaien.
 *
 * Een rode shard breekt de andere niet af (zoals `fail-fast: false` in CI), en na een rode
 * shard draait het rapport niet (zoals de job `property-report` dan wordt overgeslagen). Elk
 * proces krijgt een grens aan zijn geheugen, zodat de vier samen onder 12 GB blijven.
 */

/** Het aantal shards dat tegelijk draait: één per kern van de machine. In CI zijn het er meer, elk op een eigen runner. */
export const LOCAL_SHARDS = 4;

/** De grens aan de heap van één shard, in MB (`--max-old-space-size`): vier shards samen blijven zo onder 12 GB. */
export const LOCAL_HEAP_MB = 2560;

/** Het aantal seeds per `N` als de variabele ontbreekt of leeg is, net als bij `npm run test:property`. */
const FULL_SEEDS = { PROPERTY_SEEDS: "1000", PROPERTY_SEEDS_GEMIDDELD: "200" } as const;

export interface LocalOptions {
  shards: number;
  /** De argumenten voor `node` van één shard. */
  shardArgs: string[];
  /** De argumenten voor `node` van het rapport over de hele set. */
  reportArgs: string[];
  /** De grens aan de heap van één shard, in MB. */
  heapMb: number;
  /** De omgeving van de run; de shards en het rapport krijgen hem mee. */
  env: Readonly<Record<string, string | undefined>>;
  out: (line: string) => void;
  err: (line: string) => void;
}

/** De instellingen van `npm run test:property:local`: de echte property-test en het echte rapport, naast dit bestand in dist/property/. */
export function localOptions(env: Readonly<Record<string, string | undefined>>): LocalOptions {
  const here = (file: string): string => fileURLToPath(new URL(file, import.meta.url));
  return {
    shards: LOCAL_SHARDS,
    shardArgs: ["--test", here("./generator-property.test.js")],
    reportArgs: [here("./report.js")],
    heapMb: LOCAL_HEAP_MB,
    env,
    out: (line) => console.log(line),
    err: (line) => console.error(line),
  };
}

/** Draait `node` met `args` en stuurt elke regel van stdout en stderr, met `prefix` ervoor, door. Geeft de exitcode. */
function runNode(args: string[], env: Record<string, string | undefined>, prefix: string, options: LocalOptions): Promise<number> {
  return new Promise((resolve) => {
    const child = spawn(process.execPath, args, { env, stdio: ["ignore", "pipe", "pipe"] });
    createInterface({ input: child.stdout }).on("line", (line) => options.out(`${prefix}${line}`));
    createInterface({ input: child.stderr }).on("line", (line) => options.err(`${prefix}${line}`));
    child.on("error", (error) => {
      options.err(`${prefix}${error.message}`);
      resolve(1);
    });
    child.on("close", (code) => resolve(code ?? 1));
  });
}

/** De omgeving zonder de variabelen die per shard of voor het rapport worden gezet. */
function baseEnv(env: Readonly<Record<string, string | undefined>>): Record<string, string | undefined> {
  return Object.fromEntries(Object.entries(env).filter(([key]) => key !== "PROPERTY_SHARD" && !/^PROPERTY_REPORT(_\d+)?$/.test(key)));
}

/**
 * Draait de shards tegelijk en daarna het rapport over de hele set. Geeft de exitcode van de
 * run: 0 alleen als elke shard slaagt, een rapport schrijft en het rapport slaagt.
 */
export async function runLocal(options: LocalOptions): Promise<number> {
  const started = Date.now();
  const base = baseEnv(options.env);
  const seeds = Object.fromEntries(Object.entries(FULL_SEEDS).map(([name, full]) => [name, base[name] || full]));
  // De shards van één run delen hun fast-check-seed: "random" wordt hier één keer gekozen.
  const fastCheckSeed = base.FAST_CHECK_SEED === "random" ? String(Math.floor(Math.random() * 2 ** 31)) : base.FAST_CHECK_SEED;
  const nodeOptions = [base.NODE_OPTIONS, `--max-old-space-size=${options.heapMb}`].filter((part) => part !== undefined && part !== "").join(" ");
  const dir = mkdtempSync(join(tmpdir(), "daily-murdoku-property-"));

  try {
    const shards = Array.from({ length: options.shards }, (_, index) => {
      const shard = `${index + 1}/${options.shards}`;
      const report = join(dir, `property-report-${index + 1}.json`);
      const env = {
        ...base,
        ...seeds,
        PROPERTY_SHARD: shard,
        PROPERTY_REPORT: report,
        NODE_OPTIONS: nodeOptions,
        ...(fastCheckSeed === undefined ? {} : { FAST_CHECK_SEED: fastCheckSeed }),
      };
      return { shard, report, code: runNode(options.shardArgs, env, `[shard ${shard}] `, options) };
    });

    const reports: Record<string, string> = {};
    let failed = false;
    for (const [index, { shard, report, code }] of shards.entries()) {
      if ((await code) !== 0) {
        options.err(`De property-test is mislukt in shard ${shard}.`);
        failed = true;
        continue;
      }
      try {
        reports[`PROPERTY_REPORT_${index + 1}`] = readFileSync(report, "utf8");
      } catch {
        options.err(`De property-test is mislukt: shard ${shard} slaagde, maar schreef geen rapport.`);
        failed = true;
      }
    }
    if (failed) return 1;

    if ((await runNode(options.reportArgs, { ...base, ...reports }, "", options)) !== 0) return 1;
    const seconds = Math.round((Date.now() - started) / 1000);
    options.out(`Property-test lokaal geslaagd in ${Math.floor(seconds / 60)} min ${seconds % 60} s`);
    return 0;
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}
