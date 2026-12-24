import { defineConfig } from "@playwright/test";
import { PRODUCTION_BASE_PATH, PRODUCTION_LOCAL_PORT, productionTarget } from "./src/e2e-production-target.js";

/*
 * De productiecontrole (spec §7, rij "Productiecontrole"; besluit V83): `npm run test:e2e:productie`.
 *
 * - In CI draait ze in de job deploy-production, direct na de deploy naar GitHub Pages, tegen de
 *   URL die de deploy teruggeeft (`E2E_PRODUCTION_URL`). Dan start er geen lokale server.
 * - Lokaal, zonder `E2E_PRODUCTION_URL`, tegen een productiebuild in public/ (bouw eerst met
 *   `npm run build`), geserveerd onder /daily-murdoku/, zoals op GitHub Pages.
 *
 * Een eigen configuratie en een eigen map: de productiecontrole hoort niet bij de volledige suite
 * of de rooktest (playwright.config.ts), en die laden haar niet. Productie staat niet achter een
 * login: er gaat geen geheim en geen extra header mee (src/e2e-production-target.ts).
 */
const target = productionTarget(process.env);

export default defineConfig({
  // Alleen *.spec.ts onder e2e-productie/. Playwright mag nooit een unit-test (*.test.ts) laden
  // (src/e2e-scheiding.test.ts).
  testDir: "e2e-productie",
  testMatch: "**/*.spec.ts",
  fullyParallel: true,
  forbidOnly: process.env.CI !== undefined,
  // Geen HTML-rapport en geen trace, net als bij de andere E2E-tests.
  reporter: process.env.CI !== undefined ? [["github"], ["list"]] : "list",
  use: { baseURL: target.baseURL, trace: "off" },
  // Lokaal serveert de lokale server (src/serve-site.ts) public/ onder de submap, op een eigen
  // poort. Hij hergebruikt nooit een server die er al draait: die zou een andere build kunnen geven.
  webServer: target.external
    ? undefined
    : {
        command: "npm run serve",
        env: { PORT: String(PRODUCTION_LOCAL_PORT), BASE_PATH: PRODUCTION_BASE_PATH },
        url: target.baseURL,
        reuseExistingServer: false,
      },
  // Eén viewport: de breedte van een desktop (UI-MOBILE).
  projects: [{ name: "chromium-1280x800", use: { browserName: "chromium", viewport: { width: 1280, height: 800 } } }],
});
