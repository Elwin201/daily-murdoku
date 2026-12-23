import { after, test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

/*
 * De twee scripts van de pipeline onder .github/scripts/ (spec §7, rij "E2E"; besluit V70):
 *
 * - main-head.sh: is de commit van deze run nog de laatste commit van main?
 * - e2e-issue.sh: maakt één issue voor een commit op main waarvan de volledige E2E-suite of de
 *   rooktest faalt (besluit V82).
 * - explore-issue.sh: maakt één issue voor een commit op main waarvan de verkenning faalt (V75).
 *
 * De tests draaien de scripts echt, met bash. `main-head.sh` praat met een git-repository
 * in een tijdelijke map; `e2e-issue.sh` krijgt een nagemaakte `gh` op het PATH die alleen
 * opschrijft hoe hij is aangeroepen. Er gaat niets naar GitHub.
 */
const script = (name: string): string => fileURLToPath(new URL(`../.github/scripts/${name}`, import.meta.url));

const TMP = mkdtempSync(join(tmpdir(), "daily-murdoku-pipeline-"));
after(() => rmSync(TMP, { recursive: true, force: true }));

let counter = 0;
function dir(name: string): string {
  counter += 1;
  const path = join(TMP, `${counter}-${name}`);
  mkdirSync(path, { recursive: true });
  return path;
}

interface Result {
  status: number | null;
  stdout: string;
  stderr: string;
}

/** Een schone omgeving: niets van de machine of van GitHub Actions lekt de test in. */
function cleanEnv(extra: Record<string, string>): NodeJS.ProcessEnv {
  return {
    PATH: process.env.PATH,
    HOME: TMP,
    GIT_CONFIG_GLOBAL: "/dev/null",
    GIT_CONFIG_NOSYSTEM: "1",
    GIT_TERMINAL_PROMPT: "0",
    ...extra,
  };
}

function run(command: string, args: string[], cwd: string, env: Record<string, string> = {}): Result {
  const result = spawnSync(command, args, { cwd, env: cleanEnv(env), encoding: "utf8", timeout: 30_000, killSignal: "SIGKILL" });
  assert.equal(result.signal, null, `${command} ${args.join(" ")} is afgebroken`);
  return { status: result.status, stdout: result.stdout, stderr: result.stderr };
}

// --- main-head.sh ---------------------------------------------------------------------

function git(cwd: string, ...args: string[]): string {
  const result = run(
    "git",
    ["-c", "user.name=Test", "-c", "user.email=test@example.invalid", "-c", "commit.gpgsign=false", ...args],
    cwd,
  );
  assert.equal(result.status, 0, `git ${args.join(" ")}: ${result.stderr}`);
  return result.stdout.trim();
}

/**
 * Een "GitHub" (kale repository) met main op commit A, een werkmap om nieuwe commits naar
 * main te pushen, en een checkout zoals actions/checkout hem maakt: op A, met remote origin.
 */
function repositories(): { origin: string; work: string; checkout: string; a: string } {
  const root = dir("repo");
  const origin = join(root, "origin.git");
  const work = join(root, "work");
  const checkout = join(root, "checkout");
  git(root, "init", "--quiet", "--bare", "--initial-branch=main", origin);
  git(root, "init", "--quiet", "--initial-branch=main", work);
  git(work, "commit", "--quiet", "--allow-empty", "-m", "A");
  git(work, "remote", "add", "origin", origin);
  git(work, "push", "--quiet", "origin", "main");
  git(root, "clone", "--quiet", origin, checkout);
  return { origin, work, checkout, a: git(work, "rev-parse", "HEAD") };
}

/** Zet een nieuwe commit op main van de "GitHub" en geeft zijn sha. */
function pushNewCommit(work: string, message: string): string {
  git(work, "commit", "--quiet", "--allow-empty", "-m", message);
  git(work, "push", "--quiet", "origin", "main");
  return git(work, "rev-parse", "HEAD");
}

function mainHead(checkout: string, sha: string | undefined): Result & { output: string } {
  const outputFile = join(dir("output"), "github-output");
  const env: Record<string, string> = { GITHUB_OUTPUT: outputFile };
  if (sha !== undefined) env.GITHUB_SHA = sha;
  const result = run("bash", [script("main-head.sh")], checkout, env);
  return { ...result, output: existsSync(outputFile) ? readFileSync(outputFile, "utf8") : "" };
}

test("ALG: main-head.sh meldt latest=true als de commit van de run de laatste commit van main is (V70)", () => {
  const { checkout, a } = repositories();
  const result = mainHead(checkout, a);
  assert.equal(result.status, 0, result.stderr);
  assert.equal(result.output, "latest=true\n");
  assert.match(result.stdout, /is de laatste commit van main/);
  assert.ok(result.stdout.includes(a));
});

test("ALG: main-head.sh meldt latest=false en slaagt als main al op een nieuwere commit staat (V70)", () => {
  const { work, checkout, a } = repositories();
  const b = pushNewCommit(work, "B");
  assert.notEqual(a, b);

  // De checkout staat nog op A en weet niets van B: het script vraagt de stand aan de remote.
  const older = mainHead(checkout, a);
  assert.equal(older.status, 0, older.stderr);
  assert.equal(older.output, "latest=false\n");
  assert.match(older.stdout, /niet meer de laatste commit van main/);
  assert.ok(older.stdout.includes(a));

  // De run van de nieuwere commit deployt wel.
  const newer = mainHead(checkout, b);
  assert.equal(newer.status, 0, newer.stderr);
  assert.equal(newer.output, "latest=true\n");
});

test("ALG: main-head.sh kijkt naar de branch main, niet naar een tag of een andere branch die op main lijkt (V70)", () => {
  const { work, checkout, a } = repositories();
  // Een tag "main" en een branch "main-oud" blijven op A staan; de branch main gaat naar B.
  git(work, "push", "--quiet", "origin", `${a}:refs/heads/main-oud`, `${a}:refs/tags/main`, `${a}:refs/heads/oud/main`);
  const b = pushNewCommit(work, "B");
  assert.equal(mainHead(checkout, b).output, "latest=true\n");
  assert.equal(mainHead(checkout, a).output, "latest=false\n");
});

test("ALG: main-head.sh faalt en meldt geen latest=true als de stand van main niet op te vragen is (V70)", () => {
  // De remote is onbereikbaar.
  const unreachable = repositories();
  git(unreachable.checkout, "remote", "set-url", "origin", join(TMP, "bestaat-niet.git"));
  const failed = mainHead(unreachable.checkout, unreachable.a);
  assert.notEqual(failed.status, 0);
  assert.equal(failed.output, "");

  // De remote is bereikbaar maar heeft geen branch main: git meldt dan geen fout, alleen niets.
  const noMain = repositories();
  const other = join(dir("leeg"), "origin.git");
  git(TMP, "init", "--quiet", "--bare", "--initial-branch=anders", other);
  git(noMain.work, "push", "--quiet", other, "main:refs/heads/anders");
  git(noMain.checkout, "remote", "set-url", "origin", other);
  assert.equal(git(noMain.checkout, "ls-remote", "origin", "refs/heads/main"), "");
  const missing = mainHead(noMain.checkout, noMain.a);
  assert.notEqual(missing.status, 0);
  assert.equal(missing.output, "");

  // De run weet zijn eigen commit niet.
  const { checkout } = repositories();
  for (const sha of [undefined, ""]) {
    const unknown = mainHead(checkout, sha);
    assert.notEqual(unknown.status, 0);
    assert.equal(unknown.output, "");
  }
});

// --- e2e-issue.sh ---------------------------------------------------------------------

const SHA = "0123456789abcdef0123456789abcdef01234567";
const TITLE = "E2E faalt op main: 0123456";
const RUN_URL = "https://github.example/eigenaar/repo/actions/runs/4242";

/**
 * Draait e2e-issue.sh met een nagemaakte `gh`. Die schrijft elke aanroep als JSON-regel
 * weg. Op `gh issue list` antwoordt hij met `list.stdout` en eindigt hij met `list.status`.
 */
function e2eIssue(
  list: { stdout: string; status?: number },
  env: Record<string, string> = {},
  name = "e2e-issue.sh",
): Result & { calls: string[][] } {
  const root = dir("gh");
  const bin = join(root, "bin");
  const log = join(root, "gh.log");
  mkdirSync(bin);
  writeFileSync(
    join(bin, "gh"),
    [
      `#!${process.execPath}`,
      `const { appendFileSync } = require("node:fs");`,
      `const args = process.argv.slice(2);`,
      `appendFileSync(process.env.FAKE_GH_LOG, JSON.stringify(args) + "\\n");`,
      `if (args[0] === "issue" && args[1] === "list") {`,
      `  process.stdout.write(process.env.FAKE_GH_LIST_STDOUT);`,
      `  process.exit(Number(process.env.FAKE_GH_LIST_STATUS));`,
      `}`,
    ].join("\n"),
  );
  chmodSync(join(bin, "gh"), 0o755);
  const result = run("bash", [script(name)], root, {
    PATH: [bin, dirname(process.execPath), process.env.PATH ?? ""].join(delimiter),
    FAKE_GH_LOG: log,
    FAKE_GH_LIST_STDOUT: list.stdout,
    FAKE_GH_LIST_STATUS: String(list.status ?? 0),
    GITHUB_SHA: SHA,
    GITHUB_REPOSITORY: "eigenaar/repo",
    GITHUB_SERVER_URL: "https://github.example",
    GITHUB_RUN_ID: "4242",
    E2E_SUITE_RESULT: "failure",
    E2E_ROOKTEST_RESULT: "success",
    ...env,
  });
  const calls = existsSync(log)
    ? readFileSync(log, "utf8")
        .split("\n")
        .filter((line) => line !== "")
        .map((line) => JSON.parse(line) as string[])
    : [];
  return { ...result, calls };
}

/** De waarde van een vlag in een aanroep van `gh`. */
function flag(call: string[], name: string): string | undefined {
  const index = call.indexOf(name);
  return index === -1 ? undefined : call[index + 1];
}

const creates = (calls: string[][]): string[][] => calls.filter((call) => call[0] === "issue" && call[1] === "create");

test("ALG: e2e-issue.sh maakt een issue met label bug, de korte sha in de titel, de volledige sha en de link naar de run (V70)", () => {
  const result = e2eIssue({ stdout: "0\n" });
  assert.equal(result.status, 0, result.stderr);
  const created = creates(result.calls);
  assert.equal(created.length, 1);
  const call = created[0] ?? [];
  assert.equal(flag(call, "--title"), TITLE);
  assert.equal(flag(call, "--label"), "bug");
  assert.equal(flag(call, "--repo"), "eigenaar/repo");
  const body = flag(call, "--body") ?? "";
  assert.ok(body.includes(SHA), body);
  assert.ok(body.includes(RUN_URL), body);
});

test("ALG: e2e-issue.sh zoekt eerst een open issue met precies dezelfde titel, in dezelfde repository (V70)", () => {
  const result = e2eIssue({ stdout: "0\n" });
  assert.deepEqual(
    result.calls.map((call) => call.slice(0, 2).join(" ")),
    ["issue list", "issue create"],
  );
  const list = result.calls[0] ?? [];
  assert.equal(flag(list, "--state"), "open");
  assert.equal(flag(list, "--repo"), "eigenaar/repo");
  assert.ok(flag(list, "--search")?.includes(`"${TITLE}"`), flag(list, "--search"));
  // De zoekopdracht van GitHub vindt ook titels die erop lijken; alleen een gelijke titel telt.
  assert.ok(flag(list, "--jq")?.includes(`.title == "${TITLE}"`), flag(list, "--jq"));
});

test("ALG: e2e-issue.sh maakt geen tweede issue als er al een open issue voor de commit is, en slaagt (V70)", () => {
  for (const count of ["1\n", "2\n"]) {
    const result = e2eIssue({ stdout: count });
    assert.equal(result.status, 0, result.stderr);
    assert.deepEqual(creates(result.calls), []);
    assert.match(result.stdout, /al een open issue/);
  }
});

test("ALG: e2e-issue.sh faalt zonder issue te maken als het zoeken mislukt of geen aantal oplevert (V70)", () => {
  for (const list of [{ stdout: "", status: 1 }, { stdout: "0\n", status: 1 }, { stdout: "" }, { stdout: "geen getal\n" }]) {
    const result = e2eIssue(list);
    assert.notEqual(result.status, 0, JSON.stringify(list));
    assert.deepEqual(creates(result.calls), [], JSON.stringify(list));
  }
});

test("ALG: e2e-issue.sh faalt zonder gh aan te roepen als de gegevens van de run ontbreken (V70)", () => {
  for (const name of ["GITHUB_SHA", "GITHUB_REPOSITORY", "GITHUB_SERVER_URL", "GITHUB_RUN_ID"]) {
    const result = e2eIssue({ stdout: "0\n" }, { [name]: "" });
    assert.notEqual(result.status, 0, name);
    assert.deepEqual(result.calls, [], name);
  }
});

/** De body van het issue dat e2e-issue.sh maakt bij deze uitkomsten van de twee E2E-delen. */
function e2eBody(suite: string, rooktest: string): string {
  const result = e2eIssue({ stdout: "0\n" }, { E2E_SUITE_RESULT: suite, E2E_ROOKTEST_RESULT: rooktest });
  assert.equal(result.status, 0, result.stderr);
  const created = creates(result.calls);
  assert.equal(created.length, 1);
  assert.equal(flag(created[0] ?? [], "--title"), TITLE);
  return flag(created[0] ?? [], "--body") ?? "";
}

const SUITE_PART = "de volledige suite tegen een lokaal geserveerde preview-build";
const ROOKTEST_PART = "de rooktest tegen de preview-deploy";

test("V82: e2e-issue.sh noemt in het issue welk deel van de E2E faalde: de volledige suite, de rooktest of beide (V70)", () => {
  const suite = e2eBody("failure", "success");
  assert.ok(suite.includes(SUITE_PART), suite);
  assert.ok(!suite.includes(ROOKTEST_PART), suite);
  assert.ok(suite.includes(SHA) && suite.includes(RUN_URL), suite);

  const rooktest = e2eBody("success", "failure");
  assert.ok(rooktest.includes(ROOKTEST_PART), rooktest);
  assert.ok(!rooktest.includes(SUITE_PART), rooktest);

  // De volledige suite faalt en de rooktest is overgeslagen, omdat de preview-deploy rood was.
  const skipped = e2eBody("failure", "skipped");
  assert.ok(skipped.includes(SUITE_PART) && !skipped.includes(ROOKTEST_PART), skipped);

  const both = e2eBody("failure", "failure");
  assert.ok(both.includes(`${SUITE_PART} en ${ROOKTEST_PART}`), both);
});

test("V82: e2e-issue.sh faalt zonder gh aan te roepen als geen van beide E2E-delen faalde of een uitkomst onbekend is", () => {
  for (const env of [
    { E2E_SUITE_RESULT: "success", E2E_ROOKTEST_RESULT: "success" },
    { E2E_SUITE_RESULT: "success", E2E_ROOKTEST_RESULT: "skipped" },
    { E2E_SUITE_RESULT: "", E2E_ROOKTEST_RESULT: "" },
    { E2E_SUITE_RESULT: "failure", E2E_ROOKTEST_RESULT: "kapot" },
    { E2E_SUITE_RESULT: "Failure; rm -rf", E2E_ROOKTEST_RESULT: "failure" },
  ]) {
    const result = e2eIssue({ stdout: "0\n" }, env);
    assert.notEqual(result.status, 0, JSON.stringify(env));
    assert.deepEqual(result.calls, [], JSON.stringify(env));
  }
});

/**
 * `gh issue list` geeft zonder `--limit` hoogstens 30 resultaten. De zoekopdracht vindt ook
 * titels die erop lijken, dus zonder ruime limiet kan het open issue met precies deze titel
 * buiten de eerste 30 vallen, en komt er een tweede.
 */
function assertGenerousLimit(list: string[]): void {
  const limit = flag(list, "--limit");
  assert.ok(limit !== undefined, `gh issue list zonder --limit: ${JSON.stringify(list)}`);
  assert.match(limit, /^\d+$/);
  assert.ok(Number(limit) >= 1000, `--limit ${limit} is te krap`);
}

test("V70: e2e-issue.sh vraagt gh issue list om een ruime limiet, zodat het open issue met precies deze titel niet buiten de standaard 30 resultaten valt", () => {
  const result = e2eIssue({ stdout: "0\n" });
  assertGenerousLimit(result.calls[0] ?? []);
});

test("V75: explore-issue.sh vraagt gh issue list om een ruime limiet, zodat het open issue met precies deze titel niet buiten de standaard 30 resultaten valt", () => {
  const result = e2eIssue({ stdout: "0\n" }, { EXPLORE_GOALS: "1" }, "explore-issue.sh");
  assertGenerousLimit(result.calls[0] ?? []);
});

// --- explore-issue.sh (spec §7; besluit V75) ---------------------------------------------

const EXPLORE_TITLE = "Verkenning faalt op main: 0123456";
const exploreIssue = (list: { stdout: string; status?: number }, env: Record<string, string> = {}) =>
  e2eIssue(list, { EXPLORE_GOALS: "1,2", ...env }, "explore-issue.sh");

test("ALG: explore-issue.sh maakt een issue met label bug, de korte sha in de titel, de volledige sha, de doelen en de link naar de run (V75)", () => {
  const result = exploreIssue({ stdout: "0\n" });
  assert.equal(result.status, 0, result.stderr);
  const created = creates(result.calls);
  assert.equal(created.length, 1);
  const call = created[0] ?? [];
  assert.equal(flag(call, "--title"), EXPLORE_TITLE);
  assert.equal(flag(call, "--label"), "bug");
  assert.equal(flag(call, "--repo"), "eigenaar/repo");
  const body = flag(call, "--body") ?? "";
  assert.ok(body.includes(SHA), body);
  assert.ok(body.includes(RUN_URL), body);
  assert.ok(body.includes("niet gehaald: doel 1, doel 2"), body);
  assert.ok(body.includes("adviserend"), body);
});

test("ALG: explore-issue.sh noemt het doel dat niet gehaald is, of een fout van de verkenning zelf als er geen doel is (V75)", () => {
  const one = flag(creates(exploreIssue({ stdout: "0\n" }, { EXPLORE_GOALS: "2" }).calls)[0] ?? [], "--body") ?? "";
  assert.ok(one.includes("niet gehaald: doel 2."), one);
  for (const env of [{ EXPLORE_GOALS: "" }]) {
    const body = flag(creates(exploreIssue({ stdout: "0\n" }, env).calls)[0] ?? [], "--body") ?? "";
    assert.ok(body.includes("de verkenning zelf draaide niet goed"), body);
  }
  const bad = exploreIssue({ stdout: "0\n" }, { EXPLORE_GOALS: "1; rm -rf" });
  assert.notEqual(bad.status, 0);
  assert.deepEqual(bad.calls, []);
});

test("ALG: explore-issue.sh zoekt eerst een open issue met precies dezelfde titel en maakt dan geen tweede (V75)", () => {
  const result = exploreIssue({ stdout: "0\n" });
  const list = result.calls[0] ?? [];
  assert.deepEqual(result.calls.map((call) => call.slice(0, 2).join(" ")), ["issue list", "issue create"]);
  assert.equal(flag(list, "--state"), "open");
  assert.ok(flag(list, "--search")?.includes(`"${EXPLORE_TITLE}"`), flag(list, "--search"));
  assert.ok(flag(list, "--jq")?.includes(`.title == "${EXPLORE_TITLE}"`), flag(list, "--jq"));
  for (const count of ["1\n", "2\n"]) {
    const again = exploreIssue({ stdout: count });
    assert.equal(again.status, 0, again.stderr);
    assert.deepEqual(creates(again.calls), []);
  }
});

test("ALG: explore-issue.sh faalt zonder issue te maken als het zoeken mislukt of de gegevens van de run ontbreken (V75)", () => {
  for (const list of [{ stdout: "", status: 1 }, { stdout: "geen getal\n" }]) {
    assert.notEqual(exploreIssue(list).status, 0, JSON.stringify(list));
    assert.deepEqual(creates(exploreIssue(list).calls), []);
  }
  for (const name of ["GITHUB_SHA", "GITHUB_REPOSITORY", "GITHUB_SERVER_URL", "GITHUB_RUN_ID"]) {
    const result = exploreIssue({ stdout: "0\n" }, { [name]: "" });
    assert.notEqual(result.status, 0, name);
    assert.deepEqual(result.calls, [], name);
  }
});

// --- De deploy-stappen van de pipeline: een mislukte deploy is een rode stap (V70, V82) --------

/**
 * De stappen `deploy` van deploy-preview en deploy-production zetten de URL van `vercel deploy`
 * als output. Een mislukte of lege deploy moet de stap rood maken: anders staat de preview-deploy
 * groen met een lege URL en faalt pas de rooktest, en lijkt een mislukte productie-deploy gelukt.
 * GitHub Actions draait een run-stap met `bash -e`; deze tests doen dat ook, met een nagemaakte
 * `vercel` op het PATH.
 */
function deploySteps(): { prod: boolean; command: string }[] {
  const workflow = readFileSync(fileURLToPath(new URL("../.github/workflows/pipeline.yml", import.meta.url)), "utf8");
  return workflow
    .split("\n")
    .map((line) => /^\s+(?:- )?run: (.*\bvercel deploy\b.*)$/.exec(line)?.[1])
    .filter((command): command is string => command !== undefined)
    .map((command) => ({ prod: /--prod\b/.test(command), command }));
}

function runDeployStep(command: string, vercel: { stdout: string; status: number }): Result & { output: string; args: string[] } {
  const root = dir("vercel");
  const bin = join(root, "bin");
  const log = join(root, "vercel.log");
  const outputFile = join(root, "github-output");
  mkdirSync(bin);
  writeFileSync(
    join(bin, "vercel"),
    [
      `#!${process.execPath}`,
      `require("node:fs").writeFileSync(process.env.FAKE_VERCEL_LOG, JSON.stringify(process.argv.slice(2)));`,
      `process.stdout.write(process.env.FAKE_VERCEL_STDOUT);`,
      `process.exit(Number(process.env.FAKE_VERCEL_STATUS));`,
    ].join("\n"),
  );
  chmodSync(join(bin, "vercel"), 0o755);
  const script = command.replaceAll(`\${{ secrets.VERCEL_TOKEN }}`, "nep-token");
  assert.doesNotMatch(script, /\$\{\{/, `de stap gebruikt nog een uitdrukking van GitHub: ${command}`);
  const result = run("bash", ["-e", "-c", script], root, {
    PATH: [bin, dirname(process.execPath), process.env.PATH ?? ""].join(delimiter),
    GITHUB_OUTPUT: outputFile,
    FAKE_VERCEL_LOG: log,
    FAKE_VERCEL_STDOUT: vercel.stdout,
    FAKE_VERCEL_STATUS: String(vercel.status),
  });
  return {
    ...result,
    output: existsSync(outputFile) ? readFileSync(outputFile, "utf8") : "",
    args: existsSync(log) ? (JSON.parse(readFileSync(log, "utf8")) as string[]) : [],
  };
}

test("V70: er zijn precies twee deploy-stappen met vercel deploy: één voor de preview en één voor productie", () => {
  assert.deepEqual(deploySteps().map((step) => step.prod), [false, true]);
});

test("V70: een deploy-stap zet de URL die vercel deploy teruggeeft als output url, en geeft vercel de juiste opties", () => {
  for (const { prod, command } of deploySteps()) {
    const url = prod ? "https://daily-murdoku.vercel.app" : "https://daily-murdoku-abc123.vercel.app";
    const result = runDeployStep(command, { stdout: `${url}\n`, status: 0 });
    assert.equal(result.status, 0, `${command}: ${result.stderr}`);
    assert.equal(result.output, `url=${url}\n`, command);
    assert.deepEqual(result.args, ["deploy", "--prebuilt", ...(prod ? ["--prod"] : []), "--token=nep-token"], command);
  }
});

test("V70: een deploy-stap is rood en schrijft geen url als vercel deploy faalt (V82: geen groene preview-deploy met een lege URL)", () => {
  for (const { command } of deploySteps()) {
    for (const vercel of [
      { stdout: "", status: 1 },
      { stdout: "https://half.vercel.app\n", status: 1 },
    ]) {
      const result = runDeployStep(command, vercel);
      assert.notEqual(result.status, 0, `${command} slaagt terwijl vercel deploy faalt (${JSON.stringify(vercel)})`);
      assert.equal(result.output, "", command);
    }
  }
});

test("V70: een deploy-stap is rood en schrijft geen url als vercel deploy slaagt zonder deploy-URL", () => {
  for (const { command } of deploySteps()) {
    for (const stdout of ["", "\n", "Error: exceeded our fair use limits\n"]) {
      const result = runDeployStep(command, { stdout, status: 0 });
      assert.notEqual(result.status, 0, `${command} slaagt zonder URL (${JSON.stringify(stdout)})`);
      assert.equal(result.output, "", command);
      assert.match(result.stderr, /geen deploy-URL/, command);
    }
  }
});
