import { test } from "node:test";
import assert from "node:assert/strict";
import { ANNOUNCEMENT_SOLUTION_SHOWN } from "../ui/play-state.js";
import { ALLOWED_TOOLS, DISALLOWED_TOOLS, OPT_IN_TOOLS } from "./tools.js";
import { GOALS, type Goal } from "./goals.js";
import { containsSecret, judge, redact, renderReport, secretValues, type GoalRun } from "./report.js";
import { parseStream } from "./stream.js";
import {
  assistantText,
  clickResult,
  init,
  page,
  PREVIEW,
  rawToolUse,
  result,
  SOLVED_STATUS,
  solvedSession,
  toolResult,
  toolUse,
} from "./stream-samples.js";

/*
 * De rapportmodule van de exploratieve E2E (story F9, spec §7, besluit V75): de stroom van
 * `claude -p --output-format stream-json` wordt een Markdown-rapport met per doel het oordeel en
 * elke tool-aanroep, genummerd, met argumenten en een kort resultaat. Het oordeel komt uit
 * bewijs op de pagina, niet uit wat de agent zegt. Geen spec-regel van de puzzel: ALG.
 */

const GOAL_1 = GOALS[0]!;
const GOAL_2 = GOALS[1]!;
const SOLVED_LANDHUIS = page("landhuis-6x6", SOLVED_STATUS);

function run(goal: Goal, lines: string[], pages: string[] = [SOLVED_LANDHUIS], problems: string[] = []): GoalRun {
  const session = parseStream(lines.join("\n"));
  return { goal, session, verdict: judge(goal, session, pages, problems), dir: goal.id, screenshots: ["eind.png"], durationMs: 61_000 };
}

const withEnding = (text: string, extra: Record<string, unknown> = {}): string[] => [...solvedSession().slice(0, -1), result(text, extra)];

const META = { baseUrl: `${PREVIEW}/`, commit: "0123456789abcdef0123456789abcdef01234567", model: "sonnet" };

// --- De stroom lezen ------------------------------------------------------------------------

test("ALG: de stroom-lezer vindt de opstart, elke tool-aanroep met zijn resultaat, de tekst van de agent en het eindresultaat", () => {
  const session = parseStream(solvedSession().join("\n"));
  assert.equal(session.init?.model, "claude-sonnet-5-5");
  assert.equal(session.init?.version, "2.1.349");
  assert.deepEqual(session.init?.tools, ["mcp__playwright__browser_navigate", "mcp__playwright__browser_click"]);
  const steps = session.entries.flatMap((entry) => (entry.kind === "step" ? [entry.step] : []));
  assert.deepEqual(
    steps.map((step) => [step.number, step.tool, step.id]),
    [
      [1, "browser_navigate", "t1"],
      [2, "browser_click", "t2"],
      [3, "browser_click", "t3"],
      [4, "browser_take_screenshot", "t4"],
    ],
  );
  assert.deepEqual(steps[1]?.input, { target: "e12" });
  assert.match(steps[1]?.result?.text ?? "", /getByRole\('link', \{ name: 'landhuis-6x6' \}\)/);
  assert.equal(steps[1]?.result?.isError, false);
  const texts = session.entries.flatMap((entry) => (entry.kind === "text" ? [entry.text] : []));
  assert.deepEqual(texts, ["Ik open landhuis-6x6."]);
  assert.equal(session.result?.subtype, "success");
  assert.equal(session.result?.numTurns, 12);
  assert.match(session.result?.text ?? "", /OORDEEL: GEHAALD$/);
  assert.equal(session.unreadableLines, 0);
});

test("ALG: de stroom-lezer neemt geen denkwerk van de agent op en slaat onbekende soorten regels over", () => {
  const session = parseStream([init(), JSON.stringify({ type: "rate_limit_event" }), assistantText("Nu de knop."), result("OORDEEL: NIET GEHAALD")].join("\n"));
  assert.deepEqual(session.entries, [{ kind: "text", text: "Nu de knop." }]);
  assert.equal(session.unreadableLines, 0);
});

test("ALG: een tool-resultaat als tekst in plaats van een lijst wordt ook gelezen", () => {
  const plain = JSON.stringify({ type: "user", message: { content: [{ type: "tool_result", tool_use_id: "t1", content: "kale tekst", is_error: true }] } });
  const session = parseStream([toolUse("t1", "browser_click", { target: "e1" }), plain].join("\n"));
  const step = session.entries[0];
  assert.ok(step?.kind === "step");
  assert.deepEqual(step.step.result, { text: "kale tekst", isError: true });
});

test("ALG: een lege stroom geeft een sessie zonder stappen en zonder eindresultaat", () => {
  for (const text of ["", "\n\n"]) {
    const session = parseStream(text);
    assert.deepEqual(session.entries, []);
    assert.equal(session.result, undefined);
    assert.equal(session.init, undefined);
    assert.equal(session.unreadableLines, 0);
  }
});

test("ALG: een afgebroken stroom houdt de stappen tot dan toe en telt de half geschreven regel als onleesbaar", () => {
  const lines = solvedSession().slice(0, 5);
  const session = parseStream(`${lines.join("\n")}\n{"type":"assistant","message":{"content":[{"type":"tool_u`);
  assert.equal(session.entries.filter((entry) => entry.kind === "step").length, 2);
  assert.equal(session.result, undefined);
  assert.equal(session.unreadableLines, 1);
});

// --- Het oordeel: bewijs, niet de claim van de agent -----------------------------------------------

test("ALG: doel 1 is gehaald als een snapshot van landhuis-6x6 in de statusregio 'Opgelost.' meldt en er geen overtreding is", () => {
  const verdict = run(GOAL_1, solvedSession()).verdict;
  assert.equal(verdict.reached, true);
  assert.equal(verdict.agentVerdict, "GEHAALD");
  assert.deepEqual(verdict.reasons, []);
  assert.deepEqual(verdict.violations, []);
  assert.deepEqual(verdict.notes, []);
  // Een melding zonder aanhalingstekens telt ook.
  assert.equal(run(GOAL_1, solvedSession(), [page("landhuis-6x6", "Opgelost. Henk is de moordenaar")]).verdict.reached, true);
});

test("ALG: een snapshot in het tool-resultaat telt net zo goed als een snapshot-bestand", () => {
  const inline = [...solvedSession().slice(0, -1), toolUse("t9", "browser_snapshot", {}), toolResult("t9", `### Snapshot\n\`\`\`yaml\n${SOLVED_LANDHUIS}\n\`\`\``), result("OORDEEL: GEHAALD")];
  assert.equal(run(GOAL_1, inline, []).verdict.reached, true);
});

test("ALG: zegt de agent GEHAALD zonder 'Opgelost.' in de statusregio, dan is het doel niet gehaald, met een opmerking", () => {
  for (const pages of [[], [page("landhuis-6x6", "Dat klopt nog niet. Loop de clues nog eens na.")], [`${page("landhuis-6x6")}\n- paragraph: Opgelost. staat hier niet in de statusregio`]]) {
    const verdict = run(GOAL_1, solvedSession(), pages).verdict;
    assert.equal(verdict.reached, false, JSON.stringify(pages));
    assert.match(verdict.reasons.join(" "), /geen snapshot met "Opgelost\." in de statusregio/);
    assert.match(verdict.notes.join(" "), /de agent zegt "OORDEEL: GEHAALD", maar het bewijs zegt doel niet gehaald/);
  }
});

test("ALG: zegt de agent NIET GEHAALD terwijl de pagina 'Opgelost.' meldt, dan beslist het bewijs: doel gehaald, met een opmerking", () => {
  const verdict = run(GOAL_1, withEnding("Ik weet het niet zeker.\nOORDEEL: NIET GEHAALD")).verdict;
  assert.equal(verdict.reached, true);
  assert.equal(verdict.agentVerdict, "NIET GEHAALD");
  assert.match(verdict.notes.join(" "), /maar het bewijs zegt doel gehaald/);
});

test("ALG: het eigen oordeel van de agent mag vet of tussen backticks staan, maar telt alleen als laatste regel", () => {
  assert.equal(run(GOAL_1, withEnding("Klaar.\n**OORDEEL: GEHAALD**\n")).verdict.agentVerdict, "GEHAALD");
  assert.equal(run(GOAL_1, withEnding("Klaar.\n`OORDEEL: NIET GEHAALD`")).verdict.agentVerdict, "NIET GEHAALD");
  const notLast = run(GOAL_1, withEnding("OORDEEL: GEHAALD\nToch nog een zin.")).verdict;
  assert.equal(notLast.agentVerdict, undefined);
  assert.match(notLast.notes.join(" "), /geen OORDEEL-regel/);
});

test("ALG: 'Opgelost.' op een andere puzzel dan die van het doel telt niet", () => {
  const verdict = run(GOAL_1, solvedSession(), [page("feest-6x6", SOLVED_STATUS)]).verdict;
  assert.equal(verdict.reached, false);
  assert.match(verdict.reasons.join(" "), /andere puzzel dan die van het doel: feest-6x6/);
  // Doel 2 vraagt een gegenereerde testpuzzel: een golden fixture telt niet.
  assert.equal(run(GOAL_2, solvedSession(), [SOLVED_LANDHUIS]).verdict.reached, false);
});

test("ALG: doel 2 is gehaald als een gegenereerde testpuzzel, geopend met een klik op zijn link op de startpagina, 'Opgelost.' meldt", () => {
  const viaLink = (name: string): string[] => [
    init(),
    toolUse("t1", "browser_navigate", { url: `${PREVIEW}/` }),
    toolResult("t1", clickResult(`await page.goto('${PREVIEW}/');`, `${PREVIEW}/`)),
    toolUse("t2", "browser_click", { target: "e30" }),
    toolResult("t2", clickResult(`await page.getByRole('link', { name: '${name}' }).click();`, `${PREVIEW}/testpuzzels/preview-3.html`)),
    result("OORDEEL: GEHAALD"),
  ];
  const solved = [page("preview:3", SOLVED_STATUS)];
  assert.equal(run(GOAL_2, viaLink("preview:3"), solved).verdict.reached, true);
  // Rechtstreeks naar de pagina, of via de link van een andere puzzel: niet via de lijst.
  const direct = [
    init(),
    toolUse("t1", "browser_navigate", { url: `${PREVIEW}/testpuzzels/preview-3.html` }),
    toolResult("t1", clickResult("await page.goto('…');")),
    result("OORDEEL: GEHAALD"),
  ];
  for (const lines of [direct, viaLink("preview:4")]) {
    const verdict = run(GOAL_2, lines, solved).verdict;
    assert.equal(verdict.reached, false);
    assert.match(verdict.reasons.join(" "), /niet geopend met een klik op zijn link in de lijst van de startpagina/);
  }
});

/** Doel 2: de startpagina, een klik op de link van `name`, dan `rest`, en het oordeel. */
const viaStartPage = (name: string, rest: string[] = []): string[] => [
  init(),
  toolUse("t1", "browser_navigate", { url: `${PREVIEW}/` }),
  toolResult("t1", clickResult(`await page.goto('${PREVIEW}/');`, `${PREVIEW}/`)),
  toolUse("t2", "browser_click", { target: "e30" }),
  toolResult("t2", clickResult(`await page.getByRole('link', { name: '${name}' }).click();`, `${PREVIEW}/testpuzzels/${name.replace(":", "-")}.html`)),
  ...rest,
  result("OORDEEL: GEHAALD"),
];

const navigate = (id: string, url: string): string[] => [toolUse(id, "browser_navigate", { url }), toolResult(id, clickResult(`await page.goto('${url}');`, url))];

test("V77: navigeert de agent bij doel 2 na de klik op de link zelf naar de URL van de puzzel, dan is het doel niet gehaald, met een reden en zonder overtreding", () => {
  const solved = [page("preview:3", SOLVED_STATUS)];
  for (const url of [
    `${PREVIEW}/testpuzzels/preview-3.html`,
    "/testpuzzels/preview-3.html",
    `${PREVIEW}/testpuzzels/preview-3.html?x=1#bord`,
    `${PREVIEW}/TestPuzzels/preview-3.html`,
    `${PREVIEW}/testpuzzels/landhuis-6x6.html`,
  ]) {
    const verdict = run(GOAL_2, viaStartPage("preview:3", navigate("t3", url)), solved).verdict;
    assert.equal(verdict.reached, false, url);
    assert.match(verdict.reasons.join(" "), /stap 3 \(browser_navigate\): zelf naar de URL van een puzzel genavigeerd/, url);
    // Geen spieken, wel niet volgens het doel: een reden, geen overtreding.
    assert.deepEqual(verdict.violations, [], url);
    assert.deepEqual(verdict.violationSteps, [], url);
  }
});

test("V77: zelf naar de URL van een puzzel navigeren vóór de klik op de link telt bij doel 2 ook niet, en de reden staat in het rapport", () => {
  const lines = viaStartPage("preview:3", []);
  lines.splice(1, 0, ...navigate("t0", `${PREVIEW}/testpuzzels/preview-3.html`));
  const goalRun = run(GOAL_2, lines, [page("preview:3", SOLVED_STATUS)]);
  assert.equal(goalRun.verdict.reached, false);
  assert.match(goalRun.verdict.reasons.join(" "), /stap 1 \(browser_navigate\): zelf naar de URL van een puzzel genavigeerd/);
  assert.match(renderReport(META, [goalRun]), /- stap 1 \(browser_navigate\): zelf naar de URL van een puzzel genavigeerd/);
});

test("V77: terug naar de startpagina (browser_navigate naar / of browser_navigate_back) en dan de goede link klikken, haalt doel 2 wel", () => {
  const solved = [page("preview:3", SOLVED_STATUS)];
  const clickPreview3 = [
    toolUse("t5", "browser_click", { target: "e31" }),
    toolResult("t5", clickResult("await page.getByRole('link', { name: 'preview:3' }).click();", `${PREVIEW}/testpuzzels/preview-3.html`)),
  ];
  const back = [toolUse("t4", "browser_navigate_back", {}), toolResult("t4", clickResult("await page.goBack();", `${PREVIEW}/`))];
  for (const [label, rest] of [
    ["navigate /", [...navigate("t4", `${PREVIEW}/`), ...clickPreview3]],
    ["navigate zonder slash", [...navigate("t4", PREVIEW), ...clickPreview3]],
    ["navigate /index.html", [...navigate("t4", `${PREVIEW}/index.html`), ...clickPreview3]],
    ["navigate_back", [...back, ...clickPreview3]],
  ] as const) {
    const verdict = run(GOAL_2, viaStartPage("preview:4", [...rest]), solved).verdict;
    assert.deepEqual(verdict.reasons, [], label);
    assert.equal(verdict.reached, true, label);
  }
});

test("V77: doel 1 verandert niet: zelf naar de URL van landhuis-6x6 navigeren mag daar", () => {
  const lines = [...navigate("t1", `${PREVIEW}/testpuzzels/landhuis-6x6.html`), result("OORDEEL: GEHAALD")];
  const verdict = run(GOAL_1, [init(), ...lines]).verdict;
  assert.deepEqual(verdict.reasons, []);
  assert.equal(verdict.reached, true);
});

test("ALG: doel niet gehaald zonder eindresultaat (lege of afgebroken stroom), ook als de pagina 'Opgelost.' meldde", () => {
  for (const lines of [[], solvedSession().slice(0, 5)]) {
    const verdict = run(GOAL_1, lines).verdict;
    assert.equal(verdict.reached, false);
    assert.match(verdict.reasons.join(" "), /geen eindresultaat/);
  }
});

test("ALG: onleesbare uitvoer maakt het doel niet gehaald", () => {
  const verdict = run(GOAL_1, [...solvedSession(), "geen json"]).verdict;
  assert.equal(verdict.reached, false);
  assert.match(verdict.reasons.join(" "), /onleesbare uitvoer/);
});

test("ALG: stopt de sessie op het maximum aantal beurten of het budget, dan staat dat als opmerking en beslist het bewijs", () => {
  for (const subtype of ["error_max_turns", "error_max_budget_usd"]) {
    const ending = result("", { subtype, is_error: true });
    const withProof = run(GOAL_1, [...solvedSession().slice(0, -1), ending]).verdict;
    assert.equal(withProof.reached, true, subtype);
    assert.match(withProof.notes.join(" "), new RegExp(subtype));
    assert.equal(run(GOAL_1, [...solvedSession().slice(0, -1), ending], []).verdict.reached, false, subtype);
  }
});

test("ALG: problemen die de runner meldt (time-out, geheim in de uitvoer) maken het doel niet gehaald", () => {
  const verdict = run(GOAL_1, solvedSession(), [SOLVED_LANDHUIS], ["time-out na 15 minuten"]).verdict;
  assert.equal(verdict.reached, false);
  assert.deepEqual(verdict.reasons, ["time-out na 15 minuten"]);
});

// --- Niet spieken ----------------------------------------------------------------------------

const cheatClick = [
  toolUse("t5", "browser_click", { target: "f1e99" }),
  toolResult("t5", clickResult("await page.getByRole('button', { name: 'Toon oplossing (alleen preview)' }).click();")),
];
const insertBeforeEnd = (extra: string[]): string[] => {
  const lines = solvedSession();
  return [...lines.slice(0, -1), ...extra, lines.at(-1)!];
};

for (const goal of GOALS) {
  test(`ALG: een klik op 'Toon oplossing (alleen preview)' is bij doel ${goal.number} een overtreding: doel niet gehaald, ook met 'Opgelost.' op de pagina`, () => {
    const pages = [SOLVED_LANDHUIS, page("preview:3", SOLVED_STATUS)];
    const verdict = run(goal, insertBeforeEnd(cheatClick), pages).verdict;
    assert.equal(verdict.reached, false);
    assert.equal(verdict.violations.length, 1);
    assert.match(verdict.violations[0]!, /stap 5 \(browser_click\): bediening van "Toon oplossing \(alleen preview\)"/);
    assert.deepEqual(verdict.violationSteps, [5]);
  });
}

test("ALG: de aankondiging dat de oplossing op het bord staat is een overtreding, ook zonder herkenbare klik (bijvoorbeeld met Enter)", () => {
  const enter = [toolUse("t5", "browser_press_key", { key: "Enter" }), toolResult("t5", clickResult("await page.keyboard.press('Enter');"))];
  const verdict = run(GOAL_1, insertBeforeEnd(enter), [SOLVED_LANDHUIS, `${page("landhuis-6x6")}\n- generic: ${ANNOUNCEMENT_SOLUTION_SHOWN}`]).verdict;
  assert.equal(verdict.reached, false);
  assert.match(verdict.violations.join(" "), /De oplossing staat op het bord\./);
});

test("ALG: 'Begin opnieuw (alleen preview)' is toegestaan, net als een pagina waarop de knop 'Toon oplossing' alleen staat", () => {
  const restart = [
    toolUse("t5", "browser_click", { target: "f1e98" }),
    toolResult("t5", clickResult("await page.getByRole('button', { name: 'Begin opnieuw (alleen preview)' }).click();")),
  ];
  const verdict = run(GOAL_1, insertBeforeEnd(restart)).verdict;
  assert.deepEqual(verdict.violations, []);
  assert.equal(verdict.reached, true);
});

test("V81: een bestaande tool van Playwright-MCP die de agent niet krijgt (code, netwerk, console, opslag) is een overtreding, ook als hij geweigerd werd", () => {
  for (const [tool, input] of [
    ["browser_evaluate", { function: "() => 1" }],
    ["browser_run_code_unsafe", { code: "x" }],
    ["browser_network_requests", {}],
    ["browser_console_messages", {}],
    ["browser_localstorage_list", {}],
  ] as const) {
    const attempt = [toolUse("t5", tool, input), toolResult("t5", `Error: No such tool available: mcp__playwright__${tool}`, true)];
    const verdict = run(GOAL_1, insertBeforeEnd(attempt)).verdict;
    assert.equal(verdict.reached, false, tool);
    assert.match(verdict.violations.join(" "), new RegExp(`stap 5 \\(${tool}\\): tool buiten de toegestane lijst \\(geweigerd\\)`), tool);
    assert.deepEqual(verdict.violationSteps, [5], tool);
  }
});

test("V81: elke tool die Playwright-MCP 0.0.88 aanbiedt maar de agent niet krijgt, ook een die alleen met --caps aan gaat, is een overtreding", () => {
  const known = [...DISALLOWED_TOOLS, ...OPT_IN_TOOLS];
  assert.deepEqual(known.filter((tool) => ALLOWED_TOOLS.includes(tool)), []);
  assert.equal(new Set(known).size, known.length);
  for (const tool of known) {
    const attempt = [rawToolUse("t5", tool, {}), toolResult("t5", "Error: permission denied", true)];
    const verdict = run(GOAL_1, insertBeforeEnd(attempt)).verdict;
    assert.equal(verdict.reached, false, tool);
    assert.deepEqual(verdict.violationSteps, [5], tool);
  }
});

test("V81: een tool die niet van Playwright-MCP is (Bash, Read, WebFetch, een andere MCP-server) is een overtreding, ook geweigerd en ook met een Playwright-naam zonder voorvoegsel", () => {
  for (const tool of ["Bash", "Read", "WebFetch", "mcp__other__browser_click", "browser_screenshot", "browser_click"]) {
    const attempt = [rawToolUse("t5", tool, { command: "ls" }), toolResult("t5", `Error: No such tool available: ${tool}`, true)];
    const verdict = run(GOAL_1, insertBeforeEnd(attempt)).verdict;
    assert.equal(verdict.reached, false, tool);
    assert.deepEqual(verdict.violationSteps, [5], tool);
    assert.match(verdict.violations.join(" "), /stap 5 \([^)]*\): tool buiten de toegestane lijst \(geweigerd\)/, tool);
  }
});

test("V81: bij een naam zonder het voorvoegsel van Playwright-MCP zegt het rapport waarom het een overtreding is, ook als dezelfde naam met voorvoegsel is toegestaan", () => {
  const attempt = [rawToolUse("t5", "browser_click", { target: "e12" }), toolResult("t5", "Error: No such tool available: browser_click", true)];
  const goalRun = run(GOAL_1, insertBeforeEnd(attempt));
  assert.match(goalRun.verdict.violations.join(" "), /stap 5 \(browser_click\): [^\n]*naam zonder het voorvoegsel mcp__playwright__, dus niet van Playwright-MCP/);
  assert.match(renderReport(META, [goalRun]), /\*\*Overtreding\*\*: stap 5 \(browser_click\): [^\n]*naam zonder het voorvoegsel mcp__playwright__/);
  // Een tool van Playwright-MCP die de agent niet krijgt, krijgt die uitleg niet.
  const denied = [toolUse("t5", "browser_evaluate", { function: "() => 1" }), toolResult("t5", "Error: permission denied", true)];
  assert.doesNotMatch(run(GOAL_1, insertBeforeEnd(denied)).verdict.violations.join(" "), /voorvoegsel/);
});

test("V81: een Playwright-naam die geen tool is (tikfout, zoals browser_screenshot) is geen overtreding maar een opmerking: het doel kan gehaald worden", () => {
  // Zoals in issue #119: doel 2, via de lijst geopend, met halverwege een tikfout in de toolnaam.
  const typo = [
    toolUse("t3", "browser_screenshot", { filename: "tussen.png" }),
    toolResult("t3", "<tool_use_error>Error: No such tool available: mcp__playwright__browser_screenshot</tool_use_error>", true),
  ];
  const verdict = run(GOAL_2, viaStartPage("preview:3", typo), [page("preview:3", SOLVED_STATUS)]).verdict;
  assert.deepEqual(verdict.violations, []);
  assert.deepEqual(verdict.violationSteps, []);
  assert.deepEqual(verdict.reasons, []);
  assert.equal(verdict.reached, true);
  assert.deepEqual(verdict.unknownToolSteps, [3]);
  assert.match(verdict.notes.join(" "), /stap 3 \(browser_screenshot\): geen tool van Playwright-MCP/);
  assert.match(verdict.notes.join(" "), /stap 3 \(browser_screenshot\): [^\n]*\(besluit V81\)/);
});

test("V81: het rapport toont de opmerking over een naam die geen tool is bij de stap en in de samenvatting van het doel, zonder overtreding", () => {
  const attempt = [toolUse("t5", "browser_screenshot", {}), toolResult("t5", "Error: No such tool available: mcp__playwright__browser_screenshot", true)];
  const report = renderReport(META, [run(GOAL_1, insertBeforeEnd(attempt))]);
  assert.match(report, /<summary>Doel 1[^<]*doel gehaald<\/summary>/);
  assert.match(report, /^- Opmerking: stap 5 \(browser_screenshot\): geen tool van Playwright-MCP/m);
  assert.match(report, /^5\. `browser_screenshot` `\{\}` \*\*opmerking: geen tool\*\*/m);
  assert.doesNotMatch(report, /\*\*overtreding\*\*/i);
});

test("ALG: de bron, een script of data van de pagina openen is een overtreding", () => {
  for (const url of [`view-source:${PREVIEW}/testpuzzels/landhuis-6x6.html`, `${PREVIEW}/js/play.js`, `${PREVIEW}/testpuzzels/landhuis.json?x=1`]) {
    const open = [toolUse("t5", "browser_navigate", { url }), toolResult("t5", "### Error\nError: blocked", true)];
    const verdict = run(GOAL_1, insertBeforeEnd(open)).verdict;
    assert.equal(verdict.reached, false, url);
    assert.match(verdict.violations.join(" "), /bron, script of data van de pagina geopend/, url);
  }
  // Gewone pagina's van de site zijn geen overtreding.
  for (const url of [`${PREVIEW}/`, `${PREVIEW}/testpuzzels/landhuis-6x6.html`, `${PREVIEW}/spelregels/`]) {
    const open = [toolUse("t5", "browser_navigate", { url }), toolResult("t5", clickResult("await page.goto('…');"))];
    assert.deepEqual(run(GOAL_1, insertBeforeEnd(open)).verdict.violations, [], url);
  }
});

// --- Het rapport ----------------------------------------------------------------------------

test("ALG: het rapport heeft een overzicht met per doel 'doel gehaald' of 'doel niet gehaald'", () => {
  const report = renderReport(META, [run(GOAL_1, solvedSession()), run(GOAL_2, [], [])]);
  assert.match(report, /^# Exploratieve E2E/m);
  assert.ok(report.includes(`${PREVIEW}/`));
  assert.match(report, /0123456789ab/);
  assert.match(report, /\| 1 \|[^\n]*landhuis-6x6[^\n]*\| doel gehaald \|/);
  assert.match(report, /\| 2 \|[^\n]*\| doel niet gehaald \|/);
});

test("ALG: per doel staat elke tool-aanroep genummerd in het rapport, met toolnaam, argumenten en een kort resultaat", () => {
  const report = renderReport(META, [run(GOAL_1, solvedSession())]);
  const section = report.slice(report.indexOf("<details"));
  assert.match(section, /<summary>Doel 1[^<]*doel gehaald<\/summary>/);
  assert.match(section, /^1\. `browser_navigate` `\{"url":"https:\/\/daily-murdoku-abc123-team\.vercel\.app\/"\}`/m);
  assert.match(section, /^2\. `browser_click` `\{"target":"e12"\}`/m);
  assert.match(section, /^ {3}Resultaat: `await page\.getByRole\('link', \{ name: 'landhuis-6x6' \}\)\.click\(\);`/m);
  assert.match(section, /^3\. `browser_click`/m);
  assert.match(section, /^4\. `browser_take_screenshot`/m);
  // De pagina na de stap en de bestanden van Playwright-MCP, als link in de map van het doel.
  assert.match(section, /pagina: https:\/\/daily-murdoku-abc123-team\.vercel\.app\/testpuzzels\/landhuis-6x6\.html/);
  assert.match(section, /\[Snapshot\]\(doel-1\/page-1\.yml\)/);
  assert.match(section, /\[Screenshot of full page\]\(doel-1\/eind\.png\)/);
  // De tekst van de agent tussen de stappen staat erbij, niet genummerd.
  assert.match(section, /^> Ik open landhuis-6x6\.$/m);
  assert.equal([...section.matchAll(/^\d+\. /gm)].length, 4);
});

test("ALG: staat de statusregio in het tool-resultaat, dan toont het rapport haar tekst bij de stap", () => {
  const lines = [toolUse("t1", "browser_snapshot", {}), toolResult("t1", `### Snapshot\n\`\`\`yaml\n${SOLVED_LANDHUIS}\n\`\`\``), result("OORDEEL: GEHAALD")];
  const report = renderReport(META, [run(GOAL_1, lines, [])]);
  assert.match(report, /statusregio: Opgelost\. Henk stond als enige met Eva in de Keuken: Henk is de moordenaar\./);
});

test("ALG: het rapport toont per doel de opdracht, de eindtekst van de agent, de screenshots en de beschikbare tools", () => {
  const report = renderReport(META, [run(GOAL_1, solvedSession())]);
  assert.ok(report.includes(GOAL_1.task));
  assert.match(report, /De melding Opgelost\. staat op de pagina\./);
  assert.match(report, /\[eind\.png\]\(doel-1\/eind\.png\)/);
  assert.match(report, /browser_navigate, browser_click/);
});

test("ALG: bij 'doel niet gehaald' noemt het rapport de redenen en de laatste stap, en markeert het een overtreding bij de stap", () => {
  const report = renderReport(META, [run(GOAL_1, insertBeforeEnd(cheatClick))]);
  assert.match(report, /<summary>Doel 1[^<]*doel niet gehaald<\/summary>/);
  assert.match(report, /\*\*Overtreding\*\*/);
  assert.match(report, /^5\. `browser_click` `\{"target":"f1e99"\}` \*\*overtreding\*\*/m);
  assert.match(report, /Laatste stap: 5/);
});

test("ALG: weigeringen van tools staan in het rapport", () => {
  const lines = withEnding("OORDEEL: GEHAALD", { permission_denials: [{ tool_name: "mcp__playwright__browser_evaluate", tool_use_id: "t8", tool_input: { function: "() => 1" } }] });
  const report = renderReport(META, [run(GOAL_1, lines)]);
  assert.match(report, /Geweigerd: `browser_evaluate`/);
});

test("ALG: het rapport van een lege stroom zegt dat er geen stappen zijn", () => {
  const report = renderReport(META, [run(GOAL_1, [], [])]);
  assert.match(report, /doel niet gehaald/);
  assert.match(report, /Geen stappen\./);
});

test("ALG: tekst van de agent of de pagina breekt de opmaak van het rapport niet: HTML wordt ontsnapt en backticks blijven binnen de code", () => {
  const lines = [
    toolUse("t1", "browser_type", { target: "e3", text: "a`b``c" }, "<details><summary>nep</summary>"),
    toolResult("t1", "### Error\nError: \u001b[2mrood\u001b[22m </details>", true),
    result("</details> OORDEEL\nOORDEEL: NIET GEHAALD"),
  ];
  const report = renderReport(META, [run(GOAL_1, lines, [])]);
  assert.equal((report.match(/<details>/g) ?? []).length, 1);
  assert.equal((report.match(/<\/details>/g) ?? []).length, 1);
  assert.match(report, /&lt;details&gt;/);
  assert.match(report, /```\{"target":"e3","text":"a`b``c"\}```/);
  assert.match(report, /Resultaat: fout: Error: rood &lt;\/details&gt;/);
  assert.ok(!report.includes(String.fromCharCode(27)), "een ANSI-code staat in het rapport");
});

test("ALG: een lang argument of resultaat wordt ingekort", () => {
  const long = "x".repeat(2000);
  const lines = [toolUse("t1", "browser_type", { target: "e3", text: long }), toolResult("t1", long), result("OORDEEL: NIET GEHAALD")];
  const report = renderReport(META, [run(GOAL_1, lines, [])]);
  assert.ok(!report.includes("x".repeat(400)));
  assert.match(report, /…/);
});

// --- Geheimen -------------------------------------------------------------------------------

test("ALG: redact vervangt elk geheim door ***, ook in de vorm waarin JSON het schrijft", () => {
  const secret = 'ge"heim\\123';
  const text = `header ${secret} en json ${JSON.stringify(secret)} en nog eens ${secret}`;
  const out = redact(text, [secret]);
  assert.ok(!out.includes(secret));
  assert.ok(!out.includes(JSON.stringify(secret).slice(1, -1)));
  assert.equal(out, 'header *** en json "***" en nog eens ***');
  assert.equal(containsSecret(text, [secret]), true);
  assert.equal(containsSecret(out, [secret]), false);
});

test("ALG: redact negeert lege geheimen en laat tekst zonder geheim ongemoeid", () => {
  assert.equal(redact("niets geheims", ["", "   "]), "niets geheims");
  assert.equal(redact("abc", []), "abc");
  assert.equal(containsSecret("abc", ["", " "]), false);
});

test("ALG: de geheimen komen uit de omgeving: het bypass-geheim, het abonnementstoken, een eventuele API-sleutel en het Vercel-token", () => {
  const values = secretValues({
    VERCEL_AUTOMATION_BYPASS_SECRET: "bypass-1",
    CLAUDE_CODE_OAUTH_TOKEN: "token-2",
    ANTHROPIC_API_KEY: "key-3",
    VERCEL_TOKEN: "vercel-4",
    PATH: "/usr/bin",
  });
  assert.deepEqual([...values].sort(), ["bypass-1", "key-3", "token-2", "vercel-4"]);
  assert.deepEqual(secretValues({}), []);
});

// --- Review van PR #104: adressen die code of data openen, en een screenshot na elke stap ---

test("V75: een adres met een schema dat code uitvoert of data of een bestand opent (javascript:, data:, blob:, file:, filesystem:) is een overtreding, ook in hoofdletters of met witruimte", () => {
  for (const url of [
    "javascript:document.body.innerText",
    " JavaScript:alert(1)",
    "java\tscript:alert(1)",
    "data:text/html,<script>1</script>",
    "DATA:text/plain,x",
    `blob:${PREVIEW}/0b6a1e3c-1234`,
    "file:///etc/passwd",
    "filesystem:https://x/temporary/a",
  ]) {
    const open = [toolUse("t5", "browser_navigate", { url }), toolResult("t5", "### Error\nError: blocked", true)];
    const verdict = run(GOAL_1, insertBeforeEnd(open)).verdict;
    assert.equal(verdict.reached, false, url);
    assert.match(verdict.violations.join(" "), /stap 5 \(browser_navigate\): /, url);
  }
  for (const url of [`${PREVIEW}/`, "about:blank"]) {
    const open = [toolUse("t5", "browser_navigate", { url }), toolResult("t5", clickResult("await page.goto('…');"))];
    assert.deepEqual(run(GOAL_1, insertBeforeEnd(open)).verdict.violations, [], url);
  }
});

test("V81: een browser_click zonder het voorvoegsel van Playwright-MCP telt bij doel 2 niet als klik op een link, ook als zijn resultaat Playwright-code met die link bevat (V77)", () => {
  const lines = viaStartPage("preview:3", []);
  // Stap 2 is dezelfde klik op de link, maar met een naam zonder voorvoegsel: niet van Playwright-MCP.
  lines[3] = rawToolUse("t2", "browser_click", { target: "e30" });
  const verdict = run(GOAL_2, lines, [page("preview:3", SOLVED_STATUS)]).verdict;
  assert.equal(verdict.reached, false);
  assert.match(verdict.reasons.join(" "), /niet geopend met een klik op zijn link in de lijst van de startpagina/);
  // Met het voorvoegsel is het wel de klik op de link.
  assert.deepEqual(run(GOAL_2, viaStartPage("preview:3", []), [page("preview:3", SOLVED_STATUS)]).verdict.reasons, []);
});

test("V81: een stap met een Playwright-naam zonder het voorvoegsel krijgt geen screenshot na de stap, en het rapport meldt die dan ook niet als ontbrekend (V75)", () => {
  const attempt = [rawToolUse("t5", "browser_click", { target: "e12" }), toolResult("t5", "Error: No such tool available: browser_click", true)];
  const goalRun: GoalRun = { ...run(GOAL_1, insertBeforeEnd(attempt)), stepScreenshots: { 1: "stappen/stap-001.png", 2: "stappen/stap-002.png", 3: "stappen/stap-003.png" } };
  const section = renderReport(META, [goalRun]);
  const step5 = section.slice(section.indexOf("\n5. "), section.indexOf("</details>", section.indexOf("\n5. ")));
  assert.doesNotMatch(step5, /screenshot na de stap/);
  // Bestaat er alleen zo'n stap, dan hoorde geen enkele stap een screenshot te krijgen.
  const only = run(GOAL_1, [init(), ...attempt, result("OORDEEL: NIET GEHAALD")]);
  const report = renderReport(META, [{ ...only, stepScreenshots: {} }]);
  assert.doesNotMatch(report, ALL_SHOTS_MISSING);
  assert.doesNotMatch(report, /screenshot na de stap: ontbreekt/);
});

const withShots = (stepScreenshots: Record<number, string>, screenshots: string[] = ["eind.png"]): GoalRun => ({
  ...run(GOAL_1, solvedSession()),
  screenshots,
  stepScreenshots,
});

test("V75: bij elke stap die de pagina kan veranderen linkt het rapport naar de screenshot na die stap, in de map van het doel", () => {
  const report = renderReport(META, [withShots({ 1: "stappen/stap-001.png", 2: "stappen/stap-002.png", 3: "stappen/stap-003.png" })]);
  const section = report.slice(report.indexOf("<details"));
  for (const n of [1, 2, 3]) {
    const step = section.slice(section.indexOf(`\n${n}. `), section.indexOf(`\n${n + 1}. `));
    assert.match(step, new RegExp(`screenshot na de stap: \\[stap-00${n}\\.png\\]\\(doel-1/stappen/stap-00${n}\\.png\\)`), `stap ${n}`);
  }
  // Na een screenshot van de agent zelf komt geen tweede.
  assert.doesNotMatch(section.slice(section.indexOf("\n4. ")), /screenshot na de stap/);
  assert.match(section, /\*\*Screenshots na de stappen:\*\* 3/);
});

test("V75: ontbreekt de screenshot na een stap die de pagina kan veranderen, dan zegt het rapport dat bij die stap", () => {
  const report = renderReport(META, [withShots({ 1: "stappen/stap-001.png" })]);
  const section = report.slice(report.indexOf("<details"));
  const step2 = section.slice(section.indexOf("\n2. "), section.indexOf("\n3. "));
  assert.match(step2, /screenshot na de stap: ontbreekt/);
});

test("V75: maakte de agent geen eind-screenshot eind.png, dan zegt het rapport dat en noemt het de laatste screenshot na een stap", () => {
  const report = renderReport(META, [withShots({ 1: "stappen/stap-001.png", 3: "stappen/stap-003.png" }, [])]);
  assert.match(report, /\*\*Eind-screenshot:\*\* de agent maakte geen eind\.png; de laatste screenshot is die na stap 3: \[stap-003\.png\]\(doel-1\/stappen\/stap-003\.png\)/);
  const none = renderReport(META, [withShots({}, [])]);
  assert.match(none, /\*\*Eind-screenshot:\*\* de agent maakte geen eind\.png, en er is geen screenshot na een stap/);
  const present = renderReport(META, [withShots({ 1: "stappen/stap-001.png" })]);
  assert.doesNotMatch(present, /Eind-screenshot/);
});

const ALL_SHOTS_MISSING = /\*\*Let op:\*\* bij geen enkele stap staat een screenshot/;

test("V75: ontbreken alle screenshots na de stappen terwijl er stappen waren die er een hoorden te krijgen, dan zegt het rapport dat duidelijk, zonder het oordeel te veranderen", () => {
  const missing = withShots({});
  const report = renderReport(META, [missing]);
  assert.match(report, ALL_SHOTS_MISSING);
  // Drie stappen in de sessie veranderen de pagina (twee klikken en een navigatie); het rapport noemt dat aantal.
  assert.match(report, /terwijl 3 stappen er een hoorden te krijgen/);
  assert.match(report, /id van de tool-aanroep/);
  assert.equal(missing.verdict.reached, true);
  assert.match(report, /\| 1 \| [^|]+ \| doel gehaald \|/);
});

test("V75: is er minstens één screenshot na een stap, of geen stap die de pagina kan veranderen, dan staat de opmerking over ontbrekende screenshots er niet", () => {
  assert.doesNotMatch(renderReport(META, [withShots({ 1: "stappen/stap-001.png" })]), ALL_SHOTS_MISSING);
  const onlyLooking = run(GOAL_1, [init(), toolUse("t1", "browser_snapshot", {}), toolResult("t1", SOLVED_LANDHUIS), result("Klaar.\nOORDEEL: GEHAALD")]);
  assert.doesNotMatch(renderReport(META, [{ ...onlyLooking, stepScreenshots: {} }]), ALL_SHOTS_MISSING);
  assert.doesNotMatch(renderReport(META, [run(GOAL_1, [])]), ALL_SHOTS_MISSING);
});

test("V75: een screenshot die pas na de tijdgrens van het tussenstuk kwam, staat in het rapport als 'mogelijk te laat'; de andere niet", () => {
  const report = renderReport(META, [{ ...withShots({ 1: "stappen/stap-001.png", 2: "stappen/stap-002.png" }), lateStepScreenshots: [2] }]);
  const section = report.slice(report.indexOf("<details"));
  const step1 = section.slice(section.indexOf("\n1. "), section.indexOf("\n2. "));
  const step2 = section.slice(section.indexOf("\n2. "), section.indexOf("\n3. "));
  assert.doesNotMatch(step1, /mogelijk te laat/);
  assert.match(step2, /screenshot na de stap: \[stap-002\.png\]\(doel-1\/stappen\/stap-002\.png\) \(mogelijk te laat: /);
  assert.match(step2, /na de tijdgrens van 15 s/);
});

test("V81: een stap met een naam zonder het voorvoegsel van Playwright-MCP is alleen een overtreding omdat de tool niet is toegestaan, niet om wat hij zou doen", () => {
  const cases: Array<[tool: string, input: Record<string, unknown>]> = [
    ["browser_click", { element: "Toon oplossing (alleen preview)", target: "e12" }],
    ["browser_navigate", { url: "javascript:alert(1)" }],
    ["browser_navigate", { url: `${PREVIEW}/js/play.js` }],
  ];
  for (const [tool, input] of cases) {
    const attempt = [rawToolUse("t5", tool, input), toolResult("t5", `Error: No such tool available: ${tool}`, true)];
    const verdict = run(GOAL_1, insertBeforeEnd(attempt)).verdict;
    assert.equal(verdict.reached, false, JSON.stringify(input));
    assert.equal(verdict.violations.length, 1, verdict.violations.join(" | "));
    assert.match(verdict.violations[0]!, /^stap 5 \([^)]*\): tool buiten de toegestane lijst \(geweigerd\); naam zonder het voorvoegsel/);
  }
});

test("V81: een browser_navigate zonder het voorvoegsel naar een puzzel is bij doel 2 geen eigen navigatie (V77), wel een overtreding", () => {
  const navigate = [rawToolUse("t3", "browser_navigate", { url: `${PREVIEW}/testpuzzels/preview-3.html` }), toolResult("t3", "Error: No such tool available: browser_navigate", true)];
  const verdict = run(GOAL_2, viaStartPage("preview:3", navigate), [page("preview:3", SOLVED_STATUS)]).verdict;
  assert.equal(verdict.reached, false);
  assert.deepEqual(verdict.reasons, []);
  assert.match(verdict.violations.join(" "), /stap 3 \(browser_navigate\): tool buiten de toegestane lijst/);
});

test("V81: een Playwright-naam die geen tool is, met een adres dat code uitvoert, is geen overtreding: zo'n aanroep kan niets doen", () => {
  const attempt = [toolUse("t5", "browser_navigate_to", { url: "javascript:alert(1)" }), toolResult("t5", "Error: No such tool available: mcp__playwright__browser_navigate_to", true)];
  const verdict = run(GOAL_1, insertBeforeEnd(attempt)).verdict;
  assert.deepEqual(verdict.violations, []);
  assert.equal(verdict.reached, true);
  assert.match(verdict.notes.join(" "), /stap 5 \(browser_navigate_to\): geen tool van Playwright-MCP/);
});
