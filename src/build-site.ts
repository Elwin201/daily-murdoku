import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { DailyPuzzleError, dailyPuzzleLogLine } from "./daily-puzzles.js";
import { buildSite, testSeedLogLine } from "./site-builder.js";
import { TestPuzzleError } from "./test-puzzles.js";

/*
 * Bouwt de site: `npm run build`. De omgevingsvariabele `VERCEL_ENV` bepaalt of het een
 * preview-build of een productiebuild is (UI-BUILD).
 *
 * Zonder opties komt de site in public/ en komen de golden fixtures van een preview-build uit
 * src/fixtures/golden/. Met `--out <map>` en `--fixtures <map>` bouwt het script in en uit
 * een andere map; zo bouwen tests zonder public/ of de golden fixtures aan te raken.
 *
 * Elke build maakt de makkelijke en de gemiddelde puzzels van de dag voor 30 datums, vanaf de
 * Amsterdamse datum van nu (UI-DAILY, besluiten V76 en V86). Een preview-build genereert daarnaast
 * een testpuzzel per testseed (UI-PREVIEW, besluit V58). Een makkelijke puzzel kost ongeveer een
 * seconde, een gemiddelde een paar seconden; de build maakt ze tegelijk, verdeeld over de
 * processorkernen (generations.ts). Het script logt per seed de poging en de tijd in milliseconden.
 *
 * Heeft een datum in het venster geen goedgekeurde puzzel, of is voor een clue van zo'n puzzel
 * geen zin te maken, dan eindigt elke build met code 1 en de melding op stderr, met de datum, de
 * seed en de regel-ID's (UI-DAILY, G-3, UI-CLUE-ERROR).
 *
 * Is een testpuzzel ongeldig, dan eindigt een preview-build met code 1 en de melding op
 * stderr, met de naam van de fixture en het regel-ID (UI-CLUE-ERROR). Een onverwachte fout van
 * de generator bij een testseed of een dagseed is een bug: die komt als fout naar buiten, met
 * de seed in de melding en de oorspronkelijke fout als oorzaak, en het script eindigt ook dan
 * met een code die niet 0 is.
 */
const { values } = parseArgs({ options: { out: { type: "string" }, fixtures: { type: "string" } } });
const outDir = values.out ?? fileURLToPath(new URL("../public/", import.meta.url));
// `tsc` kopieert de fixtures niet naar dist/, dus het pad loopt vanuit dist/ terug naar src/.
const fixtureDir = values.fixtures ?? fileURLToPath(new URL("../src/fixtures/golden/", import.meta.url));

try {
  const result = await buildSite({ vercelEnv: process.env.VERCEL_ENV, outDir, fixtureDir, now: new Date() });
  for (const report of result.dailyPuzzles) console.log(dailyPuzzleLogLine(report));
  for (const report of result.testSeeds) console.log(testSeedLogLine(report));
  const kind = result.kind === "preview" ? "preview-build" : "productiebuild";
  const pages = result.files.filter((file) => file.endsWith(".html")).length;
  const modules = result.files.filter((file) => file.endsWith(".js")).length;
  console.log(
    `Site gebouwd in ${outDir}: ${kind}, ${pages} ${pages === 1 ? "pagina" : "pagina's"}${modules === 0 ? "" : ` en ${modules} modules met browsercode`}`,
  );
} catch (error) {
  if (!(error instanceof TestPuzzleError || error instanceof DailyPuzzleError)) throw error;
  console.error(`De build is mislukt: ${error.message}`);
  process.exitCode = 1;
}
