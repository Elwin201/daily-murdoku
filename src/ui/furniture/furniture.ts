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
}

/** Eén getekend meubel. */
export interface FurniturePiece {
  /** De cellen waar het meubel op staat; de tekening komt daar niet buiten. */
  readonly cells: readonly Cell[];
  /** Een `<g>` met `data-furniture`, voor in de SVG van het bord met de maat van `BoardProjection`. */
  readonly svg: string;
}

/** Hoeveel van een cel in de achterste rij een kamernaam op twee regels bedekt, in cellen. */
const NAME_IN_BACK_ROW = 0.56;

/** Hoeveel van een cel in deze rij zo'n naam bedekt: hij is overal even hoog, en een cel vooraan is hoger. */
function underName({ cells }: BoardProjection, row: number): number {
  const height = (at: number): number => {
    const [top, , , bottom] = cells[at]?.[0] ?? [];
    return (bottom?.y ?? 0) - (top?.y ?? 0);
  };
  return (NAME_IN_BACK_ROW * height(0)) / height(row);
}

const FURNITURE: Partial<Record<ObjectType, Furniture>> = { ...OCCUPIABLE_FURNITURE, ...BLOCKING_FURNITURE };

/**
 * UI-ICON: de meubels van één object van dit type op deze cellen: één meubel per cel, of één
 * doorlopend meubel als het type dat over deze cellen kent. Ze staan in leesvolgorde, wat ook
 * de volgorde van `cells` is.
 *
 * In de cellen `lowered` moet de achterste helft vrij blijven, want daar staat een kamernaam op twee
 * regels (UI-ROOM). Een meubel op alleen zo'n cel is daarom kleiner: het past helemaal onder de naam. Een
 * meubel dat ook op een andere cel staat, blijft zoals het is: daar is het te zien.
 *
 * Gooit een `RangeError` bij een type dat niet in de catalogus staat (R-OBJ-CAT) en bij een type
 * waarvoor nog geen tekening is.
 */
export function drawFurniture(board: BoardProjection, type: string, cells: readonly Cell[], lowered: readonly Cell[] = []): FurniturePiece[] {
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
    const free = on.length === 1 && lowered.some(([r, c]) => r === row && c === col) ? underName(board, row) : undefined;
    const floor = { free, row, col, width: Math.max(...cols) - col + 1, depth: Math.max(...rows) - row + 1, cells: on.map(([r, c]) => [c - col, r - row] as const) };
    return {
      cells: on,
      svg: `<g data-furniture="${type}" fill="none" stroke-linejoin="round" stroke-linecap="round">${drawOnFloor(board, floor, furniture.draw)}</g>`,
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
