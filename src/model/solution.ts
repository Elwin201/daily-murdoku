import { isOccupiable } from "./catalog.js";
import {
  type FORMAT_VERSION,
  envelopeErrors,
  formatError,
  isCell,
  isRecord,
  parseWith,
  pickFields,
  unknownFieldErrors,
  wrongField,
  type ParseResult,
  type ValidationError,
} from "./format.js";
import type { Cell, Puzzle } from "./puzzle.js";

/** Het oplossingsformaat, versie 1 (G-4): per persoonsnaam de cel waar die persoon staat. */
export interface Solution {
  formatVersion: typeof FORMAT_VERSION;
  placements: Record<string, Cell>;
}

/**
 * G-5: alle velden van een oplossing in formaatversie 1 (§6.5). De sleutels van
 * `placements` zijn persoonsnamen: dat zijn gegevens, geen velden.
 */
const SOLUTION_FIELDS = ["formatVersion", "placements"];

/**
 * Leest een oplossing uit JSON-tekst (G-4, G-5). Het inlezen controleert alleen de vorm.
 * Of de oplossing bij een puzzel past en aan R-PLACE voldoet, controleert
 * `validateSolution`.
 */
export function parseSolution(json: string): ParseResult<Solution> {
  return parseWith<Solution>(json, solutionFormatErrors);
}

/** Schrijft een oplossing als JSON-tekst met alleen de velden uit §6.5 (G-5). */
export function serializeSolution(solution: Solution): string {
  return JSON.stringify(pickFields(solution, SOLUTION_FIELDS), null, 2);
}

/** G-4 en G-5: alle afwijkingen van de vorm van het oplossingsformaat, en elk veld dat het formaat niet kent. */
export function solutionFormatErrors(value: unknown): ValidationError[] {
  const envelope = envelopeErrors(value, "de oplossing");
  if (envelope.length > 0 || !isRecord(value)) {
    return envelope;
  }
  const errors: ValidationError[] = [];
  if (!isRecord(value.placements)) {
    errors.push(wrongField("placements", value.placements, "een object van persoonsnaam naar cel"));
  } else {
    for (const [name, cell] of Object.entries(value.placements)) {
      if (!isCell(cell)) {
        errors.push(wrongField(`placements[${JSON.stringify(name)}]`, cell, "een cel [r, c] van twee gehele getallen"));
      }
    }
  }
  errors.push(...unknownFieldErrors(value, SOLUTION_FIELDS, "", "de oplossing"));
  return errors;
}

/**
 * Controleert een oplossing tegen een puzzel die al door `validatePuzzle` is gekomen.
 * Een lege lijst betekent: geen fouten. De fouten hebben geen `requirement`.
 *
 * 1. Is het een oplossing volgens spec §3: precies één cel binnen het raster voor elke
 *    persoon van de puzzel, en voor niemand anders? Zo niet, dan komen alleen die
 *    fouten terug (G-4 voor een ontbrekende of onbekende persoon, R-GRID-3 voor een cel
 *    buiten het raster); de plaatsingsregels gaan over een volledige toewijzing.
 * 2. R-PLACE-1 tot en met R-PLACE-4, met één fout per rij, kolom, cel of persoon.
 */
export function validateSolution(puzzle: Puzzle, solution: Solution): ValidationError[] {
  const formatErrors = solutionFormatErrors(solution);
  if (formatErrors.length > 0) {
    return formatErrors;
  }
  const assignmentErrors = incompleteAssignmentErrors(puzzle, solution);
  if (assignmentErrors.length > 0) {
    return assignmentErrors;
  }
  return placementErrors(puzzle, solution);
}

function incompleteAssignmentErrors(puzzle: Puzzle, solution: Solution): ValidationError[] {
  const errors: ValidationError[] = [];
  const { size } = puzzle;
  const personNames = new Set(puzzle.persons.map((person) => person.name));

  for (const name of personNames) {
    if (!Object.hasOwn(solution.placements, name)) {
      errors.push(formatError(`de oplossing heeft geen cel voor persoon ${JSON.stringify(name)}`));
    }
  }
  for (const [name, [r, c]] of Object.entries(solution.placements)) {
    if (!personNames.has(name)) {
      errors.push(formatError(`de oplossing plaatst ${JSON.stringify(name)}, maar die persoon staat niet in de puzzel`));
    } else if (r < 0 || r >= size || c < 0 || c >= size) {
      errors.push({
        rule: "R-GRID-3",
        message: `persoon ${JSON.stringify(name)} staat op [${r},${c}], buiten het ${size}×${size}-raster`,
      });
    }
  }
  return errors;
}

function placementErrors(puzzle: Puzzle, solution: Solution): ValidationError[] {
  const errors: ValidationError[] = [];
  const placements = Object.entries(solution.placements);

  // Met N personen op N rijen is "precies één per rij" hetzelfde als "nergens twee in
  // een rij" (spec §3, duivenhokprincipe); een lege rij hoeft dus niet apart gemeld.
  for (const [row, names] of groupNames(placements, ([r]) => r)) {
    if (names.length > 1) {
      errors.push({ rule: "R-PLACE-1", message: `rij ${row} bevat ${names.length} personen: ${names.join(", ")}` });
    }
  }
  for (const [col, names] of groupNames(placements, ([, c]) => c)) {
    if (names.length > 1) {
      errors.push({ rule: "R-PLACE-2", message: `kolom ${col} bevat ${names.length} personen: ${names.join(", ")}` });
    }
  }
  for (const [cell, names] of groupNames(placements, ([r, c]) => `[${r},${c}]`)) {
    if (names.length > 1) {
      errors.push({ rule: "R-PLACE-3", message: `cel ${cell} bevat ${names.length} personen: ${names.join(", ")}` });
    }
  }

  // R-PLACE-4: een cel is bezetbaar als ze leeg is of een bezetbaar object bevat (R-OBJ-1, R-OBJ-2).
  // Per persoon, zodat een cel die twee keer in een object staat niet twee fouten geeft.
  for (const [name, [r, c]] of placements) {
    const blocking = puzzle.objects.find(
      (object) => !isOccupiable(object.type) && object.cells.some(([objectRow, objectCol]) => objectRow === r && objectCol === c),
    );
    if (blocking !== undefined) {
      errors.push({
        rule: "R-PLACE-4",
        message: `persoon ${JSON.stringify(name)} staat op [${r},${c}], waar een blokkerend object staat (${blocking.type})`,
      });
    }
  }
  return errors;
}

/** Groepeert de namen van de geplaatste personen op een eigenschap van hun cel. */
function groupNames<K>(placements: Array<[string, Cell]>, keyOf: (cell: Cell) => K): Map<K, string[]> {
  const groups = new Map<K, string[]>();
  for (const [name, cell] of placements) {
    const key = keyOf(cell);
    groups.set(key, [...(groups.get(key) ?? []), name]);
  }
  return groups;
}
