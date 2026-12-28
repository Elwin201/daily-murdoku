import type { Puzzle } from "../src/model/puzzle.js";
import { BOARD_CSS, FOCUS_COLOR } from "../src/ui/board-css.js";
import { PATTERN_PALETTE, ROOM_PALETTE } from "../src/ui/board-drawing.js";
import { renderBoard } from "../src/ui/board.js";
import { INK } from "../src/ui/style.js";
import { renderMediumPage, renderPage, renderPreviewStartPage, renderPuzzlePage } from "../src/site.js";
import { type Rgb, colorDistance, drawnCells, hexToRgb, pointIn, screenPixels, type DrawnCell } from "./bord.js";
import { showOwnPage } from "./eigen-pagina.js";
import { expect, test, type Page } from "./fixtures.js";
import { golden } from "./testpuzzels.js";

/*
 * Aanvulling op vloerpatronen.spec.ts (story #173; spec UI-ROOM, UI-WALL, UI-A11Y): wat die meting niet vangt.
 * - De muur ligt op elk patroon over zijn hele lengte in de kleur van de inkt: het patroon schildert er niet overheen.
 *   De metingen van de lijnen (schuin-bord-lijnen.ts) zetten het patroon even weg, dus zij zien dat niet.
 * - De vloer van een gewone cel heeft precies de kleur van de kamer en de toon van haar patroon: geen andere tint.
 * - De focusrand van elke pagina van de site waar iets de focus krijgt (de kleur is voor het hele huis veranderd) heeft minstens 3 : 1 met het vlak
 *   waarop hij ligt, en langs een muur is hij van de muur te onderscheiden.
 *
 * Geen verzoek naar de site: de borden en de pagina's staan in een lege pagina.
 */

/** Per patroon een kamernaam die het heeft. */
const ROOM_BY_PATTERN: ReadonlyArray<readonly [pattern: string, room: string]> = [
  ["planken", "Woonkamer"],
  ["schaakbordtegels", "Keuken"],
  ["grote ruiten", "Balzaal"],
  ["tapijt met kleine ruitjes", "Hal"],
  ["blokparket", "Bibliotheek"],
  ["natuursteen", "Kelder"],
  ["grote vierkante tegels", "Serre"],
  ["stippen", "Speelkamer"],
];

/** Een bord van 6 × 6 met in elke kolom een eigen kamer, allemaal met deze naam: zes kamers met kleur 0 tot en met 5. */
async function showColumns(page: Page, name: string): Promise<void> {
  const puzzle: Puzzle = {
    ...golden("feest-6x6"),
    rooms: Array.from({ length: 6 }, (_, index) => ({ id: `k${index}`, name })),
    roomGrid: Array.from({ length: 6 }, () => Array.from({ length: 6 }, (__, col) => `k${col}`)),
    objects: [],
  };
  await showOwnPage(page, `${BOARD_CSS}.furniture{visibility:hidden}`, renderBoard(puzzle));
}

const ink = hexToRgb(INK);

for (const [pattern, room] of ROOM_BY_PATTERN) {
  test(`UI-WALL: op ${pattern} ligt elke muur tussen twee kamers, en die rond het bord, over zijn hele lengte in de kleur van de inkt: het patroon schildert er niet overheen (UI-ROOM)`, async ({ page }) => {
    await showColumns(page, room);
    const cells = await drawnCells(page);
    const pixels = await screenPixels(page);
    const cell = (row: number, col: number): DrawnCell => cells[row * 6 + col] as DrawnCell;
    const walls: Array<[string, Array<{ x: number; y: number }>]> = [];
    for (let col = 0; col < 5; col++) {
      for (let row = 0; row < 6; row++) walls.push([`kolom ${col + 1} en ${col + 2}, rij ${row + 1}`, Array.from({ length: 19 }, (_, index) => pointIn(cell(row, col), 1, 0.05 + index * 0.05))]);
    }
    for (let col = 0; col < 6; col++) {
      walls.push([`bovenrand, kolom ${col + 1}`, Array.from({ length: 19 }, (_, index) => pointIn(cell(0, col), 0.05 + index * 0.05, 0))]);
      walls.push([`onderrand, kolom ${col + 1}`, Array.from({ length: 19 }, (_, index) => pointIn(cell(5, col), 0.05 + index * 0.05, 1))]);
    }
    for (const [name, points] of walls) {
      for (const { x, y } of points) {
        // Het midden van de muur, en een pixel ernaast aan beide kanten: daar zou de tekening van een cel liggen.
        for (const [dx, dy] of [[0, 0], [-1, 0], [1, 0], [0, -1], [0, 1]] as const) {
          expect(colorDistance(pixels({ x: x + dx, y: y + dy }), ink), `${name} bij (${x.toFixed(1)}, ${y.toFixed(1)}) ${dx},${dy}`).toBeLessThanOrEqual(3);
        }
      }
    }
  });
}

test("UI-ROOM: de vloer van een gewone cel heeft overal precies de kleur van haar kamer of de toon van haar patroon, bij elk van de 8 patronen en elk van de 6 kleuren van het bord", async ({ page }) => {
  for (const [pattern, room] of ROOM_BY_PATTERN) {
    await showColumns(page, room);
    const cells = await drawnCells(page);
    const pixels = await screenPixels(page);
    for (let col = 0; col < 6; col++) {
      const cell = cells[2 * 6 + col] as DrawnCell;
      const [color, tone] = [ROOM_PALETTE, PATTERN_PALETTE].map((palette) => hexToRgb(palette[col] ?? "")) as [Rgb, Rgb];
      const floor: Rgb[] = Array.from({ length: 24 * 24 }, (_, index) => pixels(pointIn(cell, 0.15 + (0.7 * (index % 24)) / 23, 0.15 + (0.7 * Math.floor(index / 24)) / 23)));
      const share = (wanted: Rgb): number => floor.filter((pixel) => colorDistance(pixel, wanted) <= 2).length / floor.length;
      // Een dunne lijn van het patroon (een halve pixel) geeft aan zijn randen mengtinten: die liggen op de lijn van de kamerkleur naar de toon.
      const axis = tone.map((value, index) => value - (color[index] ?? 0));
      const length = axis.reduce((sum, value) => sum + value * value, 0);
      const parts = floor.map((pixel) => pixel.reduce((sum, value, index) => sum + (value - (color[index] ?? 0)) * (axis[index] ?? 0), 0) / length);
      const onAxis = floor.filter((pixel, at) => {
        const part = parts[at] ?? 0;
        const away = Math.max(...pixel.map((value, index) => Math.abs(value - ((color[index] ?? 0) + part * (axis[index] ?? 0)))));
        return part >= -0.05 && part <= 1.05 && away <= 3;
      }).length;
      expect(onAxis / floor.length, `${pattern}, kleur ${col}: tinten buiten kleur en toon`).toBeGreaterThanOrEqual(0.98);
      expect(share(color), `${pattern}, kleur ${col}: de kamerkleur`).toBeGreaterThanOrEqual(0.2);
      // De toon zelf is er ook in zijn volle kracht (een dunne lijn van een halve pixel haalt hem niet helemaal), niet alleen als mengtint:
      // een patroon dat half doorschijnt valt hier door de mand.
      expect(Math.max(...parts), `${pattern}, kleur ${col}: de toon van het patroon`).toBeGreaterThanOrEqual(0.6);
      expect(parts.filter((part) => part >= 0.5).length / parts.length, `${pattern}, kleur ${col}: de plekken met de toon`).toBeGreaterThanOrEqual(0.02);
    }
  }
});

test("UI-A11Y: de focusrand langs een muur is van de muur te onderscheiden: op de cel ernaast ligt hij blauw in de pixels, en de muur is nog de inkt", async ({ page }) => {
  await showColumns(page, "Keuken");
  const target = page.locator('.cell[data-row="2"][data-col="3"]');
  await target.focus();
  const cells = await drawnCells(page);
  const pixels = await screenPixels(page);
  const cell = cells[2 * 6 + 3] as DrawnCell;
  const blue = hexToRgb(FOCUS_COLOR);
  for (const along of [0.3, 0.5, 0.7]) {
    const edge = pointIn(cell, 0, along);
    expect(colorDistance(pixels({ x: edge.x + 2, y: edge.y }), blue), "de rand").toBeLessThan(40);
    expect(colorDistance(pixels({ x: edge.x - 0.5, y: edge.y }), ink), "de muur").toBeLessThanOrEqual(3);
    expect(colorDistance(pixels({ x: edge.x + 2, y: edge.y }), pixels({ x: edge.x - 0.5, y: edge.y })), "rand en muur").toBeGreaterThanOrEqual(60);
  }
});

// --- De focusrand van de pagina's -----------------------------------------------------------------------

function contrast(a: Rgb, b: Rgb): number {
  const linear = (value: number): number => (value / 255 <= 0.04045 ? value / 255 / 12.92 : ((value / 255 + 0.055) / 1.055) ** 2.4);
  const light = ([r, g, b]: Rgb): number => 0.2126 * linear(r) + 0.7152 * linear(g) + 0.0722 * linear(b);
  const [first, second] = [light(a) + 0.05, light(b) + 0.05];
  return Math.max(first, second) / Math.min(first, second);
}

/**
 * De pagina's met iets dat de focus krijgt. De pagina met de spelregels staat er niet bij: ze heeft geen link, knop of
 * veld, dus er is daar geen focusrand te meten.
 */
const SITE_PAGES: ReadonlyArray<readonly [name: string, html: () => string]> = [
  ["de startpagina", () => renderPage()],
  ["de pagina van de gemiddelde puzzel", () => renderMediumPage()],
  ["de startpagina van een preview-build", () => renderPreviewStartPage(["landhuis-6x6"])],
  ["een puzzelpagina", () => renderPuzzlePage("landhuis-6x6", golden("landhuis-6x6"))],
];

for (const [name, html] of SITE_PAGES) {
  test(`UI-A11Y: op ${name} heeft elk element dat de focus krijgt een rand van minstens 3 pixels met minstens 3 : 1 met het vlak waarop hij ligt`, async ({ page }) => {
    await page.setContent(html());
    const focused: Array<{ key: string; width: number; style: string; color: Rgb; surface: Rgb }> = [];
    const seen = new Set<string>();
    for (let step = 0; step < 90; step++) {
      await page.keyboard.press("Tab");
      const found = await page.evaluate(() => {
        const element = document.activeElement;
        if (element === null || element === document.body || !element.matches(":focus-visible") || element.classList.contains("cell")) return null;
        const style = getComputedStyle(element);
        const parse = (value: string): number[] => (value.match(/[\d.]+/g) ?? []).map(Number);
        // Het vlak waarop de rand ligt: de eerste achtergrond om het element heen (de rand ligt buiten het element).
        let surface = [0, 0, 0, 0];
        for (let parent = element.parentElement; parent !== null; parent = parent.parentElement) {
          const background = parse(getComputedStyle(parent).backgroundColor);
          if ((background[3] ?? 1) > 0) {
            surface = [background[0] ?? 0, background[1] ?? 0, background[2] ?? 0, background[3] ?? 1];
            break;
          }
        }
        const color = parse(style.outlineColor);
        return {
          key: `${element.tagName} ${element.getAttribute("aria-label") ?? element.textContent?.trim().slice(0, 40) ?? ""} ${element.className}`,
          width: Number.parseFloat(style.outlineWidth),
          style: style.outlineStyle,
          color: [color[0] ?? 0, color[1] ?? 0, color[2] ?? 0] as Rgb,
          surface: [surface[0] ?? 0, surface[1] ?? 0, surface[2] ?? 0] as Rgb,
          opaque: surface[3] === 1,
        };
      });
      if (found === null) continue;
      if (seen.has(found.key)) break;
      seen.add(found.key);
      focused.push(found);
    }
    expect(focused.length, "de pagina heeft elementen die de focus krijgen").toBeGreaterThan(0);
    for (const { key, width, style, color, surface } of focused) {
      expect(style, key).toBe("solid");
      expect(width, key).toBeGreaterThanOrEqual(3);
      expect(contrast(color, surface), `${key}: ${color.join(",")} op ${surface.join(",")}`).toBeGreaterThanOrEqual(3);
    }
  });
}
