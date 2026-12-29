import { test } from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { GOALS } from "./explore/goals.js";

/*
 * De opbouw van .github/workflows/pipeline.yml rond de E2E-tests (spec §7, rij "E2E";
 * UI-BUILD; besluiten V69, V70 en V82): de volledige suite draait tegen een preview-build die
 * de job zelf bouwt en lokaal serveert, de rooktest tegen de preview-deploy van de run, de
 * productie-deploy wacht op beide, en op main wordt geen run geannuleerd. Onderaan staat de
 * opbouw rond de volle set van de property-test (spec §7, rij "Property-based"; story 6e) en
 * rond de poort voor de puzzels van de dag (spec §7, rij "Pipeline-poort"; story 6f).
 * De pipeline zelf draait hier niet; de scripts die hij aanroept, hebben hun eigen tests
 * (pipeline-scripts.test.ts). Er is geen YAML-parser als dependency, dus leest een kleine
 * extractie de onderdelen die de tests nodig hebben: per job `needs`, `if`, de stappen en
 * velden als `env`, `outputs`, `concurrency`, `permissions` en `strategy`. Die extractie kent alleen de
 * vormen die de pipeline gebruikt (zie de eerste tests) en geeft een fout als ze iets
 * tegenkomt dat ze niet leest, zodat een nieuwe vorm niet stil door de controles glipt.
 */

interface Step {
  fields: Record<string, string>;
  maps: Record<string, Record<string, string>>;
}

interface Job {
  fields: Record<string, string>;
  needs: string[];
  /** De velden van een job die zelf weer sleutels en waarden hebben, zoals `env` en `concurrency`. */
  maps: Record<string, Record<string, string>>;
  steps: Step[];
}

/** De velden van een job die de extractie als sleutels en waarden leest. */
const JOB_MAPS = ["env", "outputs", "concurrency", "permissions", "environment", "strategy"];

function unquote(value: string): string {
  const match = /^(["'])(.*)\1$/.exec(value);
  return match?.[2] ?? value;
}

function inlineList(value: string): string[] {
  const inner = /^\[(.*)\]$/.exec(value)?.[1];
  return (inner ?? value)
    .split(",")
    .map((item) => unquote(item.trim()))
    .filter((item) => item !== "");
}

/** Leest de jobs uit een workflowbestand. Volledige commentaarregels tellen niet mee. */
function parseJobs(text: string): Record<string, Job> {
  const lines = text.split("\n").filter((line) => line.trim() !== "" && !line.trim().startsWith("#"));
  const start = lines.indexOf("jobs:");
  assert.notEqual(start, -1, "geen sectie jobs:");
  const jobs: Record<string, Job> = {};
  let job: Job | undefined;
  let mode: "none" | "needs" | "map" | "steps" = "none";
  let jobMap: Record<string, string> = {};
  let step: Step | undefined;
  let stepMap: string | undefined;

  for (const line of lines.slice(start + 1)) {
    const indent = line.length - line.trimStart().length;
    const body = line.trim();
    if (indent === 0) break; // de volgende sectie van het bestand
    const keyValue = /^([A-Za-z0-9_.-]+):(?:\s+(.*))?$/.exec(body);

    if (indent === 2) {
      assert.ok(keyValue && keyValue[2] === undefined, `onbekende regel op jobniveau: ${line}`);
      job = { fields: {}, needs: [], maps: {}, steps: [] };
      jobs[keyValue[1]!] = job;
      mode = "none";
      continue;
    }
    assert.ok(job, `regel buiten een job: ${line}`);

    if (indent === 4) {
      assert.ok(keyValue, `onbekende regel op jobniveau: ${line}`);
      const key = keyValue[1]!;
      const value = keyValue[2];
      mode = "none";
      if (key === "steps" && value === undefined) mode = "steps";
      else if (key === "needs") {
        if (value === undefined) mode = "needs";
        else job.needs = inlineList(value);
      } else if (value === undefined && JOB_MAPS.includes(key)) {
        mode = "map";
        jobMap = {};
        job.maps[key] = jobMap;
      } else if (value !== undefined) job.fields[key] = unquote(value);
      continue;
    }

    if (mode === "needs") {
      const item = /^- (.+)$/.exec(body)?.[1];
      assert.ok(item, `onbekende regel in needs: ${line}`);
      job.needs.push(unquote(item.trim()));
    } else if (mode === "map") {
      assert.ok(indent === 6 && keyValue?.[2] !== undefined, `onbekende regel in een veld van een job: ${line}`);
      jobMap[keyValue[1]!] = unquote(keyValue[2]);
    } else if (mode === "steps") {
      const item = /^- (.+)$/.exec(body)?.[1];
      if (indent === 6 && item !== undefined) {
        step = { fields: {}, maps: {} };
        job.steps.push(step);
        stepMap = undefined;
        const first = /^([A-Za-z0-9_.-]+):(?:\s+(.*))?$/.exec(item);
        assert.ok(first, `onbekende stap: ${line}`);
        if (first[2] === undefined) {
          stepMap = first[1]!;
          step.maps[stepMap] = {};
        } else step.fields[first[1]!] = unquote(first[2]);
      } else {
        assert.ok(step && keyValue, `onbekende regel in een stap: ${line}`);
        if (indent === 8) {
          stepMap = undefined;
          if (keyValue[2] === undefined) {
            stepMap = keyValue[1]!;
            step.maps[stepMap] = {};
          } else step.fields[keyValue[1]!] = unquote(keyValue[2]);
        } else {
          assert.ok(stepMap !== undefined && keyValue[2] !== undefined, `onbekende regel in een stap: ${line}`);
          step.maps[stepMap]![keyValue[1]!] = unquote(keyValue[2]);
        }
      }
    } else {
      assert.fail(`regel met inspringing ${indent} onder een veld dat de extractie niet leest: ${line}`);
    }
  }
  return jobs;
}

/** Leest een veld met sleutels en waarden op het hoogste niveau van de workflow, zoals `concurrency`. */
function parseTopLevelMap(text: string, key: string): Record<string, string> {
  const lines = text.split("\n").filter((line) => line.trim() !== "" && !line.trim().startsWith("#"));
  const start = lines.indexOf(`${key}:`);
  assert.notEqual(start, -1, `geen veld ${key}: op het hoogste niveau`);
  const map: Record<string, string> = {};
  for (const line of lines.slice(start + 1)) {
    if (!line.startsWith(" ")) break;
    const keyValue = /^ {2}([A-Za-z0-9_.-]+):\s+(.*)$/.exec(line);
    assert.ok(keyValue, `onbekende regel in ${key}: ${line}`);
    map[keyValue[1]!] = unquote(keyValue[2]!);
  }
  return map;
}

/** Een trigger onder `on:`: een veld met sleutels en waarden, een lijst daarvan, of leeg (`null`). */
type Trigger = Record<string, string | string[]> | Array<Record<string, string>> | null;

/**
 * Leest de triggers onder `on:` (spec §7, rij "Geplande run"; besluit V80): per gebeurtenis
 * niets (`workflow_dispatch:`), velden (`branches: [main]`) of een lijst (`- cron: "..."`). Een
 * andere vorm is een fout.
 */
function parseOn(text: string): Record<string, Trigger> {
  const lines = text.split("\n").filter((line) => line.trim() !== "" && !line.trim().startsWith("#"));
  const start = lines.indexOf("on:");
  assert.notEqual(start, -1, "geen sectie on:");
  const triggers: Record<string, Trigger> = {};
  let current: string | undefined;
  for (const line of lines.slice(start + 1)) {
    const indent = line.length - line.trimStart().length;
    if (indent === 0) break;
    const body = line.trim();
    if (indent === 2) {
      const event = /^([a-z_]+):$/.exec(body)?.[1];
      assert.ok(event, `onbekende regel in on: ${line}`);
      current = event;
      triggers[event] = null;
      continue;
    }
    assert.ok(current !== undefined, `regel buiten een trigger: ${line}`);
    const value = triggers[current];
    const item = /^- ([A-Za-z0-9_-]+):\s+(.+)$/.exec(body);
    const field = /^([A-Za-z0-9_-]+):\s+(.+)$/.exec(body);
    if (indent === 4 && item) {
      assert.ok(value === null || Array.isArray(value), `lijst en velden door elkaar onder ${current}`);
      triggers[current] = [...(value ?? []), { [item[1]!]: unquote(item[2]!) }];
    } else if (indent === 6 && field && Array.isArray(value) && value.length > 0) {
      value[value.length - 1]![field[1]!] = unquote(field[2]!);
    } else if (indent === 4 && field) {
      assert.ok(!Array.isArray(value), `lijst en velden door elkaar onder ${current}`);
      const raw = field[2]!;
      triggers[current] = { ...(value ?? {}), [field[1]!]: raw.startsWith("[") ? inlineList(raw) : unquote(raw) };
    } else assert.fail(`onbekende regel in on: ${line}`);
  }
  return triggers;
}

const WORKFLOW_TEXT = readFileSync(new URL("../.github/workflows/pipeline.yml", import.meta.url), "utf8");
/** De workflow zonder volledige commentaarregels. */
const WORKFLOW_CODE = WORKFLOW_TEXT.split("\n")
  .filter((line) => !line.trim().startsWith("#"))
  .join("\n");
const JOBS = parseJobs(WORKFLOW_TEXT);
const DEPLOYS = ["deploy-preview", "deploy-production"];
/** De jobs die de Vercel-ID's krijgen: alleen de preview-deploy; productie gaat naar GitHub Pages (V83). */
const VERCEL_DEPLOYS = ["deploy-preview"];
/** De schakelaar voor Vercel (V83): alleen met de repo-variabele VERCEL_ENABLED op true draaien de Vercel-jobs. */
const VERCEL_ON = "vars.VERCEL_ENABLED == 'true'";
/** De jobs achter de schakelaar (V83). */
const VERCEL_JOBS = ["deploy-preview", "e2e-rooktest", "explore"];
const MAIN_PUSH = "github.event_name == 'push' && github.ref == 'refs/heads/main'";
/** De geplande run en de handmatige start, alleen op main (V80). */
const MAIN_SCHEDULED = "(github.event_name == 'schedule' || github.event_name == 'workflow_dispatch') && github.ref == 'refs/heads/main'";
/** Een push, de geplande run of de handmatige start, alleen op main: wanneer productie deployt (V70, V80). */
const MAIN_ANY = "(github.event_name == 'push' || github.event_name == 'schedule' || github.event_name == 'workflow_dispatch') && github.ref == 'refs/heads/main'";

function job(name: string): Job {
  const found = JOBS[name];
  assert.ok(found, `de pipeline heeft geen job "${name}"`);
  return found;
}

const runs = (name: string): string[] =>
  job(name).steps.flatMap((step) => (step.fields.run === undefined ? [] : [step.fields.run]));

const allRuns = (): string[] => Object.keys(JOBS).flatMap((name) => runs(name));

/** De plaats van de eerste stap van een job die aan `match` voldoet; faalt als die stap er niet is. */
function stepIndex(name: string, match: (step: Step) => boolean, what: string): number {
  const found = job(name).steps.findIndex(match);
  assert.notEqual(found, -1, `de job ${name} mist de stap: ${what}`);
  return found;
}

function assertInOrder(order: number[]): void {
  assert.deepEqual(order, [...order].sort((a, b) => a - b));
  assert.equal(new Set(order).size, order.length);
}

// --- De extractie zelf --------------------------------------------------------------

test("ALG: de pipeline-extractie leest needs als tekst, als lijst op één regel en als lijst over meer regels", () => {
  const jobs = parseJobs(
    [
      "jobs:",
      "  a:",
      "    needs: b",
      "    runs-on: x",
      "  b:",
      "    needs: [c, 'd']",
      "  c:",
      "    needs:",
      "      - e",
      "      - f",
      "    if: github.event_name == 'push'",
    ].join("\n"),
  );
  assert.deepEqual(jobs.a?.needs, ["b"]);
  assert.deepEqual(jobs.b?.needs, ["c", "d"]);
  assert.deepEqual(jobs.c?.needs, ["e", "f"]);
  assert.equal(jobs.c?.fields.if, "github.event_name == 'push'");
  assert.equal(jobs.a?.fields["runs-on"], "x");
});

test("ALG: de pipeline-extractie leest stappen met uses, run, with, env, if en commentaar", () => {
  const jobs = parseJobs(
    [
      "name: P",
      "jobs:",
      "  a:",
      "    env:",
      "      K: v",
      "    steps:",
      "      # commentaar tussen stappen",
      "      - uses: actions/checkout@v7",
      "      - uses: actions/setup-node@v7",
      "        with:",
      "          node-version-file: .nvmrc",
      "      - run: npm ci",
      "      - id: x",
      "        run: echo hoi",
      `        if: \${{ !cancelled() }}`,
      "        env:",
      "          VERCEL_ENV: preview",
      "  b:",
      "    needs: [a]",
      "other:",
      "  a: b",
    ].join("\n"),
  );
  assert.deepEqual(jobs.a?.maps.env, { K: "v" });
  assert.equal(jobs.a?.steps.length, 4);
  assert.equal(jobs.a?.steps[0]?.fields.uses, "actions/checkout@v7");
  assert.deepEqual(jobs.a?.steps[1]?.maps.with, { "node-version-file": ".nvmrc" });
  assert.equal(jobs.a?.steps[2]?.fields.run, "npm ci");
  assert.equal(jobs.a?.steps[3]?.fields.if, `\${{ !cancelled() }}`);
  assert.deepEqual(jobs.a?.steps[3]?.maps.env, { VERCEL_ENV: "preview" });
  assert.deepEqual(Object.keys(jobs), ["a", "b"]);
});

test("ALG: de pipeline-extractie leest outputs, concurrency, permissions, environment en strategy van een job", () => {
  const jobs = parseJobs(
    [
      "jobs:",
      "  a:",
      "    concurrency:",
      "      group: g",
      "      queue: max",
      "    permissions:",
      "      issues: write",
      "    environment:",
      "      name: preview",
      `      url: \${{ steps.deploy.outputs.url }}`,
      "    outputs:",
      `      url: \${{ steps.deploy.outputs.url }}`,
      "    strategy:",
      "      fail-fast: false",
      "      matrix: { shard: [1, 2] }",
      "    timeout-minutes: 30",
      "    runs-on: x",
    ].join("\n"),
  );
  assert.deepEqual(jobs.a?.maps, {
    concurrency: { group: "g", queue: "max" },
    permissions: { issues: "write" },
    environment: { name: "preview", url: `\${{ steps.deploy.outputs.url }}` },
    outputs: { url: `\${{ steps.deploy.outputs.url }}` },
    strategy: { "fail-fast": "false", matrix: "{ shard: [1, 2] }" },
  });
  assert.equal(jobs.a?.fields["runs-on"], "x");
  assert.equal(jobs.a?.fields["timeout-minutes"], "30");
});

test("ALG: de pipeline-extractie leest een veld met sleutels en waarden op het hoogste niveau", () => {
  const text = ["name: P", "# commentaar", "concurrency:", "  group: 'g'", "  cancel-in-progress: true", "jobs:", "  a:"].join("\n");
  assert.deepEqual(parseTopLevelMap(text, "concurrency"), { group: "g", "cancel-in-progress": "true" });
  assert.throws(() => parseTopLevelMap(text, "permissions"));
  assert.throws(() => parseTopLevelMap(["concurrency:", "  group:", "    x: y"].join("\n"), "concurrency"));
});

test("ALG: de pipeline-extractie leest de triggers onder on: met velden, een lijst en een lege trigger", () => {
  const text = [
    "name: P",
    "on:",
    "  pull_request:",
    "    branches: [main]",
    "  schedule:",
    "    - cron: '17 3 * * *'",
    "      extra: x",
    "    - cron: \"0 1 * * *\"",
    "  workflow_dispatch:",
    "concurrency:",
    "  group: g",
  ].join("\n");
  assert.deepEqual(parseOn(text), {
    pull_request: { branches: ["main"] },
    schedule: [{ cron: "17 3 * * *", extra: "x" }, { cron: "0 1 * * *" }],
    workflow_dispatch: null,
  });
  assert.throws(() => parseOn("name: zonder on"));
  assert.throws(() => parseOn(["on:", "  workflow_dispatch:", "    inputs:", "      x:", "        type: string"].join("\n")));
  assert.throws(() => parseOn(["on:", "  schedule:", "    - cron: x", "    branches: [main]"].join("\n")));
  assert.throws(() => parseOn(["on: [push]"].join("\n")));
});

test("ALG: de pipeline-extractie weigert een vorm die ze niet leest in plaats van hem over te slaan", () => {
  assert.throws(() => parseJobs(["jobs:", "  a:", "    steps:", "      - run: |", "          echo hoi"].join("\n")));
  assert.throws(() => parseJobs(["jobs:", "  a:", "    strategy:", "      matrix:", "        shard: [1, 2]"].join("\n")));
  assert.throws(() => parseJobs(["jobs:", "  a:", "    services:", "      db: x"].join("\n")));
  assert.throws(() => parseJobs(["jobs:", "  a:", "    concurrency:", "      group:", "        x: y"].join("\n")));
  assert.throws(() => parseJobs("name: zonder jobs"));
});

// --- De E2E in twee delen (V82) -------------------------------------------------------
// De job e2e is de volledige suite tegen een lokaal geserveerde preview-build; de job
// e2e-rooktest is de rooktest tegen de preview-deploy van de run.

/** De jobs die E2E-tests draaien: de shards van de volledige suite, en de rooktest. De job e2e geeft alleen de uitkomst van de shards. */
const E2E_JOBS = ["e2e-shard", "e2e-rooktest"];
/** Het aantal machines waarover de volledige suite verdeeld is. */
const E2E_SHARDS = 2;
const SUITE = `npm run test:e2e -- --shard=\${{ matrix.shard }}/${E2E_SHARDS}`;
const isE2eTest = (step: Step): boolean => step.fields.run === SUITE;
const isRooktest = (step: Step): boolean => step.fields.run === "npm run test:e2e:rooktest";
const isPreviewBuild = (step: Step): boolean => step.fields.run === "npm run build:preview";
const buildsPreview = (command: string): boolean => /build:preview|VERCEL_ENV=preview/.test(command);
const runsPlaywright = (command: string): boolean => /test:e2e|playwright test/.test(command);

test("UI-BUILD: de job e2e-shard doorloopt in volgorde checkout, Node uit .nvmrc, npm ci, Chromium, een preview-build en haar deel van de volledige suite (V82)", () => {
  const [checkout, node, install] = setupSteps("e2e-shard");
  const browser = stepIndex("e2e-shard", (s) => /\bplaywright install\b/.test(s.fields.run ?? ""), "playwright install");
  const build = stepIndex("e2e-shard", isPreviewBuild, "npm run build:preview");
  const test = stepIndex("e2e-shard", isE2eTest, SUITE);

  assertInOrder([checkout!, node!, install!, browser, build, test]);
  assert.equal(job("e2e-shard").steps.filter(isE2eTest).length, 1);
  assert.equal(job("e2e-shard").steps.filter(isPreviewBuild).length, 1);
  // Alleen deze zes stappen: niets dat de build of de tests overslaat of vervangt.
  assert.equal(job("e2e-shard").steps.length, 6);
});

test("V82: de volledige suite draait op twee machines: de matrix heeft precies de shards 1 tot en met het aantal in --shard, en een rode shard breekt de andere niet af", () => {
  const shard = job("e2e-shard");
  assert.deepEqual(shard.maps.strategy, { "fail-fast": "false", matrix: `{ shard: [${Array.from({ length: E2E_SHARDS }, (_, index) => index + 1).join(", ")}] }` });
  // Los van SUITE: het aantal in de matrix, in het commando en in de naam is hetzelfde.
  const matrix = inlineList(/shard: (\[.*\])/.exec(shard.maps.strategy?.matrix ?? "")?.[1] ?? "");
  const command = runs("e2e-shard").find((run) => run.startsWith("npm run test:e2e"));
  assert.deepEqual(matrix, ["1", "2"]);
  assert.equal(/ --shard=\$\{\{ matrix\.shard \}\}\/(\d+)$/.exec(command ?? "")?.[1], String(matrix.length));
  assert.equal(shard.fields.name, `E2E volledige suite (shard \${{ matrix.shard }} van ${matrix.length})`);
});

test("V82: de job e2e houdt de naam van de verplichte check van main en geeft alleen de uitkomst van alle shards: geen matrix, geen tests, geen geheim, en niet overgeslagen na een rode shard (V70)", () => {
  const suite = job("e2e");
  assert.equal(suite.fields.name, "E2E volledige suite (lokale preview-build)");
  assert.deepEqual(Object.keys(JOBS).filter((name) => job(name).fields.name === suite.fields.name), ["e2e"]);
  assert.deepEqual(suite.needs, ["e2e-shard"]);
  // Zonder statusfunctie slaat GitHub hem over na een rode shard, en een overgeslagen verplichte check telt als groen.
  // Met always() wordt hij rood in een geannuleerde run, en dan komt er toch een issue (V80).
  assert.equal(suite.fields.if, `\${{ !cancelled() }}`);
  assert.equal(suite.fields["continue-on-error"], undefined);
  assert.equal(suite.maps.strategy, undefined);
  assert.equal(suite.maps.environment, undefined);
  assert.ok(Number(suite.fields["timeout-minutes"]) > 0 && Number(suite.fields["timeout-minutes"]) <= 10);
  // Eén stap, zonder voorwaarde, die de uitkomst van de hele matrix krijgt. Wat ze ermee doet, bewijst pipeline-semantiek.test.ts.
  assert.equal(suite.steps.length, 1);
  assert.deepEqual(Object.keys(suite.steps[0]!.fields), ["run"]);
  assert.deepEqual(suite.steps[0]!.maps, { env: { SHARDS_RESULT: `\${{ needs.e2e-shard.result }}` } });
  assert.doesNotMatch(suite.steps[0]!.fields.run ?? "", /\|\||;\s*true|set \+e/);
  assert.doesNotMatch(jobText("e2e"), /secrets\.|github\.token|VERCEL/);
});

test("UI-BUILD: de job e2e-rooktest doorloopt in volgorde checkout, Node uit .nvmrc, npm ci, Chromium en de rooktest, zonder eigen build (V82)", () => {
  const [checkout, node, install] = setupSteps("e2e-rooktest");
  const browser = stepIndex("e2e-rooktest", (s) => /\bplaywright install\b/.test(s.fields.run ?? ""), "playwright install");
  const test = stepIndex("e2e-rooktest", isRooktest, "npm run test:e2e:rooktest");
  assertInOrder([checkout!, node!, install!, browser, test]);
  assert.equal(job("e2e-rooktest").steps.filter(isRooktest).length, 1);
  assert.equal(job("e2e-rooktest").steps.length, 5);
  for (const command of runs("e2e-rooktest")) {
    assert.ok(!buildsPreview(command), `de rooktest bouwt zelf een preview: ${command}`);
    assert.doesNotMatch(command, /npm run (build|serve|start)\b|serve-site|dist\//, `de rooktest bouwt of serveert zelf: ${command}`);
  }
});

test("ALG: de jobs e2e-shard, e2e-rooktest en deploy-production installeren alleen Chromium, geen andere browsers (V82, V83)", () => {
  for (const name of [...E2E_JOBS, "deploy-production"]) {
    const installs = runs(name).filter((command) => /\bplaywright install\b/.test(command));
    assert.deepEqual(installs, ["npx playwright install --with-deps --only-shell chromium"], name);
  }
});

test("V82: de volledige suite wacht niet op deploy-preview, zet geen E2E_BASE_URL en krijgt geen enkel geheim of Vercel-gegeven", () => {
  const e2e = job("e2e-shard");
  // Hij wacht op geen enkele job: hij draait ook als de preview-deploy rood is of Vercel onbereikbaar.
  assert.deepEqual(e2e.needs, []);
  assert.equal(e2e.fields.if, undefined);
  const everything = JSON.stringify(e2e);
  assert.doesNotMatch(everything, /secrets\.|github\.token|E2E_BASE_URL|VERCEL|deploy-preview|needs\./, "de volledige suite gebruikt Vercel of een geheim");
  assert.equal(e2e.maps.env, undefined, "de job e2e-shard zet variabelen voor alle stappen");
  for (const step of e2e.steps) assert.deepEqual(step.maps.env, undefined, JSON.stringify(step));
  assert.equal(e2e.maps.environment, undefined);
});

test("V82: alleen deploy-preview krijgt de Vercel-ID's uit de geheimen; de workflow geeft geen enkel geheim aan elke job (V83)", () => {
  // Een env op het niveau van de workflow geldt voor elke job, dus ook voor de volledige suite.
  const top = parseTopLevelMap(WORKFLOW_TEXT, "env");
  for (const [name, value] of Object.entries(top)) assert.doesNotMatch(value, /secrets\./, `env van de workflow: ${name}`);
  for (const name of VERCEL_DEPLOYS) {
    assert.deepEqual(job(name).maps.env, {
      VERCEL_ORG_ID: `\${{ secrets.VERCEL_ORG_ID }}`,
      VERCEL_PROJECT_ID: `\${{ secrets.VERCEL_PROJECT_ID }}`,
    }, name);
  }
  for (const [name, other] of Object.entries(JOBS)) {
    if (!VERCEL_DEPLOYS.includes(name)) assert.doesNotMatch(JSON.stringify(other.maps.env ?? {}), /VERCEL_ORG_ID|VERCEL_PROJECT_ID/, name);
  }
});

test("V82: de volledige suite bouwt zelf een preview-build van de commit in public/ en draait alle E2E-tests in beide projecten daarop", () => {
  // build:preview is de gewone build met VERCEL_ENV=preview (UI-BUILD), en test:e2e draait
  // alle specs in de projecten van playwright.config.ts; zonder E2E_BASE_URL start Playwright
  // de lokale server op public/ (src/e2e-scheiding.test.ts).
  const pkg = JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8")) as { scripts: Record<string, string> };
  assert.equal(pkg.scripts["build:preview"], "VERCEL_ENV=preview npm run build");
  assert.equal(pkg.scripts["test:e2e"], "playwright test");
  assert.ok(runs("e2e-shard").includes("npm run build:preview"));
  // Elke shard draait zijn deel van dezelfde suite; samen is dat precies de hele suite (src/e2e-scheiding.test.ts).
  assert.ok(runs("e2e-shard").includes(SUITE));
});

test("V82: de rooktest wacht op deploy-preview en test de deploy-URL die deploy-preview in die run als output geeft (V69, V83)", () => {
  assert.deepEqual(job("e2e-rooktest").needs, ["deploy-preview"]);
  assert.equal(job("e2e-rooktest").fields.if, VERCEL_ON);
  const test = job("e2e-rooktest").steps[stepIndex("e2e-rooktest", isRooktest, "npm run test:e2e:rooktest")]!;
  assert.equal(test.maps.env?.E2E_BASE_URL, `\${{ needs.deploy-preview.outputs.url }}`);

  // Die output is de URL die `vercel deploy` in de stap `deploy` teruggeeft.
  const preview = job("deploy-preview");
  assert.deepEqual(preview.maps.outputs, { url: `\${{ steps.deploy.outputs.url }}` });
  const deploy = preview.steps.filter((step) => step.fields.id === "deploy");
  assert.equal(deploy.length, 1);
  assert.equal(
    deploy[0]?.fields.run,
    `url="$(vercel deploy --prebuilt --token=\${{ secrets.VERCEL_TOKEN }})"; if [[ "$url" != https://* ]]; then echo "vercel deploy gaf geen deploy-URL." >&2; exit 1; fi; echo "url=$url" >> "$GITHUB_OUTPUT"`,
  );
});

test("UI-BUILD: de E2E-jobs noemen geen vaste URL en geen productie (V69, V82)", () => {
  for (const name of E2E_JOBS) {
    const everything = JSON.stringify(job(name));
    assert.doesNotMatch(everything, /https?:\/\//, `de job ${name} noemt een vaste URL`);
    assert.doesNotMatch(everything, /vercel\.app/i, `de job ${name} noemt een vercel.app-adres`);
    assert.doesNotMatch(everything, /production|--prod\b/i, `de job ${name} noemt productie`);
    assert.equal(job(name).maps.env, undefined, `de job ${name} zet variabelen voor alle stappen`);
  }
});

test("V82: de E2E-tests draaien alleen in de jobs e2e-shard en e2e-rooktest, de productiecontrole alleen in deploy-production, en alleen de volledige suite bouwt een preview-build (V83)", () => {
  for (const name of Object.keys(JOBS).filter((other) => !E2E_JOBS.includes(other) && other !== "deploy-production")) {
    for (const command of runs(name)) assert.ok(!runsPlaywright(command), `${name}: ${command}`);
  }
  assert.deepEqual(runs("deploy-production").filter(runsPlaywright), ["npm run test:e2e:productie"]);
  for (const name of Object.keys(JOBS).filter((other) => other !== "e2e-shard")) {
    for (const command of runs(name)) assert.ok(!buildsPreview(command), `${name} bouwt een preview-build: ${command}`);
  }
  // De rooktest draait alleen de selectie van test:e2e:rooktest, niet de volledige suite.
  assert.deepEqual(runs("e2e-rooktest").filter(runsPlaywright), ["npm run test:e2e:rooktest"]);
  assert.deepEqual(runs("e2e-shard").filter(runsPlaywright), [SUITE]);
});

test("V82: de E2E-jobs hebben elk een tijdslimiet", () => {
  for (const name of E2E_JOBS) {
    const minutes = Number(job(name).fields["timeout-minutes"]);
    assert.ok(minutes > 0 && minutes <= 60, `${name}: timeout-minutes ${job(name).fields["timeout-minutes"]}`);
  }
});

test("ALG: een falende volledige suite of rooktest blijft de pipeline rood maken: geen continue-on-error, geen || true (V82)", () => {
  for (const name of E2E_JOBS) {
    const found = job(name);
    assert.equal(found.fields["continue-on-error"], undefined, name);
    for (const step of found.steps) assert.equal(step.fields["continue-on-error"], undefined, name);
    for (const command of runs(name)) {
      assert.doesNotMatch(command, /\|\||;\s*true|set \+e|--pass-with-no-tests/, command);
    }
    // De E2E-jobs slaan nooit een stap over. De volledige suite slaat ook zichzelf nooit over;
    // de rooktest alleen als de schakelaar voor Vercel uit staat (V83).
    assert.equal(found.fields.if, name === "e2e-shard" ? undefined : VERCEL_ON, name);
    for (const step of found.steps) assert.equal(step.fields.if, undefined, name);
  }
});

// --- Het geheim voor de Vercel-login (V69) -------------------------------------------

test("V82: het geheim voor de Vercel-login staat twee keer in de pipeline: in de env van de stap van de rooktest en van de stap npm run explore (V69, V75)", () => {
  const name = "VERCEL_AUTOMATION_BYPASS_SECRET";
  const lines = WORKFLOW_CODE.split("\n").filter((line) => line.includes(name));
  assert.deepEqual(
    lines.map((line) => line.trim()),
    [`${name}: \${{ secrets.${name} }}`, `${name}: \${{ secrets.${name} }}`],
  );

  const test = job("e2e-rooktest").steps[stepIndex("e2e-rooktest", isRooktest, "npm run test:e2e:rooktest")]!;
  assert.equal(test.maps.env?.[name], `\${{ secrets.${name} }}`);
  assert.deepEqual(Object.keys(test.maps.env ?? {}).sort(), ["E2E_BASE_URL", name]);
  const explore = job("explore").steps[stepIndex("explore", isExplore, "npm run explore")]!;
  assert.equal(explore.maps.env?.[name], `\${{ secrets.${name} }}`);
  // Niet op het niveau van de job of de workflow: dan krijgen npm ci en playwright install het ook.
  for (const other of Object.values(JOBS)) assert.equal(other.maps.env?.[name], undefined);
  assert.equal(parseTopLevelMap(WORKFLOW_TEXT, "env")[name], undefined);
  // De rooktest gebruikt geen ander geheim.
  assert.deepEqual([...jobText("e2e-rooktest").matchAll(/secrets\.([A-Za-z0-9_]+)/g)].map((match) => match[1]), [name]);
});

test("ALG: geen stap echoot het geheim of zet het in een URL of query-parameter (V69)", () => {
  for (const command of allRuns()) {
    assert.doesNotMatch(command, /VERCEL_AUTOMATION_BYPASS_SECRET|x-vercel-protection-bypass/i, command);
  }
  assert.doesNotMatch(WORKFLOW_CODE, /x-vercel-protection-bypass/i);
  // De E2E-stappen zijn precies `npm run test:e2e` met --shard en `npm run test:e2e:rooktest`, zonder vlag die een trace of rapport aanzet.
  for (const command of allRuns()) assert.doesNotMatch(command, /--trace|--reporter|--debug|DEBUG=/, command);
});

test("ALG: de pipeline uploadt geen uitvoer van Playwright: alleen de verkenning haar uitvoermap, en deploy-production de site in public/ als Pages-artefact (V69, V75, V83)", () => {
  assert.doesNotMatch(WORKFLOW_CODE, /actions\/cache\/save/);
  const uploads: string[] = [];
  for (const [name, found] of Object.entries(JOBS)) {
    for (const step of found.steps) {
      if (/upload|artifact/i.test(step.fields.uses ?? "")) uploads.push(`${name}: ${step.fields.uses?.replace(/@.*$/, "")} ${step.maps.with?.path}`);
    }
  }
  assert.deepEqual(uploads, [
    `explore: actions/upload-artifact \${{ runner.temp }}/explore-report`,
    "deploy-production: actions/upload-pages-artifact public",
  ]);
  for (const command of allRuns()) assert.doesNotMatch(command, /test-results|playwright-report/, command);
  // Het Pages-artefact krijgt alleen de map public/: geen verborgen bestanden en geen andere naam.
  const pages = job("deploy-production").steps.find((step) => step.fields.uses?.startsWith("actions/upload-pages-artifact@"));
  assert.deepEqual(pages?.maps.with, { path: "public" });
});

// --- De deploys (V70) --------------------------------------------------------------

test("UI-BUILD: deploy-preview draait bij een PR en bij een push naar main als de schakelaar voor Vercel aan staat, na quality, static en de poort voor de puzzels van de dag, en niet na e2e (V70, V83, story 6f)", () => {
  const preview = job("deploy-preview");
  assert.equal(preview.fields.if, VERCEL_ON, "deploy-preview slaat een gebeurtenis over of staat niet achter de schakelaar");
  assert.deepEqual([...preview.needs].sort(), ["daily-gate", "quality", "static"]);
  assert.match(WORKFLOW_CODE, /^on:\n {2}pull_request:\n {4}branches: \[main\]\n {2}push:\n {4}branches: \[main\]\n/m);
});

test("UI-BUILD: deploy-preview maakt een preview-deploy, nooit een productie-deploy (V70)", () => {
  const commands = runs("deploy-preview");
  const pull = commands.indexOf(`vercel pull --yes --environment=preview --token=\${{ secrets.VERCEL_TOKEN }}`);
  const build = commands.indexOf(`vercel build --token=\${{ secrets.VERCEL_TOKEN }}`);
  const deploy = commands.findIndex((command) => /\bvercel deploy --prebuilt\b/.test(command));
  assert.ok(pull !== -1 && build !== -1 && deploy !== -1, commands.join(" | "));
  assertInOrder([pull, build, deploy]);
  assert.doesNotMatch(JSON.stringify(job("deploy-preview")), /--prod\b|production/i);
});

/** De jobs waar productie op wacht (V70, V82, V83): alles behalve de Vercel-preview en de verkenning, en de rooktest. */
const PRODUCTION_NEEDS = ["quality", "static", "daily-gate", "property", "property-report", "e2e", "e2e-rooktest"];

/**
 * De voorwaarde van deploy-production (V70, V80, V83): bij een push, de geplande run of een
 * handmatige start op main, als elke job waar hij op wacht geslaagd is. De rooktest mag alleen
 * ontbreken als de schakelaar voor Vercel uit staat. Zonder `!cancelled()` zou GitHub de job
 * overslaan zodra de rooktest is overgeslagen; daarom staat elke uitkomst er apart in.
 */
const PRODUCTION_IF = `\${{ !cancelled() && ${MAIN_ANY} && ${PRODUCTION_NEEDS.slice(0, -1).map((name) => `needs.${name}.result == 'success'`).join(" && ")} && (needs.e2e-rooktest.result == 'success' || (vars.VERCEL_ENABLED != 'true' && needs.e2e-rooktest.result == 'skipped')) }}`;

test("UI-BUILD: deploy-production draait alleen bij een push, een geplande run of een handmatige start op main, als quality, static, de poort, de property-test, zijn rapport, de volledige suite en (met Vercel aan) de rooktest geslaagd zijn (V70, V80, V82, V83)", () => {
  const production = job("deploy-production");
  assert.deepEqual(production.needs, PRODUCTION_NEEDS);
  assert.equal(production.fields.if, PRODUCTION_IF);
  assert.ok(!production.needs.some((name) => name.endsWith("-issue")), "deploy-production wacht op een issue-job");
  assert.ok(!production.needs.includes("deploy-preview") && !production.needs.includes("explore"));
});

/** De stappen van deploy-production: wat ze draaien of gebruiken, in volgorde, zonder versie van een actie. */
const productionSteps = (): string[] =>
  job("deploy-production").steps.map((step) => step.fields.run ?? step.fields.uses?.replace(/@.*$/, "") ?? "?");

test("UI-PREVIEW: deploy-production bouwt zelf een productiebuild van de commit, controleert hem op testpuzzels en oplossing, en deployt precies public/ naar GitHub Pages; daarna de productiecontrole (V70, V83, G-4)", () => {
  assert.deepEqual(productionSteps(), [
    "actions/checkout",
    "bash .github/scripts/main-head.sh",
    "actions/setup-node",
    "npm ci",
    "npm run build",
    "bash .github/scripts/production-site-check.sh public",
    "npx playwright install --with-deps --only-shell chromium",
    "actions/configure-pages",
    "actions/upload-pages-artifact",
    "actions/deploy-pages",
    "npm run test:e2e:productie",
    `echo "check_failed=true" >> "$GITHUB_OUTPUT"`,
  ]);
  const production = job("deploy-production");
  assert.equal(production.steps[2]?.maps.with?.["node-version-file"], ".nvmrc");
  // Een productiebuild: zonder VERCEL_ENV, zonder build:preview, en de geteste preview gaat nooit zelf naar productie.
  // De voorwaarde noemt de schakelaar voor Vercel (zie hierboven); verder niets van Vercel.
  const withoutSwitch = JSON.stringify(production).replaceAll("vars.VERCEL_ENABLED", "");
  assert.doesNotMatch(withoutSwitch, /VERCEL|build:preview|deploy-preview|E2E_BASE_URL|environment=preview/i);
  for (const step of production.steps) assert.equal(step.maps.env?.VERCEL_ENV, undefined);
  assert.equal(production.maps.env, undefined);
});

test("ALG: deploy-production installeert Chromium vóór configure-pages, de upload en de deploy, zodat een mislukte installatie de deploy tegenhoudt in plaats van na de deploy te falen (V83)", () => {
  const install = stepIndex("deploy-production", (s) => /\bplaywright install\b/.test(s.fields.run ?? ""), "playwright install");
  for (const name of ["configure-pages", "upload-pages-artifact", "deploy-pages"]) {
    const pages = stepIndex("deploy-production", (s) => s.fields.uses?.startsWith(`actions/${name}@`) ?? false, name);
    assertInOrder([install, pages]);
  }
  const check = stepIndex("deploy-production", (s) => s.fields.run === "npm run test:e2e:productie", "test:e2e:productie");
  assertInOrder([install, check]);
});

test("V83: deploy-production deployt met de Pages-actions van GitHub in de environment github-pages, met de page_url van de deploy als URL", () => {
  const production = job("deploy-production");
  const deploy = production.steps.find((step) => step.fields.uses?.startsWith("actions/deploy-pages@"));
  assert.equal(deploy?.fields.id, "deployment");
  assert.deepEqual(production.maps.environment, { name: "github-pages", url: `\${{ steps.deployment.outputs.page_url }}` });
  // De nieuwe acties hebben schrijfrechten op Pages en een OIDC-token: ze staan vast op een commit.
  for (const name of ["configure-pages", "upload-pages-artifact", "deploy-pages"]) {
    const step = production.steps.find((other) => other.fields.uses?.startsWith(`actions/${name}@`));
    assert.match(step?.fields.uses ?? "", /^actions\/[a-z-]+@[0-9a-f]{40}$/, name);
  }
});

test("V83: deploy-production gebruikt geen Vercel-geheim en geen Vercel-CLI; de productiecontrole krijgt alleen de page_url, geen geheim (V69)", () => {
  const text = jobText("deploy-production").replaceAll("vars.VERCEL_ENABLED", "");
  assert.doesNotMatch(text, /secrets\.|\bvercel\b|VERCEL|github\.token|GH_TOKEN/i);
  const check = job("deploy-production").steps.find((step) => step.fields.run === "npm run test:e2e:productie");
  assert.equal(check?.fields.id, "check");
  assert.deepEqual(check?.maps.env, { E2E_PRODUCTION_URL: `\${{ steps.deployment.outputs.page_url }}` });
});

test("V83: alleen deploy-production heeft de rechten pages: write en id-token: write, naast contents: read", () => {
  assert.deepEqual(job("deploy-production").maps.permissions, { contents: "read", pages: "write", "id-token": "write" });
  for (const [name, other] of Object.entries(JOBS)) {
    if (name === "deploy-production") continue;
    assert.doesNotMatch(JSON.stringify(other.maps.permissions ?? {}), /pages|id-token/, name);
  }
  assert.doesNotMatch(JSON.stringify(parseTopLevelMap(WORKFLOW_TEXT, "permissions")), /pages|id-token/);
});

test("V83: deploy-production meldt als output of de productiecontrole zelf faalde, zodat alleen dan een issue over de productiecontrole komt", () => {
  const production = job("deploy-production");
  assert.deepEqual(production.maps.outputs, { check_failed: `\${{ steps.verdict.outputs.check_failed }}` });
  const verdict = production.steps.at(-1);
  assert.equal(verdict?.fields.id, "verdict");
  assert.equal(verdict?.fields.if, "failure() && steps.check.outcome == 'failure'");
  assert.equal(verdict?.fields.run, `echo "check_failed=true" >> "$GITHUB_OUTPUT"`);
  assert.ok(Number(production.fields["timeout-minutes"]) > 0 && Number(production.fields["timeout-minutes"]) <= 60);
});

test("ALG: deploy-preview draait nooit ondanks een rode job waar hij op wacht: geen always(), failure(), cancelled() of continue-on-error (V70)", () => {
  const deploy = job("deploy-preview");
  for (const value of [deploy.fields.if ?? "", ...deploy.steps.map((step) => step.fields.if ?? "")]) {
    assert.doesNotMatch(value, /always\(\)|failure\(\)|cancelled\(\)|success\(\)/, `if: ${value}`);
  }
  assert.equal(deploy.fields["continue-on-error"], undefined);
  for (const step of deploy.steps) assert.equal(step.fields["continue-on-error"], undefined);
  for (const command of runs("deploy-preview")) assert.doesNotMatch(command, /\|\||;\s*true|set \+e/, command);
});

test("ALG: deploy-production draait nooit ondanks een rode job: geen always() of failure() in de job, geen continue-on-error, en alleen de laatste stap meldt een rode controle (V70, V83)", () => {
  const deploy = job("deploy-production");
  assert.doesNotMatch(deploy.fields.if ?? "", /always\(\)|failure\(\)|success\(\)/);
  // !cancelled() is de enige statusfunctie: daarnaast eist de voorwaarde per job 'success' (PRODUCTION_IF).
  assert.equal((deploy.fields.if ?? "").match(/cancelled\(\)/g)?.length, 1);
  assert.equal(deploy.fields["continue-on-error"], undefined);
  for (const step of deploy.steps) assert.equal(step.fields["continue-on-error"], undefined);
  for (const step of deploy.steps.slice(0, -1)) assert.doesNotMatch(step.fields.if ?? "", /always\(\)|failure\(\)|cancelled\(\)/);
  for (const command of runs("deploy-production")) assert.doesNotMatch(command, /\|\||;\s*true|set \+e/, command);
});

// --- Concurrency (V70) --------------------------------------------------------------

test("ALG: op main heeft elke run een eigen concurrency-groep; bij een PR annuleert een nieuwere push de oudere run (V70)", () => {
  // Bij een PR is de groep de ref van de PR, anders het nummer van de run: op main wacht
  // er dus nooit een run op een andere, en wordt er ook geen wachtende run geannuleerd.
  assert.deepEqual(parseTopLevelMap(WORKFLOW_TEXT, "concurrency"), {
    group: `pipeline-\${{ github.event_name == 'pull_request' && github.ref || github.run_id }}`,
    "cancel-in-progress": `\${{ github.event_name == 'pull_request' }}`,
  });
});

test("ALG: de productie-deploys lopen na elkaar in een eigen concurrency-groep en geen ervan wordt geannuleerd (V70)", () => {
  // queue: max laat alle wachtende deploys staan; zonder die regel annuleert GitHub een
  // wachtende deploy zodra er een nieuwere bij komt. Geen cancel-in-progress.
  assert.deepEqual(job("deploy-production").maps.concurrency, { group: "deploy-production", queue: "max" });
  for (const [name, other] of Object.entries(JOBS)) {
    if (name === "deploy-production") continue;
    assert.equal(other.maps.concurrency, undefined, `de job ${name} heeft een eigen concurrency-groep`);
    assert.equal(other.fields.concurrency, undefined, `de job ${name} heeft een eigen concurrency-groep`);
  }
});

test("ALG: deploy-production kijkt eerst of zijn commit nog de laatste van main is, en bouwt, deployt en controleert alleen dan (V70, V83)", () => {
  const steps = job("deploy-production").steps;
  const checkout = stepIndex("deploy-production", (s) => s.fields.uses?.startsWith("actions/checkout@") ?? false, "checkout");
  const check = stepIndex("deploy-production", (s) => s.fields.run === "bash .github/scripts/main-head.sh", "main-head.sh");
  assertInOrder([checkout, check]);
  const id = steps[check]?.fields.id;
  assert.ok(id, "de stap met main-head.sh heeft geen id");
  // De controle zelf en alles ervoor draaien altijd; faalt de controle, dan is de job rood.
  for (const step of steps.slice(0, check + 1)) assert.equal(step.fields.if, undefined);
  // Elke stap erna draait alleen als de commit nog de laatste van main is. De laatste stap meldt
  // een rode productiecontrole; die draait alleen als de controle zelf draaide en faalde.
  const later = steps.slice(check + 1, -1);
  for (const step of later) assert.equal(step.fields.if, `steps.${id}.outputs.latest == 'true'`, JSON.stringify(step));
  assert.equal(steps.at(-1)?.fields.if, "failure() && steps.check.outcome == 'failure'");
  assert.ok(later.some((step) => step.fields.uses?.startsWith("actions/deploy-pages@")), "de deploy staat niet na de controle");
  assert.ok(later.some((step) => step.fields.run === "npm run build"), "de build staat niet na de controle");
});

// --- Het issue bij een rode E2E op main (V70) -----------------------------------------

test("V82: alleen een falende volledige suite of rooktest bij een push naar main maakt een issue, niet een PR of een rode preview-deploy (V70)", () => {
  const issue = job("e2e-issue");
  assert.deepEqual(issue.needs, ["e2e", "e2e-rooktest"]);
  // failure() laat de job draaien na een rode job; needs.<job>.result is alleen 'failure' als
  // die job zelf faalde, niet als hij is overgeslagen omdat deploy-preview rood was.
  assert.equal(
    issue.fields.if,
    `failure() && (needs.e2e.result == 'failure' || needs.e2e-rooktest.result == 'failure') && ${MAIN_PUSH}`,
  );
  assert.equal(issue.fields["continue-on-error"], undefined);

  // Eén job, één stap: één issue, ook als beide delen rood zijn. Het script noemt welk deel faalde.
  const create = issue.steps.filter((step) => step.fields.run !== undefined);
  assert.equal(create.length, 1);
  assert.equal(create[0]?.fields.run, "bash .github/scripts/e2e-issue.sh");
  assert.deepEqual(create[0]?.maps.env, {
    GH_TOKEN: `\${{ github.token }}`,
    E2E_SUITE_RESULT: `\${{ needs.e2e.result }}`,
    E2E_ROOKTEST_RESULT: `\${{ needs.e2e-rooktest.result }}`,
  });
  assert.equal(create[0]?.fields.if, undefined);
  assert.ok(issue.steps[0]?.fields.uses?.startsWith("actions/checkout@"), "de issue-job haalt het script niet op");
  // Er is precies één job die het E2E-issue maakt.
  for (const [name] of Object.entries(JOBS)) {
    if (name !== "e2e-issue") for (const command of runs(name)) assert.doesNotMatch(command, /e2e-issue\.sh/, name);
  }
});

test("ALG: alleen de issue-jobs mogen issues schrijven; de rest van de workflow blijft bij contents: read, behalve de rechten van de Pages-deploy (V70, V75, V80, V83)", () => {
  assert.deepEqual(parseTopLevelMap(WORKFLOW_TEXT, "permissions"), { contents: "read" });
  assert.deepEqual(job("e2e-issue").maps.permissions, { contents: "read", issues: "write" });
  assert.deepEqual(job("explore-issue").maps.permissions, { contents: "read", issues: "write" });
  assert.deepEqual(job("production-check-issue").maps.permissions, { contents: "read", issues: "write" });
  // De issue-job van de geplande run leest ook de starttijd van de run (V80): daarvoor actions: read.
  assert.deepEqual(job("schedule-issue").maps.permissions, { contents: "read", issues: "write", actions: "read" });
  for (const [name, other] of Object.entries(JOBS)) {
    assert.equal(/issues/.test(JSON.stringify(other.maps.permissions ?? {})), name.endsWith("-issue"), name);
    if (name.endsWith("-issue") || name === "deploy-production") continue;
    assert.equal(other.maps.permissions, undefined, `de job ${name} heeft eigen rechten`);
    assert.equal(other.fields.permissions, undefined, `de job ${name} heeft eigen rechten`);
  }
});

test("ALG: geen job wacht op de issue-job, dus een issue houdt niets tegen en maakt niets groen (V70)", () => {
  for (const [name, other] of Object.entries(JOBS)) {
    for (const issue of ["e2e-issue", "explore-issue", "schedule-issue", "production-check-issue"]) assert.ok(!other.needs.includes(issue), `${name} wacht op ${issue}`);
  }
});

// --- De exploratieve E2E (spec §7, besluit V75) ----------------------------------------

const isExplore = (step: Step): boolean => step.fields.run === "npm run explore";

test("ALG: de verkenning draait alleen bij een push naar main met de schakelaar voor Vercel aan, na deploy-preview, met een tijdslimiet, en is adviserend: continue-on-error en niets wacht op haar (V75, V83)", () => {
  const explore = job("explore");
  assert.equal(explore.fields.if, `${VERCEL_ON} && ${MAIN_PUSH}`);
  assert.deepEqual(explore.needs, ["deploy-preview"]);
  assert.equal(explore.fields["continue-on-error"], "true");
  const minutes = Number(explore.fields["timeout-minutes"]);
  assert.ok(minutes > 0 && minutes <= 60, `timeout-minutes: ${explore.fields["timeout-minutes"]}`);
  for (const [name, other] of Object.entries(JOBS)) {
    if (name !== "explore-issue") assert.ok(!other.needs.includes("explore"), `${name} wacht op de verkenning`);
  }
  // De stap van de runner zelf slaat niets over en verbergt geen fout: de job wordt rood.
  const run = explore.steps[stepIndex("explore", isExplore, "npm run explore")]!;
  assert.equal(run.fields.if, undefined);
  assert.equal(run.fields["continue-on-error"], undefined);
  assert.doesNotMatch(run.fields.run ?? "", /\|\||;\s*true|set \+e/);
});

test("ALG: de verkenning gebruikt dezelfde preview-URL als de rooktest, nooit een vaste URL of productie, en draait niet bij een geplande run of een handmatige start (V75, V80, V82)", () => {
  const run = job("explore").steps[stepIndex("explore", isExplore, "npm run explore")]!;
  assert.equal(run.maps.env?.EXPLORE_BASE_URL, `\${{ needs.deploy-preview.outputs.url }}`);
  const rooktest = job("e2e-rooktest").steps[stepIndex("e2e-rooktest", isRooktest, "npm run test:e2e:rooktest")]!;
  assert.equal(run.maps.env?.EXPLORE_BASE_URL, rooktest.maps.env?.E2E_BASE_URL);
  // De verkenning wacht niet op de E2E-tests (V75).
  assert.deepEqual(job("explore").needs, ["deploy-preview"]);
  assert.doesNotMatch(JSON.stringify(job("explore")), /vercel\.app|github\.io|--prod|production|page_url/i);
  assert.equal(job("explore").fields.if, `${VERCEL_ON} && ${MAIN_PUSH}`);
  assert.doesNotMatch(jobText("explore"), /schedule|workflow_dispatch/);
});

test("ALG: de verkenning draait via het abonnementstoken, zonder API-sleutel; het token staat alleen in de stap van de runner (V75)", () => {
  const token = "CLAUDE_CODE_OAUTH_TOKEN";
  const lines = WORKFLOW_CODE.split("\n").filter((line) => line.includes(token));
  assert.deepEqual(lines.map((line) => line.trim()), [`${token}: \${{ secrets.${token} }}`]);
  const run = job("explore").steps[stepIndex("explore", isExplore, "npm run explore")]!;
  assert.equal(run.maps.env?.[token], `\${{ secrets.${token} }}`);
  assert.doesNotMatch(WORKFLOW_CODE, /ANTHROPIC_API_KEY|--bare/);
});

test("ALG: Claude Code en Playwright-MCP hebben een vaste versie en worden alleen in de job van de verkenning geïnstalleerd, met alleen Chromium (V75)", () => {
  const explore = job("explore");
  assert.match(explore.maps.env?.CLAUDE_CODE_VERSION ?? "", /^\d+\.\d+\.\d+$/);
  assert.match(explore.maps.env?.PLAYWRIGHT_MCP_VERSION ?? "", /^\d+\.\d+\.\d+$/);
  const install = runs("explore").find((command) => /@anthropic-ai\/claude-code@/.test(command)) ?? "";
  assert.match(install, /^npm install --prefix "\$RUNNER_TEMP\/explore-tools" /);
  assert.match(install, /"@anthropic-ai\/claude-code@\$CLAUDE_CODE_VERSION" "@playwright\/mcp@\$PLAYWRIGHT_MCP_VERSION"/);
  const browsers = runs("explore").filter((command) => /\bplaywright install\b/.test(command));
  assert.deepEqual(browsers, ["$RUNNER_TEMP/explore-tools/node_modules/.bin/playwright install --with-deps --only-shell chromium"]);
  for (const [name] of Object.entries(JOBS)) {
    if (name === "explore") continue;
    for (const command of runs(name)) assert.doesNotMatch(command, /claude-code|@playwright\/mcp/, name);
  }
  const pkg = JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8")) as Record<string, Record<string, string> | undefined>;
  for (const field of ["dependencies", "devDependencies"]) {
    assert.equal(pkg[field]?.["@anthropic-ai/claude-code"], undefined, field);
    assert.equal(pkg[field]?.["@playwright/mcp"], undefined, field);
  }
});

test("ALG: het artefact van de verkenning is de uitvoermap, niet de configuratie, met een beperkte bewaartijd; ook na een mislukte runner (V75)", () => {
  const explore = job("explore");
  const upload = explore.steps.find((step) => step.fields.uses?.startsWith("actions/upload-artifact@"));
  assert.ok(upload, "de verkenning uploadt geen artefact");
  const run = explore.steps[stepIndex("explore", isExplore, "npm run explore")]!;
  assert.equal(upload.maps.with?.path, run.maps.env?.EXPLORE_OUT_DIR);
  assert.notEqual(run.maps.env?.EXPLORE_CONFIG_DIR, run.maps.env?.EXPLORE_OUT_DIR);
  assert.ok(!(run.maps.env?.EXPLORE_CONFIG_DIR ?? "").startsWith(run.maps.env?.EXPLORE_OUT_DIR ?? "-"));
  const days = Number(upload.maps.with?.["retention-days"]);
  assert.ok(days >= 1 && days <= 90, `retention-days: ${upload.maps.with?.["retention-days"]}`);
  assert.equal(upload.fields.if, `\${{ !cancelled() }}`);
  assert.ok(explore.steps.indexOf(upload) > explore.steps.indexOf(run));
});

test("V75: het artefact van de verkenning heeft een naam per commit en per poging, zodat 'Re-run failed jobs' niet botst met de eerste poging", () => {
  const upload = job("explore").steps.find((step) => step.fields.uses?.startsWith("actions/upload-artifact@"));
  assert.equal(upload?.maps.with?.name, `verkenning-\${{ github.sha }}-\${{ github.run_attempt }}`);
});

test("ALG: een rode verkenning bij een push naar main maakt één issue via explore-issue.sh, met de doelen die niet gehaald zijn (V75)", () => {
  const explore = job("explore");
  const verdict = explore.steps.find((step) => step.fields.id === "verdict");
  assert.ok(verdict, "de verkenning meldt niet of ze faalde");
  assert.equal(verdict.fields.if, `\${{ !cancelled() }}`);
  assert.equal(verdict.fields.run, `echo "failed=\${{ steps.explore.outcome != 'success' }}" >> "$GITHUB_OUTPUT"`);
  assert.equal(explore.steps[stepIndex("explore", isExplore, "npm run explore")]?.fields.id, "explore");
  assert.deepEqual(explore.maps.outputs, {
    failed: `\${{ steps.verdict.outputs.failed }}`,
    goals: `\${{ steps.explore.outputs.goals_not_reached }}`,
  });

  const issue = job("explore-issue");
  assert.deepEqual(issue.needs, ["explore"]);
  assert.equal(issue.fields.if, `\${{ !cancelled() && needs.explore.outputs.failed == 'true' && ${MAIN_PUSH} }}`);
  const create = issue.steps.filter((step) => step.fields.run !== undefined);
  assert.equal(create.length, 1);
  assert.equal(create[0]?.fields.run, "bash .github/scripts/explore-issue.sh");
  assert.deepEqual(create[0]?.maps.env, { GH_TOKEN: `\${{ github.token }}`, EXPLORE_GOALS: `\${{ needs.explore.outputs.goals }}` });
  assert.ok(issue.steps[0]?.fields.uses?.startsWith("actions/checkout@"), "de issue-job haalt het script niet op");
});

/** De tekst van één job in de workflow, zonder volledige commentaarregels. */
function jobText(name: string): string {
  const lines = WORKFLOW_CODE.split("\n");
  const start = lines.indexOf(`  ${name}:`);
  assert.notEqual(start, -1, `geen job ${name}`);
  const end = lines.findIndex((line, at) => at > start && /^ {2}[A-Za-z0-9_-]+:\s*$/.test(line));
  return lines.slice(start, end === -1 ? undefined : end).join("\n");
}

test("V75: de verkenning gebruikt precies twee geheimen, alleen in de env van de stap npm run explore; geen run-regel, en de issue-job geen enkel geheim", () => {
  const found = [...jobText("explore").matchAll(/secrets\.([A-Za-z0-9_]+)/g)].map((match) => match[1]).sort();
  assert.deepEqual(found, ["CLAUDE_CODE_OAUTH_TOKEN", "VERCEL_AUTOMATION_BYPASS_SECRET"]);
  for (const command of runs("explore")) assert.doesNotMatch(command, /secrets\.|github\.token|GH_TOKEN/, command);
  assert.doesNotMatch(jobText("explore"), /github\.token|GH_TOKEN/);
  assert.doesNotMatch(jobText("explore-issue"), /secrets\./);
  assert.equal(job("explore").maps.permissions, undefined);
  assert.equal(job("explore").fields.permissions, undefined);
});

test("V75: de tijdslimiet van de job laat ruimte voor alle doelen na elkaar, zodat het rapport en het artefact er ook na het laatste doel nog komen", () => {
  const run = job("explore").steps[stepIndex("explore", isExplore, "npm run explore")]!;
  const perGoal = Number(run.maps.env?.EXPLORE_GOAL_TIMEOUT_MINUTES);
  assert.ok(Number.isFinite(perGoal) && perGoal > 0, `EXPLORE_GOAL_TIMEOUT_MINUTES: ${run.maps.env?.EXPLORE_GOAL_TIMEOUT_MINUTES}`);
  const jobMinutes = Number(job("explore").fields["timeout-minutes"]);
  assert.ok(jobMinutes >= GOALS.length * perGoal + 5, `de job (${jobMinutes} min) laat geen ruimte voor ${GOALS.length} doelen van ${perGoal} min en de installatie`);
});

test("V75: de uitvoermap en de configuratiemap van de verkenning staan onder de tijdelijke map van de runner, niet in de werkmap met de repo", () => {
  const run = job("explore").steps[stepIndex("explore", isExplore, "npm run explore")]!;
  for (const name of ["EXPLORE_OUT_DIR", "EXPLORE_CONFIG_DIR"]) {
    assert.match(run.maps.env?.[name] ?? "", /^\$\{\{ runner\.temp \}\}\/[a-z-]+$/, name);
  }
  assert.doesNotMatch(jobText("explore"), /github\.workspace|GITHUB_WORKSPACE/);
});

// --- De property-test (spec §7, rij "Property-based"; story 6e) -------------------------

const SHARDS = Array.from({ length: 16 }, (_, index) => index + 1);
const PROPERTY_JOBS = ["property", "property-report"];
const isPropertyTest = (step: Step): boolean => step.fields.run === "npm run test:property";
const isPropertyReport = (step: Step): boolean => step.fields.run === "npm run property:report";

/** De plaats van checkout, Node uit .nvmrc en npm ci in een job, in die volgorde. */
function setupSteps(name: string): number[] {
  const checkout = stepIndex(name, (s) => s.fields.uses?.startsWith("actions/checkout@") ?? false, "checkout");
  const node = stepIndex(name, (s) => s.fields.uses?.startsWith("actions/setup-node@") ?? false, "setup-node");
  const install = stepIndex(name, (s) => s.fields.run === "npm ci", "npm ci");
  assert.equal(job(name).steps[node]?.maps.with?.["node-version-file"], ".nvmrc");
  return [checkout, node, install];
}

/** De runs met ook bij `gemiddeld` 1000 seeds per N: de geplande run en een handmatige start (§7, besluit V86). */
const MEDIUM_SEEDS = `\${{ (github.event_name == 'schedule' || github.event_name == 'workflow_dispatch') && '1000' || '200' }}`;

test("ALG: de job property draait de volle set van de property-test in zestien shards, elk met een tijdslimiet van 30 minuten: per N 1000 makkelijke seeds, en 200 gemiddelde bij een pull request en een push of 1000 in de geplande run en bij een handmatige start (§7, V86)", () => {
  const property = job("property");
  assert.equal(property.fields["timeout-minutes"], "30");
  assert.equal(property.maps.strategy?.matrix, `{ shard: [${SHARDS.join(", ")}] }`);

  const test = stepIndex("property", isPropertyTest, "npm run test:property");
  assertInOrder([...setupSteps("property"), test]);
  assert.equal(property.steps.filter(isPropertyTest).length, 1);
  assert.deepEqual(property.steps[test]?.maps.env, {
    PROPERTY_SEEDS: "1000",
    PROPERTY_SEEDS_GEMIDDELD: MEDIUM_SEEDS,
    PROPERTY_SHARD: `\${{ matrix.shard }}/${SHARDS.length}`,
    PROPERTY_REPORT: "property-report.json",
  });
  // De volle set draait alleen hier: de job quality draait met `npm test` de kleine set.
  for (const name of Object.keys(JOBS).filter((other) => other !== "property")) {
    for (const command of runs(name)) assert.doesNotMatch(command, /test:property/, name);
    assert.doesNotMatch(JSON.stringify(job(name)), /PROPERTY_SEEDS|PROPERTY_SHARD/, name);
  }
});

test("ALG: in CI staat de fast-check-seed vast: geen job zet FAST_CHECK_SEED, dus elke run controleert dezelfde seeds (story 6e)", () => {
  assert.doesNotMatch(WORKFLOW_CODE, /FAST_CHECK_SEED/);
});

test("ALG: npm run test:property draait zonder instelling 1000 makkelijke en 200 gemiddelde seeds per N, en npm test draait de property-test mee zonder het aantal te zetten: de kleine set (story 6e)", () => {
  const { scripts } = JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8")) as { scripts: Record<string, string> };
  assert.equal(
    scripts["test:property"],
    `tsc && PROPERTY_SEEDS=\${PROPERTY_SEEDS:-1000} PROPERTY_SEEDS_GEMIDDELD=\${PROPERTY_SEEDS_GEMIDDELD:-200} node --test dist/property/generator-property.test.js`,
  );
  assert.equal(scripts["property:report"], "tsc && node dist/property/report.js");
  // `node --test dist/` draait ook dist/property/; zonder PROPERTY_SEEDS en PROPERTY_SEEDS_GEMIDDELD is dat de kleine set (property.test.ts).
  assert.equal(scripts.test, "tsc && node --test dist/");
  assert.ok(runs("quality").includes("npm test"));
  assert.doesNotMatch(JSON.stringify(job("quality")), /PROPERTY_/);
});

test("ALG: elke shard geeft zijn rapport door als output van de job property, na de property-test (story 6e)", () => {
  const property = job("property");
  assert.deepEqual(
    property.maps.outputs,
    Object.fromEntries(SHARDS.map((shard) => [`report_${shard}`, `\${{ steps.report.outputs.report_${shard} }}`])),
  );
  const write = stepIndex("property", (s) => s.fields.id === "report", "het rapport doorgeven");
  assertInOrder([stepIndex("property", isPropertyTest, "npm run test:property"), write]);
  // Het bestand dat de property-test schreef, onder de naam van deze shard.
  assert.equal(property.steps[write]?.fields.run, `echo "report_\${{ matrix.shard }}=$(cat property-report.json)" >> "$GITHUB_OUTPUT"`);
  assert.equal(property.steps.filter((step) => step.fields.id === "report").length, 1);
});

test("ALG: de job property-report wacht op alle shards en maakt van hun zestien rapporten het rapport over de hele set (story 6e)", () => {
  const report = job("property-report");
  assert.deepEqual(report.needs, ["property"]);
  assert.ok(Number(report.fields["timeout-minutes"]) > 0);
  const run = stepIndex("property-report", isPropertyReport, "npm run property:report");
  assertInOrder([...setupSteps("property-report"), run]);
  assert.deepEqual(
    report.steps[run]?.maps.env,
    Object.fromEntries(SHARDS.map((shard) => [`PROPERTY_REPORT_${shard}`, `\${{ needs.property.outputs.report_${shard} }}`])),
  );
});

test("ALG: de productie-deploy wacht op de property-test en zijn rapport; de preview-deploy en de E2E wachten er niet op (story 6e)", () => {
  const production = job("deploy-production");
  for (const name of PROPERTY_JOBS) assert.ok(production.needs.includes(name), `deploy-production wacht niet op ${name}`);
  // De property-test zelf wacht nergens op: hij begint tegelijk met quality en static.
  assert.deepEqual(job("property").needs, []);
  // Behalve schedule-issue: die wacht op elke job van de geplande run om een rode te melden (V80).
  for (const name of Object.keys(JOBS).filter((other) => !["deploy-production", "property-report", "schedule-issue"].includes(other))) {
    for (const waitsFor of PROPERTY_JOBS) assert.ok(!job(name).needs.includes(waitsFor), `${name} wacht op ${waitsFor}`);
  }
});

for (const name of PROPERTY_JOBS) {
  test(`ALG: een rode ${name} blijft de pipeline rood maken, bij een PR en op main: geen if, geen continue-on-error, geen || true (story 6e)`, () => {
    const found = job(name);
    assert.equal(found.fields.if, undefined);
    assert.equal(found.fields["continue-on-error"], undefined);
    for (const step of found.steps) {
      assert.equal(step.fields.if, undefined);
      assert.equal(step.fields["continue-on-error"], undefined);
    }
    for (const command of runs(name)) assert.doesNotMatch(command, /\|\||;\s*true|set \+e/, command);
  });
}

test("ALG: de jobs van de property-test gebruiken geen geheim en deployen niets (story 6e)", () => {
  for (const name of PROPERTY_JOBS) {
    const everything = JSON.stringify(job(name));
    assert.doesNotMatch(everything, /secrets\.|github\.token|VERCEL/i, name);
    assert.equal(job(name).maps.environment, undefined, name);
  }
});

// --- De poort voor de puzzels van de dag (spec §7, rij "Pipeline-poort"; story 6f) -------------

const isDailyGate = (step: Step): boolean => step.fields.run === "npm run gate:daily";

/*
 * `npm run build` in quality zou dubbel werk zijn: `npm test` draait dist/build-site.js al als
 * preview-build en als productiebuild (UI-BUILD, site-builder.test.ts), met een vervanger voor de
 * gemiddelde puzzels van de dag, en de job e2e-shard bouwt de site met alle 60 echte puzzels van de dag.
 */
test("ALG: de job quality draait na npm ci precies de typecheck en npm test, en bouwt de site niet nog eens (§7)", () => {
  const commands = runs("quality");
  assert.deepEqual(commands.slice(commands.indexOf("npm ci")), ["npm ci", "npm run typecheck", "npm test"]);
});

test("ALG: de job daily-gate draait de poort na checkout, Node uit .nvmrc en npm ci, met een tijdslimiet van 15 minuten (§7 Pipeline-poort, story 6f)", () => {
  const gate = job("daily-gate");
  assert.equal(gate.fields["timeout-minutes"], "15");
  const run = stepIndex("daily-gate", isDailyGate, "npm run gate:daily");
  assertInOrder([...setupSteps("daily-gate"), run]);
  assert.equal(gate.steps.filter(isDailyGate).length, 1);
  // De poort draait alleen hier, en `npm test` draait hem niet mee.
  for (const name of Object.keys(JOBS).filter((other) => other !== "daily-gate")) {
    for (const command of runs(name)) assert.doesNotMatch(command, /gate:daily|run-daily-gate/, name);
  }
});

test("ALG: geen deploy zonder groene poort: deploy-preview en deploy-production hebben allebei daily-gate in needs, en de poort zelf wacht nergens op (§7 Pipeline-poort, story 6f)", () => {
  for (const name of DEPLOYS) assert.ok(job(name).needs.includes("daily-gate"), `${name} wacht niet op daily-gate`);
  // De poort begint tegelijk met quality en static: de preview-deploy wacht er niet langer door.
  assert.deepEqual(job("daily-gate").needs, []);
  // Verder wacht geen job op de poort, behalve schedule-issue, die een rode job van de geplande run meldt (V80).
  for (const name of Object.keys(JOBS).filter((other) => !DEPLOYS.includes(other) && other !== "schedule-issue")) {
    assert.ok(!job(name).needs.includes("daily-gate"), `${name} wacht op daily-gate`);
  }
});

test("ALG: een rode daily-gate blijft de pipeline rood maken, bij een PR en op main: geen if, geen continue-on-error, geen || true (§7 Pipeline-poort, story 6f)", () => {
  const gate = job("daily-gate");
  assert.equal(gate.fields.if, undefined);
  assert.equal(gate.fields["continue-on-error"], undefined);
  for (const step of gate.steps) {
    assert.equal(step.fields.if, undefined);
    assert.equal(step.fields["continue-on-error"], undefined);
  }
  for (const command of runs("daily-gate")) assert.doesNotMatch(command, /\|\||;\s*true|set \+e/, command);
});

test("ALG: de poort controleert de dag van de run en altijd 30 dagen: de stap heeft geen env en geen opties, en de job zet geen tijdzone of datum (§7 Pipeline-poort, G-2, story 6f)", () => {
  const gate = job("daily-gate");
  assert.equal(gate.maps.env, undefined);
  assert.deepEqual(gate.steps[stepIndex("daily-gate", isDailyGate, "npm run gate:daily")]?.maps, {});
  assert.doesNotMatch(JSON.stringify(gate), /\bTZ\b|faketime|--days|--date/);
});

test("ALG: het blok van de job daily-gate noemt zelf geen geheim, in het bijzonder geen token, deployt niets en bewaart niets: geen artefact, geen output en geen omgeving (story 6f)", () => {
  // Dit gaat alleen over het blok van de job. Het env van de workflow geeft geen geheim mee
  // (V82: alleen de deploy-jobs krijgen VERCEL_ORG_ID en VERCEL_PROJECT_ID).
  const gate = job("daily-gate");
  const everything = JSON.stringify(gate);
  assert.doesNotMatch(everything, /secrets\.|github\.token|VERCEL/i);
  assert.doesNotMatch(everything, /upload-artifact|GITHUB_OUTPUT|GITHUB_STEP_SUMMARY|actions\/cache/);
  assert.equal(gate.maps.environment, undefined);
  assert.equal(gate.maps.outputs, undefined);
  assert.equal(gate.maps.permissions, undefined);
  // Alleen de vier stappen: checkout, Node, npm ci en de poort.
  assert.equal(gate.steps.length, 4);
});

// --- De geplande run en de handmatige start (spec §7, rij "Geplande run"; besluit V80) ----------

test("UI-DAILY: de pipeline draait elke dag om 03:17 UTC en is handmatig te starten, zonder invoer; push en pull_request blijven op main (V80)", () => {
  assert.deepEqual(parseOn(WORKFLOW_TEXT), {
    pull_request: { branches: ["main"] },
    push: { branches: ["main"] },
    schedule: [{ cron: "17 3 * * *" }],
    workflow_dispatch: null,
  });
});

/**
 * De jobs waarvan een rode uitkomst bij de geplande run een issue geeft (V80): elke job van de
 * workflow, behalve de verkenning (die draait niet bij de geplande run) en de issue-jobs zelf.
 * Afgeleid van de workflow, zodat een nieuwe job vanzelf meedoet. De shards van de volledige suite
 * tellen via de job e2e: die wacht op ze en is rood als er een niet slaagt.
 */
const SCHEDULED_JOBS = Object.keys(JOBS).filter((name) => name !== "explore" && name !== "e2e-shard" && !name.endsWith("-issue"));

test("V80: de jobs van de geplande run zijn alle jobs behalve de verkenning en de issue-jobs, ook beide E2E-delen (V82)", () => {
  for (const name of ["e2e", "e2e-rooktest", ...DEPLOYS, "quality", "static", "daily-gate", "property", "property-report"]) {
    assert.ok(SCHEDULED_JOBS.includes(name), name);
  }
  for (const name of ["explore", "explore-issue", "e2e-issue", "schedule-issue", "production-check-issue"]) assert.ok(!SCHEDULED_JOBS.includes(name), name);
});

test("V80: schedule-issue wacht op elke job van de geplande run en draait alleen als er een rood is, niet na annuleren, en alleen bij een geplande run of handmatige start op main", () => {
  const issue = job("schedule-issue");
  assert.deepEqual([...issue.needs].sort(), [...SCHEDULED_JOBS].sort());
  assert.deepEqual(job("e2e").needs, ["e2e-shard"]);
  assert.equal(issue.fields.if, `failure() && !cancelled() && ${MAIN_SCHEDULED}`);
  assert.equal(issue.fields["continue-on-error"], undefined);
  // De verkenning en de andere issue-jobs horen er niet bij (V75): die draaien alleen bij een push.
  for (const name of ["explore", "explore-issue", "e2e-issue", "production-check-issue"]) assert.ok(!issue.needs.includes(name), name);
});

test("V80: schedule-issue haalt het script op en draait schedule-issue.sh met alleen GH_TOKEN, zonder ander geheim", () => {
  const issue = job("schedule-issue");
  assert.ok(issue.steps[0]?.fields.uses?.startsWith("actions/checkout@"), "de issue-job haalt het script niet op");
  const create = issue.steps.filter((step) => step.fields.run !== undefined);
  assert.equal(create.length, 1);
  assert.equal(create[0]?.fields.run, "bash .github/scripts/schedule-issue.sh");
  assert.deepEqual(create[0]?.maps.env, { GH_TOKEN: `\${{ github.token }}` });
  assert.equal(create[0]?.fields.if, undefined);
  assert.doesNotMatch(jobText("schedule-issue"), /secrets\.|VERCEL|CLAUDE|BYPASS/i);
  assert.equal(issue.maps.env, undefined);
  assert.equal(issue.maps.environment, undefined);
});

test("V80: geen job krijgt een geheim via het env van de workflow; de Vercel-ID's staan alleen bij de preview-deploy (V83)", () => {
  const top = parseTopLevelMap(WORKFLOW_TEXT, "env");
  for (const [name, value] of Object.entries(top)) assert.doesNotMatch(value, /secrets\./, name);
  for (const name of VERCEL_DEPLOYS) {
    assert.deepEqual(job(name).maps.env, {
      VERCEL_ORG_ID: `\${{ secrets.VERCEL_ORG_ID }}`,
      VERCEL_PROJECT_ID: `\${{ secrets.VERCEL_PROJECT_ID }}`,
    }, name);
  }
  for (const name of Object.keys(JOBS).filter((other) => !VERCEL_DEPLOYS.includes(other))) {
    assert.doesNotMatch(JSON.stringify(job(name).maps.env ?? {}), /VERCEL_ORG_ID|VERCEL_PROJECT_ID/, name);
  }
});

test("UI-DAILY: de cron valt elke dag van het jaar op de Amsterdamse datum van dezelfde kalenderdag, zomer en winter, zodat het venster van de run begint bij vandaag (G-2, V80)", () => {
  const cron = parseOn(WORKFLOW_TEXT).schedule;
  assert.ok(Array.isArray(cron) && cron.length === 1);
  const fields = (cron[0]?.cron ?? "").split(" ");
  assert.equal(fields.length, 5);
  const [minute, hour] = fields.map(Number) as [number, number];
  assert.deepEqual(fields.slice(2), ["*", "*", "*"]);
  assert.ok(Number.isInteger(minute) && Number.isInteger(hour));
  const amsterdam = new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Amsterdam", year: "numeric", month: "2-digit", day: "2-digit" });
  let days = 0;
  for (let day = Date.UTC(2027, 0, 1); day < Date.UTC(2029, 0, 1); day += 86_400_000) {
    const run = new Date(day + (hour * 60 + minute) * 60_000);
    assert.equal(amsterdam.format(run), run.toISOString().slice(0, 10), run.toISOString());
    days += 1;
  }
  assert.equal(days, 731);
  // De run begint ook niet vlak na Amsterdamse middernacht en niet midden op de dag: een geplande run krijgt vaak vertraging.
  assert.ok(hour >= 2 && hour <= 4, `de cron staat op ${hour}:${minute} UTC`);
});

test("V70, V75, V80: de issue-jobs en de verkenning van een push noemen geen geplande run en geen handmatige start en eisen een push naar main (V83)", () => {
  for (const name of ["e2e-issue", "explore", "explore-issue", "production-check-issue"]) {
    const condition = job(name).fields.if ?? "";
    assert.match(condition, /github\.event_name == 'push' && github\.ref == 'refs\/heads\/main'/, name);
    assert.doesNotMatch(condition, /schedule|workflow_dispatch/, name);
  }
});

// --- De schakelaar voor Vercel en het issue van de productiecontrole (besluit V83) ----------------

test("V83: precies de jobs deploy-preview, e2e-rooktest en explore staan achter de schakelaar VERCEL_ENABLED; geen andere job noemt hem, behalve de voorwaarde van deploy-production", () => {
  for (const name of VERCEL_JOBS) assert.ok(job(name).fields.if?.startsWith(VERCEL_ON), `${name}: ${job(name).fields.if}`);
  const mentions = Object.entries(JOBS)
    .filter(([, found]) => /VERCEL_ENABLED/.test(JSON.stringify(found)))
    .map(([name]) => name)
    .sort();
  assert.deepEqual(mentions, [...VERCEL_JOBS, "deploy-production"].sort());
  // Nergens een andere schrijfwijze van de schakelaar.
  for (const match of WORKFLOW_CODE.matchAll(/vars\.[A-Za-z_]+/g)) assert.equal(match[0], "vars.VERCEL_ENABLED");
});

test("V83: een rode productiecontrole bij een push naar main maakt één issue via production-check-issue.sh; een rode deploy zonder controle niet", () => {
  const issue = job("production-check-issue");
  assert.deepEqual(issue.needs, ["deploy-production"]);
  assert.equal(issue.fields.if, `failure() && needs.deploy-production.outputs.check_failed == 'true' && ${MAIN_PUSH}`);
  assert.equal(issue.fields["continue-on-error"], undefined);
  assert.ok(issue.steps[0]?.fields.uses?.startsWith("actions/checkout@"), "de issue-job haalt het script niet op");
  const create = issue.steps.filter((step) => step.fields.run !== undefined);
  assert.equal(create.length, 1);
  assert.equal(create[0]?.fields.run, "bash .github/scripts/production-check-issue.sh");
  assert.deepEqual(create[0]?.maps.env, { GH_TOKEN: `\${{ github.token }}` });
  assert.doesNotMatch(jobText("production-check-issue"), /secrets\.|VERCEL/);
  for (const name of Object.keys(JOBS).filter((other) => other !== "production-check-issue")) {
    for (const command of runs(name)) assert.doesNotMatch(command, /production-check-issue\.sh/, name);
  }
});

test("V83: de schakelaar wordt alleen in een job-voorwaarde vergeleken, als vars.VERCEL_ENABLED == 'true' of != 'true': niet in de shell, niet in een env en niet met fromJSON", () => {
  // Een vergelijking in de shell is hoofdlettergevoelig, en fromJSON faalt bij TRUE of een lege
  // variabele; de vergelijking van GitHub negeert hoofdletters en een ontbrekende variabele is uit.
  const uses: string[] = [];
  for (const [name, found] of Object.entries(JOBS)) {
    for (const [key, value] of Object.entries(found.fields)) if (/VERCEL_ENABLED/.test(value)) uses.push(`${name}.${key}`);
    for (const [key, value] of Object.entries(found.maps)) if (/VERCEL_ENABLED/.test(JSON.stringify(value))) uses.push(`${name}.${key}`);
    for (const step of found.steps) if (/VERCEL_ENABLED/.test(JSON.stringify(step))) uses.push(`${name}: stap`);
  }
  assert.deepEqual(uses.sort(), ["deploy-preview.if", "deploy-production.if", "e2e-rooktest.if", "explore.if"]);
  const comparisons = [...WORKFLOW_CODE.matchAll(/vars\.VERCEL_ENABLED\s*(\S+)\s*('[^']*'|\S+)/g)].map((match) => `${match[1]} ${match[2]}`);
  assert.equal(comparisons.length, 4);
  for (const found of comparisons) assert.match(found, /^(==|!=) 'true'$/, found);
  // Geen functie om de variabele heen, zoals fromJSON(vars.VERCEL_ENABLED) of toLower(…).
  assert.doesNotMatch(WORKFLOW_CODE, /\w\(\s*vars\./);
  for (const command of allRuns()) assert.doesNotMatch(command, /VERCEL_ENABLED/, command);
  for (const file of readdirSync(new URL("../.github/scripts/", import.meta.url))) {
    assert.doesNotMatch(readFileSync(new URL(`../.github/scripts/${file}`, import.meta.url), "utf8"), /VERCEL_ENABLED/, file);
  }
});
