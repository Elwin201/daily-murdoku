import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";

/*
 * Wat de pipeline in .github/workflows/pipeline.yml doet, en niet alleen hoe hij er uitziet
 * (spec §7, rij "E2E"; UI-BUILD; besluit V70). De andere tests lezen de tekst van de
 * workflow. Deze laten elke run van de pipeline zien: bij een pull request en bij een push
 * naar main, met een geslaagde of falende job, en vragen dan welke jobs en stappen draaien en
 * welke concurrency-groep een run krijgt. Dat bewijst de uitkomst, ook als iemand een voorwaarde
 * anders opschrijft.
 *
 * De pipeline zelf draait hier niet: een kleine nabootsing van GitHub Actions rekent de
 * `if`-voorwaarden en concurrency-uitdrukkingen uit. Ze kent alleen wat de pipeline gebruikt en
 * geeft een fout bij al het andere. De regels van GitHub die ze nabootst:
 *  - Een `if` zonder statusfunctie (success(), failure(), always(), cancelled()) is
 *    `success() && (...)`.
 *  - success(): alle jobs waar de job direct op wacht zijn geslaagd (een stap: alle stappen
 *    ervoor).
 *  - failure(): een job waar de job direct of indirect op wacht, is mislukt (een stap: een
 *    stap ervoor).
 *  - Een job met een onvervulde `if` is overgeslagen (`skipped`).
 *  - Een repo-variabele die niet bestaat (`vars.X`), is een lege tekst.
 * Alleen een echte run bewijst dat GitHub dit zo doet; die controle staat in het PR-verslag.
 */

// --- De nabootsing van GitHub-uitdrukkingen --------------------------------------------

type Value = string | boolean | null;

interface Context {
  /** Waarden voor `github.*`, `needs.<job>.result` en `steps.<id>.outputs.<naam>`. */
  readonly lookup: Readonly<Record<string, string>>;
  readonly success: boolean;
  readonly failure: boolean;
  readonly cancelled: boolean;
}

const STATUS_FUNCTION = /\b(success|failure|always|cancelled)\(\)/;

function tokenize(text: string): string[] {
  const tokens = text.match(/'(?:[^']|'')*'|&&|\|\||==|!=|[!()]|[A-Za-z_][A-Za-z0-9_.-]*|\d+/g) ?? [];
  assert.equal(tokens.join("").replace(/\s/g, ""), text.replace(/\s/g, ""), `onbekende tekens in: ${text}`);
  return tokens;
}

const truthy = (value: Value): boolean => value !== false && value !== null && value !== "";

/** Rekent een `if`-voorwaarde of -uitdrukking uit. Een onbekend onderdeel is een fout. */
function evaluate(expression: string, context: Context): Value {
  const source = expression.trim().replace(/^\$\{\{\s*([\s\S]*?)\s*\}\}$/, "$1");
  const withStatus = STATUS_FUNCTION.test(source) ? source : `success() && (${source})`;
  const tokens = tokenize(withStatus);
  let at = 0;

  const peek = (): string | undefined => tokens[at];
  const take = (): string => {
    const token = tokens[at];
    assert.ok(token !== undefined, `de uitdrukking houdt op te vroeg: ${expression}`);
    at += 1;
    return token;
  };

  const primary = (): Value => {
    const token = take();
    if (token === "(") {
      const inner = or();
      assert.equal(take(), ")", `haakje ontbreekt in: ${expression}`);
      return inner;
    }
    if (token === "!") return !truthy(primary());
    if (token.startsWith("'")) return token.slice(1, -1).replaceAll("''", "'");
    if (/^\d+$/.test(token)) return token;
    if (peek() === "(") {
      take();
      assert.equal(take(), ")", `${token} met argumenten kent de nabootsing niet`);
      switch (token) {
        case "success":
          return context.success;
        case "failure":
          return context.failure;
        case "always":
          return true;
        case "cancelled":
          return context.cancelled;
        default:
          assert.fail(`onbekende functie ${token}() in: ${expression}`);
      }
    }
    // Een output van een stap of job die niets meldde, is bij GitHub een lege tekst.
    const found = context.lookup[token] ?? (/^steps\.|^needs\.[^.]+\.outputs\./.test(token) ? "" : undefined);
    assert.ok(found !== undefined, `onbekende waarde ${token} in: ${expression}`);
    return found;
  };

  const equality = (): Value => {
    const left = primary();
    const operator = peek();
    if (operator !== "==" && operator !== "!=") return left;
    take();
    const right = primary();
    // GitHub vergelijkt tekst zonder onderscheid tussen hoofd- en kleine letters.
    const same = String(left).toLowerCase() === String(right).toLowerCase();
    return operator === "==" ? same : !same;
  };

  const and = (): Value => {
    let value = equality();
    while (peek() === "&&") {
      take();
      const right = equality();
      value = truthy(value) ? right : value;
    }
    return value;
  };

  function or(): Value {
    let value = and();
    while (peek() === "||") {
      take();
      const right = and();
      value = truthy(value) ? value : right;
    }
    return value;
  }

  const result = or();
  assert.equal(at, tokens.length, `onbegrepen einde van: ${expression}`);
  return result;
}

const holds = (expression: string, context: Context): boolean => truthy(evaluate(expression, context));

const BASE: Context = { lookup: {}, success: true, failure: false, cancelled: false };

// De nabootsing zelf. Zonder deze tests zou een fout in de nabootsing elke andere test geruststellen.

test("ALG: de nabootsing rekent && en || met de waarden zelf, en vergelijkt tekst zonder hoofdletters", () => {
  const context = { ...BASE, lookup: { "github.ref": "refs/pull/7/merge", "github.run_id": "99", "github.event_name": "Push" } };
  assert.equal(evaluate("always() && github.ref", context), "refs/pull/7/merge");
  assert.equal(evaluate("always() && '' || github.run_id", context), "99");
  assert.equal(evaluate("always() && github.event_name == 'push'", context), true);
  assert.equal(evaluate("always() && !(github.event_name == 'push')", context), false);
  assert.equal(evaluate(`\${{ always() && 'a' != 'b' }}`, context), true);
});

test("ALG: een voorwaarde zonder statusfunctie is success() && (...), dus een rode job waar hij op wacht houdt hem tegen", () => {
  const lookup = { "needs.e2e.result": "failure" };
  const red = { lookup, success: false, failure: true, cancelled: false };
  assert.equal(holds("needs.e2e.result == 'failure'", red), false);
  assert.equal(holds("failure() && needs.e2e.result == 'failure'", red), true);
  assert.equal(holds("always() && needs.e2e.result == 'failure'", red), true);
  assert.equal(holds("needs.e2e.result == 'failure'", { ...red, success: true, failure: false }), true);
});

test("ALG: de nabootsing geeft een fout bij een onbekende functie, waarde of teken", () => {
  assert.throws(() => evaluate("hashFiles('x')", BASE));
  assert.throws(() => evaluate("github.onbekend == 'x'", BASE));
  assert.throws(() => evaluate("always() && github.ref ~ 'x'", BASE));
  assert.throws(() => evaluate("always() &&", BASE));
});

// --- De workflow lezen -----------------------------------------------------------------

interface StepInfo {
  id?: string;
  condition?: string;
  run?: string;
  uses?: string;
  env?: Record<string, string>;
}

interface JobInfo {
  needs: string[];
  condition?: string;
  concurrency: Record<string, string>;
  steps: StepInfo[];
}

const unquote = (value: string): string => /^(["'])(.*)\1$/.exec(value)?.[2] ?? value;

/** Leest alleen wat deze tests nodig hebben: needs, if, concurrency en per stap id, if, run, uses en env. */
function readWorkflow(text: string): { concurrency: Record<string, string>; jobs: Record<string, JobInfo> } {
  const lines = text.split("\n").filter((line) => line.trim() !== "" && !line.trim().startsWith("#"));
  const indentOf = (line: string): number => line.length - line.trimStart().length;
  const section = (from: number, indent: number): string[] => {
    const out: string[] = [];
    for (const line of lines.slice(from + 1)) {
      if (indentOf(line) <= indent) break;
      out.push(line);
    }
    return out;
  };
  const map = (block: string[], indent: number): Record<string, string> => {
    const result: Record<string, string> = {};
    for (const line of block.filter((entry) => indentOf(entry) === indent)) {
      const match = /^([A-Za-z0-9_-]+):\s+(.*)$/.exec(line.trim());
      if (match) result[match[1]!] = unquote(match[2]!.trim());
    }
    return result;
  };

  const top = lines.indexOf("concurrency:");
  const concurrency = top === -1 ? {} : map(section(top, 0), 2);
  const start = lines.indexOf("jobs:");
  assert.notEqual(start, -1, "geen sectie jobs:");
  const jobsBlock = section(start, 0);
  const jobs: Record<string, JobInfo> = {};

  for (const line of jobsBlock) {
    if (indentOf(line) !== 2) continue;
    const block = section(lines.indexOf(line, start), 2);
    const fields = map(block, 4);
    const needsText = fields.needs;
    const needsBlock = block.findIndex((entry) => entry.trim() === "needs:");
    const needs =
      needsText !== undefined
        ? needsText.replace(/^\[|\]$/g, "").split(",").map((item) => unquote(item.trim())).filter((item) => item !== "")
        : needsBlock === -1
          ? []
          : section(lines.indexOf(line, start) + needsBlock + 1, 4).map((entry) => unquote(entry.trim().replace(/^- /, "")));
    const concurrencyAt = block.findIndex((entry) => entry.trim() === "concurrency:" && indentOf(entry) === 4);
    const stepsAt = block.findIndex((entry) => entry.trim() === "steps:" && indentOf(entry) === 4);
    const steps: StepInfo[] = [];
    if (stepsAt !== -1) {
      let current: string[] | undefined;
      const flush = (): void => {
        if (!current) return;
        const info: StepInfo = {};
        for (const entry of current) {
          const match = /^(?:- )?(id|if|run|uses):\s+(.*)$/.exec(entry.trim());
          if (match?.[1] === "id") info.id = unquote(match[2]!);
          if (match?.[1] === "if") info.condition = unquote(match[2]!);
          if (match?.[1] === "run") info.run = match[2];
          if (match?.[1] === "uses") info.uses = match[2]!.replace(/@.*$/, "");
        }
        const envAt = current.findIndex((entry) => entry.trim() === "env:" && indentOf(entry) === 8);
        if (envAt !== -1) {
          const after = current.slice(envAt + 1);
          const end = after.findIndex((entry) => indentOf(entry) <= 8);
          info.env = map(end === -1 ? after : after.slice(0, end), 10);
        }
        steps.push(info);
      };
      for (const entry of section(lines.indexOf(line, start) + stepsAt + 1, 4)) {
        if (indentOf(entry) === 6 && entry.trim().startsWith("- ")) {
          flush();
          current = [entry];
        } else current?.push(entry);
      }
      flush();
    }
    jobs[line.trim().replace(/:$/, "")] = {
      needs,
      condition: fields.if,
      concurrency: concurrencyAt === -1 ? {} : map(section(lines.indexOf(line, start) + concurrencyAt + 1, 4), 6),
      steps,
    };
  }
  return { concurrency, jobs };
}

const WORKFLOW = readWorkflow(readFileSync(new URL("../.github/workflows/pipeline.yml", import.meta.url), "utf8"));
const JOBS = WORKFLOW.jobs;

test("ALG: de workflow-lezer vindt de jobs, hun needs, voorwaarden en concurrency", () => {
  const sample = readWorkflow(
    [
      "concurrency:",
      `  group: g-\${{ github.run_id }}`,
      "  cancel-in-progress: false",
      "jobs:",
      "  a:",
      "    runs-on: x",
      "    steps:",
      "      - run: echo a",
      "  b:",
      "    needs: [a]",
      "    if: failure() && needs.a.result == 'failure'",
      "    concurrency:",
      "      group: vast",
      "      queue: max",
      "    steps:",
      "      - id: eerste",
      "        run: echo b",
      "      - run: echo c",
      "        env:",
      "          X: a b",
      "        if: steps.eerste.outputs.x == 'y'",
      "  c:",
      "    needs:",
      "      - a",
      "      - b",
      "    steps:",
      "      - uses: u",
    ].join("\n"),
  );
  assert.deepEqual(sample.concurrency, { group: `g-\${{ github.run_id }}`, "cancel-in-progress": "false" });
  assert.deepEqual(Object.keys(sample.jobs), ["a", "b", "c"]);
  assert.deepEqual(sample.jobs.b?.needs, ["a"]);
  assert.deepEqual(sample.jobs.c?.needs, ["a", "b"]);
  assert.equal(sample.jobs.b?.condition, "failure() && needs.a.result == 'failure'");
  assert.deepEqual(sample.jobs.b?.concurrency, { group: "vast", queue: "max" });
  assert.deepEqual(sample.jobs.a?.concurrency, {});
  assert.deepEqual(sample.jobs.b?.steps.map((step) => step.id), ["eerste", undefined]);
  assert.equal(sample.jobs.b?.steps[1]?.condition, "steps.eerste.outputs.x == 'y'");
  assert.equal(sample.jobs.b?.steps[0]?.run, "echo b");
  assert.deepEqual(sample.jobs.b?.steps.map((step) => step.env), [undefined, { X: "a b" }]);
});

test("ALG: de pipeline heeft de jobs die de tests verwachten, en hun needs vormen geen kring", () => {
  assert.deepEqual(Object.keys(JOBS).sort(), [
    "daily-gate",
    "deploy-preview",
    "deploy-production",
    "e2e",
    "e2e-issue",
    "e2e-rooktest",
    "e2e-shard",
    "explore",
    "explore-issue",
    "production-check-issue",
    "property",
    "property-report",
    "quality",
    "schedule-issue",
    "static",
  ]);
  simulate("push", {}); // een kring in needs laat dit vastlopen
});

// --- Een run van de pipeline nabootsen -----------------------------------------------------

type Result = "success" | "failure" | "cancelled" | "skipped";

interface Run {
  readonly event: string;
  readonly ref: string;
  readonly runId: string;
  /**
   * De waarde van de repo-variabele VERCEL_ENABLED, de schakelaar voor Vercel (besluit V83);
   * een lege tekst als de variabele niet bestaat.
   */
  readonly vercel: string;
}

/*
 * De runs hieronder hebben de schakelaar voor Vercel aan, zoals de pipeline was vóór V83: zo
 * blijven de tests van de preview-deploy, de rooktest en de verkenning gelden. `off(run)` is
 * dezelfde run met de schakelaar uit, de standaard van de repo.
 */
const MAIN: Run = { event: "push", ref: "refs/heads/main", runId: "1001", vercel: "true" };
const PULL: Run = { event: "pull_request", ref: "refs/pull/7/merge", runId: "1002", vercel: "true" };
/** De geplande run (V80): GitHub start hem op de standaardbranch, main. */
const SCHEDULE: Run = { event: "schedule", ref: "refs/heads/main", runId: "1003", vercel: "true" };
/** Een handmatige start op main (V80). */
const DISPATCH: Run = { event: "workflow_dispatch", ref: "refs/heads/main", runId: "1004", vercel: "true" };
/** Een handmatige start op een andere branch (V80): die deployt niet naar productie en maakt geen issue. */
const DISPATCH_BRANCH: Run = { event: "workflow_dispatch", ref: "refs/heads/feature/x", runId: "1005", vercel: "true" };

/** Dezelfde run met de schakelaar voor Vercel uit: de variabele ontbreekt, of heeft een andere waarde dan `true`, in welke hoofdletters ook (V83). */
const off = (run: Run, vercel = ""): Run => ({ ...run, vercel });

function githubLookup(run: Run): Record<string, string> {
  return { "github.event_name": run.event, "github.ref": run.ref, "github.run_id": run.runId, "vars.VERCEL_ENABLED": run.vercel };
}

/**
 * De uitkomst van de job e2e, die alleen de uitkomst van de shards van de volledige suite (e2e-shard)
 * doorgeeft (V82). Zijn stappen draaien hier echt, in bash met `-e` zoals op een runner, met het
 * env uit de workflow. Zo bewijzen de tests hieronder wat een rode shard doet, niet hoe de
 * controle is opgeschreven.
 */
const suiteResults = new Map<string, Result>();
function suiteResult(context: Context): Result {
  const key = context.lookup["needs.e2e-shard.result"] ?? "";
  let result = suiteResults.get(key);
  if (result === undefined) {
    result = "success";
    for (const { run, env = {}, condition } of JOBS.e2e!.steps) {
      assert.ok(run !== undefined && condition === undefined, "de job e2e heeft een stap die geen gewone run-stap is");
      const values = Object.fromEntries(Object.entries(env).map(([name, value]) => [name, template(value, context)]));
      const { status, error } = spawnSync("bash", ["-e", "-c", template(run, context)], { env: { PATH: process.env.PATH, ...values } });
      assert.equal(error, undefined);
      if (status !== 0) {
        result = "failure";
        break;
      }
    }
    suiteResults.set(key, result);
  }
  return result;
}

/**
 * Laat een run draaien. `outcomes` zegt hoe een job afloopt als hij draait (standaard
 * geslaagd; de job e2e volgt uit e2e-shard). Een run die is geannuleerd, annuleert ook zijn lopende job. `outputs` zijn de
 * outputs van jobs, zoals `{ "needs.explore.outputs.failed": "true" }`; een output die er niet
 * staat, of van een job die is overgeslagen, is leeg.
 */
function simulate(
  kind: "push" | "pull" | Run,
  outcomes: Partial<Record<string, "failure" | "cancelled" | "skipped">>,
  cancelledRun = false,
  outputs: Record<string, string> = {},
): Record<string, Result> {
  const run = kind === "push" ? MAIN : kind === "pull" ? PULL : kind;
  const results: Record<string, Result> = {};
  const ancestors = (name: string): string[] => JOBS[name]!.needs.flatMap((need) => [need, ...ancestors(need)]);
  let progress = true;
  while (progress) {
    progress = false;
    for (const [name, found] of Object.entries(JOBS)) {
      if (results[name] !== undefined || !found.needs.every((need) => results[need] !== undefined)) continue;
      progress = true;
      const lookup = { ...githubLookup(run), ...outputs };
      for (const need of found.needs) {
        lookup[`needs.${need}.result`] = results[need]!;
        // Een job die niet draaide, heeft geen outputs.
        if (results[need] === "skipped") for (const key of Object.keys(lookup)) if (key.startsWith(`needs.${need}.outputs.`)) delete lookup[key];
      }
      const context: Context = {
        lookup,
        success: found.needs.every((need) => results[need] === "success"),
        failure: ancestors(name).some((ancestor) => results[ancestor] === "failure"),
        cancelled: cancelledRun,
      };
      const runs = found.condition === undefined ? holds("success()", context) : holds(found.condition, context);
      results[name] = runs ? (outcomes[name] ?? (name === "e2e" ? suiteResult(context) : "success")) : "skipped";
    }
  }
  assert.equal(Object.keys(results).length, Object.keys(JOBS).length, "needs vormen een kring of verwijzen naar een onbekende job");
  return results;
}

/** De jobs van de property-test (story 6e): ze wachten op geen andere job en draaien dus bij elke run. */
const PROPERTY = ["property", "property-report"];

const ran = (results: Record<string, Result>): string[] =>
  Object.entries(results).filter(([, result]) => result !== "skipped").map(([name]) => name).sort();

/** Alle jobs die bij een push naar main met alles groen draaien, behalve de issue-jobs. */
const MAIN_GREEN = ["daily-gate", "deploy-preview", "deploy-production", "e2e", "e2e-rooktest", "e2e-shard", "explore", "property", "property-report", "quality", "static"];
/** Alle jobs die bij een pull request met alles groen draaien. */
const PULL_GREEN = ["daily-gate", "deploy-preview", "e2e", "e2e-rooktest", "e2e-shard", ...PROPERTY, "quality", "static"];
const without = (list: string[], ...names: string[]): string[] => list.filter((name) => !names.includes(name));

test("UI-BUILD: bij een push naar main met alles groen: preview, volledige suite, rooktest en daarna productie, zonder issue (V70, V82)", () => {
  const results = simulate("push", {});
  assert.deepEqual(ran(results), MAIN_GREEN);
  assert.equal(results["e2e-issue"], "skipped");
});

test("V82: bij een push naar main met een rode volledige suite en een groene rooktest: geen productie, wel precies één issue-job (V70)", () => {
  const results = simulate("push", { "e2e-shard": "failure" });
  assert.deepEqual(ran(results), [...without(MAIN_GREEN, "deploy-production"), "e2e-issue"].sort());
  assert.equal(results["e2e-rooktest"], "success");
  assert.equal(results["deploy-production"], "skipped");
});

test("V82: bij een push naar main met een rode rooktest en een groene volledige suite: geen productie, wel precies één issue-job (V70)", () => {
  const results = simulate("push", { "e2e-rooktest": "failure" });
  assert.deepEqual(ran(results), [...without(MAIN_GREEN, "deploy-production"), "e2e-issue"].sort());
  assert.equal(results.e2e, "success");
  assert.equal(results["deploy-production"], "skipped");
});

test("V82: bij een push naar main met beide E2E-delen rood: geen productie en één issue-job, niet twee (V70)", () => {
  const results = simulate("push", { "e2e-shard": "failure", "e2e-rooktest": "failure" });
  assert.equal(results["e2e-issue"], "success");
  assert.equal(results["deploy-production"], "skipped");
  // Alleen de job e2e-issue maakt het issue "E2E faalt op main: …"; hij draait één keer per run.
  assert.equal(Object.keys(JOBS).filter((name) => JOBS[name]!.steps.some((step) => /e2e-issue\.sh/.test(step.run ?? ""))).length, 1);
});

test("V82: bij een push naar main met een rode preview-deploy: de volledige suite draait wel, de rooktest niet, geen productie en geen issue (V70)", () => {
  const results = simulate("push", { "deploy-preview": "failure" });
  assert.deepEqual(ran(results), ["daily-gate", "deploy-preview", "e2e", "e2e-shard", "property", "property-report", "quality", "static"]);
  assert.equal(results.e2e, "success");
  assert.equal(results["e2e-rooktest"], "skipped");
  assert.equal(results["deploy-production"], "skipped");
  assert.equal(results["e2e-issue"], "skipped");
});

test("V82: bij een push naar main met een rode preview-deploy en een rode volledige suite: wel een issue, want de suite zelf faalde (V70)", () => {
  const results = simulate("push", { "deploy-preview": "failure", "e2e-shard": "failure" });
  assert.equal(results["e2e-rooktest"], "skipped");
  assert.equal(results["e2e-issue"], "success");
  assert.equal(results["deploy-production"], "skipped");
});

test("UI-BUILD: bij een push naar main waar quality of static rood is: geen preview, geen rooktest, geen productie en geen issue; de volledige suite draait wel (V70, V82)", () => {
  for (const red of ["quality", "static"]) {
    const results = simulate("push", { [red]: "failure" });
    assert.deepEqual(ran(results), ["daily-gate", "e2e", "e2e-shard", "property", "property-report", "quality", "static"], red);
    assert.equal(results["e2e-issue"], "skipped", red);
  }
});

test("UI-BUILD: bij een push naar main waar een E2E-deel is geannuleerd: geen productie en geen issue (V70, V82)", () => {
  for (const name of ["e2e-shard", "e2e-rooktest"]) {
    const results = simulate("push", { [name]: "cancelled" }, true);
    // De job e2e, die op de shards wacht, draait in een geannuleerde run niet meer.
    assert.deepEqual(ran(results), without(MAIN_GREEN, "deploy-production", "e2e"), name);
    assert.equal(results["deploy-production"], "skipped", name);
    assert.equal(results["e2e-issue"], "skipped", name);
  }
});

test("UI-BUILD: bij een pull request draaien de volledige suite, de preview en de rooktest, en nooit productie of een issue (V70, V82)", () => {
  assert.deepEqual(ran(simulate("pull", {})), [...PULL_GREEN].sort());
  // Ook niet met een rode volledige suite, een rode rooktest, beide, of een rode preview-deploy.
  for (const outcome of [{ "e2e-shard": "failure" as const }, { "e2e-rooktest": "failure" as const }, { "e2e-shard": "failure" as const, "e2e-rooktest": "failure" as const }]) {
    const results = simulate("pull", outcome);
    assert.deepEqual(ran(results), [...PULL_GREEN].sort(), JSON.stringify(outcome));
    assert.equal(results["e2e-issue"], "skipped");
    assert.equal(results["deploy-production"], "skipped");
  }
  assert.deepEqual(ran(simulate("pull", { "deploy-preview": "failure" })), without(PULL_GREEN, "e2e-rooktest").sort());
});

// --- De volledige suite op twee machines (besluit V82) -------------------------------------------

test("V82: de job e2e is alleen groen als alle shards van de volledige suite geslaagd zijn; na een rode, geannuleerde of overgeslagen shard is hij zelf rood, niet overgeslagen, bij elke soort run", () => {
  for (const run of [MAIN, PULL, SCHEDULE, DISPATCH, DISPATCH_BRANCH].flatMap((entry) => [entry, off(entry)])) {
    assert.equal(simulate(run, {}).e2e, "success", run.event);
    for (const outcome of ["failure", "cancelled", "skipped"] as const) {
      const results = simulate(run, { "e2e-shard": outcome });
      assert.equal(results["e2e-shard"], outcome);
      assert.equal(results.e2e, "failure", `${run.event}: shard ${outcome}`);
      assert.equal(results["deploy-production"], "skipped", `${run.event}: shard ${outcome}`);
    }
  }
});

test("V82: de job e2e is rood bij elke uitkomst van de shards die niet precies success is, ook een lege of onbekende", () => {
  const outcome = (value: string): Result => suiteResult({ ...BASE, lookup: { "needs.e2e-shard.result": value } });
  assert.equal(outcome("success"), "success");
  for (const value of ["", "failure", "cancelled", "skipped", "timed_out", "Success", "success failure", "*"]) assert.equal(outcome(value), "failure", `"${value}"`);
});

test("V70: een rode of door zijn tijdslimiet geannuleerde shard geeft bij een push naar main precies één issue, dat van de E2E, en bij de geplande run precies dat van V80", () => {
  const issues = (results: Record<string, Result>): string[] => Object.keys(results).filter((name) => name.endsWith("-issue") && results[name] !== "skipped");
  for (const vercel of ["true", ""]) {
    for (const outcome of ["failure", "cancelled"] as const) {
      assert.deepEqual(issues(simulate(off(MAIN, vercel), { "e2e-shard": outcome })), ["e2e-issue"], outcome);
      for (const run of [SCHEDULE, DISPATCH]) assert.deepEqual(issues(simulate(off(run, vercel), { "e2e-shard": outcome })), ["schedule-issue"], `${run.event}: ${outcome}`);
      for (const run of [PULL, DISPATCH_BRANCH]) assert.deepEqual(issues(simulate(off(run, vercel), { "e2e-shard": outcome })), [], `${run.event}: ${outcome}`);
    }
  }
});

test("V80: een geannuleerde run geeft geen issue en geen productie, ook niet als er al een shard rood was: de job e2e draait dan niet en is dus niet rood (V70)", () => {
  // De nabootsing noemt een job die in een geannuleerde run niet draait overgeslagen; GitHub meldt een
  // wachtende job dan als geannuleerd. In beide gevallen is hij niet geslaagd en niet mislukt.
  for (const run of [MAIN, PULL, SCHEDULE, DISPATCH].flatMap((entry) => [entry, off(entry)])) {
    for (const outcome of ["failure", "cancelled"] as const) {
      const results = simulate(run, { "e2e-shard": outcome }, true);
      assert.equal(results.e2e, "skipped", `${run.event}: ${outcome}`);
      assert.equal(results["deploy-production"], "skipped", `${run.event}: ${outcome}`);
      for (const name of Object.keys(JOBS).filter((other) => other.endsWith("-issue"))) assert.equal(results[name], "skipped", `${run.event}: ${outcome}: ${name}`);
    }
  }
});

// --- De exploratieve E2E (spec §7, besluit V75) ----------------------------------------------

const EXPLORE_FAILED = { "needs.explore.outputs.failed": "true", "needs.explore.outputs.goals": "1" };

test("ALG: bij een push naar main draait de verkenning na de preview-deploy, naast de E2E; zonder bevinding geen issue (V75)", () => {
  const results = simulate("push", {}, false, { "needs.explore.outputs.failed": "false" });
  assert.equal(results.explore, "success");
  assert.equal(results["explore-issue"], "skipped");
  assert.equal(results["deploy-production"], "success");
});

test("ALG: een verkenning die een doel niet haalt, maakt een issue en houdt de productie-deploy niet tegen (V75)", () => {
  // Met continue-on-error meldt GitHub de job als geslaagd of als mislukt; in beide gevallen het issue en productie.
  for (const outcome of [{}, { explore: "failure" as const }]) {
    const results = simulate("push", outcome, false, EXPLORE_FAILED);
    assert.equal(results["explore-issue"], "success", JSON.stringify(outcome));
    assert.equal(results["deploy-production"], "success", JSON.stringify(outcome));
    assert.equal(results["e2e-issue"], "skipped", JSON.stringify(outcome));
  }
});

test("ALG: een rode volledige suite of rooktest houdt de verkenning niet tegen, en de verkenning maakt geen E2E-issue (V75, V82)", () => {
  for (const red of ["e2e-shard", "e2e-rooktest"]) {
    const results = simulate("push", { [red]: "failure" }, false, EXPLORE_FAILED);
    assert.equal(results.explore, "success", red);
    assert.equal(results["explore-issue"], "success", red);
    assert.equal(results["deploy-production"], "skipped", red);
  }
  // De verkenning wacht niet op de E2E-tests.
  assert.deepEqual(JOBS.explore?.needs, ["deploy-preview"]);
});

test("ALG: zonder groene preview-deploy geen verkenning en geen issue daarover (V75)", () => {
  for (const red of ["deploy-preview", "quality", "daily-gate"]) {
    const results = simulate("push", { [red]: "failure" }, false, {});
    assert.equal(results.explore, "skipped", red);
    assert.equal(results["explore-issue"], "skipped", red);
  }
});

test("ALG: bij een geannuleerde run geen issue over de verkenning (V75)", () => {
  const results = simulate("push", { explore: "cancelled" }, true, EXPLORE_FAILED);
  assert.equal(results["explore-issue"], "skipped");
});

test("ALG: bij een pull request draait de verkenning nooit, en komt er geen issue over (V75)", () => {
  for (const outcome of [{}, { "e2e-shard": "failure" as const }, { "e2e-rooktest": "failure" as const }]) {
    const results = simulate("pull", outcome, false, EXPLORE_FAILED);
    assert.equal(results.explore, "skipped");
    assert.equal(results["explore-issue"], "skipped");
  }
});

// --- De property-test (spec §7, rij "Property-based"; story 6e) -------------------------------

test("ALG: bij een push naar main met een rode property-test: geen rapport en geen productie, wel de preview en de E2E, en geen issue (story 6e)", () => {
  const results = simulate("push", { property: "failure" });
  assert.deepEqual(ran(results), ["daily-gate", "deploy-preview", "e2e", "e2e-rooktest", "e2e-shard", "explore", "property", "quality", "static"]);
  assert.equal(results["deploy-preview"], "success");
  assert.equal(results.e2e, "success");
  assert.equal(results["property-report"], "skipped");
  assert.equal(results["deploy-production"], "skipped");
  assert.equal(results["e2e-issue"], "skipped");
});

test("ALG: bij een push naar main met een rood rapport van de property-test: geen productie en geen issue (story 6e)", () => {
  const results = simulate("push", { "property-report": "failure" });
  assert.deepEqual(ran(results), ["daily-gate", "deploy-preview", "e2e", "e2e-rooktest", "e2e-shard", "explore", "property", "property-report", "quality", "static"]);
  assert.equal(results["deploy-production"], "skipped");
  assert.equal(results["e2e-issue"], "skipped");
});

test("ALG: bij een push naar main met een geannuleerde property-test: geen productie (story 6e)", () => {
  const results = simulate("push", { property: "cancelled" }, true);
  assert.equal(results["property-report"], "skipped");
  assert.equal(results["deploy-production"], "skipped");
});

test("ALG: bij een pull request draait de property-test met zijn rapport, ook als quality, static, de preview-deploy of de E2E rood is (story 6e)", () => {
  for (const red of ["quality", "static", "deploy-preview", "e2e-shard", "e2e-rooktest"]) {
    const results = simulate("pull", { [red]: "failure" });
    assert.equal(results.property, "success", red);
    assert.equal(results["property-report"], "success", red);
  }
  // Een rode property-test houdt de preview-deploy en de E2E bij een PR niet tegen.
  const results = simulate("pull", { property: "failure" });
  assert.deepEqual(ran(results), ["daily-gate", "deploy-preview", "e2e", "e2e-rooktest", "e2e-shard", "property", "quality", "static"]);
  assert.equal(results.property, "failure");
});

// --- De poort voor de puzzels van de dag (spec §7, rij "Pipeline-poort"; story 6f) ------------

test("ALG: geen deploy zonder groene poort: bij een rode daily-gate geen preview, geen rooktest, geen productie en geen issue, bij een pull request en bij een push naar main; de volledige suite draait wel (§7 Pipeline-poort, story 6f, V82)", () => {
  for (const kind of ["pull", "push"] as const) {
    const results = simulate(kind, { "daily-gate": "failure" });
    assert.deepEqual(ran(results), ["daily-gate", "e2e", "e2e-shard", ...PROPERTY, "quality", "static"], kind);
    assert.equal(results["daily-gate"], "failure", kind);
    for (const name of ["deploy-preview", "e2e-rooktest", "deploy-production", "e2e-issue"]) assert.equal(results[name], "skipped", `${kind}: ${name}`);
  }
});

test("ALG: ook een geannuleerde poort houdt beide deploys tegen (§7 Pipeline-poort, story 6f)", () => {
  const results = simulate("push", { "daily-gate": "cancelled" }, true);
  for (const name of ["deploy-preview", "e2e-rooktest", "deploy-production", "e2e-issue"]) assert.equal(results[name], "skipped", name);
});

test("ALG: de poort draait bij elke run, ook als quality, static, de property-test of zijn rapport rood is (§7 Pipeline-poort, story 6f)", () => {
  for (const kind of ["pull", "push"] as const) {
    for (const red of ["quality", "static", "property", "property-report"]) {
      assert.equal(simulate(kind, { [red]: "failure" })["daily-gate"], "success", `${kind}: ${red}`);
    }
  }
});

test("ALG: de productie-deploy wacht zelf op de poort, niet alleen via de preview-deploy en de E2E (§7 Pipeline-poort, story 6f)", () => {
  assert.ok(JOBS["deploy-production"]?.needs.includes("daily-gate"));
  assert.ok(JOBS["deploy-preview"]?.needs.includes("daily-gate"));
  assert.deepEqual(JOBS["daily-gate"]?.needs, []);
  assert.equal(JOBS["daily-gate"]?.condition, undefined);
});

// --- De stappen van deploy-production -------------------------------------------------------

/**
 * Welke stappen van een job draaien als de stap waarvoor `failing` waar is faalt, met de gegeven
 * outputs van stappen. Elke stap krijgt `steps.<id>.outcome`: `success`, `failure` of `skipped`.
 */
function runSteps(job: string, outputs: Record<string, string>, failing: (step: StepInfo) => boolean = () => false): { ran: StepInfo[]; failed: boolean } {
  const lookup: Record<string, string> = {};
  for (const [key, value] of Object.entries(outputs)) lookup[`steps.${key}`] = value;
  const done: StepInfo[] = [];
  let failed = false;
  for (const step of JOBS[job]!.steps) {
    const context: Context = { lookup, success: !failed, failure: failed, cancelled: false };
    const runs = step.condition === undefined ? holds("success()", context) : holds(step.condition, context);
    if (step.id !== undefined) lookup[`steps.${step.id}.outcome`] = !runs ? "skipped" : failing(step) ? "failure" : "success";
    if (!runs) continue;
    done.push(step);
    if (failing(step)) failed = true;
  }
  return { ran: done, failed };
}

const step = (what: string) => (info: StepInfo): boolean => info.run === what || info.uses === what || info.id === what;
/** De stappen die bouwen, naar GitHub Pages deployen of productie controleren (V83). */
const BUILD = "npm run build";
const SITE_CHECK = "bash .github/scripts/production-site-check.sh public";
const UPLOAD = "actions/upload-pages-artifact";
const DEPLOY = "actions/deploy-pages";
const CHECK = "npm run test:e2e:productie";
const VERDICT = `echo "check_failed=true" >> "$GITHUB_OUTPUT"`;
const PRODUCTION_WORK = [BUILD, SITE_CHECK, UPLOAD, DEPLOY, CHECK];
const did = (steps: StepInfo[]): string[] => steps.map((info) => info.run ?? info.uses ?? "?").filter((what) => [...PRODUCTION_WORK, VERDICT].includes(what));

test("ALG: deploy-production bouwt, controleert de site, deployt naar GitHub Pages en draait daarna de productiecontrole als zijn commit de laatste van main is (V70, V83)", () => {
  const { ran: steps, failed } = runSteps("deploy-production", { "head.outputs.latest": "true" });
  assert.equal(failed, false);
  assert.deepEqual(did(steps), PRODUCTION_WORK);
  assert.equal(steps.length, JOBS["deploy-production"]!.steps.length - 1, "een stap is overgeslagen, of de melding van een rode controle draait");
});

test("ALG: deploy-production slaat de build, de upload, de deploy en de productiecontrole over en slaagt als zijn commit niet meer de laatste van main is (V70, V83)", () => {
  const { ran: steps, failed } = runSteps("deploy-production", { "head.outputs.latest": "false" });
  assert.equal(failed, false, "de job is rood");
  assert.deepEqual(did(steps), []);
  assert.ok(steps.some((info) => info.id === "head"), "de controle zelf draait niet");
});

test("ALG: deploy-production deployt niet als de controle van main zelf mislukt of niets meldt: de job is dan rood of doet niets (V70)", () => {
  const red = runSteps("deploy-production", {}, step("head"));
  assert.equal(red.failed, true);
  assert.deepEqual(did(red.ran), []);
  assert.deepEqual(did(runSteps("deploy-production", {}).ran), []);
});

test("G-4: een mislukte build of een site met testpuzzels of oplossing houdt de upload en de deploy tegen, en dan draait geen productiecontrole (UI-PREVIEW, V83)", () => {
  for (const red of [BUILD, SITE_CHECK]) {
    const { ran: steps, failed } = runSteps("deploy-production", { "head.outputs.latest": "true" }, step(red));
    assert.equal(failed, true, red);
    assert.deepEqual(did(steps), PRODUCTION_WORK.slice(0, PRODUCTION_WORK.indexOf(red) + 1), red);
  }
});

test("V83: een mislukte upload of deploy naar GitHub Pages is een rode job zonder productiecontrole en zonder melding dat de controle faalde", () => {
  for (const red of [UPLOAD, DEPLOY]) {
    const { ran: steps, failed } = runSteps("deploy-production", { "head.outputs.latest": "true" }, step(red));
    assert.equal(failed, true, red);
    assert.ok(!did(steps).includes(CHECK) && !did(steps).includes(VERDICT), red);
  }
});

test("V83: een rode productiecontrole maakt de job rood en meldt check_failed, nadat de deploy al gebeurd is", () => {
  const { ran: steps, failed } = runSteps("deploy-production", { "head.outputs.latest": "true" }, step(CHECK));
  assert.equal(failed, true);
  assert.deepEqual(did(steps), [...PRODUCTION_WORK, VERDICT]);
});

// --- Concurrency (V70) -----------------------------------------------------------------------

/** Vult elke `${{ ... }}` in een tekst in. */
function template(text: string, context: Context): string {
  return text.replace(/\$\{\{([\s\S]*?)\}\}/g, (_, expression: string) => String(evaluate(`always() && (${expression})`, context)));
}

function concurrencyOf(run: Run): { group: string; cancel: boolean } {
  const context: Context = { lookup: githubLookup(run), success: true, failure: false, cancelled: false };
  const group = WORKFLOW.concurrency.group;
  const cancel = WORKFLOW.concurrency["cancel-in-progress"];
  assert.ok(group !== undefined && cancel !== undefined, "de workflow heeft geen concurrency met group en cancel-in-progress");
  return { group: template(group, context), cancel: template(cancel, context) === "true" };
}

test("ALG: bij een pull request delen twee runs van dezelfde PR een groep en annuleert de nieuwere de oudere (V70)", () => {
  const first = concurrencyOf({ ...PULL, runId: "2001" });
  const second = concurrencyOf({ ...PULL, runId: "2002" });
  assert.equal(first.group, second.group);
  assert.equal(second.cancel, true);
  // Een andere PR is een andere groep: die annuleert deze run niet.
  assert.notEqual(first.group, concurrencyOf({ ...PULL, ref: "refs/pull/8/merge", runId: "2003" }).group);
});

test("ALG: op main krijgt elke run een eigen groep en wordt er geen run geannuleerd, ook niet door een PR (V70)", () => {
  const groups = ["3001", "3002", "3003"].map((runId) => concurrencyOf({ ...MAIN, runId }));
  assert.equal(new Set(groups.map((entry) => entry.group)).size, 3, "twee runs op main delen een groep: een wachtende run wordt geannuleerd");
  for (const entry of groups) assert.equal(entry.cancel, false);
  // De groep van een PR is nooit de groep van een run op main.
  const pull = concurrencyOf(PULL).group;
  for (const entry of groups) assert.notEqual(entry.group, pull);
});

test("ALG: elke productie-deploy deelt dezelfde groep, wordt nooit geannuleerd en laat alle wachtende deploys staan (V70)", () => {
  const concurrency = JOBS["deploy-production"]!.concurrency;
  assert.ok(concurrency.group !== undefined && !concurrency.group.includes("$"), "de groep van de productie-deploy hangt van de run af");
  // `queue: max` bewaart elke wachtende deploy; zonder die regel vervangt GitHub een wachtende deploy door een nieuwere. cancel-in-progress zou de lopende deploy afbreken.
  assert.equal(concurrency.queue, "max");
  assert.equal(concurrency["cancel-in-progress"], undefined);
  for (const [name, found] of Object.entries(JOBS)) {
    if (name !== "deploy-production") assert.deepEqual(found.concurrency, {}, name);
  }
});

// --- De geplande run en de handmatige start (spec §7, rij "Geplande run"; besluit V80) ----------

/** De geplande run en de handmatige start op main: die gedragen zich hetzelfde (V80). */
const SCHEDULED: ReadonlyArray<readonly [string, Run]> = [
  ["geplande run", SCHEDULE],
  ["handmatige start op main", DISPATCH],
];

/**
 * Elke job die bij de geplande run rood kan zijn (V80): alle jobs van de workflow behalve de
 * verkenning en de issue-jobs. Afgeleid van de workflow, zodat een nieuwe job vanzelf meedoet.
 */
const SCHEDULED_JOBS = Object.keys(JOBS).filter((name) => name !== "explore" && !name.endsWith("-issue"));

/** De twee delen van de E2E (V82): de volledige suite en de rooktest. */
const E2E_PARTS = ["e2e-shard", "e2e-rooktest"];

test("V80: de jobs van de geplande run zijn alle jobs behalve de verkenning en de issue-jobs, ook beide E2E-delen (V82)", () => {
  for (const name of [...E2E_PARTS, "deploy-preview", "deploy-production", "quality", "static", "daily-gate", "property", "property-report"]) {
    assert.ok(SCHEDULED_JOBS.includes(name), name);
  }
  for (const name of ["explore", "explore-issue", "e2e-issue", "schedule-issue", "production-check-issue"]) assert.ok(!SCHEDULED_JOBS.includes(name), name);
});

/** De jobs die alleen bij een push naar main iets doen (V70, V75, V83). */
const PUSH_ONLY = ["e2e-issue", "explore", "explore-issue", "production-check-issue"];

for (const [what, run] of SCHEDULED) {
  test(`UI-DAILY: bij een ${what} met alles groen: dezelfde jobs als bij een push, met productie, zonder verkenning en zonder issue (V70, V80)`, () => {
    const results = simulate(run, {});
    assert.deepEqual(ran(results), ["daily-gate", "deploy-preview", "deploy-production", "e2e", "e2e-rooktest", "e2e-shard", "property", "property-report", "quality", "static"]);
    assert.deepEqual(ran(results), [...SCHEDULED_JOBS].sort());
    for (const name of SCHEDULED_JOBS) assert.equal(results[name], "success", name);
    for (const name of [...PUSH_ONLY, "schedule-issue"]) assert.equal(results[name], "skipped", name);
  });

  test(`V80: bij een ${what} met een rode volledige suite, een rode rooktest of allebei: geen productie, wel precies één issue-job, en niet die van V70 (V82)`, () => {
    for (const outcomes of [{ "e2e-shard": "failure" as const }, { "e2e-rooktest": "failure" as const }, { "e2e-shard": "failure" as const, "e2e-rooktest": "failure" as const }]) {
      const results = simulate(run, outcomes);
      const label = JSON.stringify(outcomes);
      assert.equal(results["deploy-production"], "skipped", label);
      assert.equal(results["schedule-issue"], "success", label);
      assert.equal(results["e2e-issue"], "skipped", label);
      assert.equal(Object.entries(results).filter(([name, result]) => name.endsWith("-issue") && result !== "skipped").length, 1, label);
    }
  });

  test(`V82: bij een ${what} wacht productie op beide E2E-delen: is er één rood of geannuleerd, dan geen productie (V70, V80)`, () => {
    for (const part of E2E_PARTS) {
      assert.equal(simulate(run, { [part]: "failure" })["deploy-production"], "skipped", `${part} rood`);
      assert.equal(simulate(run, { [part]: "cancelled" }, true)["deploy-production"], "skipped", `${part} geannuleerd`);
    }
  });

  test(`V80: bij een ${what} met een rode poort: geen preview, geen rooktest en geen productie, wel een issue; de volledige suite draait wel (§7 Pipeline-poort, UI-DAILY, V82)`, () => {
    const results = simulate(run, { "daily-gate": "failure" });
    for (const name of ["deploy-preview", "e2e-rooktest", "deploy-production"]) assert.equal(results[name], "skipped", name);
    assert.equal(results.e2e, "success");
    assert.equal(results["schedule-issue"], "success");
  });

  test(`V82: bij een ${what} met een rode preview-deploy: de volledige suite draait wel, de rooktest niet, geen productie, wel een issue (V80)`, () => {
    const results = simulate(run, { "deploy-preview": "failure" });
    assert.equal(results.e2e, "success");
    assert.equal(results["e2e-rooktest"], "skipped");
    assert.equal(results["deploy-production"], "skipped");
    assert.equal(results["schedule-issue"], "success");
    assert.equal(results["e2e-issue"], "skipped");
  });

  test(`V80: bij een ${what} geeft elke rode job een issue, en deployt productie niet`, () => {
    for (const red of SCHEDULED_JOBS) {
      const results = simulate(run, { [red]: "failure" });
      assert.equal(results[red], "failure", red);
      if (red !== "deploy-production") assert.equal(results["deploy-production"], "skipped", red);
      assert.equal(results["schedule-issue"], "success", red);
      for (const name of PUSH_ONLY) assert.equal(results[name], "skipped", `${red}: ${name}`);
    }
  });

  test(`V80: bij een geannuleerde ${what}: geen productie en geen issue, ook niet als er al een job rood was`, () => {
    for (const stopped of SCHEDULED_JOBS) {
      const results = simulate(run, { [stopped]: "cancelled" }, true);
      if (stopped !== "deploy-production") assert.equal(results["deploy-production"], "skipped", stopped);
      assert.equal(results["schedule-issue"], "skipped", stopped);
    }
    // Een rode job, en daarna wordt de run geannuleerd.
    for (const [red, stopped] of [["property", "e2e-shard"], ["e2e-shard", "property-report"], ["daily-gate", "property"], ["e2e-rooktest", "property"], ["property", "e2e-rooktest"]] as const) {
      const results = simulate(run, { [red]: "failure", [stopped]: "cancelled" }, true);
      assert.equal(results["deploy-production"], "skipped", `${red} en ${stopped}`);
      assert.equal(results["schedule-issue"], "skipped", `${red} en ${stopped}`);
    }
  });

  test(`V80: een ${what} van een commit die niet meer de laatste van main is: deploy-production slaagt zonder te deployen, en er komt geen issue (V70)`, () => {
    // De job draait en slaagt; main-head.sh meldt latest=false en de build, de deploy en de controle vallen weg.
    const results = simulate(run, {});
    assert.equal(results["deploy-production"], "success");
    assert.equal(results["schedule-issue"], "skipped");
    const { ran: steps, failed } = runSteps("deploy-production", { "head.outputs.latest": "false" });
    assert.equal(failed, false);
    assert.deepEqual(did(steps), []);
  });
}

test("V80: een push-run en een geplande run van dezelfde commit deployen allebei naar productie, na elkaar in de groep deploy-production (V70)", () => {
  for (const run of [MAIN, SCHEDULE, DISPATCH]) assert.equal(simulate(run, {})["deploy-production"], "success", run.event);
  assert.equal(JOBS["deploy-production"]!.concurrency.group, "deploy-production");
  assert.equal(JOBS["deploy-production"]!.concurrency.queue, "max");
});

test("V80: een handmatige start op een andere branch deployt niet naar productie en maakt geen issue, ook niet als een job rood is (V70)", () => {
  for (const outcomes of [{}, ...SCHEDULED_JOBS.map((red) => ({ [red]: "failure" as const }))]) {
    const results = simulate(DISPATCH_BRANCH, outcomes, false, EXPLORE_FAILED);
    for (const name of ["deploy-production", "schedule-issue", ...PUSH_ONLY]) assert.equal(results[name], "skipped", `${JSON.stringify(outcomes)}: ${name}`);
  }
});

test("V80: bij een push naar main draait de issue-job van de geplande run nooit; de verkenning en het E2E-issue blijven zoals voorheen (V70, V75)", () => {
  assert.equal(simulate("push", {}).explore, "success");
  for (const part of E2E_PARTS) {
    const red = simulate("push", { [part]: "failure" });
    assert.equal(red["e2e-issue"], "success", part);
    assert.equal(red.explore, "success", part);
  }
  for (const outcomes of [{}, ...SCHEDULED_JOBS.map((job) => ({ [job]: "failure" as const }))]) {
    assert.equal(simulate("push", outcomes)["schedule-issue"], "skipped", JSON.stringify(outcomes));
  }
});

test("V80: bij een pull request draaien de productie-deploy, de verkenning en geen enkele issue-job, ook niet als een job rood is (V70)", () => {
  for (const outcomes of [{}, ...SCHEDULED_JOBS.map((red) => ({ [red]: "failure" as const }))]) {
    const results = simulate("pull", outcomes, false, EXPLORE_FAILED);
    for (const name of ["deploy-production", "schedule-issue", ...PUSH_ONLY]) assert.equal(results[name], "skipped", `${JSON.stringify(outcomes)}: ${name}`);
  }
});

test("V80: een geplande run en een handmatige start krijgen elk een eigen concurrency-groep per run, worden niet geannuleerd en annuleren geen push-run (V70)", () => {
  const runs = [MAIN, SCHEDULE, DISPATCH, DISPATCH_BRANCH].map((run) => concurrencyOf(run));
  assert.equal(new Set(runs.map((entry) => entry.group)).size, runs.length, "twee runs delen een groep");
  for (const entry of runs) assert.equal(entry.cancel, false);
  assert.notEqual(concurrencyOf(SCHEDULE).group, concurrencyOf({ ...SCHEDULE, runId: "9999" }).group);
  assert.equal(concurrencyOf(SCHEDULE).group, "pipeline-1003");
});

test("V80: voor elke rode of geannuleerde job draaien dezelfde jobs als bij een push naar main, behalve de verkenning en de issue-jobs (V70)", () => {
  const core = (results: Record<string, Result>): Record<string, Result> => Object.fromEntries(SCHEDULED_JOBS.map((name) => [name, results[name] as Result]));
  const cases: Array<[Partial<Record<string, "failure" | "cancelled">>, boolean]> = [[{}, false]];
  for (const name of SCHEDULED_JOBS) {
    cases.push([{ [name]: "failure" }, false], [{ [name]: "cancelled" }, true]);
  }
  cases.push([{ static: "failure", property: "failure" }, false], [{ "e2e-shard": "failure", "property-report": "cancelled" }, true], [{ "e2e-shard": "failure", "e2e-rooktest": "failure" }, false]);
  for (const [outcomes, cancelled] of cases) {
    const push = core(simulate(MAIN, outcomes, cancelled));
    for (const [what, run] of SCHEDULED) assert.deepEqual(core(simulate(run, outcomes, cancelled)), push, `${what}: ${JSON.stringify(outcomes)}`);
  }
});

test("V80: bij een geplande run met twee rode jobs tegelijk draait de issue-job één keer: er is één issue-job en geen matrix", () => {
  for (const [what, run] of SCHEDULED) {
    const results = simulate(run, { static: "failure", property: "failure", "e2e-shard": "failure", "e2e-rooktest": "failure" });
    assert.equal(Object.entries(results).filter(([name, result]) => name.endsWith("-issue") && result === "success").length, 1, what);
    assert.equal(results["schedule-issue"], "success", what);
  }
});

test("V75, V80: bij een geplande run of handmatige start maken de issue-jobs van een push (E2E en verkenning) nooit een issue, ook niet als de uitvoer van de verkenning of de uitkomst van de E2E 'rood' zegt", () => {
  for (const [what, run] of SCHEDULED) {
    for (const outcomes of [{}, { "e2e-shard": "failure" as const }, { "e2e-rooktest": "failure" as const }, { "e2e-shard": "failure" as const, "e2e-rooktest": "failure" as const }, { "deploy-preview": "failure" as const }]) {
      const results = simulate(run, outcomes, false, EXPLORE_FAILED);
      for (const name of PUSH_ONLY) assert.equal(results[name], "skipped", `${what}: ${JSON.stringify(outcomes)}: ${name}`);
    }
  }
});

// --- De schakelaar voor Vercel en de productiecontrole (besluit V83) --------------------------

/** De jobs achter de schakelaar voor Vercel. */
const VERCEL_JOBS = ["deploy-preview", "e2e-rooktest", "explore"];
/** De waarden van VERCEL_ENABLED die de schakelaar uit laten: de variabele ontbreekt, of is iets anders dan `true` (hoofdletters maken niet uit). */
const OFF_VALUES = ["", "false", "0", "1", "yes", "aan", " true", "true ", "truee"];
/** De jobs waar productie met Vercel uit op wacht. */
const PRODUCTION_NEEDS = ["quality", "static", "daily-gate", "property", "property-report", "e2e"];
const CHECK_FAILED = { "needs.deploy-production.outputs.check_failed": "true" };
const ALL_RUNS: ReadonlyArray<readonly [string, Run]> = [
  ["push naar main", MAIN],
  ["pull request", PULL],
  ["geplande run", SCHEDULE],
  ["handmatige start op main", DISPATCH],
  ["handmatige start op een andere branch", DISPATCH_BRANCH],
];

test("V83: met Vercel uit worden deploy-preview, e2e-rooktest en explore overgeslagen, bij elke soort run en elke waarde van de variabele behalve true, en komt er geen issue van de verkenning", () => {
  for (const [what, run] of ALL_RUNS) {
    for (const value of OFF_VALUES) {
      const results = simulate(off(run, value), {}, false, EXPLORE_FAILED);
      for (const name of VERCEL_JOBS) assert.equal(results[name], "skipped", `${what}, "${value}": ${name}`);
      assert.equal(results["explore-issue"], "skipped", `${what}, "${value}"`);
    }
  }
});

test("V83: met Vercel uit en alles groen deployt een push naar main naar productie, na quality, static, de poort, de property-test met rapport en de volledige suite, zonder issue", () => {
  const results = simulate(off(MAIN), {});
  assert.deepEqual(ran(results), ["daily-gate", "deploy-production", "e2e", "e2e-shard", "property", "property-report", "quality", "static"]);
  for (const name of Object.keys(JOBS).filter((other) => other.endsWith("-issue"))) assert.equal(results[name], "skipped", name);
});

for (const [what, run] of [["push naar main", MAIN], ...SCHEDULED] as const) {
  test(`V83: met Vercel uit houdt bij een ${what} elke rode of geannuleerde job waar productie op wacht de deploy tegen, ook typecheck, lint en CVE-check (V70, V82)`, () => {
    for (const red of PRODUCTION_NEEDS) {
      assert.equal(simulate(off(run), { [red]: "failure" })["deploy-production"], "skipped", `${red} rood`);
      assert.equal(simulate(off(run), { [red]: "cancelled" }, true)["deploy-production"], "skipped", `${red} geannuleerd`);
    }
    // Geannuleerd terwijl alles waar productie op wacht al groen was.
    assert.equal(simulate(off(run), {}, true)["deploy-production"], "skipped");
  });
}

test("V83: met Vercel uit geeft een rode volledige suite bij een push naar main geen productie en precies één issue, dat van V70", () => {
  const results = simulate(off(MAIN), { "e2e-shard": "failure" });
  assert.equal(results["deploy-production"], "skipped");
  assert.equal(results["e2e-rooktest"], "skipped");
  assert.equal(results["e2e-issue"], "success");
  assert.deepEqual(Object.entries(results).filter(([name, result]) => name.endsWith("-issue") && result !== "skipped").map(([name]) => name), ["e2e-issue"]);
});

test("V83: met Vercel uit geven rode quality of static geen issue, en blijft productie staan (V70, V82)", () => {
  for (const red of ["quality", "static"]) {
    const results = simulate(off(MAIN), { [red]: "failure" });
    assert.equal(results["deploy-production"], "skipped", red);
    for (const name of Object.keys(JOBS).filter((other) => other.endsWith("-issue"))) assert.equal(results[name], "skipped", `${red}: ${name}`);
  }
});

test("V83: met Vercel aan wacht productie ook op de rooktest: rood, geannuleerd of overgeslagen omdat de preview-deploy rood was, dan geen productie (V70, V82)", () => {
  for (const [what, run] of [["push naar main", MAIN], ...SCHEDULED] as const) {
    assert.equal(simulate(run, {})["deploy-production"], "success", what);
    assert.equal(simulate(run, { "e2e-rooktest": "failure" })["deploy-production"], "skipped", what);
    assert.equal(simulate(run, { "e2e-rooktest": "cancelled" }, true)["deploy-production"], "skipped", what);
    const previewRed = simulate(run, { "deploy-preview": "failure" });
    assert.equal(previewRed["e2e-rooktest"], "skipped", what);
    assert.equal(previewRed["deploy-production"], "skipped", what);
    assert.equal(previewRed["e2e-issue"], "skipped", what);
  }
});

test("V83: met Vercel aan of uit wacht productie op dezelfde jobs, behalve de rooktest", () => {
  for (const red of PRODUCTION_NEEDS) {
    for (const run of [MAIN, off(MAIN)]) assert.equal(simulate(run, { [red]: "failure" })["deploy-production"], "skipped", `${red}, Vercel "${run.vercel}"`);
  }
});

test("V83: een rode productiecontrole bij een push naar main geeft één issue over de productiecontrole, met Vercel aan en uit, en geen E2E-issue", () => {
  for (const run of [MAIN, off(MAIN)]) {
    const results = simulate(run, { "deploy-production": "failure" }, false, CHECK_FAILED);
    assert.equal(results["production-check-issue"], "success", run.vercel);
    assert.equal(results["e2e-issue"], "skipped", run.vercel);
    assert.equal(results["schedule-issue"], "skipped", run.vercel);
  }
});

test("V83: zonder uitgevoerde productiecontrole geen issue over de productiecontrole: een rode deploy, een groene controle, een overgeslagen deploy of een geannuleerde run", () => {
  for (const run of [MAIN, off(MAIN)]) {
    assert.equal(simulate(run, { "deploy-production": "failure" })["production-check-issue"], "skipped", "rode deploy zonder controle");
    assert.equal(simulate(run, {}, false, CHECK_FAILED)["production-check-issue"], "skipped", "groene job");
    assert.equal(simulate(run, { "e2e-shard": "failure" }, false, CHECK_FAILED)["production-check-issue"], "skipped", "geen deploy");
    assert.equal(simulate(run, { "deploy-production": "cancelled" }, true, CHECK_FAILED)["production-check-issue"], "skipped", "geannuleerd");
  }
});

test("V83: bij de geplande run en een handmatige start op main geeft een rode deploy of productiecontrole alleen het issue van V80, met Vercel aan en uit", () => {
  for (const [what, run] of SCHEDULED) {
    for (const vercel of [run, off(run)]) {
      for (const outputs of [{}, CHECK_FAILED]) {
        const results = simulate(vercel, { "deploy-production": "failure" }, false, outputs);
        const label = `${what}, Vercel "${vercel.vercel}", ${JSON.stringify(outputs)}`;
        assert.equal(results["schedule-issue"], "success", label);
        for (const name of PUSH_ONLY) assert.equal(results[name], "skipped", `${label}: ${name}`);
      }
      // Met Vercel uit geeft een overgeslagen Vercel-job geen issue.
      assert.equal(simulate(off(run), {})["schedule-issue"], "skipped", what);
    }
  }
});

test("V83: bij een pull request en een handmatige start op een andere branch geen productie, geen productiecontrole en geen issue, met Vercel aan en uit", () => {
  for (const run of [PULL, off(PULL), DISPATCH_BRANCH, off(DISPATCH_BRANCH)]) {
    for (const outcomes of [{}, ...SCHEDULED_JOBS.map((red) => ({ [red]: "failure" as const }))]) {
      const results = simulate(run, outcomes, false, { ...EXPLORE_FAILED, ...CHECK_FAILED });
      for (const name of ["deploy-production", ...Object.keys(JOBS).filter((other) => other.endsWith("-issue"))]) {
        assert.equal(results[name], "skipped", `${run.event} ${run.ref}, Vercel "${run.vercel}", ${JSON.stringify(outcomes)}: ${name}`);
      }
    }
  }
});

test("V83: bij de schakelaar maken hoofdletters niet uit, zoals bij elke vergelijking in GitHub Actions: TRUE en True zetten Vercel ook aan", () => {
  for (const value of ["TRUE", "True"]) {
    const results = simulate(off(MAIN, value), {});
    for (const name of VERCEL_JOBS) assert.equal(results[name], "success", `${value}: ${name}`);
  }
});
