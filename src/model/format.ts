/** De enige versie van het puzzel- en oplossingsformaat die deze code leest (G-4). */
export const FORMAT_VERSION = 1;

/**
 * Eén bevinding van het inlezen of valideren.
 * - `rule`: het meest specifieke regel-ID uit de spec.
 * - `requirement`: de V-eis waaronder de regel valt. Een ontbrekende of ongeldige
 *   `difficulty` (D-1) is geen formaatfout maar valt onder V-DIFFICULTY (besluit V34).
 *   Ontbreekt bij fouten in het formaat (G-4, G-5), bij fouten in een oplossing
 *   (R-PLACE) en bij de publicatiepoorten van G-3 (R-GRID-2 voor `N = 6`, D-1 voor
 *   alleen `makkelijk` en `gemiddeld`, en R-NAME-2): die vallen onder geen V-eis (§7).
 */
export interface ValidationError {
  rule: string;
  requirement?: string;
  message: string;
}

export type ParseResult<T> = { ok: true; value: T } | { ok: false; errors: ValidationError[] };

/** Een fout in het JSON-formaat zelf (G-4). */
export function formatError(message: string): ValidationError {
  return { rule: "G-4", message };
}

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** Een cel in het formaat: een lijst van precies twee gehele getallen `[r, c]`. */
export function isCell(value: unknown): value is [number, number] {
  return Array.isArray(value) && value.length === 2 && value.every((part) => Number.isInteger(part));
}

/** "<pad> ontbreekt" of "<pad> moet <verwachting> zijn", voor een veld met de verkeerde vorm. */
export function wrongField(path: string, value: unknown, expectation: string): ValidationError {
  return formatError(
    value === undefined ? `${path} ontbreekt` : `${path} moet ${expectation} zijn (gevonden: ${JSON.stringify(value)})`,
  );
}

/**
 * G-5, gesloten formaat: één fout per eigen sleutel van `record` die niet in `knownFields`
 * staat. `path` is het pad van `record` ("" voor het hoogste niveau); `level` zegt in de
 * melding wat voor object het is.
 *
 * De vergelijking loopt over de eigen sleutels en is hoofdlettergevoelig. Een controle
 * met `in` of via het prototype zou `__proto__`, `constructor` en `toString` doorlaten.
 */
export function unknownFieldErrors(
  record: Record<string, unknown>,
  knownFields: readonly string[],
  path: string,
  level: string,
): ValidationError[] {
  return Object.keys(record)
    .filter((key) => !knownFields.includes(key))
    .map((key) => ({
      rule: "G-5",
      message: `${path === "" ? key : `${path}.${key}`} is een onbekend veld van ${level} (§6.5)`,
    }));
}

/**
 * G-5, serialiseren: een nieuw object met alleen de eigen velden van `record` die in
 * `fields` staan, in de volgorde van `fields`. Een veld dat `record` niet heeft, komt
 * er ook niet in.
 */
export function pickFields(record: object, fields: readonly string[]): Record<string, unknown> {
  const source = record as Record<string, unknown>;
  return Object.fromEntries(
    fields.filter((field) => Object.hasOwn(source, field)).map((field) => [field, source[field]]),
  );
}

/**
 * G-4, versie-gebonden: de fouten als `value` geen object met `formatVersion: 1` is.
 * Zonder de juiste versie valt over de overige velden niets te zeggen.
 */
export function envelopeErrors(value: unknown, what: string): ValidationError[] {
  if (!isRecord(value)) {
    return [formatError(`${what} moet een JSON-object zijn`)];
  }
  if (value.formatVersion === undefined) {
    return [formatError("formatVersion ontbreekt")];
  }
  if (value.formatVersion !== FORMAT_VERSION) {
    return [
      formatError(
        `formatVersion ${JSON.stringify(value.formatVersion)} wordt niet ondersteund (verwacht: ${FORMAT_VERSION})`,
      ),
    ];
  }
  return [];
}

/** Leest JSON-tekst in en weigert haar als `formatErrors` iets vindt. */
export function parseWith<T>(json: string, formatErrors: (value: unknown) => ValidationError[]): ParseResult<T> {
  let value: unknown;
  try {
    value = JSON.parse(json);
  } catch (cause) {
    const detail = cause instanceof Error ? cause.message : String(cause);
    return { ok: false, errors: [formatError(`geen geldige JSON: ${detail}`)] };
  }
  const errors = formatErrors(value);
  return errors.length > 0 ? { ok: false, errors } : { ok: true, value: value as T };
}
