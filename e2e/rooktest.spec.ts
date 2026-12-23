import { readFileSync } from "node:fs";
import type { Cell } from "../src/model/puzzle.js";
import { expect, target, test, type Page } from "./fixtures.js";
import { watchPage } from "./paginabewaking.js";
import { testPuzzleUrl } from "./testpuzzels.js";

/*
 * De rooktest (spec §7, rij "E2E"; besluit V82): een kleine, vaste set tests die in CI tegen de
 * preview-deploy op Vercel draait, in één viewport (`npm run test:e2e:rooktest`, de selectie
 * staat in package.json). Hij laat zien dat de deploy werkt: de startpagina, een testpuzzel en
 * de spelregels laden met status 200, zonder fout in de pagina, zonder antwoord met een status
 * van 400 of hoger en zonder verzoek naar een andere herkomst dan de eigen site en de Vercel
 * Toolbar (UI-FONTS, besluit V71), en een testpuzzel is met de hand op te lossen (UI-CHECK).
 * Het bestand hoort ook bij de volledige suite, die lokaal in beide viewports draait.
 *
 * Hoogstens tien tests (src/e2e-scheiding.test.ts telt ze). De oplostest zet elke persoon met
 * de hand neer en gebruikt de preview-knop die de oplossing toont niet (src/e2e-setup.test.ts).
 */
const PUZZLE = "tuinhuis-4x4";

const PAGES: readonly { what: string; path: string }[] = [
  { what: "de startpagina", path: "/" },
  { what: `de pagina van de testpuzzel ${PUZZLE}`, path: testPuzzleUrl(PUZZLE) },
  { what: "de pagina met de spelregels", path: "/spelregels/" },
];

for (const { what, path } of PAGES) {
  test(`UI-FONTS: rooktest (V82): ${what} laadt met status 200, zonder pageerror, zonder antwoord van 400 of hoger en zonder verzoek naar een andere herkomst`, async ({
    page,
    baseURL,
  }) => {
    const origin = new URL(baseURL ?? "").origin;
    const watch = watchPage(page, origin, target.isToolbarRequest);

    const response = await page.goto(path, { waitUntil: "networkidle" });

    expect(response?.status()).toBe(200);
    // De pagina zelf, niet een loginpagina of een andere pagina na een redirect.
    expect(new URL(page.url()).origin).toBe(origin);
    expect(new URL(page.url()).pathname).toBe(new URL(path, origin).pathname);
    expect(watch.problems()).toEqual([]);
  });
}

/** De oplossing van de testpuzzel, zoals hij in de repo staat (src/fixtures/golden/). */
function solution(name: string): Record<string, Cell> {
  const file = new URL(`../src/fixtures/golden/${name}.solution.json`, import.meta.url);
  return (JSON.parse(readFileSync(file, "utf8")) as { placements: Record<string, Cell> }).placements;
}

/** De knop van een cel op het bord, op het begin van haar toegankelijke naam (UI-BOARD, UI-COORD). */
function cell(page: Page, [row, col]: Cell) {
  return page.getByRole("button", { name: new RegExp(`^Rij ${row + 1}, kolom ${col + 1},`) });
}

test(`UI-CHECK: rooktest (V82): de testpuzzel ${PUZZLE} is met de hand op te lossen, en de statusregio meldt dan "Opgelost."`, async ({ page }) => {
  const response = await page.goto(testPuzzleUrl(PUZZLE));
  expect(response?.status()).toBe(200);

  // Elke persoon met de hand op zijn cel: kiezen in het dossier en op de cel klikken (UI-SELECT, UI-PLACE).
  for (const [name, at] of Object.entries(solution(PUZZLE))) {
    await page.getByRole("button", { name, exact: true }).click();
    await cell(page, at).click();
    await expect(cell(page, at)).toHaveAccessibleName(new RegExp(`, ${name}(,|$)`));
  }
  await page.getByRole("button", { name: "Controleer oplossing", exact: true }).click();

  await expect(page.getByRole("status")).toHaveText(/^Opgelost\./);
});
