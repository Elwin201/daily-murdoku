/*
 * Welke Playwright-tools de agent van de exploratieve E2E mag gebruiken (story F9, besluit V75).
 * Een eigen module, zodat de startargumenten (command.ts), de opdracht aan de agent (goals.ts) en
 * de beoordeling (report.ts) dezelfde lijst gebruiken.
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
