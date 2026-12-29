import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { isObjectType, isOccupiable } from "../model/catalog.js";
import { parsePuzzle, type Cell, type Puzzle } from "../model/puzzle.js";
import { parseSolution } from "../model/solution.js";
import { MESSAGE_NOT_SOLVED, checkPlacement, isRoomMessage } from "./check-placement.js";

/*
 * Aanvulling op check-placement.test.ts voor de kamermelding van "Controleer oplossing" (spec
 * UI-CHECK, besluit V91; story #203): de volgorde van de namen als het slachtoffer niet eerst in
 * `persons` staat, vier en zes mensen, de voorrang van "Plaats eerst", de melding verklapt niets, en
 * een onafhankelijke oracle die voor willekeurige plaatsingen (vaste seed) elke golden fixture
 * naloopt. De verwachte teksten staan hier letterlijk, afgeleid uit de spec en uit de fixtures.
 */

function goldenFile(name: string): string {
  return readFileSync(new URL(`../../src/fixtures/golden/${name}`, import.meta.url), "utf8");
}

function golden(name: string): Puzzle {
  const parsed = parsePuzzle(goldenFile(`${name}.puzzle.json`));
  assert.ok(parsed.ok);
  return parsed.value;
}

function solutionOf(name: string): Map<string, Cell> {
  const parsed = parseSolution(goldenFile(`${name}.solution.json`));
  assert.ok(parsed.ok);
  return new Map(Object.entries(parsed.value.placements));
}

const THREE: ReadonlyArray<[string, Cell]> = [["Anna", [4, 1]], ["Noor", [2, 2]], ["Sem", [0, 0]], ["Lars", [1, 4]], ["Esther", [3, 5]], ["Thijs", [5, 3]]];

// --- De volgorde van de namen -----------------------------------------------------------------------

test("UI-CHECK: staat het slachtoffer achteraan in `persons`, dan noemt de kamermelding het toch eerst, daarna de verdachten in de volgorde van `persons` (atelier-6x6, R-KILL-1)", () => {
  const puzzle = golden("atelier-6x6");
  assert.equal(puzzle.persons.at(-1)?.name, "Victor");
  // De oplossing met Victor en Maud omgewisseld: Victor, Karin en Bas staan samen in de Kelder.
  const placements = solutionOf("atelier-6x6").set("Victor", [3, 5]).set("Maud", [2, 0]);
  assert.deepEqual(checkPlacement(puzzle, placements), {
    solved: false,
    message: "Dat klopt nog niet. In de kamer van Victor staan drie mensen: Victor, Bas en Karin. Het moeten er precies twee zijn.",
  });
});

test("UI-CHECK: staat het slachtoffer achteraan in `persons` en staat hij alleen, dan noemt de melding hem (atelier-6x6, R-KILL-1)", () => {
  // De oplossing met Victor en Daan omgewisseld: Victor staat alleen in het Atelier.
  const placements = solutionOf("atelier-6x6").set("Victor", [0, 4]).set("Daan", [2, 0]);
  assert.deepEqual(checkPlacement(golden("atelier-6x6"), placements), {
    solved: false,
    message: "Dat klopt nog niet. Victor staat alleen in een kamer. Er moet precies één verdachte bij staan.",
  });
});

test("UI-CHECK: de volgorde van de namen is die van `persons`, niet die van de plaatsingen, het alfabet of de cellen (villa-6x6, vaste volgorden)", () => {
  const puzzle = golden("villa-6x6");
  // Noor [2,2] en Sem [0,0]: in `persons` staat Noor voor Sem, op rij staat Sem voor Noor.
  const orders: ReadonlyArray<ReadonlyArray<string>> = [
    ["Anna", "Noor", "Sem", "Lars", "Esther", "Thijs"],
    ["Thijs", "Sem", "Noor", "Lars", "Esther", "Anna"],
    ["Sem", "Noor", "Anna", "Thijs", "Lars", "Esther"],
  ];
  for (const order of orders) {
    const placements = new Map(order.map((name) => [name, THREE.find(([other]) => other === name)?.[1] ?? [0, 0]] as [string, Cell]));
    assert.equal(
      checkPlacement(puzzle, placements).message,
      "Dat klopt nog niet. In de kamer van Anna staan drie mensen: Anna, Noor en Sem. Het moeten er precies twee zijn.",
      order.join(", "),
    );
  }
});

// --- Vier en zes mensen (T-7) -----------------------------------------------------------------------

test("UI-CHECK: vier personen in de kamer van het slachtoffer: \"vier mensen: Eva, Joost, Koen en Ruben\" (feest-6x6, T-7)", () => {
  const placements = new Map<string, Cell>([["Eva", [2, 0]], ["Joost", [3, 1]], ["Ruben", [4, 2]], ["Koen", [5, 3]], ["Femke", [0, 4]], ["Tess", [1, 5]]]);
  assert.deepEqual(checkPlacement(golden("feest-6x6"), placements), {
    solved: false,
    message: "Dat klopt nog niet. In de kamer van Eva staan vier mensen: Eva, Joost, Koen en Ruben. Het moeten er precies twee zijn.",
  });
});

test("UI-CHECK: iedereen in één kamer: \"zes mensen\" met een komma tussen alle namen en \"en\" voor de laatste (T-7)", () => {
  const puzzle = golden("villa-6x6");
  const roomGrid = puzzle.roomGrid.map((row) => row.map(() => "balzaal"));
  assert.equal(
    checkPlacement({ ...puzzle, roomGrid }, new Map(THREE)).message,
    "Dat klopt nog niet. In de kamer van Anna staan zes mensen: Anna, Esther, Lars, Noor, Sem en Thijs. Het moeten er precies twee zijn.",
  );
});

test("R-GRID-2: tuinhuis-4x4: iedereen in één kamer is \"vier mensen\", en het raster is niet 6 (T-7)", () => {
  const puzzle = golden("tuinhuis-4x4");
  const roomGrid = puzzle.roomGrid.map((row) => row.map(() => "serre"));
  const placements = new Map<string, Cell>([["Emma", [3, 1]], ["Bram", [1, 2]], ["Noor", [2, 3]], ["Thijs", [0, 0]]]);
  assert.equal(
    checkPlacement({ ...puzzle, roomGrid }, placements).message,
    "Dat klopt nog niet. In de kamer van Emma staan vier mensen: Emma, Bram, Noor en Thijs. Het moeten er precies twee zijn.",
  );
});

// --- Voorrang ---------------------------------------------------------------------------------------

test("UI-CHECK: staat er niet iedereen op het bord, dan gaat \"Plaats eerst alle zes personen.\" voor de kamermelding: vijf geplaatst met drie in de kamer van het slachtoffer, en alleen het slachtoffer ontbreekt", () => {
  const puzzle = golden("villa-6x6");
  const withoutThijs = new Map(THREE);
  withoutThijs.delete("Thijs");
  assert.deepEqual(checkPlacement(puzzle, withoutThijs), { solved: false, message: "Plaats eerst alle zes personen." });

  // Zonder Anna staan er geen drie in haar kamer, maar de melding is dezelfde.
  const withoutAnna = new Map(THREE);
  withoutAnna.delete("Anna");
  assert.deepEqual(checkPlacement(puzzle, withoutAnna), { solved: false, message: "Plaats eerst alle zes personen." });
});

test("UI-CHECK: een onware clue verandert de kamermelding niet: de kamermelding gaat voor \"Loop de clues nog eens na.\" (villa-6x6)", () => {
  const puzzle = golden("villa-6x6");
  // Met de clues weggehaald is de melding gelijk, dus de kamermelding komt niet uit de clues.
  const noClues = { ...puzzle, persons: puzzle.persons.map((person) => (person.role === "victim" ? person : { ...person, clues: [] })), globalClues: [] };
  assert.equal(checkPlacement(noClues, new Map(THREE)).message, checkPlacement(puzzle, new Map(THREE)).message);
  assert.notEqual(checkPlacement(puzzle, new Map(THREE)).message, MESSAGE_NOT_SOLVED);
});

test("UI-CHECK: precies twee in de kamer van het slachtoffer, maar een clue klopt niet: \"Loop de clues nog eens na.\", geen kamermelding (G-4)", () => {
  // villa-6x6: de alternatieve plaatsing van de fixture heeft Anna met alleen Esther in de Eetkamer.
  const { alternativeSolution } = JSON.parse(goldenFile("villa-6x6.golden.json")) as { alternativeSolution?: { placements: Record<string, Cell> } };
  assert.ok(alternativeSolution !== undefined);
  const result = checkPlacement(golden("villa-6x6"), new Map(Object.entries(alternativeSolution.placements)));
  assert.deepEqual(result, { solved: false, message: MESSAGE_NOT_SOLVED });
});

// --- De melding verklapt niets (V-CLUE-NO-REVEAL) --------------------------------------------------

test("V-CLUE-NO-REVEAL: de kamermelding noemt alleen de personen in de kamer van het slachtoffer, en zegt niets over rijen, kolommen, clues of de moordenaar", () => {
  const villa = checkPlacement(golden("villa-6x6"), new Map(THREE)).message;
  assert.ok(isRoomMessage(villa));
  for (const name of ["Esther", "Lars", "Thijs"]) assert.ok(!villa.includes(name), name);
  const alone = checkPlacement(golden("landhuis-6x6"), new Map<string, Cell>([["Lotte", [5, 0]], ["Lucas", [2, 1]], ["Sophie", [1, 2]], ["Julia", [3, 3]], ["Pieter", [4, 4]], ["Henk", [0, 5]]])).message;
  for (const name of ["Lucas", "Sophie", "Julia", "Pieter", "Henk"]) assert.ok(!alone.includes(name), name);
  for (const message of [villa, alone]) assert.doesNotMatch(message, /clue|rij|kolom|moordenaar|fout|verkeerd/i);
});

test("ALG: de kamermelding hangt alleen af van wie er in de kamer van het slachtoffer staat: de andere personen onderling verwisselen verandert haar niet", () => {
  const puzzle = golden("villa-6x6");
  const swapped = new Map(THREE);
  swapped.set("Lars", [3, 5]).set("Esther", [1, 4]);
  assert.equal(checkPlacement(puzzle, swapped).message, checkPlacement(puzzle, new Map(THREE)).message);
});

test("ALG: checkPlacement wijzigt zijn puzzel en plaatsing niet, ook niet bij de kamermelding", () => {
  const puzzle = golden("villa-6x6");
  const frozen = JSON.parse(JSON.stringify(puzzle)) as Puzzle;
  const placements = new Map(THREE);
  const before = JSON.stringify([...placements]);
  const first = checkPlacement(frozen, placements);
  assert.equal(JSON.stringify(frozen), JSON.stringify(puzzle));
  assert.equal(JSON.stringify([...placements]), before);
  assert.deepEqual(checkPlacement(frozen, placements), first);
});

// --- Een onafhankelijke oracle ---------------------------------------------------------------------

/** Vaste seed (mulberry32): elke falende plaatsing is te herhalen. */
function random(seed: number): () => number {
  let a = seed;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const WORDS = ["nul", "één", "twee", "drie", "vier", "vijf", "zes"];

function list(names: readonly string[]): string {
  return `${names.slice(0, -1).join(", ")} en ${names.at(-1)}`;
}

for (const fixture of ["feest-6x6", "landhuis-6x6", "tuinhuis-4x4", "atelier-6x6", "villa-6x6"]) {
  test(`UI-CHECK: ${fixture}: voor 1500 willekeurige plaatsingen (vaste seed, ook onvolledig, met dubbele rijen of kolommen en op blokkerende objecten) volgt de melding de telling uit een eigen oracle`, () => {
    const puzzle = golden(fixture);
    const solution = solutionOf(fixture);
    const size = puzzle.size;
    const next = random(203 + size);
    const pick = (n: number): number => Math.floor(next() * n);
    const blocked = new Set(puzzle.objects.filter((object) => isObjectType(object.type) && !isOccupiable(object.type)).flatMap((object) => object.cells.map(([r, c]) => `${r},${c}`)));
    const victim = puzzle.persons.find((person) => person.role === "victim")?.name ?? "";
    const kinds = new Set<string>();

    for (let i = 0; i < 1500; i++) {
      // Een derde van de plaatsingen heeft één persoon per rij en kolom, de rest is willekeurig.
      const placements = new Map<string, Cell>();
      const columns = [...Array(size).keys()].sort(() => next() - 0.5);
      const people = [...puzzle.persons].sort(() => next() - 0.5);
      people.forEach((person, row) => {
        placements.set(person.name, i % 3 === 0 ? [row, columns[row] ?? 0] : [pick(size), pick(size)]);
      });
      if (i % 5 === 0) placements.delete(puzzle.persons[pick(size)]?.name ?? "");

      const cells = [...placements.values()];
      const roomOf = (name: string): string | undefined => {
        const at = placements.get(name);
        return at === undefined ? undefined : puzzle.roomGrid[at[0]]?.[at[1]];
      };
      const result = checkPlacement(puzzle, placements);

      let expected: (message: string) => boolean;
      let kind: string;
      const distinct = (pick: (cell: Cell) => number): boolean => new Set(cells.map(pick)).size === cells.length;
      const placeOk = distinct(([r]) => r) && distinct(([, c]) => c) && !cells.some(([r, c]) => blocked.has(`${r},${c}`));
      const inRoom = puzzle.persons.filter(({ name, role }) => role === "suspect" && roomOf(name) === roomOf(victim)).map(({ name }) => name);
      if (placements.size < size) {
        kind = "onvolledig";
        expected = (message) => message === `Plaats eerst alle ${WORDS[size]} personen.`;
      } else if (!placeOk) {
        kind = "R-PLACE";
        expected = (message) => message === MESSAGE_NOT_SOLVED;
      } else if (inRoom.length === 0) {
        kind = "alleen";
        expected = (message) => message === `Dat klopt nog niet. ${victim} staat alleen in een kamer. Er moet precies één verdachte bij staan.`;
      } else if (inRoom.length >= 2) {
        kind = "te veel";
        expected = (message) => message === `Dat klopt nog niet. In de kamer van ${victim} staan ${WORDS[inRoom.length + 1]} mensen: ${list([victim, ...inRoom])}. Het moeten er precies twee zijn.`;
      } else {
        kind = "twee";
        const isSolution = [...placements].every(([name, at]) => solution.get(name)?.[0] === at[0] && solution.get(name)?.[1] === at[1]);
        expected = (message) => (isSolution ? message.startsWith("Opgelost. ") : message === MESSAGE_NOT_SOLVED);
      }
      kinds.add(kind);
      assert.ok(expected(result.message), `${kind}: ${JSON.stringify([...placements])} gaf "${result.message}"`);
      assert.equal(result.solved, kind === "twee" && result.message.startsWith("Opgelost. "));
    }
    // De steekproef raakt de belangrijkste takken (anders bewijst hij niets).
    assert.ok(kinds.has("onvolledig") && kinds.has("R-PLACE") && kinds.has("twee"), [...kinds].join(", "));
    assert.ok(kinds.has("alleen") || kinds.has("te veel"), [...kinds].join(", "));
  });
}
