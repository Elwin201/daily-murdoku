import type { Puzzle } from "../src/model/puzzle.js";
import { CHIP_CSS } from "../src/ui/chip-css.js";
import { DOSSIER_CSS } from "../src/ui/dossier-css.js";
import { renderDossier } from "../src/ui/dossier.js";
import { expect, test, type Page } from "./fixtures.js";
import { golden, openTestPuzzle } from "./testpuzzels.js";

/*
 * Het dossier in een echte browser (spec §9.3; §7, rij "Speelscherm"). De unit-tests in
 * src/ui/dossier.test.ts en src/ui/chip.test.ts lezen de HTML van `renderDossier`; deze tests
 * kijken wat de browser er met de stijl (`DOSSIER_CSS` en `CHIP_CSS`) van maakt: wat zichtbaar
 * is, in welke volgorde, en hoe de fiches eruitzien. Ze draaien in de twee viewports van
 * UI-MOBILE.
 *
 * De tests over een golden fixture openen de pagina van die testpuzzel op de geteste site
 * (`openTestPuzzle`): in CI de preview-deploy op Vercel, lokaal de preview-build uit public/
 * (besluit V69). Eén test meet een dossier dat geen testpuzzel is (de fiches van Marieke,
 * Maud en Milan). Die zet de HTML van `renderDossier` zelf in een lege pagina (`show`) en
 * doet geen verzoek naar de site.
 */

/** Zet een dossier dat geen testpuzzel is in een lege pagina, met de stijl van het dossier. */
async function show(page: Page, puzzle: Puzzle): Promise<void> {
  await page.setContent(
    `<!DOCTYPE html><html lang="nl"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><style>${CHIP_CSS}\n${DOSSIER_CSS}</style></head><body>${renderDossier(puzzle)}</body></html>`,
  );
}

/** `#RRGGBB` zoals de browser een kleur teruggeeft: `rgb(r, g, b)`. */
function rgb(hex: string): string {
  const value = Number.parseInt(hex.slice(1), 16);
  return `rgb(${value >> 16}, ${(value >> 8) & 255}, ${value & 255})`;
}

test("UI-DOSSIER: de browser toont van feest-6x6 zes kaarten onder elkaar of naast elkaar, in de volgorde van persons", async ({ page }) => {
  await openTestPuzzle(page, "feest-6x6");
  const cards = page.getByRole("listitem").filter({ has: page.getByRole("heading", { level: 3 }) });
  await expect(cards).toHaveCount(6);
  await expect(cards.getByRole("heading", { level: 3 })).toHaveText(["Eva", "Femke", "Joost", "Koen", "Ruben", "Tess"]);

  // Leesvolgorde op het scherm: elke kaart staat rechts van of onder de vorige, en geen twee overlappen.
  const boxes = await cards.evaluateAll((items) =>
    items.map((item) => {
      const rect = item.getBoundingClientRect();
      return { left: rect.left, top: rect.top, right: rect.right, bottom: rect.bottom };
    }),
  );
  boxes.forEach((box, index) => {
    const previous = boxes[index - 1];
    if (previous === undefined) return;
    const below = box.top >= previous.bottom;
    const rightOf = box.left >= previous.right && box.top === previous.top;
    expect(below || rightOf, `kaart ${index + 1}`).toBe(true);
  });
});

test("UI-DOSSIER: op de kaart van Eva en die van Koen zijn naam, rol, geslacht, status en clues zichtbaar", async ({ page }) => {
  await openTestPuzzle(page, "feest-6x6");
  const card = (name: string) => page.getByRole("listitem").filter({ has: page.getByRole("heading", { name, exact: true }) });
  for (const [name, texts] of [
    ["Eva", ["Slachtoffer", "vrouw", "Nog niet geplaatst", "Was alleen met de moordenaar."]],
    ["Koen", ["Verdachte", "man", "Nog niet geplaatst", "Was niet samen met een vrouw."]],
    ["Ruben", ["Verdachte", "man", "Nog niet geplaatst", "Was alleen met Tess.", "Stond in de vijfde rij."]],
  ] as const) {
    await expect(card(name)).toHaveCount(1);
    for (const text of texts) {
      const shown = card(name).getByText(text, { exact: true });
      await expect(shown, `${name}: ${text}`).toHaveCount(1);
      await expect(shown, `${name}: ${text}`).toBeVisible();
    }
  }
  // De clues van Ruben staan in de volgorde van de puzzel, onder elkaar.
  const clues = card("Ruben").locator("ul li");
  await expect(clues).toHaveText(["Was alleen met Tess.", "Stond in de vijfde rij."]);
  const tops = await clues.evaluateAll((items) => items.map((item) => item.getBoundingClientRect().top));
  expect(tops[1]).toBeGreaterThan(tops[0] ?? Number.POSITIVE_INFINITY);
});

test('UI-GLOBAL: in landhuis-6x6 staan de globale clues onder de kop "Algemeen", na de kaarten, en op geen kaart', async ({ page }) => {
  await openTestPuzzle(page, "landhuis-6x6");
  const heading = page.getByRole("heading", { name: "Algemeen", exact: true });
  await expect(heading).toHaveCount(1);
  await expect(heading).toBeVisible();
  const headingBottom = await heading.evaluate((element) => element.getBoundingClientRect().bottom);

  const cards = page.getByRole("listitem").filter({ has: page.getByRole("heading", { level: 3 }) });
  const cardsBottom = Math.max(...(await cards.evaluateAll((items) => items.map((item) => item.getBoundingClientRect().bottom))));
  expect(headingBottom).toBeGreaterThan(cardsBottom);

  let previous = headingBottom;
  for (const text of ["Niemand was in de Eetkamer.", "Er was precies één persoon in de Keuken."]) {
    const sentence = page.getByText(text, { exact: true });
    await expect(sentence).toHaveCount(1);
    await expect(sentence).toBeVisible();
    await expect(cards.getByText(text, { exact: true })).toHaveCount(0);
    const top = await sentence.evaluate((element) => element.getBoundingClientRect().top);
    expect(top, text).toBeGreaterThanOrEqual(previous);
    previous = top;
  }
});

for (const name of ["atelier-6x6", "tuinhuis-4x4"]) {
  test(`UI-GLOBAL: ${name} heeft geen globale clues: de browser toont geen kop "Algemeen"`, async ({ page }) => {
    const puzzle = await openTestPuzzle(page, name);
    await expect(page.getByRole("heading", { level: 3 })).toHaveCount(puzzle.persons.length);
    await expect(page.getByText("Algemeen")).toHaveCount(0);
  });
}

test("UI-CHIP: elk fiche van feest-6x6 is rond, toont zijn beginstuk leesbaar en heet zoals de persoon; alleen dat van Eva heeft de slachtofferkleur", async ({ page }) => {
  await openTestPuzzle(page, "feest-6x6");
  const chips = await page.getByRole("img").evaluateAll((elements) =>
    elements.map((element) => {
      const rect = element.getBoundingClientRect();
      const style = getComputedStyle(element);
      return {
        name: element.getAttribute("aria-label"),
        text: element.textContent,
        width: rect.width,
        height: rect.height,
        radius: Number.parseFloat(style.borderTopLeftRadius),
        background: style.backgroundColor,
        color: style.color,
        cut: element.scrollWidth > element.clientWidth || element.scrollHeight > element.clientHeight,
      };
    }),
  );
  expect(chips.map((chip) => [chip.name, chip.text])).toEqual([
    ["Eva", "E"],
    ["Femke", "F"],
    ["Joost", "J"],
    ["Koen", "K"],
    ["Ruben", "R"],
    ["Tess", "T"],
  ]);
  for (const chip of chips) {
    expect(chip.width, String(chip.name)).toBeGreaterThanOrEqual(24);
    expect(chip.width, String(chip.name)).toBeCloseTo(chip.height, 1);
    expect(chip.radius, String(chip.name)).toBeGreaterThanOrEqual(chip.width / 2);
    expect(chip.cut, `${chip.name} is afgekapt`).toBe(false);
    expect(chip.color, String(chip.name)).not.toBe(chip.background);
  }
  const [victim, ...suspects] = chips.map((chip) => chip.background);
  expect(victim).toBe(rgb("#7A2622"));
  expect(new Set(suspects)).toEqual(new Set([rgb("#2B2622")]));
  for (const person of ["Eva", "Femke", "Joost", "Koen", "Ruben", "Tess"]) {
    await expect(page.getByRole("img", { name: person, exact: true })).toBeVisible();
  }
});

test("UI-CHIP: de fiches van Marieke, Maud en Milan (Mar, Mau, Mi) passen in een rond fiche en zijn alle drie anders", async ({ page }) => {
  const puzzle = golden("feest-6x6");
  const renamed: Record<string, string> = { Femke: "Marieke", Tess: "Maud", Koen: "Milan" };
  const rename = (name: string): string => renamed[name] ?? name;
  await show(page, {
    ...puzzle,
    persons: puzzle.persons.map((person) => ({
      ...person,
      name: rename(person.name),
      clues: person.clues.map((clue) => ("person" in clue ? { ...clue, person: rename(clue.person) } : clue)),
    })),
  });
  for (const [name, label] of [
    ["Marieke", "Mar"],
    ["Maud", "Mau"],
    ["Milan", "Mi"],
  ] as const) {
    const chip = page.getByRole("img", { name, exact: true });
    await expect(chip).toHaveText(label);
    const box = await chip.evaluate((element) => {
      const rect = element.getBoundingClientRect();
      return { width: rect.width, height: rect.height, cut: element.scrollWidth > element.clientWidth };
    });
    expect(box.width, name).toBeCloseTo(box.height, 1);
    expect(box.cut, `${name} is afgekapt`).toBe(false);
  }
});

for (const name of ["feest-6x6", "landhuis-6x6"]) {
  test(`UI-MOBILE: het dossier van ${name} past in de breedte van het scherm: de pagina scrolt niet horizontaal`, async ({ page }) => {
    await openTestPuzzle(page, name);
    const { scrollWidth, clientWidth } = await page.evaluate(() => ({
      scrollWidth: document.documentElement.scrollWidth,
      clientWidth: document.documentElement.clientWidth,
    }));
    expect(scrollWidth).toBeLessThanOrEqual(clientWidth);
    // Geen kaart en geen tekst op een kaart steekt buiten het scherm.
    const rights = await page.locator("li, li *").evaluateAll((elements) => elements.map((element) => element.getBoundingClientRect().right));
    expect(Math.max(...rights)).toBeLessThanOrEqual(clientWidth);
  });
}
