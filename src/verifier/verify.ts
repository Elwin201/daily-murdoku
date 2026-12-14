import { failingClues } from "../clues/failing-clues.js";
import { holds, holdsGlobal, holdsKillRule, killer } from "../clues/holds.js";
import { isOccupiable } from "../model/catalog.js";
import { FORMAT_VERSION, type ValidationError } from "../model/format.js";
import { puzzleFormatErrors, type Cell, type Puzzle } from "../model/puzzle.js";
import type { Solution } from "../model/solution.js";
import { validatePuzzle } from "../model/validate-puzzle.js";

/*
 * De onafhankelijke verifier (spec §6.3). Hij deelt geen code met de generator of de
 * deductie-solver (S-2): alleen het puzzelformaat met zijn validatie (src/model/) en de
 * clue-predicaten (src/clues/).
 */

/** De eisen uit spec §5, in de volgorde van de spec. */
export const REQUIREMENTS = [
  "V-STRUCT",
  "V-SOLVABLE",
  "V-UNIQUE",
  "V-KILLER",
  "V-LOGIC",
  "V-CLUE-TRUE",
  "V-CLUE-WELLFORMED",
  "V-CLUE-PER-PERSON",
  "V-CLUE-NO-REVEAL",
  "V-CLUE-INFORMATIVE",
  "V-MINIMAL",
  "V-DIFFICULTY",
] as const;
export type Requirement = (typeof REQUIREMENTS)[number];

/** De eisen die de structurele validatie van het puzzelformaat controleert (S-2, besluit V21). */
const STRUCTURAL: readonly Requirement[] = [
  "V-STRUCT",
  "V-CLUE-WELLFORMED",
  "V-CLUE-PER-PERSON",
  "V-CLUE-NO-REVEAL",
];

/**
 * Het oordeel van de verifier over één puzzel. Elke eis uit §5 staat in precies één van
 * `passed`, `failed` en `notChecked`, in de volgorde van de spec.
 */
export interface VerifyResult {
  /**
   * De fouten van `validatePuzzle`. Is deze lijst niet leeg, dan is de puzzel niet doorzocht.
   * Elke fout zet een eis bij `failed`, behalve een formaatfout (G-4, G-5): dan staat elke
   * eis bij `notChecked`.
   */
  errors: ValidationError[];
  /** Het aantal gevonden oplossingen; 2 betekent "twee of meer" (S-1). */
  solutionCount: 0 | 1 | 2;
  /** De oplossing, alleen bij precies één oplossing. */
  solution?: Solution;
  /** De moordenaar in die oplossing (R-KILL-2), alleen bij precies één oplossing. */
  killer?: string;
  passed: Requirement[];
  failed: Requirement[];
  /**
   * De eisen waarover de verifier niets zegt: omdat hij ze nog niet controleert (V-LOGIC,
   * V-CLUE-INFORMATIVE, V-MINIMAL en, bij een geldige `difficulty`, V-DIFFICULTY), omdat de
   * puzzel niet is doorzocht, of omdat er geen unieke oplossing is om de clues in na te
   * gaan (V-CLUE-TRUE).
   */
  notChecked: Requirement[];
  /** Het aantal volledige plaatsingen dat tegen R-KILL en de clues is gecontroleerd (S-1). */
  checkedPlacements: number;
}

type Verdict = "passed" | "failed";

/**
 * Controleert een puzzel: eerst de structurele validatie, daarna telt hij de oplossingen
 * (S-1) en beoordeelt hij V-SOLVABLE, V-UNIQUE, V-KILLER en V-CLUE-TRUE.
 *
 * Een puzzel met fouten in `errors` wordt niet doorzocht. Heeft hij niet de vorm van het
 * formaat (G-4, G-5), dan is ook de structurele validatie niet aan de inhoud toegekomen
 * en staat elke eis bij `notChecked`. Een ongeldige `difficulty` (D-1) zet V-DIFFICULTY bij
 * `failed`: zonder geldige graad is er geen niveau waarop de puzzel oplosbaar kan zijn.
 */
export function verifyPuzzle(puzzle: Puzzle): VerifyResult {
  const verdicts = new Map<Requirement, Verdict>();
  const result = (fields: Pick<VerifyResult, "errors" | "solutionCount" | "checkedPlacements">): VerifyResult => ({
    ...fields,
    passed: REQUIREMENTS.filter((id) => verdicts.get(id) === "passed"),
    failed: REQUIREMENTS.filter((id) => verdicts.get(id) === "failed"),
    notChecked: REQUIREMENTS.filter((id) => !verdicts.has(id)),
  });

  const formatErrors = puzzleFormatErrors(puzzle);
  if (formatErrors.length > 0) {
    return result({ errors: formatErrors, solutionCount: 0, checkedPlacements: 0 });
  }
  const errors = validatePuzzle(puzzle);
  for (const id of STRUCTURAL) {
    verdicts.set(id, errors.some((error) => error.requirement === id) ? "failed" : "passed");
  }
  if (errors.some((error) => error.rule === "D-1")) {
    verdicts.set("V-DIFFICULTY", "failed");
  }
  if (errors.length > 0) {
    return result({ errors, solutionCount: 0, checkedPlacements: 0 });
  }

  const { solutions, checkedPlacements } = findSolutions(puzzle);
  const [first, second] = solutions;
  verdicts.set("V-SOLVABLE", first !== undefined ? "passed" : "failed");
  if (first === undefined || second !== undefined) {
    // Zonder unieke oplossing is er geen eenduidige moordenaar (§7) en valt er geen
    // oplossing aan te wijzen waarin de clues waar moeten zijn.
    verdicts.set("V-UNIQUE", "failed");
    verdicts.set("V-KILLER", "failed");
    return result({ errors, solutionCount: second === undefined ? 0 : 2, checkedPlacements });
  }
  const murderer = killer(puzzle, first);
  verdicts.set("V-UNIQUE", "passed");
  verdicts.set("V-KILLER", murderer !== null ? "passed" : "failed");
  verdicts.set("V-CLUE-TRUE", failingClues(puzzle, first).length === 0 ? "passed" : "failed");
  return {
    ...result({ errors, solutionCount: 1, checkedPlacements }),
    solution: first,
    ...(murderer !== null ? { killer: murderer } : {}),
  };
}

/**
 * S-1: backtracking die de personen één voor één, in de volgorde van de puzzel, op een
 * bezetbare cel in een nog vrije rij en kolom zet (R-PLACE). Pas bij een volledige
 * plaatsing controleert hij de moordregel en de clues, tot de eerste die onwaar is; hij
 * snoeit dus niet met clues. Hij stopt bij de tweede oplossing.
 *
 * Gaat uit van een puzzel die door `validatePuzzle` is gekomen. Het slachtoffer heeft dan
 * precies de clue R-KILL-1 (R-CLUE-0), dus `allCluesHold` gaat ook de moordregel na.
 */
function findSolutions(puzzle: Puzzle): { solutions: Solution[]; checkedPlacements: number } {
  const { size, persons } = puzzle;
  const cellKey = ([r, c]: Cell): number => r * size + c;
  const blocked = new Set(
    puzzle.objects.filter((object) => !isOccupiable(object.type)).flatMap((object) => object.cells.map(cellKey)),
  );
  const usedRows = new Set<number>();
  const usedCols = new Set<number>();
  const placed: Array<[name: string, cell: Cell]> = [];
  const solutions: Solution[] = [];
  let checkedPlacements = 0;

  const placeFrom = (index: number): void => {
    if (solutions.length === 2) {
      return;
    }
    const person = persons[index];
    if (person === undefined) {
      // Iedereen staat. Object.fromEntries: ook een naam als "__proto__" wordt een eigen sleutel.
      const candidate: Solution = { formatVersion: FORMAT_VERSION, placements: Object.fromEntries(placed) };
      checkedPlacements++;
      if (allCluesHold(puzzle, candidate)) {
        solutions.push(candidate);
      }
      return;
    }
    for (let r = 0; r < size; r++) {
      for (let c = 0; c < size; c++) {
        if (usedRows.has(r) || usedCols.has(c) || blocked.has(cellKey([r, c]))) {
          continue;
        }
        usedRows.add(r);
        usedCols.add(c);
        placed.push([person.name, [r, c]]);
        placeFrom(index + 1);
        placed.pop();
        usedRows.delete(r);
        usedCols.delete(c);
      }
    }
  };
  placeFrom(0);
  return { solutions, checkedPlacements };
}

/**
 * Is elke clue van `puzzle` waar in de volledige plaatsing `candidate`: de clues van de
 * personen, met de moordregel R-KILL-1 van het slachtoffer, en de globale clues? Hetzelfde
 * oordeel als een lege lijst van `failingClues`, maar hij stopt bij de eerste onware clue:
 * de zoektocht hoeft alleen te weten óf een plaatsing een oplossing is, niet welke clues
 * hem afkeuren.
 */
function allCluesHold(puzzle: Puzzle, candidate: Solution): boolean {
  for (const person of puzzle.persons) {
    for (const clue of person.clues) {
      const isTrue =
        clue.type === "R-KILL-1" ? holdsKillRule(puzzle, candidate) : holds(clue, person.name, puzzle, candidate);
      if (!isTrue) {
        return false;
      }
    }
  }
  return puzzle.globalClues.every((clue) => holdsGlobal(clue, puzzle, candidate));
}
