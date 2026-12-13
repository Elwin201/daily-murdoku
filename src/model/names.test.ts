import { test } from "node:test";
import assert from "node:assert/strict";
import { PERSON_NAMES, ROOM_NAMES } from "./names.js";

// Namenlijst v1 uit spec §2.5 (R-NAME-3), hier uitgeschreven uit de spec en niet uit de code.
const men = [
  "Ben", "Bas", "Daan", "Sem", "Lucas", "Milan", "Thijs", "Ruben", "Jeroen", "Tim",
  "Lars", "Bram", "Koen", "Joost", "Pieter", "Wouter", "Henk", "Kees", "Frank", "Victor",
];
const women = [
  "Anna", "Eva", "Emma", "Julia", "Sophie", "Lotte", "Sanne", "Fleur", "Iris", "Noor",
  "Lisa", "Femke", "Marieke", "Ingrid", "Petra", "Esther", "Karin", "Maud", "Tess", "Roos",
];

// Kamerlijst v1 uit spec §2.5 (R-NAME-3), met het lidwoord.
const deRooms = [
  "Woonkamer", "Keuken", "Eetkamer", "Slaapkamer", "Badkamer", "Hal", "Bibliotheek", "Speelkamer", "Kelder",
  "Wijnkelder", "Serre", "Garage", "Werkkamer", "Logeerkamer", "Bar", "Biljartkamer", "Balzaal",
];
const hetRooms = ["Kantoor", "Atelier", "Washok"];

/**
 * De 25 witruimtetekens uit R-NAME-1, uitgeschreven uit de spec: U+0009 t/m U+000D, U+0020,
 * U+00A0, U+1680, U+2000 t/m U+200A, U+2028, U+2029, U+202F, U+205F, U+3000 en U+FEFF.
 * Bewust niet afgeleid met `trim` (besluit V32).
 */
const WHITESPACE = [
  0x0009, 0x000a, 0x000b, 0x000c, 0x000d, 0x0020, 0x00a0, 0x1680, 0x2000, 0x2001, 0x2002, 0x2003, 0x2004,
  0x2005, 0x2006, 0x2007, 0x2008, 0x2009, 0x200a, 0x2028, 0x2029, 0x202f, 0x205f, 0x3000, 0xfeff,
].map((codePoint) => String.fromCodePoint(codePoint));

function sorted(values: string[]): string[] {
  return [...values].sort();
}

test("R-NAME-3: de lijsten in deze test tellen 20 + 20 namen, 17 + 3 kamers en 25 witruimtetekens", () => {
  assert.equal(new Set(men).size, 20);
  assert.equal(new Set(women).size, 20);
  assert.equal(new Set(deRooms).size, 17);
  assert.equal(new Set(hetRooms).size, 3);
  assert.equal(new Set(WHITESPACE).size, 25);
});

test("R-NAME-3: de namen met geslacht m zijn precies de 20 uit §2.5, in exacte schrijfwijze", () => {
  const names = PERSON_NAMES.filter((person) => person.gender === "m").map((person) => person.name);
  assert.deepEqual(sorted(names), sorted(men));
});

test("R-NAME-3: de namen met geslacht v zijn precies de 20 uit §2.5, in exacte schrijfwijze", () => {
  const names = PERSON_NAMES.filter((person) => person.gender === "v").map((person) => person.name);
  assert.deepEqual(sorted(names), sorted(women));
});

test("R-NAME-3: de namenlijst bevat geen naam twee keer, ook niet over de geslachten heen, en alleen m en v", () => {
  const names = PERSON_NAMES.map((person) => person.name);
  assert.equal(new Set(names).size, names.length);
  assert.deepEqual(sorted(names), sorted([...men, ...women]));
});

test('R-NAME-3: de kamers met lidwoord "de" zijn precies de 17 uit §2.5, in exacte schrijfwijze', () => {
  const names = ROOM_NAMES.filter((room) => room.article === "de").map((room) => room.name);
  assert.deepEqual(sorted(names), sorted(deRooms));
});

test('R-NAME-3: de kamers met lidwoord "het" zijn precies de 3 uit §2.5, in exacte schrijfwijze', () => {
  const names = ROOM_NAMES.filter((room) => room.article === "het").map((room) => room.name);
  assert.deepEqual(sorted(names), sorted(hetRooms));
});

test("R-NAME-3: de kamerlijst bevat geen kamer twee keer, en alleen de lidwoorden de en het", () => {
  const names = ROOM_NAMES.map((room) => room.name);
  assert.equal(new Set(names).size, names.length);
  assert.deepEqual(sorted(names), sorted([...deRooms, ...hetRooms]));
});

test("R-NAME-3: elke naam uit de namenlijst en de kamerlijst voldoet zelf aan R-NAME-1", () => {
  const names = [...PERSON_NAMES, ...ROOM_NAMES].map((entry) => entry.name);
  assert.equal(names.length, 60);
  for (const name of names) {
    assert.notEqual(name, "", "een naam is niet leeg");
    for (const whitespace of WHITESPACE) {
      assert.equal(name.startsWith(whitespace), false, `${JSON.stringify(name)} begint niet met witruimte`);
      assert.equal(name.endsWith(whitespace), false, `${JSON.stringify(name)} eindigt niet met witruimte`);
    }
  }
});
