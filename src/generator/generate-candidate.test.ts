import { test } from "node:test";
import assert from "node:assert/strict";
import type { ClueRef } from "../clues/failing-clues.js";
import type { Clue } from "../model/clue.js";
import { parsePuzzle, serializePuzzle, type Difficulty, type Puzzle } from "../model/puzzle.js";
import { parseSolution, serializeSolution, type Solution } from "../model/solution.js";
import { smallestK, solve } from "../solver/solve.js";
import { publicationErrors } from "../verifier/publication.js";
import { REQUIREMENTS, verifyPuzzle, type VerifyResult } from "../verifier/verify.js";
import { candidateClues } from "./candidate-clues.js";
import { generateBoard, NoBoardError } from "./generate-board.js";
import { generateCandidate, type CandidateResult } from "./generate-candidate.js";
import { GeneratorError } from "./params.js";

/*
 * Story 6c: generateCandidate(seed, difficulty, params?) maakt uit het bord van generateBoard
 * en de clues van candidateClues een minimale `makkelijk`-puzzel. De verifier, de
 * publicatiepoort en de deductie-solver dienen hier als orakel. De generator roept de verifier
 * zelf niet aan (S-2): of een kandidaat gepubliceerd wordt, is een latere stap (G-3).
 */

interface Candidate {
  seed: string;
  puzzle: Puzzle;
  solution: Solution;
}

function candidatesOf(seeds: readonly string[], size?: number): { results: CandidateResult[]; candidates: Candidate[] } {
  const results = seeds.map((seed) => generateCandidate(seed, "makkelijk", size === undefined ? {} : { size }));
  const candidates = results.flatMap((result, index) =>
    result.ok ? [{ seed: seeds[index]!, puzzle: result.puzzle, solution: result.solution }] : [],
  );
  return { results, candidates };
}

const SEEDS = Array.from({ length: 20 }, (_, index) => `6c:${index + 1}`);
const { results: RESULTS, candidates: CANDIDATES } = candidatesOf(SEEDS);

/** Het oordeel van de verifier over een kandidaat, één keer berekend voor alle tests in dit bestand. */
const VERDICTS = new Map<string, VerifyResult>();
function verdictOf({ seed, puzzle }: Candidate): VerifyResult {
  let verdict = VERDICTS.get(seed);
  if (verdict === undefined) {
    verdict = verifyPuzzle(puzzle);
    VERDICTS.set(seed, verdict);
  }
  return verdict;
}

/** Elke clue van een verdachte en elke globale clue van de puzzel, met zijn plek. */
function clueRefs(puzzle: Puzzle): Array<{ ref: ClueRef; clue: Clue }> {
  return [
    ...puzzle.persons
      .filter((person) => person.role === "suspect")
      .flatMap((person) =>
        person.clues.map((clue, index) => ({ ref: { scope: "person", person: person.name, index } as const, clue })),
      ),
    ...puzzle.globalClues.map((clue, index) => ({ ref: { scope: "global", index } as const, clue })),
  ];
}

/** Een kopie van de puzzel zonder de clue op `ref`. */
function withoutClue(puzzle: Puzzle, ref: ClueRef): Puzzle {
  const copy = structuredClone(puzzle);
  const clues = ref.scope === "global" ? copy.globalClues : copy.persons.find((person) => person.name === ref.person)!.clues;
  clues.splice(ref.index, 1);
  return copy;
}

/** Is de clue op `ref` de enige clue van zijn verdachte? */
function isOnlyClue(puzzle: Puzzle, ref: ClueRef): boolean {
  return ref.scope === "person" && puzzle.persons.find((person) => person.name === ref.person)!.clues.length === 1;
}

/** De puzzel zonder de clues van verdachten en zonder globale clues: het bord waar hij op staat. */
function boardOf(puzzle: Puzzle): Puzzle {
  return {
    ...puzzle,
    persons: puzzle.persons.map((person) => (person.role === "suspect" ? { ...person, clues: [] } : person)),
    globalClues: [],
  };
}

test("ALG: minstens 16 van de 20 seeds geven een kandidaat, en een seed zonder kandidaat geeft een reden", () => {
  assert.ok(CANDIDATES.length >= 16, `${CANDIDATES.length} van de ${SEEDS.length} seeds geven een kandidaat`);
  RESULTS.forEach((result, index) => {
    if (!result.ok) {
      assert.ok(typeof result.reason === "string" && result.reason.length > 0, SEEDS[index]);
      assert.deepEqual(Object.keys(result).sort(), ["ok", "reason"], SEEDS[index]);
    } else {
      assert.deepEqual(Object.keys(result).sort(), ["ok", "puzzle", "solution"], SEEDS[index]);
    }
  });
});

test("G-3: elke kandidaat haalt bij de verifier alle twaalf eisen van §5: ze staan in passed, en failed en notChecked zijn leeg", { timeout: 300_000 }, () => {
  for (const candidate of CANDIDATES) {
    const verdict = verdictOf(candidate);
    assert.deepEqual(verdict.errors, [], candidate.seed);
    assert.deepEqual(verdict.passed, [...REQUIREMENTS], candidate.seed);
    assert.equal(verdict.passed.length, 12, candidate.seed);
    assert.deepEqual(verdict.failed, [], candidate.seed);
    assert.deepEqual(verdict.notChecked, [], candidate.seed);
  }
});

test("G-3: elke kandidaat komt door de publicatiepoort: N = 6 (R-GRID-2), makkelijk (D-1) en namen uit de lijsten (R-NAME-2)", () => {
  for (const { seed, puzzle } of CANDIDATES) {
    assert.deepEqual(publicationErrors(puzzle), [], seed);
    assert.equal(puzzle.size, 6, seed);
    assert.equal(puzzle.difficulty, "makkelijk", seed);
  }
});

test("S-3: de oplossing van elke kandidaat is de oplossing die de verifier vindt, en de solver vindt dezelfde", { timeout: 300_000 }, () => {
  for (const candidate of CANDIDATES) {
    const verdict = verdictOf(candidate);
    assert.equal(verdict.solutionCount, 1, candidate.seed);
    assert.deepEqual(candidate.solution, verdict.solution, candidate.seed);
    assert.deepEqual(solve(candidate.puzzle, 2).solution, verdict.solution, candidate.seed);
  }
});

test("D-3: elke kandidaat is op te lossen met denkstappen van hoogstens twee clues: smallestK(puzzle, 2).k is 1 of 2 (V-LOGIC, L-8)", () => {
  const seen = new Set<number>();
  for (const { seed, puzzle } of CANDIDATES) {
    const { k, result } = smallestK(puzzle, 2);
    assert.ok(k === 1 || k === 2, `${seed}: k = ${String(k)}`);
    assert.equal(result.solved, true, seed);
    seen.add(k);
  }
  // Niet elke kandidaat is al met losse clues op te lossen: er zijn er die twee clues combineren.
  assert.ok(seen.has(2), "geen kandidaat met k = 2");
});

test("V-MINIMAL: zonder een clue die niet de enige van zijn verdachte is, lost solve met k = 2 de kandidaat niet meer op", () => {
  let checked = 0;
  let globalClues = 0;
  for (const { seed, puzzle } of CANDIDATES) {
    for (const { ref } of clueRefs(puzzle)) {
      if (isOnlyClue(puzzle, ref)) {
        continue;
      }
      checked++;
      globalClues += ref.scope === "global" ? 1 : 0;
      assert.equal(solve(withoutClue(puzzle, ref), 2).solved, false, `${seed}: ${JSON.stringify(ref)} is overbodig`);
    }
  }
  assert.ok(checked >= 20, `${checked} clues nagegaan`);
  // Ook een globale clue is nooit overbodig (besluit V25).
  assert.ok(globalClues >= 1, `${globalClues} globale clues nagegaan`);
});

test("G-7: ook de enige clue van een verdachte is nodig: zonder die clue lost solve met k = 2 de kandidaat niet meer op", () => {
  let checked = 0;
  for (const { seed, puzzle } of CANDIDATES) {
    for (const { ref } of clueRefs(puzzle)) {
      if (!isOnlyClue(puzzle, ref)) {
        continue;
      }
      checked++;
      const without = withoutClue(puzzle, ref);
      // De puzzel zonder die clue schendt R-CLUE-0; de denkstappen zijn er wel op toe te passen.
      assert.equal(without.persons.find((person) => ref.scope === "person" && person.name === ref.person)!.clues.length, 0);
      assert.equal(solve(without, 2).solved, false, `${seed}: de enige clue van ${JSON.stringify(ref)} is overbodig`);
    }
  }
  assert.ok(checked >= 20, `${checked} verdachten met precies één clue nagegaan`);
});

test("R-CLUE-0: elke verdachte van een kandidaat heeft minstens één clue; het slachtoffer heeft precies de moordregel R-KILL-1", () => {
  for (const { seed, puzzle } of CANDIDATES) {
    for (const person of puzzle.persons) {
      if (person.role === "victim") {
        assert.deepEqual(person.clues, [{ type: "R-KILL-1" }], `${seed}: ${person.name}`);
      } else {
        assert.ok(person.clues.length >= 1, `${seed}: ${person.name} heeft geen clue`);
      }
    }
  }
});

test("G-8: in elke kandidaat staat het slachtoffer als eerste in persons, daarna de verdachten op naam, op UTF-16-code-eenheden", () => {
  for (const { seed, puzzle } of CANDIDATES) {
    const [first, ...rest] = puzzle.persons;
    assert.equal(first!.role, "victim", seed);
    assert.ok(rest.every((person) => person.role === "suspect"), seed);
    const suspects = rest.map((person) => person.name);
    // Zonder vergelijkingsfunctie sorteert `sort` op code-eenheden, net als `<`.
    assert.deepEqual(suspects, [...suspects].sort(), seed);
  }
});

test("G-6: geen kandidaat gebruikt G-COUNT-ROOM met k = 0", () => {
  for (const { seed, puzzle } of CANDIDATES) {
    for (const clue of puzzle.globalClues) {
      assert.ok(!(clue.type === "G-COUNT-ROOM" && clue.k === 0), `${seed}: ${JSON.stringify(clue)}`);
    }
  }
});

test("ALG: een kandidaat is het bord en de oplossing van generateBoard, met clues uit candidateClues en zonder dubbele clue", () => {
  for (const { seed, puzzle, solution } of CANDIDATES) {
    const board = generateBoard(seed);
    assert.deepEqual(boardOf(puzzle), board.puzzle, seed);
    assert.deepEqual(solution, board.solution, seed);
  }
  // candidateClues somt alle plaatsingen op het bord op: vijf kandidaten houden de test betaalbaar.
  for (const { seed, puzzle } of CANDIDATES.slice(0, 5)) {
    const board = generateBoard(seed);
    const allowed = candidateClues(board.puzzle, board.solution);
    for (const person of puzzle.persons.filter((candidate) => candidate.role === "suspect")) {
      const own = allowed.suspects.find((suspect) => suspect.person === person.name)!.clues.map((clue) => JSON.stringify(clue));
      const chosen = person.clues.map((clue) => JSON.stringify(clue));
      assert.ok(chosen.every((clue) => own.includes(clue)), `${seed}: ${person.name}`);
      assert.equal(new Set(chosen).size, chosen.length, `${seed}: ${person.name}`);
    }
    const global = allowed.globalClues.map((clue) => JSON.stringify(clue));
    const chosen = puzzle.globalClues.map((clue) => JSON.stringify(clue));
    assert.ok(chosen.every((clue) => global.includes(clue)), seed);
    assert.equal(new Set(chosen).size, chosen.length, seed);
  }
});

test("ALG: de kandidaten zijn gevarieerd: verschillende puzzels, minstens tien clue-typen, ontkende clues en globale clues", () => {
  assert.equal(new Set(CANDIDATES.map(({ puzzle }) => serializePuzzle(puzzle))).size, CANDIDATES.length);
  const clues = CANDIDATES.flatMap(({ puzzle }) => clueRefs(puzzle).map(({ clue }) => clue));
  const types = new Set(clues.map((clue) => clue.type));
  assert.ok(types.size >= 10, `${types.size} clue-typen: ${[...types].join(", ")}`);
  assert.ok(clues.some((clue) => "negated" in clue && clue.negated === true));
  assert.ok(CANDIDATES.some(({ puzzle }) => puzzle.globalClues.length > 0));
});

test("G-1: dezelfde seed geeft twee keer een bytegelijke puzzel en oplossing", () => {
  // De eerste aanroep staat in RESULTS; de aanroepen voor de andere seeds en een andere
  // rastergrootte ertussen laten geen toestand achter.
  const first = RESULTS[2]!;
  generateCandidate("6c:3", "makkelijk", { size: 4 });
  const second = generateCandidate("6c:3", "makkelijk");
  assert.ok(first.ok && second.ok);
  assert.equal(serializePuzzle(second.puzzle), serializePuzzle(first.puzzle));
  assert.equal(serializeSolution(second.solution), serializeSolution(first.solution));
  assert.notEqual(second.puzzle, first.puzzle);

  // Ook op een kleiner raster en met minder clue-typen, en ook als de seed geen kandidaat geeft.
  // Met drie typen vraagt G-9 bij N = 4 alle drie in elke kandidaat; G-NO-EMPTY is daar zelden nodig, C-ROOM vaak.
  const params = { size: 4, clueTypes: ["C-DIR", "C-BESIDE", "C-ROOM"] as const };
  const outcomes = SEEDS.map((seed) => generateCandidate(seed, "makkelijk", params));
  assert.deepEqual(
    SEEDS.map((seed) => generateCandidate(seed, "makkelijk", params)),
    outcomes,
  );
  assert.ok(outcomes.some((outcome) => outcome.ok));
  const none = generateCandidate("6c:3", "makkelijk", { clueTypes: ["C-ALONE"] });
  assert.equal(none.ok, false);
  assert.deepEqual(generateCandidate("6c:3", "makkelijk", { clueTypes: ["C-ALONE"] }), none);
});

test("G-4: puzzel en oplossing van een kandidaat zijn serialiseerbaar: inlezen van de geserialiseerde tekst geeft hetzelfde terug", () => {
  for (const { seed, puzzle, solution } of CANDIDATES) {
    assert.deepEqual(parsePuzzle(serializePuzzle(puzzle)), { ok: true, value: puzzle }, seed);
    assert.deepEqual(parseSolution(serializeSolution(solution)), { ok: true, value: solution }, seed);
  }
});

test("ALG: de generator gebruikt geen toevalsbron of klok buiten de seed: Math.random en Date.now mogen een fout gooien", (t) => {
  const forbidden = (name: string) => () => {
    throw new Error(`${name} is aangeroepen`);
  };
  const expected = generateCandidate("6c:1", "makkelijk", { size: 5 });
  assert.equal(expected.ok, true);
  t.mock.method(Math, "random", forbidden("Math.random"));
  t.mock.method(Date, "now", forbidden("Date.now"));
  assert.throws(() => Math.random(), /Math\.random is aangeroepen/);
  assert.throws(() => Date.now(), /Date\.now is aangeroepen/);

  assert.deepEqual(generateCandidate("6c:1", "makkelijk", { size: 5 }), expected);
});

for (const size of [4, 5]) {
  test(`R-GRID-2: de generator maakt ook kandidaten van ${size}×${size}: ze halen alle eisen van §5 en zakken bij de publicatiepoort alleen op N = 6`, { timeout: 300_000 }, () => {
    const seeds = SEEDS.slice(0, 10);
    const { candidates } = candidatesOf(seeds, size);
    assert.ok(candidates.length >= 8, `${candidates.length} van de ${seeds.length} seeds geven een kandidaat`);
    for (const { seed, puzzle, solution } of candidates) {
      assert.equal(puzzle.size, size, seed);
      const verdict = verifyPuzzle(puzzle);
      assert.deepEqual(verdict.passed, [...REQUIREMENTS], seed);
      assert.deepEqual(verdict.failed, [], seed);
      assert.deepEqual(verdict.notChecked, [], seed);
      assert.deepEqual(solution, verdict.solution, seed);
      assert.deepEqual(
        publicationErrors(puzzle).map(({ rule }) => rule),
        ["R-GRID-2"],
        seed,
      );
      // G-7: ook hier is de enige clue van een verdachte nodig.
      for (const { ref } of clueRefs(puzzle)) {
        assert.equal(solve(withoutClue(puzzle, ref), 2).solved, false, `${seed}: ${JSON.stringify(ref)} is overbodig`);
      }
    }
  });
}

test("R-GRID-2: een rastergrootte buiten 4 tot en met 6 geeft een fout met regel-ID R-GRID-2", () => {
  for (const size of [3, 7]) {
    assert.throws(
      () => generateCandidate("6c:1", "makkelijk", { size }),
      (error) => error instanceof GeneratorError && error.rule === "R-GRID-2",
    );
  }
});

test("D-4: de knoppen van het bord, de clue-typen en de grenzen van G-9 gaan door naar generateBoard, candidateClues en de keuze van clues, en params verandert niet", () => {
  const params = Object.freeze({
    size: 5,
    minRooms: 5,
    maxRooms: 5,
    minObjects: 2,
    maxObjects: 2,
    clueTypes: Object.freeze(["C-ROW", "C-COL", "C-ROOM", "G-EMPTY-ROOM"] as const),
    // G-9: met alleen deze typen zijn er vaak meer dan 2 clues van het type C-ROW of C-COL nodig,
    // en een minimale puzzel gebruikt zelden alle vier de typen.
    maxRowColClues: 5,
    minClueTypes: 2,
  });
  let found = 0;
  for (const seed of SEEDS.slice(0, 5)) {
    const result = generateCandidate(seed, "makkelijk", params);
    if (!result.ok) {
      continue;
    }
    found++;
    assert.equal(result.puzzle.size, 5, seed);
    assert.equal(result.puzzle.rooms.length, 5, seed);
    assert.equal(result.puzzle.objects.length, 2, seed);
    for (const { clue } of clueRefs(result.puzzle)) {
      assert.ok(params.clueTypes.some((type) => type === clue.type), `${seed}: ${clue.type}`);
    }
    const rowCol = clueRefs(result.puzzle).filter(({ clue }) => clue.type === "C-ROW" || clue.type === "C-COL").length;
    assert.ok(rowCol <= params.maxRowColClues, `${seed}: ${rowCol} clues van het type C-ROW of C-COL`);
    assert.equal(solve(result.puzzle, 2).solved, true, seed);
  }
  assert.ok(found >= 3, `${found} van de 5 seeds geven een kandidaat`);
  // `clueTypes: undefined` is hetzelfde als geen clueTypes.
  assert.deepEqual(generateCandidate("6c:1", "makkelijk", { clueTypes: undefined }), RESULTS[0]);
});

test("R-CLUE-0: zonder bruikbare clues voor verdachten is er geen kandidaat: ok is false met een reden die R-CLUE-0 noemt, zonder exceptie", () => {
  const result = generateCandidate("6c:1", "makkelijk", { clueTypes: ["G-NO-EMPTY"] });
  assert.equal(result.ok, false);
  assert.ok(!result.ok);
  assert.match(result.reason, /R-CLUE-0/);
  assert.deepEqual(Object.keys(result).sort(), ["ok", "reason"]);

  // Ook zonder enig clue-type, en met alleen globale typen.
  for (const clueTypes of [[], ["G-COUNT-ROOM", "G-EMPTY-ROOM", "G-NO-EMPTY"]] as const) {
    const other = generateCandidate("6c:2", "makkelijk", { clueTypes });
    assert.ok(!other.ok);
    assert.match(other.reason, /R-CLUE-0/);
  }
});

test("D-3: lossen de toegestane clue-typen het bord niet op met denkstappen van hoogstens twee clues, dan is ok false met een reden die D-3 noemt", () => {
  // "Was (niet) alleen" zegt alleen iets over het aantal personen in een kamer: dat legt geen cel vast.
  const result = generateCandidate("6c:1", "makkelijk", { clueTypes: ["C-ALONE"] });
  assert.ok(!result.ok);
  assert.match(result.reason, /D-3/);
});

test("D-1: in v1 maakt de generator alleen makkelijk: gemiddeld, moeilijk en een andere waarde geven een fout met regel-ID D-1", () => {
  for (const difficulty of ["gemiddeld", "moeilijk", "Makkelijk", "", undefined]) {
    assert.throws(
      () => generateCandidate("6c:1", difficulty as Difficulty),
      (error) => error instanceof GeneratorError && error.rule === "D-1" && error.message.startsWith("D-1: "),
      String(difficulty),
    );
  }
  // De graad wordt vóór de knoppen gecontroleerd.
  assert.throws(
    () => generateCandidate("6c:1", "moeilijk", { size: 7 }),
    (error) => error instanceof GeneratorError && error.rule === "D-1",
  );
});

/**
 * Knoppen waarbij generateBoard soms geen bord vindt, zoals in de test van generateBoard: op
 * 4×4 met 14 kamers geeft ongeveer 1 op de 300 seeds geen bord.
 */
const HARD_PARAMS = Object.freeze({ size: 4, minRooms: 14, maxRooms: 14 });

/**
 * De eerste seed waarbij generateBoard met `HARD_PARAMS` geen bord vindt, met de melding van
 * die fout. De test zoekt hem zelf, zodat hij niet aan één toevallige seed hangt.
 */
let withoutBoard: { seed: string; message: string } | undefined;
function seedWithoutBoard(): { seed: string; message: string } {
  for (let index = 1; index <= 2000 && withoutBoard === undefined; index++) {
    const seed = `geen-bord:${index}`;
    try {
      generateBoard(seed, HARD_PARAMS);
    } catch (error) {
      assert.ok(error instanceof NoBoardError, `${seed}: ${String(error)}`);
      withoutBoard = { seed, message: error.message };
    }
  }
  assert.ok(withoutBoard !== undefined, "geen van de 2000 seeds gaf geen bord");
  return withoutBoard;
}

test("ALG: vindt generateBoard geen bord, dan is ok false met die reden en volgt er geen exceptie", () => {
  const { seed, message } = seedWithoutBoard();
  assert.match(message, /^geen bord gevonden/);
  assert.deepEqual(generateCandidate(seed, "makkelijk", HARD_PARAMS), { ok: false, reason: message });
  // Dezelfde seed geeft met de gewone knoppen voor 4×4 een kandidaat of een andere reden.
  const usual = generateCandidate(seed, "makkelijk", { size: 4 });
  assert.ok(usual.ok || !usual.reason.startsWith("geen bord gevonden"));
});

test("ALG: andere fouten dan 'geen bord' worden niet geslikt: een ongeldige knop, een onbekend clue-type en een fout in de toevalsbron komen als exceptie naar buiten", (t) => {
  assert.throws(() => generateCandidate("6c:1", "makkelijk", { minRooms: 1 }), RangeError);
  assert.throws(() => generateCandidate("6c:1", "makkelijk", { maxObjectCells: 0 }), RangeError);
  assert.throws(
    () => generateCandidate("6c:1", "makkelijk", { clueTypes: ["R-KILL-1" as "C-ROOM"] }),
    (error) => error instanceof RangeError && /clueTypes/.test(error.message),
  );
  // Een onbekend clue-type is een fout van de aanroeper, ook bij een seed zonder bord.
  assert.throws(
    () => generateCandidate(seedWithoutBoard().seed, "makkelijk", { ...HARD_PARAMS, clueTypes: ["C-NIETS" as "C-ROOM"] }),
    (error) => error instanceof RangeError && /clueTypes/.test(error.message),
  );

  // Een gewone Error uit het maken van het bord is een bug, geen afgekeurde poging (G-3).
  t.mock.method(Math, "imul", () => {
    throw new Error("kapot");
  });
  assert.throws(() => generateBoard("6c:1"), /^Error: kapot$/);
  assert.throws(() => generateCandidate("6c:1", "makkelijk"), /^Error: kapot$/);
});
