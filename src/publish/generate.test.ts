import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import type { CandidateResult } from "../generator/generate-candidate.js";
import { GeneratorError } from "../generator/params.js";
import { parsePuzzle, puzzleFormatErrors, serializePuzzle, type Difficulty, type Puzzle } from "../model/puzzle.js";
import { parseSolution, serializeSolution, solutionFormatErrors, type Solution } from "../model/solution.js";
import { solve } from "../solver/solve.js";
import { loadGoldenFixtures, type GoldenFixture } from "../verifier/golden-fixtures.js";
import { publicationErrors } from "../verifier/publication.js";
import { REQUIREMENTS, verifyPuzzle } from "../verifier/verify.js";
import { DEFAULT_MAX_ATTEMPTS, generate, PublicationError, type RejectedAttempt } from "./generate.js";
import { MEDIUM_SNAPSHOT_SEEDS, SNAPSHOT_SEEDS, snapshotName } from "./snapshot-seeds.js";

/*
 * Story 6d: generate(seed, difficulty, options?) geeft alleen een puzzel terug die de
 * onafhankelijke verifier, de publicatiepoort en de kruiscontrole met de deductie-solver
 * goedkeuren (G-3, S-3). Anders probeert hij afgeleide seeds en faalt hij ten slotte hard.
 *
 * De tests met een vervangende kandidaatgenerator gebruiken de golden fixtures als kandidaat:
 * landhuis-6x6 komt overal door, atelier-6x6 haalt V-DIFFICULTY niet en tuinhuis-4x4 is geen
 * 6×6 (zie de README in src/fixtures/golden/).
 */

const GOLDEN = loadGoldenFixtures();

function golden(name: string): GoldenFixture {
  const fixture = GOLDEN.find((candidate) => candidate.name === name);
  assert.ok(fixture, `golden fixture ${name} ontbreekt`);
  return fixture;
}

function candidateOf(name: string): CandidateResult {
  const { puzzle, solution } = golden(name);
  return { ok: true, puzzle: structuredClone(puzzle), solution: structuredClone(solution) };
}

/** Een kandidaatgenerator die bij poging `i` de uitkomst `results[i]` geeft (de laatste blijft gelden), en zijn seeds bijhoudt. */
function scripted(...results: CandidateResult[]): {
  seeds: string[];
  candidate: (seed: string, difficulty: Difficulty) => CandidateResult;
} {
  const seeds: string[] = [];
  return {
    seeds,
    candidate: (seed) => {
      seeds.push(seed);
      return results[Math.min(seeds.length, results.length) - 1]!;
    },
  };
}

/** De fout waarmee `generate` hard faalt; faalt de test als `generate` iets teruggeeft of iets anders gooit. */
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

// Eén echte aanroep, gedeeld door de tests over een gepubliceerde puzzel.
const PUBLISHED_SEED = "daily-murdoku:2026-12-15";
const PUBLISHED = generate(PUBLISHED_SEED, "makkelijk");

test("G-3: een gepubliceerde puzzel haalt alle 12 eisen van de verifier en komt door de publicatiepoort", () => {
  const verdict = verifyPuzzle(PUBLISHED.puzzle);
  assert.equal(REQUIREMENTS.length, 12);
  assert.deepEqual(verdict.passed, [...REQUIREMENTS]);
  assert.deepEqual(verdict.failed, []);
  assert.deepEqual(verdict.notChecked, []);
  assert.deepEqual(verdict.errors, []);
  assert.deepEqual(publicationErrors(PUBLISHED.puzzle), []);
});

test("S-3: de oplossing van solve(puzzle, 2), die van de verifier en de teruggegeven oplossing zijn gelijk", () => {
  const deduction = solve(PUBLISHED.puzzle, 2);
  assert.equal(deduction.solved, true);
  assert.deepEqual(deduction.solution, PUBLISHED.solution);
  assert.deepEqual(verifyPuzzle(PUBLISHED.puzzle).solution, PUBLISHED.solution);
});

test("G-3: keurt de verifier de eerste poging goed, dan is attempt 1 en is er niets afgekeurd", () => {
  const { seeds, candidate } = scripted(candidateOf("landhuis-6x6"));
  const published = generate("s", "makkelijk", { candidate });
  assert.deepEqual(seeds, ["s"]);
  assert.equal(published.attempt, 1);
  assert.deepEqual(published.rejected, []);
  assert.deepEqual(published.puzzle, golden("landhuis-6x6").puzzle);
  assert.deepEqual(published.solution, golden("landhuis-6x6").solution);
});

test("G-3: na een afkeuring volgen de afgeleide seeds seed:1 en seed:2, en attempt telt alle pogingen", () => {
  const { seeds, candidate } = scripted(
    candidateOf("atelier-6x6"),
    candidateOf("atelier-6x6"),
    candidateOf("landhuis-6x6"),
  );
  const published = generate("s", "makkelijk", { candidate });
  assert.deepEqual(seeds, ["s", "s:1", "s:2"]);
  assert.equal(published.attempt, 3);
  assert.deepEqual(published.puzzle, golden("landhuis-6x6").puzzle);
  assert.deepEqual(
    published.rejected.map((attempt) => attempt.seed),
    ["s", "s:1"],
  );
  for (const attempt of published.rejected) {
    assert.equal(attempt.candidate, true);
    assert.ok(rulesOf(attempt).includes("V-DIFFICULTY"), attempt.seed);
  }
});

test("G-3: een poging zonder puzzel telt als afgekeurde poging, met de reden van de generator (V54)", () => {
  const { seeds, candidate } = scripted(
    { ok: false, reason: "D-3: geen puzzel gevonden" },
    candidateOf("landhuis-6x6"),
  );
  const published = generate("s", "makkelijk", { candidate });
  assert.deepEqual(seeds, ["s", "s:1"]);
  assert.equal(published.attempt, 2);
  assert.deepEqual(published.rejected, [
    { seed: "s", candidate: false, reasons: [{ rule: "G-3", message: "D-3: geen puzzel gevonden" }] },
  ]);
});

test("G-3: na maxAttempts pogingen zonder goedgekeurde puzzel faalt generate hard met regel-ID G-3 en de reden per poging", () => {
  const { seeds, candidate } = scripted({ ok: false, reason: "geen bord" });
  const error = failureOf(() => generate("s", "makkelijk", { candidate, maxAttempts: 4 }));
  assert.equal(error.rule, "G-3");
  assert.ok(error.message.startsWith("G-3: "), error.message);
  // Het maximum telt alle pogingen, ook de eerste en ook een poging zonder puzzel (V53, V54).
  assert.deepEqual(seeds, ["s", "s:1", "s:2", "s:3"]);
  assert.deepEqual(
    error.rejected,
    seeds.map((seed) => ({ seed, candidate: false, reasons: [{ rule: "G-3", message: "geen bord" }] })),
  );
  for (const seed of seeds) {
    assert.ok(error.message.includes(JSON.stringify(seed)), seed);
  }
  assert.ok(error.message.includes("geen bord"));
  // Er komt geen puzzel mee, in welke vorm ook (G-3: "publiceert hij niets").
  assert.equal("puzzle" in error, false);
  assert.equal("solution" in error, false);
});

test("G-3: met maxAttempts 1 is er alleen de poging met seed zelf", () => {
  const { seeds, candidate } = scripted(candidateOf("atelier-6x6"));
  const error = failureOf(() => generate("s", "makkelijk", { candidate, maxAttempts: 1 }));
  assert.deepEqual(seeds, ["s"]);
  assert.equal(error.rejected.length, 1);
});

test("G-3: zonder maxAttempts zijn er hoogstens 10 pogingen", () => {
  assert.equal(DEFAULT_MAX_ATTEMPTS, 10);
  const { seeds, candidate } = scripted({ ok: false, reason: "geen bord" });
  const error = failureOf(() => generate("s", "makkelijk", { candidate }));
  assert.equal(seeds.length, 10);
  assert.equal(seeds.at(-1), "s:9");
  assert.equal(error.rejected.length, 10);
});

test("R-GRID-2: een kandidaat van 4×4 komt niet door de publicatiepoort en wordt bij elke poging afgekeurd", () => {
  const { candidate } = scripted(candidateOf("tuinhuis-4x4"));
  const error = failureOf(() => generate("s", "makkelijk", { candidate, maxAttempts: 3 }));
  assert.equal(error.rule, "G-3");
  assert.equal(error.rejected.length, 3);
  for (const attempt of error.rejected) {
    // tuinhuis-4x4 haalt alle eisen van §5: alleen de poort houdt hem tegen.
    assert.deepEqual(rulesOf(attempt), ["R-GRID-2"], attempt.seed);
  }
});

test("R-NAME-2: een kandidaat met een kamer buiten de kamerlijst wordt bij elke poging afgekeurd", () => {
  const zolder = candidateOf("landhuis-6x6");
  assert.ok(zolder.ok);
  zolder.puzzle.rooms[0]!.name = "Zolder";
  const { candidate } = scripted(zolder);
  const error = failureOf(() => generate("s", "makkelijk", { candidate, maxAttempts: 3 }));
  assert.equal(error.rejected.length, 3);
  for (const attempt of error.rejected) {
    assert.deepEqual(rulesOf(attempt), ["R-NAME-2"], attempt.seed);
  }
});

test("D-1: een kandidaat met difficulty moeilijk wordt bij elke poging afgekeurd", () => {
  const hard = candidateOf("landhuis-6x6");
  assert.ok(hard.ok);
  hard.puzzle.difficulty = "moeilijk";
  const { candidate } = scripted(hard);
  const error = failureOf(() => generate("s", "makkelijk", { candidate, maxAttempts: 3 }));
  assert.equal(error.rejected.length, 3);
  for (const attempt of error.rejected) {
    assert.ok(rulesOf(attempt).includes("D-1"), attempt.seed);
  }
});

/** landhuis-6x6 als gemiddelde puzzel: de denkstappen met hoogstens twee clues lossen hem al op (D-5). */
function tooEasyCandidate(): CandidateResult {
  const candidate = candidateOf("landhuis-6x6");
  assert.ok(candidate.ok);
  candidate.puzzle.difficulty = "gemiddeld";
  return candidate;
}

test("V-DIFFICULTY: een gemiddelde kandidaat die de denkstappen met twee clues al oplossen, wordt afgekeurd, en de volgende afgeleide seed volgt (D-5, V53)", () => {
  const { seeds, candidate } = scripted(tooEasyCandidate(), candidateOf("villa-6x6"));
  const published = generate("s", "gemiddeld", { candidate });
  assert.deepEqual(seeds, ["s", "s:1"]);
  assert.equal(published.attempt, 2);
  assert.deepEqual(published.puzzle, golden("villa-6x6").puzzle);
  assert.deepEqual(published.solution, golden("villa-6x6").solution);
  assert.deepEqual(published.rejected.map(rulesOf), [["V-DIFFICULTY", "V-MINIMAL"]]);
});

test("S-3: bij gemiddeld vraagt de kruiscontrole de deductie-solver met k = 3, bij makkelijk met k = 2", () => {
  for (const [difficulty, name, expected] of [
    ["makkelijk", "landhuis-6x6", 2],
    ["gemiddeld", "villa-6x6", 3],
  ] as const) {
    const ks: number[] = [];
    generate("s", difficulty, {
      candidate: () => candidateOf(name),
      solve: (puzzle, k) => {
        ks.push(k);
        return solve(puzzle, k);
      },
    });
    assert.deepEqual(ks, [expected], difficulty);
  }
});

test("D-5: een kandidaat van een andere graad dan gevraagd wordt afgekeurd met regel-ID D-5, ook als hij op zijn eigen graad geldig is", () => {
  for (const [difficulty, name] of [
    ["gemiddeld", "landhuis-6x6"],
    ["makkelijk", "villa-6x6"],
  ] as const) {
    const error = failureOf(() => generate("s", difficulty, { candidate: () => candidateOf(name), maxAttempts: 1 }));
    assert.ok(rulesOf(error.rejected[0]!).includes("D-5"), `${difficulty}: ${rulesOf(error.rejected[0]!).join(", ")}`);
  }
});

test("D-1: generate met moeilijk geeft een fout met regel-ID D-1, zonder een poging te doen", () => {
  const { seeds, candidate } = scripted(candidateOf("landhuis-6x6"));
  assert.throws(
    () => generate("s", "moeilijk", { candidate }),
    (error: unknown) => error instanceof GeneratorError && error.rule === "D-1",
  );
  assert.deepEqual(seeds, []);
});

test("D-5: generate geeft de gevraagde graad door aan de kandidaatgenerator", () => {
  for (const [requested, name] of [
    ["makkelijk", "landhuis-6x6"],
    ["gemiddeld", "villa-6x6"],
  ] as const) {
    const difficulties: Difficulty[] = [];
    generate("s", requested, {
      candidate: (_seed, difficulty) => {
        difficulties.push(difficulty);
        return candidateOf(name);
      },
    });
    assert.deepEqual(difficulties, [requested]);
  }
});

test("S-3: geeft de deductie-solver een andere oplossing dan de verifier, dan is de puzzel afgekeurd met reden S-3", () => {
  const { puzzle, solution, alternativeSolution } = golden("landhuis-6x6");
  assert.notDeepEqual(alternativeSolution, solution);
  const calls: Array<{ puzzle: Puzzle; k: number }> = [];
  const { candidate } = scripted(candidateOf("landhuis-6x6"));
  const error = failureOf(() =>
    generate("s", "makkelijk", {
      candidate,
      maxAttempts: 1,
      solve: (solved, k) => {
        calls.push({ puzzle: solved, k });
        return { solved: true, solution: alternativeSolution };
      },
    }),
  );
  assert.deepEqual(rulesOf(error.rejected[0]!), ["S-3"]);
  // D-3: de kruiscontrole gebruikt de denkstappen van `makkelijk`, met hoogstens twee clues.
  assert.deepEqual(calls, [{ puzzle, k: 2 }]);
});

test("S-3: lost de deductie-solver de puzzel niet op, dan is de puzzel afgekeurd met reden S-3", () => {
  const { candidate } = scripted(candidateOf("landhuis-6x6"));
  const error = failureOf(() =>
    generate("s", "makkelijk", { candidate, maxAttempts: 1, solve: () => ({ solved: false }) }),
  );
  assert.deepEqual(rulesOf(error.rejected[0]!), ["S-3"]);
});

test("S-3: dezelfde oplossing met de personen in een andere volgorde is geen verschil", () => {
  const { solution } = golden("landhuis-6x6");
  const reversed: Solution = {
    formatVersion: 1,
    placements: Object.fromEntries(Object.entries(solution.placements).reverse()),
  };
  const { candidate } = scripted(candidateOf("landhuis-6x6"));
  const published = generate("s", "makkelijk", { candidate, solve: () => ({ solved: true, solution: reversed }) });
  assert.equal(published.attempt, 1);
});

test("G-3: wijkt de oplossing van de generator af van die van de verifier, dan is de poging afgekeurd", () => {
  const { puzzle, alternativeSolution } = golden("landhuis-6x6");
  const { candidate } = scripted({
    ok: true,
    puzzle: structuredClone(puzzle),
    solution: structuredClone(alternativeSolution),
  });
  const error = failureOf(() => generate("s", "makkelijk", { candidate, maxAttempts: 1 }));
  assert.deepEqual(error.rejected, [
    {
      seed: "s",
      candidate: true,
      reasons: [{ rule: "G-3", message: "de oplossing van de generator is niet de oplossing die de verifier vindt" }],
    },
  ]);
});

test("G-3: een kandidaat met een validatiefout wordt afgekeurd met de regel en de V-eis, en gaat niet naar de solver", () => {
  const broken = candidateOf("landhuis-6x6");
  assert.ok(broken.ok);
  // R-CLUE-3: op een tafel kan niemand zitten.
  broken.puzzle.persons[0]!.clues = [{ type: "C-ON", object: "table" }];
  let solverCalls = 0;
  const { candidate } = scripted(broken);
  const error = failureOf(() =>
    generate("s", "makkelijk", {
      candidate,
      maxAttempts: 1,
      solve: () => {
        solverCalls++;
        return { solved: false };
      },
    }),
  );
  const rules = rulesOf(error.rejected[0]!);
  assert.ok(rules.includes("R-CLUE-3"), rules.join(", "));
  assert.ok(rules.includes("V-CLUE-WELLFORMED"), rules.join(", "));
  // De solver gaat uit van een puzzel zonder validatiefouten; S-3 is hier niet te beoordelen.
  assert.equal(rules.includes("S-3"), false);
  assert.equal(solverCalls, 0);
});

test("G-5: een kandidaat met een onbekend veld wordt afgekeurd, en elke fout staat er één keer", () => {
  const open = candidateOf("landhuis-6x6");
  assert.ok(open.ok);
  (open.puzzle as any).solution = open.solution;
  const { candidate } = scripted(open);
  const error = failureOf(() => generate("s", "makkelijk", { candidate, maxAttempts: 1 }));
  const rules = rulesOf(error.rejected[0]!);
  // De verifier en de publicatiepoort melden dezelfde formaatfout; hij staat er één keer.
  assert.equal(rules.filter((rule) => rule === "G-5").length, 1, rules.join(", "));
  for (const requirement of REQUIREMENTS) {
    assert.ok(rules.includes(requirement), requirement);
  }
});

test("G-4: de puzzel van generate overleeft serialiseren en inlezen, en bevat geen oplossing", () => {
  const json = serializePuzzle(PUBLISHED.puzzle);
  const parsed = parsePuzzle(json);
  assert.ok(parsed.ok);
  assert.deepEqual(parsed.value, PUBLISHED.puzzle);
  assert.equal(json.includes('"placements"'), false);
  assert.equal(json.includes('"solution"'), false);
  assert.equal(JSON.stringify(PUBLISHED.puzzle).includes('"placements"'), false);
  assert.equal(JSON.stringify(PUBLISHED.puzzle).includes('"solution"'), false);
});

test("G-5: de puzzel van generate heeft alleen velden van het formaat: serialiseren laat niets weg", () => {
  assert.deepEqual(puzzleFormatErrors(PUBLISHED.puzzle), []);
  // Serialiseren schrijft alleen de velden van §6.5 weg; wat er daarna staat, is de hele puzzel.
  assert.deepEqual(JSON.parse(serializePuzzle(PUBLISHED.puzzle)), PUBLISHED.puzzle);
});

test("G-4: de oplossing van generate overleeft serialiseren en inlezen", () => {
  const parsed = parseSolution(serializeSolution(PUBLISHED.solution));
  assert.ok(parsed.ok);
  assert.deepEqual(parsed.value, PUBLISHED.solution);
  assert.deepEqual(solutionFormatErrors(PUBLISHED.solution), []);
});

test("G-1: dezelfde seed geeft twee keer een bytegelijke puzzel en oplossing", () => {
  const again = generate(PUBLISHED_SEED, "makkelijk");
  assert.equal(serializePuzzle(again.puzzle), serializePuzzle(PUBLISHED.puzzle));
  assert.equal(serializeSolution(again.solution), serializeSolution(PUBLISHED.solution));
  assert.equal(again.attempt, PUBLISHED.attempt);
  assert.deepEqual(again.rejected, PUBLISHED.rejected);
});

/*
 * De puzzelsnapshots (§7, Determinisme) staan in src/fixtures/snapshots/. `tsc` kopieert ze
 * niet naar `dist/`, dus het pad loopt vanuit `dist/publish/` terug naar `src/`.
 */
const SNAPSHOT_DIR = new URL("../../src/fixtures/snapshots/", import.meta.url);

/** Elke snapshotseed met zijn graad (UI-PREVIEW, besluit V86). */
const SNAPSHOTS: ReadonlyArray<readonly [string, Difficulty]> = [
  ...SNAPSHOT_SEEDS.map((seed) => [seed, "makkelijk"] as const),
  ...MEDIUM_SNAPSHOT_SEEDS.map((seed) => [seed, "gemiddeld"] as const),
];

for (const [seed, difficulty] of SNAPSHOTS) {
  test(`G-1: generate(${JSON.stringify(seed)}, ${JSON.stringify(difficulty)}) is bytegelijk aan de snapshot`, () => {
    const { puzzle, solution } = generate(seed, difficulty);
    const read = (suffix: string): string => readFileSync(new URL(`${snapshotName(seed)}${suffix}`, SNAPSHOT_DIR), "utf8");
    assert.equal(`${serializePuzzle(puzzle)}\n`, read(".puzzle.json"));
    assert.equal(`${serializeSolution(solution)}\n`, read(".solution.json"));
  });
}

test("UI-PREVIEW: geen snapshotseed begint met daily-murdoku:, de makkelijke zijn snapshot:1 tot en met snapshot:3 en de gemiddelde is preview:gemiddeld:1", () => {
  assert.deepEqual([...SNAPSHOT_SEEDS], ["snapshot:1", "snapshot:2", "snapshot:3"]);
  assert.deepEqual([...MEDIUM_SNAPSHOT_SEEDS], ["preview:gemiddeld:1"]);
  for (const [seed] of SNAPSHOTS) {
    assert.equal(seed.startsWith("daily-murdoku:"), false, seed);
  }
});

test("ALG: elke snapshotseed heeft een eigen bestandsnaam zonder dubbele punt", () => {
  const names = SNAPSHOTS.map(([seed]) => snapshotName(seed));
  assert.deepEqual(names, ["snapshot-1", "snapshot-2", "snapshot-3", "preview-gemiddeld-1"]);
  assert.equal(new Set(names).size, names.length);
});

test("ALG: maxAttempts 0, -1, 1.5, NaN of oneindig geeft een RangeError, zonder een poging te doen", () => {
  for (const maxAttempts of [0, -1, 1.5, Number.NaN, Number.POSITIVE_INFINITY]) {
    const { seeds, candidate } = scripted(candidateOf("landhuis-6x6"));
    assert.throws(() => generate("s", "makkelijk", { candidate, maxAttempts }), RangeError, String(maxAttempts));
    assert.deepEqual(seeds, [], String(maxAttempts));
  }
});

test("ALG: een fout in de kandidaatgenerator is geen afgekeurde poging: hij komt ongewijzigd naar buiten", () => {
  const bug = new TypeError("bug in de generator");
  let calls = 0;
  assert.throws(
    () =>
      generate("s", "makkelijk", {
        candidate: () => {
          calls++;
          throw bug;
        },
      }),
    (error: unknown) => error === bug,
  );
  assert.equal(calls, 1);
});

test("ALG: generate wijzigt de kandidaat van de generator niet", () => {
  const given = candidateOf("landhuis-6x6");
  const before = structuredClone(given);
  generate("s", "makkelijk", { candidate: () => given });
  assert.deepEqual(given, before);
});
