import { defineConfig } from "@playwright/test";
import { SCREENSHOT_WIDTHS } from "./src/screenshots.js";

/*
 * Schermafbeeldingen van de preview-build (story #167): `npm run screenshots`. Bouw eerst met
 * `npm run build:preview`. De beelden zijn om naar te kijken: er is geen vergelijking met
 * opgeslagen beelden, en dit is geen E2E-suite. Daarom een eigen configuratie en een eigen map.
 *
 * e2e-screenshots/setup.ts controleert de preview-build, ruimt de beelden van een vorige keer op en
 * serveert de build op een vrije poort, zodat het commando naast elke andere server kan draaien.
 * De beelden komen in screenshots/, niet in `outputDir`: die map maakt Playwright zelf al leeg vóór
 * de controle. `SCREENSHOTS_SITE_DIR` en `SCREENSHOTS_OUT_DIR` kiezen een andere build en een andere
 * map voor de beelden (src/screenshots.ts).
 */
export default defineConfig({
  // Alleen *.spec.ts onder e2e-screenshots/. Playwright mag nooit een unit-test (*.test.ts) laden
  // (src/e2e-scheiding.test.ts).
  testDir: "e2e-screenshots",
  testMatch: "**/*.spec.ts",
  outputDir: "test-results/screenshots",
  globalSetup: "./e2e-screenshots/setup.ts",
  fullyParallel: true,
  reporter: "list",
  use: { trace: "off" },
  projects: SCREENSHOT_WIDTHS.map((width) => ({
    name: String(width),
    use: { browserName: "chromium", viewport: { width, height: 844 } },
  })),
});
