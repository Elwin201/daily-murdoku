import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import type { ClueRef } from "../clues/failing-clues.js";
import { PREVIEW_SEEDS } from "../generated-test-puzzles.js";
import { parsePuzzle, type Cell, type Puzzle } from "../model/puzzle.js";
import { parseSolution } from "../model/solution.js";
import { generate } from "../publish/generate.js";
import { solve, type SolveStep } from "../solver/solve.js";
import { cellKey } from "./board.js";
import { clueSentence } from "./clue-sentence.js";
import { renderDossier } from "./dossier.js";
import { escapeHtml } from "./html.js";
import { firstUnprocessedStep, hintSteps, hintText, type HintBoard } from "./hint.js";
import { isBlocked } from "./play-state.js";

/*
 * UI-HINT (besluiten V84 en V86), aanvulling op hint.test.ts: de keuze van de stap en de tekst, bewezen
 * tegen een eigen implementatie van de definitie in de spec (het "orakel"), op veel borden met
 * een vaste seed, op de golden fixtures en op de gegenereerde testpuzzels "preview:1" tot en met
 * "preview:10". Het orakel gebruikt van de log alleen per stap de paren (persoon, cel); het deelt
 * geen code met src/ui/hint.ts.
 *
 * Elke test hieronder heeft een eigen zelfcontrole: de steekproef moet de fout kunnen vangen die
 * de test beweert te vangen (varianten van het orakel, "mutanten", geven op minstens één bord een
 * andere uitkomst).
 */

const GOLDEN_URL = new URL("../../src/fixtures/golden/", import.meta.url);

const GOLDEN_NAMES: readonly string[] = readdirSync(GOLDEN_URL)
  .filter((file) => file.endsWith(".puzzle.json"))
  .map((file) => file.slice(0, -".puzzle.json".length))
  .sort();

interface Subject {
  name: string;
  puzzle: Puzzle;
  /** De plaatsing van de oplossing, als bekend (golden fixtures en gegenereerde testpuzzels). */
  solution: Record<string, Cell>;
  steps: readonly SolveStep[];
  solved: boolean;
}

function subjectOf(name: string, puzzle: Puzzle, solution: Record<string, Cell>): Subject {
  // De k van de graad: 2 bij makkelijk (D-3), 3 bij gemiddeld (D-6).
  const result = solve(puzzle, puzzle.difficulty === "gemiddeld" ? 3 : 2);
  return { name, puzzle, solution, steps: hintSteps(puzzle), solved: result.solved };
}

const SUBJECTS: Subject[] = [
  ...GOLDEN_NAMES.map((name) => {
    const puzzle = parsePuzzle(readFileSync(new URL(`${name}.puzzle.json`, GOLDEN_URL), "utf8"));
    const solution = parseSolution(readFileSync(new URL(`${name}.solution.json`, GOLDEN_URL), "utf8"));
    assert.ok(puzzle.ok && solution.ok, `golden fixture ${name} is niet in te lezen`);
    return subjectOf(name, puzzle.value, solution.value.placements);
  }),
  ...PREVIEW_SEEDS.map((seed) => {
    const published = generate(seed, "makkelijk");
    return subjectOf(seed, published.puzzle, published.solution.placements);
  }),
];

const SOLVABLE = SUBJECTS.filter((subject) => subject.solved);

function mulberry32(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// --- Het orakel: de definitie van "verwerkt" en "de hint" uit UI-HINT, letterlijk ---------------
// Let op: dat in clausule 3 "een andere persoon dan P" staat, verandert niets aan de uitkomst: staat
// P zelf in de rij of kolom van c, dan staat hij op een andere cel (clausule 1) of op c (dan is het
// paar nooit verwerkt). Daar bestaat dus geen variant van die iets verandert.

interface Flags {
  /** Mutanten van het orakel; alles uit is het orakel zelf. */
  noClause1?: boolean;
  noClause2?: boolean;
  noClause3a?: boolean;
  noClause3b?: boolean;
  noClause3c?: boolean;
  anyPairProcessed?: boolean;
  last?: boolean;
  againstSolution?: boolean;
  noNotOnCell?: boolean;
}

function processed(on: HintBoard, person: string, [row, col]: Cell, flags: Flags, solution: Record<string, Cell>): boolean {
  if (flags.againstSolution === true) {
    const own = solution[person];
    return own !== undefined && (own[0] !== row || own[1] !== col);
  }
  const own = on.placements.get(person);
  const onCell = own !== undefined && own[0] === row && own[1] === col;
  const clause1 = flags.noClause1 !== true && own !== undefined && !onCell;
  const clause2 = flags.noClause2 !== true && on.crossed.has(cellKey([row, col]));
  let clause3 = false;
  for (const [other, [r, c]] of on.placements) {
    if (other === person) continue;
    if (flags.noClause3a !== true && r === row && c === col) clause3 = true;
    if (flags.noClause3b !== true && r === row && !(r === row && c === col)) clause3 = true;
    if (flags.noClause3c !== true && c === col && !(r === row && c === col)) clause3 = true;
  }
  return (flags.noNotOnCell === true || !onCell) && (clause1 || clause2 || clause3);
}

function stepProcessed(step: SolveStep, on: HintBoard, flags: Flags, solution: Record<string, Cell>): boolean {
  const results = step.struck.flatMap(({ person, cells }) => cells.map((cell) => processed(on, person, cell, flags, solution)));
  return flags.anyPairProcessed === true ? results.some(Boolean) : results.every(Boolean);
}

/** De index van de hint-stap volgens het orakel, of -1 als elke stap verwerkt is. */
function oracleIndex(subject: Subject, on: HintBoard, flags: Flags = {}): number {
  const indexes = subject.steps.map((_step, index) => index).filter((index) => {
    const step = subject.steps[index];
    return step !== undefined && !stepProcessed(step, on, flags, subject.solution);
  });
  if (indexes.length === 0) return -1;
  return (flags.last === true ? indexes[indexes.length - 1] : indexes[0]) ?? -1;
}

function featureIndex(subject: Subject, on: HintBoard): number {
  const step = firstUnprocessedStep(subject.steps, on);
  return step === undefined ? -1 : subject.steps.indexOf(step);
}

function freeCells(puzzle: Puzzle): Cell[] {
  const cells: Cell[] = [];
  for (let row = 0; row < puzzle.size; row++) for (let col = 0; col < puzzle.size; col++) if (!isBlocked(puzzle, [row, col])) cells.push([row, col]);
  return cells;
}

function boardOf(placements: Record<string, Cell>, crossed: readonly Cell[]): HintBoard {
  return { placements: new Map(Object.entries(placements)), crossed: new Set(crossed.map(cellKey)) };
}

/**
 * Een bord zoals een speler het kan maken (UI-PLACE, UI-CROSS): personen op cellen zonder
 * blokkerend object, nooit twee op één cel (ook in een bezette rij of kolom), doorstrepingen
 * alleen op vrije cellen. Drie soorten, door `seed` bepaald: willekeurig; de oplossing met
 * fouten erin; en de oplossing met de doorstrepingen van de eerste stappen van de log.
 */
function randomBoard(subject: Subject, seed: number): HintBoard {
  const random = mulberry32(seed * 7919 + subject.name.length);
  const cells = freeCells(subject.puzzle);
  const names = subject.puzzle.persons.map((person) => person.name);
  const placements: Record<string, Cell> = {};
  const taken = new Set<string>();
  const place = (name: string, cell: Cell): void => {
    if (taken.has(cellKey(cell))) return;
    placements[name] = cell;
    taken.add(cellKey(cell));
  };
  const pick = <T>(list: readonly T[]): T => list[Math.floor(random() * list.length)] as T;
  const kind = seed % 3;
  if (kind === 0) {
    for (const name of names) if (random() < 0.5) place(name, pick(cells));
  } else {
    for (const name of names) {
      const own = subject.solution[name];
      if (own === undefined) continue;
      const roll = random();
      if (roll < 0.55) place(name, own);
      else if (roll < 0.7) place(name, pick(cells));
    }
  }
  const crossed: Cell[] = [];
  if (kind === 2) {
    const upTo = Math.floor(random() * (subject.steps.length + 1));
    for (const step of subject.steps.slice(0, upTo)) {
      for (const { cells: struck } of step.struck) {
        for (const cell of struck) if (!taken.has(cellKey(cell)) && random() < 0.9) crossed.push(cell);
      }
    }
  }
  for (const cell of cells) if (!taken.has(cellKey(cell)) && random() < (kind === 0 ? 0.2 : 0.05)) crossed.push(cell);
  return boardOf(placements, crossed);
}

const SEEDS = Array.from({ length: 300 }, (_, index) => index + 1);

test("UI-HINT: de golden fixtures en de gegenereerde testpuzzels zijn bruikbaar als steekproef: er zijn er minstens veertien en de meeste zijn met de k van hun graad op te lossen", () => {
  assert.equal(SUBJECTS.length, GOLDEN_NAMES.length + PREVIEW_SEEDS.length);
  assert.ok(GOLDEN_NAMES.includes("tuinhuis-4x4"));
  assert.ok(SUBJECTS.some((subject) => subject.puzzle.size === 4), "N = 4 ontbreekt");
  assert.ok(SOLVABLE.some((subject) => subject.puzzle.difficulty === "gemiddeld"), "een gemiddelde puzzel ontbreekt");
  assert.ok(SOLVABLE.length >= 10, `te weinig oplosbare puzzels: ${SOLVABLE.length}`);
  assert.ok(SUBJECTS.every((subject) => subject.steps.length > 0));
});

test("UI-HINT: op elk bord van een steekproef met vaste seed kiest de hint dezelfde stap als de definitie uit de spec (verwerkt: P niet op c en een van de clausules 1, 2, 3)", () => {
  let boards = 0;
  let hinted = 0;
  for (const subject of SUBJECTS) {
    for (const seed of SEEDS) {
      const on = randomBoard(subject, seed);
      const expected = oracleIndex(subject, on);
      assert.equal(featureIndex(subject, on), expected, `${subject.name}, seed ${seed}`);
      boards++;
      if (expected >= 0) hinted++;
    }
  }
  assert.equal(boards, SUBJECTS.length * SEEDS.length);
  // De steekproef bevat zowel borden met een hint als borden zonder.
  assert.ok(hinted > boards * 0.3 && hinted < boards, `${hinted} van ${boards} borden met een hint`);
});

const MUTANTS: Array<[string, Flags]> = [
  ["zonder clausule 1 (P staat op een andere cel)", { noClause1: true }],
  ["zonder clausule 2 (doorstreping)", { noClause2: true }],
  ["zonder clausule 3a (een ander op de cel)", { noClause3a: true }],
  ["zonder clausule 3b (een ander in de rij)", { noClause3b: true }],
  ["zonder clausule 3c (een ander in de kolom)", { noClause3c: true }],
  ["een stap is verwerkt als minstens één paar verwerkt is", { anyPairProcessed: true }],
  ["de laatste onverwerkte stap in plaats van de eerste", { last: true }],
  ["vergelijken met de oplossing in plaats van met het bord", { againstSolution: true }],
  ["zonder de voorwaarde dat P niet op c staat", { noNotOnCell: true }],
];

test("UI-HINT: de steekproef is gevoelig genoeg: elke variant van de definitie geeft op minstens één bord een andere stap dan de definitie zelf", () => {
  for (const [what, flags] of MUTANTS) {
    let differs = 0;
    for (const subject of SUBJECTS) {
      for (const seed of SEEDS) {
        const on = randomBoard(subject, seed);
        if (oracleIndex(subject, on, flags) !== oracleIndex(subject, on)) differs++;
      }
    }
    assert.ok(differs > 0, `de steekproef ziet het verschil niet: ${what}`);
  }
});

// --- Elke bereikbare stap op een echt bord ---------------------------------------------------

/** Een bord waarop de hint stap `index` is, gevonden met de zoekprocedure uit het ontwerp, of undefined. */
function boardForStep(subject: Subject, index: number): HintBoard | undefined {
  const step = subject.steps[index];
  if (step === undefined) return undefined;
  const names = subject.puzzle.persons.map((person) => person.name);
  const earlier = new Set<string>();
  const earlierCells: Cell[] = [];
  for (const before of subject.steps.slice(0, index)) {
    for (const { cells } of before.struck) {
      for (const cell of cells) {
        if (!earlier.has(cellKey(cell))) {
          earlier.add(cellKey(cell));
          earlierCells.push(cell);
        }
      }
    }
  }
  for (let mask = 0; mask < 1 << names.length; mask++) {
    const placements: Record<string, Cell> = {};
    names.forEach((name, bit) => {
      const own = subject.solution[name];
      if (own !== undefined && (mask & (1 << bit)) !== 0) placements[name] = own;
    });
    const standing = new Set(Object.values(placements).map(cellKey));
    for (const { person, cells } of step.struck) {
      if (placements[person] !== undefined) continue;
      for (const w of cells) {
        const crossed = earlierCells.filter((cell) => !standing.has(cellKey(cell)) && cellKey(cell) !== cellKey(w));
        const on = boardOf(placements, crossed);
        if (oracleIndex(subject, on) === index) return on;
      }
    }
  }
  return undefined;
}

test("UI-HINT: elke stap van de log die als eerste onverwerkte stap op een bord kan staan, is op dat bord ook de hint, voor stappen met een rij, een kolom, één clue, twee clues en drie clues", () => {
  const reached = { row: 0, column: 0, one: 0, two: 0, three: 0 };
  let unreachable = 0;
  for (const subject of SOLVABLE) {
    subject.steps.forEach((step, index) => {
      const on = boardForStep(subject, index);
      if (on === undefined) {
        unreachable++;
        return;
      }
      assert.equal(featureIndex(subject, on), index, `${subject.name}, stap ${index + 1}`);
      assert.equal(firstUnprocessedStep(subject.steps, on), step);
      if (step.kind === "row") reached.row++;
      else if (step.kind === "column") reached.column++;
      else if (step.clues.length === 1) reached.one++;
      else if (step.clues.length === 2) reached.two++;
      else reached.three++;
    });
  }
  // De proef bewijst niets als een soort stap nergens bereikbaar is.
  assert.ok(reached.row > 0, `geen bereikbare rijstap: ${JSON.stringify(reached)}`);
  assert.ok(reached.column > 0, `geen bereikbare kolomstap: ${JSON.stringify(reached)}`);
  assert.ok(reached.one > 0, `geen bereikbare stap met één clue: ${JSON.stringify(reached)}`);
  assert.ok(reached.two > 0, `geen bereikbare stap met twee clues: ${JSON.stringify(reached)}`);
  assert.ok(reached.three > 0, `geen bereikbare stap met drie clues: ${JSON.stringify(reached)}`);
  assert.ok(reached.row + reached.column + reached.one + reached.two + reached.three > unreachable, `te veel onbereikbare stappen: ${unreachable}`);
});

// --- De tekst van elke stap van elke log -----------------------------------------------------

function clueOf(puzzle: Puzzle, ref: ClueRef): { sentence: string; place: string } {
  if (ref.scope === "global") {
    const clue = puzzle.globalClues[ref.index];
    assert.ok(clue !== undefined);
    return { sentence: clueSentence(clue, null, puzzle), place: "onder Algemeen" };
  }
  const owner = puzzle.persons.find((person) => person.name === ref.person);
  const clue = owner?.clues[ref.index];
  assert.ok(owner !== undefined && clue !== undefined);
  return { sentence: clueSentence(clue, owner.name, puzzle), place: `bij ${owner.name}` };
}

const ONE = /^Hint: kijk naar de clue "([^"]+)" (bij \S+|onder Algemeen)\.$/;
const TWO = /^Hint: combineer de clue "([^"]+)" (bij \S+|onder Algemeen) met de clue "([^"]+)" (bij \S+|onder Algemeen)\.$/;
const THREE = /^Hint: combineer de clue "([^"]+)" (bij \S+|onder Algemeen), de clue "([^"]+)" (bij \S+|onder Algemeen) en de clue "([^"]+)" (bij \S+|onder Algemeen)\.$/;
const ROW = /^Hint: in rij (\d+) staat precies één persoon\.$/;
const COLUMN = /^Hint: in kolom (\d+) staat precies één persoon\.$/;

test("UI-HINT: de tekst van elke stap van elke log past op precies een van de vijf vormen, met de zin van de clue, de plaats waar de clue in de puzzel staat en 1-gebaseerde rij- en kolomnummers", () => {
  let texts = 0;
  const counts = [0, 0, 0];
  for (const subject of SUBJECTS) {
    for (const step of subject.steps) {
      const text = hintText(subject.puzzle, step);
      const matches = [ONE, TWO, THREE, ROW, COLUMN].map((pattern) => pattern.exec(text));
      assert.equal(matches.filter((match) => match !== null).length, 1, `${subject.name}: ${text}`);
      if (step.kind === "row") assert.deepEqual(ROW.exec(text)?.[1], String(step.index + 1));
      else if (step.kind === "column") assert.deepEqual(COLUMN.exec(text)?.[1], String(step.index + 1));
      else {
        const clues = step.clues.map((ref) => clueOf(subject.puzzle, ref));
        const [a, b, c] = clues.map(({ sentence, place }) => `de clue "${sentence}" ${place}`);
        const forms = [`Hint: kijk naar ${a}.`, `Hint: combineer ${a} met ${b}.`, `Hint: combineer ${a}, ${b} en ${c}.`];
        const expected = forms[clues.length - 1];
        counts[clues.length - 1] = (counts[clues.length - 1] ?? 0) + 1;
        assert.equal(text, expected, subject.name);
        assert.doesNotMatch(text, /[“”„‟«»]/);
      }
      // De hint noemt alleen de bron: geen cel, geen coördinaat.
      assert.doesNotMatch(text, /Rij \d+, kolom \d+|\[\d+, ?\d+\]/, text);
      texts++;
    }
  }
  assert.ok(texts > 50, `te weinig stappen: ${texts}`);
  assert.ok(counts.every((count) => count > 0), `niet elk aantal clues komt voor: ${counts.join(", ")}`);
});

test("UI-HINT: de geciteerde zin van een hint staat letterlijk in het dossier, onder de genoemde persoon of onder Algemeen (UI-DOSSIER, UI-GLOBAL)", () => {
  let checked = 0;
  for (const subject of SUBJECTS) {
    const dossier = renderDossier(subject.puzzle);
    const marker = '<div class="global-clues">';
    const globals = dossier.includes(marker) ? dossier.slice(dossier.indexOf(marker)) : "";
    const cards = dossier.includes(marker) ? dossier.slice(0, dossier.indexOf(marker)) : dossier;
    for (const step of subject.steps) {
      if (step.kind !== "clues") continue;
      for (const ref of step.clues) {
        const { sentence } = clueOf(subject.puzzle, ref);
        const quoted = `>${escapeHtml(sentence)}<`;
        if (ref.scope === "global") assert.ok(globals.includes(quoted), `${subject.name}: ${sentence} onder Algemeen`);
        else {
          const start = cards.indexOf(`<li class="person-card" data-person="${escapeHtml(ref.person)}">`);
          assert.ok(start >= 0, `${subject.name}: kaart van ${ref.person}`);
          const next = cards.indexOf('<li class="person-card"', start + 1);
          const card = cards.slice(start, next < 0 ? undefined : next);
          assert.ok(card.includes(quoted), `${subject.name}: ${sentence} bij ${ref.person}`);
        }
        checked++;
      }
    }
  }
  assert.ok(checked > 40, `te weinig clues: ${checked}`);
});

test("UI-HINT: rijen en kolommen worden 1-gebaseerd genoemd bij elke rastergrootte: rij 0 is rij 1 en de laatste rij is rij N, ook bij een raster van 4 × 4", () => {
  for (const size of [4, 6]) {
    const subject = SUBJECTS.find((candidate) => candidate.puzzle.size === size);
    assert.ok(subject !== undefined);
    for (let index = 0; index < size; index++) {
      assert.equal(hintText(subject.puzzle, { kind: "row", index, struck: [] }), `Hint: in rij ${index + 1} staat precies één persoon.`);
      assert.equal(hintText(subject.puzzle, { kind: "column", index, struck: [] }), `Hint: in kolom ${index + 1} staat precies één persoon.`);
    }
  }
});

test("UI-HINT: bij twee clues staan ze in de volgorde van de stap: omgedraaid is de tekst omgedraaid", () => {
  const pairs: Array<[Puzzle, ClueRef, ClueRef]> = [];
  for (const subject of SUBJECTS) {
    for (const step of subject.steps) {
      if (step.kind === "clues" && step.clues.length === 2 && step.clues[0] !== undefined && step.clues[1] !== undefined) pairs.push([subject.puzzle, step.clues[0], step.clues[1]]);
    }
  }
  assert.ok(pairs.length > 0);
  for (const [puzzle, a, b] of pairs) {
    const forward = hintText(puzzle, { kind: "clues", clues: [a, b], struck: [] });
    const backward = hintText(puzzle, { kind: "clues", clues: [b, a], struck: [] });
    const first = clueOf(puzzle, a);
    const second = clueOf(puzzle, b);
    assert.equal(forward, `Hint: combineer de clue "${first.sentence}" ${first.place} met de clue "${second.sentence}" ${second.place}.`);
    assert.equal(backward, `Hint: combineer de clue "${second.sentence}" ${second.place} met de clue "${first.sentence}" ${first.place}.`);
  }
});

test("UI-HINT: de moordregel van het slachtoffer staat bij de naam van het slachtoffer, niet onder Algemeen (R-CLUE-0)", () => {
  for (const subject of SUBJECTS) {
    const victim = subject.puzzle.persons.find((person) => person.role === "victim");
    assert.ok(victim !== undefined);
    const text = hintText(subject.puzzle, { kind: "clues", clues: [{ scope: "person", person: victim.name, index: 0 }], struck: [] });
    assert.equal(text, `Hint: kijk naar de clue "Was alleen met de moordenaar." bij ${victim.name}.`, subject.name);
  }
});

// --- Gevolgen van de definitie ---------------------------------------------------------------

test("UI-HINT: wie één persoon op zijn cel uit de oplossing zet en alle andere vrije cellen doorstreept, krijgt \"Er is geen nieuwe hint.\": een plaatsing is zo te bevestigen (besluit V84)", () => {
  let checked = 0;
  for (const subject of SOLVABLE) {
    const cells = freeCells(subject.puzzle);
    for (const [name, own] of Object.entries(subject.solution)) {
      const crossed = cells.filter((cell) => cellKey(cell) !== cellKey(own));
      const on = boardOf({ [name]: own }, crossed);
      assert.equal(hintText(subject.puzzle, firstUnprocessedStep(subject.steps, on)), "Er is geen nieuwe hint.", `${subject.name}: ${name}`);
      checked++;
    }
  }
  assert.ok(checked >= 20, `te weinig borden: ${checked}`);
});

test("UI-HINT: dezelfde opstelling met de persoon op een andere vrije cel geeft wel een hint: die plaatsing is fout en de stap die haar wegstreept blijft onverwerkt (L-9)", () => {
  let checked = 0;
  for (const subject of SOLVABLE) {
    const cells = freeCells(subject.puzzle);
    for (const [name, own] of Object.entries(subject.solution)) {
      for (const wrong of cells) {
        if (cellKey(wrong) === cellKey(own)) continue;
        const on = boardOf({ [name]: wrong }, cells.filter((cell) => cellKey(cell) !== cellKey(wrong)));
        const step = firstUnprocessedStep(subject.steps, on);
        assert.ok(step !== undefined, `${subject.name}: ${name} op ${cellKey(wrong)}`);
        // Alleen de paren (name, wrong) zijn onverwerkt: de hint is een stap die de foute plaatsing wegstreept.
        assert.ok(
          step.struck.some(({ person, cells: struck }) => person === name && struck.some((cell) => cellKey(cell) === cellKey(wrong))),
          `${subject.name}: ${name} op ${cellKey(wrong)}`,
        );
        checked++;
      }
    }
  }
  assert.ok(checked > 200, `te weinig borden: ${checked}`);
});

test("UI-HINT: een doorstreping op de cel van de oplossing van een persoon geeft nooit een hint over die cel (L-9)", () => {
  for (const subject of SOLVABLE) {
    for (const [name, own] of Object.entries(subject.solution)) {
      const on = boardOf({}, [own]);
      // De doorstreping is fout voor `name`: geen stap streept (name, own) weg (L-9).
      for (const candidate of subject.steps) {
        assert.ok(!candidate.struck.some(({ person, cells }) => person === name && cells.some((cell) => cellKey(cell) === cellKey(own))), `${subject.name}: L-9`);
      }
      assert.equal(featureIndex(subject, on), oracleIndex(subject, on));
    }
  }
});

test("ALG: de keuze van de stap en de tekst wijzigen hun invoer niet en geven bij dezelfde invoer hetzelfde, ook met een diep bevroren log en bord", () => {
  const subject = SUBJECTS.find((candidate) => candidate.name === "landhuis-6x6");
  assert.ok(subject !== undefined);
  const frozenSteps = structuredClone(subject.steps) as SolveStep[];
  for (const step of frozenSteps) {
    for (const strike of step.struck) {
      for (const cell of strike.cells) Object.freeze(cell);
      Object.freeze(strike.cells);
      Object.freeze(strike);
    }
    Object.freeze(step.struck);
    if (step.kind === "clues") {
      for (const ref of step.clues) Object.freeze(ref);
      Object.freeze(step.clues);
    }
    Object.freeze(step);
  }
  Object.freeze(frozenSteps);
  const placements = new Map<string, Cell>([["Henk", Object.freeze([0, 5]) as unknown as Cell]]);
  const crossed = new Set(["3,3"]);
  const on: HintBoard = Object.freeze({ placements, crossed });
  const before = JSON.stringify(frozenSteps);
  const first = firstUnprocessedStep(frozenSteps, on);
  const second = firstUnprocessedStep(frozenSteps, on);
  assert.equal(first, second);
  assert.equal(hintText(subject.puzzle, first), hintText(subject.puzzle, second));
  assert.equal(JSON.stringify(frozenSteps), before);
  assert.deepEqual([...placements], [["Henk", [0, 5]]]);
  assert.deepEqual([...crossed], ["3,3"]);
  // Dezelfde log, een tweede keer berekend, is gelijk: de hint hangt alleen van de puzzel af.
  assert.deepEqual(hintSteps(subject.puzzle), hintSteps(subject.puzzle));
});
