import type { ObjectType } from "../../model/catalog.js";
import type { Furniture } from "./furniture.js";
import { piano } from "./piano.js";
import { plant } from "./plant.js";
import { statue } from "./statue.js";
import { table } from "./table.js";

/** De meubels van de blokkerende typen (R-OBJ-CAT). */
export const BLOCKING_FURNITURE = {
  table,
  plant,
  piano,
  statue,
} satisfies Partial<Record<ObjectType, Furniture>>;
