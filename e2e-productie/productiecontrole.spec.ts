import { expect, type Page, test } from "@playwright/test";
import { withRetries } from "../src/e2e-target.js";
import { watchProductionPage } from "./bewaking.js";

/*
 * De productiecontrole (spec §7, rij "Productiecontrole"; besluit V83): een kleine, vaste set
 * tests die direct na elke deploy naar GitHub Pages tegen productie draait, in één viewport
 * (`npm run test:e2e:productie`, playwright.productie.config.ts). Lokaal draait hij tegen een
 * productiebuild in public/, geserveerd onder /daily-murdoku/.
 *
 * Elk pad is relatief aan de basis-URL, want productie staat onder een submap. Productie heeft
 * geen testpuzzel en geen oplossing (G-4): de controle lost dus geen puzzel op, maar laat zien dat
 * de controle van de puzzel van de dag op de echte hosting draait (UI-CHECK). Dat "Opgelost."
 * werkt, bewijst de volledige suite.
 *
 * Mislukt een verzoek op het netwerk, dan probeert de controle het opnieuw (`withRetries`); een
 * antwoord met een foutstatus is een antwoord en wordt nooit opnieuw geprobeerd.
 *
 * De controle bestaat uit hoogstens tien tests (§7), en dat zijn er nu precies tien: een nieuwe
 * controle komt in een bestaande test of in plaats van een andere.
 */

const PAGES: readonly { what: string; path: string }[] = [
  { what: "de startpagina", path: "./" },
  { what: "de pagina van de gemiddelde puzzel", path: "gemiddeld/" },
  { what: "de pagina met de spelregels", path: "spelregels/" },
];

/** De basis-URL van de geteste site; eindigt op "/". */
function base(baseURL: string | undefined): URL {
  if (baseURL === undefined) throw new Error("de productiecontrole heeft geen basis-URL");
  return new URL(baseURL);
}

for (const { what, path } of PAGES) {
  test(`UI-FONTS: productiecontrole (V83): ${what} laadt onder de submap met status 200, zonder pageerror, zonder antwoord van 400 of hoger, zonder mislukt verzoek en zonder verzoek naar een andere herkomst`, async ({
    page,
    baseURL,
  }) => {
    const site = base(baseURL);
    const watch = watchProductionPage(page, site.origin);

    const response = await withRetries(() => page.goto(path, { waitUntil: "networkidle" }));

    expect(response?.status()).toBe(200);
    // De pagina zelf, onder de submap: niet na een redirect naar een ander pad of een andere herkomst.
    expect(response?.request().redirectedFrom()).toBeNull();
    expect(page.url()).toBe(new URL(path, site).href);
    expect(new URL(page.url()).pathname.startsWith(site.pathname)).toBe(true);
    expect(watch.problems()).toEqual([]);
  });
}

test("UI-RULES: productiecontrole (V83): de link naar de spelregels op de startpagina werkt onder de submap", async ({ page, baseURL }) => {
  const site = base(baseURL);
  await withRetries(() => page.goto("./"));
  const expected = new URL("spelregels/", site).href;

  const navigation = page.waitForResponse((response) => response.url() === expected && response.request().isNavigationRequest());
  await page.getByRole("link", { name: "Spelregels", exact: true }).click();

  expect((await navigation).status()).toBe(200);
  await expect(page).toHaveURL(expected);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Spelregels");
});

test("UI-LEVEL: productiecontrole (V86): de link \"Gemiddeld\" van de graadkiezer op de startpagina werkt onder de submap", async ({ page, baseURL }) => {
  const site = base(baseURL);
  await withRetries(() => page.goto("./"));
  const expected = new URL("gemiddeld/", site).href;

  const navigation = page.waitForResponse((response) => response.url() === expected && response.request().isNavigationRequest());
  await page.getByRole("navigation", { name: "Graad", exact: true }).getByRole("link", { name: "Gemiddeld", exact: true }).click();

  expect((await navigation).status()).toBe(200);
  await expect(page).toHaveURL(expected);
  await expect(page.locator(".puzzle-difficulty")).toHaveText("Gemiddeld");
});

/** De knoppen van de cellen op het bord (UI-BOARD, UI-COORD). */
function cells(page: Page) {
  return page.getByRole("button", { name: /^Rij \d+, kolom \d+,/ });
}

/** UI-DAILY: de twee pagina's met de puzzel van de dag, elk met de graad die ze toont (besluit V86). */
const DAILY_PAGES: readonly { what: string; path: string; level: string }[] = [
  { what: "de startpagina toont de makkelijke puzzel van de dag", path: "./", level: "Makkelijk" },
  { what: "gemiddeld/ toont de gemiddelde puzzel van de dag", path: "gemiddeld/", level: "Gemiddeld" },
];

for (const { what, path, level } of DAILY_PAGES) {
  test(`UI-DAILY: productiecontrole (V83, V86): ${what} als productiebuild, zonder knoppen van de preview en zonder lijst met testpuzzels (UI-HEAD, UI-PREVIEW, UI-INDEX)`, async ({ page }) => {
    await withRetries(() => page.goto(path));

    await expect(page.getByRole("heading", { level: 1 })).toHaveText(/^Puzzel van /);
    await expect(page.locator(".puzzle-difficulty")).toHaveText(level);
    await expect(cells(page)).toHaveCount(36);
    await expect(page.locator("li.person-card")).toHaveCount(6);
    await expect(page.getByRole("button", { name: "Controleer oplossing", exact: true })).toBeVisible();
    await expect(page.getByRole("button", { name: "Toon oplossing (alleen preview)" })).toHaveCount(0);
    await expect(page.getByRole("button", { name: "Begin opnieuw (alleen preview)" })).toHaveCount(0);
    const links = await page.getByRole("link").evaluateAll((elements) => elements.map((element) => (element as HTMLAnchorElement).href));
    expect(links.length).toBeGreaterThan(0);
    expect(links.filter((href) => new URL(href).pathname.includes("/testpuzzels/"))).toEqual([]);
  });
}

test("UI-PREVIEW: productiecontrole (V83): een testpuzzel bestaat niet op productie: haar pagina geeft 404 (G-4)", async ({ page, baseURL }) => {
  const site = base(baseURL);
  // De pagina van een golden fixture zoals een preview-build haar schrijft, en dezelfde naam als map.
  for (const path of ["testpuzzels/tuinhuis-4x4.html", "testpuzzels/tuinhuis-4x4/"]) {
    const response = await withRetries(() => page.request.get(new URL(path, site).href, { maxRedirects: 0 }));
    expect(response.status(), path).toBe(404);
  }
});

/** Een cel als `[rij, kolom]`, 0-gebaseerd zoals in het formaat. */
type Cell = readonly [number, number];

/** UI-BOARD: de knop van een cel, op het begin van haar toegankelijke naam (UI-COORD). */
function cell(page: Page, [row, col]: Cell) {
  return page.getByRole("button", { name: new RegExp(`^Rij ${row + 1}, kolom ${col + 1},`) });
}

/**
 * Zes vrije cellen, waarvan de eerste twee in dezelfde rij: cellen zonder blokkerend object,
 * gelezen uit de toegankelijke namen van het bord (UI-BOARD, UI-BLOCK). Bestaan die niet, dan
 * faalt de test met die reden.
 */
async function sixFreeCellsWithTwoInOneRow(page: Page): Promise<Cell[]> {
  const labels = await cells(page).evaluateAll((elements) => elements.map((element) => element.getAttribute("aria-label") ?? ""));
  const free: Cell[] = labels.flatMap((label) => {
    const match = /^Rij (\d+), kolom (\d+),/.exec(label);
    return match === null || label.includes("hier kan niemand staan") ? [] : [[Number(match[1]) - 1, Number(match[2]) - 1] as const];
  });
  const row = free.find(([r]) => free.filter(([other]) => other === r).length >= 2)?.[0];
  if (row === undefined || free.length < 6) throw new Error("het bord heeft geen zes vrije cellen met twee in één rij");
  const pair = free.filter(([r]) => r === row).slice(0, 2);
  const rest = free.filter((candidate) => !pair.includes(candidate)).slice(0, 4);
  return [...pair, ...rest];
}

/** UI-SELECT en UI-PLACE: kies een persoon in het dossier en zet hem op een cel. */
async function place(page: Page, name: string, at: Cell): Promise<void> {
  await page.getByRole("button", { name, exact: true }).click();
  await cell(page, at).click();
  await expect(cell(page, at)).toHaveAccessibleName(new RegExp(`, ${name}(,|$)`));
}

/** De namen van de zes personen in het dossier (UI-DOSSIER). */
async function personNames(page: Page): Promise<string[]> {
  const names = await page.locator("li.person-card .person-name").allTextContents();
  expect(names).toHaveLength(6);
  return names;
}

test("UI-CHECK: productiecontrole (V83): de controle van de makkelijke puzzel van de dag werkt op productie, zonder oplossing (G-4, R-PLACE-1)", async ({ page }) => {
  await withRetries(() => page.goto("./"));
  await expect(cells(page)).toHaveCount(36);
  const names = await personNames(page);
  const chosen = await sixFreeCellsWithTwoInOneRow(page);
  const check = page.getByRole("button", { name: "Controleer oplossing", exact: true });

  // Eén persoon op het bord: de plaatsing is niet volledig.
  await place(page, names[0] ?? "", chosen[0] ?? [0, 0]);
  await check.click();
  await expect(page.getByRole("status")).toHaveText("Plaats eerst alle zes personen.");

  // Alle zes op een eigen vrije cel, twee van hen in dezelfde rij: dat schendt R-PLACE-1, dus
  // keurt de controle de plaatsing af, wat de oplossing ook is.
  for (const [index, name] of names.entries()) if (index > 0) await place(page, name, chosen[index] ?? [0, 0]);
  await check.click();
  await expect(page.getByRole("status")).toHaveText("Dat klopt nog niet. Loop de clues nog eens na.");
});

test("UI-CHECK: productiecontrole (V86): de controle van de gemiddelde puzzel van de dag werkt op productie: een onvolledige plaatsing is niet genoeg", async ({ page }) => {
  await withRetries(() => page.goto("gemiddeld/"));
  await expect(cells(page)).toHaveCount(36);
  const [name = ""] = await personNames(page);
  const [at = [0, 0]] = await sixFreeCellsWithTwoInOneRow(page);

  await place(page, name, at);
  await page.getByRole("button", { name: "Controleer oplossing", exact: true }).click();
  await expect(page.getByRole("status")).toHaveText("Plaats eerst alle zes personen.");
});
