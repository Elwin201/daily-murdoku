import { readFileSync, readdirSync } from "node:fs";
import type { ClueRef } from "../clues/failing-clues.js";
import { isRecord, type ParseResult } from "../model/format.js";
import { parsePuzzle, type Person, type Puzzle } from "../model/puzzle.js";
import { parseSolution, solutionFormatErrors, type Solution } from "../model/solution.js";

/*
 * Leest de golden fixtures van de verifier uit `src/fixtures/golden/` (spec §7, Golden) en
 * maakt de twee mutaties uit §7 (Mutatie): een clue weglaten en een clue omdraaien. Alleen
 * voor tests. Wat de bestanden betekenen, staat in de README in die map.
 *
 * `tsc` kopieert de fixtures niet naar `dist/`, dus het pad loopt vanuit `dist/verifier/`
 * terug naar `src/`.
 */
const GOLDEN_DIR = new URL("../../src/fixtures/golden/", import.meta.url);
const PUZZLE_SUFFIX = ".puzzle.json";
const GOLDEN_FIELDS = ["killer", "neededClue", "alternativeSolution", "flippedClue"];

/** Een verwijzing naar een clue van een persoon; `flippedClue` is er altijd zo een. */
export type PersonClueRef = Extract<ClueRef, { scope: "person" }>;

/** Eén golden fixture: de puzzel met alles wat er met de hand over is vastgelegd. */
export interface GoldenFixture {
  /** De bestandsnaam zonder achtervoegsel, bijvoorbeeld "landhuis-6x6". */
  name: string;
  puzzle: Puzzle;
  /** De bekende oplossing. */
  solution: Solution;
  /** De bekende moordenaar (R-KILL-2). */
  killer: string;
  /** Een clue die nodig is voor de uniciteit (§7 Mutatie). */
  neededClue: ClueRef;
  /** Een met de hand uitgewerkte tweede oplossing die geldt zodra `neededClue` wegvalt. */
  alternativeSolution: Solution;
  /** Een niet-ontkende clue van een verdachte; omgedraaid keurt hij de bekende oplossing af. */
  flippedClue: PersonClueRef;
  /** De handgeschreven deductie: de tekst van `<naam>.md`. */
  deduction: string;
}

/** Alle golden fixtures, op naam gesorteerd. Een onvolledige of onleesbare fixture geeft een fout. */
export function loadGoldenFixtures(): GoldenFixture[] {
  return readdirSync(GOLDEN_DIR)
    .filter((file) => file.endsWith(PUZZLE_SUFFIX))
    .map((file) => file.slice(0, -PUZZLE_SUFFIX.length))
    .sort()
    .map(loadGoldenFixture);
}

function loadGoldenFixture(name: string): GoldenFixture {
  const read = (suffix: string): string => {
    const file = `${name}${suffix}`;
    try {
      return readFileSync(new URL(file, GOLDEN_DIR), "utf8");
    } catch (cause) {
      throw new Error(`golden fixture ${name}: ${file} is niet te lezen`, { cause });
    }
  };
  const parsed = <T>(file: string, result: ParseResult<T>): T => {
    if (!result.ok) {
      throw new Error(`golden fixture ${name}: ${file}: ${result.errors.map((error) => error.message).join("; ")}`);
    }
    return result.value;
  };

  const puzzle = parsed(`${name}${PUZZLE_SUFFIX}`, parsePuzzle(read(PUZZLE_SUFFIX)));
  const solution = parsed(`${name}.solution.json`, parseSolution(read(".solution.json")));
  const deduction = read(".md");
  if (deduction.trim() === "") {
    throw new Error(`golden fixture ${name}: ${name}.md is leeg, de deductie ontbreekt`);
  }

  const golden: unknown = JSON.parse(read(".golden.json"));
  const fail = (message: string): never => {
    throw new Error(`golden fixture ${name}: ${name}.golden.json: ${message}`);
  };
  if (!isRecord(golden)) {
    return fail("moet een object zijn");
  }
  const unknownFields = Object.keys(golden).filter((key) => !GOLDEN_FIELDS.includes(key));
  if (unknownFields.length > 0) {
    return fail(`onbekende velden: ${unknownFields.join(", ")}`);
  }
  const { killer, neededClue, alternativeSolution, flippedClue } = golden;
  if (typeof killer !== "string") {
    return fail("killer moet een naam zijn");
  }
  if (!isClueRef(neededClue)) {
    return fail("neededClue moet een clue aanwijzen");
  }
  if (!isClueRef(flippedClue) || flippedClue.scope !== "person") {
    return fail("flippedClue moet een clue van een persoon aanwijzen");
  }
  const alternativeErrors = solutionFormatErrors(alternativeSolution);
  if (alternativeErrors.length > 0) {
    return fail(`alternativeSolution: ${alternativeErrors.map((error) => error.message).join("; ")}`);
  }
  return {
    name,
    puzzle,
    solution,
    killer,
    neededClue,
    // De vorm is hierboven gecontroleerd met solutionFormatErrors.
    alternativeSolution: alternativeSolution as Solution,
    flippedClue,
    deduction,
  };
}

function isClueRef(value: unknown): value is ClueRef {
  if (!isRecord(value) || !Number.isInteger(value.index)) {
    return false;
  }
  return value.scope === "global" || (value.scope === "person" && typeof value.person === "string");
}

/**
 * §7 Mutatie: een kopie van `puzzle` zonder de clue waar `ref` naar wijst. De puzzel zelf
 * verandert niet. Wijst `ref` geen clue aan, dan geeft dat een fout.
 */
export function withoutClue(puzzle: Puzzle, ref: ClueRef): Puzzle {
  const copy = structuredClone(puzzle);
  const clues = ref.scope === "global" ? copy.globalClues : personNamed(copy, ref.person).clues;
  if (clues[ref.index] === undefined) {
    throw new Error(`geen clue op ${JSON.stringify(ref)}`);
  }
  clues.splice(ref.index, 1);
  return copy;
}

/**
 * §7 Mutatie: een kopie van `puzzle` waarin de clue van een verdachte waar `ref` naar wijst
 * is vervangen door zijn ontkende vorm (R-CLUE-4). De puzzel zelf verandert niet. Wijst
 * `ref` geen clue aan, of een die al ontkend is of geen ontkende vorm heeft (de moordregel),
 * dan geeft dat een fout.
 */
export function withClueNegated(puzzle: Puzzle, ref: PersonClueRef): Puzzle {
  const copy = structuredClone(puzzle);
  const clue = personNamed(copy, ref.person).clues[ref.index];
  if (clue === undefined || clue.type === "R-KILL-1" || clue.negated === true) {
    throw new Error(`geen niet-ontkende clue van een verdachte op ${JSON.stringify(ref)}`);
  }
  clue.negated = true;
  return copy;
}

function personNamed(puzzle: Puzzle, name: string): Person {
  const person = puzzle.persons.find((candidate) => candidate.name === name);
  if (person === undefined) {
    throw new Error(`de puzzel heeft geen persoon ${JSON.stringify(name)}`);
  }
  return person;
}
