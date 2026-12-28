import type { ObjectType } from "../../model/catalog.js";
import { barrel } from "./barrel.js";
import { bookshelf } from "./bookshelf.js";
import { cabinet } from "./cabinet.js";
import { cactus } from "./cactus.js";
import { desk } from "./desk.js";
import { fireplace } from "./fireplace.js";
import type { Furniture } from "./furniture.js";
import { piano } from "./piano.js";
import { plant } from "./plant.js";
import { statue } from "./statue.js";
import { table } from "./table.js";
import { tv } from "./tv.js";

/** De meubels van de blokkerende typen (R-OBJ-CAT). */
export const BLOCKING_FURNITURE = {
  table,
  plant,
  cactus,
  cabinet,
  bookshelf,
  tv,
  piano,
  fireplace,
  statue,
  barrel,
  desk,
} satisfies Partial<Record<ObjectType, Furniture>>;
