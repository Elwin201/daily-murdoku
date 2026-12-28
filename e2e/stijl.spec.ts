import { CARD, INK, LINK, PAPER } from "../src/ui/style.js";
import { expect, target, test, type Page } from "./fixtures.js";
import { openTestPuzzle, testPuzzleUrl } from "./testpuzzels.js";

/*
 * De huisstijl van pagina, kop en dossierkaarten (story #168; spec UI-STYLE, UI-LEVEL,
 * UI-DOSSIER, UI-GLOBAL, UI-SELECT, UI-A11Y, UI-MOBILE; besluit V88): elke pagina heeft dezelfde
 * kleuren en letters, alle tekst is goed leesbaar en geen pagina scrolt horizontaal. Of de
 * fontbestanden zelf kloppen, bewijzen de specs huisstijl*.spec.ts; de graadkiezer verder
 * graadkiezer.spec.ts en de inhoud van het dossier, ook zonder globale clues, dossier.spec.ts.
 */

/** Zet de klok op een datum uit het venster, zodat de test niet van de dag van vandaag afhangt. */
async function setClockInWindow(page: Page): Promise<void> {
  const html = await (await page.request.get("/")).text();
  const data = /<script type="application\/json" id="daily-puzzles">([\s\S]*?)<\/script>/.exec(html)?.[1];
  const date = Object.keys(JSON.parse(data ?? "{}") as Record<string, unknown>)[1];
  if (date === undefined) throw new Error("de startpagina heeft geen puzzels van de dag");
  await page.clock.setFixedTime(new Date(`${date}T11:00:00Z`));
}

/** Een pagina van de site: hoe de test haar opent, en een tekst die er dan staat. */
interface SitePage {
  what: string;
  open: (page: Page) => Promise<void>;
  shows: string;
}

const PAGES: SitePage[] = [
  { what: "de startpagina met puzzel", open: async (page) => { await setClockInWindow(page); await page.goto("/"); }, shows: "Het dossier" },
  { what: "de startpagina buiten het venster", open: async (page) => { await page.clock.setFixedTime(new Date("2100-01-01T12:00:00Z")); await page.goto("/"); }, shows: "Er is nog geen puzzel voor vandaag." },
  { what: "gemiddeld/", open: async (page) => { await setClockInWindow(page); await page.goto("/gemiddeld/"); }, shows: "Het dossier" },
  { what: "de testpuzzel feest-6x6", open: async (page) => { await page.goto(testPuzzleUrl("feest-6x6")); }, shows: "Het dossier" },
  { what: "de testpuzzel landhuis-6x6", open: async (page) => { await page.goto(testPuzzleUrl("landhuis-6x6")); }, shows: "Algemeen" },
  { what: "de spelregels", open: async (page) => { await page.goto("/spelregels/"); }, shows: "Blokkerende objecten" },
];
const NO_SCRIPT: SitePage = { what: "de startpagina zonder JavaScript", open: async (page) => { await page.goto("/"); }, shows: "Zet JavaScript aan om de puzzel te spelen." };

/** `#RRGGBB` zoals de browser een kleur teruggeeft: `rgb(r, g, b)`. */
function rgb(hex: string): string {
  const value = Number.parseInt(hex.slice(1), 16);
  return `rgb(${value >> 16}, ${(value >> 8) & 255}, ${value & 255})`;
}

/** Een tekst op de pagina met zijn laagste contrast. */
interface TextContrast {
  text: string;
  where: string;
  contrast: number;
}

/**
 * UI-A11Y: het contrast van elke zichtbare tekst met haar achtergrond (WCAG). De achtergrond is
 * die van het element en zijn voorouders, over elkaar gelegd. Heeft een voorouder een verloop (de
 * arcering, UI-BLOCK) of een laag in `::before` (het dimmen, UI-DIM), dan telt elke kleur daarvan
 * mee en geldt de slechtste.
 */
function textContrasts(page: Page): Promise<TextContrast[]> {
  return page.evaluate(() => {
    type Color = [r: number, g: number, b: number, a: number];
    const colors = (css: string): Color[] =>
      [...css.matchAll(/rgba?\(([^)]*)\)/g)].map((match) => {
        const [r = 0, g = 0, b = 0, a = 1] = (match[1] ?? "").split(/[\s,/]+/).filter(Boolean).map(Number);
        return [r, g, b, a];
      });
    const over = ([r, g, b, a]: Color, under: Color): Color => [r * a + under[0] * (1 - a), g * a + under[1] * (1 - a), b * a + under[2] * (1 - a), 1];
    const luminance = (color: Color): number => {
      const [r = 0, g = 0, b = 0] = color.slice(0, 3).map((part) => {
        const value = part / 255;
        return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
      });
      return 0.2126 * r + 0.7152 * g + 0.0722 * b;
    };
    /** Elke achtergrondkleur die achter de tekst van `element` kan liggen. */
    const backgrounds = (element: Element): Color[] => {
      let found: Color[] = element.parentElement === null ? [[255, 255, 255, 1]] : backgrounds(element.parentElement);
      const style = getComputedStyle(element);
      const layer = (list: Color[]): void => {
        if (list.length > 0) found = found.flatMap((under) => list.map((color) => over(color, under)));
      };
      layer(colors(style.backgroundColor));
      layer(colors(style.backgroundImage));
      const before = getComputedStyle(element, "::before");
      if (before.content !== "none") layer(colors(before.backgroundColor));
      return found;
    };

    const out: { text: string; where: string; contrast: number }[] = [];
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    for (let node = walker.nextNode(); node !== null; node = walker.nextNode()) {
      const text = (node.textContent ?? "").trim();
      const element = node.parentElement;
      if (text === "" || element === null || element.closest(".visually-hidden") !== null || element.getClientRects().length === 0) continue;
      const [color] = colors(getComputedStyle(element).color);
      if (color === undefined) throw new Error(`geen tekstkleur bij ${text}`);
      const contrasts = backgrounds(element).map((background) => {
        const [light = 0, dark = 0] = [luminance(over(color, background)), luminance(background)].sort((a, b) => b - a);
        return (light + 0.05) / (dark + 0.05);
      });
      out.push({ text, where: `${element.tagName.toLowerCase()}.${element.className}`, contrast: Math.min(...contrasts) });
    }
    return out;
  });
}

async function expectReadable(page: Page, atLeast: number): Promise<void> {
  const found = await textContrasts(page);
  expect(found.length, "te weinig tekst gevonden").toBeGreaterThanOrEqual(atLeast);
  expect(found.filter(({ contrast }) => contrast < 4.5)).toEqual([]);
}

async function expectNoHorizontalScroll(page: Page): Promise<void> {
  const { scroll, client } = await page.evaluate(() => ({
    scroll: Math.max(document.documentElement.scrollWidth, document.body.scrollWidth),
    client: document.documentElement.clientWidth,
  }));
  expect(scroll).toBeLessThanOrEqual(client);
}

function stylePageTests({ what, open, shows }: SitePage): void {
  test(`UI-STYLE: ${what} heeft de achtergrond, tekstkleur en linkkleur van elke pagina, de kop in Fraunces en de tekst in Inter, zonder verzoek naar een andere herkomst (UI-FONTS)`, async ({ page, baseURL }) => {
    const foreign: string[] = [];
    page.on("request", (request) => {
      const url = request.url();
      if (new URL(url).origin !== new URL(baseURL ?? "").origin && !target.isToolbarRequest(url)) foreign.push(url);
    });
    await open(page);
    await expect(page.getByText(shows, { exact: true })).toBeVisible();
    await page.waitForLoadState("networkidle");
    const look = await page.evaluate(() => {
      // Niet elke pagina heeft een link in de tekst (de spelregels niet): meet een eigen link erbij.
      const probe = document.createElement("a");
      probe.href = "#";
      document.body.append(probe);
      const body = getComputedStyle(document.body);
      const heading = document.querySelector("h1");
      const links = [probe, ...document.querySelectorAll(".page-links a, .test-puzzles a")].map((link) => getComputedStyle(link).color);
      const result = {
        background: body.backgroundColor,
        color: body.color,
        links: [...new Set(links)],
        titleColor: heading === null ? "" : getComputedStyle(heading).color,
        titleFont: heading === null ? "" : getComputedStyle(heading).fontFamily,
        textFont: body.fontFamily,
      };
      probe.remove();
      return result;
    });
    expect(look).toEqual({
      background: rgb(PAPER),
      color: rgb(INK),
      links: [rgb(LINK)],
      titleColor: rgb(INK),
      titleFont: expect.stringMatching(/^"?Fraunces"?,/),
      textFont: expect.stringMatching(/^"?Inter"?,/),
    });
    expect(foreign).toEqual([]);
  });

  test(`UI-A11Y: op ${what} heeft alle tekst een contrast van minstens 4,5 : 1 met haar achtergrond (UI-STYLE)`, async ({ page }) => {
    await open(page);
    await expect(page.getByText(shows, { exact: true })).toBeVisible();
    await expectReadable(page, 5);
  });

  test(`UI-MOBILE: ${what} scrolt niet horizontaal (UI-STYLE)`, async ({ page }) => {
    await open(page);
    await expect(page.getByText(shows, { exact: true })).toBeVisible();
    await expectNoHorizontalScroll(page);
  });
}

for (const sitePage of PAGES) stylePageTests(sitePage);
test.describe("zonder JavaScript", () => {
  test.use({ javaScriptEnabled: false });
  stylePageTests(NO_SCRIPT);
});

test("UI-A11Y: ook tijdens het spel heeft alle tekst van landhuis-6x6 een contrast van minstens 4,5 : 1: een gekozen persoon, een geplaatste persoon met gedimde cellen, een afgevinkte clue en een melding", async ({ page }) => {
  await openTestPuzzle(page, "landhuis-6x6");
  const select = (name: string) => page.getByRole("button", { name, exact: true });
  await select("Sophie").click();
  await page.locator('.cell[data-row="1"][data-col="2"]').click();
  await select("Henk").click();
  await page.locator('.clue-tick[data-clue-index="0"]').first().check();
  await page.locator(".cell.blocked").first().click();
  await expect(page.getByRole("status")).toHaveText("Op dit object kan niemand staan.");
  expect((await textContrasts(page)).map(({ text }) => text)).toContain("Op dit object kan niemand staan.");
  await expectReadable(page, 40);
});

test("ALG: de contrastmeting vindt te lichte tekst, ook op een gedeeltelijk doorzichtige laag, en laat goede tekst staan", async ({ page }) => {
  await page.setContent(
    '<body style="background:#fff"><p style="color:#767676">goed</p><p style="color:#777">net niet</p><div style="background:rgba(0,0,0,.5)"><p style="color:#444">donker</p></div></body>',
  );
  const found = await textContrasts(page);
  expect(found.filter(({ contrast }) => contrast < 4.5).map(({ text }) => text)).toEqual(["net niet", "donker"]);
  expect(found.map(({ text }) => text)).toEqual(["goed", "net niet", "donker"]);
});

test("UI-SELECT: de kaart van de gekozen Tess heeft een dikkere rand dan de andere kaarten, haar knop is ingedrukt en geen kaart verspringt (UI-A11Y)", async ({ page }) => {
  await openTestPuzzle(page, "feest-6x6");
  await page.evaluate(() => document.fonts.ready.then(() => undefined));
  const cards = () =>
    page.locator(".person-card").evaluateAll((items) =>
      items.map((item) => {
        const { x, y, width, height } = item.getBoundingClientRect();
        // Ook de inhoud van de kaart blijft op haar plaats.
        const inside = [...item.querySelectorAll("*")].map((child) => child.getBoundingClientRect()).map((rect) => [rect.x, rect.y]);
        return { name: item.getAttribute("data-person"), border: getComputedStyle(item).borderTopWidth, box: [x + window.scrollX, y + window.scrollY, width, height], inside };
      }),
    );
  const scrolled = () => page.evaluate(() => window.scrollY);
  const tess = page.getByRole("button", { name: "Tess", exact: true });
  await tess.scrollIntoViewIfNeeded();
  const [before, scrollBefore] = [await cards(), await scrolled()];
  expect(new Set(before.map(({ border }) => border)).size).toBe(1);

  await tess.click();
  await expect(tess).toHaveAttribute("aria-pressed", "true");
  const after = await cards();
  expect(await scrolled()).toBe(scrollBefore);
  expect(after.map(({ box, inside }) => ({ box, inside }))).toEqual(before.map(({ box, inside }) => ({ box, inside })));
  for (const [index, { name, border }] of after.entries()) {
    const old = before[index]?.border ?? "";
    if (name === "Tess") expect(Number.parseFloat(border)).toBeGreaterThan(Number.parseFloat(old));
    else expect(border, String(name)).toBe(old);
  }

  await tess.click();
  await expect(tess).toHaveAttribute("aria-pressed", "false");
  expect(await cards()).toEqual(before);
});

test('UI-GLOBAL: de globale clues van landhuis-6x6 staan op een eigen kaart onder de kop "Algemeen", in de stijl van de kaarten van de personen en even breed als het dossier (UI-DOSSIER)', async ({ page }) => {
  await openTestPuzzle(page, "landhuis-6x6");
  const card = page.locator(".global-clues");
  await expect(card.getByRole("heading", { level: 3, name: "Algemeen", exact: true })).toBeVisible();
  const look = (selector: string) =>
    page.locator(selector).first().evaluate((element) => {
      const { backgroundColor, borderTopStyle, borderTopWidth, borderTopColor, borderTopLeftRadius } = getComputedStyle(element);
      return { backgroundColor, borderTopStyle, borderTopWidth, borderTopColor, borderTopLeftRadius };
    });
  expect(await look(".global-clues")).toEqual(await look(".person-card"));
  expect((await look(".global-clues")).backgroundColor).toBe(rgb(CARD));
  const [block, list] = await Promise.all([card.boundingBox(), page.locator(".person-cards").boundingBox()]);
  expect(block?.width).toBeCloseTo(list?.width ?? 0, 0);
});

test("UI-DOSSIER: elke kaart van landhuis-6x6 toont naam, rol, geslacht, status en clues, in de volgorde van de puzzel", async ({ page }) => {
  const puzzle = await openTestPuzzle(page, "landhuis-6x6");
  const cards = page.locator(".person-card");
  await expect(cards.getByRole("heading", { level: 3 })).toHaveText(puzzle.persons.map(({ name }) => name));
  for (const [index, person] of puzzle.persons.entries()) {
    const card = cards.nth(index);
    await expect(card.getByText(person.role === "victim" ? "Slachtoffer" : "Verdachte", { exact: true })).toBeVisible();
    await expect(card.getByText(person.gender === "m" ? "man" : "vrouw", { exact: true })).toBeVisible();
    await expect(card.getByText("Nog niet geplaatst", { exact: true })).toBeVisible();
    await expect(card.getByRole("checkbox")).toHaveCount(person.clues.length);
  }
});

test("UI-TICK: een afvinkvakje toont ook zonder kleur of het aan staat: aangevinkt staat er een vinkje in en is de zin doorgehaald (UI-A11Y)", async ({ page }) => {
  await openTestPuzzle(page, "feest-6x6");
  const tick = page.getByRole("checkbox", { name: "Zat op een kruk.", exact: true });
  const mark = () => tick.evaluate((element) => getComputedStyle(element, "::before").content);
  expect(await mark()).toBe("none");
  await tick.check();
  expect(await mark()).not.toBe("none");
  const text = page.getByText("Zat op een kruk.", { exact: true });
  expect(await text.evaluate((element) => getComputedStyle(element).textDecorationLine)).toBe("line-through");
});

test("ALG: het klikvlak van elke clue van landhuis-6x6 is minstens 30 pixels hoog en sluit aan op dat van de volgende clue, en een klik op de rand ervan vinkt die clue af", async ({ page }) => {
  await openTestPuzzle(page, "landhuis-6x6");
  await page.evaluate(() => document.fonts.ready.then(() => undefined));
  const lists = await page.locator(".clues").evaluateAll((items) =>
    items.map((list) =>
      [...list.querySelectorAll("label")].map((label) => {
        const { top, bottom, height } = label.getBoundingClientRect();
        return { text: label.textContent, top, bottom, height };
      }),
    ),
  );
  expect(Math.max(...lists.map((labels) => labels.length)), "geen kaart met twee clues").toBeGreaterThan(1);
  for (const labels of lists) {
    for (const [index, { text, top, height }] of labels.entries()) {
      expect(height, String(text)).toBeGreaterThanOrEqual(30);
      const previous = labels[index - 1];
      if (previous !== undefined) expect(top, String(text)).toBeCloseTo(previous.bottom, 1);
    }
  }

  // Een klik een pixel binnen de boven- en de onderrand raakt de clue zelf.
  const label = page.locator(".clues label").first();
  const tick = label.getByRole("checkbox");
  const height = (await label.boundingBox())?.height ?? 0;
  await label.click({ position: { x: 60, y: 1 } });
  await expect(tick).toBeChecked();
  await label.click({ position: { x: 60, y: height - 1 } });
  await expect(tick).not.toBeChecked();
});

for (const width of [390, 900, 1280]) {
  test.describe(`op ${width} CSS-pixels breed`, () => {
    test.use({ viewport: { width, height: 844 } });

    test(`UI-LEVEL: op ${width} CSS-pixels staan sitenaam en graadkiezer op één regel boven de kop, zonder overlap (UI-DAILY)`, async ({ page }) => {
      await setClockInWindow(page);
      await page.goto("/");
      await page.evaluate(() => document.fonts.ready.then(() => undefined));
      const [name, nav, heading] = await Promise.all([
        page.getByText("Daily Murdoku", { exact: true }).boundingBox(),
        page.getByRole("navigation", { name: "Graad", exact: true }).boundingBox(),
        page.getByRole("heading", { level: 1 }).boundingBox(),
      ]);
      if (name === null || nav === null || heading === null) throw new Error("geen sitenaam, graadkiezer of kop");
      expect(nav.x).toBeGreaterThanOrEqual(name.x + name.width);
      expect(name.y).toBeGreaterThanOrEqual(nav.y);
      expect(name.y + name.height).toBeLessThanOrEqual(nav.y + nav.height);
      expect(heading.y).toBeGreaterThanOrEqual(nav.y + nav.height);
      expect(nav.x + nav.width).toBeLessThanOrEqual(width);
    });

    test(`UI-MOBILE: op ${width} CSS-pixels is elke cel van feest-6x6 minstens 44 × 44 en scrolt de pagina niet horizontaal`, async ({ page }) => {
      await openTestPuzzle(page, "feest-6x6");
      const cells = await page.locator(".board .cell").evaluateAll((buttons) => buttons.map((button) => button.getBoundingClientRect()).map((rect) => Math.min(rect.width, rect.height)));
      expect(cells).toHaveLength(36);
      expect(Math.min(...cells)).toBeGreaterThanOrEqual(44);
      await expectNoHorizontalScroll(page);
    });
  });
}
