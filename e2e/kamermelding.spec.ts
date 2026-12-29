import type { Cell } from "../src/model/puzzle.js";
import { expect, test, type Page } from "./fixtures.js";
import { openTestPuzzle } from "./testpuzzels.js";

/*
 * De kamermelding in een echte browser (spec UI-CHECK, UI-MESSAGE, besluit V91; story #203): staan er
 * niet precies twee personen in de kamer van het slachtoffer, dan zegt de controle dat, met de namen.
 * De melding loopt niet af: de timer zit in src/ui/play-session.ts en is alleen hier te bewijzen. De
 * teksten zelf en welke melding voorgaat, staan in src/ui/check-placement.test.ts.
 */
const CHECK = "Controleer oplossing";
const NOT_SOLVED = "Dat klopt nog niet. Loop de clues nog eens na.";
const VILLA = "villa-6x6";

/** Plaatsing P: voldoet aan R-PLACE, met drie personen in de Balzaal, de kamer van Anna. */
const THREE = { Anna: [4, 1], Noor: [2, 2], Sem: [0, 0], Lars: [1, 4], Esther: [3, 5], Thijs: [5, 3] } satisfies Record<string, Cell>;
const THREE_MESSAGE = "Dat klopt nog niet. In de kamer van Anna staan drie mensen: Anna, Noor en Sem. Het moeten er precies twee zijn.";
const ALONE = { Lotte: [5, 0], Lucas: [2, 1], Sophie: [1, 2], Julia: [3, 3], Pieter: [4, 4], Henk: [0, 5] } satisfies Record<string, Cell>;
const ALONE_MESSAGE = "Dat klopt nog niet. Lotte staat alleen in een kamer. Er moet precies één verdachte bij staan.";

function button(page: Page, name: string) {
  return page.getByRole("button", { name, exact: true });
}

/** De knop van een cel, gevonden op het begin van haar toegankelijke naam (UI-COORD). */
function cell(page: Page, [row, col]: Cell) {
  return page.getByRole("button", { name: new RegExp(`^Rij ${row + 1}, kolom ${col + 1},`) });
}

function status(page: Page) {
  return page.getByRole("status");
}

/** Zet iedereen met de hand op zijn cel (UI-SELECT, UI-PLACE) en klikt op "Controleer oplossing". */
async function placeAndCheck(page: Page, placements: Record<string, Cell>): Promise<void> {
  for (const [name, at] of Object.entries(placements)) {
    await button(page, name).click();
    await cell(page, at).click();
    await expect(cell(page, at)).toHaveAccessibleName(new RegExp(`, ${name}(,|$)`));
  }
  await button(page, CHECK).click();
}

/** villa-6x6 met plaatsing P en de kamermelding in de statusregio. */
async function openWithRoomMessage(page: Page): Promise<void> {
  await openTestPuzzle(page, VILLA);
  await placeAndCheck(page, THREE);
  await expect(status(page)).toHaveText(THREE_MESSAGE);
}

test(`UI-CHECK: drie personen in de kamer van het slachtoffer: "${THREE_MESSAGE}", en het bord is niet vergrendeld (R-KILL-1, T-7)`, async ({ page }) => {
  await openWithRoomMessage(page);
  await expect(status(page)).toBeVisible();

  await button(page, "Lars").click();
  await expect(button(page, "Lars")).toHaveAttribute("aria-pressed", "true");
});

test(`UI-CHECK: het slachtoffer staat alleen: "${ALONE_MESSAGE}" (R-KILL-1)`, async ({ page }) => {
  await openTestPuzzle(page, "landhuis-6x6");
  await placeAndCheck(page, ALONE);
  await expect(status(page)).toHaveText(ALONE_MESSAGE);
});

test(`UI-CHECK: een dubbele rij en kolom gaan voor: plaatsing P met Thijs op [4, 2] geeft "${NOT_SOLVED}" (R-PLACE-1, R-PLACE-2)`, async ({ page }) => {
  await openTestPuzzle(page, VILLA);
  await placeAndCheck(page, { ...THREE, Thijs: [4, 2] });
  await expect(status(page)).toHaveText(NOT_SOLVED);
});

test("UI-MESSAGE: de kamermelding verdwijnt niet vanzelf: na 11 seconden en een afgevinkte clue staat ze er nog (UI-TICK, besluit V91)", async ({ page }) => {
  await page.clock.install({ time: new Date("2026-12-29T12:00:00Z") });
  await openTestPuzzle(page, VILLA);
  await page.clock.pauseAt(new Date("2026-12-29T13:00:00Z"));
  await placeAndCheck(page, THREE);
  await expect(status(page)).toHaveText(THREE_MESSAGE);

  await page.clock.runFor(11_000);
  await page.getByRole("checkbox", { name: "Was alleen met de moordenaar.", exact: true }).check();
  await expect(status(page)).toHaveText(THREE_MESSAGE);
  await page.clock.runFor(11_000);
  await expect(status(page)).toHaveText(THREE_MESSAGE);
});

for (const [step, act, message] of [
  ["een persoon kiezen", (page: Page) => button(page, "Lars").click(), ""],
  ["een persoon van het bord oppakken", (page: Page) => cell(page, [2, 2]).click(), ""],
  ['"Wis het bord"', (page: Page) => button(page, "Wis het bord").click(), ""],
  ['"Geef een hint"', (page: Page) => button(page, "Geef een hint").click(), "Hint: er staat iemand op een verkeerd vak."],
  ["een klik op een blokkerend object", (page: Page) => cell(page, [2, 5]).click(), "Op dit object kan niemand staan."],
] as const) {
  test(`UI-MESSAGE: ${step} haalt de kamermelding weg; daarna staat er "${message}"`, async ({ page }) => {
    await openWithRoomMessage(page);
    await act(page);
    await expect(status(page)).toHaveText(message);
  });
}

test("UI-SAVE: de kamermelding wordt niet bewaard: na herladen is de statusregio leeg en staat iedereen er nog", async ({ page }) => {
  await openWithRoomMessage(page);

  await page.reload();

  for (const [name, at] of Object.entries(THREE)) {
    await expect(cell(page, at)).toHaveAccessibleName(new RegExp(`, ${name}(,|$)`));
  }
  await expect(status(page)).toHaveText("");
});
