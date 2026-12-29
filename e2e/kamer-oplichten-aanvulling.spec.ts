import type { Cell, Puzzle } from "../src/model/puzzle.js";
import { drawnCell, pointIn } from "./bord.js";
import { expect, test, type Page } from "./fixtures.js";
import { litRooms, pointAt } from "./kamerlicht.js";
import { golden, openTestPuzzle } from "./testpuzzels.js";

/*
 * Aanvulling op e2e/kamer-oplichten.spec.ts (story #205; spec UI-LIGHT, besluit V92): wat het licht na
 * scrollen onder een stilstaande muis, na een klik die de cellen opnieuw tekent en bij aanwijzen buiten het bord
 * doet. Hier leest een test de staat van het licht uit de lagen van de tekening (`litRooms` in kamerlicht.ts).
 */

const VILLA = golden("villa-6x6");
const cell = (page: Page, [row, col]: Cell) => page.locator(`.cell[data-row="${row}"][data-col="${col}"]`);

const room = (puzzle: Puzzle, [row, col]: Cell): string => puzzle.roomGrid[row]?.[col] ?? "";

test.describe("met een klein venster waar de pagina scrolt", () => {
  // De muis blijft stil staan en het wiel scrolt het bord eronderdoor: dan wijst de muis een andere cel aan.
  test.use({ viewport: { width: 390, height: 520 } });

  /** De cel onder de muis, volgens wat de browser aanwijst. */
  const underMouse = (page: Page, x: number, y: number): Promise<Cell | undefined> =>
    page.evaluate(([px, py]) => {
      const element = document.elementFromPoint(px ?? 0, py ?? 0)?.closest<HTMLElement>(".cell");
      return element === null || element === undefined ? undefined : ([Number(element.dataset.row), Number(element.dataset.col)] as Cell);
    }, [x, y]);

  test("UI-LIGHT: scrolt de pagina terwijl de muis stilstaat en wijst de muis daarna een cel in een andere kamer aan, dan licht die kamer op; wijst hij niets aan, dan licht er geen op", async ({ page }) => {
    await openTestPuzzle(page, "villa-6x6");
    await page.locator(".board").evaluate((board) => board.scrollIntoView({ block: "start" }));
    const start = pointIn(await drawnCell(page, [0, 0]), 0.5, 0.6);
    await page.mouse.move(start.x, start.y);
    expect(await litRooms(page, VILLA)).toEqual(["balzaal"]);
    const [x, y] = [start.x, start.y];

    // Een stukje scrollen: de cel onder de muis is nu een andere, in een andere kamer.
    let scrolled = 0;
    let now: Cell | undefined = [0, 0];
    while (now !== undefined && room(VILLA, now) === "balzaal" && scrolled < 400) {
      await page.mouse.wheel(0, 20);
      scrolled += 20;
      await expect.poll(() => page.evaluate(() => window.scrollY)).toBeGreaterThanOrEqual(Math.min(scrolled, 1));
      await page.waitForTimeout(50);
      now = await underMouse(page, x, y);
    }
    expect(now, "de muis wijst nog een cel aan").toBeDefined();
    const expected = room(VILLA, now ?? [0, 0]);
    expect(expected).not.toBe("balzaal");
    await expect.poll(() => litRooms(page, VILLA), { message: "kamer onder de muis na het scrollen", timeout: 3000 }).toEqual([expected]);

    // Verder scrollen tot de muis boven het dossier of de kop staat: geen kamer.
    while (now !== undefined && scrolled < 3000) {
      await page.mouse.wheel(0, 40);
      scrolled += 40;
      await page.waitForTimeout(50);
      now = await underMouse(page, x, y);
    }
    expect(now, "de muis staat niet meer boven het bord").toBeUndefined();
    await expect.poll(() => litRooms(page, VILLA), { message: "geen kamer buiten het bord", timeout: 3000 }).toEqual([]);
  });

  test("UI-LIGHT: staat de focusrand op een cel en scrolt de pagina zo dat de muis een andere cel aanwijst, dan telt wat van cel veranderde: de kamer onder de muis", async ({ page }) => {
    await openTestPuzzle(page, "villa-6x6");
    await page.locator(".board").evaluate((board) => board.scrollIntoView({ block: "start" }));
    const start = pointIn(await drawnCell(page, [0, 0]), 0.5, 0.6);
    await page.mouse.move(start.x, start.y);
    // De focusrand komt later: op [0, 3], in de Eetkamer. Het toetsenbord wint.
    await page.getByRole("button", { name: "Controleer oplossing", exact: true }).focus();
    await page.keyboard.press("Shift+Tab");
    for (let step = 0; step < 3; step++) await page.keyboard.press("ArrowRight");
    await expect(cell(page, [0, 3])).toBeFocused();
    await expect.poll(() => litRooms(page, VILLA)).toEqual(["eetkamer"]);
    const scrollY = await page.evaluate(() => window.scrollY);
    // Scrollen onder de stilstaande muis, tot ze een cel in een andere kamer aanwijst (de letterlijke spec).
    let now: Cell | undefined = await underMouse(page, start.x, start.y);
    let scrolled = 0;
    while (now !== undefined && room(VILLA, now) === "balzaal" && scrolled < 400) {
      await page.mouse.wheel(0, 20);
      scrolled += 20;
      await page.waitForTimeout(50);
      now = await underMouse(page, start.x, start.y);
    }
    expect(await page.evaluate(() => window.scrollY)).toBeGreaterThan(scrollY);
    expect(now).toBeDefined();
    expect(room(VILLA, now ?? [0, 0])).not.toBe("balzaal");
    await expect.poll(() => litRooms(page, VILLA), { timeout: 3000 }).toEqual([room(VILLA, now ?? [0, 0])]);
  });
});

test("UI-LIGHT: aanwijzen van een cel met een blokkerend object geeft geen melding, een klik erop wel en laat de kamer oplichten tot de muis weggaat, en een dubbelklik tekent de cellen twee keer opnieuw zonder het licht te laten hangen", async ({ page }) => {
  await openTestPuzzle(page, "villa-6x6");
  await pointAt(page, [2, 5]);
  expect(await litRooms(page, VILLA)).toEqual(["eetkamer"]);
  await expect(page.getByRole("status")).toHaveText("");
  await cell(page, [2, 5]).click();
  await expect(page.getByRole("status")).toHaveText("Op dit object kan niemand staan.");
  expect(await litRooms(page, VILLA)).toEqual(["eetkamer"]);
  await page.mouse.move(2, 2);
  expect(await litRooms(page, VILLA)).toEqual([]);

  await cell(page, [0, 1]).dblclick();
  await expect(cell(page, [0, 1])).not.toHaveClass(/crossed/);
  expect(await litRooms(page, VILLA)).toEqual(["balzaal"]);
  await page.mouse.move(2, 2);
  expect(await litRooms(page, VILLA)).toEqual([]);
});

test("UI-LIGHT: aanwijzen van de rij- en kolomnummers, de legenda of het dossier laat geen kamer oplichten, en komt de muis van een cel op zo'n plek, dan gaat het licht uit", async ({ page }) => {
  await openTestPuzzle(page, "villa-6x6");
  await page.locator(".board").evaluate((board) => board.scrollIntoView({ block: "center" }));
  for (const selector of [".axis-rows > *", ".axis-cols > *", ".legend li", ".person-card"]) {
    await pointAt(page, [3, 0]);
    expect(await litRooms(page, VILLA)).toEqual(["balzaal"]);
    const element = page.locator(selector).first();
    await element.scrollIntoViewIfNeeded();
    const box = await element.boundingBox();
    if (box === null) throw new Error(`${selector} is niet te zien`);
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    expect(await litRooms(page, VILLA), selector).toEqual([]);
    await page.locator(".board").evaluate((board) => board.scrollIntoView({ block: "center" }));
  }
});

test("UI-LIGHT: gaat de focus van het bord af terwijl de muis een cel aanwijst, dan licht de kamer van de muis; keert de muis naar zijn cel terug, dan wint hij weer van de focus", async ({ page }) => {
  await openTestPuzzle(page, "villa-6x6");
  await pointAt(page, [0, 0]);
  await page.getByRole("button", { name: "Controleer oplossing", exact: true }).focus();
  await page.keyboard.press("Shift+Tab");
  for (let step = 0; step < 4; step++) await page.keyboard.press("ArrowRight");
  await expect(cell(page, [0, 4])).toBeFocused();
  await expect.poll(() => litRooms(page, VILLA)).toEqual(["eetkamer"]);
  // De focus verlaat het bord, de muis staat nog op [0, 0].
  await page.keyboard.press("Tab");
  await expect(page.locator(".cell:focus")).toHaveCount(0);
  await expect.poll(() => litRooms(page, VILLA)).toEqual(["balzaal"]);
  // Weer de focus, dan de muis weg en terug naar dezelfde cel: dat begint opnieuw.
  await page.keyboard.press("Shift+Tab");
  await expect.poll(() => litRooms(page, VILLA)).toEqual(["eetkamer"]);
  await page.mouse.move(2, 2);
  expect(await litRooms(page, VILLA)).toEqual(["eetkamer"]);
  await pointAt(page, [0, 0]);
  expect(await litRooms(page, VILLA)).toEqual(["balzaal"]);
});

test("UI-LIGHT: een klik met de muis tekent de cellen opnieuw, maar het licht van de kamer gaat daarbij geen moment uit", async ({ page }) => {
  await openTestPuzzle(page, "villa-6x6");
  await pointAt(page, [0, 1]);
  await page.evaluate(() => {
    const seen: (string | null)[] = [];
    Object.assign(window, { seen });
    for (const layer of document.querySelectorAll(".light-core")) new MutationObserver(() => seen.push(layer.getAttribute("d"))).observe(layer, { attributes: true });
  });
  for (let click = 1; click <= 4; click++) {
    await page.mouse.down();
    await page.mouse.up();
    await expect(cell(page, [0, 1])).toHaveClass(click % 2 === 1 ? /crossed/ : /^(?!.*crossed)/);
    // Twee beelden verder heeft de browser ook de muis weer op de nieuwe cel gezet.
    await page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))));
  }
  expect(await litRooms(page, VILLA)).toEqual(["balzaal"]);
  expect(await page.evaluate(() => (window as unknown as { seen: unknown }).seen)).toEqual([]);
});
