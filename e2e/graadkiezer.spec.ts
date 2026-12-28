import type { Server } from "node:http";
import type { AddressInfo } from "node:net";
import { fileURLToPath } from "node:url";
import { createLocalServer } from "../src/local-server.js";
import { expect, test, type Page } from "./fixtures.js";
import { testPuzzleUrl, testSeedUrl } from "./testpuzzels.js";

/*
 * De graadkiezer (story #148; spec UI-LEVEL, UI-DAILY, UI-BUILD, UI-KEYS, UI-A11Y, UI-MOBILE;
 * besluit V86), op de echte gebouwde site: de navigatie "Graad" op de startpagina en op
 * gemiddeld/. Dat de build hem op geen andere pagina zet, bewijst src/site-graadkiezer.test.ts
 * voor alle pagina's; hier staat een steekproef in de browser.
 */

/** Een pagina met de graadkiezer: haar pad, haar eigen graad en de andere. */
interface LevelPage {
  what: string;
  path: string;
  own: string;
  other: string;
}
const EASY: LevelPage = { what: "de startpagina", path: "/", own: "Makkelijk", other: "Gemiddeld" };
const MEDIUM: LevelPage = { what: "gemiddeld/", path: "/gemiddeld/", own: "Gemiddeld", other: "Makkelijk" };
const PAGES = [EASY, MEDIUM];
const SITE_NAME = "Daily Murdoku";

const picker = (page: Page) => page.getByRole("navigation", { name: "Graad", exact: true });
const levelLink = (page: Page, name: string) => picker(page).getByRole("link", { name, exact: true });
/** UI-HEAD: de graad van de puzzel op het scherm. */
const level = (page: Page) => page.locator(".puzzle-difficulty");

/** Zet de klok op een datum uit het venster, zodat de test niet van de dag van vandaag afhangt. */
async function setClockInWindow(page: Page): Promise<void> {
  const html = await (await page.request.get("/")).text();
  const data = /<script type="application\/json" id="daily-puzzles">([\s\S]*?)<\/script>/.exec(html)?.[1];
  const date = Object.keys(JSON.parse(data ?? "{}") as Record<string, unknown>)[1];
  if (date === undefined) throw new Error("de startpagina heeft geen puzzels van de dag");
  await page.clock.setFixedTime(new Date(`${date}T11:00:00Z`));
}

/** De graadkiezer van `at`: één nav, met de twee links in volgorde, relatief, en alleen de eigen graad gekozen; boven de kop. */
async function expectPicker(page: Page, at: LevelPage): Promise<void> {
  await expect(page.getByRole("navigation")).toHaveCount(1);
  await expect(picker(page)).toBeVisible();
  await expect(picker(page).getByRole("link")).toHaveText(["Makkelijk", "Gemiddeld"]);
  for (const { own, path } of PAGES) {
    const link = levelLink(page, own);
    const href = (await link.getAttribute("href")) ?? "";
    expect(href, `${own}: geen relatief adres`).not.toMatch(/^(\/|[a-z]+:)/i);
    expect(new URL(href, page.url()).pathname, own).toBe(path);
  }
  await expect(levelLink(page, at.own)).toHaveAttribute("aria-current", "page");
  expect(await levelLink(page, at.other).getAttribute("aria-current")).toBeNull();
  const [nav, heading] = await Promise.all([picker(page).boundingBox(), page.getByRole("heading", { level: 1 }).boundingBox()]);
  if (nav === null || heading === null) throw new Error("geen graadkiezer of kop");
  expect(nav.y + nav.height).toBeLessThanOrEqual(heading.y);
}

for (const at of PAGES) {
  test(`UI-LEVEL: op ${at.what} staat met een puzzel van vandaag de graadkiezer naast of onder de sitenaam en boven de kop, met "${at.own}" als gekozen graad (UI-DAILY, UI-BUILD)`, async ({ page }) => {
    await setClockInWindow(page);
    await page.goto(at.path);
    await expect(level(page)).toHaveText(at.own);
    await expectPicker(page, at);
    const [siteName, nav] = await Promise.all([page.getByText(SITE_NAME, { exact: true }).boundingBox(), picker(page).boundingBox()]);
    if (siteName === null || nav === null) throw new Error("geen sitenaam of graadkiezer");
    // Besluit V88: rechts naast de sitenaam of eronder, nooit erboven of eroverheen.
    const beside = nav.x >= siteName.x + siteName.width && nav.y < siteName.y + siteName.height && siteName.y < nav.y + nav.height;
    const below = nav.y >= siteName.y + siteName.height;
    expect(beside || below, "de graadkiezer staat niet naast of onder de sitenaam").toBe(true);
    // In het document: eerst de sitenaam, dan de graadkiezer, dan de kop.
    const order = await page.locator(".site-name, nav, h1").evaluateAll((elements) => elements.map((element) => element.tagName));
    expect(order).toEqual(["P", "NAV", "H1"]);
  });

  test(`UI-LEVEL: op ${at.what} staat de graadkiezer ook buiten het venster boven de kop "Daily Murdoku" (UI-DAILY)`, async ({ page }) => {
    await page.clock.setFixedTime(new Date("2100-01-01T12:00:00Z"));
    await page.goto(at.path);
    await expect(page.getByText("Er is nog geen puzzel voor vandaag.", { exact: true })).toBeVisible();
    await expect(page.getByRole("heading", { level: 1 })).toHaveText(SITE_NAME);
    await expectPicker(page, at);
  });

  test(`UI-MOBILE: op ${at.what} staat de graadkiezer boven het bord, elk minstens 44 pixels hoog, en scrolt de pagina niet horizontaal (UI-LEVEL)`, async ({ page }) => {
    await setClockInWindow(page);
    await page.goto(at.path);
    const [nav, board] = await Promise.all([picker(page).boundingBox(), page.locator(".board").boundingBox()]);
    if (nav === null || board === null) throw new Error("geen graadkiezer of bord");
    expect(nav.y + nav.height).toBeLessThanOrEqual(board.y);
    for (const { own } of PAGES) expect((await levelLink(page, own).boundingBox())?.height, own).toBeGreaterThanOrEqual(44);
    const { scroll, client } = await page.evaluate(() => ({ scroll: document.documentElement.scrollWidth, client: document.documentElement.clientWidth }));
    expect(scroll).toBeLessThanOrEqual(client);
  });

  test(`UI-A11Y: op ${at.what} is de gekozen graad ook zonder kleur te herkennen, en heeft elke link met de focus van Tab een zichtbare rand (UI-LEVEL, UI-KEYS)`, async ({ page }) => {
    await setClockInWindow(page);
    await page.goto(at.path);
    await expect(level(page)).toHaveText(at.own);
    const look = (name: string) =>
      levelLink(page, name).evaluate((element) => {
        const { fontWeight, textDecorationLine } = getComputedStyle(element);
        return { fontWeight: Number(fontWeight), textDecorationLine };
      });
    const [own, other] = [await look(at.own), await look(at.other)];
    expect(own.fontWeight).toBeGreaterThan(other.fontWeight);
    expect([own.textDecorationLine, other.textDecorationLine]).toEqual(["none", "underline"]);

    // De graadkiezer staat bovenaan: zijn links zijn de eerste twee tabstops, in volgorde.
    for (const name of ["Makkelijk", "Gemiddeld"]) {
      await page.keyboard.press("Tab");
      const link = levelLink(page, name);
      await expect(link).toBeFocused();
      const ring = await link.evaluate((element) => {
        const { outlineStyle, outlineWidth, outlineColor } = getComputedStyle(element);
        return { outlineStyle, width: Number.parseFloat(outlineWidth), outlineColor };
      });
      expect(ring.outlineStyle, name).toBe("solid");
      expect(ring.width, name).toBeGreaterThanOrEqual(2);
      expect(ring.outlineColor, name).not.toMatch(/, 0\)$/);
    }
  });
}

test("UI-LEVEL: een klik op de andere graad opent zijn puzzel, en de site onthoudt geen graad: wie later de startpagina opent, ziet weer de makkelijke puzzel", async ({ page }) => {
  await setClockInWindow(page);
  await page.goto("/");
  await expect(level(page)).toHaveText("Makkelijk");
  await levelLink(page, "Gemiddeld").click();
  await expect(page).toHaveURL(/\/gemiddeld\/$/);
  await expect(level(page)).toHaveText("Gemiddeld");
  await levelLink(page, "Makkelijk").click();
  await expect(page).toHaveURL(/^[^/]+\/\/[^/]+\/$/);
  await expect(level(page)).toHaveText("Makkelijk");

  await page.goto("/gemiddeld/");
  await expect(level(page)).toHaveText("Gemiddeld");
  expect(await page.evaluate(() => [window.localStorage.length, window.sessionStorage.length, document.cookie])).toEqual([0, 0, ""]);
  await page.goto("/");
  await expect(page).toHaveURL(/^[^/]+\/\/[^/]+\/$/);
  await expect(level(page)).toHaveText("Makkelijk");
});

test('UI-KEYS: met Tab naar "Gemiddeld" en Enter opent de startpagina gemiddeld/ (UI-LEVEL)', async ({ page }) => {
  await setClockInWindow(page);
  await page.goto("/");
  await expect(level(page)).toHaveText("Makkelijk");
  await page.keyboard.press("Tab");
  await page.keyboard.press("Tab");
  await expect(levelLink(page, "Gemiddeld")).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(/\/gemiddeld\/$/);
  await expect(level(page)).toHaveText("Gemiddeld");
});

test("UI-LEVEL: op de pagina's van testpuzzels en op de spelregels staat geen graadkiezer", async ({ page }) => {
  for (const path of [testPuzzleUrl("landhuis-6x6"), testSeedUrl("preview:gemiddeld:1"), "/spelregels/"]) {
    await page.goto(path);
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    await expect(page.getByRole("navigation")).toHaveCount(0);
  }
});

test.describe("zonder JavaScript", () => {
  test.use({ javaScriptEnabled: false });

  for (const at of PAGES) {
    test(`UI-LEVEL: zonder JavaScript staat op ${at.what} de graadkiezer boven de kop "Daily Murdoku", en werkt de link naar de andere graad (UI-DAILY)`, async ({ page }) => {
      await page.goto(at.path);
      await expect(page.getByText("Zet JavaScript aan om de puzzel te spelen.", { exact: true })).toBeVisible();
      await expect(page.getByRole("heading", { level: 1 })).toHaveText(SITE_NAME);
      await expectPicker(page, at);
      await levelLink(page, at.other).click();
      await expect(levelLink(page, at.other)).toHaveAttribute("aria-current", "page");
    });
  }
});

test.describe("onder een submap, zoals op GitHub Pages", () => {
  const BASE = "/daily-murdoku/";
  let site: Server;
  let origin = "";

  test.beforeAll(async () => {
    site = createLocalServer(fileURLToPath(new URL("../public/", import.meta.url)), BASE);
    await new Promise<void>((done) => site.listen(0, "127.0.0.1", () => done()));
    origin = `http://127.0.0.1:${(site.address() as AddressInfo).port}`;
  });

  test.afterAll(async () => {
    site.closeAllConnections();
    await new Promise<void>((done) => site.close(() => done()));
  });

  test("UI-BUILD: onder /daily-murdoku/ gaat de graadkiezer van de startpagina naar gemiddeld/ en terug, binnen de submap (UI-LEVEL)", async ({ page }) => {
    await setClockInWindow(page);
    await page.goto(`${origin}${BASE}`);
    await levelLink(page, "Gemiddeld").click();
    await expect(page).toHaveURL(`${origin}${BASE}gemiddeld/`);
    await expect(level(page)).toHaveText("Gemiddeld");
    await levelLink(page, "Makkelijk").click();
    await expect(page).toHaveURL(`${origin}${BASE}`);
    await expect(level(page)).toHaveText("Makkelijk");
  });
});
