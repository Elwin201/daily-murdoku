import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { PERSON_NAMES } from "../model/names.js";
import type { Gender, Puzzle } from "../model/puzzle.js";
import { CLOTHING, drawPortrait, HAIRSTYLES, type PortraitParts } from "./portrait-drawing.js";
import { choosePortraits, renderPortraits, type Sitter } from "./portrait.js";

/*
 * Aanvulling op portrait.test.ts (spec UI-PORTRAIT, besluit V88): uitputtende en ruime controles die
 * de eigenschappen van de spec harder aanpakken dan de steekproeven daar, en lastige invoer. De
 * eis "binnen een puzzel verschillend" komt uit de spec (UI-PORTRAIT, "Onderling verschil") en
 * story #169.
 */

function readPuzzle(path: string): Puzzle {
  return JSON.parse(readFileSync(new URL(`../../src/fixtures/${path}.puzzle.json`, import.meta.url), "utf8")) as Puzzle;
}

const FEEST = readPuzzle("golden/feest-6x6");
const MEN = PERSON_NAMES.filter(({ gender }) => gender === "m");
const WOMEN = PERSON_NAMES.filter(({ gender }) => gender === "v");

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

/** Alle `size` uit `items`, in volgorde van de lijst. */
function* combinations<T>(items: readonly T[], size: number): Generator<T[]> {
  const index = Array.from({ length: size }, (_, i) => i);
  for (;;) {
    yield index.map((i) => items[i] as T);
    let i = size - 1;
    while (i >= 0 && index[i] === items.length - size + i) i--;
    if (i < 0) return;
    index[i] = (index[i] as number) + 1;
    for (let j = i + 1; j < size; j++) index[j] = (index[j - 1] as number) + 1;
  }
}

function permutations<T>(items: readonly T[]): T[][] {
  if (items.length <= 1) return [[...items]];
  return items.flatMap((item, i) => permutations([...items.slice(0, i), ...items.slice(i + 1)]).map((rest) => [item, ...rest]));
}

function byName(persons: readonly Sitter[]): Map<string, string> {
  const drawings = renderPortraits(persons);
  assert.equal(drawings.length, persons.length);
  return new Map(persons.map((person, index) => [person.name, drawings[index] as string]));
}

/** Het kapsel en de achtergrond van elke persoon in de groep zijn onderling verschillend; zo niet, dan een melding. */
function distinctnessProblem(group: readonly Sitter[]): string | undefined {
  const label = group.map(({ name, gender }) => `${name}/${gender}`).join(", ");
  const parts = choosePortraits(group);
  if (parts.length !== group.length) return `aantal portretten: ${label}`;
  if (new Set(parts.map(({ hairstyle }) => hairstyle)).size !== group.length) return `kapsel: ${label}`;
  if (new Set(parts.map(({ background }) => background)).size !== group.length) return `achtergrond: ${label}`;
  if (new Set(parts.map(drawPortrait)).size !== group.length) return `tekening: ${label}`;
  return undefined;
}

test("UI-PORTRAIT: elk van de 720 volgordes van de personen van feest-6x6 geeft dezelfde portretten", () => {
  const expected = byName(FEEST.persons);
  const orders = permutations(FEEST.persons);
  assert.equal(orders.length, 720);
  for (const order of orders) {
    const actual = byName(order);
    for (const [name, drawing] of expected) assert.equal(actual.get(name), drawing, `${name} bij ${order.map((p) => p.name).join(",")}`);
  }
});

test("UI-PORTRAIT: de volgorde van het slachtoffer en de verdachten zoals de generator ze zet (G-8) verandert niets", () => {
  // Het slachtoffer eerst, daarna de verdachten op naam; vergeleken met elke keuze van slachtoffer.
  const expected = byName(FEEST.persons);
  for (const victim of FEEST.persons) {
    const order = [victim, ...FEEST.persons.filter((p) => p !== victim).sort((a, b) => (a.name < b.name ? -1 : 1))];
    const actual = byName(order);
    for (const [name, drawing] of expected) assert.equal(actual.get(name), drawing, `${name}, slachtoffer ${victim.name}`);
  }
});

test("UI-PORTRAIT, V-CLUE-NO-REVEAL, G-4: het portret leest van een persoon alleen naam en geslacht, niets anders", () => {
  const expected = renderPortraits(FEEST.persons);
  const guarded = FEEST.persons.map((person): Sitter => {
    const guard = (field: string) => (): never => {
      throw new Error(`het portret leest ${field}`);
    };
    const sitter = { name: person.name, gender: person.gender };
    for (const field of ["role", "clues", "id", "cell", "solution", "placement"]) {
      Object.defineProperty(sitter, field, { enumerable: true, get: guard(field) });
    }
    return sitter;
  });
  assert.deepEqual(renderPortraits(guarded), expected);
});

test("UI-PORTRAIT: in alle 38.760 groepen van zes mannen en alle 38.760 van zes vrouwen heeft niemand hetzelfde kapsel, dezelfde achtergrond of dezelfde tekening", () => {
  let groups = 0;
  for (const pool of [MEN, WOMEN]) {
    for (const group of combinations(pool, 6)) {
      groups++;
      const problem = distinctnessProblem(group);
      if (problem) assert.fail(problem);
    }
  }
  assert.equal(groups, 2 * 38_760);
});

test("UI-PORTRAIT, R-PERS-2: in 20.000 gemengde groepen van twee tot en met zes personen, met het geslacht uit de puzzel, is niemand gelijk en past alles bij het geslacht", () => {
  const random = seededRandom(1169);
  const seen = { head: new Set<string>(), brows: new Set<string>(), nose: new Set<string>(), mouth: new Set<string>(), beard: new Set<string>(), glasses: new Set<string>(), skin: new Set<string>(), hair: new Set<string>(), clothColor: new Set<string>(), accent: new Set<string>(), hatColor: new Set<string>(), background: new Set<string>(), hairstyle: new Set<string>(), clothing: new Set<string>() };
  const flags = { earringsWomen: new Set<boolean>(), lipstickWomen: new Set<boolean>(), wrinkles: new Set<boolean>() };
  const perName = new Map<string, number>();
  for (let round = 0; round < 20_000; round++) {
    const size = 2 + (round % 5);
    // Het geslacht komt uit de puzzel: willekeurig, los van de namenlijst.
    const group = shuffled(PERSON_NAMES, random)
      .slice(0, size)
      .map(({ name }): Sitter => ({ name, gender: random() < 0.5 ? "m" : "v" }));
    const problem = distinctnessProblem(group);
    if (problem) assert.fail(problem);
    choosePortraits(group).forEach((parts, index) => {
      const { name, gender } = group[index] as Sitter;
      perName.set(name, (perName.get(name) ?? 0) + 1);
      const label = `${name}/${gender}`;
      assert.ok((HAIRSTYLES[gender] as readonly string[]).includes(parts.hairstyle), `${label}: ${parts.hairstyle}`);
      assert.ok((CLOTHING[gender] as readonly string[]).includes(parts.clothing), `${label}: ${parts.clothing}`);
      if (gender === "v") {
        assert.equal(parts.beard, "none", label);
        assert.notEqual(parts.glasses, "monocle", label);
        flags.earringsWomen.add(parts.earrings);
        flags.lipstickWomen.add(parts.lipstick);
      } else {
        assert.equal(parts.earrings, false, label);
        assert.equal(parts.lipstick, false, label);
      }
      flags.wrinkles.add(parts.wrinkles);
      for (const key of Object.keys(seen) as Array<keyof typeof seen>) seen[key].add(parts[key]);
    });
  }
  // Elk onderdeel komt echt voor, met meer dan één waarde: een onderdeel dat nooit wisselt, is dood.
  assert.deepEqual([...seen.hairstyle].sort(), [...new Set([...HAIRSTYLES.m, ...HAIRSTYLES.v])].sort());
  assert.deepEqual([...seen.clothing].sort(), [...new Set([...CLOTHING.m, ...CLOTHING.v])].sort());
  assert.equal(seen.background.size, 6);
  assert.deepEqual([...seen.head].sort(), ["oval", "round", "square"]);
  assert.deepEqual([...seen.brows].sort(), ["arched", "flat", "stern", "worried"]);
  assert.deepEqual([...seen.nose].sort(), ["pointed", "round", "straight"]);
  assert.deepEqual([...seen.mouth].sort(), ["crooked", "flat", "pout", "smile"]);
  assert.deepEqual([...seen.beard].sort(), ["full", "goatee", "moustache", "none"]);
  assert.deepEqual([...seen.glasses].sort(), ["monocle", "none", "round", "square"]);
  for (const key of ["skin", "hair", "clothColor", "accent"] as const) assert.ok(seen[key].size >= 3, `${key}: ${seen[key].size}`);
  assert.ok(seen.hatColor.size >= 2);
  assert.deepEqual([...flags.earringsWomen].sort(), [false, true]);
  // Een vrouw heeft altijd lippenstift (de kleur van de mondlijn); een man nooit (hierboven).
  assert.deepEqual([...flags.lipstickWomen], [true]);
  assert.deepEqual([...flags.wrinkles].sort(), [false, true]);
  // Elke naam uit de lijst is aan bod gekomen.
  assert.equal(perName.size, PERSON_NAMES.length);
  for (const [name, count] of perName) assert.ok(count > 100, `${name}: ${count}`);
});

test("UI-PORTRAIT: bij zes personen met bijna dezelfde namen verschillen kapsel en achtergrond ook", () => {
  const families = [
    ["Mar", "Mari", "Marie", "Mariek", "Marieke", "Mariekes"],
    ["Ben", "Bens", "bens", "BEN", "ben", "Ben "],
    ["A", "AA", "AAA", "AAAA", "AAAAA", "AAAAAA"],
    ["", " ", "  ", "\t", "​", "​​"],
  ];
  for (const names of families) {
    for (const gender of ["m", "v"] as const) {
      const problem = distinctnessProblem(names.map((name): Sitter => ({ name, gender })));
      if (problem) assert.fail(problem);
    }
    // En met het geslacht om en om.
    const problem = distinctnessProblem(names.map((name, index): Sitter => ({ name, gender: index % 2 ? "m" : "v" })));
    if (problem) assert.fail(problem);
  }
});

test("UI-PORTRAIT: namen die op eigenschappen van een object lijken, geven elk een eigen portret zonder fout", () => {
  const names = ["__proto__", "constructor", "toString", "valueOf", "hasOwnProperty", "length", "prototype", "__defineGetter__"];
  const persons = names.map((name, index): Sitter => ({ name, gender: index % 2 ? "m" : "v" }));
  const drawings = renderPortraits(persons);
  assert.equal(new Set(drawings).size, names.length);
  // Zes ervan samen: toch verschillend kapsel en achtergrond; en in een andere volgorde hetzelfde.
  assert.equal(distinctnessProblem(persons.slice(0, 6)), undefined);
  const expected = byName(persons);
  assert.deepEqual(byName([...persons].reverse()), expected);
  // `__proto__` als sleutel mag het resultaat niet vervormen.
  const parts = choosePortraits(persons);
  assert.equal(parts.length, names.length);
  for (const part of parts) assert.deepEqual(Object.keys(part).sort(), Object.keys(parts[0] as object).sort());
});

test("UI-PORTRAIT: namen die alleen in hoofdletters, samenstelling of onzichtbare tekens verschillen, geven verschillende portretten", () => {
  const pairs: Array<[string, string]> = [
    ["Bas", "bas"],
    ["Zoë", "Zoë"],
    ["\ud800", "\ud801"],
    ["\ud800", "�"],
    ["​", "​​"],
    ["Eva", "Eva​"],
    ["å", "å"],
  ];
  for (const [a, b] of pairs) {
    // Allebei alleen in een puzzel van één persoon: dan beslist alleen de naam.
    for (const gender of ["m", "v"] as const) {
      const [first] = renderPortraits([{ name: a, gender }]);
      const [second] = renderPortraits([{ name: b, gender }]);
      assert.notEqual(first, second, `${JSON.stringify(a)} tegen ${JSON.stringify(b)} (${gender})`);
    }
    // En samen in één puzzel: verschillend.
    const both = renderPortraits([
      { name: a, gender: "m" },
      { name: b, gender: "m" },
    ]);
    assert.notEqual(both[0], both[1]);
  }
});

test("UI-PORTRAIT: een bijzondere naam geeft elke browser hetzelfde, ook in een groep met 12 anderen en bij een naam van 100.000 tekens", () => {
  const odd: Sitter[] = [
    { name: "🕵️‍♀️", gender: "v" },
    { name: "👩‍🦰", gender: "v" },
    { name: "O'Brien <b>&amp;</b>", gender: "m" },
    { name: "\ud800", gender: "m" },
    { name: "x".repeat(100_000), gender: "m" },
    { name: "x".repeat(99_999), gender: "v" },
    { name: "", gender: "m" },
  ];
  const crowd = [...odd, ...PERSON_NAMES.slice(0, 12)];
  const first = renderPortraits(crowd);
  assert.equal(new Set(first).size, crowd.length);
  assert.deepEqual(renderPortraits(shuffled(crowd, seededRandom(5))).sort(), [...first].sort());
  assert.deepEqual(renderPortraits(crowd), first);
  assert.deepEqual(renderPortraits([]), []);
  assert.equal(renderPortraits([odd[0] as Sitter]).length, 1);
});

test("UI-PORTRAIT: hetzelfde portret na het maken van andere puzzels, in een verse module en in een apart proces met andere taal en tijdzone", async () => {
  const group: Sitter[] = [
    ...FEEST.persons.map(({ name, gender }): Sitter => ({ name, gender })),
    // Namen die op andere plekken komen als je op taal sorteert in plaats van op code-eenheden.
    { name: "Åsa", gender: "v" },
    { name: "Ärt", gender: "m" },
    { name: "Émile", gender: "m" },
    { name: "Zoë", gender: "v" },
    { name: "zoë", gender: "v" },
    { name: "ch", gender: "m" },
  ];
  const expected = renderPortraits(group);
  // Andere puzzels ertussen, ook een met een naam gemeen.
  renderPortraits([{ name: "Ruben", gender: "m" }, ...PERSON_NAMES.slice(0, 5)]);
  renderPortraits(PERSON_NAMES);
  assert.deepEqual(renderPortraits(group), expected);
  const fresh = (await import(`./portrait.js?vers=${Date.now()}`)) as { renderPortraits: typeof renderPortraits };
  assert.deepEqual(fresh.renderPortraits(group), expected);

  const digest = (drawings: readonly string[]): string => createHash("sha256").update(JSON.stringify(drawings)).digest("hex");
  const script = `import { renderPortraits } from ${JSON.stringify(new URL("./portrait.js", import.meta.url).href)};
    process.stdout.write(JSON.stringify(renderPortraits(JSON.parse(process.argv[1]))));`;
  for (const env of [
    { LC_ALL: "sv_SE.UTF-8", LANG: "sv_SE.UTF-8", TZ: "Pacific/Kiritimati" },
    { LC_ALL: "en_US.UTF-8", LANG: "en_US.UTF-8", TZ: "America/Los_Angeles" },
    { LC_ALL: "C", LANG: "C", TZ: "UTC" },
  ]) {
    const output = execFileSync(process.execPath, ["--input-type=module", "-e", script, JSON.stringify(group)], {
      env: { ...process.env, ...env },
      encoding: "utf8",
    });
    assert.equal(digest(JSON.parse(output) as string[]), digest(expected), JSON.stringify(env));
  }
});

/** Alle opties van elk onderdeel; `Record` dwingt af dat er geen ontbreekt als de tekening er een bij krijgt. */
const OPTIONS = {
  head: { oval: true, round: true, square: true } satisfies Record<PortraitParts["head"], true>,
  brows: { flat: true, arched: true, stern: true, worried: true } satisfies Record<PortraitParts["brows"], true>,
  nose: { straight: true, round: true, pointed: true } satisfies Record<PortraitParts["nose"], true>,
  mouth: { smile: true, flat: true, crooked: true, pout: true } satisfies Record<PortraitParts["mouth"], true>,
  beard: { none: true, full: true, goatee: true, moustache: true } satisfies Record<PortraitParts["beard"], true>,
  glasses: { none: true, round: true, square: true, monocle: true } satisfies Record<PortraitParts["glasses"], true>,
  hairstyle: { short: true, parting: true, quiff: true, balding: true, curls: true, hat: true, cap: true, bald: true, bob: true, bun: true, long: true, ponytail: true, braids: true, swept: true, headscarf: true } satisfies Record<PortraitParts["hairstyle"], true>,
  clothing: { tie: true, bowtie: true, "v-neck": true, turtleneck: true, scarf: true, pearls: true } satisfies Record<PortraitParts["clothing"], true>,
};

const BASE: PortraitParts = {
  hairstyle: "hat", hair: "#3a302b", skin: "#f3dcc0", head: "oval", brows: "arched", nose: "straight", mouth: "smile", beard: "none",
  glasses: "none", clothing: "tie", clothColor: "#9c4a3f", accent: "#8f2c26", hatColor: "#5a4a3e", earrings: false, lipstick: false,
  wrinkles: false, background: "#efe2c8",
};

test("UI-PORTRAIT: elke waarde van elk onderdeel geeft een eigen tekening, en elke keuze van hetzelfde onderdeel verschilt van de andere", () => {
  for (const [key, options] of Object.entries(OPTIONS)) {
    const values = Object.keys(options);
    const drawings = values.map((value) => drawPortrait({ ...BASE, [key]: value }));
    assert.equal(new Set(drawings).size, values.length, `onderdeel ${key}`);
  }
  // De samengestelde kleuren en schakelaars.
  const colorKeys = ["hair", "skin", "clothColor", "accent", "hatColor", "background"] as const;
  for (const key of colorKeys) {
    assert.notEqual(drawPortrait({ ...BASE, [key]: "#123456" }), drawPortrait({ ...BASE, [key]: "#654321" }), key);
  }
  for (const key of ["earrings", "lipstick", "wrinkles"] as const) {
    assert.notEqual(drawPortrait({ ...BASE, [key]: true }), drawPortrait({ ...BASE, [key]: false }), key);
  }
});

test("UI-PORTRAIT: haarkleur en baardkleur zijn te zien bij elk kapsel dat haar tekent, en een hoofddoek is de kleur van zijn accent", () => {
  for (const hairstyle of Object.keys(OPTIONS.hairstyle) as Array<PortraitParts["hairstyle"]>) {
    const withHair = (hair: string): string => drawPortrait({ ...BASE, hairstyle, hair });
    if (hairstyle === "bald") {
      // Zonder haar telt de haarkleur alleen nog voor een baard.
      assert.equal(withHair("#123456"), withHair("#654321"));
      assert.notEqual(drawPortrait({ ...BASE, hairstyle, beard: "full", hair: "#123456" }), drawPortrait({ ...BASE, hairstyle, beard: "full", hair: "#654321" }));
    } else if (hairstyle === "headscarf") {
      // Met kleding zonder accent (v-neck), anders is het accent al door de das te zien.
      assert.notEqual(drawPortrait({ ...BASE, hairstyle, clothing: "v-neck", accent: "#123456" }), drawPortrait({ ...BASE, hairstyle, clothing: "v-neck", accent: "#654321" }));
    } else {
      assert.notEqual(withHair("#123456"), withHair("#654321"), hairstyle);
    }
    const withHat = (hatColor: string): string => drawPortrait({ ...BASE, hairstyle, hatColor });
    if (hairstyle === "hat" || hairstyle === "cap") assert.notEqual(withHat("#123456"), withHat("#654321"), hairstyle);
    else assert.equal(withHat("#123456"), withHat("#654321"), hairstyle);
  }
});

test("UI-PORTRAIT: bij 8 tot en met 12 personen met één geslacht (een testpuzzel) zijn de tekeningen toch allemaal verschillend", () => {
  const random = seededRandom(812);
  for (let round = 0; round < 300; round++) {
    const gender: Gender = round % 2 ? "m" : "v";
    const size = 7 + (round % 6);
    const group = shuffled(PERSON_NAMES, random)
      .slice(0, size)
      .map(({ name }): Sitter => ({ name, gender }));
    assert.equal(new Set(renderPortraits(group)).size, size);
  }
});

/** Elke tekening is een goedgevormd, versierend en zelfstandig stuk SVG. */
test("UI-A11Y, UI-FONTS: elke tekening is goedgevormd, verborgen voor een schermlezer, schaalt mee en bevat geen tekst, stijl, verwijzing of gebeurtenis", () => {
  const random = seededRandom(33);
  const drawings: string[] = [];
  for (let round = 0; round < 400; round++) {
    const size = 1 + (round % 8);
    drawings.push(...renderPortraits(shuffled(PERSON_NAMES, random).slice(0, size).map(({ name }): Sitter => ({ name, gender: random() < 0.5 ? "m" : "v" }))));
  }
  drawings.push(...renderPortraits([{ name: "<script>alert(1)</script>", gender: "m" }, { name: "\"><svg onload=x>", gender: "v" }]));
  const tags = new Set(["svg", "rect", "path", "g", "circle", "ellipse"]);
  const attributes = new Set(["class", "aria-hidden", "viewBox", "preserveAspectRatio", "fill", "stroke", "stroke-width", "stroke-linejoin", "stroke-linecap", "fill-rule", "xmlns", "width", "height", "x", "y", "rx", "ry", "cx", "cy", "r", "d"]);
  for (const svg of drawings) {
    assert.equal(svg.match(/<svg[\s>]/g)?.length, 1);
    assert.ok(svg.startsWith("<svg ") && svg.endsWith("</svg>"));
    const root = /^<svg ([^>]*)>/.exec(svg)?.[1] ?? "";
    assert.match(root, /aria-hidden="true"/);
    assert.match(root, /viewBox="0 0 100 100"/);
    assert.doesNotMatch(root, /\s(width|height)=/);
    // Geen tekst buiten de tags, en elke tag een bekende.
    assert.equal(svg.replace(/<[^<>]*>/g, ""), "");
    const stack: string[] = [];
    for (const [tag, closing, name, body, selfClosing] of Array.from(svg.matchAll(/<(\/?)([A-Za-z][\w-]*)([^<>]*?)(\/?)>/g)).map((m) => [m[0], m[1], m[2], m[3], m[4]] as const)) {
      assert.ok(tags.has(name as string), `tag ${name} in ${tag}`);
      if (closing) {
        assert.equal(stack.pop(), name);
        continue;
      }
      if (!selfClosing) stack.push(name as string);
      const names = [...(body as string).matchAll(/\s([\w:-]+)="([^"]*)"/g)].map((m) => m[1] as string);
      assert.equal(new Set(names).size, names.length, `dubbel attribuut in ${tag}`);
      for (const attribute of names) assert.ok(attributes.has(attribute), `attribuut ${attribute} in ${tag}`);
      assert.equal((body as string).replace(/\s([\w:-]+)="([^"]*)"/g, "").trim(), "", `rest in ${tag}`);
      for (const [, key, value] of Array.from((body as string).matchAll(/\s(fill|stroke)="([^"]*)"/g)).map((m) => [m[0], m[1], m[2]] as const)) {
        assert.match(value as string, /^(none|#[0-9a-f]{6}|#[0-9a-f]{8})$/, `${key} in ${tag}`);
      }
      const d = /\sd="([^"]*)"/.exec(body as string)?.[1];
      if (d !== undefined) assert.match(d, /^(?:[MLHVCQAZmlhvcqaz]|-?\d+(?:\.\d+)?|[\s,])+$/, `pad in ${tag}`);
    }
    assert.deepEqual(stack, []);
    assert.doesNotMatch(svg, /<!--|<!\[|<\?|<(a|button|input|title|desc|text|style|script|image|use|foreignObject|defs|clipPath|mask|filter|linearGradient|pattern|symbol|marker|animate|set)[\s>/]/i);
    assert.doesNotMatch(svg, /\bon\w+=|\bid=|tabindex|role=|aria-label|data-|xlink|href|src=|url\(|@import|javascript:|:\/\/|data:/i);
  }
});

test("UI-PORTRAIT: de tekening bevat geen naam, geen kamer, geen rol en geen cel van de puzzel", () => {
  const forbidden = [...FEEST.persons.map(({ name }) => name), ...FEEST.rooms.map(({ name }) => name), "Slachtoffer", "slachtoffer", "victim", "suspect", "moordenaar", "Verdachte"];
  for (const svg of renderPortraits(FEEST.persons)) {
    for (const word of forbidden) assert.ok(!svg.includes(word), word);
    assert.doesNotMatch(svg, /\[\d+, ?\d+\]/);
  }
});

test("ALG: choosePortraits en renderPortraits wijzigen hun invoer niet, ook niet diep bevroren, en leveren elke keer nieuwe objecten", () => {
  const persons = Object.freeze(FEEST.persons.map(({ name, gender }) => Object.freeze({ name, gender })));
  const first = choosePortraits(persons);
  const second = choosePortraits(persons);
  assert.deepEqual(first, second);
  assert.notEqual(first, second);
  assert.notEqual(first[0], second[0]);
  // Een gewijzigd resultaat mag de volgende aanroep niet beïnvloeden.
  (first[0] as { hairstyle: string }).hairstyle = "gewijzigd";
  assert.deepEqual(choosePortraits(persons), second);
  assert.deepEqual(
    persons.map(({ name }) => name),
    FEEST.persons.map(({ name }) => name),
  );
});
