import { existsSync, lstatSync, readdirSync, rmSync } from "node:fs";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { testSeedName } from "./generated-test-puzzles.js";
import { RULES_PAGE_PATH } from "./rules-page.js";
import { testPuzzlePath } from "./site.js";

/*
 * De vaste reeks van `npm run screenshots` (story #167): schermafbeeldingen van de preview-build
 * in public/, om naar te kijken bij een PR. Er wordt niets vergeleken met opgeslagen beelden. Wat
 * er per toestand op de pagina gebeurt, staat in e2e-screenshots/screenshots.spec.ts; dit bestand
 * gebruikt Playwright niet, zodat `npm test` het kan testen.
 */

/** De breedtes in CSS-pixels: smal en breed volgens UI-MOBILE, en 900 ertussen. */
export const SCREENSHOT_WIDTHS: readonly number[] = [390, 900, 1280];

/** Hoe de pagina op het beeld staat. */
export type ScreenshotState = "leeg" | "begonnen" | "oplossing" | "buiten-venster" | "standaard";

export interface Screenshot {
  /** De naam van de pagina in de bestandsnaam. */
  page: string;
  state: ScreenshotState;
  /** Het pad van de pagina op de site, zonder "/" aan het begin. */
  path: string;
}

const testPuzzle = (name: string, state: ScreenshotState): Screenshot => ({ page: name, state, path: testPuzzlePath(name) });

/**
 * De beelden, elk op elke breedte. Van een puzzel van de dag is er alleen het lege bord: zijn
 * oplossing komt nooit op een beeld (G-4). De andere puzzels zijn testpuzzels (UI-PREVIEW).
 */
export const SCREENSHOTS: readonly Screenshot[] = [
  testPuzzle("feest-6x6", "leeg"),
  testPuzzle("feest-6x6", "begonnen"),
  testPuzzle("feest-6x6", "oplossing"),
  testPuzzle("villa-6x6", "oplossing"),
  testPuzzle(testSeedName("preview:9"), "oplossing"),
  { page: "startpagina", state: "leeg", path: "" },
  { page: "startpagina", state: "buiten-venster", path: "" },
  { page: "spelregels", state: "standaard", path: RULES_PAGE_PATH.replace(/index\.html$/, "") },
];

/** De bestandsnaam: pagina, toestand en breedte, bijvoorbeeld "feest-6x6_leeg_390.png". */
export function screenshotFile({ page, state }: Screenshot, width: number): string {
  return `${page}_${state}_${width}.png`;
}

/** De omgevingsvariabele met een andere map met de preview-build dan public/. */
export const SITE_DIR_VARIABLE = "SCREENSHOTS_SITE_DIR";

/** De omgevingsvariabele met een andere map voor de beelden dan screenshots/. */
export const OUT_DIR_VARIABLE = "SCREENSHOTS_OUT_DIR";

/** De omgevingsvariabele waarin de setup het adres van de lokale server aan de workers doorgeeft. */
export const BASE_URL_VARIABLE = "SCREENSHOTS_BASE_URL";

/** Waar de preview-build staat en waar de beelden komen. */
export function screenshotDirs(env: Readonly<Record<string, string | undefined>>): { siteDir: string; outDir: string } {
  const root = fileURLToPath(new URL("../", import.meta.url));
  return { siteDir: resolve(env[SITE_DIR_VARIABLE] ?? join(root, "public")), outDir: resolve(env[OUT_DIR_VARIABLE] ?? join(root, "screenshots")) };
}

/**
 * Haalt de beelden van een vorige keer uit `outDir`. Staat er iets anders in dan bestanden met een
 * naam zoals `screenshotFile` die maakt, dan is het misschien niet de map van dit commando: dan
 * gooit de functie een fout en wist ze niets. Dat geldt ook als `outDir` zelf een symlink is: dan
 * zijn de beelden erachter misschien van iemand anders.
 */
export function clearOutDir(outDir: string): void {
  if (lstatSync(outDir, { throwIfNoEntry: false })?.isSymbolicLink()) {
    throw new Error(`De uitvoermap ${outDir} is een symlink. Er is niets gewist en geen beeld gemaakt.`);
  }
  if (!existsSync(outDir)) return;
  const entries = readdirSync(outDir, { withFileTypes: true });
  const others = entries.filter((entry) => !entry.isFile() || !/^[a-z0-9-]+_[a-z0-9-]+_\d+\.png$/.test(entry.name));
  if (others.length > 0) {
    throw new Error(`In ${outDir} staat iets anders dan schermafbeeldingen (${others.map(({ name }) => name).join(", ")}). Er is niets gewist en geen beeld gemaakt.`);
  }
  for (const { name } of entries) rmSync(join(outDir, name));
}

/**
 * Wat er mist aan de preview-build in `siteDir`, met wat de ontwikkelaar moet doen, of `undefined`
 * als alle pagina's van de reeks er staan. Alleen een preview-build heeft pagina's van testpuzzels
 * (UI-BUILD, UI-PREVIEW); een productiebuild haalt ze weg.
 */
export function previewBuildProblem(siteDir: string): string | undefined {
  const files = new Set(SCREENSHOTS.map(({ path }) => (path === "" || path.endsWith("/") ? `${path}index.html` : path)));
  const missing = [...files].filter((file) => !existsSync(join(siteDir, file)));
  if (missing.length === 0) return undefined;
  return `In ${siteDir} staat geen volledige preview-build (niet gevonden: ${missing.join(", ")}). Draai eerst "npm run build:preview".`;
}
