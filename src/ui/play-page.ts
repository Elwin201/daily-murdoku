import type { Difficulty, Puzzle } from "../model/puzzle.js";
import { renderBoard, renderLegend } from "./board.js";
import { renderDossier } from "./dossier.js";
import { hintK } from "./hint.js";
import { escapeHtml } from "./html.js";

/*
 * Het speelscherm van een puzzel als HTML (spec §9): de kop (UI-HEAD) en daaronder bord,
 * meldingen, knoppen en dossier. De pagina van een testpuzzel krijgt het van de build
 * (`renderPuzzlePage` in src/site.ts); op de startpagina en op gemiddeld/ tekent de browser het
 * voor de puzzel van vandaag (src/ui/daily-screen.ts, UI-DAILY). Zo zijn die schermen hetzelfde.
 *
 * Deze code draait ook in de browser: ze importeert alleen uit src/ui/ en src/model/, en
 * gebruikt geen DOM en geen Node-module.
 */

/** UI-RULES: de map van de spelregels in de site. */
export const RULES_DIR = "spelregels";

/** UI-RULES: de tekst van de link naar de spelregels, en de hoofdkop van die pagina. */
export const RULES_LINK_TEXT = "Spelregels";

/** UI-CHECK: de tekst van de knop die de plaatsing controleert. */
export const CHECK_SOLUTION_TEXT = "Controleer oplossing";

/** UI-CLEAR: de tekst van de knop die het bord wist. */
export const CLEAR_BOARD_TEXT = "Wis het bord";

/** UI-HINT: de tekst van de knop die om een hint vraagt (besluit V84). */
export const HINT_TEXT = "Geef een hint";

/** UI-PENCIL: de tekst van de knop die het potlood aan- en uitzet (besluit V90). */
export const PENCIL_TEXT = "Potlood";

/** UI-HEAD: de graad in woorden (D-1). */
export const DIFFICULTY_TEXT: Record<Difficulty, string> = {
  makkelijk: "Makkelijk",
  gemiddeld: "Gemiddeld",
  moeilijk: "Moeilijk",
};

/**
 * UI-RULES: de link "Spelregels" naar `rulesHref`, in `p.page-links`. Zo staat hij in de kop van
 * het speelscherm en van de startpagina zonder puzzel of zonder JavaScript, met dezelfde opmaak.
 */
export function renderRulesLink(rulesHref: string): string {
  return `<p class="page-links"><a href="${escapeHtml(rulesHref)}">${RULES_LINK_TEXT}</a></p>`;
}

/** Wat er boven de kop en naast de titel staat. */
export interface PlayHeaderOptions {
  /** UI-RULES: het adres van de spelregels vanaf de pagina. */
  rulesHref: string;
  /** UI-DAILY: de sitenaam als gewone tekst vóór de graadkiezer; `undefined` zonder die tekst. */
  siteName?: string;
  /** UI-LEVEL: de graadkiezer als HTML, boven de kop; `undefined` op een pagina zonder graadkiezer (en dus zonder sitenaam). */
  levelPicker?: string;
}

/**
 * UI-LEVEL, UI-DAILY: de regel boven de kop (`div.site-bar`): de sitenaam als gewone tekst
 * (`p.site-name`, geen kop en geen link) en daarna de graadkiezer. De stijl zet ze naast elkaar,
 * en onder elkaar als dat niet past (besluit V88). Zonder puzzel van vandaag is er geen
 * `siteName`: dan staat die al in de kop.
 */
export function renderSiteBar(levelPicker: string, siteName?: string): string {
  return ['<div class="site-bar">', ...(siteName === undefined ? [] : [`<p class="site-name">${escapeHtml(siteName)}</p>`]), levelPicker, "</div>"].join("\n");
}

/**
 * UI-HEAD: de graad van de puzzel in woorden (D-1). De puzzel moet door `validatePuzzle` zijn
 * gekomen. Is `difficulty` toch geen waarde uit D-1, dan gooit de functie een fout met
 * `V-DIFFICULTY` (besluit V34): de pagina toont nooit een lege of verzonnen graad.
 */
export function difficultyText({ difficulty }: Puzzle): string {
  // `Object.hasOwn`: de waarde komt uit JSON, dus ook "toString" mag geen tekst opleveren.
  if (typeof difficulty !== "string" || !Object.hasOwn(DIFFICULTY_TEXT, difficulty)) {
    const found = difficulty === undefined ? "ontbreekt" : `is ${JSON.stringify(difficulty)}`;
    throw new Error(`V-DIFFICULTY: difficulty ${found}; de kop kent alleen ${Object.keys(DIFFICULTY_TEXT).join(", ")} (D-1)`);
  }
  return DIFFICULTY_TEXT[difficulty];
}

/**
 * UI-HEAD: de kop van het speelscherm (`header.page-head`): de titel (`h1.puzzle-title`), de
 * graad in woorden (`.puzzle-difficulty`: "Makkelijk", "Gemiddeld" of "Moeilijk", uit
 * `difficulty`, D-1), de rastergrootte (`.puzzle-size`: "6 × 6") en de link naar de spelregels
 * (UI-RULES). Met `levelPicker` staat daarboven de regel met de sitenaam en de graadkiezer
 * (`renderSiteBar`; UI-DAILY, UI-LEVEL).
 *
 * De puzzel moet door `validatePuzzle` zijn gekomen. Is `difficulty` toch geen waarde uit D-1,
 * dan gooit de functie de fout van `difficultyText`.
 */
export function renderPlayHeader(title: string, puzzle: Puzzle, { rulesHref, siteName, levelPicker }: PlayHeaderOptions): string {
  return [
    '<header class="page-head">',
    ...(levelPicker === undefined ? [] : [renderSiteBar(levelPicker, siteName)]),
    `<h1 class="puzzle-title">${escapeHtml(title)}</h1>`,
    '<p class="puzzle-meta">',
    `<span class="puzzle-difficulty">${difficultyText(puzzle)}</span>`,
    `<span class="puzzle-size">${puzzle.size} × ${puzzle.size}</span>`,
    "</p>",
    renderRulesLink(rulesHref),
    "</header>",
  ].join("\n");
}

/**
 * Het spel onder de kop (`main.play`): het bord (§9.2) met eronder de knoppen "Controleer
 * oplossing" (UI-CHECK), "Geef een hint" bij een puzzel met `difficulty` `makkelijk` of
 * `gemiddeld` (UI-HINT, besluit V87), "Potlood" (UI-PENCIL, besluit V90) en "Wis het bord" (UI-CLEAR), de statusregio voor de
 * meldingen (UI-MESSAGE) en de visueel verborgen live-regio voor de aankondigingen
 * (UI-ANNOUNCE) en de legenda (UI-BLOCK), en daarnaast het dossier (§9.3). De statusregio staat onder de
 * knoppen: zo blijven die op hun plek als de melding van lengte verandert. De legenda is vaste uitleg en
 * staat daar weer onder: zo is van de melding zonder te scrollen zo veel mogelijk in beeld. `previewTools`
 * komt onder de legenda: op de pagina van een testpuzzel de knoppen "Toon oplossing (alleen preview)"
 * (UI-PREVIEW) en "Begin opnieuw (alleen preview)" (UI-RESTART). Die maakt src/site.ts, zodat
 * hun tekst niet in de browsercode van de startpagina staat.
 *
 * Kan voor een clue geen zin worden gemaakt (T-4, T-8), dan gooit de functie de
 * `ClueSentenceError` met het regel-ID (UI-CLUE-ERROR).
 */
export function renderPlay(puzzle: Puzzle, previewTools: readonly string[] = []): string {
  return [
    '<main class="play">',
    '<div class="play-board">',
    renderBoard(puzzle).trimEnd(),
    '<div class="board-tools">',
    `<button type="button" class="check-placement">${CHECK_SOLUTION_TEXT}</button>`,
    // UI-HINT: alleen een graad met een k voor de hint heeft de knop; `moeilijk` wacht op D-4.
    ...(hintK(puzzle.difficulty) !== undefined ? [`<button type="button" class="give-hint">${HINT_TEXT}</button>`] : []),
    // UI-PENCIL: bij elke puzzel, uit bij het openen; de browsercode zet hem aan en uit.
    `<button type="button" class="toggle-pencil" aria-pressed="false">${PENCIL_TEXT}</button>`,
    `<button type="button" class="clear-board">${CLEAR_BOARD_TEXT}</button>`,
    "</div>",
    '<p class="message" role="status" aria-live="polite"></p>',
    '<p class="announcement visually-hidden" aria-live="polite"></p>',
    renderLegend(),
    ...previewTools,
    "</div>",
    renderDossier(puzzle).trimEnd(),
    "</main>",
  ].join("\n");
}
