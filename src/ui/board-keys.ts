import type { Cell } from "../model/puzzle.js";

/*
 * UI-KEYS: de pijltjestoetsen op het bord. Het bord is één tabstop; binnen het bord verplaatsen
 * de pijltjes de focus van cel naar cel, en aan de rand blijft hij staan. Enter en spatie op een
 * cel zijn een klik (de cel is een knop). De koppeling aan de pagina staat in play.ts.
 *
 * Deze code draait ook in de browser: ze importeert alleen een type uit src/model/.
 */

/** Per pijltjestoets de stap in rij en kolom. */
const STEPS: Readonly<Record<string, readonly [number, number]>> = {
  ArrowUp: [-1, 0],
  ArrowDown: [1, 0],
  ArrowLeft: [0, -1],
  ArrowRight: [0, 1],
};

/** De vier pijltjestoetsen, als waarde van `KeyboardEvent.key`. */
export const ARROW_KEYS: readonly string[] = Object.keys(STEPS);

/**
 * De cel waar de focus heen gaat als op cel `from` van een bord van `size × size` de toets
 * `key` wordt ingedrukt. Aan de rand blijft de focus op `from` staan. Is `key` geen pijltje,
 * dan `undefined`: de toets verplaatst de focus niet. `from` verandert niet.
 */
export function arrowTarget([row, col]: Cell, key: string, size: number): Cell | undefined {
  if (!Object.hasOwn(STEPS, key)) return undefined;
  const [dRow, dCol] = STEPS[key] ?? [0, 0];
  const clamp = (value: number): number => Math.min(size - 1, Math.max(0, value));
  return [clamp(row + dRow), clamp(col + dCol)];
}
