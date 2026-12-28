import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { parsePuzzle, type Puzzle } from "../model/puzzle.js";
import { renderDossier } from "./dossier.js";
import { initialPlayState, togglePerson } from "./play-state.js";
import { renderPortraits } from "./portrait.js";

/*
 * Aanvulling van de tester op src/ui/dossier.test.ts voor story #170 (portretten op de kaarten
 * van het dossier; spec UI-DOSSIER, UI-PORTRAIT, UI-SELECT, UI-CHIP). De verwachtingen komen uit
 * de spec: het portret is de knop van de kaart, de lijst van het slachtoffer volgt uit zijn rol,
 * de kaart van de gekozen persoon verschilt van de andere kaarten alleen in `aria-pressed`.
 */

function golden(name: string): Puzzle {
  const parsed = parsePuzzle(readFileSync(new URL(`../../src/fixtures/golden/${name}.puzzle.json`, import.meta.url), "utf8"));
  assert.ok(parsed.ok, `golden fixture ${name} is niet in te lezen`);
  return parsed.value;
}

const FIXTURES = ["atelier-6x6", "feest-6x6", "landhuis-6x6", "tuinhuis-4x4", "villa-6x6"];

/** De kaarten van een dossier: de HTML van elke `li.person-card`, op naam, in documentvolgorde. */
function cardsOf(html: string): Array<{ name: string; html: string }> {
  const list = /<ul class="person-cards">\n([\s\S]*?)\n<\/ul>\n(?:<div class="global-clues">|<\/section>)/.exec(html)?.[1];
  assert.ok(list, "het dossier heeft een lijst met kaarten");
  return list.split(/\n(?=<li class="person-card")/).map((card) => ({ name: /^<li class="person-card" data-person="([^"]*)">/.exec(card)?.[1] ?? "", html: card }));
}

/** De knop van een kaart: haar kenmerken en haar inhoud. */
function buttonOf(card: string): { attributes: string; content: string } {
  const buttons = [...card.matchAll(/<button\b([^>]*)>([\s\S]*?)<\/button>/g)];
  assert.equal(buttons.length, 1, "een kaart heeft precies één knop");
  return { attributes: buttons[0]?.[1] ?? "", content: buttons[0]?.[2] ?? "" };
}

test("UI-PORTRAIT: in atelier-6x6 staat het slachtoffer als laatste in persons, en alleen de laatste kaart heeft de lijst van het slachtoffer", () => {
  const puzzle = golden("atelier-6x6");
  const last = puzzle.persons.at(-1);
  assert.equal(last?.role, "victim", "de fixture heeft het slachtoffer achteraan");
  const cards = cardsOf(renderDossier(puzzle));
  assert.deepEqual(
    cards.map((card) => card.name),
    puzzle.persons.map((person) => person.name),
  );
  assert.deepEqual(
    cards.map((card) => card.html.includes("portrait-frame-victim")),
    puzzle.persons.map((person) => person.role === "victim"),
  );
  assert.equal(cards.filter((card) => /portrait-frame-victim/.test(card.html)).length, 1);
});

for (const fixture of FIXTURES) {
  test(`UI-PORTRAIT: de knop van elke kaart in ${fixture} bevat precies één portret, dat van haar persoon; buiten de knop staat geen tekening`, () => {
    const puzzle = golden(fixture);
    const html = renderDossier(puzzle);
    const drawings = renderPortraits(puzzle.persons);
    const cards = cardsOf(html);
    assert.equal(cards.length, puzzle.persons.length);
    for (const [index, card] of cards.entries()) {
      const { content } = buttonOf(card.html);
      assert.equal(content.match(/<svg\b/g)?.length, 1, card.name);
      assert.ok(content.includes(drawings[index] ?? "?"), `${card.name}: tekening van zijn eigen portret`);
      assert.equal(card.html.replace(buttonOf(card.html).content, "").match(/<svg\b/g), null, `${card.name}: tekening buiten de knop`);
    }
    // Geen id of verwijzing naar een id: zes tekeningen in één document mogen elkaar niet raken.
    assert.doesNotMatch(html, /\sid=|url\(#|href="#/);
    assert.equal(html.match(/<svg\b/g)?.length, puzzle.persons.length);
  });
}

for (const fixture of FIXTURES) {
  test(`UI-SELECT: in ${fixture} verandert het kiezen van elke persoon, ook de laatste, alleen aria-pressed van zijn knop, en er is er dan precies één ingedrukt`, () => {
    const puzzle = golden(fixture);
    const none = renderDossier(puzzle, initialPlayState());
    assert.equal(none.match(/aria-pressed="true"/g), null);
    assert.equal(none.match(/aria-pressed="false"/g)?.length, puzzle.persons.length);
    for (const person of puzzle.persons) {
      const html = renderDossier(puzzle, togglePerson(puzzle, initialPlayState(), person.name));
      assert.equal(html.match(/aria-pressed="true"/g)?.length, 1, person.name);
      for (const card of cardsOf(html)) {
        assert.equal(/aria-pressed="true"/.test(card.html), card.name === person.name, `${person.name} gekozen, kaart ${card.name}`);
      }
      // Niets anders op de pagina verandert: geen ander portret, geen andere lijst, geen andere tekst.
      assert.equal(html.replace('aria-pressed="true"', 'aria-pressed="false"'), none, person.name);
    }
  });
}

test("UI-SELECT: nog een keer dezelfde persoon kiezen geeft weer het dossier zonder keuze", () => {
  const puzzle = golden("atelier-6x6");
  const [first, last] = [puzzle.persons[0]?.name ?? "", puzzle.persons.at(-1)?.name ?? ""];
  for (const name of [first, last]) {
    const chosen = togglePerson(puzzle, initialPlayState(), name);
    assert.equal(renderDossier(puzzle, togglePerson(puzzle, chosen, name)), renderDossier(puzzle));
  }
});

test("UI-PORTRAIT, UI-A11Y: de knop heeft als enige naam de volledige naam: geen tekst, geen title, en de tekening is verborgen voor een schermlezer", () => {
  for (const fixture of FIXTURES) {
    for (const card of cardsOf(renderDossier(golden(fixture)))) {
      const { attributes, content } = buttonOf(card.html);
      assert.equal(content.replace(/<[^>]*>/g, "").trim(), "", `${fixture}: ${card.name}: geen tekst in de knop`);
      assert.match(attributes, /type="button"/);
      assert.doesNotMatch(attributes, /\btitle=|aria-labelledby|aria-describedby/);
      assert.equal(attributes.match(/aria-label="/g)?.length, 1);
      assert.match(content, /<svg class="portrait" aria-hidden="true"/);
      assert.doesNotMatch(content, /<title|<desc|role="img"|aria-label/);
    }
  }
});

test("UI-PORTRAIT, UI-DOSSIER: de naam, de rol en het geslacht staan op elke kaart in tekst buiten de knop, de naam precies één keer", () => {
  for (const fixture of FIXTURES) {
    const puzzle = golden(fixture);
    for (const [index, card] of cardsOf(renderDossier(puzzle)).entries()) {
      const person = puzzle.persons[index];
      assert.ok(person);
      const text = card.html.replace(buttonOf(card.html).content, "").replace(/<[^>]*>/g, " ");
      // Een clue noemt zijn eigen persoon nooit (R-CLUE-5): de naam staat alleen in de kop van de kaart.
      assert.equal(text.match(new RegExp(`(?<![\\p{L}])${person.name}(?![\\p{L}])`, "gu"))?.length, 1, `${fixture}: ${person.name}`);
      assert.match(text, person.role === "victim" ? /Slachtoffer/ : /Verdachte/);
      assert.match(text, person.gender === "m" ? /\bman\b/ : /\bvrouw\b/);
    }
  }
});
