import { test } from "node:test";
import assert from "node:assert/strict";
import { holdsKillRule, killer } from "../clues/holds.js";
import { isOccupiable } from "../model/catalog.js";
import { PERSON_NAMES, ROOM_NAMES } from "../model/names.js";
import { parsePuzzle, puzzleFormatErrors, serializePuzzle } from "../model/puzzle.js";
import { parseSolution, serializeSolution, validateSolution } from "../model/solution.js";
import { validatePuzzle } from "../model/validate-puzzle.js";
import { publicationErrors } from "../verifier/publication.js";
import { generateBoard, type GeneratedBoard } from "./generate-board.js";

/*
 * Story 6a: generateBoard(seed) maakt uit een seed een plattegrond, N personen en een
 * verborgen oplossing. Het bord heeft nog geen clues van verdachten; die kiest een latere
 * stap bij de oplossing. De validatie van het gedeelde formaat (src/model/), de
 * clue-predicaten (src/clues/) en de publicatiepoort van de verifier dienen hier als orakel:
 * de generator gebruikt ze zelf niet om zijn bord te maken.
 */

const SEEDS = Array.from({ length: 50 }, (_, index) => `6a:${index + 1}`);
const BOARDS: ReadonlyArray<GeneratedBoard & { seed: string }> = SEEDS.map((seed) => ({ seed, ...generateBoard(seed) }));

/**
 * Het eerste scenario van de story: het bord heeft de vorm van het formaat en is structureel
 * geldig op de ontbrekende clues na. validatePuzzle meldt precies één fout per verdachte,
 * R-CLUE-0 onder V-CLUE-PER-PERSON, in de volgorde van `persons`, en verder niets.
 */
function assertValidExceptClues({ puzzle }: GeneratedBoard, label: string): void {
  assert.deepEqual(puzzleFormatErrors(puzzle), [], label);

  const suspects = puzzle.persons.flatMap((person, index) => (person.role === "suspect" ? [{ person, index }] : []));
  assert.equal(suspects.length, puzzle.size - 1, label);
  const errors = validatePuzzle(puzzle);
  assert.deepEqual(
    errors.map(({ rule, requirement }) => ({ rule, requirement })),
    suspects.map(() => ({ rule: "R-CLUE-0", requirement: "V-CLUE-PER-PERSON" })),
    label,
  );
  suspects.forEach(({ person, index }, position) => {
    const { message } = errors[position]!;
    assert.ok(message.startsWith(`persons[${index}] (${person.name})`), `${label}: ${message}`);
  });
}

test("V-STRUCT: 50 borden komen door puzzleFormatErrors, en validatePuzzle meldt alleen R-CLUE-0 (V-CLUE-PER-PERSON), één keer per verdachte", () => {
  for (const board of BOARDS) {
    assertValidExceptClues(board, board.seed);
  }
});

test("R-PERS-1: een bord heeft N personen: één slachtoffer en N − 1 verdachten", () => {
  for (const { puzzle, seed } of BOARDS) {
    assert.equal(puzzle.persons.length, puzzle.size, seed);
    assert.equal(puzzle.persons.filter((person) => person.role === "victim").length, 1, seed);
    assert.equal(puzzle.persons.filter((person) => person.role === "suspect").length, puzzle.size - 1, seed);
  }
});

test("R-CLUE-0: het slachtoffer heeft precies de moordregel R-KILL-1; de verdachten hebben nog geen clues en er zijn geen globale clues", () => {
  for (const { puzzle, seed } of BOARDS) {
    for (const person of puzzle.persons) {
      assert.deepEqual(person.clues, person.role === "victim" ? [{ type: "R-KILL-1" }] : [], `${seed}: ${person.name}`);
    }
    assert.deepEqual(puzzle.globalClues, [], seed);
  }
});

test("D-1: een bord heeft difficulty makkelijk", () => {
  for (const { puzzle, seed } of BOARDS) {
    assert.equal(puzzle.difficulty, "makkelijk", seed);
  }
});

test("R-NAME-2: 50 borden komen door de publicatiepoort: N = 6 (R-GRID-2), makkelijk (D-1) en namen uit de lijsten", () => {
  for (const { puzzle, seed } of BOARDS) {
    assert.deepEqual(publicationErrors(puzzle), [], seed);
  }
});

test("R-NAME-2: elke persoon heeft een naam uit de namenlijst met het geslacht van de lijst, elke kamer een naam uit de kamerlijst", () => {
  for (const { puzzle, seed } of BOARDS) {
    for (const person of puzzle.persons) {
      const listed = PERSON_NAMES.find((candidate) => candidate.name === person.name);
      assert.equal(listed?.gender, person.gender, `${seed}: ${person.name}`);
    }
    for (const room of puzzle.rooms) {
      assert.ok(
        ROOM_NAMES.some((listed) => listed.name === room.name),
        `${seed}: ${room.name}`,
      );
    }
  }
});

test("R-PLACE-1: de verborgen oplossing komt door validateSolution: R-PLACE-1 tot en met R-PLACE-4", () => {
  for (const { puzzle, solution, seed } of BOARDS) {
    assert.deepEqual(validateSolution(puzzle, solution), [], seed);
    assert.deepEqual(Object.keys(solution.placements).sort(), puzzle.persons.map((person) => person.name).sort(), seed);
  }
});

test("R-PLACE-4: geen persoon staat in de verborgen oplossing op een cel van een blokkerend object", () => {
  for (const { puzzle, solution, seed } of BOARDS) {
    const blocked = new Set(
      puzzle.objects.filter((object) => !isOccupiable(object.type)).flatMap((object) => object.cells.map(String)),
    );
    for (const [name, cell] of Object.entries(solution.placements)) {
      assert.ok(!blocked.has(String(cell)), `${seed}: ${name} staat op een blokkerend object`);
    }
  }
});

test("R-KILL-1: in de verborgen oplossing staat het slachtoffer met precies één ander in zijn kamer", () => {
  for (const { puzzle, solution, seed } of BOARDS) {
    assert.equal(holdsKillRule(puzzle, solution), true, seed);
  }
});

test("R-KILL-2: de moordenaar van de verborgen oplossing is een verdachte", () => {
  for (const { puzzle, solution, seed } of BOARDS) {
    const name = killer(puzzle, solution);
    const person = puzzle.persons.find((candidate) => candidate.name === name);
    assert.equal(person?.role, "suspect", `${seed}: moordenaar ${String(name)}`);
  }
});

test("G-1: dezelfde seed geeft bytegelijk hetzelfde bord en dezelfde oplossing", () => {
  const first = generateBoard("6a:7");
  // Andere aanroepen ertussen laten geen toestand achter.
  generateBoard("6a:8");
  generateBoard("6a:7", { size: 4 });
  const second = generateBoard("6a:7");
  assert.equal(serializePuzzle(second.puzzle), serializePuzzle(first.puzzle));
  assert.equal(serializeSolution(second.solution), serializeSolution(first.solution));
  assert.notEqual(second.puzzle, first.puzzle);

  for (const board of BOARDS) {
    const again = generateBoard(board.seed);
    assert.equal(serializePuzzle(again.puzzle), serializePuzzle(board.puzzle), board.seed);
    assert.equal(serializeSolution(again.solution), serializeSolution(board.solution), board.seed);
  }
});

test("G-4: bord en oplossing zijn serialiseerbaar: inlezen van de geserialiseerde tekst geeft hetzelfde terug", () => {
  for (const { puzzle, solution, seed } of BOARDS) {
    assert.deepEqual(parsePuzzle(serializePuzzle(puzzle)), { ok: true, value: puzzle }, seed);
    assert.deepEqual(parseSolution(serializeSolution(solution)), { ok: true, value: solution }, seed);
  }
});

test("ALG: de generator gebruikt geen toevalsbron of klok buiten de seed: Math.random en Date.now mogen een fout gooien", (t) => {
  const expected = serializePuzzle(generateBoard("6a:1").puzzle);
  const forbidden = (name: string) => () => {
    throw new Error(`${name} is aangeroepen`);
  };
  t.mock.method(Math, "random", forbidden("Math.random"));
  t.mock.method(Date, "now", forbidden("Date.now"));
  assert.throws(() => Math.random(), /Math\.random is aangeroepen/);
  assert.throws(() => Date.now(), /Date\.now is aangeroepen/);

  const board = generateBoard("6a:1");
  assert.equal(serializePuzzle(board.puzzle), expected);
});

test("ALG: de borden zijn gevarieerd: 50 seeds geven minstens 45 verschillende borden", () => {
  const distinct = new Set(BOARDS.map(({ puzzle }) => serializePuzzle(puzzle)));
  assert.ok(distinct.size >= 45, `${distinct.size} verschillende borden`);
  const layouts = new Set(BOARDS.map(({ puzzle }) => JSON.stringify(puzzle.roomGrid)));
  assert.ok(layouts.size >= 45, `${layouts.size} verschillende plattegronden`);
  const placements = new Set(BOARDS.map(({ puzzle, solution }) => puzzle.persons.map((person) => solution.placements[person.name]).join(";")));
  assert.ok(placements.size >= 45, `${placements.size} verschillende oplossingen`);
});

test("R-OBJ-3: in de 50 borden zit een object van twee of meer cellen", () => {
  const sizes = BOARDS.flatMap(({ puzzle }) => puzzle.objects.map((object) => object.cells.length));
  assert.ok(sizes.some((size) => size >= 2));
  assert.ok(sizes.some((size) => size === 1));
});

test("R-OBJ-CAT: in de 50 borden zitten blokkerende en bezetbare objecten", () => {
  const types = BOARDS.flatMap(({ puzzle }) => puzzle.objects.map((object) => object.type));
  assert.ok(types.some((type) => isOccupiable(type)));
  assert.ok(types.some((type) => !isOccupiable(type)));
  assert.ok(new Set(types).size >= 10, `${new Set(types).size} verschillende objecttypen`);
});

test("ALG: elke tekenreeks is een seed: de lege, een datumseed en een seed met emoji en trema", () => {
  const seeds = ["", "daily-murdoku:2026-12-15", "🔍 ü"];
  const boards = seeds.map((seed) => generateBoard(seed));
  boards.forEach((board, index) => {
    const label = JSON.stringify(seeds[index]);
    assertValidExceptClues(board, label);
    assert.deepEqual(publicationErrors(board.puzzle), [], label);
    assert.deepEqual(validateSolution(board.puzzle, board.solution), [], label);
    assert.equal(holdsKillRule(board.puzzle, board.solution), true, label);
  });
  assert.equal(new Set(boards.map(({ puzzle }) => serializePuzzle(puzzle))).size, seeds.length);
});

test("G-8: het slachtoffer staat als eerste in persons, daarna de verdachten op naam, op UTF-16-code-eenheden; de volgorde verraadt de oplossing niet", () => {
  for (const { puzzle, solution, seed } of BOARDS) {
    const [first, ...rest] = puzzle.persons;
    assert.equal(first!.role, "victim", seed);
    assert.ok(rest.every((person) => person.role === "suspect"), seed);
    const suspects = rest.map((person) => person.name);
    // Zonder vergelijkingsfunctie sorteert `sort` op code-eenheden, net als `<`.
    assert.deepEqual(suspects, [...suspects].sort(), seed);
    assert.deepEqual(Object.keys(solution.placements), puzzle.persons.map((person) => person.name), seed);
  }
  // Over de borden heen staat de moordenaar op elke plek tussen de verdachten.
  const killerIndexes = new Set(
    BOARDS.map(({ puzzle, solution }) => {
      const name = killer(puzzle, solution);
      return puzzle.persons.findIndex((person) => person.name === name);
    }),
  );
  assert.deepEqual([...killerIndexes].sort(), [1, 2, 3, 4, 5]);
});

test("ALG: over de borden heen staat het slachtoffer in de oplossing in elke rij", () => {
  const victimRows = new Set(
    BOARDS.map(({ puzzle, solution }) => {
      const victim = puzzle.persons.find((person) => person.role === "victim")!;
      return solution.placements[victim.name]![0];
    }),
  );
  assert.equal(victimRows.size, 6);
});

test("ALG: de kamers staan in de volgorde van hun eerste cel in leesvolgorde, en elk kamer-id komt voor in roomGrid", () => {
  for (const { puzzle, seed } of BOARDS) {
    const firstSeen = [...new Set(puzzle.roomGrid.flat())];
    assert.deepEqual(
      puzzle.rooms.map((room) => room.id),
      firstSeen,
      seed,
    );
  }
});
