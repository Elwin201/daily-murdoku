import type { ObjectType } from "../src/model/catalog.js";
import type { Puzzle } from "../src/model/puzzle.js";
import { BOARD_CSS } from "../src/ui/board-css.js";
import { PATTERN_PALETTE, ROOM_PALETTE } from "../src/ui/board-drawing.js";
import { renderBoard } from "../src/ui/board.js";
import { colorDistance, drawnCells, hatchedCells, hexToRgb, pointIn, screenPixels, type DrawnCell, type Rgb } from "./bord.js";
import { expect, test, type Page } from "./fixtures.js";
import { GOLDEN_NAMES, golden, openTestPuzzle } from "./testpuzzels.js";

/*
 * De plattegrond in een echte browser (spec §9.2; §7, rij "Speelscherm"). De unit-tests in
 * src/ui/board.test.ts lezen de HTML van `renderBoard`; deze tests meten wat de browser er
 * met de stijl (`BOARD_CSS`) van maakt: de plaats van cellen en nummers, en de lijnen, de
 * arcering en de kleuren in de pixels van het scherm. Het bord ligt schuin (UI-VIEW): de plaats
 * van een cel is die van haar tekening (bord.ts). Of het klikvlak daarmee samenvalt, bewijst
 * schuin-bord.spec.ts. Ze draaien in de twee viewports van UI-MOBILE.
 *
 * De tests over een golden fixture openen de pagina van die testpuzzel op de geteste site
 * (`openTestPuzzle`): in CI en lokaal de preview-build uit public/, lokaal geserveerd
 * (besluit V82). Twee tests meten een bord dat geen testpuzzel is (achttien kamers van één
 * cel, en alle 18 objecttypen op één bord). Die zetten de HTML van `renderBoard` zelf in een
 * lege pagina (`show`) en doen geen verzoek naar de site.
 */

/** Zet een bord dat geen testpuzzel is in een lege pagina, met de stijl van de plattegrond. */
async function show(page: Page, puzzle: Puzzle): Promise<void> {
  await page.setContent(
    `<!DOCTYPE html><html lang="nl"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><style>${BOARD_CSS}</style></head><body>${renderBoard(puzzle)}</body></html>`,
  );
}

interface Box {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

async function boxOf(page: Page, selector: string): Promise<Box> {
  return page.locator(selector).evaluate((element) => {
    const rect = element.getBoundingClientRect();
    return { left: rect.left, top: rect.top, right: rect.right, bottom: rect.bottom };
  });
}

/** De inkt van de muren en de dikke lijn rond het bord. */
const INK = hexToRgb("#2B2622");

for (const name of ["feest-6x6", "tuinhuis-4x4"]) {
  test(`UI-BOARD: de browser toont ${name} als N × N knoppen in leesvolgorde, elk op de plek van haar getekende cel en met haar toegankelijke naam`, async ({ page }) => {
    const puzzle = await openTestPuzzle(page, name);
    const n = puzzle.size;
    await expect(page.locator(".board").getByRole("button")).toHaveCount(n * n);

    const cells = await drawnCells(page);
    const boxes = await page.locator(".board button").evaluateAll((buttons) => buttons.map((button) => button.getBoundingClientRect().toJSON() as { left: number; top: number; right: number; bottom: number }));
    cells.forEach(({ name: cellName, quad: [tl, tr, br, bl] }, index) => {
      const [row, col] = [Math.floor(index / n), index % n];
      expect(cellName.startsWith(`Rij ${row + 1}, kolom ${col + 1}, `), cellName).toBe(true);
      // Een cel ligt rechts van de vorige in haar rij en onder die erboven, en ze sluiten aan (UI-VIEW).
      const left = cells[index - 1]?.quad;
      if (col > 0) expect(Math.hypot(tl.x - (left?.[1].x ?? 0), tl.y - (left?.[1].y ?? 0)), cellName).toBeLessThan(0.1);
      const above = cells[index - n]?.quad;
      if (row > 0) expect(Math.hypot(tl.x - (above?.[3].x ?? 0), tl.y - (above?.[3].y ?? 0)), cellName).toBeLessThan(0.1);
      // De knop ligt om haar getekende cel heen.
      const box = boxes[index];
      expect(Math.abs((box?.left ?? 0) - Math.min(tl.x, bl.x)), cellName).toBeLessThan(0.5);
      expect(Math.abs((box?.right ?? 0) - Math.max(tr.x, br.x)), cellName).toBeLessThan(0.5);
      expect(Math.abs((box?.top ?? 0) - tl.y), cellName).toBeLessThan(0.5);
      expect(Math.abs((box?.bottom ?? 0) - bl.y), cellName).toBeLessThan(0.5);
    });
  });
}

test("UI-COORD: de browser kent de cellen van feest-6x6 bij hun naam: rij en kolom 1-gebaseerd, kamer en object", async ({ page }) => {
  await openTestPuzzle(page, "feest-6x6");
  for (const name of [
    "Rij 1, kolom 1, Bar",
    "Rij 1, kolom 4, Keuken",
    "Rij 4, kolom 1, Balzaal",
    "Rij 6, kolom 6, Hal",
    "Rij 1, kolom 2, Bar, kruk",
    "Rij 3, kolom 5, Hal, plant, hier kan niemand staan",
  ]) {
    await expect(page.getByRole("button", { name, exact: true })).toHaveCount(1);
  }
});

/** Een bord van 5 × 5: van die grootte is er geen testpuzzel (R-GRID-2). Alleen om te meten. */
function fiveByFive(): Puzzle {
  return {
    ...golden("tuinhuis-4x4"),
    size: 5,
    rooms: [{ id: "bar", name: "Bar" }, { id: "hal", name: "Hal" }],
    roomGrid: [0, 1, 2, 3, 4].map((row) => [0, 1, 2, 3, 4].map(() => (row < 2 ? "bar" : "hal"))),
    objects: [],
  };
}

/** De borden voor UI-AXIS: N = 4, 5 en 6. Dat van 5 × 5 staat in de pagina van een testpuzzel, met haar stijl en lettertype. */
const AXIS_BOARDS: Array<[name: string, open: (page: Page) => Promise<Puzzle>]> = [
  ["feest-6x6", (page) => openTestPuzzle(page, "feest-6x6")],
  [
    "een bord van 5 × 5",
    async (page) => {
      const puzzle = fiveByFive();
      await openTestPuzzle(page, "tuinhuis-4x4");
      await page.locator(".board-section").evaluate((section, html) => {
        section.outerHTML = html;
      }, renderBoard(puzzle));
      return puzzle;
    },
  ],
  ["tuinhuis-4x4", (page) => openTestPuzzle(page, "tuinhuis-4x4")],
];

/** Het aantal pixels per CSS-pixel waarmee de ruimte rond de nummers gemeten wordt, zoals op een telefoon. */
const AXIS_SCALE = 2;

/**
 * Het vrije hout boven en onder elk kolomnummer, in CSS-pixels: van de inkt van het cijfer tot die van
 * de lijn rond het plateau en tot die van de muur, in de pixels van het scherm.
 */
async function freeWood(page: Page, boxes: readonly Box[], cells: readonly DrawnCell[]): Promise<Array<{ above: number; below: number }>> {
  const pixels = await screenPixels(page, AXIS_SCALE);
  const step = 1 / AXIS_SCALE;
  const wallAt = cells[0]?.quad[0].y ?? 0;
  return boxes.map(({ left, right, top, bottom }) => {
    /** Staat er op deze hoogte, ergens over de breedte van het cijfer, inkt? */
    const ink = (y: number): boolean => {
      for (let x = left; x < right; x += step) if (pixels({ x, y })[0] < 110) return true;
      return false;
    };
    // Vanuit het midden van het cijfer naar buiten: eerst het cijfer uit, dan over het hout tot de volgende inkt.
    const free = (direction: 1 | -1): number => {
      const next = (from: number, wanted: boolean): number => {
        for (let y = from; Math.abs(y - wallAt) < 100; y += direction * step) if (ink(y) === wanted) return y;
        throw new Error("geen lijn of muur naast het cijfer");
      };
      const digitEnds = next((top + bottom) / 2, false);
      return Math.abs(next(digitEnds, true) - digitEnds);
    };
    return { above: free(-1), below: free(1) };
  });
}

test.describe("de nummers op de houten rand", () => {
  test.use({ deviceScaleFactor: AXIS_SCALE });

  for (const [name, open] of AXIS_BOARDS) {
    test(`UI-AXIS: bij ${name} staat elk kolomnummer boven zijn kolom, midden op het hout tussen de buitenrand en de muur, en elk rijnummer links van zijn rij`, async ({ page }) => {
      const puzzle = await open(page);
      const n = puzzle.size;
      const cells = await drawnCells(page);
      const numbers = async (selector: string): Promise<Array<{ text: string; box: Box }>> =>
        page.locator(selector).evaluateAll((spans) =>
          spans.map((span) => {
            const rect = span.getBoundingClientRect();
            return { text: span.textContent ?? "", box: { left: rect.left, top: rect.top, right: rect.right, bottom: rect.bottom } };
          }),
        );
      const expected = Array.from({ length: n }, (_, index) => String(index + 1));

      const cols = await numbers(".axis-cols span");
      expect(cols.map((number) => number.text)).toEqual(expected);
      cols.forEach((number, col) => {
        const cell = cells[col];
        if (cell === undefined) throw new Error(`geen cel in kolom ${col}`);
        const center = (number.box.left + number.box.right) / 2;
        expect(center, `kolom ${col + 1}`).toBeGreaterThan(cell.quad[0].x);
        expect(center, `kolom ${col + 1}`).toBeLessThan(cell.quad[1].x);
        expect(number.box.bottom, `kolom ${col + 1}`).toBeLessThanOrEqual(cell.quad[0].y);
      });

      // Boven en onder een kolomnummer is evenveel hout vrij, en genoeg: het cijfer blijft los van de buitenrand en van de muur.
      for (const [col, { above, below }] of (await freeWood(page, cols.map(({ box }) => box), cells)).entries()) {
        expect(above, `hout boven nummer ${col + 1}`).toBeGreaterThanOrEqual(5);
        expect(below, `hout onder nummer ${col + 1}`).toBeGreaterThanOrEqual(5);
        expect(Math.abs(above - below), `nummer ${col + 1}: ${above} boven en ${below} onder`).toBeLessThanOrEqual(1.5);
      }
      // En de nummers blijven groot genoeg om te lezen.
      for (const number of await page.locator(".axis span").all()) {
        expect(Number.parseFloat(await number.evaluate((span) => getComputedStyle(span).fontSize))).toBeGreaterThanOrEqual(10);
      }

      const rows = await numbers(".axis-rows span");
      expect(rows.map((number) => number.text)).toEqual(expected);
      rows.forEach((number, row) => {
        const cell = cells[row * n];
        if (cell === undefined) throw new Error(`geen cel in rij ${row}`);
        const center = (number.box.top + number.box.bottom) / 2;
        expect(center, `rij ${row + 1}`).toBeGreaterThan(cell.quad[0].y);
        expect(center, `rij ${row + 1}`).toBeLessThan(cell.quad[3].y);
        expect(number.box.right, `rij ${row + 1}`).toBeLessThanOrEqual(pointIn(cell, 0, 0.5).x);
      });

      // De nummers zijn zichtbaar en geen knoppen.
      await expect(page.locator(".axis span").first()).toBeVisible();
      await expect(page.locator(".axis button")).toHaveCount(0);
    });
  }
});

/**
 * Een bord van 6 × 6 met achttien kamers van één cel in de bovenste drie rijen, met de langste
 * namen uit de kamerlijst erbij, en één grote kamer eronder. Alleen om te meten waar een naam
 * blijft die niet in zijn cel past; verder is de puzzel niet geldig.
 */
function narrowRooms(): Puzzle {
  const names = [
    "Biljartkamer", "Logeerkamer", "Bibliotheek", "Slaapkamer", "Speelkamer", "Wijnkelder",
    "Woonkamer", "Werkkamer", "Eetkamer", "Badkamer", "Kantoor", "Atelier",
    "Keuken", "Kelder", "Garage", "Washok", "Serre", "Hal",
  ];
  return {
    ...golden("feest-6x6"),
    rooms: [...names.map((name, index) => ({ id: `k${index}`, name })), { id: "balzaal", name: "Balzaal" }],
    roomGrid: [0, 1, 2, 3, 4, 5].map((row) => [0, 1, 2, 3, 4, 5].map((col) => (row < 3 ? `k${row * 6 + col}` : "balzaal"))),
    objects: [],
  };
}

/** Een bord om te meten: een testpuzzel op de geteste site, of een eigen bord in een lege pagina. */
const ROOM_BOARDS: Array<[name: string, open: (page: Page) => Promise<Puzzle>]> = [
  ...GOLDEN_NAMES.map((name): [string, (page: Page) => Promise<Puzzle>] => [name, (page) => openTestPuzzle(page, name)]),
  [
    "een bord met achttien kamers van één cel",
    async (page) => {
      const puzzle = narrowRooms();
      await show(page, puzzle);
      return puzzle;
    },
  ],
];

for (const [name, open] of ROOM_BOARDS) {
  test(`UI-ROOM: in ${name} heeft elke cel de kleur van haar kamer uit het palet, en staat elke kamernaam één keer, helemaal binnen zijn kamer`, async ({ page }) => {
    const puzzle = await open(page);
    const n = puzzle.size;
    const cells = await drawnCells(page);
    const pixels = await screenPixels(page);
    const flat = puzzle.roomGrid.flat();

    cells.forEach((cell, index) => {
      const roomIndex = puzzle.rooms.findIndex((room) => room.id === flat[index]);
      const [color, tone] = [ROOM_PALETTE, PATTERN_PALETTE].map((palette) => hexToRgb(palette[roomIndex % 8] ?? "")) as [Rgb, Rgb];
      // Langs de onderkant van de cel, waar geen kamernaam staat, is de vloer op de meeste punten te
      // zien, naast de arcering en het icoon: de kleur van de kamer, of de toon van haar patroon erop.
      const floor = [0.79, 0.86, 0.93].flatMap((down) => [0.12, 0.16, 0.2, 0.24, 0.46, 0.5, 0.54, 0.76, 0.8, 0.84, 0.88].map((along) => pixels(pointIn(cell, along, down))));
      const seen = (wanted: Rgb): number => floor.filter((pixel) => colorDistance(pixel, wanted) <= 2).length;
      expect(seen(color), cell.name).toBeGreaterThanOrEqual(3);
      expect(seen(color) + seen(tone), cell.name).toBeGreaterThanOrEqual(9);
    });

    for (const room of puzzle.rooms) {
      const label = page.locator(".board").getByText(room.name, { exact: true });
      await expect(label).toHaveCount(1);
      await expect(label).toBeVisible();
      // De naam begint in de eerste cel van de kamer in leesvolgorde...
      const first = flat.indexOf(room.id);
      const firstCell = cells[first];
      if (firstCell === undefined) throw new Error(`geen cel voor ${room.name}`);
      // ...en loopt hooguit door over de cellen van dezelfde kamer rechts daarvan.
      let last = first;
      while ((last + 1) % n !== 0 && flat[last + 1] === room.id) last++;
      const lastCell = cells[last];
      if (lastCell === undefined) throw new Error(`geen cel voor ${room.name}`);
      const box = await label.evaluate((element) => {
        const rect = element.getBoundingClientRect();
        return { left: rect.left, top: rect.top, right: rect.right, bottom: rect.bottom, cut: element.scrollWidth > element.clientWidth };
      });
      // De cellen lopen schuin: het vak van de naam past ook onderaan nog binnen zijn kamer.
      expect(box.left, room.name).toBeGreaterThanOrEqual(Math.max(firstCell.quad[0].x, firstCell.quad[3].x));
      expect(box.top, room.name).toBeGreaterThanOrEqual(firstCell.quad[0].y);
      expect(box.right, room.name).toBeLessThanOrEqual(Math.min(lastCell.quad[1].x, lastCell.quad[2].x));
      expect(box.bottom, room.name).toBeLessThanOrEqual(firstCell.quad[3].y);
      expect(box.cut, `${room.name} is afgekapt`).toBe(false);
      // De naam ligt boven de cellen: hij komt erna in het document, en een klik erop gaat naar de cel eronder.
      const [x, y] = [(box.left + box.right) / 2, (box.top + box.bottom) / 2];
      const under = await label.evaluate(
        (element, point) => {
          const cell = document.elementFromPoint(point.x, point.y)?.closest(".cell") ?? null;
          return cell === null ? null : (cell.compareDocumentPosition(element) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0;
        },
        { x, y },
      );
      expect(under, room.name).toBe(true);
    }
  });
}

test("UI-ROOM: een naam die niet in één cel past, loopt door over de cellen van zijn kamer en blijft op één regel", async ({ page }) => {
  // In landhuis-6x6 is elke kamer in haar bovenste rij minstens twee cellen breed.
  const puzzle = await openTestPuzzle(page, "landhuis-6x6");
  for (const room of puzzle.rooms) {
    const lines = await page.locator(".board").getByText(room.name, { exact: true }).evaluate((element) => {
      const { lineHeight, paddingTop, paddingBottom } = getComputedStyle(element);
      return (element.getBoundingClientRect().height - Number.parseFloat(paddingTop) - Number.parseFloat(paddingBottom)) / Number.parseFloat(lineHeight);
    });
    expect(lines, room.name).toBeCloseTo(1, 1);
  }
});

/** De helderheid langs een grens, dwars erop: hoeveel van de `reach` pixels aan weerszijden zo donker zijn als een muur. */
function wallPixels(pixels: (point: { x: number; y: number }) => [number, number, number], at: { x: number; y: number }, dx: number, dy: number, reach = 7): number {
  return Array.from({ length: 2 * reach + 1 }, (_, index) => index - reach).filter((step) => colorDistance(pixels({ x: at.x + step * dx, y: at.y + step * dy }), INK) < 40).length;
}

for (const name of GOLDEN_NAMES) {
  test(`UI-WALL: in ${name} is de lijn tussen twee buurcellen dik als en alleen als ze in verschillende kamers liggen, en de rand rond het bord dik`, async ({ page }) => {
    const puzzle = await openTestPuzzle(page, name);
    const n = puzzle.size;
    const cells = await drawnCells(page);
    // Zonder iconen: die mogen de lijn onder een cel raken, en ze zijn net zo donker als een muur.
    await page.addStyleTag({ content: ".icon{visibility:hidden}" });
    const pixels = await screenPixels(page);
    const room = (row: number, col: number): string | undefined => puzzle.roomGrid[row]?.[col];
    const at = (row: number, col: number): DrawnCell => cells[row * n + col] as DrawnCell;

    for (let row = 0; row < n; row++) {
      for (let col = 0; col < n; col++) {
        // De grens met de cel erboven en links, op drie plekken; aan de rand is dat de lijn rond het bord.
        for (const along of [0.3, 0.6, 0.85]) {
          const top = wallPixels(pixels, pointIn(at(row, col), along, 0), 0, 1);
          const left = wallPixels(pixels, pointIn(at(row, col), 0, along), 1, 0);
          const [above, before] = [room(row - 1, col), room(row, col - 1)];
          if (above !== room(row, col)) expect(top, `boven [${row}, ${col}]`).toBeGreaterThanOrEqual(4);
          else expect(top, `boven [${row}, ${col}]`).toBe(0);
          if (before !== room(row, col)) expect(left, `links van [${row}, ${col}]`).toBeGreaterThanOrEqual(4);
          else expect(left, `links van [${row}, ${col}]`).toBe(0);
        }
      }
    }
    for (let index = 0; index < n; index++) {
      expect(wallPixels(pixels, pointIn(at(n - 1, index), 0.5, 1), 0, 1), `onder kolom ${index + 1}`).toBeGreaterThanOrEqual(4);
      expect(wallPixels(pixels, pointIn(at(index, n - 1), 1, 0.5), 1, 0), `rechts van rij ${index + 1}`).toBeGreaterThanOrEqual(4);
    }
  });
}

test("UI-WALL: tussen [1, 3] en [1, 4] in feest-6x6, de twee cellen van de tafel, staat een dunne lijn: te zien, maar geen muur", async ({ page }) => {
  await openTestPuzzle(page, "feest-6x6");
  const cells = await drawnCells(page);
  const pixels = await screenPixels(page);
  const [table, free] = [cells[1 * 6 + 4], cells[0 * 6 + 4]];
  if (table === undefined || free === undefined) throw new Error("geen cel");
  // De lijn is donkerder dan de vloer 4 pixels ernaast. Tussen de streep van de arcering door gemeten: op tien plekken.
  const darker = (cell: DrawnCell): number =>
    Array.from({ length: 10 }, (_, index) => pointIn(cell, 0, 0.1 + 0.05 * index)).filter((point) => {
      const light = (dx: number): number => pixels({ x: point.x + dx, y: point.y }).reduce((sum, value) => sum + value, 0);
      return Math.min(light(-1), light(0), light(1)) < Math.max(light(-4), light(4)) - 45;
    }).length;
  expect(darker(table)).toBeGreaterThanOrEqual(8);
  expect(darker(free), "ook tussen twee cellen zonder object").toBeGreaterThanOrEqual(8);
  expect(wallPixels(pixels, pointIn(table, 0, 0.3), 1, 0)).toBe(0);
});

test("UI-BLOCK: in feest-6x6 zijn precies de cellen met een blokkerend object gearceerd, en verklaart de legenda onder het bord arcering en muur", async ({ page }) => {
  await openTestPuzzle(page, "feest-6x6");
  const cells = await drawnCells(page);
  const hatched = await hatchedCells(page);
  // Tafel [1, 3] en [1, 4], plant [2, 4], standbeeld [3, 2] en piano [5, 1]; de krukken niet.
  const blocked = new Set([1 * 6 + 3, 1 * 6 + 4, 2 * 6 + 4, 3 * 6 + 2, 5 * 6 + 1]);
  cells.forEach((cell, index) => {
    expect(hatched.includes(`${Math.floor(index / 6)},${index % 6}`), cell.name).toBe(blocked.has(index));
    expect(cell.name.endsWith("hier kan niemand staan"), cell.name).toBe(blocked.has(index));
  });

  const board = await boxOf(page, ".board");
  for (const text of ["Hier kan niemand staan", "Muur tussen kamers"]) {
    const item = page.getByText(text, { exact: true });
    await expect(item).toHaveCount(1);
    await expect(item).toBeVisible();
    const box = await item.evaluate((element) => element.getBoundingClientRect().top);
    expect(box, text).toBeGreaterThanOrEqual(board.bottom);
  }
  // Het vakje bij de arcering is zelf gearceerd; dat bij de muur is een dikke lijn in de kleur van de muren.
  const hatch = await page.locator(".legend-blocked").evaluate((element) => getComputedStyle(element).backgroundImage);
  expect(hatch).toContain("repeating-linear-gradient");
  const swatch = await page.locator(".legend-wall").evaluate((element) => ({ width: element.clientWidth, height: element.clientHeight, color: getComputedStyle(element).backgroundColor }));
  expect(swatch.color).toBe(`rgb(${INK.join(", ")})`);
  expect(swatch.height).toBeGreaterThanOrEqual(5);
  expect(swatch.width).toBeGreaterThan(swatch.height);
});

// De 18 typen van R-OBJ-CAT (spec §2.3), elk op een eigen cel van een bord van 6 × 6.
const ALL_TYPES: ObjectType[] = [
  "chair", "armchair", "sofa", "stool", "bed", "rug", "puddle",
  "table", "plant", "cactus", "cabinet", "bookshelf", "tv", "piano", "fireplace", "statue", "barrel", "desk",
];

test("UI-ICON: elk van de 18 objecttypen toont in zijn cel een zichtbaar icoon dat binnen de cel past, en een cel zonder object geen", async ({ page }) => {
  const puzzle: Puzzle = {
    ...golden("feest-6x6"),
    objects: ALL_TYPES.map((type, index) => ({ type, cells: [[Math.floor(index / 6), index % 6]] })),
  };
  await show(page, puzzle);
  const cells = await drawnCells(page);
  const icons = await page.locator(".board button").evaluateAll((buttons) =>
    buttons.map((button) => {
      const rect = button.querySelector("svg")?.getBoundingClientRect();
      return rect === undefined ? null : { left: rect.left, top: rect.top, right: rect.right, bottom: rect.bottom };
    }),
  );
  cells.forEach((cell, index) => {
    if (index >= ALL_TYPES.length) {
      expect(icons[index], cell.name).toBeNull();
      return;
    }
    const icon = icons[index];
    if (icon === null || icon === undefined) throw new Error(`geen icoon in ${cell.name}`);
    expect(icon.right - icon.left, cell.name).toBeGreaterThan(16);
    expect(icon.bottom - icon.top, cell.name).toBeGreaterThan(16);
    const [tl, tr, br, bl] = cell.quad;
    expect(icon.left, cell.name).toBeGreaterThanOrEqual(Math.max(tl.x, bl.x));
    expect(icon.top, cell.name).toBeGreaterThanOrEqual(tl.y);
    expect(icon.right, cell.name).toBeLessThanOrEqual(Math.min(tr.x, br.x));
    expect(icon.bottom, cell.name).toBeLessThanOrEqual(bl.y);
  });

  // Elk icoon tekent ook echt iets: de tekening heeft een oppervlak en een zichtbare lijn.
  const drawings = await page.locator(".board button svg").evaluateAll((icons) =>
    icons.map((icon) => {
      const box = (icon as SVGSVGElement).getBBox();
      const style = getComputedStyle(icon);
      return { type: icon.getAttribute("data-icon"), width: box.width, height: box.height, stroke: style.stroke, fill: style.fill };
    }),
  );
  expect(drawings.map((drawing) => drawing.type)).toEqual(ALL_TYPES);
  for (const drawing of drawings) {
    expect(drawing.width, String(drawing.type)).toBeGreaterThan(8);
    expect(drawing.height, String(drawing.type)).toBeGreaterThan(8);
    expect(drawing.stroke, String(drawing.type)).toMatch(/^rgb\(/);
    expect(drawing.fill, String(drawing.type)).toBe("none");
  }
});

test("UI-ICON: in feest-6x6 tonen beide cellen van de tafel het icoon van de tafel", async ({ page }) => {
  await openTestPuzzle(page, "feest-6x6");
  for (const name of ["Rij 2, kolom 4, Keuken, tafel, hier kan niemand staan", "Rij 2, kolom 5, Keuken, tafel, hier kan niemand staan"]) {
    const icon = page.getByRole("button", { name, exact: true }).locator("svg");
    await expect(icon).toHaveCount(1);
    await expect(icon).toBeVisible();
    await expect(icon).toHaveAttribute("data-icon", "table");
  }
});
