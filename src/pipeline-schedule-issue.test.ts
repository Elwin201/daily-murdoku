import { after, test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { evalJq, type FakeDb, type FakeIssue } from "./fake-gh.js";

/*
 * schedule-issue.sh (spec §7, rij "Geplande run"; besluit V80) tegen een nagemaakte `gh` met een
 * echte, kleine issue-database (src/fake-gh.ts). Anders dan de tests in pipeline-scripts.test.ts,
 * waar `gh issue list` een vast antwoord geeft, zoekt deze `gh` zoals GitHub: slordig (losse
 * woorden, geen hoofdletters), standaard alleen open issues en hoogstens 30, en hij voert de
 * `--jq` van het script echt uit. De asserties gaan over de eindstand van de database, niet over
 * de volgorde van de argumenten van `gh`.
 */
const SCRIPT = fileURLToPath(new URL("../.github/scripts/schedule-issue.sh", import.meta.url));
const FAKE_GH = fileURLToPath(new URL("./fake-gh.js", import.meta.url));

const TMP = mkdtempSync(join(tmpdir(), "daily-murdoku-schedule-issue-"));
after(() => rmSync(TMP, { recursive: true, force: true }));

const TITLE = "Geplande run faalt op main";
const SHA = "9f3c2a1b8d7e6f50a4b3c2d1e0f9a8b7c6d5e4f3";
const REPO = "Elwin201/daily-murdoku";
const RUN_ID = "123456789";
const RUN_URL = `https://github.com/${REPO}/actions/runs/${RUN_ID}`;
const STARTED = "2027-01-10T03:17:42Z";

let counter = 0;

function issue(number: number, title: string, state: "open" | "closed" = "open"): FakeIssue {
  return { number, title, state, labels: ["bug"], comments: [], body: "" };
}

interface Outcome {
  status: number | null;
  stdout: string;
  stderr: string;
  db: FakeDb;
  /** Elke aanroep van gh, als JSON-tekst per regel. */
  log: string;
  /** De uitvoerbare aanroepen van gh (zonder de tekst), voor "gh is niet aangeroepen". */
  calls: number;
}

interface Options {
  issues?: FakeIssue[];
  started?: string;
  /** Opdrachten van gh die falen: list, create, comment, api. */
  fail?: string[];
  env?: Record<string, string>;
  /** Omgevingsvariabelen die helemaal niet gezet worden. */
  unset?: string[];
}

function runScript(options: Options = {}): Outcome {
  counter += 1;
  const root = join(TMP, String(counter));
  const bin = join(root, "bin");
  mkdirSync(bin, { recursive: true });
  const dbPath = join(root, "db.json");
  const logPath = join(root, "gh.log");
  const db: FakeDb = { issues: options.issues ?? [], runStartedAt: options.started ?? STARTED };
  writeFileSync(dbPath, JSON.stringify(db));
  writeFileSync(join(bin, "gh"), `#!/usr/bin/env bash\nexec "${process.execPath}" "${FAKE_GH}" "$@"\n`);
  chmodSync(join(bin, "gh"), 0o755);
  const env: Record<string, string | undefined> = {
    PATH: [bin, dirname(process.execPath), process.env.PATH ?? ""].join(delimiter),
    HOME: root,
    FAKE_GH_DB: dbPath,
    FAKE_GH_LOG: logPath,
    FAKE_GH_FAIL: (options.fail ?? []).join(","),
    GH_TOKEN: "ghs_TESTWAARDE",
    GITHUB_SHA: SHA,
    GITHUB_REPOSITORY: REPO,
    GITHUB_SERVER_URL: "https://github.com",
    GITHUB_RUN_ID: RUN_ID,
    ...options.env,
  };
  for (const name of options.unset ?? []) delete env[name];
  const result = spawnSync("bash", [SCRIPT], { cwd: root, env: env as NodeJS.ProcessEnv, encoding: "utf8", timeout: 30_000, killSignal: "SIGKILL" });
  assert.equal(result.signal, null, "het script is afgebroken");
  const log = existsSync(logPath) ? readFileSync(logPath, "utf8") : "";
  return {
    status: result.status,
    stdout: result.stdout,
    stderr: result.stderr,
    db: JSON.parse(readFileSync(dbPath, "utf8")) as FakeDb,
    log,
    calls: log.split("\n").filter((line) => line !== "").length,
  };
}

/** Een tekst met de gegevens die issue en reactie moeten noemen. */
function assertDetails(text: string, date: string): void {
  assert.ok(text.includes(date), `de datum ${date} ontbreekt: ${text}`);
  assert.ok(text.includes(SHA), `de volledige sha ontbreekt: ${text}`);
  assert.ok(text.includes(RUN_URL), `de link naar de run ontbreekt: ${text}`);
}

const allComments = (outcome: Outcome): Array<{ number: number; text: string }> =>
  outcome.db.issues.flatMap((found) => found.comments.map((text) => ({ number: found.number, text })));

// --- De jq van de nagemaakte gh ---------------------------------------------------------------

test("ALG: de jq van de nagemaakte gh telt het oudste nummer met precies de titel, en 0 als er geen is", () => {
  const filter = `[.[] | select(.title == "x") | .number] | min // 0`;
  assert.deepEqual(evalJq(filter, [{ number: 9, title: "x" }, { number: 4, title: "x" }, { number: 2, title: "x (oud)" }]), [4]);
  assert.deepEqual(evalJq(filter, [{ number: 2, title: "X" }, { number: 3, title: "y" }]), [0]);
  assert.deepEqual(evalJq(filter, []), [0]);
  assert.deepEqual(evalJq(`[.[] | select(.title == "x")] | length`, [{ title: "x" }, { title: "x" }, { title: "y" }]), [2]);
  assert.throws(() => evalJq(`.[] | test("x")`, []));
});

// --- Nieuw issue of reactie -------------------------------------------------------------------

test("V80: schedule-issue.sh maakt bij geen open issue precies één issue met de exacte titel en het label bug, zonder reactie, en noemt datum, volledige sha en link", () => {
  const outcome = runScript();
  assert.equal(outcome.status, 0, outcome.stderr);
  assert.equal(outcome.db.issues.length, 1);
  const created = outcome.db.issues[0] as FakeIssue;
  assert.equal(created.title, TITLE);
  assert.deepEqual(created.labels, ["bug"]);
  assert.equal(created.state, "open");
  assert.deepEqual(allComments(outcome), []);
  assertDetails(created.body, "2027-01-10");
});

test("V80: staat er een open issue met precies de titel, dan komt er één reactie op dat issue en geen tweede issue, ook als er een nieuwer open issue met een andere titel is", () => {
  const outcome = runScript({ issues: [issue(7, TITLE), issue(9, "Iets anders")], started: "2027-01-11T03:21:00Z" });
  assert.equal(outcome.status, 0, outcome.stderr);
  assert.equal(outcome.db.issues.length, 2);
  const comments = allComments(outcome);
  assert.equal(comments.length, 1);
  assert.equal(comments[0]?.number, 7);
  assertDetails(comments[0]?.text ?? "", "2027-01-11");
});

test("V80: een open issue met een gelijkende titel telt niet: een nieuw issue en geen reactie op het gelijkende", () => {
  for (const similar of [
    `${TITLE} (oud)`,
    "geplande run faalt op main",
    `${TITLE}.`,
    `Oude ${TITLE}`,
    "Geplande  run faalt op main",
    ` ${TITLE}`,
    `${TITLE} `,
    "Geplande run faalt op main: 0123456",
  ]) {
    const outcome = runScript({ issues: [issue(5, similar)] });
    assert.equal(outcome.status, 0, `${similar}: ${outcome.stderr}`);
    assert.equal(outcome.db.issues.length, 2, similar);
    assert.equal(outcome.db.issues[1]?.title, TITLE, similar);
    assert.deepEqual(allComments(outcome), [], similar);
  }
});

test("V80: een gesloten issue met precies de titel telt niet: een nieuw issue en geen reactie op het gesloten issue", () => {
  const outcome = runScript({ issues: [issue(4, TITLE, "closed")] });
  assert.equal(outcome.status, 0, outcome.stderr);
  assert.equal(outcome.db.issues.length, 2);
  assert.equal(outcome.db.issues[1]?.title, TITLE);
  assert.equal(outcome.db.issues[1]?.state, "open");
  assert.deepEqual(allComments(outcome), []);
});

test("V80: een open en een gesloten issue met precies de titel: alleen het open issue krijgt de reactie", () => {
  const outcome = runScript({ issues: [issue(2, TITLE, "closed"), issue(3, TITLE), issue(6, TITLE, "closed")] });
  assert.equal(outcome.status, 0, outcome.stderr);
  assert.equal(outcome.db.issues.length, 3);
  assert.deepEqual(allComments(outcome).map(({ number }) => number), [3]);
});

test("V80: zijn er meer dan 30 open issues met een titel die erop lijkt, dan vindt het script het open issue met precies de titel toch en maakt het geen tweede", () => {
  // Het issue met de exacte titel is het oudste; de standaardlimiet van gh issue list (30, nieuwste eerst) laat het weg.
  const lookalikes = Array.from({ length: 35 }, (_, index) => issue(index + 2, `${TITLE} (oud ${index + 1})`));
  const outcome = runScript({ issues: [issue(1, TITLE), ...lookalikes] });
  assert.equal(outcome.status, 0, outcome.stderr);
  assert.equal(outcome.db.issues.length, 36, "er is een tweede issue gemaakt");
  assert.deepEqual(allComments(outcome).map(({ number }) => number), [1]);
});

test("V80: zijn er twee open issues met precies de titel, dan komt er één reactie op een van die twee en geen nieuw issue", () => {
  const outcome = runScript({ issues: [issue(3, TITLE), issue(5, TITLE)] });
  assert.equal(outcome.status, 0, outcome.stderr);
  assert.equal(outcome.db.issues.length, 2);
  const comments = allComments(outcome);
  assert.equal(comments.length, 1);
  assert.ok([3, 5].includes(comments[0]?.number ?? 0));
});

test("V80: twee rode runs op twee dagen geven samen één issue met één reactie, met elk hun eigen datum en sha", () => {
  const first = runScript({ started: "2027-01-10T03:17:42Z" });
  assert.equal(first.status, 0, first.stderr);
  const second = runScript({ issues: first.db.issues, started: "2027-01-11T03:19:00Z", env: { GITHUB_SHA: "1111111111111111111111111111111111111111", GITHUB_RUN_ID: "222" } });
  assert.equal(second.status, 0, second.stderr);
  assert.equal(second.db.issues.length, 1);
  assert.equal(second.db.issues[0]?.title, TITLE);
  const text = allComments(second)[0]?.text ?? "";
  assert.ok(text.includes("2027-01-11") && text.includes("1111111111111111111111111111111111111111") && text.includes("/actions/runs/222"), text);
  assert.ok(!text.includes("2027-01-10"), text);
});

// --- Datum: Amsterdams, van de start van de run ------------------------------------------------

const DATES: Array<[started: string, date: string]> = [
  ["2027-01-10T22:59:59Z", "2027-01-10"],
  ["2027-01-10T23:00:00Z", "2027-01-11"],
  ["2027-03-27T23:30:00Z", "2027-03-28"],
  ["2027-03-28T00:59:59Z", "2027-03-28"],
  ["2027-03-28T01:00:00Z", "2027-03-28"],
  ["2027-03-28T21:59:59Z", "2027-03-28"],
  ["2027-03-28T22:00:00Z", "2027-03-29"],
  ["2027-06-30T21:59:59Z", "2027-06-30"],
  ["2027-06-30T22:00:00Z", "2027-07-01"],
  ["2027-10-30T22:30:00Z", "2027-10-31"],
  ["2027-10-31T22:30:00Z", "2027-10-31"],
  ["2027-10-31T22:59:59Z", "2027-10-31"],
  ["2027-10-31T23:00:00Z", "2027-11-01"],
  ["2027-12-31T23:00:00Z", "2028-01-01"],
];

test("V80: schedule-issue.sh noemt in issue en reactie de Amsterdamse datum van de start van de run, ook rond de omschakelingen van zomer- en wintertijd en om middernacht", () => {
  for (const [started, date] of DATES) {
    for (const issues of [[], [issue(8, TITLE)]]) {
      const outcome = runScript({ started, issues });
      assert.equal(outcome.status, 0, `${started}: ${outcome.stderr}`);
      const text = issues.length === 0 ? (outcome.db.issues[0]?.body ?? "") : (allComments(outcome)[0]?.text ?? "");
      assert.ok(text.includes(date), `${started} geeft niet ${date}: ${text}`);
      // De datum staat in de vorm YYYY-MM-DD en er staat geen andere datum in.
      assert.deepEqual(text.match(/\d{4}-\d{2}-\d{2}/g), [date], `${started}: ${text}`);
    }
  }
});

// --- Fouten: nooit een half resultaat ---------------------------------------------------------

test("V80: schedule-issue.sh faalt zonder iets te schrijven als gh issue list of gh api faalt, en faalt als issue create of issue comment faalt", () => {
  for (const [fail, issues] of [["list", []], ["list", [issue(7, TITLE)]], ["api", []], ["api", [issue(7, TITLE)]]] as const) {
    const outcome = runScript({ fail: [fail], issues: [...issues] });
    assert.notEqual(outcome.status, 0, fail);
    assert.deepEqual(outcome.db.issues, issues, fail);
  }
  const create = runScript({ fail: ["create"] });
  assert.notEqual(create.status, 0);
  assert.deepEqual(create.db.issues, []);
  const comment = runScript({ fail: ["comment"], issues: [issue(7, TITLE)] });
  assert.notEqual(comment.status, 0);
  assert.deepEqual(allComments(comment), []);
});

test("V80: schedule-issue.sh faalt met een melding die de variabele noemt en roept gh niet aan als een gegeven van de run ontbreekt of leeg is", () => {
  for (const name of ["GITHUB_SHA", "GITHUB_REPOSITORY", "GITHUB_SERVER_URL", "GITHUB_RUN_ID"]) {
    for (const how of ["leeg", "ontbreekt"] as const) {
      const outcome = runScript(how === "leeg" ? { env: { [name]: "" } } : { unset: [name] });
      assert.notEqual(outcome.status, 0, `${name} ${how}`);
      assert.ok(outcome.stderr.includes(name), `${name} ${how}: ${outcome.stderr}`);
      assert.equal(outcome.calls, 0, `${name} ${how}`);
      assert.deepEqual(outcome.db.issues, [], `${name} ${how}`);
    }
  }
});

// --- Geheimen en veilige tekst ----------------------------------------------------------------

test("V80: geen geheim uit de omgeving komt in titel, tekst, label, reactie, argumenten van gh, uitvoer of foutuitvoer van schedule-issue.sh", () => {
  const secrets = {
    GH_TOKEN: "ghs_GEHEIMETESTWAARDE",
    VERCEL_TOKEN: "vercel-GEHEIM-1",
    VERCEL_AUTOMATION_BYPASS_SECRET: "bypass-GEHEIM-2",
    CLAUDE_CODE_OAUTH_TOKEN: "oauth-GEHEIM-3",
    VERCEL_ORG_ID: "team_GEHEIM4",
    VERCEL_PROJECT_ID: "prj_GEHEIM5",
  };
  for (const issues of [[], [issue(7, TITLE)]]) {
    const outcome = runScript({ env: secrets, issues });
    assert.equal(outcome.status, 0, outcome.stderr);
    const everything = [outcome.stdout, outcome.stderr, outcome.log, JSON.stringify(outcome.db)].join("\n");
    for (const value of Object.values(secrets)) assert.ok(!everything.includes(value), `het geheim ${value} lekt`);
    assert.ok(everything.includes(SHA), "de proef bewijst niets als de uitvoer leeg is");
  }
  const text = readFileSync(SCRIPT, "utf8");
  assert.doesNotMatch(text, /set\s+-[a-z]*x|xtrace/, "het script zet het afdrukken van opdrachten aan");
});

test("ALG: schedule-issue.sh voert niets uit uit de gegevens van de run: tekens van de shell staan letterlijk in de tekst", () => {
  const marker = join(TMP, "UITGEVOERD");
  const repo = `eigenaar/repo-$(touch ${marker})-\`touch ${marker}\`-"x y"`;
  const outcome = runScript({ env: { GITHUB_REPOSITORY: repo } });
  assert.equal(outcome.status, 0, outcome.stderr);
  assert.equal(existsSync(marker), false, "een opdracht uit de gegevens is uitgevoerd");
  assert.ok(outcome.db.issues[0]?.body.includes(`${repo}/actions/runs/${RUN_ID}`), outcome.db.issues[0]?.body);
});
