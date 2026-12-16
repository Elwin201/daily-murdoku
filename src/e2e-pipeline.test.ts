import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

/*
 * De afhankelijkheden in .github/workflows/pipeline.yml rond de job `e2e` (spec §7, rij
 * "E2E"; UI-BUILD; V42; de deploys wachten op de E2E-tests). De pipeline zelf draait
 * hier niet. Er is geen YAML-parser als dependency, dus leest een kleine extractie de
 * onderdelen die de tests nodig hebben: per job `needs`, `if`, `env` en de stappen. Die
 * extractie kent alleen de vormen die de pipeline gebruikt (zie de eerste tests) en geeft
 * een fout als ze iets tegenkomt dat ze niet leest, zodat een nieuwe vorm niet stil
 * door de controles glipt.
 */

interface Step {
  fields: Record<string, string>;
  maps: Record<string, Record<string, string>>;
}

interface Job {
  fields: Record<string, string>;
  needs: string[];
  env: Record<string, string>;
  steps: Step[];
}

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
  let mode: "none" | "skip" | "needs" | "env" | "steps" = "none";
  let step: Step | undefined;
  let stepMap: string | undefined;

  for (const line of lines.slice(start + 1)) {
    const indent = line.length - line.trimStart().length;
    const body = line.trim();
    if (indent === 0) break; // de volgende sectie van het bestand
    const keyValue = /^([A-Za-z0-9_.-]+):(?:\s+(.*))?$/.exec(body);

    if (indent === 2) {
      assert.ok(keyValue && keyValue[2] === undefined, `onbekende regel op jobniveau: ${line}`);
      job = { fields: {}, needs: [], env: {}, steps: [] };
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
      } else if (key === "env" && value === undefined) mode = "env";
      else if (value === undefined && (key === "environment" || key === "permissions")) mode = "skip";
      else if (value !== undefined) job.fields[key] = unquote(value);
      continue;
    }

    if (mode === "needs") {
      const item = /^- (.+)$/.exec(body)?.[1];
      assert.ok(item, `onbekende regel in needs: ${line}`);
      job.needs.push(unquote(item.trim()));
    } else if (mode === "env") {
      assert.ok(keyValue?.[2] !== undefined, `onbekende regel in env: ${line}`);
      job.env[keyValue[1]!] = unquote(keyValue[2]);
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
    } else if (mode !== "skip") {
      // In mode "skip" (`environment:`, `permissions:`) staan regels die de tests niet nodig hebben.
      assert.fail(`regel met inspringing ${indent} onder een veld dat de extractie niet leest: ${line}`);
    }
  }
  return jobs;
}

const WORKFLOW_TEXT = readFileSync(new URL("../.github/workflows/pipeline.yml", import.meta.url), "utf8");
const JOBS = parseJobs(WORKFLOW_TEXT);
const DEPLOYS = ["deploy-preview", "deploy-production"];

function job(name: string): Job {
  const found = JOBS[name];
  assert.ok(found, `de pipeline heeft geen job "${name}"`);
  return found;
}

const runs = (name: string): string[] =>
  job(name).steps.flatMap((step) => (step.fields.run === undefined ? [] : [step.fields.run]));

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
  assert.deepEqual(jobs.a?.env, { K: "v" });
  assert.equal(jobs.a?.steps.length, 4);
  assert.equal(jobs.a?.steps[0]?.fields.uses, "actions/checkout@v7");
  assert.deepEqual(jobs.a?.steps[1]?.maps.with, { "node-version-file": ".nvmrc" });
  assert.equal(jobs.a?.steps[2]?.fields.run, "npm ci");
  assert.equal(jobs.a?.steps[3]?.fields.if, `\${{ !cancelled() }}`);
  assert.deepEqual(jobs.a?.steps[3]?.maps.env, { VERCEL_ENV: "preview" });
  assert.deepEqual(Object.keys(jobs), ["a", "b"]);
});

test("ALG: de pipeline-extractie weigert een vorm die ze niet leest in plaats van hem over te slaan", () => {
  assert.throws(() => parseJobs(["jobs:", "  a:", "    steps:", "      - run: |", "          echo hoi"].join("\n")));
  assert.throws(() => parseJobs(["jobs:", "  a:", "    strategy:", "      matrix: x"].join("\n")));
  assert.throws(() => parseJobs("name: zonder jobs"));
});

// --- De job e2e -------------------------------------------------------------------

test("UI-BUILD: de job e2e doorloopt in volgorde checkout, Node uit .nvmrc, npm ci, Chromium, preview-build en E2E", () => {
  const steps = job("e2e").steps;
  const index = (match: (step: Step) => boolean, what: string): number => {
    const found = steps.findIndex(match);
    assert.notEqual(found, -1, `de job e2e mist de stap: ${what}`);
    return found;
  };
  const checkout = index((s) => s.fields.uses?.startsWith("actions/checkout@") ?? false, "checkout");
  const node = index((s) => s.fields.uses?.startsWith("actions/setup-node@") ?? false, "setup-node");
  const install = index((s) => s.fields.run === "npm ci", "npm ci");
  const browser = index((s) => /\bplaywright install\b/.test(s.fields.run ?? ""), "playwright install");
  const build = index(
    (s) => s.fields.run === "npm run build:preview" || s.fields.run === "VERCEL_ENV=preview npm run build",
    "preview-build",
  );
  const test = index((s) => s.fields.run === "npm run test:e2e", "npm run test:e2e");

  const order = [checkout, node, install, browser, build, test];
  assert.deepEqual(order, [...order].sort((a, b) => a - b));
  assert.equal(new Set(order).size, order.length);
  assert.equal(steps[node]?.maps.with?.["node-version-file"], ".nvmrc");
});

test("ALG: de job e2e installeert alleen Chromium, geen andere browsers", () => {
  const installs = runs("e2e").filter((command) => /\bplaywright install\b/.test(command));
  assert.equal(installs.length, 1);
  assert.match(installs[0]!, /\bchromium\b/);
  assert.doesNotMatch(installs[0]!, /firefox|webkit|msedge|chrome-beta/);
});

test("UI-BUILD: de job e2e bouwt nergens een productiebuild", () => {
  const environment = JSON.stringify(job("e2e"));
  for (const [, value] of environment.matchAll(/VERCEL_ENV[=":\s]+([A-Za-z]+)/g)) {
    assert.equal(value, "preview", "VERCEL_ENV in de job e2e is niet preview");
  }
  assert.ok(!/production/i.test(environment), "de job e2e noemt production");
  assert.ok(!/--prod\b/.test(environment), "de job e2e bouwt met --prod");
});

test("ALG: de job e2e gebruikt geen secrets en praat niet met Vercel: E2E draait nooit tegen de preview-URL", () => {
  const everything = JSON.stringify(job("e2e"));
  assert.ok(!/secrets\./.test(everything), "de job e2e gebruikt een secret");
  assert.ok(!/\bvercel\b/i.test(everything.replace(/VERCEL_ENV/g, "")), "de job e2e noemt vercel");
});

test("ALG: een falende E2E blijft de pipeline rood maken: geen continue-on-error, geen || true", () => {
  const e2e = job("e2e");
  assert.equal(e2e.fields["continue-on-error"], undefined);
  for (const step of e2e.steps) assert.equal(step.fields["continue-on-error"], undefined);
  for (const command of runs("e2e")) {
    assert.doesNotMatch(command, /\|\||;\s*true|set \+e|--pass-with-no-tests/, command);
  }
  // De E2E-job slaat nooit zichzelf over, op geen enkele gebeurtenis.
  assert.equal(e2e.fields.if, undefined);
  for (const step of e2e.steps) {
    if (step.fields.if !== undefined) assert.match(step.fields.uses ?? "", /^actions\/upload-artifact@/);
  }
});

// --- De deploys wachten op E2E -----------------------------------------------------

for (const name of DEPLOYS) {
  test(`ALG: ${name} heeft alleen de gewone voorwaarde van de gebeurtenis en slaat een rode E2E niet over`, () => {
    const deploy = job(name);
    assert.ok(deploy.needs.includes("e2e"), `${name} wacht niet op e2e`);
    // always(), failure() en cancelled() laten een deploy draaien ondanks een rode needs-job.
    for (const value of [deploy.fields.if ?? "", ...deploy.steps.map((step) => step.fields.if ?? "")]) {
      assert.doesNotMatch(value, /always\(\)|failure\(\)|cancelled\(\)|success\(\)/, `if: ${value}`);
    }
    assert.equal(deploy.fields["continue-on-error"], undefined);
  });
}
