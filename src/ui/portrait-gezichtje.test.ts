import { test } from "node:test";
import assert from "node:assert/strict";
import { PERSON_NAMES } from "../model/names.js";
import type { Puzzle } from "../model/puzzle.js";
import { loadGoldenFixtures } from "../verifier/golden-fixtures.js";
import { CLOTHING, drawFace, drawPortrait, HAIRSTYLES, INK, type PortraitParts } from "./portrait-drawing.js";
import { choosePortraits, renderFaces, renderPortraits } from "./portrait.js";

/*
 * Het gezichtje van een notitie (story #206; spec UI-PORTRAIT, UI-NOTE, besluit V90): een vereenvoudigde
 * uitsnede van het portret van dezelfde persoon.
 */

const LANDHUIS: Puzzle = loadGoldenFixtures().find(({ name }) => name === "landhuis-6x6")?.puzzle ?? assert.fail("geen landhuis-6x6");

const BASE: PortraitParts = {
  hairstyle: "parting",
  hair: "#a8694a",
  skin: "#f3dcc0",
  head: "oval",
  brows: "flat",
  nose: "straight",
  mouth: "smile",
  beard: "none",
  glasses: "none",
  clothing: "tie",
  clothColor: "#5f7387",
  accent: "#8f2c26",
  hatColor: "#5a4a3e",
  earrings: false,
  lipstick: false,
  wrinkles: false,
  background: "#dde4e4",
};

/** De vormen van een tekening met hun vulling. */
const shapes = (svg: string): string[] => [...svg.matchAll(/<path d="([^"]*)" fill="(#[^"]*)"[^>]*\/>/g)].map(([, d, fill]) => `${d} ${fill}`);

test("UI-PORTRAIT: elk gezichtje van landhuis-6x6 heeft kapsel, hoofd, haarkleur, huidkleur, baard, bril en achtergrondkleur van het portret van die persoon (UI-NOTE)", () => {
  const faces = renderFaces(LANDHUIS.persons);
  const portraits = renderPortraits(LANDHUIS.persons);
  const parts = choosePortraits(LANDHUIS.persons);
  assert.equal(faces.length, 6);
  faces.forEach((face, index) => {
    const own = parts[index] ?? assert.fail();
    // Elke gevulde vorm staat precies zo in het portret; er komt niets bij.
    const inPortrait = shapes(portraits[index] ?? "");
    for (const shape of shapes(face)) assert.ok(inPortrait.includes(shape), shape);
    assert.ok(shapes(face).length >= 3);
    assert.ok(face.includes(`fill="${own.background}"`));
    assert.ok(face.includes(`fill="${own.skin}"`));
  });
  assert.equal(new Set(faces).size, 6);
  assert.equal(new Set(parts.map(({ hairstyle }) => hairstyle)).size, 6);
  assert.equal(new Set(faces.map((face) => /<rect[^>]*fill="([^"]*)"/.exec(face)?.[1])).size, 6);
});

test("UI-PORTRAIT: elk kapsel en hoofddeksel, elke baard, elke bril en elke haar-, huid- en achtergrondkleur is in het gezichtje te zien", () => {
  const all = [...new Set([...HAIRSTYLES.m, ...HAIRSTYLES.v])].map((hairstyle) => drawFace({ ...BASE, hairstyle }));
  assert.equal(new Set(all).size, 15);
  const plain = drawFace(BASE);
  const variants: Array<Partial<PortraitParts>> = [
    { beard: "full" }, { beard: "goatee" }, { beard: "moustache" },
    { glasses: "round" }, { glasses: "square" }, { glasses: "monocle" },
    { hair: "#3a302b" }, { skin: "#8a6047" }, { background: "#e9e0b9" }, { head: "square" },
  ];
  const drawn = variants.map((change) => drawFace({ ...BASE, ...change }));
  assert.equal(new Set([plain, ...drawn]).size, variants.length + 1);
});

test("UI-PORTRAIT: een gezichtje is alleen een hoofd: kleding, mond, neus, wenkbrauwen en rimpels doen niet mee", () => {
  const plain = drawFace(BASE);
  for (const clothing of [...CLOTHING.m, ...CLOTHING.v]) assert.equal(drawFace({ ...BASE, clothing }), plain, clothing);
  for (const change of [{ clothColor: "#9c4a3f" }, { mouth: "pout" }, { nose: "round" }, { brows: "stern" }, { wrinkles: true }, { lipstick: true }] satisfies Array<Partial<PortraitParts>>) {
    assert.equal(drawFace({ ...BASE, ...change }), plain, JSON.stringify(change));
    assert.notEqual(drawPortrait({ ...BASE, ...change }), drawPortrait(BASE));
  }
});

test("UI-PORTRAIT: de lijnen en de ogen van een gezichtje zijn dikker dan die van het portret, en het is versiering zonder id's (UI-A11Y)", () => {
  const width = (svg: string): number => Number(/<svg[^>]* stroke-width="([\d.]+)"/.exec(svg)?.[1]);
  const eye = (svg: string): number => Number(/<ellipse[^>]* rx="([\d.]+)"/.exec(svg)?.[1]);
  assert.ok(width(drawFace(BASE)) > width(drawPortrait(BASE)));
  assert.ok(eye(drawFace(BASE)) > eye(drawPortrait(BASE)));
  assert.match(drawFace(BASE), /^<svg class="face" aria-hidden="true" /);
  assert.ok(drawFace(BASE).includes(`stroke="${INK}"`));
  assert.doesNotMatch(drawFace({ ...BASE, glasses: "round", hairstyle: "hat" }), /\sid=|href|url\(|<image|<use/);
});

test("UI-PORTRAIT: een gezichtje blijft gelijk als alleen rollen, clues of de volgorde van de personen veranderen", () => {
  const byName = (persons: Puzzle["persons"]): Map<string, string> => new Map(persons.map(({ name }, index) => [name, renderFaces(persons)[index] ?? ""]));
  const expected = byName(LANDHUIS.persons);
  const other = [...LANDHUIS.persons].reverse().map((person, index) => ({ ...person, role: index === 0 ? "victim" as const : "suspect" as const, clues: [] }));
  const changed = byName(other);
  for (const [name, face] of expected) assert.equal(changed.get(name), face, name);
});

test("UI-PORTRAIT: bij meer dan zes personen zijn geen twee gezichtjes gelijk (UI-NOTE)", () => {
  // Een groep waarin twee portretten verschillen, maar zonder extra controle niet hun gezichtjes.
  const group = ["Eva", "Ingrid", "Joost", "Karin", "Lars", "Lisa", "Lotte", "Marieke", "Petra", "Pieter", "Roos", "Sanne", "Thijs", "Wouter"];
  const persons = PERSON_NAMES.filter(({ name }) => group.includes(name));
  assert.equal(new Set(renderFaces(persons)).size, 14);
  // Alle namen van één geslacht: dan komen kapsels en achtergronden het vaakst terug.
  for (const gender of ["m", "v"] as const) {
    const all = PERSON_NAMES.filter((person) => person.gender === gender);
    for (let first = 0; first < all.length; first++) {
      const persons = Array.from({ length: 16 }, (_, index) => all[(first + index) % all.length] ?? assert.fail());
      assert.equal(new Set(renderFaces(persons)).size, 16);
    }
  }
});
