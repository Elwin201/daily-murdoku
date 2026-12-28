import type { Gender, Person, Puzzle, Role } from "../model/puzzle.js";
import { cellCoordinate } from "./board.js";
import { chipLabels, renderChip } from "./chip.js";
import { clueSentence } from "./clue-sentence.js";
import { escapeHtml } from "./html.js";
import { clueKey, type PlayState } from "./play-state.js";

/*
 * Het dossier (spec §9.3): een kaart per persoon met zijn clues als zinnen, en de globale
 * clues apart onder "Algemeen". De stijl staat in dossier-css.ts, die van het fiche in
 * chip-css.ts.
 *
 * Deze code draait ook in de browser: ze importeert alleen uit src/ui/ en src/model/, en
 * bouwt de HTML als tekst, zonder DOM.
 */

/** UI-DOSSIER: de rol in tekst. */
const ROLE_TEXT: Record<Role, string> = { victim: "Slachtoffer", suspect: "Verdachte" };

/** UI-DOSSIER: het geslacht in tekst (R-PERS-2). */
const GENDER_TEXT: Record<Gender, string> = { m: "man", v: "vrouw" };

/** UI-DOSSIER: de status van een persoon die nog niet op het bord staat. */
const STATUS_NOT_PLACED = "Nog niet geplaatst";

/**
 * Een lijst clue-zinnen (§4.3), in de gegeven volgorde. Elke zin is een `li` met class `clue`.
 * UI-TICK: de zin staat met een afvinkvakje in één `label`, zodat de zin de toegankelijke naam
 * van het vakje is en een klik op de zin het vakje bedient. `person` is de persoon van de
 * clues, of `null` voor de globale clues; een vakje staat aan als de speltoestand de clue als
 * afgevinkt kent.
 */
function clueList(sentences: readonly string[], person: string | null, state: PlayState | undefined): string {
  const items = sentences.map((sentence, index) => {
    const checked = state?.ticked.has(clueKey(person, index)) === true ? " checked" : "";
    return `<li class="clue"><label class="clue-label"><input type="checkbox" class="clue-tick" data-clue-index="${index}"${checked}><span class="clue-text">${escapeHtml(sentence)}</span></label></li>`;
  });
  return ['<ul class="clues">', ...items, "</ul>"].join("\n");
}

/**
 * UI-DOSSIER: de kaart van één persoon. `label` is wat er op zijn fiche staat (UI-CHIP). Het
 * fiche staat in een knop waarmee de speler de persoon kiest (UI-SELECT); het fiche geeft de
 * knop zijn toegankelijke naam, de volledige naam van de persoon.
 */
function personCard(person: Person, label: string, puzzle: Puzzle, state: PlayState | undefined): string {
  // `Object.hasOwn`: de waarden komen uit JSON, dus ook "toString" mag geen tekst opleveren.
  if (!Object.hasOwn(ROLE_TEXT, person.role) || !Object.hasOwn(GENDER_TEXT, person.gender)) {
    throw new Error(
      `R-PERS-2: ${JSON.stringify(person.name)} heeft rol ${JSON.stringify(person.role)} en geslacht ${JSON.stringify(person.gender)}; het dossier kent alleen victim of suspect en m of v`,
    );
  }
  // UI-CLUE-ERROR: is er voor een clue geen zin (T-4, T-8), dan gooit `clueSentence` een fout
  // met het regel-ID en komt er geen kaart.
  const sentences = person.clues.map((clue) => clueSentence(clue, person.name, puzzle));
  const name = escapeHtml(person.name);
  const cell = state?.placements.get(person.name);
  const status = cell === undefined ? STATUS_NOT_PLACED : cellCoordinate(cell);
  const pressed = state?.selected === person.name;
  return [
    `<li class="person-card" data-person="${name}">`,
    `<button type="button" class="person-select" aria-pressed="${pressed}">${renderChip(person, label)}</button>`,
    '<div class="person-info">',
    `<h3 class="person-name">${name}</h3>`,
    // UI-STYLE: "Verdachte, vrouw", en "Slachtoffer" in een eigen kleur; de rol staat er in tekst (UI-A11Y).
    `<p class="person-meta${person.role === "victim" ? " person-meta-victim" : ""}"><span class="person-role">${ROLE_TEXT[person.role]}</span>, <span class="person-gender">${GENDER_TEXT[person.gender]}</span></p>`,
    `<p class="person-status">${status}</p>`,
    clueList(sentences, person.name, state),
    "</div>",
    "</li>",
  ].join("\n");
}

/**
 * Het dossier van een puzzel als HTML (spec §9.3). Zonder `state` is niemand gekozen en staat
 * er niemand op het bord; met `state` volgt het dossier de speltoestand (play-state.ts).
 *
 * - UI-DOSSIER: een `li` met class `person-card` per persoon, in de volgorde van `persons`,
 *   met `data-person` (de naam). Een kaart toont het fiche (UI-CHIP, `.chip`), de naam
 *   (`.person-name`), de rol (`.person-role`: "Slachtoffer" of "Verdachte"), het geslacht
 *   (`.person-gender`: "man" of "vrouw"), de status (`.person-status`: "Nog niet geplaatst" of
 *   de cel waar de persoon staat, volgens UI-COORD) en de clues van de persoon als zinnen
 *   (§4.3): een `li` met class `clue` per clue, in de volgorde van de puzzel.
 * - UI-SELECT: het fiche op de kaart staat in een knop (`button.person-select`) met
 *   `aria-pressed="true"` als de persoon gekozen is en anders `"false"`.
 * - UI-GLOBAL: heeft de puzzel globale clues, dan volgt na de kaarten het blok `.global-clues`
 *   met de kop "Algemeen" en de zinnen, in de volgorde van `globalClues`. Zonder globale clues
 *   is er geen blok en geen kop.
 * - UI-TICK: elke clue-zin, ook de moordregel van het slachtoffer en elke globale clue, staat
 *   als `.clue-text` in een `label` met een afvinkvakje (`input.clue-tick` met
 *   `data-clue-index`, de plaats van de clue in zijn lijst). Het vakje heeft `checked` als de
 *   clue in de speltoestand is afgevinkt; de stijl haalt de zin dan door.
 * - UI-CLUE-ERROR: kan voor een clue geen zin worden gemaakt (T-4, T-8), dan gooit de functie
 *   de `ClueSentenceError` met het regel-ID: er komt geen half dossier terug.
 *
 * De kop "Het dossier" komt uit de mock-up; de spec vraagt hem niet. Heeft een persoon een rol
 * of geslacht buiten het formaat (R-PERS-2), dan gooit de functie ook een fout. De puzzel en de
 * toestand veranderen niet.
 */
export function renderDossier(puzzle: Puzzle, state?: PlayState): string {
  const labels = chipLabels(puzzle.persons.map((person) => person.name));
  const cards = puzzle.persons.map((person, index) => personCard(person, labels[index] ?? person.name, puzzle, state));
  const globalSentences = puzzle.globalClues.map((clue) => clueSentence(clue, null, puzzle));

  // UI-GLOBAL: zonder globale clues geen kop "Algemeen".
  const globals =
    globalSentences.length === 0
      ? []
      : ['<div class="global-clues">', '<h3 class="global-title">Algemeen</h3>', clueList(globalSentences, null, state), "</div>"];

  return [
    '<section class="dossier" aria-label="Dossier">',
    '<h2 class="dossier-title">Het dossier</h2>',
    '<ul class="person-cards">',
    ...cards,
    "</ul>",
    ...globals,
    "</section>",
    "",
  ].join("\n");
}
