import type { ParseResult } from "../model/format.js";
import { parsePuzzle } from "../model/puzzle.js";
import { parseSolution } from "../model/solution.js";
import { renderBoard } from "./board.js";
import { renderDossier } from "./dossier.js";
import {
  MESSAGE_DURATION_MS,
  checkSolution,
  clearBoard,
  clickCell,
  dismissMessage,
  initialPlayState,
  showSolution,
  tickClue,
  togglePerson,
  type PlayState,
} from "./play-state.js";

/*
 * Het entrypunt van de browsercode (spec §9.4): het koppelt de pagina van een puzzel aan de
 * speltoestand (play-state.ts). De pagina (`renderPuzzlePage`) laadt dit bestand als module;
 * de build kopieert het met alles wat het importeert naar de site (site-builder.ts).
 *
 * De pagina geeft de puzzel mee als JSON (`#puzzle-data`) en, alleen bij een testpuzzel in een
 * preview-build, de oplossing (`#solution-data`, UI-PREVIEW). Elke klik en elk vinkje is één
 * stap op de speltoestand; daarna tekent de pagina bord en dossier opnieuw met dezelfde
 * functies als de build (`renderBoard`, `renderDossier`). Een melding voor de speler komt
 * zichtbaar in de statusregio (UI-MESSAGE) en verdwijnt na `MESSAGE_DURATION_MS` vanzelf,
 * behalve "Opgelost. …" op een vergrendeld bord (UI-LOCK); plaatsen, doorstrepen en wissen
 * worden alleen voor een schermlezer aangekondigd, in de visueel verborgen live-regio
 * (UI-ANNOUNCE). De timer van de melding zit hier: de speltoestand zelf blijft puur. Een vinkje
 * bij een clue laat de melding, haar timer en de aankondiging zoals ze zijn.
 *
 * "Controleer oplossing" (UI-CHECK) controleert de plaatsing met de clue-predicaten en de
 * puzzel van de pagina (`checkSolution`). De oplossing van de pagina gebruikt alleen "Toon
 * oplossing (alleen preview)"; een pagina zonder oplossing controleert precies zo (G-4).
 *
 * Dit is het enige bestand met DOM-code. Het draait alleen in de browser; de tests ervan zijn
 * de E2E-tests (e2e/kiezen-plaatsen.spec.ts, e2e/dimmen-doorstrepen.spec.ts en
 * e2e/controleren-vergrendelen.spec.ts).
 * tsconfig.browser.json controleert het met de typen van de DOM en zonder die van Node.
 */

/** Leest de gegevens uit het `<script type="application/json">` met dit id; `undefined` als het er niet is. */
function readData<T>(id: string, parse: (json: string) => ParseResult<T>): T | undefined {
  const element = document.getElementById(id);
  if (element === null) return undefined;
  const parsed = parse(element.textContent ?? "");
  if (!parsed.ok) {
    throw new Error(`#${id} is niet in te lezen: ${parsed.errors.map((error) => `${error.rule}: ${error.message}`).join("; ")}`);
  }
  return parsed.value;
}

/** Het ene element dat bij de selector hoort. De pagina van een puzzel heeft het altijd. */
function element(selector: string): HTMLElement {
  const found = document.querySelector<HTMLElement>(selector);
  if (found === null) throw new Error(`de pagina heeft geen ${selector}`);
  return found;
}

/** De persoon van de kaart waar dit element op staat (UI-DOSSIER: `data-person`). */
function personOf(control: Element): string | undefined {
  return control.closest<HTMLElement>(".person-card")?.dataset.person;
}

/** De persoon van de clue bij dit vakje, of `null` voor een globale clue (UI-TICK). */
function clueOwner(tick: Element): string | null {
  return personOf(tick) ?? null;
}

/**
 * Onthoudt welke cel, welke knop van een persoon of welk afvinkvakje de focus heeft, en geeft
 * een functie terug die na het opnieuw tekenen de focus daar weer neerzet. Zo blijft de pagina
 * met het toetsenbord te bedienen: de knop of het vakje dat de speler bediende is vervangen
 * door een nieuw.
 */
function rememberFocus(): () => void {
  const active = document.activeElement;
  if (active instanceof HTMLElement && active.matches(".cell")) {
    const { row, col } = active.dataset;
    return () => document.querySelector<HTMLElement>(`.cell[data-row="${row}"][data-col="${col}"]`)?.focus();
  }
  if (active instanceof HTMLElement && active.matches(".person-select")) {
    const name = personOf(active);
    return () => {
      for (const button of document.querySelectorAll<HTMLElement>(".person-select")) {
        if (personOf(button) === name) button.focus();
      }
    };
  }
  if (active instanceof HTMLElement && active.matches(".clue-tick")) {
    const owner = clueOwner(active);
    const index = active.dataset.clueIndex;
    return () => {
      for (const tick of document.querySelectorAll<HTMLElement>(".clue-tick")) {
        if (clueOwner(tick) === owner && tick.dataset.clueIndex === index) tick.focus();
      }
    };
  }
  return () => undefined;
}

const loadedPuzzle = readData("puzzle-data", parsePuzzle);
if (loadedPuzzle === undefined) throw new Error("de pagina heeft geen puzzel (#puzzle-data)");
const puzzle = loadedPuzzle;
// UI-PREVIEW: alleen de pagina van een testpuzzel in een preview-build heeft een oplossing.
const solution = readData("solution-data", parseSolution);

let state: PlayState = initialPlayState();

/** De timer die de zichtbare melding weghaalt; `undefined` als er geen loopt. */
let messageTimer: number | undefined;

/**
 * UI-MESSAGE: zet de melding van de toestand zichtbaar in de statusregio. Staat er een
 * melding, dan verdwijnt ze na `MESSAGE_DURATION_MS` vanzelf. Elke stap op het bord of de
 * keuze komt hier langs (`update`) en stopt eerst de lopende timer: een nieuwe melding blijft
 * dus zelf de volle duur staan, en een stap zonder melding haalt de oude meteen weg. Een
 * vinkje bij een clue komt hier niet langs (`redraw`): de timer loopt dan door.
 *
 * UI-LOCK: op een vergrendeld bord loopt er geen timer: "Opgelost. …" verdwijnt niet vanzelf
 * (besluit V73).
 */
function showMessage(): void {
  window.clearTimeout(messageTimer);
  messageTimer = undefined;
  element(".message").textContent = state.message ?? "";
  if (state.message === null || state.solved) return;
  messageTimer = window.setTimeout(() => {
    messageTimer = undefined;
    // Alleen de melding verandert: bord en dossier blijven staan, zodat een klik die net
    // bezig is zijn knop niet kwijtraakt.
    state = dismissMessage(state);
    element(".message").textContent = state.message ?? "";
  }, MESSAGE_DURATION_MS);
}

/**
 * Neemt de nieuwe toestand over en tekent bord en dossier opnieuw. De statusregio, de timer
 * van de melding en de verborgen live-regio blijven onaangeroerd: een schermlezer hoort een
 * tekst die er al stond dus niet nog eens.
 */
function redraw(next: PlayState): void {
  state = next;
  const restoreFocus = rememberFocus();
  element(".board-section").outerHTML = renderBoard(puzzle, state).trim();
  element(".dossier").outerHTML = renderDossier(puzzle, state).trim();
  restoreFocus();
}

/**
 * Een stap op het bord of de keuze: neemt de nieuwe toestand over en tekent bord, dossier,
 * melding en aankondiging opnieuw.
 */
function update(next: PlayState): void {
  if (next === state) return;
  redraw(next);
  showMessage();
  // UI-ANNOUNCE: plaatsen, verplaatsen, verdringen en oppakken worden alleen voor een
  // schermlezer aangekondigd, in de visueel verborgen live-regio.
  element(".announcement").textContent = state.announcement ?? "";
}

// Eén luisteraar voor de hele pagina: de knoppen van bord en dossier worden bij elke stap
// vervangen. Enter en spatie op een knop geven ook een klik (UI-KEYS).
document.addEventListener("click", (event) => {
  const target = event.target;
  if (!(target instanceof Element)) return;

  const cell = target.closest<HTMLElement>(".cell");
  if (cell !== null) {
    // UI-PLACE, UI-BLOCKED-CLICK.
    update(clickCell(puzzle, state, [Number(cell.dataset.row), Number(cell.dataset.col)]));
    return;
  }
  const select = target.closest(".person-select");
  if (select !== null) {
    // UI-SELECT.
    const name = personOf(select);
    if (name !== undefined) update(togglePerson(puzzle, state, name));
    return;
  }
  if (target.closest(".check-placement") !== null) {
    // UI-CHECK: "Controleer oplossing", met de clue-predicaten en zonder oplossing (G-4).
    update(checkSolution(puzzle, state));
    return;
  }
  if (target.closest(".clear-board") !== null) {
    // UI-CLEAR: "Wis het bord", zonder bevestiging.
    update(clearBoard(state));
    return;
  }
  if (solution !== undefined && target.closest(".show-solution") !== null) {
    // UI-PREVIEW: "Toon oplossing (alleen preview)".
    update(showSolution(puzzle, state, solution));
  }
});

// UI-TICK: een afvinkvakje is aan- of uitgezet, met de muis, door een klik op de zin of met de
// spatiebalk. De toestand neemt over wat het vakje zelf toont. `tickClue` laat de melding en de
// aankondiging staan, dus alleen bord en dossier worden opnieuw getekend: een zichtbare melding
// blijft tot haar eigen duur om is (besluit van de product owner bij PR #90).
document.addEventListener("change", (event) => {
  const target = event.target;
  if (!(target instanceof HTMLInputElement) || !target.matches(".clue-tick")) return;
  redraw(tickClue(puzzle, state, clueOwner(target), Number(target.dataset.clueIndex), target.checked));
});
