import type { Cell, Puzzle } from "../src/model/puzzle.js";
import { BOARD_VIEWS } from "../src/ui/board-drawing.js";
import { roomLightPaths } from "../src/ui/room-light.js";
import { drawnCell, pointIn } from "./bord.js";
import type { Page } from "./fixtures.js";

/*
 * Welke kamer oplicht (spec UI-LIGHT), gelezen uit de drie lagen van de tekening (`d` van `path.light-*`) en vergeleken
 * met het licht dat `roomLightPaths` voor een kamer maakt. Dat die lagen op het scherm de kern en de vloer zijn,
 * bewijst kamer-oplichten.spec.ts met pixels.
 */

/** De kamers die oplichten volgens de lagen van de tekening; "?" als er licht ligt dat bij geen enkele kamer past. */
export async function litRooms(page: Page, puzzle: Puzzle): Promise<string[]> {
  const layers = await page.evaluate(
    (names) => names.map((view) => ["floor", "wall", "core"].map((layer) => document.querySelector(`.board-drawing.view-${view} .light-${layer}`)?.getAttribute("d") ?? null)),
    BOARD_VIEWS.map((view) => view.name),
  );
  const none = layers.every((view) => view.every((d) => d === ""));
  const rooms = puzzle.rooms.filter(({ id }) =>
    BOARD_VIEWS.every((view, index) => {
      const { floor, wall, core } = roomLightPaths(puzzle, id, view);
      return JSON.stringify(layers[index]) === JSON.stringify([floor, wall, core]);
    }),
  );
  return none ? [] : rooms.length === 0 ? ["?"] : rooms.map(({ id }) => id);
}

/** Zet de muis op een plek in een cel, zonder te klikken. */
export async function pointAt(page: Page, at: Cell, along = 0.5, down = 0.6): Promise<void> {
  const { x, y } = pointIn(await drawnCell(page, at), along, down);
  await page.mouse.move(x, y);
}
