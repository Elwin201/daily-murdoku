import type { Cell } from "../src/model/puzzle.js";
import { drawnCell, pointIn, type Point } from "./bord.js";
import { expect, test, type Page } from "./fixtures.js";
import { litRooms, pointAt } from "./kamerlicht.js";
import { golden, openTestPuzzle } from "./testpuzzels.js";

/*
 * Aanvulling op e2e/kamer-tik.spec.ts (story #208; spec UI-LIGHT, besluit V92): wat een tik laat oplichten ook als hij
 * niet plaatst, dat er niets verschuift of beweegt, een tik die een paar pixels schuift, en de muis die na een tik komt
 * (ook de nagebootste muisgebeurtenissen van de browser). De duur van het licht staat in de spec als "minstens 1 en hoogstens
 * 3 seconden": deze tests meten hem (`tapTime`) en nemen de waarde van de bouwer niet over.
 */

const VILLA = golden("villa-6x6");
const cell = (page: Page, [row, col]: Cell) => page.locator(`.cell[data-row="${row}"][data-col="${col}"]`);
const lit = (page: Page): Promise<string[]> => litRooms(page, VILLA);

test.use({ hasTouch: true });

/** Opent villa-6x6 met een klok die stilstaat. */
async function open(page: Page): Promise<void> {
  await page.clock.install({ time: new Date("2026-12-29T12:00:00Z") });
  await openTestPuzzle(page, "villa-6x6");
  await page.clock.pauseAt(new Date("2026-12-29T13:00:00Z"));
}

async function tapAt(page: Page, { x, y }: Point): Promise<void> {
  await page.touchscreen.tap(x, y);
}

async function tap(page: Page, at: Cell): Promise<void> {
  await tapAt(page, pointIn(await drawnCell(page, at), 0.5, 0.6));
}

const center = async (page: Page, selector: string): Promise<Point> => {
  const box = await page.locator(selector).first().boundingBox();
  if (box === null) throw new Error(`geen vlak voor ${selector}`);
  return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
};

/**
 * Hoe lang de kamer oplicht na een tik, in stappen van 50 milliseconden. De tik op de cactus verandert niets op het
 * bord. De spec laat 1 tot 3 seconden vrij.
 */
async function tapTime(page: Page): Promise<number> {
  await tap(page, [2, 5]);
  expect(await lit(page)).toEqual(["eetkamer"]);
  let time = 0;
  while ((await lit(page)).length > 0 && time <= 3000) {
    await page.clock.runFor(50);
    time += 50;
  }
  expect(await lit(page)).toEqual([]);
  expect(time).toBeGreaterThanOrEqual(1000);
  expect(time).toBeLessThanOrEqual(3000);
  return time;
}

/** De plek van elke cel en het aantal lopende animaties: dat mag oplichten niet veranderen. */
const layout = (page: Page): Promise<{ cells: string[]; animations: number }> =>
  page.evaluate(() => ({
    cells: [...document.querySelectorAll(".cell")].map((one) => JSON.stringify(one.getBoundingClientRect())),
    animations: document.getAnimations().length,
  }));

test("UI-LIGHT: een tik op een pion, een kamernaam of een cel met een persoon laat ook de kamer van die cel oplichten, een tik in het dossier niet, en er verschuift of beweegt niets (UI-PLACE, UI-TICK)", async ({ page }) => {
  await open(page);
  const T = await tapTime(page);

  // Plaatsen met een tik: het licht verandert de plek van de cellen niet en zet geen animatie in gang.
  await page.locator('.person-card[data-person="Lars"] .person-select').tap();
  await tap(page, [1, 4]);
  await expect(cell(page, [1, 4])).toHaveAccessibleName(/, Lars(,|$)/);
  expect(await lit(page)).toEqual(["washok"]);
  const whileLit = await layout(page);
  await page.clock.runFor(T);
  expect(await lit(page)).toEqual([]);
  expect(await layout(page)).toEqual(whileLit);

  // Een tik op de pion pakt Lars op en laat de Washok oplichten.
  await tapAt(page, await center(page, '.cell[data-row="1"][data-col="4"] .chip'));
  await expect(cell(page, [1, 4])).not.toHaveAccessibleName(/, Lars(,|$)/);
  await expect(page.locator('.person-card[data-person="Lars"] .person-select')).toHaveAttribute("aria-pressed", "true");
  expect(await lit(page)).toEqual(["washok"]);
  await page.clock.runFor(T);
  expect(await lit(page)).toEqual([]);

  // Een tik op de kamernaam is een tik op de cel eronder: de naam van de Balzaal staat in [0, 0], en Lars is nog gekozen.
  await tapAt(page, await center(page, ".room-name:has-text('Balzaal')"));
  await expect(cell(page, [0, 0])).toHaveAccessibleName(/, Lars(,|$)/);
  expect(await lit(page)).toEqual(["balzaal"]);
  await page.clock.runFor(T);
  expect(await lit(page)).toEqual([]);

  // Een tik op een cel met een persoon, zonder dat iemand gekozen is, pakt hem op.
  await tap(page, [0, 0]);
  await expect(cell(page, [0, 0])).not.toHaveAccessibleName(/, Lars(,|$)/);
  expect(await lit(page)).toEqual(["balzaal"]);
  await page.clock.runFor(T);

  // Een tik op een vink, een persoonskaart of een knop laat niets oplichten en dooft een licht dat er al is niet eerder.
  await page.getByRole("checkbox", { name: "Was alleen met de moordenaar.", exact: true }).tap();
  expect(await lit(page)).toEqual([]);
  await page.locator('.person-card[data-person="Sem"] .person-select').tap();
  expect(await lit(page)).toEqual([]);
  await tap(page, [0, 1]);
  expect(await lit(page)).toEqual(["balzaal"]);
  await page.clock.runFor(500);
  await page.getByRole("checkbox", { name: "Was alleen met de moordenaar.", exact: true }).tap();
  await page.locator('.person-card[data-person="Sem"] .person-select').tap();
  await page.getByRole("button", { name: "Controleer oplossing", exact: true }).tap();
  expect(await lit(page)).toEqual(["balzaal"]);
  await page.clock.runFor(T - 550);
  expect(await lit(page)).toEqual(["balzaal"]);
  await page.clock.runFor(50);
  expect(await lit(page)).toEqual([]);
});

test("UI-LIGHT: een tik die een paar pixels schuift is toch een tik, en de nagebootste muisgebeurtenissen na een tik laten het licht niet hangen; de muis die erna het bord aanwijst, gaat voor, en gaat hij weg, dan licht de kamer van de tik op tot zijn tijd om is (UI-KEYS)", async ({ page }) => {
  await open(page);
  const T = await tapTime(page);
  const session = await page.context().newCDPSession(page);

  // Een tik waarbij de vinger 2 pixels schuift, binnen de ruimte die de browser een tik geeft.
  const start = pointIn(await drawnCell(page, [0, 1]), 0.5, 0.6);
  await session.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [start] });
  await session.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [{ x: start.x + 2, y: start.y + 1 }] });
  await session.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
  await expect(cell(page, [0, 1])).toHaveClass(/crossed/);
  expect(await lit(page)).toEqual(["balzaal"]);
  await page.clock.runFor(T);
  expect(await lit(page)).toEqual([]);

  // Na een tik stuurt een browser soms nagebootste muisgebeurtenissen (geen pointer-gebeurtenissen met een muis) naar dezelfde plek.
  await tap(page, [0, 1]);
  await expect(cell(page, [0, 1])).not.toHaveClass(/crossed/);
  await page.evaluate(([x, y]) => {
    const target = document.elementFromPoint(x ?? 0, y ?? 0);
    for (const type of ["mouseover", "mouseenter", "mousemove", "mousedown", "mouseup"]) {
      target?.dispatchEvent(new MouseEvent(type, { bubbles: true, clientX: x, clientY: y, view: window }));
    }
  }, [start.x, start.y]);
  await page.clock.runFor(T - 100);
  expect(await lit(page)).toEqual(["balzaal"]);
  await page.clock.runFor(100);
  expect(await lit(page)).toEqual([]);

  // Na een tik wijst de muis een andere cel aan: die gaat voor. Gaat de muis het bord af, dan geldt de tik nog.
  await tap(page, [0, 0]);
  expect(await lit(page)).toEqual(["balzaal"]);
  const half = Math.floor(T / 2 / 50) * 50;
  await page.clock.runFor(half);
  await pointAt(page, [1, 0]);
  expect(await lit(page)).toEqual(["hal"]);
  await page.mouse.move(2, 2);
  expect(await lit(page)).toEqual(["balzaal"]);
  await page.clock.runFor(T - half - 50);
  expect(await lit(page)).toEqual(["balzaal"]);
  await page.clock.runFor(50);
  expect(await lit(page)).toEqual([]);
});
