import type { Cell } from "../src/model/puzzle.js";
import { expect, test, type Page } from "./fixtures.js";
import { golden, openTestPuzzle } from "./testpuzzels.js";
import { readFileSync } from "node:fs";

/*
 * Aanvulling op e2e/geplaatst-afvinken.spec.ts voor story #202 (spec UI-PLACED, UI-A11Y, besluit
 * V89): het contrast van elke tekst op elke afgevinkte kaart tegelijk, ook die van een kaart die
 * ook gekozen is, van het slachtoffer en van elke doorgehaalde clue; en dat zo'n kaart door
 * plaatsen, kiezen en afvinken van clues niet één pixel van maat of plaats verandert.
 * In landhuis-6x6 is Lotte het slachtoffer.
 */
const LANDHUIS = "landhuis-6x6";

function solutionOf(name: string): Record<string, Cell> {
  const text = readFileSync(new URL(`../src/fixtures/golden/${name}.solution.json`, import.meta.url), "utf8");
  return (JSON.parse(text) as { placements: Record<string, Cell> }).placements;
}

function person(page: Page, name: string) {
  return page.getByRole("button", { name, exact: true });
}

function cell(page: Page, [row, col]: Cell) {
  return page.locator(`.cell[data-row="${row}"][data-col="${col}"]`);
}

/**
 * De plaats en maat van elke kaart en van alles erop, behalve het vinkje, op het document (met de scrollstand erbij). Op honderdste
 * pixels afgerond: de browser rekent de scrollstand na het afvinken met een afwijking van ongeveer 0,0001 pixel, en dat is geen verschuiving.
 */
function boxes(page: Page) {
  return page.locator(".person-card").evaluateAll((cards) =>
    cards.map((item) =>
      [item, ...item.querySelectorAll("*:not(.placed-mark)")].map((element) => {
        const { x, y, width, height } = element.getBoundingClientRect();
        return [x + window.scrollX, y + window.scrollY, width, height].map((value) => Math.round((value ?? 0) * 100) / 100);
      }),
    ),
  );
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

interface Seen {
  card: string;
  text: string;
  color: string;
  /** De kleur waartegen de tekst staat: de eerste ondoorzichtige achtergrond boven het element. */
  backdrop: string;
  /** Het product van de ondoorzichtigheid van het element en zijn voorouders: 1 als niets doorschijnt. */
  opacity: number;
  struck: boolean;
}

/** Elke tekst op elke kaart, met de kleur van de tekst en van wat erachter ligt. */
function texts(page: Page): Promise<Seen[]> {
  return page.locator(".person-card").evaluateAll((cards) =>
    cards.flatMap((item) =>
      [...item.querySelectorAll("*")]
        .filter((element) => [...element.childNodes].some((node) => node.nodeType === Node.TEXT_NODE && node.textContent?.trim() !== ""))
        .map((element) => {
          let opacity = 1;
          let struck = false;
          let backdrop = "";
          for (let up: Element | null = element; up !== null; up = up.parentElement) {
            const style = getComputedStyle(up);
            opacity *= Number.parseFloat(style.opacity);
            struck ||= style.textDecorationLine.includes("line-through");
            if (backdrop === "" && style.backgroundColor !== "rgba(0, 0, 0, 0)" && style.backgroundColor !== "transparent") backdrop = style.backgroundColor;
          }
          return { card: item.getAttribute("data-person") ?? "", text: element.textContent ?? "", color: getComputedStyle(element).color, backdrop, opacity, struck };
        }),
    ),
  );
}

test("UI-PLACED: met alle zes personen op het bord, elke clue afgevinkt en Lotte gekozen heeft elke tekst op elke kaart een contrast van minstens 4,5 : 1, en geen kaart verandert van plaats of maat (UI-A11Y)", async ({ page }) => {
  await openTestPuzzle(page, LANDHUIS);
  await page.evaluate(() => document.fonts.ready.then(() => undefined));
  const before = await boxes(page);
  const unplaced = new Set((await texts(page)).map(({ backdrop }) => backdrop));
  expect(unplaced.size).toBe(1);

  const placements = solutionOf(LANDHUIS);
  for (const name of golden(LANDHUIS).persons.map((item) => item.name)) {
    await person(page, name).click();
    await cell(page, placements[name] as Cell).click();
  }
  await expect(page.locator(".placed-mark")).toHaveCount(6);
  expect(await boxes(page)).toEqual(before);

  // Alle clues van alle kaarten aan: doorgehaald en in gedempte inkt.
  const boxesOfCheckboxes = page.locator(".person-card").getByRole("checkbox");
  const total = await boxesOfCheckboxes.count();
  expect(total).toBeGreaterThanOrEqual(6);
  for (let index = 0; index < total; index++) await boxesOfCheckboxes.nth(index).check();
  expect(await boxes(page)).toEqual(before);

  // Lotte (het slachtoffer, met de rode rol) kiezen terwijl ze op het bord staat.
  await person(page, "Lotte").click();
  await expect(person(page, "Lotte")).toHaveAttribute("aria-pressed", "true");
  expect(await boxes(page)).toEqual(before);

  const seen = await texts(page);
  const struck = seen.filter(({ struck: line }) => line);
  // Elke clue is doorgehaald; de namen, de rol, het geslacht en de status niet.
  expect(struck.length).toBe(total);
  expect(new Set(seen.map(({ card }) => card)).size).toBe(6);
  expect(new Set(seen.map(({ backdrop }) => backdrop)).size, "elke tekst staat op dezelfde kaartkleur").toBe(1);
  expect(seen.filter(({ backdrop }) => unplaced.has(backdrop))).toEqual([]);
  expect(seen.filter(({ opacity }) => opacity !== 1).map(({ card, text }) => `${card}: ${text}`), "niets schijnt door").toEqual([]);
  const low = seen.filter(({ color, backdrop }) => contrast(color, backdrop) < 4.5).map(({ card, text, color, backdrop }) => `${card}: ${text} ${color} op ${backdrop}`);
  expect(low).toEqual([]);
  // Het rood van "Slachtoffer" is er echt (een eigen kleur) en haalt het contrast ook.
  const role = seen.find(({ card, text }) => card === "Lotte" && text === "Slachtoffer");
  expect(role?.color).not.toBe(seen.find(({ card, text }) => card === "Sophie" && text === "Verdachte")?.color);
});
