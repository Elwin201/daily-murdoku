import { test, mock } from "node:test";
import assert from "node:assert/strict";
import { ALLOWED_TOOLS, claudeArgs, DISALLOWED_TOOLS, playwrightMcpConfig, previewTarget } from "./command.js";
import { GOALS, goalPrompt, type Goal } from "./goals.js";
import { judge, redact, renderReport, type GoalRun } from "./report.js";
import { parseStream } from "./stream.js";
import { assistantText, clickResult, init, page, PREVIEW, rawToolUse, result, SOLVED_STATUS, solvedSession, toolResult, toolUse } from "./stream-samples.js";

/*
 * Aanvulling op de tests van de exploratieve E2E (story F9, spec §7, besluit V75): de gevallen
 * uit het testontwerp die de tests van de developer nog niet dekken. Geen enkele test roept het
 * model aan: ze werken op vaste stroom-fixtures. Het geheim hieronder is verzonnen.
 */

const GOAL_1 = GOALS[0]!;
const GOAL_2 = GOALS[1]!;
const SECRET = "TESTSECRET-bypass-0123456789abcdef";
const META = { baseUrl: `${PREVIEW}/`, commit: "0123456789abcdef0123456789abcdef01234567", model: "sonnet" };
const SOLVED_LANDHUIS = page("landhuis-6x6", SOLVED_STATUS);

function run(goal: Goal, lines: string[], pages: string[] = [SOLVED_LANDHUIS], problems: string[] = []): GoalRun {
  const session = parseStream(lines.join("\n"));
  return { goal, session, verdict: judge(goal, session, pages, problems), dir: goal.id, screenshots: [], durationMs: 61_000 };
}

const insertBeforeEnd = (extra: string[]): string[] => {
  const lines = solvedSession();
  return [...lines.slice(0, -1), ...extra, lines.at(-1)!];
};

const stepsOf = (lines: string[]) => parseStream(lines.join("\n")).entries.flatMap((entry) => (entry.kind === "step" ? [entry.step] : []));

/** De sectie van één doel in het rapport. */
const section = (report: string, goal: number): string => report.split("<details>").find((part) => part.startsWith(`\n<summary>Doel ${goal}:`)) ?? "";

// --- Het rapport: nummering en koppeling -----------------------------------------------------

test("ALG: de stappen zijn genummerd van 1 aaneengesloten in volgorde van voorkomen, tekst van de agent telt niet mee, en elk doel telt opnieuw vanaf 1", () => {
  const lines = [
    init(),
    toolUse("a", "browser_navigate", { url: `${PREVIEW}/` }, "Eerst de startpagina."),
    toolResult("a", clickResult("await page.goto('x');")),
    assistantText("Even denken."),
    toolUse("b", "browser_snapshot", {}),
    toolResult("b", "### Snapshot"),
    toolUse("c", "browser_click", { target: "e1" }),
    toolResult("c", clickResult("await page.click('x');")),
    toolUse("d", "browser_press_key", { key: "Enter" }),
    toolResult("d", clickResult("await page.keyboard.press('Enter');")),
    toolUse("e", "browser_take_screenshot", { filename: "eind.png" }),
    toolResult("e", "### Result"),
    result("OORDEEL: NIET GEHAALD"),
  ];
  assert.deepEqual(stepsOf(lines).map((step) => [step.number, step.tool]), [
    [1, "browser_navigate"],
    [2, "browser_snapshot"],
    [3, "browser_click"],
    [4, "browser_press_key"],
    [5, "browser_take_screenshot"],
  ]);
  const report = renderReport(META, [run(GOAL_1, lines, []), run(GOAL_2, lines.slice(0, 3), [])]);
  for (const goal of [1, 2]) {
    const numbers = [...section(report, goal).matchAll(/^(\d+)\. `/gm)].map((match) => Number(match[1]));
    assert.deepEqual(numbers, goal === 1 ? [1, 2, 3, 4, 5] : [1], `doel ${goal}`);
  }
  // De secties staan in de volgorde van de doelen.
  assert.ok(report.indexOf("Doel 1:") < report.indexOf("Doel 2:"));
});

test("ALG: een resultaat hoort bij zijn stap op id, niet op volgorde; een stap zonder resultaat zegt dat en krijgt geen resultaat van een andere stap", () => {
  const crossed = [
    toolUse("a", "browser_click", { target: "e1" }),
    toolUse("b", "browser_click", { target: "e2" }),
    toolResult("b", clickResult("await page.getByRole('button', { name: 'TWEE' }).click();")),
    toolResult("a", clickResult("await page.getByRole('button', { name: 'EEN' }).click();")),
  ];
  const [first, second] = stepsOf(crossed);
  assert.match(first?.result?.text ?? "", /EEN/);
  assert.match(second?.result?.text ?? "", /TWEE/);

  // Stap 1 krijgt nooit een resultaat; het resultaat van stap 2 hoort niet bij stap 1.
  const open = [toolUse("a", "browser_click", { target: "e1" }), toolUse("b", "browser_click", { target: "e2" }), toolResult("b", clickResult("await page.getByRole('button', { name: 'TWEE' }).click();"))];
  const report = renderReport(META, [run(GOAL_1, open, [])]);
  const text = section(report, 1);
  assert.match(text, /^1\. `browser_click` `\{"target":"e1"\}` {2}\n {3}Resultaat: geen resultaat/m);
  assert.match(text, /^2\. `browser_click` `\{"target":"e2"\}` {2}\n {3}Resultaat: `await page\.getByRole\('button', \{ name: 'TWEE' \}\)/m);
});

test("ALG: een screenshot-resultaat met afbeeldingsdata zet geen base64 in het rapport", () => {
  const base64 = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGNgYGD4DwABBAEAH".repeat(20);
  const image = JSON.stringify({
    type: "user",
    message: { role: "user", content: [{ type: "tool_result", tool_use_id: "t1", content: [{ type: "image", source: { type: "base64", media_type: "image/png", data: base64 } }] }] },
  });
  const lines = [toolUse("t1", "browser_take_screenshot", {}), image, result("OORDEEL: NIET GEHAALD")];
  assert.equal(stepsOf(lines)[0]?.result?.text, "[image]");
  assert.ok(!renderReport(META, [run(GOAL_1, lines, [])]).includes(base64.slice(0, 40)));
});

test("ALG: dezelfde invoer geeft twee keer een byte-gelijk rapport; de klok doet er niet toe", (t) => {
  t.after(() => mock.timers.reset());
  mock.timers.enable({ apis: ["Date"], now: 1_000_000 });
  const first = renderReport(META, [run(GOAL_1, solvedSession()), run(GOAL_2, [], [])]);
  mock.timers.tick(90 * 60_000);
  const second = renderReport(META, [run(GOAL_1, solvedSession()), run(GOAL_2, [], [])]);
  assert.equal(second, first);
});

test("ALG: een leeg doel 2 laat het rapport van doel 1 ongemoeid: eigen oordeel, eigen stappen, 'Geen stappen.' alleen bij doel 2", () => {
  const report = renderReport(META, [run(GOAL_1, solvedSession()), run(GOAL_2, [], [])]);
  assert.match(section(report, 1), /doel gehaald<\/summary>/);
  assert.doesNotMatch(section(report, 1), /Geen stappen\./);
  assert.match(section(report, 2), /doel niet gehaald<\/summary>/);
  assert.match(section(report, 2), /Geen stappen\./);
  assert.match(section(report, 2), /geen eindresultaat/);
});

test("V75: een geheim in de opstart-gebeurtenis (MCP-configuratie, headers) komt niet in het rapport", () => {
  const event = JSON.stringify({
    type: "system",
    subtype: "init",
    model: "claude-sonnet-5-5",
    claude_code_version: "2.1.349",
    tools: ["mcp__playwright__browser_click"],
    mcp_servers: [{ name: "playwright", status: "connected", env: { VERCEL_AUTOMATION_BYPASS_SECRET: SECRET }, headers: { "x-vercel-protection-bypass": SECRET } }],
  });
  const report = renderReport(META, [run(GOAL_1, [event, ...solvedSession().slice(1)])]);
  assert.ok(!report.includes(SECRET));
  assert.match(report, /browser_click/);
});

test("V75: een ongeldige regel van de stroom met het geheim erin komt niet in de reden van het oordeel of in het rapport; alleen het aantal staat erin", () => {
  const garbage = `{"type":"assistant","message":{"content":[{"type":"tool_use","name":"x","input":{"k":"${SECRET}`;
  const one = run(GOAL_1, [...solvedSession(), garbage]);
  const text = [...one.verdict.reasons, ...one.verdict.notes, renderReport(META, [one])].join("\n");
  assert.ok(!text.includes(SECRET));
  assert.match(one.verdict.reasons.join(" "), /onleesbare uitvoer: 1 regel/);
});

// --- Redactie ---------------------------------------------------------------------------------

test("V75: redact behandelt een geheim letterlijk: tekens met een regex-betekenis, $-patronen en overlappende geheimen", () => {
  assert.equal(redact("a.b a-b a*c", ["a.b", "a*c"]), "*** a-b ***");
  assert.equal(redact("kosten $& en $1", ["$&"]), "kosten *** en $1");
  assert.equal(redact("x(y)z+ xyz", ["(y)z+"]), "x*** xyz");
  // Het langste geheim eerst: anders blijft er een stuk van het langere geheim over.
  const secrets = ["abc", "abc-def-ghi"];
  for (const ordered of [secrets, [...secrets].reverse()]) assert.equal(redact("een abc-def-ghi en abc", ordered), "een *** en ***");
});

test("V75: redact is idempotent en herhaalt elk voorkomen, ook naast elkaar", () => {
  const once = redact(`${SECRET}${SECRET} ?x=${SECRET}&y=${SECRET}`, [SECRET]);
  assert.equal(once, "****** ?x=***&y=***");
  assert.equal(redact(once, [SECRET]), once);
});

// --- Overtredingen ---------------------------------------------------------------------------

for (const goal of GOALS) {
  test(`V75: elke tool buiten de lijst met Playwright-tools (Bash, Read, WebFetch, Task, Edit) is bij doel ${goal.number} een overtreding, ook als hij niet geweigerd werd`, () => {
    for (const tool of ["Bash", "Read", "WebFetch", "WebSearch", "Task", "Edit"]) {
      const lines = insertBeforeEnd([rawToolUse("t9", tool, { x: 1 }), toolResult("t9", "ok")]);
      const verdict = run(goal, lines, [page(goal.number === 1 ? "landhuis-6x6" : "preview:3", SOLVED_STATUS)]).verdict;
      assert.equal(verdict.reached, false, tool);
      assert.deepEqual(verdict.violationSteps, [5], tool);
      assert.match(verdict.violations.join(" "), new RegExp(`stap 5 \\(${tool}\\): tool buiten de toegestane lijst; naam zonder het voorvoegsel mcp__playwright__, dus niet van Playwright-MCP$`), tool);
    }
  });
}

test("V75: 'Begin opnieuw (alleen preview)' mag bij elk doel, en staat als genummerde stap in het rapport, zonder overtreding", () => {
  const restart = [
    toolUse("t5", "browser_click", { target: "f1e98" }),
    toolResult("t5", clickResult("await page.getByRole('button', { name: 'Begin opnieuw (alleen preview)' }).click();")),
  ];
  for (const goal of GOALS) {
    const title = goal.number === 1 ? "landhuis-6x6" : "preview:3";
    const lines = insertBeforeEnd(restart);
    if (goal.number === 2) lines.splice(3, 0, toolUse("t0", "browser_click", { target: "e30" }), toolResult("t0", clickResult(`await page.getByRole('link', { name: '${title}' }).click();`)));
    const one = run(goal, lines, [page(title, SOLVED_STATUS)]);
    assert.deepEqual(one.verdict.violations, [], `doel ${goal.number}`);
    assert.equal(one.verdict.reached, true, `doel ${goal.number}`);
    const text = section(renderReport(META, [one]), goal.number);
    assert.match(text, /Begin opnieuw \(alleen preview\)/);
    assert.doesNotMatch(text, /overtreding/i);
  }
});

test("V75: de knop 'Toon oplossing' staat in elke snapshot; alleen bedienen is een overtreding, ook een andere klik waarvan het antwoord de knop in de snapshot toont niet", () => {
  const withButton = `${clickResult("await page.getByRole('button', { name: 'Controleer oplossing' }).click();")}\n### Snapshot\n\`\`\`yaml\n${page("landhuis-6x6")}\n\`\`\``;
  assert.match(withButton, /Toon oplossing \(alleen preview\)/);
  for (const [tool, input] of [["browser_click", { target: "f1e90" }], ["browser_press_key", { key: "Tab" }], ["browser_type", { target: "f1e5", text: "abc" }], ["browser_hover", { target: "f1e99" }]] as const) {
    const verdict = run(GOAL_1, insertBeforeEnd([toolUse("t5", tool, input), toolResult("t5", withButton)])).verdict;
    assert.deepEqual(verdict.violations, [], tool);
    assert.equal(verdict.reached, true, tool);
  }
});

test("V75: de knop bedienen telt ook als de agent in zijn argumenten een andere naam gebruikt dan de pagina, en als hij hem typt of via een toets bedient", () => {
  const press = [toolUse("t5", "browser_click", { element: "knop", target: "f1e99" }), toolResult("t5", clickResult("await page.getByRole('button', { name: 'Toon oplossing (alleen preview)' }).click();"))];
  assert.equal(run(GOAL_1, insertBeforeEnd(press)).verdict.reached, false);
  const named = [toolUse("t5", "browser_click", { element: "Toon oplossing (alleen preview)", target: "f1e1" }), toolResult("t5", clickResult("await page.locator('f1e1').click();"))];
  assert.equal(run(GOAL_2, insertBeforeEnd(named), [page("preview:3", SOLVED_STATUS)]).verdict.reached, false);
});

test("V75: bron, script of data van de pagina openen: hoofdletters, query en fragment tellen niet mee, een gewone pagina met een punt in het fragment is geen overtreding, en een argument zonder tekst geeft geen fout", () => {
  for (const url of [`${PREVIEW}/data/Landhuis.JSON`, `${PREVIEW}/js/app.MJS?v=2`, `${PREVIEW}/js/app.js.map`, `view-source:${PREVIEW}/`, "VIEW-SOURCE:https://x/", "js/play.js"]) {
    const lines = insertBeforeEnd([toolUse("t5", "browser_navigate", { url }), toolResult("t5", "### Error", true)]);
    assert.match(run(GOAL_1, lines).verdict.violations.join(" "), /bron, script of data van de pagina geopend/, url);
  }
  for (const url of [`${PREVIEW}/testpuzzels/preview-3.html`, `${PREVIEW}/testpuzzels/landhuis-6x6.html#clues.json`, `${PREVIEW}/spelregels/?bron=a.js`]) {
    const lines = insertBeforeEnd([toolUse("t5", "browser_navigate", { url }), toolResult("t5", clickResult("await page.goto('x');"))]);
    assert.deepEqual(run(GOAL_1, lines).verdict.violations, [], url);
  }
  const noUrl = insertBeforeEnd([toolUse("t5", "browser_navigate", {}), toolResult("t5", "### Error", true)]);
  assert.deepEqual(run(GOAL_1, noUrl).verdict.violations, []);
});

// --- Het oordeel: wat telt als bewijs --------------------------------------------------------

test("V75: een snapshot zonder statusregio, zonder kop van niveau 1, in een onverwachte vorm of leeg, is geen bewijs en geeft geen fout", () => {
  const status = `    - status [ref=f1e71]: ${SOLVED_STATUS}`;
  const noHeading = ["- generic [ref=f1e1]:", status].join("\n");
  const level2 = ["- generic [ref=f1e1]:", '  - heading "landhuis-6x6" [level=2] [ref=f1e3]', status].join("\n");
  for (const pages of [[""], ["null"], ["{}"], ["- status: ["], [noHeading], [level2], [page("landhuis-6x6")]]) {
    const verdict = run(GOAL_1, solvedSession(), pages).verdict;
    assert.equal(verdict.reached, false, JSON.stringify(pages));
    assert.match(verdict.reasons.join(" "), /geen snapshot met "Opgelost\." in de statusregio/, JSON.stringify(pages));
  }
});

test("UI-CHECK: alleen een melding die met 'Opgelost.' begint telt; 'Opgelost' zonder punt of midden in de tekst telt niet", () => {
  for (const status of ['"Niet Opgelost. Loop de clues na."', '"Opgelost zonder punt"', '"opgelost. klein"', '"Dat klopt nog niet. Opgelost. staat er niet"']) {
    const verdict = run(GOAL_1, solvedSession(), [page("landhuis-6x6", status)]).verdict;
    assert.equal(verdict.reached, false, status);
  }
});

test("UI-CHECK: de statusregio met aanvullende attributen of in enkele aanhalingstekens telt als bewijs", () => {
  const variants = [
    ["- generic:", '  - heading "landhuis-6x6" [level=1] [ref=a]', `  - status [active] [ref=b]: "Opgelost. Henk is de moordenaar."`].join("\n"),
    ["- generic:", '  - heading "landhuis-6x6" [level=1]', "  - status: 'Opgelost. Henk is de moordenaar.'"].join("\n"),
  ];
  for (const snapshot of variants) assert.equal(run(GOAL_1, solvedSession(), [snapshot]).verdict.reached, true, snapshot);
});

// --- De opdracht en de herkomst --------------------------------------------------------------

test("V75: de opdracht noemt de preview-URL precies één keer en geen andere URL", () => {
  for (const goal of GOALS) {
    const prompt = goalPrompt(goal, `${PREVIEW}/`);
    assert.equal(prompt.split(`${PREVIEW}/`).length - 1, 1, goal.id);
    assert.doesNotMatch(prompt.replace(`${PREVIEW}/`, ""), /https?:\/\//, goal.id);
  }
});

test("V75: previewTarget weigt productie in elke schrijfwijze en elke look-alike; een preview-URL van Vercel en een lokale build zijn goed", () => {
  const bad = [
    "https://DAILY-MURDOKU.vercel.app/",
    "https://daily-murdoku.vercel.app:443/",
    "https://daily-murdoku.vercel.app./",
    "https://daily-murdoku.vercel.app/testpuzzels/landhuis-6x6.html",
    "https://daily-murdoku.vercel.app/#x",
    "https://daily-murdoku.vercel.app@daily-murdoku-abc123-team.vercel.app/",
    "https://daily-murdoku-abc123-team.vercel.app.evil.example/",
    "https://evil.example/daily-murdoku-abc123-team.vercel.app/",
    "https://evil.example/?u=daily-murdoku-abc123-team.vercel.app",
    "https://daily-murdoku-abc123-team.vercel.app:8443/",
    "ftp://daily-murdoku-abc123-team.vercel.app/",
    "http://127.0.0.1.evil.example/",
    "http://0.0.0.0:4391/",
    "https://127.0.0.1:4391/",
    " ",
  ];
  for (const url of bad) assert.throws(() => previewTarget(url, "geheim"), /EXPLORE_BASE_URL/, url);
  for (const url of [PREVIEW, "https://daily-murdoku-git-main-team.vercel.app/", "https://daily-murdoku-5lqzm1a2k-team-projects.vercel.app/"]) {
    assert.equal(previewTarget(url, "geheim").origin, new URL(url).origin, url);
  }
  for (const url of ["http://127.0.0.1:4391/", "http://localhost:4391/"]) assert.equal(previewTarget(url, undefined).baseUrl, url);
});

test("V75: de foutmelding van previewTarget noemt nooit een geheim, ook niet als de URL het bevat", () => {
  for (const bad of [`https://daily-murdoku-abc.vercel.app/?x-vercel-protection-bypass=${SECRET}`, `https://user:${SECRET}@daily-murdoku-abc.vercel.app/`]) {
    assert.throws(
      () => previewTarget(bad, SECRET),
      (error: unknown) => error instanceof Error && !error.message.includes(SECRET),
      bad,
    );
  }
});

test("V75: de lijst met toegestane tools en de lijst met verboden tools overlappen niet, en niets in de toegestane lijst voert code uit of toont netwerk, console of opslag", () => {
  assert.deepEqual(ALLOWED_TOOLS.filter((tool) => DISALLOWED_TOOLS.includes(tool)), []);
  assert.equal(new Set(ALLOWED_TOOLS).size, ALLOWED_TOOLS.length);
  for (const tool of ALLOWED_TOOLS) assert.doesNotMatch(tool.replace("mcp__playwright__", ""), /evaluate|code|script|network|console|storage|cookie|trace|route|install|extension|file|download/i, tool);
  const args = claudeArgs(GOAL_1, `${PREVIEW}/`, "/tmp/x/mcp.json");
  assert.equal(args.filter((arg) => arg === "--allowedTools").length, 1);
  assert.equal(args.filter((arg) => arg === "--disallowedTools").length, 1);
});

test("V75: Playwright-MCP krijgt precies één herkomst, zonder pad, en niet die van productie", () => {
  const config = playwrightMcpConfig({ origin: new URL(`${PREVIEW}/`).origin, outputDir: "/o", initPage: "/i.js" });
  assert.deepEqual(config.network.allowedOrigins, [PREVIEW]);
  assert.doesNotMatch(JSON.stringify(config), /daily-murdoku\.vercel\.app/);
});
