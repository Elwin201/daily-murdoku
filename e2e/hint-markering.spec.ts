import { OBJECT_CATALOG, isOccupiable, type ObjectType } from "../src/model/catalog.js";
import { PERSON_NAMES, ROOM_NAMES } from "../src/model/names.js";
import type { Cell, Puzzle } from "../src/model/puzzle.js";
import { BOARD_CSS, MARK_COLOR } from "../src/ui/board-css.js";
import { renderBoard } from "../src/ui/board.js";
import { FLOOR_PATTERNS, floorPatternIndex } from "../src/ui/floor-pattern.js";
import { CARD, INK } from "../src/ui/style.js";
import { boardPoints, cellsWithoutSquare, changed, checkClickAreas, colorDistance, depth, drawnCells, hasFocusRing, hexToRgb, pointIn, screenPixels, showBoard, without, type DrawnCell, type Pixels, type Point, type Rgb } from "./bord.js";
import { showOwnPage } from "./eigen-pagina.js";
import { expect, test, type Page } from "./fixtures.js";
import { golden, openTestPuzzle, testSeedUrl } from "./testpuzzels.js";

/*
 * De vakken van een hint op het bord (story #166; spec UI-MARK, besluit V87). Welke cellen bij welke hint
 * horen, bewijst src/ui/play-mark.test.ts; hier staat hoe de markering eruitziet, dat ze met de melding komt
 * en gaat, en dat ze verder niets verandert.
 */

const HINT = "Geef een hint";
const LEGEND = ["Hier kan niemand staan", "Muur tussen kamers", "Rij of kolom al bezet"];
const MARKED = ".board .cell.marked";

const button = (page: Page, name: string) => page.getByRole("button", { name, exact: true });
const cell = (page: Page, [row, col]: Cell) => page.locator(`.cell[data-row="${row}"][data-col="${col}"]`);
const status = (page: Page) => page.getByRole("status");

async function askHint(page: Page, times: number): Promise<void> {
  for (let click = 0; click < times; click++) await button(page, HINT).click();
}

const markedCells = (page: Page): Promise<string[]> => page.locator(MARKED).evaluateAll((cells) => cells.map((element) => `${(element as HTMLElement).dataset.row},${(element as HTMLElement).dataset.col}`));

const legend = (page: Page): Promise<string[]> => page.locator(".legend li").allTextContents();

async function expectNoMarks(page: Page): Promise<void> {
  await expect(page.locator(MARKED)).toHaveCount(0);
  await expect(page.locator(".mark")).toHaveCount(0);
  await expect(page.getByRole("button", { name: /nog staan$/ })).toHaveCount(0);
  expect(await legend(page)).toEqual(LEGEND);
}

const storage = (page: Page): Promise<Record<string, string>> => page.evaluate(() => Object.fromEntries(Object.entries(window.localStorage)));

// --- Hoe een markering eruitziet -------------------------------------------------------------------------------

const [GREEN, LIGHT, WALL] = [MARK_COLOR, CARD, INK].map(hexToRgb) as [Rgb, Rgb, Rgb];

/** Punten langs de zijden van een cel, op `inside` CSS-pixels van de grens, per zijde om de halve pixel. De hoeken doen niet mee. */
function alongSides(at: DrawnCell, inside: number): Point[][] {
  const steps = Array.from({ length: 81 }, (_, index) => 0.1 + index / 100);
  return [
    steps.map((along) => pointIn(at, along, 0)).map(({ x, y }) => ({ x, y: y + inside })),
    steps.map((along) => pointIn(at, along, 1)).map(({ x, y }) => ({ x, y: y - inside })),
    steps.map((along) => pointIn(at, 0, along)).map(({ x, y }) => ({ x: x + inside, y })),
    steps.map((along) => pointIn(at, 1, along)).map(({ x, y }) => ({ x: x - inside, y })),
  ];
}

/** Het deel van de punten met ongeveer deze kleur. */
const share = (pixels: Pixels, points: readonly Point[], color: Rgb): number => points.filter((point) => colorDistance(pixels(point), color) < 50).length / points.length;

/** Per zijde van de cel: staan er om en om donkere en lichte strepen, op `inside` pixels van haar grens? */
const cordSides = (pixels: Pixels, at: DrawnCell, inside: number): boolean[] =>
  alongSides(at, inside).map((side) => share(pixels, side, GREEN) >= 0.35 && share(pixels, side, LIGHT) >= 0.2);

/** Heeft de cel langs elk van haar vier zijden om en om donkere en lichte strepen, op `inside` pixels van haar grens? */
const hasCord = (pixels: Pixels, at: DrawnCell, inside = 2.75): boolean => cordSides(pixels, at, inside).every(Boolean);

const isMarked = ({ name }: DrawnCell): boolean => name.endsWith(" nog staan");

test.describe("met twee beeldpunten per pixel", () => {
  test.use({ deviceScaleFactor: 2 });

  test("UI-MARK: op feest-6x6 toont niveau 2 van de staphint strepen langs de zichtbare rand van precies [0, 1] en [1, 1], en geen andere cel heeft ze (UI-VIEW, UI-ICON)", async ({ page }) => {
    await openTestPuzzle(page, "feest-6x6");
    await page.evaluate(() => document.fonts.ready);
    await askHint(page, 2);
    await expect(status(page)).toHaveText(/ Dat zijn: rij 1, kolom 2; rij 2, kolom 2\.$/);
    expect(await markedCells(page)).toEqual(["0,1", "1,1"]);
    for (const at of [[0, 1], [1, 1]] satisfies Cell[]) await expect(cell(page, at)).toHaveAccessibleName(`Rij ${at[0] + 1}, kolom 2, Bar, kruk, hier kan Femke nog staan`);
    expect(await legend(page)).toEqual([...LEGEND, "Hier kan Femke nog staan"]);
    await page.mouse.move(0, 0);
    const cells = await drawnCells(page);
    const pixels = await screenPixels(page, 2);
    expect(cells.filter((at) => hasCord(pixels, at)).map(({ name }) => name)).toEqual(cells.filter(isMarked).map(({ name }) => name));
    expect(cells.filter(isMarked)).toHaveLength(2);
  });

  const TYPES = (Object.keys(OBJECT_CATALOG) as ObjectType[]).filter(isOccupiable);
  /** Van elk vloerpatroon de langste naam uit de kamerlijst: die ligt het vaakst over een zijde van een andere cel. */
  const NAMES = FLOOR_PATTERNS.map((_, pattern) => ROOM_NAMES.map(({ name }) => name).filter((name) => floorPatternIndex(name, 0) === pattern).sort((a, b) => b.length - a.length)[0] ?? "");

  for (const first of [0, 2, 4, 6]) {
    const rooms = NAMES.slice(first, first + 2);
    test(`UI-MARK: de strepen zijn te zien op de vloer van ${rooms.join(" en ")}, op elk bezetbaar meubel, ook zonder kleur; de kamernaam bedekt ze niet en een muur blijft over haar hele lengte te zien (UI-ROOM, UI-WALL, UI-A11Y)`, async ({ page }) => {
      const puzzle: Puzzle = {
        ...golden("feest-6x6"),
        rooms: rooms.map((name, index) => ({ id: `k${index}`, name })),
        roomGrid: Array.from({ length: 6 }, (_, row) => Array.from({ length: 6 }, () => (row < 3 ? "k0" : "k1"))),
        // In elke kamer elk type één keer, vanaf de cel met de naam, en daarna lege cellen.
        objects: [0, 3].flatMap((top) => TYPES.map((type, index) => ({ type, cells: [[top + Math.floor(index / 6), index % 6] as Cell] }))),
      };
      const remaining = Array.from({ length: 36 }, (_, index): Cell => [Math.floor(index / 6), index % 6]);
      await showOwnPage(page, BOARD_CSS, renderBoard(puzzle, undefined, undefined, { person: "Anna", remaining }));
      await showBoard(page);
      const cells = await drawnCells(page);
      const pixels = await screenPixels(page, 2);
      expect(cells.filter((at) => !hasCord(pixels, at)).map(({ name }) => name)).toEqual([]);
      // De strepen blijven in de strook van 4 pixels die de kamernaam vrij laat.
      expect(cells.filter((at) => hasCord(pixels, at, 5)).map(({ name }) => name)).toEqual([]);

      const bare = await without(page, ".room-names", () => screenPixels(page, 2));
      // Een lange naam loopt door over de cel ernaast en kruist dan de zijde ertussen (UI-ROOM); die telt hier niet mee.
      const free = cells.map((at, index) => ({ name: at.name, points: alongSides(at, 2.75).slice(0, index % 6 === 0 ? 3 : 2).flat() }));
      const covered = free.flatMap(({ name, points }) => points.filter((point) => colorDistance(pixels(point), bare(point)) > 40).map(({ x, y }) => `${name}: (${x.toFixed(1)}, ${y.toFixed(1)})`));
      expect(covered).toEqual([]);

      // De muur tussen de twee kamers en die rond het bord: vlak langs de grens van de cel staat overal inkt.
      const walls = [...cells.slice(12, 18).map((at) => alongSides(at, 0.7)[1]), ...cells.slice(0, 6).map((at) => alongSides(at, 0.7)[0])];
      for (const side of walls) expect(share(pixels, side ?? [], WALL)).toBe(1);
    });
  }

  test("UI-MARK: heeft een gemarkeerde cel de focus, dan zijn de focusrand en, erbinnen, de strepen allebei te zien (UI-A11Y, UI-KEYS)", async ({ page }) => {
    await openTestPuzzle(page, "feest-6x6");
    await page.evaluate(() => document.fonts.ready);
    await askHint(page, 2);
    await cell(page, [0, 0]).focus();
    await page.keyboard.press("ArrowRight");
    await expect(cell(page, [0, 1])).toBeFocused();
    await expect(page.locator(MARKED)).toHaveCount(2);
    const cells = await drawnCells(page);
    const pixels = await screenPixels(page, 2);
    expect(hasCord(pixels, cells[1] as DrawnCell, 6.25)).toBe(true);
    expect(hasCord(pixels, cells[7] as DrawnCell)).toBe(true);
    expect(await hasFocusRing(page, [0, 1])).toBe(true);
  });

  test("UI-ROOM: heeft een gemarkeerde cel met een kamernaam de focus, dan zijn langs alle vier de zijden de strepen en de focusrand te zien, en blijft de naam leesbaar (UI-MARK, UI-A11Y, UI-KEYS)", async ({ page }) => {
    await page.goto(testSeedUrl("preview:4"));
    await page.evaluate(() => document.fonts.ready);
    await askHint(page, 10);
    await expect(cell(page, [0, 0])).toHaveAccessibleName(/, Logeerkamer, .*nog staan$/);
    await page.mouse.move(0, 0);
    const [first] = await drawnCells(page);
    const before = await screenPixels(page, 2);
    await cell(page, [0, 0]).focus();
    await page.keyboard.press("ArrowUp");
    await expect(cell(page, [0, 0])).toBeFocused();
    const pixels = await screenPixels(page, 2);
    expect(hasCord(pixels, first as DrawnCell, 4.75)).toBe(true);
    expect(await hasFocusRing(page, [0, 0])).toBe(true);
    // Elke pixel met inkt van een letter is na de focus gelijk gebleven. De bovenste pixel is de rand van het bordje.
    const name = await page.locator(".room-name").first().evaluate((label) => {
      const { left, top, right, bottom } = label.getBoundingClientRect();
      return { left, top, right, bottom };
    });
    const letters: Point[] = [];
    for (let y = name.top + 1; y < name.bottom; y += 0.5) for (let x = name.left + 0.25; x < name.right; x += 0.5) if (colorDistance(before({ x, y }), WALL) < 100) letters.push({ x, y });
    expect(letters.length).toBeGreaterThan(200);
    expect(letters.filter((point) => colorDistance(pixels(point), before(point)) > 40)).toEqual([]);
  });

  test("UI-ROOM: krijgt een gemarkeerde cel met een kamernaam de focus, dan blijft elke letter van alle 20 kamernamen gelijk en is het koord langs alle vier de zijden te zien, waar het bord ook tussen twee pixels ligt (UI-MARK, UI-A11Y)", async ({ page }) => {
    test.slow(); // Drie schermafbeeldingen per plaats van het bord.
    // Zestien kamers van twee cellen en vier van één cel: zo staan alle namen op één bord, ook op twee regels.
    const roomAt = (index: number): string => `k${index < 32 ? Math.floor(index / 2) : index - 16}`;
    const puzzle: Puzzle = {
      ...golden("feest-6x6"),
      rooms: ROOM_NAMES.map(({ name }, index) => ({ id: `k${index}`, name })),
      roomGrid: Array.from({ length: 6 }, (_, row) => Array.from({ length: 6 }, (_, col) => roomAt(row * 6 + col))),
      objects: [],
    };
    const narrow = (page.viewportSize()?.width ?? 0) < 700;
    // Op 660 pixels heeft het bord zijn grootste breedte; een breder venster maakt de meting alleen trager.
    for (const width of narrow ? [390, 470] : [500, 660]) {
      await page.setViewportSize({ width, height: 800 });
      await showOwnPage(page, BOARD_CSS, renderBoard(puzzle, undefined, undefined, { person: "Anna", remaining: [[0, 0]] }));
      // Chromium zet een regel tekst op een hele pixel, en het bordje niet: hun afstand hangt van de plaats van het bord af.
      for (const shift of [0, 0.2, 0.4, 0.6, 0.8]) {
        const where = `${width} pixels breed, ${shift} pixel verschoven`;
        await page.locator("body").evaluate((body, by) => { body.style.padding = `${by}px 0 0 ${by}px`; }, shift);
        const [first] = await drawnCells(page);
        const before = await screenPixels(page, 2);
        const inkless = await page.addStyleTag({ content: ".room-name{color:transparent}" });
        const bare = await screenPixels(page, 2);
        await inkless.evaluate((element) => (element as Element).remove());
        await cell(page, [0, 0]).focus();
        await expect(page.locator(".cell:focus-visible")).toHaveCount(1);
        const pixels = await screenPixels(page, 2);
        await cell(page, [0, 0]).blur();
        // De focusrand eindigt op 4 pixels, afgerond op een beeldpunt: op 4,75 pixels ligt hij aan een zijde soms nog net.
        const [near, far] = [4.75, 5].map((inside) => cordSides(pixels, first as DrawnCell, inside));
        expect(near?.map((visible, side) => visible || far?.[side]), `het koord, ${where}`).toEqual([true, true, true, true]);

        const names = await page.locator(".room-name").evaluateAll((labels) => labels.map((label) => {
          const { left, top, right, bottom } = label.getBoundingClientRect();
          return { name: label.textContent, left, top, right, bottom };
        }));
        expect(names).toHaveLength(20);
        for (const { name, left, top, right, bottom } of names) {
          const ink: Point[] = [];
          for (let y = Math.floor(top * 2) / 2 + 0.25; y < bottom; y += 0.5) for (let x = Math.floor(left * 2) / 2 + 0.25; x < right; x += 0.5) if (colorDistance(before({ x, y }), bare({ x, y })) > 40) ink.push({ x, y });
          expect(ink.length, `letters van ${name}, ${where}`).toBeGreaterThan(50);
          // Op de rand van een letter rondt Chromium de kleur af, per systeem anders: gemeten hoogstens 27 van de 255.
          const touched = ink.filter((point) => colorDistance(pixels(point), before(point)) > 40);
          expect(touched.map((point) => `(${point.x - left}, ${point.y - top}): ${before(point)} werd ${pixels(point)}`), `letters van ${name}, ${where}`).toEqual([]);
        }
      }
    }
  });
});

test("UI-ROOM: binnen de strepen verandert een markering de kleur van de vloer niet: een kamer blijft één geheel (UI-MARK)", async ({ page }) => {
  await page.goto(testSeedUrl("preview:4"));
  await page.evaluate(() => document.fonts.ready);
  await askHint(page, 10);
  await page.mouse.move(0, 0);
  const marked = (await drawnCells(page)).filter(isMarked);
  expect(marked.length).toBeGreaterThan(10);
  const points = await boardPoints(page);
  const moved = changed(points, await screenPixels(page), await without(page, ".mark", () => screenPixels(page)));
  // De strepen zelf liggen binnen 5 pixels van de grens van de cel.
  expect(moved.length).toBeGreaterThan(0);
  expect(moved.filter((point) => marked.some((at) => depth(at, point) > 5))).toEqual([]);
});

test("UI-MARK: een gemarkeerde cel verschilt ook in vorm: haar strepen staan in de berekende stijl, en licht en donker verschillen minstens 3 : 1 (UI-A11Y)", async ({ page }) => {
  await openTestPuzzle(page, "landhuis-6x6");
  await askHint(page, 3);
  expect(await markedCells(page)).toEqual(["4,1"]);
  const dashes = await cell(page, [4, 1]).locator(".mark path").evaluateAll((paths) => paths.filter((path) => path.getBoundingClientRect().width > 0).map((path) => getComputedStyle(path).strokeDasharray));
  expect(dashes).toEqual(["none", "8px, 6px"]);
  const luminance = ([r, g, b]: Rgb): number => {
    const linear = (value: number): number => (value / 255 <= 0.04045 ? value / 255 / 12.92 : ((value / 255 + 0.055) / 1.055) ** 2.4);
    return 0.2126 * linear(r) + 0.7152 * linear(g) + 0.0722 * linear(b);
  };
  expect((luminance(LIGHT) + 0.05) / (luminance(GREEN) + 0.05)).toBeGreaterThan(3);
});

// --- De tekst noemt de vakken die afvallen ----------------------------------------------------------------------

test("UI-MARK: noemt niveau 2 op testpuzzel preview:4 de vakken die wegvallen, dan zijn de vakken gemarkeerd die overblijven: zoveel als de melding zegt, en geen daarvan staat in de melding (UI-HINT)", async ({ page }) => {
  await page.goto(testSeedUrl("preview:4"));
  await askHint(page, 10);
  const message = (await status(page).textContent()) ?? "";
  const [, person, count, list = ""] = /kan (\S+) nog op (\d+) vakken staan\. Deze vakken vallen af: (.*)\.$/.exec(message) ?? [];
  const struck = list.split("; ").flatMap((part) => {
    const [, row, columns = ""] = /^rij (\d+), kolom (.+)$/.exec(part) ?? [];
    return columns.split(/, | en /).map((column) => `${Number(row) - 1},${Number(column) - 1}`);
  });
  const marked = await markedCells(page);
  expect(struck.length, message).toBeGreaterThan(0);
  expect(marked).toHaveLength(Number(count));
  expect(marked.filter((key) => struck.includes(key))).toEqual([]);
  await expect(page.getByRole("button", { name: `hier kan ${person} nog staan` })).toHaveCount(Number(count));
});

// --- De markering komt en gaat met de melding ---------------------------------------------------------------------

test("UI-MARK: niveau 1 en 2 van een plaatshint, een fouthint en niveau 1 van een staphint markeren niets (UI-HINT)", async ({ page }) => {
  await openTestPuzzle(page, "landhuis-6x6");
  await expectNoMarks(page);
  for (const text of [/ weet je waar Lucas stond\.$/, / Lucas stond in rij 5\.$/]) {
    await askHint(page, 1);
    await expect(status(page)).toHaveText(text);
    await expectNoMarks(page);
  }
  await cell(page, [4, 1]).click();
  for (const text of [/^Hint: op een doorgestreept vak staat toch iemand\.$/, /^Hint: haal de doorstreping op Rij 5, kolom 2 weg\./]) {
    await askHint(page, 1);
    await expect(status(page)).toHaveText(text);
    await expectNoMarks(page);
  }
});

for (const [name, step] of [
  ["een persoon kiezen", (page: Page) => button(page, "Koen").click()],
  ["een vak doorstrepen", (page: Page) => cell(page, [5, 5]).click()],
  ["een klik op een blokkerend object", (page: Page) => cell(page, [2, 4]).click()],
  ["de volgende hint op niveau 1", (page: Page) => button(page, HINT).click()],
  ['"Controleer oplossing"', (page: Page) => button(page, "Controleer oplossing").click()],
  ['"Wis het bord"', (page: Page) => button(page, "Wis het bord").click()],
  ['"Toon oplossing (alleen preview)"', (page: Page) => button(page, "Toon oplossing (alleen preview)").click()],
  ['"Begin opnieuw (alleen preview)"', (page: Page) => button(page, "Begin opnieuw (alleen preview)").click()],
  ["herladen", (page: Page) => page.reload()],
] as const) {
  test(`UI-MARK: na ${name} is er geen cel meer gemarkeerd (UI-MESSAGE)`, async ({ page }) => {
    await openTestPuzzle(page, "feest-6x6");
    await askHint(page, 2);
    await expect(page.locator(MARKED)).toHaveCount(2);
    await step(page);
    await expect(status(page)).not.toHaveText(/ Dat zijn: /);
    await expectNoMarks(page);
  });
}

test("UI-MARK: een clue afvinken laat dezelfde vakken gemarkeerd (UI-TICK)", async ({ page }) => {
  await openTestPuzzle(page, "feest-6x6");
  await askHint(page, 2);
  await page.getByRole("checkbox", { name: "Zat op een kruk." }).check();
  await expect(page.getByRole("checkbox", { name: "Zat op een kruk." })).toBeChecked();
  expect(await markedCells(page)).toEqual(["0,1", "1,1"]);
  expect(await legend(page)).toEqual([...LEGEND, "Hier kan Femke nog staan"]);
});

// --- De markering verandert verder niets --------------------------------------------------------------------------

test("UI-MARK: een markering is geen doorstreping en geen plaatsing: de opslag blijft gelijk, een klik op een gemarkeerd vak streept het door, en met iemand gekozen komt die er te staan (UI-SAVE, UI-CROSS, UI-PLACE)", async ({ page }) => {
  await openTestPuzzle(page, "feest-6x6");
  await cell(page, [5, 5]).click();
  const before = await storage(page);
  expect(Object.keys(before).length).toBeGreaterThan(0);
  await askHint(page, 2);
  await expect(page.locator(MARKED)).toHaveCount(2);
  expect(await storage(page)).toEqual(before);
  await cell(page, [1, 1]).click();
  await expect(cell(page, [1, 1])).toHaveAccessibleName("Rij 2, kolom 2, Bar, kruk, doorgestreept");
  await cell(page, [1, 1]).click();
  await button(page, "Femke").click();
  await askHint(page, 2);
  await expect(page.locator(MARKED)).toHaveCount(2);
  await cell(page, [1, 1]).click();
  await expect(cell(page, [1, 1])).toHaveAccessibleName("Rij 2, kolom 2, Bar, kruk, Femke");
});

test("UI-MARK: met gemarkeerde vakken blijft elk klikvlak gelijk en minstens 44 bij 44 pixels, en scrolt de pagina niet horizontaal (UI-VIEW, UI-MOBILE)", async ({ page }) => {
  await page.goto(testSeedUrl("preview:4"));
  await askHint(page, 10);
  expect(await page.locator(MARKED).count()).toBeGreaterThan(10);
  expect(await cellsWithoutSquare(page)).toEqual([]);
  const { points, holes, wrong } = await checkClickAreas(page);
  expect(points).toBeGreaterThan(1000);
  expect([...holes, ...wrong]).toEqual([]);
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
});

test("UI-MARK: de regel in de legenda laat niets verspringen: wat eronder staat (de knoppen van de preview, en op een smal scherm het dossier) blijft op dezelfde plek, op elke breedte en ook bij de langste naam (UI-BLOCK)", async ({ page }) => {
  await openTestPuzzle(page, "feest-6x6");
  await page.evaluate(() => document.fonts.ready);
  const width = page.viewportSize()?.width ?? 0;
  const top = (): Promise<number[]> =>
    page.locator(".preview-tools, .dossier").evaluateAll((elements) => elements.map((element) => element.getBoundingClientRect().top + window.scrollY));
  for (const size of width < 900 ? [390, 360, 320] : [1280, 1024, 900]) {
    await page.setViewportSize({ width: size, height: 844 });
    // De melding staat boven de legenda en houdt na de hint haar hoogte vast; zo meten we alleen de legenda.
    await askHint(page, 2);
    await button(page, "Wis het bord").click();
    await expect(page.locator(".legend li")).toHaveCount(3);
    const before = await top();
    expect(before).toHaveLength(2);
    await askHint(page, 2);
    await expect(page.locator(".legend li")).toHaveCount(4);
    for (const { name } of PERSON_NAMES) {
      await page.locator(".legend li").last().evaluate((item, text) => {
        (item.lastChild as Text).data = text;
      }, `Hier kan ${name} nog staan`);
      expect(await top(), `${name} op ${size} pixels`).toEqual(before);
    }
  }
});
