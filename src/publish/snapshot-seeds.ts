/*
 * De seeds van de puzzelsnapshots (spec §7, Determinisme). Het zijn testseeds (UI-PREVIEW). Een seed die begint met
 * "daily-murdoku:" (G-2) hoort hier nooit bij (besluit V65): zo komt de oplossing van een
 * echte puzzel van de dag nooit in de repo of op een site.
 *
 * De snapshots zelf staan in src/fixtures/snapshots/; zie de README daar.
 */

/** De snapshots van `generate(seed, "makkelijk")`. Een preview-build toont ze, in deze volgorde (UI-INDEX). */
export const SNAPSHOT_SEEDS = ["snapshot:1", "snapshot:2", "snapshot:3"] as const;

/** De snapshots van `generate(seed, "gemiddeld")`, uit "preview:gemiddeld:1" tot en met "preview:gemiddeld:10" (UI-PREVIEW, V86). */
export const MEDIUM_SNAPSHOT_SEEDS = ["preview:gemiddeld:1"] as const;

/** De bestandsnaam van de snapshot van `seed`, zonder achtervoegsel: "snapshot:1" wordt "snapshot-1". */
export function snapshotName(seed: string): string {
  return seed.replaceAll(":", "-");
}
