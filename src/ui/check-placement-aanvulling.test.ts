import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { parsePuzzle, serializePuzzle, type Cell, type Puzzle } from "../model/puzzle.js";
import { parseSolution } from "../model/solution.js";
import { generate } from "../publish/generate.js";
import { MESSAGE_NOT_SOLVED, checkPlacement } from "./check-placement.js";
import { ClueSentenceError } from "./clue-sentence.js";

/*
 * Aanvulling op check-placement.test.ts: de controle van een plaatsing (spec UI-CHECK, G-4,
 * besluit V38) tegen álle golden fixtures en tegen uitputtende en met een vaste seed gekozen
 * plaatsingen. Een plaatsing is door V-UNIQUE precies dan "opgelost" als ze de oplossing is.
 */

const GOLDEN_DIR = "../../src/fixtures/golden/";

function goldenFile(name: string): string {
  return readFileSync(new URL(`${GOLDEN_DIR}${name}`, import.meta.url), "utf8");
}

const NAMES: readonly string[] = readdirSync(new URL(GOLDEN_DIR, import.meta.url))
  .filter((file) => file.endsWith(".puzzle.json"))
  .map((file) => file.slice(0, -".puzzle.json".length))
  .sort();

function golden(name: string): Puzzle {
  const parsed = parsePuzzle(goldenFile(`${name}.puzzle.json`));
  assert.ok(parsed.ok);
  return parsed.value;
}

function solutionOf(name: string): Map<string, Cell> {
  const parsed = parseSolution(goldenFile(`${name}.solution.json`));
  assert.ok(parsed.ok);
  return new Map(Object.entries(parsed.value.placements).map(([person, [r, c]]): [string, Cell] => [person, [r, c]]));
}

/** De clue met `negated` omgedraaid (R-CLUE-4). */
function flip<T extends { type: string }>(clue: T): T {
  return { ...clue, negated: (clue as { negated?: boolean }).negated !== true };
}

function sameCell(a: Cell, b: Cell): boolean {
  return a[0] === b[0] && a[1] === b[1];
}

function isSolution(placements: ReadonlyMap<string, Cell>, solution: ReadonlyMap<string, Cell>): boolean {
  return [...solution].every(([person, cell]) => {
    const placed = placements.get(person);
    return placed !== undefined && sameCell(placed, cell);
  });
}

/** Een kleine, deterministische generator (mulberry32): een vaste seed geeft elke run dezelfde plaatsingen. */
function random(seed: number): () => number {
  let state = seed;
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function shuffled(size: number, next: () => number): number[] {
  const order = Array.from({ length: size }, (_, index) => index);
  for (let i = size - 1; i > 0; i--) {
    const j = Math.floor(next() * (i + 1));
    [order[i], order[j]] = [order[j] as number, order[i] as number];
  }
  return order;
}

// --- UI-CHECK: volgorde van de controles ---------------------------------------------------------

test('UI-CHECK: staat niet iedereen op het bord, dan is de melding "Plaats eerst …", ook als de geplaatste personen elkaar al in een rij of kolom storen (eerst volledigheid, dan de regels)', () => {
  const puzzle = golden("feest-6x6");
  const placements = new Map<string, Cell>([["Koen", [0, 0]], ["Femke", [0, 3]], ["Tess", [0, 5]]]);
  assert.deepEqual(checkPlacement(puzzle, placements), { solved: false, message: "Plaats eerst alle zes personen." });
});

test("UI-CHECK: een plaatsing met één persoon is niet volledig, wie het ook is", () => {
  const puzzle = golden("tuinhuis-4x4");
  for (const [name, cell] of solutionOf("tuinhuis-4x4")) {
    assert.deepEqual(checkPlacement(puzzle, new Map([[name, cell]])), { solved: false, message: "Plaats eerst alle vier personen." });
  }
});

// --- UI-CHECK: elke golden fixture ---------------------------------------------------------------

test("UI-CHECK: de tests hieronder lopen over elke golden fixture van de map, en dat zijn deze", () => {
  assert.deepEqual(NAMES, ["atelier-6x6", "feest-6x6", "landhuis-6x6", "tuinhuis-4x4", "villa-6x6"]);
});

for (const name of NAMES) {
  test(`UI-CHECK: ${name}: de moordenaar is de enige andere persoon in de kamer van het slachtoffer, uit de plaatsing en niet uit de volgorde van persons of van de plaatsing (R-KILL-1, R-KILL-2)`, () => {
    const puzzle = golden(name);
    const placements = solutionOf(name);
    const victim = puzzle.persons.find((person) => person.role === "victim")?.name ?? "";
    const room = (cell: Cell): string | undefined => puzzle.roomGrid[cell[0]]?.[cell[1]];
    const victimRoom = room(placements.get(victim) as Cell);
    const others = puzzle.persons.filter((person) => person.name !== victim && room(placements.get(person.name) as Cell) === victimRoom);
    assert.equal(others.length, 1);
    const murderer = others[0]?.name ?? "";

    const reversedPersons: Puzzle = { ...puzzle, persons: [...puzzle.persons].reverse() };
    const reversedPlacements = new Map([...placements].reverse());
    for (const [candidate, map] of [[puzzle, placements], [reversedPersons, placements], [puzzle, reversedPlacements], [reversedPersons, reversedPlacements]] as const) {
      const result = checkPlacement(candidate, map);
      assert.equal(result.solved, true);
      assert.match(result.message, new RegExp(`^Opgelost\\. ${murderer} stond als enige met ${victim} in (de|het) [A-Za-z]+: ${murderer} is de moordenaar\\.$`));
    }
  });

  test(`UI-CHECK: ${name}: de puzzel als JSON zonder een veld buiten §6.5 geeft dezelfde uitkomst: de controle gebruikt niets buiten de puzzel (G-4, V38)`, () => {
    const puzzle = golden(name);
    const parsed = parsePuzzle(serializePuzzle(JSON.parse(JSON.stringify(puzzle)) as Puzzle));
    assert.ok(parsed.ok);
    assert.deepEqual(checkPlacement(parsed.value, solutionOf(name)), checkPlacement(puzzle, solutionOf(name)));
    assert.equal(checkPlacement(parsed.value, solutionOf(name)).solved, true);
  });

  test(`ALG: ${name}: checkPlacement geeft geen fout en verandert niets voor een diep bevroren puzzel en plaatsing, en twee aanroepen geven hetzelfde`, () => {
    const freeze = <T>(value: T): T => {
      if (typeof value === "object" && value !== null && !Object.isFrozen(value)) {
        Object.freeze(value);
        for (const inner of Object.values(value)) freeze(inner);
      }
      return value;
    };
    const puzzle = freeze(golden(name));
    const placements = new Map([...solutionOf(name)].map(([person, cell]): [string, Cell] => [person, freeze(cell)]));
    assert.deepEqual(checkPlacement(puzzle, placements), checkPlacement(puzzle, placements));
  });

  // Elke clue is nodig voor de controle: draait er één om (de logische negatie, R-CLUE-4), dan is
  // de oplossing niet meer goed (spec §7, "Mutatie"). G-NO-EMPTY en R-KILL-1 hebben geen ontkende vorm.
  test(`UI-CHECK: ${name}: elke clue met een ontkende vorm wordt gecontroleerd: met die ene clue omgedraaid is de plaatsing van de oplossing fout (R-CLUE-1, R-CLUE-4)`, () => {
    const puzzle = golden(name);
    const placements = solutionOf(name);
    let flipped = 0;
    puzzle.persons.forEach((person, personIndex) => {
      person.clues.forEach((clue, clueIndex) => {
        if (clue.type === "R-KILL-1") return;
        const persons = puzzle.persons.map((candidate, index) =>
          index !== personIndex
            ? candidate
            : { ...candidate, clues: candidate.clues.map((other, i) => (i === clueIndex ? flip(other) : other)) },
        );
        assert.deepEqual(checkPlacement({ ...puzzle, persons }, placements), { solved: false, message: MESSAGE_NOT_SOLVED }, `${person.name}: ${clue.type}`);
        flipped++;
      });
    });
    puzzle.globalClues.forEach((clue, clueIndex) => {
      if (clue.type === "G-NO-EMPTY") return;
      const globalClues = puzzle.globalClues.map((other, i) => (i === clueIndex ? flip(other) : other));
      assert.deepEqual(checkPlacement({ ...puzzle, globalClues }, placements), { solved: false, message: MESSAGE_NOT_SOLVED }, clue.type);
      flipped++;
    });
    assert.ok(flipped > 0);
  });
}

// --- G-4, V38: de oplossing is de enige plaatsing die slaagt -------------------------------------

/**
 * De melding die UI-CHECK voorschrijft bij een volledige plaatsing in tuinhuis-4x4 die niet de
 * oplossing is, los van de controle afgeleid (besluit V91): twee personen in één rij of kolom of
 * iemand op de plant [2, 2] gaan voor; anders telt het aantal in de kamer van Emma.
 */
function expectedTuinhuisMessage(puzzle: Puzzle, placements: ReadonlyMap<string, Cell>): string {
  const cells = [...placements.values()];
  const validPlace = new Set(cells.map(([r]) => r)).size === 4 && new Set(cells.map(([, c]) => c)).size === 4 && !cells.some(([r, c]) => r === 2 && c === 2);
  const roomOf = (name: string): string | undefined => {
    const [r, c] = placements.get(name) ?? [-1, -1];
    return puzzle.roomGrid[r]?.[c];
  };
  const others = ["Bram", "Noor", "Thijs"].filter((name) => roomOf(name) === roomOf("Emma"));
  if (!validPlace || others.length === 1) return MESSAGE_NOT_SOLVED;
  if (others.length === 0) return "Dat klopt nog niet. Emma staat alleen in een kamer. Er moet precies één verdachte bij staan.";
  const names = others.length === 2 ? `drie mensen: Emma, ${others[0]} en ${others[1]}` : "vier mensen: Emma, Bram, Noor en Thijs";
  return `Dat klopt nog niet. In de kamer van Emma staan ${names}. Het moeten er precies twee zijn.`;
}

test("G-4: tuinhuis-4x4: van alle 43.680 volledige plaatsingen (elke toewijzing van vier personen aan verschillende cellen, ook die R-PLACE schenden) is alleen de oplossing opgelost, en elke andere krijgt precies de melding van UI-CHECK (V38, V91, V-UNIQUE)", () => {
  const puzzle = golden("tuinhuis-4x4");
  const solution = solutionOf("tuinhuis-4x4");
  const names = puzzle.persons.map((person) => person.name);
  const cells: Cell[] = [];
  for (let r = 0; r < 4; r++) for (let c = 0; c < 4; c++) cells.push([r, c]);
  let total = 0;
  let solved = 0;
  const chosen: number[] = [];
  const walk = (depth: number): void => {
    if (depth === names.length) {
      total++;
      const placements = new Map(names.map((name, index): [string, Cell] => [name, cells[chosen[index] as number] as Cell]));
      const result = checkPlacement(puzzle, placements);
      if (result.solved) {
        solved++;
        assert.ok(isSolution(placements, solution), "een andere plaatsing is opgelost");
      } else {
        assert.equal(result.message, expectedTuinhuisMessage(puzzle, placements));
      }
      return;
    }
    for (let index = 0; index < cells.length; index++) {
      if (chosen.slice(0, depth).includes(index)) continue;
      chosen[depth] = index;
      walk(depth + 1);
    }
  };
  walk(0);
  assert.equal(total, 16 * 15 * 14 * 13);
  assert.equal(solved, 1);
});

for (const name of NAMES.filter((candidate) => candidate.endsWith("6x6"))) {
  test(`G-4: ${name}: elke wissel van twee personen en elke verplaatsing van één persoon naar een andere cel is niet opgelost, en de oplossing zelf wel (V38, V-UNIQUE)`, () => {
    const puzzle = golden(name);
    const solution = solutionOf(name);
    const names = puzzle.persons.map((person) => person.name);
    assert.equal(checkPlacement(puzzle, solution).solved, true);
    let swaps = 0;
    for (let i = 0; i < names.length; i++) {
      for (let j = i + 1; j < names.length; j++) {
        const placements = new Map(solution);
        placements.set(names[i] as string, solution.get(names[j] as string) as Cell);
        placements.set(names[j] as string, solution.get(names[i] as string) as Cell);
        assert.equal(checkPlacement(puzzle, placements).solved, false, `${names[i]} en ${names[j]} gewisseld`);
        swaps++;
      }
    }
    assert.equal(swaps, 15);
    let moves = 0;
    for (const person of names) {
      for (let r = 0; r < 6; r++) {
        for (let c = 0; c < 6; c++) {
          if (sameCell(solution.get(person) as Cell, [r, c])) continue;
          const placements = new Map(solution);
          placements.set(person, [r, c]);
          assert.equal(checkPlacement(puzzle, placements).solved, false, `${person} naar [${r}, ${c}]`);
          moves++;
        }
      }
    }
    assert.equal(moves, 6 * 35);
  });

  test(`G-4: ${name}: van 20.000 met een vaste seed gekozen plaatsingen die aan R-PLACE voldoen (elke persoon een eigen rij en kolom) is alleen de oplossing opgelost (V38, V-UNIQUE)`, () => {
    const puzzle = golden(name);
    const solution = solutionOf(name);
    const names = puzzle.persons.map((person) => person.name);
    const next = random(20261219);
    let solved = 0;
    for (let n = 0; n < 20_000; n++) {
      const rows = shuffled(6, next);
      const cols = shuffled(6, next);
      const placements = new Map(names.map((person, index): [string, Cell] => [person, [rows[index] as number, cols[index] as number]]));
      if (checkPlacement(puzzle, placements).solved) {
        solved++;
        assert.ok(isSolution(placements, solution), "een andere plaatsing is opgelost");
      }
    }
    assert.ok(solved <= 1);
  });
}

test("UI-CHECK: een gegenereerde puzzel (testseeds preview:1 tot en met preview:3): de oplossing uit de generator is opgelost, en de controle heeft aan de puzzel genoeg (G-4, V38)", () => {
  for (const seed of ["preview:1", "preview:2", "preview:3"]) {
    const { puzzle, solution } = generate(seed, "makkelijk");
    const placements = new Map(Object.entries(solution.placements).map(([person, [r, c]]): [string, Cell] => [person, [r, c]]));
    const result = checkPlacement(JSON.parse(JSON.stringify(puzzle)) as Puzzle, placements);
    assert.equal(result.solved, true, seed);
    assert.match(result.message, /^Opgelost\. .+ stond als enige met .+ in (de|het) .+: .+ is de moordenaar\.$/);
    const [first, second] = puzzle.persons;
    const swapped = new Map(placements);
    swapped.set(first?.name ?? "", placements.get(second?.name ?? "") as Cell);
    swapped.set(second?.name ?? "", placements.get(first?.name ?? "") as Cell);
    assert.equal(checkPlacement(puzzle, swapped).solved, false, seed);
  }
});

// --- R-PLACE ---------------------------------------------------------------------------------------

test("UI-CHECK: twee personen op dezelfde cel is fout, niet 'onvolledig' (R-PLACE-3)", () => {
  const puzzle = golden("feest-6x6");
  const placements = solutionOf("feest-6x6");
  placements.set("Femke", placements.get("Koen") as Cell);
  assert.deepEqual(checkPlacement(puzzle, placements), { solved: false, message: MESSAGE_NOT_SOLVED });
});

test("UI-CHECK: een persoon op een cel met een blokkerend object is fout, ook als de rest aan R-PLACE en R-KILL voldoet (R-PLACE-4, R-OBJ-1)", () => {
  // tuinhuis-4x4 zonder de clues van de verdachten: [2, 2] is een plant in de Serre.
  const base = golden("tuinhuis-4x4");
  const puzzle: Puzzle = { ...base, persons: base.persons.map((person) => (person.role === "victim" ? person : { ...person, clues: [] })) };
  // Emma en Bram zijn samen in de Serre en elke persoon heeft een eigen rij en kolom.
  const onPlant = new Map<string, Cell>([["Thijs", [0, 1]], ["Emma", [1, 3]], ["Bram", [2, 2]], ["Noor", [3, 0]]]);
  assert.deepEqual(checkPlacement(puzzle, onPlant), { solved: false, message: MESSAGE_NOT_SOLVED });
  // Zelfde opzet met Bram op een cel zonder object: wel opgelost.
  const control = new Map<string, Cell>([["Thijs", [0, 1]], ["Emma", [1, 3]], ["Bram", [3, 2]], ["Noor", [2, 0]]]);
  assert.equal(checkPlacement(puzzle, control).solved, true);
});

// --- T-4: het lidwoord ----------------------------------------------------------------------------

for (const [name, article] of [["Kantoor", "het"], ["Atelier", "het"], ["Washok", "het"], ["Bar", "de"], ["Garage", "de"]] as const) {
  test(`T-4: heet de kamer van het slachtoffer "${name}", dan staat er "in ${article} ${name}" in de melding "Opgelost" (R-NAME-2)`, () => {
    const puzzle = golden("tuinhuis-4x4");
    const renamed: Puzzle = { ...puzzle, rooms: puzzle.rooms.map((room) => (room.name === "Serre" ? { ...room, name } : room)) };
    assert.deepEqual(checkPlacement(renamed, solutionOf("tuinhuis-4x4")), {
      solved: true,
      message: `Opgelost. Bram stond als enige met Emma in ${article} ${name}: Bram is de moordenaar.`,
    });
  });
}

test('T-4: een kamer buiten de kamerlijst zonder lidwoord geeft alleen een fout als er een zin "Opgelost" moet komen: "Plaats eerst …" en "Dat klopt nog niet." werken gewoon', () => {
  const puzzle = golden("tuinhuis-4x4");
  const renamed: Puzzle = { ...puzzle, rooms: puzzle.rooms.map((room) => (room.name === "Serre" ? { ...room, name: "Schuur" } : room)) };
  const placements = solutionOf("tuinhuis-4x4");
  placements.delete("Thijs");
  assert.deepEqual(checkPlacement(renamed, placements), { solved: false, message: "Plaats eerst alle vier personen." });
  const wrong = solutionOf("tuinhuis-4x4");
  wrong.set("Thijs", [0, 0]);
  assert.deepEqual(checkPlacement(renamed, wrong), { solved: false, message: MESSAGE_NOT_SOLVED });
  assert.throws(
    () => checkPlacement(renamed, solutionOf("tuinhuis-4x4")),
    (error: unknown) => error instanceof ClueSentenceError && error.ruleId === "T-4",
  );
});
