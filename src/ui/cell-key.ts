import type { Cell } from "../model/puzzle.js";

/** De sleutel van een cel in een verzameling of een tabel: "r,c", 0-gebaseerd zoals in het formaat. */
export function cellKey([row, col]: Cell): string {
  return `${row},${col}`;
}
