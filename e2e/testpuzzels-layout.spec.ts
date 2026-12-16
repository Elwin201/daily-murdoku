import { expect, test, type Page } from "./fixtures.js";
import { GOLDEN_NAMES, openTestPuzzle } from "./testpuzzels.js";

/*
 * Aanvulling op e2e/testpuzzels.spec.ts (UI-MOBILE): die meet de plaats van bord en dossier
 * op de pagina's van feest-6x6 en tuinhuis-4x4. Deze tests doen hetzelfde voor elke andere
 * golden fixture, zodat een nieuwe testpuzzel niet met een eigen indeling kan afwijken.
 */
const NARROW = { width: 390, height: 844 };
const WIDE = { width: 1280, height: 800 };
const COVERED = ["feest-6x6", "tuinhuis-4x4"];
const OTHERS = GOLDEN_NAMES.filter((name) => !COVERED.includes(name));

interface Box {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

async function boxOf(page: Page, selector: string): Promise<Box> {
  return page.locator(selector).evaluate((element) => {
    const rect = element.getBoundingClientRect();
    return { left: rect.left, top: rect.top, right: rect.right, bottom: rect.bottom };
  });
}

test("ALG: de pagina's van alle golden fixtures zijn er (de dekking van deze aanvulling is niet leeg)", () => {
  expect(GOLDEN_NAMES.length).toBeGreaterThanOrEqual(4);
  expect(OTHERS).toEqual(expect.arrayContaining(["atelier-6x6", "landhuis-6x6"]));
});

test.describe("op een smal scherm", () => {
  test.use({ viewport: NARROW });

  for (const name of OTHERS) {
    test(`UI-MOBILE: op een scherm van 390 CSS-pixels breed staat het bord van ${name} boven het dossier, scrolt de pagina niet horizontaal en is elke cel minstens 44 × 44`, async ({ page }) => {
      const puzzle = await openTestPuzzle(page, name);
      expect(await page.evaluate(() => window.innerWidth)).toBe(NARROW.width);
      const section = await boxOf(page, ".board-section");
      const dossier = await boxOf(page, ".dossier");
      expect(dossier.top).toBeGreaterThanOrEqual(section.bottom);
      const scrollWidth = await page.evaluate(() => Math.max(document.documentElement.scrollWidth, document.body.scrollWidth));
      expect(scrollWidth).toBeLessThanOrEqual(NARROW.width);
      const cells = await page.locator(".board button").evaluateAll((buttons) =>
        buttons.map((button) => {
          const rect = button.getBoundingClientRect();
          return { name: button.getAttribute("aria-label") ?? "", width: rect.width, height: rect.height };
        }),
      );
      expect(cells).toHaveLength(puzzle.size * puzzle.size);
      for (const cell of cells) {
        expect(cell.width, cell.name).toBeGreaterThanOrEqual(44);
        expect(cell.height, cell.name).toBeGreaterThanOrEqual(44);
      }
    });
  }
});

test.describe("op een breed scherm", () => {
  test.use({ viewport: WIDE });

  for (const name of OTHERS) {
    test(`UI-MOBILE: op een scherm van 1280 CSS-pixels breed staan het bord en het dossier van ${name} naast elkaar`, async ({ page }) => {
      await openTestPuzzle(page, name);
      expect(await page.evaluate(() => window.innerWidth)).toBe(WIDE.width);
      const section = await boxOf(page, ".board-section");
      const dossier = await boxOf(page, ".dossier");
      expect(dossier.left).toBeGreaterThanOrEqual(section.right);
      expect(Math.min(section.bottom, dossier.bottom) - Math.max(section.top, dossier.top)).toBeGreaterThan(0);
      expect(dossier.right).toBeLessThanOrEqual(WIDE.width);
    });
  }
});
