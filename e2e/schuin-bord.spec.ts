import { ROOM_NAMES } from "../src/model/names.js";
import type { Puzzle } from "../src/model/puzzle.js";
import { FOCUS_COLOR } from "../src/ui/board-css.js";
import { renderBoard } from "../src/ui/board.js";
import { initialPlayState } from "../src/ui/play-state.js";
import { breakableRoomName } from "../src/ui/room-name.js";
import { CARD, WIDE_LAYOUT_MIN_WIDTH_PX } from "../src/ui/style.js";
import { type Point, type Rgb, cellsWithoutSquare, changed, checkClickAreas, colorDistance, drawnCell, hasFocusRing, hexToRgb, pointIn, screenPixels, showBoard, without } from "./bord.js";
import { expect, test, type Page } from "./fixtures.js";
import { GOLDEN_NAMES, golden, openTestPuzzle, testSeedUrl } from "./testpuzzels.js";

/*
 * Het schuine bord (story #172; spec UI-VIEW, besluit V88): de speler klikt wat hij ziet, elke cel is
 * groot genoeg, en focusrand, kamernaam en kruis volgen de schuine cel. Deze tests meten het
 * klikvlak, de tekening en de pixels in de browser (bord.ts). Kleuren, muren, nummers en meubels staan
 * in plattegrond.spec.ts; het rekenmodel zelf heeft src/ui/board-projection*.test.ts.
 */

/** De knop van cel `[row, col]`. */
const cell = (page: Page, row: number, col: number) => page.locator(`.cell[data-row="${row}"][data-col="${col}"]`);

/** Van deze breedte af staan bord en dossier naast elkaar; een pixel smaller staan ze onder elkaar. */
const SIDE_BY_SIDE = WIDE_LAYOUT_MIN_WIDTH_PX;

// --- UI-VIEW: je klikt wat je ziet ------------------------------------------------------------------

for (const [name, width] of [["feest-6x6", 390], ["feest-6x6", 1280], ["villa-6x6", 390], ["tuinhuis-4x4", 390], ["feest-6x6", SIDE_BY_SIDE]] as const) {
  test(`UI-VIEW: op ${name}, ${width} CSS-pixels breed, klik je op elk punt van de speelvloer de cel aan die daar getekend is, zonder gat`, async ({ page }) => {
    await page.setViewportSize({ width, height: 844 });
    await openTestPuzzle(page, name);
    const { points, holes, wrong } = await checkClickAreas(page);
    // Een speelvloer van minstens 300 bij 250 pixels, om de 2 pixels gemeten.
    expect(points).toBeGreaterThan(18000);
    expect(holes).toEqual([]);
    expect(wrong).toEqual([]);
  });
}

test("UI-VIEW: ook met personen, een doorstreping en kamernamen erop klik je de getekende cel aan", async ({ page }) => {
  await openTestPuzzle(page, "villa-6x6");
  await cell(page, 0, 0).click();
  await page.getByRole("button", { name: "Toon oplossing (alleen preview)" }).click();
  await expect(page.locator(".board .chip")).toHaveCount(6);
  const { holes, wrong } = await checkClickAreas(page);
  expect({ holes, wrong }).toEqual({ holes: [], wrong: [] });
});

test("UI-VIEW: het bord loopt naar boven toe smaller en lager: elke rij is minstens zo hoog en breed als de rij erboven, en de bovenste minstens 75% zo hoog als de onderste", async ({ page }) => {
  await openTestPuzzle(page, "feest-6x6");
  const rows: Array<{ height: number; width: number }> = [];
  for (let row = 0; row < 6; row++) {
    const [first, last] = [(await drawnCell(page, [row, 0])).quad, (await drawnCell(page, [row, 5])).quad];
    // Niet gedraaid: de boven- en onderkant van een rij lopen horizontaal.
    expect(Math.abs(first[0].y - last[1].y)).toBeLessThan(0.1);
    expect(Math.abs(first[3].y - last[2].y)).toBeLessThan(0.1);
    rows.push({ height: first[3].y - first[0].y, width: last[2].x - first[3].x });
  }
  rows.slice(1).forEach((row, index) => {
    expect(row.height).toBeGreaterThan(rows[index]?.height ?? Number.POSITIVE_INFINITY);
    expect(row.width).toBeGreaterThan(rows[index]?.width ?? Number.POSITIVE_INFINITY);
  });
  expect((rows[0]?.height ?? 0) / (rows[5]?.height ?? 1)).toBeGreaterThanOrEqual(0.75);
});

// --- UI-MOBILE: elke cel is groot genoeg ------------------------------------------------------------

for (const [width, layout] of [[390, "onder elkaar"], [SIDE_BY_SIDE - 1, "onder elkaar"], [SIDE_BY_SIDE, "naast elkaar"], [1280, "naast elkaar"]] as const) {
  test(`UI-MOBILE: op een scherm van ${width} CSS-pixels breed staan bord en dossier ${layout}, past in het klikvlak van elke cel een vierkant van 44 × 44 en scrolt de pagina niet horizontaal`, async ({ page }) => {
    await page.setViewportSize({ width, height: 844 });
    await openTestPuzzle(page, "feest-6x6");
    const [board, dossier] = [await page.locator(".board-section").boundingBox(), await page.locator(".dossier").boundingBox()];
    if (board === null || dossier === null) throw new Error("geen bord of dossier");
    expect(dossier.y >= board.y + board.height ? "onder elkaar" : "naast elkaar").toBe(layout);
    expect(await cellsWithoutSquare(page)).toEqual([]);
    const scrollWidth = await page.evaluate(() => Math.max(document.documentElement.scrollWidth, document.body.scrollWidth));
    expect(scrollWidth).toBeLessThanOrEqual(width);
  });
}

test("ALG: de meting van 44 × 44 bijt: een vierkant van 60 × 60 past op een scherm van 390 breed in geen enkele cel", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await openTestPuzzle(page, "feest-6x6");
  expect(await cellsWithoutSquare(page, 60)).toHaveLength(36);
});

// --- UI-BOARD, UI-COORD: de namen blijven gelijk ----------------------------------------------------

test("UI-BOARD: de 36 knoppen van feest-6x6 heten precies zoals vóór het schuine bord, in leesvolgorde (UI-COORD)", async ({ page }) => {
  await openTestPuzzle(page, "feest-6x6");
  const names = await page.locator(".board").getByRole("button").evaluateAll((buttons) => buttons.map((button) => button.getAttribute("aria-label")));
  expect(names).toEqual([
    "Rij 1, kolom 1, Bar",
    "Rij 1, kolom 2, Bar, kruk",
    "Rij 1, kolom 3, Bar",
    "Rij 1, kolom 4, Keuken",
    "Rij 1, kolom 5, Keuken",
    "Rij 1, kolom 6, Keuken",
    "Rij 2, kolom 1, Bar",
    "Rij 2, kolom 2, Bar, kruk",
    "Rij 2, kolom 3, Bar",
    "Rij 2, kolom 4, Keuken, tafel, hier kan niemand staan",
    "Rij 2, kolom 5, Keuken, tafel, hier kan niemand staan",
    "Rij 2, kolom 6, Keuken",
    "Rij 3, kolom 1, Balzaal",
    "Rij 3, kolom 2, Balzaal",
    "Rij 3, kolom 3, Balzaal",
    "Rij 3, kolom 4, Balzaal",
    "Rij 3, kolom 5, Hal, plant, hier kan niemand staan",
    "Rij 3, kolom 6, Hal",
    "Rij 4, kolom 1, Balzaal",
    "Rij 4, kolom 2, Balzaal",
    "Rij 4, kolom 3, Balzaal, standbeeld, hier kan niemand staan",
    "Rij 4, kolom 4, Balzaal",
    "Rij 4, kolom 5, Hal",
    "Rij 4, kolom 6, Hal",
    "Rij 5, kolom 1, Balzaal",
    "Rij 5, kolom 2, Balzaal",
    "Rij 5, kolom 3, Balzaal",
    "Rij 5, kolom 4, Balzaal",
    "Rij 5, kolom 5, Hal",
    "Rij 5, kolom 6, Hal",
    "Rij 6, kolom 1, Balzaal",
    "Rij 6, kolom 2, Balzaal, piano, hier kan niemand staan",
    "Rij 6, kolom 3, Balzaal",
    "Rij 6, kolom 4, Balzaal",
    "Rij 6, kolom 5, Hal",
    "Rij 6, kolom 6, Hal",
  ]);
  // Ook in de toegankelijkheidsboom staan alleen de knoppen: de tekening, de nummers en de kamernamen zijn versiering (UI-A11Y).
  const tree = await page.locator(".board").ariaSnapshot();
  expect(tree.split("\n").filter((line) => line.trim() !== "")).toHaveLength(36);
});

// --- UI-ROOM: een lange kamernaam in één cel --------------------------------------------------------

/** Wat er van een kamernaam op het scherm staat: zijn regels, zijn lettergrootte en zijn vak. */
async function roomLabel(page: Page, name: string) {
  return page.locator(".board").getByText(name, { exact: true }).evaluate((element) => {
    const range = document.createRange();
    range.selectNodeContents(element);
    // Een regel heeft een vak voor de letters en een voor het koppelteken dat de browser toont.
    const lines = new Map<number, { left: number; right: number }>();
    for (const { left, right, top, width } of range.getClientRects()) {
      if (width === 0) continue;
      const line = lines.get(Math.round(top));
      lines.set(Math.round(top), { left: Math.min(left, line?.left ?? left), right: Math.max(right, line?.right ?? right) });
    }
    const box = element.getBoundingClientRect();
    return {
      lines: [...lines.values()],
      fontSize: Number.parseFloat(getComputedStyle(element).fontSize),
      box: { left: box.left, top: box.top, right: box.right, bottom: box.bottom },
      clipped: element.scrollWidth > element.clientWidth || element.scrollHeight > element.clientHeight,
    };
  });
}

test.describe("Logeerkamer in preview:9 op 390 breed", () => {
  test.use({ viewport: { width: 390, height: 844 } });

  async function open(page: Page): Promise<void> {
    expect((await page.goto(testSeedUrl("preview:9")))?.status()).toBe(200);
    await page.evaluate(() => document.fonts.ready);
    await expect(cell(page, 3, 0)).toHaveAccessibleName("Rij 4, kolom 1, Logeerkamer");
    await showBoard(page);
  }

  test('UI-ROOM: "Logeer-kamer" staat volledig op twee regels binnen [3, 0], met een koppelteken en letters van minstens 10 pixels, en laat de strook van de focusrand vrij', async ({ page }) => {
    await open(page);
    const label = await roomLabel(page, "Logeerkamer");
    expect(label.lines).toHaveLength(2);
    expect(label.fontSize).toBeGreaterThanOrEqual(10);
    expect(label.clipped).toBe(false);
    const { quad } = await drawnCell(page, [3, 0]);
    // Van links, boven en rechts blijft 3 pixels vrij: daar staat de focusrand. Rechts loopt de cel schuin.
    expect(label.box.left).toBeGreaterThanOrEqual(Math.max(quad[0].x, quad[3].x) + 3);
    expect(label.box.top).toBeGreaterThanOrEqual(quad[0].y + 3);
    expect(label.box.right).toBeLessThanOrEqual(Math.min(quad[1].x, quad[2].x) - 2.5);
    expect(label.box.bottom).toBeLessThan(quad[3].y - 10);
    // De browser breekt op het zachte koppelteken en toont het: de eerste regel is breder dan "Logeer" alleen.
    const word = await page.locator(".room-name", { hasText: "Logeer" }).evaluate((element) => {
      const range = document.createRange();
      range.setStart(element.firstChild as Text, 0);
      range.setEnd(element.firstChild as Text, "Logeer".length);
      return { width: range.getBoundingClientRect().width, text: element.textContent };
    });
    expect(word.text).toBe("Logeer­kamer");
    expect((label.lines[0]?.right ?? 0) - (label.lines[0]?.left ?? 0)).toBeGreaterThan(word.width + 2);
  });

  for (const [what, act] of [
    ["er iemand op [3, 0] staat", async (page: Page) => { await page.locator(".person-select").first().click(); await cell(page, 3, 0).click(); await expect(cell(page, 3, 0).locator(".chip")).toHaveCount(1); }],
    ["[3, 0] is doorgestreept", async (page: Page) => { await cell(page, 3, 0).click(); await expect(cell(page, 3, 0)).toHaveAccessibleName(/doorgestreept$/); }],
  ] as const) {
    test(`UI-ROOM: de naam blijft leesbaar als ${what}: elke pixel van het bordje is gelijk aan die op een leeg bord`, async ({ page }) => {
      await open(page);
      const { box } = await roomLabel(page, "Logeerkamer");
      const clip = { x: Math.ceil(box.left), y: Math.ceil(box.top), width: Math.floor(box.right - box.left) - 4, height: Math.floor(box.bottom - box.top) - 1 };
      const before = await page.screenshot({ clip });
      await act(page);
      await showBoard(page);
      const moved = (await roomLabel(page, "Logeerkamer")).box;
      const after = await page.screenshot({ clip: { ...clip, x: Math.ceil(moved.left), y: Math.ceil(moved.top) } });
      expect(after.equals(before)).toBe(true);
    });
  }

  test("UI-CHIP: het bordje op twee regels bedekt de badge van de pion op [3, 0] niet", async ({ page }) => {
    await open(page);
    await page.locator(".person-select").first().click();
    await cell(page, 3, 0).click();
    const { box } = await roomLabel(page, "Logeerkamer");
    const badge = await cell(page, 3, 0).locator(".chip-badge").evaluate((element) => ({ top: element.getBoundingClientRect().top, fontSize: Number.parseFloat(getComputedStyle(element).fontSize) }));
    expect(badge.top).toBeGreaterThanOrEqual(box.bottom);
    expect(badge.fontSize).toBeGreaterThanOrEqual(10);
  });
});

for (const width of [390, 1280]) {
  test(`UI-ROOM: elke naam uit de kamerlijst past op een scherm van ${width} breed in één cel, ook in de achterste rij: op één regel, of op twee met een koppelteken op zijn vaste plek`, async ({ page }) => {
    await page.setViewportSize({ width, height: 844 });
    await openTestPuzzle(page, "feest-6x6");
    await page.evaluate(() => document.fonts.ready);
    const names = ROOM_NAMES.map((room) => room.name);
    for (const first of [0, 6, 12, 14]) {
      // Zes namen naast elkaar in de achterste, kleinste rij; daaronder één grote kamer.
      const row = names.slice(first, first + 6);
      const html = renderBoard({
        ...golden("feest-6x6"),
        rooms: [...row.map((name, index) => ({ id: `k${index}`, name })), { id: "rest", name: "Zaal" }],
        roomGrid: [row.map((_, index) => `k${index}`), ...Array.from({ length: 5 }, () => new Array<string>(6).fill("rest"))],
        objects: [],
      });
      await page.locator(".board-section").evaluate((section, next) => { section.outerHTML = next; }, html);
      for (const [index, name] of row.entries()) {
        const { quad } = await drawnCell(page, [0, index]);
        const label = await roomLabel(page, name);
        expect(label.clipped, name).toBe(false);
        expect(label.fontSize, name).toBeGreaterThanOrEqual(10);
        expect(label.lines.length, name).toBeLessThanOrEqual(breakableRoomName(name) === name ? 1 : 2);
        for (const { left, right } of label.lines) {
          expect(left, name).toBeGreaterThanOrEqual(Math.max(quad[0].x, quad[3].x) + 3);
          expect(right, name).toBeLessThanOrEqual(Math.min(quad[1].x, quad[2].x) - 3);
        }
      }
    }
  });
}

// --- UI-CHIP: niets bedekt de letters van een badge ---------------------------------------------------

/** De kamernamen die op een smal bord over twee regels lopen: de lastigste boven een pion. */
const LONG_NAMES = ROOM_NAMES.map((room) => room.name).filter((name) => breakableRoomName(name) !== name);
/** Zes personen met badges van één, twee en drie letters ("Mar", "Mau", "Mi", "W", "Lo" en "Lu"). */
const CHIP_PERSONS: Puzzle["persons"] = (["Marieke", "Maud", "Milan", "Wouter", "Lotte", "Lucas"] as const).map((name, index) => ({
  name,
  gender: ["Marieke", "Maud", "Lotte"].includes(name) ? "v" : "m",
  role: index === 0 ? "victim" : "suspect",
  clues: [],
}));

// Met een bord van ongeveer 374, 422, 480, 485, 493, 586 en 640 pixels breed: beide camera's. Vanaf 480 is de
// achterste rij het laagst ten opzichte van de letters.
for (const width of [390, 900, 496, 1024, 1040, 1280, 700]) {
  test(`UI-CHIP: op een scherm van ${width} breed staan de letters van elke badge onder een kamernaam op twee regels vrij en binnen de badge, ook in de achterste rij en met drie letters`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await openTestPuzzle(page, "feest-6x6");
    await page.evaluate(() => document.fonts.ready);
    const problems: string[] = [];
    for (const row of [0, 1]) {
      for (let first = 0; first < LONG_NAMES.length; first += 5) {
        // Zes kamers van één cel naast elkaar, met in elk een pion; daaromheen één grote kamer.
        const rooms = Array.from({ length: 6 }, (_, index) => LONG_NAMES[(first + index) % LONG_NAMES.length] ?? "");
        const puzzle: Puzzle = {
          ...golden("feest-6x6"),
          persons: CHIP_PERSONS,
          rooms: [...rooms.map((name, index) => ({ id: `k${index}`, name })), { id: "rest", name: "Zaal" }],
          roomGrid: Array.from({ length: 6 }, (_, r) => rooms.map((_, index) => (r === row ? `k${index}` : "rest"))),
          objects: [],
        };
        const placements = new Map(CHIP_PERSONS.map(({ name }, index): [string, [number, number]] => [name, [row, index]]));
        const html = renderBoard(puzzle, { ...initialPlayState(), placements });
        await page.locator(".board-section").evaluate((section, next) => { section.outerHTML = next; }, html);
        await showBoard(page);

        const chips = await page.locator(".board .chip").evaluateAll((elements) =>
          elements.map((chip) => {
            const range = document.createRange();
            const badge = chip.querySelector(".chip-badge");
            if (badge === null) throw new Error("een pion zonder badge");
            range.selectNodeContents(badge);
            const text = range.getBoundingClientRect();
            const { width, height } = chip.getBoundingClientRect();
            const { left, right, top, bottom, ...box } = badge.getBoundingClientRect().toJSON() as DOMRect;
            const fontSize = Number.parseFloat(getComputedStyle(badge).fontSize);
            // Een hoofdletter is 0,7 keer de lettergrootte hoog en staat ongeveer in het midden van de badge.
            const half = 0.35 * fontSize;
            // De korte zijden van de badge zijn halve cirkels: op de hoogte van de boven- en onderkant van de letters is ze smaller.
            const radius = box.height / 2;
            const chord = box.width - 2 * (radius - Math.sqrt(Math.max(0, radius ** 2 - half ** 2)));
            return { letters: badge.textContent, fontSize, round: Math.abs(width - height) < 0.5, spare: chord - text.width, text: { left: text.left, right: text.right }, area: { left, right, top: text.top, bottom: text.bottom } };
          }),
        );
        const labels = await page.locator(".room-name").evaluateAll((elements) => elements.map((label) => label.getBoundingClientRect().toJSON() as DOMRect));
        const pixels = await screenPixels(page);
        const bare = await without(page, ".room-names", () => screenPixels(page));
        chips.forEach(({ letters, fontSize, round, spare, text, area }, index) => {
          const at = `rij ${row + 1}, ${rooms[index]}, "${letters}" (${fontSize.toFixed(1)} pixels)`;
          // Alle pixels van de badge ter hoogte van het vak van de letters, niet alleen die met inkt: een bordje heeft
          // dezelfde kleur als de letters, dus daar is het tussen de letters te zien en niet erop.
          const points: Point[] = [];
          for (let y = Math.floor(area.top); y < area.bottom; y++) for (let x = Math.floor(area.left); x < area.right; x++) points.push({ x: x + 0.5, y: y + 0.5 });
          if (!points.some((point) => point.x > text.left && point.x < text.right && colorDistance(bare(point), hexToRgb(CARD)) < 40)) problems.push(`${at}: de letters zijn niet te zien`);
          if (changed(points, pixels, bare).length > 0) problems.push(`${at}: de kamernaam bedekt de letters`);
          // Ook meetkundig: een bordje dat minder dan een pixel over de letters valt, of bijna doorschijnend is, geeft geen duidelijk andere pixel.
          if (labels.some((label) => label.left < area.right && label.right > area.left && label.top < area.bottom && label.bottom > area.top)) problems.push(`${at}: het bordje van een kamernaam valt over het vak van de letters`);
          if (spare < 0) problems.push(`${at}: de letters steken ${(-spare).toFixed(1)} pixels buiten de badge`);
          if (!round) problems.push(`${at}: de pion is niet rond`);
          if (fontSize < 10) problems.push(`${at}: kleiner dan 10 pixels`);
        });
      }
    }
    expect(problems).toEqual([]);
  });
}

// --- UI-ROOM, UI-A11Y: niets bedekt een kamernaam ---------------------------------------------------

/** Van elke kamernaam de pixels van zijn bordje, zonder de afgeronde hoek, als tekst; en de lichtste en donkerste pixel. */
async function labelPixels(page: Page): Promise<Record<string, { pixels: string; contrast: number }>> {
  await showBoard(page);
  const boxes = await page.locator(".room-name").evaluateAll((labels) =>
    labels.map((label) => {
      const { left, top, right, bottom } = label.getBoundingClientRect();
      return { name: (label.textContent ?? "").replace("\u00AD", ""), left: Math.ceil(left), top: Math.ceil(top), right: Math.floor(right) - 3, bottom: Math.floor(bottom) };
    }),
  );
  const pixels = await screenPixels(page);
  const linear = (value: number): number => (value / 255 <= 0.04045 ? value / 255 / 12.92 : ((value / 255 + 0.055) / 1.055) ** 2.4);
  const relative = ([r, g, b]: Rgb): number => 0.2126 * linear(r) + 0.7152 * linear(g) + 0.0722 * linear(b);
  return Object.fromEntries(
    boxes.map(({ name, left, top, right, bottom }) => {
      const colors: Rgb[] = [];
      for (let y = top; y < bottom; y++) for (let x = left; x < right; x++) colors.push(pixels({ x, y }));
      const lights = colors.map(relative);
      return [name, { pixels: colors.join(" "), contrast: (Math.max(...lights) + 0.05) / (Math.min(...lights) + 0.05) }];
    }),
  );
}

for (const name of GOLDEN_NAMES) {
  test(`UI-ROOM: op ${name} bedekt niets een kamernaam: elk bordje blijft pixel voor pixel gelijk en haalt 4,5 : 1 bij arcering, dimmen, een kruis, een persoon en elke combinatie daarvan (UI-A11Y)`, async ({ page }) => {
    const puzzle = await openTestPuzzle(page, name);
    await page.evaluate(() => document.fonts.ready);
    const n = puzzle.size;
    const button = (text: string) => page.getByRole("button", { name: text, exact: true });
    const firstCells = puzzle.rooms.map((room) => puzzle.roomGrid.flat().indexOf(room.id)).map((index) => [Math.floor(index / n), index % n] as const);
    const isFree = async (row: number, col: number): Promise<boolean> => !((await cell(page, row, col).getAttribute("aria-label")) ?? "").includes("hier kan niemand staan");

    const empty = await labelPixels(page);
    expect(Object.keys(empty).sort()).toEqual(puzzle.rooms.map((room) => room.name).sort());
    for (const [room, { contrast }] of Object.entries(empty)) expect(contrast, room).toBeGreaterThanOrEqual(4.5);
    const expectSame = async (what: string): Promise<void> => {
      // De muis en de focus staan niet op het bord: alleen de toestand van de cellen verandert.
      await page.mouse.move(0, 0);
      for (const [room, { pixels }] of Object.entries(await labelPixels(page))) expect(pixels === empty[room]?.pixels, `${room}: ${what}`).toBe(true);
    };

    // Personen op de eerste cellen van de kamers: een persoon onder de naam, en gedimde en gearceerde cellen.
    const persons = puzzle.persons.map((person) => person.name);
    for (const [row, col] of firstCells) {
      const person = persons[0];
      if (person === undefined || !(await isFree(row, col))) continue;
      persons.shift();
      await button(person).click();
      await cell(page, row, col).click();
    }
    await expect(page.locator(".board .chip")).toHaveCount(n - persons.length);
    await expectSame("personen op de eerste cellen");

    // Een kruis op elke vrije cel, dan ook met alles buiten de personen gedimd.
    await button("Wis het bord").click();
    for (let row = 0; row < n; row++) for (let col = 0; col < n; col++) if (await isFree(row, col)) await cell(page, row, col).click();
    await expectSame("een kruis op elke vrije cel");
    await button("Toon oplossing (alleen preview)").click();
    await expect(page.locator(".cell.dimmed")).toHaveCount(n * n - n);
    await expectSame("gedimd, met kruisen en personen");
  });
}

// --- UI-CROSS, UI-BLOCK, UI-DIM: op een schuine cel -------------------------------------------------

/** De helderheid van een kleur, van 0 tot 255: zo ziet de cel eruit in grijstinten. */
const luminance = ([r, g, b]: Rgb): number => 0.2126 * r + 0.7152 * g + 0.0722 * b;

test("UI-CROSS: het kruis op [1, 1] van landhuis-6x6 ligt binnen de schuine cel en over de bank, ook in grijstinten (UI-A11Y)", async ({ page }) => {
  await openTestPuzzle(page, "landhuis-6x6");
  const sofa = await drawnCell(page, [1, 1]);
  const before = await screenPixels(page);
  await cell(page, 1, 1).click();
  await page.mouse.move(0, 0);
  await page.locator(".check-placement").focus();
  await showBoard(page);
  const after = await screenPixels(page);
  // Het midden van het kruis is rood; daar liep de lijn van de bank of de vloer.
  const box = await cell(page, 1, 1).locator(".cross path").boundingBox();
  if (box === null) throw new Error("geen kruis");
  const [tl, tr, br, bl] = sofa.quad;
  expect(box.x).toBeGreaterThan(Math.max(tl.x, bl.x));
  expect(box.x + box.width).toBeLessThan(Math.min(tr.x, br.x));
  expect(box.y).toBeGreaterThan(tl.y);
  expect(box.y + box.height).toBeLessThan(bl.y);
  const middle = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
  const [red, green, blue] = after(middle);
  expect(red).toBeGreaterThan(green + 60);
  expect(red).toBeGreaterThan(blue + 60);
  // In grijstinten: over de hele cel zijn veel punten duidelijk donkerder dan zonder kruis.
  let darker = 0;
  for (let along = 0.1; along < 0.95; along += 0.05) {
    for (let down = 0.1; down < 0.95; down += 0.05) {
      const point = pointIn(sofa, along, down);
      if (luminance(before(point)) - luminance(after(point)) > 60) darker++;
    }
  }
  expect(darker).toBeGreaterThan(10);
});

test("UI-DIM: met Henk op [0, 5] is de tafel op [0, 4] van landhuis-6x6 gedimd en gearceerd, allebei ook in grijstinten te zien (UI-BLOCK, UI-A11Y)", async ({ page }) => {
  await openTestPuzzle(page, "landhuis-6x6");
  const table = await drawnCell(page, [0, 4]);
  /** De helderheid op een raster over de hele cel, binnen de lijnen eromheen. */
  const grid = async (): Promise<number[]> => {
    await showBoard(page);
    const pixels = await screenPixels(page);
    return Array.from({ length: 900 }, (_, index) => luminance(pixels(pointIn(table, 0.1 + 0.8 * ((index % 30) / 29), 0.1 + 0.8 * (Math.floor(index / 30) / 29)))));
  };
  const mean = (values: number[]): number => values.reduce((sum, value) => sum + value, 0) / values.length;
  /** Het deel van het raster dat door de arcering meer dan `by` donkerder is. De tafel, de vloer en de kamernaam vallen in dit verschil weg. */
  const hatched = async (shown: number[], by: number): Promise<number> => {
    const bare = await without(page, ".hatch", grid);
    return shown.filter((value, index) => (bare[index] ?? 0) - value > by).length / shown.length;
  };
  const plain = await grid();
  expect(await hatched(plain, 30), "de arcering zonder dimmen").toBeGreaterThan(0.05);
  await page.getByRole("button", { name: "Henk", exact: true }).click();
  await cell(page, 0, 5).click();
  await page.mouse.move(0, 0);
  const dimmed = await grid();
  expect(await hatched(dimmed, 20), "de arcering onder het dimmen").toBeGreaterThan(0.05);
  expect(mean(plain) - mean(dimmed), "het dimmen").toBeGreaterThan(25);
});

// --- UI-KEYS, UI-A11Y: de focusrand volgt de cel ----------------------------------------------------

for (const at of [[0, 0], [0, 5], [5, 0], [5, 5], [2, 2]] as Array<[number, number]>) {
  test(`UI-A11Y: met de pijltjes op [${at.join(", ")}] volgt de focusrand de schuine cel: blauw langs alle vier de zijden, niet erbuiten (UI-KEYS)`, async ({ page }) => {
    await openTestPuzzle(page, "feest-6x6");
    await cell(page, 0, 0).focus();
    // In een hoek is er steeds een pijltje te veel: aan de rand van het bord stopt de focus.
    for (let step = 0; step < (at[0] === 5 ? 6 : at[0]); step++) await page.keyboard.press("ArrowDown");
    for (let step = 0; step < (at[1] === 5 ? 6 : at[1]); step++) await page.keyboard.press("ArrowRight");
    if (at[0] === 0) await page.keyboard.press("ArrowUp");
    if (at[1] === 0) await page.keyboard.press("ArrowLeft");
    await expect(cell(page, ...at)).toBeFocused();

    const drawn = await drawnCell(page, at);
    const pixels = await screenPixels(page);
    const blue = hexToRgb(FOCUS_COLOR);
    const [tl, tr, br, bl] = drawn.quad;
    const sides = { boven: [tl, tr, 0, 1], rechts: [tr, br, -1, 0], onder: [br, bl, 0, -1], links: [bl, tl, 1, 0] } as const;
    for (const [side, [from, to, dx, dy]] of Object.entries(sides)) {
      for (const along of [0.06, 0.25, 0.5, 0.75, 0.94]) {
        const edge = { x: from.x + (to.x - from.x) * along, y: from.y + (to.y - from.y) * along };
        const where = `${side}, op ${along}`;
        expect(colorDistance(pixels({ x: edge.x + 2 * dx, y: edge.y + 2 * dy }), blue), `${where}: op de rand`).toBeLessThan(40);
        expect(colorDistance(pixels({ x: edge.x - 2 * dx, y: edge.y - 2 * dy }), blue), `${where}: buiten de cel`).toBeGreaterThan(60);
      }
    }
  });
}

for (const colorScheme of ["light", "dark"] as const) {
  test(`UI-A11Y: met een contrastthema (${colorScheme}) houdt het bord zijn eigen kleuren: de focusrand is blauw, de letters zijn donker op licht en de meubels houden hun kleur`, async ({ page }) => {
    await page.emulateMedia({ forcedColors: "active", colorScheme });
    await openTestPuzzle(page, "feest-6x6");
    await cell(page, 0, 1).focus();
    await page.keyboard.press("ArrowRight");
    expect(await hasFocusRing(page, [0, 2])).toBe(true);
    const colors = await page.locator(".board").evaluate((board) => ({
      ...Object.fromEntries([".axis span", ".room-name"].map((selector) => [selector, getComputedStyle(board.querySelector(selector) as Element).color])),
      cushion: getComputedStyle(board.querySelector('[data-furniture="stool"] path[fill="#b04a3c"]') as Element).fill,
      label: getComputedStyle(board.querySelector(".room-name") as Element).backgroundColor,
    }));
    expect(colors).toEqual({ cushion: "rgb(176, 74, 60)", ".axis span": "rgb(43, 38, 34)", ".room-name": "rgb(43, 38, 34)", label: "rgb(252, 248, 239)" });
  });
}

// --- UI-BLOCKED-CLICK: vlak langs de rand -----------------------------------------------------------

test('UI-BLOCKED-CLICK: Femke gekozen en vlak binnen de bovenrand van de plant op [2, 4] geklikt: ze staat nergens en de pagina meldt "Op dit object kan niemand staan." (R-OBJ-1)', async ({ page }) => {
  await openTestPuzzle(page, "feest-6x6");
  await page.getByRole("button", { name: "Femke", exact: true }).click();
  const { x, y } = pointIn(await drawnCell(page, [2, 4]), 0.5, 0);
  await page.mouse.click(x, y + 1.5);
  await expect(page.getByRole("status")).toHaveText("Op dit object kan niemand staan.");
  await expect(page.locator(".board .chip")).toHaveCount(0);
});

// Van het standbeeld op [3, 2] zijn alle vier de buurcellen vrij: vlak over de rand komt Femke op de buurcel.
for (const [side, along, down, dx, dy, neighbour] of [
  ["bovenrand", 0.5, 0, 0, 1, "Rij 3, kolom 3"],
  ["onderrand", 0.5, 1, 0, -1, "Rij 5, kolom 3"],
  ["linkerrand", 0, 0.5, 1, 0, "Rij 4, kolom 2"],
  ["rechterrand", 1, 0.5, -1, 0, "Rij 4, kolom 4"],
] as const) {
  test(`UI-BLOCKED-CLICK: vlak binnen de ${side} van het standbeeld op [3, 2] weigert de cel Femke, en vlak erbuiten komt ze op ${neighbour} te staan (UI-VIEW, UI-PLACE)`, async ({ page }) => {
    await openTestPuzzle(page, "feest-6x6");
    const femke = page.locator('.person-card[data-person="Femke"]');
    await femke.getByRole("button").click();
    const inside = pointIn(await drawnCell(page, [3, 2]), along, down);
    await page.mouse.click(inside.x + 1.5 * dx, inside.y + 1.5 * dy);
    await expect(page.getByRole("status")).toHaveText("Op dit object kan niemand staan.");
    await expect(page.locator(".board .chip")).toHaveCount(0);

    // Femke is nog gekozen.
    const outside = pointIn(await drawnCell(page, [3, 2]), along, down);
    await page.mouse.click(outside.x - 1.5 * dx, outside.y - 1.5 * dy);
    await expect(femke.locator(".person-status")).toHaveText(neighbour);
    await expect(page.locator(".board .chip")).toHaveCount(1);
  });
}
