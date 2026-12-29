import type { Cell } from "../src/model/puzzle.js";
import { TAP_LIGHT_MS } from "../src/ui/room-light.js";
import { drawnCell, pointIn } from "./bord.js";
import { expect, test, type Page } from "./fixtures.js";
import { litRooms, pointAt } from "./kamerlicht.js";
import { golden, openTestPuzzle } from "./testpuzzels.js";

/*
 * De kamer die kort oplicht na een tik met een vinger (story #208; spec UI-LIGHT, besluit V92). De klok van de pagina
 * staat stil, zodat de tests de tijd zelf laten lopen. Welke kamer aan de beurt is, staat ook in
 * src/ui/room-light.test.ts.
 */

const VILLA = golden("villa-6x6");
const cell = (page: Page, [row, col]: Cell) => page.locator(`.cell[data-row="${row}"][data-col="${col}"]`);
const lit = (page: Page): Promise<string[]> => litRooms(page, VILLA);

/** Opent villa-6x6 met een klok die stilstaat. */
async function open(page: Page): Promise<void> {
  await page.clock.install({ time: new Date("2026-12-29T12:00:00Z") });
  await openTestPuzzle(page, "villa-6x6");
  await page.clock.pauseAt(new Date("2026-12-29T13:00:00Z"));
}

/** Tikt met een vinger op een cel. */
async function tap(page: Page, at: Cell): Promise<void> {
  const { x, y } = pointIn(await drawnCell(page, at), 0.5, 0.6);
  await page.touchscreen.tap(x, y);
}

/** Alles wat er op het bord, in het dossier en in de statusregio staat, zonder de tekening en de tabstop (UI-KEYS). */
const play = (page: Page): Promise<string[]> =>
  page.evaluate(() => [".cells", ".dossier", ".message"].map((selector) => document.querySelector(selector)?.outerHTML.replace(/ tabindex="[^"]*"/g, "") ?? "?"));

test.use({ hasTouch: true });

test("UI-LIGHT: een tik plaatst de gekozen persoon en laat de kamer van die cel oplichten; na de vaste tijd van 1 tot 3 seconden licht er geen kamer meer op (UI-PLACE)", async ({ page }) => {
  await open(page);
  await page.locator('.person-card[data-person="Noor"] .person-select').tap();
  expect(await lit(page)).toEqual([]);
  await tap(page, [2, 2]);
  await expect(cell(page, [2, 2])).toHaveAccessibleName(/, Noor(,|$)/);
  expect(await lit(page)).toEqual(["balzaal"]);
  // De spec staat precies 1 seconde toe: dan is het licht na 999 milliseconden nog aan.
  await page.clock.runFor(999);
  expect(await lit(page)).toEqual(["balzaal"]);
  await page.clock.runFor(2001);
  expect(await lit(page)).toEqual([]);
  await expect(cell(page, [2, 2])).toHaveAccessibleName(/, Noor(,|$)/);
});

test('UI-LIGHT: een tik op de cactus op [2, 5] geeft "Op dit object kan niemand staan.", laat de Eetkamer oplichten en verandert niets op het bord; het licht dooft zonder de melding mee te nemen (UI-BLOCKED-CLICK)', async ({ page }) => {
  await open(page);
  const cells = async (): Promise<(string | null)[]> => page.locator(".cell").evaluateAll((all) => all.map((one) => one.getAttribute("aria-label")));
  const before = await cells();
  await tap(page, [2, 5]);
  await expect(page.getByRole("status")).toHaveText("Op dit object kan niemand staan.");
  expect(await lit(page)).toEqual(["eetkamer"]);
  await page.clock.runFor(TAP_LIGHT_MS);
  expect(await lit(page)).toEqual([]);
  await expect(page.getByRole("status")).toHaveText("Op dit object kan niemand staan.");
  expect(await cells()).toEqual(before);
});

test("UI-LIGHT: een tweede tik in een andere kamer laat alleen die kamer oplichten, weer de volle tijd", async ({ page }) => {
  await open(page);
  await tap(page, [0, 0]);
  await page.clock.runFor(TAP_LIGHT_MS - 100);
  expect(await lit(page)).toEqual(["balzaal"]);
  await tap(page, [1, 0]);
  expect(await lit(page)).toEqual(["hal"]);
  await page.clock.runFor(TAP_LIGHT_MS - 1);
  expect(await lit(page)).toEqual(["hal"]);
  await page.clock.runFor(1);
  expect(await lit(page)).toEqual([]);
});

test("UI-LIGHT: een tweede tik op dezelfde cel laat de tijd opnieuw beginnen (UI-CROSS)", async ({ page }) => {
  await open(page);
  await tap(page, [0, 1]);
  await expect(cell(page, [0, 1])).toHaveClass(/crossed/);
  await page.clock.runFor(TAP_LIGHT_MS - 100);
  await tap(page, [0, 1]);
  await expect(cell(page, [0, 1])).not.toHaveClass(/crossed/);
  await page.clock.runFor(TAP_LIGHT_MS - 1);
  expect(await lit(page)).toEqual(["balzaal"]);
  await page.clock.runFor(1);
  expect(await lit(page)).toEqual([]);
});

test("UI-LIGHT: vegen over het bord, om te scrollen of opzij, is geen tik: er licht geen kamer op en er verandert niets", async ({ page }) => {
  // Een laag venster: de pagina is dan in beide breedtes hoger dan het scherm.
  await page.setViewportSize({ width: page.viewportSize()?.width ?? 390, height: 520 });
  await open(page);
  const before = await play(page);
  const session = await page.context().newCDPSession(page);
  for (const [dx, dy] of [[0, -150], [60, 0]] as const) {
    const start = pointIn(await drawnCell(page, [2, 2]), 0.5, 0.6);
    const scrollY = await page.evaluate(() => window.scrollY);
    await session.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [start] });
    for (let step = 1; step <= 10; step++) {
      await session.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [{ x: start.x + (dx * step) / 10, y: start.y + (dy * step) / 10 }] });
      expect(await lit(page)).toEqual([]);
    }
    await session.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
    if (dy !== 0) await expect.poll(() => page.evaluate(() => window.scrollY)).toBeGreaterThan(scrollY);
    expect(await lit(page)).toEqual([]);
  }
  expect(await play(page)).toEqual(before);
});

test("UI-LIGHT: wijst de muis een cel aan, dan gaat een latere tik voor tot zijn tijd om is, en een latere beweging naar een andere cel gaat voor de tik", async ({ page }) => {
  await open(page);
  await pointAt(page, [3, 0]);
  await tap(page, [1, 0]);
  expect(await lit(page)).toEqual(["hal"]);
  await pointAt(page, [0, 4]);
  expect(await lit(page)).toEqual(["eetkamer"]);
  await tap(page, [1, 0]);
  expect(await lit(page)).toEqual(["hal"]);
  await page.clock.runFor(TAP_LIGHT_MS);
  expect(await lit(page)).toEqual(["eetkamer"]);
});

test("UI-LIGHT: Enter op een cel na een tik en een klik met de muis zijn geen tik: gaan focusrand en muis weg, dan licht er meteen geen kamer meer op (UI-KEYS)", async ({ page }) => {
  await open(page);
  await tap(page, [0, 0]);
  await page.clock.runFor(TAP_LIGHT_MS);
  await page.keyboard.press("ArrowRight");
  await page.keyboard.press("Enter");
  await expect(cell(page, [0, 1])).toHaveClass(/crossed/);
  expect(await lit(page)).toEqual(["balzaal"]);
  await page.keyboard.press("Tab");
  expect(await lit(page)).toEqual([]);
  await cell(page, [1, 1]).click();
  await expect(cell(page, [1, 1])).toHaveClass(/crossed/);
  expect(await lit(page)).toEqual(["hal"]);
  await page.mouse.move(2, 2);
  expect(await lit(page)).toEqual([]);
});

test("UI-LIGHT: ook op een vergrendeld bord licht de kamer na een tik kort op (UI-LOCK)", async ({ page }) => {
  await open(page);
  await page.getByRole("button", { name: "Toon oplossing (alleen preview)", exact: true }).click();
  await page.getByRole("button", { name: "Controleer oplossing", exact: true }).click();
  await expect(page.getByRole("status")).toHaveText(/^Opgelost\. /);
  await page.mouse.move(2, 2);
  const before = await play(page);
  await tap(page, [5, 5]);
  expect(await lit(page)).toEqual(["biljartkamer"]);
  await page.clock.runFor(TAP_LIGHT_MS);
  expect(await lit(page)).toEqual([]);
  expect(await play(page)).toEqual(before);
});
