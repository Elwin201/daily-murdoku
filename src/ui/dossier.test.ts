import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { parsePuzzle, type Puzzle } from "../model/puzzle.js";
import { ClueSentenceError } from "./clue-sentence.js";
import { renderDossier } from "./dossier.js";

/*
 * Het dossier (spec §9.3: UI-DOSSIER, UI-GLOBAL, UI-CHIP en UI-CLUE-ERROR). De verwachte
 * zinnen zijn uitgeschreven uit de vertaaltabel (§4.3) en de story (#65), niet uit de code.
 * De puzzels met een fout staan hier in de test: het zijn geen golden fixtures (UI-PREVIEW).
 */

// ---------------------------------------------------------------------------
// Puzzels
// ---------------------------------------------------------------------------

/** Een golden fixture, ingelezen met het puzzelformaat. `tsc` kopieert geen JSON naar dist/. */
function golden(name: string): Puzzle {
  const file = new URL(`../../src/fixtures/golden/${name}.puzzle.json`, import.meta.url);
  const parsed = parsePuzzle(readFileSync(file, "utf8"));
  assert.ok(parsed.ok, `golden fixture ${name} is niet in te lezen`);
  return parsed.value;
}

// ---------------------------------------------------------------------------
// De HTML lezen
// ---------------------------------------------------------------------------

interface Node {
  tag: string;
  attrs: Record<string, string>;
  classes: string[];
  children: Node[];
  /** De zichtbare tekst van het element en alles erin, zonder witruimte aan begin en eind. */
  text: string;
}

const ENTITIES: Record<string, string> = { "&amp;": "&", "&lt;": "<", "&gt;": ">", "&quot;": '"', "&#39;": "'" };

function unescapeHtml(text: string): string {
  return text.replace(/&(?:amp|lt|gt|quot|#39);/g, (entity) => ENTITIES[entity] ?? entity);
}

/**
 * Leest de HTML als boom. Elke tag moet netjes sluiten, in de juiste volgorde: anders faalt
 * de test. De HTML van het dossier heeft geen tags zonder sluittag.
 */
function parseHtml(html: string): Node {
  const root: Node = { tag: "#root", attrs: {}, classes: [], children: [], text: "" };
  const stack: Array<{ node: Node; parts: string[] }> = [{ node: root, parts: [] }];
  let last = 0;
  const addText = (text: string): void => {
    for (const open of stack) open.parts.push(text);
  };
  for (const match of html.matchAll(/<(\/?)([\w-]+)((?:\s+[\w:-]+="[^"<>]*")*)\s*>/g)) {
    addText(html.slice(last, match.index));
    last = match.index + match[0].length;
    const [, closing, tag = "", rawAttrs = ""] = match;
    if (closing === "/") {
      const open = stack.pop();
      assert.ok(open !== undefined && stack.length > 0, `</${tag}> zonder open tag`);
      assert.equal(open.node.tag, tag, `</${tag}> sluit <${open.node.tag}>`);
      open.node.text = unescapeHtml(open.parts.join("")).replace(/\s+/g, " ").trim();
      continue;
    }
    const attrs: Record<string, string> = {};
    for (const [, name = "", value = ""] of rawAttrs.matchAll(/([\w:-]+)="([^"]*)"/g)) {
      attrs[name] = unescapeHtml(value);
    }
    const node: Node = { tag, attrs, classes: (attrs.class ?? "").split(/\s+/).filter(Boolean), children: [], text: "" };
    stack.at(-1)?.node.children.push(node);
    stack.push({ node, parts: [] });
  }
  addText(html.slice(last));
  assert.equal(stack.length, 1, "niet elke tag is gesloten");
  const text = stack[0]?.parts.join("") ?? "";
  // Buiten de herkende tags staat geen losse < of >: alles wat geen tag is, is ge-escapet.
  assert.doesNotMatch(text, /[<>]/);
  root.text = unescapeHtml(text).replace(/\s+/g, " ").trim();
  return root;
}

/** Alle elementen in de boom die aan de voorwaarde voldoen, in de volgorde van het document. */
function findAll(node: Node, matches: (node: Node) => boolean): Node[] {
  return node.children.flatMap((child) => [...(matches(child) ? [child] : []), ...findAll(child, matches)]);
}

function withClass(node: Node, className: string): Node[] {
  return findAll(node, (candidate) => candidate.classes.includes(className));
}

function one(node: Node, className: string): Node {
  const found = withClass(node, className);
  assert.equal(found.length, 1, `verwacht precies één .${className}, vond er ${found.length}`);
  return found[0]!;
}

function isHeading(node: Node): boolean {
  return /^h[1-6]$/.test(node.tag);
}

/** De kaarten van het dossier, in de volgorde van de HTML. */
function cards(html: string): Node[] {
  return withClass(parseHtml(html), "person-card");
}

/** De kaart van de persoon met deze naam. */
function cardOf(html: string, name: string): Node {
  const found = cards(html).filter((card) => one(card, "person-name").text === name);
  assert.equal(found.length, 1, `verwacht precies één kaart van ${name}`);
  return found[0]!;
}

/** De clue-zinnen op een kaart of in het blok "Algemeen", in volgorde. */
function sentences(node: Node): string[] {
  return withClass(node, "clue").map((clue) => clue.text);
}

// ---------------------------------------------------------------------------
// UI-DOSSIER
// ---------------------------------------------------------------------------

test("UI-DOSSIER: feest-6x6 heeft een kaart per persoon, in de volgorde van persons (R-PERS-1)", () => {
  const html = renderDossier(golden("feest-6x6"));
  assert.deepEqual(
    cards(html).map((card) => one(card, "person-name").text),
    ["Eva", "Femke", "Joost", "Koen", "Ruben", "Tess"],
  );
});

test("UI-DOSSIER: de volgorde is die van persons, niet die van de namen of de rollen", () => {
  const puzzle = golden("landhuis-6x6");
  const reversed = { ...puzzle, persons: [...puzzle.persons].reverse() };
  assert.deepEqual(
    cards(renderDossier(reversed)).map((card) => one(card, "person-name").text),
    ["Sophie", "Pieter", "Lucas", "Lotte", "Julia", "Henk"],
  );
});

test('UI-DOSSIER: de kaart van Eva toont "Slachtoffer", "vrouw" en "Nog niet geplaatst" (R-PERS-2)', () => {
  const card = cardOf(renderDossier(golden("feest-6x6")), "Eva");
  assert.equal(one(card, "person-role").text, "Slachtoffer");
  assert.equal(one(card, "person-gender").text, "vrouw");
  assert.equal(one(card, "person-status").text, "Nog niet geplaatst");
});

test('UI-DOSSIER: de kaart van Koen toont "Verdachte", "man" en "Nog niet geplaatst" (R-PERS-2)', () => {
  const card = cardOf(renderDossier(golden("feest-6x6")), "Koen");
  assert.equal(one(card, "person-role").text, "Verdachte");
  assert.equal(one(card, "person-gender").text, "man");
  assert.equal(one(card, "person-status").text, "Nog niet geplaatst");
});

test("UI-DOSSIER: elke kaart toont fiche, naam, rol, geslacht en status, elk precies één keer", () => {
  const all = cards(renderDossier(golden("landhuis-6x6")));
  assert.equal(all.length, 6);
  for (const card of all) {
    for (const className of ["chip", "person-name", "person-role", "person-gender", "person-status"]) {
      assert.equal(withClass(card, className).length, 1, `${card.attrs["data-person"]}: .${className}`);
    }
  }
});

test("UI-DOSSIER: de kaart van Ruben toont zijn clues als zinnen, in de volgorde van de puzzel (R-CLUE-0, §4.3)", () => {
  const card = cardOf(renderDossier(golden("feest-6x6")), "Ruben");
  assert.deepEqual(sentences(card), ["Was alleen met Tess.", "Stond in de vijfde rij."]);
});

test('UI-DOSSIER: de kaart van Eva toont alleen "Was alleen met de moordenaar." (R-CLUE-0)', () => {
  const card = cardOf(renderDossier(golden("feest-6x6")), "Eva");
  assert.deepEqual(sentences(card), ["Was alleen met de moordenaar."]);
});

test("UI-DOSSIER: elke persoon van feest-6x6 en landhuis-6x6 toont precies zijn eigen zinnen (§4.3)", () => {
  const expected: Record<string, Record<string, string[]>> = {
    "feest-6x6": {
      Eva: ["Was alleen met de moordenaar."],
      Femke: ["Zat op een kruk."],
      Joost: ["Stond naast een piano."],
      Koen: ["Was niet samen met een vrouw."],
      Ruben: ["Was alleen met Tess.", "Stond in de vijfde rij."],
      Tess: ["Stond in een hoek van de kamer."],
    },
    "landhuis-6x6": {
      Henk: ["Stond naast een tafel."],
      Julia: ["Was in de Hal."],
      Lotte: ["Was alleen met de moordenaar."],
      Lucas: ["Zat in een fauteuil."],
      Pieter: ["Stond in de vijfde kolom."],
      Sophie: ["Zat op een bank."],
    },
  };
  for (const [fixture, persons] of Object.entries(expected)) {
    const html = renderDossier(golden(fixture));
    assert.deepEqual(
      Object.fromEntries(cards(html).map((card) => [one(card, "person-name").text, sentences(card)])),
      persons,
      fixture,
    );
  }
});

test("UI-DOSSIER: het dossier is een gebied met de naam Dossier, en de kaarten staan in een lijst", () => {
  const root = parseHtml(renderDossier(golden("feest-6x6")));
  assert.equal(root.children.length, 1);
  const section = root.children[0]!;
  assert.equal(section.tag, "section");
  assert.equal(section.attrs["aria-label"], "Dossier");
  const list = one(section, "person-cards");
  assert.equal(list.tag, "ul");
  assert.deepEqual(
    list.children.map((child) => [child.tag, child.classes.includes("person-card")]),
    Array.from({ length: 6 }, () => ["li", true]),
  );
});

// ---------------------------------------------------------------------------
// UI-GLOBAL
// ---------------------------------------------------------------------------

test('UI-GLOBAL: de globale clues van landhuis-6x6 staan onder de kop "Algemeen", in de volgorde van globalClues', () => {
  const root = parseHtml(renderDossier(golden("landhuis-6x6")));
  const block = one(root, "global-clues");
  const headings = findAll(block, isHeading);
  assert.deepEqual(
    headings.map((heading) => heading.text),
    ["Algemeen"],
  );
  // De kop staat vóór de zinnen.
  assert.equal(block.children[0], headings[0]);
  assert.deepEqual(sentences(block), ["Niemand was in de Eetkamer.", "Er was precies één persoon in de Keuken."]);
});

test("UI-GLOBAL: de globale clues staan op geen enkele kaart van een persoon (R-CLUE-7)", () => {
  const html = renderDossier(golden("landhuis-6x6"));
  const all = cards(html);
  assert.equal(all.length, 6);
  for (const card of all) {
    assert.doesNotMatch(card.text, /Niemand was in de Eetkamer\.|Er was precies één persoon in de Keuken\./);
    assert.equal(withClass(card, "global-clues").length, 0);
  }
  // Elke zin staat precies één keer in het dossier.
  const text = parseHtml(html).text;
  assert.equal(text.split("Niemand was in de Eetkamer.").length - 1, 1);
  assert.equal(text.split("Er was precies één persoon in de Keuken.").length - 1, 1);
});

test('UI-GLOBAL: de ene globale clue van feest-6x6 staat onder "Algemeen", na de kaarten', () => {
  const root = parseHtml(renderDossier(golden("feest-6x6")));
  const block = one(root, "global-clues");
  assert.deepEqual(sentences(block), ["Er was geen lege kamer."]);
  const section = root.children[0]!;
  assert.ok(section.children.indexOf(block) > section.children.indexOf(one(root, "person-cards")));
});

for (const fixture of ["atelier-6x6", "tuinhuis-4x4"]) {
  test(`UI-GLOBAL: ${fixture} heeft geen globale clues, dus het dossier heeft geen kop "Algemeen"`, () => {
    const puzzle = golden(fixture);
    assert.deepEqual(puzzle.globalClues, []);
    const root = parseHtml(renderDossier(puzzle));
    // Het dossier zelf is er wel, met een kaart per persoon.
    assert.equal(withClass(root, "person-card").length, puzzle.persons.length);
    assert.equal(withClass(root, "global-clues").length, 0);
    assert.deepEqual(
      findAll(root, isHeading).filter((heading) => heading.text === "Algemeen"),
      [],
    );
    assert.doesNotMatch(root.text, /Algemeen/);
  });
}

// ---------------------------------------------------------------------------
// UI-CHIP
// ---------------------------------------------------------------------------

test("UI-CHIP: in feest-6x6 heeft het fiche van Eva de slachtofferkleur en dat van geen enkele verdachte", () => {
  const html = renderDossier(golden("feest-6x6"));
  assert.deepEqual(
    cards(html).map((card) => [one(card, "person-name").text, one(card, "chip").classes.includes("chip-victim")]),
    [
      ["Eva", true],
      ["Femke", false],
      ["Joost", false],
      ["Koen", false],
      ["Ruben", false],
      ["Tess", false],
    ],
  );
});

test("UI-CHIP: de toegankelijke naam van elk fiche is de volledige naam van de persoon (UI-A11Y)", () => {
  for (const fixture of ["feest-6x6", "landhuis-6x6"]) {
    const all = cards(renderDossier(golden(fixture)));
    assert.equal(all.length, 6);
    for (const card of all) {
      const chip = one(card, "chip");
      assert.equal(chip.attrs["aria-label"], one(card, "person-name").text);
      assert.equal(chip.attrs.role, "img");
    }
  }
});

test("UI-CHIP: de fiches in het dossier van landhuis-6x6 zijn H, J, Lo, Lu, P en S", () => {
  assert.deepEqual(
    cards(renderDossier(golden("landhuis-6x6"))).map((card) => one(card, "chip").text),
    ["H", "J", "Lo", "Lu", "P", "S"],
  );
});

// ---------------------------------------------------------------------------
// UI-CLUE-ERROR
// ---------------------------------------------------------------------------

/** feest-6x6 met een extra clue bij Femke. */
function feestWithClue(clue: object, rooms = golden("feest-6x6").rooms): Puzzle {
  const puzzle = golden("feest-6x6");
  return {
    ...puzzle,
    rooms,
    persons: puzzle.persons.map((person) => (person.name === "Femke" ? { ...person, clues: [...person.clues, clue as any] } : person)),
  };
}

/** feest-6x6 waarin de Hal "Zolder" heet: die naam staat niet in de kamerlijst (§2.5). */
function roomsWithZolder(): Puzzle["rooms"] {
  return golden("feest-6x6").rooms.map((room) => (room.id === "hal" ? { ...room, name: "Zolder" } : room));
}

function throwsWithRule(puzzle: Puzzle, ruleId: string): void {
  assert.throws(
    () => renderDossier(puzzle),
    (error: unknown) => error instanceof ClueSentenceError && error.ruleId === ruleId && error.message.startsWith(`${ruleId}:`),
  );
}

test('UI-CLUE-ERROR: een C-ON "table" bij een verdachte breekt het renderen af met regel-ID R-CLUE-3 (T-8)', () => {
  throwsWithRule(feestWithClue({ type: "C-ON", object: "table" }), "R-CLUE-3");
});

test('UI-CLUE-ERROR: een C-ROOM naar een kamer met de naam "Zolder" breekt het renderen af met regel-ID T-4', () => {
  throwsWithRule(feestWithClue({ type: "C-ROOM", room: "hal" }, roomsWithZolder()), "T-4");
});

test('UI-CLUE-ERROR: ook een globale clue zonder zin breekt het renderen af: G-EMPTY-ROOM naar "Zolder" geeft T-4', () => {
  const puzzle: Puzzle = { ...golden("feest-6x6"), rooms: roomsWithZolder(), globalClues: [{ type: "G-EMPTY-ROOM", room: "hal" }] };
  throwsWithRule(puzzle, "T-4");
});

test("UI-CLUE-ERROR: een clue met een onbekend type breekt het renderen af met regel-ID V-CLUE-WELLFORMED (T-8)", () => {
  throwsWithRule(feestWithClue({ type: "C-HAT" }), "V-CLUE-WELLFORMED");
});

test("UI-CLUE-ERROR: zonder de foute clue rendert dezelfde puzzel wel: de fout komt van de clue", () => {
  // De kamer "Zolder" zonder clue die hem noemt, is geen probleem voor het dossier.
  const puzzle: Puzzle = { ...golden("feest-6x6"), rooms: roomsWithZolder() };
  assert.equal(cards(renderDossier(puzzle)).length, 6);
});

// ---------------------------------------------------------------------------
// ALG
// ---------------------------------------------------------------------------

/** tuinhuis-4x4 waarin Bram een andere naam heeft, ook in de clue van Thijs die hem noemt. */
function tuinhuisWithName(name: string): Puzzle {
  const puzzle = golden("tuinhuis-4x4");
  return {
    ...puzzle,
    persons: puzzle.persons.map((person) => ({
      ...person,
      name: person.name === "Bram" ? name : person.name,
      clues: person.clues.map((clue) => ("person" in clue && clue.person === "Bram" ? { ...clue, person: name } : clue)),
    })),
  };
}

test('ALG: een persoon die "<b>Bas</b>" heet wordt ge-escapet: de HTML bevat geen "<b>" en wel de ge-escapete naam', () => {
  const html = renderDossier(tuinhuisWithName("<b>Bas</b>"));
  assert.ok(!html.includes("<b>"));
  assert.ok(html.includes("&lt;b&gt;Bas&lt;/b&gt;"));
  // Na het lezen van de HTML is de naam terug, op de kaart, op het fiche en in de zin die hem noemt.
  const card = cardOf(html, "<b>Bas</b>");
  assert.equal(card.attrs["data-person"], "<b>Bas</b>");
  assert.equal(one(card, "chip").attrs["aria-label"], "<b>Bas</b>");
  assert.equal(one(card, "chip").text, "<");
  assert.deepEqual(sentences(cardOf(html, "Thijs")), ["Stond precies drie rijen boven <b>Bas</b>."]);
});

test("ALG: een naam met aanhalingstekens breekt niet uit een attribuut", () => {
  const name = `Bas" onclick="alert(1)`;
  const html = renderDossier(tuinhuisWithName(name));
  const card = cardOf(html, name);
  assert.deepEqual(Object.keys(card.attrs).sort(), ["class", "data-person"]);
  assert.deepEqual(Object.keys(one(card, "chip").attrs).sort(), ["aria-label", "class", "role", "style"]);
});

test("ALG: renderen wijzigt de puzzel niet", () => {
  for (const fixture of ["feest-6x6", "landhuis-6x6"]) {
    const puzzle = golden(fixture);
    const before = structuredClone(puzzle);
    assert.notEqual(renderDossier(puzzle), "");
    assert.deepEqual(puzzle, before);
  }
});

test("ALG: twee keer renderen geeft dezelfde HTML", () => {
  const puzzle = golden("landhuis-6x6");
  const html = renderDossier(puzzle);
  assert.equal(cards(html).length, 6);
  assert.equal(renderDossier(puzzle), html);
});

test("ALG: een persoon met een rol of geslacht buiten het formaat geeft een fout en geen half dossier", () => {
  const puzzle = golden("feest-6x6");
  const withPerson = (change: object): Puzzle => ({
    ...puzzle,
    persons: puzzle.persons.map((person) => (person.name === "Koen" ? ({ ...person, ...change } as any) : person)),
  });
  assert.throws(() => renderDossier(withPerson({ gender: "x" })), /R-PERS-2/);
  assert.throws(() => renderDossier(withPerson({ role: "witness" })), /R-PERS-2/);
  // Ook een waarde die toevallig een eigenschap van elk object is, levert geen tekst op.
  assert.throws(() => renderDossier(withPerson({ gender: "toString" })), /R-PERS-2/);
  assert.throws(() => renderDossier(withPerson({ role: "constructor" })), /R-PERS-2/);
});
