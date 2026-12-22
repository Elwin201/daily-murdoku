import type { Puzzle } from "../model/puzzle.js";
import { escapeHtml } from "./html.js";
import { RULES_DIR, renderPlay, renderPlayHeader, renderRulesLink } from "./play-page.js";

/*
 * Wat de startpagina toont (spec UI-DAILY, UI-HEAD; besluit V76), als HTML. De build zet
 * `renderNoScriptScreen` op de pagina (src/site.ts); de browser kiest de puzzel van vandaag
 * (src/ui/daily.ts) en zet daar `renderDailyScreen` of `renderNoDailyPuzzle` voor in de plaats.
 *
 * Deze code draait ook in de browser: ze importeert alleen uit src/ui/ en src/model/, en
 * gebruikt geen DOM en geen Node-module.
 */

/** UI-DAILY: de naam van de site, boven de kop van de puzzel van de dag en in de documenttitel. */
export const SITE_NAME = "Daily Murdoku";

/** UI-DAILY: de tekst op de startpagina als de Amsterdamse datum niet in het venster staat. */
export const NO_DAILY_PUZZLE_TEXT = "Er is nog geen puzzel voor vandaag.";

/** UI-DAILY: de tekst op de startpagina zonder JavaScript. */
export const NO_SCRIPT_TEXT = "Zet JavaScript aan om de puzzel te spelen.";

/** UI-RULES: het adres van de spelregels vanaf de startpagina, die in de root van de site staat. */
export const RULES_HREF_FROM_START = `${RULES_DIR}/`;

/** UI-DAILY: de documenttitel van de puzzel van de dag: "{titel} · Daily Murdoku". */
export function dailyDocumentTitle(title: string): string {
  return `${title} · ${SITE_NAME}`;
}

/**
 * UI-DAILY: het speelscherm van de puzzel van de dag met de titel `title` (UI-HEAD, "Puzzel van
 * 21 december 2026"): de sitenaam als gewone tekstregel boven de kop, de kop met de titel als
 * `h1`, de graad, de rastergrootte en de link naar de spelregels (UI-RULES), en daaronder bord,
 * meldingen, knoppen en dossier. Zonder de knoppen van de preview (UI-PREVIEW) en zonder
 * oplossing (G-4).
 */
export function renderDailyScreen(title: string, puzzle: Puzzle): string {
  return [renderPlayHeader(title, puzzle, { rulesHref: RULES_HREF_FROM_START, siteName: SITE_NAME }), renderPlay(puzzle)].join("\n");
}

/**
 * De kop van de startpagina zonder puzzel: de sitenaam als `h1`, zonder aparte regel met de
 * sitenaam, en de link naar de spelregels zoals op het speelscherm (UI-RULES, besluit van de mens
 * bij F6b).
 */
const SITE_HEADER = ['<header class="page-head">', `<h1 class="puzzle-title">${escapeHtml(SITE_NAME)}</h1>`, renderRulesLink(RULES_HREF_FROM_START), "</header>"].join("\n");

/**
 * UI-DAILY: de startpagina als de Amsterdamse datum niet in het venster staat: de kop "Daily
 * Murdoku" met de link naar de spelregels (UI-RULES) en "Er is nog geen puzzel voor vandaag.".
 */
export function renderNoDailyPuzzle(): string {
  return [SITE_HEADER, `<p class="daily-note">${escapeHtml(NO_DAILY_PUZZLE_TEXT)}</p>`].join("\n");
}

/**
 * UI-DAILY: de startpagina zoals de build haar schrijft: de kop "Daily Murdoku" met de link naar
 * de spelregels (UI-RULES) en, alleen zonder JavaScript zichtbaar, "Zet JavaScript aan om de
 * puzzel te spelen.". Met JavaScript zet de browser er het speelscherm of `renderNoDailyPuzzle`
 * voor in de plaats.
 */
export function renderNoScriptScreen(): string {
  return [SITE_HEADER, `<noscript><p class="daily-note">${escapeHtml(NO_SCRIPT_TEXT)}</p></noscript>`].join("\n");
}
