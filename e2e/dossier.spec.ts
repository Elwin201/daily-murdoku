import { CHIP_CSS } from "../src/ui/chip-css.js";
import { chipLabels, renderChip } from "../src/ui/chip.js";
import { expect, test } from "./fixtures.js";
import { openTestPuzzle } from "./testpuzzels.js";

/*
 * Het dossier in een echte browser (spec §9.3; §7, rij "Speelscherm"). De unit-tests in
 * src/ui/dossier.test.ts lezen de HTML van `renderDossier`; deze tests kijken wat de browser er
 * met de stijl (`DOSSIER_CSS`) van maakt: wat zichtbaar is en in welke volgorde. De portretten
 * op de kaarten staan in portretten-dossier.spec.ts. Hier staan ook de tests van hoe de fiches
 * eruitzien (`CHIP_CSS`, UI-CHIP): sinds het portret op de kaart staat (story #170), staan die
 * alleen nog op het bord. Alles draait in de twee viewports van UI-MOBILE.
 *
 * De tests over een golden fixture openen de pagina van die testpuzzel op de geteste site
 * (`openTestPuzzle`): in CI en lokaal de preview-build uit public/, lokaal geserveerd
 * (besluit V82). De tests van een los fiche, met zijn eigen maat, zetten de HTML van
 * `renderChip` zelf in een lege pagina en doen geen verzoek naar de site.
 */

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

test("UI-CHIP: elk fiche op het bord van feest-6x6 toont zijn beginstuk leesbaar en heet zoals de persoon; alleen dat van Eva heeft de slachtofferkleur", async ({ page }) => {
  await openTestPuzzle(page, "feest-6x6");
  await page.getByRole("button", { name: "Toon oplossing (alleen preview)", exact: true }).click();
  await expect(page.locator(".board .chip")).toHaveCount(6);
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
    // In leesvolgorde van het bord; op de kaarten in het dossier staat geen fiche.
    ["Koen", "K"],
    ["Femke", "F"],
    ["Tess", "T"],
    ["Eva", "E"],
    ["Ruben", "R"],
    ["Joost", "J"],
  ]);
  for (const chip of chips) {
    expect(chip.width, String(chip.name)).toBeGreaterThanOrEqual(24);
    // Geheel afgeronde hoeken. Op 390 pixels is een cel van dit bord iets hoger dan breed, en het fiche dus ook; de tests hieronder meten het fiche in zijn eigen maat.
    expect(chip.radius, String(chip.name)).toBeGreaterThanOrEqual(Math.max(chip.width, chip.height) / 2);
    expect(chip.cut, `${chip.name} is afgekapt`).toBe(false);
    expect(chip.color, String(chip.name)).not.toBe(chip.background);
  }
  for (const chip of chips) expect(chip.background, String(chip.name)).toBe(rgb(chip.name === "Eva" ? "#7A2622" : "#2B2622"));
  for (const person of ["Eva", "Femke", "Joost", "Koen", "Ruben", "Tess"]) {
    await expect(page.getByRole("img", { name: person, exact: true })).toBeVisible();
  }
});

for (const [names, labels] of [
  [["Eva", "Femke", "Joost", "Koen", "Ruben", "Tess"], ["E", "F", "J", "K", "R", "T"]],
  [["Eva", "Marieke", "Joost", "Milan", "Ruben", "Maud"], ["E", "Mar", "J", "Mi", "R", "Mau"]],
] as const) {
  test(`UI-CHIP: de fiches van ${names.join(", ")} (${labels.join(", ")}) zijn rond en hun letters passen erin`, async ({ page }) => {
    const shown = chipLabels(names);
    const chips = names.map((name, index) => renderChip({ name, role: index === 0 ? "victim" : "suspect" }, shown[index] ?? ""));
    await page.setContent(`<!DOCTYPE html><html lang="nl"><head><meta charset="utf-8"><style>${CHIP_CSS}</style></head><body>${chips.join("")}</body></html>`);
    for (const [index, name] of names.entries()) {
      const chip = page.getByRole("img", { name, exact: true });
      await expect(chip).toHaveText(labels[index] ?? "");
      const box = await chip.evaluate((element) => {
        const rect = element.getBoundingClientRect();
        const radius = Number.parseFloat(getComputedStyle(element).borderTopLeftRadius);
        return { width: rect.width, height: rect.height, radius, cut: element.scrollWidth > element.clientWidth || element.scrollHeight > element.clientHeight };
      });
      expect(box.width, name).toBeGreaterThanOrEqual(24);
      expect(box.width, name).toBeCloseTo(box.height, 1);
      expect(box.radius, name).toBeGreaterThanOrEqual(box.width / 2);
      expect(box.cut, `${name} is afgekapt`).toBe(false);
    }
  });
}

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
