import { OBJECT_CATALOG, isOccupiable, type ObjectType } from "../src/model/catalog.js";
import { PERSON_NAMES, ROOM_NAMES } from "../src/model/names.js";
import { parsePuzzle, type Cell, type Puzzle } from "../src/model/puzzle.js";
import { renderBoard } from "../src/ui/board.js";
import { OBJECT_NAMES } from "../src/ui/object-names.js";
import { initialPlayState } from "../src/ui/play-state.js";
import { boardPoints, changed, hasFocusRing, screenPixels, showBoard, without } from "./bord.js";
import { expect, test, type Page } from "./fixtures.js";
import { GOLDEN_NAMES, golden, openTestPuzzle, testSeedUrl } from "./testpuzzels.js";

/*
 * Aanvulling op pionnen.spec.ts (story #174; spec UI-CHIP, UI-PORTRAIT, UI-VIEW, UI-ROOM, UI-DIM, UI-KEYS,
 * UI-A11Y, UI-LOCK, UI-ICON, UI-MOBILE; besluit V88). Waar pionnen.spec.ts de pionnen meet op de cellen
 * van "Toon oplossing", op 390 en 1280 breed, meten deze tests elke cel waar iemand kan staan, op 390, 700,
 * 900 en 1280 breed (elk viewport-project twee daarvan), elke kamernaam uit de kamerlijst, elk meubel waarop
 * iemand kan staan, de puzzels van de dag, de focusrand, de toegankelijke namen en een vergrendeld bord.
 *
 * Een bord met veel pionnen zet de test zelf in de pagina van een testpuzzel, op de plek van het bord
 * (`showCrowd`): de stijl, de maten en de letters zijn dan die van de site. Daar staat in elke cel een eigen
 * persoon: de namen komen uit de namenlijst (R-NAME-2), dus de badges zijn van één tot en met drie letters.
 * Zo is in één meting elke cel gemeten. Dat zijn meer dan zes personen, dus het bord is geen puzzel van
 * de spec; het is een proef op de plattegrond.
 */

const SHOW_SOLUTION = "Toon oplossing (alleen preview)";
const CHECK = "Controleer oplossing";
const PAWN = ".board .chip";

/** Het contrast van twee kleuren (WCAG), met de kleuren als `rgb(r, g, b)` zoals de browser ze teruggeeft. */
function contrast(a: string, b: string): number {
  const linear = (value: number): number => (value / 255 <= 0.04045 ? value / 255 / 12.92 : ((value / 255 + 0.055) / 1.055) ** 2.4);
  const light = (color: string): number => {
    const [r = 0, g = 0, bl = 0] = (color.match(/[\d.]+/g) ?? []).map(Number);
    return 0.2126 * linear(r) + 0.7152 * linear(g) + 0.0722 * linear(bl);
  };
  const [low, high] = [light(a), light(b)].sort((x, y) => x - y) as [number, number];
  return (high + 0.05) / (low + 0.05);
}

/** De twee breedtes van dit viewport-project: de andere twee draaien in het andere project. */
function widthsOf(page: Page): number[] {
  return (page.viewportSize()?.width ?? 0) < 800 ? [390, 700] : [900, 1280];
}

async function resize(page: Page, width: number): Promise<void> {
  await page.setViewportSize({ width, height: 1100 });
}

const cell = (page: Page, [row, col]: Cell) => page.locator(`.cell[data-row="${row}"][data-col="${col}"]`);
const card = (page: Page, name: string) => page.locator(`.person-card[data-person="${name}"]`);

/** Is er in deze cel plaats voor een persoon? (R-OBJ-1) */
function isFree(puzzle: Puzzle, [row, col]: Cell): boolean {
  return puzzle.objects.every((object) => isOccupiable(object.type) || !object.cells.some(([r, c]) => r === row && c === col));
}

/** Alle namen uit de namenlijst, het slachtoffer eerst, als personen. */
function crowd(count: number): Puzzle["persons"] {
  return PERSON_NAMES.slice(0, count).map(({ name, gender }, index) => ({ name, gender, role: index === 0 ? "victim" : "suspect", clues: [] }));
}

/**
 * Zet het bord van `puzzle` met de persoon van elke cel van `cells` op de plek van het bord in de pagina van de
 * geopende testpuzzel. De personen van `puzzle` worden vervangen door zoveel namen uit de namenlijst als er
 * cellen zijn; wie zonder cel valt, staat niet op het bord.
 */
async function showCrowd(page: Page, puzzle: Puzzle, cells: readonly Cell[]): Promise<Puzzle> {
  const crowded: Puzzle = { ...puzzle, persons: crowd(cells.length) };
  const state = { ...initialPlayState(), placements: new Map(cells.map((at, index) => [crowded.persons[index]?.name ?? "", at])) };
  await page.locator(".board-section").evaluate((section, html) => { section.outerHTML = html; }, renderBoard(crowded, state));
  await expect(page.locator(PAWN)).toHaveCount(cells.length);
  await page.evaluate(() => document.fonts.ready);
  await showBoard(page);
  return crowded;
}

/** De cellen van een bord waar iemand kan staan, in leesvolgorde. */
function freeCells(puzzle: Puzzle): Cell[] {
  return Array.from({ length: puzzle.size * puzzle.size }, (_, index): Cell => [Math.floor(index / puzzle.size), index % puzzle.size]).filter((at) => isFree(puzzle, at));
}

/**
 * Wat er op het bord mis is met een pion: te klein, scheef, afgekapt, buiten zijn cel of bedekt. Alles wordt
 * in de browser gemeten, zonder schermafbeelding:
 * - elk punt van de omtrek van het schijfje en van de badge ligt in het klikvlak van de eigen cel;
 * - een klik op het midden van het schijfje en van de badge is een klik op de eigen cel (UI-VIEW);
 * - de letters zijn minstens 10 pixels (lettergrootte keer de schaal waarmee ze getekend zijn), passen in de
 *   badge en geen kamernaam ligt erover;
 * - het schijfje is rond en staat rechtop; het gezicht (de ogen op 35% van de hoogte) ligt niet onder een kamernaam.
 */
async function pawnProblems(page: Page): Promise<string[]> {
  await showBoard(page);
  return page.evaluate(() => {
    const problems: string[] = [];
    const labels = [...document.querySelectorAll(".board .room-name")].map((label) => ({ text: label.textContent ?? "", box: label.getBoundingClientRect() }));
    const overlaps = (a: DOMRect, b: DOMRect): boolean => a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top;
    for (const chip of document.querySelectorAll<HTMLElement>(".board .chip")) {
      const owner = chip.closest<HTMLElement>(".cell");
      const badge = chip.querySelector<HTMLElement>(".chip-badge");
      if (owner === null || badge === null) {
        problems.push("een pion zonder cel of badge");
        continue;
      }
      const where = `${owner.getAttribute("aria-label") ?? ""} "${badge.textContent ?? ""}"`;
      const disc = chip.getBoundingClientRect();
      const pill = badge.getBoundingClientRect();
      const inOwnCell = (x: number, y: number): boolean => document.elementsFromPoint(x, y).find((element) => element.classList.contains("cell")) === owner;
      // Een klik op de pion is een klik op zijn cel: het bovenste element is de cel zelf of iets erin.
      const clickable = (x: number, y: number): boolean => owner.contains(document.elementFromPoint(x, y));

      const [mx, my, radius] = [(disc.left + disc.right) / 2, (disc.top + disc.bottom) / 2, disc.width / 2];
      for (let step = 0; step < 24; step++) {
        const angle = (step / 24) * 2 * Math.PI;
        const [x, y] = [mx + (radius - 0.5) * Math.cos(angle), my + (radius - 0.5) * Math.sin(angle)];
        if (!inOwnCell(x, y)) problems.push(`${where}: het schijfje steekt buiten zijn cel (${x.toFixed(1)}, ${y.toFixed(1)})`);
      }
      const inset = pill.height * 0.3;
      for (const [x, y] of [
        [pill.left + 1, (pill.top + pill.bottom) / 2], [pill.right - 1, (pill.top + pill.bottom) / 2], [(pill.left + pill.right) / 2, pill.top + 1], [(pill.left + pill.right) / 2, pill.bottom - 1],
        [pill.left + inset, pill.top + inset], [pill.right - inset, pill.top + inset], [pill.left + inset, pill.bottom - inset], [pill.right - inset, pill.bottom - inset],
      ] as const) if (!inOwnCell(x, y)) problems.push(`${where}: de badge steekt buiten zijn cel (${x.toFixed(1)}, ${y.toFixed(1)})`);
      if (!clickable(mx, my)) problems.push(`${where}: een klik op het gezicht is geen klik op de cel`);
      if (!clickable((pill.left + pill.right) / 2, (pill.top + pill.bottom) / 2)) problems.push(`${where}: een klik op de badge is geen klik op de cel`);

      if (Math.abs(disc.width - disc.height) >= 0.5) problems.push(`${where}: het schijfje is niet rond (${disc.width.toFixed(1)} bij ${disc.height.toFixed(1)})`);
      if (disc.width < 16) problems.push(`${where}: het schijfje is maar ${disc.width.toFixed(1)} pixels breed`);

      const style = getComputedStyle(badge);
      const scale = pill.height / Number.parseFloat(style.height);
      const shown = Number.parseFloat(style.fontSize) * scale;
      if (shown < 9.95) problems.push(`${where}: de letters zijn ${shown.toFixed(1)} pixels`);
      if (badge.scrollWidth > badge.clientWidth || badge.scrollHeight > badge.clientHeight) problems.push(`${where}: de badge is afgekapt`);
      const range = document.createRange();
      range.selectNodeContents(badge);
      const letters = range.getBoundingClientRect();
      if (letters.left < pill.left || letters.right > pill.right || letters.top < pill.top - 0.5 || letters.bottom > pill.bottom + 0.5) problems.push(`${where}: de letters passen niet in de badge`);
      for (const label of labels) {
        if (overlaps(label.box, letters)) problems.push(`${where}: de kamernaam "${label.text}" ligt over de letters`);
        if (label.box.left < mx && label.box.right > mx && label.box.top < disc.top + disc.height * 0.35 && label.box.bottom > disc.top + disc.height * 0.35) problems.push(`${where}: de kamernaam "${label.text}" ligt over de ogen`);
      }
    }
    return problems;
  });
}

// --- UI-CHIP, UI-VIEW, UI-MOBILE: elke cel waar iemand kan staan, op vier breedtes -------------------------------

for (const name of ["feest-6x6", "villa-6x6", "landhuis-6x6", "tuinhuis-4x4", "atelier-6x6"]) {
  test(`UI-CHIP: op ${name} staat op elke cel waar iemand kan staan een pion met badge binnen zijn cel, rond en rechtop, met leesbare letters; een klik erop is een klik op de cel (UI-VIEW, UI-MOBILE)`, async ({ page }) => {
    const puzzle = await openTestPuzzle(page, name);
    const cells = freeCells(puzzle);
    expect(cells.length).toBeGreaterThan(puzzle.size * puzzle.size * 0.5);
    for (const width of widthsOf(page)) {
      await resize(page, width);
      await showCrowd(page, puzzle, cells);
      expect(await pawnProblems(page), `op ${width} breed`).toEqual([]);
    }
  });
}

test("UI-CHIP: op preview:gemiddeld:3 en preview:9 geldt hetzelfde: een pion op elke cel waar iemand kan staan blijft binnen zijn cel (UI-VIEW)", async ({ page }) => {
  for (const seed of ["preview:gemiddeld:3", "preview:9"]) {
    await page.goto(testSeedUrl(seed));
    const parsed = parsePuzzle((await page.locator("#puzzle-data").textContent()) ?? "");
    if (!parsed.ok) throw new Error(`de puzzel van ${seed} is niet in te lezen`);
    for (const width of widthsOf(page)) {
      await resize(page, width);
      await showCrowd(page, parsed.value, freeCells(parsed.value));
      expect(await pawnProblems(page), `${seed} op ${width} breed`).toEqual([]);
    }
  }
});

// --- UI-DAILY: de puzzels van de dag ------------------------------------------------------------------------------

/** Een moment midden op de Amsterdamse dag `date`: 11:00 UTC is 12:00 of 13:00 in Amsterdam. */
const noon = (date: string): Date => new Date(`${date}T11:00:00Z`);

/** Opent de pagina van de puzzel van de dag op `path` met de klok op een dag in het venster, en geeft de puzzel van die dag (zonder oplossing) terug. */
async function openDaily(page: Page, path: string): Promise<Puzzle> {
  await page.goto(path);
  const data = JSON.parse((await page.locator("#daily-puzzles").textContent()) ?? "{}") as Record<string, unknown>;
  const date = Object.keys(data)[3] ?? "";
  await page.clock.setFixedTime(noon(date));
  await page.goto(path);
  await expect(page.locator(".board .cell").first()).toBeVisible();
  const parsed = parsePuzzle(JSON.stringify(data[date]));
  if (!parsed.ok) throw new Error(`de puzzel van ${date} op ${path} is niet in te lezen`);
  return parsed.value;
}

for (const [level, path] of [["makkelijke", "/"], ["gemiddelde", "/gemiddeld/"]] as const) {
  test(`UI-DAILY: op de pagina van de ${level} puzzel van de dag staat op elke cel waar iemand kan staan een pion binnen zijn cel, en zonder knoppen van de preview pakt een klik op het gezicht hem op (UI-CHIP, UI-VIEW)`, async ({ page }) => {
    const puzzle = await openDaily(page, path);
    await expect(page.getByRole("button", { name: SHOW_SOLUTION, exact: true })).toHaveCount(0);
    for (const width of widthsOf(page)) {
      await resize(page, width);
      // Met de hand: drie personen plaatsen op vrije cellen, zoals de speler.
      const free = freeCells(puzzle);
      await page.getByRole("button", { name: "Wis het bord", exact: true }).click();
      for (const [index, person] of puzzle.persons.slice(0, 3).entries()) {
        await card(page, person.name).locator(".person-select").click();
        await cell(page, free[index * 7 % free.length] as Cell).click();
      }
      await expect(page.locator(PAWN)).toHaveCount(3);
      expect(await pawnProblems(page), `met de hand, op ${width} breed`).toEqual([]);
      const first = page.locator(PAWN).first();
      const box = await first.boundingBox();
      const name = await first.getAttribute("aria-label");
      if (box === null || name === null) throw new Error("geen pion in beeld");
      await page.mouse.click(box.x + box.width / 2, box.y + box.height * 0.4);
      await expect(page.locator(PAWN)).toHaveCount(2);
      await expect(card(page, name).locator(".person-select")).toHaveAttribute("aria-pressed", "true");
      // Daarna op elke cel waar iemand kan staan, in één keer.
      await showCrowd(page, puzzle, free);
      expect(await pawnProblems(page), `op elke cel, op ${width} breed`).toEqual([]);
    }
  });
}

// --- UI-ROOM, UI-CHIP: elke kamernaam uit de kamerlijst ---------------------------------------------------------

const ROOM_LIST = ROOM_NAMES.map(({ name }) => name);

/**
 * Een bord van 6 × 6 met kamers van `span` cellen naast elkaar in een rij (1 of 2), met de kamernamen uit de kamerlijst
 * in de volgorde die `shift` bepaalt. Een naam komt op een bord meer dan eens voor als er meer kamers zijn dan namen.
 */
function roomsOf(span: 1 | 2, shift: number): Puzzle {
  const perRow = 6 / span;
  const rooms = Array.from({ length: 6 * perRow }, (_, index) => ({ id: `k${index}`, name: ROOM_LIST[(index + shift) % ROOM_LIST.length] ?? "" }));
  return {
    ...golden("feest-6x6"),
    rooms,
    roomGrid: Array.from({ length: 6 }, (_, row) => Array.from({ length: 6 }, (_, col) => `k${row * perRow + Math.floor(col / span)}`)),
    objects: [],
  };
}

for (const span of [1, 2] as const) {
  test(`UI-ROOM: met een pion in elke cel staat elke kamernaam uit de kamerlijst, in kamers van ${span} cel${span === 1 ? "" : "len"} breed, in elke rij, op elke breedte vrij van de badge en van de ogen van de pion`, async ({ page }) => {
    await openTestPuzzle(page, "feest-6x6");
    const every = Array.from({ length: 36 }, (_, index): Cell => [Math.floor(index / 6), index % 6]);
    // Elke naam komt in elke rij minstens één keer voor, in de eerste cel van een kamer.
    const seen = new Set<string>();
    const shifts = span === 1 ? [0, 6, 12, 18, 24, 30] : [0, 3, 6, 9, 12, 15, 18];
    for (const shift of shifts) {
      const board = roomsOf(span, shift);
      for (const [row, line] of board.roomGrid.entries()) {
        for (const [col, id] of line.entries()) if (col % span === 0) seen.add(`${board.rooms.find((room) => room.id === id)?.name}|${row}`);
      }
    }
    for (const name of ROOM_LIST) for (let row = 0; row < 6; row++) expect(seen.has(`${name}|${row}`), `${name} komt niet voor in rij ${row + 1}`).toBe(true);

    for (const width of widthsOf(page)) {
      await resize(page, width);
      for (const shift of shifts) {
        await showCrowd(page, roomsOf(span, shift), every);
        await expect(page.locator(".room-name"), "elke kamer heeft zijn naam op het bord").toHaveCount(6 * (6 / span));
        expect(await pawnProblems(page), `op ${width} breed, verschuiving ${shift}`).toEqual([]);
      }
    }
  });
}

// Elke breedte van het venster vanaf 390, ook rond de omslag van de camera (het bord is dan 480 pixels breed): de ene
// helft van de breedtes draait in het ene viewport-project, de andere helft in het andere.
const SWEEP = [390, 400, 420, 440, 460, 480, 490, 500, 510, 520, 540, 560, 600, 640, 700, 760, 800, 860, 899, 900, 901, 960, 1024, 1100, 1200, 1280];

for (const span of [1, 2] as const) {
  test(`UI-CHIP: met een pion in elke cel van een bord met kamers van ${span} cel${span === 1 ? "" : "len"} breed blijven pion, badge en kamernaam goed op elke breedte van het venster vanaf 390 (UI-MOBILE, UI-ROOM)`, async ({ page }) => {
    await openTestPuzzle(page, "feest-6x6");
    const every = Array.from({ length: 36 }, (_, index): Cell => [Math.floor(index / 6), index % 6]);
    const mine = SWEEP.filter((_, index) => (index % 2 === 0) === ((page.viewportSize()?.width ?? 0) < 800));
    const problems: string[] = [];
    for (const width of mine) {
      await resize(page, width);
      await showCrowd(page, roomsOf(span, 0), every);
      problems.push(...(await pawnProblems(page)).map((problem) => `${width} breed: ${problem}`));
    }
    expect(problems).toEqual([]);
  });
}

// --- UI-ICON, UI-CHIP: een pion op elk meubel waarop iemand kan staan -------------------------------------------

const OCCUPIABLE = (Object.keys(OBJECT_CATALOG) as ObjectType[]).filter(isOccupiable);

/** Zeven meubels waarop iemand kan staan, over één en meer cellen, ook in de cel met een kamernaam. */
function furnished(): Puzzle {
  const placed: Array<[ObjectType, Cell[]]> = [
    ["chair", [[0, 0]]],
    ["armchair", [[0, 3]]],
    ["sofa", [[2, 0], [2, 1]]],
    ["stool", [[2, 4]]],
    ["bed", [[4, 0], [4, 1]]],
    ["rug", [[4, 3], [4, 4], [5, 3], [5, 4]]],
    ["puddle", [[3, 2]]],
  ];
  return {
    ...golden("feest-6x6"),
    rooms: [{ id: "boven", name: "Bar" }, { id: "onder", name: "Hal" }],
    roomGrid: Array.from({ length: 6 }, (_, row) => Array.from({ length: 6 }, () => (row < 3 ? "boven" : "onder"))),
    objects: placed.map(([type, cells]) => ({ type, cells })),
  };
}

test("UI-ICON: er is een bord met elk van de 7 meubels waarop iemand kan staan (de proef zelf)", () => {
  expect(OCCUPIABLE.sort()).toEqual(furnished().objects.map(({ type }) => type).sort());
});

test("UI-CHIP: een pion op elk meubel waarop iemand kan staan, ook in de cel met de kamernaam, blijft binnen zijn cel; staat boven het meubel; en de cel noemt het meubel en de persoon (UI-ICON, UI-BOARD)", async ({ page }) => {
  await openTestPuzzle(page, "feest-6x6");
  const puzzle = furnished();
  const cells = freeCells(puzzle);
  for (const width of widthsOf(page)) {
    await resize(page, width);
    const placed = await showCrowd(page, puzzle, cells);
    expect(await pawnProblems(page), `op ${width} breed`).toEqual([]);
    for (const { type, cells: at } of puzzle.objects) {
      for (const [row, col] of at) {
        const index = cells.findIndex(([r, c]) => r === row && c === col);
        const who = placed.persons[index]?.name ?? "";
        const label = await cell(page, [row, col]).getAttribute("aria-label");
        expect(label, `${type} op [${row}, ${col}]`).toContain(`, ${OBJECT_NAMES[type]}, ${who}`);
      }
    }

    // De pion ligt over het meubel: de pixels in zijn schijfje zijn bijna allemaal anders dan zonder pion.
    await page.mouse.move(0, 0);
    const shown = await screenPixels(page);
    const hidden = await without(page, PAWN, () => screenPixels(page));
    const discs = await page.locator(PAWN).evaluateAll((chips) => chips.map((chip) => chip.getBoundingClientRect().toJSON() as { left: number; top: number; width: number; height: number }));
    for (const [index, disc] of discs.entries()) {
      const [mx, my, radius] = [disc.left + disc.width / 2, disc.top + disc.height / 2, disc.width / 2 - 2];
      const points = (await boardPoints(page)).filter(({ x, y }) => Math.hypot(x - mx, y - my) < radius);
      const over = changed(points, shown, hidden).length;
      expect(over / points.length, `${placed.persons[index]?.name}: de pion ligt niet over de cel`).toBeGreaterThan(0.6);
    }
  }
});

// --- UI-A11Y, UI-KEYS: focusrand, toegankelijke namen --------------------------------------------------------------

test("UI-A11Y: een cel met een pion toont haar focusrand rondom, ook de bovenste en de onderste rij, en in een cel met meubel of kamernaam; de pion bedekt de rand niet", async ({ page }) => {
  await openTestPuzzle(page, "feest-6x6");
  const puzzle = furnished();
  const cells = freeCells(puzzle);
  for (const width of widthsOf(page)) {
    await resize(page, width);
    await showCrowd(page, puzzle, cells);
    for (const at of [[0, 0], [0, 5], [2, 0], [3, 2], [5, 3], [5, 5]] as Cell[]) {
      await cell(page, at).focus();
      await page.keyboard.press("Shift+Tab");
      await page.keyboard.press("Tab");
      await expect(cell(page, at), `${at} heeft focus`).toBeFocused();
      expect(await hasFocusRing(page, at), `${at} op ${width} breed: focusrand`).toBe(true);
    }
  }
});

test("UI-KEYS: een pion is geen eigen bedieningsplek: hij ligt in de knop van zijn cel zonder zelf een knop, tabstop of tekst van de tekening te zijn, en de naam staat er één keer (UI-A11Y, UI-CHIP)", async ({ page }) => {
  await openTestPuzzle(page, "feest-6x6");
  await page.getByRole("button", { name: SHOW_SOLUTION, exact: true }).click();
  await expect(page.locator(PAWN)).toHaveCount(6);
  const found = await page.evaluate(() => {
    const board = document.querySelector(".board");
    return {
      // Eén tabstop op het bord.
      tabstops: board?.querySelectorAll("[tabindex='0']").length,
      pawns: [...document.querySelectorAll<HTMLElement>(".board .chip")].map((chip) => ({
        name: chip.getAttribute("aria-label"),
        letters: chip.querySelector(".chip-badge")?.textContent,
        text: chip.textContent,
        inside: chip.closest(".cell")?.tagName,
        interactive: chip.querySelectorAll("a, button, input, select, textarea, [tabindex], [role=button], [contenteditable]").length,
        selfTabindex: chip.hasAttribute("tabindex"),
        drawing: [...chip.querySelectorAll("svg")].map((svg) => ({ hidden: svg.getAttribute("aria-hidden"), named: svg.querySelector("title, desc, text") !== null || svg.hasAttribute("aria-label") })),
        cell: chip.closest(".cell")?.getAttribute("aria-label"),
      })),
    };
  });
  expect(found.tabstops).toBe(1);
  expect(found.pawns).toHaveLength(6);
  for (const pawn of found.pawns) {
    expect(pawn.inside, String(pawn.name)).toBe("BUTTON");
    // Alleen de badge is tekst: de tekening voegt er niets aan toe.
    expect(pawn.text, String(pawn.name)).toBe(pawn.letters);
    expect(pawn.interactive, String(pawn.name)).toBe(0);
    expect(pawn.selfTabindex, String(pawn.name)).toBe(false);
    expect(pawn.drawing, String(pawn.name)).toEqual([{ hidden: "true", named: false }]);
    // De cel noemt de persoon één keer, aan het eind (UI-BOARD).
    expect((pawn.cell ?? "").split(`${pawn.name}`).length - 1, String(pawn.name)).toBe(1);
    expect(pawn.cell, String(pawn.name)).toMatch(new RegExp(`, ${pawn.name}$`));
  }
  // Het dossier heeft geen badge: het portret zonder letters, de naam staat ernaast (UI-DOSSIER).
  for (const person of await page.locator(".person-card").all()) {
    expect(await person.locator(".person-select").textContent(), "de knop met het portret").toBe("");
    await expect(person.locator(".chip-badge")).toHaveCount(0);
  }
});

// --- UI-CHIP: alleen het slachtoffer heeft een eigen kleur ------------------------------------------------------

for (const name of GOLDEN_NAMES) {
  test(`UI-CHIP: op ${name} heeft alleen de pion van het slachtoffer de kleur van het slachtoffer, en staat zijn rol in tekst op zijn kaart (UI-A11Y)`, async ({ page }) => {
    await openTestPuzzle(page, name);
    await page.getByRole("button", { name: SHOW_SOLUTION, exact: true }).click();
    const colors = await page.locator(PAWN).evaluateAll((chips) =>
      chips.map((chip) => ({
        name: chip.getAttribute("aria-label") ?? "",
        fill: getComputedStyle(chip).backgroundColor,
        badge: getComputedStyle(chip.querySelector(".chip-badge") as Element).backgroundColor,
        letters: getComputedStyle(chip.querySelector(".chip-badge") as Element).color,
        victim: document.querySelector(`.person-card[data-person="${chip.getAttribute("aria-label")}"] .person-role`)?.textContent ?? "",
      })),
    );
    expect(colors.length).toBeGreaterThanOrEqual(4);
    const victims = colors.filter(({ victim }) => victim === "Slachtoffer");
    expect(victims).toHaveLength(1);
    const others = colors.filter(({ victim }) => victim !== "Slachtoffer");
    expect(others.map(({ victim }) => victim).every((role) => role === "Verdachte"), "rol in tekst").toBe(true);
    expect(new Set(others.map(({ fill }) => fill)).size, "de verdachten hebben één kleur").toBe(1);
    expect(new Set(others.map(({ badge }) => badge)).size).toBe(1);
    for (const { fill, badge } of colors) expect(badge).toBe(fill);
    // De letters zijn ook bij de kleur van het slachtoffer goed te lezen.
    for (const { name: who, letters, badge } of colors) expect(contrast(letters, badge), `${who}: contrast van de letters`).toBeGreaterThanOrEqual(4.5);
    expect(victims[0]?.fill).not.toBe(others[0]?.fill);
  });
}

// --- UI-LOCK, UI-SAVE: pionnen op een vergrendeld bord ----------------------------------------------------------

test("UI-LOCK: op een vergrendeld bord pakt een klik op het gezicht of de badge van een pion niemand op en kiest niemand, ook na herladen; de pionnen blijven staan (UI-CHIP)", async ({ page }) => {
  await openTestPuzzle(page, "feest-6x6");
  await page.getByRole("button", { name: SHOW_SOLUTION, exact: true }).click();
  await page.getByRole("button", { name: CHECK, exact: true }).click();
  const solved = page.getByRole("status");
  await expect(solved).toContainText("Opgelost.");
  for (const when of ["direct", "na herladen"]) {
    await showBoard(page);
    await expect(page.locator(PAWN), when).toHaveCount(6);
    await expect(solved, when).toContainText("Opgelost.");
    for (const chip of await page.locator(PAWN).all()) {
      const box = await chip.boundingBox();
      const badge = await chip.locator(".chip-badge").boundingBox();
      if (box === null || badge === null) throw new Error("geen pion in beeld");
      await page.mouse.click(box.x + box.width / 2, box.y + box.height * 0.4);
      await page.mouse.click(badge.x + badge.width / 2, badge.y + badge.height / 2);
    }
    await expect(page.locator(PAWN), when).toHaveCount(6);
    await expect(page.locator(".person-select[aria-pressed='true']"), when).toHaveCount(0);
    await expect(solved, when).toContainText("Opgelost.");
    await page.reload();
  }
});

// --- UI-SAVE: een bewaarde plaatsing op een blokkerend object levert geen pion op ------------------------------------

test("UI-SAVE: een bewaarde persoon op een cel met een blokkerend object is ongeldig: het bord begint leeg, zonder pion (besluit V63)", async ({ page }) => {
  const puzzle = await openTestPuzzle(page, "feest-6x6");
  const blocked = Array.from({ length: 36 }, (_, index): Cell => [Math.floor(index / 6), index % 6]).find((at) => !isFree(puzzle, at));
  if (blocked === undefined) throw new Error("feest-6x6 heeft geen blokkerend object");
  // Eerst één geldige plaatsing, zodat de bewaarde gegevens van deze puzzel bestaan.
  await card(page, "Femke").locator(".person-select").click();
  await cell(page, [1, 1]).click();
  const keys = await page.evaluate(() => Object.keys(localStorage));
  expect(keys.length).toBe(1);
  const key = keys[0] ?? "";
  const stored = await page.evaluate((storageKey) => localStorage.getItem(storageKey) ?? "", key);
  expect(stored).toContain("Femke");
  expect(stored.toLowerCase(), "er wordt niets over portretten of badges bewaard").not.toMatch(/portrait|chip|badge|svg/);
  const tampered = stored.replace(/"Femke":\[1,1\]/, `"Femke":[${blocked[0]},${blocked[1]}]`);
  expect(tampered).not.toBe(stored);
  await page.evaluate(([storageKey, value]) => localStorage.setItem(storageKey as string, value as string), [key, tampered]);
  await page.reload();
  await expect(page.locator(PAWN)).toHaveCount(0);
});

// --- ALG: verwijzingen in de tekeningen ----------------------------------------------------------------------------

test("ALG: na veel plaatsen, verplaatsen en oppakken staat elk id van de pagina één keer en wijst elke verwijzing naar een bestaand element", async ({ page }) => {
  await openTestPuzzle(page, "feest-6x6");
  const spots: Cell[] = [[0, 3], [1, 1], [2, 5], [3, 0], [4, 4], [5, 2]];
  const names = ["Koen", "Femke", "Tess", "Eva", "Ruben", "Joost"];
  for (let round = 0; round < 6; round++) {
    for (const [index, name] of names.entries()) {
      await card(page, name).locator(".person-select").click();
      await cell(page, spots[(index + round) % 6] as Cell).click();
    }
    await cell(page, spots[round] as Cell).click();
  }
  const references = await page.evaluate(() => {
    const ids = [...document.querySelectorAll("[id]")].map(({ id }) => id);
    const targets = [...document.querySelectorAll("*")].flatMap((element) =>
      [...element.attributes].flatMap(({ name, value }) => {
        const urls = [...value.matchAll(/url\(\s*['"]?#([^)'"\s]+)/g)].map((match) => match[1] ?? "");
        return name === "href" || name === "xlink:href" ? (value.startsWith("#") ? [...urls, value.slice(1)] : urls) : urls;
      }),
    );
    return { ids, missing: targets.filter((target) => document.getElementById(target) === null) };
  });
  expect(new Set(references.ids).size).toBe(references.ids.length);
  expect(references.missing).toEqual([]);
});
