import type { Cell } from "../src/model/puzzle.js";
import { drawnCell, hasFocusRing, pointIn } from "./bord.js";
import { expect, test, type Page } from "./fixtures.js";
import { openTestPuzzle } from "./testpuzzels.js";

/*
 * Het bord met het toetsenbord, en toegankelijkheid (story F7: UI-KEYS, UI-A11Y, UI-COORD,
 * UI-ANNOUNCE en UI-MESSAGE). Deze tests gebruiken op het bord alleen het toetsenbord: Tab en
 * Shift+Tab, de pijltjes, Enter en spatie. De pijltjes zelf hebben unit-tests
 * (src/ui/board-keys.test.ts); deze tests bewijzen dat de pagina ze gebruikt (src/ui/play.ts).
 *
 * feest-6x6: [1, 1] is een kruk (bezetbaar), [2, 4] een plant (blokkerend), [0, 0] heeft geen
 * object. tuinhuis-4x4 heeft als oplossing Thijs [0, 1], Emma [1, 3], Noor [2, 0] en
 * Bram [3, 2]; [0, 0] is daar een vrije cel. landhuis-6x6: Lotte is het slachtoffer, [0, 4] is
 * een tafel en [1, 1] de andere cel van de bank van [1, 2].
 */
const FEEST = "feest-6x6";
const TUINHUIS = "tuinhuis-4x4";
const LANDHUIS = "landhuis-6x6";
const TUINHUIS_SOLUTION: Record<string, Cell> = { Thijs: [0, 1], Emma: [1, 3], Noor: [2, 0], Bram: [3, 2] };
const TUINHUIS_SOLVED = "Opgelost. Bram stond als enige met Emma in de Serre: Bram is de moordenaar.";
const CHECK = "Controleer oplossing";
const INCOMPLETE = "Plaats eerst alle zes personen.";

/** Het grootste aantal toetsaanslagen om ergens heen te tabben; ruim meer dan een pagina tabstops heeft. */
const MAX_TABS = 120;

/** UI-COORD: hoe cel `[r, c]` voor de speler heet. */
function coordinate([row, col]: Cell): string {
  return `Rij ${row + 1}, kolom ${col + 1}`;
}

/** De knop van een cel op het bord, gevonden op het begin van haar toegankelijke naam (UI-BOARD, UI-COORD). */
function cell(page: Page, at: Cell) {
  return page.getByRole("button", { name: new RegExp(`^${coordinate(at)},`) });
}

/** De knop van een persoon in het dossier (UI-SELECT). */
function person(page: Page, name: string) {
  return page.getByRole("button", { name, exact: true });
}

/** De statusregio (UI-MESSAGE). */
function status(page: Page) {
  return page.locator('[role="status"]');
}

/** UI-ANNOUNCE: de visueel verborgen live-regio: de enige live-regio die geen statusregio is. */
function announcer(page: Page) {
  return page.locator('[aria-live]:not([role="status"])');
}

/** Wat de focus heeft: een cel (`[r, c]`), of de tag en de tekst of naam van een ander element. */
async function focused(page: Page): Promise<{ cell: Cell | null; key: string }> {
  return page.evaluate(() => {
    const active = document.activeElement;
    if (!(active instanceof HTMLElement) || active === document.body) return { cell: null, key: "body" };
    if (active.matches(".cell")) {
      const at: [number, number] = [Number(active.dataset.row), Number(active.dataset.col)];
      return { cell: at, key: `cell ${at.join(",")}` };
    }
    // Elk element met focus krijgt een eigen sleutel: een uniek pad door de DOM.
    const path: number[] = [];
    for (let node: Element | null = active; node?.parentElement; node = node.parentElement) {
      path.unshift([...node.parentElement.children].indexOf(node));
    }
    return { cell: null, key: `${active.tagName} ${path.join(".")}` };
  });
}

/** Drukt Tab (of Shift+Tab) tot `target` de focus heeft; faalt na `MAX_TABS` toetsen. */
async function tabTo(page: Page, target: ReturnType<Page["locator"]>, backwards = false): Promise<void> {
  for (let n = 0; n < MAX_TABS; n++) {
    if (await target.evaluate((element) => element === document.activeElement)) return;
    await page.keyboard.press(backwards ? "Shift+Tab" : "Tab");
  }
  throw new Error("de focus is met Tab niet bij het element gekomen");
}

/** Drukt Shift+Tab tot een cel van het bord de focus heeft, en geeft die cel terug. */
async function tabBackToBoard(page: Page): Promise<Cell> {
  for (let n = 0; n < MAX_TABS; n++) {
    const now = await focused(page);
    if (now.cell !== null) return now.cell;
    await page.keyboard.press("Shift+Tab");
  }
  throw new Error("de focus is met Shift+Tab niet op het bord gekomen");
}

/** Verplaatst de focus op het bord met de pijltjes van de cel met focus naar `to`. */
async function arrowTo(page: Page, to: Cell): Promise<void> {
  const from = (await focused(page)).cell;
  if (from === null) throw new Error("de focus staat niet op het bord");
  const [dRow, dCol] = [to[0] - from[0], to[1] - from[1]];
  for (let n = 0; n < Math.abs(dRow); n++) await page.keyboard.press(dRow > 0 ? "ArrowDown" : "ArrowUp");
  for (let n = 0; n < Math.abs(dCol); n++) await page.keyboard.press(dCol > 0 ? "ArrowRight" : "ArrowLeft");
  await expect(cell(page, to)).toBeFocused();
}

/** Loopt met Tab de hele pagina door, van boven tot de focus weer bij het eerste element is, en geeft wat de focus kreeg, in volgorde. */
async function tabThrough(page: Page): Promise<Array<{ cell: Cell | null; key: string }>> {
  const seen: Array<{ cell: Cell | null; key: string }> = [];
  for (let n = 0; n < MAX_TABS; n++) {
    await page.keyboard.press("Tab");
    const now = await focused(page);
    if (seen.length > 0 && (now.key === seen[0]?.key || now.key === "body")) return seen;
    seen.push(now);
  }
  throw new Error("de focus is met Tab niet rondgegaan");
}

// --- UI-KEYS: het bord is één tabstop ----------------------------------------------------------------------

test('UI-KEYS: het bord is één tabstop: met Tab door "feest-6x6" krijgt precies één cel de focus, en de volgende Tab verlaat het bord', async ({ page }) => {
  await openTestPuzzle(page, FEEST);
  const seen = await tabThrough(page);
  const cells = seen.flatMap((entry, index) => (entry.cell === null ? [] : [index]));
  expect(cells, "de cellen die met Tab de focus kregen").toHaveLength(1);
  const index = cells[0] ?? -1;
  expect(seen[index]?.cell).toEqual([0, 0]);
  expect(seen[index + 1]?.cell, "na de cel verlaat Tab het bord").toBeNull();
  expect(seen[index + 1]?.key).toMatch(/^BUTTON /);
});

test("UI-KEYS: Shift+Tab vanaf \"Controleer oplossing\" komt op het bord, en nog een Shift+Tab verlaat het", async ({ page }) => {
  await openTestPuzzle(page, FEEST);
  await page.getByRole("button", { name: CHECK }).focus();
  await page.keyboard.press("Shift+Tab");
  await expect(cell(page, [0, 0])).toBeFocused();
  await page.keyboard.press("Shift+Tab");
  expect((await focused(page)).cell).toBeNull();
});

test("UI-KEYS: het bord onthoudt waar de focus was: met de pijltjes naar [3, 2], Tab weg en Shift+Tab terug staat de focus weer op [3, 2], en alleen die cel is met Tab te bereiken", async ({ page }) => {
  await openTestPuzzle(page, FEEST);
  await cell(page, [0, 0]).focus();
  await arrowTo(page, [3, 2]);
  await page.keyboard.press("Tab");
  await expect(page.getByRole("button", { name: CHECK })).toBeFocused();
  await page.keyboard.press("Shift+Tab");
  await expect(cell(page, [3, 2])).toBeFocused();
  await expect(page.locator('.cell[tabindex="0"]')).toHaveCount(1);
  await expect(page.locator('.cell:not([tabindex="-1"])')).toHaveCount(1);
  await expect(cell(page, [3, 2])).toHaveAttribute("tabindex", "0");
});

test("UI-KEYS: na een klik op een cel is die cel de tabstop van het bord", async ({ page }) => {
  await openTestPuzzle(page, FEEST);
  // [2, 4] is een plant: de klik zet niemand neer, maar de focus komt er wel.
  await cell(page, [2, 4]).click();
  await page.getByRole("button", { name: CHECK }).focus();
  await page.keyboard.press("Shift+Tab");
  await expect(cell(page, [2, 4])).toBeFocused();
});

test("UI-KEYS: de tabstop blijft na het opnieuw tekenen van het bord: Femke kiezen met het toetsenbord laat [4, 3] de tabstop", async ({ page }) => {
  await openTestPuzzle(page, FEEST);
  await cell(page, [0, 0]).focus();
  await arrowTo(page, [4, 3]);
  await tabTo(page, person(page, "Femke"));
  await page.keyboard.press("Enter");
  await expect(person(page, "Femke")).toHaveAttribute("aria-pressed", "true");
  expect(await tabBackToBoard(page)).toEqual([4, 3]);
});

// --- UI-KEYS: de pijltjes ------------------------------------------------------------------------------------

const ARROWS: Array<{ from: Cell; key: string; to: Cell }> = [
  { from: [0, 0], key: "ArrowRight", to: [0, 1] },
  { from: [0, 0], key: "ArrowDown", to: [1, 0] },
  { from: [0, 0], key: "ArrowLeft", to: [0, 0] },
  { from: [0, 0], key: "ArrowUp", to: [0, 0] },
  { from: [5, 5], key: "ArrowRight", to: [5, 5] },
  { from: [5, 5], key: "ArrowDown", to: [5, 5] },
  { from: [3, 2], key: "ArrowUp", to: [2, 2] },
];

for (const { from, key, to } of ARROWS) {
  test(`UI-KEYS: met de focus op [${from.join(", ")}] zet ${key} de focus op [${to.join(", ")}], en die cel is de enige tabstop van het bord`, async ({ page }) => {
    await openTestPuzzle(page, FEEST);
    await cell(page, from).focus();
    await page.keyboard.press(key);
    await expect(cell(page, to)).toBeFocused();
    await expect(page.locator('.cell[tabindex="0"]')).toHaveCount(1);
    await expect(cell(page, to)).toHaveAttribute("tabindex", "0");
  });
}

test("UI-KEYS: een pijltje op het bord scrolt de pagina niet", async ({ page }) => {
  await openTestPuzzle(page, FEEST);
  await cell(page, [0, 0]).focus();
  const before = await page.evaluate(() => [window.scrollX, window.scrollY]);
  await page.keyboard.press("ArrowDown");
  await expect(cell(page, [1, 0])).toBeFocused();
  await page.keyboard.press("ArrowUp");
  await page.keyboard.press("ArrowRight");
  await page.keyboard.press("ArrowLeft");
  await expect(cell(page, [0, 0])).toBeFocused();
  expect(await page.evaluate(() => [window.scrollX, window.scrollY])).toEqual(before);
});

test("UI-KEYS: Enter op een cel zet de gekozen persoon erop, en de focus blijft op die cel (UI-PLACE)", async ({ page }) => {
  await openTestPuzzle(page, FEEST);
  await tabTo(page, person(page, "Femke"));
  await page.keyboard.press("Enter");
  await tabBackToBoard(page);
  await arrowTo(page, [1, 1]);
  await page.keyboard.press("Enter");
  await expect(cell(page, [1, 1])).toHaveAccessibleName(/, Femke(,|$)/);
  await expect(cell(page, [1, 1])).toBeFocused();
});

test("UI-KEYS: spatie op een cel zonder gekozen persoon streept haar door, en nog een spatie haalt de doorstreping weg (UI-CROSS)", async ({ page }) => {
  await openTestPuzzle(page, FEEST);
  await cell(page, [0, 0]).focus();
  await page.keyboard.press("Space");
  await expect(cell(page, [0, 0])).toHaveAccessibleName(/doorgestreept$/);
  await expect(cell(page, [0, 0])).toBeFocused();
  await page.keyboard.press("Space");
  await expect(cell(page, [0, 0])).not.toHaveAccessibleName(/doorgestreept/);
});

// --- UI-KEYS: een puzzel oplossen met alleen het toetsenbord -------------------------------------------------

test('UI-KEYS: "tuinhuis-4x4" is met alleen het toetsenbord op te lossen: elke plaatsing staat in de verborgen live-regio en de melding in de statusregio (UI-PLACE, UI-CROSS, UI-TICK, UI-CHECK, UI-ANNOUNCE)', async ({ page }) => {
  await openTestPuzzle(page, TUINHUIS);

  // Een cel doorstrepen met spatie: [0, 0] is vrij en hoort bij niemand in de oplossing.
  await tabTo(page, page.locator(".cell").first());
  await arrowTo(page, [0, 0]);
  await page.keyboard.press("Space");
  await expect(cell(page, [0, 0])).toHaveAccessibleName(/doorgestreept$/);

  // Elke persoon kiezen met Enter of spatie, en met de pijltjes en Enter op zijn cel zetten.
  let useSpace = false;
  for (const [name, at] of Object.entries(TUINHUIS_SOLUTION)) {
    await tabTo(page, person(page, name));
    await page.keyboard.press(useSpace ? "Space" : "Enter");
    useSpace = !useSpace;
    await expect(person(page, name)).toHaveAttribute("aria-pressed", "true");
    await tabBackToBoard(page);
    await arrowTo(page, at);
    await page.keyboard.press("Enter");
    await expect(cell(page, at)).toHaveAccessibleName(new RegExp(`, ${name}(,|$)`));
    // UI-ANNOUNCE: de plaatsing is aangekondigd in de verborgen live-regio, niet in de statusregio.
    await expect(announcer(page)).toContainText(name);
    await expect(announcer(page)).toContainText(coordinate(at));
    await expect(status(page)).toHaveText("");
  }

  // Een clue afvinken met spatie.
  const tick = page.getByRole("checkbox").first();
  await tabTo(page, tick);
  await page.keyboard.press("Space");
  await expect(tick).toBeChecked();

  // Controleren met Tab en Enter.
  await tabTo(page, page.getByRole("button", { name: CHECK }), true);
  await page.keyboard.press("Enter");
  await expect(status(page)).toHaveText(TUINHUIS_SOLVED);
  await expect(status(page)).toHaveAttribute("aria-live", "polite");
});

// --- UI-ANNOUNCE (aanvulling na spec 1.17) -------------------------------------------------------------------

test('UI-ANNOUNCE: een plaatsing met Enter hoort een schermlezer, maar staat niet zichtbaar op de pagina: de live-regio noemt Femke en "Rij 2, kolom 2" en is visueel verborgen, de statusregio is leeg', async ({ page }) => {
  await openTestPuzzle(page, FEEST);
  await tabTo(page, person(page, "Femke"));
  await page.keyboard.press("Enter");
  await tabBackToBoard(page);
  await arrowTo(page, [1, 1]);
  await page.keyboard.press("Enter");

  await expect(announcer(page)).toHaveCount(1);
  await expect(announcer(page)).toContainText("Femke");
  await expect(announcer(page)).toContainText("Rij 2, kolom 2");
  const box = await announcer(page).boundingBox();
  expect(box, "de live-regio heeft een plaats in de opmaak").not.toBeNull();
  expect(box?.width ?? Infinity).toBeLessThanOrEqual(1);
  expect(box?.height ?? Infinity).toBeLessThanOrEqual(1);
  const style = await announcer(page).evaluate((element) => {
    const computed = getComputedStyle(element);
    return { display: computed.display, visibility: computed.visibility, ariaHidden: element.closest('[aria-hidden="true"]') !== null };
  });
  expect(style.display).not.toBe("none");
  expect(style.visibility).not.toBe("hidden");
  expect(style.ariaHidden).toBe(false);
  await expect(status(page)).toHaveText("");
});

test("UI-ANNOUNCE: (negatief) de aankondiging van verdringen staat niet in de statusregio: Koen op Femke's cel noemt Koen, Rij 2, kolom 2 en Femke alleen in de live-regio", async ({ page }) => {
  await openTestPuzzle(page, FEEST);
  for (const name of ["Femke", "Koen"]) {
    await tabTo(page, person(page, name));
    await page.keyboard.press("Enter");
    await tabBackToBoard(page);
    await arrowTo(page, [1, 1]);
    await page.keyboard.press("Enter");
  }
  await expect(cell(page, [1, 1])).toHaveAccessibleName(/, Koen(,|$)/);
  for (const text of ["Koen", "Rij 2, kolom 2", "Femke"]) {
    await expect(announcer(page)).toContainText(text);
  }
  const shown = (await status(page).textContent()) ?? "";
  for (const name of ["Koen", "Femke"]) expect(shown).not.toContain(name);
});

test("UI-MESSAGE: (UI-KEYS) een tweede gelijke melding komt opnieuw in de statusregio: tweemaal controleren zet de tekst tweemaal neer, zodat een schermlezer haar weer voorleest", async ({ page }) => {
  await openTestPuzzle(page, FEEST);
  const check = page.getByRole("button", { name: CHECK });
  await tabTo(page, check, true);
  await page.keyboard.press("Enter");
  await expect(status(page)).toHaveText(INCOMPLETE);

  // Houd bij welke tekst er in de statusregio wordt gezet.
  await status(page).evaluate((element) => {
    const added: string[] = [];
    (window as unknown as { added: string[] }).added = added;
    new MutationObserver((records) => {
      for (const record of records) for (const node of record.addedNodes) added.push(node.textContent ?? "");
    }).observe(element, { childList: true, subtree: true, characterData: true });
  });
  await page.keyboard.press("Enter");
  await expect(status(page)).toHaveText(INCOMPLETE);
  await expect.poll(() => page.evaluate(() => (window as unknown as { added: string[] }).added)).toContain(INCOMPLETE);
});

// --- UI-A11Y ------------------------------------------------------------------------------------------------

test("UI-A11Y: op elke testpuzzelpagina heeft elke knop en elk vakje een niet-lege toegankelijke naam, ook met de oplossing op het bord", async ({ page }) => {
  test.setTimeout(120_000);
  await page.goto("/");
  const hrefs = await page.locator('a[href*="testpuzzels/"]').evaluateAll((links) => links.map((link) => (link as HTMLAnchorElement).href));
  expect(hrefs.length, "de startpagina linkt naar de testpuzzels").toBeGreaterThanOrEqual(4);

  for (const href of hrefs) {
    const response = await page.goto(href);
    expect(response?.status(), href).toBe(200);
    for (const step of ["leeg", "oplossing"]) {
      if (step === "oplossing") await page.getByRole("button", { name: "Toon oplossing (alleen preview)" }).click();
      const controls = page.locator('button, input[type="checkbox"], [role="button"], [role="checkbox"]');
      const count = await controls.count();
      expect(count, href).toBeGreaterThan(0);
      for (let index = 0; index < count; index++) {
        await expect(controls.nth(index), `${href} (${step}), element ${index}`).toHaveAccessibleName(/\S/);
      }
    }
  }
});

/**
 * Heeft het element met focus een zichtbare focusrand? Een cel van het bord tekent hem in haar schuine
 * vorm: die is in de pixels te zien (`hasFocusRing`). Elk ander element heeft een outline of
 * box-shadow die niet "none" is en breder dan 0.
 */
async function focusRing(page: Page): Promise<{ key: string; visible: boolean }> {
  const ring = await page.evaluate(() => {
    const active = document.activeElement;
    if (!(active instanceof HTMLElement)) return { key: "geen", visible: false, cell: null };
    const style = getComputedStyle(active);
    const outline = style.outlineStyle !== "none" && Number.parseFloat(style.outlineWidth) > 0;
    const shadow = style.boxShadow !== "none";
    const label = active.getAttribute("aria-label") ?? active.textContent ?? "";
    const cell = active.matches(".cell") ? ([Number(active.dataset.row), Number(active.dataset.col)] as [number, number]) : null;
    return { key: `${active.tagName} ${label.trim().slice(0, 50)}`, visible: outline || shadow, cell };
  });
  return { key: ring.key, visible: ring.cell === null ? ring.visible : await hasFocusRing(page, ring.cell) };
}

test('UI-A11Y: de focus is altijd zichtbaar: met Tab door "feest-6x6" heeft elk element met focus een focusrand', async ({ page }) => {
  await openTestPuzzle(page, FEEST);
  const missing: string[] = [];
  let first: string | undefined;
  let reachedBoard = false;
  for (let n = 0; n < MAX_TABS; n++) {
    await page.keyboard.press("Tab");
    const now = await focused(page);
    if (now.key === "body" || now.key === first) break;
    first ??= now.key;
    const ring = await focusRing(page);
    if (!ring.visible) missing.push(ring.key);
    if (now.cell !== null) reachedBoard = true;
  }
  expect(reachedBoard).toBe(true);
  expect(missing, "elementen met focus zonder zichtbare focusrand").toEqual([]);
});

// Per helft van het bord: een focusrand meten kost een paar schermafbeeldingen per cel.
for (const rows of [[0, 1, 2], [3, 4, 5]]) {
  test(`UI-A11Y: met de pijltjes over elke cel van rij ${rows.map((row) => row + 1).join(", ")} van "feest-6x6" heeft de cel met focus een focusrand`, async ({ page }) => {
    await openTestPuzzle(page, FEEST);
    await cell(page, [0, 0]).focus();
    const missing: string[] = [];
    for (const row of rows) {
      for (let col = 0; col < 6; col++) {
        await arrowTo(page, [row, col]);
        const ring = await focusRing(page);
        if (!ring.visible) missing.push(ring.key);
      }
    }
    expect(missing, "cellen met focus zonder zichtbare focusrand").toEqual([]);
  });
}

test("UI-A11Y: de focusrand van een cel ligt boven haar buren: het midden van de rand aan de rechter- en onderkant van [2, 2] is de cel zelf", async ({ page }) => {
  await openTestPuzzle(page, FEEST);
  await cell(page, [0, 0]).focus();
  await arrowTo(page, [2, 2]);
  // Wat er bovenop ligt op een punt net binnen de rechter- en onderrand van de schuine cel: de cel
  // zelf of iets erin, niet de buurcel die erover heen tekent.
  const drawn = await drawnCell(page, [2, 2]);
  const [right, bottom] = [pointIn(drawn, 1, 0.5), pointIn(drawn, 0.5, 1)];
  const onTop = await cell(page, [2, 2]).evaluate(
    (element, points) =>
      points.map(([x, y]) => {
        const hit = document.elementFromPoint(x, y);
        return hit !== null && (hit === element || element.contains(hit));
      }),
    [[right.x - 1, right.y], [bottom.x, bottom.y - 1]] as Array<[number, number]>,
  );
  expect(onTop).toEqual([true, true]);
  // De rand ligt binnen de cel, zodat hij niet onder een buurcel verdwijnt.
  expect(await hasFocusRing(page, [2, 2])).toBe(true);
});

test('UI-A11Y: (negatief) informatie staat nooit alleen in kleur: in "landhuis-6x6" met Sophie op [1, 2] en [0, 0] doorgestreept staan de rol van Lotte, de arcering van [0, 4], het dimmen van [1, 1] en de doorstreping van [0, 0] ook in tekst of in de toegankelijke naam', async ({ page }) => {
  await openTestPuzzle(page, LANDHUIS);
  await tabTo(page, person(page, "Sophie"));
  await page.keyboard.press("Enter");
  await tabBackToBoard(page);
  await arrowTo(page, [1, 2]);
  await page.keyboard.press("Enter");
  await arrowTo(page, [0, 0]);
  await page.keyboard.press("Space");

  const lotte = page.getByRole("listitem").filter({ has: page.getByRole("heading", { level: 3, name: "Lotte", exact: true }) });
  await expect(lotte).toContainText("Slachtoffer");
  await expect(cell(page, [0, 4])).toHaveAccessibleName(/hier kan niemand staan$/);
  await expect(cell(page, [1, 1])).toHaveAccessibleName(/rij of kolom bezet/);
  await expect(cell(page, [0, 0])).toHaveAccessibleName(/doorgestreept$/);
});
