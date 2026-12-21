import {
  type FORMAT_VERSION,
  envelopeErrors,
  isCell,
  isRecord,
  parseWith,
  pickFields,
  unknownFieldErrors,
  wrongField,
  type ParseResult,
  type ValidationError,
} from "./format.js";
import { placementErrors } from "./placement.js";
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
 * Eerst de vorm (G-4, G-5); is die goed, dan de plaatsing zelf (`placementErrors`,
 * src/model/placement.ts):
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
  return placementErrors(puzzle, solution.placements);
}
