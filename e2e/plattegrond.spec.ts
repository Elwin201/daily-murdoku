import type { ObjectType } from "../src/model/catalog.js";
import type { Cell, Puzzle } from "../src/model/puzzle.js";
import { BOARD_CSS, ROOM_PALETTE } from "../src/ui/board-css.js";
import { renderBoard } from "../src/ui/board.js";
import { expect, test, type Page } from "./fixtures.js";
import { GOLDEN_NAMES, golden, openTestPuzzle } from "./testpuzzels.js";

/*
 * De plattegrond in een echte browser (spec §9.2; §7, rij "Speelscherm"). De unit-tests in
 * src/ui/board.test.ts lezen de HTML van `renderBoard`; deze tests meten wat de browser er
 * met de stijl (`BOARD_CSS`) van maakt: de plaats van cellen en nummers, de dikte van de
 * lijnen, de arcering en de kleuren. Ze draaien in de twee viewports van UI-MOBILE.
 *
 * De tests over een golden fixture openen de pagina van die testpuzzel op de geteste site
 * (`openTestPuzzle`): in CI de preview-deploy op Vercel, lokaal de preview-build uit public/
 * (besluit V69). Twee tests meten een bord dat geen testpuzzel is (achttien kamers van één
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

interface MeasuredCell {
  name: string;
  box: Box;
  /** De dikte van de lijn aan elke zijde, in CSS-pixels. */
  border: { top: number; right: number; bottom: number; left: number };
  backgroundColor: string;
  backgroundImage: string;
  /** De rechthoek van het icoon in de cel, als er een is. */
  icon: Box | null;
}

/** Wat de browser van elke celknop maakt, in de volgorde van het document. */
async function measureCells(page: Page): Promise<MeasuredCell[]> {
  return page.locator(".board button").evaluateAll((buttons) =>
    buttons.map((button) => {
      const box = (element: Element): { left: number; top: number; right: number; bottom: number } => {
        const rect = element.getBoundingClientRect();
        return { left: rect.left, top: rect.top, right: rect.right, bottom: rect.bottom };
      };
      const style = getComputedStyle(button);
      const width = (side: string): number => (style.getPropertyValue(`border-${side}-style`) === "solid" ? Number.parseFloat(style.getPropertyValue(`border-${side}-width`)) : 0);
      const icon = button.querySelector("svg");
      return {
        name: button.getAttribute("aria-label") ?? "",
        box: box(button),
        border: { top: width("top"), right: width("right"), bottom: width("bottom"), left: width("left") },
        backgroundColor: style.backgroundColor,
        backgroundImage: style.backgroundImage,
        icon: icon === null ? null : box(icon),
      };
    }),
  );
}

async function boxOf(page: Page, selector: string): Promise<Box> {
  return page.locator(selector).evaluate((element) => {
    const rect = element.getBoundingClientRect();
    return { left: rect.left, top: rect.top, right: rect.right, bottom: rect.bottom };
  });
}

/** `#RRGGBB` zoals de browser een kleur teruggeeft: `rgb(r, g, b)`. */
function rgb(hex: string): string {
  const value = Number.parseInt(hex.slice(1), 16);
  return `rgb(${value >> 16}, ${(value >> 8) & 255}, ${value & 255})`;
}

for (const name of ["feest-6x6", "tuinhuis-4x4"]) {
  test(`UI-BOARD: de browser toont ${name} als N × N vierkante knoppen in leesvolgorde, elk met zijn toegankelijke naam`, async ({ page }) => {
    const puzzle = await openTestPuzzle(page, name);
    const n = puzzle.size;
    await expect(page.locator(".board").getByRole("button")).toHaveCount(n * n);

    const cells = await measureCells(page);
    const first = cells[0];
    if (first === undefined) throw new Error("geen cellen");
    const side = first.box.right - first.box.left;
    expect(side).toBeGreaterThan(0);
    cells.forEach((cell, index) => {
      const [row, col] = [Math.floor(index / n), index % n];
      // Knop i staat op rij (i div N) en kolom (i mod N) van een raster van gelijke vierkanten.
      expect(cell.box.left - first.box.left, cell.name).toBeCloseTo(col * side, 0);
      expect(cell.box.top - first.box.top, cell.name).toBeCloseTo(row * side, 0);
      expect(cell.box.right - cell.box.left, cell.name).toBeCloseTo(side, 0);
      expect(cell.box.bottom - cell.box.top, cell.name).toBeCloseTo(side, 0);
      expect(cell.name.startsWith(`Rij ${row + 1}, kolom ${col + 1}, `), cell.name).toBe(true);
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

for (const name of ["feest-6x6", "tuinhuis-4x4"]) {
  test(`UI-AXIS: bij ${name} staat elk kolomnummer boven zijn kolom en elk rijnummer links van zijn rij`, async ({ page }) => {
    const puzzle = await openTestPuzzle(page, name);
    const n = puzzle.size;
    const cells = await measureCells(page);
    const board = await boxOf(page, ".board");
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
      expect(center, `kolom ${col + 1}`).toBeGreaterThan(cell.box.left);
      expect(center, `kolom ${col + 1}`).toBeLessThan(cell.box.right);
      expect(number.box.bottom, `kolom ${col + 1}`).toBeLessThanOrEqual(board.top);
    });

    const rows = await numbers(".axis-rows span");
    expect(rows.map((number) => number.text)).toEqual(expected);
    rows.forEach((number, row) => {
      const cell = cells[row * n];
      if (cell === undefined) throw new Error(`geen cel in rij ${row}`);
      const center = (number.box.top + number.box.bottom) / 2;
      expect(center, `rij ${row + 1}`).toBeGreaterThan(cell.box.top);
      expect(center, `rij ${row + 1}`).toBeLessThan(cell.box.bottom);
      expect(number.box.right, `rij ${row + 1}`).toBeLessThanOrEqual(board.left);
    });

    // De nummers zijn zichtbaar en geen knoppen.
    await expect(page.locator(".axis span").first()).toBeVisible();
    await expect(page.locator(".axis button")).toHaveCount(0);
  });
}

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
    const cells = await measureCells(page);
    const flat = puzzle.roomGrid.flat();

    cells.forEach((cell, index) => {
      const roomIndex = puzzle.rooms.findIndex((room) => room.id === flat[index]);
      expect(cell.backgroundColor, cell.name).toBe(rgb(ROOM_PALETTE[roomIndex % 8] ?? ""));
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
      expect(box.left, room.name).toBeGreaterThanOrEqual(firstCell.box.left);
      expect(box.top, room.name).toBeGreaterThanOrEqual(firstCell.box.top);
      expect(box.right, room.name).toBeLessThanOrEqual(lastCell.box.right);
      expect(box.bottom, room.name).toBeLessThanOrEqual(firstCell.box.bottom);
      expect(box.cut, `${room.name} is afgekapt`).toBe(false);
      // De naam ligt boven de cellen waar hij overheen loopt, niet erachter.
      expect(await label.evaluate((element) => getComputedStyle(element).zIndex), room.name).toBe("1");
    }
  });
}

test("UI-ROOM: een naam die niet in één cel past, loopt door over de cellen van zijn kamer en blijft op één regel", async ({ page }) => {
  // In landhuis-6x6 is elke kamer in haar bovenste rij minstens twee cellen breed.
  const puzzle = await openTestPuzzle(page, "landhuis-6x6");
  for (const room of puzzle.rooms) {
    const lines = await page.locator(".board").getByText(room.name, { exact: true }).evaluate((element) => {
      const lineHeight = Number.parseFloat(getComputedStyle(element).lineHeight);
      return element.getBoundingClientRect().height / lineHeight;
    });
    expect(lines, room.name).toBeCloseTo(1, 1);
  }
});

for (const name of GOLDEN_NAMES) {
  test(`UI-WALL: in ${name} is de lijn tussen twee buurcellen dik als en alleen als ze in verschillende kamers liggen, en de rand rond het bord dik`, async ({ page }) => {
    const puzzle = await openTestPuzzle(page, name);
    const n = puzzle.size;
    const cells = await measureCells(page);
    const room = (row: number, col: number): string | undefined => puzzle.roomGrid[row]?.[col];

    const walls = new Set<number>();
    const lines = new Set<number>();
    cells.forEach((cell, index) => {
      const [row, col] = [Math.floor(index / n), index % n];
      // De lijn met de buur erboven en links tekent de cel zelf. Rechts en onder tekent ze niets,
      // zodat elke grens precies één lijn is. Aan de rand van het bord staat de rand van het bord.
      expect(cell.border.right, cell.name).toBe(0);
      expect(cell.border.bottom, cell.name).toBe(0);
      if (row === 0) expect(cell.border.top, cell.name).toBe(0);
      else (room(row - 1, col) === room(row, col) ? lines : walls).add(cell.border.top);
      if (col === 0) expect(cell.border.left, cell.name).toBe(0);
      else (room(row, col - 1) === room(row, col) ? lines : walls).add(cell.border.left);
    });

    // Alle muren zijn even dik, alle lijnen binnen een kamer even dun.
    expect([...walls]).toHaveLength(1);
    expect([...lines]).toHaveLength(1);
    const [wall] = [...walls];
    const [line] = [...lines];
    if (wall === undefined || line === undefined) throw new Error("geen muur of geen lijn gemeten");
    expect(line).toBeGreaterThan(0);
    expect(wall).toBeGreaterThanOrEqual(3 * line);

    const border = await page.locator(".board").evaluate((board) => {
      const style = getComputedStyle(board);
      return ["top", "right", "bottom", "left"].map((side) =>
        style.getPropertyValue(`border-${side}-style`) === "solid" ? Number.parseFloat(style.getPropertyValue(`border-${side}-width`)) : 0,
      );
    });
    expect(border).toEqual([wall, wall, wall, wall]);
  });
}

test("UI-WALL: in feest-6x6 dik tussen [0, 2] en [0, 3], [1, 0] en [2, 0], [2, 3] en [2, 4]; dun tussen [0, 0] en [0, 1] en tussen de tafelcellen", async ({ page }) => {
  await openTestPuzzle(page, "feest-6x6");
  const cells = await measureCells(page);
  const at = ([row, col]: Cell): MeasuredCell => {
    const cell = cells[row * 6 + col];
    if (cell === undefined) throw new Error(`geen cel [${row}, ${col}]`);
    return cell;
  };
  const thin = at([0, 1]).border.left;
  expect(thin).toBeGreaterThan(0);
  expect(at([0, 3]).border.left).toBeGreaterThanOrEqual(3 * thin);
  expect(at([2, 0]).border.top).toBeGreaterThanOrEqual(3 * thin);
  expect(at([2, 4]).border.left).toBeGreaterThanOrEqual(3 * thin);
  // De tafel op [1, 3] en [1, 4] is één object van twee cellen: objecten zijn geen muur.
  expect(at([1, 4]).border.left).toBe(thin);
});

test("UI-BLOCK: in feest-6x6 zijn precies de cellen met een blokkerend object gearceerd, en verklaart de legenda onder het bord arcering en muur", async ({ page }) => {
  await openTestPuzzle(page, "feest-6x6");
  const cells = await measureCells(page);
  // Tafel [1, 3] en [1, 4], plant [2, 4], standbeeld [3, 2] en piano [5, 1]; de krukken niet.
  const blocked = new Set([1 * 6 + 3, 1 * 6 + 4, 2 * 6 + 4, 3 * 6 + 2, 5 * 6 + 1]);
  cells.forEach((cell, index) => {
    expect(cell.backgroundImage.includes("repeating-linear-gradient"), cell.name).toBe(blocked.has(index));
    if (!blocked.has(index)) expect(cell.backgroundImage, cell.name).toBe("none");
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
  // Het vakje bij de arcering is zelf gearceerd; het streepje bij de muur is even dik als een muur.
  const hatch = await page.locator(".legend-blocked").evaluate((element) => getComputedStyle(element).backgroundImage);
  expect(hatch).toContain("repeating-linear-gradient");
  const wallSwatch = await boxOf(page, ".legend-wall");
  const wall = cells[3]?.border.left ?? 0;
  expect(wall).toBeGreaterThan(0);
  expect(wallSwatch.bottom - wallSwatch.top).toBeCloseTo(wall, 1);
  expect(wallSwatch.right - wallSwatch.left).toBeGreaterThan(wall);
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
  const cells = await measureCells(page);
  cells.forEach((cell, index) => {
    if (index >= ALL_TYPES.length) {
      expect(cell.icon, cell.name).toBeNull();
      return;
    }
    const icon = cell.icon;
    if (icon === null) throw new Error(`geen icoon in ${cell.name}`);
    expect(icon.right - icon.left, cell.name).toBeGreaterThan(16);
    expect(icon.bottom - icon.top, cell.name).toBeGreaterThan(16);
    expect(icon.left, cell.name).toBeGreaterThanOrEqual(cell.box.left);
    expect(icon.top, cell.name).toBeGreaterThanOrEqual(cell.box.top);
    expect(icon.right, cell.name).toBeLessThanOrEqual(cell.box.right);
    expect(icon.bottom, cell.name).toBeLessThanOrEqual(cell.box.bottom);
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
