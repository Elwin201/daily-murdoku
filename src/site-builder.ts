import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { isBuiltin } from "node:module";
import { dirname, join, posix } from "node:path";
import { fileURLToPath } from "node:url";
import { dailyJobs, dailyWindow, takeDailyPuzzles, type DailyPuzzleReport } from "./daily-puzzles.js";
import { DAILY_SEED_PREFIX, TEST_SEEDS, assertTestSeed, testPuzzleOf, testSeedJob, testSeedName, type Generate } from "./generated-test-puzzles.js";
import { startGenerations } from "./generations.js";
import { RULES_PAGE_PATH, renderRulesPage } from "./rules-page.js";
import {
  BROWSER_ENTRY,
  BROWSER_MODULE_DIR,
  DAILY_ENTRY,
  MEDIUM_PAGE_PATH,
  renderMediumPage,
  renderPage,
  renderPreviewStartPage,
  renderPuzzlePage,
  testPuzzlePath,
  type GeneratedListItem,
} from "./site.js";
import { TestPuzzleError, loadTestPuzzles, type TestPuzzle } from "./test-puzzles.js";
import { ClueSentenceError } from "./ui/clue-sentence.js";
import { FONT_DIR, FONTS } from "./ui/fonts.js";

/*
 * De build van de site (spec UI-BUILD, UI-PREVIEW, UI-INDEX). `src/build-site.ts` roept
 * `buildSite` aan met `process.env.VERCEL_ENV`; tests bouwen in een eigen map, uit een eigen
 * fixturemap.
 */

/** UI-BUILD: een build is een preview-build of een productiebuild. */
export type BuildKind = "preview" | "production";

/**
 * UI-BUILD: welke build het is, uit de omgevingsvariabele `VERCEL_ENV` die Vercel zet.
 * Alleen met exact `"preview"` is het een preview-build; met elke andere waarde, of zonder
 * waarde, is het een productiebuild. Zo komt er nooit per ongeluk een testpuzzel op productie.
 */
export function buildKind(vercelEnv: string | undefined): BuildKind {
  return vercelEnv === "preview" ? "preview" : "production";
}

export interface BuildOptions {
  /** De waarde van `VERCEL_ENV`, of `undefined` als die niet gezet is (UI-BUILD). */
  vercelEnv: string | undefined;
  /** De map waarin de site komt. Ze wordt aangemaakt als ze er niet is. */
  outDir: string;
  /** De map met de golden fixtures (UI-PREVIEW). Alleen een preview-build leest haar. */
  fixtureDir: string;
  /**
   * De testseeds waaruit een preview-build testpuzzels genereert (UI-PREVIEW, besluit V58), in
   * de volgorde van de lijst op de startpagina. Standaard `TEST_SEEDS`. Tests die niet over de
   * gegenereerde testpuzzels gaan, geven een lege lijst mee: de generator kost ongeveer een
   * seconde per makkelijke seed, en enkele seconden per gemiddelde.
   */
  testSeeds?: readonly string[];
  /**
   * Alleen voor tests: vervangt `generate` uit src/publish/generate.ts (G-3), voor de testseeds
   * en voor de puzzels van de dag.
   */
  generate?: Generate;
  /**
   * Het moment van de build: het venster van de puzzels van de dag begint bij de Amsterdamse
   * datum van dit moment (UI-DAILY, G-2). Standaard nu; `src/build-site.ts` geeft `new Date()` mee.
   */
  now?: Date;
}

/** Wat een preview-build over één testseed meldt, voor de buildlog. */
export interface TestSeedReport {
  seed: string;
  /** De poging die is goedgekeurd, vanaf 1 (G-3); `undefined` als er voor de seed geen goedgekeurde puzzel is. */
  attempt: number | undefined;
  /** Het aantal afgekeurde pogingen. */
  rejected: number;
  /** Hoe lang `generate` over de seed deed, in hele milliseconden. */
  ms: number;
}

export interface BuildResult {
  kind: BuildKind;
  /** De bestanden die de build heeft geschreven, als pad vanaf `outDir` met "/" als scheidingsteken. */
  files: string[];
  /** Per testseed van een preview-build, in volgorde, wat `generate` deed. Leeg bij een productiebuild. */
  testSeeds: TestSeedReport[];
  /** Per puzzel van de dag, in de volgorde van het venster, eerst de makkelijke en dan de gemiddelde, wat `generate` deed (UI-DAILY). */
  dailyPuzzles: DailyPuzzleReport[];
}

/** De regel van één testseed in de buildlog: de seed, de poging en de tijd in milliseconden. */
export function testSeedLogLine({ seed, attempt, rejected, ms }: TestSeedReport): string {
  const outcome = attempt === undefined ? `geen puzzel na ${rejected} ${rejected === 1 ? "poging" : "pogingen"}` : `poging ${attempt}`;
  return `Testseed ${JSON.stringify(seed)}: ${outcome}, ${ms} ms`;
}

/** De map in de site met de pagina's van de testpuzzels. Alleen een preview-build vult haar. */
const TEST_PUZZLE_DIR = dirname(testPuzzlePath("x"));

/** De map met de gebouwde modules: dit bestand draait zelf uit `dist/`. */
const DIST_DIR = fileURLToPath(new URL("./", import.meta.url));

/** UI-FONTS: de fonts en hun licenties in de repo. `tsc` kopieert ze niet, dus het pad loopt vanuit `dist/` terug. */
const FONT_ASSETS_DIR = fileURLToPath(new URL("../assets/fonts/", import.meta.url));

/**
 * De mappen onder `src/` waar de browsercode niets uit mag halen: de browser controleert een
 * plaatsing met de clue-predicaten (G-4), niet met de verifier of de generator. De solver mag
 * wel: de browser maakt er de hint mee (UI-HINT, G-4, besluit V84).
 */
const NOT_FOR_BROWSER = ["verifier", "generator", "publish"];

/**
 * De modules die een gebouwde module importeert: de specifier van elke `import ... from`,
 * `export ... from` en `import "..."`. Een `import()` is niet te volgen en geeft een fout.
 */
function importedSpecifiers(file: string, source: string): string[] {
  if (/\bimport\s*\(/.test(source)) {
    throw new Error(`de browsercode laadt in ${file} een module met import(): dat volgt de build niet`);
  }
  const patterns = [/^\s*(?:import|export)\b[^;'"]*?\bfrom\s*["']([^"']+)["']/gm, /^\s*import\s*["']([^"']+)["']/gm];
  return patterns.flatMap((pattern) => [...source.matchAll(pattern)].map((match) => match[1] ?? ""));
}

/**
 * De ES-modules die de browser nodig heeft: het entrypunt `entry` en alles wat het direct of
 * indirect importeert, uit de map `moduleDir` met gebouwde modules (`dist/`). De sleutel is het
 * pad vanaf `moduleDir`, met "/" als scheidingsteken; de waarde is de tekst van de module,
 * zonder de verwijzing naar haar sourcemap, want die komt niet in de site.
 *
 * De functie gooit een fout als de browsercode iets importeert dat in de browser niet kan of
 * niet mag: een Node-module of een pakket, een module buiten `moduleDir`, een module die er
 * niet is, of een module uit de verifier, de generator of `publish/`.
 */
export async function browserModules(moduleDir: string, entry: string): Promise<Map<string, string>> {
  const modules = new Map<string, string>();
  const queue = [entry];
  for (let file = queue.pop(); file !== undefined; file = queue.pop()) {
    if (modules.has(file)) continue;
    if (NOT_FOR_BROWSER.some((dir) => file.startsWith(`${dir}/`))) {
      throw new Error(`de browsercode importeert ${file}: uit ${NOT_FOR_BROWSER.join(", ")} komt niets in de browser`);
    }
    let source: string;
    try {
      source = await readFile(join(moduleDir, file), "utf8");
    } catch (cause) {
      throw new Error(`de browsercode importeert ${file}, maar die module is niet gebouwd`, { cause });
    }
    modules.set(file, source.replace(/\n\/\/# sourceMappingURL=.*\n?$/, "\n"));
    for (const specifier of importedSpecifiers(file, source)) {
      if (!specifier.startsWith("./") && !specifier.startsWith("../")) {
        const kind = isBuiltin(specifier) ? "een Node-module" : "geen module van de site";
        throw new Error(`de browsercode importeert ${specifier} in ${file}: dat is ${kind}`);
      }
      const imported = posix.normalize(posix.join(posix.dirname(file), specifier));
      if (imported.startsWith("../")) {
        throw new Error(`de browsercode importeert ${specifier} in ${file}: dat ligt buiten de gebouwde modules`);
      }
      queue.push(imported);
    }
  }
  return modules;
}

/** De pagina van een testpuzzel, golden fixture of gegenereerd; een fout bij het maken noemt de titel en het regel-ID (UI-CLUE-ERROR). */
function testPuzzlePage({ title, puzzle, solution }: TestPuzzle): string {
  try {
    // UI-PREVIEW: een testpuzzel krijgt zijn oplossing mee, voor "Toon oplossing (alleen preview)".
    return renderPuzzlePage(title, puzzle, solution);
  } catch (cause) {
    const rules = cause instanceof ClueSentenceError ? [cause.ruleId] : [];
    const detail = cause instanceof Error ? cause.message : String(cause);
    throw new TestPuzzleError(title, rules, `er is geen pagina van te maken: ${detail}`, { cause });
  }
}

/**
 * Bouwt de site in `outDir`.
 *
 * - Elke build schrijft de pagina met de spelregels (`RULES_PAGE_PATH`, UI-RULES). Ze is in
 *   een productiebuild en in een preview-build dezelfde, en bevat geen puzzel en geen oplossing.
 * - Elke build, productie en preview, maakt de puzzels van de dag van het venster van `now`
 *   (`takeDailyPuzzles`, UI-DAILY, besluit V76) en zet ze zonder oplossing als gegevens op de
 *   site (G-4): de makkelijke op de startpagina, de gemiddelde op `MEDIUM_PAGE_PATH` (besluit
 *   V86). De browser kiest er de puzzel van vandaag uit en toont die als speelscherm; daarvoor
 *   kopieert elke build de ES-modules van de browsercode van die twee pagina's (`DAILY_ENTRY` en alles wat het importeert, `browserModules`) naar
 *   `BROWSER_MODULE_DIR`.
 * - Een productiebuild (UI-BUILD) heeft verder geen pagina's. Hij leest `fixtureDir` niet en roept `generate` alleen aan voor de puzzels van de dag: een
 *   productiebuild bevat geen testpuzzel en geen oplossing (UI-PREVIEW, G-4).
 * - Een preview-build schrijft de startpagina met de lijst van de testpuzzels (UI-INDEX) en
 *   een pagina per testpuzzel (`testPuzzlePath`), met de oplossing voor "Toon oplossing
 *   (alleen preview)". De testpuzzels zijn de golden fixtures uit `fixtureDir`
 *   (`loadTestPuzzles`) en daarna, per testseed, de puzzel uit `generate(seed, difficulty)`, met
 *   de graad van de seed (`testPuzzleOf`, besluiten V58 en V86). Zo'n puzzel heeft zijn seed als titel (UI-HEAD) en
 *   staat op de pagina met de naam van `testSeedName`. Daarnaast kopieert de build ook de
 *   ES-modules van de browsercode van die pagina's uit `dist/` naar `BROWSER_MODULE_DIR`: het
 *   entrypunt `BROWSER_ENTRY` en alles wat het importeert (`browserModules`). Er is geen bundler.
 *
 * Heeft `generate` voor een testseed na het maximum aantal pogingen geen goedgekeurde puzzel
 * (G-3), dan slaagt de build: de seed krijgt geen pagina, en de lijst toont bij die seed "Geen
 * puzzel" met de afkeuring per poging (UI-INDEX, besluit V60).
 *
 * Elke build faalt, en schrijft dan niets (er komt geen halve site), als een datum in het venster
 * geen goedgekeurde puzzel heeft of er voor een clue van zo'n puzzel geen zin te maken is (een
 * `DailyPuzzleError` met de datum, de seed en het regel-ID), of als `generate` bij een dagseed
 * een andere fout gooit (een bug: de fout noemt de seed, met de oorspronkelijke fout als oorzaak).
 *
 * Een preview-build faalt daarnaast, en schrijft dan ook niets, als:
 * - een golden fixture niet in te lezen of niet geldig is, of er van een testpuzzel geen pagina
 *   te maken is (T-4, T-8, UI-CLUE-ERROR): een `TestPuzzleError` met de titel en het regel-ID;
 * - `generate` bij een testseed een andere fout gooit dan de afkeuring van G-3: dat is een bug,
 *   en de fout noemt de seed en de melding (besluit van de product owner, 2026-12-17);
 * - een testseed begint met "daily-murdoku:" (besluit V65);
 * - twee testpuzzels dezelfde pagina zouden krijgen, bijvoorbeeld een golden fixture
 *   "preview-1" naast de testseed "preview:1": een `TestPuzzleError`.
 *
 * De build maakt de puzzels tegelijk (`startGenerations`), maar verwerkt ze in een vaste volgorde:
 * eerst de makkelijke en dan de gemiddelde puzzels van de dag, dan de testseeds. Zijn er meer
 * fouten, dan is de gemelde fout dus altijd de eerste in die volgorde.
 *
 * Elke build zet de fonts van de site met hun licenties in `FONT_DIR` (UI-FONTS): de pagina's
 * verwijzen ernaar met `@font-face`.
 *
 * Elke build haalt eerst de map met testpuzzelpagina's en de map met browsercode van een
 * eerdere build uit `outDir` weg, zodat een productiebuild in een map waar een preview-build
 * stond geen testpuzzel bevat. Andere bestanden in `outDir` blijven staan.
 */
export async function buildSite({
  vercelEnv,
  outDir,
  fixtureDir,
  testSeeds = TEST_SEEDS,
  generate,
  now = new Date(),
}: BuildOptions): Promise<BuildResult> {
  const kind = buildKind(vercelEnv);

  // Eerst alle bestanden maken, dan pas schrijven: faalt er één, dan staat er niets.
  const pages = new Map<string, string | Buffer>();
  const reports: TestSeedReport[] = [];
  // Eerst de golden fixtures: die kosten geen tijd, dus een fout daarin blijkt meteen.
  const testPuzzles = kind === "preview" ? await loadTestPuzzles(fixtureDir) : [];
  for (const testPuzzle of testPuzzles) {
    pages.set(testPuzzlePath(testPuzzle.title), testPuzzlePage(testPuzzle));
  }
  // UI-DAILY: de puzzels van de dag, in elke build, in beide graden (besluit V86). Alleen een
  // preview-build maakt ook de testseeds. Een dagseed gaat nooit als testseed naar `generate` (V65).
  const dates = dailyWindow(now);
  const previewSeeds = kind === "preview" ? testSeeds : [];
  const testJobs = previewSeeds.filter((seed) => !seed.startsWith(DAILY_SEED_PREFIX)).map(testSeedJob);
  const generations = startGenerations([...dailyJobs(dates, "makkelijk"), ...dailyJobs(dates, "gemiddeld"), ...testJobs], generate);
  const dailyReports: DailyPuzzleReport[] = [];
  try {
    const daily = await takeDailyPuzzles(dates, "makkelijk", generations);
    const mediumDaily = await takeDailyPuzzles(dates, "gemiddeld", generations);
    dailyReports.push(...daily.reports, ...mediumDaily.reports);
    pages.set(MEDIUM_PAGE_PATH, renderMediumPage(mediumDaily.puzzles));
    const generated: GeneratedListItem[] = [];
    for (const seed of previewSeeds) {
      assertTestSeed(seed);
      const { published, rejected, ms } = testPuzzleOf(seed, await generations.next());
      reports.push({ seed, attempt: published?.attempt, rejected: rejected.length, ms });
      if (published === undefined) {
        generated.push({ seed, path: undefined, rejected });
        continue;
      }
      const path = testPuzzlePath(testSeedName(seed));
      if (pages.has(path)) {
        throw new TestPuzzleError(seed, [], `zijn pagina ${path} is ook de pagina van een andere testpuzzel`);
      }
      pages.set(path, testPuzzlePage({ title: seed, puzzle: published.puzzle, solution: published.solution }));
      generated.push({ seed, path, rejected: [] });
    }
    const titles = testPuzzles.map((testPuzzle) => testPuzzle.title);
    pages.set("index.html", kind === "preview" ? renderPreviewStartPage(titles, generated, daily.puzzles) : renderPage(daily.puzzles));
  } finally {
    await generations.close();
  }
  // De browsercode: in elke build die van de startpagina (UI-DAILY), in een preview-build ook die
  // van de pagina's van de testpuzzels.
  for (const entry of kind === "preview" ? [DAILY_ENTRY, BROWSER_ENTRY] : [DAILY_ENTRY]) {
    for (const [file, source] of await browserModules(DIST_DIR, entry)) {
      pages.set(`${BROWSER_MODULE_DIR}/${file}`, source);
    }
  }
  // UI-RULES: de spelregels staan in elke build.
  pages.set(RULES_PAGE_PATH, renderRulesPage());
  // UI-FONTS: de fonts komen van de eigen site, in elke build, met hun licentie ernaast.
  for (const file of FONTS.flatMap(({ file, license }) => [file, license])) {
    pages.set(`${FONT_DIR}/${file}`, await readFile(join(FONT_ASSETS_DIR, file)));
  }

  await rm(join(outDir, TEST_PUZZLE_DIR), { recursive: true, force: true });
  await rm(join(outDir, BROWSER_MODULE_DIR), { recursive: true, force: true });
  for (const [path, content] of pages) {
    const file = join(outDir, path);
    await mkdir(dirname(file), { recursive: true });
    await writeFile(file, content);
  }
  return { kind, files: [...pages.keys()], testSeeds: reports, dailyPuzzles: dailyReports };
}
