import { parsePuzzle } from "../model/puzzle.js";
import { dailyTitle, todaysDailyDate } from "./daily-date.js";
import { dailyDocumentTitle, renderDailyScreen, renderNoDailyPuzzle } from "./daily-screen.js";
import { element, startPlay } from "./play-session.js";

/*
 * Het entrypunt van de browsercode van de startpagina (spec UI-DAILY, G-2; besluit V76). De
 * startpagina (`renderPage` en `renderPreviewStartPage` in src/site.ts) laadt dit bestand als
 * module, in elke build.
 *
 * De pagina heeft de puzzels van het venster als JSON (`#daily-puzzles`): per Amsterdamse datum
 * (YYYY-MM-DD) een puzzel in het puzzelformaat, zonder oplossing (G-4). Dit bestand kiest de
 * Amsterdamse datum van nu, volgens de klok van het apparaat (`todaysDailyDate`), en tekent in
 * `div.daily-screen`:
 * - staat die datum in het venster: het speelscherm van die puzzel (`renderDailyScreen`), met de
 *   documenttitel "{titel} · Daily Murdoku", en begint het spel (`startPlay`, zonder oplossing);
 * - anders: de kop "Daily Murdoku" en "Er is nog geen puzzel voor vandaag." (`renderNoDailyPuzzle`).
 *   De documenttitel blijft dan "Daily Murdoku".
 *
 * De pagina wisselt niet vanzelf om middernacht: na herladen kiest ze opnieuw (UI-DAILY). Dit
 * bestand laadt geen oplossing (G-4). Via de hint laadt het de solver, en die laadt
 * src/model/solution.ts voor zijn controle van R-PLACE: dat is code, geen oplossing (UI-HINT,
 * besluit V84).
 */

const screen = element(".daily-screen");
const data = document.getElementById("daily-puzzles")?.textContent;
const puzzles: Record<string, unknown> = data === undefined || data === null ? {} : (JSON.parse(data) as Record<string, unknown>);
const date = todaysDailyDate(new Date(), Object.keys(puzzles));

if (date === undefined) {
  screen.innerHTML = renderNoDailyPuzzle();
} else {
  const parsed = parsePuzzle(JSON.stringify(puzzles[date]));
  if (!parsed.ok) {
    throw new Error(`de puzzel van ${date} is niet in te lezen: ${parsed.errors.map((error) => `${error.rule}: ${error.message}`).join("; ")}`);
  }
  const title = dailyTitle(date);
  // Eerst het speelscherm met de titel: daaruit haalt `startPlay` de sleutel van de voortgang (UI-SAVE).
  screen.innerHTML = renderDailyScreen(title, parsed.value);
  document.title = dailyDocumentTitle(title);
  startPlay(parsed.value);
}
