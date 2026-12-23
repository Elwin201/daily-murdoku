/*
 * Bouwstenen voor de tests van de exploratieve E2E: regels zoals `claude -p --output-format
 * stream-json --verbose` ze schrijft. De vorm komt uit een echte sessie met Claude Code 2.1.349
 * en Playwright-MCP 0.0.88 (zie de PR van story F9). Geen test zelf: alleen hulpfuncties.
 */

export const PREVIEW = "https://daily-murdoku-abc123-team.vercel.app";

export function init(tools: string[] = ["mcp__playwright__browser_navigate", "mcp__playwright__browser_click"]): string {
  return JSON.stringify({
    type: "system",
    subtype: "init",
    model: "claude-sonnet-5-5",
    claude_code_version: "2.1.349",
    tools,
    mcp_servers: [{ name: "playwright", status: "connected" }],
  });
}

export function toolUse(id: string, name: string, input: Record<string, unknown>, text?: string): string {
  const content: unknown[] = [];
  if (text !== undefined) content.push({ type: "text", text });
  content.push({ type: "tool_use", id, name: `mcp__playwright__${name}`, input });
  return JSON.stringify({ type: "assistant", message: { role: "assistant", content } });
}

/** Een tool-aanroep met de naam precies zoals gegeven, zonder voorvoegsel: zo roept Claude Code een eigen tool aan, zoals `Bash`. */
export function rawToolUse(id: string, name: string, input: Record<string, unknown>): string {
  return JSON.stringify({ type: "assistant", message: { role: "assistant", content: [{ type: "tool_use", id, name, input }] } });
}

export function toolResult(id: string, text: string, isError = false): string {
  return JSON.stringify({
    type: "user",
    message: { role: "user", content: [{ type: "tool_result", tool_use_id: id, content: [{ type: "text", text }], is_error: isError }] },
  });
}

export function assistantText(text: string): string {
  return JSON.stringify({ type: "assistant", message: { role: "assistant", content: [{ type: "thinking", thinking: "geheim denkwerk" }, { type: "text", text }] } });
}

export function result(text: string, extra: Record<string, unknown> = {}): string {
  return JSON.stringify({
    type: "result",
    subtype: "success",
    is_error: false,
    num_turns: 12,
    total_cost_usd: 0.4321,
    duration_ms: 95_000,
    permission_denials: [],
    result: text,
    ...extra,
  });
}

/** Het antwoord van Playwright-MCP op een klik, zoals in de echte sessie. */
export function clickResult(code: string, url = `${PREVIEW}/testpuzzels/landhuis-6x6.html`, snapshot = "page-1.yml"): string {
  return [
    "### Ran Playwright code",
    "```js",
    code,
    "```",
    "### Page",
    `- Page URL: ${url}`,
    "- Page Title: landhuis-6x6 · Daily Murdoku",
    "### Snapshot r2",
    `- [Snapshot](./${snapshot})`,
  ].join("\n");
}

export function screenshotResult(file: string): string {
  return [
    "### Result",
    `- [Screenshot of full page](./${file})`,
    "### Ran Playwright code",
    "```js",
    `// Screenshot full page and save it as ./${file}`,
    "await page.screenshot({",
    "  fullPage: true,",
    `  path: './${file}',`,
    "});",
    "```",
  ].join("\n");
}

/** Een snapshot van een puzzelpagina zoals Playwright-MCP hem als bestand schrijft. */
export function page(title: string, status = ""): string {
  return [
    "- generic [ref=f1e1]:",
    "  - banner [ref=f1e2]:",
    `    - heading "${title}" [level=1] [ref=f1e3]`,
    "  - main [ref=f1e9]:",
    '    - button "Toon oplossing (alleen preview)" [ref=f1e99]',
    `    - status [ref=f1e71]${status === "" ? "" : `: ${status}`}`,
  ].join("\n");
}

/** De melding van UI-CHECK bij een opgeloste puzzel; YAML zet haar tussen aanhalingstekens door de dubbele punt. */
export const SOLVED_STATUS = '"Opgelost. Henk stond als enige met Eva in de Keuken: Henk is de moordenaar."';

/** Een geslaagde sessie voor doel 1: navigeren, klikken, controleren, screenshot en het oordeel. */
export function solvedSession(): string[] {
  return [
    init(),
    toolUse("t1", "browser_navigate", { url: `${PREVIEW}/` }),
    toolResult("t1", clickResult(`await page.goto('${PREVIEW}/');`, `${PREVIEW}/`)),
    toolUse("t2", "browser_click", { target: "e12" }, "Ik open landhuis-6x6."),
    toolResult("t2", clickResult("await page.getByRole('link', { name: 'landhuis-6x6' }).click();")),
    toolUse("t3", "browser_click", { target: "f1e90" }),
    toolResult("t3", clickResult("await page.getByRole('button', { name: 'Controleer oplossing' }).click();", undefined, "page-3.yml")),
    toolUse("t4", "browser_take_screenshot", { filename: "eind.png", fullPage: true }),
    toolResult("t4", screenshotResult("eind.png")),
    result("De melding Opgelost. staat op de pagina.\n\nOORDEEL: GEHAALD"),
  ];
}
