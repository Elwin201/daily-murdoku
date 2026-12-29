import type { Cell } from "../src/model/puzzle.js";
import { expect, test, type Page } from "./fixtures.js";
import { openTestPuzzle } from "./testpuzzels.js";

/*
 * Aanvulling op e2e/potlood-knop.spec.ts (story #207; spec UI-PENCIL, besluit V90): wat de knop "Potlood" in een
 * echte browser nog meer moet doen. De speltoestand zelf bewijzen src/ui/play-state-potlood.test.ts en
 * src/ui/potlood-knop-aanvulling.test.ts; hier staat alleen wat een browser vraagt: de maat en de plek van de
 * knoppen (de knop Potlood is versmald om naast "Wis het bord" te passen), de focus, wat een schermlezer hoort,
 * en wat vergrendelen en opnieuw beginnen met het potlood doen.
 *
 * Landhuis: personen Henk, Julia, Lotte (slachtoffer), Lucas, Pieter, Sophie. Oplossing: Henk [0, 5],
 * Sophie [1, 2], Julia [2, 3], Pieter [3, 4], Lucas [4, 1], Lotte [5, 0]. [0, 4] is een tafel.
 */

const PENCIL = "Potlood";
const button = (page: Page, name: string) => page.getByRole("button", { name, exact: true });
const status = (page: Page) => page.getByRole("status");
const cell = (page: Page, [row, col]: Cell) => page.locator(`.cell[data-row="${row}"][data-col="${col}"]`);
const faces = (page: Page) => page.locator(".board .note").count();
const pressed = (page: Page, name: string) => button(page, name).getAttribute("aria-pressed");

/** De plaats en maat van de knoppen onder het bord, los van het scrollen. De knoppen van de preview staan onder de melding en schuiven dus mee. */
const toolBoxes = (page: Page) =>
  page.$$eval(".board-tools button", (buttons) =>
    buttons.map((element) => {
      const { x, y, width, height } = element.getBoundingClientRect();
      return { name: element.textContent, x: Math.round(x + scrollX), y: Math.round(y + scrollY), width: Math.round(width), height: Math.round(height) };
    }),
  );

/** Telt elke wijziging in de statusregio: voor een schermlezer is dat een nieuwe tekst, ook dezelfde tekst opnieuw. */
async function listenToStatus(page: Page): Promise<() => Promise<number>> {
  await status(page).evaluate((region) => {
    Object.assign(window, { spoken: 0 });
    new MutationObserver((records) => Object.assign(window, { spoken: (window as unknown as { spoken: number }).spoken + records.length })).observe(region, { childList: true, characterData: true, subtree: true });
  });
  return () => page.evaluate(() => (window as unknown as { spoken: number }).spoken);
}

test("UI-MOBILE: elke knop onder het bord, ook de versmalde, is minstens 44 × 44 CSS-pixels in wat er bij een tik op het scherm wordt aangeklikt, zijn tekst past erin, en de knoppen verschuiven niet bij het potlood, bij zes namen en bij een lange melding (UI-PENCIL, UI-A11Y, UI-MESSAGE)", async ({ page }) => {
  await openTestPuzzle(page, "landhuis-6x6");
  await page.evaluate(() => document.fonts.ready);
  const before = await toolBoxes(page);
  expect(before.map(({ name }) => name)).toEqual(["Controleer oplossing", "Geef een hint", PENCIL, "Wis het bord"]);

  // Een vierkant van 44 × 44 in het midden van de knop: elk hoekpunt, een pixel naar binnen, raakt de knop zelf of zijn tekst.
  const missed = await page.$$eval(".board-tools button, .preview-tools button", (buttons) =>
    buttons.flatMap((element) => {
      element.scrollIntoView({ block: "center" });
      const { left, top, width, height } = element.getBoundingClientRect();
      const [cx, cy] = [left + width / 2, top + height / 2];
      const corners = [[-21, -21], [21, -21], [-21, 21], [21, 21], [0, 0]] as const;
      const wrong = corners.filter(([dx, dy]) => {
        const hit = document.elementFromPoint(cx + dx, cy + dy);
        return hit === null || !element.contains(hit);
      });
      return [...(width < 44 || height < 44 ? [`${element.textContent}: ${width} × ${height}`] : []), ...(wrong.length > 0 ? [`${element.textContent}: een tik in het vierkant raakt een ander element`] : []), ...(element.scrollWidth > element.clientWidth ? [`${element.textContent}: tekst past niet`] : [])];
    }),
  );
  expect(missed).toEqual([]);

  // Het potlood aan, uit en met een notitie verschuift en verkleint geen enkele knop.
  await button(page, PENCIL).click();
  expect(await toolBoxes(page)).toEqual(before);
  for (const name of ["Henk", "Julia", "Lotte", "Lucas", "Pieter", "Sophie"]) {
    await button(page, name).click();
    await cell(page, [2, 3]).click();
  }
  expect(await toolBoxes(page)).toEqual(before);
  // Opheffen van de keuze, dan noemt een klik alle zes de namen: de langste melding van het potlood.
  await button(page, "Sophie").click();
  await cell(page, [2, 3]).click();
  await expect(status(page)).toHaveText("Rij 3, kolom 4: Henk, Julia, Lotte, Lucas, Pieter en Sophie.");
  expect(await toolBoxes(page)).toEqual(before);
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
  await button(page, PENCIL).click();
  expect(await toolBoxes(page)).toEqual(before);
});

test("UI-KEYS: het potlood is met alleen het toetsenbord aan en uit te zetten (Enter en spatie), de knop houdt de focus, kiezen met het toetsenbord laat de focus op de persoon, en Enter noteert, ook met de focus op het bord (UI-PENCIL, UI-A11Y)", async ({ page }) => {
  await openTestPuzzle(page, "landhuis-6x6");
  const focused = () => page.evaluate(() => document.activeElement?.getAttribute("aria-label") ?? document.activeElement?.textContent ?? "");
  await button(page, PENCIL).focus();
  for (const [key, expected] of [["Space", "true"], ["Space", "false"], ["Enter", "true"], ["Enter", "false"], ["Space", "true"]] as const) {
    await page.keyboard.press(key);
    expect(await pressed(page, PENCIL), key).toBe(expected);
    await expect(button(page, PENCIL)).toBeFocused();
  }

  // Kiezen met het toetsenbord: de kaart wordt opnieuw getekend, de focus blijft op de knop van de persoon.
  const julia = button(page, "Julia");
  await julia.focus();
  await page.keyboard.press("Enter");
  await expect(julia).toHaveAttribute("aria-pressed", "true");
  await expect(julia).toBeFocused();
  await page.keyboard.press("Space");
  await expect(julia).toHaveAttribute("aria-pressed", "false");
  await expect(julia).toBeFocused();
  await page.keyboard.press("Enter");

  // Op het bord: Enter noteert en de focus blijft op dat vak; een pijl gaat vanaf daar verder.
  await cell(page, [0, 0]).focus();
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("Enter");
  expect(await focused()).toMatch(/^Rij 2, kolom 1,.*met potlood: Julia$/);
  expect(await faces(page)).toBe(1);
  await page.keyboard.press("ArrowRight");
  expect(await focused()).toMatch(/^Rij 2, kolom 2,/);
  // Op een tafel: de melding, de focus blijft staan, en Julia blijft gekozen.
  await cell(page, [0, 0]).focus();
  for (const key of ["ArrowRight", "ArrowRight", "ArrowRight", "ArrowRight", "Space"]) await page.keyboard.press(key);
  await expect(status(page)).toHaveText("Op dit object kan niemand staan.");
  expect(await focused()).toMatch(/^Rij 1, kolom 5,.*tafel/);
  await expect(julia).toHaveAttribute("aria-pressed", "true");
  // Zonder keuze noemt Enter op een vak met een notitie de naam.
  await julia.focus();
  await page.keyboard.press("Space");
  await cell(page, [1, 0]).focus();
  await page.keyboard.press("Enter");
  await expect(status(page)).toHaveText("Rij 2, kolom 1: Julia.");
  expect(await focused()).toMatch(/^Rij 2, kolom 1,/);
});

test("UI-MARK: een plaatshint op niveau 3 en een staphint op niveau 2 blijven met het potlood aan staan bij kiezen, noteren en het potlood zelf, zonder dat een schermlezer ze nog eens hoort; een melding van het potlood haalt hint en markering weg, ook een klik op een tafel (UI-MESSAGE, UI-PENCIL, UI-HINT)", async ({ page }) => {
  // Plaatshint: landhuis begint met een hint over Lucas die na drie klikken één vak markeert.
  await openTestPuzzle(page, "landhuis-6x6");
  for (let click = 0; click < 3; click++) await button(page, "Geef een hint").click();
  const marked = page.locator(".board .cell.marked");
  await expect(marked).toHaveCount(1);
  const hint = (await status(page).textContent()) ?? "";
  expect(hint).toMatch(/^Hint: .* Lucas stond op Rij \d, kolom \d\.$/);
  const spoken = await listenToStatus(page);

  await button(page, PENCIL).click();
  await button(page, "Lucas").click();
  await marked.click();
  await expect(marked.locator(".note")).toHaveCount(1);
  await button(page, "Lucas").click();
  await button(page, "Julia").click();
  await button(page, PENCIL).click();
  await button(page, PENCIL).click();
  await expect(status(page)).toHaveText(hint);
  await expect(marked).toHaveCount(1);
  await expect(page.locator(".legend")).toContainText("Hier kan Lucas nog staan");
  expect(await spoken()).toBe(0);

  // Een klik op een tafel met het potlood aan is een nieuwe melding: de hint en de markering gaan weg.
  await cell(page, [0, 4]).click();
  await expect(status(page)).toHaveText("Op dit object kan niemand staan.");
  await expect(marked).toHaveCount(0);
  await expect(page.locator(".legend")).not.toContainText("Hier kan Lucas");
  expect(await spoken()).toBeGreaterThan(0);

  // Staphint op feest: twee klikken geven twee gemarkeerde vakken; "Kies eerst ..." haalt ze weg.
  await openTestPuzzle(page, "feest-6x6");
  for (let click = 0; click < 2; click++) await button(page, "Geef een hint").click();
  await expect(marked).toHaveCount(2);
  const staphint = (await status(page).textContent()) ?? "";
  await button(page, PENCIL).click();
  await expect(status(page)).toHaveText(staphint);
  await expect(marked).toHaveCount(2);
  await page.locator(".board .cell:not(.marked):not(.blocked)").first().click();
  await expect(status(page)).toHaveText("Kies eerst een persoon in het dossier.");
  await expect(marked).toHaveCount(0);
  // Opnieuw om een hint vragen kan nog steeds, en geeft weer een hint.
  await button(page, "Geef een hint").click();
  await expect(status(page)).toHaveText(/^Hint: /);
});

test("UI-LOCK: een opgelost bord met het potlood aan en iemand gekozen heeft het potlood uit en niemand gekozen, en daarna doen het potlood, noteren en een klik op een tafel niets; na herladen is het nog zo; \"Begin opnieuw\" maakt het potlood weer bruikbaar en wist ook de notities die niet te zien waren (UI-PENCIL, UI-NOTE, UI-SAVE, UI-RESTART)", async ({ page }) => {
  await openTestPuzzle(page, "landhuis-6x6");
  // Notities van Julia en Lucas op vakken die in de oplossing leeg zijn; daarna staat iedereen op zijn cel en zijn ze niet te zien.
  await button(page, PENCIL).click();
  await button(page, "Julia").click();
  await cell(page, [3, 2]).click();
  await cell(page, [4, 4]).click();
  await button(page, "Lucas").click();
  await cell(page, [1, 1]).click();
  expect(await faces(page)).toBe(3);
  await button(page, PENCIL).click();
  await button(page, "Toon oplossing (alleen preview)").click();
  expect(await faces(page)).toBe(0);
  await expect(button(page, PENCIL)).toHaveAttribute("aria-pressed", "false");
  // Julia oppakken brengt haar notities terug; ze weer neerzetten verbergt ze.
  await cell(page, [2, 3]).click();
  expect(await faces(page)).toBe(2);
  await cell(page, [2, 3]).click();
  expect(await faces(page)).toBe(0);

  // Potlood aan, iemand gekozen, en dan de controle: het bord vergrendelt.
  await button(page, PENCIL).click();
  await button(page, "Henk").click();
  await button(page, "Controleer oplossing").click();
  await expect(status(page)).toHaveText(/^Opgelost\. /);
  const solved = (await status(page).textContent()) ?? "";
  await expect(button(page, PENCIL)).toHaveAttribute("aria-pressed", "false");
  await expect(page.locator('.person-select[aria-pressed="true"]')).toHaveCount(0);
  const locked = async (): Promise<void> => {
    await button(page, PENCIL).click();
    await expect(button(page, PENCIL)).toHaveAttribute("aria-pressed", "false");
    await button(page, "Henk").click();
    await cell(page, [0, 4]).click();
    await cell(page, [3, 3]).click();
    await expect(page.locator('.person-select[aria-pressed="true"]')).toHaveCount(0);
    await expect(cell(page, [3, 3])).not.toHaveAccessibleName(/doorgestreept/);
    expect(await faces(page)).toBe(0);
    await expect(status(page)).toHaveText(solved);
  };
  await locked();
  await page.reload();
  await expect(status(page)).toHaveText(solved);
  await expect(button(page, PENCIL)).toHaveAttribute("aria-pressed", "false");
  await locked();

  // Opnieuw beginnen: het potlood werkt weer, en er zijn geen notities meer, ook geen verborgen.
  await button(page, "Begin opnieuw (alleen preview)").click();
  await expect(status(page)).toHaveText("");
  await button(page, PENCIL).click();
  await expect(button(page, PENCIL)).toHaveAttribute("aria-pressed", "true");
  await button(page, PENCIL).click();
  await button(page, "Toon oplossing (alleen preview)").click();
  await cell(page, [2, 3]).click();
  expect(await faces(page)).toBe(0);
  await cell(page, [1, 2]).click();
  await cell(page, [4, 1]).click();
  expect(await faces(page)).toBe(0);
});
