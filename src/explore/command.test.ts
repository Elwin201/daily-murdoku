import { test } from "node:test";
import assert from "node:assert/strict";
import { ALLOWED_TOOLS, claudeArgs, DISALLOWED_TOOLS, mcpServerConfig, playwrightMcpConfig, previewTarget } from "./command.js";
import { TEST_SEEDS } from "../generated-test-puzzles.js";
import { GOALS, goalPrompt, VERDICT_GOAL_REACHED, VERDICT_GOAL_NOT_REACHED } from "./goals.js";

/*
 * Hoe de exploratieve E2E (story F9, besluit V75) Claude Code en Playwright-MCP start: welke
 * doelen, welke opdracht, welk model en welke tools. Geen spec-regel van de puzzel: ALG.
 */

const PREVIEW = "https://daily-murdoku-abc123-team.vercel.app/";

test("ALG: er zijn precies twee doelen: landhuis-6x6 oplossen en via de startpagina een gegenereerde testpuzzel oplossen", () => {
  assert.deepEqual(GOALS.map((goal) => goal.id), ["doel-1", "doel-2"]);
  assert.match(GOALS[0]!.task, /landhuis-6x6/);
  assert.match(GOALS[1]!.task, /startpagina/);
  assert.match(GOALS[1]!.task, /gegenereerde testpuzzel/);
  for (const goal of GOALS) {
    assert.match(goal.task, /"Opgelost\."/, goal.id);
    assert.ok(goal.maxTurns >= 40 && goal.maxTurns <= 80, `${goal.id}: ${goal.maxTurns}`);
  }
  // Welke puzzel telt: bij doel 1 alleen landhuis-6x6, bij doel 2 alleen een gegenereerde testpuzzel, via de lijst.
  assert.equal(GOALS[0]!.puzzle("landhuis-6x6"), true);
  assert.equal(GOALS[0]!.puzzle("feest-6x6"), false);
  for (const seed of TEST_SEEDS) assert.equal(GOALS[1]!.puzzle(seed), true, seed);
  for (const title of ["landhuis-6x6", "tuinhuis-4x4", "preview:11", "daily-murdoku:2026-12-21"]) assert.equal(GOALS[1]!.puzzle(title), false, title);
  assert.deepEqual(GOALS.map((goal) => goal.viaStartPage), [false, true]);
});

test("ALG: de opdracht noemt de preview-URL, het doel, het verbod op 'Toon oplossing', het screenshot en het vaste oordeel als laatste regel", () => {
  for (const goal of GOALS) {
    const prompt = goalPrompt(goal, PREVIEW);
    assert.ok(prompt.includes(PREVIEW), goal.id);
    assert.ok(prompt.includes(goal.task), goal.id);
    assert.match(prompt, /Toon oplossing \(alleen preview\)/, goal.id);
    assert.match(prompt, /browser_take_screenshot/, goal.id);
    assert.ok(prompt.includes(VERDICT_GOAL_REACHED) && prompt.includes(VERDICT_GOAL_NOT_REACHED), goal.id);
    assert.doesNotMatch(prompt, /daily-murdoku\.vercel\.app/, goal.id);
  }
  for (const goal of GOALS) {
    assert.match(goalPrompt(goal, PREVIEW), /"Opgelost\. …"/, goal.id);
    // Bij vastlopen mag de agent opnieuw beginnen (besluit V75).
    assert.match(goalPrompt(goal, PREVIEW), /"Begin opnieuw \(alleen preview\)" gebruiken/, goal.id);
  }
});

test("V77: de opdracht noemt precies de toegestane tools en zegt dat elke andere tool, ook een geweigerde poging, het doel laat mislukken", () => {
  const prefix = "- Je hebt alleen deze tools: ";
  for (const goal of GOALS) {
    const lines = goalPrompt(goal, PREVIEW).split("\n");
    const toolLines = lines.filter((line) => line.startsWith(prefix));
    assert.equal(toolLines.length, 1, goal.id);
    const listed = toolLines[0]!.slice(prefix.length).split(". ")[0]!.split(", ");
    assert.deepEqual(listed, [...ALLOWED_TOOLS], goal.id);
    const prompt = lines.join("\n");
    // Geen verboden tool staat als beschikbaar in de opdracht, alleen als verbod.
    for (const tool of DISALLOWED_TOOLS) assert.ok(!listed.includes(tool), `${goal.id}: ${tool}`);
    assert.match(prompt, /Draai geen script of code in de pagina en probeer het ook niet/, goal.id);
    assert.match(prompt, /browser_evaluate/, goal.id);
    assert.match(prompt, /browser_run_code_unsafe/, goal.id);
    assert.match(prompt, /broncode, scripts, opslag, console of netwerkverkeer/, goal.id);
    assert.match(prompt, /Elke poging met een andere tool, ook een poging die wordt geweigerd, is een overtreding: dan is het doel niet gehaald\./, goal.id);
  }
});

test("ALG: alleen een preview-URL is een doel: nooit productie, nooit een andere site, geen query of inloggegevens", () => {
  assert.deepEqual(previewTarget(PREVIEW, "geheim"), { baseUrl: PREVIEW, origin: "https://daily-murdoku-abc123-team.vercel.app" });
  for (const bad of [
    "https://daily-murdoku.vercel.app/",
    "https://daily-murdoku.vercel.app",
    // Productie op GitHub Pages (besluit V83).
    "https://elwin201.github.io/daily-murdoku/",
    "https://elwin201.github.io/",
    "https://example.com/",
    "http://daily-murdoku-abc.vercel.app/",
    "https://daily-murdoku-abc.vercel.app/?x-vercel-protection-bypass=1",
    "https://a:b@daily-murdoku-abc.vercel.app/",
    "geen url",
    "",
  ]) {
    assert.throws(() => previewTarget(bad, "geheim"), /EXPLORE_BASE_URL/, bad);
  }
});

test("ALG: tegen de preview is het bypass-geheim verplicht; lokaal (127.0.0.1) mag het ontbreken", () => {
  assert.throws(() => previewTarget(PREVIEW, undefined), /VERCEL_AUTOMATION_BYPASS_SECRET/);
  assert.throws(() => previewTarget(PREVIEW, "  "), /VERCEL_AUTOMATION_BYPASS_SECRET/);
  assert.deepEqual(previewTarget("http://127.0.0.1:4391/", undefined), { baseUrl: "http://127.0.0.1:4391/", origin: "http://127.0.0.1:4391" });
  // De foutmelding noemt nooit de waarde van het geheim.
  try {
    previewTarget("https://daily-murdoku.vercel.app/", "zeer-geheim-42");
  } catch (error) {
    assert.doesNotMatch(String(error), /zeer-geheim-42/);
  }
});

test("ALG: Claude Code draait headless met Sonnet, stream-json, een maximum aan beurten en budget, en zonder eigen tools", () => {
  const args = claudeArgs(GOALS[0]!, PREVIEW, "/tmp/x/mcp.json");
  const value = (flag: string): string | undefined => {
    const at = args.indexOf(flag);
    return at === -1 ? undefined : args[at + 1];
  };
  assert.equal(args[0], "-p");
  assert.equal(args[1], goalPrompt(GOALS[0]!, PREVIEW));
  assert.equal(value("--model"), "sonnet");
  assert.equal(value("--output-format"), "stream-json");
  assert.ok(args.includes("--verbose"));
  assert.equal(value("--max-turns"), String(GOALS[0]!.maxTurns));
  assert.ok(Number(value("--max-budget-usd")) > 0);
  assert.equal(value("--mcp-config"), "/tmp/x/mcp.json");
  assert.ok(args.includes("--strict-mcp-config"));
  assert.equal(value("--tools"), "");
  assert.equal(value("--permission-mode"), "dontAsk");
  assert.equal(value("--setting-sources"), "");
  assert.ok(args.includes("--no-session-persistence"));
  // --bare leest het abonnementstoken niet; een API-sleutel zou voorgaan (besluit V75).
  assert.ok(!args.includes("--bare"));
  assert.doesNotMatch(args.join(" "), /ANTHROPIC_API_KEY|dangerously|bypassPermissions/);
});

test("ALG: alleen een vaste lijst Playwright-tools is toegestaan; code uitvoeren, netwerk en console zijn verboden", () => {
  const args = claudeArgs(GOALS[0]!, PREVIEW, "/tmp/x/mcp.json");
  const allowed = args[args.indexOf("--allowedTools") + 1]!.split(",");
  const disallowed = args[args.indexOf("--disallowedTools") + 1]!.split(",");
  assert.deepEqual(allowed, [...ALLOWED_TOOLS]);
  assert.deepEqual(disallowed, [...DISALLOWED_TOOLS]);
  for (const tool of allowed) assert.match(tool, /^mcp__playwright__browser_[a-z_]+$/);
  for (const tool of ["navigate", "snapshot", "click", "press_key", "type", "wait_for", "take_screenshot"]) {
    assert.ok(allowed.includes(`mcp__playwright__browser_${tool}`), tool);
  }
  for (const tool of ["evaluate", "run_code_unsafe", "network_requests", "network_request", "console_messages", "file_upload"]) {
    assert.ok(disallowed.includes(`mcp__playwright__browser_${tool}`), tool);
    assert.ok(!allowed.includes(`mcp__playwright__browser_${tool}`), tool);
  }
  for (const tool of ["Bash", "Read", "Write", "Edit", "WebFetch", "WebSearch"]) assert.ok(!allowed.includes(tool), tool);
});

test("V75: de MCP-configuratie start alleen Playwright-MCP, via het tussenstuk dat na elke stap een screenshot maakt, en bevat geen geheim", () => {
  const config = mcpServerConfig({
    node: "/usr/bin/node",
    proxy: "/repo/dist/explore/mcp-proxy.js",
    mcpBin: "/opt/tools/node_modules/.bin/playwright-mcp",
    playwrightConfig: "/tmp/x/playwright.json",
    lateLog: "/tmp/x/doel-1-te-laat.txt",
  });
  assert.deepEqual(Object.keys(config.mcpServers), ["playwright"]);
  assert.deepEqual(config.mcpServers.playwright, {
    command: "/usr/bin/node",
    args: [
      "/repo/dist/explore/mcp-proxy.js",
      "--te-laat",
      "/tmp/x/doel-1-te-laat.txt",
      "/opt/tools/node_modules/.bin/playwright-mcp",
      "--config",
      "/tmp/x/playwright.json",
    ],
  });
});

test("ALG: Playwright-MCP draait Chromium headless en geïsoleerd, alleen naar de herkomst van de preview, zonder trace, video of afbeeldingen naar het model", () => {
  const config = playwrightMcpConfig({ origin: "https://daily-murdoku-abc123-team.vercel.app", outputDir: "/out/doel-1", initPage: "/repo/dist/explore/init-page.js" });
  assert.equal(config.browser.browserName, "chromium");
  assert.equal(config.browser.isolated, true);
  assert.equal(config.browser.launchOptions.headless, true);
  assert.deepEqual(config.browser.initPage, ["/repo/dist/explore/init-page.js"]);
  assert.deepEqual(config.network.allowedOrigins, ["https://daily-murdoku-abc123-team.vercel.app"]);
  assert.equal(config.outputDir, "/out/doel-1");
  assert.equal(config.imageResponses, "omit");
  assert.equal(config.webmcp, false);
  const text = JSON.stringify(config);
  assert.doesNotMatch(text, /extraHTTPHeaders|x-vercel-protection-bypass|saveTrace|saveSession|recordVideo|saveVideo/);
});

test("V77: bij een doel via de startpagina zegt de opdracht dat de puzzel met een klik op zijn link in de lijst open moet, nooit via een zelf getypte URL; andere doelen krijgen die regel niet", () => {
  const clickLink = /- Open de puzzel met een klik op zijn link in de lijst op de startpagina\./;
  const noOwnUrl = /Typ of navigeer nooit zelf naar de URL van een puzzel: gebruik browser_navigate alleen voor de startpagina\./;
  const wrongPuzzle = /Kom je op een verkeerde puzzel, ga dan terug naar de startpagina en klik de goede link\./;
  const notReached = /Anders is het doel niet gehaald\./;
  const rules = [clickLink, noOwnUrl, wrongPuzzle, notReached];
  // De regel volgt uit het veld viaStartPage, niet uit het nummer of de id van het doel: draai het veld om.
  const variants = GOALS.flatMap((goal) => [goal, { ...goal, viaStartPage: !goal.viaStartPage }]);
  for (const goal of variants) {
    const prompt = goalPrompt(goal, PREVIEW);
    const label = `${goal.id} viaStartPage=${goal.viaStartPage}`;
    for (const rule of rules) {
      if (goal.viaStartPage) assert.match(prompt, rule, label);
      else assert.doesNotMatch(prompt, rule, label);
    }
    if (goal.viaStartPage) assert.equal(prompt.split("\n").filter((line) => clickLink.test(line)).length, 1, label);
  }
});
