import { test } from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { parsePuzzle, type Puzzle } from "../model/puzzle.js";
import { generate } from "../publish/generate.js";
import { ClueSentenceError, clueSentence } from "./clue-sentence.js";
import { renderDossier } from "./dossier.js";
import { renderPortraits } from "./portrait.js";

/*
 * Het dossier (spec §9.3: UI-DOSSIER, UI-GLOBAL, UI-PORTRAIT en UI-CLUE-ERROR). De verwachte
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
 * de test. De enige tag zonder sluittag in het dossier is `input`, het afvinkvakje van een
 * clue (UI-TICK); een attribuut zonder waarde (`checked`) leest als een lege tekst.
 */
function parseHtml(html: string): Node {
  const root: Node = { tag: "#root", attrs: {}, classes: [], children: [], text: "" };
  const stack: Array<{ node: Node; parts: string[] }> = [{ node: root, parts: [] }];
  let last = 0;
  const addText = (text: string): void => {
    for (const open of stack) open.parts.push(text);
  };
  for (const match of html.matchAll(/<(\/?)([\w-]+)((?:\s+[\w:-]+(?:="[^"<>]*")?)*)\s*(\/?)>/g)) {
    addText(html.slice(last, match.index));
    last = match.index + match[0].length;
    const [, closing, tag = "", rawAttrs = "", selfClosing] = match;
    if (closing === "/") {
      const open = stack.pop();
      assert.ok(open !== undefined && stack.length > 0, `</${tag}> zonder open tag`);
      assert.equal(open.node.tag, tag, `</${tag}> sluit <${open.node.tag}>`);
      open.node.text = unescapeHtml(open.parts.join("")).replace(/\s+/g, " ").trim();
      continue;
    }
    const attrs: Record<string, string> = {};
    for (const [, name = "", value = ""] of rawAttrs.matchAll(/([\w:-]+)(?:="([^"]*)")?/g)) {
      attrs[name] = unescapeHtml(value);
    }
    const node: Node = { tag, attrs, classes: (attrs.class ?? "").split(/\s+/).filter(Boolean), children: [], text: "" };
    stack.at(-1)?.node.children.push(node);
    // Een `input` en een vorm in een tekening (`<path …/>`) hebben geen inhoud en geen sluittag.
    if (tag === "input" || selfClosing === "/") continue;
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

test("UI-DOSSIER: elke kaart toont portret, naam, rol, geslacht en status, elk precies één keer", () => {
  const all = cards(renderDossier(golden("landhuis-6x6")));
  assert.equal(all.length, 6);
  for (const card of all) {
    for (const className of ["portrait", "person-name", "person-role", "person-gender", "person-status"]) {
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
// UI-PORTRAIT
// ---------------------------------------------------------------------------

/** Staat het portret op deze kaart in de lijst van het slachtoffer? */
function hasVictimFrame(card: Node): boolean {
  return one(card, "portrait-frame").classes.includes("portrait-frame-victim");
}

/** De tekening van elke persoon van de puzzel volgens portrait.ts, op naam, als boom. */
function drawings(puzzle: Puzzle): Map<string, Node> {
  const svgs = renderPortraits(puzzle.persons);
  return new Map(puzzle.persons.map(({ name }, index) => [name, parseHtml(svgs[index] ?? "").children[0]!]));
}

test("UI-PORTRAIT: in feest-6x6 heeft alleen het portret van Eva de lijst van het slachtoffer, en de lijst hoort niet bij de tekening", () => {
  const puzzle = golden("feest-6x6");
  assert.deepEqual(
    cards(renderDossier(puzzle)).map((card) => [one(card, "person-name").text, hasVictimFrame(card)]),
    [
      ["Eva", true],
      ["Femke", false],
      ["Joost", false],
      ["Koen", false],
      ["Ruben", false],
      ["Tess", false],
    ],
  );
  // Is Tess het slachtoffer in plaats van Eva, dan verhuist de lijst en blijven alle tekeningen gelijk.
  const swapped: Puzzle = {
    ...puzzle,
    persons: puzzle.persons.map((person) => (person.name === "Eva" ? { ...person, role: "suspect" } : person.name === "Tess" ? { ...person, role: "victim" } : person)),
  };
  const [before, after] = [cards(renderDossier(puzzle)), cards(renderDossier(swapped))];
  assert.deepEqual(after.map(hasVictimFrame), [false, false, false, false, false, true]);
  assert.deepEqual(after.map((card) => one(card, "portrait")), before.map((card) => one(card, "portrait")));
});

test("UI-PORTRAIT: het portret is de knop van de persoon, met precies zijn volledige naam als toegankelijke naam; een schermlezer slaat de tekening over (UI-SELECT, UI-A11Y)", () => {
  for (const fixture of ["feest-6x6", "landhuis-6x6"]) {
    const all = cards(renderDossier(golden(fixture)));
    assert.equal(all.length, 6);
    for (const card of all) {
      const button = one(card, "person-select");
      assert.equal(button.tag, "button");
      assert.equal(button.attrs["aria-label"], one(card, "person-name").text);
      assert.equal(one(button, "portrait").attrs["aria-hidden"], "true");
    }
  }
});

test("UI-PORTRAIT: elke kaart toont de tekening van haar eigen persoon, gekozen met alle personen van de puzzel, ook in een andere volgorde", () => {
  const landhuis = golden("landhuis-6x6");
  for (const puzzle of [golden("feest-6x6"), landhuis, { ...landhuis, persons: [...landhuis.persons].reverse() }]) {
    const expected = drawings(puzzle);
    for (const card of cards(renderDossier(puzzle))) {
      const name = one(card, "person-name").text;
      assert.deepEqual(one(card, "portrait"), expected.get(name), name);
    }
  }
  // Dezelfde naam in een andere volgorde van `persons`: hetzelfde portret.
  const reversed = drawings({ ...landhuis, persons: [...landhuis.persons].reverse() });
  for (const [name, drawing] of drawings(landhuis)) assert.deepEqual(reversed.get(name), drawing, name);
});

test('UI-CHIP: in het dossier staat geen badge met letters: bij het portret staat geen tekst, ook niet "Lo" en "Lu" in landhuis-6x6', () => {
  for (const fixture of ["feest-6x6", "landhuis-6x6"]) {
    const html = renderDossier(golden(fixture));
    for (const card of cards(html)) {
      const [button, info] = card.children;
      assert.equal(button, one(card, "person-select"));
      assert.equal(button.text, "", fixture);
      // Alle tekst van de kaart hoort bij de naam, de gegevens, de status en de clues.
      assert.equal(card.text, info?.text);
      assert.deepEqual(info?.children.map((child) => child.classes[0]), ["person-name", "person-meta", "person-status", "clues"]);
      assert.equal(info?.children[0]?.text, card.attrs["data-person"]);
    }
    assert.doesNotMatch(html, /\bchip\b/);
  }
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
  // Na het lezen van de HTML is de naam terug, op de kaart, op de knop en in de zin die hem noemt.
  const card = cardOf(html, "<b>Bas</b>");
  assert.equal(card.attrs["data-person"], "<b>Bas</b>");
  assert.equal(one(card, "person-select").attrs["aria-label"], "<b>Bas</b>");
  assert.equal(one(card, "person-select").text, "");
  assert.deepEqual(sentences(cardOf(html, "Thijs")), ["Stond precies drie rijen boven <b>Bas</b>."]);
});

test("ALG: een naam met aanhalingstekens breekt niet uit een attribuut", () => {
  const name = `Bas" onclick="alert(1)`;
  const html = renderDossier(tuinhuisWithName(name));
  const card = cardOf(html, name);
  assert.deepEqual(Object.keys(card.attrs).sort(), ["class", "data-person"]);
  assert.deepEqual(Object.keys(one(card, "person-select").attrs).sort(), ["aria-label", "aria-pressed", "class", "type"]);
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

// ---------------------------------------------------------------------------
// Aanvulling van de tester (story F2b, #65)
// ---------------------------------------------------------------------------

/** Alle golden fixtures, en de gegenereerde testpuzzels van de preview ("preview:1" tot en met "preview:10", V58). */
let cachedTestPuzzles: Array<[string, Puzzle]> | undefined;
function testPuzzles(): Array<[string, Puzzle]> {
  if (cachedTestPuzzles !== undefined) return cachedTestPuzzles;
  const names = readdirSync(new URL("../../src/fixtures/golden/", import.meta.url))
    .filter((file) => file.endsWith(".puzzle.json"))
    .map((file) => file.replace(".puzzle.json", ""))
    .sort();
  const result: Array<[string, Puzzle]> = names.map((name) => [name, golden(name)]);
  for (let index = 1; index <= 10; index++) {
    const seed = `preview:${index}`;
    result.push([seed, generate(seed, "makkelijk").puzzle]);
  }
  assert.ok(result.length >= 14);
  cachedTestPuzzles = result;
  return result;
}

/** feest-6x6 met andere personen in een andere volgorde. */
function feestInOrder(order: string[]): Puzzle {
  const puzzle = golden("feest-6x6");
  return { ...puzzle, persons: order.map((name) => puzzle.persons.find((person) => person.name === name)!) };
}

test("UI-DOSSIER: de volgorde is die van persons, ook als het slachtoffer niet vooraan staat en de namen niet gesorteerd zijn", () => {
  const html = renderDossier(feestInOrder(["Tess", "Eva", "Koen", "Joost", "Ruben", "Femke"]));
  assert.deepEqual(
    cards(html).map((card) => one(card, "person-name").text),
    ["Tess", "Eva", "Koen", "Joost", "Ruben", "Femke"],
  );
  // De data-person-attributen volgen dezelfde volgorde.
  assert.deepEqual(
    cards(html).map((card) => card.attrs["data-person"]),
    ["Tess", "Eva", "Koen", "Joost", "Ruben", "Femke"],
  );
});

test("UI-PORTRAIT: de lijst in de kleur van het slachtoffer hoort bij het slachtoffer, ook als dat niet de eerste kaart is", () => {
  const html = renderDossier(feestInOrder(["Tess", "Koen", "Eva", "Joost", "Ruben", "Femke"]));
  assert.deepEqual(
    cards(html).map((card) => [one(card, "person-name").text, hasVictimFrame(card), one(card, "person-role").text]),
    [
      ["Tess", false, "Verdachte"],
      ["Koen", false, "Verdachte"],
      ["Eva", true, "Slachtoffer"],
      ["Joost", false, "Verdachte"],
      ["Ruben", false, "Verdachte"],
      ["Femke", false, "Verdachte"],
    ],
  );
});

test("UI-DOSSIER: voor elke golden fixture en elke gegenereerde testpuzzel klopt het dossier met de puzzel (R-PERS-1, R-PERS-2, R-CLUE-0)", () => {
  for (const [title, puzzle] of testPuzzles()) {
    const all = cards(renderDossier(puzzle));
    assert.equal(all.length, puzzle.size, `${title}: aantal kaarten`);
    assert.deepEqual(
      all.map((card) => one(card, "person-name").text),
      puzzle.persons.map((person) => person.name),
      `${title}: volgorde`,
    );
    const roles = all.map((card) => one(card, "person-role").text);
    assert.equal(roles.filter((role) => role === "Slachtoffer").length, 1, `${title}: precies één slachtoffer`);
    assert.equal(roles.filter((role) => role === "Verdachte").length, puzzle.size - 1, `${title}: verdachten`);
    all.forEach((card, index) => {
      const person = puzzle.persons[index]!;
      assert.equal(one(card, "person-role").text, person.role === "victim" ? "Slachtoffer" : "Verdachte", `${title}: ${person.name}`);
      assert.equal(one(card, "person-gender").text, person.gender === "m" ? "man" : "vrouw", `${title}: ${person.name}`);
      assert.equal(one(card, "person-status").text, "Nog niet geplaatst", `${title}: ${person.name}`);
      assert.equal(hasVictimFrame(card), person.role === "victim", `${title}: ${person.name}`);
      assert.equal(sentences(card).length, person.clues.length, `${title}: ${person.name}: aantal zinnen`);
      assert.ok(person.clues.length >= 1);
    });
  }
});

test("UI-DOSSIER: de zinnen op de kaarten zijn die van de vertaaltabel, in de volgorde van de clues, zonder onderwerp (T-1, T-2)", () => {
  for (const [title, puzzle] of testPuzzles()) {
    const all = cards(renderDossier(puzzle));
    puzzle.persons.forEach((person, index) => {
      const shown = sentences(all[index]!);
      assert.deepEqual(
        shown,
        person.clues.map((clue) => clueSentence(clue, person.name, puzzle)),
        `${title}: ${person.name}`,
      );
      for (const sentence of shown) {
        assert.match(sentence, /^\p{Lu}.*\.$/u, `${title}: ${person.name}: ${sentence}`);
        // T-2: de zin van een persoon heeft geen onderwerp: de naam van de eigen persoon staat er niet voor.
        assert.ok(!sentence.startsWith(person.name), `${title}: ${sentence}`);
      }
    });
  }
});

test("UI-DOSSIER: de zin van het slachtoffer, 'moordenaar', staat in elk dossier precies één keer en bij niemand anders", () => {
  for (const [title, puzzle] of testPuzzles()) {
    const html = renderDossier(puzzle);
    const withKiller = cards(html).filter((card) => sentences(card).includes("Was alleen met de moordenaar."));
    assert.deepEqual(
      withKiller.map((card) => one(card, "person-role").text),
      ["Slachtoffer"],
      title,
    );
    assert.equal(parseHtml(html).text.split("moordenaar").length - 1, 1, `${title}: het woord moordenaar`);
  }
});

test("UI-DOSSIER: het dossier verraadt niets over de plaatsing: elke kaart is gelijk opgebouwd en toont geen cel (G-4, UI-COORD)", () => {
  for (const [title, puzzle] of testPuzzles()) {
    const html = renderDossier(puzzle);
    assert.doesNotMatch(html, /Rij \d+, kolom \d+/, title);
    assert.doesNotMatch(html, /\[\s*\d+\s*,\s*\d+\s*\]/, title);
    // Elke verdachte heeft een kaart met dezelfde class en dezelfde lijst om het portret: niemand is gemarkeerd, ook de moordenaar niet.
    const suspects = cards(html).filter((card) => one(card, "person-role").text === "Verdachte");
    assert.equal(suspects.length, puzzle.size - 1);
    const shape = (card: Node): string => JSON.stringify([card.classes, Object.keys(card.attrs).sort(), one(card, "portrait-frame").classes, withClass(card, "person-status").map((status) => status.text)]);
    assert.equal(new Set(suspects.map(shape)).size, 1, title);
  }
});

test("UI-DOSSIER: de clues van een persoon staan in de volgorde van de puzzel, ook omgedraaid (R-CLUE-0)", () => {
  const puzzle = golden("feest-6x6");
  const flipped: Puzzle = {
    ...puzzle,
    persons: puzzle.persons.map((person) => (person.name === "Ruben" ? { ...person, clues: [...person.clues].reverse() } : person)),
  };
  assert.deepEqual(sentences(cardOf(renderDossier(flipped), "Ruben")), ["Stond in de vijfde rij.", "Was alleen met Tess."]);
});

test('UI-DOSSIER: een clue van een verdachte die het slachtoffer noemt (C-DIR, C-OFFSET) noemt haar bij naam, niet "het slachtoffer" (T-3)', () => {
  const base = golden("feest-6x6");
  const puzzle: Puzzle = {
    ...base,
    persons: base.persons.map((person) => {
      if (person.name === "Femke") return { ...person, clues: [...person.clues, { type: "C-DIR", direction: "boven", person: "Eva" } as const] };
      if (person.name === "Joost") return { ...person, clues: [...person.clues, { type: "C-OFFSET", direction: "onder", person: "Eva", k: 2 } as const] };
      return person;
    }),
  };
  const html = renderDossier(puzzle);
  assert.deepEqual(sentences(cardOf(html, "Femke")), ["Zat op een kruk.", "Stond boven Eva."]);
  assert.deepEqual(sentences(cardOf(html, "Joost")), ["Stond naast een piano.", "Stond precies twee rijen onder Eva."]);
  assert.doesNotMatch(parseHtml(html).text, /het slachtoffer/);
});

// UI-GLOBAL ------------------------------------------------------------------

/** feest-6x6 met andere globale clues. */
function feestWithGlobals(globalClues: object[]): Puzzle {
  return { ...golden("feest-6x6"), globalClues: globalClues as Puzzle["globalClues"] };
}

test("UI-GLOBAL: elke vorm van een globale clue staat als zin onder 'Algemeen', in de volgorde van globalClues (§4.3)", () => {
  const cases: Array<[clue: object, sentence: string]> = [
    [{ type: "G-NO-EMPTY" }, "Er was geen lege kamer."],
    [{ type: "G-EMPTY-ROOM", room: "bar" }, "Niemand was in de Bar."],
    [{ type: "G-EMPTY-ROOM", room: "bar", negated: true }, "Er was iemand in de Bar."],
    [{ type: "G-COUNT-ROOM", room: "keuken", k: 0 }, "Er was niemand in de Keuken."],
    [{ type: "G-COUNT-ROOM", room: "keuken", k: 1 }, "Er was precies één persoon in de Keuken."],
    [{ type: "G-COUNT-ROOM", room: "bar", k: 2 }, "Er waren precies twee mensen in de Bar."],
    [{ type: "G-COUNT-ROOM", room: "hal", k: 0, negated: true }, "Er was minstens één persoon in de Hal."],
    [{ type: "G-COUNT-ROOM", room: "hal", k: 1, negated: true }, "Er was niet precies één persoon in de Hal."],
    [{ type: "G-COUNT-ROOM", room: "balzaal", k: 2, negated: true }, "Er waren niet precies twee mensen in de Balzaal."],
  ];
  const html = renderDossier(feestWithGlobals(cases.map(([clue]) => clue)));
  const block = one(parseHtml(html), "global-clues");
  assert.deepEqual(
    findAll(block, isHeading).map((heading) => heading.text),
    ["Algemeen"],
  );
  assert.deepEqual(
    sentences(block),
    cases.map(([, sentence]) => sentence),
  );
  // Geen van de zinnen staat op een kaart.
  for (const card of cards(html)) assert.doesNotMatch(card.text, /Er was|Er waren|Niemand was/);
});

test("UI-GLOBAL: de volgorde van globalClues bepaalt de volgorde van de zinnen, ook omgedraaid", () => {
  const puzzle = golden("landhuis-6x6");
  const flipped: Puzzle = { ...puzzle, globalClues: [...puzzle.globalClues].reverse() };
  assert.deepEqual(sentences(one(parseHtml(renderDossier(flipped)), "global-clues")), [
    "Er was precies één persoon in de Keuken.",
    "Niemand was in de Eetkamer.",
  ]);
});

test("UI-GLOBAL: een verdachte die 'Algemeen' heet is geen kop 'Algemeen' en geeft geen blok met globale clues", () => {
  const root = parseHtml(renderDossier(tuinhuisWithName("Algemeen")));
  assert.equal(withClass(root, "global-clues").length, 0);
  assert.equal(withClass(root, "global-title").length, 0);
  // Het is een persoon: één kaart met die naam, en niets daarbuiten heet zo.
  assert.equal(cards(renderDossier(tuinhuisWithName("Algemeen"))).filter((card) => one(card, "person-name").text === "Algemeen").length, 1);
});

test("UI-GLOBAL: het blok 'Algemeen' is er precies dan als de puzzel globale clues heeft, met evenveel zinnen, buiten de kaarten", () => {
  for (const [title, puzzle] of testPuzzles()) {
    const root = parseHtml(renderDossier(puzzle));
    const blocks = withClass(root, "global-clues");
    if (puzzle.globalClues.length === 0) {
      assert.equal(blocks.length, 0, title);
      assert.deepEqual(findAll(root, isHeading).filter((heading) => heading.text === "Algemeen"), [], title);
      continue;
    }
    assert.equal(blocks.length, 1, title);
    const block = blocks[0]!;
    assert.deepEqual(
      findAll(block, isHeading).map((heading) => heading.text),
      ["Algemeen"],
      title,
    );
    assert.deepEqual(sentences(block), puzzle.globalClues.map((clue) => clueSentence(clue, null, puzzle)), title);
    for (const card of withClass(root, "person-card")) assert.equal(withClass(card, "global-clues").length, 0, title);
  }
});

// UI-PORTRAIT ----------------------------------------------------------------

/** feest-6x6 met andere namen voor Femke, Tess en Koen, ook in de clues die hen noemen. */
function feestRenamed(renamed: Record<string, string>): Puzzle {
  const puzzle = golden("feest-6x6");
  const rename = (name: string): string => renamed[name] ?? name;
  return {
    ...puzzle,
    persons: puzzle.persons.map((person) => ({
      ...person,
      name: rename(person.name),
      clues: person.clues.map((clue) => ("person" in clue ? { ...clue, person: rename(clue.person) } : clue)),
    })),
  };
}

test("UI-CHIP: in het dossier hebben Marieke, Maud en Milan geen badge (Mar, Mau, Mi), maar hun portret met hun volledige naam ernaast", () => {
  const puzzle = feestRenamed({ Femke: "Marieke", Tess: "Maud", Koen: "Milan" });
  const html = renderDossier(puzzle);
  for (const name of ["Marieke", "Maud", "Milan", "Eva", "Joost", "Ruben"]) {
    const card = cardOf(html, name);
    // Het portret staat op dezelfde kaart als de naam, vóór de naam in de documentvolgorde.
    const [button, info] = card.children;
    assert.equal(button, one(card, "person-select"));
    assert.equal(button.text, "");
    assert.equal(button.attrs["aria-label"], name);
    assert.deepEqual(one(button, "portrait"), drawings(puzzle).get(name));
    assert.equal(info?.children[0], one(card, "person-name"));
  }
  assert.deepEqual(sentences(cardOf(html, "Ruben")), ["Was alleen met Maud.", "Stond in de vijfde rij."]);
});

test("UI-PORTRAIT: de portretten in het dossier van een puzzel verschillen, en elk is de tekening van de persoon op de kaart (hele puzzel, alle testpuzzels)", () => {
  for (const [title, puzzle] of testPuzzles()) {
    const shown = cards(renderDossier(puzzle)).map((card) => [one(card, "person-name").text, one(card, "portrait")] as const);
    assert.equal(new Set(shown.map(([, portrait]) => JSON.stringify(portrait))).size, puzzle.size, title);
    assert.deepEqual(new Map(shown), drawings(puzzle), title);
  }
});

// UI-CLUE-ERROR --------------------------------------------------------------

/** feest-6x6 met een extra clue bij de persoon met deze naam. */
function feestWithClueFor(name: string, clue: object): Puzzle {
  const puzzle = golden("feest-6x6");
  return {
    ...puzzle,
    persons: puzzle.persons.map((person) => (person.name === name ? { ...person, clues: [...person.clues, clue as never] } : person)),
  };
}

for (const [title, clue, ruleId] of [
  ["C-ON met een blokkerend object, ontkend", { type: "C-ON", object: "table", negated: true }, "R-CLUE-6"],
  ["C-ROW met k = 6 bij N = 6", { type: "C-ROW", k: 6 }, "R-CLUE-8"],
  ["C-COL met k = -1", { type: "C-COL", k: -1 }, "R-CLUE-8"],
  ["C-WITH met een onbekende persoon", { type: "C-WITH", person: "Zoë" }, "V-CLUE-WELLFORMED"],
  ["C-WITH met de eigen persoon", { type: "C-WITH", person: "Femke" }, "R-CLUE-5"],
  ["C-ROW zonder parameter k", { type: "C-ROW" }, "V-CLUE-WELLFORMED"],
  ["C-ROOM naar een onbekende kamer", { type: "C-ROOM", room: "zolder" }, "V-CLUE-WELLFORMED"],
] as const) {
  test(`UI-CLUE-ERROR: ${title} breekt het renderen af met regel-ID ${ruleId} (T-8)`, () => {
    throwsWithRule(feestWithClueFor("Femke", clue), ruleId);
  });
}

test("UI-CLUE-ERROR: een foute clue breekt het renderen af, waar ook in het dossier: bij de eerste persoon, de laatste en het slachtoffer", () => {
  const bad = { type: "C-ON", object: "table" };
  for (const name of ["Eva", "Femke", "Tess"]) {
    throwsWithRule(feestWithClueFor(name, bad), "R-CLUE-3");
  }
  const order = feestInOrder(["Tess", "Eva", "Koen", "Joost", "Ruben", "Femke"]);
  throwsWithRule(
    { ...order, persons: order.persons.map((person, index) => (index === 0 ? { ...person, clues: [...person.clues, bad as never] } : person)) },
    "R-CLUE-3",
  );
});

test("UI-CLUE-ERROR: een globale clue die niet goedgevormd is breekt het renderen af, ook als hij na goede globale clues staat", () => {
  throwsWithRule(feestWithGlobals([{ type: "G-NO-EMPTY" }, { type: "G-NO-EMPTY", negated: true }]), "V-CLUE-WELLFORMED");
  throwsWithRule(feestWithGlobals([{ type: "G-NO-EMPTY" }, { type: "G-COUNT-ROOM", room: "bar", k: 5 }]), "R-CLUE-8");
  throwsWithRule(feestWithGlobals([{ type: "G-NO-EMPTY" }, { type: "G-COUNT-ROOM", room: "bar" }]), "V-CLUE-WELLFORMED");
});

test("UI-CLUE-ERROR: de moordregel met negated geeft geen zin maar een fout met V-CLUE-WELLFORMED", () => {
  const puzzle = golden("feest-6x6");
  throwsWithRule(
    { ...puzzle, persons: puzzle.persons.map((person) => (person.role === "victim" ? { ...person, clues: [{ type: "R-KILL-1", negated: true } as never] } : person)) },
    "V-CLUE-WELLFORMED",
  );
});

test("UI-CLUE-ERROR: een goedgevormde puzzel geeft alleen tekst terug, en een foute geeft nooit een gedeeltelijk dossier", () => {
  for (const [title, puzzle] of testPuzzles()) assert.equal(typeof renderDossier(puzzle), "string", title);
  let result: unknown = "niet gezet";
  try {
    result = renderDossier(feestWithClueFor("Tess", { type: "C-ON", object: "table" }));
  } catch {
    // verwacht
  }
  assert.equal(result, "niet gezet");
});

// ALG ------------------------------------------------------------------------

test("ALG: namen met tekens uit HTML staan ge-escapet op de kaart, de knop en in de zinnen, en komen er na het lezen identiek uit", () => {
  for (const name of ["<script>alert(1)</script>", "Tom & Jerry", "O'Brien", 'Bas"onmouseover="x', "&lt;b&gt;", "<img src=x onerror=1>"]) {
    const html = renderDossier(tuinhuisWithName(name));
    assert.ok(!html.includes(name) || !/[<>"]/.test(name), `${name}: ongeëscaped in de HTML`);
    assert.doesNotMatch(html, /<script|<img/);
    const card = cardOf(html, name);
    assert.equal(card.attrs["data-person"], name);
    assert.equal(one(card, "person-select").attrs["aria-label"], name);
    assert.ok(sentences(cardOf(html, "Thijs")).some((sentence) => sentence.includes(name)), name);
  }
  // Niet dubbel ge-escapet.
  const html = renderDossier(tuinhuisWithName("Tom & Jerry"));
  assert.ok(html.includes("Tom &amp; Jerry"));
  assert.ok(!html.includes("&amp;amp;"));
});

function deepFreeze<T>(value: T): T {
  if (typeof value === "object" && value !== null) {
    for (const child of Object.values(value)) deepFreeze(child);
    Object.freeze(value);
  }
  return value;
}

test("ALG: renderDossier wijzigt zijn invoer niet, ook niet als die diep bevroren is", () => {
  for (const [title, puzzle] of testPuzzles().slice(0, 6)) {
    const before = structuredClone(puzzle);
    const frozen = deepFreeze(structuredClone(puzzle));
    assert.equal(renderDossier(frozen), renderDossier(puzzle), title);
    assert.deepEqual(frozen, before, title);
  }
});

test("ALG: de uitvoer hangt alleen van de puzzel af: een kopie geeft dezelfde HTML, en de volgorde van aanroepen maakt niets uit", () => {
  const puzzle = golden("landhuis-6x6");
  const first = renderDossier(puzzle);
  renderDossier(golden("feest-6x6"));
  assert.equal(renderDossier(structuredClone(puzzle)), first);
});
