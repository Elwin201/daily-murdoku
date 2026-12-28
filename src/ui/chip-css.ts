/*
 * De stijl van een pion (spec §9.3, UI-CHIP, besluit V88). `renderChip` zet alleen klassen op de HTML;
 * deze regels maken er een rechtopstaand rond schijfje van, met een lichte ring om het portret en een
 * badge rechtsonder. De pagina zet `CHIP_CSS` in een `<style>`-element. Hoe groot een pion is en waar
 * hij in zijn cel staat, bepaalt board-css.ts; de maten hier zijn in `em` van de letters op de badge.
 */

import { CARD, INK, LINK } from "./style.js";

/** UI-CHIP: de kleur van rand en badge bij een verdachte. */
export const CHIP_COLOR = INK;

/** UI-CHIP: de eigen kleur van het slachtoffer: die van het woord "Slachtoffer" en van de lijst om het portret in het dossier. */
export const VICTIM_CHIP_COLOR = LINK;

export const CHIP_CSS: string = [
  // De schaduw rechts is de dikte van het schijfje; die eronder ligt op de vloer.
  `.chip{display:block;box-sizing:border-box;aspect-ratio:1;border-radius:50%;padding:.2em;font-weight:700;line-height:1;white-space:nowrap;color:${CARD};background-color:${CHIP_COLOR};box-shadow:.13em .03em 0 #1D1815,.25em .3em .25em rgba(43,38,34,.4)}`,
  `.chip-victim{background-color:${VICTIM_CHIP_COLOR}}`,
  `.chip-face{display:block;box-sizing:border-box;height:100%;border:.15em solid ${CARD};border-radius:50%;overflow:hidden;background-color:${CARD}}`,
  ".chip-face .portrait{display:block;width:100%;height:100%;border-radius:50%}",
  // De letters staan in het midden: `text-box` maakt hun vak precies zo hoog als een hoofdletter. Een lang
  // beginstuk maakt de badge breder in plaats van de letters af te kappen.
  `.chip-badge{position:absolute;right:-.28em;bottom:-.1em;display:grid;place-items:center;box-sizing:border-box;min-width:1.6em;height:1.6em;padding:0 .35em;border:.12em solid ${CARD};border-radius:99px;background-color:inherit;text-box:trim-both cap alphabetic}`,
].join("\n");
