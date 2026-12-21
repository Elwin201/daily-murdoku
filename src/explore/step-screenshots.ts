/*
 * Een screenshot na elke stap van de exploratieve E2E (story F9, besluit V75), gemaakt door de
 * runner en niet door de agent.
 *
 * Claude Code start Playwright-MCP niet zelf, maar via dit tussenstuk (mcp-proxy.ts). Het zet de
 * berichten van het MCP-protocol (één JSON-bericht per regel) ongewijzigd door. Na een
 * tool-aanroep die de pagina kan veranderen, houdt het het antwoord even vast en vraagt het
 * Playwright-MCP eerst zelf om een screenshot van de hele pagina. Pas als die er is (of na een
 * tijdgrens), krijgt de agent zijn antwoord. Zo laat elke screenshot de pagina zien zoals ze na
 * die stap was, vóór de volgende stap. Het antwoord op de screenshot gaat nooit naar de agent: de
 * plaatjes komen alleen in het artefact.
 *
 * De bestandsnaam is het id van de tool-aanroep, dat Claude Code meestuurt in
 * `_meta["claudecode/toolUseId"]`; dat id staat ook in de stroom. Na de sessie hernoemt de runner
 * het bestand naar het nummer van de stap in het rapport (`stepScreenshotName`).
 */

/** De tools waarna een screenshot volgt: de toegestane tools die de pagina kunnen veranderen. */
export const SCREENSHOT_AFTER: ReadonlySet<string> = new Set([
  "browser_navigate",
  "browser_navigate_back",
  "browser_click",
  "browser_hover",
  "browser_press_key",
  "browser_type",
  "browser_handle_dialog",
]);

/** De submap van het doel met de screenshots na de stappen. */
const DIR = "stappen";
/**
 * Zo lang wacht het antwoord van de agent hoogstens op de screenshot. Komt de screenshot later,
 * dan heeft de agent zijn antwoord al en kan zijn volgende stap de pagina veranderen vóór de
 * screenshot er is: die is dan mogelijk te laat (`onLate`).
 */
export const SCREENSHOT_TIMEOUT_MS = 15_000;
/** Het voorvoegsel van de JSON-RPC-id's van het tussenstuk zelf; die antwoorden gaan nooit naar de agent. */
const OWN_ID = "explore-step-screenshot-";
const TOOL_USE_ID = "claudecode/toolUseId";

/** De bestandsnaam bij een tool-aanroep, als zijn id een veilige bestandsnaam is. */
export function stepScreenshotFile(toolUseId: string): string | undefined {
  return /^[A-Za-z0-9_-]{1,100}$/.test(toolUseId) ? `${DIR}/${toolUseId}.png` : undefined;
}

/** De bestandsnaam na het hernoemen: het nummer van de stap in het rapport. */
export function stepScreenshotName(stepNumber: number): string {
  return `${DIR}/stap-${String(stepNumber).padStart(3, "0")}.png`;
}

export interface ProxyIo {
  toServer(line: string): void;
  toClient(line: string): void;
}

type Message = { id?: unknown; method?: unknown; params?: unknown };

const parse = (line: string): Message | undefined => {
  try {
    const message: unknown = JSON.parse(line);
    return typeof message === "object" && message !== null && !Array.isArray(message) ? (message as Message) : undefined;
  } catch {
    return undefined;
  }
};

const isResponse = (message: Message): boolean => message.id !== undefined && message.method === undefined;

/** Het tussenstuk zelf, los van stdin en stdout, zodat het zonder processen te testen is. */
export function stepScreenshots(io: ProxyIo, options: { timeoutMs?: number; onLate?: (file: string) => void } = {}) {
  const timeoutMs = options.timeoutMs ?? SCREENSHOT_TIMEOUT_MS;
  /** Aanroepen van de agent waarna een screenshot volgt: JSON-RPC-id → bestandsnaam. */
  const awaiting = new Map<string, string>();
  /** Vastgehouden antwoorden: id van de screenshot-aanroep → doorgeven. */
  const held = new Map<string, () => void>();
  let count = 0;
  let shots = 0;

  return {
    fromClient(line: string): void {
      const message = parse(line);
      const params = message?.params as { name?: unknown; _meta?: Record<string, unknown> } | undefined;
      if (message?.method === "tools/call" && message.id !== undefined && typeof params?.name === "string" && SCREENSHOT_AFTER.has(params.name)) {
        count += 1;
        const toolUseId = params._meta?.[TOOL_USE_ID];
        const file = (typeof toolUseId === "string" ? stepScreenshotFile(toolUseId) : undefined) ?? `${DIR}/zonder-id-${count}.png`;
        awaiting.set(JSON.stringify(message.id), file);
      }
      io.toServer(line);
    },

    fromServer(line: string): void {
      const message = parse(line);
      if (message === undefined || !isResponse(message)) {
        io.toClient(line);
        return;
      }
      if (typeof message.id === "string" && message.id.startsWith(OWN_ID)) {
        held.get(message.id)?.();
        return;
      }
      const key = JSON.stringify(message.id);
      const file = awaiting.get(key);
      if (file === undefined) {
        io.toClient(line);
        return;
      }
      awaiting.delete(key);
      shots += 1;
      const id = `${OWN_ID}${shots}`;
      const release = (): void => {
        if (!held.delete(id)) return;
        clearTimeout(timer);
        io.toClient(line);
      };
      const timer = setTimeout(() => {
        if (!held.has(id)) return;
        release();
        options.onLate?.(file);
      }, timeoutMs);
      held.set(id, release);
      io.toServer(
        JSON.stringify({
          jsonrpc: "2.0",
          id,
          method: "tools/call",
          params: { name: "browser_take_screenshot", arguments: { type: "png", fullPage: true, filename: file } },
        }),
      );
    },
  };
}
