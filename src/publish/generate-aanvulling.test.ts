import { test, mock } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import type { CandidateResult } from "../generator/generate-candidate.js";
import { GeneratorError } from "../generator/params.js";
import { parsePuzzle, serializePuzzle, type Difficulty, type Puzzle } from "../model/puzzle.js";
import { parseSolution, serializeSolution, type Solution } from "../model/solution.js";
import { loadGoldenFixtures, withoutClue, type GoldenFixture } from "../verifier/golden-fixtures.js";
import { generate, PublicationError, type GenerateOptions, type RejectedAttempt } from "./generate.js";
import { MEDIUM_SNAPSHOT_SEEDS, SNAPSHOT_SEEDS, snapshotName } from "./snapshot-seeds.js";

/*
 * Aanvulling op generate.test.ts voor story 6d (G-3, S-3, V53, V54, V65): gevallen die de
 * eerste testronde niet raakt. Hij gebruikt waar het kan het 4×4-bord tuinhuis-4x4: dat haalt
 * alle eisen van §5 en de deductie-solver lost het op, alleen de publicatiepoort (R-GRID-2)
 * houdt het tegen. Een poging kost daar milliseconden in plaats van het driekwart seconde van
 * een 6×6-bord, zodat deze tests de testduur in CI nauwelijks verhogen.
 */

const GOLDEN = loadGoldenFixtures();

function golden(name: string): GoldenFixture {
  const fixture = GOLDEN.find((candidate) => candidate.name === name);
  assert.ok(fixture, `golden fixture ${name} ontbreekt`);
  return fixture;
}

function candidateOf(name: string): Extract<CandidateResult, { ok: true }> {
  const { puzzle, solution } = golden(name);
  return { ok: true, puzzle: structuredClone(puzzle), solution: structuredClone(solution) };
}

function scripted(...results: CandidateResult[]): {
  seeds: string[];
  difficulties: Difficulty[];
  candidate: (seed: string, difficulty: Difficulty) => CandidateResult;
} {
  const seeds: string[] = [];
  const difficulties: Difficulty[] = [];
  return {
    seeds,
    difficulties,
    candidate: (seed, difficulty) => {
      seeds.push(seed);
      difficulties.push(difficulty);
      return results[Math.min(seeds.length, results.length) - 1]!;
    },
  };
}

function failureOf(run: () => unknown): PublicationError {
  try {
    run();
  } catch (error) {
    assert.ok(error instanceof PublicationError, `verwacht een PublicationError, kreeg ${String(error)}`);
    return error;
  }
  return assert.fail("generate gaf een uitkomst in plaats van hard te falen");
}

const rulesOf = (attempt: RejectedAttempt): string[] => attempt.reasons.map((reason) => reason.rule);

const NO_PUZZLE: CandidateResult = { ok: false, reason: "geen bord" };

// --- Pogingen (G-3, V53, V54) -------------------------------------------------------------

test("G-3: de afgeleide seeds zijn letterlijk seed + ':' + n, ook bij een seed met dubbele punt of een lege seed (V53)", () => {
  for (const seed of ["daily-murdoku:2026-12-15", "a:b", "", "x:1"]) {
    const { seeds, difficulties, candidate } = scripted(NO_PUZZLE);
    failureOf(() => generate(seed, "makkelijk", { candidate, maxAttempts: 3 }));
    assert.deepEqual(seeds, [seed, `${seed}:1`, `${seed}:2`], JSON.stringify(seed));
    // D-5: elke poging krijgt de gevraagde graad.
    assert.deepEqual(difficulties, ["makkelijk", "makkelijk", "makkelijk"], JSON.stringify(seed));
  }
});

test("G-3: met maxAttempts 3 telt de derde poging nog mee, en een vierde is er niet (V53)", () => {
  const lastChance = scripted(NO_PUZZLE, candidateOf("tuinhuis-4x4"), candidateOf("landhuis-6x6"));
  const published = generate("s", "makkelijk", { candidate: lastChance.candidate, maxAttempts: 3 });
  assert.equal(published.attempt, 3);
  assert.deepEqual(lastChance.seeds, ["s", "s:1", "s:2"]);

  // Is alleen de vierde poging goed, dan faalt generate met maximum 3, zonder s:3 te proberen.
  const tooLate = scripted(NO_PUZZLE, NO_PUZZLE, NO_PUZZLE, candidateOf("landhuis-6x6"));
  const error = failureOf(() => generate("s", "makkelijk", { candidate: tooLate.candidate, maxAttempts: 3 }));
  assert.deepEqual(tooLate.seeds, ["s", "s:1", "s:2"]);
  assert.equal(error.rejected.length, 3);
});

test("G-3: een groot maximum wordt volledig benut, met doorlopende nummers (s:24 is de 25e poging)", () => {
  const { seeds, candidate } = scripted(NO_PUZZLE);
  failureOf(() => generate("s", "makkelijk", { candidate, maxAttempts: 25 }));
  assert.equal(seeds.length, 25);
  assert.deepEqual(
    seeds,
    ["s", ...Array.from({ length: 24 }, (_, index) => `s:${index + 1}`)],
  );
});

test("G-3: gemengde afkeuringen staan in volgorde in rejected: eerst geen puzzel (V54), dan de publicatiepoort, dan goed", () => {
  const { seeds, candidate } = scripted(
    { ok: false, reason: "D-3: geen puzzel gevonden" },
    candidateOf("tuinhuis-4x4"),
    candidateOf("landhuis-6x6"),
  );
  const published = generate("s", "makkelijk", { candidate });
  assert.deepEqual(seeds, ["s", "s:1", "s:2"]);
  assert.equal(published.attempt, 3);
  assert.equal(published.rejected.length, 2);
  assert.deepEqual(published.rejected[0], {
    seed: "s",
    candidate: false,
    reasons: [{ rule: "G-3", message: "D-3: geen puzzel gevonden" }],
  });
  assert.equal(published.rejected[1]!.seed, "s:1");
  assert.equal(published.rejected[1]!.candidate, true);
  assert.deepEqual(rulesOf(published.rejected[1]!), ["R-GRID-2"]);
  assert.deepEqual(published.puzzle, golden("landhuis-6x6").puzzle);
});

test("G-3: elke afgekeurde poging heeft minstens één reden met regel-ID en toelichting, ook bij hard falen", () => {
  const { candidate } = scripted(NO_PUZZLE, candidateOf("tuinhuis-4x4"));
  const error = failureOf(() => generate("s", "makkelijk", { candidate, maxAttempts: 4 }));
  assert.equal(error.rejected.length, 4);
  for (const attempt of error.rejected) {
    assert.ok(attempt.reasons.length > 0, attempt.seed);
    for (const reason of attempt.reasons) {
      assert.match(reason.rule, /^[A-Z][A-Za-z0-9-]*$/);
      assert.notEqual(reason.message.trim(), "");
    }
  }
});

test("ALG: twee aanroepen delen geen rejected-lijst, en een bevroren options-object is geen probleem", () => {
  const { candidate } = scripted(NO_PUZZLE);
  const options: GenerateOptions = Object.freeze({ candidate, maxAttempts: 2 });
  const first = failureOf(() => generate("s", "makkelijk", options));
  const second = failureOf(() => generate("s", "makkelijk", options));
  assert.notEqual(first.rejected, second.rejected);
  assert.equal(first.rejected.length, 2);
  assert.equal(second.rejected.length, 2);
  assert.deepEqual(Object.keys(options).sort(), ["candidate", "maxAttempts"]);
});

test("D-1: een andere graad dan makkelijk of gemiddeld, ook met een andere schrijfwijze, geeft D-1 zonder poging", () => {
  for (const difficulty of ["extreem", "Makkelijk", "", "makkelijk ", "Gemiddeld"]) {
    const { seeds, candidate } = scripted(candidateOf("tuinhuis-4x4"));
    assert.throws(
      () => generate("s", difficulty as Difficulty, { candidate }),
      (error: unknown) => error instanceof GeneratorError && error.rule === "D-1",
      JSON.stringify(difficulty),
    );
    assert.deepEqual(seeds, [], JSON.stringify(difficulty));
  }
});

// --- Publicatiepoort en verifier ----------------------------------------------------------

/** Een kandidaat van `landhuis-6x6` na een wijziging, bedoeld om alleen de verifier of de poort te raken. */
function landhuisMutated(mutate: (puzzle: Puzzle) => void): CandidateResult {
  const candidate = candidateOf("landhuis-6x6");
  mutate(candidate.puzzle);
  return candidate;
}

function rejectionOf(candidate: CandidateResult, solveCalls?: { count: number }): RejectedAttempt {
  const { candidate: provide } = scripted(candidate);
  const error = failureOf(() =>
    generate("s", "makkelijk", {
      candidate: provide,
      maxAttempts: 1,
      ...(solveCalls === undefined
        ? {}
        : {
            solve: () => {
              solveCalls.count++;
              return { solved: false };
            },
          }),
    }),
  );
  assert.equal(error.rejected.length, 1);
  return error.rejected[0]!;
}

test("R-NAME-2: een persoonsnaam buiten de namenlijst en een naam met het verkeerde geslacht worden afgekeurd", () => {
  // Op het 4×4-bord (goedkoop) staat R-GRID-2 er ook bij; de test kijkt of R-NAME-2 erbij staat.
  const renamed = candidateOf("tuinhuis-4x4");
  renamed.puzzle.persons.find((person) => person.name === "Bram")!.name = "Brammetje";
  const unlisted = rejectionOf(renamed);
  assert.ok(rulesOf(unlisted).includes("R-NAME-2"), rulesOf(unlisted).join(", "));
  assert.ok(unlisted.reasons.some((reason) => reason.message.includes("Brammetje")));

  const wrongGender = rejectionOf(
    landhuisMutated((puzzle) => {
      // Henk staat in de lijst als man.
      puzzle.persons.find((person) => person.name === "Henk")!.gender = "v";
    }),
  );
  assert.ok(rulesOf(wrongGender).includes("R-NAME-2"), rulesOf(wrongGender).join(", "));
});

test("D-1: een kandidaat zonder of met een ongeldige difficulty wordt afgekeurd met V-DIFFICULTY (V34)", () => {
  for (const value of [undefined, "extreem", "Makkelijk"]) {
    const rejection = rejectionOf(
      landhuisMutated((puzzle) => {
        if (value === undefined) {
          delete (puzzle as Partial<Puzzle>).difficulty;
        } else {
          (puzzle as { difficulty: unknown }).difficulty = value;
        }
      }),
    );
    assert.ok(rulesOf(rejection).includes("V-DIFFICULTY"), `${String(value)}: ${rulesOf(rejection).join(", ")}`);
  }
});

test("G-3: schendt een kandidaat de poort op alle drie punten, dan staan alle drie de regels erbij", () => {
  const candidate = candidateOf("tuinhuis-4x4");
  candidate.puzzle.difficulty = "moeilijk";
  candidate.puzzle.rooms[0]!.name = "Zolder";
  const rules = rulesOf(rejectionOf(candidate));
  for (const rule of ["R-GRID-2", "D-1", "R-NAME-2"]) {
    assert.ok(rules.includes(rule), `${rule} ontbreekt in ${rules.join(", ")}`);
  }
});

/*
 * Elke ongeldige kandidaat wordt afgekeurd met het regel-ID dat hij schendt, en de deductie-solver
 * komt er niet aan te pas (hij gaat uit van een puzzel zonder validatiefouten).
 */
const INVALID: Array<{ rule: string; mutate: (puzzle: Puzzle) => void }> = [
  {
    rule: "R-ROOM-3",
    mutate: (puzzle) => {
      puzzle.rooms[1]!.name = puzzle.rooms[0]!.name;
    },
  },
  {
    rule: "R-NAME-1",
    mutate: (puzzle) => {
      puzzle.persons[0]!.name = `${puzzle.persons[0]!.name} `;
    },
  },
  {
    rule: "R-CLUE-0",
    mutate: (puzzle) => {
      puzzle.persons.find((person) => person.name === "Henk")!.clues = [];
    },
  },
  {
    rule: "R-CLUE-5",
    mutate: (puzzle) => {
      puzzle.persons.find((person) => person.name === "Henk")!.clues = [{ type: "C-WITH", person: "Henk" }];
    },
  },
  {
    rule: "R-CLUE-8",
    mutate: (puzzle) => {
      puzzle.persons.find((person) => person.name === "Henk")!.clues = [{ type: "C-ROW", k: 6 }];
    },
  },
  {
    rule: "V-CLUE-NO-REVEAL",
    mutate: (puzzle) => {
      puzzle.persons.find((person) => person.name === "Henk")!.clues = [{ type: "C-WITH", person: "Lotte" }];
    },
  },
];

for (const { rule, mutate } of INVALID) {
  test(`${rule}: een kandidaat die ${rule} schendt wordt afgekeurd met dat regel-ID, zonder de solver aan te roepen`, () => {
    const solveCalls = { count: 0 };
    const rejection = rejectionOf(landhuisMutated(mutate), solveCalls);
    assert.ok(rulesOf(rejection).includes(rule), `${rule} ontbreekt in ${rulesOf(rejection).join(", ")}`);
    assert.equal(solveCalls.count, 0);
    assert.equal(rulesOf(rejection).includes("S-3"), false);
  });
}

test("V-UNIQUE: een kandidaat zonder een clue die nodig is voor de uniciteit wordt afgekeurd met V-UNIQUE", () => {
  const { puzzle, solution, neededClue } = golden("landhuis-6x6");
  const rejection = rejectionOf({ ok: true, puzzle: withoutClue(puzzle, neededClue), solution: structuredClone(solution) });
  assert.ok(rulesOf(rejection).includes("V-UNIQUE"), rulesOf(rejection).join(", "));
});

// --- S-3: kruiscontrole met de deductie-solver ---------------------------------------------

/** De poging met `tuinhuis-4x4` en een vervangende solver; de enige reden die de goede oplossing geeft is de poort. */
function tuinhuisWithSolver(
  deduction: (puzzle: Puzzle) => { solved: boolean; solution?: Solution } | undefined,
): RejectedAttempt {
  const { candidate } = scripted(candidateOf("tuinhuis-4x4"));
  const error = failureOf(() =>
    generate("s", "makkelijk", {
      candidate,
      maxAttempts: 1,
      solve: (puzzle) => deduction(puzzle) as ReturnType<NonNullable<GenerateOptions["solve"]>>,
    }),
  );
  return error.rejected[0]!;
}

function placements(overrides: Record<string, [number, number]>): Solution {
  const { solution } = golden("tuinhuis-4x4");
  return { formatVersion: 1, placements: { ...solution.placements, ...overrides } };
}

test("S-3: een kandidaat waarvan de echte deductie-solver dezelfde oplossing vindt, krijgt geen S-3 en niets anders dan de poort", () => {
  const { candidate } = scripted(candidateOf("tuinhuis-4x4"));
  const error = failureOf(() => generate("s", "makkelijk", { candidate, maxAttempts: 1 }));
  assert.deepEqual(rulesOf(error.rejected[0]!), ["R-GRID-2"]);
});

test("S-3: elk verschil met de oplossing van de verifier is een afkeuring: één rij, één kolom, verwisseld, een persoon te weinig of extra", () => {
  const { solution } = golden("tuinhuis-4x4");
  const [row, col] = solution.placements["Thijs"]!;
  const variants: Record<string, Solution> = {
    "andere rij": placements({ Thijs: [row + 1, col] }),
    "andere kolom": placements({ Thijs: [row, col + 1] }),
    verwisseld: placements({ Thijs: solution.placements["Noor"]!, Noor: solution.placements["Thijs"]! }),
    "een persoon te weinig": {
      formatVersion: 1,
      placements: Object.fromEntries(Object.entries(solution.placements).filter(([name]) => name !== "Thijs")),
    },
    "een persoon extra": placements({ Extra: [0, 0] }),
    "een andere naam": {
      formatVersion: 1,
      placements: Object.fromEntries(
        Object.entries(solution.placements).map(([name, cell]) => [name === "Thijs" ? "Thijs2" : name, cell]),
      ),
    },
  };
  for (const [label, deduction] of Object.entries(variants)) {
    const rejection = tuinhuisWithSolver(() => ({ solved: true, solution: deduction }));
    assert.deepEqual(rulesOf(rejection), ["R-GRID-2", "S-3"], label);
  }
});

test("S-3: een solver die zegt opgelost te zijn zonder oplossing, of die niets oplost, is een afkeuring", () => {
  assert.deepEqual(rulesOf(tuinhuisWithSolver(() => ({ solved: true }))), ["R-GRID-2", "S-3"]);
  assert.deepEqual(rulesOf(tuinhuisWithSolver(() => ({ solved: false }))), ["R-GRID-2", "S-3"]);
});

test("S-3: dezelfde oplossing met de plaatsingen in een andere sleutelvolgorde is geen verschil", () => {
  const { solution } = golden("tuinhuis-4x4");
  const reversed: Solution = {
    formatVersion: 1,
    placements: Object.fromEntries(Object.entries(solution.placements).reverse()),
  };
  assert.deepEqual(rulesOf(tuinhuisWithSolver(() => ({ solved: true, solution: reversed }))), ["R-GRID-2"]);
});

test("S-3: de solver krijgt per poging de puzzel van die poging, met k = 2, en wordt bij elke kandidaat zonder validatiefouten één keer aangeroepen", () => {
  const calls: Array<{ rooms: number; k: number }> = [];
  const { candidate } = scripted(candidateOf("tuinhuis-4x4"), NO_PUZZLE, candidateOf("tuinhuis-4x4"));
  failureOf(() =>
    generate("s", "makkelijk", {
      candidate,
      maxAttempts: 3,
      solve: (puzzle, k) => {
        calls.push({ rooms: puzzle.rooms.length, k });
        return { solved: false };
      },
    }),
  );
  // Een poging zonder puzzel gaat niet naar de solver.
  assert.deepEqual(calls, [
    { rooms: 3, k: 2 },
    { rooms: 3, k: 2 },
  ]);
});

test("G-3: de oplossing van de generator die op één cel of in één persoon afwijkt van de verifier, wordt afgekeurd", () => {
  const { solution } = golden("tuinhuis-4x4");
  const [row, col] = solution.placements["Thijs"]!;
  const wrong: Record<string, Solution> = {
    "andere rij": placements({ Thijs: [row + 1, col] }),
    "andere kolom": placements({ Thijs: [row, col + 1] }),
    verwisseld: placements({ Thijs: solution.placements["Noor"]!, Noor: solution.placements["Thijs"]! }),
    "een persoon te weinig": {
      formatVersion: 1,
      placements: Object.fromEntries(Object.entries(solution.placements).filter(([name]) => name !== "Thijs")),
    },
  };
  for (const [label, given] of Object.entries(wrong)) {
    const candidate = candidateOf("tuinhuis-4x4");
    candidate.solution = given;
    const { candidate: provide } = scripted(candidate);
    const error = failureOf(() => generate("s", "makkelijk", { candidate: provide, maxAttempts: 1 }));
    assert.deepEqual(rulesOf(error.rejected[0]!), ["R-GRID-2", "G-3"], label);
  }
});

// --- Echte generator ----------------------------------------------------------------------

/*
 * G-1: de uitkomst hangt alleen van de seed af, niet van Math.random of de klok. Zou de generator
 * of generate er iets van gebruiken, dan faalt deze test: Math.random gooit, en de klok staat op
 * een andere dag dan toen de snapshots werden gemaakt. Snapshot 2 is de goedkoopste seed.
 */
const SNAPSHOT_DIR = new URL("../../src/fixtures/snapshots/", import.meta.url);
const readSnapshot = (seed: string, suffix: ".puzzle.json" | ".solution.json"): string =>
  readFileSync(new URL(`${snapshotName(seed)}${suffix}`, SNAPSHOT_DIR), "utf8");

test("G-1: generate gebruikt geen Math.random en geen klok: met een gooiende Math.random en een andere datum is de uitkomst gelijk aan de snapshot", () => {
  const seed = SNAPSHOT_SEEDS[1];
  mock.method(Math, "random", () => {
    throw new Error("Math.random is niet toegestaan in generate (G-1)");
  });
  mock.timers.enable({ apis: ["Date"], now: Date.UTC(2031, 6, 4, 12, 0, 0) });
  try {
    const { puzzle, solution } = generate(seed, "makkelijk");
    assert.equal(`${serializePuzzle(puzzle)}\n`, readSnapshot(seed, ".puzzle.json"));
    assert.equal(`${serializeSolution(solution)}\n`, readSnapshot(seed, ".solution.json"));
  } finally {
    mock.timers.reset();
    mock.restoreAll();
  }
});

// --- Snapshots (V58, V65) -------------------------------------------------------------------

test("UI-PREVIEW: de snapshotmap bevat precies een puzzel- en een oplossingsbestand per snapshotseed, plus de README, en niets anders", () => {
  const expected = [
    "README.md",
    ...[...SNAPSHOT_SEEDS, ...MEDIUM_SNAPSHOT_SEEDS].flatMap((seed) => [`${snapshotName(seed)}.puzzle.json`, `${snapshotName(seed)}.solution.json`]),
  ].sort();
  assert.deepEqual(readdirSync(SNAPSHOT_DIR).sort(), expected);
  assert.ok(SNAPSHOT_SEEDS.length >= 3);
  assert.equal(new Set(SNAPSHOT_SEEDS).size, SNAPSHOT_SEEDS.length);
  for (const seed of SNAPSHOT_SEEDS) {
    assert.equal(seed.startsWith("daily-murdoku:"), false, seed);
    assert.equal(typeof seed, "string");
  }
});

test("G-4: elke snapshot is een geldig formaatbestand: de puzzel bevat geen oplossing, en de oplossing plaatst elke persoon één keer", () => {
  const seeds: readonly string[] = [...SNAPSHOT_SEEDS, ...MEDIUM_SNAPSHOT_SEEDS];
  const puzzles = seeds.map((seed) => readSnapshot(seed, ".puzzle.json"));
  for (const [index, seed] of seeds.entries()) {
    const puzzleJson = puzzles[index]!;
    const parsedPuzzle = parsePuzzle(puzzleJson);
    assert.ok(parsedPuzzle.ok, seed);
    assert.equal(puzzleJson.includes('"placements"'), false, seed);
    assert.equal(puzzleJson.includes('"solution"'), false, seed);
    assert.equal(parsedPuzzle.value.size, 6, seed);
    assert.equal(parsedPuzzle.value.difficulty, index < SNAPSHOT_SEEDS.length ? "makkelijk" : "gemiddeld", seed);

    const parsedSolution = parseSolution(readSnapshot(seed, ".solution.json"));
    assert.ok(parsedSolution.ok, seed);
    assert.equal(parsedSolution.value.formatVersion, 1);
    assert.deepEqual(
      Object.keys(parsedSolution.value.placements).sort(),
      parsedPuzzle.value.persons.map((person) => person.name).sort(),
      seed,
    );
  }
  // De snapshotseeds geven verschillende puzzels: anders bewijzen ze maar één geval.
  assert.equal(new Set(puzzles).size, puzzles.length);
});

test("UI-PREVIEW: een snapshot staat niet in de map van de golden fixtures", () => {
  const golden = readdirSync(new URL("../../src/fixtures/golden/", import.meta.url));
  for (const seed of [...SNAPSHOT_SEEDS, ...MEDIUM_SNAPSHOT_SEEDS]) {
    assert.equal(
      golden.some((file) => file.startsWith(snapshotName(seed))),
      false,
      seed,
    );
  }
});
