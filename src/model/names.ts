import type { Gender } from "./puzzle.js";

/** Het lidwoord van een kamernaam, voor de clue-zinnen (V7). */
export type Article = "de" | "het";

/** Een naam uit de namenlijst, met het geslacht dat erbij hoort. */
export interface PersonName {
  readonly name: string;
  readonly gender: Gender;
}

/** Een naam uit de kamerlijst, met zijn lidwoord. */
export interface RoomName {
  readonly name: string;
  readonly article: Article;
}

function personNames(gender: Gender, names: string[]): PersonName[] {
  return names.map((name) => ({ name, gender }));
}

function roomNames(article: Article, names: string[]): RoomName[] {
  return names.map((name) => ({ name, article }));
}

/**
 * Namenlijst v1 (spec §2.5, R-NAME-3), in de volgorde van de spec. Hoort bij het gedeelde
 * puzzelformaat (S-2, besluit V30): generator en verifier gebruiken allebei deze lijst.
 */
export const PERSON_NAMES: readonly PersonName[] = [
  ...personNames("m", [
    "Ben", "Bas", "Daan", "Sem", "Lucas", "Milan", "Thijs", "Ruben", "Jeroen", "Tim",
    "Lars", "Bram", "Koen", "Joost", "Pieter", "Wouter", "Henk", "Kees", "Frank", "Victor",
  ]),
  ...personNames("v", [
    "Anna", "Eva", "Emma", "Julia", "Sophie", "Lotte", "Sanne", "Fleur", "Iris", "Noor",
    "Lisa", "Femke", "Marieke", "Ingrid", "Petra", "Esther", "Karin", "Maud", "Tess", "Roos",
  ]),
];

/** Kamerlijst v1 (spec §2.5, R-NAME-3), in de volgorde van de spec. Hoort ook bij het puzzelformaat. */
export const ROOM_NAMES: readonly RoomName[] = [
  ...roomNames("de", [
    "Woonkamer", "Keuken", "Eetkamer", "Slaapkamer", "Badkamer", "Hal", "Bibliotheek", "Speelkamer", "Kelder",
    "Wijnkelder", "Serre", "Garage", "Werkkamer", "Logeerkamer", "Bar", "Biljartkamer", "Balzaal",
  ]),
  ...roomNames("het", ["Kantoor", "Atelier", "Washok"]),
];
