import { readFile, readdir } from "node:fs/promises";
import { join } from "node:path";
import type { ParseResult, ValidationError } from "./model/format.js";
import { parsePuzzle, type Puzzle } from "./model/puzzle.js";
import { parseSolution, validateSolution, type Solution } from "./model/solution.js";
import { validatePuzzle } from "./model/validate-puzzle.js";

/*
 * De testpuzzels van een preview-build (spec UI-PREVIEW): de golden fixtures uit een
 * fixturemap, in de site src/fixtures/golden/. Alleen een preview-build leest ze; een
 * productiebuild bevat geen testpuzzel en geen oplossing (G-4).
 *
 * De gegenereerde testpuzzels uit de testseeds (besluit V58) staan in
 * generated-test-puzzles.ts.
 */

const PUZZLE_SUFFIX = ".puzzle.json";
const SOLUTION_SUFFIX = ".solution.json";

/** Eén testpuzzel: wat de build nodig heeft om zijn pagina te maken. */
export interface TestPuzzle {
  /** UI-HEAD: de titel. Bij een golden fixture is dat de naam van de fixture, de bestandsnaam zonder ".puzzle.json". */
  title: string;
  puzzle: Puzzle;
  /** De bekende oplossing, voor "Toon oplossing (alleen preview)" (UI-PREVIEW). */
  solution: Solution;
}

/**
 * Een testpuzzel die niet op de site kan: zijn bestanden zijn niet in te lezen, hij is niet
 * geldig, of er is geen pagina van te maken. De melding noemt de titel en per fout het
 * regel-ID.
 */
export class TestPuzzleError extends Error {
  override readonly name = "TestPuzzleError";
  /** De titel van de testpuzzel, bij een golden fixture de naam van de fixture. */
  readonly title: string;
  /** De regel-ID's van de fouten, in de volgorde van de melding. */
  readonly rules: readonly string[];

  constructor(title: string, rules: readonly string[], detail: string, options?: ErrorOptions) {
    super(`testpuzzel ${JSON.stringify(title)}: ${detail}`, options);
    this.title = title;
    this.rules = rules;
  }
}

/**
 * Hoe een fout in de melding heet: het regel-ID met de V-eis waar het onder valt. Een
 * ontbrekende of ongeldige `difficulty` meldt de validatie als D-1, zonder V-eis; volgens
 * besluit V34 haalt zo'n puzzel V-DIFFICULTY niet.
 */
function describe(error: ValidationError): string {
  const requirement = error.requirement ?? (error.rule === "D-1" ? "V-DIFFICULTY" : undefined);
  return `${error.rule}${requirement === undefined ? "" : ` (${requirement})`}: ${error.message}`;
}

function rejected(title: string, file: string, errors: readonly ValidationError[]): TestPuzzleError {
  return new TestPuzzleError(
    title,
    errors.map((error) => error.rule),
    `${file}: ${errors.map(describe).join("; ")}`,
  );
}

async function loadTestPuzzle(fixtureDir: string, title: string): Promise<TestPuzzle> {
  const read = async (file: string): Promise<string> => {
    try {
      return await readFile(join(fixtureDir, file), "utf8");
    } catch (cause) {
      throw new TestPuzzleError(title, [], `${file} is niet te lezen`, { cause });
    }
  };
  const parsed = <T>(file: string, result: ParseResult<T>): T => {
    if (!result.ok) throw rejected(title, file, result.errors);
    return result.value;
  };

  const puzzleFile = `${title}${PUZZLE_SUFFIX}`;
  const puzzle = parsed(puzzleFile, parsePuzzle(await read(puzzleFile)));
  const puzzleErrors = validatePuzzle(puzzle);
  if (puzzleErrors.length > 0) throw rejected(title, puzzleFile, puzzleErrors);

  const solutionFile = `${title}${SOLUTION_SUFFIX}`;
  const solution = parsed(solutionFile, parseSolution(await read(solutionFile)));
  const solutionErrors = validateSolution(puzzle, solution);
  if (solutionErrors.length > 0) throw rejected(title, solutionFile, solutionErrors);

  return { title, puzzle, solution };
}

/**
 * UI-PREVIEW: de testpuzzels uit `fixtureDir`: één per `<naam>.puzzle.json`, met de oplossing
 * uit `<naam>.solution.json` en `<naam>` als titel. Andere bestanden in de map tellen niet
 * mee. De lijst staat op titel, gesorteerd volgens de UTF-16-code-eenheden, zoals `<` in
 * JavaScript (UI-INDEX).
 *
 * Elke puzzel is ingelezen met `parsePuzzle` (G-4, G-5) en door `validatePuzzle` gekomen
 * (V-STRUCT, de structurele eisen aan clues en `difficulty`, besluit V34); elke oplossing is
 * ingelezen met `parseSolution` en door `validateSolution` gekomen (R-PLACE). Bij de eerste
 * testpuzzel waar dat niet lukt, gooit de functie een `TestPuzzleError` met alle fouten van
 * dat bestand. Bestaat de map niet, dan gooit ze de fout van het bestandssysteem.
 */
export async function loadTestPuzzles(fixtureDir: string): Promise<TestPuzzle[]> {
  const titles = (await readdir(fixtureDir))
    .filter((file) => file.endsWith(PUZZLE_SUFFIX))
    .map((file) => file.slice(0, -PUZZLE_SUFFIX.length))
    // Zonder vergelijkingsfunctie sorteert `sort` op UTF-16-code-eenheden, los van taal of omgeving.
    .sort();
  const testPuzzles: TestPuzzle[] = [];
  for (const title of titles) {
    testPuzzles.push(await loadTestPuzzle(fixtureDir, title));
  }
  return testPuzzles;
}
