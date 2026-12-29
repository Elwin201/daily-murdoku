import type { Puzzle } from "../src/model/puzzle.js";
import { renderBoard } from "../src/ui/board.js";
import { randomBoard } from "../src/ui/random-board-fixture.js";
import { cellsWithoutSquare, checkClickAreas, showBoard } from "./bord.js";
import { expect, test, type Page } from "./fixtures.js";
import { clickBoundaries, readLines, type LineReading } from "./schuin-bord-lijnen.js";
import { golden, openTestPuzzle } from "./testpuzzels.js";

/*
 * Aanvulling op schuin-bord.spec.ts (story #172; spec UI-VIEW, UI-MOBILE, UI-WALL, UI-A11Y, besluit
 * V88). Waar die tests het klikvlak met de vloer uit de tekening vergelijken (één rekenmodel), meten
 * deze tests het klikvlak tegen wat de speler echt ziet: de lijnen in de pixels van het scherm
 * (schuin-bord-lijnen.ts). Verder: een vinger op beide kanten van een muur, van breedte wisselen
 * tijdens het spelen, elke breedte rond de omslag van de camera, en wat een schermlezer van het bord
 * hoort.
 */

const cell = (page: Page, row: number, col: number) => page.locator(`.cell[data-row="${row}"][data-col="${col}"]`);
const SHOW_SOLUTION = "Toon oplossing (alleen preview)";

/** De grens van een klikvlak ligt op het midden van de lijn (UI-VIEW): 1 CSS-pixel is de grens van de spec. */
const SPEC_TOLERANCE_PX = 1;

/** Meet elke grens van de klikvlakken tegen de lijnen in het beeld en geeft de metingen terug. */
async function measureLines(page: Page, name: string | Puzzle): Promise<{ readings: LineReading[]; measured: number }> {
  const puzzle = typeof name === "string" ? golden(name) : name;
  await page.evaluate(() => document.fonts.ready);
  // De muis van het bord af: rond een kamer die oplicht heeft de muur een lichte kern (UI-LIGHT).
  await page.mouse.move(0, 0);
  const { samples, anomalies } = await clickBoundaries(page, puzzle.size, (row, col) => puzzle.roomGrid[row]?.[col]);
  // Langs elke rij en kolom komen de cellen in de goede volgorde, zonder gat of vreemde cel ertussen.
  expect(anomalies, "volgorde van de cellen langs elke rij en kolom").toEqual([]);
  const readings = await readLines(page, samples);
  return { readings, measured: samples.length };
}

/** UI-VIEW en UI-WALL: elk punt ligt op hoogstens 1 pixel van het midden van zijn lijn; muren zijn dik, de rest dun. */
function expectOnLines({ readings, measured }: { readings: LineReading[]; measured: number }, what: string, atLeast = 0.5): void {
  // Het meeste is te vergelijken; de rest ligt onder een kamernaam, meubel, pion of kruis.
  expect(readings.length, `${what}: meetpunten`).toBeGreaterThan(measured * atLeast);
  const off = readings.filter((reading) => !(Math.abs(reading.center - reading.flip) <= SPEC_TOLERANCE_PX));
  expect(
    off.map((reading) => `${reading.axis} tussen ${reading.between.join(" en ")} bij ${reading.at.toFixed(0)}: klikvlak ${reading.flip.toFixed(2)}, lijn ${reading.center.toFixed(2)}`),
    `${what}: klikvlak en lijn liggen verder dan ${SPEC_TOLERANCE_PX} pixel uit elkaar`,
  ).toEqual([]);
  // Dik en dun zijn in de pixels te zien (UI-WALL): een muur minstens 3 pixels, een dunne lijn hoogstens 2 en wel zichtbaar.
  const [walls, lines] = [readings.filter((reading) => reading.thick), readings.filter((reading) => !reading.thick)];
  expect(walls.length, `${what}: muren`).toBeGreaterThan(0);
  expect(lines.length, `${what}: dunne lijnen`).toBeGreaterThan(0);
  expect(walls.filter((reading) => reading.inkWidth < 3).map((reading) => `${reading.between.join(" en ")}: ${reading.inkWidth.toFixed(2)}`), `${what}: te dunne muren`).toEqual([]);
  expect(lines.filter((reading) => reading.inkWidth > 2 || reading.inkWidth < 0.1).map((reading) => `${reading.between.join(" en ")}: ${reading.inkWidth.toFixed(2)}`), `${what}: dunne lijnen die te dik of niet te zien zijn`).toEqual([]);
}

// --- UI-VIEW: de grens van het klikvlak is het midden van de lijn, onafhankelijk gemeten -------------

for (const name of ["feest-6x6", "villa-6x6", "tuinhuis-4x4"]) {
  test(`UI-VIEW: op ${name} ligt elke grens van een klikvlak, ook die met de rand van het bord, op het midden van de lijn of muur die de speler ziet (gemeten in de pixels)`, async ({ page }) => {
    await openTestPuzzle(page, name);
    expectOnLines(await measureLines(page, name), name);
  });
}

test.describe("op een scherm met een andere pixeldichtheid", () => {
  for (const factor of [1.25, 2]) {
    test.describe(`pixeldichtheid ${factor}`, () => {
      test.use({ deviceScaleFactor: factor });
      test(`UI-VIEW: bij een pixeldichtheid van ${factor} ligt de grens van elk klikvlak nog op het midden van de lijn`, async ({ page }) => {
        await openTestPuzzle(page, "feest-6x6");
        expectOnLines(await measureLines(page, "feest-6x6"), `feest-6x6 bij ${factor}`);
      });
    });
  }
});

// --- UI-VIEW: elke N en elke indeling van kamers -------------------------------------------------------

// Borden uit vaste seeds met samenhangende kamers van elke vorm, kamers van één cel, T-kruisingen, meubels
// en tot en met 12 kamers; N loopt tot 10. Ze komen in de pagina van feest-6x6 te staan, naast de stijl van de site.
const RANDOM_BOARDS: ReadonlyArray<readonly [seed: number, size: number, rooms: number]> = [[12, 5, 7], [14, 6, 10], [16, 10, 12]];

for (const [seed, size, rooms] of RANDOM_BOARDS) {
  test(`UI-VIEW: op een willekeurig bord van ${size} × ${size} met ${rooms} kamers (seed ${seed}) klik je overal de getekende cel aan, zonder gat, en ligt elke grens op het midden van zijn lijn`, async ({ page }) => {
    await openTestPuzzle(page, "feest-6x6");
    const puzzle = randomBoard(golden("feest-6x6"), seed, size, rooms);
    await page.locator(".board-section").evaluate((section, next) => { section.outerHTML = next; }, renderBoard(puzzle));
    await expect(page.locator(".board .cell")).toHaveCount(size * size);
    const { holes, wrong } = await checkClickAreas(page, 4);
    expect({ holes, wrong }).toEqual({ holes: [], wrong: [] });
    // Op een klein bord ligt bijna elke lijn onder een meubel of een kamernaam: een kwart is dan genoeg.
    expectOnLines(await measureLines(page, puzzle), `bord ${seed}`, 0.2);
    if (size <= 6) expect(await cellsWithoutSquare(page), "cellen kleiner dan 44 × 44").toEqual([]);
  });
}

// --- UI-VIEW, UI-MOBILE: de omslag van de camera ----------------------------------------------------

/**
 * De kleinste breedte van het venster in `[from, to]` waarop het bord 480 CSS-pixels breed is: daar slaat de
 * camera om (de brede tekening en de brede plaatsen van de cellen). Aan beide kanten daarvan moet het bord
 * in zijn geheel het ene of het andere beeld hebben: de tekening en de cellen wisselen op dezelfde breedte.
 */
async function firstWideWidth(page: Page, from: number, to: number): Promise<number> {
  const state = async (width: number): Promise<{ board: number; drawingWide: boolean; cellsWide: boolean }> => {
    await page.setViewportSize({ width, height: 900 });
    return page.locator(".board").evaluate((board) => {
      const style = getComputedStyle(board.querySelector(".cell") as Element);
      return {
        board: board.getBoundingClientRect().width,
        drawingWide: getComputedStyle(board.querySelector(".view-wide") as Element).display !== "none",
        // De cellen staan op de plaats van het brede beeld als hun `--x` gelijk is aan `--w-x` (en niet aan `--n-x`).
        cellsWide: style.getPropertyValue("--x") === style.getPropertyValue("--w-x") && style.getPropertyValue("--x") !== style.getPropertyValue("--n-x"),
      };
    });
  };
  const isWide = async (width: number): Promise<boolean> => {
    const { board, drawingWide, cellsWide } = await state(width);
    const where = `bij ${width} breed (bord ${board.toFixed(1)})`;
    expect(drawingWide, `${where}: de tekening is breed als het bord 480 of breder is`).toBe(board >= 480);
    expect(cellsWide, `${where}: de cellen staan op de plaats van het brede beeld als het bord 480 of breder is`).toBe(board >= 480);
    return board >= 480;
  };
  expect(await isWide(from), `bij ${from} breed is het bord smaller dan 480`).toBe(false);
  expect(await isWide(to), `bij ${to} breed is het bord 480 of breder`).toBe(true);
  let [low, high] = [from, to];
  while (high - low > 1) {
    const middle = Math.floor((low + high) / 2);
    if (await isWide(middle)) high = middle;
    else low = middle;
  }
  return high;
}

test("UI-VIEW: rond de breedte waarop de camera omslaat, op een telefoon en naast het dossier, klik je overal een cel aan en past in elke cel 44 × 44 (UI-MOBILE)", async ({ page }, testInfo) => {
  // De test zet zelf de breedte van het venster: één project is genoeg.
  test.skip(testInfo.project.name !== "chromium-1280x800", "de test kiest zijn eigen breedtes; de viewport van het project doet er niet toe");
  await openTestPuzzle(page, "feest-6x6");
  await page.evaluate(() => document.fonts.ready);
  // Onder elkaar het bord zo breed als het scherm, naast elkaar zo breed als zijn helft.
  const stacked = await firstWideWidth(page, 400, 700);
  const sideBySide = await firstWideWidth(page, 900, 1200);
  expect(sideBySide, "naast elkaar staan bord en dossier pas vanaf een breder scherm").toBeGreaterThan(stacked);

  const widths = [stacked - 1, stacked, sideBySide - 1, sideBySide];
  const problems: string[] = [];
  for (const width of widths) {
    await page.setViewportSize({ width, height: 900 });
    const { holes, wrong } = await checkClickAreas(page, 4);
    const small = await cellsWithoutSquare(page);
    const scrollWidth = await page.evaluate(() => Math.max(document.documentElement.scrollWidth, document.body.scrollWidth));
    if (holes.length > 0) problems.push(`${width}: ${holes.length} punten zonder cel, bijvoorbeeld ${holes[0]}`);
    if (wrong.length > 0) problems.push(`${width}: ${wrong.length} punten bij een andere cel dan de getekende, bijvoorbeeld ${wrong[0]}`);
    if (small.length > 0) problems.push(`${width}: geen 44 × 44 in ${small.length} cellen, bijvoorbeeld ${small[0]}`);
    if (scrollWidth > width) problems.push(`${width}: de pagina is ${scrollWidth} breed`);
  }
  expect(problems).toEqual([]);
});

test("UI-VIEW: ook aan beide kanten van de omslag ligt elke grens van een klikvlak op het midden van zijn lijn", async ({ page }) => {
  await openTestPuzzle(page, "feest-6x6");
  await page.evaluate(() => document.fonts.ready);
  const stacked = await firstWideWidth(page, 400, 700);
  for (const width of [stacked - 1, stacked]) {
    await page.setViewportSize({ width, height: 900 });
    expectOnLines(await measureLines(page, "feest-6x6"), `feest-6x6 bij een scherm van ${width}`);
  }
});

// --- UI-MOBILE: van schermgrootte wisselen tijdens het spelen ---------------------------------------

test("UI-MOBILE: wisselen van schermgrootte tijdens het spelen laat de klikvlakken kloppen en houdt plaatsingen, doorstrepingen en keuze: 1280, 390, een kantelend scherm en weer 390", async ({ page }) => {
  await openTestPuzzle(page, "feest-6x6");
  await page.evaluate(() => document.fonts.ready);
  await page.getByRole("button", { name: SHOW_SOLUTION, exact: true }).click();
  await expect(page.locator(".board .chip")).toHaveCount(6);
  // Drie vrije cellen doorstrepen, en een persoon kiezen.
  const crossed = [[0, 0], [4, 5], [5, 4]] as const;
  for (const [row, col] of crossed) {
    const label = (await cell(page, row, col).getAttribute("aria-label")) ?? "";
    if (label.includes("hier kan niemand staan") || label.includes(", Sophie") || label.includes("Femke")) continue;
    await cell(page, row, col).click();
  }
  const names = async (): Promise<(string | null)[]> => page.locator(".board .cell").evaluateAll((cells) => cells.map((element) => element.getAttribute("aria-label")));
  const before = await names();
  await expect(page.locator(".cell.crossed").first()).toBeVisible();
  await page.locator('.person-card[data-person="Femke"] .person-select').click();
  await expect(page.locator('.person-card[data-person="Femke"] .person-select')).toHaveAttribute("aria-pressed", "true");

  const steps = [{ width: 390, height: 844 }, { width: 1280, height: 800 }, { width: 844, height: 900 }, { width: 390, height: 844 }];
  for (const size of steps) {
    await page.setViewportSize(size);
    const where = `na het wisselen naar ${size.width}`;
    const { holes, wrong } = await checkClickAreas(page, 4);
    expect({ holes, wrong }, `${where}: klikvlakken`).toEqual({ holes: [], wrong: [] });
    if (size.width === 390) expect(await cellsWithoutSquare(page), `${where}: cellen kleiner dan 44 × 44`).toEqual([]);
    expect(await names(), `${where}: namen van de cellen`).toEqual(before);
    await expect(page.locator('.person-card[data-person="Femke"] .person-select'), where).toHaveAttribute("aria-pressed", "true");
    await expect(page.locator(".board .chip"), where).toHaveCount(6);
  }
  // En de grenzen liggen na al het wisselen nog op hun lijnen.
  // Met zes personen en drie kruisen op het bord ligt veel onder een pion of een kruis: een vijfde is genoeg.
  expectOnLines(await measureLines(page, "feest-6x6"), "feest-6x6 na het wisselen van schermgrootte", 0.2);
});

// --- UI-VIEW, UI-PLACE: een vinger op beide kanten van een muur ------------------------------------

test.describe("met een vinger op een telefoon", () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, deviceScaleFactor: 3 });

  test("UI-VIEW: een tik vlak links of rechts van een muur of lijn zet de persoon op de cel die de speler daar ziet (UI-PLACE)", async ({ page }) => {
    await openTestPuzzle(page, "feest-6x6");
    await page.evaluate(() => document.fonts.ready);
    const puzzle = golden("feest-6x6");
    const { samples } = await clickBoundaries(page, puzzle.size, (row, col) => puzzle.roomGrid[row]?.[col]);
    // Verticale en horizontale grenzen tussen twee cellen, zonder arcering, meubel, naam, pion of kruis erbij; één per cellenpaar.
    const seen = new Set<string>();
    const picks = samples.filter((sample) => {
      const key = sample.between.join(" ");
      if (sample.skip !== null || sample.between.includes("-") || seen.has(key)) return false;
      seen.add(key);
      return true;
    });
    const [vertical, horizontal] = [picks.filter((sample) => sample.axis === "x"), picks.filter((sample) => sample.axis === "y")];
    expect(vertical.length).toBeGreaterThan(8);
    expect(horizontal.length).toBeGreaterThan(8);
    const chosen = [...vertical.filter((_, index) => index % 4 === 0), ...horizontal.filter((_, index) => index % 4 === 0)];
    const femke = page.locator('.person-card[data-person="Femke"]');
    await femke.locator(".person-select").tap();
    await showBoard(page);
    const problems: string[] = [];
    for (const sample of chosen) {
      const [a, b] = sample.between.map((id) => id.split(",").map(Number)) as [[number, number], [number, number]];
      // Twee CSS-pixels van de grens: aan elke kant van de lijn, binnen de ruimte van een vingertop.
      const at = (side: number) => (sample.axis === "x" ? { x: sample.flip + side * 2, y: sample.at } : { x: sample.at, y: sample.flip + side * 2 });
      for (const [side, cellId] of [[-1, a], [1, b]] as const) {
        const point = at(side);
        await page.touchscreen.tap(point.x, point.y);
        const status = (await femke.locator(".person-status").textContent()) ?? "";
        const expected = `Rij ${cellId[0] + 1}, kolom ${cellId[1] + 1}`;
        if (status !== expected) problems.push(`${sample.axis} tussen ${sample.between.join(" en ")}: tik ${side < 0 ? "voor" : "na"} de grens gaf "${status}", verwacht "${expected}"`);
        // Pak Femke weer op: ze is dan weer gekozen.
        await page.touchscreen.tap(point.x, point.y);
        await expect(femke.locator(".person-status")).toHaveText("Nog niet geplaatst");
        await expect(femke.locator(".person-select")).toHaveAttribute("aria-pressed", "true");
      }
    }
    expect(problems).toEqual([]);
  });
});

// --- UI-A11Y, UI-KEYS: wat een schermlezer van het bord hoort ----------------------------------------

test("UI-A11Y: de toegankelijkheidsboom van het bord heeft precies de 36 cellen, elk één keer, ook al staat de tekening in twee beelden op de pagina; geen id komt twee keer voor", async ({ page }) => {
  await openTestPuzzle(page, "landhuis-6x6");
  // De toestanden van een rijk bord: een persoon, een doorstreping op een gedimde en een op een vrije cel.
  await page.locator('.person-card[data-person="Henk"] .person-select').click();
  await cell(page, 0, 5).click();
  await cell(page, 1, 1).click();
  await cell(page, 0, 3).click();
  await page.locator('.person-card[data-person="Sophie"] .person-select').click();

  const tree = (await page.locator(".board-section").ariaSnapshot()).split("\n").map((line) => line.trim()).filter((line) => line !== "");
  const buttons = tree.filter((line) => line.startsWith("- button"));
  expect(buttons).toHaveLength(36);
  expect(new Set(buttons).size, "elke cel één keer").toBe(36);
  // De nummers langs de rand, de kamernamen, en de tekening met de meubels zijn er niet bij: alleen de cellen en de legenda.
  const others = tree.filter((line) => !line.startsWith("- button") && !line.startsWith("- list") && !line.startsWith("- listitem") && !line.startsWith("- region") && !line.startsWith("- text:") && !line.startsWith("- img"));
  expect(others, "andere dingen dan cellen, een fiche en de legenda").toEqual([]);
  // Het fiche van Henk heet "Henk": de enige afbeelding, binnen de knop van zijn cel (UI-CHIP). De tekening staat er niet in.
  expect(tree.filter((line) => line.startsWith("- img")), "de afbeeldingen in de boom").toEqual(['- img "Henk": H']);
  const texts = tree.filter((line) => line.startsWith("- text:") || line.startsWith("- listitem")).join(" ");
  for (const lone of ["1", "2", "3", "4", "5", "6"]) expect(texts, `het nummer ${lone} staat niet los in de boom`).not.toMatch(new RegExp(`text: "?${lone}"?$`, "m"));

  // Een cel die is gedimd, doorgestreept of gearceerd noemt dat aan het eind van haar naam (UI-BLOCK, UI-CROSS, UI-DIM), met elk object één keer.
  await expect(cell(page, 0, 3)).toHaveAccessibleName(/rij of kolom bezet, doorgestreept$/);
  await expect(cell(page, 0, 4)).toHaveAccessibleName(/tafel, rij of kolom bezet, hier kan niemand staan$/);
  await expect(cell(page, 1, 1)).toHaveAccessibleName("Rij 2, kolom 2, Woonkamer, bank, doorgestreept");
  // Geen koppelteken en geen zacht koppelteken van de zichtbare kamernaam in een naam van een cel.
  const names = await page.locator(".board .cell").evaluateAll((cells) => cells.map((element) => element.getAttribute("aria-label") ?? ""));
  expect(names.filter((name) => name.includes("­") || /[a-z]-[a-z]/i.test(name.replace(/Rij \d+, kolom \d+/, "")))).toEqual([]);

  // Een id komt in het hele document één keer voor: de tekening staat er twee keer in.
  const ids = await page.evaluate(() => [...document.querySelectorAll("[id]")].map((element) => element.id));
  expect(ids.filter((id, index) => ids.indexOf(id) !== index)).toEqual([]);
  // Verder staat niets van het bord in de tabvolgorde, behalve de ene cel (UI-KEYS) en de rest van de pagina.
  expect(await page.locator(".board [tabindex='0']").count()).toBe(1);
  expect(await page.locator(".board svg:not([aria-hidden='true'])").count(), "elke tekening op het bord is voor een schermlezer verborgen").toBe(0);
  expect(await page.locator(".board svg[focusable='true'], .board svg a, .board svg [tabindex]").count()).toBe(0);
});
