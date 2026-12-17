import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { buildSite } from "./site-builder.js";
import { TestPuzzleError } from "./test-puzzles.js";

/*
 * Bouwt de site: `npm run build`. De omgevingsvariabele `VERCEL_ENV` bepaalt of het een
 * preview-build of een productiebuild is (UI-BUILD).
 *
 * Zonder opties komt de site in public/ en komen de testpuzzels van een preview-build uit
 * src/fixtures/golden/. Met `--out <map>` en `--fixtures <map>` bouwt het script in en uit
 * een andere map; zo bouwen tests zonder public/ of de golden fixtures aan te raken.
 *
 * Is een testpuzzel ongeldig, dan eindigt een preview-build met code 1 en de melding op
 * stderr, met de naam van de fixture en het regel-ID (UI-CLUE-ERROR).
 */
const { values } = parseArgs({ options: { out: { type: "string" }, fixtures: { type: "string" } } });
const outDir = values.out ?? fileURLToPath(new URL("../public/", import.meta.url));
// `tsc` kopieert de fixtures niet naar dist/, dus het pad loopt vanuit dist/ terug naar src/.
const fixtureDir = values.fixtures ?? fileURLToPath(new URL("../src/fixtures/golden/", import.meta.url));

try {
  const result = await buildSite({ vercelEnv: process.env.VERCEL_ENV, outDir, fixtureDir });
  const kind = result.kind === "preview" ? "preview-build" : "productiebuild";
  const pages = result.files.filter((file) => file.endsWith(".html")).length;
  const modules = result.files.length - pages;
  console.log(
    `Site gebouwd in ${outDir}: ${kind}, ${pages} ${pages === 1 ? "pagina" : "pagina's"}${modules === 0 ? "" : ` en ${modules} modules met browsercode`}`,
  );
} catch (error) {
  if (!(error instanceof TestPuzzleError)) throw error;
  console.error(`De build is mislukt: ${error.message}`);
  process.exitCode = 1;
}
