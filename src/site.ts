import type { DailyPuzzle } from "./daily-puzzles.js";
import { serializePuzzle, type Puzzle } from "./model/puzzle.js";
import { serializeSolution, type Solution } from "./model/solution.js";
import type { RejectedAttempt } from "./publish/generate.js";
import { RULES_HREF_FROM_PUZZLE } from "./rules-page.js";
import { BOARD_CSS, FOCUS_COLOR, FOCUS_WIDTH_PX } from "./ui/board-css.js";
import { CHIP_CSS } from "./ui/chip-css.js";
import { DAILY_DIR, DAILY_TO_ROOT, type DailyLevel, SITE_NAME, dailyLinks, renderNoScriptScreen } from "./ui/daily-screen.js";
import { DOSSIER_CSS } from "./ui/dossier-css.js";
import { SERIF_FONT, fontFaceCss } from "./ui/fonts.js";
import { escapeHtml } from "./ui/html.js";
import { renderPlay, renderPlayHeader } from "./ui/play-page.js";
import { BASE_CSS, CARD, INK, MUTED, WIDE_LAYOUT_MIN_WIDTH_PX } from "./ui/style.js";

/*
 * De pagina's van de site, als HTML-tekst (spec §9.1). Welke pagina's een build schrijft,
 * bepaalt site-builder.ts: een productiebuild de startpagina, de pagina van de gemiddelde puzzel
 * (gemiddeld/, UI-DAILY) en de spelregels, een
 * preview-build ook het overzicht van de testpuzzels en een pagina per testpuzzel (UI-PREVIEW,
 * UI-INDEX). De pagina met de spelregels staat in rules-page.ts (UI-RULES).
 *
 * Een pagina is HTML met de stijl in een `<style>`-element, in de huisstijl van elke
 * pagina (UI-STYLE, src/ui/style.ts): papier, titels in de schreefletter Fraunces, tekst in Inter. De
 * enige andere bestanden zijn van de eigen site (UI-FONTS): de fonts (`fontFaceCss`, fonts.ts)
 * en, op de pagina van een puzzel, het entrypunt van de browsercode (`BROWSER_ENTRY`).
 */

/**
 * De stijl die alleen de startpagina heeft, naast die van het speelscherm (`PAGE_CSS`): de
 * sitenaam boven de kop van de puzzel van de dag, de graadkiezer (UI-LEVEL) en de tekst zonder
 * puzzel (UI-DAILY), en op een preview-build de lijst met testpuzzels onder het speelscherm
 * (UI-INDEX).
 */
const START_CSS: string = [
  // UI-LEVEL, UI-DAILY: boven de titel links de sitenaam en rechts de graadkiezer; past dat niet
  // naast elkaar, dan staat de graadkiezer onder de sitenaam. Zonder sitenaam staat hij ook rechts.
  ".site-bar{flex:1 0 100%;display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:12px;margin-bottom:4px}",
  ".site-name{margin:0;font-size:16px;font-weight:700;line-height:22px}",
  // De twee graden in één omlijnd blok, elke link 44 pixels hoog. De graad van de pagina is gevuld
  // en ook zonder kleur te herkennen: vet en niet onderstreept (UI-A11Y).
  `.level-picker{display:flex;border:2px solid ${INK};border-radius:6px}`,
  ".level-picker:only-child{margin-left:auto}",
  `.level-picker a{padding:11px 18px;color:${INK};font-size:15px;font-weight:600;line-height:22px}`,
  `.level-picker a[aria-current="page"]{color:${CARD};background-color:${INK};font-weight:700;text-decoration:none}`,
  // De focusrand ligt boven de link ernaast.
  ".level-picker a:focus-visible{position:relative;z-index:1}",
  ".daily-note{max-width:1180px;margin:0 auto;font-size:16px;line-height:1.5}",
  `.test-puzzles{max-width:1180px;margin:48px auto 0;padding-top:18px;border-top:3px double ${INK}}`,
  `.test-puzzles h2{margin:0 0 8px;font-family:${SERIF_FONT};font-size:26px;font-weight:600;line-height:1.2}`,
  ".test-puzzles ul{margin:0;padding-left:1.2em;font-size:16px;line-height:1.5}",
  ".test-puzzles ol{margin:0 0 6px;font-size:14px}",
  // Een link is minstens 44 pixels hoog, zodat hij op een telefoon goed te raken is.
  ".test-puzzles a{display:inline-block;padding:10px 0}",
].join("\n");

/** UI-DAILY: het id van het element met de puzzels van de dag op de startpagina. */
export const DAILY_PUZZLES_ID = "daily-puzzles";

/**
 * UI-DAILY: de puzzels van de dag als gegevens, voor de browser (besluit V76): één JSON-object
 * met per datum (YYYY-MM-DD) de puzzel in het puzzelformaat (`serializePuzzle`, G-5), in de
 * volgorde van `daily`. Er staat geen oplossing in (G-4). Zonder puzzels is er geen element.
 */
function dailyPuzzlesLine(daily: readonly DailyPuzzle[]): string {
  if (daily.length === 0) return "";
  const data = Object.fromEntries(daily.map(({ date, puzzle }) => [date, JSON.parse(serializePuzzle(puzzle)) as unknown]));
  return `    ${jsonScript(DAILY_PUZZLES_ID, JSON.stringify(data))}\n`;
}

/**
 * De startpagina (UI-DAILY, besluit V76). Ze heeft de stijl van het speelscherm, zodat de
 * browser er het speelscherm van de puzzel van vandaag kan tekenen. De build zet er de kop "Daily
 * Murdoku" op en, alleen zonder JavaScript zichtbaar, "Zet JavaScript aan om de puzzel te
 * spelen." (`renderNoScriptScreen`), in `div.daily-screen`. Daarna komt `extra`: op een
 * preview-build de lijst met testpuzzels, onder het speelscherm (UI-INDEX). Dan de puzzels van
 * de dag als gegevens (`daily`) en het entrypunt van de browsercode van de startpagina
 * (`DAILY_ENTRY`). `level` is de graad van de pagina: hij bepaalt de links in de kop
 * (`dailyLinks`) en het relatieve pad naar de root van de site (UI-LEVEL, UI-BUILD).
 */
function startPage(extra: string, daily: readonly DailyPuzzle[], level: DailyLevel = "makkelijk"): string {
  const toRoot = DAILY_TO_ROOT[level];
  return `<!DOCTYPE html>
<html lang="nl">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <title>${escapeHtml(SITE_NAME)}</title>
    <style>
${fontFaceCss(toRoot)}
${BASE_CSS}
${PAGE_CSS}
${BOARD_CSS}
${CHIP_CSS}
${DOSSIER_CSS}
${START_CSS}
    </style>
  </head>
  <body>
    <div class="daily-screen">
${renderNoScriptScreen(dailyLinks(level))}
    </div>
${extra}${dailyPuzzlesLine(daily)}    <script type="module" src="${toRoot}${BROWSER_MODULE_DIR}/${DAILY_ENTRY}"></script>
  </body>
</html>
`;
}

/**
 * De startpagina van een productiebuild: het speelscherm van de puzzel van vandaag, zonder lijst
 * met testpuzzels (UI-DAILY, UI-INDEX). De puzzels van de dag (`daily`) staan er als gegevens
 * op, zonder oplossing (G-4).
 */
export function renderPage(daily: readonly DailyPuzzle[] = []): string {
  return startPage("", daily);
}

/** UI-DAILY: waar de pagina van de gemiddelde puzzel van de dag in de build staat (besluit V86). */
export const MEDIUM_PAGE_PATH = `${DAILY_DIR.gemiddeld}index.html`;

/**
 * UI-DAILY: de pagina van de gemiddelde puzzel van de dag, in elke build dezelfde: de startpagina
 * van productie, één map dieper en met de gemiddelde puzzels (`daily`). Ze heeft nooit een lijst
 * met testpuzzels (UI-INDEX).
 */
export function renderMediumPage(daily: readonly DailyPuzzle[] = []): string {
  return startPage("", daily, "gemiddeld");
}

/**
 * UI-PREVIEW: waar de pagina van een testpuzzel in de build staat, als pad vanaf de map van de
 * site, met "/" als scheidingsteken. `name` is bij een golden fixture de titel en bij een
 * gegenereerde testpuzzel de naam van zijn testseed (`testSeedName`, generated-test-puzzles.ts).
 */
export function testPuzzlePath(name: string): string {
  return `testpuzzels/${name}.html`;
}

/** UI-INDEX: een gegenereerde testpuzzel in de lijst op de startpagina van een preview-build (besluit V58). */
export interface GeneratedListItem {
  /** De testseed: de titel van de puzzel en de linktekst (UI-HEAD). */
  seed: string;
  /** Waar zijn pagina staat, zoals `testPuzzlePath` het geeft; `undefined` als er voor de seed geen goedgekeurde puzzel is (G-3). */
  path: string | undefined;
  /** Zonder pagina: de afgekeurde pogingen van `generate`, in volgorde. */
  rejected: readonly RejectedAttempt[];
}

/** Een adres vanaf de startpagina. Het is relatief, zodat het ook klopt als de site niet in de root staat. */
function hrefOf(path: string): string {
  return path.split("/").map(encodeURIComponent).join("/");
}

/**
 * UI-INDEX: wat de lijst toont bij een testseed zonder goedgekeurde puzzel (besluit V60): de
 * seed, "Geen puzzel" en een genummerde lijst met per poging de regel-ID's van de afkeuring,
 * elk één keer. Bij een poging zonder puzzel (besluit V54) staat er de reden van de generator.
 */
function noPuzzleItem({ seed, rejected }: GeneratedListItem): string {
  const attempts = rejected.map(({ candidate, reasons }) => {
    const text = candidate
      ? [...new Set(reasons.map(({ rule }) => rule))].join(", ")
      : reasons.map(({ message }) => message).join("; ");
    return `              <li>${escapeHtml(text)}</li>\n`;
  });
  return [
    `          <li>${escapeHtml(seed)}: Geen puzzel\n`,
    "            <ol>\n",
    ...attempts,
    "            </ol>\n",
    "          </li>\n",
  ].join("");
}

/**
 * UI-INDEX: de startpagina van een preview-build: de startpagina van productie, met onder het
 * speelscherm een lijst met een link naar elke testpuzzel. De linktekst is de titel (UI-HEAD).
 *
 * Eerst staan de golden fixtures, in de volgorde van `titles`; de build geeft ze gesorteerd aan
 * (test-puzzles.ts). Daarna de gegenereerde testpuzzels, in de volgorde van `generated`: de
 * volgorde van de testseeds (besluit V59). Een testseed zonder goedgekeurde puzzel heeft geen
 * link: daar staat de seed met "Geen puzzel" en de afkeuring per poging (besluit V60). De
 * puzzels van de dag (`daily`, UI-DAILY) staan er als gegevens op, net als in productie, en de
 * lijst linkt er niet naar.
 */
export function renderPreviewStartPage(
  titles: readonly string[],
  generated: readonly GeneratedListItem[] = [],
  daily: readonly DailyPuzzle[] = [],
): string {
  const link = (path: string, title: string): string =>
    `          <li><a href="${escapeHtml(hrefOf(path))}">${escapeHtml(title)}</a></li>\n`;
  const list = [
    '    <section class="test-puzzles" aria-labelledby="test-puzzles-title">\n',
    '      <h2 id="test-puzzles-title">Testpuzzels (alleen preview)</h2>\n',
    "      <ul>\n",
    ...titles.map((title) => link(testPuzzlePath(title), title)),
    ...generated.map((item) => (item.path === undefined ? noPuzzleItem(item) : link(item.path, item.seed))),
    "      </ul>\n",
    "    </section>\n",
  ].join("");
  return startPage(list, daily);
}

/** De map in de site met de ES-modules van de browsercode. De build vult haar (site-builder.ts). */
export const BROWSER_MODULE_DIR = "js";

/**
 * Het entrypunt van de browsercode van de pagina van een testpuzzel (src/ui/play.ts), als pad
 * vanaf `dist/` en vanaf `BROWSER_MODULE_DIR`, met "/" als scheidingsteken.
 */
export const BROWSER_ENTRY = "ui/play.js";

/**
 * UI-DAILY: het entrypunt van de browsercode van de startpagina en van gemiddeld/
 * (src/ui/daily.ts), net als `BROWSER_ENTRY`. Het laadt geen oplossing (G-4). Voor de hint importeert het de solver, en
 * daarmee `model/solution.js`: dat is code, geen oplossing (UI-HINT, besluit V84).
 */
export const DAILY_ENTRY = "ui/daily.js";

/** UI-PREVIEW: de tekst van de knop die op een testpuzzel de oplossing toont. */
export const SHOW_SOLUTION_TEXT = "Toon oplossing (alleen preview)";

/** UI-RESTART: de tekst van de knop waarmee je een testpuzzel opnieuw begint. */
export const RESTART_TEXT = "Begin opnieuw (alleen preview)";

/** UI-PREVIEW, UI-RESTART: de knoppen die alleen op de pagina van een testpuzzel staan, onder de knoppen van §9. */
const PREVIEW_TOOLS: readonly string[] = [
  '<div class="preview-tools">',
  `<button type="button" class="show-solution">${SHOW_SOLUTION_TEXT}</button>`,
  `<button type="button" class="restart-puzzle">${RESTART_TEXT}</button>`,
  "</div>",
];

/**
 * JSON als inhoud van een `<script type="application/json">`. Een `<` staat er als `\u003c`,
 * zodat geen naam uit de puzzel het script-element kan sluiten of een commentaar kan openen;
 * `JSON.parse` leest er weer een `<` uit.
 */
function jsonScript(id: string, json: string): string {
  return `<script type="application/json" id="${id}">${json.replaceAll("<", "\\u003c")}</script>`;
}

/** UI-PENCIL: de achtergrond van de knop "Potlood" als het potlood aan staat: het geel van een potlood. */
const PENCIL_ON = "#F4D47C";

/**
 * De stijl van de pagina van een puzzel: de kop (UI-HEAD), de plaats van bord en dossier
 * (UI-MOBILE), de knoppen "Controleer oplossing" (UI-CHECK), "Potlood" (UI-PENCIL) en "Wis het bord" (UI-CLEAR), de
 * melding eronder (UI-MESSAGE) en de visueel verborgen live-regio voor plaatsingen
 * (UI-ANNOUNCE). Het bord en het dossier hebben hun eigen stijl (BOARD_CSS,
 * CHIP_CSS, DOSSIER_CSS), en wat elke pagina deelt staat in `BASE_CSS` (UI-STYLE). De
 * `@font-face`-regels staan apart (`fontFaceCss`), want het pad naar de fonts hangt af van de
 * map van de pagina (UI-FONTS).
 */
export const PAGE_CSS: string = [
  // De kop en het spel staan in het midden, hoogstens 1180 pixels breed.
  ".page-head,.play{max-width:1180px;margin-left:auto;margin-right:auto}",
  // UI-HEAD: de titel links, de graad, de rastergrootte en de spelregels ernaast, en een dubbele
  // lijn eronder. Op een smal scherm staan die drie onder de titel.
  `.page-head{display:flex;flex-wrap:wrap;align-items:flex-end;gap:4px 16px;margin-bottom:16px;padding-bottom:10px;border-bottom:3px double ${INK}}`,
  ".puzzle-title{flex:1 1 12em}",
  ".puzzle-meta{display:flex;flex-wrap:wrap;gap:0 16px;margin:0;padding:11px 0;font-size:15px;font-weight:600;line-height:22px}",
  // UI-RULES: de link naar de spelregels, met de opvulling 44 pixels hoog.
  ".page-links{margin:0;font-size:15px;font-weight:600;line-height:22px}",
  ".page-links a{display:inline-block;padding:11px 0}",
  // Smal scherm: één kolom, het bord boven het dossier. `minmax(0,1fr)` houdt beide binnen de
  // breedte van het scherm, zodat de pagina niet horizontaal scrolt.
  ".play{display:grid;grid-template-columns:minmax(0,1fr);gap:28px;align-items:start}",
  // Het bord met eronder de knoppen, de melding, de legenda en, op een testpuzzel, de knoppen van de preview.
  ".play-board{display:flex;flex-direction:column;gap:12px;min-width:0}",
  // De melding houdt minstens één regel vast, ook als ze leeg is; de browsercode maakt daar de hoogte
  // van de langste melding tot nu toe van (play-session.ts). Zo springen de legenda en het dossier eronder niet omhoog.
  ".message{min-height:1.4em;margin:0;font-size:15px;line-height:1.4}",
  // UI-CHECK, UI-CLEAR: de knoppen onder het bord. "Controleer oplossing" is de hoofdknop.
  // Zo krap dat de vier knoppen op een scherm van 1280 pixels op één regel staan: dan is er onder het bord
  // plaats voor een melding zonder te scrollen. Op een telefoon staan er twee op een regel (UI-MOBILE).
  ".board-tools{display:flex;flex-wrap:wrap;gap:12px 8px}",
  // UI-A11Y: de focus is altijd zichtbaar. Een cel van het bord heeft haar eigen rand (BOARD_CSS).
  `:focus-visible{outline:${FOCUS_WIDTH_PX}px solid ${FOCUS_COLOR};outline-offset:2px}`,
  `.board-tools button{min-height:48px;padding:8px 11px;border:2px solid ${INK};border-radius:6px;color:${INK};background-color:${CARD};font:inherit;font-size:15px;font-weight:700;line-height:1.2;cursor:pointer}`,
  `.board-tools .check-placement{color:${CARD};background-color:${INK}}`,
  // UI-PENCIL: een schuifje voor de tekst: uit is het bolletje links en open, aan rechts en dicht, met een
  // dikkere rand om de knop. De knop houdt zijn maat. Het schuifje bestaat uit randen: die blijven ook staan
  // in een weergave met hoog contrast, waar de browser kleuren en schaduwen weghaalt (UI-A11Y).
  ".toggle-pencil{position:relative;display:inline-flex;align-items:center;gap:6px}",
  '.toggle-pencil::before{content:"";box-sizing:border-box;width:26px;height:16px;border:2px solid;border-radius:8px}',
  '.toggle-pencil::after{content:"";position:absolute;top:50%;left:14px;box-sizing:border-box;width:10px;height:10px;margin-top:-5px;border:2px solid;border-radius:50%}',
  `.board-tools .toggle-pencil[aria-pressed="true"]{background-color:${PENCIL_ON};box-shadow:inset 0 0 0 1.5px ${INK}}`,
  '.toggle-pencil[aria-pressed="true"]::after{left:24px;border-width:5px}',
  // Voor het oog verborgen, niet voor een schermlezer: 1 × 1 pixel, afgeknipt en buiten de
  // opmaak. Geen display:none of visibility:hidden: dan leest een schermlezer niets voor.
  ".visually-hidden{position:absolute;width:1px;height:1px;margin:-1px;padding:0;border:0;overflow:hidden;clip-path:inset(50%);white-space:nowrap}",
  // Breed scherm: bord en dossier naast elkaar, even breed.
  `@media (min-width:${WIDE_LAYOUT_MIN_WIDTH_PX}px){.play{grid-template-columns:repeat(2,minmax(0,1fr));gap:40px}}`,
].join("\n");

/** UI-PREVIEW: de stijl van de knoppen die alleen op een testpuzzel staan. Een pagina zonder oplossing heeft haar niet. */
export const PREVIEW_CSS: string = [
  ".preview-tools{display:flex;flex-wrap:wrap;gap:8px}",
  `.preview-tools button{min-height:44px;padding:8px 18px;border:1.5px dashed #8A7F72;border-radius:6px;color:${MUTED};background-color:transparent;font:inherit;font-size:15px;cursor:pointer}`,
].join("\n");

/**
 * De pagina van één puzzel (spec §9): de kop, de plattegrond (§9.2), het dossier (§9.3) en wat
 * de browsercode nodig heeft om ermee te spelen (§9.4, src/ui/play.ts).
 *
 * - UI-HEAD: de kop toont `title` (`.puzzle-title`), de graad in woorden (`.puzzle-difficulty`:
 *   "Makkelijk", "Gemiddeld" of "Moeilijk", uit `difficulty`, D-1) en de rastergrootte
 *   (`.puzzle-size`: "6 × 6"). Het formaat heeft geen titelveld (G-5): bij een golden fixture
 *   is de titel de naam van de fixture, bij een gegenereerde testpuzzel zijn testseed.
 * - UI-RULES: in de kop staat de link "Spelregels" (`.page-links a`) naar de pagina met de
 *   spelregels (rules-page.ts). Het adres is relatief, net als dat van de browsercode.
 * - UI-MOBILE: `.play` zet het bord boven het dossier op een smal scherm en ernaast op een
 *   breed scherm.
 * - UI-MESSAGE: onder de knoppen van het bord staat de statusregio (`p.message` met `role="status"` en
 *   `aria-live="polite"`), leeg bij het openen. De browsercode zet er de meldingen in die de
 *   speler ziet (UI-BLOCKED-CLICK, UI-CHECK); ze verdwijnen na een vaste duur vanzelf, behalve
 *   "Opgelost. …" (UI-LOCK).
 * - UI-CHECK: onder het bord staat de knop "Controleer oplossing" (`button.check-placement`), op
 *   elke pagina van een puzzel. De browsercode controleert de plaatsing met de clue-predicaten
 *   en de puzzel van de pagina; een oplossing heeft ze daar niet voor nodig (G-4).
 * - UI-KEYS: daarnaast staat er een visueel verborgen live-regio (`p.announcement` met
 *   `aria-live="polite"`), ook leeg bij het openen. De browsercode kondigt er plaatsen,
 *   verplaatsen, verdringen, oppakken, doorstrepen en wissen in aan, alleen voor een
 *   schermlezer (besluit van de product owner bij PR #88).
 * - UI-PENCIL: onder het bord staat de knop "Potlood" (`button.toggle-pencil`), op elke pagina van een
 *   puzzel; `aria-pressed` zegt of het potlood aan staat.
 * - UI-CLEAR: onder het bord staat de knop "Wis het bord" (`button.clear-board`), op elke
 *   pagina van een puzzel.
 * - G-4: de puzzel staat als JSON in het puzzelformaat op de pagina (`#puzzle-data`,
 *   `serializePuzzle`), en de pagina laadt het entrypunt van de browsercode als module. Het
 *   adres is relatief: de pagina van een puzzel staat één map diep (`testPuzzlePath`).
 * - UI-PREVIEW: alleen met `solution` (een testpuzzel in een preview-build) staat ook de
 *   oplossing als JSON op de pagina (`#solution-data`), met de knop "Toon oplossing (alleen
 *   preview)" (`button.show-solution`). Zonder `solution` heeft de pagina geen knop en geen
 *   oplossing, in geen enkele vorm (G-4).
 * - UI-RESTART: een testpuzzel heeft daarnaast de knop "Begin opnieuw (alleen preview)"
 *   (`button.restart-puzzle`). Zonder `solution` heeft de pagina die knop niet (besluit V61).
 * - UI-SAVE: de browsercode bewaart de voortgang in de opslag van de browser, apart per puzzel:
 *   de sleutel is de titel in `.puzzle-title`.
 * - UI-CLUE-ERROR: kan voor een clue geen zin worden gemaakt (T-4, T-8), dan gooit de functie
 *   de `ClueSentenceError` met het regel-ID: er komt geen halve pagina terug.
 *
 * De puzzel moet door `validatePuzzle` zijn gekomen. Is `difficulty` toch geen waarde uit D-1,
 * dan gooit de functie een fout met `V-DIFFICULTY` (besluit V34): de kop toont nooit een lege
 * of verzonnen graad. De puzzel en de oplossing veranderen niet.
 */
export function renderPuzzlePage(title: string, puzzle: Puzzle, solution?: Solution): string {
  // Eerst de kop: die gooit de fout met V-DIFFICULTY.
  const header = renderPlayHeader(title, puzzle, { rulesHref: RULES_HREF_FROM_PUZZLE });
  return [
    "<!DOCTYPE html>",
    '<html lang="nl">',
    "<head>",
    '<meta charset="utf-8" />',
    '<meta name="viewport" content="width=device-width, initial-scale=1" />',
    `<title>${escapeHtml(title)} · ${SITE_NAME}</title>`,
    "<style>",
    fontFaceCss("../"),
    BASE_CSS,
    PAGE_CSS,
    BOARD_CSS,
    CHIP_CSS,
    DOSSIER_CSS,
    ...(solution === undefined ? [] : [PREVIEW_CSS]),
    "</style>",
    "</head>",
    "<body>",
    header,
    renderPlay(puzzle, solution === undefined ? [] : PREVIEW_TOOLS),
    jsonScript("puzzle-data", serializePuzzle(puzzle)),
    ...(solution === undefined ? [] : [jsonScript("solution-data", serializeSolution(solution))]),
    `<script type="module" src="../${BROWSER_MODULE_DIR}/${BROWSER_ENTRY}"></script>`,
    "</body>",
    "</html>",
    "",
  ].join("\n");
}
