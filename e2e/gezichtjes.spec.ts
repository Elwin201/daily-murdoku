import { ROOM_NAMES } from "../src/model/names.js";
import { parsePuzzle, type Cell, type Puzzle } from "../src/model/puzzle.js";
import { BOARD_CSS } from "../src/ui/board-css.js";
import { renderBoard } from "../src/ui/board.js";
import { CHIP_CSS } from "../src/ui/chip-css.js";
import { noteKey } from "../src/ui/notes.js";
import { initialPlayState, isBlocked, type PlayState } from "../src/ui/play-state.js";
import { breakableRoomName, longNameCells } from "../src/ui/room-name.js";
import { dailyTitle } from "../src/ui/daily-date.js";
import { dailyProgressKey, progressKey, serializeProgress } from "../src/ui/saved-progress.js";
import { CARD, INK, LINK } from "../src/ui/style.js";
import { boardPoints, cellsWithoutSquare, changed, colorDistance, depth, drawnCells, hasFocusRing, hexToRgb, screenPixels, showBoard, without, type Point, type Rgb } from "./bord.js";
import { showOwnPage } from "./eigen-pagina.js";
import { expect, test, type Page } from "./fixtures.js";
import { golden, testPuzzleUrl, testSeedUrl } from "./testpuzzels.js";

/*
 * De gezichtjes van de potloodnotities op het bord (story #206; spec UI-NOTE, besluit V90): hoe groot ze zijn
 * en waar ze staan, op 390, 900 en 1280 pixels breed, en dat ze niets bedekken. Welke gezichtjes er staan,
 * bewijst src/ui/board-notities.test.ts.
 *
 * De tests zetten de notities in de bewaarde voortgang (UI-SAVE); noteren met de knop "Potlood" bewijst potlood-knop.spec.ts.
 */

const NOTES = ".board .notes";
/** UI-A11Y: de strook van de focusrand langs de grens van een cel. */
const FOCUS_STRIP = 4;

const cell = (page: Page, [row, col]: Cell) => page.locator(`.cell[data-row="${row}"][data-col="${col}"]`);
const card = (page: Page, name: string) => page.locator(`.person-card[data-person="${name}"]`);

type Noted = ReadonlyArray<readonly [cell: Cell, names: readonly string[]]>;
const withNotes = (notes: Noted): PlayState => ({ ...initialPlayState(), notes: new Set(notes.flatMap(([at, names]) => names.map((name) => noteKey(name, at)))) });

/** Opent een testpuzzel met deze notities in de bewaarde voortgang. `title` is de naam van een golden fixture of een testseed. */
async function openWithNotes(page: Page, title: string, notes: (puzzle: Puzzle) => Noted): Promise<Puzzle> {
  const url = title.startsWith("preview:") ? testSeedUrl(title) : testPuzzleUrl(title);
  if (!page.url().endsWith(url)) await page.goto(url);
  const parsed = parsePuzzle((await page.locator("#puzzle-data").textContent()) ?? "");
  if (!parsed.ok) throw new Error(`de puzzel van ${title} is niet in te lezen`);
  const puzzle = parsed.value;
  await page.evaluate(([key, value]) => window.localStorage.setItem(key, value), [progressKey(title), serializeProgress(puzzle, withNotes(notes(puzzle)))] as const);
  await page.reload();
  await page.evaluate(() => document.fonts.ready);
  return puzzle;
}

const freeCells = (puzzle: Puzzle): Cell[] => puzzle.roomGrid.flatMap((row, r) => row.map((_, c): Cell => [r, c])).filter((at) => !isBlocked(puzzle, at));

interface Box {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

interface NotesOnCell {
  at: string;
  faces: Array<Box & { name: string }>;
  more: (Box & { text: string; letters: Box; fontSize: number }) | null;
}

/** De gezichtjes en "+{n}" op elke cel, zoals ze op het scherm staan, en de bordjes van de kamernamen. */
async function measure(page: Page): Promise<{ cells: NotesOnCell[]; roomNames: Box[] }> {
  await showBoard(page);
  return page.locator(".board").evaluate((board) => {
    const box = ({ left, top, right, bottom }: DOMRect) => ({ left, top, right, bottom });
    const cells = [...board.querySelectorAll<HTMLElement>(".cell:has(.notes)")].map((element) => {
      const more = element.querySelector(".note-more");
      const range = document.createRange();
      if (more !== null) range.selectNodeContents(more);
      const letters = box(range.getBoundingClientRect());
      // De letters staan dichter op elkaar; na de laatste telt die (negatieve) ruimte niet mee.
      if (more !== null) letters.right -= Number.parseFloat(getComputedStyle(more).letterSpacing) || 0;
      return {
        at: `${element.dataset.row},${element.dataset.col}`,
        faces: [...element.querySelectorAll<HTMLElement>(".note:not(.note-more)")].map((face) => ({ ...box(face.getBoundingClientRect()), name: face.dataset.person ?? "" })),
        more: more === null ? null : { ...box(more.getBoundingClientRect()), text: more.textContent ?? "", letters, fontSize: Number.parseFloat(getComputedStyle(more).fontSize) },
      };
    });
    return { cells, roomNames: [...board.querySelectorAll(".room-name")].map((label) => box(label.getBoundingClientRect())) };
  });
}

const overlap = (a: Box, b: Box): boolean => Math.min(a.right, b.right) - Math.max(a.left, b.left) > 0.01 && Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > 0.01;

/** Wat er mis is met maat en plaats van de gezichtjes, als elke cel met notities er `names` heeft (UI-NOTE). */
async function noteProblems(page: Page, puzzle: Puzzle, names: readonly string[]): Promise<{ problems: string[]; measured: number }> {
  const { cells, roomNames } = await measure(page);
  const drawn = await drawnCells(page);
  const long = new Set(longNameCells(puzzle).map(String));
  const problems: string[] = [];
  for (const { at, faces, more } of cells) {
    const say = (problem: string): number => problems.push(`${names.length} op [${at}]: ${problem}`);
    const [row = 0, col = 0] = at.split(",").map(Number);
    const own = drawn[row * puzzle.size + col];
    if (own === undefined) throw new Error(`geen getekende cel [${at}]`);
    const shown = long.has(at) && names.length > 3 ? 2 : names.length;
    if (String(faces.map(({ name }) => name)) !== String(names.slice(0, shown))) say(`gezichtjes van ${faces.map(({ name }) => name)}`);
    if ((more?.text ?? "") !== (shown < names.length ? `+${names.length - shown}` : "")) say(`"${more?.text}"`);

    const all: Box[] = more === null ? faces : [...faces, more];
    const [first] = all;
    if (first === undefined) throw new Error(`geen gezichtje op [${at}]`);
    const [width, height] = [first.right - first.left, first.bottom - first.top];
    const least = names.length <= 2 ? 15 : 12;
    if (width < least || height < least) say(`${width.toFixed(1)} × ${height.toFixed(1)}`);
    all.forEach((face, index) => {
      if (Math.abs(face.right - face.left - width) > 0.1 || Math.abs(face.bottom - face.top - height) > 0.1) say("niet even groot");
      // De onderste rij eerst, van links naar rechts, hoogstens drie naast elkaar.
      const [up, along] = [Math.floor(index / 3), index % 3];
      const before = all[index - 1];
      if (along > 0 && before !== undefined && (face.left < before.right || Math.abs(face.top - before.top) > 0.1)) say(`${index + 1} staat niet rechts van ${index}`);
      if (along === 0 && Math.abs(face.left - first.left) > 0.1) say(`rij ${up + 1} begint niet links`);
      if (up === 1 && face.bottom > first.top) say(`${index + 1} staat niet op de tweede rij`);
      if (all.some((other, i) => i > index && overlap(face, other))) say(`${index + 1} overlapt een ander`);
      if (roomNames.some((label) => overlap(face, label))) say(`${index + 1} ligt over een kamernaam`);
      const corners = [[face.left, face.top], [face.right, face.top], [face.left, face.bottom], [face.right, face.bottom]] as const;
      const [tl, tr, br, bl] = own.quad;
      // De strook van de focusrand is horizontaal en verticaal gemeten vanaf de grens van de cel.
      for (const [x, y] of corners) {
        const down = (y - tl.y) / (bl.y - tl.y);
        const inside = Math.min(x - (tl.x + (bl.x - tl.x) * down), tr.x + (br.x - tr.x) * down - x, y - tl.y, bl.y - y);
        if (inside < FOCUS_STRIP - 0.05) say(`${index + 1} ligt ${inside.toFixed(2)} pixels van de grens`);
      }
    });
    // Linksonder: tegen de strook aan. De linkerkant van een cel is schuin, dus daar telt het verste punt.
    const [topLeft, , , bottomLeft] = own.quad;
    if (first.left - Math.max(topLeft.x, bottomLeft.x) > FOCUS_STRIP + 1.5 || bottomLeft.y - first.bottom > FOCUS_STRIP + 1.5) say("staat niet linksonder");
    if (more !== null) {
      if (more.fontSize < 10) say(`letters van ${more.fontSize} pixels`);
      if (more.letters.left < more.left || more.letters.right > more.right) say(`de letters (${(more.letters.right - more.letters.left).toFixed(1)}) passen niet in ${width.toFixed(1)}`);
    }
  }
  return { problems, measured: cells.length };
}

/** Het contrast van twee kleuren (WCAG). */
function contrast(a: Rgb, b: Rgb): number {
  const linear = (value: number): number => (value / 255 <= 0.04045 ? value / 255 / 12.92 : ((value / 255 + 0.055) / 1.055) ** 2.4);
  const light = ([r, g, b]: Rgb): number => 0.2126 * linear(r) + 0.7152 * linear(g) + 0.0722 * linear(b);
  const [low, high] = [light(a), light(b)].sort((x, y) => x - y) as [number, number];
  return (high + 0.05) / (low + 0.05);
}
const rgb = (hex: string): string => `rgb(${hexToRgb(hex).join(", ")})`;

/**
 * De punten waar de gezichtjes iets tekenen. Chromium tekent het bord soms één keer opnieuw, en dan verschillen er een paar losse
 * pixels langs schuine lijnen, ook als er niets verandert. Een gezichtje verschilt in allebei de vergelijkingen, zo'n pixel niet.
 */
async function drawnByNotes(page: Page): Promise<Point[]> {
  let points = await boardPoints(page);
  for (let round = 0; round < 2; round++) points = changed(points, await screenPixels(page), await without(page, NOTES, () => screenPixels(page)));
  return points;
}

/** Elke breedte draait in één project: 390, 391, 495 en 899 op de telefoon, de andere op het brede scherm. */
const PHONE_WIDTHS: readonly number[] = [390, 391, 495, 899];
function onlyInProjectOf(width: number): void {
  const project = PHONE_WIDTHS.includes(width) ? "chromium-390x844" : "chromium-1280x800";
  test.skip(test.info().project.name !== project, "deze breedte draait in het andere project");
}

// --- Op de pagina ----------------------------------------------------------------------------------------------

test("UI-NOTE: bewaarde notities van Lotte en Julia op [2, 3] van landhuis-6x6 staan er als gezichtjes, Julia links en Lotte met de rand van het slachtoffer; ze gaan uit beeld bij een plaatsing en een doorstreping en komen terug (UI-BOARD, UI-DIM, UI-CROSS)", async ({ page }) => {
  await openWithNotes(page, "landhuis-6x6", () => [[[2, 3], ["Lotte", "Julia"]]]);
  const at = cell(page, [2, 3]);
  const faces = at.locator(".note");
  await expect(at).toHaveAccessibleName("Rij 3, kolom 4, Hal, met potlood: Julia en Lotte");
  await expect(faces).toHaveCount(2);
  await expect(page.locator(".board .chip, .board .chip-badge, .board .cell.dimmed")).toHaveCount(0);
  await expect(faces.nth(0)).toHaveCSS("border-top-color", rgb(INK));
  await expect(faces.nth(1)).toHaveCSS("border-top-color", rgb(LINK));
  for (const face of await faces.all()) {
    await expect(face.locator("svg")).toBeVisible();
    // Nooit rond, zoals een pion (UI-CHIP): de hoeken zijn hooguit een kwart van de breedte.
    expect(await face.evaluate((element) => Number.parseFloat(getComputedStyle(element).borderTopLeftRadius) / element.getBoundingClientRect().width)).toBeLessThan(0.25);
  }

  await card(page, "Henk").locator(".person-select").click();
  await cell(page, [2, 5]).click();
  await expect(at).toHaveAccessibleName("Rij 3, kolom 4, Hal, met potlood: Julia en Lotte, rij of kolom bezet");
  await card(page, "Julia").locator(".person-select").click();
  await cell(page, [4, 0]).click();
  await expect(at).toHaveAccessibleName("Rij 3, kolom 4, Hal, met potlood: Lotte, rij of kolom bezet");
  await cell(page, [4, 0]).click();
  await card(page, "Julia").locator(".person-select").click();
  await expect(faces).toHaveCount(2);

  // Een klik op een gezichtje is een klik op de cel: ze wordt doorgestreept en de gezichtjes gaan uit beeld.
  const [first] = (await measure(page)).cells[0]?.faces ?? [];
  if (first === undefined) throw new Error("geen gezichtje");
  const click = (): Promise<void> => page.mouse.click((first.left + first.right) / 2, (first.top + first.bottom) / 2);
  await click();
  await expect(at).toHaveAccessibleName("Rij 3, kolom 4, Hal, rij of kolom bezet, doorgestreept");
  await expect(faces).toHaveCount(0);
  await click();
  await expect(faces).toHaveCount(2);
});

for (const width of [390, 900, 1280]) {
  test(`UI-NOTE: met één tot en met zes notities op elke vrije cel van preview:4 zijn de gezichtjes op ${width} pixels breed groot genoeg, staan ze linksonder in volgorde, en liggen ze niet over elkaar, een kamernaam of de focusstrook (UI-ROOM, UI-A11Y, UI-MOBILE)`, async ({ page }) => {
    onlyInProjectOf(width);
    await page.setViewportSize({ width, height: page.viewportSize()?.height ?? 0 });
    for (const count of [1, 2, 3, 4, 5, 6]) {
      const names = ({ persons }: Puzzle): string[] => persons.slice(0, count).map(({ name }) => name);
      const puzzle = await openWithNotes(page, "preview:4", (own) => freeCells(own).map((at) => [at, names(own)]));
      const { problems, measured } = await noteProblems(page, puzzle, names(puzzle));
      expect(problems, `${width} pixels breed`).toEqual([]);
      expect(measured).toBe(freeCells(puzzle).length);
      if (count !== 6) continue;
      // De lastige cellen zijn er: [3, 5], waar de naam op twee regels kan staan, en [0, 1], waar "Logeerkamer" over doorloopt.
      expect(longNameCells(puzzle).map(String)).toContain("3,5");
      const label = await page.locator(".room-name", { hasText: breakableRoomName("Logeerkamer") }).evaluate((element) => element.getBoundingClientRect().right);
      expect(label).toBeGreaterThan(((await drawnCells(page))[1]?.quad[0].x ?? Infinity) + 1);
      // Ook met notities is elke cel aan te klikken, over 44 bij 44 pixels (UI-VIEW).
      expect(await cellsWithoutSquare(page)).toEqual([]);
    }
  });
}

test("UI-NOTE: onder elke lange kamernaam is in de achterste rij plaats voor twee gezichtjes van 15 pixels en voor twee van 12 met \"+4\", en de letters daarvan passen, op het smalste bord, op het smalste brede bord en op het grootste (UI-ROOM, UI-A11Y)", async ({ page }) => {
  const long = ROOM_NAMES.map(({ name }) => name).filter((name) => breakableRoomName(name) !== name);
  const names = golden("landhuis-6x6").persons.map(({ name }) => name);
  for (const width of (page.viewportSize()?.width ?? 0) === 390 ? [374] : [480, 640]) {
    for (let first = 0; first < long.length; first += 6) {
      const rooms = Array.from({ length: 6 }, (_, index) => long[(first + index) % long.length] ?? "");
      const puzzle: Puzzle = {
        ...golden("landhuis-6x6"),
        rooms: [...rooms.map((name, index) => ({ id: `k${index}`, name })), { id: "rest", name: "Hal" }],
        roomGrid: Array.from({ length: 6 }, (_, row) => rooms.map((_, index) => (row === 0 ? `k${index}` : "rest"))),
        objects: [],
      };
      for (const count of [2, 3, 6]) {
        const state = withNotes(rooms.map((_, col) => [[0, col], names.slice(0, count)]));
        await showOwnPage(page, `body{margin:0;padding:8px}${BOARD_CSS}\n${CHIP_CSS}\n.board-frame{width:${width}px;margin:0}`, renderBoard(puzzle, state));
        const { problems, measured } = await noteProblems(page, puzzle, names.slice(0, count));
        expect(problems, `bord van ${width} pixels, ${rooms}`).toEqual([]);
        expect(measured).toBe(6);
      }
    }
  }
});

test('UI-NOTE: "+4" heeft een contrast van minstens 4,5 : 1 met zijn vlak, en dat vlak is op het scherm te zien (UI-A11Y)', async ({ page }) => {
  await openWithNotes(page, "preview:4", ({ persons }) => [[[3, 5], persons.map(({ name }) => name)]]);
  const more = page.locator(`${NOTES} .note-more`);
  await expect(more).toHaveText("+4");
  await expect(more).toHaveCSS("color", rgb(INK));
  await expect(more).toHaveCSS("background-color", rgb(CARD));
  expect(contrast(hexToRgb(INK), hexToRgb(CARD))).toBeGreaterThan(4.5);
  await expect(cell(page, [3, 5])).toHaveAccessibleName(/, met potlood: (\w+, ){4}\w+ en \w+$/);
  const [found] = (await measure(page)).cells;
  if (found?.more == null) throw new Error("geen +4");
  const { left, right, top, bottom } = found.more;
  const pixels = await screenPixels(page);
  const inside: Rgb[] = [];
  for (let y = Math.ceil(top) + 2; y < bottom - 2; y++) for (let x = Math.ceil(left) + 1; x < right - 1; x++) inside.push(pixels({ x: x + 0.5, y: y + 0.5 }));
  expect(inside.filter((color) => colorDistance(color, hexToRgb(CARD)) < 10).length).toBeGreaterThan(inside.length * 0.3);
  expect(inside.some((color) => contrast(color, hexToRgb(CARD)) >= 4.5)).toBe(true);
});

// --- Wat eronder en erboven ligt -----------------------------------------------------------------------------------

test("UI-NOTE: zes gezichtjes op een gemarkeerde cel laten de markering langs alle zijden vrij, en met de focus de hele focusrand; ze tekenen niets buiten hun cel en niets over een kamernaam (UI-MARK, UI-A11Y)", async ({ page }) => {
  await openWithNotes(page, "feest-6x6", (puzzle) => freeCells(puzzle).map((at) => [at, puzzle.persons.map(({ name }) => name)]));
  const hint = page.getByRole("button", { name: "Geef een hint", exact: true });
  await hint.click();
  await hint.click();
  await expect(page.locator(".board .cell.marked")).toHaveCount(2);
  await expect(cell(page, [0, 1])).toHaveAccessibleName(/, met potlood: .*, hier kan Femke nog staan$/);
  for (const focus of [false, true]) {
    if (focus) {
      await cell(page, [0, 0]).focus();
      await page.keyboard.press("ArrowRight");
      await expect(cell(page, [0, 1])).toBeFocused();
      expect(await hasFocusRing(page, [0, 1])).toBe(true);
    }
    await page.mouse.move(0, 0);
    const cells = await drawnCells(page);
    const { roomNames } = await measure(page);
    const drawn = await drawnByNotes(page);
    expect(drawn.length).toBeGreaterThan(5000);
    // Alles wat door de gezichtjes verandert, ligt binnen een cel en buiten de strook van markering en focusrand. Een pixel op
    // de rand van een gezichtje telt voor een deel mee.
    expect(drawn.filter((point) => Math.max(...cells.map((at) => depth(at, point))) < FOCUS_STRIP - 0.5)).toEqual([]);
    expect(drawn.filter(({ x, y }) => roomNames.some(({ left, right, top, bottom }) => x > left + 0.5 && x < right - 0.5 && y > top + 0.5 && y < bottom - 0.5))).toEqual([]);
  }
});

test("UI-DIM: een gezichtje op een gedimde cel met een meubel is even goed te zien als op een cel die niet gedimd is: elke pixel is gelijk (UI-NOTE, UI-ICON)", async ({ page }) => {
  // [1, 1] is de bank; Sophie op [5, 1] dimt haar kolom.
  await openWithNotes(page, "landhuis-6x6", () => [[[1, 1], ["Henk", "Julia", "Lotte", "Lucas"]]]);
  const read = async (): Promise<Rgb[]> => {
    await page.mouse.move(0, 0);
    const [found] = (await measure(page)).cells;
    const pixels = await screenPixels(page);
    return (found?.faces ?? []).flatMap(({ left, right, top, bottom }) => {
      const colors: Rgb[] = [];
      // Zonder de buitenste pixels: in de ronde hoeken is de vloer te zien.
      for (let y = Math.ceil(top) + 1; y < bottom - 2; y++) for (let x = Math.ceil(left) + 1; x < right - 2; x++) colors.push(pixels({ x: x + 0.5, y: y + 0.5 }));
      return colors;
    });
  };
  const plain = await read();
  await card(page, "Sophie").locator(".person-select").click();
  await cell(page, [5, 1]).click();
  await expect(cell(page, [1, 1])).toHaveAccessibleName("Rij 2, kolom 2, Woonkamer, bank, met potlood: Henk, Julia, Lotte en Lucas, rij of kolom bezet");
  const dimmed = await read();
  expect(plain.length).toBeGreaterThan(400);
  expect(dimmed.filter((color, index) => colorDistance(color, plain[index] ?? [0, 0, 0]) > 4)).toEqual([]);
  expect(dimmed.length).toBe(plain.length);
  // De tekening is er echt: de achtergrondkleuren van de vier portretten zijn te zien.
  const faces = cell(page, [1, 1]).locator(".face rect");
  const backgrounds = await faces.evaluateAll((all) => all.map((rect) => rect.getAttribute("fill") ?? ""));
  expect(new Set(backgrounds).size).toBe(4);
  for (const background of backgrounds) expect(plain.some((color) => colorDistance(color, hexToRgb(background)) < 6), background).toBe(true);
});

// --- Aanvulling van de tester ---------------------------------------------------------------------------------------

test("UI-NOTE: de strook van de focusrand die de gezichtjes vrijlaten is zo dik als de focusrand zelf (UI-A11Y)", async ({ page }) => {
  await openWithNotes(page, "preview:4", (own) => freeCells(own).map((at) => [at, own.persons.map(({ name }) => name)]));
  // De strook is wat de focusrand echt is: de binnenrand van het kader van een cel met de focus.
  await cell(page, [3, 2]).focus();
  await page.keyboard.press("ArrowRight");
  const clip = await page.locator(".cell:focus-visible").evaluate((element) => getComputedStyle(element, "::after").clipPath);
  expect(/calc\(0% \+ (\d+(?:\.\d+)?)px\) (\d+(?:\.\d+)?)px/.exec(clip)?.slice(1).map(Number), clip).toEqual([FOCUS_STRIP, FOCUS_STRIP]);
});

// 391 en 495 zijn de smalste borden van de smalle camera, 496 het smalste bord van de brede (480 pixels), 899 het breedste bord boven elkaar,
// 900 het eerste met het dossier ernaast en 1007 en 1008 het breedste bord van de smalle camera en het eerste van de brede.
for (const width of [391, 495, 899, 496, 1007, 1008]) {
  test(`UI-NOTE: op ${width} pixels breed, waar de camera van het bord of de indeling omslaat, zijn de gezichtjes groot genoeg, staan ze op hun plaats en is elke cel aan te klikken (UI-A11Y, UI-MOBILE, UI-VIEW)`, async ({ page }) => {
    onlyInProjectOf(width);
    await page.setViewportSize({ width, height: page.viewportSize()?.height ?? 0 });
    for (const count of [2, 3, 6]) {
      const names = ({ persons }: Puzzle): string[] => persons.slice(0, count).map(({ name }) => name);
      const puzzle = await openWithNotes(page, "preview:4", (own) => freeCells(own).map((at) => [at, names(own)]));
      const { problems, measured } = await noteProblems(page, puzzle, names(puzzle));
      expect(problems, `${width} pixels breed, ${count} notities`).toEqual([]);
      expect(measured).toBe(freeCells(puzzle).length);
      if (count === 6) expect(await cellsWithoutSquare(page), `${width} pixels breed`).toEqual([]);
    }
  });
}

test("UI-NOTE: ook op de puzzels van de dag, de makkelijke op de startpagina en de gemiddelde op gemiddeld/, staan bewaarde notities als gezichtjes van de goede maat, met de rand van het slachtoffer, en blijven ze na herladen staan (UI-DAILY, UI-SAVE, UI-PORTRAIT)", async ({ page }) => {
  for (const url of ["/", "/gemiddeld/"]) {
    await page.goto(url);
    const data = JSON.parse((await page.locator("#daily-puzzles").textContent()) ?? "{}") as Record<string, unknown>;
    const [date = ""] = Object.keys(data);
    const parsed = parsePuzzle(JSON.stringify(data[date]));
    if (!parsed.ok) throw new Error(`de puzzel van ${date} op ${url} is niet in te lezen`);
    const puzzle = parsed.value;
    const names = puzzle.persons.map(({ name }) => name);
    const victim = puzzle.persons.find(({ role }) => role === "victim")?.name ?? "";
    // De klok van de pagina staat op die datum: zo toont ze deze puzzel.
    await page.clock.setFixedTime(new Date(`${date}T11:00:00Z`));
    const key = dailyProgressKey(dailyTitle(date), puzzle.difficulty);
    await page.evaluate(([storageKey, value]) => window.localStorage.setItem(storageKey, value), [key, serializeProgress(puzzle, withNotes(freeCells(puzzle).map((at) => [at, names])))] as const);
    for (const round of ["geladen", "herladen"]) {
      await page.reload();
      await page.evaluate(() => document.fonts.ready);
      await expect(page.getByRole("heading", { level: 1 })).toHaveText(dailyTitle(date));
      const { problems, measured } = await noteProblems(page, puzzle, names);
      expect(problems, `${url}, ${round}`).toEqual([]);
      expect(measured, `${url}, ${round}`).toBe(freeCells(puzzle).length);
    }
    // Alleen het gezichtje van het slachtoffer heeft de rand van het slachtoffer.
    const borders = await page.locator(".board .note:not(.note-more)").evaluateAll((faces) => faces.map((face) => [face.getAttribute("data-person"), getComputedStyle(face).borderTopColor]));
    const long = new Set(longNameCells(puzzle).map(String));
    expect(borders.length).toBe(freeCells(puzzle).reduce((sum, at) => sum + (long.has(String(at)) ? 2 : names.length), 0));
    for (const [name, color] of borders) expect(color, `${url}, ${name}`).toBe(name === victim ? rgb(LINK) : rgb(INK));
    // En ze verraden niets: de tekening van een gezichtje is die van de naam, in elke cel gelijk.
    const drawings = await page.locator(".board .note:not(.note-more)").evaluateAll((faces) => faces.map((face) => `${face.getAttribute("data-person")}|${face.querySelector("svg")?.outerHTML ?? ""}`));
    expect(new Set(drawings).size, url).toBe(names.length);
  }
});
