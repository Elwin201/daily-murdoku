import type { ValidationError } from "../model/format.js";
import { PERSON_NAMES, ROOM_NAMES } from "../model/names.js";
import { puzzleFormatErrors, type Difficulty, type Puzzle } from "../model/puzzle.js";

/*
 * De publicatiepoort van de verifier (spec G-3). Bij publicatie controleert de verifier zelf
 * drie dingen en vertrouwt hij daarvoor niet op de generator: `N = 6` (R-GRID-2, besluit
 * V26), `difficulty` is `makkelijk` of `gemiddeld` (D-1, besluiten V35 en V86) en de namen
 * komen uit de lijsten (R-NAME-2, besluit V29).
 *
 * De poorten vallen onder geen V-eis (§7). Ze staan daarom los van `verifyPuzzle`: het
 * oordeel over de eisen uit §5 verandert er niet door. Net als de rest van de verifier
 * gebruikt dit bestand alleen het gedeelde puzzelformaat (S-2); de namen- en kamerlijst
 * horen daarbij (R-NAME-3, besluit V30).
 */

/** De rastergrootte die v1 publiceert (R-GRID-2, besluit V1). */
export const PUBLICATION_SIZE = 6;

/** De graden die v1 publiceert (D-1, besluiten V35 en V86). */
export const PUBLICATION_DIFFICULTIES: readonly Difficulty[] = ["makkelijk", "gemiddeld"];

/**
 * De redenen waarom `puzzle` in v1 niet gepubliceerd mag worden (G-3). Een lege lijst
 * betekent dat de puzzel door de publicatiepoort komt. Dat zegt niets over de eisen uit §5:
 * die beoordeelt `verifyPuzzle`. De poort draait dan ook los van dat oordeel, ook op een
 * puzzel die structureel ongeldig is of geen unieke oplossing heeft.
 *
 * Meldt alle schendingen, in de volgorde van de velden in §6.5, en zonder `requirement`:
 * - R-GRID-2: één fout als `size` niet `PUBLICATION_SIZE` is;
 * - D-1: één fout als `difficulty` niet exact in `PUBLICATION_DIFFICULTIES` staat, dus ook als hij
 *   ontbreekt of geen waarde uit D-1 is (los van V-DIFFICULTY, besluit V34);
 * - R-NAME-2: één fout per kamer met een naam buiten de kamerlijst, in de volgorde van
 *   `rooms`, en daarna één per persoon met een naam buiten de namenlijst of met een ander
 *   geslacht dan de lijst noemt, in de volgorde van `persons`.
 *
 * Heeft de puzzel niet de vorm van het formaat (G-4, G-5), dan komen alleen die
 * formaatfouten terug; over de inhoud valt dan niets te zeggen.
 */
export function publicationErrors(puzzle: Puzzle): ValidationError[] {
  const formatErrors = puzzleFormatErrors(puzzle);
  if (formatErrors.length > 0) {
    return formatErrors;
  }
  return [...sizeErrors(puzzle), ...difficultyErrors(puzzle), ...roomNameErrors(puzzle), ...personNameErrors(puzzle)];
}

function sizeErrors(puzzle: Puzzle): ValidationError[] {
  if (puzzle.size === PUBLICATION_SIZE) {
    return [];
  }
  return [
    {
      rule: "R-GRID-2",
      message: `size is ${puzzle.size}; bij publicatie moet het raster ${PUBLICATION_SIZE}×${PUBLICATION_SIZE} zijn`,
    },
  ];
}

function difficultyErrors(puzzle: Puzzle): ValidationError[] {
  // Het formaat legt `difficulty` niet vast (§6.5, besluit V34): hij kan ontbreken of een
  // waarde hebben die het type niet toelaat.
  const difficulty: unknown = puzzle.difficulty;
  if (PUBLICATION_DIFFICULTIES.some((published) => published === difficulty)) {
    return [];
  }
  const found = difficulty === undefined ? "ontbreekt" : `is ${JSON.stringify(difficulty)}`;
  return [
    {
      rule: "D-1",
      message: `difficulty ${found}; bij publicatie is alleen ${PUBLICATION_DIFFICULTIES.map((published) => JSON.stringify(published)).join(" of ")} toegestaan`,
    },
  ];
}

/*
 * R-NAME-2: de vergelijking met de lijsten is exact en hoofdlettergevoelig, op gelijkheid
 * van de hele tekst, zonder `trim` of andere normalisatie. Opzoeken via de sleutels van een
 * gewoon object zou `constructor`, `toString` en `__proto__` doorlaten.
 */

function roomNameErrors(puzzle: Puzzle): ValidationError[] {
  const errors: ValidationError[] = [];
  puzzle.rooms.forEach((room, index) => {
    if (!ROOM_NAMES.some((listed) => listed.name === room.name)) {
      errors.push({
        rule: "R-NAME-2",
        message: `rooms[${index}]: de kamernaam ${JSON.stringify(room.name)} staat niet in de kamerlijst (§2.5)`,
      });
    }
  });
  return errors;
}

function personNameErrors(puzzle: Puzzle): ValidationError[] {
  const errors: ValidationError[] = [];
  puzzle.persons.forEach((person, index) => {
    const listed = PERSON_NAMES.find((candidate) => candidate.name === person.name);
    const name = `persons[${index}]: de naam ${JSON.stringify(person.name)}`;
    if (listed === undefined) {
      errors.push({ rule: "R-NAME-2", message: `${name} staat niet in de namenlijst (§2.5)` });
    } else if (listed.gender !== person.gender) {
      errors.push({
        rule: "R-NAME-2",
        message: `${name} heeft geslacht ${JSON.stringify(person.gender)}, maar staat in de namenlijst (§2.5) met geslacht ${JSON.stringify(listed.gender)}`,
      });
    }
  });
  return errors;
}
