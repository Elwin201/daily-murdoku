/*
 * De stijl van het dossier (spec §9.3). `renderDossier` zet alleen klassen op de HTML; deze
 * regels maken daar de kaarten en het blok "Algemeen" van. De pagina zet `DOSSIER_CSS` in een
 * `<style>`-element, naast `CHIP_CSS` voor de fiches (chip-css.ts).
 *
 * De kop en de namen staan in de schreefletter van de titels (mock-up v0.1), de rest in het
 * lettertype van de pagina. Deze code draait ook in de browser: ze importeert alleen uit src/ui/.
 */

import { SERIF_FONT } from "./fonts.js";

const INK = "#2B2622";
const MUTED = "#5C534B";

export const DOSSIER_CSS: string = [
  `.dossier{display:flex;flex-direction:column;gap:18px;color:${INK}}`,
  `.dossier-title{margin:0;font-family:${SERIF_FONT};font-size:26px;font-weight:500;line-height:1.2}`,
  // Zoveel kaarten naast elkaar als er passen; op een smal scherm één kolom.
  ".person-cards{display:grid;grid-template-columns:repeat(auto-fill,minmax(min(250px,100%),1fr));gap:12px;margin:0;padding:0;list-style:none}",
  ".person-card{display:flex;flex-direction:column;gap:10px;min-width:0;box-sizing:border-box;padding:14px 16px;border:1px solid #D8CDB8;border-radius:8px;background-color:#FBF7EE}",
  ".person-head{display:flex;align-items:center;gap:12px;min-height:44px}",
  // UI-SELECT: de knop om het fiche heen. Een gekozen persoon heeft een ring om zijn fiche; de
  // rand is er altijd, zodat de kaart niet verspringt. Met de rand is de knop 48 bij 48.
  `.person-select{display:inline-flex;flex:none;margin:0;padding:2px;border:2px solid transparent;border-radius:999px;color:inherit;background:none;font:inherit;cursor:pointer;appearance:none}`,
  `.person-select[aria-pressed="true"]{border-color:${INK}}`,
  ".person-id{display:flex;flex:1;flex-direction:column;gap:2px;min-width:0}",
  `.person-name{margin:0;font-family:${SERIF_FONT};font-size:19px;font-weight:500;line-height:1.2;overflow-wrap:anywhere}`,
  `.person-meta{display:flex;flex-wrap:wrap;gap:0 8px;margin:0;font-size:12px;letter-spacing:.04em;color:${MUTED}}`,
  ".person-role{font-weight:600}",
  // De status staat rechts op de kaart. "Nog niet geplaatst" loopt over twee regels, zodat de
  // naam ruimte houdt; een cel ("Rij 2, kolom 2") past op één regel.
  `.person-status{flex:none;max-width:7.5em;margin:0;font-size:12px;line-height:1.3;text-align:right;color:${MUTED}}`,
  ".clues{display:flex;flex-direction:column;gap:6px;margin:0;padding:0;list-style:none}",
  ".clue{font-size:15px;line-height:1.45}",
  // UI-TICK: het vakje staat voor de zin; de hele regel is aan te klikken.
  ".clue-label{display:flex;align-items:flex-start;gap:8px;padding:3px 0;cursor:pointer}",
  `.clue-tick{flex:none;width:18px;height:18px;margin:2px 0 0;accent-color:${INK};cursor:pointer}`,
  // Een afgevinkte zin is doorgehaald. Het vakje zelf zegt ook dat het aan staat (UI-A11Y).
  `.clue-tick:checked+.clue-text{text-decoration:line-through;color:${MUTED}}`,
  ".global-clues{display:flex;flex-direction:column;gap:8px;padding-top:14px;border-top:1px solid #CDBFA6}",
  `.global-title{margin:0;font-size:13px;font-weight:600;letter-spacing:.08em;color:${MUTED}}`,
].join("\n");
