import { expect, test, type Page } from "./fixtures.js";
import { openTestPuzzle, testSeedUrl } from "./testpuzzels.js";

/*
 * De melding staat onder de knoppen "Controleer oplossing", "Geef een hint", "Potlood" en "Wis het bord"
 * (besluit van de product owner). Zo blijven die op hun plek als de melding van lengte verandert, en raakt wie
 * steeds op dezelfde plek tikt steeds dezelfde knop. De legenda staat weer onder de melding: zo is van een
 * hint zonder te scrollen zo veel mogelijk in beeld. De spec legt de plek van de melding niet vast; de
 * tests heten daarom `ALG:`. De volgorde van de knoppen (UI-HINT) bewijst src/ui/play-hint.test.ts.
 */

const [CHECK, HINT, CLEAR] = ["Controleer oplossing", "Geef een hint", "Wis het bord"] as const;
const PENCIL = "Potlood";
const SOLUTION = "Toon oplossing (alleen preview)";
const RESTART = "Begin opnieuw (alleen preview)";

const button = (page: Page, name: string) => page.getByRole("button", { name, exact: true });
const status = (page: Page) => page.getByRole("status");

interface Box {
  readonly top: number;
  readonly bottom: number;
  readonly left: number;
  readonly right: number;
}

/** Waar een element op de pagina staat, los van het scrollen. */
const boxOf = (page: Page, selector: string): Promise<Box> =>
  page.locator(selector).evaluate((element) => {
    const { top, bottom, left, right } = element.getBoundingClientRect();
    return { top: top + window.scrollY, bottom: bottom + window.scrollY, left, right };
  });

/** De plaats van de vier knoppen, los van het scrollen. */
const tools = (page: Page): Promise<Box[]> => Promise.all([".check-placement", ".give-hint", ".toggle-pencil", ".clear-board"].map((selector) => boxOf(page, selector)));

async function open(page: Page, seed: string): Promise<void> {
  expect((await page.goto(testSeedUrl(seed)))?.status()).toBe(200);
  await page.evaluate(() => document.fonts.ready);
}

for (const width of [390, 900, 1280]) {
  // preview:4 is makkelijk; preview:gemiddeld:5 geeft in tien klikken hints met drie clues, tot 8 regels op 390 pixels.
  for (const seed of ["preview:4", "preview:gemiddeld:5"]) {
    test(`ALG: op ${width} pixels breed blijven de vier knoppen bij ${seed} op hun plek bij elke melding, ook bij tien hints en de regel in de legenda; de melding staat er direct onder (UI-MESSAGE, UI-HINT, UI-MARK, UI-PENCIL)`, async ({ page }) => {
      await page.setViewportSize({ width, height: 844 });
      await open(page, seed);
      const before = await tools(page);
      const heights = new Set<number>();
      let marked = 0;

      const expectInPlace = async (what: string): Promise<void> => {
        expect(await tools(page), what).toEqual(before);
        const [message, legend, preview] = [await boxOf(page, ".message"), await boxOf(page, ".legend"), await boxOf(page, ".preview-tools")];
        const under = message.top - Math.max(...before.map(({ bottom }) => bottom));
        expect(under, `${what}: de melding staat onder de knoppen`).toBeGreaterThan(0);
        expect(under, `${what}: de melding staat dicht bij de knoppen`).toBeLessThanOrEqual(16);
        expect(legend.top, `${what}: de legenda staat onder de melding`).toBeGreaterThanOrEqual(message.bottom);
        expect(preview.top, `${what}: de knoppen van de preview staan onder de legenda`).toBeGreaterThanOrEqual(legend.bottom);
        heights.add(Math.round(message.bottom - message.top));
      };

      await expectInPlace("zonder melding");
      for (let click = 1; click <= 10; click++) {
        await button(page, HINT).click();
        await expect(status(page)).toHaveText(/^Hint: /);
        await expectInPlace(`hint ${click}`);
        if ((await page.locator(".legend li").count()) === 4) marked += 1;
      }
      expect(marked, "geen hint met een regel in de legenda").toBeGreaterThan(0);
      expect(heights.size, "de meldingen zijn niet verschillend lang").toBeGreaterThan(2);

      await button(page, CHECK).click();
      await expect(status(page)).toHaveText("Plaats eerst alle zes personen.");
      await expectInPlace("een onvolledig bord");
      await button(page, CLEAR).click();
      await expect(status(page)).toHaveText("");
      await expectInPlace("een gewist bord");
      await page.locator(".cell.blocked").first().click();
      await expect(status(page)).toHaveText("Op dit object kan niemand staan.");
      await expectInPlace("een blokkerend object");
      await button(page, SOLUTION).click();
      await button(page, CHECK).click();
      await expect(status(page)).toHaveText(/^Opgelost\. /);
      await expectInPlace("opgelost");
      await button(page, RESTART).click();
      await expect(status(page)).toHaveText("");
      await expectInPlace("opnieuw begonnen");
      await button(page, PENCIL).click();
      await expectInPlace("het potlood aan");
      await page.locator(".cell:not(.blocked)").first().click();
      await expect(status(page)).toHaveText("Kies eerst een persoon in het dossier.");
      await expectInPlace("een melding van het potlood");
    });
  }
}

for (const [name, path] of [["makkelijke", "/"], ["gemiddelde", "/gemiddeld/"]] as const) {
  for (const { width, height, lines } of [{ width: 390, height: 844, lines: 4 }, { width: 1280, height: 800, lines: 3 }, { width: 1366, height: 768, lines: 2 }]) {
    test(`ALG: op ${width} × ${height} zijn van elke hint bij de ${name} puzzel van de dag minstens ${lines} regels in beeld zonder te scrollen, of de hele hint als die korter is (UI-MESSAGE, UI-HINT, UI-DAILY)`, async ({ page }) => {
      await page.setViewportSize({ width, height });
      expect((await page.goto(path))?.status()).toBe(200);
      await expect(button(page, HINT)).toBeInViewport({ ratio: 1 });
      await page.evaluate(() => document.fonts.ready);
      for (let click = 1; click <= 6; click++) {
        await button(page, HINT).click();
        await expect(status(page)).toHaveText(/^Hint: /);
        const seen = await status(page).evaluate((region) => {
          const text = document.createRange();
          text.selectNodeContents(region);
          // De onderkant van elke regel; een regel telt als hij helemaal in beeld is.
          const bottoms = [...new Set([...text.getClientRects()].map(({ bottom }) => Math.round(bottom)))];
          return { total: bottoms.length, visible: bottoms.filter((bottom) => bottom <= window.innerHeight).length, scrolled: window.scrollY };
        });
        expect(seen.scrolled).toBe(0);
        expect(seen.total).toBeGreaterThan(0);
        expect(seen.visible, `hint ${click} van ${seen.total} regels`).toBeGreaterThanOrEqual(Math.min(lines, seen.total));
      }
    });
  }
}

test.describe("op een telefoon", () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });

  for (const [where, block] of [["halverwege het scherm", "center"], ["onder aan het scherm", "end"]] as const) {
    test(`ALG: tien keer tikken op dezelfde plek raakt tien keer "Geef een hint" en scrolt de pagina niet, met de knop ${where} (UI-HINT, UI-MOBILE)`, async ({ page }) => {
      await open(page, "preview:4");
      const hint = page.locator(".give-hint");
      await hint.evaluate((element, to) => {
        element.scrollIntoView({ block: to });
        // Elke tik telt met het element dat hij raakt.
        const hits: string[] = [];
        document.addEventListener("click", ({ target }) => hits.push((target as Element).className), true);
        Object.assign(window, { hits });
      }, block);
      const box = await hint.boundingBox();
      if (box === null) throw new Error("de knop is niet getekend");
      const scrolled = await page.evaluate(() => window.scrollY);
      const messages = new Set<string | null>();
      for (let tap = 1; tap <= 10; tap++) {
        await page.touchscreen.tap(box.x + box.width / 2, box.y + box.height / 2);
        await expect.poll(() => page.evaluate(() => (window as unknown as { hits: string[] }).hits.length)).toBe(tap);
        messages.add(await status(page).textContent());
      }
      expect(await page.evaluate(() => (window as unknown as { hits: string[] }).hits)).toEqual(Array(10).fill("give-hint"));
      expect(messages.size, "elke tik geeft een andere melding").toBe(10);
      expect(await page.evaluate(() => window.scrollY)).toBe(scrolled);
    });
  }

  test("ALG: met de hint-knop halverwege het scherm staat elke hele hint na een tik in beeld, zonder te scrollen (UI-MESSAGE, UI-MOBILE)", async ({ page }) => {
    await open(page, "preview:gemiddeld:5");
    await page.locator(".give-hint").evaluate((element) => element.scrollIntoView({ block: "center" }));
    for (let tap = 1; tap <= 10; tap++) {
      await page.locator(".give-hint").tap();
      await expect(status(page)).toBeInViewport({ ratio: 1 });
    }
  });

  test("ALG: het dossier schuift alleen omlaag als een langere melding ruimte nodig heeft: verdwijnt de melding of wordt ze korter, dan blijft het staan (UI-MESSAGE, UI-SELECT)", async ({ page }) => {
    const puzzle = await openTestPuzzle(page, "feest-6x6");
    await page.evaluate(() => document.fonts.ready);
    const top = async (): Promise<number> => (await boxOf(page, ".dossier")).top;
    const empty = await top();
    // Zonder melding is er één regel vrij: een korte melding verschuift niets.
    await button(page, CHECK).tap();
    await expect(status(page)).toHaveText("Plaats eerst alle zes personen.");
    expect(await top()).toBe(empty);

    await button(page, HINT).tap();
    await button(page, HINT).tap();
    await expect(status(page)).toHaveText(/^Hint: /);
    const long = await top();
    expect(long).toBeGreaterThan(empty);

    await button(page, CHECK).tap();
    await expect(status(page)).toHaveText("Plaats eerst alle zes personen.");
    expect(await top(), "een kortere melding").toBe(long);
    await button(page, puzzle.persons[1]?.name ?? "").tap();
    await expect(status(page)).toHaveText("");
    expect(await top(), "iemand gekozen: geen melding").toBe(long);
  });
});
