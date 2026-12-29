import type { Cell } from "../src/model/puzzle.js";
import { expect, test, type Page } from "./fixtures.js";
import { openTestPuzzle } from "./testpuzzels.js";

/*
 * De afgevinkte kaart van een persoon die op het bord staat, in een echte browser (spec UI-PLACED,
 * besluit V89; story #202): achtergrondkleur, contrast, maat, het afvinken van een clue, en een
 * kaart die gekozen én afgevinkt is. Bij welke stap het vinkje er is, staat in
 * src/ui/dossier-geplaatst.test.ts. In landhuis-6x6 is Lotte het slachtoffer.
 */
const LANDHUIS = "landhuis-6x6";
const BANK: Cell = [1, 2];

/** De knop van een persoon in het dossier (UI-SELECT): zijn portret. */
function person(page: Page, name: string) {
  return page.getByRole("button", { name, exact: true });
}

function card(page: Page, name: string) {
  return page.locator(`.person-card[data-person="${name}"]`);
}

function cell(page: Page, [row, col]: Cell) {
  return page.locator(`.cell[data-row="${row}"][data-col="${col}"]`);
}

async function place(page: Page, name: string, at: Cell): Promise<void> {
  await person(page, name).click();
  await cell(page, at).click();
}

/** Precies deze personen hebben een zichtbaar vinkje. */
async function expectPlaced(page: Page, names: string[]): Promise<void> {
  const found = await page.locator(".person-card").evaluateAll((cards) =>
    cards.filter((item) => (item.querySelector(".placed-mark")?.getClientRects().length ?? 0) > 0).map((item) => item.getAttribute("data-person")),
  );
  expect(found).toEqual(names);
}

/** De achtergrondkleur van elke kaart, op naam. */
async function backgrounds(page: Page): Promise<Record<string, string>> {
  return page.locator(".person-card").evaluateAll((cards) => Object.fromEntries(cards.map((item) => [item.getAttribute("data-person") ?? "", getComputedStyle(item).backgroundColor])));
}

/** De plaats en maat van elke kaart en van alles erop, behalve het vinkje. De status is een blok: haar tekst telt niet mee. */
function boxes(page: Page) {
  return page.locator(".person-card").evaluateAll((cards) =>
    cards.map((item) =>
      [item, ...item.querySelectorAll("*:not(.placed-mark)")].map((element) => {
        const { x, y, width, height } = element.getBoundingClientRect();
        return [x + window.scrollX, y + window.scrollY, width, height];
      }),
    ),
  );
}

/** De lijst om het portret en de tekening erin (UI-PORTRAIT). */
function portrait(page: Page, name: string) {
  return card(page, name).locator(".portrait-frame").evaluate((frame) => {
    const { borderTopColor, borderTopWidth, borderTopStyle, opacity, filter } = getComputedStyle(frame);
    return { html: frame.outerHTML, borderTopColor, borderTopWidth, borderTopStyle, opacity, filter };
  });
}

/** Hoe het vinkje op de kaart staat: rond, binnen de lijst van het portret, bovenop, en waar het zich tegen aftekent. */
async function mark(page: Page, name: string) {
  await person(page, name).scrollIntoViewIfNeeded();
  return card(page, name).locator(".placed-mark").evaluate((element) => {
    const frame = element.closest(".person-select")?.querySelector(".portrait-frame") as HTMLElement;
    const line = Number.parseFloat(getComputedStyle(frame).borderTopWidth);
    const [own, outer] = [element.getBoundingClientRect(), frame.getBoundingClientRect()];
    const style = getComputedStyle(element);
    const check = getComputedStyle(element, "::before");
    return {
      width: own.width,
      height: own.height,
      radius: style.borderTopLeftRadius,
      insideFrame: own.left >= outer.left + line && own.top >= outer.top + line && own.right <= outer.right - line && own.bottom <= outer.bottom - line,
      onTop: document.elementFromPoint(own.left + own.width / 2, own.top + own.height / 2) === element,
      background: style.backgroundColor,
      check: check.content === "none" ? "" : check.borderRightColor,
      checkWidth: Number.parseFloat(check.borderRightWidth),
    };
  });
}

/** Het contrast (WCAG) van twee ondoorzichtige kleuren zoals de browser ze geeft: `rgb(r, g, b)`. */
function contrast(first: string, second: string): number {
  const luminance = (color: string): number => {
    const parts = /^rgb\((\d+), (\d+), (\d+)\)$/.exec(color);
    if (parts === null) throw new Error(`geen ondoorzichtige kleur: ${color}`);
    const [r = 0, g = 0, b = 0] = parts.slice(1).map((part) => {
      const value = Number(part) / 255;
      return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
    });
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
  };
  const [light = 0, dark = 0] = [luminance(first), luminance(second)].sort((a, b) => b - a);
  return (light + 0.05) / (dark + 0.05);
}

test("UI-PLACED: Sophie plaatsen geeft alleen haar kaart een rond vinkje op het portret en een andere achtergrondkleur; geen kaart verandert van maat en haar knop heet nog Sophie (UI-PORTRAIT)", async ({ page }) => {
  await openTestPuzzle(page, LANDHUIS);
  await page.evaluate(() => document.fonts.ready.then(() => undefined));
  const [boxesBefore, colorsBefore, portraitBefore] = [await boxes(page), await backgrounds(page), await portrait(page, "Sophie")];
  expect(new Set(Object.values(colorsBefore)).size).toBe(1);
  await expectPlaced(page, []);

  await place(page, "Sophie", BANK);
  await expectPlaced(page, ["Sophie"]);
  await expect(card(page, "Sophie").locator(".person-status")).toHaveText("Rij 2, kolom 3");
  expect(await boxes(page)).toEqual(boxesBefore);
  expect(await portrait(page, "Sophie")).toEqual(portraitBefore);
  const { Sophie: own, ...others } = await backgrounds(page);
  const { Sophie: ownBefore, ...othersBefore } = colorsBefore;
  expect(own).not.toBe(ownBefore);
  expect(others).toEqual(othersBefore);

  const { width, height, radius, insideFrame, onTop, background, check, checkWidth } = await mark(page, "Sophie");
  expect({ height, radius, insideFrame, onTop }).toEqual({ height: width, radius: "50%", insideFrame: true, onTop: true });
  expect(width).toBeGreaterThanOrEqual(20);
  expect(checkWidth).toBeGreaterThanOrEqual(2);
  expect(contrast(check, background)).toBeGreaterThanOrEqual(4.5);

  // Het vinkje is versiering: de knop heet naar de persoon, en een klik op het vinkje kiest haar.
  await expect(person(page, "Sophie")).toHaveAccessibleName("Sophie");
  await expect(person(page, "Sophie")).toHaveAccessibleDescription("");
  await card(page, "Sophie").locator(".placed-mark").click();
  await expect(person(page, "Sophie")).toHaveAttribute("aria-pressed", "true");
});

test('UI-PLACED: het vinkje blijft bij verplaatsen en na herladen, en verdwijnt bij oppakken, verdringen en "Wis het bord"; doorstrepen vinkt niemand af (UI-PLACE, UI-SAVE, UI-CLEAR, UI-CROSS)', async ({ page }) => {
  await openTestPuzzle(page, LANDHUIS);
  const empty = await backgrounds(page);
  await cell(page, [1, 1]).click();
  await expect(cell(page, [1, 1])).toHaveClass(/\bcrossed\b/);
  await expectPlaced(page, []);

  await place(page, "Sophie", BANK);
  await place(page, "Sophie", [2, 2]);
  await expectPlaced(page, ["Sophie"]);
  await cell(page, [2, 2]).click();
  await expect(person(page, "Sophie")).toHaveAttribute("aria-pressed", "true");
  await expectPlaced(page, []);
  await cell(page, BANK).click();
  await place(page, "Henk", BANK);
  await expectPlaced(page, ["Henk"]);

  await page.reload();
  await expect(card(page, "Henk").locator(".person-status")).toHaveText("Rij 2, kolom 3");
  await expectPlaced(page, ["Henk"]);
  await page.getByRole("button", { name: "Wis het bord", exact: true }).click();
  await expectPlaced(page, []);
  expect(await backgrounds(page)).toEqual(empty);
});

test("UI-PLACED: op een afgevinkte kaart zijn clues af te vinken: alleen die zin is doorgehaald, de naam niet, en alle tekst houdt een contrast van minstens 4,5 : 1 (UI-TICK, UI-A11Y)", async ({ page }) => {
  await openTestPuzzle(page, LANDHUIS);
  // Lotte heeft als slachtoffer een eigen kleur voor haar rol.
  await place(page, "Sophie", BANK);
  await place(page, "Lotte", [5, 0]);
  await card(page, "Sophie").getByRole("checkbox").first().check();
  await expectPlaced(page, ["Lotte", "Sophie"]);

  for (const [name, ticked] of [["Lotte", []], ["Sophie", ["Zat op een bank."]]] as Array<[string, string[]]>) {
    const { background, texts } = await card(page, name).evaluate((item) => ({
      background: getComputedStyle(item).backgroundColor,
      texts: [...item.querySelectorAll(".person-info, .person-info *")]
        .filter((element) => [...element.childNodes].some((node) => node.nodeType === Node.TEXT_NODE && node.textContent?.trim() !== ""))
        .map((element) => {
          // Een doorhaling van een voorouder loopt door in de tekst, maar staat niet in de stijl van het element zelf.
          let struck = false;
          for (let up: Element | null = element; up !== null; up = up.parentElement) struck ||= getComputedStyle(up).textDecorationLine.includes("line-through");
          return { text: element.textContent ?? "", color: getComputedStyle(element).color, struck };
        }),
    }));
    // Naam, gegevens, rol, geslacht, status en één clue.
    expect(texts.length, name).toBe(6);
    expect(texts.filter(({ color }) => contrast(color, background) < 4.5), name).toEqual([]);
    expect(texts.filter(({ struck }) => struck).map(({ text }) => text), name).toEqual(ticked);
  }
  await card(page, "Sophie").getByRole("checkbox").first().uncheck();
  await expectPlaced(page, ["Lotte", "Sophie"]);
});

for (const forcedColors of ["none", "active"] as const) {
  test(`UI-PLACED: kies je Lotte (het slachtoffer) terwijl ze op het bord staat, dan zijn vinkje en keuze allebei te zien, met dezelfde tekening en lijst${forcedColors === "active" ? ", ook in hoog contrast" : ""} (UI-SELECT, UI-PORTRAIT, UI-A11Y)`, async ({ page }) => {
    await page.emulateMedia({ forcedColors });
    await openTestPuzzle(page, LANDHUIS);
    const before = await portrait(page, "Lotte");
    const border = (name: string) => card(page, name).evaluate((item) => Number.parseFloat(getComputedStyle(item).borderTopWidth));
    await place(page, "Lotte", [5, 0]);
    await place(page, "Sophie", BANK);
    const [placedColors, placedBorder] = [await backgrounds(page), await border("Lotte")];

    await person(page, "Lotte").click();
    await expect(person(page, "Lotte")).toHaveAttribute("aria-pressed", "true");
    await expectPlaced(page, ["Lotte", "Sophie"]);
    expect(await border("Lotte")).toBeGreaterThan(placedBorder);
    expect(await border("Sophie")).toBe(placedBorder);
    expect(await backgrounds(page)).toEqual(placedColors);
    expect(await portrait(page, "Lotte")).toEqual(before);
    const { insideFrame, onTop, check, background } = await mark(page, "Lotte");
    expect({ insideFrame, onTop }).toEqual({ insideFrame: true, onTop: true });
    expect(contrast(check, background)).toBeGreaterThanOrEqual(4.5);
  });
}
