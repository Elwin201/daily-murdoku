import type { ObjectType } from "../model/catalog.js";
import type { Direction } from "../model/clue.js";
import type { Cell, Puzzle } from "../model/puzzle.js";

/*
 * De begrippen uit spec §4.1 die over cellen gaan: de kamer en het object van een cel,
 * orthogonale buren, "naast", "hoek van een kamer" en de richtingen boven, onder, links en
 * rechts. Generator, solver en verifier gebruiken dezelfde, hier geteste betekenis (S-2).
 *
 * De functies gaan uit van een puzzel die door `validatePuzzle` is gekomen en valideren
 * zelf niets. Een cel buiten het raster mag wel: die heeft geen kamer en geen object.
 */

/** `room(cel)`: het id van de kamer van de cel, of `undefined` voor een cel buiten het raster. */
export function roomAt(puzzle: Puzzle, [r, c]: Cell): string | undefined {
  return puzzle.roomGrid[r]?.[c];
}

/** `object(cel)`: het type van het object dat de cel beslaat (R-OBJ-3), of `undefined` voor een lege cel. */
export function objectTypeAt(puzzle: Puzzle, [r, c]: Cell): ObjectType | undefined {
  return puzzle.objects.find((object) => object.cells.some(([objectRow, objectCol]) => objectRow === r && objectCol === c))
    ?.type;
}

/** `orthNeighbours(cel)`: de cellen direct boven, onder, links en rechts. Ze kunnen buiten het raster liggen. */
export function orthNeighbours([r, c]: Cell): Cell[] {
  return [
    [r - 1, c],
    [r + 1, c],
    [r, c - 1],
    [r, c + 1],
  ];
}

/**
 * §4.1 naast: `b` ligt naast `a` als `b` een orthogonale buur van `a` is én in dezelfde
 * kamer ligt. Diagonaal telt niet, en een cel ligt niet naast zichzelf. Ligt `a` of `b`
 * buiten het raster, dan is het antwoord `false`.
 */
export function isBeside(puzzle: Puzzle, a: Cell, b: Cell): boolean {
  const room = roomAt(puzzle, a);
  const isOrthNeighbour = Math.abs(a[0] - b[0]) + Math.abs(a[1] - b[1]) === 1;
  return isOrthNeighbour && room !== undefined && room === roomAt(puzzle, b);
}

/**
 * §4.1 hoek van een kamer (besluit V18): de cel heeft aan minstens één verticale en één
 * horizontale zijde een muur of de rand van het raster. Een zijde is een muur of de rand
 * precies als de buurcel aan die zijde niet naast de cel ligt. Objecten zijn geen muur.
 * Een cel buiten het raster heeft geen kamer en is dus geen hoek.
 */
export function isRoomCorner(puzzle: Puzzle, cell: Cell): boolean {
  if (roomAt(puzzle, cell) === undefined) {
    return false;
  }
  const [r, c] = cell;
  const isClosed = (neighbour: Cell): boolean => !isBeside(puzzle, cell, neighbour);
  const closedAboveOrBelow = isClosed([r - 1, c]) || isClosed([r + 1, c]);
  const closedLeftOrRight = isClosed([r, c - 1]) || isClosed([r, c + 1]);
  return closedAboveOrBelow && closedLeftOrRight;
}

/**
 * §4.1 boven, onder, links en rechts (besluit V3): hoeveel rijen `a` boven of onder `b`
 * ligt, of hoeveel kolommen links of rechts ervan. Boven en onder kijken alleen naar de
 * rij, links en rechts alleen naar de kolom. Een positief getal betekent dat `a` in die
 * richting van `b` ligt; bij 0 of een negatief getal ligt hij daar niet.
 */
export function stepsInDirection(direction: Direction, a: Cell, b: Cell): number {
  switch (direction) {
    case "boven":
      return b[0] - a[0];
    case "onder":
      return a[0] - b[0];
    case "links":
      return b[1] - a[1];
    case "rechts":
      return a[1] - b[1];
  }
}
