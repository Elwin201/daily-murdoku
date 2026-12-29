import { testSeedDifficulty } from "../src/generated-test-puzzles.js";
import { cellsWithoutSquare, changed, screenPixels, type Point } from "./bord.js";
import { expect, target, test, type Page } from "./fixtures.js";
import { GOLDEN_NAMES, golden, openTestPuzzle, testPuzzleUrl, testSeedUrl } from "./testpuzzels.js";

/*
 * Aanvulling op e2e/huisstijl.spec.ts (story F8, UI-FONTS, besluit V43 en V71): die controleert
 * per pagina de familie van de titel en van de tekst, welke fonts de browser laadt en dat elk
 * verzoek naar de eigen herkomst gaat. Deze tests voegen toe wat de huisstijl nog kan breken:
 * - de fontbestanden die de browser krijgt, zijn echte woff2 (geen 404-pagina met status 200);
 * - knoppen en vakjes erven het huisfont, en de fonts hebben "é" en "×";
 * - de controle op externe verzoeken ziet een extern verzoek (negatieve controle);
 * - de indeling van UI-MOBILE klopt nadat de fonts geladen zijn, voor elke testpuzzel;
 * - UI-A11Y: de focus is zichtbaar op knoppen, vakjes en links, en arcering, dimmen en
 *   doorstrepen zijn ook zonder kleur te zien.
 * Elke test wacht eerst op `document.fonts.ready`: anders meet hij met het fallback-font.
 *
 * Niet getest, omdat story F7 (toetsenbord en schermlezer, het bord als één tabstop met de
 * pijltjestoetsen) nog niet is gemerged: de focus op een cel van het bord. De spec noemt voor
 * de focus geen contrastgrens, dus de tests eisen alleen dat de focus zichtbaar is.
 */

const NARROW_WIDTH = 390;
const WIDE_WIDTH = 1280;

async function fontsReady(page: Page): Promise<void> {
  await page.evaluate(() => document.fonts.ready.then(() => undefined));
}

/** De puzzels waarop de indeling wordt gemeten: elke golden fixture, de eerste gegenereerde testpuzzel en de gemiddelde met de langste titel. */
const LAYOUT_PUZZLES: Array<[name: string, url: string]> = [
  ...GOLDEN_NAMES.map((name): [string, string] => [name, testPuzzleUrl(name)]),
  ["preview:1", testSeedUrl("preview:1")],
  ["preview:gemiddeld:10", testSeedUrl("preview:gemiddeld:10")],
];

// --- UI-FONTS: wat de browser echt krijgt ------------------------------------------------------

test("UI-FONTS: de fontverzoeken geven status 200 en een echt woff2-bestand van de eigen herkomst, elk bestand één keer", async ({ page, baseURL }) => {
  const origin = new URL(baseURL ?? "").origin;
  const responses: Array<{ url: string; status: number; magic: string; sameOrigin: boolean }> = [];
  const pending: Array<Promise<void>> = [];
  page.on("response", (response) => {
    if (response.request().resourceType() !== "font") return;
    pending.push(
      response.body().then((body) => {
        responses.push({
          url: response.url(),
          status: response.status(),
          magic: body.subarray(0, 4).toString("latin1"),
          sameOrigin: new URL(response.url()).origin === origin,
        });
      }),
    );
  });
  await page.goto(testPuzzleUrl("feest-6x6"), { waitUntil: "networkidle" });
  await fontsReady(page);
  await Promise.all(pending);

  expect(responses.map(({ url }) => new URL(url).pathname).sort()).toEqual(["/fonts/fraunces-latin.woff2", "/fonts/inter-latin.woff2"]);
  for (const response of responses) {
    expect(response.status, response.url).toBe(200);
    expect(response.magic, `${response.url} is geen woff2-bestand`).toBe("wOF2");
    expect(response.sameOrigin, response.url).toBe(true);
  }
});

test("UI-FONTS: knoppen, vakjes en links erven het huisfont Inter: ze vallen niet terug op het systeemfont van de browser", async ({ page }) => {
  await page.goto(testPuzzleUrl("feest-6x6"));
  await fontsReady(page);
  const families = await page.evaluate(() => {
    const family = (selector: string): string => {
      const element = document.querySelector(selector);
      return element === null ? `ONTBREEKT: ${selector}` : getComputedStyle(element).fontFamily;
    };
    return {
      body: family("body"),
      cell: family(".board .cell"),
      check: family(".check-placement"),
      clear: family(".clear-board"),
      solution: family(".show-solution"),
      restart: family(".restart-puzzle"),
      select: family(".person-select"),
      clue: family(".clue-text"),
      link: family(".page-links a"),
      status: family(".message"),
    };
  });
  expect(families.body).toMatch(/^"?Inter"?,/);
  for (const [what, family] of Object.entries(families)) expect(family, what).toBe(families.body);
});

test("UI-FONTS: de x in een tekst blijft een x: Inter maakt er geen × van (calt staat uit), terwijl het font het teken × wel heeft", async ({ page }) => {
  await page.goto(testPuzzleUrl("feest-6x6"));
  await fontsReady(page);
  const widths = await page.evaluate(() => {
    const measure = (style: string): number => {
      const span = document.createElement("span");
      span.setAttribute("style", `position:absolute;white-space:nowrap;${style}`);
      span.textContent = "feest-6x6 8x8 3x3";
      document.body.append(span);
      const width = span.getBoundingClientRect().width;
      span.remove();
      return width;
    };
    return { inherited: measure(""), calt0: measure('font-feature-settings:"calt" 0'), calt1: measure('font-feature-settings:"calt" 1') };
  });
  expect(widths.inherited).toBe(widths.calt0);
  // De controle bijt: met contextuele varianten aan is de tekst echt breder of smaller.
  expect(widths.calt1).not.toBe(widths.calt0);
});

test("UI-FONTS: Fraunces en Inter hebben de tekens é (uit één, T-7) en × (uit 6 × 6, UI-HEAD): ze komen uit het font en niet uit het fallback-font", async ({ page }) => {
  await page.goto(testPuzzleUrl("feest-6x6"));
  await fontsReady(page);
  const result = await page.evaluate(async () => {
    const out: Record<string, { loaded: number; fromFont: boolean }> = {};
    const canvas = document.createElement("canvas");
    const context = canvas.getContext("2d");
    if (context === null) throw new Error("geen canvas");
    const width = (font: string, text: string): number => {
      context.font = font;
      return context.measureText(text).width;
    };
    for (const family of ["Fraunces", "Inter"]) {
      const faces = await document.fonts.load(`40px ${family}`, "é×");
      let fromFont = true;
      // Het fallback is een font met vaste letterbreedte: een teken uit het fallback heeft haar breedte.
      for (const text of ["é", "×", "één", "6 × 6"]) {
        if (width(`40px ${family}, monospace`, text) === width("40px monospace", text)) fromFont = false;
      }
      out[family] = { loaded: faces.length, fromFont };
    }
    return out;
  });
  expect(result).toEqual({ Fraunces: { loaded: 1, fromFont: true }, Inter: { loaded: 1, fromFont: true } });
});

// --- UI-FONTS: de controle op externe verzoeken bijt -------------------------------------------

/** De verzoeken van de pagina die niet naar de eigen herkomst gaan en geen verzoek van de Vercel Toolbar zijn (besluit V71). */
function watchForeignRequests(page: Page, origin: string): string[] {
  const foreign: string[] = [];
  page.on("request", (request) => {
    const url = request.url();
    if (url.startsWith("data:") || url.startsWith("blob:")) return;
    if (URL.canParse(url) && new URL(url).origin === origin) return;
    if (!target.isToolbarRequest(url)) foreign.push(url);
  });
  return foreign;
}

test("UI-FONTS: de controle op externe verzoeken ziet een verzoek naar een fontdienst, en alleen de Vercel Toolbar op een preview-deploy mag erbuiten", async ({ page, baseURL }) => {
  const fontService = "https://fonts.gstatic.com/s/inter/x.woff2";
  const toolbar = "https://vercel.live/_next-live/feedback/feedback.js";
  const foreign = watchForeignRequests(page, new URL(baseURL ?? "").origin);
  // Elk verzoek, ook wat de controle doorlaat. Deze luisteraar komt na die van de controle, dus
  // staat een verzoek hier, dan heeft de controle het al beoordeeld.
  const seen: string[] = [];
  page.on("request", (request) => seen.push(request.url()));
  await page.goto(testPuzzleUrl("feest-6x6"), { waitUntil: "networkidle" });
  expect(foreign).toEqual([]);

  await page.evaluate((url) => fetch(url).catch(() => undefined), fontService);
  await page.evaluate((url) => fetch(url).catch(() => undefined), toolbar);
  // Wacht tot beide verzoeken bij de controle langs zijn geweest, zonder vaste wachttijd.
  await expect.poll(() => seen).toEqual(expect.arrayContaining([fontService, toolbar]));
  // Het verzoek naar de fontdienst is altijd een schending. Dat naar vercel.live alleen lokaal; op de preview is het de toolbar.
  expect(foreign).toContain(fontService);
  expect(foreign.includes(toolbar)).toBe(!target.external);
  // Bij productie geldt geen uitzondering; dat is dit doel alleen als het een lokale build is (UI-BUILD, V71).
  expect(target.isToolbarRequest("https://fonts.gstatic.com/s/inter/x.woff2")).toBe(false);
  expect(target.isToolbarRequest("https://vercel.live.example.com/")).toBe(false);
  expect(target.isToolbarRequest("http://vercel.live/")).toBe(false);
});

for (const [what, path] of [
  ["de startpagina", "/"],
  ["de pagina van feest-6x6", testPuzzleUrl("feest-6x6")],
  ["de spelregels", "/spelregels/"],
] as const) {
  test(`ALG: ${what} laadt met de eigen fonts zonder mislukte verzoeken, statussen vanaf 400, paginafouten of consolefouten`, async ({ page }) => {
    const problems: string[] = [];
    const note = (url: string, problem: string): void => {
      if (!target.isToolbarRequest(url)) problems.push(problem);
    };
    page.on("pageerror", (error) => problems.push(`pageerror: ${error.message}`));
    page.on("console", (message) => {
      if (message.type() === "error") note(message.location().url, `console.error: ${message.text()}`);
    });
    page.on("requestfailed", (request) => note(request.url(), `requestfailed: ${request.url()}`));
    page.on("response", (response) => {
      if (response.status() >= 400) note(response.url(), `status ${response.status()}: ${response.url()}`);
    });
    await page.goto(path, { waitUntil: "networkidle" });
    await fontsReady(page);
    expect(problems).toEqual([]);
  });
}

// --- UI-MOBILE: de indeling met de zelf gehoste fonts geladen -----------------------------------

interface Box {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

async function boxOf(page: Page, selector: string): Promise<Box> {
  return page.locator(selector).first().evaluate((element) => {
    const rect = element.getBoundingClientRect();
    return { left: rect.left, top: rect.top, right: rect.right, bottom: rect.bottom };
  });
}

for (const [name, url] of LAYOUT_PUZZLES) {
  test(`UI-MOBILE: ${name}: na het laden van de fonts staan bord en dossier goed voor de breedte van het scherm, scrolt niets horizontaal en steekt niets buiten het scherm`, async ({ page }) => {
    const response = await page.goto(url);
    expect(response?.status(), url).toBe(200);
    await fontsReady(page);
    const width = page.viewportSize()?.width ?? 0;
    expect([NARROW_WIDTH, WIDE_WIDTH]).toContain(width);

    const scrollWidth = await page.evaluate(() => Math.max(document.documentElement.scrollWidth, document.body.scrollWidth));
    expect(scrollWidth).toBeLessThanOrEqual(width);

    const board = await boxOf(page, ".board-section");
    const dossier = await boxOf(page, ".dossier");
    if (width === NARROW_WIDTH) {
      expect(dossier.top).toBeGreaterThanOrEqual(board.bottom);
    } else {
      expect(dossier.left).toBeGreaterThanOrEqual(board.right);
      expect(Math.min(board.bottom, dossier.bottom)).toBeGreaterThan(Math.max(board.top, dossier.top));
    }

    // Een `overflow-x: hidden` zou een te breed element verbergen zonder scrollbalk: meet elk element zelf.
    const outside = await page.evaluate((viewportWidth) => {
      const found: string[] = [];
      for (const element of document.querySelectorAll("button, input, label, li, h1, h2, h3, p, [role=status]")) {
        if (element.closest(".visually-hidden") !== null) continue;
        const rect = element.getBoundingClientRect();
        if (rect.width === 0 && rect.height === 0) continue;
        if (rect.left < -1 || rect.right > viewportWidth + 1) {
          found.push(`${element.tagName.toLowerCase()}.${element.className} ${Math.round(rect.left)}..${Math.round(rect.right)}: ${(element.textContent ?? "").trim().slice(0, 30)}`);
        }
      }
      return found;
    }, width);
    expect(outside).toEqual([]);

    if (width === NARROW_WIDTH) {
      expect(await page.locator(".board .cell").count()).toBeGreaterThanOrEqual(16);
      expect(await cellsWithoutSquare(page), "cellen kleiner dan 44 × 44").toEqual([]);
    }
  });
}

for (const [name, url] of LAYOUT_PUZZLES) {
  // Een golden fixture heeft de graad uit zijn bestand; bij een testseed volgt die uit de seed (besluit V86).
  const difficulty = GOLDEN_NAMES.includes(name) ? golden(name).difficulty : testSeedDifficulty(name);
  const level = difficulty === "gemiddeld" ? "Gemiddeld" : "Makkelijk";
  test(`UI-HEAD: ${name}: de titel in Fraunces past in de kop, zonder afgeknipte tekst, met de graad "${level}" en de rastergrootte met het teken ×`, async ({ page }) => {
    await page.goto(url);
    await fontsReady(page);
    const head = await page.evaluate(() => {
      const title = document.querySelector<HTMLElement>(".puzzle-title");
      const meta = document.querySelector<HTMLElement>(".puzzle-meta");
      const header = document.querySelector<HTMLElement>(".page-head");
      if (title === null || meta === null || header === null) throw new Error("kop ontbreekt");
      const rect = (element: HTMLElement) => element.getBoundingClientRect();
      return {
        title: title.textContent,
        titleClipped: title.scrollWidth > title.clientWidth,
        meta: (meta.textContent ?? "").replace(/\s+/g, " ").trim(),
        titleInside: rect(title).left >= rect(header).left - 1 && rect(title).right <= rect(header).right + 1,
        metaInside: rect(meta).left >= rect(header).left - 1 && rect(meta).right <= rect(header).right + 1,
      };
    });
    expect(head.title).toBe(name);
    expect(head.titleClipped).toBe(false);
    expect(head.titleInside).toBe(true);
    expect(head.metaInside).toBe(true);
    expect(head.meta).toMatch(new RegExp(`^${level} \\d × \\d$`));
  });
}

const CHIP_PUZZLES: Array<[string, string]> = [
  ["feest-6x6", testPuzzleUrl("feest-6x6")],
  ["preview:1", testSeedUrl("preview:1")],
];
for (const [name, url] of CHIP_PUZZLES) {
  test(`UI-CHIP: ${name}: met alle personen op het bord blijven de letters van elke pion binnen zijn badge en blijven pion en badge binnen hun cel, ook met de breedte van Inter`, async ({ page }) => {
  await page.goto(url);
  await fontsReady(page);
  await page.getByRole("button", { name: "Toon oplossing (alleen preview)" }).click();
  const chips = await page.locator(".board .cell .chip").evaluateAll((elements) =>
    elements.map((chip) => {
      const cell = chip.closest(".cell");
      const badge = chip.querySelector(".chip-badge");
      if (cell === null || badge === null) throw new Error("pion zonder cel of badge");
      const range = document.createRange();
      range.selectNodeContents(badge);
      const text = range.getBoundingClientRect();
      const box = badge.getBoundingClientRect();
      const cellBox = cell.getBoundingClientRect();
      return {
        name: chip.getAttribute("aria-label"),
        letters: badge.textContent,
        textInBadge: text.left >= box.left - 1 && text.right <= box.right + 1 && text.top >= box.top - 1 && text.bottom <= box.bottom + 1,
        chipInCell: [box, chip.getBoundingClientRect()].every((part) => part.left >= cellBox.left - 1 && part.right <= cellBox.right + 1 && part.top >= cellBox.top - 1 && part.bottom <= cellBox.bottom + 1),
      };
    }),
  );
  expect(chips).toHaveLength(6);
  for (const chip of chips) {
    expect(chip.textInBadge, `${chip.name}: de letters ${chip.letters} steken buiten de badge`).toBe(true);
    expect(chip.chipInCell, `${chip.name}: de pion steekt buiten zijn cel`).toBe(true);
  }
  });
}

// --- UI-A11Y: de focus is zichtbaar -------------------------------------------------------------

const FOCUS_TARGETS: Array<[what: string, selector: string]> = [
  ["de spelregels-link", ".page-links a"],
  ["de knop van een persoon in het dossier", '.person-card[data-person="Femke"] .person-select'],
  ["een afvinkvakje", '.person-card[data-person="Femke"] .clue-tick'],
  ["Controleer oplossing", ".check-placement"],
  ["Potlood", ".toggle-pencil"],
  ["Wis het bord", ".clear-board"],
  ["Toon oplossing (alleen preview)", ".show-solution"],
  ["Begin opnieuw (alleen preview)", ".restart-puzzle"],
];

for (const [what, selector] of FOCUS_TARGETS) {
  test(`UI-A11Y: met Tab krijgt ${what} een zichtbare focus: langs elke zijde van het element zijn de pixels anders dan zonder focus`, async ({ page }) => {
    await page.goto(testPuzzleUrl("feest-6x6"));
    await fontsReady(page);
    let focused = false;
    for (let presses = 0; presses < 100 && !focused; presses++) {
      await page.keyboard.press("Tab");
      focused = await page.evaluate((query) => document.activeElement?.matches(query) ?? false, selector);
    }
    expect(focused, `Tab bereikt ${selector} niet`).toBe(true);

    // Beide foto's op dezelfde scrollstand, met ook de ruimte rond het element in beeld: na Tab staat het soms net op de rand van het venster.
    const element = page.locator(selector).first();
    await element.evaluate((node) => node.scrollIntoView({ block: "center" }));
    const box = await element.boundingBox();
    if (box === null) throw new Error(`${selector} is niet te zien`);
    const withFocus = await screenPixels(page);
    await element.evaluate((node) => (node as HTMLElement).blur());
    const withoutFocus = await screenPixels(page);

    /** Hoe ver van het element de focusrand hoogstens ligt. */
    const margin = 6;
    const [left, right, top, bottom] = [box.x, box.x + box.width, box.y, box.y + box.height];
    const sides: Record<string, { points: Point[]; length: number }> = {
      boven: { points: [], length: box.width },
      onder: { points: [], length: box.width },
      links: { points: [], length: box.height },
      rechts: { points: [], length: box.height },
    };
    for (let y = Math.floor(top - margin) + 0.5; y < bottom + margin; y++) {
      for (let x = Math.floor(left - margin) + 0.5; x < right + margin; x++) {
        const [besideX, besideY] = [x > left && x < right, y > top && y < bottom];
        if (besideX && !besideY) sides[y < top ? "boven" : "onder"]?.points.push({ x, y });
        if (besideY && !besideX) sides[x < left ? "links" : "rechts"]?.points.push({ x, y });
      }
    }
    // Meer punten dan de zijde lang is: een doorlopende lijn van meer dan 1 pixel dik. Ruis (`NOISE`) telt niet mee.
    for (const [side, { points, length }] of Object.entries(sides)) {
      expect(changed(points, withFocus, withoutFocus).length, `${what}: aan de zijde ${side} is de focus niet te zien`).toBeGreaterThan(length);
    }
  });
}

// --- UI-A11Y: arcering, dimmen en doorstrepen zijn ook zonder kleur te zien -----------------------

/** Het gemiddelde verschil in grijswaarde (0 tot 255) per pixel tussen twee PNG-screenshots van dezelfde grootte. */
async function meanLuminanceDifference(page: Page, a: Buffer, b: Buffer): Promise<number> {
  const helper = await page.context().newPage();
  try {
    await helper.setContent("<canvas></canvas>");
    return await helper.evaluate(
      async ([first, second]) => {
        const read = async (base64: string): Promise<ImageData> => {
          const image = await createImageBitmap(await (await fetch(`data:image/png;base64,${base64}`)).blob());
          const canvas = document.createElement("canvas");
          canvas.width = image.width;
          canvas.height = image.height;
          const context = canvas.getContext("2d");
          if (context === null) throw new Error("geen canvas");
          context.drawImage(image, 0, 0);
          return context.getImageData(0, 0, image.width, image.height);
        };
        const [x, y] = [await read(first ?? ""), await read(second ?? "")];
        if (x.width !== y.width || x.height !== y.height) throw new Error(`andere grootte: ${x.width}x${x.height} en ${y.width}x${y.height}`);
        let sum = 0;
        for (let i = 0; i < x.data.length; i += 4) {
          const lum = (d: Uint8ClampedArray): number => 0.2126 * (d[i] ?? 0) + 0.7152 * (d[i + 1] ?? 0) + 0.0722 * (d[i + 2] ?? 0);
          sum += Math.abs(lum(x.data) - lum(y.data));
        }
        return sum / (x.data.length / 4);
      },
      [a.toString("base64"), b.toString("base64")] as const,
    );
  } finally {
    await helper.close();
  }
}

async function grayscalePage(page: Page, name: string): Promise<void> {
  await openTestPuzzle(page, name);
  await fontsReady(page);
  await page.addStyleTag({ content: "html{filter:grayscale(1)}" });
  await page.mouse.move(0, 0);
}

const cell = (page: Page, row: number, col: number) => page.locator(`.cell[data-row="${row}"][data-col="${col}"]`);

test("UI-A11Y: een blokkerende cel is ook zonder kleur te herkennen: in grijstinten maakt de arcering de cel duidelijk anders dan zonder arcering", async ({ page }) => {
  await grayscalePage(page, "landhuis-6x6");
  const table = cell(page, 0, 4);
  await expect(table).toHaveAttribute("aria-label", /hier kan niemand staan$/);
  await expect(table).toHaveClass(/\bblocked\b/);
  const hatched = await table.screenshot();
  await page.addStyleTag({ content: ".hatch{display:none !important}" });
  const flat = await table.screenshot();
  expect(await meanLuminanceDifference(page, hatched, flat)).toBeGreaterThan(3);
});

test("UI-A11Y: een gedimde cel is ook zonder kleur te herkennen: in grijstinten is [1, 1] met Sophie op [1, 2] duidelijk donkerder dan zonder", async ({ page }) => {
  await grayscalePage(page, "landhuis-6x6");
  const bank = cell(page, 1, 1);
  const free = await bank.screenshot();
  await page.locator('.person-card[data-person="Sophie"] .person-select').click();
  await cell(page, 1, 2).click();
  await page.mouse.move(0, 0);
  await expect(bank).toHaveAttribute("aria-label", /rij of kolom bezet/);
  const dimmed = await bank.screenshot();
  expect(await meanLuminanceDifference(page, free, dimmed)).toBeGreaterThan(3);
});

test("UI-A11Y: een doorgestreepte cel is ook zonder kleur te herkennen: in grijstinten verschilt [0, 0] duidelijk van zonder doorstreping", async ({ page }) => {
  await grayscalePage(page, "landhuis-6x6");
  const free = cell(page, 0, 0);
  const plain = await free.screenshot();
  await free.click();
  await page.mouse.move(0, 0);
  await expect(free).toHaveAttribute("aria-label", /doorgestreept$/);
  const crossed = await free.screenshot();
  expect(await meanLuminanceDifference(page, plain, crossed)).toBeGreaterThan(3);
});

test("ALG: de grijstintenmeting geeft 0 voor twee keer dezelfde cel, dus een verschil boven 3 in de tests hierboven komt van de stijl", async ({ page }) => {
  await grayscalePage(page, "landhuis-6x6");
  const free = cell(page, 0, 0);
  expect(await meanLuminanceDifference(page, await free.screenshot(), await free.screenshot())).toBe(0);
});

// --- UI-A11Y: elke knop, elk vakje en elke link heeft een naam -------------------------------------

test("UI-A11Y: na het plaatsen van twee personen en een doorstreping heeft elke knop, elk vakje en elke link een naam", async ({ page }) => {
  await openTestPuzzle(page, "landhuis-6x6");
  await fontsReady(page);
  for (const [person, row, col] of [["Sophie", 1, 2], ["Henk", 0, 5]] as const) {
    await page.locator(`.person-card[data-person="${person}"] .person-select`).click();
    await cell(page, row, col).click();
  }
  await cell(page, 4, 0).click();
  const snapshot = await page.locator("body").ariaSnapshot();
  const nameless = (text: string): string[] => text.split("\n").filter((line) => /^\s*- (?:button|checkbox|link)(?:\s+\[[^\]]*\])*:?\s*$/.test(line) || /^\s*- (?:button|checkbox|link) "":?\s*$/.test(line));
  expect(nameless(snapshot)).toEqual([]);
  // De controle bijt: een knop zonder naam wordt gevonden.
  await page.evaluate(() => document.body.append(document.createElement("button")));
  expect(nameless(await page.locator("body").ariaSnapshot())).toHaveLength(1);
});
