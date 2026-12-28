/*
 * De fonts van de site (spec UI-FONTS, besluit V43). Ze staan als woff2-bestand in de repo, in
 * assets/fonts/, met hun licentie ernaast, en de build zet ze in de map `FONT_DIR` van de site
 * (site-builder.ts). Geen fontdienst: elke `@font-face` verwijst naar een pad op de eigen site.
 */

/** Een font van de site: een woff2-bestand met zijn licentie. */
export interface SiteFont {
  /** De naam van de familie in CSS. */
  family: string;
  /** Het woff2-bestand, in assets/fonts/ en in `FONT_DIR` van de site. */
  file: string;
  /** Het bestand met de licentie, naast het font. */
  license: string;
  /** Het bereik van gewichten dat de site van dit font gebruikt, als waarde van `font-weight` in `@font-face`; het bestand zelf heeft een `wght`-as van 100 tot en met 900 (zie assets/fonts/README.md). */
  weight: string;
}

/** De map van de fonts in de site. */
export const FONT_DIR = "fonts";

/**
 * De fonts van de huisstijl (UI-STYLE): Fraunces, een schreefletter, voor titels en namen, en Inter voor
 * de rest. Elk bestand is de Latin-subset van Google Fonts, variabel in de gewichten die de site
 * gebruikt (bron en versie: assets/fonts/README.md).
 */
export const FONTS: readonly SiteFont[] = [
  { family: "Fraunces", file: "fraunces-latin.woff2", license: "OFL-fraunces.txt", weight: "500 700" },
  { family: "Inter", file: "inter-latin.woff2", license: "OFL-inter.txt", weight: "400 700" },
];

/** De schreefletter voor titels, namen en fiches, met een systeemfont als het font (nog) niet geladen is. */
export const SERIF_FONT = '"Fraunces",Georgia,serif';

/**
 * De letter voor de rest van de tekst. Zet bij Inter de contextuele varianten uit
 * (`font-feature-settings:"calt" 0`): anders toont Inter de "x" in "feest-6x6" als "×", en de
 * titel van een testpuzzel is de naam van zijn fixture, letterlijk (UI-HEAD).
 */
export const SANS_FONT = '"Inter",system-ui,sans-serif';

/**
 * De `@font-face`-regels van `FONTS`. `toRoot` is het relatieve pad van de pagina naar de map
 * van de site: "" voor de startpagina, "../" voor een pagina die één map diep staat. Het pad is
 * relatief, net als de andere adressen van de site, zodat het ook klopt als de site niet in de
 * root staat. `font-display:swap`: tot het font er is, staat de tekst er al in het systeemfont.
 */
export function fontFaceCss(toRoot: string): string {
  return FONTS.map(
    ({ family, file, weight }) =>
      `@font-face{font-family:"${family}";font-style:normal;font-weight:${weight};font-display:swap;src:url("${toRoot}${FONT_DIR}/${file}") format("woff2")}`,
  ).join("\n");
}
