/*
 * De kamernaam op het bord (spec UI-ROOM, besluit V88). Past een naam niet op één regel in zijn
 * cellen, dan breekt hij op een vaste, leesbare plek, met een koppelteken: "Logeer-kamer".
 *
 * Deze code draait ook in de browser: ze importeert niets.
 */

/** Een zacht koppelteken: de browser toont het alleen als hij de regel daar breekt. */
export const SOFT_HYPHEN = "­";

/**
 * De namen uit de kamerlijst (§2.5) die niet zeker op één regel in een cel van een smal bord passen,
 * met hun breekplek. De andere namen (Keuken, Hal, Kelder, Serre, Garage, Bar en Atelier) passen daar
 * altijd.
 */
const BREAKS: readonly string[] = [
  "Woon-kamer",
  "Eet-kamer",
  "Slaap-kamer",
  "Bad-kamer",
  "Biblio-theek",
  "Speel-kamer",
  "Wijn-kelder",
  "Werk-kamer",
  "Logeer-kamer",
  "Biljart-kamer",
  "Bal-zaal",
  "Kan-toor",
  "Was-hok",
];

const BREAK_BY_NAME: ReadonlyMap<string, string> = new Map(
  BREAKS.map((broken) => [broken.replace("-", ""), broken.replace("-", SOFT_HYPHEN)]),
);

/** De naam zoals hij op het bord staat: met een zacht koppelteken op zijn breekplek, als hij die heeft. */
export function breakableRoomName(name: string): string {
  return BREAK_BY_NAME.get(name) ?? name;
}
