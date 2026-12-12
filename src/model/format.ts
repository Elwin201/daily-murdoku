/** De enige versie van het puzzel- en oplossingsformaat die deze code leest (G-4). */
export const FORMAT_VERSION = 1;

/**
 * Eén bevinding van het inlezen of valideren.
 * - `rule`: het meest specifieke regel-ID uit de spec.
 * - `requirement`: de V-eis waaronder de regel valt. Ontbreekt bij fouten in het
 *   formaat (G-4, D-1) en bij fouten in een oplossing (R-PLACE).
 */
export interface ValidationError {
  rule: string;
  requirement?: string;
  message: string;
}

export type ParseResult<T> = { ok: true; value: T } | { ok: false; errors: ValidationError[] };
