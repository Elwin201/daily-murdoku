import { join } from "node:path";
import { expect, test, type Page } from "@playwright/test";
import { BASE_URL_VARIABLE, SCREENSHOTS, screenshotDirs, screenshotFile, type ScreenshotState } from "../src/screenshots.js";
import { DAILY_PUZZLES_ID } from "../src/site.js";
import { dailyTitle } from "../src/ui/daily-date.js";
import { NO_DAILY_PUZZLE_TEXT } from "../src/ui/daily-screen.js";

/*
 * De schermafbeeldingen van `npm run screenshots` (story #167). Elke "test" brengt een pagina in
 * haar toestand, gaat na dat die toestand er is, en maakt er een beeld van. De controles zoeken op
 * teksten en toegankelijke namen uit de spec, niet op opmaak: die verandert met de stijl.
 */
const NOT_PLACED = "Nog niet geplaatst";

/** Op het bord staat niemand: het dossier toont bij alle zes personen "Nog niet geplaatst" (UI-DOSSIER). */
async function expectEmptyBoard(page: Page): Promise<void> {
  await expect(page.getByText(NOT_PLACED, { exact: true })).toHaveCount(6);
}

/** Opent de startpagina met de klok op een moment dat `pick` uit de datums van het venster kiest (UI-DAILY). */
async function openStartPage(page: Page, url: string, pick: (dates: string[]) => { date: string; plusDays: number }): Promise<string> {
  await page.goto(url);
  const data = await page.locator(`#${DAILY_PUZZLES_ID}`).textContent();
  const { date, plusDays } = pick(Object.keys(JSON.parse(data ?? "{}") as Record<string, unknown>));
  // 11:00 UTC is midden op de dag in Amsterdam.
  await page.clock.setFixedTime(Date.parse(`${date}T11:00:00Z`) + plusDays * 24 * 60 * 60 * 1000);
  await page.reload();
  return date;
}

const SHOW: Record<ScreenshotState, (page: Page, url: string, start: boolean) => Promise<void>> = {
  leeg: async (page, url, start) => {
    if (start) {
      // De eerste datum van het venster: de dag van de build. Zo hangt het beeld niet af van vandaag.
      const date = await openStartPage(page, url, (dates) => ({ date: dates[0] ?? "", plusDays: 0 }));
      await expect(page.getByRole("heading", { level: 1 })).toHaveText(dailyTitle(date));
    } else {
      await page.goto(url);
    }
    await expectEmptyBoard(page);
  },
  begonnen: async (page, url) => {
    await page.goto(url);
    // Femke op [1, 1], Ruben op [4, 4], en [0, 2] doorgestreept (UI-PLACE, UI-CROSS, UI-COORD).
    await page.getByRole("button", { name: "Femke", exact: true }).click();
    await page.getByRole("button", { name: /^Rij 2, kolom 2,/ }).click();
    await page.getByRole("button", { name: "Ruben", exact: true }).click();
    await page.getByRole("button", { name: /^Rij 5, kolom 5,/ }).click();
    await page.getByRole("button", { name: /^Rij 1, kolom 3,/ }).click();
    await expect(page.getByRole("button", { name: /^Rij 2, kolom 2,.*Femke/ })).toBeVisible();
    await expect(page.getByRole("button", { name: /^Rij 5, kolom 5,.*Ruben/ })).toBeVisible();
    await expect(page.getByRole("button", { name: /^Rij 1, kolom 3,.*doorgestreept$/ })).toBeVisible();
  },
  oplossing: async (page, url) => {
    await page.goto(url);
    await expectEmptyBoard(page);
    await page.getByRole("button", { name: "Toon oplossing (alleen preview)" }).click();
    await expect(page.getByText(NOT_PLACED, { exact: true })).toHaveCount(0);
  },
  "buiten-venster": async (page, url) => {
    await openStartPage(page, url, (dates) => ({ date: dates.at(-1) ?? "", plusDays: 1 }));
    await expect(page.getByText(NO_DAILY_PUZZLE_TEXT)).toBeVisible();
  },
  standaard: async (page, url) => {
    await page.goto(url);
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  },
};

for (const shot of SCREENSHOTS) {
  test(`UI-PREVIEW: ${shot.page}, ${shot.state}`, async ({ page }) => {
    await SHOW[shot.state](page, new URL(shot.path, process.env[BASE_URL_VARIABLE]).href, shot.page === "startpagina");
    // De muis staat nog op de laatste klik: weg ervan, zodat geen cel of knop er aangewezen uitziet.
    await page.mouse.move(0, 0);
    const width = page.viewportSize()?.width ?? 0;
    await page.screenshot({ path: join(screenshotDirs(process.env).outDir, screenshotFile(shot, width)), fullPage: true, animations: "disabled" });
  });
}
