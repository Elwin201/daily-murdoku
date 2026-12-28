import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { PERSON_NAMES } from "../model/names.js";
import type { Puzzle } from "../model/puzzle.js";
import { CLOTHING, drawPortrait, HAIRSTYLES, INK, type PortraitParts } from "./portrait-drawing.js";
import { choosePortraits, renderPortraits, type Sitter } from "./portrait.js";

/*
 * Het portret van een persoon (spec §9.3, UI-PORTRAIT, besluit V88). De scenario's komen uit de
 * story (#169).
 */

/** Een puzzel uit src/fixtures/; `tsc` kopieert geen JSON, dus het pad loopt vanuit dist/ui/ terug naar src/. */
function readPuzzle(path: string): Puzzle {
  return JSON.parse(readFileSync(new URL(`../../src/fixtures/${path}.puzzle.json`, import.meta.url), "utf8")) as Puzzle;
}

const FEEST = readPuzzle("golden/feest-6x6");
const GOLDEN = ["atelier-6x6", "feest-6x6", "landhuis-6x6", "tuinhuis-4x4", "villa-6x6"];

/** De personen van preview:2, preview:3 en preview:8 op 2026-12-28 (`generate(seed, "makkelijk")`). */
const PREVIEW_GROUPS = [
  ["Bram", "Emma", "Ingrid", "Karin", "Pieter", "Tess"],
  ["Joost", "Daan", "Ingrid", "Koen", "Petra", "Thijs"],
  ["Jeroen", "Frank", "Ingrid", "Julia", "Kees", "Lars"],
];

/** De tekening van elke persoon, op naam. */
function byName(persons: readonly Sitter[]): Map<string, string> {
  const drawings = renderPortraits(persons);
  assert.equal(drawings.length, persons.length);
  return new Map(persons.map((person, index) => [person.name, drawings[index] ?? ""]));
}

/** Een vaste, kleine pseudo-willekeurige reeks (mulberry32): elke falende run is te herhalen. */
function seededRandom(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function shuffled<T>(items: readonly T[], random: () => number): T[] {
  const result = [...items];
  for (let i = result.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [result[i], result[j]] = [result[j] as T, result[i] as T];
  }
  return result;
}

const MEN = PERSON_NAMES.filter(({ gender }) => gender === "m");
const WOMEN = PERSON_NAMES.filter(({ gender }) => gender === "v");

/** 1000 vaste willekeurige groepen van zes uit de namenlijst; elke tiende bestaat uit zes mannen, elke tiende uit zes vrouwen. */
function groupsOfSix(): Sitter[][] {
  const random = seededRandom(169);
  return Array.from({ length: 1000 }, (_, index) => {
    const pool = index % 10 === 0 ? MEN : index % 10 === 1 ? WOMEN : PERSON_NAMES;
    return shuffled(pool, random).slice(0, 6);
  });
}

test("UI-PORTRAIT: het portret van Ruben uit feest-6x6 is twee keer exact gelijk, net als dat van de anderen", () => {
  const first = byName(FEEST.persons);
  const second = byName(structuredClone(FEEST.persons));
  assert.match(first.get("Ruben") ?? "", /^<svg /);
  assert.equal(second.get("Ruben"), first.get("Ruben"));
  assert.deepEqual(second, first);
});

test("UI-PORTRAIT: de keuze gebruikt geen toeval, geen klok en geen taalinstelling, zodat elke browser hetzelfde kiest", (t) => {
  const expected = renderPortraits(FEEST.persons);
  const forbidden = (): never => {
    throw new Error("het portret mag hier niet van afhangen");
  };
  t.mock.method(Math, "random", forbidden);
  t.mock.method(Date, "now", forbidden);
  t.mock.method(String.prototype, "localeCompare", forbidden);
  const actual = renderPortraits(FEEST.persons);
  t.mock.restoreAll();
  assert.deepEqual(actual, expected);
});

/** Dezelfde puzzel waarin alleen één ding anders is (story #169, "het gezicht verraadt niets"). */
const VARIANTS: Array<[what: string, change: (puzzle: Puzzle) => void]> = [
  [
    "wie het slachtoffer is",
    ({ persons }) => {
      const victim = persons.findIndex(({ role }) => role === "victim");
      const next = (victim + 1) % persons.length;
      for (const [index, person] of persons.entries()) person.role = index === next ? "victim" : "suspect";
    },
  ],
  [
    "de clues",
    (puzzle) => {
      for (const person of puzzle.persons) person.clues = [{ type: "C-ALONE", negated: true }];
      puzzle.globalClues = [{ type: "G-NO-EMPTY" }];
    },
  ],
  [
    "de kamers en hun indeling",
    (puzzle) => {
      puzzle.rooms = [
        { id: "x", name: "Serre" },
        { id: "y", name: "Washok" },
      ];
      puzzle.roomGrid = puzzle.roomGrid.map((row, r) => row.map(() => (r === 0 ? "x" : "y")));
    },
  ],
  [
    "de objecten",
    (puzzle) => {
      puzzle.objects = [{ type: "cactus", cells: [[0, 0]] }];
    },
  ],
  [
    "de graad",
    (puzzle) => {
      puzzle.difficulty = puzzle.difficulty === "makkelijk" ? "gemiddeld" : "makkelijk";
    },
  ],
  ["de volgorde van de personen", (puzzle) => void puzzle.persons.reverse()],
];

for (const [what, change] of VARIANTS) {
  test(`UI-PORTRAIT, V-CLUE-NO-REVEAL, G-4: het gezicht verraadt niets, alleen anders is ${what}`, () => {
    for (const name of GOLDEN) {
      const puzzle = readPuzzle(`golden/${name}`);
      const changed = structuredClone(puzzle);
      change(changed);
      assert.notDeepEqual(changed, puzzle, name);
      const before = byName(puzzle.persons);
      const after = byName(changed.persons);
      for (const { name: person } of puzzle.persons) assert.equal(after.get(person), before.get(person), `${person} in ${name}`);
    }
  });
}

test("UI-PORTRAIT: elke volgorde van de personen geeft dezelfde portretten, ook bij acht personen", () => {
  const random = seededRandom(88);
  for (const persons of [FEEST.persons, PERSON_NAMES.slice(14, 22)]) {
    const expected = byName(persons);
    for (let round = 0; round < 50; round++) {
      const actual = byName(shuffled(persons, random));
      for (const [name, drawing] of expected) assert.equal(actual.get(name), drawing, name);
    }
  }
});

test("UI-PORTRAIT: Ingrid heeft in preview:2, preview:3 en preview:8 drie verschillende portretten", () => {
  // De groepen staan vast in de test, zodat een wijziging van de generator hem niet raakt.
  const groups = PREVIEW_GROUPS.map((names) =>
    names.map((name) => {
      const person = PERSON_NAMES.find((entry) => entry.name === name);
      assert.ok(person, name);
      return person;
    }),
  );
  const drawings = groups.map((persons) => byName(persons).get("Ingrid"));
  assert.ok(drawings.every((drawing) => drawing !== undefined));
  assert.equal(new Set(drawings).size, 3);
});

test("UI-PORTRAIT: een andere persoon in de puzzel, of een ander geslacht van een ander, kan elk portret veranderen", () => {
  const ruben = (persons: readonly Sitter[]): string => byName(persons).get("Ruben") ?? "";
  const others = PERSON_NAMES.filter(({ name }) => !FEEST.persons.some((person) => person.name === name));
  const drawings = others.map((other) => ruben([...FEEST.persons.filter(({ name }) => name !== "Eva"), other]));
  // Met 34 andere zesde personen krijgt Ruben vrijwel altijd een ander portret; gelijk mag, dus geen exacte telling.
  assert.ok(new Set(drawings).size > 30, `${new Set(drawings).size} verschillende portretten`);
  // Het geslacht van een ander werkt door in de keuzes. In één groep kan het portret toevallig gelijk blijven,
  // dus telt de test 1000 groepen, met telkens het geslacht van de eerste anders.
  const changed = groupsOfSix().filter((group) => {
    const [first, second] = group as [Sitter, Sitter, ...Sitter[]];
    const swapped: Sitter[] = [{ name: first.name, gender: first.gender === "m" ? "v" : "m" }, ...group.slice(1)];
    return byName(swapped).get(second.name) !== byName(group).get(second.name);
  });
  assert.ok(changed.length > 0, "het geslacht van een ander verandert nooit een portret");
});

test("UI-PORTRAIT: in 1000 groepen van zes heeft niemand hetzelfde kapsel of hoofddeksel of dezelfde achtergrondkleur als een ander", () => {
  for (const group of groupsOfSix()) {
    const names = group.map(({ name }) => name).join(", ");
    const parts = choosePortraits(group);
    assert.equal(new Set(parts.map(({ hairstyle }) => hairstyle)).size, 6, `kapsel: ${names}`);
    assert.equal(new Set(parts.map(({ background }) => background)).size, 6, `achtergrond: ${names}`);
  }
});

test("UI-PORTRAIT: de tekening toont de gekozen achtergrondkleur, zodat ook in de tekening zes kleuren staan", () => {
  for (const group of groupsOfSix().slice(0, 100)) {
    const backgrounds = renderPortraits(group).map((svg) => /^<svg [^>]*><rect width="100" height="100" fill="(#[0-9a-f]{6})"/.exec(svg)?.[1]);
    assert.deepEqual(
      backgrounds,
      choosePortraits(group).map(({ background }) => background),
    );
    assert.equal(new Set(backgrounds).size, 6);
  }
});

test("UI-PORTRAIT, R-PERS-2: kapsel, hoofddeksel en kleding passen bij het geslacht, en alleen een man heeft een baard of snor", () => {
  const random = seededRandom(40);
  const seen = { m: new Set<string>(), v: new Set<string>() };
  const beards = new Set<string>();
  for (let round = 0; round < 100; round++) {
    // Alle 40 namen, telkens anders verdeeld; elke vijfde ronde met het andere geslacht dan in de namenlijst.
    const sitters = shuffled(PERSON_NAMES, random).map(
      ({ name, gender }): Sitter => ({ name, gender: round % 5 !== 0 ? gender : gender === "m" ? "v" : "m" }),
    );
    for (let start = 0; start < sitters.length; start += 5) {
      const group = sitters.slice(start, start + 5);
      choosePortraits(group).forEach((parts, index) => {
        const { name, gender } = group[index] as Sitter;
        assert.ok((HAIRSTYLES[gender] as readonly string[]).includes(parts.hairstyle), `${name} (${gender}): ${parts.hairstyle}`);
        assert.ok((CLOTHING[gender] as readonly string[]).includes(parts.clothing), `${name} (${gender}): ${parts.clothing}`);
        if (gender === "v") assert.equal(parts.beard, "none", name);
        else beards.add(parts.beard);
        seen[gender].add(parts.hairstyle).add(parts.clothing);
      });
    }
  }
  // Elk onderdeel uit de lijsten komt ook echt voor.
  for (const gender of ["m", "v"] as const) {
    assert.deepEqual([...seen[gender]].sort(), [...HAIRSTYLES[gender], ...CLOTHING[gender]].sort());
  }
  // Een man kan een baard of snor hebben; welke soorten er zijn, is een bouwkeuze.
  assert.ok([...beards].some((beard) => beard !== "none"));
});

test("UI-PORTRAIT: acht personen met namen buiten de namenlijst hebben elk een eigen portret, zonder naam in de tekening", () => {
  const persons: Sitter[] = [
    { name: "O'Brien <b>", gender: "m" },
    { name: "🕵️‍♀️", gender: "v" },
    { name: 'Zoë "Zed" & co', gender: "v" },
    { name: "李雷", gender: "m" },
    { name: "Bas", gender: "m" },
    { name: "bas", gender: "m" },
    { name: "Karel-Jan", gender: "m" },
    { name: "Ömer", gender: "m" },
  ];
  const drawings = renderPortraits(persons);
  assert.equal(new Set(drawings).size, 8);
  for (const { name } of persons) {
    for (const svg of drawings) {
      assert.match(svg, /^<svg .*<\/svg>$/);
      assert.ok(!svg.includes(name), name);
      assert.doesNotMatch(svg, /O'Brien|O&#39;Brien|&lt;|&amp;|<b>/);
    }
  }
});

test("UI-PORTRAIT: ook bij 7 tot en met 40 personen, en bij 16 van één geslacht, zijn geen twee tekeningen gelijk", () => {
  const groups = [...Array.from({ length: 34 }, (_, index) => PERSON_NAMES.slice(0, index + 7)), MEN.slice(0, 16), WOMEN.slice(0, 16)];
  for (const group of groups) assert.equal(new Set(renderPortraits(group)).size, group.length, `${group.length} personen`);
});

test("UI-PORTRAIT: ook als twee personen bij toeval dezelfde keuzes krijgen, is hun tekening niet gelijk", () => {
  // Ongeveer één op de honderd miljoen paren krijgt dezelfde keuzes: bij 30.000 vrouwen (450 miljoen paren)
  // gebeurt dat een paar keer. Zonder herkansing in choosePortraits faalt deze test.
  const crowd = Array.from({ length: 30_000 }, (_, index): Sitter => ({ name: `Persoon ${index}`, gender: "v" }));
  assert.equal(new Set(renderPortraits(crowd)).size, crowd.length);
});

test("UI-A11Y, UI-FONTS: de tekening is verborgen voor een schermlezer en verwijst nergens naar", () => {
  for (const svg of renderPortraits(PERSON_NAMES)) {
    assert.match(svg, /^<svg [^>]*aria-hidden="true"/);
    assert.doesNotMatch(svg, /<title|<desc|<text|aria-label|role=|tabindex/);
    assert.doesNotMatch(svg, /href|src=|url\(|:\/\/|<image|<use|<style|<script|@import|data:/i);
  }
});

test("ALG: een hoofddoek heeft nooit de kleur van de lijnen, anders is hij een zwarte vlek", () => {
  const headscarves = groupsOfSix().flatMap(choosePortraits).filter(({ hairstyle }) => hairstyle === "headscarf");
  assert.ok(headscarves.length > 0);
  assert.ok(headscarves.every(({ accent }) => accent !== INK));
});

test("ALG: een tekening heeft geen id, zodat hetzelfde portret vaker op een pagina kan staan (dossier en bord)", () => {
  const page = [...renderPortraits(PERSON_NAMES), ...renderPortraits(PERSON_NAMES)].join("");
  const ids = [...page.matchAll(/\bid="([^"]*)"/g)].map((match) => match[1]);
  assert.deepEqual(ids, []);
});

test("ALG: elk begonnen element in een tekening wordt gesloten en elk pad heeft alleen eindige getallen", () => {
  for (const svg of renderPortraits(PERSON_NAMES)) {
    const open: string[] = [];
    for (const [, close, tag, selfClosing] of svg.matchAll(/<(\/?)([a-z]+)[^>]*?(\/?)>/g)) {
      if (close) assert.equal(open.pop(), tag);
      else if (!selfClosing) open.push(tag ?? "");
    }
    assert.deepEqual(open, []);
    assert.doesNotMatch(svg, /undefined|NaN|null|\[object/);
  }
});

test("ALG: elk onderdeel is in de tekening terug te zien", () => {
  const base: PortraitParts = {
    hairstyle: "hat", hair: "#3a302b", skin: "#f3dcc0", head: "oval", brows: "arched", nose: "straight", mouth: "smile", beard: "goatee",
    glasses: "none", clothing: "tie", clothColor: "#9c4a3f", accent: "#8f2c26", hatColor: "#5a4a3e", earrings: false, lipstick: false,
    wrinkles: false, background: "#efe2c8",
  };
  const other: PortraitParts = {
    hairstyle: "curls", hair: "#e4ddd0", skin: "#8a6047", head: "round", brows: "stern", nose: "pointed", mouth: "pout", beard: "full",
    glasses: "monocle", clothing: "scarf", clothColor: "#5f7387", accent: "#b0894f", hatColor: "#3f4a50", earrings: true, lipstick: true,
    wrinkles: true, background: "#dde4e4",
  };
  const expected = drawPortrait(base);
  for (const key of Object.keys(base) as Array<keyof PortraitParts>) {
    assert.notEqual(drawPortrait({ ...base, [key]: other[key] }), expected, key);
  }
  const styles = [...new Set([...HAIRSTYLES.m, ...HAIRSTYLES.v])];
  assert.equal(new Set(styles.map((hairstyle) => drawPortrait({ ...base, hairstyle }))).size, styles.length);
  const clothes = [...new Set([...CLOTHING.m, ...CLOTHING.v])];
  assert.equal(new Set(clothes.map((clothing) => drawPortrait({ ...base, clothing }))).size, clothes.length);
});

test("ALG: renderPortraits wijzigt zijn invoer niet, en geeft voor niemand een lege lijst", () => {
  const persons = Object.freeze(FEEST.persons.map((person) => Object.freeze({ ...person })));
  const copy = structuredClone(persons);
  renderPortraits(persons);
  assert.deepEqual(persons, copy);
  assert.deepEqual(renderPortraits([]), []);
});

test("ALG: de portretten van dezelfde personen worden één keer berekend, zodat een klik op het bord ze niet opnieuw kiest", () => {
  const persons = FEEST.persons.map(({ name, gender }) => ({ name, gender }));
  assert.equal(renderPortraits(persons), renderPortraits(persons));
  // Een andere lijst met dezelfde personen geeft gelijke tekeningen.
  assert.deepEqual(renderPortraits([...persons]), renderPortraits(persons));
});
