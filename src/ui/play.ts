import { parsePuzzle } from "../model/puzzle.js";
import { parseSolution } from "../model/solution.js";
import { element, readData, startPlay } from "./play-session.js";
import { progressKey } from "./saved-progress.js";

/*
 * Het entrypunt van de browsercode van de pagina van een testpuzzel (spec §9.4, UI-PREVIEW). De
 * pagina (`renderPuzzlePage`) laadt dit bestand als module; de build kopieert het met alles wat
 * het importeert naar de site (site-builder.ts).
 *
 * De pagina geeft de puzzel mee als JSON (`#puzzle-data`) en, alleen bij een testpuzzel in een
 * preview-build, de oplossing (`#solution-data`, UI-PREVIEW). Het spelen zelf staat in
 * play-session.ts.
 */

const puzzle = readData("puzzle-data", parsePuzzle);
if (puzzle === undefined) throw new Error("de pagina heeft geen puzzel (#puzzle-data)");
// UI-SAVE: de sleutel van een testpuzzel is de titel van de pagina (UI-HEAD).
const storageKey = progressKey(element(".puzzle-title").textContent ?? "");
// UI-PREVIEW: alleen de pagina van een testpuzzel in een preview-build heeft een oplossing.
startPlay(puzzle, storageKey, readData("solution-data", parseSolution));
