import { isObjectType } from "./catalog.js";
import type { ValidationError } from "./format.js";
import { DIFFICULTIES, GENDERS, ROLES, puzzleFormatErrors, type Cell, type Puzzle } from "./puzzle.js";
import { clueErrors } from "./validate-clues.js";

/**
 * Structurele validatie van een puzzel: D-1, V-STRUCT (R-GRID, R-ROOM, R-OBJ, R-PERS,
 * R-NAME-1) en de structurele eisen aan clues (zie `clueErrors`).
 *
 * Meldt alle fouten, niet alleen de eerste: één fout per regel en per kamer, object,
 * cel, persoon of clue die de regel schendt. Een lege lijst betekent: geen fouten.
 *
 * Heeft de puzzel niet de vorm van het formaat (G-4), dan komen alleen die
 * formaatfouten terug; over de inhoud valt dan niets te zeggen.
 */
export function validatePuzzle(puzzle: Puzzle): ValidationError[] {
  const formatErrors = puzzleFormatErrors(puzzle);
  if (formatErrors.length > 0) {
    return formatErrors;
  }
  return [
    ...difficultyErrors(puzzle),
    ...gridErrors(puzzle),
    ...roomErrors(puzzle),
    ...objectErrors(puzzle),
    ...personErrors(puzzle),
    ...nameErrors(puzzle),
    ...clueErrors(puzzle),
  ];
}

function structError(rule: string, message: string): ValidationError {
  return { rule, requirement: "V-STRUCT", message };
}

function difficultyErrors(puzzle: Puzzle): ValidationError[] {
  if (DIFFICULTIES.includes(puzzle.difficulty)) {
    return [];
  }
  const found = puzzle.difficulty === undefined ? "ontbreekt" : `is ${JSON.stringify(puzzle.difficulty)}`;
  return [{ rule: "D-1", requirement: "V-DIFFICULTY", message: `difficulty ${found}; toegestaan: ${DIFFICULTIES.join(", ")}` }];
}

/** R-GRID-1: heeft roomGrid precies `size` rijen van elk `size` cellen? */
function gridIsSquare(puzzle: Puzzle): boolean {
  return puzzle.roomGrid.length === puzzle.size && puzzle.roomGrid.every((row) => row.length === puzzle.size);
}

function gridErrors(puzzle: Puzzle): ValidationError[] {
  const errors: ValidationError[] = [];
  const { size, roomGrid } = puzzle;
  if (size < 2) {
    errors.push(structError("R-GRID-2", `size is ${size}; het raster moet minstens 2×2 zijn`));
  }
  if (!gridIsSquare(puzzle)) {
    const lengths = roomGrid.map((row) => row.length).join(", ");
    errors.push(
      structError(
        "R-GRID-1",
        `roomGrid moet ${size}×${size} zijn; gevonden: ${roomGrid.length} rijen met lengtes [${lengths}]`,
      ),
    );
  }
  return errors;
}

function roomErrors(puzzle: Puzzle): ValidationError[] {
  const errors: ValidationError[] = [];
  const { rooms, roomGrid } = puzzle;

  if (rooms.length < 2) {
    errors.push(structError("R-ROOM-4", `er zijn minstens 2 kamers nodig; gevonden: ${rooms.length}`));
  }
  for (const name of duplicates(rooms.map((room) => room.name))) {
    errors.push(structError("R-ROOM-3", `de kamernaam ${JSON.stringify(name)} komt meer dan één keer voor`));
  }

  // De regels hieronder gaan over de cellen van een kamer. Is het raster niet vierkant
  // (R-GRID-1), dan staat niet vast welke cellen er zijn.
  if (!gridIsSquare(puzzle)) {
    return errors;
  }
  const cellsByRoomId = new Map<string, Cell[]>(rooms.map((room) => [room.id, []]));
  roomGrid.forEach((row, r) => {
    row.forEach((roomId, c) => {
      const cells = cellsByRoomId.get(roomId);
      if (cells === undefined) {
        errors.push(
          structError("R-ROOM-1", `cel ${show([r, c])} verwijst naar kamer-id ${JSON.stringify(roomId)}, dat niet in rooms staat`),
        );
      } else {
        cells.push([r, c]);
      }
    });
  });
  for (const room of rooms) {
    const cells = cellsByRoomId.get(room.id) ?? [];
    const label = `kamer ${JSON.stringify(room.name)} (id ${JSON.stringify(room.id)})`;
    if (cells.length === 0) {
      errors.push(structError("R-ROOM-5", `${label} heeft geen cellen`));
    } else if (!isOrthogonallyConnected(cells)) {
      errors.push(structError("R-ROOM-2", `${label} is niet orthogonaal samenhangend`));
    }
  }
  return errors;
}

function objectErrors(puzzle: Puzzle): ValidationError[] {
  const errors: ValidationError[] = [];
  const { size, roomGrid, objects } = puzzle;
  const inGrid = ([r, c]: Cell): boolean => r >= 0 && r < size && c >= 0 && c < size;
  const roomsAreKnown = gridIsSquare(puzzle);
  const objectIndexesByCell = new Map<string, Set<number>>();

  objects.forEach((object, index) => {
    const label = `objects[${index}] (${object.type})`;
    if (!isObjectType(object.type)) {
      errors.push(structError("R-OBJ-CAT", `${label}: het type ${JSON.stringify(object.type)} staat niet in de catalogus`));
    }
    for (const cell of object.cells) {
      if (!inGrid(cell)) {
        errors.push(structError("R-GRID-3", `${label}: cel ${show(cell)} ligt buiten het ${size}×${size}-raster`));
      }
      const indexes = objectIndexesByCell.get(show(cell)) ?? new Set<number>();
      objectIndexesByCell.set(show(cell), indexes.add(index));
    }

    // R-OBJ-3: één fout per object, met alle redenen.
    const reasons: string[] = [];
    if (object.cells.length === 0) {
      reasons.push("het object heeft geen cellen");
    }
    if (!isOrthogonallyConnected(object.cells)) {
      reasons.push("de cellen zijn niet orthogonaal samenhangend");
    }
    // Een cel buiten het raster heeft geen kamer; die fout is hierboven al gemeld (R-GRID-3).
    const roomIds = new Set(roomsAreKnown ? object.cells.filter(inGrid).map(([r, c]) => roomGrid[r]?.[c]) : []);
    if (roomIds.size > 1) {
      reasons.push(`de cellen liggen in verschillende kamers (${[...roomIds].join(", ")})`);
    }
    if (reasons.length > 0) {
      errors.push(structError("R-OBJ-3", `${label}: ${reasons.join("; ")}`));
    }
  });

  for (const [cell, indexes] of objectIndexesByCell) {
    if (indexes.size > 1) {
      const names = [...indexes].map((index) => `objects[${index}]`).join(", ");
      errors.push(structError("R-OBJ-0", `cel ${cell} komt voor in meer dan één object: ${names}`));
    }
  }
  return errors;
}

function personErrors(puzzle: Puzzle): ValidationError[] {
  const errors: ValidationError[] = [];
  const { size, persons } = puzzle;

  // R-PERS-1. Een persoon met een ongeldige rol telt hier niet mee: die fout hoort bij
  // R-PERS-2. Zijn alle rollen geldig, dan is dit precies "N personen, 1 slachtoffer en
  // N − 1 verdachten".
  const victims = persons.filter((person) => person.role === "victim").length;
  const suspects = persons.filter((person) => person.role === "suspect").length;
  if (persons.length !== size || victims > 1 || suspects > size - 1) {
    errors.push(
      structError(
        "R-PERS-1",
        `verwacht: ${size} personen, 1 slachtoffer en ${size - 1} verdachten; ` +
          `gevonden: ${persons.length} personen, ${victims} slachtoffer(s) en ${suspects} verdachte(n)`,
      ),
    );
  }

  persons.forEach((person, index) => {
    const reasons: string[] = [];
    if (!GENDERS.includes(person.gender)) {
      reasons.push(`gender ${JSON.stringify(person.gender)} is niet een van: ${GENDERS.join(", ")}`);
    }
    if (!ROLES.includes(person.role)) {
      reasons.push(`role ${JSON.stringify(person.role)} is niet een van: ${ROLES.join(", ")}`);
    }
    if (reasons.length > 0) {
      errors.push(structError("R-PERS-2", `persons[${index}] (${person.name}): ${reasons.join("; ")}`));
    }
  });
  for (const name of duplicates(persons.map((person) => person.name))) {
    errors.push(structError("R-PERS-2", `de persoonsnaam ${JSON.stringify(name)} komt meer dan één keer voor`));
  }
  return errors;
}

/** R-NAME-1: één fout per kamer of persoon met een ongeldige naam, eerst de kamers. */
function nameErrors(puzzle: Puzzle): ValidationError[] {
  const names = [
    ...puzzle.rooms.map((room, index) => ({ path: `rooms[${index}]`, name: room.name })),
    ...puzzle.persons.map((person, index) => ({ path: `persons[${index}]`, name: person.name })),
  ];
  const errors: ValidationError[] = [];
  for (const { path, name } of names) {
    const problem = nameProblem(name);
    if (problem !== undefined) {
      errors.push(structError("R-NAME-1", `${path}: de naam ${JSON.stringify(name)} ${problem}`));
    }
  }
  return errors;
}

/**
 * R-NAME-1: wat er mis is met `name`, of `undefined` als de naam geldig is. Witruimte is
 * precies wat `String.prototype.trim` weghaalt (besluit V32). De melding noemt het teken
 * als codepunt, omdat een harde spatie of een BOM tussen de quotes niet te zien is.
 */
function nameProblem(name: string): string | undefined {
  if (name === "") {
    return "is leeg";
  }
  const problems: string[] = [];
  if (name.trimStart() !== name) {
    problems.push(`begint met witruimte (${codePointLabel(name.charCodeAt(0))})`);
  }
  if (name.trimEnd() !== name) {
    problems.push(`eindigt met witruimte (${codePointLabel(name.charCodeAt(name.length - 1))})`);
  }
  return problems.length > 0 ? problems.join(" en ") : undefined;
}

/** Een teken als codepunt, bijvoorbeeld `U+00A0`. */
function codePointLabel(code: number): string {
  return `U+${code.toString(16).toUpperCase().padStart(4, "0")}`;
}

/** Een cel als tekst, bijvoorbeeld `[5,0]`. Dient ook als sleutel. */
function show(cell: Cell): string {
  return JSON.stringify(cell);
}

/** De waarden die meer dan één keer voorkomen, elk één keer. De vergelijking is hoofdlettergevoelig. */
function duplicates(values: string[]): string[] {
  const seen = new Set<string>();
  const repeated = new Set<string>();
  for (const value of values) {
    (seen.has(value) ? repeated : seen).add(value);
  }
  return [...repeated];
}

/** Is elke cel vanuit de eerste te bereiken via buurcellen boven, onder, links en rechts? */
function isOrthogonallyConnected(cells: Cell[]): boolean {
  const first = cells[0];
  if (first === undefined) {
    return true;
  }
  const unreached = new Set(cells.map(show));
  unreached.delete(show(first));
  const frontier: Cell[] = [first];
  for (let current = frontier.pop(); current !== undefined; current = frontier.pop()) {
    const [r, c] = current;
    const neighbours: Cell[] = [
      [r - 1, c],
      [r + 1, c],
      [r, c - 1],
      [r, c + 1],
    ];
    for (const neighbour of neighbours) {
      if (unreached.delete(show(neighbour))) {
        frontier.push(neighbour);
      }
    }
  }
  return unreached.size === 0;
}
