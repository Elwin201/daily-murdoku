/*
 * De seeds van de puzzelsnapshots (spec §7, Determinisme). Het zijn testseeds (UI-PREVIEW):
 * een preview-build toont hun puzzels, in deze volgorde (UI-INDEX). Een seed die begint met
 * "daily-murdoku:" (G-2) hoort hier nooit bij (besluit V65): zo komt de oplossing van een
 * echte puzzel van de dag nooit in de repo of op een site.
 *
 * De snapshots zelf staan in src/fixtures/snapshots/; zie de README daar.
 */
export const SNAPSHOT_SEEDS = ["snapshot:1", "snapshot:2", "snapshot:3"] as const;

/** De bestandsnaam van de snapshot van `seed`, zonder achtervoegsel: "snapshot:1" wordt "snapshot-1". */
export function snapshotName(seed: string): string {
  return seed.replaceAll(":", "-");
}
