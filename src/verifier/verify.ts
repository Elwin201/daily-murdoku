import { failingClues, type ClueRef } from "../clues/failing-clues.js";
import { holds, holdsGlobal, holdsKillRule, killer } from "../clues/holds.js";
import { isOccupiable } from "../model/catalog.js";
import { FORMAT_VERSION, type ValidationError } from "../model/format.js";
import { puzzleFormatErrors, type Cell, type Difficulty, type Puzzle } from "../model/puzzle.js";
import type { Solution } from "../model/solution.js";
import { validatePuzzle } from "../model/validate-puzzle.js";
import { deduce } from "./deduce.js";

/*
 * De onafhankelijke verifier (spec §6.3). Hij deelt geen code met de generator of de
 * deductie-solver (S-2): alleen het puzzelformaat met zijn validatie (src/model/) en de
 * clue-predicaten (src/clues/). De denkstappen van §6.2 voert hij zelf uit (S-4, deduce.ts):
 * daarmee beoordeelt hij V-LOGIC, V-DIFFICULTY en V-MINIMAL.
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
 * De `k` per graad: het hoogste aantal clues dat een denkstap mag combineren (§6.2). Twee bij
 * `makkelijk` (D-3) en drie bij `gemiddeld` (D-6). Voor `moeilijk` ligt nog niets vast (D-4):
 * die graad beoordeelt de verifier niet (S-4).
 */
const MAX_CLUES = { makkelijk: 2, gemiddeld: 3, moeilijk: undefined } as const satisfies Record<Difficulty, number | undefined>;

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
   * De eisen waarover de verifier niets zegt: omdat hij ze nog niet controleert (bij
   * `moeilijk` V-LOGIC, V-MINIMAL en V-DIFFICULTY: S-4), omdat de puzzel niet is doorzocht,
   * omdat V-DIFFICULTY niet gehaald is (V-MINIMAL, besluit V36), of omdat er
   * geen unieke oplossing is om de clues in na te gaan (V-CLUE-TRUE).
   */
  notChecked: Requirement[];
  /**
   * Het aantal volledige plaatsingen dat bij het tellen van de oplossingen tegen R-KILL en
   * de clues is gecontroleerd (S-1). De plaatsingen die de verifier voor V-CLUE-INFORMATIVE
   * langsloopt, tellen hier niet mee.
   */
  checkedPlacements: number;
  /**
   * V-CLUE-INFORMATIVE: de clues van verdachten en de globale clues die waar zijn in elke
   * plaatsing op dit bord die voldoet aan R-PLACE en R-KILL. De andere clues van de puzzel
   * tellen daarbij niet mee, en het aantal oplossingen ook niet. De moordregel R-KILL-1 van
   * het slachtoffer staat er nooit in. Voldoet geen enkele plaatsing aan R-PLACE en R-KILL,
   * dan staan alle clues van verdachten en alle globale clues erin.
   *
   * De volgorde is die van de puzzel, net als bij `failingClues`: per persoon zijn clues,
   * daarna de globale clues. Staat V-CLUE-INFORMATIVE bij `notChecked` (de puzzel is niet
   * doorzocht), dan is de lijst leeg.
   */
  uninformativeClues: ClueRef[];
  /**
   * V-MINIMAL: de overbodige clues. Dat zijn de clues van verdachten en de globale clues
   * zonder welke de denkstappen van de graad de puzzel nog volledig oplossen (§5, §6.2).
   * De enige clue van een verdachte en de moordregel R-KILL-1 staan er nooit in.
   * De volgorde is die van de puzzel: per persoon zijn clues, daarna de globale clues.
   * Staat V-MINIMAL bij `notChecked`, dan is de lijst leeg.
   */
  redundantClues: ClueRef[];
}

type Verdict = "passed" | "failed";

/**
 * Controleert een puzzel: eerst de structurele validatie, daarna de denkstappen van zijn
 * graad (V-LOGIC, V-DIFFICULTY en V-MINIMAL, S-4). Dan zoekt hij de clues die op dit bord
 * niets zeggen (V-CLUE-INFORMATIVE), telt hij de oplossingen (S-1) en beoordeelt hij
 * V-SOLVABLE, V-UNIQUE, V-KILLER en V-CLUE-TRUE.
 *
 * V-LOGIC en V-DIFFICULTY beoordeelt hij voor `makkelijk` en `gemiddeld` (S-4, besluiten V36
 * en V86). V-LOGIC is gehaald als de denkstappen met hoogstens de `k` van de graad de puzzel
 * volledig oplossen: twee clues bij `makkelijk` (D-3), drie bij `gemiddeld` (D-6). V-DIFFICULTY
 * vraagt dat ook, en bij `gemiddeld` daarnaast dat hoogstens twee clues hem niet oplossen:
 * anders is hij `makkelijk` (D-5). Er is geen lagere graad dan `makkelijk`. Het oordeel staat
 * los van het aantal oplossingen: zonder unieke oplossing lossen de denkstappen de puzzel nooit
 * op. Bij `moeilijk` staan V-LOGIC en V-DIFFICULTY bij `notChecked`.
 *
 * V-MINIMAL beoordeelt hij alleen als V-DIFFICULTY gehaald is (besluit V36), met dezelfde `k`:
 * gehaald als geen clue overbodig is (`redundantClues`), anders niet. In elk ander geval staat
 * V-MINIMAL bij `notChecked`. Het oordeel staat los van V-CLUE-INFORMATIVE: beide worden apart
 * berekend.
 *
 * Een puzzel met fouten in `errors` wordt niet doorzocht, ook niet met de denkstappen. Heeft
 * hij niet de vorm van het formaat (G-4, G-5), dan is ook de structurele validatie niet aan
 * de inhoud toegekomen en staat elke eis bij `notChecked`. Een ongeldige `difficulty` (D-1)
 * zet V-DIFFICULTY bij `failed`: zonder geldige graad is er geen niveau waarop de puzzel
 * oplosbaar kan zijn.
 */
export function verifyPuzzle(puzzle: Puzzle): VerifyResult {
  const verdicts = new Map<Requirement, Verdict>();
  // Leeg zolang V-MINIMAL niet beoordeeld is.
  let redundantClues: ClueRef[] = [];
  const result = (
    fields: Pick<VerifyResult, "errors" | "solutionCount" | "checkedPlacements" | "uninformativeClues">,
  ): VerifyResult => ({
    ...fields,
    redundantClues,
    passed: REQUIREMENTS.filter((id) => verdicts.get(id) === "passed"),
    failed: REQUIREMENTS.filter((id) => verdicts.get(id) === "failed"),
    notChecked: REQUIREMENTS.filter((id) => !verdicts.has(id)),
  });
  const notSearched = (errors: ValidationError[]): VerifyResult =>
    result({ errors, solutionCount: 0, checkedPlacements: 0, uninformativeClues: [] });

  const formatErrors = puzzleFormatErrors(puzzle);
  if (formatErrors.length > 0) {
    return notSearched(formatErrors);
  }
  const errors = validatePuzzle(puzzle);
  for (const id of STRUCTURAL) {
    verdicts.set(id, errors.some((error) => error.requirement === id) ? "failed" : "passed");
  }
  if (errors.some((error) => error.requirement === "V-DIFFICULTY")) {
    verdicts.set("V-DIFFICULTY", "failed");
  }
  if (errors.length > 0) {
    return notSearched(errors);
  }

  const maxClues = MAX_CLUES[puzzle.difficulty];
  if (maxClues !== undefined) {
    const solved = deduce(puzzle, maxClues).solved;
    const tooEasy = puzzle.difficulty === "gemiddeld" && deduce(puzzle, MAX_CLUES.makkelijk).solved;
    const onLevel = solved && !tooEasy;
    verdicts.set("V-LOGIC", solved ? "passed" : "failed");
    verdicts.set("V-DIFFICULTY", onLevel ? "passed" : "failed");
    if (onLevel) {
      redundantClues = findRedundantClues(puzzle, maxClues);
      verdicts.set("V-MINIMAL", redundantClues.length === 0 ? "passed" : "failed");
    }
  }

  const uninformativeClues = findUninformativeClues(puzzle);
  verdicts.set("V-CLUE-INFORMATIVE", uninformativeClues.length === 0 ? "passed" : "failed");

  const { solutions, checkedPlacements } = findSolutions(puzzle);
  const [first, second] = solutions;
  verdicts.set("V-SOLVABLE", first !== undefined ? "passed" : "failed");
  if (first === undefined || second !== undefined) {
    // Zonder unieke oplossing is er geen eenduidige moordenaar (§7) en valt er geen
    // oplossing aan te wijzen waarin de clues waar moeten zijn.
    verdicts.set("V-UNIQUE", "failed");
    verdicts.set("V-KILLER", "failed");
    return result({ errors, solutionCount: second === undefined ? 0 : 2, checkedPlacements, uninformativeClues });
  }
  const murderer = killer(puzzle, first);
  verdicts.set("V-UNIQUE", "passed");
  verdicts.set("V-KILLER", murderer !== null ? "passed" : "failed");
  verdicts.set("V-CLUE-TRUE", failingClues(puzzle, first).length === 0 ? "passed" : "failed");
  return {
    ...result({ errors, solutionCount: 1, checkedPlacements, uninformativeClues }),
    solution: first,
    ...(murderer !== null ? { killer: murderer } : {}),
  };
}

/**
 * De opsomming van de verifier (S-1, S-2): backtracking die de personen één voor één, in de
 * volgorde van de puzzel, op een bezetbare cel in een nog vrije rij en kolom zet (R-PLACE).
 * Elke volledige plaatsing gaat naar `visit`; geeft die `false` terug, dan stopt de
 * opsomming. Hij snoeit niet: wat een plaatsing waard is, beslist `visit`.
 */
function eachPlacement(puzzle: Puzzle, visit: (candidate: Solution) => boolean): void {
  const { size, persons } = puzzle;
  const cellKey = ([r, c]: Cell): number => r * size + c;
  const blocked = new Set(
    puzzle.objects.filter((object) => !isOccupiable(object.type)).flatMap((object) => object.cells.map(cellKey)),
  );
  const usedRows = new Set<number>();
  const usedCols = new Set<number>();
  const placed: Array<[name: string, cell: Cell]> = [];
  let stopped = false;

  const placeFrom = (index: number): void => {
    if (stopped) {
      return;
    }
    const person = persons[index];
    if (person === undefined) {
      // Iedereen staat. Object.fromEntries: ook een naam als "__proto__" wordt een eigen sleutel.
      stopped = !visit({ formatVersion: FORMAT_VERSION, placements: Object.fromEntries(placed) });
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
}

/**
 * S-1: telt de oplossingen. Pas bij een volledige plaatsing controleert hij de moordregel
 * en de clues, tot de eerste die onwaar is; hij snoeit dus niet met clues. Hij stopt bij de
 * tweede oplossing.
 *
 * Gaat uit van een puzzel die door `validatePuzzle` is gekomen. Het slachtoffer heeft dan
 * precies de clue R-KILL-1 (R-CLUE-0), dus `allCluesHold` gaat ook de moordregel na.
 */
function findSolutions(puzzle: Puzzle): { solutions: Solution[]; checkedPlacements: number } {
  const solutions: Solution[] = [];
  let checkedPlacements = 0;
  eachPlacement(puzzle, (candidate) => {
    checkedPlacements++;
    if (allCluesHold(puzzle, candidate)) {
      solutions.push(candidate);
    }
    return solutions.length < 2;
  });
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

/**
 * V-CLUE-INFORMATIVE: de clues van verdachten en de globale clues die waar zijn in elke
 * plaatsing die voldoet aan R-PLACE en R-KILL, in de volgorde van de puzzel. Een clue is
 * informatief zodra één zo'n plaatsing hem onwaar maakt; de andere clues tellen daarbij
 * niet mee. De eis geldt voor clues van verdachten en globale clues (§5): de moordregel
 * R-KILL-1 van het slachtoffer doet niet mee.
 *
 * `pending` zijn de clues waarvoor nog geen tegenvoorbeeld is gevonden; eerst zijn dat ze
 * allemaal. Elke plaatsing die aan R-KILL voldoet, haalt de clues eraf die erin onwaar zijn.
 * Is de lijst leeg, dan stopt de opsomming. Voldoet geen plaatsing aan R-KILL, dan blijft
 * elke clue staan. Deze opsomming staat los van die van `findSolutions`.
 *
 * Gaat uit van een puzzel die door `validatePuzzle` is gekomen.
 */
function findUninformativeClues(puzzle: Puzzle): ClueRef[] {
  type Pending = { ref: ClueRef; isTrueIn: (candidate: Solution) => boolean };
  let pending: Pending[] = [];
  for (const person of puzzle.persons) {
    person.clues.forEach((clue, index) => {
      if (clue.type !== "R-KILL-1") {
        pending.push({
          ref: { scope: "person", person: person.name, index },
          isTrueIn: (candidate) => holds(clue, person.name, puzzle, candidate),
        });
      }
    });
  }
  puzzle.globalClues.forEach((clue, index) => {
    pending.push({ ref: { scope: "global", index }, isTrueIn: (candidate) => holdsGlobal(clue, puzzle, candidate) });
  });
  eachPlacement(puzzle, (candidate) => {
    if (holdsKillRule(puzzle, candidate)) {
      pending = pending.filter(({ isTrueIn }) => isTrueIn(candidate));
    }
    return pending.length > 0;
  });
  return pending.map(({ ref }) => ref);
}

/**
 * V-MINIMAL: de overbodige clues, in de volgorde van de puzzel. Een clue is overbodig als de
 * denkstappen met hoogstens `maxClues` clues, de `k` van de graad, de puzzel zonder die clue
 * nog volledig oplossen (§5, §6.2). Beoordeeld worden de clues van een verdachte met minstens
 * twee clues en alle globale clues (besluit V25). De enige clue van een verdachte blijft
 * altijd staan (R-CLUE-0, besluit V4), en de moordregel R-KILL-1 van het slachtoffer is een
 * vaste regel: die twee worden nooit weggelaten.
 *
 * Elke weglating begint opnieuw bij het begin van §6.2, op een kopie van de puzzel zonder die
 * ene clue. De mogelijke cellen van de volledige puzzel zijn berekend mét de weggelaten clue
 * en zijn dus geen geldig beginpunt.
 *
 * Een nieuwe zoektocht naar oplossingen (S-1) is niet nodig. Een denkstap streept nooit de cel
 * van een oplossing weg, dus lossen de denkstappen de verkleinde puzzel op, dan heeft die
 * precies één oplossing: die van de volledige puzzel.
 *
 * Gaat uit van een puzzel die door `validatePuzzle` is gekomen. De kopie zonder één clue
 * komt daar ook door: de verdachte houdt minstens één clue, en geen structurele eis hangt
 * verder af van het aantal clues.
 */
function findRedundantClues(puzzle: Puzzle, maxClues: number): ClueRef[] {
  /** `clues` zonder de clue op `index`, als nieuwe lijst. */
  const without = <T>(clues: T[], index: number): T[] => clues.filter((_, other) => other !== index);
  const isRedundant = (reduced: Puzzle): boolean => deduce(reduced, maxClues).solved;
  const redundant: ClueRef[] = [];
  for (const person of puzzle.persons) {
    // De moordregel van het slachtoffer valt erbuiten, en de enige clue van een verdachte
    // blijft staan. Het slachtoffer heeft na validatie precies één clue (R-CLUE-0), maar de
    // moordregel blijft om een eigen reden weg: daarom staat de rol er apart bij.
    if (person.role !== "suspect" || person.clues.length < 2) {
      continue;
    }
    person.clues.forEach((_, index) => {
      const lessClues = { ...person, clues: without(person.clues, index) };
      const persons = puzzle.persons.map((other) => (other === person ? lessClues : other));
      if (isRedundant({ ...puzzle, persons })) {
        redundant.push({ scope: "person", person: person.name, index });
      }
    });
  }
  puzzle.globalClues.forEach((_, index) => {
    if (isRedundant({ ...puzzle, globalClues: without(puzzle.globalClues, index) })) {
      redundant.push({ scope: "global", index });
    }
  });
  return redundant;
}
