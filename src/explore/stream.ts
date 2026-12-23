/*
 * Leest de stroom van `claude -p --output-format stream-json --verbose` (story F9, besluit V75):
 * één JSON-object per regel. Van belang zijn de opstart (`system`/`init`), de tool-aanroepen
 * van de agent (`assistant`, blok `tool_use`), hun resultaten (`user`, blok `tool_result`), de
 * tekst van de agent en het eindresultaat (`result`). Denkwerk van de agent en andere soorten
 * regels slaat de lezer over. Een regel die geen JSON is (bijvoorbeeld de laatste regel van
 * een afgebroken sessie), telt als onleesbaar.
 */

/** Het voorvoegsel van de tools van de MCP-server "playwright" in Claude Code. */
export const MCP_PREFIX = "mcp__playwright__";

export interface ToolStep {
  /** Volgnummer in de sessie, vanaf 1. */
  readonly number: number;
  readonly id: string;
  /** De naam zonder het voorvoegsel van de MCP-server, bijvoorbeeld `browser_click`. */
  readonly tool: string;
  /** Of de naam het voorvoegsel van Playwright-MCP had; zonder is het een andere tool, zoals Bash (besluit V81). */
  readonly playwright: boolean;
  readonly input: unknown;
  result?: { text: string; isError: boolean };
}

export type Entry = { kind: "step"; step: ToolStep } | { kind: "text"; text: string };

export interface SessionResult {
  readonly subtype: string;
  readonly isError: boolean;
  readonly text?: string;
  readonly numTurns?: number;
  readonly costUsd?: number;
  readonly permissionDenials: readonly { tool: string; input: unknown }[];
}

export interface Session {
  init?: { model?: string; version?: string; tools: string[] };
  readonly entries: Entry[];
  result?: SessionResult;
  unreadableLines: number;
}

type Json = Record<string, unknown>;

const isObject = (value: unknown): value is Json => typeof value === "object" && value !== null && !Array.isArray(value);
const text = (value: unknown): string | undefined => (typeof value === "string" ? value : undefined);
const number = (value: unknown): number | undefined => (typeof value === "number" ? value : undefined);
const shortTool = (name: string): string => (name.startsWith(MCP_PREFIX) ? name.slice(MCP_PREFIX.length) : name);

function contentBlocks(event: Json): Json[] {
  const message = event.message;
  if (!isObject(message) || !Array.isArray(message.content)) return [];
  return message.content.filter(isObject);
}

function resultText(content: unknown): string {
  if (typeof content === "string") return content;
  if (!Array.isArray(content)) return "";
  return content
    .filter(isObject)
    .map((block) => (block.type === "text" ? (text(block.text) ?? "") : `[${String(block.type)}]`))
    .join("\n");
}

export function parseStream(stream: string): Session {
  const session: Session = { entries: [], unreadableLines: 0 };
  const steps = new Map<string, ToolStep>();

  for (const line of stream.split("\n")) {
    if (line.trim() === "") continue;
    let event: unknown;
    try {
      event = JSON.parse(line);
    } catch {
      session.unreadableLines += 1;
      continue;
    }
    if (!isObject(event)) {
      session.unreadableLines += 1;
      continue;
    }

    if (event.type === "system" && event.subtype === "init") {
      session.init = {
        model: text(event.model),
        version: text(event.claude_code_version),
        tools: Array.isArray(event.tools) ? event.tools.filter((tool): tool is string => typeof tool === "string") : [],
      };
    } else if (event.type === "assistant") {
      for (const block of contentBlocks(event)) {
        if (block.type === "text" && text(block.text)?.trim()) {
          session.entries.push({ kind: "text", text: (block.text as string).trim() });
        } else if (block.type === "tool_use") {
          const name = text(block.name) ?? "?";
          const step: ToolStep = { number: steps.size + 1, id: text(block.id) ?? "", tool: shortTool(name), playwright: name.startsWith(MCP_PREFIX), input: block.input ?? {} };
          steps.set(step.id, step);
          session.entries.push({ kind: "step", step });
        }
      }
    } else if (event.type === "user") {
      for (const block of contentBlocks(event)) {
        if (block.type !== "tool_result") continue;
        const step = steps.get(text(block.tool_use_id) ?? "");
        if (step) step.result = { text: resultText(block.content), isError: block.is_error === true };
      }
    } else if (event.type === "result") {
      const denials = Array.isArray(event.permission_denials) ? event.permission_denials.filter(isObject) : [];
      session.result = {
        subtype: text(event.subtype) ?? "onbekend",
        isError: event.is_error === true,
        text: text(event.result),
        numTurns: number(event.num_turns),
        costUsd: number(event.total_cost_usd),
        permissionDenials: denials.map((denial) => ({ tool: shortTool(text(denial.tool_name) ?? "?"), input: denial.tool_input })),
      };
    }
  }
  return session;
}
