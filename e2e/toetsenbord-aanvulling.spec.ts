import { readFileSync } from "node:fs";
import type { Cell } from "../src/model/puzzle.js";
import { expect, test, type Page } from "./fixtures.js";
import { GOLDEN_NAMES, golden, openTestPuzzle } from "./testpuzzels.js";

/*
 * Aanvulling op toetsenbord.spec.ts (story F7: UI-KEYS, UI-A11Y, UI-COORD, UI-ANNOUNCE en
 * UI-MESSAGE). Alles op het bord en in het dossier gaat hier met het toetsenbord: Tab, de
 * pijltjes, Enter en spatie; `locator.focus()` zet alleen de focus op een element waar Tab
 * naartoe zou gaan, en er is geen enkele `click()`. Tijd loopt alleen als de test hem vooruitzet
 * (`page.clock`).
 *
 * Aankondigingen bij "Wis het bord", "Begin opnieuw", doorstrepen en afvinken zijn geen eis
 * (besluit van de product owner): daar wordt niets over getest, ook niet dat ze ontbreken.
 *
 * feest-6x6: de oplossing is Koen [0, 3], Femke [1, 1], Tess [2, 5], Eva [3, 0], Ruben [4, 4],
 * Joost [5, 2]; [2, 4] is een plant (blokkerend), [0, 0] heeft geen object. landhuis-6x6:
 * Lotte is het slachtoffer, [0, 4] is een tafel en [1, 1] de andere cel van de bank van [1, 2].
 */
const FEEST = "feest-6x6";
const TUINHUIS = "tuinhuis-4x4";
const LANDHUIS = "landhuis-6x6";
const CHECK = "Controleer oplossing";
const CLEAR = "Wis het bord";
const SHOW = "Toon oplossing (alleen preview)";
const RESTART = "Begin opnieuw (alleen preview)";
const BLOCKED = "Op dit object kan niemand staan.";
const INCOMPLETE_6 = "Plaats eerst alle zes personen.";
const INCOMPLETE_4 = "Plaats eerst alle vier personen.";
const WRONG = "Dat klopt nog niet. Loop de clues nog eens na.";
const TUINHUIS_SOLVED = "Opgelost. Bram stond als enige met Emma in de Serre: Bram is de moordenaar.";
const MAX_TABS = 120;

const FEEST_SOLUTION = solutionOf(FEEST);
const TUINHUIS_SOLUTION = solutionOf(TUINHUIS);

function solutionOf(name: string): Record<string, Cell> {
  const json = JSON.parse(readFileSync(new URL(`../src/fixtures/golden/${name}.solution.json`, import.meta.url), "utf8")) as {
    placements: Record<string, Cell>;
  };
  return json.placements;
}

/** UI-COORD: hoe cel `[r, c]` voor de speler heet. */
function coordinate([row, col]: Cell): string {
  return `Rij ${row + 1}, kolom ${col + 1}`;
}

function cell(page: Page, at: Cell) {
  return page.getByRole("button", { name: new RegExp(`^${coordinate(at)},`) });
}

function person(page: Page, name: string) {
  return page.getByRole("button", { name, exact: true });
}

function status(page: Page) {
  return page.locator('[role="status"]');
}

function announcer(page: Page) {
  return page.locator('[aria-live]:not([role="status"])');
}

function button(page: Page, name: string) {
  return page.getByRole("button", { name, exact: true });
}

/** Wat de focus heeft: een cel (`[r, c]`), of een unieke sleutel voor een ander element. */
async function focused(page: Page): Promise<{ cell: Cell | null; key: string }> {
  return page.evaluate(() => {
    const active = document.activeElement;
    if (!(active instanceof HTMLElement) || active === document.body) return { cell: null, key: "body" };
    if (active.matches(".cell")) {
      const at: [number, number] = [Number(active.dataset.row), Number(active.dataset.col)];
      return { cell: at, key: `cell ${at.join(",")}` };
    }
    const path: number[] = [];
    for (let node: Element | null = active; node?.parentElement; node = node.parentElement) {
      path.unshift([...node.parentElement.children].indexOf(node));
    }
    return { cell: null, key: `${active.tagName} ${path.join(".")}` };
  });
}

async function tabTo(page: Page, target: ReturnType<Page["locator"]>): Promise<void> {
  for (let n = 0; n < MAX_TABS; n++) {
    if (await target.evaluate((element) => element === document.activeElement)) return;
    await page.keyboard.press("Tab");
  }
  throw new Error("de focus is met Tab niet bij het element gekomen");
}

/** Drukt Shift+Tab tot een cel van het bord de focus heeft: het bord staat vóór het dossier. */
async function tabBackToBoard(page: Page): Promise<void> {
  for (let n = 0; n < MAX_TABS; n++) {
    if ((await focused(page)).cell !== null) return;
    await page.keyboard.press("Shift+Tab");
  }
  throw new Error("de focus is met Shift+Tab niet op het bord gekomen");
}

async function arrowTo(page: Page, to: Cell): Promise<void> {
  const from = (await focused(page)).cell;
  if (from === null) throw new Error("de focus staat niet op het bord");
  const [dRow, dCol] = [to[0] - from[0], to[1] - from[1]];
  for (let n = 0; n < Math.abs(dRow); n++) await page.keyboard.press(dRow > 0 ? "ArrowDown" : "ArrowUp");
  for (let n = 0; n < Math.abs(dCol); n++) await page.keyboard.press(dCol > 0 ? "ArrowRight" : "ArrowLeft");
  await expect(cell(page, to)).toBeFocused();
}

/** Kiest `name` (focus op het fiche, dan `key`) en zet hem op `at` (focus op de cel, dan `key`). */
async function placeWith(page: Page, name: string, at: Cell, key = "Enter"): Promise<void> {
  await person(page, name).focus();
  await page.keyboard.press(key);
  await expect(person(page, name)).toHaveAttribute("aria-pressed", "true");
  await cell(page, at).focus();
  await page.keyboard.press(key);
  await expect(cell(page, at)).toHaveAccessibleName(new RegExp(`, ${name}(,|$)`));
}

async function placeAll(page: Page, solution: Record<string, Cell>): Promise<void> {
  for (const [name, at] of Object.entries(solution)) await placeWith(page, name, at);
}

async function boardNames(page: Page): Promise<string[]> {
  return page.locator(".board .cell").evaluateAll((cells) => cells.map((element) => element.getAttribute("aria-label") ?? ""));
}

async function cardStatus(page: Page, name: string): Promise<string> {
  return (await page.locator(`.person-card[data-person="${name}"] .person-status`).textContent())?.trim() ?? "";
}

/** De opgave van wat er in de twee live-regio's is gezet, en welke klikken er zijn geweest (voor het laden van de pagina te installeren). */
interface RegionLog {
  status: string[];
  announce: string[];
  statusRecords: number;
  announceRecords: number;
  clicks: number[];
}

async function watch(page: Page): Promise<void> {
  await page.addInitScript(() => {
    const log = { status: [] as string[], announce: [] as string[], statusRecords: 0, announceRecords: 0, clicks: [] as number[] };
    (window as unknown as { __log: typeof log }).__log = log;
    addEventListener("click", (event) => log.clicks.push(event.detail), true);
    document.addEventListener("DOMContentLoaded", () => {
      const regions: Array<[string, "status" | "announce"]> = [
        ['[role="status"]', "status"],
        ['[aria-live]:not([role="status"])', "announce"],
      ];
      for (const [selector, key] of regions) {
        const region = document.querySelector(selector);
        if (region === null) continue;
        new MutationObserver((records) => {
          for (const record of records) {
            if (key === "status") log.statusRecords++;
            else log.announceRecords++;
            for (const node of record.addedNodes) log[key].push(node.textContent ?? "");
          }
        }).observe(region, { childList: true, subtree: true, characterData: true });
      }
    });
  });
}

async function readLog(page: Page): Promise<RegionLog> {
  return page.evaluate(() => structuredClone((window as unknown as { __log: RegionLog }).__log));
}

/** Een tekst in een regio is alleen te lezen als hij niet leeg is: lege tekstknopen tellen niet. */
function texts(entries: string[]): string[] {
  return entries.filter((text) => text.trim() !== "");
}

/** Opent een testpuzzel met een klok die stilstaat. */
async function openWithPausedClock(page: Page, name: string): Promise<void> {
  await page.clock.install({ time: new Date("2026-12-21T12:00:00Z") });
  await openTestPuzzle(page, name);
  await page.clock.pauseAt(new Date("2026-12-21T13:00:00Z"));
}

/** Zet de melding "Op dit object kan niemand staan." neer: Enter op de plant [2, 4] van feest-6x6. */
async function showBlocked(page: Page): Promise<void> {
  await cell(page, [2, 4]).focus();
  await page.keyboard.press("Enter");
  await expect(status(page)).toHaveText(BLOCKED);
}

async function statusText(page: Page): Promise<string> {
  return (await status(page).textContent()) ?? "";
}

// --- UI-KEYS: een tabstop, alle bediening bereikbaar ---------------------------------------------------------

test("UI-KEYS: bij het laden is het bord één tabstop (35 cellen met tabindex -1), en met Tab komt elke knop, elk vakje en elke link van de pagina precies één keer aan bod, zonder dat de live-regio's focus krijgen", async ({ page }) => {
  await openTestPuzzle(page, FEEST);
  await expect(page.locator('.cell[tabindex="0"]')).toHaveCount(1);
  await expect(page.locator('.cell[tabindex="-1"]')).toHaveCount(35);
  const regions = await page.locator("[aria-live]").evaluateAll((elements) =>
    elements.map((element) => ({ tabindex: element.getAttribute("tabindex"), focusable: (element as HTMLElement).tabIndex >= 0 })),
  );
  expect(regions.length).toBeGreaterThanOrEqual(2);
  for (const region of regions) expect(region).toEqual({ tabindex: null, focusable: false });

  // Alles wat een speler met het toetsenbord moet kunnen bedienen, behalve de cellen buiten de tabstop.
  const expected = await page.evaluate(
    () =>
      [...document.querySelectorAll<HTMLElement>("button, input, a[href], select, textarea")].filter(
        (element) => !(element.matches(".cell") && element.tabIndex < 0) && !(element as HTMLButtonElement).disabled,
      ).length,
  );
  const seen: Array<{ cell: Cell | null; key: string }> = [];
  for (let n = 0; n < MAX_TABS; n++) {
    await page.keyboard.press("Tab");
    const now = await focused(page);
    if (now.key === "body" || seen.some((entry) => entry.key === now.key)) break;
    seen.push(now);
  }
  expect(seen.length, "het aantal tabstops van de pagina (geen val, geen overgeslagen element)").toBe(expected);
  expect(seen.filter((entry) => entry.cell !== null)).toHaveLength(1);
});

// --- UI-KEYS: de pijltjes -------------------------------------------------------------------------------------

const MORE_ARROWS: Array<{ puzzle: string; from: Cell; key: string; to: Cell }> = [
  { puzzle: FEEST, from: [5, 0], key: "ArrowLeft", to: [5, 0] },
  { puzzle: FEEST, from: [4, 0], key: "ArrowLeft", to: [4, 0] },
  { puzzle: FEEST, from: [0, 3], key: "ArrowUp", to: [0, 3] },
  { puzzle: FEEST, from: [0, 5], key: "ArrowUp", to: [0, 5] },
  { puzzle: FEEST, from: [0, 5], key: "ArrowRight", to: [0, 5] },
  { puzzle: FEEST, from: [5, 5], key: "ArrowLeft", to: [5, 4] },
  { puzzle: FEEST, from: [5, 5], key: "ArrowUp", to: [4, 5] },
  { puzzle: FEEST, from: [2, 3], key: "ArrowUp", to: [1, 3] },
  { puzzle: FEEST, from: [2, 3], key: "ArrowDown", to: [3, 3] },
  { puzzle: FEEST, from: [2, 3], key: "ArrowLeft", to: [2, 2] },
  { puzzle: FEEST, from: [2, 3], key: "ArrowRight", to: [2, 4] },
  { puzzle: TUINHUIS, from: [3, 3], key: "ArrowRight", to: [3, 3] },
  { puzzle: TUINHUIS, from: [3, 3], key: "ArrowDown", to: [3, 3] },
  { puzzle: TUINHUIS, from: [2, 3], key: "ArrowRight", to: [2, 3] },
  { puzzle: TUINHUIS, from: [3, 3], key: "ArrowLeft", to: [3, 2] },
  { puzzle: TUINHUIS, from: [3, 3], key: "ArrowUp", to: [2, 3] },
  { puzzle: TUINHUIS, from: [0, 0], key: "ArrowUp", to: [0, 0] },
];

for (const { puzzle, from, key, to } of MORE_ARROWS) {
  test(`UI-KEYS: in ${puzzle} zet ${key} de focus van [${from.join(", ")}] op [${to.join(", ")}], zonder omwikkelen aan de rand`, async ({ page }) => {
    await openTestPuzzle(page, puzzle);
    await cell(page, from).focus();
    await page.keyboard.press(key);
    await expect(cell(page, to)).toBeFocused();
    await expect(page.locator('.cell[tabindex="0"]')).toHaveCount(1);
    await expect(cell(page, to)).toHaveAttribute("tabindex", "0");
  });
}

test("UI-KEYS: rechts en dan omlaag vanaf [0, 0] komt op [1, 1], en vanaf [5, 5] houden vier pijltjes de focus op het bord", async ({ page }) => {
  await openTestPuzzle(page, FEEST);
  await cell(page, [0, 0]).focus();
  await page.keyboard.press("ArrowRight");
  await page.keyboard.press("ArrowDown");
  await expect(cell(page, [1, 1])).toBeFocused();
  await cell(page, [5, 5]).focus();
  for (const key of ["ArrowDown", "ArrowRight", "ArrowDown", "ArrowRight"]) await page.keyboard.press(key);
  await expect(cell(page, [5, 5])).toBeFocused();
});

test("UI-KEYS: pijltjes veranderen niets aan plaatsingen, doorstrepingen, keuze of aankondiging, ook niet met een gekozen persoon", async ({ page }) => {
  await openTestPuzzle(page, FEEST);
  await cell(page, [0, 0]).focus();
  await page.keyboard.press("Space");
  await placeWith(page, "Koen", [0, 3]);
  const announced = await announcer(page).textContent();
  expect(announced).toContain("Koen");
  const before = await boardNames(page);

  for (const choose of [false, true]) {
    if (choose) {
      await person(page, "Femke").focus();
      await page.keyboard.press("Enter");
      await expect(person(page, "Femke")).toHaveAttribute("aria-pressed", "true");
      await cell(page, [0, 0]).focus();
    }
    const pressedBefore = choose ? "true" : "false";
    const announcedBefore = await announcer(page).textContent();
    for (const key of ["ArrowRight", "ArrowRight", "ArrowDown", "ArrowDown", "ArrowLeft", "ArrowUp", "ArrowUp", "ArrowLeft"]) {
      await page.keyboard.press(key);
    }
    expect(await boardNames(page)).toEqual(before);
    await expect(person(page, "Femke")).toHaveAttribute("aria-pressed", pressedBefore);
    await expect(announcer(page)).toHaveText(announcedBefore ?? "");
    await expect(status(page)).toHaveText("");
  }
  expect(await cardStatus(page, "Femke")).toBe("Nog niet geplaatst");
});

test("UI-KEYS: spatie en Enter op een cel, en de pijltjes, scrollen de pagina niet (390 px breed: de pagina scrolt wel verticaal)", async ({ page }) => {
  await openTestPuzzle(page, FEEST);
  const narrow = (page.viewportSize()?.width ?? 1280) <= 400;
  const scrollable = await page.evaluate(() => document.documentElement.scrollHeight > window.innerHeight);
  if (narrow) expect(scrollable, "op een smal scherm scrolt de pagina verticaal, anders bewijst deze test niets").toBe(true);
  await cell(page, [1, 1]).focus();
  const at = await page.evaluate(() => window.scrollY);
  for (const key of ["ArrowDown", "ArrowRight", "Space", "Enter", "ArrowUp", "ArrowLeft", "Space"]) {
    await page.keyboard.press(key);
    expect(await page.evaluate(() => window.scrollY), `na ${key}`).toBe(at);
  }
});

test("UI-KEYS: een cel met een blokkerend object is met de pijltjes te bereiken (niet disabled), en Enter en spatie geven er de melding, zonder iets te plaatsen of door te strepen (UI-BLOCKED-CLICK)", async ({ page }) => {
  await openTestPuzzle(page, LANDHUIS);
  await cell(page, [0, 0]).focus();
  for (let n = 0; n < 4; n++) await page.keyboard.press("ArrowRight");
  await expect(cell(page, [0, 4])).toBeFocused();
  await expect(page.locator(".cell[disabled]")).toHaveCount(0);
  const before = await boardNames(page);
  for (const key of ["Enter", "Space"]) {
    await page.keyboard.press(key);
    await expect(status(page)).toHaveText(BLOCKED);
    await expect(cell(page, [0, 4])).toBeFocused();
  }
  expect(await boardNames(page)).toEqual(before);
  await expect(cell(page, [0, 4])).toHaveAccessibleName(/hier kan niemand staan$/);
  expect(await cardStatus(page, "Sophie")).toBe("Nog niet geplaatst");
});

for (const key of ["Enter", "Space"]) {
  test(`UI-KEYS: ${key} op het bord doet wat een klik doet: kiezen, plaatsen, oppakken, doorstrepen en de melding van een blokkerend object, en de focus en de ene tabstop blijven op de cel (UI-PLACE, UI-CROSS, UI-BLOCKED-CLICK)`, async ({ page }) => {
    await openTestPuzzle(page, FEEST);
    const stays = async (at: Cell) => {
      await expect(cell(page, at)).toBeFocused();
      await expect(page.locator('.cell[tabindex="0"]')).toHaveCount(1);
      await expect(cell(page, at)).toHaveAttribute("tabindex", "0");
    };

    // Plaatsen.
    await person(page, "Femke").focus();
    await page.keyboard.press(key);
    await expect(person(page, "Femke")).toHaveAttribute("aria-pressed", "true");
    await cell(page, [1, 1]).focus();
    await page.keyboard.press(key);
    await expect(cell(page, [1, 1])).toHaveAccessibleName(/, Femke(,|$)/);
    await expect(person(page, "Femke")).toHaveAttribute("aria-pressed", "false");
    await stays([1, 1]);
    // Na het opnieuw tekenen werkt het volgende pijltje vanaf deze cel.
    await page.keyboard.press("ArrowRight");
    await expect(cell(page, [1, 2])).toBeFocused();
    await page.keyboard.press("ArrowLeft");

    // Oppakken: zonder keuze pakt dezelfde toets Femke op.
    await page.keyboard.press(key);
    await expect(cell(page, [1, 1])).not.toHaveAccessibleName(/Femke/);
    await expect(person(page, "Femke")).toHaveAttribute("aria-pressed", "true");
    await stays([1, 1]);
    // Heft de keuze weer op, via het fiche.
    await person(page, "Femke").focus();
    await page.keyboard.press(key);
    await expect(person(page, "Femke")).toHaveAttribute("aria-pressed", "false");

    // Doorstrepen: één keer drukken streept door, nog een keer haalt weg (geen dubbele afhandeling).
    await cell(page, [0, 0]).focus();
    await page.keyboard.press(key);
    await expect(cell(page, [0, 0])).toHaveAccessibleName(/doorgestreept$/);
    await stays([0, 0]);
    await page.keyboard.press(key);
    await expect(cell(page, [0, 0])).not.toHaveAccessibleName(/doorgestreept/);
    await stays([0, 0]);

    // De melding van een blokkerend object.
    await cell(page, [2, 4]).focus();
    await page.keyboard.press(key);
    await expect(status(page)).toHaveText(BLOCKED);
    await stays([2, 4]);
  });

  test(`UI-KEYS: ${key} op een fiche kiest en heft de keuze op, precies één keer per toets (UI-SELECT), en ${key} op "Wis het bord" wist het bord maar laat de vinkjes staan (UI-CLEAR)`, async ({ page }) => {
    await openTestPuzzle(page, FEEST);
    const femke = person(page, "Femke");
    await femke.focus();
    for (const pressed of ["true", "false", "true", "false"]) {
      await page.keyboard.press(key);
      await expect(femke).toHaveAttribute("aria-pressed", pressed);
      await expect(femke).toBeFocused();
    }
    await placeWith(page, "Koen", [0, 3], key);
    const tick = page.getByRole("checkbox").first();
    await tick.focus();
    await page.keyboard.press("Space");
    await expect(tick).toBeChecked();

    await button(page, CLEAR).focus();
    await page.keyboard.press(key);
    await expect(cell(page, [0, 3])).not.toHaveAccessibleName(/Koen/);
    expect(await cardStatus(page, "Koen")).toBe("Nog niet geplaatst");
    await expect(page.getByRole("checkbox").first()).toBeChecked();
  });
}

test("UI-TICK: spatie op een vakje vinkt de clue aan en weer uit, en de afgevinkte zin is doorgehaald", async ({ page }) => {
  await openTestPuzzle(page, FEEST);
  const tick = page.getByRole("checkbox").first();
  const struck = () =>
    tick.evaluate((input) => {
      const label = input.closest("label");
      return [input, ...(label?.querySelectorAll("*") ?? [])].some((element) => getComputedStyle(element).textDecorationLine.includes("line-through"));
    });
  await tick.focus();
  expect(await struck()).toBe(false);
  await page.keyboard.press("Space");
  await expect(tick).toBeChecked();
  expect(await struck()).toBe(true);
  await page.keyboard.press("Space");
  await expect(tick).not.toBeChecked();
  expect(await struck()).toBe(false);
});

// --- UI-KEYS: een puzzel oplossen met alleen het toetsenbord -------------------------------------------------

test('UI-KEYS: "tuinhuis-4x4" oplossen met alleen het toetsenbord: geen enkele muisklik, de statusregio kreeg alleen de melding "Opgelost.", en de live-regio kondigde elke persoon met zijn cel aan', async ({ page }) => {
  await watch(page);
  await openTestPuzzle(page, TUINHUIS);
  for (const [name, at] of Object.entries(TUINHUIS_SOLUTION)) {
    await tabTo(page, person(page, name));
    await page.keyboard.press("Enter");
    await tabBackToBoard(page);
    await arrowTo(page, at);
    await page.keyboard.press("Space");
    await expect(cell(page, at)).toHaveAccessibleName(new RegExp(`, ${name}(,|$)`));
  }
  await tabTo(page, button(page, CHECK));
  await page.keyboard.press("Enter");
  await expect(status(page)).toHaveText(TUINHUIS_SOLVED);

  const log = await readLog(page);
  expect(log.clicks.length, "elke toetsaanslag op een knop gaf een klik").toBeGreaterThan(0);
  expect(log.clicks.every((detail) => detail === 0), `muisklikken: ${log.clicks.join(",")}`).toBe(true);
  expect(texts(log.status)).toEqual([TUINHUIS_SOLVED]);
  for (const [name, at] of Object.entries(TUINHUIS_SOLUTION)) {
    expect(
      texts(log.announce).some((text) => text.includes(name) && text.includes(coordinate(at))),
      `aankondiging voor ${name} op ${coordinate(at)}: ${JSON.stringify(log.announce)}`,
    ).toBe(true);
  }
});

test("UI-LOCK: (UI-KEYS) op een vergrendeld bord doen Enter en spatie op cellen, fiches, \"Wis het bord\" en \"Controleer oplossing\" niets: geen nieuwe melding of aankondiging, de melding blijft, en de pijltjes verplaatsen nog wel de focus", async ({ page }) => {
  test.setTimeout(60_000);
  await watch(page);
  await openTestPuzzle(page, FEEST);
  await placeAll(page, FEEST_SOLUTION);
  await button(page, CHECK).focus();
  await page.keyboard.press("Enter");
  const solved = await statusText(page);
  expect(solved).toMatch(/^Opgelost\. /);
  const before = await readLog(page);
  const names = await boardNames(page);
  const cards = await page.locator(".person-status").allTextContents();

  for (const key of ["Enter", "Space"]) {
    for (const at of [[0, 3], [0, 0], [2, 4]] as Cell[]) {
      await cell(page, at).focus();
      await page.keyboard.press(key);
    }
    await person(page, "Femke").focus();
    await page.keyboard.press(key);
    await button(page, CLEAR).focus();
    await page.keyboard.press(key);
    await button(page, CHECK).focus();
    await page.keyboard.press(key);
  }
  // Een vakje afvinken laat de melding en de aankondiging ook staan.
  const tick = page.getByRole("checkbox").first();
  await tick.focus();
  await page.keyboard.press("Space");
  await expect(tick).toBeChecked();

  expect(await boardNames(page)).toEqual(names);
  expect(await page.locator(".person-status").allTextContents()).toEqual(cards);
  await expect(person(page, "Femke")).toHaveAttribute("aria-pressed", "false");
  await expect(status(page)).toHaveText(solved);
  const after = await readLog(page);
  expect(after.statusRecords, "mutaties in de statusregio").toBe(before.statusRecords);
  expect(after.announceRecords, "mutaties in de live-regio").toBe(before.announceRecords);

  await cell(page, [0, 0]).focus();
  await page.keyboard.press("ArrowDown");
  await expect(cell(page, [1, 0])).toBeFocused();
});

// --- UI-ANNOUNCE ---------------------------------------------------------------------------------------------------

for (const [name, at] of Object.entries(FEEST_SOLUTION)) {
  test(`UI-ANNOUNCE: ${name} plaatsen op ${coordinate(at)} wordt aangekondigd met zijn volledige naam en de cel (UI-COORD), zonder melding; verplaatsen en oppakken ook`, async ({ page }) => {
    await openTestPuzzle(page, FEEST);
    await placeWith(page, name, at);
    await expect(announcer(page)).toContainText(name);
    await expect(announcer(page)).toContainText(coordinate(at));
    await expect(status(page)).toHaveText("");
    // Ook het dossier en de naam van de cel noemen de cel en de volledige naam.
    expect(await cardStatus(page, name)).toContain(coordinate(at));
    await expect(cell(page, at)).toHaveAccessibleName(new RegExp(`^${coordinate(at)},.*${name}`));

    // Verplaatsen naar een andere cel van de oplossing.
    const other = Object.values(FEEST_SOLUTION).find(([r, c]) => r !== at[0] && c !== at[1]) ?? [0, 0];
    await cell(page, at).focus();
    await page.keyboard.press("Enter");
    await expect(person(page, name)).toHaveAttribute("aria-pressed", "true");
    // Oppakken is aangekondigd met de cel waar de persoon stond.
    await expect(announcer(page)).toContainText(name);
    await expect(announcer(page)).toContainText(coordinate(at));
    await expect(status(page)).toHaveText("");
    expect(await cardStatus(page, name)).toBe("Nog niet geplaatst");
    await cell(page, other).focus();
    await page.keyboard.press("Enter");
    await expect(announcer(page)).toContainText(name);
    await expect(announcer(page)).toContainText(coordinate(other));
    await expect(status(page)).toHaveText("");
    await expect(cell(page, at)).not.toHaveAccessibleName(new RegExp(name));
    expect(await cardStatus(page, name)).toContain(coordinate(other));
  });
}

test("UI-ANNOUNCE: verdringen: Koen op de cel van Femke noemt Koen, de cel en Femke, en Femke staat daarna nergens meer", async ({ page }) => {
  await openTestPuzzle(page, FEEST);
  await placeWith(page, "Femke", [1, 1]);
  await placeWith(page, "Koen", [1, 1]);
  for (const text of ["Koen", "Rij 2, kolom 2", "Femke"]) await expect(announcer(page)).toContainText(text);
  await expect(status(page)).toHaveText("");
  expect(await cardStatus(page, "Femke")).toBe("Nog niet geplaatst");
  expect((await boardNames(page)).filter((name) => name.includes("Femke"))).toEqual([]);
});

test("UI-PLACE: (besluit PO bij F7) de gekozen persoon op de cel waar hij al staat is plaatsen: hij blijft staan, niemand is gekozen, en de aankondiging komt opnieuw in de live-regio", async ({ page }) => {
  await watch(page);
  await openTestPuzzle(page, FEEST);
  await placeWith(page, "Femke", [1, 1]);
  const first = await readLog(page);
  await person(page, "Femke").focus();
  await page.keyboard.press("Enter");
  await expect(person(page, "Femke")).toHaveAttribute("aria-pressed", "true");
  await cell(page, [1, 1]).focus();
  await page.keyboard.press("Enter");
  await expect(cell(page, [1, 1])).toHaveAccessibleName(/, Femke(,|$)/);
  await expect(person(page, "Femke")).toHaveAttribute("aria-pressed", "false");
  expect(await cardStatus(page, "Femke")).toContain("Rij 2, kolom 2");
  await expect(status(page)).toHaveText("");
  await expect(announcer(page)).toContainText("Femke");
  await expect(announcer(page)).toContainText("Rij 2, kolom 2");
  const second = await readLog(page);
  const added = (log: RegionLog) => texts(log.announce).filter((text) => text.includes("Femke") && text.includes("Rij 2, kolom 2")).length;
  expect(added(second), "de aankondiging is opnieuw in de live-regio gezet").toBe(added(first) + 1);
});

test("UI-ANNOUNCE: (UI-KEYS) de live-regio is visueel verborgen maar niet voor hulptechnologie, bestaat al bij het laden, en is een ander element dan de statusregio", async ({ page }) => {
  await openTestPuzzle(page, FEEST);
  const inspect = () =>
    announcer(page).evaluate((element) => {
      const chain: Array<{ display: string; visibility: string; ariaHidden: string | null; hidden: boolean; inert: boolean }> = [];
      for (let node: Element | null = element; node !== null; node = node.parentElement) {
        const style = getComputedStyle(node);
        chain.push({
          display: style.display,
          visibility: style.visibility,
          ariaHidden: node.getAttribute("aria-hidden"),
          hidden: (node as HTMLElement).hidden === true,
          inert: (node as HTMLElement).inert === true,
        });
      }
      const box = element.getBoundingClientRect();
      const style = getComputedStyle(element);
      const statusRegion = document.querySelector('[role="status"]');
      return {
        live: element.getAttribute("aria-live"),
        role: element.getAttribute("role"),
        width: box.width,
        height: box.height,
        clipped: style.overflow === "hidden" || style.clipPath !== "none" || style.clip !== "auto",
        chain,
        separate: statusRegion !== null && statusRegion !== element && !statusRegion.contains(element) && !element.contains(statusRegion),
        text: element.textContent ?? "",
      };
    });
  const loaded = await inspect();
  expect(loaded.text).toBe("");
  await placeWith(page, "Femke", [1, 1]);
  await expect(announcer(page)).toContainText("Femke");
  for (const seen of [loaded, await inspect()]) {
    expect(seen.live).toBe("polite");
    expect(seen.role).not.toBe("status");
    expect(seen.width).toBeLessThanOrEqual(1);
    expect(seen.height).toBeLessThanOrEqual(1);
    expect(seen.clipped).toBe(true);
    for (const level of seen.chain) {
      expect(level.display).not.toBe("none");
      expect(level.visibility).not.toBe("hidden");
      expect(level.ariaHidden).not.toBe("true");
      expect(level.hidden).toBe(false);
      expect(level.inert).toBe(false);
    }
    expect(seen.separate).toBe(true);
  }
  await expect(page.locator("[aria-live]")).toHaveCount(2);
});

test('UI-ANNOUNCE: "Toon oplossing (alleen preview)" met Tab en Enter wordt aangekondigd met het woord "oplossing", zonder melding, en zet alle personen op hun cel', async ({ page }) => {
  await openTestPuzzle(page, FEEST);
  await showBlocked(page);
  await tabTo(page, button(page, SHOW));
  await page.keyboard.press("Enter");
  await expect(announcer(page)).toContainText(/oplossing/i);
  await expect(status(page)).toHaveText("");
  for (const [name, at] of Object.entries(FEEST_SOLUTION)) {
    await expect(cell(page, at)).toHaveAccessibleName(new RegExp(`, ${name}(,|$)`));
  }
});

// --- UI-MESSAGE (via het toetsenbord) ---------------------------------------------------------------------------

test("UI-MESSAGE: er is één statusregio, bij het laden leeg zonder kinderen, en een melding is er precies de tekst in, zonder extra elementen", async ({ page }) => {
  await openTestPuzzle(page, FEEST);
  await expect(status(page)).toHaveCount(1);
  await expect(status(page)).toHaveText("");
  expect(await status(page).evaluate((element) => element.childElementCount)).toBe(0);
  await showBlocked(page);
  expect(await status(page).evaluate((element) => ({ text: element.textContent, children: element.childElementCount }))).toEqual({
    text: BLOCKED,
    children: 0,
  });
  await expect(status(page)).toHaveCount(1);
});

test("UI-MESSAGE: dezelfde melding twee keer achter elkaar (Enter op een blokkerend object) komt twee keer als nieuwe tekst in de statusregio, en er staat één melding", async ({ page }) => {
  await watch(page);
  await openTestPuzzle(page, FEEST);
  await cell(page, [2, 4]).focus();
  await page.keyboard.press("Enter");
  await expect(status(page)).toHaveText(BLOCKED);
  await page.keyboard.press("Enter");
  await expect(status(page)).toHaveText(BLOCKED);
  const log = await readLog(page);
  expect(texts(log.status)).toEqual([BLOCKED, BLOCKED]);
});

/** Laat de klok in stappen van 100 ms lopen tot de melding weg is, en geeft de duur in ms terug. */
async function messageDuration(page: Page): Promise<number> {
  for (let elapsed = 100; elapsed <= 12_000; elapsed += 100) {
    await page.clock.runFor(100);
    if ((await statusText(page)) === "") return elapsed;
  }
  throw new Error("de melding verdwijnt niet");
}

test("UI-MESSAGE: een melding van het toetsenbord verdwijnt na een vaste duur van 3 tot 10 seconden (twee keer dezelfde duur), en een nieuwe melding krijgt weer de volle duur, ook met dezelfde tekst (V72)", async ({ page }) => {
  await openWithPausedClock(page, FEEST);
  await showBlocked(page);
  await page.clock.runFor(2800);
  await expect(status(page)).toHaveText(BLOCKED);
  const duration = 2800 + (await messageDuration(page));
  expect(duration).toBeGreaterThanOrEqual(3000);
  expect(duration).toBeLessThanOrEqual(10_000);

  await showBlocked(page);
  expect(await messageDuration(page)).toBe(duration);

  // Een verse timer: opnieuw dezelfde melding vlak voor het einde laat haar de volle duur staan.
  await showBlocked(page);
  await page.clock.runFor(duration - 200);
  await expect(status(page)).toHaveText(BLOCKED);
  await page.keyboard.press("Enter");
  await expect(status(page)).toHaveText(BLOCKED);
  await page.clock.runFor(duration - 200);
  await expect(status(page)).toHaveText(BLOCKED);
  await page.clock.runFor(300);
  await expect(status(page)).toHaveText("");
});

test(`UI-MESSAGE: een nieuwe melding vervangt de staande: eerst de blokkeermelding, dan "Controleer oplossing" met Enter op een onvolledig bord geeft alleen "${INCOMPLETE_6}"`, async ({ page }) => {
  await openTestPuzzle(page, FEEST);
  await showBlocked(page);
  await button(page, CHECK).focus();
  await page.keyboard.press("Enter");
  await expect(status(page)).toHaveText(INCOMPLETE_6);
});

test('UI-MESSAGE: op "tuinhuis-4x4" noemt de controle van een onvolledig bord "vier" personen, en vervangt de blokkeermelding', async ({ page }) => {
  await openTestPuzzle(page, TUINHUIS);
  await placeWith(page, "Thijs", TUINHUIS_SOLUTION.Thijs as Cell);
  await button(page, CHECK).focus();
  await page.keyboard.press("Enter");
  await expect(status(page)).toHaveText(INCOMPLETE_4);
});

/** Stappen die een staande melding meteen weghalen (UI-MESSAGE); `prepare` zet de situatie klaar vóór de melding komt. */
const CLEARING_STEPS: Array<{ name: string; prepare?: (page: Page) => Promise<void>; act: (page: Page) => Promise<void> }> = [
  {
    name: "kiezen",
    act: async (page) => {
      await person(page, "Femke").focus();
      await page.keyboard.press("Enter");
    },
  },
  {
    name: "de keuze opheffen",
    prepare: async (page) => {
      await person(page, "Femke").focus();
      await page.keyboard.press("Enter");
    },
    act: async (page) => {
      await person(page, "Femke").focus();
      await page.keyboard.press("Enter");
    },
  },
  {
    name: "plaatsen",
    prepare: async (page) => {
      await person(page, "Femke").focus();
      await page.keyboard.press("Enter");
    },
    act: async (page) => {
      await cell(page, [1, 1]).focus();
      await page.keyboard.press("Enter");
    },
  },
  {
    name: "verdringen",
    prepare: async (page) => {
      await placeWith(page, "Femke", [1, 1]);
      await person(page, "Koen").focus();
      await page.keyboard.press("Enter");
    },
    act: async (page) => {
      await cell(page, [1, 1]).focus();
      await page.keyboard.press("Enter");
    },
  },
  {
    name: "oppakken",
    prepare: async (page) => placeWith(page, "Femke", [1, 1]),
    act: async (page) => {
      await cell(page, [1, 1]).focus();
      await page.keyboard.press("Enter");
    },
  },
  {
    name: "doorstrepen",
    act: async (page) => {
      await cell(page, [0, 0]).focus();
      await page.keyboard.press("Space");
    },
  },
  {
    name: `"${CLEAR}"`,
    act: async (page) => {
      await button(page, CLEAR).focus();
      await page.keyboard.press("Enter");
    },
  },
  {
    name: `"${SHOW}"`,
    act: async (page) => {
      await button(page, SHOW).focus();
      await page.keyboard.press("Enter");
    },
  },
  {
    name: `"${RESTART}"`,
    act: async (page) => {
      await button(page, RESTART).focus();
      await page.keyboard.press("Enter");
    },
  },
];

for (const step of CLEARING_STEPS) {
  test(`UI-MESSAGE: ${step.name} met het toetsenbord haalt een staande melding meteen weg (statusregio leeg)`, async ({ page }) => {
    await openTestPuzzle(page, FEEST);
    await step.prepare?.(page);
    await showBlocked(page);
    await step.act(page);
    await expect(status(page)).toHaveText("");
  });
}

const KEEPING_STEPS: Array<{ name: string; act: (page: Page) => Promise<void> }> = [
  {
    name: "een pijltje (de focus verplaatsen)",
    act: async (page) => {
      await page.keyboard.press("ArrowLeft");
    },
  },
  {
    name: "Tab naar een ander element",
    act: async (page) => {
      await page.keyboard.press("Tab");
    },
  },
  {
    name: "een clue afvinken met spatie",
    act: async (page) => {
      const tick = page.getByRole("checkbox").first();
      await tick.focus();
      await page.keyboard.press("Space");
      await expect(tick).toBeChecked();
    },
  },
];

for (const step of KEEPING_STEPS) {
  test(`UI-MESSAGE: ${step.name} laat een staande melding staan, en ze verdwijnt binnen 10 seconden na haar komst`, async ({ page }) => {
    await openWithPausedClock(page, FEEST);
    await showBlocked(page);
    await page.clock.runFor(1000);
    await step.act(page);
    await expect(status(page)).toHaveText(BLOCKED);
    await page.clock.runFor(1900);
    await expect(status(page)).toHaveText(BLOCKED);
    await page.clock.runFor(7300);
    await expect(status(page)).toHaveText("");
  });
}

test("UI-MESSAGE: de meldingen van de controle met Enter staan precies volgens UI-CHECK en verdwijnen binnen 3 tot 10 seconden (V73)", async ({ page }) => {
  await openWithPausedClock(page, FEEST);
  await button(page, CHECK).focus();
  await page.keyboard.press("Enter");
  await expect(status(page)).toHaveText(INCOMPLETE_6);
  await page.clock.runFor(2800);
  await expect(status(page)).toHaveText(INCOMPLETE_6);
  await page.clock.runFor(7300);
  await expect(status(page)).toHaveText("");

  // Twee personen omgewisseld: een volledige plaatsing die niet de oplossing is.
  const swapped: Record<string, Cell> = { ...FEEST_SOLUTION, Koen: FEEST_SOLUTION.Femke as Cell, Femke: FEEST_SOLUTION.Koen as Cell };
  await placeAll(page, swapped);
  await button(page, CHECK).focus();
  await page.keyboard.press("Enter");
  await expect(status(page)).toHaveText(WRONG);
  await page.clock.runFor(2800);
  await expect(status(page)).toHaveText(WRONG);
  await page.clock.runFor(7300);
  await expect(status(page)).toHaveText("");
});

test('UI-LOCK: "Opgelost. …" verdwijnt niet vanzelf (60 seconden), niet door een pijltje, een vinkje of Enter op een cel, en na herladen staat ze er weer; alleen "Begin opnieuw (alleen preview)" haalt haar weg (V64, V73)', async ({ page }) => {
  test.setTimeout(60_000);
  await openWithPausedClock(page, FEEST);
  await placeAll(page, FEEST_SOLUTION);
  await button(page, CHECK).focus();
  await page.keyboard.press("Enter");
  const solved = await statusText(page);
  expect(solved).toMatch(/^Opgelost\. /);
  await page.clock.runFor(60_000);
  await expect(status(page)).toHaveText(solved);
  await cell(page, [0, 0]).focus();
  await page.keyboard.press("ArrowRight");
  await page.keyboard.press("Enter");
  const tick = page.getByRole("checkbox").first();
  await tick.focus();
  await page.keyboard.press("Space");
  await expect(status(page)).toHaveText(solved);

  await page.reload();
  await expect(status(page)).toHaveText(solved);

  await button(page, RESTART).focus();
  await page.keyboard.press("Enter");
  await expect(status(page)).toHaveText("");
  await placeWith(page, "Femke", [1, 1]);
});

// --- UI-A11Y ---------------------------------------------------------------------------------------------------

test("UI-COORD: op feest-6x6 en tuinhuis-4x4 noemt elke cel in leesvolgorde haar eigen, unieke coordinaat (1-gebaseerd), en N is niet op 6 vastgezet", async ({ page }) => {
  for (const [name, size] of [
    [FEEST, 6],
    [TUINHUIS, 4],
  ] as Array<[string, number]>) {
    await openTestPuzzle(page, name);
    const names = await boardNames(page);
    expect(names, name).toHaveLength(size * size);
    names.forEach((label, index) => {
      expect(label.startsWith(`${coordinate([Math.floor(index / size), index % size])},`), `${name}: ${label}`).toBe(true);
    });
    expect(new Set(names.map((label) => label.split(",").slice(0, 2).join(","))).size).toBe(size * size);
    expect(names.some((label) => label.startsWith(`Rij ${size + 1},`) || label.startsWith("Rij 0,"))).toBe(false);
  }
});

test("UI-A11Y: op elke pagina van de preview heeft elke cel, elk fiche, elk vakje en elke knop de toegankelijke naam die de spec noemt, en elke link heeft een naam", async ({ page }) => {
  test.setTimeout(180_000);
  await page.goto("/");
  const hrefs = await page.locator('a[href*="testpuzzels/"]').evaluateAll((links) => links.map((link) => (link as HTMLAnchorElement).href));
  expect(hrefs.length).toBeGreaterThanOrEqual(4);

  const named = /^\s*- (button|checkbox|link)(?: "((?:[^"\\]|\\.)*)")?/;
  for (const href of ["/", ...hrefs]) {
    await page.goto(href);
    const snapshot = await page.locator("body").ariaSnapshot();
    const items = snapshot.split("\n").flatMap((line) => {
      const match = named.exec(line);
      return match === null ? [] : [{ role: match[1] as string, name: (match[2] ?? "").replace(/\\(.)/g, "$1") }];
    });
    for (const item of items) expect(item.name.trim(), `${href}: ${item.role} zonder naam`).not.toBe("");
    if (href === "/") continue;

    const dom = await page.evaluate(() => ({
      cells: document.querySelectorAll(".cell").length,
      persons: [...document.querySelectorAll<HTMLElement>(".person-card")].map((card) => card.dataset.person ?? ""),
      clues: [...document.querySelectorAll(".clue-tick")].map((tick) => tick.closest("label")?.textContent?.trim() ?? ""),
    }));
    const byRole = (role: string) => items.filter((item) => item.role === role).map((item) => item.name);
    const buttons = byRole("button");
    expect(buttons.filter((label) => /^Rij \d+, kolom \d+(,|$)/.test(label)), href).toHaveLength(dom.cells);
    for (const name of dom.persons) expect(buttons.filter((label) => label === name), `${href}: fiche ${name}`).toHaveLength(1);
    expect(byRole("checkbox"), href).toEqual(dom.clues);
    for (const name of [CHECK, CLEAR, SHOW, RESTART]) expect(buttons.filter((label) => label === name), `${href}: ${name}`).toHaveLength(1);
  }
});

/** Zet landhuis-6x6 in een rijke toestand, met het toetsenbord: Sophie [1, 2], Henk [0, 5], [0, 0] doorgestreept en Lotte gekozen. */
async function setUpRichLandhuis(page: Page): Promise<void> {
  await placeWith(page, "Sophie", [1, 2]);
  await placeWith(page, "Henk", [0, 5]);
  await cell(page, [0, 0]).focus();
  await page.keyboard.press("Space");
  await person(page, "Lotte").focus();
  await page.keyboard.press("Enter");
}

async function focusRing(page: Page): Promise<{ key: string; visible: boolean }> {
  return page.evaluate(() => {
    const active = document.activeElement;
    if (!(active instanceof HTMLElement)) return { key: "geen", visible: false };
    const style = getComputedStyle(active);
    const outline = style.outlineStyle !== "none" && Number.parseFloat(style.outlineWidth) > 0;
    return { key: `${active.tagName} ${(active.getAttribute("aria-label") ?? active.textContent ?? "").trim().slice(0, 50)}`, visible: outline || style.boxShadow !== "none" };
  });
}

test("UI-A11Y: de focus is zichtbaar op elke cel in elke toestand: leeg, met persoon, doorgestreept, blokkerend, gedimd en met een gekozen persoon", async ({ page }) => {
  await openTestPuzzle(page, LANDHUIS);
  await setUpRichLandhuis(page);
  const missing: string[] = [];
  for (let row = 0; row < 6; row++) {
    for (let col = 0; col < 6; col++) {
      await cell(page, [row, col]).focus();
      const ring = await focusRing(page);
      if (!ring.visible) missing.push(ring.key);
    }
  }
  expect(missing, "cellen met focus zonder zichtbare focusrand").toEqual([]);
  const states = await boardNames(page);
  expect(states.some((label) => label.endsWith("doorgestreept"))).toBe(true);
  expect(states.some((label) => label.includes("rij of kolom bezet"))).toBe(true);
  expect(states.some((label) => label.endsWith("hier kan niemand staan"))).toBe(true);
  expect(states.some((label) => label.includes("Sophie"))).toBe(true);
});

test("UI-A11Y: het element met focus is het bovenste element op zijn middelpunt, voor alles wat Tab en de pijltjes bereiken, op elke schermbreedte", async ({ page }) => {
  await openTestPuzzle(page, LANDHUIS);
  await setUpRichLandhuis(page);
  const hidden = async () =>
    page.evaluate(() => {
      const active = document.activeElement;
      if (!(active instanceof HTMLElement) || active === document.body) return null;
      const box = active.getBoundingClientRect();
      const x = box.left + box.width / 2;
      const y = box.top + box.height / 2;
      const hit = document.elementFromPoint(x, y);
      const label = (active as HTMLInputElement).labels ?? [];
      const ok = hit !== null && (hit === active || active.contains(hit) || [...label].some((owner) => owner === hit || owner.contains(hit)));
      return ok ? "" : `${active.tagName} ${(active.getAttribute("aria-label") ?? active.textContent ?? "").trim().slice(0, 40)} op (${Math.round(x)}, ${Math.round(y)}), bedekt door ${hit?.tagName}.${hit?.className}`;
    });
  const covered: string[] = [];
  for (let row = 0; row < 6; row++) {
    for (let col = 0; col < 6; col++) {
      await cell(page, [row, col]).focus();
      const found = await hidden();
      if (found) covered.push(found);
    }
  }
  await page.locator("body").focus();
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
  for (let n = 0; n < MAX_TABS; n++) {
    await page.keyboard.press("Tab");
    const now = await focused(page);
    if (now.key === "body") break;
    const found = await hidden();
    if (found) covered.push(found);
  }
  expect(covered, "elementen met focus die bedekt zijn").toEqual([]);
});

test("UI-A11Y: de legenda noemt in tekst wat arcering, dikke lijn en dimmen betekenen; de toestand van cellen staat in hun naam en verandert mee (arcering en dimmen samen, doorstreping weg, persoon opgepakt)", async ({ page }) => {
  await openTestPuzzle(page, LANDHUIS);
  const legend = page.locator(".legend");
  for (const text of ["Hier kan niemand staan", "Muur tussen kamers", "Rij of kolom al bezet"]) await expect(legend).toContainText(text);

  await placeWith(page, "Sophie", [1, 2]);
  await cell(page, [0, 0]).focus();
  await page.keyboard.press("Space");
  await expect(cell(page, [0, 0])).toHaveAccessibleName(/doorgestreept$/);
  await expect(cell(page, [1, 1])).toHaveAccessibleName(/rij of kolom bezet/);
  await expect(cell(page, [0, 4])).toHaveAccessibleName(/hier kan niemand staan$/);
  await expect(cell(page, [0, 4])).not.toHaveAccessibleName(/rij of kolom bezet/);
  await expect(cell(page, [1, 2])).toHaveAccessibleName(/^Rij 2, kolom 3,.*Sophie/);

  // Sophie oppakken en weer neerleggen, de doorstreping weghalen.
  await cell(page, [1, 2]).focus();
  await page.keyboard.press("Enter");
  await person(page, "Sophie").focus();
  await page.keyboard.press("Enter");
  await expect(person(page, "Sophie")).toHaveAttribute("aria-pressed", "false");
  await cell(page, [0, 0]).focus();
  await page.keyboard.press("Space");
  await expect(cell(page, [1, 1])).not.toHaveAccessibleName(/rij of kolom bezet/);
  await expect(cell(page, [0, 0])).not.toHaveAccessibleName(/doorgestreept/);

  // Henk in rij 1: de tafel [0, 4] is gedimd én gearceerd.
  await placeWith(page, "Henk", [0, 5]);
  await expect(cell(page, [0, 4])).toHaveAccessibleName(/rij of kolom bezet/);
  await expect(cell(page, [0, 4])).toHaveAccessibleName(/hier kan niemand staan$/);
});

for (const name of GOLDEN_NAMES) {
  test(`UI-A11Y: in het dossier van ${name} staat de rol van elke persoon in woorden (precies één Slachtoffer) en zijn geslacht als man of vrouw`, async ({ page }) => {
    await openTestPuzzle(page, name);
    const puzzle = golden(name);
    expect(puzzle.persons.filter((entry) => entry.role === "victim")).toHaveLength(1);
    for (const entry of puzzle.persons) {
      const card = page.locator(`.person-card[data-person="${entry.name}"]`);
      await expect(card.locator(".person-role")).toHaveText(entry.role === "victim" ? "Slachtoffer" : "Verdachte");
      await expect(card.locator(".person-gender")).toHaveText(entry.gender === "m" ? "man" : "vrouw");
    }
  });
}
