/*
 * De stijl van het dossier (spec §9.3). `renderDossier` zet alleen klassen op de HTML; deze
 * regels maken daar de kaarten en het blok "Algemeen" van. De pagina zet `DOSSIER_CSS` in een
 * `<style>`-element, naast `CHIP_CSS` voor de fiches (chip-css.ts).
 *
 * Fonts en de verdere huisstijl horen hier niet: het dossier neemt het lettertype van de
 * pagina over. Deze code draait ook in de browser: ze importeert niets.
 */

const INK = "#2B2622";
const MUTED = "#5C534B";

export const DOSSIER_CSS: string = [
  `.dossier{display:flex;flex-direction:column;gap:18px;color:${INK}}`,
  ".dossier-title{margin:0;font-size:26px;font-weight:500;line-height:1.2}",
  // Zoveel kaarten naast elkaar als er passen; op een smal scherm één kolom.
  ".person-cards{display:grid;grid-template-columns:repeat(auto-fill,minmax(min(250px,100%),1fr));gap:12px;margin:0;padding:0;list-style:none}",
  ".person-card{display:flex;flex-direction:column;gap:10px;min-width:0;box-sizing:border-box;padding:14px 16px;border:1px solid #D8CDB8;border-radius:8px;background-color:#FBF7EE}",
  ".person-head{display:flex;align-items:center;gap:12px;min-height:44px}",
  ".person-id{display:flex;flex:1;flex-direction:column;gap:2px;min-width:0}",
  ".person-name{margin:0;font-size:19px;font-weight:500;line-height:1.2;overflow-wrap:anywhere}",
  `.person-meta{display:flex;flex-wrap:wrap;gap:0 8px;margin:0;font-size:12px;letter-spacing:.04em;color:${MUTED}}`,
  ".person-role{font-weight:600}",
  // De status staat rechts op de kaart en mag over twee regels lopen, zodat de naam ruimte houdt.
  `.person-status{flex:none;max-width:6em;margin:0;font-size:12px;line-height:1.3;text-align:right;color:${MUTED}}`,
  ".clues{display:flex;flex-direction:column;gap:6px;margin:0;padding:0;list-style:none}",
  ".clue{font-size:15px;line-height:1.45}",
  ".global-clues{display:flex;flex-direction:column;gap:8px;padding-top:14px;border-top:1px solid #CDBFA6}",
  `.global-title{margin:0;font-size:13px;font-weight:600;letter-spacing:.08em;color:${MUTED}}`,
].join("\n");
