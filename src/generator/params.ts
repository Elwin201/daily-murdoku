import { ROOM_NAMES } from "../model/names.js";

/**
 * De knoppen van de generator (D-4): de rastergrootte, het aantal kamers en het aantal en de
 * grootte van de objecten. Het zijn parameters, geen vaste waarden in de code.
 */
export interface GeneratorParams {
  /** De rastergrootte `N` (R-GRID-1). De generator accepteert `MIN_SIZE` tot en met `MAX_SIZE` (R-GRID-2). */
  size: number;
  /** Het kleinste aantal kamers van een bord; minstens 2 (R-ROOM-4). */
  minRooms: number;
  /** Het grootste aantal kamers van een bord. */
  maxRooms: number;
  /** Het kleinste aantal objecten van een bord; 0 mag. */
  minObjects: number;
  /** Het grootste aantal objecten van een bord. */
  maxObjects: number;
  /** Het grootste aantal cellen van één object (R-OBJ-3); minstens 1. */
  maxObjectCells: number;
}

/** De rastergroottes die de generator in v1 accepteert (R-GRID-2, besluit V55). */
export const MIN_SIZE = 4;
export const MAX_SIZE = 6;

/**
 * De standaardwaarden van alle knoppen (D-4). `size` is de rastergrootte die v1 publiceert
 * (R-GRID-2, besluit V1). De aantallen kamers en objecten passen op elk raster van
 * `MIN_SIZE` tot en met `MAX_SIZE`.
 */
export const DEFAULT_PARAMS: Readonly<GeneratorParams> = Object.freeze({
  size: 6,
  minRooms: 4,
  maxRooms: 6,
  minObjects: 3,
  maxObjects: 6,
  maxObjectCells: 2,
});

/**
 * Een fout van de generator die bij een spec-regel hoort. `rule` is het regel-ID, net als
 * bij een `ValidationError`; de melding begint er ook mee.
 */
export class GeneratorError extends Error {
  readonly rule: string;

  constructor(rule: string, message: string) {
    super(`${rule}: ${message}`);
    this.name = "GeneratorError";
    this.rule = rule;
  }
}

/**
 * De knoppen voor één aanroep: `DEFAULT_PARAMS`, met de waarden uit `params` eroverheen.
 * Controleert het geheel:
 * - `size` buiten `MIN_SIZE` tot en met `MAX_SIZE`, of geen geheel getal: een
 *   `GeneratorError` met regel-ID `R-GRID-2`;
 * - elke andere knop die niet klopt: een `RangeError`. Dat is een onbekende knop (een sleutel
 *   die niet in `DEFAULT_PARAMS` staat, bijvoorbeeld een tikfout), een knop die geen geheel
 *   getal is, minder dan 2 kamers (R-ROOM-4), een minimum boven het maximum, meer kamers of
 *   objectcellen dan er op het raster passen, en een object van minder dan één cel.
 */
export function resolveParams(params: Partial<GeneratorParams>): GeneratorParams {
  for (const key of Object.keys(params)) {
    if (!Object.hasOwn(DEFAULT_PARAMS, key)) {
      throw new RangeError(`onbekende knop ${JSON.stringify(key)}; de knoppen zijn ${Object.keys(DEFAULT_PARAMS).join(", ")}`);
    }
  }
  const resolved = { ...DEFAULT_PARAMS, ...params };
  const { size, minRooms, maxRooms, minObjects, maxObjects, maxObjectCells } = resolved;

  if (!Number.isInteger(size) || size < MIN_SIZE || size > MAX_SIZE) {
    throw new GeneratorError(
      "R-GRID-2",
      `size is ${String(size)}; de generator accepteert alleen ${MIN_SIZE} tot en met ${MAX_SIZE}`,
    );
  }
  for (const [knob, value] of Object.entries({ minRooms, maxRooms, minObjects, maxObjects, maxObjectCells })) {
    if (!Number.isInteger(value)) {
      throw new RangeError(`${knob} moet een geheel getal zijn, maar is ${String(value)}`);
    }
  }

  if (minRooms < 2) {
    throw new RangeError(`minRooms is ${minRooms}; een bord heeft minstens 2 kamers (R-ROOM-4)`);
  }
  if (minRooms > maxRooms) {
    throw new RangeError(`minRooms (${minRooms}) is groter dan maxRooms (${maxRooms})`);
  }
  // De kamer van het slachtoffer bevat twee personen (R-KILL-1) in verschillende rijen en
  // kolommen (R-PLACE-1, R-PLACE-2). Een samenhangende kamer (R-ROOM-2) heeft daar minstens
  // drie cellen voor nodig: er zijn dus hooguit N² − 2 kamers. Elke kamer krijgt bovendien
  // een eigen naam uit de kamerlijst (R-ROOM-3, R-NAME-2).
  const roomLimit = Math.min(ROOM_NAMES.length, size * size - 2);
  if (maxRooms > roomLimit) {
    throw new RangeError(`maxRooms is ${maxRooms}; bij N = ${size} zijn er hooguit ${roomLimit} kamers mogelijk`);
  }

  if (minObjects < 0) {
    throw new RangeError(`minObjects is ${minObjects}; een aantal objecten is 0 of groter`);
  }
  if (minObjects > maxObjects) {
    throw new RangeError(`minObjects (${minObjects}) is groter dan maxObjects (${maxObjects})`);
  }
  if (maxObjectCells < 1) {
    throw new RangeError(`maxObjectCells is ${maxObjectCells}; een object beslaat minstens één cel (R-OBJ-3)`);
  }
  // Een blokkerend object staat nooit op de cel van een persoon (R-PLACE-4). Passen alle
  // objecten samen op de N² − N cellen zonder persoon, dan is er voor elk object een cel.
  const objectCellLimit = size * size - size;
  if (maxObjects * maxObjectCells > objectCellLimit) {
    throw new RangeError(
      `maxObjects × maxObjectCells is ${maxObjects * maxObjectCells}; ` +
        `bij N = ${size} zijn er maar ${objectCellLimit} cellen zonder persoon`,
    );
  }
  return resolved;
}
