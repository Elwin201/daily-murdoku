import type { ObjectType } from "../../model/catalog.js";
import type { Furniture } from "./furniture.js";
import { stool } from "./stool.js";

/** De meubels van de bezetbare typen (R-OBJ-CAT). */
export const OCCUPIABLE_FURNITURE = {
  stool,
} satisfies Partial<Record<ObjectType, Furniture>>;
