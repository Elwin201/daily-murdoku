import type { Cell, Puzzle } from "../model/puzzle.js";
import { type BoardView, type Side, shape, wallShape } from "./board-drawing.js";
import { projectBoard } from "./board-projection.js";

/*
 * De kamer die oplicht (spec UI-LIGHT, besluit V92): welke kamer aan de beurt is, en hoe haar licht op het schuine bord
 * ligt. Het licht is een gloed op de vloer en een lichte kern in de muur rond de hele kamer, in drie lagen van de tekening
 * onder de cellen (board-drawing.ts). De stijl staat in board-css.ts; room-light-page.ts koppelt het aan de pagina.
 *
 * Deze code draait ook in de browser: ze importeert alleen uit src/ui/ en src/model/, zonder DOM.
 */

/** Waardoor een kamer oplicht: de muis of een pen wijst een cel aan, een cel heeft een zichtbare focusrand, of een vinger tikte op een cel. */
export type LightSource = "pointer" | "focus" | "tap";

/** Zo lang licht een kamer op na een tik, in milliseconden: minstens 1 en hoogstens 3 seconden; de precieze tijd is een bouwkeuze. */
export const TAP_LIGHT_MS = 2000;

/** Wat er nu geldt, met de cel erbij: wat het laatst begon of van cel veranderde staat achteraan. */
export type LightClaims = ReadonlyArray<{ readonly source: LightSource; readonly cell: Cell }>;

/** `source` geldt nu voor `cell`, of zonder `cell` niet meer. Gold ze al voor die cel, dan verandert er niets, behalve bij een tik: elke tik begint opnieuw. */
export function claimLight(claims: LightClaims, source: LightSource, cell: Cell | undefined): LightClaims {
  const now = claims.find((claim) => claim.source === source)?.cell;
  if (source !== "tap" && now?.[0] === cell?.[0] && now?.[1] === cell?.[1]) return claims;
  const others = claims.filter((claim) => claim.source !== source);
  return cell === undefined ? others : [...others, { source, cell }];
}

/**
 * Het kamer-id van de kamer die oplicht, of `undefined` als er geen oplicht. `messageCell` is de cel van het slachtoffer
 * zolang de kamermelding er staat (`roomMessageCell`): haar kamer licht alleen op als er verder niets geldt.
 */
export function litRoom(puzzle: Puzzle, claims: LightClaims, messageCell?: Cell): string | undefined {
  const cell = claims.at(-1)?.cell ?? messageCell;
  return cell === undefined ? undefined : puzzle.roomGrid[cell[0]]?.[cell[1]];
}

/** De zijden rond een kamer: tussen een cel van de kamer en een cel erbuiten, en waar de kamer aan de rand van het bord ligt. */
export function roomSides({ roomGrid }: Puzzle, room: string): Side[] {
  const inRoom = (row: number, col: number): boolean => roomGrid[row]?.[col] === room;
  return roomGrid.flatMap((line, row) =>
    line.flatMap((_, col): Side[] => {
      if (!inRoom(row, col)) return [];
      const sides: Side[] = [];
      if (!inRoom(row - 1, col)) sides.push([col, row, col + 1, row]);
      if (!inRoom(row + 1, col)) sides.push([col, row + 1, col + 1, row + 1]);
      if (!inRoom(row, col - 1)) sides.push([col, row, col, row + 1]);
      if (!inRoom(row, col + 1)) sides.push([col + 1, row, col + 1, row + 1]);
      return sides;
    }),
  );
}

/**
 * De dikte van de muur rond een kamer die oplicht, en die van zijn kern, in ontwerpeenheden (`wallShape`). De muur is iets
 * dikker dan anders (10): zo blijft er ook op een telefoon aan beide kanten van de kern een donkere strook over.
 */
const LIT_WALL = 13;
const LIT_CORE = 7;

/**
 * Het licht van een kamer in het beeld `view`: per laag van de tekening (`path.light-floor`, `path.light-wall` en
 * `path.light-core`) de inhoud van haar `d`. Zonder kamer zijn ze leeg.
 */
export function roomLightPaths(puzzle: Puzzle, room: string | undefined, view: BoardView): Record<"floor" | "wall" | "core", string> {
  if (room === undefined) return { floor: "", wall: "", core: "" };
  const projection = projectBoard(puzzle.size, view.width);
  const sides = roomSides(puzzle, room);
  const walls = (thickness: number): string => sides.map((side) => wallShape(projection, side, thickness)).join("");
  return {
    floor: projection.cells.flatMap((line, row) => line.filter((_, col) => puzzle.roomGrid[row]?.[col] === room)).map(shape).join(""),
    wall: walls(LIT_WALL),
    core: walls(LIT_CORE),
  };
}
