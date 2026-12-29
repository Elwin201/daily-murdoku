import { cellsWithoutSquare, checkClickAreas } from "./bord.js";
import { expect, test, type Page } from "./fixtures.js";
import { testSeedUrl } from "./testpuzzels.js";

/*
 * Aanvulling op e2e/melding-onder-knoppen.spec.ts en e2e/melding-onder-knoppen-aanvulling.spec.ts: de indeling van
 * het speelscherm na de verplaatsing van de legenda: bord, de vier knoppen, de melding, de legenda en, op een
 * testpuzzel, de knoppen van de preview. De spec legt de plek van de melding en de legenda niet vast (UI-BLOCK vraagt
 * alleen "een legenda bij het bord"); die tests heten daarom `ALG:`. Wat de spec wel zegt, staat achter het ID:
 * de volgorde van de knoppen (UI-HINT), de statusregio met hoogstens één melding (UI-MESSAGE, UI-LOCK), de regel in
 * de legenda bij een markering (UI-MARK, UI-BLOCK) en de maat van een cel (UI-MOBILE).
 */

const [CHECK, HINT, PENCIL, CLEAR] = ["Controleer oplossing", "Geef een hint", "Potlood", "Wis het bord"] as const;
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

const tools = (page: Page): Promise<Box[]> => Promise.all([".check-placement", ".give-hint", ".toggle-pencil", ".clear-board"].map((selector) => boxOf(page, selector)));

const horizontalOverflow = (page: Page): Promise<number> =>
  page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);

async function open(page: Page, path: string, width: number, height = 900): Promise<void> {
  await page.setViewportSize({ width, height });
  expect((await page.goto(path))?.status()).toBe(200);
  await page.evaluate(() => document.fonts.ready);
}

/** Vraagt hints tot de legenda de regel van de markering heeft (UI-MARK); geeft de naam uit die regel. */
async function hintWithMark(page: Page): Promise<string> {
  for (let click = 1; click <= 14; click++) {
    await button(page, HINT).click();
    await expect(status(page)).toHaveText(/^Hint: /);
    if ((await page.locator(".legend li").count()) === 4) {
      const line = (await page.locator(".legend li").last().textContent()) ?? "";
      const name = /^Hier kan (.+) nog staan$/.exec(line)?.[1];
      if (name === undefined) throw new Error(`de regel van de markering is "${line}"`);
      return name;
    }
  }
  throw new Error("in veertien hints geen markering");
}

// --- UI-HINT, UI-KEYS: de volgorde van de knoppen, voor Tab en op het scherm ---------------------------

interface Stop {
  readonly name: string;
  readonly inDossier: boolean;
  readonly cell: boolean;
  readonly top: number;
  readonly left: number;
}

async function focusedStop(page: Page): Promise<Stop> {
  return page.evaluate(() => {
    const element = document.activeElement as HTMLElement;
    const { top, left } = element.getBoundingClientRect();
    return {
      name: element.getAttribute("aria-label") ?? (element.textContent ?? "").trim(),
      inDossier: element.closest(".dossier") !== null,
      cell: element.matches(".cell"),
      top: top + window.scrollY,
      left,
    };
  });
}

const PAGES = [
  { name: "een testpuzzel", path: testSeedUrl("preview:4"), extra: [SOLUTION, RESTART] },
  { name: "de makkelijke puzzel van de dag", path: "/", extra: [] },
  { name: "de gemiddelde puzzel van de dag", path: "/gemiddeld/", extra: [] },
] as const;

for (const width of [390, 899, 900, 1280]) {
  for (const { name, path, extra } of PAGES) {
    test(`UI-HINT: op ${width} pixels breed komen op ${name} met Tab na het bord eerst de vier knoppen in de volgorde van UI-HINT${extra.length > 0 ? ", dan de knoppen van de preview" : ""} en dan het dossier, met Shift+Tab ook terug, en op het scherm staan ze in dezelfde volgorde (UI-KEYS, UI-PENCIL, UI-MOBILE)`, async ({ page }) => {
      await open(page, path, width);
      await page.locator('.cell[tabindex="0"]').focus();
      const forward: Stop[] = [await focusedStop(page)];
      expect(forward[0]?.cell, "begin op de ene tabstop van het bord").toBe(true);
      for (let step = 0; step < 4 + extra.length + 1; step++) {
        await page.keyboard.press("Tab");
        forward.push(await focusedStop(page));
      }
      const buttons = forward.slice(1, 5 + extra.length);
      expect(buttons.map((stop) => stop.name)).toEqual([CHECK, HINT, PENCIL, CLEAR, ...extra]);
      expect(buttons.every((stop) => !stop.inDossier && !stop.cell), "de knoppen staan buiten het dossier en het bord").toBe(true);
      expect(forward.at(-1)?.inDossier, "na de laatste knop volgt het dossier, niet de melding of de legenda").toBe(true);

      // Op het scherm: van boven naar beneden, en op één regel van links naar rechts.
      const visual = [forward[0] as Stop, ...buttons];
      for (let index = 1; index < visual.length; index++) {
        const [before, after] = [visual[index - 1] as Stop, visual[index] as Stop];
        const sameRow = Math.abs(after.top - before.top) < 8;
        expect(sameRow ? after.left > before.left : after.top > before.top, `${after.name} staat op het scherm na ${before.name}`).toBe(true);
      }
      // UI-MOBILE: op een telefoon staat "Potlood" op dezelfde regel als "Wis het bord".
      const [pencil, clear] = [buttons[2] as Stop, buttons[3] as Stop];
      if (width === 390) expect(pencil.top, "op dezelfde regel").toBe(clear.top);
      // Naar achteren: dezelfde volgorde omgekeerd, tot het bord.
      for (let index = forward.length - 2; index >= 0; index--) {
        await page.keyboard.press("Shift+Tab");
        expect((await focusedStop(page)).name).toBe(forward[index]?.name);
      }
    });
  }
}

// --- UI-MESSAGE, UI-LOCK: één melding in de statusregio, ook na herladen van een opgeloste puzzel ------

for (const width of [390, 900, 1280]) {
  test(`UI-LOCK: op ${width} pixels breed staat "Opgelost. …" na herladen in de statusregio onder de knoppen, als enige melding en zonder iets anders erin, zonder de knoppen te verplaatsen en met de legenda eronder (UI-MESSAGE, UI-CHECK)`, async ({ page }) => {
    await open(page, testSeedUrl("preview:4"), width);
    const before = await tools(page);
    await button(page, SOLUTION).click();
    await button(page, CHECK).click();
    await expect(status(page)).toHaveText(/^Opgelost\. /);

    const expectSolved = async (what: string): Promise<void> => {
      await expect(status(page), what).toHaveText(/^Opgelost\. /);
      await expect(status(page), `${what}: één statusregio`).toHaveCount(1);
      const region = await status(page).evaluate((element) => ({ children: element.children.length, text: element.textContent ?? "" }));
      expect(region.children, `${what}: niets anders in de statusregio dan tekst`).toBe(0);
      expect(region.text.match(/Opgelost\./g)?.length, `${what}: precies één melding`).toBe(1);
      expect(await tools(page), `${what}: de knoppen staan op hun plek`).toEqual(before);
      const [message, legend, preview, dossier] = await Promise.all([".message", ".legend", ".preview-tools", ".dossier"].map((selector) => boxOf(page, selector)));
      const under = (message as Box).top - Math.max(...before.map(({ bottom }) => bottom));
      expect(under, `${what}: de melding staat direct onder de knoppen`).toBeGreaterThan(0);
      expect(under).toBeLessThanOrEqual(16);
      expect((legend as Box).top, `${what}: de legenda staat onder de melding`).toBeGreaterThanOrEqual((message as Box).bottom);
      expect((preview as Box).top, `${what}: de knoppen van de preview onder de legenda`).toBeGreaterThanOrEqual((legend as Box).bottom);
      if (width < 900) expect((dossier as Box).top, `${what}: het dossier onder de knoppen van de preview`).toBeGreaterThanOrEqual((preview as Box).bottom);
      expect((message as Box).right, `${what}: de melding past in het scherm`).toBeLessThanOrEqual(width);
      expect(await horizontalOverflow(page), `${what}: geen horizontaal scrollen`).toBeLessThanOrEqual(0);
    };

    await expectSolved("opgelost");
    // Nog een controle en een klik op een kamer van het bord veranderen niets (UI-LOCK).
    await button(page, CHECK).click();
    await expectSolved("nog een controle");
    await page.reload();
    await page.evaluate(() => document.fonts.ready);
    await expectSolved("na herladen");
    await button(page, RESTART).click();
    await expect(status(page)).toHaveText("");
    expect(await tools(page), "na opnieuw beginnen").toEqual(before);
  });
}

// --- UI-MARK, UI-BLOCK: de legenda onder de melding ------------------------------------------------------

for (const seed of ["preview:4", "preview:gemiddeld:5"]) {
  test(`UI-MARK: bij ${seed} staat "Hier kan {X} nog staan" als vierde regel van de legenda, onder de melding en in dezelfde kolom als de knoppen, voor de persoon die de hint noemt en die op de gemarkeerde cellen staat; zonder markering zijn het er drie (UI-BLOCK)`, async ({ page }) => {
    await open(page, testSeedUrl(seed), 390);
    expect(await page.locator(".legend li").allTextContents()).toEqual(["Hier kan niemand staan", "Muur tussen kamers", "Rij of kolom al bezet"]);
    const name = await hintWithMark(page);
    const message = (await status(page).textContent()) ?? "";
    expect(message, "de melding noemt de persoon uit de legenda").toContain(name);

    const placement = await page.evaluate(() => {
      const legend = document.querySelector(".legend") as HTMLElement;
      const column = document.querySelector(".play-board") as HTMLElement;
      const order = [".board-tools", ".message", ".announcement", ".legend"].map((selector) => document.querySelector(selector));
      const swatch = legend.querySelector("li:last-child .legend-swatch") as HTMLElement;
      const { width, height } = swatch.getBoundingClientRect();
      return {
        inColumn: legend.parentElement === column && !legend.closest(".board-section"),
        inOrder: order.every((element, index) => element !== null && (index === 0 || (order[index - 1] as Element).compareDocumentPosition(element) === Node.DOCUMENT_POSITION_FOLLOWING)),
        swatch: width > 0 && height > 0,
      };
    });
    expect(placement).toEqual({ inColumn: true, inOrder: true, swatch: true });

    const [tool, messageBox, legend] = await Promise.all([".check-placement", ".message", ".legend"].map((selector) => boxOf(page, selector)));
    expect((legend as Box).top).toBeGreaterThanOrEqual((messageBox as Box).bottom);
    expect((legend as Box).left, "de legenda begint waar de knoppen beginnen").toBe((tool as Box).left);
    expect((legend as Box).right).toBeLessThanOrEqual(390);
    // Dezelfde persoon staat op de gemarkeerde cellen van het bord (UI-MARK).
    const marked = await page.locator(`.cell[aria-label$="hier kan ${name} nog staan"]`).count();
    expect(marked, "gemarkeerde cellen met de naam uit de legenda").toBeGreaterThan(1);

    await button(page, CLEAR).click();
    await expect(page.locator(".legend li")).toHaveCount(3);
    await expect(page.locator('.cell[aria-label$="nog staan"]')).toHaveCount(0);
  });
}

// --- UI-MOBILE: de maat van een cel en geen horizontaal scrollen in de nieuwe indeling ---------------------

for (const { width, height } of [{ width: 390, height: 844 }, { width: 899, height: 900 }, { width: 900, height: 900 }, { width: 1280, height: 800 }]) {
  test(`UI-MOBILE: op ${width} pixels breed heeft elke cel een klikvlak van minstens 44 × 44 en scrolt de pagina niet horizontaal, met een hint met markering en een testpuzzel die de knoppen van de preview heeft (UI-VIEW, UI-BLOCK)`, async ({ page }) => {
    await open(page, testSeedUrl("preview:gemiddeld:5"), width, height);
    expect(await cellsWithoutSquare(page), "zonder melding").toEqual([]);
    await hintWithMark(page);
    expect(await cellsWithoutSquare(page), "met melding en markering").toEqual([]);
    const { points, holes, wrong } = await checkClickAreas(page, 3);
    expect(points).toBeGreaterThan(500);
    expect([...holes, ...wrong]).toEqual([]);
    expect(await horizontalOverflow(page)).toBeLessThanOrEqual(0);

    // Bord en dossier: onder elkaar tot 900, daarna naast elkaar; de melding en de legenda in de kolom van het bord.
    const [board, dossier, message, legend] = await Promise.all([".board", ".dossier", ".message", ".legend"].map((selector) => boxOf(page, selector)));
    if (width < 900) expect((dossier as Box).top, "het dossier onder het bord").toBeGreaterThan((board as Box).bottom);
    else expect((dossier as Box).left, "het dossier naast het bord").toBeGreaterThanOrEqual((board as Box).right - 8);
    for (const part of [message as Box, legend as Box]) {
      expect(part.right, "binnen het scherm").toBeLessThanOrEqual(width);
      if (width >= 900) expect(part.right, "niet onder het dossier").toBeLessThanOrEqual((dossier as Box).left);
    }
  });
}

for (const [name, path] of [["de makkelijke puzzel van de dag", "/"], ["de gemiddelde puzzel van de dag", "/gemiddeld/"]] as const) {
  for (const width of [390, 900]) {
    test(`UI-MOBILE: op ${width} pixels breed heeft ${name} cellen van minstens 44 × 44, een bord dat in beeld past en een melding onder de knoppen zonder horizontaal scrollen`, async ({ page }) => {
      await open(page, path, width, width === 390 ? 844 : 900);
      expect(await cellsWithoutSquare(page)).toEqual([]);
      for (let click = 1; click <= 4; click++) await button(page, HINT).click();
      await expect(status(page)).toHaveText(/^Hint: /);
      expect(await horizontalOverflow(page)).toBeLessThanOrEqual(0);
      expect(await cellsWithoutSquare(page)).toEqual([]);
    });
  }
}
