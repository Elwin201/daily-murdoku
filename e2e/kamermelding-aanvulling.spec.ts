import { isObjectType, isOccupiable } from "../src/model/catalog.js";
import { parsePuzzle, type Cell, type Puzzle } from "../src/model/puzzle.js";
import { expect, test, type Page } from "./fixtures.js";
import { openTestPuzzle } from "./testpuzzels.js";

/*
 * Aanvulling op e2e/kamermelding.spec.ts (spec UI-CHECK, UI-MESSAGE, UI-LOCK, UI-MOBILE, besluit V91;
 * story #203): van de kamermelding naar "Opgelost", de melding op een smal scherm, en de melding op de
 * puzzel van de dag. Die laatste test moet elke dag blijven kloppen: hij leest de puzzel van de pagina
 * en zoekt zelf een plaatsing, zonder oplossing en zonder vaste puzzel.
 */
const CHECK = "Controleer oplossing";

function button(page: Page, name: string) {
  return page.getByRole("button", { name, exact: true });
}

function cell(page: Page, [row, col]: Cell) {
  return page.getByRole("button", { name: new RegExp(`^Rij ${row + 1}, kolom ${col + 1},`) });
}

/** Zet iedereen met de hand op zijn cel (UI-SELECT, UI-PLACE). */
async function place(page: Page, placements: Record<string, Cell>): Promise<void> {
  for (const [name, at] of Object.entries(placements)) {
    await button(page, name).click();
    await cell(page, at).click();
    await expect(cell(page, at)).toHaveAccessibleName(new RegExp(`, ${name}(,|$)`));
  }
}

const THREE = { Anna: [4, 1], Noor: [2, 2], Sem: [0, 0], Lars: [1, 4], Esther: [3, 5], Thijs: [5, 3] } satisfies Record<string, Cell>;
const THREE_MESSAGE = "Dat klopt nog niet. In de kamer van Anna staan drie mensen: Anna, Noor en Sem. Het moeten er precies twee zijn.";
const VILLA_SOLVED = "Opgelost. Noor stond als enige met Anna in de Balzaal: Noor is de moordenaar.";

test("UI-LOCK: na de kamermelding is het bord niet vergrendeld: wie de plaatsing herstelt, krijgt \"Opgelost.\", en dat blijft na herladen (V91, V64)", async ({ page }) => {
  await openTestPuzzle(page, "villa-6x6");
  await place(page, THREE);
  await button(page, CHECK).click();
  await expect(page.getByRole("status")).toHaveText(THREE_MESSAGE);

  // Van P naar de oplossing van villa-6x6: Esther [0,3], Sem [3,5], Thijs [5,0].
  await place(page, { Esther: [0, 3], Sem: [3, 5], Thijs: [5, 0] });
  await expect(page.getByRole("status")).toHaveText("");
  await button(page, CHECK).click();
  await expect(page.getByRole("status")).toHaveText(VILLA_SOLVED);

  await button(page, "Lars").click();
  await expect(button(page, "Lars")).toHaveAttribute("aria-pressed", "false");
  await page.reload();
  await expect(page.getByRole("status")).toHaveText(VILLA_SOLVED);
});

test("UI-MOBILE: een kamermelding met vier namen past in de breedte van het scherm en wordt niet afgekapt (feest-6x6, T-7)", async ({ page }) => {
  await openTestPuzzle(page, "feest-6x6");
  await place(page, { Eva: [2, 0], Joost: [3, 1], Ruben: [4, 2], Koen: [5, 3], Femke: [0, 4], Tess: [1, 5] });
  await button(page, CHECK).click();
  const status = page.getByRole("status");
  await expect(status).toHaveText("Dat klopt nog niet. In de kamer van Eva staan vier mensen: Eva, Joost, Koen en Ruben. Het moeten er precies twee zijn.");

  const { scrollWidth, innerWidth } = await page.evaluate(() => ({ scrollWidth: document.documentElement.scrollWidth, innerWidth: window.innerWidth }));
  expect(scrollWidth).toBeLessThanOrEqual(innerWidth);
  const box = await status.boundingBox();
  expect(box).not.toBeNull();
  expect((box?.x ?? 0) + (box?.width ?? 0)).toBeLessThanOrEqual(innerWidth);
  // Niet afgekapt: de inhoud past in het vak van de regio.
  expect(await status.evaluate((element) => element.scrollWidth <= element.clientWidth + 1 && element.scrollHeight <= element.clientHeight + 1)).toBe(true);
});

/** De volgende dag in het venster van de startpagina: de puzzel van een datum zonder oplossing (G-4). */
async function dailyPuzzle(page: Page): Promise<Puzzle> {
  await page.goto("/");
  const text = await page.locator("#daily-puzzles").textContent();
  const data = JSON.parse(text ?? "{}") as Record<string, unknown>;
  const [date] = Object.keys(data);
  if (date === undefined) throw new Error("de startpagina heeft geen puzzels");
  await page.clock.setFixedTime(new Date(`${date}T11:00:00Z`));
  await page.goto("/");
  const parsed = parsePuzzle(JSON.stringify(data[date]));
  if (!parsed.ok) throw new Error("de puzzel van de dag is niet in te lezen");
  return parsed.value;
}

/**
 * Een volledige plaatsing met één persoon per rij en kolom, zonder iemand op een blokkerend object, waarin de
 * kamer van het slachtoffer `count` personen heeft. Zoekt diepte-eerst, in een vaste volgorde.
 */
function findPlacement(puzzle: Puzzle, count: (inVictimRoom: number) => boolean): Record<string, Cell> | undefined {
  const blocked = new Set(puzzle.objects.filter((object) => isObjectType(object.type) && !isOccupiable(object.type)).flatMap((object) => object.cells.map(([r, c]) => `${r},${c}`)));
  const people = [...puzzle.persons].sort((a, b) => Number(b.role === "victim") - Number(a.role === "victim"));
  const rooms = puzzle.roomGrid;
  const chosen: Cell[] = [];
  const search = (index: number, rows: Set<number>, cols: Set<number>): Record<string, Cell> | undefined => {
    if (index === people.length) {
      const victimRoom = rooms[chosen[0]?.[0] ?? 0]?.[chosen[0]?.[1] ?? 0];
      const inRoom = chosen.filter(([r, c]) => rooms[r]?.[c] === victimRoom).length;
      return count(inRoom) ? Object.fromEntries(people.map((person, i) => [person.name, chosen[i] as Cell])) : undefined;
    }
    for (let r = 0; r < puzzle.size; r++) {
      if (rows.has(r)) continue;
      for (let c = 0; c < puzzle.size; c++) {
        if (cols.has(c) || blocked.has(`${r},${c}`)) continue;
        chosen.push([r, c]);
        const found = search(index + 1, new Set(rows).add(r), new Set(cols).add(c));
        chosen.pop();
        if (found !== undefined) return found;
      }
    }
    return undefined;
  };
  return search(0, new Set(), new Set());
}

test("UI-CHECK: de puzzel van de dag geeft de kamermelding met de namen in de volgorde van het dossier, zonder oplossing (R-KILL-1, G-4)", async ({ page }) => {
  const puzzle = await dailyPuzzle(page);
  const victim = puzzle.persons.find(({ role }) => role === "victim")?.name ?? "";
  // Liefst drie of meer personen in de kamer van het slachtoffer, anders hij alleen.
  const crowded = findPlacement(puzzle, (n) => n >= 3);
  const placement = crowded ?? findPlacement(puzzle, (n) => n === 1);
  if (placement === undefined) throw new Error("er is geen plaatsing met een fout aantal in de kamer van het slachtoffer");

  const roomOf = ([r, c]: Cell): string | undefined => puzzle.roomGrid[r]?.[c];
  const victimRoom = roomOf(placement[victim] as Cell);
  const inRoom = puzzle.persons.filter(({ name, role }) => role === "suspect" && roomOf(placement[name] as Cell) === victimRoom).map(({ name }) => name);
  const words = ["", "", "twee", "drie", "vier", "vijf", "zes"];
  const names = [victim, ...inRoom];
  const expected =
    inRoom.length === 0
      ? `Dat klopt nog niet. ${victim} staat alleen in een kamer. Er moet precies één verdachte bij staan.`
      : `Dat klopt nog niet. In de kamer van ${victim} staan ${words[names.length]} mensen: ${names.slice(0, -1).join(", ")} en ${names.at(-1)}. Het moeten er precies twee zijn.`;

  await place(page, placement);
  await button(page, CHECK).click();
  await expect(page.getByRole("status")).toHaveText(expected);
});
