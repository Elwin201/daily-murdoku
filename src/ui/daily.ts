import { parsePuzzle } from "../model/puzzle.js";
import { dailyTitle, todaysDailyDate } from "./daily-date.js";
import { type DailyLinks, dailyDocumentTitle, renderDailyScreen, renderNoDailyPuzzle } from "./daily-screen.js";
import { element, startPlay } from "./play-session.js";
import { dailyProgressKey } from "./saved-progress.js";

/*
 * Het entrypunt van de browsercode van de startpagina en van de pagina van de gemiddelde puzzel,
 * gemiddeld/ (spec UI-DAILY, G-2; besluiten V76 en V86). Beide pagina's (`renderPage`,
 * `renderPreviewStartPage` en `renderMediumPage` in src/site.ts) laden dit bestand als module, in
 * elke build. Welke graad de pagina toont, volgt uit haar puzzels.
 *
 * De pagina heeft de puzzels van het venster als JSON (`#daily-puzzles`): per Amsterdamse datum
 * (YYYY-MM-DD) een puzzel in het puzzelformaat, zonder oplossing (G-4). Dit bestand kiest de
 * Amsterdamse datum van nu, volgens de klok van het apparaat (`todaysDailyDate`), en tekent in
 * `div.daily-screen`:
 * - staat die datum in het venster: het speelscherm van die puzzel (`renderDailyScreen`), met de
 *   documenttitel "{titel} · {graad} · Daily Murdoku", en begint het spel (`startPlay`, zonder
 *   oplossing), met een eigen sleutel per graad voor de voortgang (`dailyProgressKey`, UI-SAVE);
 * - anders: de kop "Daily Murdoku" en "Er is nog geen puzzel voor vandaag." (`renderNoDailyPuzzle`).
 *   De documenttitel blijft dan "Daily Murdoku".
 *
 * De pagina wisselt niet vanzelf om middernacht: na herladen kiest ze opnieuw (UI-DAILY). Dit
 * bestand laadt geen oplossing (G-4). Via de hint laadt het de solver, en die laadt
 * src/model/solution.ts voor zijn controle van R-PLACE: dat is code, geen oplossing (UI-HINT,
 * besluit V84).
 */

const screen = element(".daily-screen");
// UI-RULES, UI-LEVEL: het adres van de spelregels en de graadkiezer zoals de build ze voor deze
// pagina schreef: op gemiddeld/ zijn ze anders dan op de startpagina (UI-BUILD).
const links: DailyLinks = {
  rulesHref: element(".daily-screen .page-links a").getAttribute("href") ?? "",
  levelPicker: element(".daily-screen .level-picker").outerHTML,
};
const data = document.getElementById("daily-puzzles")?.textContent;
const puzzles: Record<string, unknown> = data === undefined || data === null ? {} : (JSON.parse(data) as Record<string, unknown>);
const date = todaysDailyDate(new Date(), Object.keys(puzzles));

if (date === undefined) {
  screen.innerHTML = renderNoDailyPuzzle(links);
} else {
  const parsed = parsePuzzle(JSON.stringify(puzzles[date]));
  if (!parsed.ok) {
    throw new Error(`de puzzel van ${date} is niet in te lezen: ${parsed.errors.map((error) => `${error.rule}: ${error.message}`).join("; ")}`);
  }
  const title = dailyTitle(date);
  screen.innerHTML = renderDailyScreen(title, parsed.value, links);
  document.title = dailyDocumentTitle(title, parsed.value);
  startPlay(parsed.value, dailyProgressKey(title, parsed.value.difficulty));
}
