import type { ParseResult } from "../model/format.js";
import type { Cell, Puzzle } from "../model/puzzle.js";
import type { Solution } from "../model/solution.js";
import { renderCells, renderLegend } from "./board.js";
import { arrowTarget } from "./board-keys.js";
import { renderDossier } from "./dossier.js";
import { hintK } from "./hint.js";
import { prepareHint, type HintSource } from "./hint-choice.js";
import {
  MESSAGE_DURATION_MS,
  askHint,
  checkSolution,
  clearBoard,
  clickCell,
  dismissMessage,
  hintMark,
  leavesHint,
  restartPuzzle,
  roomMessageCell,
  showSolution,
  staysUntilNextStep,
  tickClue,
  togglePencil,
  togglePerson,
  type PlayState,
} from "./play-state.js";
import { startRoomLight } from "./room-light-page.js";
import { restoreProgress, serializeProgress } from "./saved-progress.js";

/*
 * Het spelen in de browser (spec §9.4): `startPlay` koppelt het speelscherm op de pagina aan de
 * speltoestand (play-state.ts). De entrypunten roepen het aan: src/ui/play.ts op de pagina van
 * een testpuzzel, met de puzzel en de oplossing van de pagina, en src/ui/daily.ts op de
 * startpagina, met de puzzel van vandaag en zonder oplossing (UI-DAILY).
 *
 * Elke klik en elk vinkje is één stap op de speltoestand; daarna tekent de pagina de cellen van het
 * bord, de legenda en het dossier opnieuw met dezelfde functies als de build (`renderCells`,
 * `renderLegend`, `renderDossier`). De tekening onder de cellen, met de meubels, hangt niet van de toestand af en blijft staan. Een
 * melding voor de speler komt zichtbaar in de statusregio (UI-MESSAGE) en verdwijnt na
 * `MESSAGE_DURATION_MS` vanzelf, behalve "Opgelost. …" op een vergrendeld bord (UI-LOCK);
 * plaatsen, doorstrepen en wissen worden alleen voor een schermlezer aangekondigd, in de
 * visueel verborgen live-regio (UI-ANNOUNCE). De timer van de melding zit hier: de speltoestand
 * zelf blijft puur. Een vinkje bij een clue laat de melding, haar timer en de aankondiging
 * zoals ze zijn.
 *
 * De voortgang (plaatsingen, doorstrepingen, notities, vinkjes en of de puzzel is opgelost) staat in de
 * opslag van de browser (`localStorage`), apart per puzzel (UI-SAVE): de sleutel komt uit de
 * titel in `.puzzle-title`, dus die staat er al als `startPlay` begint. Na elke stap schrijft
 * de pagina de voortgang weg, en bij het openen leest ze haar terug (saved-progress.ts). Werkt
 * de opslag niet, dan is de puzzel gewoon speelbaar. Er gaat niets naar een server.
 *
 * "Geef een hint" (UI-HINT) kiest de hint met de denkstappen van de solver uit de puzzel van de
 * pagina. De voorbereiding (`prepareHint`) gebeurt één keer per pagina: zodra de browser na het
 * openen niets te doen heeft, of anders bij de eerste klik. De build zet er niets voor op de pagina
 * (G-4, besluit V87). Een hint verdwijnt niet vanzelf: er loopt geen timer.
 *
 * "Controleer oplossing" (UI-CHECK) controleert de plaatsing met de clue-predicaten en de
 * puzzel van de pagina (`checkSolution`). De oplossing gebruikt alleen "Toon oplossing (alleen
 * preview)"; zonder oplossing controleert de pagina precies zo (G-4). Dit bestand gebruikt uit
 * src/model/solution.ts alleen het type.
 *
 * Dit bestand, room-light-page.ts en de entrypunten zijn de enige met DOM-code. Ze draaien alleen in de browser; de
 * tests ervan zijn de E2E-tests (e2e/kiezen-plaatsen.spec.ts, e2e/dimmen-doorstrepen.spec.ts,
 * e2e/controleren-vergrendelen.spec.ts, e2e/voortgang-bewaren.spec.ts, e2e/toetsenbord.spec.ts
 * en e2e/puzzel-van-de-dag.spec.ts). tsconfig.browser.json controleert ze met de typen van de
 * DOM en zonder die van Node.
 */

/** Leest de gegevens uit het `<script type="application/json">` met dit id; `undefined` als het er niet is. */
export function readData<T>(id: string, parse: (json: string) => ParseResult<T>): T | undefined {
  const element = document.getElementById(id);
  if (element === null) return undefined;
  const parsed = parse(element.textContent ?? "");
  if (!parsed.ok) {
    throw new Error(`#${id} is niet in te lezen: ${parsed.errors.map((error) => `${error.rule}: ${error.message}`).join("; ")}`);
  }
  return parsed.value;
}

/** Het ene element dat bij de selector hoort. De pagina van een puzzel heeft het altijd. */
export function element(selector: string): HTMLElement {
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

/**
 * Begint het spel met `puzzle` op het speelscherm dat al op de pagina staat: de kop met de titel
 * (`.puzzle-title`), het bord, het dossier, de statusregio, de verborgen live-regio en de
 * knoppen (src/ui/play-page.ts). `storageKey` is de sleutel van deze puzzel in de opslag van de
 * browser (UI-SAVE, src/ui/saved-progress.ts). `solution` is er alleen op de pagina van een
 * testpuzzel in een preview-build (UI-PREVIEW). Roep de functie één keer per pagina aan: ze
 * luistert naar het hele document.
 */
export function startPlay(puzzle: Puzzle, storageKey: string, solution?: Solution): void {
  /*
   * UI-SAVE: de opslag van de browser. Elke aanroep kan een fout gooien, ook het opvragen van
   * `localStorage` zelf: de opslag staat uit, is vol of mag niet van de browser. Dan is de puzzel
   * gewoon speelbaar, zonder foutmelding: er wordt alleen niets bewaard.
   */

  /** Wat er voor deze puzzel bewaard is, of `null` als er niets staat of de opslag niet werkt. */
  function readSaved(): string | null {
    try {
      return window.localStorage.getItem(storageKey);
    } catch {
      return null;
    }
  }

  /** Bewaart de voortgang van de toestand: plaatsingen, doorstrepingen, vinkjes en of de puzzel is opgelost. */
  function save(): void {
    try {
      window.localStorage.setItem(storageKey, serializeProgress(puzzle, state));
    } catch {
      // De opslag werkt niet: de puzzel blijft speelbaar.
    }
  }

  /** UI-RESTART: wist de bewaarde gegevens van deze puzzel. */
  function forget(): void {
    try {
      window.localStorage.removeItem(storageKey);
    } catch {
      // De opslag werkt niet: er was ook niets bewaard.
    }
  }

  // UI-SAVE: gegevens die niet bij deze puzzel horen of ongeldig zijn, geven een leeg bord.
  let state: PlayState = restoreProgress(puzzle, readSaved());

  /**
   * UI-KEYS: de cel van het bord die met Tab te bereiken is (roving tabindex). Het bord is één
   * tabstop: de laatste cel die de focus had, of [0, 0] zolang dat er geen is. Een klik of een
   * pijltje maakt een andere cel de tabstop.
   */
  let tabStop: Cell = [0, 0];

  /** De timer die de zichtbare melding weghaalt; `undefined` als er geen loopt. */
  let messageTimer: number | undefined;

  /** UI-HINT: wat de hint van deze puzzel nodig heeft, één keer berekend bij de eerste aanroep. */
  let preparedHint: HintSource | undefined;
  const hintSource = (): HintSource => (preparedHint ??= prepareHint(puzzle));

  /**
   * Zet de tekst van de melding in de statusregio. De regio houdt daarna haar hoogte vast: ze
   * groeit voor een langere melding, maar krimpt niet als de melding korter wordt of verdwijnt. De
   * legenda en, op een smal scherm, het dossier staan eronder: die springen dus niet omhoog onder de
   * vinger van wie er net iemand kiest. Bij de kamermelding licht de kamer van het slachtoffer op (UI-LIGHT).
   */
  function writeMessage(): void {
    const region = element(".message");
    region.textContent = state.message ?? "";
    region.style.minHeight = `${region.getBoundingClientRect().height}px`;
    lightMessageRoom(roomMessageCell(puzzle, state));
  }

  /**
   * UI-MESSAGE: zet de melding van de toestand zichtbaar in de statusregio. Staat er een
   * melding, dan verdwijnt ze na `MESSAGE_DURATION_MS` vanzelf. Elke stap op het bord of de
   * keuze komt hier langs (`update`) en stopt eerst de lopende timer: een nieuwe melding blijft
   * dus zelf de volle duur staan, en een stap zonder melding haalt de oude meteen weg. Een
   * vinkje bij een clue komt hier niet langs (`redraw`): de timer loopt dan door.
   *
   * UI-LOCK: op een vergrendeld bord loopt er geen timer: "Opgelost. …" verdwijnt niet vanzelf
   * (besluit V73). Ook bij een hint en bij de kamermelding loopt er geen timer
   * (`staysUntilNextStep`, besluiten V84 en V91).
   */
  function showMessage(): void {
    window.clearTimeout(messageTimer);
    messageTimer = undefined;
    writeMessage();
    if (state.message === null || state.solved || staysUntilNextStep(state.message)) return;
    messageTimer = window.setTimeout(() => {
      messageTimer = undefined;
      // Alleen de melding verandert: bord en dossier blijven staan, zodat een klik die net
      // bezig is zijn knop niet kwijtraakt.
      state = dismissMessage(state);
      writeMessage();
    }, MESSAGE_DURATION_MS);
  }

  /** Tekent de cellen van het bord, de legenda (UI-MARK), het dossier en de stand van het potlood opnieuw uit de toestand, en zet de focus terug waar hij stond. */
  function draw(): void {
    const restoreFocus = rememberFocus();
    const mark = hintMark(state) ?? undefined;
    element(".cells").outerHTML = renderCells(puzzle, state, tabStop, mark);
    element(".legend").outerHTML = renderLegend(mark);
    element(".dossier").outerHTML = renderDossier(puzzle, state).trim();
    // UI-PENCIL: de knop zelf blijft staan, dus ook zijn focus.
    element(".toggle-pencil").setAttribute("aria-pressed", String(state.pencil));
    restoreFocus();
  }

  /**
   * Neemt de nieuwe toestand over, tekent bord en dossier opnieuw en bewaart de voortgang
   * (UI-SAVE). De statusregio, de timer van de melding en de verborgen live-regio blijven
   * onaangeroerd: een schermlezer hoort een tekst die er al stond dus niet nog eens.
   */
  function redraw(next: PlayState): void {
    state = next;
    draw();
    save();
  }

  /**
   * Een stap op het bord of de keuze: neemt de nieuwe toestand over en tekent bord, dossier,
   * melding en aankondiging opnieuw. Een hint die met het potlood aan blijft staan, blijft onaangeroerd:
   * een schermlezer zou hem anders bij elke notitie opnieuw voorlezen (UI-PENCIL, `leavesHint`).
   */
  function update(next: PlayState): void {
    if (next === state) return;
    const hintStays = leavesHint(state, next);
    redraw(next);
    if (!hintStays) showMessage();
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
    if (target.closest(".toggle-pencil") !== null) {
      // UI-PENCIL: "Potlood"; op een vergrendeld bord blijft het uit (UI-LOCK).
      update(togglePencil(state));
      return;
    }
    if (target.closest(".clear-board") !== null) {
      // UI-CLEAR: "Wis het bord", zonder bevestiging.
      update(clearBoard(state));
      return;
    }
    if (target.closest(".give-hint") !== null) {
      // UI-HINT: "Geef een hint"; op een vergrendeld bord doet de knop niets (UI-LOCK).
      if (state.solved) return;
      update(askHint(puzzle, state, hintSource()));
      return;
    }
    if (solution !== undefined && target.closest(".show-solution") !== null) {
      // UI-PREVIEW: "Toon oplossing (alleen preview)".
      update(showSolution(puzzle, state, solution));
      return;
    }
    if (target.closest(".restart-puzzle") !== null) {
      // UI-RESTART: "Begin opnieuw (alleen preview)", zonder bevestiging en ook op een vergrendeld
      // bord. De knop staat alleen op de pagina van een testpuzzel. Na het tekenen van het lege
      // bord gaan ook de bewaarde gegevens weg: er is dan niets meer bewaard.
      update(restartPuzzle());
      forget();
    }
  });

  /** De cel van het bord waar dit element op staat, of `undefined` als het niet op het bord staat. */
  function cellOf(target: EventTarget | null): HTMLElement | undefined {
    return target instanceof Element ? (target.closest<HTMLElement>(".cell") ?? undefined) : undefined;
  }

  // UI-KEYS: krijgt een cel de focus, met een klik, met Tab of met een pijltje, dan wordt zij de
  // tabstop van het bord: alleen zij heeft tabindex 0. Zo komt Tab later weer op deze cel uit.
  document.addEventListener("focusin", (event) => {
    const cell = cellOf(event.target);
    if (cell === undefined) return;
    tabStop = [Number(cell.dataset.row), Number(cell.dataset.col)];
    // Alleen de oude en de nieuwe tabstop veranderen; was deze cel het al, dan verandert er niets.
    for (const other of document.querySelectorAll<HTMLElement>('.cell[tabindex="0"]')) {
      if (other !== cell) other.tabIndex = -1;
    }
    if (cell.tabIndex !== 0) cell.tabIndex = 0;
  });

  // UI-KEYS: de pijltjestoetsen verplaatsen de focus tussen de cellen en stoppen aan de rand. Met
  // Alt, Ctrl, Meta of Shift erbij doet de pagina niets: die combinaties zijn van de browser.
  document.addEventListener("keydown", (event) => {
    const cell = cellOf(event.target);
    if (cell === undefined || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
    const next = arrowTarget([Number(cell.dataset.row), Number(cell.dataset.col)], event.key, puzzle.size);
    if (next === undefined) return;
    // Een pijltje scrolt de pagina niet, ook niet aan de rand van het bord.
    event.preventDefault();
    document.querySelector<HTMLElement>(`.cell[data-row="${next[0]}"][data-col="${next[1]}"]`)?.focus();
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

  // UI-LIGHT: het licht op een kamer staat los van de speltoestand, behalve bij de kamermelding (`writeMessage`). Pas hier,
  // na de luisteraars hierboven: het licht kijkt na hun stap waar de focus is.
  const lightMessageRoom = startRoomLight(puzzle);

  // UI-SAVE: bij het openen staat de bewaarde voortgang op het bord en in het dossier. Was de
  // puzzel opgelost, dan staat "Opgelost. …" weer in de statusregio (UI-LOCK, besluit V64). Er is
  // niets aan te kondigen, en er wordt niets weggeschreven: dat gebeurt pas bij de eerste stap.
  draw();
  showMessage();

  // UI-HINT, "Rekentijd": de voorbereiding is bij een gemiddelde puzzel soms de helft van het werk.
  // Niet elke browser heeft `requestIdleCallback`; dan gebeurt ze bij de eerste klik.
  if (hintK(puzzle.difficulty) !== undefined && "requestIdleCallback" in window) {
    window.requestIdleCallback(() => void hintSource());
  }
}
