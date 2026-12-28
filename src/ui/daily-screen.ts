import type { Puzzle } from "../model/puzzle.js";
import { escapeHtml } from "./html.js";
import { DIFFICULTY_TEXT, RULES_DIR, difficultyText, renderPlay, renderPlayHeader, renderRulesLink, renderSiteBar } from "./play-page.js";

/*
 * Wat de startpagina en de pagina van de gemiddelde puzzel, gemiddeld/, tonen (spec UI-DAILY,
 * UI-HEAD, UI-LEVEL; besluiten V76 en V86), als HTML. De links in de kop (`DailyLinks`)
 * verschillen per pagina, want gemiddeld/ staat één map diep; standaard zijn het die van de
 * startpagina. De build zet `renderNoScriptScreen` op de pagina (src/site.ts); de browser kiest
 * de puzzel van vandaag (src/ui/daily.ts) en zet daar `renderDailyScreen` of `renderNoDailyPuzzle`
 * voor in de plaats, met dezelfde links.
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

/** De graden met een puzzel van de dag, in de volgorde van de graadkiezer (UI-DAILY, UI-LEVEL). */
const DAILY_LEVELS = ["makkelijk", "gemiddeld"] as const;

/** UI-DAILY: de graad van een pagina met de puzzel van de dag. */
export type DailyLevel = (typeof DAILY_LEVELS)[number];

/** UI-DAILY: de map van de pagina met de puzzel van de dag van een graad, vanaf de root van de site. */
export const DAILY_DIR: Record<DailyLevel, string> = { makkelijk: "", gemiddeld: "gemiddeld/" };

/** UI-BUILD: het relatieve pad van de pagina van een graad naar de root van de site. */
export const DAILY_TO_ROOT: Record<DailyLevel, string> = { makkelijk: "", gemiddeld: "../" };

/** De links in de kop van een pagina met de puzzel van de dag. */
export interface DailyLinks {
  /** UI-RULES: het adres van de spelregels. */
  rulesHref: string;
  /** UI-LEVEL: de graadkiezer, als HTML. */
  levelPicker: string;
}

/**
 * UI-LEVEL: de graadkiezer op de pagina van de graad `level` (`nav.level-picker` met de naam
 * "Graad"): per graad een link met een relatief adres (UI-BUILD). De link van `level` zelf heeft
 * `aria-current="page"`; de stijl hangt daaraan (src/site.ts).
 */
function renderLevelPicker(level: DailyLevel): string {
  const links = DAILY_LEVELS.map((target) => {
    const href = target === level ? "./" : `${DAILY_TO_ROOT[level]}${DAILY_DIR[target]}`;
    return `<a href="${href}"${target === level ? ' aria-current="page"' : ""}>${DIFFICULTY_TEXT[target]}</a>`;
  });
  return ['<nav class="level-picker" aria-label="Graad">', ...links, "</nav>"].join("\n");
}

/** De links in de kop van de pagina van de graad `level`. */
export function dailyLinks(level: DailyLevel): DailyLinks {
  return { rulesHref: `${DAILY_TO_ROOT[level]}${RULES_HREF_FROM_START}`, levelPicker: renderLevelPicker(level) };
}

/** De links in de kop van de startpagina. */
const START_LINKS: DailyLinks = dailyLinks("makkelijk");

/** UI-DAILY: de documenttitel van de puzzel van de dag: "{titel} · {graad} · Daily Murdoku", met de graad zoals in de kop (besluit V86). */
export function dailyDocumentTitle(title: string, puzzle: Puzzle): string {
  return `${title} · ${difficultyText(puzzle)} · ${SITE_NAME}`;
}

/**
 * UI-DAILY: het speelscherm van de puzzel van de dag met de titel `title` (UI-HEAD, "Puzzel van
 * 21 december 2026"): de sitenaam als gewone tekst met de graadkiezer ernaast (UI-LEVEL), de
 * kop met de titel als `h1`, de graad, de rastergrootte en de link naar de spelregels (UI-RULES),
 * en daaronder bord, meldingen, knoppen en dossier. Zonder de knoppen van de preview (UI-PREVIEW)
 * en zonder oplossing (G-4).
 */
export function renderDailyScreen(title: string, puzzle: Puzzle, links: DailyLinks = START_LINKS): string {
  return [renderPlayHeader(title, puzzle, { ...links, siteName: SITE_NAME }), renderPlay(puzzle)].join("\n");
}

/**
 * De kop van de pagina zonder puzzel: de graadkiezer (UI-LEVEL), de sitenaam als `h1`, zonder
 * aparte regel met de sitenaam, en de link naar de spelregels zoals op het speelscherm (UI-RULES,
 * besluit van de mens bij F6b).
 */
function siteHeader({ rulesHref, levelPicker }: DailyLinks): string {
  return ['<header class="page-head">', renderSiteBar(levelPicker), `<h1 class="puzzle-title">${escapeHtml(SITE_NAME)}</h1>`, renderRulesLink(rulesHref), "</header>"].join("\n");
}

/**
 * UI-DAILY: de startpagina als de Amsterdamse datum niet in het venster staat: de kop "Daily
 * Murdoku" met de graadkiezer (UI-LEVEL) en de link naar de spelregels (UI-RULES), en "Er is nog
 * geen puzzel voor vandaag.".
 */
export function renderNoDailyPuzzle(links: DailyLinks = START_LINKS): string {
  return [siteHeader(links), `<p class="daily-note">${escapeHtml(NO_DAILY_PUZZLE_TEXT)}</p>`].join("\n");
}

/**
 * UI-DAILY: de startpagina zoals de build haar schrijft: de kop "Daily Murdoku" met de graadkiezer
 * (UI-LEVEL) en de link naar de spelregels (UI-RULES) en, alleen zonder JavaScript zichtbaar, "Zet JavaScript aan om de
 * puzzel te spelen.". Met JavaScript zet de browser er het speelscherm of `renderNoDailyPuzzle`
 * voor in de plaats.
 */
export function renderNoScriptScreen(links: DailyLinks = START_LINKS): string {
  return [siteHeader(links), `<noscript><p class="daily-note">${escapeHtml(NO_SCRIPT_TEXT)}</p></noscript>`].join("\n");
}
