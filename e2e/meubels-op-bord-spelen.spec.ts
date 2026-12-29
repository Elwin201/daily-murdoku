import { parsePuzzle, type Cell, type Puzzle } from "../src/model/puzzle.js";
import { isOccupiable, type ObjectType } from "../src/model/catalog.js";
import { projectBoard } from "../src/ui/board-projection.js";
import { drawFurniture } from "../src/ui/furniture/furniture.js";
import { longNameCells } from "../src/ui/room-name.js";
import { boardPoints, changed, colorDistance, depth, drawnCells, hasFocusRing, showBoard, without, type DrawnCell, type Pixels, type Point } from "./bord.js";
import { expect, test, type Page } from "./fixtures.js";
import { boardShot, differing, gray, pixelsOf, settle } from "./meubels-meten.js";
import { openTestPuzzle } from "./testpuzzels.js";

/*
 * Meubels op het bord tijdens het spelen (story #178; spec UI-ICON, UI-DIM, UI-CROSS, UI-CHIP,
 * UI-PLACE, UI-BLOCKED-CLICK, UI-LOCK, UI-A11Y, UI-DAILY). Een klik tekent alleen de cellen opnieuw
 * (`renderCells`); de tekening met de meubels eronder blijft staan. Deze tests kijken na elke stap
 * naar de pixels: staat de tekening er nog precies zo, en is elke cel dimmed als en alleen als er
 * iemand in haar rij of kolom staat? De pixels meten de speler, niet de HTML.
 */

const SHOW_SOLUTION = "Toon oplossing (alleen preview)";
const RESTART = "Begin opnieuw (alleen preview)";
const CLEAR = "Wis het bord";
const CHECK = "Controleer oplossing";

const cell = (page: Page, [row, col]: Cell) => page.locator(`.cell[data-row="${row}"][data-col="${col}"]`);
const select = (page: Page, name: string) => page.locator(`.person-card[data-person="${name}"] .person-select`);

async function place(page: Page, name: string, at: Cell): Promise<void> {
  await select(page, name).click();
  await cell(page, at).click();
}

/** Wat het bord op dit moment toont: de tekening, de pixels met en zonder cellen, en waar het staat. */
interface Snapshot {
  drawings: string[];
  box: { x: number; y: number; width: number; height: number };
  full: Pixels;
  bare: Pixels;
  /** Waar elke persoon staat en welke cellen doorgestreept zijn, uit de namen van de cellen. */
  placements: Map<string, Cell>;
  crossed: Set<string>;
  labels: string[];
}

async function snapshot(page: Page, puzzle: Puzzle): Promise<Snapshot> {
  await page.evaluate(() => document.fonts.ready);
  // De muis van het bord af: een aangewezen cel laat haar kamer oplichten (UI-LIGHT).
  await page.mouse.move(0, 0);
  await showBoard(page);
  await settle(page);
  const box = await page.locator(".board").boundingBox();
  if (box === null) throw new Error("geen bord");
  const labels = await page.locator(".board .cell").evaluateAll((all) => all.map((element) => element.getAttribute("aria-label") ?? ""));
  const placements = new Map<string, Cell>();
  const crossed = new Set<string>();
  labels.forEach((label, index) => {
    const at: Cell = [Math.floor(index / puzzle.size), index % puzzle.size];
    for (const person of puzzle.persons) if (label.split(", ").includes(person.name)) placements.set(person.name, at);
    if (label.endsWith("doorgestreept")) crossed.add(`${at[0]},${at[1]}`);
  });
  return {
    drawings: await page.locator(".board-drawing").evaluateAll((all) => all.map((element) => element.outerHTML)),
    box,
    full: await boardShot(page),
    bare: await without(page, ".cells", () => boardShot(page)),
    placements,
    crossed,
    labels,
  };
}

/**
 * Staat het bord er na deze stap goed bij? De tekening met haar meubels is hetzelfde als aan het begin; zonder de
 * cellen is het bord pixel voor pixel hetzelfde; elke cel met niemand erop en zonder kruis is gelijk aan het begin of,
 * als er iemand in haar rij of kolom staat, duidelijk donkerder.
 */
async function expectBoard(page: Page, puzzle: Puzzle, begin: Snapshot, step: string): Promise<Snapshot> {
  const now = await snapshot(page, puzzle);
  expect(now.box, `${step}: het bord ligt op dezelfde plek`).toEqual(begin.box);
  expect(now.drawings, `${step}: de tekening is niet veranderd`).toEqual(begin.drawings);
  const points = await boardPoints(page);
  expect(differing(points, now.bare, begin.bare), `${step}: het bord zonder cellen is niet veranderd`).toEqual([]);
  const cells = await drawnCells(page);
  const standing = [...now.placements.entries()];
  cells.forEach((at, index) => {
    const here: Cell = [Math.floor(index / puzzle.size), index % puzzle.size];
    const key = `${here[0]},${here[1]}`;
    const occupant = standing.find(([, [row, col]]) => row === here[0] && col === here[1]);
    const dimmed = standing.some(([, [row, col]]) => (row === here[0] || col === here[1]) && !(row === here[0] && col === here[1]));
    // De naam van de cel zegt hetzelfde als de pixels.
    expect(now.labels[index]?.includes("rij of kolom bezet"), `${step}: ${at.name}`).toBe(dimmed);
    if (occupant !== undefined || now.crossed.has(key)) return;
    const inside = pixelsOf(points, at);
    // Een donker meubel wordt door het dimmen maar weinig donkerder: meet het gemiddelde over de hele cel.
    const drop = inside.reduce((sum, point) => sum + gray(begin.full(point)) - gray(now.full(point)), 0) / inside.length;
    if (dimmed) expect(drop, `${step}: ${at.name} is gedimd`).toBeGreaterThan(2.5);
    else expect(differing(inside, begin.full, now.full), `${step}: ${at.name} is niet gedimd`).toEqual([]);
  });
  return now;
}

interface Plan {
  name: string;
  /** Drie plaatsen in verschillende rijen en kolommen; de eerste en de tweede op een meubel. */
  first: Cell;
  second: Cell;
  third: Cell;
  /** Een cel met een meubel in de rij of kolom van een van de drie, om door te strepen. */
  cross: Cell;
}

// De stoel op [1, 0], de bank op [2, 2] en de stoel op [1, 1] in villa-6x6; de bank van landhuis-6x6 staat in meubels-op-bord.spec.ts.
const PLANS: Plan[] = [{ name: "villa-6x6", first: [1, 0], second: [2, 2], third: [4, 4], cross: [1, 1] }];

for (const plan of PLANS) {
  test(`UI-ICON: ${plan.name}: na plaatsen, verdringen, doorstrepen, wissen, "Toon oplossing", vergrendelen, herladen en "Begin opnieuw" blijft de tekening met de meubels staan en is elke cel gedimd als en alleen als iemand in haar rij of kolom staat (UI-DIM, UI-PLACE, UI-LOCK)`, async ({ page }) => {
    const puzzle = await openTestPuzzle(page, plan.name);
    const names = puzzle.persons.map((person) => person.name);
    const begin = await snapshot(page, puzzle);
    expect(begin.placements.size).toBe(0);

    await place(page, names[0] as string, plan.first);
    await place(page, names[1] as string, plan.second);
    await place(page, names[2] as string, plan.third);
    await expectBoard(page, puzzle, begin, "drie personen geplaatst");

    // Verdringen: de vierde zet zich op de cel van de eerste, en die gaat van het bord.
    await place(page, names[3] as string, plan.first);
    const pushed = await expectBoard(page, puzzle, begin, "een persoon verdrongen");
    expect(pushed.placements.has(names[0] as string)).toBe(false);
    expect(pushed.placements.get(names[3] as string)).toEqual(plan.first);

    // Een gedimde cel met een meubel is door te strepen, en het kruis ligt erop.
    await cell(page, plan.cross).click();
    const crossed = await expectBoard(page, puzzle, begin, "een cel doorgestreept");
    expect([...crossed.crossed]).toEqual([`${plan.cross[0]},${plan.cross[1]}`]);
    const at = (await drawnCells(page))[plan.cross[0] * puzzle.size + plan.cross[1]] as DrawnCell;
    expect(changed(pixelsOf(await boardPoints(page), at), begin.full, crossed.full).length, "kruis en dimmen zijn te zien").toBeGreaterThan(100);

    // Herladen geeft hetzelfde bord als er is blijven staan (UI-SAVE).
    const before = crossed;
    await page.reload();
    const reloaded = await snapshot(page, puzzle);
    expect(reloaded.box).toEqual(before.box);
    expect(differing(await boardPoints(page), before.full, reloaded.full), "na herladen").toEqual([]);
    expect(reloaded.drawings).toEqual(begin.drawings);

    await page.getByRole("button", { name: CLEAR, exact: true }).click();
    const cleared = await snapshot(page, puzzle);
    expect(cleared.placements.size + cleared.crossed.size).toBe(0);
    expect(cleared.drawings).toEqual(begin.drawings);
    expect(differing(await boardPoints(page), begin.full, cleared.full), "gewist is gelijk aan het begin").toEqual([]);

    await page.getByRole("button", { name: SHOW_SOLUTION, exact: true }).click();
    const solved = await expectBoard(page, puzzle, begin, '"Toon oplossing"');
    expect(solved.placements.size).toBe(puzzle.persons.length);

    // Opgelost en vergrendeld: het bord ziet er hetzelfde uit, en een klik op een meubel of een persoon doet niets.
    await page.getByRole("button", { name: CHECK, exact: true }).click();
    await expect(page.getByRole("status")).toContainText("Opgelost.");
    await select(page, names[0] as string).click({ force: true });
    await cell(page, plan.cross).click();
    const locked = await snapshot(page, puzzle);
    expect(locked.labels).toEqual(solved.labels);
    expect(locked.drawings).toEqual(begin.drawings);
    expect(differing(await boardPoints(page), solved.full, locked.full), "een klik op een vergrendeld bord").toEqual([]);

    await page.reload();
    const lockedAgain = await snapshot(page, puzzle);
    expect(lockedAgain.labels).toEqual(locked.labels);
    expect(differing(await boardPoints(page), locked.full, lockedAgain.full), "vergrendeld na herladen").toEqual([]);

    await page.getByRole("button", { name: RESTART, exact: true }).click();
    const restarted = await snapshot(page, puzzle);
    expect(restarted.placements.size + restarted.crossed.size).toBe(0);
    expect(restarted.drawings).toEqual(begin.drawings);
    expect(differing(await boardPoints(page), begin.full, restarted.full), "opnieuw begonnen is gelijk aan het begin").toEqual([]);
  });
}

for (const name of ["feest-6x6", "landhuis-6x6"]) {
  test(`UI-A11Y: ${name}: met het toetsenbord is de focusrand op elke cel met een meubel te zien, ook na Enter op die cel, en de focus blijft daar staan (UI-KEYS, UI-ICON)`, async ({ page }) => {
    const puzzle = await openTestPuzzle(page, name);
    const onObject = puzzle.objects.flatMap(({ cells }) => cells);
    expect(onObject.length).toBeGreaterThan(4);
    // Een rij na een rij, met de pijltjestoetsen: de cel met het meubel krijgt de focus zoals een speler dat doet.
    await cell(page, [0, 0]).focus();
    for (let row = 0; row < puzzle.size; row++) {
      for (let col = 0; col < puzzle.size; col++) {
        if (onObject.some(([r, c]) => r === row && c === col)) {
          await expect(cell(page, [row, col])).toBeFocused();
          expect(await hasFocusRing(page, [row, col]), `focusrand op [${row}, ${col}]`).toBe(true);
        }
        if (col < puzzle.size - 1) await page.keyboard.press("ArrowRight");
      }
      if (row < puzzle.size - 1) {
        await page.keyboard.press("ArrowDown");
        for (let col = 0; col < puzzle.size - 1; col++) await page.keyboard.press("ArrowLeft");
      }
    }
    // Enter op een cel met een meubel plaatst de gekozen persoon, en de focusrand ligt dan over meubel en fiche.
    const free = onObject.find(([row, col]) => isOccupiable(puzzle.objects.find((object) => object.cells.some(([r, c]) => r === row && c === col))?.type as ObjectType));
    if (free === undefined) throw new Error("geen bezetbaar meubel");
    await select(page, puzzle.persons[1]?.name as string).click();
    await cell(page, free).focus();
    await page.keyboard.press("Enter");
    await expect(cell(page, free)).toBeFocused();
    await expect(cell(page, free).locator(".chip")).toHaveCount(1);
    expect(await hasFocusRing(page, free), "focusrand na Enter").toBe(true);
    await page.keyboard.press("Enter");
    await expect(cell(page, free)).toBeFocused();
    expect(await hasFocusRing(page, free), "focusrand na Enter op een bezette cel").toBe(true);
  });
}

/** De pixels van het ene meubel: waar het beeld verandert als alleen dat meubel verdwijnt. */
async function piecePixels(page: Page, index: number, full: Pixels, points: readonly Point[]): Promise<Point[]> {
  // Een vast element: een locator met `:visible` zoekt na het verbergen een ander meubel.
  const piece = await page.locator("[data-furniture]:visible").nth(index).elementHandle();
  if (piece === null) throw new Error(`geen meubel ${index}`);
  await piece.evaluate((element) => ((element as unknown as SVGElement).style.visibility = "hidden"));
  const hidden = await boardShot(page);
  await piece.evaluate((element) => ((element as unknown as SVGElement).style.visibility = ""));
  // Alleen duidelijke verschillen: de rand van een lijn kan door Chromium een tikje anders gerasterd zijn.
  return points.filter((point) => colorDistance(full(point), hidden(point)) > 40);
}

for (const name of ["feest-6x6"]) {
  test(`UI-BLOCKED-CLICK: ${name}: elk punt van elk meubel hoort bij een cel van zijn eigen object, en een klik op het hoogste punt is een klik op die cel (UI-PLACE, UI-CROSS, UI-VIEW)`, async ({ page }) => {
    const puzzle = await openTestPuzzle(page, name);
    const projection = projectBoard(puzzle.size, (await page.locator(".board").boundingBox())?.width ?? 0);
    const lowered = longNameCells(puzzle);
    // De meubels staan in de volgorde van de objecten; één object kan er meer dan één hebben.
    const pieces = puzzle.objects.flatMap((object) => drawFurniture(projection, object.type, object.cells, lowered).map((piece) => ({ type: object.type as ObjectType, cells: piece.cells })));
    await expect(page.locator("[data-furniture]:visible")).toHaveCount(pieces.length);
    const person = puzzle.persons[2]?.name as string;
    for (const [index, piece] of pieces.entries()) {
      // Elke ronde meet opnieuw: een melding of een ander dossier kan de pagina een stukje verschuiven.
      await showBoard(page);
      await settle(page);
      const [points, full, cells] = [await boardPoints(page), await boardShot(page), await drawnCells(page)];
      const mine = await piecePixels(page, index, full, points);
      expect(mine.length, `${piece.type}: pixels`).toBeGreaterThan(100);
      const extremes = [mine.reduce((best, point) => (point.y < best.y ? point : best)), mine.reduce((a, b) => (b.y > a.y ? b : a)), mine.reduce((a, b) => (b.x < a.x ? b : a)), mine.reduce((a, b) => (b.x > a.x ? b : a))];
      const hit = async (point: Point): Promise<string> =>
        page.evaluate(({ x, y }) => {
          const target = document.elementFromPoint(x, y)?.closest<HTMLElement>(".cell");
          return target === null || target === undefined ? "geen cel" : `${target.dataset.row},${target.dataset.col}`;
        }, point);
      const own = piece.cells.map(([row, col]) => `${row},${col}`);
      const drawn = piece.cells.map(([row, col]) => cells[row * puzzle.size + col] as DrawnCell);
      // Hoogstens één pixel buiten zijn cellen (UI-VIEW): een klik daar kan bij de buurcel horen.
      const inside = (point: Point): number => Math.max(...drawn.map((at) => depth(at, point)));
      for (const point of extremes) {
        const reached = await hit(point);
        if (!own.includes(reached)) expect(inside(point), `${piece.type} op ${JSON.stringify(piece.cells)}: (${point.x}, ${point.y}) bereikt ${reached}`).toBeGreaterThanOrEqual(-1);
      }
      // Het hoogste punt dat duidelijk in de eigen cellen ligt: daar klikt de speler op het meubel.
      const clickAt = mine.filter((point) => inside(point) >= 2).reduce((best, point) => (point.y < best.y ? point : best));
      expect(own, `${piece.type}: klik op (${clickAt.x}, ${clickAt.y})`).toContain(await hit(clickAt));
      const target = await hit(clickAt);
      // Een persoon kiezen scrolt op een smal scherm naar het dossier; klik daarna op hetzelfde punt van het meubel.
      const box = await page.locator(".board").boundingBox();
      if (box === null) throw new Error("geen bord");
      const clickOnPiece = async (): Promise<void> => {
        await showBoard(page);
        const now = await page.locator(".board").boundingBox();
        if (now === null) throw new Error("geen bord");
        await page.mouse.click(clickAt.x + now.x - box.x, clickAt.y + now.y - box.y);
      };
      const [row, col] = target.split(",").map(Number) as [number, number];
      // De cellen zonder de tabstop: die volgt de laatste klik (UI-KEYS).
      const cellsNow = (): Promise<string[]> => page.locator(".board .cell").evaluateAll((all) => all.map((element) => element.outerHTML.replace(/ tabindex="-?\d"/, "")));
      const before = await cellsNow();
      if (isOccupiable(piece.type)) {
        // Niemand gekozen: de cel van het hoogste punt wordt doorgestreept, en alleen die. Gekozen: de persoon staat daar.
        await clickOnPiece();
        expect(await page.locator(".cell.crossed").evaluateAll((all) => all.map((element) => `${(element as HTMLElement).dataset.row},${(element as HTMLElement).dataset.col}`))).toEqual([target]);
        await clickOnPiece();
        await expect(page.locator(".cell.crossed")).toHaveCount(0);
        await select(page, person).click();
        await clickOnPiece();
        await expect(cell(page, [row, col]).locator(".chip")).toHaveCount(1);
        await expect(page.locator(".board .chip")).toHaveCount(1);
        await page.getByRole("button", { name: CLEAR, exact: true }).click();
      } else {
        for (const chosen of [false, true]) {
          if (chosen) await select(page, person).click();
          await clickOnPiece();
          await expect(page.getByRole("status")).toHaveText("Op dit object kan niemand staan.");
          expect(await cellsNow(), `${piece.type}: een klik op een blokkerend meubel verandert niets`).toEqual(before);
        }
        await expect(select(page, person)).toHaveAttribute("aria-pressed", "true");
        await select(page, person).click();
      }
      await showBoard(page);
    }
  });
}

/** De puzzels van de dag op een pagina (`#daily-puzzles`), per datum, zoals de build ze schreef. */
async function dailyPuzzles(page: Page, path: string): Promise<Array<[date: string, puzzle: Puzzle]>> {
  const html = await (await page.request.get(path)).text();
  const data = /<script type="application\/json" id="daily-puzzles">([\s\S]*?)<\/script>/.exec(html)?.[1];
  if (data === undefined) throw new Error(`${path} heeft geen #daily-puzzles`);
  return Object.entries(JSON.parse(data) as Record<string, unknown>).map(([date, raw]) => {
    const parsed = parsePuzzle(JSON.stringify(raw));
    if (!parsed.ok) throw new Error(`de puzzel van ${date} op ${path} is niet in te lezen`);
    return [date, parsed.value];
  });
}

for (const [path, graad] of [["/", "makkelijk"], ["/gemiddeld/", "gemiddeld"]] as const) {
  test(`UI-ICON: de ${graad}e puzzel van de dag op ${path} heeft de meubels van zijn objecten: de browser tekent het bord, en het beeld verandert zonder meubels alleen in de cellen met een object (UI-DAILY, UI-VIEW)`, async ({ page }) => {
    const all = await dailyPuzzles(page, path);
    expect(all).toHaveLength(30);
    // Een paar dagen uit het venster, tot er één is met een blokkerend object.
    let blocking = 0;
    for (const [date, puzzle] of [all[1], all[7], all[19]] as Array<[string, Puzzle]>) {
      await page.clock.setFixedTime(new Date(`${date}T11:00:00Z`));
      await page.goto(path);
      await expect(page.locator(".board .cell")).toHaveCount(puzzle.size * puzzle.size);
      const projection = projectBoard(puzzle.size, (await page.locator(".board").boundingBox())?.width ?? 0);
      const lowered = longNameCells(puzzle);
      const expected = puzzle.objects.flatMap((object) => drawFurniture(projection, object.type, object.cells, lowered).map(() => object.type));
      expect(expected.length, `${date}: de puzzel heeft objecten`).toBeGreaterThan(2);
      expect(await page.locator("[data-furniture]:visible").evaluateAll((all) => all.map((element) => element.getAttribute("data-furniture"))), `${date}: de meubels op de pagina`).toEqual(expected);

      await showBoard(page);
      await settle(page);
      const [points, cells] = [await boardPoints(page), await drawnCells(page)];
      const full = await boardShot(page);
      const bare = await without(page, ".furniture", () => boardShot(page));
      const withObject = new Set(puzzle.objects.flatMap(({ cells: on }) => on.map(([row, col]) => row * puzzle.size + col)));
      const moved = changed(points, full, bare);
      // Alleen cellen met een object veranderen, en elk van die cellen verandert.
      expect(moved.filter((point) => !cells.some((at, index) => withObject.has(index) && depth(at, point) >= -1)), `${date}: verandering buiten de objecten`).toEqual([]);
      cells.forEach((at, index) => {
        if (withObject.has(index)) expect(pixelsOf(moved, at).length, `${date}: ${at.name}`).toBeGreaterThan(30);
      });

      // Een klik op een blokkerend meubel meldt het, en op een bezetbaar meubel streept hij die cel door.
      const object = puzzle.objects.find(({ type }) => !isOccupiable(type as ObjectType));
      if (object === undefined) continue;
      blocking++;
      const [row, col] = object.cells[0] as Cell;
      const at = cells[row * puzzle.size + col] as DrawnCell;
      const middle = pixelsOf(moved, at).reduce((best, point) => (point.y > best.y ? point : best));
      await page.mouse.click(middle.x, middle.y);
      await expect(page.getByRole("status")).toHaveText("Op dit object kan niemand staan.");
      await expect(page.locator(".cell.crossed")).toHaveCount(0);
      await expect(page.locator(".board .chip")).toHaveCount(0);
    }
    expect(blocking, "een van de dagen heeft een blokkerend object").toBeGreaterThan(0);
  });
}
