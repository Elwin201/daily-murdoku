import type { Cell } from "../src/model/puzzle.js";
import { expect, test, type Page } from "./fixtures.js";
import { openTestPuzzle, testSeedUrl } from "./testpuzzels.js";

/*
 * UI-MARK (story #166, besluit V87), aanvulling op hint-markering.spec.ts: een hele reeks hints tot "Opgelost." met bij elke hint de
 * eigenschappen van de markering, een onderbreking tussen twee klikken, een andere schermbreedte terwijl de markering staat, en de
 * hint op de puzzels van de dag (makkelijk en gemiddeld) en op een gemiddelde testpuzzel.
 */

const HINT = "Geef een hint";
const LEGEND = ["Hier kan niemand staan", "Muur tussen kamers", "Rij of kolom al bezet"];
const MARKED = ".board .cell.marked";

const button = (page: Page, name: string) => page.getByRole("button", { name, exact: true });
const cell = (page: Page, [row, col]: Cell) => page.locator(`.cell[data-row="${row}"][data-col="${col}"]`);
const status = (page: Page) => page.getByRole("status");

interface Shown {
  message: string;
  /** De gemarkeerde cellen als "r,c", in leesvolgorde, met hun toegankelijke naam. */
  marked: Array<{ key: string; name: string }>;
  legend: string[];
}

async function shown(page: Page): Promise<Shown> {
  const message = (await status(page).textContent()) ?? "";
  const marked = await page.locator(MARKED).evaluateAll((cells) => cells.map((element) => ({ key: `${(element as HTMLElement).dataset.row},${(element as HTMLElement).dataset.col}`, name: element.getAttribute("aria-label") ?? "" })));
  return { message, marked, legend: await page.locator(".legend li").allTextContents() };
}

/** De vakken in een lijst van UI-HINT: "rij 1, kolom 2, 3 en 5; rij 4, kolom 6". */
function listed(list: string): string[] {
  return list.split("; ").flatMap((part) => {
    const [, row = "", columns = ""] = /^rij (\d+), kolom (.+)$/.exec(part) ?? [];
    return columns.split(/, | en /).map((column) => `${Number(row) - 1},${Number(column) - 1}`);
  });
}

/** Wat de markering bij de hint in `now` moet zijn, uit de tekst van de melding; geeft de soort hint terug. */
function expectMarkFor({ message, marked, legend }: Shown, where: string): "narrow" | "place" | "none" {
  const narrow = /kan (\S+) nog op (\d+) vakken staan\. (Dat zijn|Deze vakken vallen af): (.*)\.$/.exec(message);
  const place = /weet je waar (\S+) stond\. \S+ stond op Rij (\d+), kolom (\d+)\.$/.exec(message);
  const keys = marked.map(({ key }) => key);
  // Wat gemarkeerd is, is nooit een vak waar niemand kan staan, een gedimd vak of een doorgestreept vak (UI-HINT, "Bordstand").
  for (const { name } of marked) expect(name, where).not.toMatch(/hier kan niemand staan|rij of kolom bezet|doorgestreept/);
  if (narrow !== null) {
    const [, person = "", count = "", form, list = ""] = narrow;
    expect(keys, where).toHaveLength(Number(count));
    expect(legend, where).toEqual([...LEGEND, `Hier kan ${person} nog staan`]);
    for (const { name } of marked) expect(name, where).toMatch(new RegExp(`, hier kan ${person} nog staan$`));
    if (form === "Dat zijn") expect(keys, where).toEqual(listed(list));
    else expect(keys.filter((key) => listed(list).includes(key)), where).toEqual([]);
    return "narrow";
  }
  if (place !== null) {
    const [, person = "", row = "", col = ""] = place;
    expect(keys, where).toEqual([`${Number(row) - 1},${Number(col) - 1}`]);
    expect(legend, where).toEqual([...LEGEND, `Hier kan ${person} nog staan`]);
    expect(marked[0]?.name, where).toMatch(new RegExp(`^Rij ${row}, kolom ${col}, .*hier kan ${person} nog staan$`));
    return "place";
  }
  expect(keys, where).toEqual([]);
  expect(legend, where).toEqual(LEGEND);
  return "none";
}

/** Klikt op de hint-knop en wacht tot de statusregio een andere melding toont dan `before`. */
async function askNew(page: Page, before: string): Promise<Shown> {
  await button(page, HINT).click();
  await expect(status(page)).toHaveText(/^(Hint: |Er is geen nieuwe hint)/);
  if (before !== "") await expect(status(page)).not.toHaveText(before);
  return shown(page);
}

/** Volgt hints zonder iets te weten van de oplossing: bij een plaatshint op niveau 3 zet de speler de persoon op de genoemde cel. */
async function followHints(page: Page, limit: number): Promise<{ narrow: number; place: number; none: number }> {
  const count = { narrow: 0, place: 0, none: 0 };
  let message = "";
  for (let click = 0; click < limit; click++) {
    const now = await askNew(page, message);
    message = now.message;
    const kind = expectMarkFor(now, `${click + 1}e klik: ${message}`);
    count[kind]++;
    const place = /weet je waar (\S+) stond\. \S+ stond op Rij (\d+), kolom (\d+)\.$/.exec(message);
    if (place !== null) {
      await button(page, place[1] as string).click();
      await cell(page, [Number(place[2]) - 1, Number(place[3]) - 1]).click();
      message = "";
    }
    if (/iedereen staat goed/.test(message)) break;
  }
  return count;
}

test("UI-MARK: een speler die op feest-6x6 elke plaatshint volgt, ziet bij elke hint de markering van de melding, en na \"Controleer oplossing\" is het bord opgelost zonder markering en doet de hint-knop niets meer (UI-HINT, UI-LOCK, UI-MESSAGE)", async ({ page }) => {
  await openTestPuzzle(page, "feest-6x6");
  const count = await followHints(page, 60);
  expect(count.narrow).toBeGreaterThan(2);
  expect(count.place).toBeGreaterThan(4);
  await expect(status(page)).toHaveText(/ iedereen staat goed\. Klik op "Controleer oplossing"\.$/);
  expect(await shown(page)).toMatchObject({ marked: [], legend: LEGEND });
  await button(page, "Controleer oplossing").click();
  await expect(status(page)).toHaveText(/^Opgelost\./);
  expect(await shown(page)).toMatchObject({ marked: [], legend: LEGEND });
  const solved = await shown(page);
  await button(page, HINT).click();
  expect(await shown(page)).toEqual(solved);
  await page.reload();
  await expect(status(page)).toHaveText(/^Opgelost\./);
  expect(await shown(page)).toMatchObject({ marked: [], legend: LEGEND });
});

test("UI-MARK: een onderbreking die het bord niet verandert (kiezen, de controle, een blokkerend object) haalt de markering weg, en de volgende klik brengt hem op hetzelfde niveau terug; een staphint gaat daarna naar de volgende hint (UI-HINT, Niveaus, UI-MESSAGE)", async ({ page }) => {
  await openTestPuzzle(page, "landhuis-6x6");
  await button(page, HINT).click();
  await button(page, HINT).click();
  await expect(status(page)).toHaveText(/ Lucas stond in rij 5\.$/);
  const interruptions: Array<[string, () => Promise<void>]> = [
    ["een blokkerend object", () => cell(page, [0, 4]).click()],
    ["Controleer oplossing", () => button(page, "Controleer oplossing").click()],
    ["kiezen", () => button(page, "Henk").click()],
  ];
  for (const [what, interrupt] of interruptions) {
    await interrupt();
    expect(await shown(page), what).toMatchObject({ marked: [], legend: LEGEND });
    await button(page, HINT).click();
    await expect(status(page), what).toHaveText(/ Lucas stond op Rij 5, kolom 2\.$/);
    const now = await shown(page);
    expect(now.marked.map(({ key }) => key), what).toEqual(["4,1"]);
    expect(now.legend, what).toEqual([...LEGEND, "Hier kan Lucas nog staan"]);
  }

  await openTestPuzzle(page, "feest-6x6");
  await button(page, HINT).click();
  await button(page, HINT).click();
  await expect(page.locator(MARKED)).toHaveCount(2);
  const before = (await status(page).textContent()) ?? "";
  await button(page, "Femke").click();
  await expect(page.locator(MARKED)).toHaveCount(0);
  await button(page, HINT).click();
  await expect(status(page)).not.toHaveText(before);
  expect(await shown(page)).toMatchObject({ marked: [], legend: LEGEND });
  await expect(status(page)).toHaveText(/kan Joost nog op 2 vakken staan\.$/);
});

test("UI-MARK: wisselt de schermbreedte terwijl een hint gemarkeerd is, dan blijven dezelfde cellen en de melding staan, elk teken ligt binnen zijn eigen cel, en de pagina scrolt niet horizontaal (UI-MOBILE, UI-VIEW)", async ({ page }) => {
  await openTestPuzzle(page, "feest-6x6");
  await button(page, HINT).click();
  await button(page, HINT).click();
  const start = await shown(page);
  expect(start.marked.map(({ key }) => key)).toEqual(["0,1", "1,1"]);
  const width = page.viewportSize()?.width ?? 0;
  for (const size of width < 900 ? [1280, 390, 1024] : [390, 1280, 600]) {
    await page.setViewportSize({ width: size, height: 844 });
    expect(await shown(page), `${size} pixels`).toEqual(start);
    expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth), `${size} pixels`).toBeLessThanOrEqual(0);
    for (const key of start.marked.map((item) => item.key)) {
      const [row, col] = key.split(",").map(Number) as [number, number];
      const inside = await cell(page, [row, col]).evaluate((element) => {
        const outer = element.getBoundingClientRect();
        // Per beeld staat een tekening; alleen die van het beeld op deze breedte heeft een maat.
        const sign = [...element.querySelectorAll(".mark path.mark-cell")].map((path) => path.getBoundingClientRect()).find((box) => box.width > 0);
        if (sign === undefined) return false;
        return sign.width > 0 && sign.height > 0 && sign.left >= outer.left - 1 && sign.right <= outer.right + 1 && sign.top >= outer.top - 1 && sign.bottom <= outer.bottom + 1;
      });
      expect(inside, `${size} pixels, cel ${key}`).toBe(true);
    }
  }
});

for (const [name, open] of [
  ["de makkelijke puzzel van de dag", (page: Page) => page.goto("/")],
  ["de gemiddelde puzzel van de dag", (page: Page) => page.goto("/gemiddeld/")],
  ["de gemiddelde testpuzzel preview:gemiddeld:1", (page: Page) => page.goto(testSeedUrl("preview:gemiddeld:1"))],
] as const) {
  test(`UI-MARK: bij ${name} (zonder de oplossing te kennen, hints achter elkaar op een leeg bord) horen de gemarkeerde cellen bij de melding; er is minstens één gemarkeerde hint (UI-DAILY, UI-HINT, D-6)`, async ({ page }) => {
    await open(page);
    // Zonder plaatsen: staphints lopen door tot een plaatshint, die op niveau 3 blijft staan.
    const seen = { narrow: 0, place: 0, none: 0 };
    let message = "";
    for (let click = 0; click < 14 && seen.place === 0; click++) {
      const now = await askNew(page, message);
      message = now.message;
      seen[expectMarkFor(now, `${click + 1}e klik: ${message}`)]++;
    }
    expect(seen.narrow + seen.place, JSON.stringify(seen)).toBeGreaterThan(0);
    // Wat de melding ook was, een stap die haar vervangt haalt de markering weg.
    await button(page, "Wis het bord").click();
    expect(await shown(page)).toMatchObject({ marked: [], legend: LEGEND });
  });
}
