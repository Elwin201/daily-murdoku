import { hintLevels, type HintBoard } from "./hint.js";
import type { BoardItem, Hint, HintSource, PreviousHint } from "./hint-choice.js";

/*
 * De niveaus en de reeks van de hint (spec §9.4, UI-HINT, besluit V87), als pure functies zonder
 * DOM: welke hint de speler nu ziet en op welk niveau, en welke vorige hints nog gelden. Dit hoort
 * bij de speltoestand (play-state.ts) en wordt niet bewaard (UI-SAVE).
 */

/** De hint die het laatst is getoond, en zijn niveau (vanaf 1). */
export interface ShownHint {
  readonly hint: Hint;
  readonly level: number;
}

export interface HintSeries {
  /** De laatst getoonde hint, of `null` als het bord daarna is veranderd of er nog geen hint was. */
  readonly shown: ShownHint | null;
  /** UI-HINT, "Reeks": de vorige hints, behalve wat `removed` ervan laat vervallen. */
  readonly previous: readonly PreviousHint[];
  /**
   * Wat er sinds de laatste hint van het bord is verdwenen. Of dat verkeerd was, vraagt pas de
   * volgende hint (`nextHint`): zo kost een klik op het bord geen rekentijd.
   */
  readonly removed: readonly BoardItem[];
}

/** Het begin van een reeks: geen getoonde hint en geen vorige hints. */
export const NO_HINTS: HintSeries = { shown: null, previous: [], removed: [] };

/** UI-HINT, "Reeks": de vorige hints, met de getoonde hint erbij als dat een staphint op niveau 2 is. */
function withShown({ shown, previous }: HintSeries): readonly PreviousHint[] {
  return shown !== null && shown.hint.kind === "narrow" && shown.level === hintLevels(shown.hint) ? [...previous, shown.hint] : previous;
}

/**
 * UI-HINT, "Reeks": het bord is veranderd, en `removed` is daarbij verdwenen: leeg als er alleen iets
 * bij kwam. De volgende hint begint op niveau 1.
 */
export function afterBoardChange(series: HintSeries, removed: readonly BoardItem[]): HintSeries {
  return { shown: null, previous: withShown(series), removed: [...series.removed, ...removed] };
}

/**
 * UI-HINT, "Niveaus": een klik op "Geef een hint" met dit bord. Er komt een nieuwe hint als het bord
 * is veranderd en na het laatste niveau van een staphint; anders het volgende niveau van de getoonde
 * hint, of opnieuw zijn laatste. De vorige hints gelden dan alleen nog als alles wat er sinds de
 * laatste hint van het bord verdween, verkeerd was ("Reeks").
 */
export function nextHint(series: HintSeries, board: HintBoard, { find, isWrong }: HintSource): HintSeries & { shown: ShownHint } {
  const { shown } = series;
  if (shown !== null) {
    const level = Math.min(shown.level + 1, hintLevels(shown.hint));
    if (level > shown.level || shown.hint.kind !== "narrow") return { ...series, shown: { hint: shown.hint, level } };
  }
  const previous = series.removed.every(isWrong) ? withShown(series) : [];
  return { shown: { hint: find(board, previous), level: 1 }, previous, removed: [] };
}
