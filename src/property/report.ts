import {
  PROPERTY_DIFFICULTIES,
  formatClueMixTable,
  formatReport,
  mergeShardReports,
  parseShardReports,
  setProblems,
} from "./property.js";

/*
 * Het rapport over de hele set van de property-test (story 6e): `npm run property:report`.
 *
 * Een run van `npm run test:property` met `PROPERTY_REPORT=<bestand>` schrijft het rapport
 * van zijn shard naar dat bestand. Dit script leest de rapporten van alle shards uit de
 * omgevingsvariabelen `PROPERTY_REPORT_1`, `PROPERTY_REPORT_2`, enzovoort (de inhoud van die
 * bestanden), voegt ze per graad samen en schrijft per graad en per rastergrootte de opbrengst, de tijden van
 * `generate` en `verifyPuzzle` (p50, p99 en max), de verdeling van het aantal pogingen en de
 * clue-typen. Daarna volgt de tabel van de clue-variatie (G-9, besluit V85): per graad en per N het aandeel
 * C-ROW + C-COL en de verdeling van het aantal clue-typen per kandidaat. Die tabel is alleen
 * informatie, geen poort. In de pipeline is dat de job `property-report`; lokaal draait
 * `npm run test:property:local` het na de shards (local.ts).
 *
 * Klopt er iets niet aan de hele set (`setProblems`: een seed is niet gecontroleerd, de
 * opbrengst is te laag, of een clue-type komt niet voor; bij `gemiddeld` mag G-NO-EMPTY ontbreken), of
 * ontbreekt er een rapport, dan eindigt het script met code 1 en de melding op stderr.
 */
try {
  const shards = Object.entries(process.env)
    .filter(([name]) => /^PROPERTY_REPORT_\d+$/.test(name))
    .map(([name, value]) => parseShardReports(name, value ?? ""));
  const sets = PROPERTY_DIFFICULTIES.map((difficulty) =>
    mergeShardReports(shards.flatMap((reports) => reports.filter((report) => report.difficulty === difficulty))),
  );
  for (const set of sets) {
    console.log(`Property-test ${set.difficulty}: ${set.seeds} seeds per N in ${shards.length} shards, fast-check-seed ${set.fastCheckSeed}`);
    for (const report of set.sizes) {
      console.log(formatReport(report).join("\n"));
    }
  }
  console.log(`\n${formatClueMixTable(sets.flatMap((set) => set.sizes)).join("\n")}`);
  const problems = sets.flatMap(setProblems);
  if (problems.length > 0) {
    console.error(`De property-test is mislukt:\n${problems.map((problem) => `  ${problem}`).join("\n")}`);
    process.exitCode = 1;
  }
} catch (error) {
  console.error(`Het rapport van de property-test is mislukt: ${error instanceof Error ? error.message : String(error)}`);
  process.exitCode = 1;
}
