import { test } from "node:test";
import assert from "node:assert/strict";
import { chmodSync, existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { runExplore } from "./runner.js";
import { clickResult, init, page, PREVIEW, result, screenshotResult, SOLVED_STATUS, toolResult, toolUse } from "./stream-samples.js";

/*
 * De runner van de exploratieve E2E (story F9, besluit V75): per doel een eigen sessie van
 * Claude Code, de ruwe stroom, het rapport en de samenvatting. In plaats van Claude Code draait
 * hier een nagemaakt programma dat een vaste stroom schrijft; Playwright-MCP start niet.
 */

const SECRET = "verzonnen-bypass-0123456789";
const TOKEN = "verzonnen-token-9876543210";

interface Fake {
  lines: string[];
  /** Het snapshot-bestand dat het nagemaakte programma in zijn map schrijft. */
  page: string;
}

/** Een sessie die het doel haalt: via de startpagina naar de puzzel, en een snapshot met "Opgelost.". */
function fake(goal: "doel-1" | "doel-2", verdict: "GEHAALD" | "NIET GEHAALD", extra = ""): Fake {
  const title = goal === "doel-1" ? "landhuis-6x6" : "preview:3";
  return {
    lines: [
      init(),
      toolUse("t1", "browser_navigate", { url: `${PREVIEW}/` }),
      toolResult("t1", clickResult(`await page.goto('${PREVIEW}/');${extra}`, `${PREVIEW}/`)),
      toolUse("t2", "browser_click", { target: "e12" }),
      toolResult("t2", clickResult(`await page.getByRole('link', { name: '${title}' }).click();`)),
      toolUse("t3", "browser_take_screenshot", { filename: "eind.png", fullPage: true }),
      toolResult("t3", screenshotResult("eind.png")),
      result(`Klaar.\nOORDEEL: ${verdict}`),
    ],
    page: page(title, verdict === "GEHAALD" ? SOLVED_STATUS : "Dat klopt nog niet. Loop de clues nog eens na."),
  };
}

interface Setup {
  dir: string;
  outDir: string;
  configDir: string;
  log: string;
  summary: string;
  output: string;
  claude: string;
}

/**
 * Een nagemaakt `claude`: logt zijn argumenten, map en de namen van de geheimen in zijn
 * omgeving, schrijft per doel een snapshot en een screenshot in zijn map en de stroom naar
 * stdout. "hang" blijft hangen.
 */
function setup(fakes: Record<string, Fake | "hang">): Setup {
  const dir = mkdtempSync(join(tmpdir(), "explore-runner-"));
  const log = join(dir, "calls.jsonl");
  const claude = join(dir, "fake-claude.mjs");
  writeFileSync(join(dir, "fakes.json"), JSON.stringify(fakes));
  writeFileSync(
    claude,
    [
      "#!/usr/bin/env node",
      'import { appendFileSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";',
      `const fakes = JSON.parse(readFileSync(${JSON.stringify(join(dir, "fakes.json"))}, "utf8"));`,
      "const args = process.argv.slice(2);",
      'const goal = /landhuis-6x6/.test(args[1]) ? "doel-1" : "doel-2";',
      `appendFileSync(${JSON.stringify(log)}, JSON.stringify({ goal, args, cwd: process.cwd(), secrets: ["VERCEL_AUTOMATION_BYPASS_SECRET", "CLAUDE_CODE_OAUTH_TOKEN", "ANTHROPIC_API_KEY"].filter((n) => process.env[n] !== undefined) }) + "\\n");`,
      "const found = fakes[goal];",
      // Een kleinkind dat de pipes van claude openhoudt, zoals een MCP-server of browser die blijft hangen.
      "if (process.env.FAKE_GRANDCHILD) {",
      '  const { spawn } = await import("node:child_process");',
      '  const child = spawn("sleep", ["60"], { stdio: "inherit" });',
      '  appendFileSync(process.env.FAKE_GRANDCHILD, child.pid + "\\n");',
      "  child.unref();",
      "}",
      'if (found === "hang") { setInterval(() => {}, 1000); } else {',
      '  writeFileSync("page-1.yml", found.page);',
      '  writeFileSync("eind.png", "png");',
      // Wat het tussenstuk na elke stap die de pagina kan veranderen in de map zet (step-screenshots.ts).
      '  mkdirSync("stappen", { recursive: true });',
      '  writeFileSync("stappen/t1.png", "png");',
      '  writeFileSync("stappen/t2.png", "png");',
      '  process.stderr.write("klaar\\n");',
      '  process.stdout.write(found.lines.join("\\n") + "\\n");',
      "}",
    ].join("\n"),
  );
  chmodSync(claude, 0o755);
  const summary = join(dir, "summary.md");
  const output = join(dir, "output.txt");
  writeFileSync(summary, "");
  writeFileSync(output, "");
  return { dir, outDir: join(dir, "out"), configDir: join(dir, "config"), log, summary, output, claude };
}

function options(s: Setup, extra: Record<string, string> = {}) {
  return {
    env: {
      EXPLORE_BASE_URL: `${PREVIEW}/`,
      VERCEL_AUTOMATION_BYPASS_SECRET: SECRET,
      CLAUDE_CODE_OAUTH_TOKEN: TOKEN,
      GITHUB_SHA: "0123456789abcdef0123456789abcdef01234567",
      GITHUB_STEP_SUMMARY: s.summary,
      GITHUB_OUTPUT: s.output,
      PATH: process.env.PATH ?? "",
      ...extra,
    },
    claudeBin: s.claude,
    mcpBin: "/opt/tools/playwright-mcp",
    mcpProxy: "/repo/dist/explore/mcp-proxy.js",
    initPage: "/repo/dist/explore/init-page.js",
    outDir: s.outDir,
    configDir: s.configDir,
    goalTimeoutMs: 5_000,
  };
}

const calls = (s: Setup): { goal: string; args: string[]; cwd: string; secrets: string[] }[] =>
  existsSync(s.log) ? readFileSync(s.log, "utf8").trim().split("\n").map((line) => JSON.parse(line)) : [];

/** Alle tekst die de runner wegschrijft: uitvoermap, configuratiemap en samenvatting. */
function allWritten(s: Setup): string {
  const texts: string[] = [readFileSync(s.summary, "utf8")];
  for (const root of [s.outDir, s.configDir]) {
    if (!existsSync(root)) continue;
    for (const file of readdirSync(root, { recursive: true, encoding: "utf8" })) {
      const path = join(root, file);
      try {
        texts.push(readFileSync(path, "utf8"));
      } catch {
        // een map
      }
    }
  }
  return texts.join("\n");
}

test("ALG: elk doel draait in een eigen sessie in een eigen map; rapport, ruwe stroom en samenvatting worden geschreven", async (t) => {
  const s = setup({ "doel-1": fake("doel-1", "GEHAALD"), "doel-2": fake("doel-2", "GEHAALD") });
  t.after(() => rmSync(s.dir, { recursive: true, force: true }));
  const outcome = await runExplore(options(s));
  assert.equal(outcome.exitCode, 0);
  const made = calls(s);
  assert.deepEqual(made.map((call) => call.goal), ["doel-1", "doel-2"]);
  assert.deepEqual(made.map((call) => call.cwd), [join(s.outDir, "doel-1"), join(s.outDir, "doel-2")]);
  // De sessie krijgt het token en het bypass-geheim alleen via de omgeving, niet als argument.
  for (const call of made) {
    assert.deepEqual(call.secrets, ["VERCEL_AUTOMATION_BYPASS_SECRET", "CLAUDE_CODE_OAUTH_TOKEN"]);
    assert.ok(!call.args.join(" ").includes(SECRET));
    assert.ok(!call.args.join(" ").includes(TOKEN));
    const mcp = call.args[call.args.indexOf("--mcp-config") + 1]!;
    assert.ok(mcp.startsWith(s.configDir), "de MCP-configuratie staat niet in de configuratiemap");
  }
  for (const file of ["report.md", "doel-1.jsonl", "doel-2.jsonl", "doel-1/eind.png", "doel-1/page-1.yml"]) {
    assert.ok(existsSync(join(s.outDir, file)), file);
  }
  const report = readFileSync(join(s.outDir, "report.md"), "utf8");
  assert.match(report, /\| 1 \|[^\n]*\| doel gehaald \|/);
  assert.match(report, /\| 2 \|[^\n]*\| doel gehaald \|/);
  assert.match(report, /\[eind\.png\]\(doel-1\/eind\.png\)/);
  assert.equal(readFileSync(s.summary, "utf8").trim(), report.trim());
  assert.equal(readFileSync(s.output, "utf8"), "goals_not_reached=\n");
  // De configuratie staat buiten de uitvoermap, die als artefact wordt bewaard.
  assert.ok(!readdirSync(s.outDir, { recursive: true, encoding: "utf8" }).some((file) => /mcp|playwright.*\.json$/.test(file)));
});

test("ALG: een doel dat niet gehaald is, stopt het andere doel niet; de runner eindigt dan met code 1", async (t) => {
  const s = setup({ "doel-1": fake("doel-1", "NIET GEHAALD"), "doel-2": fake("doel-2", "GEHAALD") });
  t.after(() => rmSync(s.dir, { recursive: true, force: true }));
  const outcome = await runExplore(options(s));
  assert.equal(outcome.exitCode, 1);
  assert.deepEqual(calls(s).map((call) => call.goal), ["doel-1", "doel-2"]);
  const report = readFileSync(join(s.outDir, "report.md"), "utf8");
  assert.match(report, /\| 1 \|[^\n]*\| doel niet gehaald \|/);
  assert.match(report, /\| 2 \|[^\n]*\| doel gehaald \|/);
  // Voor het issue: welke doelen niet gehaald zijn.
  assert.equal(readFileSync(s.output, "utf8"), "goals_not_reached=1\n");
});

test("ALG: een sessie die blijft hangen wordt na de tijdgrens gestopt, het doel is niet gehaald en het volgende doel draait", async (t) => {
  const s = setup({ "doel-1": "hang", "doel-2": fake("doel-2", "GEHAALD") });
  t.after(() => rmSync(s.dir, { recursive: true, force: true }));
  const outcome = await runExplore({ ...options(s), goalTimeoutMs: 1_000 });
  assert.equal(outcome.exitCode, 1);
  assert.deepEqual(calls(s).map((call) => call.goal), ["doel-1", "doel-2"]);
  const report = readFileSync(join(s.outDir, "report.md"), "utf8");
  assert.match(report, /time-out/);
  assert.match(report, /\| 2 \|[^\n]*\| doel gehaald \|/);
});

test("ALG: ontbreekt het programma claude, dan is elk doel niet gehaald, met de reden, en crasht de runner niet", async (t) => {
  const s = setup({});
  t.after(() => rmSync(s.dir, { recursive: true, force: true }));
  const outcome = await runExplore({ ...options(s), claudeBin: join(s.dir, "bestaat-niet") });
  assert.equal(outcome.exitCode, 1);
  const report = readFileSync(join(s.outDir, "report.md"), "utf8");
  assert.equal((report.match(/\| doel niet gehaald \|/g) ?? []).length, 2);
  assert.match(report, /kon niet starten/);
});

test("ALG: geen geheim in het rapport, de samenvatting, de ruwe stroom, stderr, de snapshots of de configuratie", async (t) => {
  const s = setup({ "doel-1": fake("doel-1", "GEHAALD", ` // ${SECRET} ${TOKEN}`), "doel-2": { ...fake("doel-2", "GEHAALD"), page: `${page("preview:3", SOLVED_STATUS)}\n- generic: ${SECRET}` } });
  t.after(() => rmSync(s.dir, { recursive: true, force: true }));
  await runExplore(options(s));
  const written = allWritten(s);
  assert.ok(written.includes("***"), "er is niets weggelakt: de test bewijst niets");
  assert.ok(!written.includes(SECRET), "het bypass-geheim staat in de uitvoer");
  assert.ok(!written.includes(TOKEN), "het token staat in de uitvoer");
  assert.ok(existsSync(join(s.outDir, "doel-1.stderr.txt")));
  // Een gevonden geheim is een runnerfout: het doel is dan niet gehaald, ook al stond er "Opgelost.".
  const report = readFileSync(join(s.outDir, "report.md"), "utf8");
  assert.equal((report.match(/\| doel niet gehaald \|/g) ?? []).length, 2);
  assert.match(report, /er stond een geheim in de uitvoer van de sessie/);
  assert.equal(readFileSync(s.output, "utf8"), "goals_not_reached=1,2\n");
});

test("ALG: de runner weigert productie of een andere site en start dan geen sessie", async (t) => {
  for (const url of ["https://daily-murdoku.vercel.app/", "https://example.com/"]) {
    const s = setup({ "doel-1": fake("doel-1", "GEHAALD"), "doel-2": fake("doel-2", "GEHAALD") });
    t.after(() => rmSync(s.dir, { recursive: true, force: true }));
    await assert.rejects(runExplore(options(s, { EXPLORE_BASE_URL: url })), /EXPLORE_BASE_URL/);
    assert.deepEqual(calls(s), [], url);
  }
});

// --- Aanvulling van de tester (besluit V75) ---------------------------------------------------

const cheat = [
  toolUse("t9", "browser_click", { target: "f1e99" }),
  toolResult("t9", clickResult("await page.getByRole('button', { name: 'Toon oplossing (alleen preview)' }).click();")),
];

test("V75: een doel waarbij 'Toon oplossing' is gebruikt is niet gehaald, ook met 'Opgelost.' op de pagina; de runner eindigt met 1 en meldt alleen dat doel", async (t) => {
  const solved = fake("doel-1", "GEHAALD");
  const s = setup({ "doel-1": { ...solved, lines: [...solved.lines.slice(0, -1), ...cheat, solved.lines.at(-1)!] }, "doel-2": fake("doel-2", "GEHAALD") });
  t.after(() => rmSync(s.dir, { recursive: true, force: true }));
  const outcome = await runExplore(options(s));
  assert.equal(outcome.exitCode, 1);
  assert.equal(readFileSync(s.output, "utf8"), "goals_not_reached=1\n");
  const report = readFileSync(join(s.outDir, "report.md"), "utf8");
  assert.match(report, /\| 1 \|[^\n]*\| doel niet gehaald \|/);
  assert.match(report, /\| 2 \|[^\n]*\| doel gehaald \|/);
  assert.match(report, /\*\*Overtreding\*\*: stap 4 \(browser_click\): bediening van "Toon oplossing \(alleen preview\)"/);
});

test("V75: alleen doel 2 niet gehaald: goals_not_reached=2, en doel 1 blijft gehaald", async (t) => {
  const s = setup({ "doel-1": fake("doel-1", "GEHAALD"), "doel-2": fake("doel-2", "NIET GEHAALD") });
  t.after(() => rmSync(s.dir, { recursive: true, force: true }));
  const outcome = await runExplore(options(s));
  assert.equal(outcome.exitCode, 1);
  assert.equal(readFileSync(s.output, "utf8"), "goals_not_reached=2\n");
});

test("V75: een sessie die niets schrijft (lege uitvoer) is niet gehaald zonder crash, en het andere doel wordt gewoon verwerkt", async (t) => {
  const s = setup({ "doel-1": { lines: [], page: "" }, "doel-2": fake("doel-2", "GEHAALD") });
  t.after(() => rmSync(s.dir, { recursive: true, force: true }));
  const outcome = await runExplore(options(s));
  assert.equal(outcome.exitCode, 1);
  const report = readFileSync(join(s.outDir, "report.md"), "utf8");
  assert.match(report, /\| 1 \|[^\n]*\| doel niet gehaald \| 0 \| - \|/);
  assert.match(report, /geen eindresultaat/);
  assert.match(report, /Geen stappen\./);
  assert.match(report, /\| 2 \|[^\n]*\| doel gehaald \|/);
  assert.equal(readFileSync(s.output, "utf8"), "goals_not_reached=1\n");
});

test("V75: een sessie die midden in een regel stopt wordt tot dan toe gelezen: de stappen staan in het rapport en het doel is niet gehaald", async (t) => {
  const solved = fake("doel-1", "GEHAALD");
  const cut = [...solved.lines.slice(0, 5), '{"type":"assistant","message":{"content":[{"type":"tool_u'];
  const s = setup({ "doel-1": { ...solved, lines: cut }, "doel-2": fake("doel-2", "GEHAALD") });
  t.after(() => rmSync(s.dir, { recursive: true, force: true }));
  const outcome = await runExplore(options(s));
  assert.equal(outcome.exitCode, 1);
  const report = readFileSync(join(s.outDir, "report.md"), "utf8");
  assert.match(report, /^1\. `browser_navigate`/m);
  assert.match(report, /^2\. `browser_click`/m);
  assert.match(report, /onleesbare uitvoer: 1 regel/);
});

/** Vervangt het nagemaakte claude door een programma met een eigen werking. */
function replaceClaude(s: Setup, body: string): void {
  writeFileSync(s.claude, `#!/usr/bin/env node\n${body}\n`);
  chmodSync(s.claude, 0o755);
}

test("V75: een claude die met een fout stopt (geen toegang) en het geheim in zijn foutuitvoer zet: doel niet gehaald, de code in het rapport, het geheim nergens", async (t) => {
  const s = setup({});
  t.after(() => rmSync(s.dir, { recursive: true, force: true }));
  replaceClaude(
    s,
    [
      `process.stderr.write("Invalid token ${TOKEN} voor ${SECRET}\\n");`,
      `process.stdout.write(${JSON.stringify(result(`Authentication failed for ${TOKEN}`, { is_error: true, subtype: "error_during_execution" }))} + "\\n");`,
      "process.exit(1);",
    ].join("\n"),
  );
  const outcome = await runExplore(options(s));
  assert.equal(outcome.exitCode, 1);
  assert.equal(readFileSync(s.output, "utf8"), "goals_not_reached=1,2\n");
  const written = allWritten(s);
  assert.ok(!written.includes(SECRET) && !written.includes(TOKEN), "een geheim staat in de uitvoer");
  assert.match(readFileSync(join(s.outDir, "report.md"), "utf8"), /claude eindigde met code 1/);
  assert.match(readFileSync(join(s.outDir, "report.md"), "utf8"), /error_during_execution/);
});

test("V75: een geheim op elke plek van de stroom (argument, resultaat, eindtekst, weigering, ongeldige regel, bestandsnaam) komt in geen enkel bestand van het artefact of de samenvatting", async (t) => {
  const lines = [
    init(),
    toolUse("t1", "browser_navigate", { url: `${PREVIEW}/?x-vercel-protection-bypass=${SECRET}&t=${TOKEN}` }, `Ik gebruik ${SECRET}.`),
    toolResult("t1", `### Error\nheader x-vercel-protection-bypass: ${SECRET} en nog eens ${SECRET}`, true),
    toolUse("t2", "browser_take_screenshot", { filename: `../../${SECRET}.png` }),
    toolResult("t2", screenshotResult("eind.png")),
    `{"type":"assistant","message":{"content":[{"type":"tool_use","input":{"k":"${SECRET}`,
    result(`Klaar met ${TOKEN}.\nOORDEEL: GEHAALD`, { permission_denials: [{ tool_name: "mcp__playwright__browser_evaluate", tool_use_id: "t3", tool_input: { function: `() => "${SECRET}"` } }] }),
  ];
  const s = setup({ "doel-1": { lines, page: page("landhuis-6x6", SOLVED_STATUS) }, "doel-2": fake("doel-2", "GEHAALD") });
  t.after(() => rmSync(s.dir, { recursive: true, force: true }));
  await runExplore(options(s));
  const written = allWritten(s);
  assert.ok(written.includes("***"), "er is niets weggelakt: de test bewijst niets");
  assert.ok(!written.includes(SECRET), "het bypass-geheim staat in de uitvoer");
  assert.ok(!written.includes(TOKEN), "het token staat in de uitvoer");
  for (const file of readdirSync(s.outDir, { recursive: true, encoding: "utf8" })) assert.ok(!file.includes(SECRET), file);
});

test("V75: de runner geeft de preview-URL zonder wijziging door aan het doel en schrijft de gebruikte URL in het rapport", async (t) => {
  const s = setup({ "doel-1": fake("doel-1", "GEHAALD"), "doel-2": fake("doel-2", "GEHAALD") });
  t.after(() => rmSync(s.dir, { recursive: true, force: true }));
  await runExplore(options(s));
  for (const call of calls(s)) assert.equal(call.args[1]?.split(PREVIEW).length, 2, call.goal);
  assert.ok(readFileSync(join(s.outDir, "report.md"), "utf8").includes(`${PREVIEW}/`));
});

// --- Review van PR #104 -------------------------------------------------------------------------

/** Leeft het proces nog? Een zombie (al gestopt, nog niet opgeruimd) telt als gestopt. */
function alive(pid: number): boolean {
  try {
    process.kill(pid, 0);
  } catch {
    return false;
  }
  try {
    return !/^\d+ \(.*\) Z/.test(readFileSync(`/proc/${pid}/stat`, "utf8"));
  } catch {
    return false;
  }
}

const grandchildren = (file: string): number[] =>
  existsSync(file) ? readFileSync(file, "utf8").trim().split("\n").filter(Boolean).map(Number) : [];

async function eventually(check: () => boolean, ms = 3_000): Promise<boolean> {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    if (check()) return true;
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
  return check();
}

test("V75: de screenshot na elke stap krijgt het nummer van die stap in het rapport, met een link bij de stap", async (t) => {
  const s = setup({ "doel-1": fake("doel-1", "GEHAALD"), "doel-2": fake("doel-2", "GEHAALD") });
  t.after(() => rmSync(s.dir, { recursive: true, force: true }));
  await runExplore(options(s));
  for (const goal of ["doel-1", "doel-2"]) {
    assert.deepEqual(readdirSync(join(s.outDir, goal, "stappen")).sort(), ["stap-001.png", "stap-002.png"], goal);
  }
  const report = readFileSync(join(s.outDir, "report.md"), "utf8");
  assert.match(report, /^1\. `browser_navigate`[^\n]*\n {3}Resultaat: [^\n]*screenshot na de stap: \[stap-001\.png\]\(doel-1\/stappen\/stap-001\.png\)/m);
  assert.match(report, /^2\. `browser_click`[^\n]*\n {3}Resultaat: [^\n]*screenshot na de stap: \[stap-002\.png\]\(doel-2\/stappen\/stap-002\.png\)/m);
  // De screenshots na de stappen staan niet nog eens tussen die van de agent.
  assert.match(report, /\*\*Screenshots van de agent:\*\* \[eind\.png\]\(doel-1\/eind\.png\)\n/);
});

test("V75: bestanden in een submap van het doel staan in het rapport en gaan door de geheimcontrole", async (t) => {
  const solved = fake("doel-1", "GEHAALD");
  const s = setup({ "doel-1": solved, "doel-2": fake("doel-2", "GEHAALD") });
  t.after(() => rmSync(s.dir, { recursive: true, force: true }));
  const body = readFileSync(s.claude, "utf8").replace(
    '  writeFileSync("eind.png", "png");',
    `  writeFileSync("eind.png", "png");\n  mkdirSync("sub/diep", { recursive: true });\n  writeFileSync("sub/diep/x.png", "png");\n  writeFileSync("sub/page-2.yml", "- generic: ${SECRET}");`,
  );
  replaceClaude(s, body.replace(/^#!.*\n/, ""));
  await runExplore(options(s));
  const report = readFileSync(join(s.outDir, "report.md"), "utf8");
  assert.match(report, /\[sub\/diep\/x\.png\]\(doel-1\/sub\/diep\/x\.png\)/);
  assert.ok(!readFileSync(join(s.outDir, "doel-1", "sub", "page-2.yml"), "utf8").includes(SECRET), "het geheim in de submap is niet weggelakt");
  assert.match(report, /er stond een geheim in de uitvoer van de sessie/);
});

test("V75: de runner geeft geen ANTHROPIC_API_KEY door aan claude, zodat de sessie via het abonnement loopt en niet via de API", async (t) => {
  const s = setup({ "doel-1": fake("doel-1", "GEHAALD"), "doel-2": fake("doel-2", "GEHAALD") });
  t.after(() => rmSync(s.dir, { recursive: true, force: true }));
  await runExplore(options(s, { ANTHROPIC_API_KEY: "verzonnen-api-sleutel-123456" }));
  const made = calls(s);
  assert.equal(made.length, 2);
  for (const call of made) assert.deepEqual(call.secrets, ["VERCEL_AUTOMATION_BYPASS_SECRET", "CLAUDE_CODE_OAUTH_TOKEN"], call.goal);
});

test("V75: de tijdgrens geldt voor claude zelf: een kleinkind dat de pipes openhoudt, houdt de runner niet op en wordt mee gestopt", async (t) => {
  const s = setup({ "doel-1": "hang", "doel-2": "hang" });
  t.after(() => rmSync(s.dir, { recursive: true, force: true }));
  const pids = join(s.dir, "kleinkinderen.txt");
  const started = Date.now();
  const outcome = await runExplore({ ...options(s, { FAKE_GRANDCHILD: pids }), goalTimeoutMs: 500 });
  const elapsed = Date.now() - started;
  assert.equal(outcome.exitCode, 1);
  assert.ok(elapsed < 10_000, `de runner deed er ${elapsed} ms over; het kleinkind slaapt 60 s`);
  assert.equal(grandchildren(pids).length, 2);
  for (const pid of grandchildren(pids)) assert.ok(await eventually(() => !alive(pid)), `kleinkind ${pid} leeft nog`);
  assert.equal((readFileSync(join(s.outDir, "report.md"), "utf8").match(/time-out/g) ?? []).length >= 2, true);
});

test("V75: stopt claude gewoon maar houdt een kleinkind de pipes open, dan gaat de runner na korte tijd door met wat claude schreef, en stopt hij het kleinkind", async (t) => {
  const s = setup({ "doel-1": fake("doel-1", "GEHAALD"), "doel-2": fake("doel-2", "GEHAALD") });
  t.after(() => rmSync(s.dir, { recursive: true, force: true }));
  const pids = join(s.dir, "kleinkinderen.txt");
  const started = Date.now();
  const outcome = await runExplore({ ...options(s, { FAKE_GRANDCHILD: pids }), goalTimeoutMs: 60_000 });
  const elapsed = Date.now() - started;
  assert.ok(elapsed < 15_000, `de runner deed er ${elapsed} ms over; het kleinkind slaapt 60 s`);
  assert.equal(outcome.exitCode, 0, readFileSync(join(s.outDir, "report.md"), "utf8"));
  for (const pid of grandchildren(pids)) assert.ok(await eventually(() => !alive(pid)), `kleinkind ${pid} leeft nog`);
});

test("V75: wordt de runner zelf gestopt (Ctrl-C, SIGTERM), dan stopt hij ook de sessie en haar kleinkinderen", async (t) => {
  const s = setup({ "doel-1": "hang", "doel-2": "hang" });
  t.after(() => rmSync(s.dir, { recursive: true, force: true }));
  const pids = join(s.dir, "kleinkinderen.txt");
  const script = join(s.dir, "run.mjs");
  writeFileSync(
    script,
    [
      `const { runExplore } = await import(${JSON.stringify(new URL("./runner.js", import.meta.url).href)});`,
      `await runExplore(${JSON.stringify({ ...options(s, { FAKE_GRANDCHILD: pids }), goalTimeoutMs: 60_000 })});`,
    ].join("\n"),
  );
  const { spawn } = await import("node:child_process");
  for (const signal of ["SIGTERM", "SIGINT"] as const) {
    rmSync(pids, { force: true });
    const runner = spawn(process.execPath, [script], { stdio: "ignore" });
    assert.ok(await eventually(() => grandchildren(pids).length === 1, 10_000), "de sessie startte niet");
    runner.kill(signal);
    await new Promise((resolve) => runner.on("close", resolve));
    for (const pid of grandchildren(pids)) assert.ok(await eventually(() => !alive(pid)), `${signal}: kleinkind ${pid} leeft nog`);
  }
});
