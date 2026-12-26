/*
 * De regressieseeds van de property-test (spec §7, Property-based): de seeds waarbij een run
 * van de property-test ooit faalde. Ze worden bij elke run opnieuw gecontroleerd, ook in
 * `npm test`, zodat een opgeloste fout niet ongemerkt terugkomt.
 *
 * Faalt een run, dan noemt de melding de seed, de rastergrootte en de graad. Zet die hier neer, met in
 * commentaar wat er mis was. Hier staat alleen de seed: de puzzel en de oplossing worden
 * steeds opnieuw gemaakt en nergens bewaard.
 */

import type { PropertyDifficulty } from "./property.js";

export interface RegressionSeed {
  seed: string;
  /** De rastergrootte `N` waarbij de seed faalde. */
  size: number;
  /** De graad waarbij de seed faalde. */
  difficulty: PropertyDifficulty;
}

/** Nog leeg: geen run van de property-test heeft tot nu toe een fout gevonden. */
export const REGRESSION_SEEDS: readonly RegressionSeed[] = [];
