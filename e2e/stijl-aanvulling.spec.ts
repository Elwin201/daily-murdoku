import { readFileSync } from "node:fs";
import type { Cell } from "../src/model/puzzle.js";
import { expect, test, type Page } from "./fixtures.js";
import { GOLDEN_NAMES, openTestPuzzle, testPuzzleUrl, testSeedUrl } from "./testpuzzels.js";

/*
 * Aanvulling op e2e/stijl.spec.ts (story #168; spec UI-STYLE, UI-A11Y, UI-FONTS, UI-MOBILE,
 * UI-SELECT, UI-GLOBAL, UI-DOSSIER, UI-SAVE). stijl.spec.ts rekent het contrast uit de
 * berekende kleuren van het element en zijn voorouders, en alleen in een paar toestanden. Deze
 * tests meten wat de browser echt tekent:
 * - het contrast uit de pixels: de tekst wordt onzichtbaar gemaakt en de pixels erachter zijn de
 *   achtergrond, dus ook een laag of tekening die over de tekst ligt telt mee. Zo meten ze elke
 *   toestand van het spel: kiezen, hover, focus, afvinken, elke melding en het vergrendelde bord;
 * - welk lettertype elke tekst echt tekent (Chromium, via het DevTools-protocol), dus ook als een
 *   `font-family` is gezet maar het bestand niet laadt;
 * - de maat van het klikvlak van een cel aan weerszijden van het omslagpunt van bord en dossier;
 * - de langste meldingen op een smal scherm, de sleutel van de bewaarde voortgang en de plaats
 *   van het blok "Algemeen".
 */

const CHECK = "Controleer oplossing";
const SHOW_SOLUTION = "Toon oplossing (alleen preview)";
const HINT = "Geef een hint";
const MIN_CONTRAST = 4.5;

/** Zet de klok op een datum uit het venster, zodat de test niet van de dag van vandaag afhangt. */
async function setClockInWindow(page: Page): Promise<string> {
  const html = await (await page.request.get("/")).text();
  const data = /<script type="application\/json" id="daily-puzzles">([\s\S]*?)<\/script>/.exec(html)?.[1];
  const date = Object.keys(JSON.parse(data ?? "{}") as Record<string, unknown>)[1];
  if (date === undefined) throw new Error("de startpagina heeft geen puzzels van de dag");
  await page.clock.setFixedTime(new Date(`${date}T11:00:00Z`));
  return date;
}

async function fontsReady(page: Page): Promise<void> {
  await page.evaluate(() => document.fonts.ready.then(() => undefined));
}

// --- Contrast uit de pixels --------------------------------------------------------------------

/** Een tekst op de pagina met het aandeel van zijn achtergrondpixels dat te weinig contrast geeft. */
interface Unreadable {
  text: string;
  where: string;
  share: number;
  worst: number;
}

/** Hoeveel van de pixels achter een tekst te weinig contrast mag geven: de rand van een cel of een tekening mag de tekst raken. */
const TOLERATED_SHARE = 0.1;

/**
 * UI-A11Y: meet het contrast van elke zichtbare tekst met wat er echt achter staat. De tekst
 * wordt transparant gemaakt, de pagina gefotografeerd, en per tekst worden de pixels in zijn
 * regels vergeleken met zijn kleur (WCAG). Geeft de teksten waarvan meer dan `TOLERATED_SHARE`
 * van de pixels onder 4,5 : 1 blijft, en het aantal gemeten teksten.
 */
async function measureReadability(page: Page, ignore = ""): Promise<{ texts: string[]; unreadable: Unreadable[] }> {
  await fontsReady(page);
  const nodes = await page.evaluate((ignoreSelector) => {
    const result: Array<{ text: string; where: string; color: number[]; rects: number[][] }> = [];
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    for (let node = walker.nextNode(); node !== null; node = walker.nextNode()) {
      const text = (node.textContent ?? "").trim();
      const element = node.parentElement;
      if (text === "" || element === null || element.closest(".visually-hidden, script, style, noscript") !== null) continue;
      if (ignoreSelector !== "" && element.matches(ignoreSelector)) continue;
      const style = getComputedStyle(element);
      if (style.visibility !== "visible" || style.display === "none") continue;
      const range = document.createRange();
      range.selectNodeContents(node);
      const rects = [...range.getClientRects()]
        .filter((rect) => rect.width >= 1 && rect.height >= 1)
        .map((rect) => [rect.left + window.scrollX, rect.top + window.scrollY, rect.width, rect.height]);
      if (rects.length === 0) continue;
      // De dekking van de tekst: haar eigen alpha maal die van elke voorouder.
      let opacity = 1;
      for (let up: Element | null = element; up !== null; up = up.parentElement) opacity *= Number(getComputedStyle(up).opacity);
      const [r = 0, g = 0, b = 0, a = 1] = (/rgba?\(([^)]*)\)/.exec(style.color)?.[1] ?? "").split(/[\s,/]+/).filter(Boolean).map(Number);
      result.push({ text, where: `${element.tagName.toLowerCase()}.${element.className}`, color: [r, g, b, a * opacity], rects });
    }
    // De tekst zelf valt weg; wat overblijft is de achtergrond, met alle lagen erover.
    const hide = document.createElement("style");
    hide.id = "tekst-weg";
    hide.textContent = "*,*::before,*::after{color:transparent!important;-webkit-text-fill-color:transparent!important;text-shadow:none!important;caret-color:transparent!important;text-decoration-color:transparent!important}";
    document.head.append(hide);
    return result;
  }, ignore);
  let image: Buffer;
  try {
    image = await page.screenshot({ fullPage: true, animations: "disabled" });
  } finally {
    await page.evaluate(() => document.getElementById("tekst-weg")?.remove());
  }
  const unreadable = await page.evaluate(
    async ({ base64, nodes: list, limit, min }) => {
      const bytes = Uint8Array.from(atob(base64), (char) => char.charCodeAt(0));
      const bitmap = await createImageBitmap(new Blob([bytes], { type: "image/png" }));
      const canvas = document.createElement("canvas");
      canvas.width = bitmap.width;
      canvas.height = bitmap.height;
      const context = canvas.getContext("2d", { willReadFrequently: true });
      if (context === null) throw new Error("geen canvas");
      context.drawImage(bitmap, 0, 0);
      const channel = (value: number): number => {
        const part = value / 255;
        return part <= 0.04045 ? part / 12.92 : ((part + 0.055) / 1.055) ** 2.4;
      };
      const luminance = (r: number, g: number, b: number): number => 0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(b);
      const found: Array<{ text: string; where: string; share: number; worst: number }> = [];
      for (const { text, where, color, rects } of list) {
        const [r = 0, g = 0, b = 0, alpha = 1] = color;
        let samples = 0;
        let bad = 0;
        let worst = Infinity;
        for (const [x = 0, y = 0, width = 0, height = 0] of rects) {
          const left = Math.max(0, Math.floor(x));
          const top = Math.max(0, Math.floor(y));
          const right = Math.min(bitmap.width, Math.ceil(x + width));
          const bottom = Math.min(bitmap.height, Math.ceil(y + height));
          if (right <= left || bottom <= top) continue;
          const data = context.getImageData(left, top, right - left, bottom - top).data;
          const step = Math.max(1, Math.floor(((right - left) * (bottom - top)) / 1500));
          for (let pixel = 0; pixel < data.length / 4; pixel += step) {
            const [br = 0, bg = 0, bb = 0] = [data[pixel * 4], data[pixel * 4 + 1], data[pixel * 4 + 2]];
            const fg = luminance(r * alpha + br * (1 - alpha), g * alpha + bg * (1 - alpha), b * alpha + bb * (1 - alpha));
            const back = luminance(br, bg, bb);
            const contrast = (Math.max(fg, back) + 0.05) / (Math.min(fg, back) + 0.05);
            samples += 1;
            if (contrast < min) bad += 1;
            worst = Math.min(worst, contrast);
          }
        }
        if (samples > 0 && bad / samples > limit) found.push({ text, where, share: bad / samples, worst });
      }
      return found;
    },
    { base64: image.toString("base64"), nodes, limit: TOLERATED_SHARE, min: MIN_CONTRAST },
  );
  return { texts: nodes.map(({ text }) => text), unreadable };
}

/**
 * Een kamernaam op een cel die ook gearceerd en gedimd is, of doorgestreept: de arcering, de
 * dimlaag en het kruis liggen onder of over de tekst en geven daar op de lijnen een contrast van
 * 3,4 en lager. Dat is bestaand gedrag van het bord (src/ui/board-css.ts, ongewijzigd in #168) en
 * staat als bevinding in het rapport; deze tests meten de rest van de pagina.
 */
const KNOWN_BOARD_LABELS = ".cell.blocked.dimmed .room-name, .cell.crossed .room-name";

async function expectReadable(page: Page, atLeast: number, ignore = ""): Promise<void> {
  const { texts, unreadable } = await measureReadability(page, ignore);
  expect(texts.length, "te weinig tekst gemeten").toBeGreaterThanOrEqual(atLeast);
  // De meting ziet ook de melding zelf, als er een is.
  const region = page.locator("[role=status]");
  const message = (await region.count()) === 0 ? "" : ((await region.first().textContent()) ?? "").trim();
  if (message !== "") expect(texts).toContain(message);
  expect(unreadable).toEqual([]);
}

/** De pagina's van de site, zoals stijl.spec.ts ze opent. */
interface SitePage {
  what: string;
  open: (page: Page) => Promise<void>;
  shows: string;
  noScript?: true;
}
const SITE_PAGES: SitePage[] = [
  { what: "de startpagina met puzzel", open: async (page) => { await setClockInWindow(page); await page.goto("/"); }, shows: "Het dossier" },
  { what: "de startpagina buiten het venster", open: async (page) => { await page.clock.setFixedTime(new Date("2100-01-01T12:00:00Z")); await page.goto("/"); }, shows: "Er is nog geen puzzel voor vandaag." },
  { what: "gemiddeld/", open: async (page) => { await setClockInWindow(page); await page.goto("/gemiddeld/"); }, shows: "Het dossier" },
  { what: "de testpuzzel feest-6x6", open: async (page) => { await page.goto(testPuzzleUrl("feest-6x6")); }, shows: "Het dossier" },
  { what: "de testpuzzel landhuis-6x6", open: async (page) => { await page.goto(testPuzzleUrl("landhuis-6x6")); }, shows: "Algemeen" },
  { what: "de spelregels", open: async (page) => { await page.goto("/spelregels/"); }, shows: "Blokkerende objecten" },
];

for (const { what, open, shows } of SITE_PAGES) {
  test(`UI-A11Y: ${what}: alle tekst heeft in de pixels die de browser tekent een contrast van minstens 4,5 : 1 met wat erachter staat`, async ({ page }) => {
    await open(page);
    await expect(page.getByText(shows, { exact: true })).toBeVisible();
    await expectReadable(page, 5);
  });
}

test.describe("zonder JavaScript", () => {
  test.use({ javaScriptEnabled: false });
  test("UI-A11Y: de startpagina zonder JavaScript: de tekst heeft in de pixels een contrast van minstens 4,5 : 1", async ({ page }) => {
    await page.goto("/");
    await expect(page.getByText("Zet JavaScript aan om de puzzel te spelen.", { exact: true })).toBeVisible();
    await expectReadable(page, 3);
  });
});

test("ALG: de pixelmeting vindt te lichte tekst, tekst op een donkere laag, tekst met een lage dekking en een laag in een pseudo-element, en laat goede tekst staan", async ({ page }) => {
  await page.setContent(`<body style="margin:0;background:#fff;font:20px sans-serif">
    <p style="color:#222">goed</p>
    <p style="color:#999">te licht</p>
    <p style="color:#222;opacity:.4">vaal</p>
    <p style="color:#222;position:relative"><span style="position:absolute;inset:0;z-index:-1;background:#666"></span>onder een laag</p>
    <p style="color:#222;position:relative" class="laag">via pseudo</p>
    <style>.laag::after{content:"";position:absolute;inset:0;background:rgba(40,40,40,.85)}</style>
    <div style="display:inline-block;background:linear-gradient(90deg,#fff,#222)"><p style="color:#222;margin:0;white-space:nowrap">op verloop</p></div>
  </body>`);
  const { unreadable } = await measureReadability(page);
  expect(unreadable.map(({ text }) => text)).toEqual(["te licht", "vaal", "onder een laag", "via pseudo", "op verloop"]);
  for (const { share } of unreadable) expect(share).toBeGreaterThan(TOLERATED_SHARE);
});

// --- Contrast in elke toestand van het spel ---------------------------------------------------

/** De oplossing van een golden fixture, uit src/fixtures/golden/<naam>.solution.json (de pagina krijgt hem niet). */
function solutionOf(name: string): Record<string, Cell> {
  const file = new URL(`../src/fixtures/golden/${name}.solution.json`, import.meta.url);
  return (JSON.parse(readFileSync(file, "utf8")) as { placements: Record<string, Cell> }).placements;
}
function alternativeOf(name: string): Record<string, Cell> {
  const file = new URL(`../src/fixtures/golden/${name}.golden.json`, import.meta.url);
  return (JSON.parse(readFileSync(file, "utf8")) as { alternativeSolution: { placements: Record<string, Cell> } }).alternativeSolution.placements;
}

const person = (page: Page, name: string) => page.getByRole("button", { name, exact: true });
const cellAt = (page: Page, [row, col]: Cell) => page.locator(`.cell[data-row="${row}"][data-col="${col}"]`);
const status = (page: Page) => page.getByRole("status");

async function placeAll(page: Page, placements: Record<string, Cell>): Promise<void> {
  for (const [name, at] of Object.entries(placements)) {
    await person(page, name).click();
    await cellAt(page, at).click();
  }
}

test("UI-A11Y: (UI-SELECT) op feest-6x6 blijft alle tekst leesbaar met een gekozen persoon, en onder de muis en met de focus op elk soort besturingselement", async ({ page }) => {
  await page.goto(testPuzzleUrl("feest-6x6"));
  await person(page, "Tess").click();
  await expect(person(page, "Tess")).toHaveAttribute("aria-pressed", "true");
  await expectReadable(page, 40);

  const targets = [
    person(page, "Joost"),
    page.getByRole("button", { name: CHECK, exact: true }),
    page.getByRole("button", { name: SHOW_SOLUTION, exact: true }),
    page.getByRole("link", { name: /spelregels/i }),
    page.getByRole("checkbox").first(),
    cellAt(page, [0, 0]),
  ];
  for (const target of targets) {
    await target.scrollIntoViewIfNeeded();
    await target.hover();
    await expectReadable(page, 40);
  }
  await page.mouse.move(0, 0);
  // Een toets zet de focus in de modus "focus-visible", ook als een element daarna met een aanroep de focus krijgt.
  await page.keyboard.press("Shift");
  for (const target of targets) {
    await target.focus();
    await expect(target).toBeFocused();
    await expectReadable(page, 40);
  }
});

test("UI-A11Y: (UI-TICK) op feest-6x6 blijft alle tekst leesbaar als elke clue van elke kaart is afgevinkt (doorgehaald)", async ({ page }) => {
  await page.goto(testPuzzleUrl("feest-6x6"));
  const ticks = page.getByRole("checkbox");
  const count = await ticks.count();
  expect(count).toBeGreaterThan(6);
  for (let index = 0; index < count; index += 1) await ticks.nth(index).check();
  await expect(page.locator(".clue-tick:checked")).toHaveCount(count);
  await expectReadable(page, 40);
});

test("UI-A11Y: (UI-MESSAGE) op feest-6x6 is elke melding in de statusregio leesbaar: de blokkerende cel, een onvolledig bord, een fout bord, een hint en de hint om te controleren", async ({ page }) => {
  await page.goto(testPuzzleUrl("feest-6x6"));
  const blocked = page.locator(".cell.blocked").first();
  await blocked.click();
  await expect(status(page)).toHaveText("Op dit object kan niemand staan.");
  await expectReadable(page, 40);

  await page.getByRole("button", { name: CHECK, exact: true }).click();
  await expect(status(page)).toHaveText("Plaats eerst alle zes personen.");
  await expectReadable(page, 40);

  await page.getByRole("button", { name: HINT, exact: true }).click();
  await expect(status(page)).toHaveText(/^Hint: /);
  await expectReadable(page, 40);

  await placeAll(page, alternativeOf("feest-6x6"));
  await page.getByRole("button", { name: CHECK, exact: true }).click();
  await expect(status(page)).toHaveText("Dat klopt nog niet. Loop de clues nog eens na.");
  await expectReadable(page, 40, KNOWN_BOARD_LABELS);

  await page.getByRole("button", { name: SHOW_SOLUTION, exact: true }).click();
  await page.getByRole("button", { name: HINT, exact: true }).click();
  await expect(status(page)).toHaveText('Hint: iedereen staat goed. Klik op "Controleer oplossing".');
  await expectReadable(page, 40, KNOWN_BOARD_LABELS);
});

test("UI-A11Y: (UI-LOCK) op feest-6x6 is na Opgelost alles leesbaar op het vergrendelde bord: de melding, de knoppen, het dossier, de legenda en het bord, ook onder de muis en met de focus", async ({ page }) => {
  await page.goto(testPuzzleUrl("feest-6x6"));
  await placeAll(page, solutionOf("feest-6x6"));
  await page.getByRole("button", { name: CHECK, exact: true }).click();
  await expect(status(page)).toHaveText(/^Opgelost\. /);
  await expectReadable(page, 40, KNOWN_BOARD_LABELS);

  for (const name of [CHECK, "Wis het bord", HINT, SHOW_SOLUTION]) {
    const button = page.getByRole("button", { name, exact: true });
    await button.scrollIntoViewIfNeeded();
    await button.hover();
    await expectReadable(page, 40, KNOWN_BOARD_LABELS);
  }
  await page.getByRole("button", { name: "Wis het bord", exact: true }).focus();
  await expectReadable(page, 40, KNOWN_BOARD_LABELS);
  await person(page, "Tess").click();
  await expect(person(page, "Tess")).toHaveAttribute("aria-pressed", "false");
  await expectReadable(page, 40, KNOWN_BOARD_LABELS);
});

test("UI-A11Y: (UI-BLOCK, UI-DIM, UI-CROSS) op landhuis-6x6 blijft de tekst van het bord leesbaar met geplaatste personen, gedimde en doorgestreepte cellen en blokkerende objecten", async ({ page }) => {
  await openTestPuzzle(page, "landhuis-6x6");
  await person(page, "Sophie").click();
  await cellAt(page, [1, 2]).click();
  await person(page, "Henk").click();
  await cellAt(page, [0, 5]).click();
  // Doorstrepen kan alleen als niemand gekozen is; cellen in kamers met een kamernaam en zonder object.
  for (const at of [[1, 1], [2, 0], [3, 3], [4, 4], [5, 5], [0, 0], [0, 1]] as Cell[]) await cellAt(page, at).click();
  await expect(page.locator(".cell.crossed").first()).toBeVisible();
  await expect(page.locator(".cell.dimmed").first()).toBeVisible();
  await expectReadable(page, 40, KNOWN_BOARD_LABELS);
});

// --- Welk lettertype er echt getekend wordt ----------------------------------------------------

/** Een element met tekst en de lettertypen die Chromium voor zijn tekst echt gebruikte. */
interface DrawnFont {
  tag: string;
  inChip: boolean;
  text: string;
  fonts: Array<{ family: string; custom: boolean }>;
}

/**
 * UI-FONTS: vraagt Chromium (DevTools-protocol, `CSS.getPlatformFontsForNode`) welk lettertype
 * de tekst van elk element echt tekent. Een `font-family` in de berekende stijl bewijst dat niet:
 * laadt het bestand niet of mist het een teken, dan tekent de browser een systeemfont.
 */
async function drawnFonts(page: Page, probe?: { tag: string; className: string; text: string }): Promise<DrawnFont[]> {
  await fontsReady(page);
  await page.evaluate((extra) => {
    if (extra !== undefined) {
      const element = document.createElement(extra.tag);
      element.className = extra.className;
      element.textContent = extra.text;
      document.body.append(element);
    }
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    for (let node = walker.nextNode(); node !== null; node = walker.nextNode()) {
      const element = node.parentElement;
      if ((node.textContent ?? "").trim() !== "" && element !== null && !["SCRIPT", "STYLE", "NOSCRIPT"].includes(element.tagName)) element.setAttribute("data-font-probe", "");
    }
  }, probe);
  const cdp = await page.context().newCDPSession(page);
  try {
    await cdp.send("DOM.enable");
    await cdp.send("CSS.enable");
    const { root } = await cdp.send("DOM.getDocument", { depth: 0 });
    const { nodeIds } = await cdp.send("DOM.querySelectorAll", { nodeId: root.nodeId, selector: "[data-font-probe]" });
    const found: DrawnFont[] = [];
    for (const nodeId of nodeIds) {
      const { fonts } = await cdp.send("CSS.getPlatformFontsForNode", { nodeId });
      const { outerHTML } = await cdp.send("DOM.getOuterHTML", { nodeId });
      const tag = /^<([a-z0-9]+)/.exec(outerHTML)?.[1] ?? "";
      found.push({
        tag,
        inChip: /^<[^>]*class="[^"]*\bchip\b/.test(outerHTML),
        text: outerHTML.replace(/<[^>]*>/g, "").slice(0, 40),
        fonts: fonts.map(({ familyName, isCustomFont }) => ({ family: familyName, custom: isCustomFont })),
      });
    }
    return found;
  } finally {
    await cdp.detach();
  }
}

function expectHouseFonts(found: DrawnFont[]): void {
  const wrong = found.flatMap(({ tag, inChip, text, fonts }) => {
    const expected = /^h[1-3]$/.test(tag) ? ["Fraunces"] : inChip ? ["Fraunces", "Inter"] : ["Inter"];
    return fonts.filter(({ family, custom }) => !custom || !expected.includes(family)).map(({ family, custom }) => `${tag} "${text}": ${family}${custom ? "" : " (systeemfont)"}`);
  });
  expect(wrong).toEqual([]);
  expect(new Set(found.flatMap(({ tag, fonts }) => (/^h[1-3]$/.test(tag) ? fonts.map(({ family }) => family) : []))), "geen kop getekend").toEqual(new Set(["Fraunces"]));
  expect(found.filter(({ tag }) => !/^h[1-3]$/.test(tag)).flatMap(({ fonts }) => fonts.map(({ family }) => family)), "geen tekst getekend").toContain("Inter");
}

for (const { what, open, shows } of SITE_PAGES) {
  test(`UI-FONTS: (UI-STYLE) ${what}: elke kop wordt echt in Fraunces getekend en alle andere tekst in Inter, in geen enkel teken een systeemfont`, async ({ page }) => {
    await open(page);
    await expect(page.getByText(shows, { exact: true })).toBeVisible();
    expectHouseFonts(await drawnFonts(page));
  });
}

test.describe("zonder JavaScript", () => {
  test.use({ javaScriptEnabled: false });
  test("UI-FONTS: (UI-STYLE) de startpagina zonder JavaScript wordt in Fraunces en Inter getekend, in geen enkel teken een systeemfont", async ({ page }) => {
    await page.goto("/");
    await expect(page.getByText("Zet JavaScript aan om de puzzel te spelen.", { exact: true })).toBeVisible();
    expectHouseFonts(await drawnFonts(page));
  });
});

test("UI-FONTS: de tekens van de zinnen, het bord en de titel (é ë ï è × · – … “ ” ’) staan in Inter en in Fraunces: geen enkel teken valt terug op een systeemfont", async ({ page }) => {
  await page.goto(testPuzzleUrl("feest-6x6"));
  const text = "Één ëlf ïgel è × 6 · 6 – “aanhalingstekens” ’s … x";
  const inter = await drawnFonts(page, { tag: "p", className: "", text });
  const probeInter = inter.find((entry) => entry.text === text.slice(0, 40));
  expect(probeInter?.fonts).toEqual([{ family: "Inter", custom: true }]);
  const serif = await drawnFonts(page, { tag: "h2", className: "dossier-title", text });
  const probeSerif = serif.filter((entry) => entry.text === text.slice(0, 40)).map(({ fonts }) => fonts);
  expect(probeSerif).toContainEqual([{ family: "Fraunces", custom: true }]);
});

// --- UI-MOBILE: het omslagpunt tussen gestapeld en naast elkaar --------------------------------

/**
 * UI-MOBILE, besluit V88: wat er op een punt van het scherm wordt aangeklikt, niet de omhullende
 * rechthoek van de knop. Geeft per cel de grootste afwijking: een vierkant van 44 × 44 pixels
 * midden in de cel, met zijn vier hoeken en zijn midden, moet de cel zelf raken.
 */
async function cellsMissingA44Square(page: Page): Promise<string[]> {
  return page.evaluate(() => {
    const missing: string[] = [];
    for (const cell of document.querySelectorAll<HTMLElement>(".board .cell")) {
      cell.scrollIntoView({ block: "center", inline: "center" });
      const rect = cell.getBoundingClientRect();
      const [centerX, centerY] = [rect.left + rect.width / 2, rect.top + rect.height / 2];
      const probes = [-1, 0, 1].flatMap((dx) => [-1, 0, 1].map((dy): [number, number] => [centerX + dx * 21.9, centerY + dy * 21.9]));
      const misses = probes.filter(([x, y]) => document.elementFromPoint(x, y)?.closest(".cell") !== cell);
      if (rect.width < 44 || rect.height < 44 || misses.length > 0) missing.push(`${cell.getAttribute("aria-label") ?? "cel"}: ${Math.round(rect.width)} × ${Math.round(rect.height)}, ${misses.length} van 9 punten raken een andere cel`);
    }
    return missing;
  });
}

/** Staan bord en dossier naast elkaar (het dossier rechts van het bord, en niet eronder)? */
async function sideBySide(page: Page): Promise<boolean> {
  return page.evaluate(() => {
    const board = document.querySelector(".board-section")?.getBoundingClientRect();
    const dossier = document.querySelector(".dossier")?.getBoundingClientRect();
    if (board === undefined || dossier === undefined) throw new Error("geen bord of dossier");
    return dossier.left >= board.right - 1;
  });
}

const OMSLAG_PUZZLES: Array<[string, string]> = [
  ["feest-6x6", testPuzzleUrl("feest-6x6")],
  ["landhuis-6x6", testPuzzleUrl("landhuis-6x6")],
  ["preview:gemiddeld:10", testSeedUrl("preview:gemiddeld:10")],
];
for (const [name, url] of OMSLAG_PUZZLES) {
  test(`UI-MOBILE: ${name}: op elke breedte van 390 tot 1400 pixels, ook net onder en net boven het omslagpunt, heeft elke cel een klikvlak van 44 × 44, steekt niets buiten het scherm en scrolt de pagina niet horizontaal`, async ({ page }) => {
    await page.goto(url);
    await fontsReady(page);
    // Zoek het omslagpunt: de kleinste breedte waarop bord en dossier naast elkaar staan.
    let [narrow, wide] = [390, 1400];
    await page.setViewportSize({ width: narrow, height: 900 });
    expect(await sideBySide(page), "op 390 staan bord en dossier boven elkaar").toBe(false);
    await page.setViewportSize({ width: wide, height: 900 });
    expect(await sideBySide(page), "op 1400 staan bord en dossier naast elkaar").toBe(true);
    while (wide - narrow > 1) {
      const middle = Math.floor((narrow + wide) / 2);
      await page.setViewportSize({ width: middle, height: 900 });
      if (await sideBySide(page)) wide = middle;
      else narrow = middle;
    }
    const widths = [...new Set([390, 400, 480, 600, 768, narrow - 1, narrow, wide, wide + 1, 1000, 1100, 1280, 1400])].sort((a, b) => a - b);
    expect(wide, "het omslagpunt ligt tussen 600 en 1100 pixels").toBeGreaterThan(600);
    expect(wide).toBeLessThan(1100);
    for (const width of widths) {
      await page.setViewportSize({ width, height: 900 });
      expect(await cellsMissingA44Square(page), `bij ${width} pixels breed`).toEqual([]);
      const overflow = await page.evaluate(() => {
        const viewport = document.documentElement.clientWidth;
        const outside = [...document.querySelectorAll("button, input, li, h1, h2, h3, p, [role=status], .board, .dossier")].filter((element) => {
          const rect = element.getBoundingClientRect();
          return rect.width > 0 && (rect.left < -1 || rect.right > viewport + 1) && element.closest(".visually-hidden") === null;
        });
        return { scroll: Math.max(document.documentElement.scrollWidth, document.body.scrollWidth) - viewport, outside: outside.map((element) => `${element.tagName.toLowerCase()}.${element.className}`) };
      });
      expect(overflow, `bij ${width} pixels breed`).toEqual({ scroll: expect.any(Number), outside: [] });
      expect(overflow.scroll, `bij ${width} pixels breed scrolt de pagina horizontaal`).toBeLessThanOrEqual(0);
    }
  });
}

// --- UI-MESSAGE, UI-MOBILE: lange meldingen op een smal scherm ----------------------------------

const MESSAGE_PUZZLES: Array<[string, string]> = [
  ...GOLDEN_NAMES.map((name): [string, string] => [name, testPuzzleUrl(name)]),
  ...["preview:1", "preview:2", "preview:3", "preview:gemiddeld:1", "preview:gemiddeld:2", "preview:gemiddeld:3"].map((seed): [string, string] => [seed, testSeedUrl(seed)]),
];

/** De statusregio past binnen het scherm, is niet afgeknipt en ligt niet onder of over een ander element. */
async function expectMessageFits(page: Page, what: string): Promise<void> {
  const fit = await page.evaluate(() => {
    const region = document.querySelector<HTMLElement>("[role=status]");
    if (region === null) throw new Error("geen statusregio");
    region.scrollIntoView({ block: "center" });
    const rect = region.getBoundingClientRect();
    const viewport = document.documentElement.clientWidth;
    const probe = (x: number, y: number): boolean => {
      const hit = document.elementFromPoint(x, y);
      return hit === null || region.contains(hit) || hit.contains(region);
    };
    return {
      inside: rect.left >= -1 && rect.right <= viewport + 1,
      clipped: region.scrollWidth > region.clientWidth + 1 || region.scrollHeight > region.clientHeight + 1,
      scroll: Math.max(document.documentElement.scrollWidth, document.body.scrollWidth) - viewport,
      // Drie punten in de regel: links, midden, rechts, op de eerste en de laatste regel.
      covered: [rect.left + 2, rect.left + rect.width / 2, rect.right - 2].flatMap((x) => [rect.top + 2, rect.bottom - 2].map((y) => probe(x, y))).includes(false),
      lines: Math.round(rect.height / Number.parseFloat(getComputedStyle(region).lineHeight)),
    };
  });
  expect(fit, what).toEqual({ inside: true, clipped: false, scroll: expect.any(Number), covered: false, lines: expect.any(Number) });
  expect(fit.scroll, `${what}: de pagina scrolt horizontaal`).toBeLessThanOrEqual(0);
}

for (const width of [390, 1280]) {
  test(`UI-MESSAGE: (UI-MOBILE) op ${width} pixels breed past elke melding in de statusregio: Opgelost met elk kamer- en namenpaar van de testpuzzels, de hint en de andere meldingen, zonder af te knippen of horizontaal te scrollen`, async ({ page }) => {
    await page.setViewportSize({ width, height: 844 });
    let longest = "";
    for (const [name, url] of MESSAGE_PUZZLES) {
      await page.goto(url);
      await fontsReady(page);
      await page.getByRole("button", { name: CHECK, exact: true }).click();
      await expectMessageFits(page, `${name}: onvolledig`);
      if ((await page.locator(".cell.blocked").count()) > 0) {
        await page.locator(".cell.blocked").first().click();
        await expectMessageFits(page, `${name}: blokkerend object`);
      }
      await page.getByRole("button", { name: HINT, exact: true }).click();
      await expectMessageFits(page, `${name}: hint`);
      await page.getByRole("button", { name: SHOW_SOLUTION, exact: true }).click();
      await page.getByRole("button", { name: CHECK, exact: true }).click();
      const message = (await status(page).textContent()) ?? "";
      expect(message, name).toMatch(/^Opgelost\. /);
      await expectMessageFits(page, `${name}: opgelost`);
      if (message.length > longest.length) longest = message;
    }
    expect(longest.length, "de langste melding is lang genoeg om iets te bewijzen").toBeGreaterThan(80);
  });
}

// --- UI-SAVE: de sleutel van de bewaarde voortgang blijft gelijk ----------------------------------

const MONTHS = ["januari", "februari", "maart", "april", "mei", "juni", "juli", "augustus", "september", "oktober", "november", "december"];
const storedKeys = (page: Page) => page.evaluate(() => Object.keys(window.localStorage).sort());

test("UI-SAVE: de voortgang van een testpuzzel staat nog onder dezelfde sleutel, en een herlading zet de plaatsing en het vinkje terug, maar kiest niemand", async ({ page }) => {
  await page.goto(testPuzzleUrl("feest-6x6"));
  const at: Cell = solutionOf("feest-6x6").Tess ?? [0, 0];
  await person(page, "Tess").click();
  await cellAt(page, at).click();
  await page.getByRole("checkbox", { name: "Zat op een kruk.", exact: true }).check();
  await person(page, "Femke").click();
  expect(await storedKeys(page)).toEqual(["murdoku-voortgang:feest-6x6"]);

  await page.reload();
  await expect(page.locator('.person-card[data-person="Tess"]')).toContainText(`Rij ${at[0] + 1}, kolom ${at[1] + 1}`);
  await expect(page.getByRole("checkbox", { name: "Zat op een kruk.", exact: true })).toBeChecked();
  await expect(page.locator('.person-select[aria-pressed="true"]')).toHaveCount(0);
  expect(await storedKeys(page)).toEqual(["murdoku-voortgang:feest-6x6"]);
});

for (const [what, path, prefix] of [
  ["de makkelijke puzzel van de dag", "/", "murdoku-voortgang:"],
  ["de gemiddelde puzzel van de dag", "/gemiddeld/", "murdoku-voortgang:gemiddeld:"],
] as const) {
  test(`UI-SAVE: (UI-HEAD) ${what}: de titel bestaat uit gewone tekens en spaties, en de voortgang staat onder de sleutel "${prefix}Puzzel van …"`, async ({ page }) => {
    const date = await setClockInWindow(page);
    await page.goto(path);
    const [year, month, day] = date.split("-").map(Number);
    const title = `Puzzel van ${day} ${MONTHS[(month ?? 1) - 1]} ${year}`;
    // De titel mag op een smal scherm over twee regels breken, maar de tekst zelf blijft gelijk: geen harde spatie, geen zachte afbreekstreep, geen regeleinde.
    expect(await page.getByRole("heading", { level: 1 }).evaluate((heading) => heading.textContent)).toBe(title);
    await page.locator(".person-select").first().click();
    await page.locator(".cell:not(.blocked)").first().click();
    expect(await storedKeys(page)).toEqual([`${prefix}${title}`]);
  });
}

// --- UI-DOSSIER, UI-GLOBAL: de plaats van de kaarten op het scherm ---------------------------------

/** De doos van elke persoonskaart en van het blok "Algemeen", in paginacoördinaten. */
async function dossierBoxes(page: Page) {
  return page.evaluate(() => {
    const box = (element: Element) => {
      const { left, top, right, bottom } = element.getBoundingClientRect();
      return { left: left + window.scrollX, top: top + window.scrollY, right: right + window.scrollX, bottom: bottom + window.scrollY };
    };
    const dossier = document.querySelector(".dossier");
    if (dossier === null) throw new Error("geen dossier");
    return {
      dossier: box(dossier),
      cards: [...document.querySelectorAll(".person-card")].map(box),
      global: [...document.querySelectorAll(".global-clues")].map(box),
      algemeen: [...document.querySelectorAll("h1, h2, h3, h4, h5, h6")].filter((heading) => heading.textContent === "Algemeen").length,
    };
  });
}

for (const width of [390, 899, 900, 1280]) {
  test(`UI-DOSSIER: (UI-GLOBAL) op ${width} pixels breed staan de kaarten van landhuis-6x6 op het scherm in de volgorde van de puzzel en staat "Algemeen" onder de laatste kaart`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    const puzzle = await openTestPuzzle(page, "landhuis-6x6");
    await fontsReady(page);
    const { cards, global, algemeen, dossier } = await dossierBoxes(page);
    expect(cards).toHaveLength(puzzle.persons.length);
    expect(algemeen, 'precies één kop "Algemeen"').toBe(1);
    expect(global).toHaveLength(1);
    // De beeldvolgorde is leesvolgorde: elke volgende kaart staat lager, of op dezelfde hoogte rechts van de vorige.
    for (const [index, card] of cards.entries()) {
      const previous = cards[index - 1];
      if (previous === undefined) continue;
      const sameRow = Math.abs(card.top - previous.top) <= 1;
      expect(sameRow ? card.left >= previous.right - 1 : card.top >= previous.bottom - 1, `kaart ${index + 1} staat niet na kaart ${index}`).toBe(true);
    }
    // Het blok "Algemeen" staat na de laatste kaart: onder elke persoonskaart, en binnen het dossier.
    const [block] = global;
    if (block === undefined) throw new Error("geen blok Algemeen");
    expect(block.top).toBeGreaterThanOrEqual(Math.max(...cards.map(({ bottom }) => bottom)) - 1);
    expect(block.bottom).toBeLessThanOrEqual(dossier.bottom + 1);
    await expect(page.locator(".global-clues").getByRole("checkbox")).toHaveCount(puzzle.globalClues.length);
    await expect(page.locator(".person-card").getByText("Algemeen")).toHaveCount(0);
  });
}

for (const name of ["atelier-6x6", "tuinhuis-4x4"]) {
  test(`UI-GLOBAL: ${name} heeft geen globale clues: geen kop "Algemeen", geen blok en geen leeg vak onder de laatste kaart`, async ({ page }) => {
    const puzzle = await openTestPuzzle(page, name);
    expect(puzzle.globalClues).toHaveLength(0);
    await fontsReady(page);
    const { cards, global, algemeen, dossier } = await dossierBoxes(page);
    expect(cards).toHaveLength(puzzle.persons.length);
    expect(algemeen).toBe(0);
    expect(global).toHaveLength(0);
    await expect(page.getByText("Algemeen")).toHaveCount(0);
    await expect(page.locator('[aria-label="Algemeen"]')).toHaveCount(0);
    // Niets met een eigen vlak, rand of hoogte onder de laatste kaart: het dossier eindigt waar zijn laatste kaart eindigt.
    expect(dossier.bottom - Math.max(...cards.map(({ bottom }) => bottom))).toBeLessThanOrEqual(2);
    // Elk element in het dossier is een kop, een kaart of een onderdeel van een kaart.
    const strangers = await page.locator(".dossier *").evaluateAll((elements) =>
      elements
        .filter((element) => element.closest(".person-card") === null && !element.matches(".dossier-title, .person-cards"))
        .map((element) => `${element.tagName.toLowerCase()}.${element.className}`),
    );
    expect(strangers).toEqual([]);
  });
}

// --- UI-SELECT, UI-LEVEL: kiezen verspringt niets en is ook zonder kleur te zien ----------------------

/**
 * Het aantal pixels dat twee foto's van hetzelfde element zichtbaar verschilt (een verschil van
 * meer dan 40 in een kleurkanaal). Foto's van een andere afmeting verschillen overal. Gelijke
 * foto's kunnen in bytes afwijken door afronding aan de rand van een vlak; dat telt niet mee.
 */
async function differingPixels(page: Page, first: Buffer, second: Buffer): Promise<number> {
  return page.evaluate(
    async ({ a, b }) => {
      const draw = async (base64: string) => {
        const bitmap = await createImageBitmap(new Blob([Uint8Array.from(atob(base64), (char) => char.charCodeAt(0))], { type: "image/png" }));
        const canvas = document.createElement("canvas");
        canvas.width = bitmap.width;
        canvas.height = bitmap.height;
        const context = canvas.getContext("2d", { willReadFrequently: true });
        if (context === null) throw new Error("geen canvas");
        context.drawImage(bitmap, 0, 0);
        return { width: bitmap.width, height: bitmap.height, data: context.getImageData(0, 0, bitmap.width, bitmap.height).data };
      };
      const [one, two] = [await draw(a), await draw(b)];
      if (one.width !== two.width || one.height !== two.height) return Number.POSITIVE_INFINITY;
      let count = 0;
      for (let index = 0; index < one.data.length; index += 4) {
        if ([0, 1, 2].some((channel) => Math.abs((one.data[index + channel] ?? 0) - (two.data[index + channel] ?? 0)) > 40)) count += 1;
      }
      return count;
    },
    { a: first.toString("base64"), b: second.toString("base64") },
  );
}

/** Waar alles op de pagina staat: elke kaart, knop, het bord en de hoogte van de pagina. */
async function layoutOfPage(page: Page) {
  return page.evaluate(() => {
    const box = (element: Element) => {
      // Een vorm in een portret staat vast in haar svg en telt als die svg: haar eigen plaats wijkt na scrollen door afronding soms 0,01 pixel af. Elke andere vorm, zoals op het bord, telt zelf.
      const { left, top, width, height } = (element.closest("svg.portrait") ?? element).getBoundingClientRect();
      return [left + window.scrollX, top + window.scrollY, width, height].map((value) => Math.round(value * 100) / 100);
    };
    return {
      height: document.documentElement.scrollHeight,
      width: document.documentElement.scrollWidth,
      elements: [...document.querySelectorAll(".page-head *, .board-section *, .dossier *")].map((element) => `${element.tagName}.${element.className} ${box(element).join(",")}`),
    };
  });
}

for (const width of [390, 900, 1280]) {
  test(`UI-SELECT: op ${width} pixels breed verspringt er niets op de pagina als de persoon in het midden van het dossier wordt gekozen, opgeheven en vervangen`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await openTestPuzzle(page, "landhuis-6x6");
    await fontsReady(page);
    const before = await layoutOfPage(page);
    const names = await page.locator(".person-card").evaluateAll((cards) => cards.map((card) => card.getAttribute("data-person") ?? ""));
    const [middle, other] = [names[Math.floor(names.length / 2)] ?? "", names[1] ?? ""];
    await person(page, middle).click();
    await expect(person(page, middle)).toHaveAttribute("aria-pressed", "true");
    expect(await layoutOfPage(page), "kiezen").toEqual(before);
    await person(page, other).click();
    await expect(person(page, other)).toHaveAttribute("aria-pressed", "true");
    await expect(person(page, middle)).toHaveAttribute("aria-pressed", "false");
    expect(await layoutOfPage(page), "een andere kiezen").toEqual(before);
    await person(page, other).click();
    await expect(page.locator('.person-select[aria-pressed="true"]')).toHaveCount(0);
    expect(await layoutOfPage(page), "opheffen").toEqual(before);
  });
}

test("UI-SELECT: (UI-A11Y) ook in de kleuren die het systeem afdwingt (forced-colors) ziet de kaart van de gekozen persoon er anders uit dan zonder keuze, ook zonder de focusring van de klik", async ({ page }) => {
  await page.emulateMedia({ forcedColors: "active" });
  await openTestPuzzle(page, "feest-6x6");
  await fontsReady(page);
  // De browser tekent in forced-colors zelf een andere ring om een ingedrukte knop; de test kijkt daarom naar de kaart zonder de knop.
  await page.addStyleTag({ content: ".person-select{opacity:0}" });
  const card = page.locator('.person-card[data-person="Tess"]');
  const without = await card.screenshot();
  expect(await differingPixels(page, await card.screenshot(), without), "twee foto's van dezelfde kaart zijn gelijk").toBe(0);
  await person(page, "Tess").click();
  await expect(person(page, "Tess")).toHaveAttribute("aria-pressed", "true");
  // De klik laat de focus op de knop staan; die ring hoort bij de focus en niet bij de keuze.
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
  await page.mouse.move(0, 0);
  const chosen = await card.screenshot();
  expect(await differingPixels(page, chosen, without), "de gekozen kaart is in forced-colors niet te onderscheiden").toBeGreaterThan(100);
});

for (const [what, path, own] of [
  ["de startpagina", "/", "Makkelijk"],
  ["gemiddeld/", "/gemiddeld/", "Gemiddeld"],
] as const) {
  test(`UI-LEVEL: (UI-A11Y) ook in de kleuren die het systeem afdwingt (forced-colors) is op ${what} de graad "${own}" te herkennen: de graadkiezer ziet er anders uit als de andere link de gekozen is`, async ({ page }) => {
    await page.emulateMedia({ forcedColors: "active" });
    await setClockInWindow(page);
    await page.goto(path);
    await fontsReady(page);
    const nav = page.getByRole("navigation", { name: "Graad", exact: true });
    const current = await nav.screenshot();
    expect(await differingPixels(page, await nav.screenshot(), current), "twee foto's van dezelfde graadkiezer zijn gelijk").toBe(0);
    // Dezelfde pagina, maar de andere link is de gekozen: zo verschilt alleen de stijl van de gekozen graad.
    await nav.evaluate((element) => {
      for (const link of element.querySelectorAll("a")) {
        if (link.hasAttribute("aria-current")) link.removeAttribute("aria-current");
        else link.setAttribute("aria-current", "page");
      }
    });
    expect(await differingPixels(page, await nav.screenshot(), current), `de gekozen graad "${own}" is in forced-colors niet te onderscheiden`).toBeGreaterThan(40);
  });
}
