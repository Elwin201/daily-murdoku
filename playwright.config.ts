import { defineConfig } from "@playwright/test";
import { e2eTarget, LOCAL_PORT } from "./src/e2e-target.js";

/*
 * E2E-tests (spec §7, rij "E2E"; UI-BUILD; besluiten V69 en V82).
 *
 * - De volledige suite, lokaal en in CI (job e2e-shard, verdeeld over
 *   twee machines met --shard): Playwright tegen de preview-build in
 *   public/, lokaal geserveerd. Bouw eerst met `npm run build:preview`, draai dan
 *   `npm run test:e2e`.
 * - De rooktest in CI (job e2e-rooktest, `npm run test:e2e:rooktest`): tegen de preview-deploy
 *   op Vercel, in één viewport. De pipeline geeft de URL van die deploy mee in
 *   `E2E_BASE_URL` en het geheim voor de Vercel-login in `VERCEL_AUTOMATION_BYPASS_SECRET`.
 *   Dan start er geen lokale server. Ontbreekt het geheim, dan stopt Playwright hier, vóór
 *   de eerste test (src/e2e-target.ts).
 */
const target = e2eTarget(process.env);

export default defineConfig({
  // Alleen *.spec.ts onder e2e/. Playwright mag nooit een unit-test (*.test.ts) laden: die
  // draait bij het laden en start dan zelf weer Playwright (src/e2e-scheiding.test.ts).
  testDir: "e2e",
  testMatch: "**/*.spec.ts",
  fullyParallel: true,
  // In CI één worker per kern van de runner (4): de standaard van Playwright is de helft. De
  // *-valt-om- en toegangstests starten Playwright als kindproces, met --workers=1: hoogstens één
  // extra browser per worker, terwijl de ouder wacht. Lokaal blijft de standaard.
  workers: process.env.CI !== undefined ? 4 : undefined,
  forbidOnly: process.env.CI !== undefined,
  // Geen HTML-rapport en geen trace: een trace legt request-headers vast, dus ook het
  // geheim voor de Vercel-login (besluit V69).
  reporter: process.env.CI !== undefined ? [["github"], ["list"]] : "list",
  use: { baseURL: target.baseURL, trace: "off" },
  // Lokaal serveert de lokale server (src/serve-site.ts) public/ zolang de tests draaien.
  // Tegen een externe basis-URL start er geen server.
  webServer: target.external
    ? undefined
    : {
        command: "npm run serve",
        env: { PORT: String(LOCAL_PORT) },
        url: target.baseURL,
        reuseExistingServer: process.env.CI === undefined,
      },
  // Alleen Chromium, in de twee viewports van UI-MOBILE. productiecontrole-valt-om.spec.ts start
  // de productiecontrole zelf als kindproces, in haar eigen viewport; de viewport van het project
  // doet er niet toe, dus draait dat bestand alleen in chromium-1280x800 (de tests blijven gelijk).
  // Hetzelfde geldt voor meubels-pixels.spec.ts en vlakken-pixels.spec.ts: die meten tekeningen op een canvas
  // van vaste breedte. En voor schermafbeeldingen.spec.ts, dat `npm run screenshots` start.
  // Playwright verdeelt de tests in de volgorde van de projecten. productiecontrole-valt-om.spec.ts is lang en draait
  // serieel, op één worker. Daarom staat zijn project eerst: anders begint het pas aan het eind en
  // wachten de andere workers er ongeveer een minuut op.
  projects: [
    { name: "chromium-1280x800", use: { browserName: "chromium", viewport: { width: 1280, height: 800 } } },
    { name: "chromium-390x844", testIgnore: ["**/productiecontrole-valt-om.spec.ts", "**/meubels-pixels.spec.ts", "**/vlakken-pixels.spec.ts", "**/schermafbeeldingen.spec.ts"], use: { browserName: "chromium", viewport: { width: 390, height: 844 } } },
  ],
});
