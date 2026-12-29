/*
 * De stijl van het dossier (spec §9.3, UI-STYLE). `renderDossier` zet alleen klassen op de HTML;
 * deze regels maken daar de kaarten en het blok "Algemeen" van. De pagina zet `DOSSIER_CSS` in
 * een `<style>`-element.
 *
 * De koppen en de namen staan in de schreefletter van de titels, de rest in het lettertype van
 * de pagina. Deze code draait ook in de browser: ze importeert alleen uit src/ui/.
 */

import { SERIF_FONT } from "./fonts.js";
import { CARD, CARD_BORDER, INK, LINK, MUTED } from "./style.js";

/** UI-PORTRAIT: de dunne lijst om het portret van een verdachte. */
const PORTRAIT_BORDER = "#B9A98A";

/** UI-PLACED: de achtergrond van een afgevinkte kaart: donkerder papier, zodat de kaarten die nog moeten eruit springen. Geen groen: dat lijkt op "goed". */
const PLACED_CARD = "#E4D8BF";

export const DOSSIER_CSS: string = [
  `.dossier{display:flex;flex-direction:column;gap:16px;min-width:0;color:${INK}}`,
  `.dossier-title{margin:0;font-family:${SERIF_FONT};font-size:30px;font-weight:600;line-height:1.15}`,
  // Zoveel kaarten naast elkaar als er passen; op een smal scherm één kolom.
  ".person-cards{display:grid;grid-template-columns:repeat(auto-fill,minmax(min(250px,100%),1fr));gap:16px;margin:0;padding:0;list-style:none}",
  // Een kaart: links het portret, rechts de naam, de gegevens en de clues.
  `.person-card,.global-clues{box-sizing:border-box;min-width:0;border:1px solid ${CARD_BORDER};border-radius:6px;background-color:${CARD}}`,
  ".person-card{display:flex;align-items:flex-start;gap:14px;padding:14px;box-shadow:0 10px 18px -14px rgba(43,38,34,.6)}",
  // UI-SELECT: de kaart van de gekozen persoon heeft een dikkere, donkere rand. De opvulling is een
  // pixel kleiner: er verspringt niets.
  `.person-card:has(.person-select[aria-pressed="true"]){padding:13px;border:2px solid ${INK}}`,
  // UI-PLACED: de kaart van wie op het bord staat.
  `.person-card:has(.placed-mark){background-color:${PLACED_CARD}}`,
  // UI-PORTRAIT: het portret is de knop, 78 bij 94 pixels met zijn lijst. De tekening vult de lijst;
  // links en rechts valt er een strook achtergrond af.
  ".person-select{position:relative;display:block;flex:none;margin:0;padding:0;border:0;border-radius:4px;color:inherit;background:none;font:inherit;cursor:pointer;appearance:none}",
  `.portrait-frame{display:block;box-sizing:border-box;width:78px;height:94px;border:1px solid ${PORTRAIT_BORDER};border-radius:4px;overflow:hidden}`,
  // De lijst van het slachtoffer heeft de kleur van het woord "Slachtoffer" en is dikker.
  `.portrait-frame-victim{border:2px solid ${LINK}}`,
  ".portrait-frame .portrait{display:block;width:100%;height:100%}",
  // UI-PLACED: het ronde vinkje ligt onderaan over het portret, binnen de lijst, en neemt geen ruimte in.
  `.placed-mark{position:absolute;right:5px;bottom:5px;box-sizing:border-box;width:26px;height:26px;border:2px solid ${CARD};border-radius:50%;background-color:${INK}}`,
  `.placed-mark::before{content:"";position:absolute;top:4px;left:8px;width:4px;height:9px;border:solid ${CARD};border-width:0 2.5px 2.5px 0;transform:rotate(45deg)}`,
  ".person-info{flex:1;min-width:0}",
  `.person-name{margin:0;font-family:${SERIF_FONT};font-size:21px;font-weight:600;line-height:1.15;overflow-wrap:anywhere}`,
  `.person-meta,.person-status{margin:0;font-size:13px;line-height:20px;color:${MUTED}}`,
  ".person-role{font-weight:700}",
  `.person-meta-victim .person-role{color:${LINK}}`,
  // De ruimte tussen de clues zit in de regels zelf, zodat hun klikvlakken op elkaar aansluiten; de
  // marges van de lijst halen die ruimte boven de eerste en onder de laatste clue er weer af.
  ".clues{display:flex;flex-direction:column;margin:4px 0 -4px;padding:0;list-style:none}",
  // UI-TICK: het vakje staat voor de zin; de hele regel is aan te klikken.
  ".clue-label{display:flex;align-items:flex-start;gap:10px;padding:4px 0;font-size:15px;line-height:22px;cursor:pointer}",
  `.clue-tick{position:relative;flex:none;box-sizing:border-box;width:22px;height:22px;margin:0;border:2px solid ${INK};border-radius:6px;background-color:${CARD};cursor:pointer;appearance:none}`,
  // Een afgevinkte zin is doorgehaald, en in het vakje staat een vinkje (UI-A11Y).
  `.clue-tick:checked{background-color:${INK}}`,
  `.clue-tick:checked::before{content:"";position:absolute;top:2px;left:6px;width:4px;height:9px;border:solid ${CARD};border-width:0 2.5px 2.5px 0;transform:rotate(45deg)}`,
  `.clue-tick:checked+.clue-text{text-decoration:line-through;color:${MUTED}}`,
  // UI-GLOBAL: het blok "Algemeen" is een kaart onder die van de personen.
  ".global-clues{padding:14px 16px}",
  `.global-title{margin:0;font-family:${SERIF_FONT};font-size:21px;font-weight:600;line-height:1.2}`,
].join("\n");
