/*
 * De huisstijl die elke pagina van de site deelt (spec UI-STYLE, besluit V88): de kleuren en de
 * basisstijl. Het ontwerp staat in docs/ontwerp/ronde-3/. De pagina's van een puzzel (src/site.ts)
 * en de spelregels (src/rules-page.ts) zetten `BASE_CSS` in hun `<style>`-element; de stijl van
 * de onderdelen gebruikt dezelfde kleuren.
 */

import { SANS_FONT, SERIF_FONT } from "./fonts.js";

/** De kleur van de inkt: tekst, lijnen, de gekozen graad en de knop "Controleer oplossing". */
export const INK = "#2B2622";

/** Gedempte inkt: rol, geslacht en status op een kaart, en een afgevinkte clue. */
export const MUTED = "#5C534B";

/** De achtergrond van de pagina: papier. */
export const PAPER = "#F1E8D6";

/** De achtergrond van een kaart en van een gewone knop: lichter dan het papier. */
export const CARD = "#FCF8EF";

/** De dunne rand van een kaart. */
export const CARD_BORDER = "#D8CDB8";

/** Het rood van een link en van het woord "Slachtoffer". */
export const LINK = "#8F2C26";

/** UI-MOBILE: vanaf deze breedte, in CSS-pixels, staan bord en dossier naast elkaar; daaronder staat het bord boven het dossier. */
export const WIDE_LAYOUT_MIN_WIDTH_PX = 900;

/**
 * De basisstijl van elke pagina: papier, inkt, Inter voor de tekst, Fraunces voor de titel (h1)
 * en de kleur van een link. De titel is 33 pixels hoog op een scherm van 390 breed en groeit mee
 * tot 46 pixels op 1280. Inter heeft de contextuele varianten uit, zie `SANS_FONT`.
 */
export const BASE_CSS: string = [
  `body{margin:0;padding:16px 16px 48px;font-family:${SANS_FONT};font-feature-settings:"calt" 0;color:${INK};background-color:${PAPER}}`,
  `a{color:${LINK}}`,
  `.puzzle-title,.rules h1{margin:0;font-family:${SERIF_FONT};font-size:clamp(33px,calc(27.3px + 1.46vw),46px);font-weight:600;line-height:1.08;overflow-wrap:anywhere;text-wrap:balance}`,
  // Breed scherm: meer ruimte rond de pagina. Boven blijft ze klein: daardoor is van een melding onder de
  // knoppen meer in beeld zonder te scrollen (UI-MESSAGE).
  `@media (min-width:${WIDE_LAYOUT_MIN_WIDTH_PX}px){body{padding:24px 24px 64px}}`,
].join("\n");
