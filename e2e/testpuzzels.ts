import { readFileSync, readdirSync } from "node:fs";
import { testSeedName } from "../src/generated-test-puzzles.js";
import { parsePuzzle, type Puzzle } from "../src/model/puzzle.js";
import { expect, type Page } from "./fixtures.js";

/*
 * De testpuzzels op de preview (spec UI-PREVIEW): elke golden fixture uit
 * src/fixtures/golden/ heeft er een eigen pagina. De specs lezen de fixture zelf in om te
 * weten wat de pagina moet tonen, en openen de pagina van de geteste site: in CI de
 * preview-deploy op Vercel, lokaal de preview-build uit public/ (besluit V69).
 *
 * Daarnaast heeft elke testseed er een pagina met de puzzel die de generator uit die seed
 * maakt (besluit V58); zie gegenereerde-testpuzzels.spec.ts.
 */
const GOLDEN_DIR = new URL("../src/fixtures/golden/", import.meta.url);
const PUZZLE_SUFFIX = ".puzzle.json";

/** De namen van de golden fixtures, gesorteerd volgens de UTF-16-code-eenheden (UI-INDEX). */
export const GOLDEN_NAMES: readonly string[] = readdirSync(GOLDEN_DIR)
  .filter((file) => file.endsWith(PUZZLE_SUFFIX))
  .map((file) => file.slice(0, -PUZZLE_SUFFIX.length))
  .sort();

/** De puzzel van een golden fixture, zoals hij in de repo staat. */
export function golden(name: string): Puzzle {
  const parsed = parsePuzzle(readFileSync(new URL(`${name}${PUZZLE_SUFFIX}`, GOLDEN_DIR), "utf8"));
  if (!parsed.ok) throw new Error(`golden fixture ${name} is niet in te lezen`);
  return parsed.value;
}

/** Het adres van de pagina van een testpuzzel op de geteste site. */
export function testPuzzleUrl(name: string): string {
  return `/testpuzzels/${encodeURIComponent(name)}.html`;
}

/** Het adres van de pagina van de gegenereerde testpuzzel van een testseed: "preview:1" staat op /testpuzzels/preview-1.html. */
export function testSeedUrl(seed: string): string {
  return testPuzzleUrl(testSeedName(seed));
}

/** Opent de pagina van een golden fixture op de geteste site en geeft de puzzel van die fixture terug. */
export async function openTestPuzzle(page: Page, name: string): Promise<Puzzle> {
  const response = await page.goto(testPuzzleUrl(name));
  expect(response?.status(), `de pagina van ${name}`).toBe(200);
  return golden(name);
}
