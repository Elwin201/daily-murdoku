import { readFileSync } from "node:fs";
import { FONT_DIR, SANS_FONT, fontFaceCss } from "../src/ui/fonts.js";
import type { Page } from "./fixtures.js";

/** De fonts van de site, in de stijl zelf: een lege pagina heeft geen adres waarnaast ze kunnen staan. */
const FONT_FACES = fontFaceCss("").replaceAll(
  new RegExp(`url\\("${FONT_DIR}/([^"]+)"\\)`, "g"),
  (_, file: string) => `url("data:font/woff2;base64,${readFileSync(new URL(`../assets/fonts/${file}`, import.meta.url), "base64")}")`,
);

/**
 * Zet `body` met de stijl `css` in een lege pagina, voor een bord of dossier dat geen testpuzzel is, en
 * wacht tot de fonts geladen zijn. Ze doet geen verzoek naar de site. De letters zijn die van de site
 * (UI-FONTS, UI-STYLE): anders kiest de browser het standaardfont van de machine, en dat is in CI een
 * ander dan lokaal, zodat een meting aan of vlak naast tekst per machine verschilt.
 */
export async function showOwnPage(page: Page, css: string, body: string): Promise<void> {
  await page.setContent(
    `<!DOCTYPE html><html lang="nl"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><style>${FONT_FACES}\nbody{font-family:${SANS_FONT};font-feature-settings:"calt" 0}\n${css}</style></head><body>${body}</body></html>`,
  );
  // `load` faalt als een font niet te laden is: de test meet nooit stil met een ander font.
  await page.evaluate(async () => {
    await Promise.all([...document.fonts].map((font) => font.load()));
  });
}
