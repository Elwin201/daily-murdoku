import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { parsePuzzle, type Cell, type Puzzle } from "../model/puzzle.js";
import { parseSolution, solutionFormatErrors } from "../model/solution.js";
import { MESSAGE_NOT_SOLVED, checkPlacement, isRoomMessage } from "./check-placement.js";
import { ClueSentenceError } from "./clue-sentence.js";

/*
 * De controle van een plaatsing (spec UI-CHECK, G-4, besluit V38): een pure functie die alleen
 * de puzzel en de plaatsing van de speler krijgt, en geen oplossing. De tests lezen de
 * oplossing van een golden fixture alleen in om te weten welke plaatsing de speler moet maken.
 */

/** `tsc` kopieert geen JSON naar dist/, dus het pad loopt vanuit dist/ui/ terug naar src/. */
function goldenFile(name: string): string {
  return readFileSync(new URL(`../../src/fixtures/golden/${name}`, import.meta.url), "utf8");
}

function golden(name: string): Puzzle {
  const parsed = parsePuzzle(goldenFile(`${name}.puzzle.json`));
  assert.ok(parsed.ok);
  return parsed.value;
}

/** De plaatsing van de speler die gelijk is aan de oplossing van de fixture. */
function solvedPlacements(name: string): Map<string, Cell> {
  const parsed = parseSolution(goldenFile(`${name}.solution.json`));
  assert.ok(parsed.ok);
  return new Map(Object.entries(parsed.value.placements));
}

/** De plaatsing "alternativeSolution" van feest-6x6: een andere plaatsing die zonder de nodige clue ook zou kloppen. */
function feestAlternative(): Map<string, Cell> {
  const { alternativeSolution } = JSON.parse(goldenFile("feest-6x6.golden.json")) as { alternativeSolution: unknown };
  assert.deepEqual(solutionFormatErrors(alternativeSolution), []);
  return new Map(Object.entries((alternativeSolution as { placements: Record<string, Cell> }).placements));
}

const SOLVED: ReadonlyArray<[fixture: string, message: string]> = [
  ["feest-6x6", "Opgelost. Joost stond als enige met Eva in de Balzaal: Joost is de moordenaar."],
  ["landhuis-6x6", "Opgelost. Lucas stond als enige met Lotte in de Bibliotheek: Lucas is de moordenaar."],
  ["tuinhuis-4x4", "Opgelost. Bram stond als enige met Emma in de Serre: Bram is de moordenaar."],
  ["atelier-6x6", "Opgelost. Anna stond als enige met Victor in de Slaapkamer: Anna is de moordenaar."],
  ["villa-6x6", "Opgelost. Noor stond als enige met Anna in de Balzaal: Noor is de moordenaar."],
];

for (const [fixture, message] of SOLVED) {
  test(`UI-CHECK: de plaatsing van de oplossing van ${fixture} is opgelost en noemt moordenaar, slachtoffer en kamer: "${message}" (R-KILL-1, R-KILL-2, T-4)`, () => {
    assert.deepEqual(checkPlacement(golden(fixture), solvedPlacements(fixture)), { solved: true, message });
  });
}

const INCOMPLETE: ReadonlyArray<[fixture: string, message: string]> = [
  ["feest-6x6", "Plaats eerst alle zes personen."],
  ["tuinhuis-4x4", "Plaats eerst alle vier personen."],
];

for (const [fixture, message] of INCOMPLETE) {
  test(`UI-CHECK: staat in ${fixture} één persoon niet op het bord, wie ook, dan is de melding "${message}" (T-7)`, () => {
    const puzzle = golden(fixture);
    for (const { name } of puzzle.persons) {
      const placements = solvedPlacements(fixture);
      placements.delete(name);
      assert.deepEqual(checkPlacement(puzzle, placements), { solved: false, message }, `zonder ${name}`);
    }
  });
}

test('UI-CHECK: een leeg bord is niet volledig: "Plaats eerst alle zes personen."', () => {
  assert.deepEqual(checkPlacement(golden("feest-6x6"), new Map()), { solved: false, message: "Plaats eerst alle zes personen." });
});

test('UI-CHECK: de alternatieve oplossing van feest-6x6 voldoet aan R-PLACE en R-KILL maar niet aan alle clues: "Dat klopt nog niet. Loop de clues nog eens na." (G-4)', () => {
  assert.equal(MESSAGE_NOT_SOLVED, "Dat klopt nog niet. Loop de clues nog eens na.");
  assert.deepEqual(checkPlacement(golden("feest-6x6"), feestAlternative()), { solved: false, message: MESSAGE_NOT_SOLVED });
});

test("UI-CHECK: twee personen in één rij is fout: de oplossing van feest-6x6 met Koen op [1, 5] in plaats van [0, 3] (R-PLACE-1)", () => {
  const placements = solvedPlacements("feest-6x6");
  assert.deepEqual(placements.get("Koen"), [0, 3]);
  placements.set("Koen", [1, 5]);
  assert.deepEqual(checkPlacement(golden("feest-6x6"), placements), { solved: false, message: MESSAGE_NOT_SOLVED });
});

test("UI-CHECK: twee personen in één kolom is fout: de oplossing van tuinhuis-4x4 met Thijs op [0, 0] in plaats van [0, 1] (R-PLACE-2)", () => {
  const placements = solvedPlacements("tuinhuis-4x4");
  assert.deepEqual(placements.get("Thijs"), [0, 1]);
  placements.set("Thijs", [0, 0]);
  assert.deepEqual(checkPlacement(golden("tuinhuis-4x4"), placements), { solved: false, message: MESSAGE_NOT_SOLVED });
});

/** tuinhuis-4x4 zonder de clues van de verdachten: alleen R-PLACE en de moordregel tellen nog. */
function tuinhuisWithoutSuspectClues(): Puzzle {
  const puzzle = golden("tuinhuis-4x4");
  return { ...puzzle, persons: puzzle.persons.map((person) => (person.role === "victim" ? person : { ...person, clues: [] })) };
}

test("UI-CHECK: klopt de moordregel niet, dan geeft de controle de kamermelding: het slachtoffer staat alleen, of met twee anderen in de kamer (R-KILL-1, besluit V91)", () => {
  const puzzle = tuinhuisWithoutSuspectClues();
  const alone = new Map<string, Cell>([["Emma", [0, 0]], ["Thijs", [1, 1]], ["Noor", [2, 3]], ["Bram", [3, 2]]]);
  const withTwo = new Map<string, Cell>([["Thijs", [0, 0]], ["Emma", [1, 2]], ["Bram", [2, 3]], ["Noor", [3, 1]]]);
  assert.deepEqual(checkPlacement(puzzle, alone), {
    solved: false,
    message: "Dat klopt nog niet. Emma staat alleen in een kamer. Er moet precies één verdachte bij staan.",
  });
  assert.deepEqual(checkPlacement(puzzle, withTwo), {
    solved: false,
    message: "Dat klopt nog niet. In de kamer van Emma staan drie mensen: Emma, Bram en Noor. Het moeten er precies twee zijn.",
  });
});

// --- De kamermelding (besluit V91) ----------------------------------------------------------------

/** Plaatsing P uit story #203: voldoet aan R-PLACE, met drie personen in de Balzaal, de kamer van Anna. */
const VILLA_THREE: ReadonlyArray<[string, Cell]> = [["Anna", [4, 1]], ["Noor", [2, 2]], ["Sem", [0, 0]], ["Lars", [1, 4]], ["Esther", [3, 5]], ["Thijs", [5, 3]]];
const VILLA_THREE_MESSAGE = "Dat klopt nog niet. In de kamer van Anna staan drie mensen: Anna, Noor en Sem. Het moeten er precies twee zijn.";
/** landhuis-6x6 met Lotte, het slachtoffer, alleen in haar kamer. */
const LANDHUIS_ALONE: ReadonlyArray<[string, Cell]> = [["Lotte", [5, 0]], ["Lucas", [2, 1]], ["Sophie", [1, 2]], ["Julia", [3, 3]], ["Pieter", [4, 4]], ["Henk", [0, 5]]];
const LANDHUIS_ALONE_MESSAGE = "Dat klopt nog niet. Lotte staat alleen in een kamer. Er moet precies één verdachte bij staan.";

test(`UI-CHECK: drie personen in de kamer van het slachtoffer: "${VILLA_THREE_MESSAGE}" (R-KILL-1, T-7)`, () => {
  assert.deepEqual(checkPlacement(golden("villa-6x6"), new Map(VILLA_THREE)), { solved: false, message: VILLA_THREE_MESSAGE });
});

test(`UI-CHECK: het slachtoffer staat alleen: "${LANDHUIS_ALONE_MESSAGE}" (R-KILL-1)`, () => {
  assert.deepEqual(checkPlacement(golden("landhuis-6x6"), new Map(LANDHUIS_ALONE)), { solved: false, message: LANDHUIS_ALONE_MESSAGE });
});

test("UI-CHECK: de kamermelding noemt eerst het slachtoffer en dan de verdachten in de volgorde van `persons`, niet in de volgorde van plaatsen", () => {
  const puzzle = golden("villa-6x6");
  // Het slachtoffer achteraan en Sem vóór Noor in `persons`; de plaatsingen blijven in de volgorde van P.
  const persons = [...puzzle.persons].reverse();
  assert.equal(persons.at(-1)?.role, "victim");
  assert.equal(
    checkPlacement({ ...puzzle, persons }, new Map(VILLA_THREE)).message,
    "Dat klopt nog niet. In de kamer van Anna staan drie mensen: Anna, Sem en Noor. Het moeten er precies twee zijn.",
  );
});

test("UI-CHECK: bij vier of meer personen staat er een komma tussen de namen en \"en\" voor de laatste, met het telwoord van T-7", () => {
  const puzzle = golden("villa-6x6");
  // Alle cellen horen bij de Balzaal, behalve de onderste rij: vijf personen bij elkaar, Thijs apart.
  const roomGrid = puzzle.roomGrid.map((row, r) => row.map(() => (r === 5 ? "biljartkamer" : "balzaal")));
  assert.equal(
    checkPlacement({ ...puzzle, roomGrid }, new Map(VILLA_THREE)).message,
    "Dat klopt nog niet. In de kamer van Anna staan vijf mensen: Anna, Esther, Lars, Noor en Sem. Het moeten er precies twee zijn.",
  );
});

test("UI-CHECK: een dubbele rij of kolom gaat voor de kamermelding: plaatsing P met één persoon in de rij en kolom, de rij of de kolom van een ander (R-PLACE-1, R-PLACE-2)", () => {
  const moved: ReadonlyArray<[string, Cell]> = [["Thijs", [4, 2]], ["Thijs", [4, 3]], ["Thijs", [5, 2]]];
  for (const [name, cell] of moved) {
    const placements = new Map(VILLA_THREE).set(name, cell);
    assert.deepEqual(checkPlacement(golden("villa-6x6"), placements), { solved: false, message: MESSAGE_NOT_SOLVED }, `${name} op [${cell}]`);
  }
});

test("UI-CHECK: een persoon op een blokkerend object gaat voor de kamermelding (R-PLACE-4)", () => {
  const puzzle = golden("landhuis-6x6");
  const [row, col] = [3, 3];
  const objects = [...puzzle.objects.filter((object) => !object.cells.some(([r, c]) => r === row && c === col)), { type: "plant" as const, cells: [[row, col] as Cell] }];
  assert.deepEqual(checkPlacement({ ...puzzle, objects }, new Map(LANDHUIS_ALONE)), { solved: false, message: MESSAGE_NOT_SOLVED });
});

test("UI-CHECK: de kamermelding noemt de kamer niet en heeft dus geen lidwoord nodig: ook bij een kamer buiten de kamerlijst (T-4)", () => {
  const puzzle = golden("villa-6x6");
  const rooms = puzzle.rooms.map((room) => ({ ...room, name: `Zaal ${room.id}` }));
  assert.equal(checkPlacement({ ...puzzle, rooms }, new Map(VILLA_THREE)).message, VILLA_THREE_MESSAGE);
});

test("UI-MESSAGE: isRoomMessage herkent beide vormen van de kamermelding, en geen andere melding (besluit V91)", () => {
  assert.equal(isRoomMessage(VILLA_THREE_MESSAGE), true);
  assert.equal(isRoomMessage(LANDHUIS_ALONE_MESSAGE), true);
  const others = [null, MESSAGE_NOT_SOLVED, "Plaats eerst alle zes personen.", "Op dit object kan niemand staan.", "Er is geen nieuwe hint.", "Hint: er staat iemand op een verkeerd vak.", ...SOLVED.map(([, message]) => message)];
  for (const message of others) assert.equal(isRoomMessage(message), false, String(message));
});

test("UI-CHECK: de moordenaar en de kamer komen uit de plaatsing, niet uit een oplossing: met Noor naast Emma is Noor de moordenaar (R-KILL-2)", () => {
  const placements = new Map<string, Cell>([["Thijs", [0, 1]], ["Emma", [1, 2]], ["Noor", [2, 3]], ["Bram", [3, 0]]]);
  assert.deepEqual(checkPlacement(tuinhuisWithoutSuspectClues(), placements), {
    solved: true,
    message: "Opgelost. Noor stond als enige met Emma in de Serre: Noor is de moordenaar.",
  });
});

test("UI-CHECK: een onware globale clue maakt de plaatsing fout", () => {
  const puzzle = golden("tuinhuis-4x4");
  const room = puzzle.rooms[0]?.id ?? "";
  // "Niemand was in <kamer>" en "Er was iemand in <kamer>": precies één van de twee is waar.
  const results = [false, true].map((negated) =>
    checkPlacement({ ...puzzle, globalClues: [...puzzle.globalClues, { type: "G-EMPTY-ROOM", room, negated }] }, solvedPlacements("tuinhuis-4x4")),
  );
  assert.deepEqual(results.map((result) => result.solved).sort(), [false, true]);
  assert.equal(results.find((result) => !result.solved)?.message, MESSAGE_NOT_SOLVED);
});

test("UI-CHECK: een persoon op een cel met een blokkerend object is fout (R-PLACE-4)", () => {
  // feest-6x6: [2, 4] is een plant. Tess staat in de oplossing op [2, 5].
  const placements = solvedPlacements("feest-6x6");
  placements.set("Tess", [2, 4]);
  assert.deepEqual(checkPlacement(golden("feest-6x6"), placements), { solved: false, message: MESSAGE_NOT_SOLVED });
});

test("G-4: checkPlacement krijgt alleen de puzzel en de plaatsing, geen oplossing (besluit V38)", () => {
  assert.equal(checkPlacement.length, 2);
  // De bron van de controle leest de oplossing van de pagina niet en kent "Toon oplossing" niet.
  const source = readFileSync(new URL("../../src/ui/check-placement.ts", import.meta.url), "utf8");
  for (const forbidden of ["parseSolution", "showSolution", "solution-data"]) {
    assert.ok(!source.includes(forbidden), forbidden);
  }
});

test("T-4: staat de kamer van het slachtoffer niet in de kamerlijst, dan is er geen melding \"Opgelost\": de controle faalt met regel-ID T-4", () => {
  const puzzle = golden("tuinhuis-4x4");
  const renamed: Puzzle = { ...puzzle, rooms: puzzle.rooms.map((room) => (room.name === "Serre" ? { ...room, name: "Schuur" } : room)) };
  assert.throws(
    () => checkPlacement(renamed, solvedPlacements("tuinhuis-4x4")),
    (error: unknown) => error instanceof ClueSentenceError && error.ruleId === "T-4",
  );
});

test("ALG: checkPlacement wijzigt de puzzel en de plaatsing niet", () => {
  const puzzle = golden("feest-6x6");
  const placements = solvedPlacements("feest-6x6");
  const puzzleBefore = structuredClone(puzzle);
  const placementsBefore = structuredClone(placements);
  checkPlacement(puzzle, placements);
  checkPlacement(puzzle, feestAlternative());
  assert.deepEqual(puzzle, puzzleBefore);
  assert.deepEqual(placements, placementsBefore);
});

test("ALG: een plaatsing met een naam die geen persoon van de puzzel is, is nooit opgelost", () => {
  const placements = solvedPlacements("tuinhuis-4x4");
  placements.set("Niemand", [3, 3]);
  assert.deepEqual(checkPlacement(golden("tuinhuis-4x4"), placements), { solved: false, message: MESSAGE_NOT_SOLVED });
});
