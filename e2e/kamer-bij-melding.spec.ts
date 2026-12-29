import type { Cell, Puzzle } from "../src/model/puzzle.js";
import { TAP_LIGHT_MS } from "../src/ui/room-light.js";
import { drawnCell, pointIn } from "./bord.js";
import { expect, test, type Page } from "./fixtures.js";
import { litRooms, pointAt } from "./kamerlicht.js";
import { golden, openTestPuzzle } from "./testpuzzels.js";

/*
 * De kamer van het slachtoffer licht op zolang de kamermelding in de statusregio staat (story #209; spec UI-LIGHT,
 * UI-CHECK, besluiten V91 en V92). De melding zelf staat in kamermelding.spec.ts, het licht op het scherm in
 * kamer-oplichten.spec.ts.
 */

const VILLA = golden("villa-6x6");
const ROOM_MESSAGE = /^Dat klopt nog niet\. (In de kamer van |.* staat alleen in een kamer\.)/;

/** Plaatsing P: voldoet aan R-PLACE, met drie personen in de Balzaal, de kamer van Anna. */
const THREE = { Anna: [4, 1], Noor: [2, 2], Sem: [0, 0], Lars: [1, 4], Esther: [3, 5], Thijs: [5, 3] } satisfies Record<string, Cell>;
/** Lotte, het slachtoffer van landhuis-6x6, staat alleen. */
const ALONE = { Lotte: [5, 0], Lucas: [2, 1], Sophie: [1, 2], Julia: [3, 3], Pieter: [4, 4], Henk: [0, 5] } satisfies Record<string, Cell>;

const status = (page: Page) => page.getByRole("status");
const button = (page: Page, name: string) => page.getByRole("button", { name, exact: true });
const cell = (page: Page, [row, col]: Cell) => page.locator(`.cell[data-row="${row}"][data-col="${col}"]`);
const lit = (page: Page): Promise<string[]> => litRooms(page, VILLA);

/** Zet iedereen met de hand op zijn cel en klikt op "Controleer oplossing"; de muis staat daarna op die knop. */
async function placeAndCheck(page: Page, puzzle: Puzzle, placements: Record<string, Cell>): Promise<void> {
  for (const [name, at] of Object.entries(placements)) {
    await button(page, name).click();
    await cell(page, at).click();
  }
  await page.mouse.move(2, 2);
  expect(await litRooms(page, puzzle), "vóór de controle").toEqual([]);
  await button(page, "Controleer oplossing").click();
}

async function openWithRoomMessage(page: Page): Promise<void> {
  await openTestPuzzle(page, "villa-6x6");
  await placeAndCheck(page, VILLA, THREE);
  await expect(status(page)).toHaveText(ROOM_MESSAGE);
}

test("UI-LIGHT: bij de kamermelding licht de Balzaal op, de kamer van het slachtoffer, en kiest de speler een persoon, dan zijn melding en licht weg (UI-CHECK, UI-SELECT)", async ({ page }) => {
  await openWithRoomMessage(page);
  expect(await lit(page)).toEqual(["balzaal"]);
  await button(page, "Lars").click();
  await expect(status(page)).toHaveText("");
  expect(await lit(page)).toEqual([]);
});

test("UI-LIGHT: aanwijzen met de muis en de focusrand gaan voor de kamermelding; houden ze op, dan licht de Balzaal weer op (UI-KEYS)", async ({ page }) => {
  await openWithRoomMessage(page);
  await pointAt(page, [1, 0]);
  expect(await lit(page)).toEqual(["hal"]);
  await page.mouse.move(2, 2);
  expect(await lit(page)).toEqual(["balzaal"]);
  // De tabstop van het bord is de laatste cel waar de speler klikte: [5, 3], in de Biljartkamer.
  await page.keyboard.press("Shift+Tab");
  await expect(cell(page, [5, 3])).toBeFocused();
  expect(await lit(page)).toEqual(["biljartkamer"]);
  await page.keyboard.press("Tab");
  expect(await lit(page)).toEqual(["balzaal"]);
  await expect(status(page)).toHaveText(ROOM_MESSAGE);
});

test('UI-LIGHT: bij "Dat klopt nog niet. Loop de clues nog eens na." en bij een hint na de kamermelding licht er geen kamer op (UI-CHECK, UI-HINT)', async ({ page }) => {
  await openWithRoomMessage(page);
  await button(page, "Geef een hint").click();
  await expect(status(page)).toHaveText(/^Hint: /);
  expect(await lit(page)).toEqual([]);
  // Plaatsing P, maar Thijs op [4, 2].
  await button(page, "Thijs").click();
  await cell(page, [4, 2]).click();
  await page.mouse.move(2, 2);
  await button(page, "Controleer oplossing").click();
  await expect(status(page)).toHaveText("Dat klopt nog niet. Loop de clues nog eens na.");
  expect(await lit(page)).toEqual([]);
});

test("UI-LIGHT: het licht bij de kamermelding dooft niet vanzelf en blijft bij een afgevinkte clue; na herladen zijn melding en licht weg (UI-MESSAGE, UI-TICK, UI-SAVE)", async ({ page }) => {
  await page.clock.install({ time: new Date("2026-12-29T12:00:00Z") });
  await openTestPuzzle(page, "villa-6x6");
  await page.clock.pauseAt(new Date("2026-12-29T13:00:00Z"));
  await placeAndCheck(page, VILLA, THREE);
  await page.clock.runFor(11_000);
  await page.getByRole("checkbox", { name: "Was alleen met de moordenaar.", exact: true }).check();
  await page.clock.runFor(11_000);
  await expect(status(page)).toHaveText(ROOM_MESSAGE);
  expect(await lit(page)).toEqual(["balzaal"]);
  await page.reload();
  await expect(cell(page, [4, 1])).toHaveAccessibleName(/, Anna(,|$)/);
  expect(await lit(page)).toEqual([]);
});

test("UI-LIGHT: staat het slachtoffer alleen, dan licht bij de kamermelding zijn kamer op (UI-CHECK, R-KILL-1)", async ({ page }) => {
  const puzzle = await openTestPuzzle(page, "landhuis-6x6");
  await placeAndCheck(page, puzzle, ALONE);
  await expect(status(page)).toHaveText(ROOM_MESSAGE);
  expect(await litRooms(page, puzzle)).toEqual([puzzle.roomGrid[5]?.[0]]);
});

test.describe("met een aanraakscherm", () => {
  test.use({ hasTouch: true });

  test("UI-LIGHT: tikt de speler kort na het plaatsen op de controle, dan gaat het licht van die tik voor tot zijn tijd om is, en dan licht de Balzaal op", async ({ page }) => {
    await page.clock.install({ time: new Date("2026-12-29T12:00:00Z") });
    await openTestPuzzle(page, "villa-6x6");
    await page.clock.pauseAt(new Date("2026-12-29T13:00:00Z"));
    for (const [name, at] of Object.entries(THREE)) {
      await button(page, name).tap();
      const { x, y } = pointIn(await drawnCell(page, at as Cell), 0.5, 0.6);
      await page.touchscreen.tap(x, y);
    }
    await button(page, "Controleer oplossing").tap();
    await expect(status(page)).toHaveText(ROOM_MESSAGE);
    expect(await lit(page)).toEqual(["biljartkamer"]);
    await page.clock.runFor(TAP_LIGHT_MS);
    expect(await lit(page)).toEqual(["balzaal"]);
  });
});
