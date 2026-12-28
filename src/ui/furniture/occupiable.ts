import type { ObjectType } from "../../model/catalog.js";
import { armchair } from "./armchair.js";
import { bed } from "./bed.js";
import { chair } from "./chair.js";
import type { Furniture } from "./furniture.js";
import { puddle } from "./puddle.js";
import { rug } from "./rug.js";
import { sofa } from "./sofa.js";
import { stool } from "./stool.js";

/** De meubels van de bezetbare typen (R-OBJ-CAT). */
export const OCCUPIABLE_FURNITURE = {
  chair,
  armchair,
  sofa,
  stool,
  bed,
  rug,
  puddle,
} satisfies Partial<Record<ObjectType, Furniture>>;
