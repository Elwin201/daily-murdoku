/** Of een persoon op een object mag staan (spec §2.3). */
export type ObjectKind = "occupiable" | "blocking";

/** Catalogus v1 van objecttypen (R-OBJ-CAT). */
export const OBJECT_CATALOG: Readonly<Record<string, ObjectKind>> = {};

export type ObjectType = string;

export function isObjectType(value: unknown): value is ObjectType {
  return false;
}

export function isOccupiable(type: ObjectType): boolean {
  return false;
}
