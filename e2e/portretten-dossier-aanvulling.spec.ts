import { parsePuzzle, type Puzzle } from "../src/model/puzzle.js";
import { renderPortraits } from "../src/ui/portrait.js";
import { LINK } from "../src/ui/style.js";
import { expect, test, type Page } from "./fixtures.js";
import { golden, openTestPuzzle } from "./testpuzzels.js";

/*
 * Aanvulling van de tester op e2e/portretten-dossier.spec.ts voor story #170 (spec UI-DOSSIER,
 * UI-PORTRAIT, UI-SELECT, UI-KEYS, UI-A11Y, UI-MOBILE, UI-SAVE, G-4). Het eerste bestand toetst feest-6x6 en
 * landhuis-6x6; dit bestand dekt wat daar niet in zit: het slachtoffer als laatste kaart, de
 * kleuren die Windows hoog contrast afdwingt, de plek die de knop echt aanklikbaar maakt, een
 * tik op een aanraakscherm, en de twee pagina's van de dag. Elke test laadt één pagina of twee
 * en draait in beide viewports van UI-MOBILE, tenzij hij zelf zegt dat hij er één gebruikt.
 */

/** `#RRGGBB` zoals de browser een kleur teruggeeft: `rgb(r, g, b)`. */
function rgb(hex: string): string {
  const value = Number.parseInt(hex.slice(1), 16);
  return `rgb(${value >> 16}, ${(value >> 8) & 255}, ${value & 255})`;
}

/** De knop van een persoon in het dossier (UI-SELECT): zijn portret. */
function person(page: Page, name: string) {
  return page.getByRole("button", { name, exact: true });
}

/** De kaart met de kop van een persoon. */
function card(page: Page, name: string) {
  return page.locator(".person-card").filter({ has: page.getByRole("heading", { level: 3, name, exact: true }) });
}

/** De kleur van de lijst om het portret op elke kaart, op naam, en of die lijst een dikte heeft. */
function frames(page: Page) {
  return page.locator(".person-card").evaluateAll((cards) =>
    cards.map((item) => {
      const style = getComputedStyle(item.querySelector(".portrait-frame") as HTMLElement);
      return { name: item.getAttribute("data-person") ?? "", color: style.borderTopColor, width: Number.parseFloat(style.borderTopWidth), style: style.borderTopStyle };
    }),
  );
}

/** De tekening op elke kaart, zoals de browser haar heeft gemaakt, op naam. */
function shownPortraits(page: Page): Promise<Record<string, string>> {
  return page
    .locator(".person-card")
    .evaluateAll((cards) => Object.fromEntries(cards.map((item) => [item.getAttribute("data-person") ?? "", item.querySelector(".person-select svg")?.outerHTML ?? ""])));
}

/** De tekening die de tekencode kiest, zoals de browser haar teruggeeft. */
function drawnBy(page: Page, puzzle: Puzzle): Promise<Record<string, string>> {
  const svgs = renderPortraits(puzzle.persons);
  return page.evaluate(
    ({ names, markup }) => {
      const holder = document.createElement("div");
      return Object.fromEntries(
        names.map((name, index) => {
          holder.innerHTML = markup[index] ?? "";
          return [name, holder.innerHTML];
        }),
      );
    },
    { names: puzzle.persons.map((item) => item.name), markup: svgs },
  );
}

// --- UI-PORTRAIT, UI-KEYS: het slachtoffer is de laatste kaart -----------------------------------

test("UI-PORTRAIT: in atelier-6x6 heeft alleen de laatste kaart (Victor, het slachtoffer) de lijst van het slachtoffer, ook gekozen, en de tabvolgorde van de portretten is die van persons (UI-KEYS)", async ({ page }) => {
  const puzzle = await openTestPuzzle(page, "atelier-6x6");
  const names = puzzle.persons.map((item) => item.name);
  expect(puzzle.persons.at(-1)?.role).toBe("victim");

  const before = await frames(page);
  expect(before.map(({ name }) => name)).toEqual(names);
  expect(before.every(({ style, width }) => style === "solid" && width >= 1)).toBe(true);
  expect(before.filter(({ color }) => color === rgb(LINK)).map(({ name }) => name)).toEqual([names.at(-1)]);
  await expect(card(page, names.at(-1) ?? "").getByText("Slachtoffer", { exact: true })).toBeVisible();
  await expect(page.getByText("Slachtoffer", { exact: true })).toHaveCount(1);

  // Met alleen Tab langs de portretten: dezelfde volgorde als de kaarten, dus het slachtoffer als laatste.
  const visited: string[] = [];
  for (let presses = 0; presses < 80 && visited.length < names.length; presses++) {
    await page.keyboard.press("Tab");
    const focused = await page.evaluate(() => (document.activeElement?.matches(".person-select") ? (document.activeElement.closest(".person-card")?.getAttribute("data-person") ?? "") : ""));
    if (focused !== "") visited.push(focused);
  }
  expect(visited).toEqual(names);

  // Het slachtoffer gekozen met het toetsenbord: nog steeds precies één kaart met de lijst, nu ook gekozen.
  await page.keyboard.press("Enter");
  await expect(person(page, names.at(-1) ?? "")).toHaveAttribute("aria-pressed", "true");
  await expect(page.locator('[aria-pressed="true"]')).toHaveCount(1);
  expect(await frames(page)).toEqual(before);
});

// --- UI-A11Y, UI-SELECT: hoog contrast (forced-colors) -------------------------------------------

test("UI-SELECT: in hoog contrast (forced-colors) blijft de gekozen kaart herkenbaar zonder kleur, en de focusrand en de lijst van het portret blijven zichtbaar (UI-A11Y)", async ({ page }) => {
  await page.emulateMedia({ forcedColors: "active" });
  await openTestPuzzle(page, "feest-6x6");
  expect(await page.evaluate(() => matchMedia("(forced-colors: active)").matches)).toBe(true);

  const look = (name: string) =>
    card(page, name).evaluate((item) => {
      const frame = getComputedStyle(item.querySelector(".portrait-frame") as HTMLElement);
      const button = item.querySelector(".person-select") as HTMLElement;
      const outline = getComputedStyle(button);
      const itself = getComputedStyle(item);
      return {
        cardBorder: `${itself.borderTopStyle} ${itself.borderTopWidth}`,
        frameBorder: `${frame.borderTopStyle} ${frame.borderTopWidth}`,
        outlineStyle: outline.outlineStyle,
        outlineWidth: Number.parseFloat(outline.outlineWidth),
        outlineColor: outline.outlineColor,
        visible: (item.querySelector(".portrait") as SVGElement).getBoundingClientRect().width > 0,
      };
    });

  const [eva, tess] = [await look("Eva"), await look("Tess")];
  // De lijst van het slachtoffer is er ook zonder eigen kleur dikker dan die van een verdachte, en de rol staat in tekst.
  expect(eva.frameBorder).not.toBe(tess.frameBorder);
  expect(tess.frameBorder).toMatch(/^solid [1-9]/);
  await expect(card(page, "Eva").getByText("Slachtoffer", { exact: true })).toBeVisible();
  expect(eva.visible && tess.visible).toBe(true);

  // Zonder keuze verschilt de kaart van Tess van die van een gekozen Tess in iets anders dan kleur.
  await person(page, "Tess").click();
  await expect(person(page, "Tess")).toHaveAttribute("aria-pressed", "true");
  const chosen = await look("Tess");
  expect(chosen.cardBorder, "de rand van de gekozen kaart wijkt af, ook in hoog contrast").not.toBe(tess.cardBorder);
  expect(chosen.visible).toBe(true);

  // De focusrand van het portret.
  await person(page, "Femke").focus();
  await page.keyboard.press("Tab");
  await page.keyboard.press("Shift+Tab");
  await expect(person(page, "Femke")).toBeFocused();
  const focused = await look("Femke");
  expect(focused.outlineStyle).not.toBe("none");
  expect(focused.outlineWidth).toBeGreaterThanOrEqual(2);
  expect(focused.outlineColor).not.toMatch(/rgba\(\d+, \d+, \d+, 0\)|transparent/);
});

// --- UI-SELECT, UI-MOBILE: wat er op het portret wordt aangeklikt --------------------------------

test("UI-SELECT: elk punt van het portret, ook dicht bij de hoeken en de rand, is de knop van die persoon; de knop heeft een vlak van 44 × 44 pixels en de kaart verspringt niet door het kiezen (UI-MOBILE, UI-A11Y)", async ({ page }) => {
  const puzzle = await openTestPuzzle(page, "villa-6x6");
  for (const { name } of puzzle.persons) {
    const button = person(page, name);
    await button.scrollIntoViewIfNeeded();
    const measure = () =>
      page.evaluate((who) => {
        const target = [...document.querySelectorAll<HTMLElement>(".person-select")].find((element) => element.getAttribute("aria-label") === who) as HTMLElement;
        const rect = target.getBoundingClientRect();
        const info = ((target.closest(".person-card") as HTMLElement).querySelector(".person-info") as HTMLElement).getBoundingClientRect();
        const hits: string[] = [];
        // Een raster over de hele knop, met drie pixels marge: de hoeken van de knop zijn afgerond.
        for (const fx of [0, 0.25, 0.5, 0.75, 1]) {
          for (const fy of [0, 0.25, 0.5, 0.75, 1]) {
            const x = rect.left + 3 + fx * (rect.width - 6);
            const y = rect.top + 3 + fy * (rect.height - 6);
            const hit = document.elementFromPoint(x, y);
            if (hit === null || hit.closest(".person-select") !== target) hits.push(`${fx},${fy}: ${hit?.tagName ?? "niets"}.${hit?.getAttribute("class") ?? ""}`);
          }
        }
        // Het vierkant van 44 × 44 in het midden: elk hoekpunt is de knop.
        const [cx, cy] = [rect.left + rect.width / 2, rect.top + rect.height / 2];
        const square = [[-21.5, -21.5], [21.5, -21.5], [-21.5, 21.5], [21.5, 21.5]].map(([dx, dy]) => document.elementFromPoint(cx + (dx ?? 0), cy + (dy ?? 0))?.closest(".person-select") === target);
        return { box: [rect.x, rect.y, rect.width, rect.height].map((value) => Math.round(value * 100) / 100), info: [info.x, info.y, info.width].map((value) => Math.round(value * 100) / 100), hits, square, width: rect.width, height: rect.height };
      }, name);
    const before = await measure();
    expect(before.hits, `${name}: punten die de knop niet raken`).toEqual([]);
    expect(before.square, `${name}: vierkant van 44 × 44`).toEqual([true, true, true, true]);
    expect(Math.min(before.width, before.height), name).toBeGreaterThanOrEqual(44);

    // Een klik in de hoek van het portret kiest de persoon, en niets verspringt.
    await button.click({ position: { x: 3, y: 3 } });
    await expect(button).toHaveAttribute("aria-pressed", "true");
    const after = await measure();
    expect(after.box, `${name}: de knop verspringt door het kiezen`).toEqual(before.box);
    expect(after.info, `${name}: de tekst verspringt door het kiezen`).toEqual(before.info);
    await button.click({ position: { x: before.width - 3, y: before.height - 3 } });
    await expect(button).toHaveAttribute("aria-pressed", "false");
  }
});

// --- UI-SELECT: aanraken --------------------------------------------------------------------------

test.describe("aanraakscherm", () => {
  test.beforeEach(() => {
    test.info().skip(test.info().project.name !== "chromium-390x844", "één viewport is genoeg: een telefoon is 390 pixels breed");
  });
  test.use({ hasTouch: true, isMobile: true, viewport: { width: 390, height: 844 } });

  test("UI-SELECT: een tik op het portret kiest de persoon, nog een tik heft de keuze op, twee snelle tikken geven twee wisselingen zonder inzoomen, en een tik in de hoek van het portret telt ook", async ({ page }) => {
    await openTestPuzzle(page, "feest-6x6");
    const tess = person(page, "Tess");
    await tess.scrollIntoViewIfNeeded();
    await tess.tap();
    await expect(tess).toHaveAttribute("aria-pressed", "true");
    await tess.tap();
    await expect(tess).toHaveAttribute("aria-pressed", "false");

    // Twee snelle tikken op dezelfde plek: gekozen en weer niet gekozen, en de pagina zoomt niet in.
    const box = await tess.boundingBox();
    expect(box).not.toBeNull();
    const [x, y] = [(box?.x ?? 0) + (box?.width ?? 0) / 2, (box?.y ?? 0) + (box?.height ?? 0) / 2];
    await page.touchscreen.tap(x, y);
    await page.touchscreen.tap(x, y);
    await expect(tess).toHaveAttribute("aria-pressed", "false");
    await expect(page.locator('[aria-pressed="true"]')).toHaveCount(0);
    expect(await page.evaluate(() => window.visualViewport?.scale)).toBe(1);

    // Een tik vlak bij de rand van het portret.
    await page.touchscreen.tap((box?.x ?? 0) + 3, (box?.y ?? 0) + 3);
    await expect(tess).toHaveAttribute("aria-pressed", "true");
    // Kiezen van een tweede persoon: er is er hoogstens één gekozen.
    await person(page, "Ruben").tap();
    await expect(person(page, "Ruben")).toHaveAttribute("aria-pressed", "true");
    await expect(page.locator('[aria-pressed="true"]')).toHaveCount(1);
    // Er is geen tekst geselecteerd door het tikken.
    expect(await page.evaluate(() => window.getSelection()?.toString())).toBe("");
  });
});

// --- UI-DAILY, UI-PORTRAIT, G-4: de pagina's van de dag -------------------------------------------

/** De puzzels van de dag op de pagina `path`, per datum, uit de HTML die de build schreef. */
async function dailyData(page: Page, path: string): Promise<Record<string, unknown>> {
  const html = await (await page.request.get(path)).text();
  const data = /<script type="application\/json" id="daily-puzzles">([\s\S]*?)<\/script>/.exec(html)?.[1];
  if (data === undefined) throw new Error(`${path} heeft geen #daily-puzzles`);
  return JSON.parse(data) as Record<string, unknown>;
}

for (const [path, level] of [["/", "makkelijk"], ["/gemiddeld/", "gemiddeld"]] as const) {
  test(`UI-PORTRAIT: de ${level}e puzzel van de dag (${path}) toont op elke kaart het portret van de persoon, zonder badge, met de lijst van het slachtoffer, gelijk na herladen, en zonder dat er iets over portretten wordt bewaard (UI-SAVE, G-4)`, async ({ page }) => {
    const data = await dailyData(page, path);
    const raw = JSON.stringify(data);
    // Het formaat kent geen portret (G-5): er staat niets over een portret op de pagina.
    expect(raw).not.toMatch(/portrait|portret|hairstyle|haircolor|skin|beard|glasses/i);

    // Een datum midden in het venster, zodat de test niet afhangt van het moment waarop hij draait.
    const date = Object.keys(data)[1] ?? "";
    await page.clock.setFixedTime(new Date(`${date}T11:00:00Z`));
    await page.goto(path);
    const parsed = parsePuzzle(JSON.stringify(data[date]));
    if (!parsed.ok) throw new Error("de puzzel op de pagina is niet in te lezen");
    const puzzle = parsed.value;
    expect(puzzle.difficulty).toBe(level);

    await expect(page.locator(".person-card")).toHaveCount(puzzle.persons.length);
    await expect(page.locator(".person-card .chip")).toHaveCount(0);
    await expect(page.locator(".person-card .person-select")).toHaveText(Array(puzzle.persons.length).fill(""));
    const shown = await shownPortraits(page);
    expect(shown).toEqual(await drawnBy(page, puzzle));
    expect(new Set(Object.values(shown)).size).toBe(puzzle.persons.length);

    const victim = puzzle.persons.find((item) => item.role === "victim")?.name ?? "";
    const found = await frames(page);
    expect(found.map(({ name }) => name)).toEqual(puzzle.persons.map((item) => item.name));
    expect(found.filter(({ color }) => color === rgb(LINK)).map(({ name }) => name)).toEqual([victim]);
    for (const { name, role, gender } of puzzle.persons) {
      await expect(person(page, name)).toHaveCount(1);
      await expect(person(page, name)).toHaveAccessibleName(name);
      await expect(card(page, name).getByText(role === "victim" ? "Slachtoffer" : "Verdachte", { exact: true })).toBeVisible();
      await expect(card(page, name).getByText(gender === "m" ? "man" : "vrouw", { exact: true })).toBeVisible();
    }

    // Kiezen en plaatsen veranderen niets aan de tekening; herladen ook niet.
    await person(page, victim).click();
    await expect(person(page, victim)).toHaveAttribute("aria-pressed", "true");
    const free = page.getByRole("button", { name: /^Rij \d+, kolom \d+, (?!.*hier kan niemand staan)/ }).first();
    await free.click();
    expect(await shownPortraits(page)).toEqual(shown);
    await page.reload();
    await expect(page.locator(".person-card")).toHaveCount(puzzle.persons.length);
    expect(await shownPortraits(page)).toEqual(shown);

    // In de opslag staat alleen de voortgang van deze puzzel, zonder portret.
    const stored = await page.evaluate(() => ({ local: { ...localStorage }, session: { ...sessionStorage }, cookie: document.cookie }));
    expect(Object.keys(stored.local)).toHaveLength(1);
    expect(Object.values(stored.local).join("")).not.toMatch(/portrait|portret|hairstyle|skin|beard|glasses|<svg/i);
    expect({ session: stored.session, cookie: stored.cookie }).toEqual({ session: {}, cookie: "" });
  });
}

// --- UI-CHIP: de pion op het bord is niet het portret in het dossier ---------------------------------

test("UI-CHIP: het fiche op het bord van landhuis-6x6 toont de letters Lo en Lu, het dossier daarnaast alleen portretten; het fiche is rond", async ({ page }) => {
  const puzzle = await openTestPuzzle(page, "landhuis-6x6");
  expect(golden("landhuis-6x6").persons.map((item) => item.name)).toEqual(puzzle.persons.map((item) => item.name));
  await page.getByRole("button", { name: "Toon oplossing (alleen preview)", exact: true }).click();
  await expect(page.locator(".board .chip")).toHaveCount(6);
  const letters = await page.locator(".board .chip").evaluateAll((chips) => chips.map((chip) => chip.textContent ?? ""));
  expect(letters.sort()).toEqual(["H", "J", "Lo", "Lu", "P", "S"]);
  await expect(page.locator(".person-card .chip")).toHaveCount(0);
  await expect(page.locator(".person-card .person-select svg")).toHaveCount(6);
  // Elk fiche is rond: een hoek is niet aan één kant platgedrukt.
  const shapes = await page.locator(".board .chip").evaluateAll((chips) =>
    chips.map((chip) => {
      const { width, height } = chip.getBoundingClientRect();
      return { ratio: Math.max(width, height) / Math.min(width, height), radius: Number.parseFloat(getComputedStyle(chip).borderTopLeftRadius), size: Math.max(width, height) };
    }),
  );
  for (const shape of shapes) {
    expect(shape.radius).toBeGreaterThanOrEqual(shape.size / 2);
    expect(shape.ratio).toBeLessThan(1.1);
  }
});
