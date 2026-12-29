/*
 * De pagina met de spelregels (spec UI-RULES): een korte uitleg van de plaatsingsregel
 * (R-PLACE-1, R-PLACE-2), blokkerende objecten (R-OBJ-1), het slachtoffer en de moordenaar
 * (R-KILL-1, R-KILL-2) en de begrippen uit §4.1, waaronder "boven/onder/links/rechts" volgens
 * besluit V3 en "niet" volgens R-CLUE-4. Daarna staat er wat de hint doet (UI-HINT, besluit V87)
 * en hoe het potlood werkt (UI-PENCIL, UI-NOTE, besluit V90).
 *
 * De tekst staat hier vast en zegt niets wat de spec niet zegt. Een voorbeeldzin is letterlijk
 * een zin uit de vertaaltabel van §4.3 en staat in een `span.clue-example`; de test vergelijkt
 * elke voorbeeldzin met de vertaaltabel (src/rules-page.test.ts).
 *
 * De pagina is dezelfde in een productiebuild en in een preview-build. Ze bevat geen puzzel,
 * geen oplossing en geen script (G-4), en verwijst alleen naar de fonts van de eigen site
 * (UI-FONTS).
 */

import { SERIF_FONT, fontFaceCss } from "./ui/fonts.js";
import { CLEAR_BOARD_TEXT, HINT_TEXT, PENCIL_TEXT, RULES_DIR, RULES_LINK_TEXT } from "./ui/play-page.js";
import { BASE_CSS, INK } from "./ui/style.js";

export { RULES_LINK_TEXT };

/** UI-RULES: waar de pagina met de spelregels in de build staat, als pad vanaf de map van de site, met "/" als scheidingsteken. */
export const RULES_PAGE_PATH = `${RULES_DIR}/index.html`;

/** UI-RULES: het adres van de spelregels vanaf een pagina die één map diep staat, zoals de pagina van een puzzel (`testPuzzlePath`). */
export const RULES_HREF_FROM_PUZZLE = `../${RULES_DIR}/`;

/**
 * De stijl van de spelregels, naast de basisstijl van elke pagina (`BASE_CSS`, UI-STYLE): één
 * smalle kolom tekst, met koppen in Fraunces en onder de titel dezelfde dubbele lijn als onder de
 * kop van een puzzel.
 */
const RULES_CSS: string = [
  ".rules{max-width:40em;margin:0 auto;font-size:16px;line-height:1.5}",
  `.rules h1{margin-bottom:20px;padding-bottom:10px;border-bottom:3px double ${INK}}`,
  `.rules h2{margin:28px 0 8px;font-family:${SERIF_FONT};font-size:22px;font-weight:600;line-height:1.3}`,
  ".rules p{margin:0 0 10px}",
  ".rules ul{margin:0 0 10px;padding-left:1.2em}",
  ".rules li{margin:0 0 6px}",
  ".clue-example{font-style:italic}",
].join("\n");

/** Een voorbeeldzin: letterlijk een zin uit de vertaaltabel (§4.3), tussen aanhalingstekens. */
function example(sentence: string): string {
  return `“<span class="clue-example">${sentence}</span>”`;
}

/** De tekst van de spelregels: de inleiding en per onderwerp een kop met de uitleg eronder. */
const RULES_BODY: string = [
  `<h1>${RULES_LINK_TEXT}</h1>`,
  "<p>In een Murdoku zet je het slachtoffer en de verdachten op de plattegrond. De clues in het dossier zeggen waar iedereen stond. Elke puzzel heeft precies één oplossing, en die vind je zonder te gokken. Staat iedereen goed, dan weet je wie de moordenaar is.</p>",

  // R-PLACE-1, R-PLACE-2, R-PLACE-3
  "<h2>Eén persoon per rij en per kolom</h2>",
  "<p>In elke rij staat precies één persoon, en in elke kolom ook. Het slachtoffer telt mee. Twee personen staan dus nooit in dezelfde rij, in dezelfde kolom of in dezelfde cel.</p>",

  // R-OBJ-1, R-OBJ-2, UI-BLOCK
  "<h2>Blokkerende objecten</h2>",
  "<p>Op sommige objecten kan niemand staan, zoals een tafel, een plant of een kast. Een cel met zo’n blokkerend object is op de plattegrond gearceerd: daar staat nooit een persoon.</p>",
  "<p>Op andere objecten kan wel iemand zitten, liggen of staan, zoals een stoel, een bed of een tapijt. Ook in een cel zonder object kan iemand staan.</p>",

  // R-KILL-1, R-KILL-2, R-KILL-3
  "<h2>Het slachtoffer en de moordenaar</h2>",
  `<p>In de kamer van het slachtoffer staan precies twee personen: het slachtoffer en één verdachte. Die verdachte is de moordenaar. Daarom heeft het slachtoffer als enige clue ${example("Was alleen met de moordenaar.")}</p>`,
  "<p>Wie de moordenaar is, staat nergens in het dossier: dat volgt uit de oplossing. In de andere kamers mag elk aantal personen staan, ook niemand, tenzij een clue iets anders zegt.</p>",

  // §4.1: naast
  "<h2>Naast</h2>",
  "<p>Twee cellen liggen naast elkaar als ze met een zijde aan elkaar grenzen (boven, onder, links of rechts) en in dezelfde kamer liggen. Diagonaal telt niet. Een cel aan de andere kant van een muur ligt niet naast iemand, ook al grenst ze aan de cel van die persoon.</p>",
  `<p>${example("Stond naast een plant.")} betekent dus: in een cel direct boven, onder, links of rechts van die persoon, in dezelfde kamer, staat een plant.</p>`,

  // §4.1: boven, onder, links van, rechts van; besluit V3
  "<h2>Boven, onder, links en rechts van</h2>",
  `<p>Bij “boven” en “onder” geldt: alleen de rij telt; de kolom maakt niet uit. ${example("Stond boven Anna.")} is waar voor iedereen in een rij boven die van Anna, in welke kolom dan ook. ${example("Stond onder Anna.")} is waar voor iedereen in een rij onder die van Anna.</p>`,
  `<p>Bij “links van” en “rechts van” geldt: alleen de kolom telt; de rij maakt niet uit. ${example("Stond links van Anna.")} is waar voor iedereen in een kolom links van die van Anna, in welke rij dan ook. ${example("Stond rechts van Anna.")} is waar voor iedereen in een kolom rechts van die van Anna.</p>`,
  `<p>Staat er een aantal bij, dan klopt ook de afstand. ${example("Stond precies twee rijen boven Anna.")} betekent: precies twee rijen boven die van Anna, nog steeds in welke kolom dan ook.</p>`,

  // §4.1: alleen, samen met X, alleen met X; C-WITH-GENDER (§4.2)
  "<h2>Alleen, samen met en alleen met</h2>",
  `<p>${example("Was alleen.")} betekent: er stond niemand anders in dezelfde kamer.</p>`,
  `<p>${example("Was samen met Bas.")} betekent: de persoon en Bas stonden in dezelfde kamer. Er mag nog iemand anders in die kamer zijn, maar dat hoeft niet.</p>`,
  `<p>${example("Was alleen met Bas.")} betekent: de persoon en Bas stonden in dezelfde kamer en er was niemand anders. In die kamer stonden precies deze twee.</p>`,
  `<p>${example("Was samen met een vrouw.")} betekent: in dezelfde kamer stond minstens één vrouw, de persoon zelf niet meegeteld. Het slachtoffer telt mee. Voor ${example("Was samen met een man.")} geldt hetzelfde.</p>`,

  // §4.1: muur, hoek van een kamer; besluit V18; UI-WALL
  "<h2>Muur en hoek van een kamer</h2>",
  "<p>Een muur is de grens tussen twee cellen die aan elkaar grenzen en in verschillende kamers liggen. Op de plattegrond is een muur een dikke lijn. Objecten zijn geen muur.</p>",
  "<p>Een hoek van een kamer is een cel met aan de linker- of rechterkant én aan de boven- of onderkant een muur of de rand van het bord. Een kamer van één cel is dus een hoek, en het doodlopende eind van een gang ook. Een cel die alleen diagonaal aan een andere kamer grenst, zoals de binnenhoek van een L-vormige kamer, is geen hoek.</p>",
  `<p>${example("Stond in een hoek van de kamer.")} gaat over de kamer waarin de persoon zelf stond.</p>`,

  // R-CLUE-4
  "<h2>“Niet” in een clue</h2>",
  "<p>Een clue met “niet” is waar in elk geval waarin dezelfde clue zonder “niet” niet waar is. Dat is soms ruimer dan je verwacht:</p>",
  "<ul>",
  `<li>${example("Was niet samen met een vrouw.")} is ook waar als de persoon alleen was.</li>`,
  `<li>${example("Was niet alleen met Bas.")} is ook waar als de persoon en Bas in verschillende kamers stonden.</li>`,
  `<li>${example("Stond niet boven Anna.")} betekent hetzelfde als ${example("Stond onder Anna.")}, want twee personen staan nooit in dezelfde rij. Voor links en rechts geldt hetzelfde, met kolommen.</li>`,
  "</ul>",

  // UI-HINT, besluit V87
  "<h2>Hint</h2>",
  `<p>Met “${HINT_TEXT}” wijst de puzzel je op clues die je nu verder helpen, en zegt hij wat je eraan hebt. Een vak is een cel van de plattegrond.</p>`,
  "<p>Klik nog eens voor meer hulp: eerst welke vakken overblijven of afvallen, of in welke rij iemand stond. De laatste klik noemt het vak van die persoon.</p>",
  "<p>De hint kijkt naar wat er op het bord staat. Staat er iemand verkeerd, of is er een vak ten onrechte doorgestreept, dan zegt hij dat eerst.</p>",

  // UI-PENCIL, UI-NOTE, besluit V90
  "<h2>Potlood</h2>",
  `<p>Met “${PENCIL_TEXT}” aan noteer je wie er misschien op een vak staat: kies een persoon in het dossier en klik op de vakken. Nog een klik op hetzelfde vak haalt de notitie weer weg.</p>`,
  "<p>Een notitie is een klein gezichtje in het vak: ze plaatst niemand en streept niets door. De controle en de hint kijken er niet naar.</p>",
  "<p>Zet je iemand op het bord, dan gaan zijn notities uit beeld, en ook die van anderen op dat vak. Streep je een vak door, dan gaan de notities op dat vak uit beeld. Haal je de persoon of het kruis weer weg, dan komen ze terug.</p>",
  "<p>Wil je weten wie er op een vak genoteerd is? Zorg dat er niemand gekozen is en klik met het potlood aan op het vak: onder de knoppen staan dan de namen.</p>",
  `<p>“${CLEAR_BOARD_TEXT}” haalt ook alle notities weg, en die komen niet terug.</p>`,
].join("\n");

/**
 * UI-RULES: de pagina met de spelregels, als HTML-tekst. Ze heeft één hoofdkop ("Spelregels")
 * en een kop per onderwerp, in deze volgorde:
 *
 * 1. "Eén persoon per rij en per kolom" (R-PLACE-1, R-PLACE-2)
 * 2. "Blokkerende objecten" (R-OBJ-1)
 * 3. "Het slachtoffer en de moordenaar" (R-KILL-1, R-KILL-2)
 * 4. "Naast" (§4.1)
 * 5. "Boven, onder, links en rechts van" (§4.1, besluit V3)
 * 6. "Alleen, samen met en alleen met" (§4.1)
 * 7. "Muur en hoek van een kamer" (§4.1)
 * 8. "“Niet” in een clue" (R-CLUE-4)
 * 9. "Hint" (UI-HINT, besluit V87)
 * 10. "Potlood" (UI-PENCIL, UI-NOTE, besluit V90)
 */
export function renderRulesPage(): string {
  return [
    "<!DOCTYPE html>",
    '<html lang="nl">',
    "<head>",
    '<meta charset="utf-8" />',
    '<meta name="viewport" content="width=device-width, initial-scale=1" />',
    `<title>${RULES_LINK_TEXT} · Daily Murdoku</title>`,
    "<style>",
    // De spelregels staan in spelregels/, één map onder de map van de site.
    fontFaceCss("../"),
    BASE_CSS,
    RULES_CSS,
    "</style>",
    "</head>",
    "<body>",
    '<main class="rules">',
    RULES_BODY,
    "</main>",
    "</body>",
    "</html>",
    "",
  ].join("\n");
}
