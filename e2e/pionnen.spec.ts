import { parsePuzzle, type Cell, type Puzzle } from "../src/model/puzzle.js";
import { ROOM_NAMES } from "../src/model/names.js";
import { BOARD_CSS } from "../src/ui/board-css.js";
import { renderBoard } from "../src/ui/board.js";
import { CHIP_CSS } from "../src/ui/chip-css.js";
import { initialPlayState } from "../src/ui/play-state.js";
import { breakableRoomName } from "../src/ui/room-name.js";
import { LINK } from "../src/ui/style.js";
import { boardPoints, changed, colorDistance, depth, drawnCells, hexToRgb, screenPixels, showBoard, without, type Pixels, type Point, type Rgb } from "./bord.js";
import { showOwnPage } from "./eigen-pagina.js";
import { expect, test, type Page } from "./fixtures.js";
import { GOLDEN_NAMES, golden, openTestPuzzle, testPuzzleUrl, testSeedUrl } from "./testpuzzels.js";

/*
 * De pionnen op het bord (story #174; spec UI-CHIP, UI-PORTRAIT, UI-ROOM, UI-A11Y, besluit V88): een
 * rond schijfje met het portret van de persoon en een badge met letters. Plaatsen, oppakken en
 * verdringen zelf staan in kiezen-plaatsen.spec.ts.
 *
 * Een bord met namen die geen testpuzzel heeft, zet de test zelf in een lege pagina, met de stijl en
 * de letters van de site (`showOwnBoard`).
 */

const SHOW_SOLUTION = "Toon oplossing (alleen preview)";
const PAWN = ".board .chip";

const cell = (page: Page, [row, col]: Cell) => page.locator(`.cell[data-row="${row}"][data-col="${col}"]`);
const card = (page: Page, name: string) => page.locator(`.person-card[data-person="${name}"]`);

async function place(page: Page, name: string, at: Cell): Promise<void> {
  await card(page, name).locator(".person-select").click();
  await cell(page, at).click();
}

/** Zet een bord dat geen testpuzzel is in een lege pagina, met de persoon van elke naam op zijn cel. */
async function showOwnBoard(page: Page, puzzle: Puzzle, placements: ReadonlyArray<readonly [name: string, cell: Cell]>): Promise<void> {
  await showOwnPage(page, `${BOARD_CSS}\n${CHIP_CSS}`, renderBoard(puzzle, { ...initialPlayState(), placements: new Map(placements) }));
  await showBoard(page);
}

/** De personen van een eigen bord, het slachtoffer eerst. */
const persons = (names: readonly string[]): Puzzle["persons"] =>
  names.map((name, index) => ({ name, gender: ["Marieke", "Maud", "Lotte", "Eva"].includes(name) ? "v" : "m", role: index === 0 ? "victim" : "suspect", clues: [] }));

interface Box {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

/** Wat er van een pion op het scherm staat: zijn schijfje, zijn badge en de letters daarin. */
interface Pawn {
  name: string;
  letters: string;
  disc: Box;
  badge: Box;
  /** De letters zelf, zonder de ruimte erboven en eronder: een hoofdletter is 0,73 keer de lettergrootte hoog. */
  text: Box;
  fontSize: number;
}

async function pawns(page: Page): Promise<Pawn[]> {
  await showBoard(page);
  return page.locator(PAWN).evaluateAll((chips) =>
    chips.map((chip) => {
      const badge = chip.querySelector(".chip-badge");
      if (badge === null) throw new Error("een pion zonder badge");
      const range = document.createRange();
      range.selectNodeContents(badge);
      const box = ({ left, top, right, bottom }: DOMRect) => ({ left, top, right, bottom });
      const fontSize = Number.parseFloat(getComputedStyle(badge).fontSize);
      const text = box(range.getBoundingClientRect());
      const middle = (text.top + text.bottom) / 2;
      return {
        name: chip.getAttribute("aria-label") ?? "",
        letters: badge.textContent ?? "",
        disc: box(chip.getBoundingClientRect()),
        badge: box(badge.getBoundingClientRect()),
        text: { ...text, top: middle - 0.365 * fontSize, bottom: middle + 0.365 * fontSize },
        fontSize,
      };
    }),
  );
}

const inBox = ({ left, top, right, bottom }: Box, { x, y }: Point, edge = 0): boolean => x > left + edge && x < right - edge && y > top + edge && y < bottom - edge;

/** Het contrast van twee kleuren (WCAG). */
function contrast(a: Rgb, b: Rgb): number {
  const linear = (value: number): number => (value / 255 <= 0.04045 ? value / 255 / 12.92 : ((value / 255 + 0.055) / 1.055) ** 2.4);
  const light = ([r, g, b]: Rgb): number => 0.2126 * linear(r) + 0.7152 * linear(g) + 0.0722 * linear(b);
  const [low, high] = [light(a), light(b)].sort((x, y) => x - y) as [number, number];
  return (high + 0.05) / (low + 0.05);
}

// --- Een persoon plaatsen ------------------------------------------------------------------------------

test('UI-CHIP: zet de speler Femke op [1, 1] in feest-6x6, dan staat daar een pion met hetzelfde gezicht als op haar kaart en de badge "F"; de pion heet "Femke" en de cel noemt nog steeds de kruk en Femke (UI-PORTRAIT, UI-PLACE, UI-BOARD)', async ({ page }) => {
  await openTestPuzzle(page, "feest-6x6");
  await place(page, "Femke", [1, 1]);
  const pawn = cell(page, [1, 1]).locator(".chip");
  await expect(page.locator(PAWN)).toHaveCount(1);
  await expect(pawn).toHaveText("F");
  await expect(pawn).toHaveAccessibleName("Femke");
  await expect(page.getByRole("img", { name: "Femke", exact: true })).toHaveCount(1);
  await expect(cell(page, [1, 1])).toHaveAccessibleName("Rij 2, kolom 2, Bar, kruk, Femke");
  const face = pawn.locator("svg");
  await expect(face).toHaveCount(1);
  await expect(face).toBeVisible();
  expect(await face.evaluate((svg) => svg.outerHTML)).toBe(await card(page, "Femke").locator(".person-select svg").evaluate((svg) => svg.outerHTML));
  // De pion is geen eigen tabstop: het bord blijft er één (UI-KEYS).
  await expect(page.locator(".board [tabindex='0']")).toHaveCount(1);
  await expect(pawn.locator("[tabindex], a, button, [focusable]")).toHaveCount(0);
});

for (const name of [...GOLDEN_NAMES, "preview:9"]) {
  test(`UI-PORTRAIT: na "Toon oplossing" heeft elke persoon van ${name} op het bord precies het gezicht van zijn kaart, ook na herladen; en elk id staat er hoogstens één keer (ALG)`, async ({ page }) => {
    await page.goto(name.startsWith("preview") ? testSeedUrl(name) : testPuzzleUrl(name));
    await page.getByRole("button", { name: SHOW_SOLUTION, exact: true }).click();
    const cards = await page.locator(".person-card").count();
    for (const when of ["na het plaatsen", "na herladen"]) {
      await expect(page.locator(PAWN), when).toHaveCount(cards);
      const faces = await page.locator(PAWN).evaluateAll((chips) =>
        chips.map((chip) => {
          const name = chip.getAttribute("aria-label") ?? "";
          const onCard = document.querySelector(`.person-card[data-person="${name}"] .person-select svg`);
          return { name, same: onCard !== null && chip.querySelector("svg")?.outerHTML === onCard.outerHTML };
        }),
      );
      expect(faces.filter(({ same }) => !same), when).toEqual([]);
      const ids = await page.locator("[id]").evaluateAll((elements) => elements.map(({ id }) => id));
      expect(ids.length, when).toBeGreaterThan(0);
      expect(new Set(ids).size, when).toBe(ids.length);
      await page.reload();
    }
  });
}

test('UI-PLACE: zet de speler Koen op [1, 1], waar Femke staat, dan staat daar één pion, die van Koen, en is Femke "Nog niet geplaatst" (R-PLACE-3, UI-CHIP)', async ({ page }) => {
  await openTestPuzzle(page, "feest-6x6");
  await place(page, "Femke", [1, 1]);
  await place(page, "Koen", [1, 1]);
  await expect(page.locator(PAWN)).toHaveCount(1);
  await expect(cell(page, [1, 1]).locator(".chip")).toHaveAccessibleName("Koen");
  await expect(cell(page, [1, 1]).locator(".chip")).toHaveText("K");
  expect(await cell(page, [1, 1]).locator(".chip svg").evaluate((svg) => svg.outerHTML)).toBe(await card(page, "Koen").locator(".person-select svg").evaluate((svg) => svg.outerHTML));
  await expect(card(page, "Femke").locator(".person-status")).toHaveText("Nog niet geplaatst");
});

// --- Een pion blijft in zijn cel -------------------------------------------------------------------------

for (const name of ["feest-6x6", "villa-6x6", "preview:9"]) {
  test(`UI-CHIP: na "Toon oplossing" op ${name} steekt geen pion, met zijn badge en schaduw, buiten zijn cel of over een muur, en een klik op zijn gezicht pakt hem op (UI-VIEW, UI-WALL)`, async ({ page }) => {
    await page.goto(name.startsWith("preview") ? testSeedUrl(name) : testPuzzleUrl(name));
    await page.evaluate(() => document.fonts.ready);
    await page.getByRole("button", { name: SHOW_SOLUTION, exact: true }).click();
    await expect(page.locator(PAWN)).toHaveCount(6);
    const cells = await drawnCells(page);
    const points = await boardPoints(page);
    const shown = await screenPixels(page);
    const hidden = await without(page, PAWN, () => screenPixels(page));
    const occupied = cells.filter((at) => /, [A-Z][a-z]+(, rij of kolom bezet)?$/.test(at.name));
    const all = await pawns(page);
    const problems: string[] = [];

    const drawn = changed(points, shown, hidden);
    for (const point of drawn) if (!all.some(({ name: who }) => occupied.some((at) => at.name.includes(`, ${who}`) && depth(at, point) >= 0))) problems.push(`(${point.x}, ${point.y}) buiten een cel met een pion`);
    // De muren zijn op dezelfde plekken te zien als zonder pionnen.
    const ink = hexToRgb("#2B2622");
    const nearEdge = drawn.filter((point) => cells.some((at) => Math.abs(depth(at, point)) < 3) && colorDistance(hidden(point), ink) < 10);
    for (const { x, y } of nearEdge) if (colorDistance(shown({ x, y }), ink) > 40) problems.push(`(${x}, ${y}) bedekt een muur`);

    for (const { name: who, disc, badge } of all) {
      const at = occupied.find((candidate) => candidate.name.includes(`, ${who}`));
      if (at === undefined) throw new Error(`geen cel voor ${who}`);
      for (const [x, y] of [
        [(disc.left + disc.right) / 2, disc.top], [disc.left, (disc.top + disc.bottom) / 2], [disc.right, (disc.top + disc.bottom) / 2], [(disc.left + disc.right) / 2, disc.bottom],
        [badge.right, (badge.top + badge.bottom) / 2], [badge.left, (badge.top + badge.bottom) / 2], [(badge.left + badge.right) / 2, badge.bottom],
      ] as const) if (depth(at, { x, y }) < 0) problems.push(`${who}: (${x.toFixed(1)}, ${y.toFixed(1)}) ligt buiten zijn cel`);
      // Er is van elke pion genoeg te zien: de meting hierboven gaat ergens over.
      if (drawn.filter((point) => depth(at, point) >= 0).length < 150) problems.push(`${who}: er is bijna geen pion te zien`);
    }
    expect(problems).toEqual([]);

    for (const { name: who, disc } of all) {
      await showBoard(page);
      const board = await page.locator(PAWN).and(page.getByRole("img", { name: who, exact: true })).boundingBox();
      if (board === null) throw new Error(`geen pion van ${who}`);
      await page.mouse.click(board.x + (disc.right - disc.left) * 0.4, board.y + (disc.bottom - disc.top) * 0.45);
      await expect(card(page, who).locator(".person-status")).toHaveText("Nog niet geplaatst");
      await expect(card(page, who).locator(".person-select")).toHaveAttribute("aria-pressed", "true");
      await card(page, who).locator(".person-select").click();
    }
  });
}

test("UI-CHIP: het schijfje is rond en staat rechtop, en is groot genoeg om het gezicht te zien: in een cel zonder kamernaam minstens 70% van de hoogte van de cel", async ({ page }) => {
  await openTestPuzzle(page, "feest-6x6");
  await page.getByRole("button", { name: SHOW_SOLUTION, exact: true }).click();
  const cells = await drawnCells(page);
  let measured = 0;
  for (const { name, disc } of await pawns(page)) {
    const [width, height] = [disc.right - disc.left, disc.bottom - disc.top];
    expect(Math.abs(width - height), name).toBeLessThan(0.5);
    const at = cells.find((candidate) => candidate.name.includes(`, ${name}`));
    if (at === undefined) throw new Error(`geen cel voor ${name}`);
    if (["Koen"].includes(name)) continue;
    measured++;
    expect(height / (at.quad[3].y - at.quad[0].y), name).toBeGreaterThan(0.7);
  }
  expect(measured).toBe(5);
  for (const chip of await page.locator(PAWN).all()) {
    expect(await chip.evaluate((element) => getComputedStyle(element).borderTopLeftRadius)).toMatch(/^50%$/);
    expect(await chip.locator("svg").evaluate((svg) => getComputedStyle(svg.parentElement as Element).borderTopLeftRadius)).toMatch(/^50%$/);
  }
});

// --- De badge is altijd te lezen --------------------------------------------------------------------------

/** De kamernamen die op een smal bord over twee regels lopen: de lastigste boven een pion. */
const LONG_NAMES = ROOM_NAMES.map((room) => room.name).filter((name) => breakableRoomName(name) !== name);
const LOOKALIKES = ["Marieke", "Maud", "Milan", "Wouter", "Lotte", "Lucas"];

/** Zes kamers van één cel naast elkaar op `row`, met daaromheen één grote kamer: elke pion op die rij staat onder een kamernaam. */
function namedCells(row: number, rooms: readonly string[]): Puzzle {
  return {
    ...golden("feest-6x6"),
    persons: persons(LOOKALIKES),
    rooms: [...rooms.map((name, index) => ({ id: `k${index}`, name })), { id: "rest", name: "Zaal" }],
    roomGrid: Array.from({ length: 6 }, (_, r) => rooms.map((_, index) => (r === row ? `k${index}` : "rest"))),
    objects: [],
  };
}

/** Wat er mis is met de badge van elke pion: te klein, afgekapt, bedekt, buiten zijn cel of te weinig contrast. */
async function badgeProblems(page: Page): Promise<string[]> {
  const problems: string[] = [];
  const all = await pawns(page);
  const cells = await drawnCells(page);
  const pixels = await screenPixels(page);
  const bare = await without(page, ".room-names", () => screenPixels(page));
  for (const { name, letters, badge, text, fontSize } of all) {
    const at = cells.find((candidate) => candidate.name.includes(`, ${name}`));
    if (at === undefined) throw new Error(`geen cel voor ${name}`);
    const where = `${at.name}, "${letters}"`;
    if (fontSize < 10) problems.push(`${where}: ${fontSize} pixels`);
    if (text.left < badge.left + 1 || text.right > badge.right - 1 || text.top < badge.top + 0.5 || text.bottom > badge.bottom - 0.5) problems.push(`${where}: de letters passen niet in de badge`);
    for (const [x, y] of [[text.left, text.top], [text.right, text.top], [text.left, text.bottom], [text.right, text.bottom]] as const) if (depth(at, { x, y }) < 2) problems.push(`${where}: de letters steken uit de cel`);
    const inside: Point[] = [];
    for (let y = Math.ceil(text.top); y < text.bottom; y++) for (let x = Math.ceil(text.left); x < text.right; x++) inside.push({ x: x + 0.5, y: y + 0.5 });
    if (changed(inside, pixels, bare).length > 0) problems.push(`${where}: de kamernaam bedekt de letters`);
    // De lichtste pixel van de letters tegen de kleur van de badge.
    const colors = await page.locator(PAWN).and(page.getByRole("img", { name, exact: true })).locator(".chip-badge").evaluate((element) => {
      const { color, backgroundColor } = getComputedStyle(element);
      return [color, backgroundColor].map((value) => (value.match(/[\d.]+/g) ?? []).map(Number));
    });
    const [ink, back] = colors as [Rgb, Rgb];
    if (ink.length !== 3 || back.length !== 3) problems.push(`${where}: doorschijnend`);
    if (contrast(ink, back) < 4.5) problems.push(`${where}: contrast ${contrast(ink, back).toFixed(1)}`);
    // Dat zijn ook de kleuren op het scherm: de kleur van de badge direct boven de letters, en letters ertussen.
    const above = inside.filter(({ y }) => y < text.top + 1).map(({ x }) => ({ x, y: text.top - 1.2 }));
    if (above.filter((point) => colorDistance(pixels(point), back) < 40).length < above.length * 0.7) problems.push(`${where}: de kleur van de badge is niet te zien`);
    if (!inside.some((point) => contrast(pixels(point), back) >= 4.5)) problems.push(`${where}: de letters zijn niet te zien`);
  }
  if (all.length === 0) problems.push("geen pion gemeten");
  return problems;
}

test('UI-CHIP: op het bord tonen de badges van Marieke, Maud en Milan "Mar", "Mau" en "Mi", volledig leesbaar en met letters van minstens 10 pixels (UI-A11Y)', async ({ page }) => {
  await showOwnBoard(page, { ...golden("feest-6x6"), persons: persons(LOOKALIKES) }, [["Marieke", [0, 1]], ["Maud", [1, 2]], ["Milan", [2, 5]], ["Wouter", [3, 0]], ["Lotte", [4, 4]], ["Lucas", [5, 3]]]);
  expect((await pawns(page)).map(({ name, letters }) => [name, letters])).toEqual([["Marieke", "Mar"], ["Maud", "Mau"], ["Milan", "Mi"], ["Wouter", "W"], ["Lotte", "Lo"], ["Lucas", "Lu"]]);
  expect(await badgeProblems(page)).toEqual([]);
});

test("UI-CHIP: onder een kamernaam op twee regels is de badge vrij en staat ook het gezicht er nog, in de achterste, middelste en voorste rij en met drie letters (UI-ROOM)", async ({ page }) => {
  for (const row of [0, 2, 5]) {
    for (const first of [0, 6]) {
      const rooms = Array.from({ length: 6 }, (_, index) => LONG_NAMES[(first + index) % LONG_NAMES.length] ?? "");
      await showOwnBoard(page, namedCells(row, rooms), LOOKALIKES.map((name, index) => [name, [row, index]]));
      expect(await badgeProblems(page), `rij ${row + 1}`).toEqual([]);
      const labels = await page.locator(".room-name").evaluateAll((all) => all.map((label) => label.getBoundingClientRect().toJSON() as Box));
      for (const { name, disc } of await pawns(page)) {
        // Ogen en mond staan tussen 40% en 65% van de hoogte van het portret.
        const eyes = { x: (disc.left + disc.right) / 2, y: disc.top + (disc.bottom - disc.top) * 0.35 };
        expect(labels.filter((label) => inBox(label, eyes)), `${name}, rij ${row + 1}: de kamernaam bedekt het gezicht`).toEqual([]);
        expect(disc.right - disc.left, name).toBeGreaterThanOrEqual(16);
      }
    }
  }
});

test('UI-ROOM: staat Koen op [0, 3] van feest-6x6, de cel met de naam "Keuken", dan is die naam volledig te lezen en is zijn badge niet bedekt (UI-CHIP)', async ({ page }) => {
  await openTestPuzzle(page, "feest-6x6");
  await page.evaluate(() => document.fonts.ready);
  const label = page.locator(".room-name", { hasText: "Keuken" });
  const box = await label.evaluate((element) => element.getBoundingClientRect().toJSON() as Box);
  const points: Point[] = [];
  await showBoard(page);
  const read = async (): Promise<Rgb[]> => {
    await showBoard(page);
    await page.mouse.move(0, 0);
    const now = await label.evaluate((element) => element.getBoundingClientRect().toJSON() as Box);
    const pixels: Pixels = await screenPixels(page);
    points.length = 0;
    for (let y = Math.ceil(now.top); y < now.bottom - 1; y++) for (let x = Math.ceil(now.left); x < now.right - 3; x++) points.push({ x: x + 0.5, y: y + 0.5 });
    return points.map(pixels);
  };
  const empty = await read();
  await place(page, "Koen", [0, 3]);
  await expect(cell(page, [0, 3])).toHaveAccessibleName("Rij 1, kolom 4, Keuken, Koen");
  const placed = await read();
  expect(placed).toEqual(empty);
  expect(box.right - box.left).toBeGreaterThan(20);
  expect(await badgeProblems(page)).toEqual([]);
});

test("UI-DIM: op een gedimde cel is een pion niet doorschijnend: elke pixel is gelijk aan die op een cel die niet gedimd is (UI-CHIP, UI-A11Y)", async ({ page }) => {
  await openTestPuzzle(page, "feest-6x6");
  await page.evaluate(() => document.fonts.ready);
  await place(page, "Ruben", [4, 4]);
  await page.mouse.move(0, 0);
  const read = async (): Promise<Rgb[]> => {
    const [pawn] = (await pawns(page)).filter(({ name }) => name === "Ruben");
    if (pawn === undefined) throw new Error("geen pion van Ruben");
    const pixels = await screenPixels(page);
    const { disc } = pawn;
    const [middleX, middleY, radius] = [(disc.left + disc.right) / 2, (disc.top + disc.bottom) / 2, (disc.right - disc.left) / 2 - 1.5];
    const found: Rgb[] = [];
    for (let y = Math.ceil(disc.top); y < disc.bottom; y++) for (let x = Math.ceil(disc.left); x < disc.right; x++) if (Math.hypot(x + 0.5 - middleX, y + 0.5 - middleY) < radius) found.push(pixels({ x: x + 0.5, y: y + 0.5 }));
    return found;
  };
  const plain = await read();
  await place(page, "Koen", [4, 1]);
  await page.mouse.move(0, 0);
  await expect(cell(page, [4, 4])).toHaveAccessibleName(/Ruben, rij of kolom bezet$/);
  const dimmed = await read();
  expect(plain.length).toBeGreaterThan(500);
  expect(dimmed.length).toBe(plain.length);
  expect(dimmed.filter((color, index) => colorDistance(color, plain[index] ?? [0, 0, 0]) > 4)).toEqual([]);
  // Een pion die maar een beetje doorschijnt, valt in de pixels nauwelijks op.
  const pawn = cell(page, [4, 4]).locator(".chip");
  for (const part of [pawn, pawn.locator(".chip-face"), pawn.locator("svg"), pawn.locator(".chip-badge")]) await expect(part).toHaveCSS("opacity", "1");
  expect(await badgeProblems(page)).toEqual([]);
});

// --- Het slachtoffer ------------------------------------------------------------------------------------

test("UI-CHIP: alleen de pion van Eva, het slachtoffer, heeft de kleur van het slachtoffer in rand en badge, dezelfde als de lijst om haar portret in het dossier (UI-PORTRAIT, UI-A11Y)", async ({ page }) => {
  await openTestPuzzle(page, "feest-6x6");
  await page.getByRole("button", { name: SHOW_SOLUTION, exact: true }).click();
  await expect(page.locator(PAWN)).toHaveCount(6);
  const rgb = (hex: string): string => `rgb(${hexToRgb(hex).join(", ")})`;
  await expect(card(page, "Eva").locator(".portrait-frame")).toHaveCSS("border-top-color", rgb(LINK));
  const pixels = await (async () => { await showBoard(page); return screenPixels(page); })();
  for (const { name, disc } of await pawns(page)) {
    const color = name === "Eva" ? LINK : "#2B2622";
    const pawn = page.locator(PAWN).and(page.getByRole("img", { name, exact: true }));
    await expect(pawn, name).toHaveCSS("background-color", rgb(color));
    await expect(pawn.locator(".chip-badge"), name).toHaveCSS("background-color", rgb(color));
    // De rand zelf, op het scherm: ergens in de buitenste pixels links van het schijfje. Hij is ongeveer twee pixels
    // breed en ligt niet precies op een pixel.
    const edge = [0.5, 1, 1.5, 2].map((inset) => pixels({ x: disc.left + inset, y: (disc.top + disc.bottom) / 2 }));
    expect(edge.some((found) => colorDistance(found, hexToRgb(color)) < 60), `${name}: ${JSON.stringify(edge)}`).toBe(true);
  }
});

// --- Eigen borden: de personen van de puzzel op de pagina -------------------------------------------------

test("UI-PORTRAIT: staat er maar één persoon op het bord, dan heeft hij het gezicht dat hoort bij alle personen van de puzzel (preview:9)", async ({ page }) => {
  await page.goto(testSeedUrl("preview:9"));
  const parsed = parsePuzzle((await page.locator("#puzzle-data").textContent()) ?? "");
  if (!parsed.ok) throw new Error("de puzzel van preview:9 is niet in te lezen");
  for (const { name } of parsed.value.persons) {
    const free = page.getByRole("button", { name: /^Rij \d+, kolom \d+, (?!.*hier kan niemand staan)/ }).first();
    await card(page, name).locator(".person-select").click();
    await free.click();
    await expect(page.locator(PAWN)).toHaveCount(1);
    expect(await page.locator(`${PAWN} svg`).evaluate((svg) => svg.outerHTML), name).toBe(await card(page, name).locator(".person-select svg").evaluate((svg) => svg.outerHTML));
  }
});
