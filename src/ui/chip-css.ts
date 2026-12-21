/*
 * De stijl van een fiche (spec §9.3, UI-CHIP). `renderChip` zet alleen klassen op de HTML;
 * deze regels maken er een rond fiche van. De pagina zet `CHIP_CSS` in een `<style>`-element.
 * Het fiche staat in het dossier en, vanaf story F3a, ook op het bord.
 *
 * De letters van het fiche staan in de schreefletter van de titels (mock-up v0.1). Deze code
 * draait ook in de browser: ze importeert alleen uit src/ui/.
 */

import { SERIF_FONT } from "./fonts.js";

/** UI-CHIP: de kleur van het fiche van een verdachte. */
export const CHIP_COLOR = "#2B2622";

/** UI-CHIP: de eigen kleur van het fiche van het slachtoffer. */
export const VICTIM_CHIP_COLOR = "#7A2622";

export const CHIP_CSS: string = [
  // De letters worden kleiner naarmate het beginstuk langer is (`--chip-chars`, het aantal
  // tekens), zodat ook "Mar" in het ronde fiche past. Een nog langer beginstuk (alleen bij
  // namen buiten de namenlijst) maakt het fiche breder in plaats van de tekst af te kappen.
  `.chip{display:inline-flex;flex:none;align-items:center;justify-content:center;box-sizing:border-box;min-width:40px;height:40px;padding:0 3px;border-radius:999px;font-size:max(11px,calc(21.5px - 2.5px*var(--chip-chars,1)));font-family:${SERIF_FONT};font-weight:700;line-height:1;white-space:nowrap;color:#FBF7EE;background-color:${CHIP_COLOR};box-shadow:0 2px 0 rgba(43,38,34,.35)}`,
  `.chip-victim{background-color:${VICTIM_CHIP_COLOR}}`,
].join("\n");
