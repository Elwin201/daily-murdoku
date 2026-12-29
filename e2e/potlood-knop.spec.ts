import type { Cell } from "../src/model/puzzle.js";
import { expect, test, type Page } from "./fixtures.js";
import { openTestPuzzle } from "./testpuzzels.js";

/*
 * De knop "Potlood" in een echte browser (story #207; spec UI-PENCIL, besluit V90): aan en uit, noteren met
 * de muis en met alleen het toetsenbord, een hint overnemen, en wat herladen en vergrendelen met het potlood
 * doen. Elke stap op de speltoestand bewijst src/ui/play-state-potlood.test.ts, de volgorde van de knoppen
 * src/ui/play-hint.test.ts, en dat ze op hun plek blijven e2e/melding-onder-knoppen.spec.ts.
 */

const button = (page: Page, name: string) => page.getByRole("button", { name, exact: true });
const pencil = (page: Page) => button(page, "Potlood");
const status = (page: Page) => page.getByRole("status");
const cell = (page: Page, [row, col]: Cell) => page.locator(`.cell[data-row="${row}"][data-col="${col}"]`);
/** De gezichtjes op een cel, op naam. */
const faces = (page: Page, at: Cell) => cell(page, at).locator(".note").evaluateAll((notes) => notes.map((note) => (note as HTMLElement).dataset.person));

test('UI-PENCIL: met het potlood aan noteert de gekozen persoon vak na vak en noemt een klik zonder keuze de namen; uitzetten heft de keuze op, dus een klik plaatst niemand; na herladen staan de notities er en is het potlood uit, en op een opgelost bord blijft het uit (UI-SELECT, UI-ANNOUNCE, UI-MESSAGE, UI-PLACE, UI-SAVE, UI-LOCK)', async ({ page }) => {
  await openTestPuzzle(page, "landhuis-6x6");
  await expect(pencil(page)).toHaveAttribute("aria-pressed", "false");

  await pencil(page).click();
  await expect(pencil(page)).toHaveAttribute("aria-pressed", "true");
  await button(page, "Julia").click();
  await cell(page, [2, 3]).click();
  await cell(page, [3, 2]).click();
  expect([await faces(page, [2, 3]), await faces(page, [3, 2])]).toEqual([["Julia"], ["Julia"]]);
  await expect(button(page, "Julia")).toHaveAttribute("aria-pressed", "true");
  await expect(page.locator(".announcement")).toHaveText(/Julia.*Rij 4, kolom 3/);
  await expect(status(page)).toHaveText("");
  await button(page, "Lotte").click();
  await cell(page, [2, 3]).click();

  // Uit en weer aan: niemand is gekozen, en een klik noemt wie er genoteerd is.
  await pencil(page).click();
  await expect(pencil(page)).toHaveAttribute("aria-pressed", "false");
  await expect(button(page, "Lotte")).toHaveAttribute("aria-pressed", "false");
  await pencil(page).click();
  await cell(page, [2, 3]).click();
  await expect(status(page)).toHaveText("Rij 3, kolom 4: Julia en Lotte.");

  // Uitzetten met iemand gekozen: de volgende klik plaatst hem niet.
  await button(page, "Julia").click();
  await pencil(page).click();
  await cell(page, [2, 3]).click();
  await expect(cell(page, [2, 3])).toHaveAccessibleName(/doorgestreept$/);
  await expect(page.locator(".board .chip")).toHaveCount(0);
  await cell(page, [2, 3]).click();

  // UI-SAVE: de stand van het potlood wordt niet bewaard, de notities wel.
  await pencil(page).click();
  await page.reload();
  await expect(pencil(page)).toHaveAttribute("aria-pressed", "false");
  expect([await faces(page, [2, 3]), await faces(page, [3, 2])]).toEqual([["Julia", "Lotte"], ["Julia"]]);

  // UI-LOCK: tonen zet het potlood uit, en opgelost gaat het niet meer aan.
  await pencil(page).click();
  await button(page, "Toon oplossing (alleen preview)").click();
  await expect(pencil(page)).toHaveAttribute("aria-pressed", "false");
  await pencil(page).click();
  await button(page, "Controleer oplossing").click();
  await expect(status(page)).toHaveText(/^Opgelost\. /);
  const solved = (await status(page).textContent()) ?? "";
  await expect(pencil(page)).toHaveAttribute("aria-pressed", "false");
  await pencil(page).click();
  await expect(pencil(page)).toHaveAttribute("aria-pressed", "false");
  await expect(status(page)).toHaveText(solved);
});

test("UI-A11Y: de knop Potlood ziet er aan ook zonder kleur anders uit, met evenveel ruimte: in de weergave met hoog contrast, waar de browser elke eigen kleur en schaduw weghaalt, verschillen de vormen (UI-PENCIL)", async ({ page }) => {
  await openTestPuzzle(page, "landhuis-6x6");
  await page.evaluate(() => document.fonts.ready);
  await page.emulateMedia({ forcedColors: "active" });
  /** De pixels van de knop: licht of donker. */
  const look = async (): Promise<{ dark: boolean[]; width: number }> => {
    await page.mouse.move(0, 0);
    await pencil(page).evaluate((element) => element.blur());
    const png = (await pencil(page).screenshot()).toString("base64");
    return page.evaluate(async (data) => {
      const image = new Image();
      image.src = `data:image/png;base64,${data}`;
      await image.decode();
      const context = new OffscreenCanvas(image.width, image.height).getContext("2d");
      if (context === null) throw new Error("geen canvas");
      context.drawImage(image, 0, 0);
      const { data: rgba } = context.getImageData(0, 0, image.width, image.height);
      return { width: image.width, dark: Array.from({ length: rgba.length / 4 }, (_, index) => (rgba[index * 4] ?? 0) + (rgba[index * 4 + 1] ?? 0) + (rgba[index * 4 + 2] ?? 0) < 384) };
    }, png);
  };
  const box = await pencil(page).boundingBox();
  const off = await look();
  expect((await look()).dark, "twee keer dezelfde knop geeft dezelfde pixels").toEqual(off.dark);
  await pencil(page).click();
  await expect(pencil(page)).toHaveAttribute("aria-pressed", "true");
  const on = await look();
  expect(on.width).toBe(off.width);
  expect(await pencil(page).boundingBox()).toEqual(box);
  expect(on.dark.filter((dark, index) => dark !== off.dark[index]).length).toBeGreaterThan(40);
});

test("UI-KEYS: met alleen het toetsenbord: Tab en Enter zetten het potlood aan, spatie kiest een persoon, en met pijltjes en spatie komt de notitie er, met de focus nog op dat vak (UI-PENCIL, UI-A11Y)", async ({ page }) => {
  await openTestPuzzle(page, "landhuis-6x6");
  const board = cell(page, [0, 0]);
  await board.focus();
  for (let presses = 0; presses < 3; presses++) await page.keyboard.press("Tab");
  await expect(pencil(page)).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(pencil(page)).toHaveAttribute("aria-pressed", "true");
  await expect(pencil(page), "de knop houdt de focus").toBeFocused();

  const julia = button(page, "Julia");
  for (let presses = 0; presses < 30 && !(await julia.evaluate((element) => element === document.activeElement)); presses++) await page.keyboard.press("Tab");
  await page.keyboard.press("Space");
  await expect(julia).toHaveAttribute("aria-pressed", "true");
  for (let presses = 0; presses < 40 && !(await board.evaluate((element) => element === document.activeElement)); presses++) await page.keyboard.press("Shift+Tab");
  for (const key of ["ArrowDown", "ArrowDown", "ArrowRight", "ArrowRight", "ArrowRight", "Space"]) await page.keyboard.press(key);
  expect(await faces(page, [2, 3])).toEqual(["Julia"]);
  await expect(cell(page, [2, 3])).toBeFocused();
});

test("UI-MARK: een hint overnemen met het potlood: kiezen en alle gemarkeerde vakken noteren laten de hint en de markering staan, en de statusregio verandert niet, zodat een schermlezer de hint niet nog eens voorleest; opnieuw om een hint vragen wel (UI-MESSAGE, UI-PENCIL)", async ({ page }) => {
  await openTestPuzzle(page, "feest-6x6");
  for (let click = 0; click < 2; click++) await button(page, "Geef een hint").click();
  const marked = page.locator(".board .cell.marked");
  await expect(marked).toHaveCount(2);
  const hint = (await status(page).textContent()) ?? "";
  // Elke wijziging in de statusregio is voor een schermlezer een nieuwe tekst, ook dezelfde tekst opnieuw.
  await status(page).evaluate((region) => {
    Object.assign(window, { spoken: 0 });
    new MutationObserver((records) => Object.assign(window, { spoken: (window as unknown as { spoken: number }).spoken + records.length })).observe(region, { childList: true, characterData: true, subtree: true });
  });
  const spoken = () => page.evaluate(() => (window as unknown as { spoken: number }).spoken);

  await pencil(page).click();
  await button(page, "Femke").click();
  for (let index = 0; index < 2; index++) await marked.nth(index).click();
  await expect(page.locator(".board .note")).toHaveCount(2);
  await expect(marked).toHaveCount(2);
  await expect(marked.locator(".note")).toHaveCount(2);
  await expect(page.locator(".legend li").last()).toHaveText("Hier kan Femke nog staan");
  await expect(status(page)).toHaveText(hint);
  expect(await spoken()).toBe(0);
  await button(page, "Geef een hint").click();
  expect(await spoken()).toBeGreaterThan(0);
});
