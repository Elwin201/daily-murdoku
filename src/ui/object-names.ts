import type { ObjectType } from "../model/catalog.js";

/**
 * De Nederlandse naam van elk objecttype uit catalogus v1 (R-OBJ-CAT), met kleine letter.
 * De clue-zinnen zetten er altijd "een" voor (T-5); de toegankelijke naam van een cel
 * gebruikt dezelfde naam (UI-ICON).
 */
export const OBJECT_NAMES: Readonly<Record<ObjectType, string>> = {
  chair: "stoel",
  armchair: "fauteuil",
  sofa: "bank",
  stool: "kruk",
  bed: "bed",
  rug: "tapijt",
  puddle: "plas",
  table: "tafel",
  plant: "plant",
  cactus: "cactus",
  cabinet: "kast",
  bookshelf: "boekenplank",
  tv: "tv",
  piano: "piano",
  fireplace: "haard",
  statue: "standbeeld",
  barrel: "ton",
  desk: "bureau",
};
