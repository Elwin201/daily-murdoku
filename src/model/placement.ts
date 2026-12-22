import { isOccupiable } from "./catalog.js";
import { formatError, type ValidationError } from "./format.js";
import type { Cell, Puzzle } from "./puzzle.js";

/*
 * De controle van R-PLACE bij een plaatsing: de oplossing van een puzzel (`validateSolution`,
 * src/model/solution.ts) of de plaatsing van een speler in de browser (UI-CHECK,
 * src/ui/check-placement.ts). Ze hoort bij het gedeelde puzzelformaat (S-2, besluit V21).
 *
 * Dit bestand staat los van het oplossingsformaat, zodat de browsercode van de startpagina een
 * plaatsing kan controleren zonder src/model/solution.ts te laden (G-4, UI-DAILY).
 */

/**
 * Controleert een plaatsing (persoonsnaam naar cel) tegen een puzzel die al door
 * `validatePuzzle` is gekomen. De cellen zijn cellen [r, c] van twee gehele getallen. Een lege
 * lijst betekent: geen fouten. De fouten hebben geen `requirement`.
 *
 * 1. Is het een oplossing volgens spec §3: precies één cel binnen het raster voor elke
 *    persoon van de puzzel, en voor niemand anders? Zo niet, dan komen alleen die
 *    fouten terug (G-4 voor een ontbrekende of onbekende persoon, R-GRID-3 voor een cel
 *    buiten het raster); de plaatsingsregels gaan over een volledige toewijzing.
 * 2. R-PLACE-1 tot en met R-PLACE-4, met één fout per rij, kolom, cel of persoon.
 */
export function placementErrors(puzzle: Puzzle, placements: Readonly<Record<string, Cell>>): ValidationError[] {
  const assignmentErrors = incompleteAssignmentErrors(puzzle, placements);
  if (assignmentErrors.length > 0) {
    return assignmentErrors;
  }
  return rulePlaceErrors(puzzle, placements);
}

function incompleteAssignmentErrors(puzzle: Puzzle, placements: Readonly<Record<string, Cell>>): ValidationError[] {
  const errors: ValidationError[] = [];
  const { size } = puzzle;
  const personNames = new Set(puzzle.persons.map((person) => person.name));

  for (const name of personNames) {
    if (!Object.hasOwn(placements, name)) {
      errors.push(formatError(`de oplossing heeft geen cel voor persoon ${JSON.stringify(name)}`));
    }
  }
  for (const [name, [r, c]] of Object.entries(placements)) {
    if (!personNames.has(name)) {
      errors.push(formatError(`de oplossing plaatst ${JSON.stringify(name)}, maar die persoon staat niet in de puzzel`));
    } else if (r < 0 || r >= size || c < 0 || c >= size) {
      errors.push({
        rule: "R-GRID-3",
        message: `persoon ${JSON.stringify(name)} staat op [${r},${c}], buiten het ${size}×${size}-raster`,
      });
    }
  }
  return errors;
}

function rulePlaceErrors(puzzle: Puzzle, placed: Readonly<Record<string, Cell>>): ValidationError[] {
  const errors: ValidationError[] = [];
  const placements = Object.entries(placed);

  // Met N personen op N rijen is "precies één per rij" hetzelfde als "nergens twee in
  // een rij" (spec §3, duivenhokprincipe); een lege rij hoeft dus niet apart gemeld.
  for (const [row, names] of groupNames(placements, ([r]) => r)) {
    if (names.length > 1) {
      errors.push({ rule: "R-PLACE-1", message: `rij ${row} bevat ${names.length} personen: ${names.join(", ")}` });
    }
  }
  for (const [col, names] of groupNames(placements, ([, c]) => c)) {
    if (names.length > 1) {
      errors.push({ rule: "R-PLACE-2", message: `kolom ${col} bevat ${names.length} personen: ${names.join(", ")}` });
    }
  }
  for (const [cell, names] of groupNames(placements, ([r, c]) => `[${r},${c}]`)) {
    if (names.length > 1) {
      errors.push({ rule: "R-PLACE-3", message: `cel ${cell} bevat ${names.length} personen: ${names.join(", ")}` });
    }
  }

  // R-PLACE-4: een cel is bezetbaar als ze leeg is of een bezetbaar object bevat (R-OBJ-1, R-OBJ-2).
  // Per persoon, zodat een cel die twee keer in een object staat niet twee fouten geeft.
  for (const [name, [r, c]] of placements) {
    const blocking = puzzle.objects.find(
      (object) => !isOccupiable(object.type) && object.cells.some(([objectRow, objectCol]) => objectRow === r && objectCol === c),
    );
    if (blocking !== undefined) {
      errors.push({
        rule: "R-PLACE-4",
        message: `persoon ${JSON.stringify(name)} staat op [${r},${c}], waar een blokkerend object staat (${blocking.type})`,
      });
    }
  }
  return errors;
}

/** Groepeert de namen van de geplaatste personen op een eigenschap van hun cel. */
function groupNames<K>(placements: Array<[string, Cell]>, keyOf: (cell: Cell) => K): Map<K, string[]> {
  const groups = new Map<K, string[]>();
  for (const [name, cell] of placements) {
    const key = keyOf(cell);
    groups.set(key, [...(groups.get(key) ?? []), name]);
  }
  return groups;
}
