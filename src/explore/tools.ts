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

/**
 * Tools die Playwright-MCP 0.0.88 alleen aanbiedt als een capability aan staat (`--caps`, of in
 * zijn README "opt-in"). De runner zet geen capability aan, dus de agent ziet ze niet. Het zijn
 * wel bestaande tools: een poging ermee is een overtreding, net als met `DISALLOWED_TOOLS`
 * (besluit V81). De lijst komt uit de README van Playwright-MCP 0.0.88, sectie "Tools".
 *
 * Bewust niet in deze lijst: de 11 tools die in `playwright-core` als `skillOnly` staan, zoals
 * `browser_reload`, `browser_press_sequentially` en `browser_navigate_forward`. Playwright-MCP
 * 0.0.88 biedt ze niet aan (`filteredTools` laat ze weg, ook met `--caps`), dus zijn het voor
 * de verkenning geen tools: een poging ermee, met voorvoegsel, is alleen een opmerking (besluit
 * V81). Vul ze hier dus niet aan.
 */
export const OPT_IN_TOOLS: readonly string[] = [
  // config
  "get_config",
  // network
  "network_state_set",
  "route",
  "route_list",
  "unroute",
  // storage
  "cookie_clear",
  "cookie_delete",
  "cookie_get",
  "cookie_list",
  "cookie_set",
  "localstorage_clear",
  "localstorage_delete",
  "localstorage_get",
  "localstorage_list",
  "localstorage_set",
  "sessionstorage_clear",
  "sessionstorage_delete",
  "sessionstorage_get",
  "sessionstorage_list",
  "sessionstorage_set",
  "set_storage_state",
  "storage_state",
  // devtools
  "annotate",
  "hide_highlight",
  "highlight",
  "resume",
  "start_recording",
  "start_tracing",
  "start_video",
  "stop_recording",
  "stop_tracing",
  "stop_video",
  "video_chapter",
  "video_hide_actions",
  "video_show_actions",
  // vision
  "mouse_click_xy",
  "mouse_down",
  "mouse_drag_xy",
  "mouse_move_xy",
  "mouse_up",
  "mouse_wheel",
  // pdf
  "pdf_save",
  // testing
  "generate_locator",
  "verify_element_visible",
  "verify_list_visible",
  "verify_text_visible",
  "verify_value",
].map(tool);
