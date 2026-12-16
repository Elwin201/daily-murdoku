import { expect, test } from "@playwright/test";

/*
 * Rooktest van de E2E-opzet, aanvulling op startpagina.spec.ts: de preview-build laadt
 * zonder fouten, en de lokale server verzint geen pagina's die er niet zijn.
 */
const PROJECTS = ["chromium-390x844", "chromium-1280x800"];

test("ALG: het laden van de startpagina geeft geen paginafouten, consolefouten, mislukte of afgekeurde verzoeken", async ({
  page,
}) => {
  const problems: string[] = [];
  page.on("pageerror", (error) => problems.push(`pageerror: ${error.message}`));
  page.on("console", (message) => {
    if (message.type() === "error") problems.push(`console.error: ${message.text()}`);
  });
  page.on("requestfailed", (request) =>
    problems.push(`requestfailed: ${request.url()} ${request.failure()?.errorText ?? ""}`),
  );
  page.on("response", (response) => {
    if (response.status() >= 400) problems.push(`status ${response.status()}: ${response.url()}`);
  });

  await page.goto("/", { waitUntil: "networkidle" });

  expect(problems).toEqual([]);
});

test("ALG: een pagina die niet in de build staat geeft 404 en niet de startpagina", async ({ page }) => {
  const response = await page.goto("/bestaat-niet/");

  expect(response?.status()).toBe(404);
  await expect(page).not.toHaveTitle("Daily Murdoku");
});

test("UI-MOBILE: de E2E draait alleen in Chromium, in precies de twee projecten van de viewports", async ({
  browserName,
}, testInfo) => {
  expect(browserName).toBe("chromium");
  expect(PROJECTS).toContain(testInfo.project.name);
});
