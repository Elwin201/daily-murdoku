import { expect, target, test } from "./fixtures.js";

/*
 * Rooktest van de E2E-opzet, aanvulling op startpagina.spec.ts: de preview laadt zonder
 * fouten, en de server verzint geen pagina's die er niet zijn.
 */
const PROJECTS = ["chromium-390x844", "chromium-1280x800"];

test("ALG: het laden van de startpagina geeft geen paginafouten, consolefouten, mislukte of afgekeurde verzoeken", async ({
  page,
}) => {
  const problems: string[] = [];
  // Op een preview-deploy mag Vercel de Vercel Toolbar toevoegen: de verzoeken van de
  // toolbar, hun mislukkingen en hun consolefouten tellen daar niet mee (UI-FONTS, besluit
  // V71). Lokaal geldt die uitzondering niet. `target.isToolbarRequest` beslist dat.
  const note = (url: string, problem: string): void => {
    if (!target.isToolbarRequest(url)) problems.push(problem);
  };
  page.on("pageerror", (error) => problems.push(`pageerror: ${error.message}`));
  page.on("console", (message) => {
    if (message.type() === "error") note(message.location().url, `console.error: ${message.text()}`);
  });
  page.on("requestfailed", (request) =>
    note(request.url(), `requestfailed: ${request.url()} ${request.failure()?.errorText ?? ""}`),
  );
  page.on("response", (response) => {
    if (response.status() >= 400) note(response.url(), `status ${response.status()}: ${response.url()}`);
  });

  await page.goto("/", { waitUntil: "networkidle" });

  expect(problems).toEqual([]);
});

test("ALG: een pagina die niet in de build staat geeft 404 en niet de startpagina", async ({ page }) => {
  const response = await page.goto("/bestaat-niet/");

  expect(response?.status()).toBe(404);
  // De startpagina heet "Daily Murdoku" of "{titel} · Makkelijk · Daily Murdoku" (UI-DAILY).
  await expect(page).not.toHaveTitle(/Daily Murdoku/);
});

test("ALG: de E2E draait alleen in Chromium, in precies de twee projecten van de viewports", async ({
  browserName,
}, testInfo) => {
  expect(browserName).toBe("chromium");
  expect(PROJECTS).toContain(testInfo.project.name);
});
