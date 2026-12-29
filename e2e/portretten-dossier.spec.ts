import type { Cell } from "../src/model/puzzle.js";
import { renderPortraits } from "../src/ui/portrait.js";
import { LINK } from "../src/ui/style.js";
import { expect, test, type Page } from "./fixtures.js";
import { openTestPuzzle } from "./testpuzzels.js";

/*
 * De portretten in het dossier in een echte browser (spec §9.3: UI-DOSSIER, UI-PORTRAIT; story
 * #170). De unit-tests in src/ui/dossier.test.ts lezen de HTML; deze tests kijken wat de speler
 * ziet en bedient. Ze draaien in de twee viewports van UI-MOBILE, in CI tegen een lokaal
 * geserveerde preview-build (besluit V82).
 */
const FEEST = "feest-6x6";
const LANDHUIS = "landhuis-6x6";
/** De oplossing van feest-6x6 (src/fixtures/golden/feest-6x6.solution.json). */
const FEEST_SOLUTION: Record<string, Cell> = { Koen: [0, 3], Femke: [1, 1], Tess: [2, 5], Eva: [3, 0], Ruben: [4, 4], Joost: [5, 2] };

/** De knop van een persoon in het dossier (UI-SELECT): zijn portret. */
function person(page: Page, name: string) {
  return page.getByRole("button", { name, exact: true });
}

function card(page: Page, name: string) {
  return page.locator(".person-card").filter({ has: page.getByRole("heading", { level: 3, name, exact: true }) });
}

/** Kiest een persoon en zet hem op een cel. */
async function place(page: Page, name: string, [row, col]: Cell): Promise<void> {
  await person(page, name).click();
  await page.getByRole("button", { name: new RegExp(`^Rij ${row + 1}, kolom ${col + 1},`) }).click();
}

/** De tekening op elke kaart, zoals ze in de pagina staat, op naam. */
async function shownPortraits(page: Page): Promise<Record<string, string>> {
  return page
    .locator(".person-card")
    .evaluateAll((cards) => Object.fromEntries(cards.map((item) => [item.getAttribute("data-person") ?? "", item.querySelector(".person-select svg")?.outerHTML ?? ""])));
}

/** `#RRGGBB` zoals de browser een kleur teruggeeft: `rgb(r, g, b)`. */
function rgb(hex: string): string {
  const value = Number.parseInt(hex.slice(1), 16);
  return `rgb(${value >> 16}, ${(value >> 8) & 255}, ${value & 255})`;
}

for (const name of [FEEST, LANDHUIS]) {
  test(`UI-DOSSIER: elke kaart van ${name} toont het portret van de persoon, zonder badge met letters, met naam, rol en geslacht in tekst (UI-PORTRAIT, UI-CHIP)`, async ({ page }) => {
    const puzzle = await openTestPuzzle(page, name);
    await expect(page.locator(".person-card")).toHaveCount(6);
    for (const { name: who, role, gender } of puzzle.persons) {
      const portrait = person(page, who).locator("svg");
      await expect(portrait).toHaveCount(1);
      await expect(portrait).toBeVisible();
      // De tekening vult haar lijst: een strook leeg vlak zou bij een losse lijst zichtbaar zijn.
      const empty = await portrait.evaluate((svg) => {
        const [inner, frame] = [svg.getBoundingClientRect(), (svg.parentElement as HTMLElement).getBoundingClientRect()];
        const border = Number.parseFloat(getComputedStyle(svg.parentElement as HTMLElement).borderTopWidth);
        return Math.abs(frame.width - 2 * border - inner.width) + Math.abs(frame.height - 2 * border - inner.height);
      });
      expect(empty, who).toBeLessThan(0.1);
      // Geen letters bij het portret: "Lo" en "Lu" staan op geen enkele kaart van landhuis-6x6.
      await expect(person(page, who)).toHaveText("");
      await expect(card(page, who).locator(".chip")).toHaveCount(0);
      for (const text of [who, role === "victim" ? "Slachtoffer" : "Verdachte", gender === "m" ? "man" : "vrouw"]) {
        await expect(card(page, who).getByText(text, { exact: true }), `${who}: ${text}`).toBeVisible();
      }
    }
    // De browser tekent wat de tekencode voor alle personen van de puzzel kiest.
    const drawings = await page.evaluate((svgs) => {
      const holder = document.createElement("div");
      return svgs.map((svg) => {
        holder.innerHTML = svg;
        return holder.innerHTML;
      });
    }, renderPortraits(puzzle.persons));
    expect(Object.values(await shownPortraits(page))).toEqual(drawings);
    expect(new Set(drawings).size).toBe(6);
  });
}

for (const key of ["Enter", "Space"]) {
  test(`UI-SELECT: met Tab naar het portret van Tess en ${key} kiest haar; de knop heet precies "Tess", is minstens 44 × 44 pixels en toont de focus (UI-PORTRAIT, UI-KEYS, UI-A11Y)`, async ({ page }) => {
    await openTestPuzzle(page, FEEST);
    const tess = person(page, "Tess");
    const isFocused = () => tess.evaluate((element) => element === document.activeElement);
    for (let presses = 0; presses < 60 && !(await isFocused()); presses++) await page.keyboard.press("Tab");
    await expect(tess).toBeFocused();
    await expect(tess).toHaveAccessibleName("Tess");
    await expect(tess).toHaveAccessibleDescription("");

    // De focusrand staat om het hele portret en valt nergens achter weg.
    const focus = await tess.evaluate((element) => {
      const { outlineStyle, outlineWidth, outlineOffset } = getComputedStyle(element);
      const [button, item] = [element.getBoundingClientRect(), (element.closest(".person-card") as HTMLElement).getBoundingClientRect()];
      return { outlineStyle, reach: Number.parseFloat(outlineWidth) + Number.parseFloat(outlineOffset), room: Math.min(button.left - item.left, button.top - item.top), width: button.width, height: button.height };
    });
    expect(focus.outlineStyle).toBe("solid");
    expect(focus.reach).toBeGreaterThanOrEqual(2);
    expect(focus.room, "de focusrand past binnen de kaart").toBeGreaterThanOrEqual(focus.reach);
    expect(focus.width).toBeGreaterThanOrEqual(44);
    expect(focus.height).toBeGreaterThanOrEqual(44);

    await page.keyboard.press(key);
    await expect(tess).toHaveAttribute("aria-pressed", "true");
    await expect(page.locator('[aria-pressed="true"]')).toHaveCount(1);
    await expect(tess).toBeFocused();
    await page.keyboard.press(key);
    await expect(page.locator('[aria-pressed="true"]')).toHaveCount(0);
  });
}

test('UI-PORTRAIT: alleen het portret van Eva heeft een lijst in de kleur van het slachtoffer, ook als ze gekozen is, en op haar kaart staat "Slachtoffer"', async ({ page }) => {
  await openTestPuzzle(page, FEEST);
  const frames = () =>
    page.locator(".person-card").evaluateAll((cards) =>
      cards.map((item) => {
        const { borderTopColor, borderRightColor, borderBottomColor, borderLeftColor, borderTopStyle, borderTopWidth } = getComputedStyle(item.querySelector(".portrait-frame") as HTMLElement);
        const colors = [...new Set([borderTopColor, borderRightColor, borderBottomColor, borderLeftColor])].join(" ");
        return { name: item.getAttribute("data-person"), colors, drawn: borderTopStyle === "solid" && Number.parseFloat(borderTopWidth) >= 1 };
      }),
    );
  const victimsOf = (found: Awaited<ReturnType<typeof frames>>) => found.filter(({ colors }) => colors === rgb(LINK)).map(({ name }) => name);
  const before = await frames();
  expect(before.every(({ drawn }) => drawn)).toBe(true);
  expect(victimsOf(before)).toEqual(["Eva"]);
  await expect(card(page, "Eva").getByText("Slachtoffer", { exact: true })).toBeVisible();
  await expect(page.getByText("Slachtoffer", { exact: true })).toHaveCount(1);

  for (const name of ["Eva", "Tess"]) {
    await person(page, name).click();
    await expect(person(page, name)).toHaveAttribute("aria-pressed", "true");
    expect(await frames(), `met ${name} gekozen`).toEqual(before);
  }
});

test("UI-PORTRAIT: na het plaatsen van Ruben en na herladen zijn alle zes portretten gelijk, en over portretten staat er niets in de opslag (UI-SAVE)", async ({ page }) => {
  await openTestPuzzle(page, FEEST);
  const before = await shownPortraits(page);
  expect(Object.values(before).filter((svg) => svg.startsWith("<svg"))).toHaveLength(6);
  await place(page, "Ruben", [4, 4]);
  await expect(card(page, "Ruben").locator(".person-status")).toHaveText("Rij 5, kolom 5");
  expect(await shownPortraits(page), "na het plaatsen").toEqual(before);

  await page.reload();
  await expect(card(page, "Ruben").locator(".person-status")).toHaveText("Rij 5, kolom 5");
  expect(await shownPortraits(page), "na herladen").toEqual(before);

  // Eén sleutel, met alleen de velden van de voortgang (UI-SAVE).
  const stored = await page.evaluate(() => ({ local: { ...localStorage }, session: { ...sessionStorage }, cookie: document.cookie }));
  expect(Object.keys(stored.local)).toEqual([`murdoku-voortgang:${FEEST}`]);
  expect(Object.keys(JSON.parse(stored.local[`murdoku-voortgang:${FEEST}`] ?? "{}")).sort()).toEqual(["crossed", "fingerprint", "notes", "placements", "solved", "ticked", "version"]);
  expect({ session: stored.session, cookie: stored.cookie }).toEqual({ session: {}, cookie: "" });
});

test("UI-LOCK: op een vergrendeld bord kiest een klik op een portret niemand (UI-SELECT)", async ({ page }) => {
  await openTestPuzzle(page, FEEST);
  for (const [name, at] of Object.entries(FEEST_SOLUTION)) await place(page, name, at);
  await page.getByRole("button", { name: "Controleer oplossing", exact: true }).click();
  await expect(page.getByRole("status")).toHaveText(/^Opgelost\. /);
  for (const name of Object.keys(FEEST_SOLUTION)) {
    await person(page, name).locator("svg").click();
    await expect(page.locator('[aria-pressed="true"]'), name).toHaveCount(0);
  }
  await expect(page.getByRole("status")).toHaveText(/^Opgelost\. /);
});

// 1120 is ongeveer de smalste breedte met twee kaarten naast elkaar: daar is een kaart het smalst.
for (const width of [390, 900, 1120, 1280]) {
  test(`UI-MOBILE: op ${width} pixels breed scrolt de pagina niet horizontaal en staan naam, gegevens en status van elke persoon op één regel, geplaatst en niet geplaatst (UI-DOSSIER)`, async ({ page }) => {
    await page.setViewportSize({ width, height: 844 });
    for (const [name, placed] of [[FEEST, FEEST_SOLUTION], [LANDHUIS, { Henk: [0, 5], Sophie: [1, 2] }]] as Array<[string, Record<string, Cell>]>) {
      await openTestPuzzle(page, name);
      await page.evaluate(() => document.fonts.ready.then(() => undefined));
      const check = async (when: string): Promise<void> => {
        const { scrollWidth, clientWidth, wrapped } = await page.evaluate(() => ({
          scrollWidth: document.documentElement.scrollWidth,
          clientWidth: document.documentElement.clientWidth,
          wrapped: [...document.querySelectorAll(".person-name, .person-meta, .person-status")]
            .filter((element) => Math.round(element.getBoundingClientRect().height / Number.parseFloat(getComputedStyle(element).lineHeight)) !== 1)
            .map((element) => element.textContent),
        }));
        expect(scrollWidth, `${name}, ${when}`).toBeLessThanOrEqual(clientWidth);
        expect(wrapped, `${name}, ${when}`).toEqual([]);
      };
      await check("niemand op het bord");
      for (const [who, at] of Object.entries(placed)) await place(page, who, at);
      await expect(page.locator(".person-status").filter({ hasText: /^Rij \d, kolom \d$/ })).toHaveCount(Object.keys(placed).length);
      await check("met personen op het bord");
    }
  });
}
