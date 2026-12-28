import { isObjectType, type ObjectType } from "../../model/catalog.js";
import type { Cell } from "../../model/puzzle.js";
import type { BoardProjection } from "../board-projection.js";
import { BLOCKING_FURNITURE } from "./blocking.js";
import { OCCUPIABLE_FURNITURE } from "./occupiable.js";
import { drawOnFloor, type Drawing } from "./pen.js";

/*
 * De meubels van het schuine bord (UI-ICON, besluit V88): voor elke vorm die een object kan hebben
 * (R-OBJ-3), een tekening die met haar schaduw binnen de cellen van het object blijft. Elk type
 * heeft zijn eigen bestand; occupiable.ts en blocking.ts zetten ze op een rij.
 *
 * Deze code draait ook in de browser: ze importeert alleen uit src/ui/ en src/model/.
 */

/** Een type meubel: de tekening, en over welke cellen ze doorloopt (de uitzonderingen van UI-ICON). */
export interface Furniture {
  readonly draw: Drawing;
  /** Eén doorlopend vlak op de vloer, over alle cellen, in elke vorm. */
  readonly flat?: boolean;
  /** Over precies twee cellen naast elkaar in één rij is het één meubel. */
  readonly spansBeside?: boolean;
  /** Over precies twee cellen onder elkaar is het één meubel. */
  readonly spansBehind?: boolean;
  /** De staande randen lopen op het scherm recht omhoog, ook in de buitenste kolommen (UI-VIEW). */
  readonly plumb?: boolean;
}

/** Eén getekend meubel. */
export interface FurniturePiece {
  /** De cellen waar het meubel op staat; de tekening komt daar niet buiten. */
  readonly cells: readonly Cell[];
  /** Een `<g>` met `data-furniture`, voor in de SVG van het bord met de maat van `BoardProjection`. */
  readonly svg: string;
}

const FURNITURE: Partial<Record<ObjectType, Furniture>> = { ...OCCUPIABLE_FURNITURE, ...BLOCKING_FURNITURE };

/**
 * UI-ICON: de meubels van één object van dit type op deze cellen: één meubel per cel, of één
 * doorlopend meubel als het type dat over deze cellen kent. Ze staan in leesvolgorde, wat ook
 * de volgorde van `cells` is.
 *
 * Gooit een `RangeError` bij een type dat niet in de catalogus staat (R-OBJ-CAT) en bij een type
 * waarvoor nog geen tekening is.
 */
export function drawFurniture(board: BoardProjection, type: string, cells: readonly Cell[]): FurniturePiece[] {
  if (!isObjectType(type)) {
    throw new RangeError(`er is geen meubel voor het onbekende type ${JSON.stringify(type)} (R-OBJ-CAT)`);
  }
  const furniture = FURNITURE[type];
  if (furniture === undefined) {
    throw new RangeError(`er is nog geen meubel getekend voor het type "${type}"`);
  }

  const piece = (on: readonly Cell[]): FurniturePiece => {
    const rows = on.map(([row]) => row);
    const cols = on.map(([, col]) => col);
    const [row, col] = [Math.min(...rows), Math.min(...cols)];
    const floor = { row, col, width: Math.max(...cols) - col + 1, depth: Math.max(...rows) - row + 1, cells: on.map(([r, c]) => [c - col, r - row] as const) };
    return {
      cells: on,
      svg: `<g data-furniture="${type}" fill="none" stroke-linejoin="round" stroke-linecap="round">${drawOnFloor(board, floor, furniture.draw, furniture.plumb)}</g>`,
    };
  };
  const sorted = [...cells].sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  return spans(furniture, sorted) ? [piece(sorted)] : sorted.map((cell) => piece([cell]));
}

/** De cellen van een object hangen samen (R-OBJ-3): twee cellen in dezelfde rij of kolom zijn dus buren. */
function spans({ flat = false, spansBeside = false, spansBehind = false }: Furniture, cells: readonly Cell[]): boolean {
  const [first, second, third] = cells;
  if (flat && first !== undefined) {
    return true;
  }
  if (first === undefined || second === undefined || third !== undefined) {
    return false;
  }
  return first[0] === second[0] ? spansBeside : spansBehind;
}
