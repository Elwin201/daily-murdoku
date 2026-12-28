import { OBJECT_CATALOG, isOccupiable, type ObjectType } from "../src/model/catalog.js";
import type { Cell, Puzzle, PuzzleObject } from "../src/model/puzzle.js";
import { BOARD_CSS } from "../src/ui/board-css.js";
import { CHIP_CSS } from "../src/ui/chip-css.js";
import { renderBoard } from "../src/ui/board.js";
import { OBJECT_NAMES } from "../src/ui/object-names.js";
import { initialPlayState, type PlayState } from "../src/ui/play-state.js";
import { boardPoints, changed, colorDistance, drawnCells, hasFocusRing, hexToRgb, showBoard, without, type DrawnCell, type Pixels } from "./bord.js";
import { showOwnPage } from "./eigen-pagina.js";
import { expect, test, type Page } from "./fixtures.js";
import { boardShot, differing, gray, pixelsOf, settle } from "./meubels-meten.js";
import { golden } from "./testpuzzels.js";

/*
 * Meubels in vormen die geen testpuzzel heeft (story #178; spec UI-ICON, UI-DIM, UI-CROSS, UI-CHIP,
 * UI-ROOM, UI-A11Y): een object van meer cellen waarvan er één gedimd is, een meubel onder een
 * kamernaam op twee regels, en een kruis, een fiche en een focusrand over elk bezetbaar type. De borden
 * zet de test zelf in een lege pagina, met de stijl en de letters van de site (showOwnPage).
 */

const TYPES = Object.keys(OBJECT_CATALOG) as ObjectType[];
const base = golden("feest-6x6");
const board = (page: Page, puzzle: Puzzle, state?: PlayState): Promise<void> => showOwnPage(page, `${BOARD_CSS}\n${CHIP_CSS}`, renderBoard(puzzle, state));
const cellAt = (page: Page, [row, col]: Cell) => page.locator(`.cell[data-row="${row}"][data-col="${col}"]`);

/** Eén kamer over het hele bord: geen muren en maar één kamernaam, linksboven. */
function oneRoom(objects: PuzzleObject[]): Puzzle {
  const room = base.rooms[0] ?? { id: "k0", name: "Bar" };
  return { ...base, rooms: [{ id: room.id, name: "Bar" }], roomGrid: Array.from({ length: 6 }, () => Array<string>(6).fill(room.id)), objects };
}

/** Elk van deze objecten loopt over meer dan één cel; de cellen van een object zijn niet naast die van een ander gedimd. */
const SHAPES = oneRoom([
  { type: "sofa", cells: [[1, 0], [1, 1]] },
  { type: "table", cells: [[3, 0], [4, 0]] },
  { type: "bed", cells: [[1, 3], [2, 3]] },
  { type: "fireplace", cells: [[5, 0], [5, 1]] },
  { type: "rug", cells: [[2, 2], [3, 2], [3, 3]] },
  { type: "puddle", cells: [[3, 4], [4, 3], [4, 4], [4, 5], [5, 4]] },
]);

test("UI-DIM: dimmen gaat per cel, ook over één meubel of één tapijt dat over meer cellen loopt: alleen de gedimde cel verandert, en het meubel daarin wordt donkerder (UI-ICON, UI-A11Y)", async ({ page }) => {
  await board(page, SHAPES);
  await showBoard(page);
  await settle(page);
  const [points, cells] = [await boardPoints(page), await drawnCells(page)];
  const plain = await boardShot(page);
  const furniture = changed(points, plain, await without(page, ".furniture", () => boardShot(page)));
  // Telkens één cel van elk object, in rondes zodat de gedimde cellen elkaar nooit raken.
  const rounds: Cell[][] = [
    [[1, 0], [3, 0], [1, 3], [5, 0], [2, 2], [4, 4]],
    [[1, 1], [4, 0], [2, 3], [5, 1], [3, 2], [3, 4]],
    [[3, 3], [4, 5]],
    [[4, 3], [5, 4]],
  ];
  for (const round of rounds) {
    await page.evaluate((cells) => {
      for (const [row, col] of cells) document.querySelector(`.cell[data-row="${row}"][data-col="${col}"]`)?.classList.add("dimmed");
    }, round);
    const dimmed = await boardShot(page);
    await page.evaluate((cells) => {
      for (const [row, col] of cells) document.querySelector(`.cell[data-row="${row}"][data-col="${col}"]`)?.classList.remove("dimmed");
    }, round);
    cells.forEach((at, index) => {
      const here: Cell = [Math.floor(index / 6), index % 6];
      const inside = pixelsOf(points, at);
      if (round.some(([row, col]) => row === here[0] && col === here[1])) {
        // Het meubel zelf, niet alleen de vloer ernaast.
        const own = pixelsOf(furniture, at);
        expect(own.length, `${at.name}: meubel`).toBeGreaterThan(60);
        const drop = own.reduce((sum, point) => sum + gray(plain(point)) - gray(dimmed(point)), 0) / own.length;
        expect(drop, `${at.name}: het meubel wordt donkerder`).toBeGreaterThan(3);
      } else {
        expect(differing(inside, plain, dimmed), `${at.name}: niet gedimd, naast ${JSON.stringify(round)}`).toEqual([]);
      }
    });
  }
});

/** De 18 typen, elk op een eigen cel. Zes kolommen en elk type in elke rij, door de rijen per bord te verschuiven. */
const NAMES = ["Biljartkamer", "Logeerkamer", "Bibliotheek", "Speelkamer", "Werkkamer", "Wijnkelder"];

/** Een bord met 36 kamers van één cel, elk met een lange naam, en in elke cel een meubel: `shift` bepaalt welk type waar staat. */
function nameBoard(shift: number): Puzzle {
  const typeAt = (row: number, col: number): ObjectType => TYPES[col + 6 * ((row + shift) % 3)] as ObjectType;
  const cells = Array.from({ length: 36 }, (_, index): Cell => [Math.floor(index / 6), index % 6]);
  return {
    ...base,
    rooms: cells.map((_, index) => ({ id: `k${index}`, name: NAMES[index % 6] as string })),
    roomGrid: Array.from({ length: 6 }, (_, row) => Array.from({ length: 6 }, (_, col) => `k${row * 6 + col}`)),
    objects: cells.map(([row, col]) => ({ type: typeAt(row, col), cells: [[row, col]] })),
  };
}

for (const shift of [0, 1]) {
  test(`UI-ROOM: een meubel in een cel met een kamernaam op twee regels, in elke rij en bij elke breedte van het bord (bord ${shift + 1} van 2): niets ervan valt onder de naam, de naam is er niet door bedekt, en het meubel is nog te herkennen (UI-ICON)`, async ({ page }, info) => {
    // De breedtes liggen op een van beide kanten van de omslag van de camera (480); het project met het brede venster meet ze allemaal.
    test.skip(!info.project.name.includes("1280"), "alle breedtes worden in het brede project gemeten");
    const puzzle = nameBoard(shift);
    for (const width of [390, 520, 1280]) {
      await page.setViewportSize({ width, height: 900 });
      await board(page, puzzle);
      await showBoard(page);
      await settle(page);
      const [points, cells] = [await boardPoints(page), await drawnCells(page)];
      const full = await boardShot(page);
      const bare = await without(page, ".furniture", () => boardShot(page));
      const labels = await page.locator(".room-name").evaluateAll((all) => all.map((label) => {
        const { left, right, top, bottom } = label.getBoundingClientRect();
        return { left, right, top, bottom };
      }));
      expect(labels).toHaveLength(36);
      // Alleen duidelijke verschillen: één pixel van een dunne lijn kan door Chromium een tikje anders gerasterd zijn.
      const moved = points.filter((point) => colorDistance(full(point), bare(point)) > 30);
      cells.forEach((at, index) => {
        const label = labels[index];
        if (label === undefined) throw new Error(`geen kamernaam voor ${at.name}`);
        const type = puzzle.objects[index]?.type;
        const mine = pixelsOf(moved, at);
        const where = `${width} px, ${type} op ${at.name}`;
        expect(mine.length, `${where}: meubel`).toBeGreaterThan(40);
        // Geen pixel van het meubel onder de naam (ten hoogste anderhalve pixel eroverheen), en het is geen streepje meer.
        expect(Math.min(...mine.map(({ y }) => y)), `${where}: bovenkant van het meubel`).toBeGreaterThanOrEqual(label.bottom - 1.5);
        // De kleinste, het standbeeld in een cel van de tweede rij op een smal bord, is 14 pixels hoog; de rand die minder dan 30 verschilt telt hier niet mee.
        expect(Math.max(...mine.map(({ y }) => y)) - Math.min(...mine.map(({ y }) => y)), `${where}: hoogte van het meubel`).toBeGreaterThanOrEqual(12);
        // De naam ligt boven het meubel: haar vak is met en zonder meubel gelijk.
        const named = points.filter(({ x, y }) => x > label.left && x < label.right && y > label.top && y < label.bottom);
        expect(differing(named, full, bare), `${where}: de naam is door het meubel bedekt`).toEqual([]);
      });
    }
  });
}

/** Het rood van een doorstreping (UI-CROSS). */
const CROSS_RED = hexToRgb("#8F2C26");

/** Zes bezetbare objecten op de rijen 1 en 2, en een tapijt en een plas van 3 × 3 eronder, in één kamer. */
const FURNITURE_BOARD = oneRoom([
  { type: "chair", cells: [[1, 0]] },
  { type: "armchair", cells: [[1, 1]] },
  { type: "sofa", cells: [[1, 2], [1, 3]] },
  { type: "stool", cells: [[1, 4]] },
  { type: "bed", cells: [[2, 0], [2, 1]] },
  { type: "rug", cells: [0, 1, 2].flatMap((row) => [0, 1, 2].map((col): Cell => [3 + row, col])) },
  { type: "puddle", cells: [0, 1, 2].flatMap((row) => [0, 1, 2].map((col): Cell => [3 + row, 3 + col])) },
]);

/** Twee toestanden die samen elk bezetbaar type één keer doorgestreept en één keer met een fiche tonen. */
const STATES: Array<{ crossed: Cell[]; placed: Cell[] }> = [
  { crossed: [[1, 2], [2, 0], [4, 4], [1, 4]], placed: [[1, 0], [1, 1], [1, 3], [2, 1], [4, 1]] },
  { crossed: [[1, 0], [1, 1], [4, 1], [2, 1]], placed: [[1, 2], [1, 4], [4, 4], [2, 0]] },
];

for (const [index, { crossed, placed }] of STATES.entries()) {
  test(`UI-CROSS: het kruis ligt over het meubel van elk bezetbaar type en alleen over de eigen cel, en een fiche ligt erboven (UI-CHIP, UI-ICON, UI-A11Y) (toestand ${index + 1} van 2)`, async ({ page }) => {
    const state: PlayState = {
      ...initialPlayState(),
      crossed: new Set(crossed.map(([row, col]) => `${row},${col}`)),
      placements: new Map(placed.map((at, person) => [FURNITURE_BOARD.persons[person]?.name ?? "", at])),
    };
    await board(page, FURNITURE_BOARD, state);
    await showBoard(page);
    await settle(page);
    const [points, cells] = [await boardPoints(page), await drawnCells(page)];
    const shown = await boardShot(page);
    const bare = await without(page, ".furniture", () => boardShot(page));
    const uncrossed = await without(page, ".cross", () => boardShot(page));
    const furniture = changed(points, shown, bare);
    // De pixels van het meubel zoals ze zonder kruis zijn: onder het kruis is er geen verschil met en zonder meubel te zien.
    const onFurniturePixel = new Set(changed(points, uncrossed, await without(page, ".cross,.furniture", () => boardShot(page))).map(({ x, y }) => `${x},${y}`));
    const red = (pixels: Pixels, point: { x: number; y: number }): boolean => colorDistance(pixels(point), CROSS_RED) < 14;
    const kinds = new Map(FURNITURE_BOARD.objects.flatMap(({ type, cells: on }) => on.map(([row, col]): [string, ObjectType] => [`${row},${col}`, type as ObjectType])));
    cells.forEach((at, position) => {
      const key = `${Math.floor(position / 6)},${position % 6}`;
      const inside = pixelsOf(points, at);
      const type = kinds.get(key);
      const label = at.name;
      if (crossed.some(([row, col]) => `${row},${col}` === key)) {
        // Het kruis is rood en ligt over de pixels van het meubel, ook als dat de hele cel vult.
        expect(label, key).toMatch(/doorgestreept$/);
        const onFurniture = inside.filter((point) => red(shown, point) && !red(uncrossed, point) && onFurniturePixel.has(`${point.x},${point.y}`));
        expect(onFurniture.length, `${type}: kruis over het meubel op ${label}`).toBeGreaterThan(12);
      } else {
        expect(inside.filter((point) => red(shown, point) && !red(uncrossed, point)), `geen kruis op ${label}`).toEqual([]);
      }
    });
    // De cel met het fiche noemt het object en de persoon, en het fiche ligt over het meubel heen: zonder meubel is het fiche gelijk.
    for (const [person, at] of placed.entries()) {
      const name = FURNITURE_BOARD.persons[person]?.name as string;
      await expect(cellAt(page, at)).toHaveAccessibleName(new RegExp(`, ${OBJECT_NAMES[kinds.get(`${at[0]},${at[1]}`) as ObjectType]}, ${name}(, rij of kolom bezet)?$`));
      const box = await cellAt(page, at).locator(".chip").boundingBox();
      if (box === null) throw new Error(`geen fiche op ${at}`);
      const onChip = points.filter(({ x, y }) => Math.hypot(x - box.x - box.width / 2, y - box.y - box.height / 2) < box.width / 2 - 1.5);
      expect(onChip.length).toBeGreaterThan(200);
      expect(differing(onChip, shown, bare), `${name} op ${OBJECT_NAMES[kinds.get(`${at[0]},${at[1]}`) as ObjectType]}: het fiche ligt onder het meubel`).toEqual([]);
      // Een pion mag het meubel grotendeels bedekken (UI-CHIP): van de kruk zijn op 390 pixels nog 98 pixels te zien.
      expect(pixelsOf(furniture, cells[at[0] * 6 + at[1]] as DrawnCell).length, `het meubel in de cel van ${name}`).toBeGreaterThan(80);
    }
  });
}

for (const type of ["rug", "bed", "piano"] as const) {
  test(`UI-A11Y: de focusrand van een cel ligt over het meubel, ook bij ${OBJECT_NAMES[type]}, dat de cel bijna of helemaal vult (UI-KEYS, UI-ICON)`, async ({ page }) => {
    // Het meubel in het midden van een groot vlak voor het tapijt en de plas; anders op een eigen cel in de achterste en de voorste rij.
    const flat = type === "rug";
    const spots: Cell[] = flat ? [[2, 2]] : [[0, 3], [5, 3]];
    const on: Cell[] = flat ? [0, 1, 2].flatMap((row) => [1, 2, 3].map((col): Cell => [1 + row, col])) : spots;
    await board(page, oneRoom([{ type, cells: on }]));
    await page.keyboard.press("Shift");
    for (const spot of spots) {
      await cellAt(page, spot).focus();
      expect(await hasFocusRing(page, spot), `focusrand op ${spot} met ${type}`).toBe(true);
    }
  });
}

test("ALG: de 18 typen in één bord geven geen enkele cel met een bezetbaar type die de test hierboven niet kent", () => {
  // Wie een type toevoegt, moet ook hier bepalen of het bezetbaar is: dit bord telt de bezetbare typen zoals het formaat.
  expect(new Set(TYPES.filter((type) => isOccupiable(type)))).toEqual(new Set(["chair", "armchair", "sofa", "stool", "bed", "rug", "puddle"]));
  expect(new Set(FURNITURE_BOARD.objects.map(({ type }) => type))).toEqual(new Set(TYPES.filter((type) => isOccupiable(type))));
});
