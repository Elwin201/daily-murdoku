import type { Cell, Puzzle } from "../model/puzzle.js";
import { BOARD_VIEWS } from "./board-drawing.js";
import { type LightClaims, type LightSource, TAP_LIGHT_MS, claimLight, litRoom, roomLightPaths } from "./room-light.js";

/*
 * UI-LIGHT in de browser (besluit V92): luistert naar de muis, de pen, de focus en tikken met een vinger, en laat op het bord de kamer
 * oplichten die `litRoom` aanwijst. Het licht zit in de tekening onder de cellen (board-drawing.ts), en alleen
 * als er een andere kamer oplicht, verandert daar iets. De cellen zelf, de speltoestand en de bewaarde gegevens
 * blijven onaangeroerd. De tests zijn die van e2e/kamer-oplichten.spec.ts en e2e/kamer-tik.spec.ts.
 */

/** De cel van het bord waar dit element op staat, of `undefined` als het niet op het bord staat. */
function cellAt(target: EventTarget | null): Cell | undefined {
  const cell = target instanceof Element ? target.closest<HTMLElement>(".cell") : null;
  return cell === null ? undefined : [Number(cell.dataset.row), Number(cell.dataset.col)];
}

/**
 * Laat vanaf nu op het bord van `puzzle` de kamer oplichten die de speler aanwijst. Roep de functie één keer per pagina
 * aan. Het resultaat neemt de cel van het slachtoffer aan zolang de kamermelding er staat, en anders `undefined`
 * (`roomMessageCell`): haar kamer licht op als de speler niets aanwijst.
 */
export function startRoomLight(puzzle: Puzzle): (messageCell: Cell | undefined) => void {
  let claims: LightClaims = [];
  let messageCell: Cell | undefined;
  let shown: string | undefined;

  function claim(source: LightSource, cell: Cell | undefined): void {
    claims = claimLight(claims, source, cell);
    show();
  }

  function show(): void {
    const room = litRoom(puzzle, claims, messageCell);
    if (room === shown) return;
    shown = room;
    for (const view of BOARD_VIEWS) {
      const drawing = document.querySelector(`.board-drawing.view-${view.name}`);
      for (const [layer, d] of Object.entries(roomLightPaths(puzzle, room, view))) drawing?.querySelector(`.light-${layer}`)?.setAttribute("d", d);
    }
  }

  // De muis of een pen. Een vinger wijst niets aan: die tikt. Alles op de pagina geeft `pointerover`, dus naast het
  // bord is er geen cel; `pointerleave` komt als de muis de pagina af gaat. Tekent een klik de cellen opnieuw, dan is het
  // doel even het bord zelf, zonder dat de muis bewoog: daarom telt wat er nu onder de muis ligt.
  document.addEventListener("pointerover", (event) => {
    if (event.pointerType !== "touch") claim("pointer", cellAt(document.elementFromPoint(event.clientX, event.clientY)));
  });
  document.documentElement.addEventListener("pointerleave", (event) => {
    if (event.pointerType !== "touch") claim("pointer", undefined);
  });

  // Een tik met een vinger: de browser geeft dan een klik, en na een veeg niet. Of het een vinger was, zegt de laatste
  // `pointerdown`: niet elke browser zet dat in de klik. Een klik met een toets heeft `detail` 0.
  let finger = false;
  let tapTimer: number | undefined;
  document.addEventListener("pointerdown", (event) => {
    finger = event.pointerType === "touch";
  });
  document.addEventListener("click", (event) => {
    const cell = cellAt(event.target);
    if (!finger || event.detail === 0 || cell === undefined) return;
    window.clearTimeout(tapTimer);
    claim("tap", cell);
    tapTimer = window.setTimeout(() => claim("tap", undefined), TAP_LIGHT_MS);
  });

  // UI-KEYS: de cel met een zichtbare focusrand. De browser bepaalt of de rand te zien is: na een muisklik niet, na een
  // toets wel, ook als de focus daarbij op zijn plek blijft. Pas na de hele stap: die tekent de cellen soms opnieuw, en
  // dan is de focus even weg.
  const readFocus = (): void => queueMicrotask(() => claim("focus", cellAt(document.querySelector(".cell:focus-visible"))));
  for (const type of ["focusin", "focusout", "keydown"]) document.addEventListener(type, readFocus);

  return (cell) => {
    messageCell = cell;
    show();
  };
}
