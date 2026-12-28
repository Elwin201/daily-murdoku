import { OBJECT_CATALOG, isOccupiable, type ObjectType } from "../src/model/catalog.js";
import { parsePuzzle, type Cell, type Puzzle, type PuzzleObject } from "../src/model/puzzle.js";
import { ROOM_NAMES } from "../src/model/names.js";
import { BOARD_CSS } from "../src/ui/board-css.js";
import { renderBoard } from "../src/ui/board.js";
import { OBJECT_NAMES } from "../src/ui/object-names.js";
import { colorDistance, drawnCell, drawnCells, hexToRgb, pointIn, screenPixels, showBoard, type DrawnCell, type Point, type Rgb } from "./bord.js";
import { showOwnPage } from "./eigen-pagina.js";
import { expect, test, type Page } from "./fixtures.js";
import { golden, openTestPuzzle, testPuzzleUrl, testSeedUrl } from "./testpuzzels.js";

/*
 * De meubels op het bord (story #178; spec UI-ICON, UI-WALL, UI-BLOCK, UI-DIM, UI-CROSS, UI-CHIP,
 * besluit V88), gemeten in de pixels van het scherm. Eén meubel kan over twee cellen staan, terwijl
 * dimmen, kruis, fiche en klik per cel gaan; daarover gaan de meeste tests hier. Dat elke tekening in
 * elke vorm binnen haar cellen blijft en van elk ander type verschilt, bewijzen de unit-tests in
 * src/ui/furniture/ en meubels-pixels.spec.ts.
 *
 * Geen testpuzzel heeft alle 18 typen. Die borden zet de test zelf in een lege pagina, met de stijl en
 * de letters van de site (`showOwnBoard`).
 */

const TYPES = Object.keys(OBJECT_CATALOG) as ObjectType[];
const BLOCKING = TYPES.filter((type) => !isOccupiable(type));

const cell = (page: Page, [row, col]: Cell) => page.locator(`.cell[data-row="${row}"][data-col="${col}"]`);

/** Zet een bord dat geen testpuzzel is in een lege pagina, met de stijl en de letters van de site. */
const showOwnBoard = (page: Page, puzzle: Puzzle): Promise<void> => showOwnPage(page, BOARD_CSS, renderBoard(puzzle));

/** Verbergt een deel van de tekening, voer `measure` uit en laat het weer zien. */
async function without<T>(page: Page, selector: string, measure: () => Promise<T>): Promise<T> {
  const style = await page.addStyleTag({ content: `${selector}{visibility:hidden}` });
  const result = await measure();
  await style.evaluate((element) => (element as Element).remove());
  return result;
}

/** Hoe ver het punt binnen de cel ligt, in CSS-pixels; negatief is erbuiten. */
function depth({ quad }: DrawnCell, { x, y }: Point): number {
  return Math.min(
    ...quad.map((a, index) => {
      const b = quad[(index + 1) % 4] ?? a;
      return ((b.x - a.x) * (y - a.y) - (b.y - a.y) * (x - a.x)) / Math.hypot(b.x - a.x, b.y - a.y);
    }),
  );
}

/** Elke pixel van het venster rond het bord. */
async function boardPoints(page: Page): Promise<Point[]> {
  const box = await page.locator(".board").boundingBox();
  if (box === null) throw new Error("geen bord");
  const points: Point[] = [];
  for (let y = Math.max(0, Math.floor(box.y)); y < box.y + box.height; y++) for (let x = Math.max(0, Math.floor(box.x)); x < Math.min(box.x + box.width, page.viewportSize()?.width ?? 0); x++) points.push({ x: x + 0.5, y: y + 0.5 });
  return points;
}

type Pixels = (point: Point) => Rgb;
const gray = ([r, g, b]: Rgb): number => 0.2126 * r + 0.7152 * g + 0.0722 * b;

/** Een verschil dat Chromium zelf maakt als hij hetzelfde bord opnieuw tekent: gemeten hoogstens 4 van de 255. */
const NOISE = 8;

/** De punten waar twee schermafbeeldingen verschillen. */
const changed = (points: readonly Point[], a: Pixels, b: Pixels): Point[] => points.filter((point) => colorDistance(a(point), b(point)) > NOISE);

/** De pixels van een cel, los van de lijn of muur eromheen. */
const pixelsOf = (points: readonly Point[], drawn: DrawnCell): Point[] => points.filter((point) => depth(drawn, point) > 4);

/** Elk van de 18 typen op een eigen cel: rij 1, 3 en 5 van een bord van 6 × 6. In rij 0, 2 en 4 staan de kamernamen. */
const cellOf = (index: number): Cell => [2 * Math.floor(index / 6) + 1, index % 6];
const EVERY_TYPE: Puzzle = { ...golden("feest-6x6"), objects: TYPES.map((type, index) => ({ type, cells: [cellOf(index)] })) };

test("UI-ICON: op een bord met alle 18 typen is in elk van die cellen een meubel te zien, en in een andere cel geen; elke cel noemt de Nederlandse naam (UI-BOARD, R-OBJ-CAT)", async ({ page }) => {
  await showOwnBoard(page, EVERY_TYPE);
  const cells = await drawnCells(page);
  const points = await boardPoints(page);
  const drawn = await screenPixels(page);
  const empty = await without(page, ".furniture", () => screenPixels(page));
  cells.forEach((at, index) => {
    const type = TYPES[Math.floor(index / 12) * 6 + (index % 6)];
    const inside = pixelsOf(points, at);
    const share = changed(inside, drawn, empty).length / inside.length;
    if (Math.floor(index / 6) % 2 === 0) expect(share, at.name).toBe(0);
    else expect(share, `${type}: ${at.name}`).toBeGreaterThan(0.2);
  });
  for (const [index, type] of TYPES.entries()) {
    expect(cells[cellOf(index)[0] * 6 + cellOf(index)[1]]?.name.split(", ")[3], type).toBe(OBJECT_NAMES[type]);
    // Het meubel in de cel is dat van zijn type: zonder dat ene meubel is de cel leeg.
    const box = await page.locator(`[data-furniture="${type}"]:visible`).boundingBox();
    if (box === null) throw new Error(`geen meubel voor ${type}`);
    expect(depth(cells[cellOf(index)[0] * 6 + cellOf(index)[1]] as DrawnCell, { x: box.x + box.width / 2, y: box.y + box.height / 2 }), type).toBeGreaterThan(5);
  }
});

for (const name of ["feest-6x6", "villa-6x6", "preview:9"]) {
  test(`UI-ICON: laat je in ${name} een object weg, dan verandert het beeld alleen binnen de cellen van dat object (UI-VIEW)`, async ({ page }) => {
    await page.goto(name.startsWith("preview") ? testSeedUrl(name) : testPuzzleUrl(name));
    const parsed = parsePuzzle((await page.locator("#puzzle-data").textContent()) ?? "");
    if (!parsed.ok) throw new Error(`de puzzel van ${name} is niet in te lezen`);
    const puzzle = parsed.value;
    expect(puzzle.objects.length).toBeGreaterThan(3);
    const cells = await drawnCells(page);
    const points = await boardPoints(page);
    const all = await screenPixels(page);
    for (const object of puzzle.objects) {
      await page.locator(".board-section").evaluate((section, html) => {
        section.outerHTML = html;
      }, renderBoard({ ...puzzle, objects: puzzle.objects.filter((other) => other !== object) }));
      await showBoard(page);
      const without = await screenPixels(page);
      const own = object.cells.map(([row, col]) => cells[row * puzzle.size + col] as DrawnCell);
      const differs = changed(points, all, without);
      expect(differs.length, object.type).toBeGreaterThan(100);
      const outside = differs.filter((point) => own.every((at) => depth(at, point) < -1));
      expect(outside.map(({ x, y }) => `(${x}, ${y})`), `${object.type} op ${JSON.stringify(object.cells)}`).toEqual([]);
    }
  });
}

test("UI-ICON: op [1, 3] en [1, 4] van feest-6x6 staat één tafel: het blad loopt over de dunne lijn tussen de twee cellen door (UI-WALL)", async ({ page }) => {
  await openTestPuzzle(page, "feest-6x6");
  await expect(page.locator('[data-furniture="table"]:visible')).toHaveCount(1);
  const right = await drawnCell(page, [1, 4]);
  const line = Array.from({ length: 7 }, (_, index) => pointIn(right, 0, 0.25 + index * 0.05));
  const [table, tableWithoutLine] = [await screenPixels(page), await without(page, ".lines", () => screenPixels(page))];
  const [floor, floorWithoutLine] = [await without(page, ".furniture", () => screenPixels(page)), await without(page, ".furniture,.lines", () => screenPixels(page))];
  // De lijn ligt er, maar op het blad is hij niet te zien.
  expect(changed(line, floor, floorWithoutLine)).toHaveLength(line.length);
  expect(changed(line, table, tableWithoutLine)).toEqual([]);
  expect(changed(line, table, floor)).toHaveLength(line.length);
});

for (const name of ["feest-6x6", "landhuis-6x6", "villa-6x6"]) {
  test(`UI-WALL: in ${name} zijn de muren rond elke kamer over hun hele lengte te zien, ook langs een meubel`, async ({ page }) => {
    const puzzle = await openTestPuzzle(page, name);
    const cells = await drawnCells(page);
    const pixels = await screenPixels(page);
    const bare = await without(page, ".furniture", () => screenPixels(page));
    const ink = hexToRgb("#2B2622");
    const room = (row: number, col: number): string | undefined => puzzle.roomGrid[row]?.[col];
    const wrong: string[] = [];
    let walls = 0;
    cells.forEach((at, index) => {
      const [row, col] = [Math.floor(index / 6), index % 6];
      const sides: Array<[other: string | undefined, along: (part: number) => Point, dx: number, dy: number]> = [
        [room(row - 1, col), (part) => pointIn(at, part, 0), 0, 1],
        [room(row + 1, col), (part) => pointIn(at, part, 1), 0, 1],
        [room(row, col - 1), (part) => pointIn(at, 0, part), 1, 0],
        [room(row, col + 1), (part) => pointIn(at, 1, part), 1, 0],
      ];
      for (const [other, along, dx, dy] of sides) {
        if (other === room(row, col)) continue;
        walls++;
        for (let step = 0; step <= 40; step++) {
          const { x, y } = along(step / 40);
          if (colorDistance(pixels({ x, y }), ink) >= 40) wrong.push(`${at.name}, op ${step / 40}: geen muur`);
          // Ook over haar hele breedte ziet de muur er met de meubels net zo uit als zonder.
          for (const off of [-3, -2, -1, 0, 1, 2, 3]) {
            const point = { x: x + off * dx, y: y + off * dy };
            if (colorDistance(bare(point), ink) < 40 && colorDistance(pixels(point), bare(point)) > NOISE) wrong.push(`${at.name}, op ${step / 40}: bedekt`);
          }
        }
      }
    });
    expect(walls).toBeGreaterThan(24);
    expect(wrong).toEqual([]);
  });
}

/** De borden waarop een meubel de minste vloer vrij laat: elk type op één cel, tafel, bureau en bed onder elkaar, en een groot tapijt en een grote plas. */
const CROWDED: ReadonlyArray<readonly [name: string, puzzle: Puzzle]> = [
  ["elk type op één cel", EVERY_TYPE],
  ["elk type over twee cellen onder elkaar", { ...EVERY_TYPE, objects: TYPES.map((type, index) => ({ type, cells: [[cellOf(index)[0] - 1, cellOf(index)[1]], cellOf(index)] })) }],
  [
    "bureau, tafel, tapijt en plas over meer cellen",
    {
      ...EVERY_TYPE,
      // Twee kamers naast elkaar: elk object ligt in één kamer (R-OBJ-3).
      roomGrid: Array.from({ length: 6 }, () => [0, 0, 0, 1, 1, 1].map((index) => EVERY_TYPE.rooms[index]?.id ?? "")),
      rooms: EVERY_TYPE.rooms.slice(0, 2),
      objects: [
        { type: "desk", cells: [[0, 0], [0, 1]] },
        { type: "table", cells: [[0, 3], [0, 4]] },
        ...(["rug", "puddle"] as const).map((type, index): PuzzleObject => ({ type, cells: [1, 2, 3].flatMap((row) => [0, 1, 2].map((col): Cell => [row, col + 3 * index])) })),
        { type: "sofa", cells: [[4, 0], [4, 1]] },
        { type: "bed", cells: [[4, 3], [4, 4]] },
      ],
    },
  ],
];

for (const [name, puzzle] of CROWDED) {
  test(`UI-DIM: ${name}: in grijstinten is bij elk blokkerend type te zien of de cel gearceerd is, en bij elk type of ze gedimd is (UI-BLOCK, UI-A11Y, UI-ICON)`, async ({ page }) => {
    await showOwnBoard(page, puzzle);
    const cells = await drawnCells(page);
    const points = await boardPoints(page);
    const plain = await screenPixels(page);
    const unhatched = await without(page, ".hatch", () => screenPixels(page));
    // Elke cel gedimd, met de stijl van de site; dat een bezette rij of kolom die class geeft, bewijst dimmen-doorstrepen.spec.ts.
    await page.locator(".cell").evaluateAll((all) => {
      for (const element of all) element.classList.add("dimmed");
    });
    const dimmed = await screenPixels(page);
    const dimmedUnhatched = await without(page, ".hatch", () => screenPixels(page));

    for (const { type, cells: on } of puzzle.objects) {
      for (const [row, col] of on) {
        const at = cells[row * 6 + col] as DrawnCell;
        const inside = pixelsOf(points, at);
        const darker = (dark: Pixels, light: Pixels, by: number): number => inside.filter((point) => gray(light(point)) - gray(dark(point)) >= by).length / inside.length;
        // Het deel van de cel dat door het dimmen duidelijk donkerder wordt, en door de strepen van de arcering.
        expect(darker(dimmed, plain, 8), `${type} op ${at.name}: gedimd`).toBeGreaterThan(0.5);
        if (isOccupiable(type as ObjectType)) {
          expect(darker(plain, unhatched, NOISE), `${type} op ${at.name}: niet gearceerd`).toBe(0);
          continue;
        }
        expect(darker(plain, unhatched, 15), `${type} op ${at.name}: gearceerd`).toBeGreaterThan(0.05);
        expect(darker(dimmed, dimmedUnhatched, 12), `${type} op ${at.name}: gedimd en gearceerd`).toBeGreaterThan(0.05);
      }
    }
    // Alle 11 blokkerende typen zijn gemeten.
    if (puzzle.objects.length === TYPES.length) expect(puzzle.objects.filter(({ type }) => BLOCKING.includes(type as ObjectType))).toHaveLength(11);
  });
}

test("UI-DIM: het dimmen gaat per cel over het meubel heen: van de bank op [1, 1] en [1, 2] in landhuis-6x6 wordt alleen de helft op [1, 1] donkerder als er iemand in kolom 2 staat", async ({ page }) => {
  const puzzle = await openTestPuzzle(page, "landhuis-6x6");
  await expect(page.locator('[data-furniture="sofa"]:visible')).toHaveCount(1);
  const [left, right] = [await drawnCell(page, [1, 1]), await drawnCell(page, [1, 2])];
  const points = await boardPoints(page);
  const before = await screenPixels(page);
  const bare = await without(page, ".furniture", () => screenPixels(page));
  await page.locator(`.person-card[data-person="${puzzle.persons[0]?.name}"] .person-select`).click();
  await cell(page, [4, 1]).click();
  await expect(cell(page, [1, 1])).toHaveAccessibleName("Rij 2, kolom 2, Woonkamer, bank, rij of kolom bezet");
  await expect(cell(page, [1, 2])).toHaveAccessibleName("Rij 2, kolom 3, Woonkamer, bank");
  await showBoard(page);
  await page.mouse.move(0, 0);
  const after = await screenPixels(page);
  // Alleen de pixels van de bank zelf.
  const sofa = (at: DrawnCell): Point[] => changed(pixelsOf(points, at), before, bare);
  expect(sofa(left).length).toBeGreaterThan(300);
  expect(changed(sofa(right), before, after)).toEqual([]);
  const light = sofa(left).filter((point) => gray(before(point)) > 90);
  expect(light.length).toBeGreaterThan(200);
  expect(light.filter((point) => gray(before(point)) - gray(after(point)) < 10)).toEqual([]);
});

test("UI-CROSS: het kruis op [1, 1] in landhuis-6x6 ligt over de bank heen, en [1, 2], de andere helft van dezelfde bank, is niet doorgestreept (UI-ICON)", async ({ page }) => {
  await openTestPuzzle(page, "landhuis-6x6");
  await cell(page, [1, 1]).click();
  await expect(cell(page, [1, 1])).toHaveAccessibleName("Rij 2, kolom 2, Woonkamer, bank, doorgestreept");
  await expect(cell(page, [1, 2])).toHaveAccessibleName("Rij 2, kolom 3, Woonkamer, bank");
  await expect(page.locator(".cross")).toHaveCount(1);
  const [left, right] = [await drawnCell(page, [1, 1]), await drawnCell(page, [1, 2])];
  const points = await boardPoints(page);
  const crossed = await screenPixels(page);
  const uncrossed = await without(page, ".cross", () => screenPixels(page));
  const bare = await without(page, ".cross,.furniture", () => screenPixels(page));
  const red = (point: Point): boolean => colorDistance(crossed(point), hexToRgb("#8F2C26")) < 12;
  const sofa = new Set(changed(points, uncrossed, bare));
  expect(changed(points, crossed, uncrossed).filter((point) => sofa.has(point) && depth(left, point) > 0 && red(point)).length, "rood op de bank").toBeGreaterThan(40);
  expect(changed(points, crossed, uncrossed).filter((point) => depth(right, point) > 0)).toEqual([]);
});

test('UI-CHIP: staat Femke op [1, 1] in feest-6x6, dan staat haar fiche over de kruk heen, en noemt de cel "kruk" en "Femke" (UI-ICON, UI-BOARD)', async ({ page }) => {
  await openTestPuzzle(page, "feest-6x6");
  await page.locator('.person-card[data-person="Femke"] .person-select').click();
  await cell(page, [1, 1]).click();
  await expect(cell(page, [1, 1])).toHaveAccessibleName("Rij 2, kolom 2, Bar, kruk, Femke");
  const points = pixelsOf(await boardPoints(page), await drawnCell(page, [1, 1]));
  const box = await cell(page, [1, 1]).locator(".chip").boundingBox();
  if (box === null) throw new Error("geen fiche");
  const pixels = await screenPixels(page);
  const [stool, chip] = [await without(page, ".board .chip", () => screenPixels(page)), await without(page, ".furniture", () => screenPixels(page))];
  // Op het fiche maakt de kruk eronder niets uit; ernaast is ze nog te zien.
  const onChip = points.filter(({ x, y }) => Math.hypot(x - box.x - box.width / 2, y - box.y - box.height / 2) < box.width / 2 - 1.5);
  expect(changed(onChip, stool, pixels).length).toBeGreaterThan(200);
  expect(changed(onChip, pixels, chip)).toEqual([]);
  expect(changed(points, pixels, chip).length, "de kruk naast het fiche").toBeGreaterThan(100);
});

test('UI-BLOCKED-CLICK: een klik op het blad van de piano op [5, 1] verandert niets op het bord en meldt "Op dit object kan niemand staan." (UI-VIEW, R-OBJ-1)', async ({ page }) => {
  await openTestPuzzle(page, "feest-6x6");
  await showBoard(page);
  const board = (): Promise<string[]> => page.locator(".board .cell").evaluateAll((cells) => cells.map((element) => `${element.className} ${element.getAttribute("aria-label")} ${element.innerHTML}`));
  const box = await page.locator('[data-furniture="piano"]:visible').boundingBox();
  if (box === null) throw new Error("geen piano");
  const before = await board();
  for (const chosen of [false, true]) {
    if (chosen) await page.locator('.person-card[data-person="Femke"] .person-select').click();
    await showBoard(page);
    const now = await page.locator('[data-furniture="piano"]:visible').boundingBox();
    // Hoog op de piano, op het openstaande blad.
    await page.mouse.click((now?.x ?? 0) + box.width * 0.3, (now?.y ?? 0) + box.height * 0.3);
    await expect(page.getByRole("status")).toHaveText("Op dit object kan niemand staan.");
    expect(await board()).toEqual(before);
  }
});

test("UI-ICON: een meubel in een cel met een kamernaam op twee regels past helemaal onder die naam, bij elk type (UI-ROOM)", async ({ page }) => {
  const names = ["Biljartkamer", "Logeerkamer", "Bibliotheek", "Speelkamer", "Werkkamer", "Wijnkelder"];
  for (const name of names) expect(ROOM_NAMES.map((room) => room.name)).toContain(name);
  await showOwnBoard(page, {
    ...EVERY_TYPE,
    rooms: TYPES.map((_, index) => ({ id: `k${index}`, name: names[index % 6] as string })),
    roomGrid: Array.from({ length: 6 }, (_, row) => Array.from({ length: 6 }, (_, col) => `k${Math.floor(row / 2) * 6 + col}`)),
    objects: TYPES.map((type, index) => ({ type, cells: [[2 * Math.floor(index / 6), index % 6]] })),
  });
  const labels = await page.locator(".room-name").evaluateAll((all) => all.map((label) => label.getBoundingClientRect().bottom));
  for (const [index, type] of TYPES.entries()) {
    const box = await page.locator(`[data-furniture="${type}"]:visible`).boundingBox();
    if (box === null) throw new Error(`geen meubel voor ${type}`);
    // Hoogstens 2 pixels van de bovenrand vallen onder het bordje, en het meubel is nog te herkennen.
    expect(box.y, type).toBeGreaterThanOrEqual((labels[index] ?? 0) - 2);
    expect(box.height, type).toBeGreaterThan(13);
  }
});

test("UI-FONTS: een pagina met een puzzel laadt geen afbeeldingsbestanden: het bord met zijn meubels is inline-SVG (ALG)", async ({ page }) => {
  const images: string[] = [];
  page.on("request", (request) => {
    if (request.resourceType() === "image" && !request.url().endsWith("/favicon.ico")) images.push(request.url());
  });
  for (const url of [testPuzzleUrl("feest-6x6"), testPuzzleUrl("villa-6x6"), "/", "/gemiddeld/"]) {
    await page.goto(url, { waitUntil: "networkidle" });
    await expect(page.locator(".board .furniture:visible")).toHaveCount(1);
    expect(await page.locator("img, image, picture, object, embed, use").count(), url).toBe(0);
  }
  expect(images).toEqual([]);
});

test("ALG: een stap op het bord vervangt alleen de cellen: de tekening met de meubels blijft hetzelfde element staan", async ({ page }) => {
  await openTestPuzzle(page, "villa-6x6");
  const drawings = await page.locator(".board-drawing").elementHandles();
  expect(drawings).toHaveLength(2);
  await page.locator(".person-select").first().click();
  await cell(page, [0, 0]).click();
  await cell(page, [3, 3]).click();
  await page.getByRole("button", { name: "Toon oplossing (alleen preview)" }).click();
  await expect(page.locator(".board .chip")).toHaveCount(6);
  await page.getByRole("button", { name: "Wis het bord" }).click();
  await expect(page.locator(".board .chip")).toHaveCount(0);
  for (const drawing of drawings) expect(await drawing.evaluate((element) => element.isConnected)).toBe(true);
});
