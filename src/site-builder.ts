import { mkdir, rm, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { renderPage, renderPreviewStartPage, renderPuzzlePage, testPuzzlePath } from "./site.js";
import { TestPuzzleError, loadTestPuzzles, type TestPuzzle } from "./test-puzzles.js";
import { ClueSentenceError } from "./ui/clue-sentence.js";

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
}

export interface BuildResult {
  kind: BuildKind;
  /** De bestanden die de build heeft geschreven, als pad vanaf `outDir` met "/" als scheidingsteken. */
  files: string[];
}

/** De map in de site met de pagina's van de testpuzzels. Alleen een preview-build vult haar. */
const TEST_PUZZLE_DIR = dirname(testPuzzlePath("x"));

/** De pagina van een testpuzzel; een fout bij het maken noemt de titel en het regel-ID (UI-CLUE-ERROR). */
function testPuzzlePage({ title, puzzle }: TestPuzzle): string {
  try {
    return renderPuzzlePage(title, puzzle);
  } catch (cause) {
    const rules = cause instanceof ClueSentenceError ? [cause.ruleId] : [];
    const detail = cause instanceof Error ? cause.message : String(cause);
    throw new TestPuzzleError(title, rules, `er is geen pagina van te maken: ${detail}`, { cause });
  }
}

/**
 * Bouwt de site in `outDir`.
 *
 * - Een productiebuild (UI-BUILD) schrijft alleen de startpagina, `index.html`. Hij leest
 *   `fixtureDir` niet: een productiebuild bevat geen testpuzzel en geen oplossing (UI-PREVIEW,
 *   G-4).
 * - Een preview-build schrijft de startpagina met de lijst van de testpuzzels (UI-INDEX) en
 *   een pagina per testpuzzel (`testPuzzlePath`). De testpuzzels zijn de golden fixtures uit
 *   `fixtureDir` (`loadTestPuzzles`).
 *
 * Is een testpuzzel niet in te lezen of niet geldig, of is er geen pagina van te maken (T-4,
 * T-8, UI-CLUE-ERROR), dan faalt een preview-build met een `TestPuzzleError` die de titel en
 * het regel-ID noemt, en schrijft hij niets: er komt geen halve site.
 *
 * Elke build haalt eerst de map met testpuzzelpagina's van een eerdere build uit `outDir`
 * weg, zodat een productiebuild in een map waar een preview-build stond geen testpuzzel
 * bevat. Andere bestanden in `outDir` blijven staan.
 */
export async function buildSite({ vercelEnv, outDir, fixtureDir }: BuildOptions): Promise<BuildResult> {
  const kind = buildKind(vercelEnv);

  // Eerst alle pagina's maken, dan pas schrijven: faalt er één, dan staat er niets.
  const pages = new Map<string, string>();
  if (kind === "preview") {
    const testPuzzles = await loadTestPuzzles(fixtureDir);
    pages.set("index.html", renderPreviewStartPage(testPuzzles.map((testPuzzle) => testPuzzle.title)));
    for (const testPuzzle of testPuzzles) {
      pages.set(testPuzzlePath(testPuzzle.title), testPuzzlePage(testPuzzle));
    }
  } else {
    pages.set("index.html", renderPage());
  }

  await rm(join(outDir, TEST_PUZZLE_DIR), { recursive: true, force: true });
  for (const [path, html] of pages) {
    const file = join(outDir, path);
    await mkdir(dirname(file), { recursive: true });
    await writeFile(file, html);
  }
  return { kind, files: [...pages.keys()] };
}
