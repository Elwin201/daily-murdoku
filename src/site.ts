import { greet } from "./index.js";
import type { Difficulty, Puzzle } from "./model/puzzle.js";
import { BOARD_CSS } from "./ui/board-css.js";
import { renderBoard } from "./ui/board.js";
import { CHIP_CSS } from "./ui/chip-css.js";
import { DOSSIER_CSS } from "./ui/dossier-css.js";
import { renderDossier } from "./ui/dossier.js";
import { escapeHtml } from "./ui/html.js";

/*
 * De pagina's van de site, als HTML-tekst (spec §9.1). Welke pagina's een build schrijft,
 * bepaalt site-builder.ts: een productiebuild alleen de startpagina, een preview-build ook
 * het overzicht van de testpuzzels en een pagina per testpuzzel (UI-PREVIEW, UI-INDEX).
 *
 * Er is geen browsercode: een pagina is statische HTML met de stijl in een `<style>`-element,
 * en verwijst naar geen enkel ander bestand (UI-FONTS). Fonts en de verdere huisstijl komen
 * in een latere story.
 */

/** De startpagina. `extra` komt aan het eind van `<main>`; een productiebuild heeft er geen. */
function startPage(message: string, extra: string): string {
  const safe = escapeHtml(message);
  return `<!DOCTYPE html>
<html lang="nl">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <title>Daily Murdoku</title>
  </head>
  <body>
    <main>
      <h1 data-testid="greeting">${safe}</h1>
${extra}    </main>
  </body>
</html>
`;
}

/** De startpagina van een productiebuild. Ze toont geen lijst met testpuzzels (UI-INDEX). */
export function renderPage(message: string = greet()): string {
  return startPage(message, "");
}

/**
 * UI-PREVIEW: waar de pagina van de testpuzzel met deze titel in de build staat, als pad
 * vanaf de map van de site, met "/" als scheidingsteken.
 */
export function testPuzzlePath(title: string): string {
  return `testpuzzels/${title}.html`;
}

/**
 * UI-INDEX: de startpagina van een preview-build: de startpagina van productie, met daaronder
 * een lijst met een link naar elke testpuzzel. De linktekst is de titel (UI-HEAD). De links
 * staan in de volgorde van `titles`; de build geeft ze gesorteerd aan (test-puzzles.ts).
 */
export function renderPreviewStartPage(titles: readonly string[]): string {
  const items = titles.map((title) => {
    // Het adres is relatief, zodat het ook klopt als de site niet in de root staat.
    const href = testPuzzlePath(title).split("/").map(encodeURIComponent).join("/");
    return `          <li><a href="${escapeHtml(href)}">${escapeHtml(title)}</a></li>\n`;
  });
  const list = [
    '      <section class="test-puzzles" aria-labelledby="test-puzzles-title">\n',
    '        <h2 id="test-puzzles-title">Testpuzzels (alleen preview)</h2>\n',
    "        <ul>\n",
    ...items,
    "        </ul>\n",
    "      </section>\n",
  ].join("");
  return startPage(greet(), list);
}

/** UI-HEAD: de graad in woorden (D-1). */
const DIFFICULTY_TEXT: Record<Difficulty, string> = {
  makkelijk: "Makkelijk",
  gemiddeld: "Gemiddeld",
  moeilijk: "Moeilijk",
};

/** UI-MOBILE: vanaf deze breedte, in CSS-pixels, staan bord en dossier naast elkaar; daaronder staat het bord boven het dossier. */
export const WIDE_LAYOUT_MIN_WIDTH_PX = 900;

/**
 * De stijl van de pagina van een puzzel: de kop (UI-HEAD) en de plaats van bord en dossier
 * (UI-MOBILE). Het bord en het dossier hebben hun eigen stijl (BOARD_CSS, CHIP_CSS,
 * DOSSIER_CSS). Het lettertype is dat van het systeem: de site haalt nergens een font op
 * (UI-FONTS).
 */
export const PAGE_CSS: string = [
  "body{margin:0;padding:16px;font-family:system-ui,sans-serif;color:#2B2622;background-color:#F4EEDF}",
  ".page-head{margin:0 0 20px}",
  ".puzzle-title{margin:0;font-size:28px;font-weight:500;line-height:1.2;overflow-wrap:anywhere}",
  ".puzzle-meta{display:flex;flex-wrap:wrap;gap:0 12px;margin:4px 0 0;font-size:14px;color:#5C534B}",
  // Smal scherm: één kolom, het bord boven het dossier. `minmax(0,1fr)` houdt beide binnen de
  // breedte van het scherm, zodat de pagina niet horizontaal scrolt.
  ".play{display:grid;grid-template-columns:minmax(0,1fr);gap:28px;align-items:start}",
  // Breed scherm: bord en dossier naast elkaar.
  `@media (min-width:${WIDE_LAYOUT_MIN_WIDTH_PX}px){.play{grid-template-columns:minmax(0,5fr) minmax(0,6fr)}}`,
].join("\n");

/**
 * De pagina van één puzzel (spec §9): de kop, de plattegrond (§9.2) en het dossier (§9.3).
 *
 * - UI-HEAD: de kop toont `title` (`.puzzle-title`), de graad in woorden (`.puzzle-difficulty`:
 *   "Makkelijk", "Gemiddeld" of "Moeilijk", uit `difficulty`, D-1) en de rastergrootte
 *   (`.puzzle-size`: "6 × 6"). Het formaat heeft geen titelveld (G-5): bij een golden fixture
 *   is de titel de naam van de fixture.
 * - UI-MOBILE: `.play` zet het bord boven het dossier op een smal scherm en ernaast op een
 *   breed scherm.
 * - UI-CLUE-ERROR: kan voor een clue geen zin worden gemaakt (T-4, T-8), dan gooit de functie
 *   de `ClueSentenceError` met het regel-ID: er komt geen halve pagina terug.
 *
 * De puzzel moet door `validatePuzzle` zijn gekomen. Is `difficulty` toch geen waarde uit D-1,
 * dan gooit de functie een fout met `V-DIFFICULTY` (besluit V34): de kop toont nooit een lege
 * of verzonnen graad. De oplossing staat niet op de pagina. De puzzel zelf verandert niet.
 */
export function renderPuzzlePage(title: string, puzzle: Puzzle): string {
  // `Object.hasOwn`: de waarde komt uit JSON, dus ook "toString" mag geen tekst opleveren.
  if (typeof puzzle.difficulty !== "string" || !Object.hasOwn(DIFFICULTY_TEXT, puzzle.difficulty)) {
    const found = puzzle.difficulty === undefined ? "ontbreekt" : `is ${JSON.stringify(puzzle.difficulty)}`;
    throw new Error(`V-DIFFICULTY: difficulty ${found}; de kop kent alleen ${Object.keys(DIFFICULTY_TEXT).join(", ")} (D-1)`);
  }
  const safeTitle = escapeHtml(title);
  return [
    "<!DOCTYPE html>",
    '<html lang="nl">',
    "<head>",
    '<meta charset="utf-8" />',
    '<meta name="viewport" content="width=device-width, initial-scale=1" />',
    `<title>${safeTitle} · Daily Murdoku</title>`,
    "<style>",
    PAGE_CSS,
    BOARD_CSS,
    CHIP_CSS,
    DOSSIER_CSS,
    "</style>",
    "</head>",
    "<body>",
    '<header class="page-head">',
    `<h1 class="puzzle-title">${safeTitle}</h1>`,
    '<p class="puzzle-meta">',
    `<span class="puzzle-difficulty">${DIFFICULTY_TEXT[puzzle.difficulty]}</span>`,
    `<span class="puzzle-size">${puzzle.size} × ${puzzle.size}</span>`,
    "</p>",
    "</header>",
    '<main class="play">',
    renderBoard(puzzle).trimEnd(),
    renderDossier(puzzle).trimEnd(),
    "</main>",
    "</body>",
    "</html>",
    "",
  ].join("\n");
}
