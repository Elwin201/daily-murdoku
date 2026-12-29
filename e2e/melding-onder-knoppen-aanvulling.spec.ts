import { expect, test, type Page } from "./fixtures.js";
import { testSeedUrl } from "./testpuzzels.js";

/*
 * Aanvulling op e2e/melding-onder-knoppen.spec.ts: de melding onder de knoppen op de puzzels van de dag (zonder
 * knoppen van de preview, UI-DAILY), de volgorde in het document voor een schermlezer (UI-A11Y, UI-ANNOUNCE), het
 * vasthouden van de hoogte zonder dat er iets wordt bewaard (UI-SAVE) en een scherm dat van breedte verandert
 * (UI-MOBILE). De spec legt de plek van de melding niet vast; de tests heten daarom `ALG:`.
 */

const CHECK = "Controleer oplossing";
const HINT = "Geef een hint";
const CLEAR = "Wis het bord";

const button = (page: Page, name: string) => page.getByRole("button", { name, exact: true });
const status = (page: Page) => page.getByRole("status");

interface Box {
  readonly top: number;
  readonly bottom: number;
}

const boxOf = (page: Page, selector: string): Promise<Box> =>
  page.locator(selector).evaluate((element) => {
    const { top, bottom } = element.getBoundingClientRect();
    return { top: top + window.scrollY, bottom: bottom + window.scrollY };
  });

const tools = (page: Page): Promise<Box[]> => Promise.all([".check-placement", ".give-hint", ".toggle-pencil", ".clear-board"].map((selector) => boxOf(page, selector)));

for (const [name, path] of [["de makkelijke puzzel van de dag", "/"], ["de gemiddelde puzzel van de dag", "/gemiddeld/"]] as const) {
  test(`ALG: ${name} heeft de melding direct onder de vier knoppen, zonder knoppen van de preview, en de knoppen blijven op hun plek bij elke melding (UI-DAILY, UI-MESSAGE, UI-HINT)`, async ({ page }) => {
    expect((await page.goto(path))?.status()).toBe(200);
    await expect(button(page, HINT)).toBeVisible();
    await page.evaluate(() => document.fonts.ready);
    const before = await tools(page);
    await expect(page.locator(".preview-tools")).toHaveCount(0);

    const expectInPlace = async (what: string): Promise<void> => {
      expect(await tools(page), what).toEqual(before);
      const under = (await boxOf(page, ".message")).top - Math.max(...before.map(({ bottom }) => bottom));
      expect(under, `${what}: de melding staat onder de knoppen`).toBeGreaterThan(0);
      expect(under, `${what}: de melding staat dicht bij de knoppen`).toBeLessThanOrEqual(16);
    };

    await expectInPlace("zonder melding");
    for (let click = 1; click <= 6; click++) {
      await button(page, HINT).click();
      await expect(status(page)).toHaveText(/^Hint: /);
      await expectInPlace(`hint ${click}`);
    }
    await button(page, CHECK).click();
    await expect(status(page)).toHaveText("Plaats eerst alle zes personen.");
    await expectInPlace("een onvolledig bord");
    await button(page, CLEAR).click();
    await expect(status(page)).toHaveText("");
    await expectInPlace("een gewist bord");
  });
}

test("ALG: in het document staan de knoppen vóór de melding, de melding vóór de legenda, die vóór de knoppen van de preview en die vóór het dossier, zoals op het scherm; de melding en de aankondiging nemen geen tabstop (UI-A11Y, UI-ANNOUNCE, UI-KEYS)", async ({ page }) => {
  expect((await page.goto(testSeedUrl("preview:4")))?.status()).toBe(200);
  const order = await page.evaluate(() => {
    const selectors = [".check-placement", ".give-hint", ".toggle-pencil", ".clear-board", ".message", ".announcement", ".legend", ".preview-tools", ".dossier"];
    return selectors.map((selector) => {
      const element = document.querySelector(selector);
      if (element === null) throw new Error(`${selector} ontbreekt`);
      return element;
    }).map((element, index, all) => (index === 0 ? true : (all[index - 1] as Element).compareDocumentPosition(element) === Node.DOCUMENT_POSITION_FOLLOWING));
  });
  expect(order).toEqual(Array(9).fill(true));
  // Eén keer Tab vanaf de laatste knop van het bord gaat naar de eerste knop van de preview, niet naar de melding.
  await button(page, CLEAR).focus();
  await page.keyboard.press("Tab");
  await expect(button(page, "Toon oplossing (alleen preview)")).toBeFocused();
  // Een visueel verborgen aankondiging neemt geen plaats in.
  const announcement = await page.locator(".announcement").boundingBox();
  expect(announcement?.width).toBeLessThanOrEqual(1);
  expect(announcement?.height).toBeLessThanOrEqual(1);
});

test("ALG: de vastgehouden hoogte van de melding wordt nergens bewaard: de opslag blijft gelijk na tien hints en na herladen is de melding weer één regel hoog (UI-SAVE, UI-HINT)", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  expect((await page.goto(testSeedUrl("preview:gemiddeld:5")))?.status()).toBe(200);
  await page.evaluate(() => document.fonts.ready);
  const storage = () =>
    page.evaluate(() => JSON.stringify([Object.entries(localStorage).sort(), Object.entries(sessionStorage).sort(), document.cookie]));
  const fresh = { message: await boxOf(page, ".message"), tools: await tools(page), dossier: await boxOf(page, ".dossier") };
  // De pagina schrijft bij de eerste stap haar lege voortgang weg; daarna verandert een hint niets aan de opslag (UI-HINT, UI-SAVE).
  await button(page, HINT).click();
  const saved = await storage();
  for (let click = 2; click <= 10; click++) await button(page, HINT).click();
  const tall = await boxOf(page, ".message");
  expect(tall.bottom - tall.top, "de melding is langer geworden").toBeGreaterThan(fresh.message.bottom - fresh.message.top + 40);
  expect(await storage()).toBe(saved);
  expect(saved, "er staat niets over een hoogte in de opslag").not.toMatch(/px|height|hoogte/i);

  await page.reload();
  await expect(status(page)).toHaveText("");
  await page.evaluate(() => document.fonts.ready);
  const reloaded = await boxOf(page, ".message");
  expect(reloaded.bottom - reloaded.top).toBe(fresh.message.bottom - fresh.message.top);
  expect(await boxOf(page, ".dossier")).toEqual(fresh.dossier);
  expect(await tools(page)).toEqual(fresh.tools);
});

test("ALG: verandert de breedte van het scherm na een melding, dan past de melding nog steeds in haar regio en staat het dossier eronder (UI-MOBILE, UI-MESSAGE)", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  expect((await page.goto(testSeedUrl("preview:gemiddeld:5")))?.status()).toBe(200);
  await page.evaluate(() => document.fonts.ready);
  for (let click = 1; click <= 3; click++) await button(page, HINT).click();
  await expect(status(page)).toHaveText(/^Hint: /);

  for (const width of [390, 900, 1280, 390]) {
    await page.setViewportSize({ width, height: 800 });
    const { clipped, overlap } = await page.evaluate(() => {
      const message = document.querySelector(".message") as HTMLElement;
      const dossier = document.querySelector(".dossier") as HTMLElement;
      const [m, d] = [message.getBoundingClientRect(), dossier.getBoundingClientRect()];
      const sideBySide = d.left >= m.right - 1;
      return { clipped: message.scrollHeight > message.clientHeight, overlap: !sideBySide && d.top < m.bottom - 1 };
    });
    expect(clipped, `${width} pixels: de tekst past niet in de melding`).toBe(false);
    expect(overlap, `${width} pixels: het dossier overlapt de melding`).toBe(false);
  }
});
