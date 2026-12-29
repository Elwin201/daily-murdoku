import type { Cell } from "../src/model/puzzle.js";
import { initialPlayState } from "../src/ui/play-state.js";
import { progressKey, serializeProgress } from "../src/ui/saved-progress.js";
import { drawnCell, pointIn } from "./bord.js";
import { expect, test, type Page } from "./fixtures.js";
import { litRooms, pointAt } from "./kamerlicht.js";
import { golden, openTestPuzzle } from "./testpuzzels.js";

/*
 * Aanvulling op e2e/kamer-bij-melding.spec.ts (story #209; spec UI-LIGHT, UI-CHECK, UI-MESSAGE, besluiten V91 en V92):
 * elke stap die de kamermelding wegneemt, haalt ook het licht van de kamer van het slachtoffer weg; een muis die al op het
 * bord rust gaat voor; een veeg of een tik na de melding. De plaatsing komt uit de bewaarde voortgang (UI-SAVE): het
 * plaatsen zelf bewijzen andere tests.
 */

const VILLA = golden("villa-6x6");
const ROOM_MESSAGE = /^Dat klopt nog niet\. In de kamer van Anna staan drie mensen: Anna, Noor en Sem\. Het moeten er precies twee zijn\.$/;
/** Plaatsing P: voldoet aan R-PLACE, met drie personen in de Balzaal, de kamer van Anna. */
const THREE = { Anna: [4, 1], Noor: [2, 2], Sem: [0, 0], Lars: [1, 4], Esther: [3, 5], Thijs: [5, 3] } satisfies Record<string, Cell>;

const status = (page: Page) => page.getByRole("status");
const button = (page: Page, name: string) => page.getByRole("button", { name, exact: true });
const cell = (page: Page, [row, col]: Cell) => page.locator(`.cell[data-row="${row}"][data-col="${col}"]`);
const lit = (page: Page): Promise<string[]> => litRooms(page, VILLA);

/** Opent villa-6x6 met plaatsing P op het bord, zonder melding. */
async function openWithThree(page: Page): Promise<void> {
  await openTestPuzzle(page, "villa-6x6");
  const state = { ...initialPlayState(), placements: new Map<string, Cell>(Object.entries(THREE)) };
  await page.evaluate(([key, value]) => window.localStorage.setItem(key, value), [progressKey("villa-6x6"), serializeProgress(VILLA, state)] as const);
  await page.reload();
  await expect(cell(page, [4, 1])).toHaveAccessibleName(/, Anna(,|$)/);
  await page.mouse.move(2, 2);
}

/** Klikt op "Controleer oplossing" en wacht op de kamermelding. Het licht is dan dat van de melding, de muis staat op de knop. */
async function check(page: Page): Promise<void> {
  await button(page, "Controleer oplossing").click();
  await expect(status(page)).toHaveText(ROOM_MESSAGE);
}

test("UI-LIGHT: elke stap die de kamermelding wegneemt, haalt ook het licht van de kamer van het slachtoffer weg, en een muis die al op het bord rust gaat voor de melding (UI-MESSAGE, UI-CROSS, UI-SELECT, UI-PLACE, UI-CLEAR, UI-PREVIEW, UI-KEYS)", async ({ page }) => {
  await openWithThree(page);
  await check(page);
  expect(await lit(page)).toEqual(["balzaal"]);

  // Opnieuw controleren is een nieuwe melding met dezelfde tekst: het licht blijft.
  await button(page, "Controleer oplossing").click();
  await button(page, "Controleer oplossing").click();
  await expect(status(page)).toHaveText(ROOM_MESSAGE);
  expect(await lit(page)).toEqual(["balzaal"]);

  // Aanwijzen gaat voor, cel na cel; gaat de muis het bord af, dan geldt de melding weer.
  const pointed: Array<[Cell, string]> = [[[3, 0], "balzaal"], [[1, 0], "hal"], [[1, 1], "hal"], [[3, 0], "balzaal"]];
  for (const [at, room] of pointed) {
    await pointAt(page, at);
    expect(await lit(page), `muis op [${at}]`).toEqual([room]);
  }
  await page.mouse.move(2, 2);
  expect(await lit(page)).toEqual(["balzaal"]);

  // Rust de muis al op het bord als de melding komt, dan geldt de muis: de melding komt van het toetsenbord.
  await pointAt(page, [1, 0]);
  await button(page, "Controleer oplossing").focus();
  await page.keyboard.press("Enter");
  await expect(status(page)).toHaveText(ROOM_MESSAGE);
  expect(await lit(page)).toEqual(["hal"]);
  await page.mouse.move(2, 2);
  expect(await lit(page)).toEqual(["balzaal"]);

  // Elke stap hieronder haalt de melding weg; blijft er licht over, dan hoort het bij de muis, en is het weg als de muis weg is.
  const steps: ReadonlyArray<[string, () => Promise<void>]> = [
    ["een doorstreping", () => cell(page, [1, 0]).click()],
    ["een klik op de cactus", () => cell(page, [2, 5]).click()],
    ["een hint", () => button(page, "Geef een hint").click()],
    ["een persoon kiezen", () => button(page, "Lars").click()],
    ["de keuze opheffen", () => button(page, "Lars").click()],
    ["Anna oppakken", () => cell(page, [4, 1]).click()],
  ];
  for (const [name, step] of steps) {
    await step();
    await expect(status(page), name).not.toHaveText(ROOM_MESSAGE);
    await page.mouse.move(2, 2);
    expect(await lit(page), name).toEqual([]);
    if (name === "Anna oppakken") await cell(page, [4, 1]).click();
    await check(page);
    expect(await lit(page), `na ${name}`).toEqual(["balzaal"]);
  }

  // Toon oplossing en Wis het bord halen de melding ook weg; de oplossing heeft geen kamermelding.
  await button(page, "Toon oplossing (alleen preview)").click();
  await expect(status(page)).toHaveText("");
  expect(await lit(page)).toEqual([]);
  await button(page, "Controleer oplossing").click();
  await expect(status(page)).toHaveText(/^Opgelost\. /);
  expect(await lit(page)).toEqual([]);
  await button(page, "Begin opnieuw (alleen preview)").click();
  await expect(status(page)).toHaveText("");
  await openWithThree(page);
  await check(page);
  await button(page, "Wis het bord").click();
  await expect(status(page)).toHaveText("");
  expect(await lit(page)).toEqual([]);
});

test.describe("met een aanraakscherm", () => {
  test.use({ hasTouch: true, viewport: { width: 390, height: 520 } });

  test("UI-LIGHT: een veeg over het bord laat de kamermelding en het licht staan; een tik die de melding wegneemt, laat alleen de kamer van de tik oplichten, en daarna niet meer de kamer van het slachtoffer (UI-MESSAGE, UI-CROSS, UI-PLACE)", async ({ page }) => {
    await page.clock.install({ time: new Date("2026-12-29T12:00:00Z") });
    await openWithThree(page);
    await page.clock.pauseAt(new Date("2026-12-29T13:00:00Z"));
    const tap = async (at: Cell): Promise<void> => {
      const { x, y } = pointIn(await drawnCell(page, at), 0.5, 0.6);
      await page.touchscreen.tap(x, y);
    };

    // De duur van het licht na een tik, gemeten met een tik die niets op het bord verandert.
    await tap([2, 5]);
    expect(await lit(page)).toEqual(["eetkamer"]);
    let T = 0;
    while ((await lit(page)).length > 0 && T <= 3000) {
      await page.clock.runFor(50);
      T += 50;
    }
    expect(T).toBeGreaterThanOrEqual(1000);
    expect(T).toBeLessThanOrEqual(3000);

    await button(page, "Controleer oplossing").tap();
    await expect(status(page)).toHaveText(ROOM_MESSAGE);
    expect(await lit(page)).toEqual(["balzaal"]);

    // Een tik op een lege cel zonder gekozen persoon is een doorstreping: de melding is weg, de Hal licht op, en daarna niets.
    await tap([1, 0]);
    await expect(cell(page, [1, 0])).toHaveClass(/crossed/);
    await expect(status(page)).not.toHaveText(ROOM_MESSAGE);
    expect(await lit(page)).toEqual(["hal"]);
    await page.clock.runFor(T - 50);
    expect(await lit(page)).toEqual(["hal"]);
    await page.clock.runFor(50);
    expect(await lit(page)).toEqual([]);

    // Een tik op de cactus vervangt de melding door een andere: alleen de Eetkamer licht op, kort.
    await button(page, "Controleer oplossing").tap();
    await expect(status(page)).toHaveText(ROOM_MESSAGE);
    await tap([2, 5]);
    await expect(status(page)).toHaveText("Op dit object kan niemand staan.");
    expect(await lit(page)).toEqual(["eetkamer"]);
    await page.clock.runFor(T);
    expect(await lit(page)).toEqual([]);

    // Een tik die Anna oppakt: haar kamer licht kort op door de tik, daarna is er geen slachtoffer op het bord en dus geen licht.
    await button(page, "Controleer oplossing").tap();
    await expect(status(page)).toHaveText(ROOM_MESSAGE);
    await tap([4, 1]);
    await expect(cell(page, [4, 1])).not.toHaveAccessibleName(/, Anna(,|$)/);
    expect(await lit(page)).toEqual(["balzaal"]);
    await page.clock.runFor(T);
    expect(await lit(page)).toEqual([]);

    // Anna terug op haar cel, en dan een veeg die op een cel van de Hal begint (als laatste: een tik op een pagina die nog uitrolt,
    // houdt alleen het rollen tegen): geen tik, geen stap, de melding en haar licht blijven.
    await tap([4, 1]);
    await expect(cell(page, [4, 1])).toHaveAccessibleName(/, Anna(,|$)/);
    await page.clock.runFor(T);
    await button(page, "Controleer oplossing").tap();
    await expect(status(page)).toHaveText(ROOM_MESSAGE);
    expect(await lit(page)).toEqual(["balzaal"]);
    const session = await page.context().newCDPSession(page);
    const start = pointIn(await drawnCell(page, [1, 0]), 0.5, 0.6);
    const scrollY = await page.evaluate(() => window.scrollY);
    await session.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [start] });
    for (let step = 1; step <= 10; step++) {
      await session.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [{ x: start.x, y: start.y - 15 * step }] });
      expect(await lit(page)).toEqual(["balzaal"]);
    }
    await session.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
    await expect.poll(() => page.evaluate(() => window.scrollY)).toBeGreaterThan(scrollY);
    expect(await lit(page)).toEqual(["balzaal"]);
    await expect(status(page)).toHaveText(ROOM_MESSAGE);
  });
});
