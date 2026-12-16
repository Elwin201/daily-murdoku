import { defineConfig } from "@playwright/test";

/*
 * E2E-tests (spec §7, rij "E2E", besluit V42): Playwright tegen de preview-build in
 * public/, lokaal geserveerd. Bouw eerst met `npm run build:preview`, draai dan
 * `npm run test:e2e`.
 */
const PORT = 4173;
const BASE_URL = `http://127.0.0.1:${PORT}/`;

export default defineConfig({
  // Alleen *.spec.ts onder e2e/. Playwright mag nooit een unit-test (*.test.ts) laden: die
  // draait bij het laden en start dan zelf weer Playwright (src/e2e-scheiding.test.ts).
  testDir: "e2e",
  testMatch: "**/*.spec.ts",
  fullyParallel: true,
  forbidOnly: process.env.CI !== undefined,
  reporter: process.env.CI !== undefined ? [["github"], ["list"]] : "list",
  use: { baseURL: BASE_URL },
  // De lokale server (src/serve-site.ts) serveert public/ zolang de tests draaien.
  webServer: {
    command: "npm run serve",
    env: { PORT: String(PORT) },
    url: BASE_URL,
    reuseExistingServer: process.env.CI === undefined,
  },
  // Alleen Chromium, in de twee viewports van UI-MOBILE.
  projects: [
    { name: "chromium-390x844", use: { browserName: "chromium", viewport: { width: 390, height: 844 } } },
    { name: "chromium-1280x800", use: { browserName: "chromium", viewport: { width: 1280, height: 800 } } },
  ],
});
