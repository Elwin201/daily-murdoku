import { type Goal, goalPrompt } from "./goals.js";

/*
 * Hoe de exploratieve E2E (story F9, spec §7, besluit V75) Claude Code en Playwright-MCP start.
 *
 * - Claude Code headless (`claude -p`) met Sonnet, via het abonnement: het token staat in
 *   `CLAUDE_CODE_OAUTH_TOKEN`. Geen `--bare`, want dat leest het token niet, en geen
 *   `ANTHROPIC_API_KEY`, want die zou voorgaan.
 * - Geen eigen tools van Claude Code (`--tools ""`), alleen de MCP-server van Playwright
 *   (`--strict-mcp-config`), en daarvan alleen de tools in `ALLOWED_TOOLS`. Code uitvoeren in de
 *   pagina, netwerkverkeer, console en opslag zijn verboden: daarmee zou de agent de oplossing
 *   uit de pagina kunnen halen.
 * - Playwright-MCP draait Chromium headless en geïsoleerd, alleen naar de herkomst van de
 *   preview. Het geheim voor de Vercel-login gaat als header mee, alleen naar die herkomst
 *   (init-page.ts); het staat in geen configuratiebestand.
 */

const tool = (name: string): string => `mcp__playwright__browser_${name}`;

/** De Playwright-tools die de agent mag gebruiken: kijken, navigeren en bedienen zoals een speler. */
export const ALLOWED_TOOLS: readonly string[] = [
  "navigate",
  "navigate_back",
  "snapshot",
  "click",
  "hover",
  "press_key",
  "type",
  "wait_for",
  "take_screenshot",
  "handle_dialog",
].map(tool);

/**
 * Tools die Playwright-MCP 0.0.88 standaard aanbiedt maar die de agent niet mag zien. Ook zonder
 * deze lijst weigert `--permission-mode dontAsk` alles buiten `ALLOWED_TOOLS`.
 */
export const DISALLOWED_TOOLS: readonly string[] = [
  "evaluate",
  "run_code_unsafe",
  "network_request",
  "network_requests",
  "console_messages",
  "file_upload",
  "fill_form",
  "select_option",
  "drag",
  "drop",
  "emulate_media",
  "find",
  "resize",
  "tabs",
  "close",
].map(tool);

/** Het model van de agent (besluit V75). */
export const MODEL = "sonnet";
/** Vangnet per doel: het bedrag dat Claude Code als indicatie berekent; de sessie loopt via het abonnement. */
export const MAX_BUDGET_USD = 5;

export interface PreviewTarget {
  readonly baseUrl: string;
  readonly origin: string;
}

const PRODUCTION_HOST = "daily-murdoku.vercel.app";
const LOOPBACK = new Set(["127.0.0.1", "localhost"]);

/**
 * Controleert de URL waar de agent heen gaat: een preview-deploy van Vercel
 * (`https://daily-murdoku-….vercel.app`), nooit productie of een andere site. Lokaal, om de
 * runner uit te proberen, mag ook een lokaal geserveerde preview-build op 127.0.0.1. Tegen
 * Vercel is het bypass-geheim verplicht. Een foutmelding noemt nooit een waarde van een geheim.
 */
export function previewTarget(url: string, secret: string | undefined): PreviewTarget {
  const parsed = URL.canParse(url) ? new URL(url) : undefined;
  const clean = parsed !== undefined && parsed.username === "" && parsed.password === "" && parsed.search === "" && parsed.hash === "";
  const vercel =
    clean && parsed.protocol === "https:" && parsed.port === "" && parsed.hostname !== PRODUCTION_HOST && /^daily-murdoku-[a-z0-9-]+\.vercel\.app$/.test(parsed.hostname);
  const local = clean && parsed.protocol === "http:" && LOOPBACK.has(parsed.hostname);
  if (!vercel && !local) {
    throw new Error("EXPLORE_BASE_URL is geen preview-deploy: verwacht https://daily-murdoku-….vercel.app (nooit productie) of lokaal http://127.0.0.1:<poort>/.");
  }
  if (vercel && (secret === undefined || secret.trim() === "")) {
    throw new Error("VERCEL_AUTOMATION_BYPASS_SECRET ontbreekt: zonder dit geheim komt de agent niet langs de Vercel-login van de preview.");
  }
  return { baseUrl: parsed.href, origin: parsed.origin };
}

/** De argumenten van `claude` voor één doel. */
export function claudeArgs(goal: Goal, baseUrl: string, mcpConfigPath: string): string[] {
  return [
    "-p",
    goalPrompt(goal, baseUrl),
    "--model",
    MODEL,
    "--output-format",
    "stream-json",
    "--verbose",
    "--max-turns",
    String(goal.maxTurns),
    "--max-budget-usd",
    String(MAX_BUDGET_USD),
    "--mcp-config",
    mcpConfigPath,
    "--strict-mcp-config",
    "--tools",
    "",
    "--allowedTools",
    ALLOWED_TOOLS.join(","),
    "--disallowedTools",
    DISALLOWED_TOOLS.join(","),
    "--permission-mode",
    "dontAsk",
    "--setting-sources",
    "",
    "--disable-slash-commands",
    "--no-session-persistence",
  ];
}

/**
 * De MCP-configuratie voor `--mcp-config`: alleen Playwright-MCP, gestart via het tussenstuk dat
 * na elke stap die de pagina kan veranderen een screenshot maakt (mcp-proxy.ts). Het tussenstuk
 * schrijft de screenshots die na zijn tijdgrens kwamen in `lateLog`. Het geheim erft de server uit
 * de omgeving.
 */
export function mcpServerConfig(options: { node: string; proxy: string; mcpBin: string; playwrightConfig: string; lateLog: string }) {
  return {
    mcpServers: {
      playwright: { command: options.node, args: [options.proxy, "--te-laat", options.lateLog, options.mcpBin, "--config", options.playwrightConfig] },
    },
  };
}

/** De configuratie van Playwright-MCP voor één doel. */
export function playwrightMcpConfig(options: { origin: string; outputDir: string; initPage: string }) {
  return {
    browser: {
      browserName: "chromium",
      isolated: true,
      launchOptions: { headless: true },
      contextOptions: { viewport: { width: 1280, height: 800 } },
      initPage: [options.initPage],
    },
    network: { allowedOrigins: [options.origin] },
    outputDir: options.outputDir,
    // De agent werkt met snapshots; screenshots (van de agent en na elke stap) gaan alleen naar het artefact.
    imageResponses: "omit",
    webmcp: false,
  };
}
