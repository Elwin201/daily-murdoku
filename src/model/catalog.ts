/** Of een persoon op een object mag staan (spec §2.3). */
export type ObjectKind = "occupiable" | "blocking";

/**
 * Catalogus v1 van objecttypen (R-OBJ-CAT). De sleutel is de Engelse identifier
 * uit het puzzelformaat (besluit V9); kast en boekenplank zijn twee typen.
 */
const CATALOG = {
  chair: "occupiable",
  armchair: "occupiable",
  sofa: "occupiable",
  stool: "occupiable",
  bed: "occupiable",
  rug: "occupiable",
  puddle: "occupiable",
  table: "blocking",
  plant: "blocking",
  cactus: "blocking",
  cabinet: "blocking",
  bookshelf: "blocking",
  tv: "blocking",
  piano: "blocking",
  fireplace: "blocking",
  statue: "blocking",
  barrel: "blocking",
  desk: "blocking",
} as const satisfies Record<string, ObjectKind>;

export type ObjectType = keyof typeof CATALOG;

export const OBJECT_CATALOG: Readonly<Record<ObjectType, ObjectKind>> = CATALOG;

/** R-OBJ-CAT: is `value` een identifier uit de catalogus? */
export function isObjectType(value: unknown): value is ObjectType {
  return typeof value === "string" && Object.hasOwn(OBJECT_CATALOG, value);
}

/** R-OBJ-1, R-OBJ-2: mag een persoon op een object van dit type staan? */
export function isOccupiable(type: ObjectType): boolean {
  return OBJECT_CATALOG[type] === "occupiable";
}
