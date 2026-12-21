import { test } from "node:test";
import assert from "node:assert/strict";
import { chmodSync, existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { runExplore } from "./runner.js";
import { clickResult, init, page, PREVIEW, result, SOLVED_STATUS, toolResult, toolUse } from "./stream-samples.js";

/*
 * Aanvulling op de runner van de exploratieve E2E (story F9, besluit V75): de koppeling tussen
 * het id van een tool-aanroep en het stapnummer in het rapport (screenshot na elke stap), de
 * verdrading van het tussenstuk in de configuratie, en geheimen in de nieuwe paden. In plaats
 * van Claude Code draait een nagemaakt programma dat per doel vaste bestanden en een vaste
 * stroom schrijft; er is geen model en geen browser.
 */

const SECRET = "verzonnen-bypass-0123456789";
const TOKEN = "verzonnen-token-9876543210";

interface Script {
  /** Bestanden die de sessie in de map van het doel schrijft: pad → inhoud. */
  files: Record<string, string>;
  lines: string[];
  /** De screenshots die het tussenstuk als te laat meldt (zijn bestand --te-laat). */
  late?: string[];
}

interface Setup {
  dir: string;
  outDir: string;
  configDir: string;
  log: string;
  summary: string;
  claude: string;
}

const steps = (...ids: [id: string, tool: string][]): string[] => [
  init(),
  ...ids.flatMap(([id, tool]) => [toolUse(id, tool, {}), toolResult(id, clickResult("await page.click('x');"))]),
  result("Klaar.\nOORDEEL: GEHAALD"),
];

function setup(scripts: Record<"doel-1" | "doel-2", Script>): Setup {
  const dir = mkdtempSync(join(tmpdir(), "explore-stappen-"));
  const log = join(dir, "calls.jsonl");
  const claude = join(dir, "fake-claude.mjs");
  writeFileSync(join(dir, "scripts.json"), JSON.stringify(scripts));
  writeFileSync(
    claude,
    [
      "#!/usr/bin/env node",
      'import { appendFileSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";',
      'import { dirname } from "node:path";',
      `const scripts = JSON.parse(readFileSync(${JSON.stringify(join(dir, "scripts.json"))}, "utf8"));`,
      "const args = process.argv.slice(2);",
      'const goal = /landhuis-6x6/.test(args[1]) ? "doel-1" : "doel-2";',
      `appendFileSync(${JSON.stringify(log)}, JSON.stringify({ goal, args, cwd: process.cwd() }) + "\\n");`,
      "for (const [path, content] of Object.entries(scripts[goal].files)) {",
      "  mkdirSync(dirname(path), { recursive: true });",
      "  writeFileSync(path, content);",
      "}",
      "if (scripts[goal].late) {",
      '  const mcp = JSON.parse(readFileSync(args[args.indexOf("--mcp-config") + 1], "utf8")).mcpServers.playwright.args;',
      '  writeFileSync(mcp[mcp.indexOf("--te-laat") + 1], scripts[goal].late.map((file) => file + "\\n").join(""));',
      "}",
      'process.stdout.write(scripts[goal].lines.join("\\n") + "\\n");',
    ].join("\n"),
  );
  chmodSync(claude, 0o755);
  const summary = join(dir, "summary.md");
  writeFileSync(summary, "");
  return { dir, outDir: join(dir, "out"), configDir: join(dir, "config"), log, summary, claude };
}

function options(s: Setup) {
  return {
    env: {
      EXPLORE_BASE_URL: `${PREVIEW}/`,
      VERCEL_AUTOMATION_BYPASS_SECRET: SECRET,
      CLAUDE_CODE_OAUTH_TOKEN: TOKEN,
      GITHUB_SHA: "0123456789abcdef0123456789abcdef01234567",
      GITHUB_STEP_SUMMARY: s.summary,
      PATH: process.env.PATH ?? "",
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

const solvedPage = (title: string) => page(title, SOLVED_STATUS);
const calls = (s: Setup): { goal: string; args: string[]; cwd: string }[] =>
  readFileSync(s.log, "utf8").trim().split("\n").map((entry) => JSON.parse(entry));
const readAll = (root: string): string[] =>
  readdirSync(root, { recursive: true, encoding: "utf8" }).flatMap((file) => {
    try {
      return [readFileSync(join(root, file), "utf8")];
    } catch {
      return [];
    }
  });

test("V75: elke screenshot krijgt het nummer van zijn eigen stap, ook als ids niet op volgorde staan en stappen zonder screenshot ertussen zitten", async (t) => {
  // De ids staan niet alfabetisch; stap 2 (snapshot) en stap 4 (wacht) krijgen geen screenshot.
  const ids: [string, string][] = [
    ["toolu_zzz", "browser_navigate"],
    ["toolu_mid", "browser_snapshot"],
    ["toolu_aaa", "browser_click"],
    ["toolu_wait", "browser_wait_for"],
    ["toolu_bbb", "browser_press_key"],
  ];
  const files = (tag: string): Record<string, string> => ({
    "page-1.yml": solvedPage("landhuis-6x6"),
    "stappen/toolu_zzz.png": `${tag}-zzz`,
    "stappen/toolu_aaa.png": `${tag}-aaa`,
    "stappen/toolu_bbb.png": `${tag}-bbb`,
  });
  const s = setup({
    "doel-1": { files: files("een"), lines: steps(...ids) },
    "doel-2": { files: { ...files("twee"), "page-1.yml": solvedPage("preview:3") }, lines: steps(...ids) },
  });
  t.after(() => rmSync(s.dir, { recursive: true, force: true }));
  await runExplore(options(s));
  for (const [goal, tag] of [["doel-1", "een"], ["doel-2", "twee"]] as const) {
    const dir = join(s.outDir, goal, "stappen");
    assert.deepEqual(readdirSync(dir).sort(), ["stap-001.png", "stap-003.png", "stap-005.png"], goal);
    assert.equal(readFileSync(join(dir, "stap-001.png"), "utf8"), `${tag}-zzz`, `${goal}: stap 1 hoort bij toolu_zzz`);
    assert.equal(readFileSync(join(dir, "stap-003.png"), "utf8"), `${tag}-aaa`, `${goal}: stap 3 hoort bij toolu_aaa`);
    assert.equal(readFileSync(join(dir, "stap-005.png"), "utf8"), `${tag}-bbb`, `${goal}: stap 5 hoort bij toolu_bbb`);
  }
  const report = readFileSync(join(s.outDir, "report.md"), "utf8");
  for (const [number, tool] of [[1, "browser_navigate"], [3, "browser_click"], [5, "browser_press_key"]] as const) {
    const n = String(number).padStart(3, "0");
    assert.match(report, new RegExp(`^${number}\\. \`${tool}\`[^\\n]*\\n {3}Resultaat: [^\\n]*screenshot na de stap: \\[stap-${n}\\.png\\]\\(doel-1/stappen/stap-${n}\\.png\\)`, "m"));
  }
  assert.match(report, /^2\. `browser_snapshot`[^\n]*\n {3}Resultaat: (?:(?!screenshot na de stap)[^\n])*\n/m, "een snapshot heeft geen screenshot");
  assert.match(report, /^4\. `browser_wait_for`[^\n]*\n {3}Resultaat: (?:(?!screenshot na de stap)[^\n])*\n/m);
  assert.match(report, /\*\*Screenshots na de stappen:\*\* 3, /);
  assert.match(report, /\*\*Screenshots van de agent:\*\* geen\n/, "de screenshots na de stappen staan niet nog eens bij die van de agent");
});

test("V75: een stap waarvan de screenshot ontbreekt zegt dat in het rapport, en een ander bestand krijgt zijn nummer niet", async (t) => {
  const files = { "page-1.yml": solvedPage("landhuis-6x6"), "stappen/toolu_b.png": "b" };
  const lines = steps(["toolu_a", "browser_click"], ["toolu_b", "browser_click"]);
  const s = setup({ "doel-1": { files, lines }, "doel-2": { files: { ...files, "page-1.yml": solvedPage("preview:3") }, lines } });
  t.after(() => rmSync(s.dir, { recursive: true, force: true }));
  await runExplore(options(s));
  assert.deepEqual(readdirSync(join(s.outDir, "doel-1", "stappen")), ["stap-002.png"]);
  const report = readFileSync(join(s.outDir, "report.md"), "utf8");
  assert.match(report, /^1\. `browser_click`[^\n]*\n {3}Resultaat: [^\n]*screenshot na de stap: ontbreekt/m);
  assert.match(report, /^2\. `browser_click`[^\n]*\n {3}Resultaat: [^\n]*\[stap-002\.png\]/m);
});

test("V75: een id van een tool-aanroep met een pad erin (../) is nooit de naam van een bestand dat de runner verplaatst", async (t) => {
  const files = {
    "page-1.yml": solvedPage("landhuis-6x6"),
    // Zou de naam `stappen/../buiten.png` ooit worden gebruikt, dan was dit bestand verplaatst.
    "buiten.png": "mijn",
    "stappen/zonder-id-1.png": "volgnummer",
  };
  const lines = steps(["../buiten", "browser_click"]);
  const s = setup({ "doel-1": { files, lines }, "doel-2": { files: { "page-1.yml": solvedPage("preview:3") }, lines: steps() } });
  t.after(() => rmSync(s.dir, { recursive: true, force: true }));
  await runExplore(options(s));
  const dir = join(s.outDir, "doel-1");
  assert.equal(readFileSync(join(dir, "buiten.png"), "utf8"), "mijn");
  assert.ok(!existsSync(join(dir, "stappen", "stap-001.png")), "een bestand kreeg het nummer van een stap zonder geldig id");
  const report = readFileSync(join(s.outDir, "report.md"), "utf8");
  assert.match(report, /^1\. `browser_click`[^\n]*\n {3}Resultaat: [^\n]*screenshot na de stap: ontbreekt/m);
  // Wat niet bij een stap hoort, gaat niet verloren: het staat bij de screenshots van de agent.
  assert.match(report, /\*\*Screenshots van de agent:\*\* [^\n]*\[buiten\.png\]\(doel-1\/buiten\.png\)[^\n]*\[stappen\/zonder-id-1\.png\]\(doel-1\/stappen\/zonder-id-1\.png\)/);
  assert.match(report, /\*\*Screenshots na de stappen:\*\* 0, /);
});

test("V75: een screenshot die het tussenstuk als te laat meldde, staat bij zijn stap als 'mogelijk te laat'; een te late screenshot zonder stap verandert niets", async (t) => {
  const files = { "page-1.yml": solvedPage("landhuis-6x6"), "stappen/toolu_a.png": "a", "stappen/toolu_b.png": "b" };
  const lines = steps(["toolu_a", "browser_click"], ["toolu_b", "browser_click"]);
  const late = ["stappen/toolu_b.png", "stappen/zonder-id-9.png", "geen-png"];
  const s = setup({ "doel-1": { files, lines, late }, "doel-2": { files: { ...files, "page-1.yml": solvedPage("preview:3") }, lines } });
  t.after(() => rmSync(s.dir, { recursive: true, force: true }));
  const { runs } = await runExplore(options(s));
  assert.deepEqual(runs.map((run) => run.lateStepScreenshots), [[2], []]);
  const report = readFileSync(join(s.outDir, "report.md"), "utf8");
  const goal1 = report.slice(report.indexOf("<summary>Doel 1"), report.indexOf("<summary>Doel 2"));
  assert.match(goal1, /^1\. `browser_click`[^\n]*\n {3}Resultaat: (?:(?!mogelijk te laat)[^\n])*\n/m);
  assert.match(goal1, /^2\. `browser_click`[^\n]*\n {3}Resultaat: [^\n]*\[stap-002\.png\]\(doel-1\/stappen\/stap-002\.png\) \(mogelijk te laat: /m);
  assert.doesNotMatch(report.slice(report.indexOf("<summary>Doel 2")), /mogelijk te laat/);
});

test("V75: het tussenstuk staat in de configuratie van Claude Code, en zijn screenshots landen in de map waar de runner ze zoekt", async (t) => {
  const lines = steps(["toolu_a", "browser_click"]);
  const s = setup({
    "doel-1": { files: { "page-1.yml": solvedPage("landhuis-6x6") }, lines },
    "doel-2": { files: { "page-1.yml": solvedPage("preview:3") }, lines },
  });
  t.after(() => rmSync(s.dir, { recursive: true, force: true }));
  const o = options(s);
  await runExplore(o);
  for (const call of calls(s)) {
    const mcpPath = call.args[call.args.indexOf("--mcp-config") + 1]!;
    const mcp = JSON.parse(readFileSync(mcpPath, "utf8")) as { mcpServers: Record<string, { command: string; args: string[] }> };
    assert.deepEqual(Object.keys(mcp.mcpServers), ["playwright"], "alleen Playwright-MCP, via het tussenstuk");
    const server = mcp.mcpServers.playwright!;
    assert.equal(server.command, process.execPath);
    assert.deepEqual(server.args.slice(0, 2), [o.mcpProxy, "--te-laat"]);
    assert.equal(server.args[2], join(s.configDir, `${call.goal}-te-laat.txt`), "de lijst met te late screenshots staat buiten het artefact");
    assert.deepEqual(server.args.slice(3, 6), [o.mcpBin, "--config", server.args[5]]);
    assert.equal(server.args.length, 6);
    const playwright = JSON.parse(readFileSync(server.args[5]!, "utf8")) as { outputDir: string; imageResponses: string };
    assert.equal(playwright.outputDir, call.cwd, `${call.goal}: de screenshots van het tussenstuk landen niet in de map die de runner doorzoekt`);
    assert.equal(call.cwd, join(s.outDir, call.goal));
    assert.equal(playwright.imageResponses, "omit", "een screenshot gaat nooit als plaatje naar de agent");
    assert.ok(!JSON.stringify(mcp).includes(SECRET) && !readFileSync(server.args[5]!, "utf8").includes(SECRET));
  }
});

test("V75: een geheim in een bestand in de submap stappen (tekst, JSON of snapshot) wordt weggelakt en maakt het doel niet gehaald", async (t) => {
  const lines = steps(["toolu_a", "browser_click"]);
  const clean = { "page-1.yml": solvedPage("landhuis-6x6") };
  for (const [file, body] of [
    ["stappen/notitie.txt", `token ${TOKEN}`],
    ["stappen/netwerk.json", JSON.stringify({ header: { "x-vercel-protection-bypass": SECRET } })],
    ["stappen/diep/page-9.yml", `- generic: "${SECRET}"`],
  ] as const) {
    const s = setup({
      "doel-1": { files: { ...clean, [file]: body }, lines },
      "doel-2": { files: { "page-1.yml": solvedPage("preview:3") }, lines },
    });
    t.after(() => rmSync(s.dir, { recursive: true, force: true }));
    const outcome = await runExplore(options(s));
    const written = [...readAll(s.outDir), readFileSync(s.summary, "utf8")].join("\n");
    assert.ok(!written.includes(SECRET) && !written.includes(TOKEN), `${file}: een geheim staat nog in het artefact`);
    assert.ok(written.includes("***"), `${file}: er is niets weggelakt, de test bewijst niets`);
    assert.equal(outcome.runs[0]!.verdict.reached, false, file);
    assert.match(readFileSync(join(s.outDir, "report.md"), "utf8"), /er stond een geheim in de uitvoer van de sessie/);
  }
});

test("V75: een snapshot in een submap telt als pagina van de sessie, maar alleen met de kop van de puzzel van het doel", async (t) => {
  const lines = [
    init(),
    toolUse("t1", "browser_navigate", { url: `${PREVIEW}/` }),
    toolResult("t1", clickResult(`await page.goto('${PREVIEW}/');`, `${PREVIEW}/`)),
    toolUse("t2", "browser_click", { target: "e12" }),
    toolResult("t2", clickResult("await page.getByRole('link', { name: 'landhuis-6x6' }).click();")),
    result("Klaar.\nOORDEEL: GEHAALD"),
  ];
  const other = steps();
  for (const [title, reached] of [["landhuis-6x6", true], ["een-andere-pagina", false]] as const) {
    const s = setup({
      "doel-1": { files: { "stappen/diep/page-1.yml": page(title, SOLVED_STATUS) }, lines },
      "doel-2": { files: {}, lines: other },
    });
    t.after(() => rmSync(s.dir, { recursive: true, force: true }));
    const outcome = await runExplore(options(s));
    assert.equal(outcome.runs[0]!.verdict.reached, reached, title);
  }
});
