import { test } from "node:test";
import assert from "node:assert/strict";
import { serializePuzzle } from "../model/puzzle.js";
import {
  Oracle,
  allRefs,
  clueAt,
  goldenDirectoryFiles,
  hasNegatedForm,
  placementsKey,
  rawFixtureNames,
  rawFlipped,
  rawWithout,
  readRawFixtures,
  refKey,
  toRaw,
  withMeaninglessClue,
  type RawFixture,
  type RawPuzzle,
} from "./golden-orakel.js";
import { loadGoldenFixtures } from "./golden-fixtures.js";

/*
 * Aanvullende tests voor de golden fixtures, tegen een eigen orakel (golden-orakel.ts). Het
 * orakel leest de fixtures als ruwe JSON, importeert niets uit src/clues/ of de verifier en
 * rekent spec §3, §4.1 en §4.2 zelf na. Het telt dus onafhankelijk van de verifier, en van de
 * ontwikkelaar van de fixtures, of elke fixture uniek is, wie de moordenaar is en of de
 * alternatieve oplossing klopt. De mutaties doet het orakel op alle clues: dat kost
 * milliseconden, zodat de verifier in golden-mutaties.test.ts alleen de vergelijking hoeft te
 * doen.
 *
 * Wat deze tests niet bewijzen: dat de handgeschreven deductie in <naam>.md klopt (daar is
 * alleen een rooktest voor), V-LOGIC en V-DIFFICULTY (die beoordeelt de verifier met zijn
 * eigen denkstappen, zie golden.test.ts) of V-MINIMAL (buiten scope, zie README).
 */
const FIXTURES = readRawFixtures();

const oracles = new Map<string, Oracle>();
function oracleFor(fixture: RawFixture): Oracle {
  let oracle = oracles.get(fixture.name);
  if (oracle === undefined) {
    oracle = new Oracle(fixture.puzzle);
    oracles.set(fixture.name, oracle);
  }
  return oracle;
}

function suspects(puzzle: RawPuzzle): RawPuzzle["persons"] {
  return puzzle.persons.filter((person) => person.role === "suspect");
}

function victimOf(puzzle: RawPuzzle): RawPuzzle["persons"][number] {
  const victim = puzzle.persons.find((person) => person.role === "victim");
  assert.ok(victim !== undefined, "geen slachtoffer");
  return victim;
}

// --- De map en de reader ---

test("ALG: de map bevat fixtures, en elk bestand hoort bij een fixture (geen lege lijst, geen los bestand, geen code)", () => {
  const names = rawFixtureNames();
  assert.ok(names.length >= 4, `namen: ${names.join(", ")}`);
  assert.equal(new Set(names).size, names.length);
  const expected = [
    "README.md",
    ...names.flatMap((name) => [`${name}.golden.json`, `${name}.md`, `${name}.puzzle.json`, `${name}.solution.json`]),
  ].sort();
  assert.deepEqual(goldenDirectoryFiles(), expected);
});

test("ALG: de fixtures zijn niet aan elkaar gelijk", () => {
  const boards = FIXTURES.map((fixture) => JSON.stringify([fixture.puzzle.roomGrid, fixture.puzzle.persons.map((p) => p.name)]));
  assert.equal(new Set(boards).size, FIXTURES.length);
  const solutions = FIXTURES.map((fixture) => placementsKey(fixture.solution.placements));
  assert.equal(new Set(solutions).size, FIXTURES.length);
});

test("ALG: de testlader geeft precies de ruwe fixtures terug: niets weggelaten, niets verzonnen", () => {
  const loaded = loadGoldenFixtures();
  assert.deepEqual(
    loaded.map((fixture) => fixture.name),
    rawFixtureNames(),
  );
  loaded.forEach((fixture, index) => {
    const raw = FIXTURES[index] as RawFixture;
    assert.deepEqual(toRaw(fixture.puzzle), raw.puzzle, fixture.name);
    assert.deepEqual(toRaw(fixture.solution), raw.solution, fixture.name);
    assert.equal(fixture.killer, raw.golden.killer, fixture.name);
    assert.deepEqual(toRaw(fixture.neededClue), raw.golden.neededClue, fixture.name);
    assert.deepEqual(toRaw(fixture.alternativeSolution), raw.golden.alternativeSolution, fixture.name);
    assert.deepEqual(toRaw(fixture.flippedClue), raw.golden.flippedClue, fixture.name);
  });
});

test("G-5: serialiseren van een geladen puzzel geeft de ruwe puzzel terug, zonder velden erbij of eraf", () => {
  for (const fixture of loadGoldenFixtures()) {
    const raw = FIXTURES.find((candidate) => candidate.name === fixture.name) as RawFixture;
    assert.deepEqual(JSON.parse(serializePuzzle(fixture.puzzle)), raw.puzzle, fixture.name);
  }
});

test("G-4: het puzzeldeel van elke fixture heeft alleen de velden van §6.5 en lekt de oplossing niet", () => {
  const PUZZLE_FIELDS = ["formatVersion", "size", "difficulty", "rooms", "roomGrid", "objects", "persons", "globalClues"];
  for (const { name, puzzle } of FIXTURES) {
    assert.deepEqual(Object.keys(puzzle).sort(), [...PUZZLE_FIELDS].sort(), name);
    for (const person of puzzle.persons) {
      assert.deepEqual(Object.keys(person).sort(), ["clues", "gender", "name", "role"], `${name}: ${person.name}`);
    }
    assert.equal(puzzle.formatVersion, 1, name);
  }
});

test("ALG: de handgeschreven deductie noemt elke persoon, de moordenaar en de nodige clue (rooktest, geen bewijs van de redenering)", () => {
  for (const fixture of loadGoldenFixtures()) {
    assert.ok(fixture.deduction.length > 500, `${fixture.name}: deductie te kort`);
    for (const person of fixture.puzzle.persons) {
      assert.ok(fixture.deduction.includes(person.name), `${fixture.name}: ${person.name} ontbreekt in de deductie`);
    }
    const needed = fixture.neededClue;
    if (needed.scope === "person") {
      assert.ok(fixture.deduction.includes(needed.person), `${fixture.name}: nodige clue noemt ${needed.person} niet`);
    }
  }
});

// --- De structuur, nagelopen op de ruwe JSON (R5: de validator is gedeeld formaatcode) ---

for (const { name, puzzle } of FIXTURES) {
  test(`R-PERS-1: golden ${name}: N personen, 1 slachtoffer en N − 1 verdachten, met unieke namen`, () => {
    assert.equal(puzzle.persons.length, puzzle.size);
    assert.equal(puzzle.persons.filter((person) => person.role === "victim").length, 1);
    assert.equal(suspects(puzzle).length, puzzle.size - 1);
    assert.equal(new Set(puzzle.persons.map((person) => person.name)).size, puzzle.size);
    assert.equal(puzzle.roomGrid.length, puzzle.size);
    for (const row of puzzle.roomGrid) {
      assert.equal(row.length, puzzle.size);
    }
  });

  test(`R-NAME-1: golden ${name}: geen naam van een persoon of kamer is leeg of begint of eindigt met witruimte`, () => {
    for (const label of [...puzzle.persons.map((p) => p.name), ...puzzle.rooms.map((room) => room.name)]) {
      assert.notEqual(label, "");
      assert.equal(label, label.trim());
    }
  });

  test(`V-CLUE-PER-PERSON: golden ${name}: het slachtoffer heeft precies de moordregel, elke verdachte minstens één C-clue, en C- en G-clues staan bij de juiste eigenaar (R-CLUE-0, R-CLUE-7)`, () => {
    assert.deepEqual(victimOf(puzzle).clues, [{ type: "R-KILL-1" }]);
    for (const person of suspects(puzzle)) {
      assert.ok(person.clues.length >= 1, `${person.name} heeft geen clue`);
      for (const clue of person.clues) {
        assert.ok(clue.type.startsWith("C-"), `${person.name}: ${clue.type} hoort niet bij een verdachte`);
      }
    }
    for (const clue of puzzle.globalClues) {
      assert.ok(clue.type.startsWith("G-"), `${clue.type} hoort niet bij de globale clues`);
    }
  });

  test(`V-CLUE-NO-REVEAL: golden ${name}: geen verdachte noemt het slachtoffer in C-WITH of C-ALONE-WITH (V20)`, () => {
    const victim = victimOf(puzzle).name;
    for (const person of suspects(puzzle)) {
      for (const clue of person.clues) {
        if (clue.type === "C-WITH" || clue.type === "C-ALONE-WITH") {
          assert.notEqual(clue.person, victim, `${person.name}: ${clue.type} noemt het slachtoffer`);
        }
      }
    }
  });

  test(`V-CLUE-WELLFORMED: golden ${name}: geen clue noemt zijn eigen persoon (R-CLUE-5) en elke genoemde persoon bestaat`, () => {
    for (const person of suspects(puzzle)) {
      for (const clue of person.clues) {
        if ("person" in clue) {
          assert.notEqual(clue.person, person.name, `${person.name}: ${clue.type} noemt zichzelf`);
          assert.ok(puzzle.persons.some((candidate) => candidate.name === clue.person), `${clue.person} bestaat niet`);
        }
      }
    }
  });

  test(`R-CLUE-8: golden ${name}: de parameters liggen binnen hun bereik, en C-WITH-GENDER heeft minstens twee anderen van dat geslacht (R-CLUE-9)`, () => {
    const n = puzzle.size;
    for (const person of suspects(puzzle)) {
      for (const clue of person.clues) {
        if (clue.type === "C-ROW" || clue.type === "C-COL") {
          assert.ok(Number.isInteger(clue.k) && (clue.k as number) >= 0 && (clue.k as number) <= n - 1, `${person.name}: k`);
        }
        if (clue.type === "C-OFFSET") {
          assert.ok(Number.isInteger(clue.k) && (clue.k as number) >= 1 && (clue.k as number) <= n - 1, `${person.name}: k`);
        }
        if (clue.type === "C-WITH-GENDER") {
          const others = puzzle.persons.filter((other) => other.name !== person.name && other.gender === clue.gender);
          assert.ok(others.length >= 2, `${person.name}: slechts ${others.length} anderen van geslacht ${String(clue.gender)}`);
        }
      }
    }
    for (const clue of puzzle.globalClues) {
      if (clue.type === "G-COUNT-ROOM") {
        assert.ok(Number.isInteger(clue.k) && (clue.k as number) >= 0 && (clue.k as number) <= Math.max(2, n - 2));
      }
      if (clue.type === "G-NO-EMPTY") {
        assert.equal(clue.negated, undefined);
      }
    }
  });
}

// --- Het orakel op de basis van elke fixture ---

for (const fixture of FIXTURES) {
  const { name, puzzle, solution, golden } = fixture;

  test(`V-UNIQUE: golden ${name}: het orakel vindt precies één oplossing, de bekende`, () => {
    const solutions = oracleFor(fixture).solutions(puzzle);
    assert.equal(solutions.length, 1);
    assert.equal(placementsKey(solutions[0]?.placements ?? {}), placementsKey(solution.placements));
  });

  test(`R-PLACE-1: golden ${name}: de bekende oplossing is een plaatsing voor het orakel (één per rij en kolom, bezetbaar, R-KILL-1)`, () => {
    assert.ok(oracleFor(fixture).isPlacement(solution));
    const cells = Object.values(solution.placements);
    assert.equal(new Set(cells.map(([r]) => r)).size, puzzle.size);
    assert.equal(new Set(cells.map(([, c]) => c)).size, puzzle.size);
  });

  test(`R-KILL-2: golden ${name}: de moordenaar is ${golden.killer}, een verdachte die met alleen het slachtoffer in een kamer staat`, () => {
    const [found] = oracleFor(fixture).solutions(puzzle);
    assert.equal(found?.killer, golden.killer);
    const victim = victimOf(puzzle);
    assert.ok(suspects(puzzle).some((person) => person.name === golden.killer));
    assert.notEqual(golden.killer, victim.name);

    const roomOf = ([r, c]: [number, number]): string => puzzle.roomGrid[r]?.[c] ?? "";
    const victimRoom = roomOf(solution.placements[victim.name] as [number, number]);
    const inRoom = puzzle.persons.filter((person) => roomOf(solution.placements[person.name] as [number, number]) === victimRoom);
    assert.deepEqual(inRoom.map((person) => person.name).sort(), [victim.name, golden.killer].sort());
  });

  test(`V-CLUE-INFORMATIVE: golden ${name}: voor het orakel is geen clue waar in elke plaatsing die aan R-PLACE en R-KILL voldoet`, () => {
    assert.deepEqual(oracleFor(fixture).uninformative(puzzle), []);
  });

  test(`V-UNIQUE: golden ${name}: de nodige clue (${refKey(golden.neededClue)}) laat zonder zichzelf de bekende én de alternatieve oplossing over`, () => {
    const oracle = oracleFor(fixture);
    const mutant = rawWithout(puzzle, golden.neededClue);
    // De mutant is structureel geldig: de clue is globaal of de verdachte houdt er een over.
    if (golden.neededClue.scope === "person") {
      const { person } = golden.neededClue;
      assert.ok((puzzle.persons.find((p) => p.name === person)?.clues.length ?? 0) >= 2);
    }
    const keys = oracle.solutions(mutant).map((found) => placementsKey(found.placements));
    assert.ok(keys.includes(placementsKey(solution.placements)), "de bekende oplossing blijft over");
    assert.ok(keys.includes(placementsKey(golden.alternativeSolution.placements)), "de alternatieve oplossing is een oplossing");
    assert.ok(keys.length >= 2);
    assert.ok(oracle.isPlacement(golden.alternativeSolution), "de alternatieve oplossing is een plaatsing (R-PLACE, R-KILL)");
    // In de puzzel zelf is de alternatieve oplossing er niet: de clue was dus echt nodig.
    const originalKeys = oracle.solutions(puzzle).map((found) => placementsKey(found.placements));
    assert.ok(!originalKeys.includes(placementsKey(golden.alternativeSolution.placements)));
  });

  test(`V-UNIQUE: golden ${name}: de alternatieve oplossing is een andere plaatsing, ook als je de namen negeert`, () => {
    const cells = (placements: Record<string, [number, number]>): string =>
      JSON.stringify(Object.values(placements).sort());
    assert.notEqual(cells(golden.alternativeSolution.placements), cells(solution.placements));
  });

  test(`R-CLUE-4: golden ${name}: de omgedraaide clue (${refKey(golden.flippedClue)}) is een niet-ontkende clue van een verdachte`, () => {
    const clue = clueAt(puzzle, golden.flippedClue);
    assert.ok(hasNegatedForm(clue));
    assert.notEqual(clue.negated, true);
    assert.equal(golden.flippedClue.scope, "person");
  });
}

// --- Diversiteit van de set: een verifier die altijd dezelfde plek aanwijst, valt hier door de mand ---

test("ALG: de moordenaar en het slachtoffer staan niet in alle 6×6-fixtures op dezelfde plek in de lijst van personen, en de moordenaar is niet steeds de eerste verdachte", () => {
  const big = FIXTURES.filter(({ puzzle }) => puzzle.size === 6);
  const killerIndex = big.map(({ puzzle, golden }) => puzzle.persons.findIndex((p) => p.name === golden.killer));
  const victimIndex = big.map(({ puzzle }) => puzzle.persons.findIndex((p) => p.role === "victim"));
  const firstSuspect = big.map(({ puzzle, golden }) => suspects(puzzle)[0]?.name === golden.killer);
  assert.ok(new Set(killerIndex).size > 1, `moordenaarindex: ${killerIndex.join(", ")}`);
  assert.ok(new Set(victimIndex).size > 1, `slachtofferindex: ${victimIndex.join(", ")}`);
  assert.ok(firstSuspect.some((isFirst) => !isFirst));
});

test("ALG: geen fixture heeft als oplossing de diagonaal of de antidiagonaal", () => {
  for (const { name, puzzle, solution } of FIXTURES) {
    const cells = Object.values(solution.placements);
    assert.ok(!cells.every(([r, c]) => r === c), `${name}: diagonaal`);
    assert.ok(!cells.every(([r, c]) => r + c === puzzle.size - 1), `${name}: antidiagonaal`);
  }
});

// --- Mutaties op alle clues, alleen met het orakel ---

for (const fixture of FIXTURES) {
  const { name, puzzle, solution, golden } = fixture;
  test(`R-CLUE-4: golden ${name}: met één clue omgedraaid is de bekende oplossing voor het orakel geen oplossing meer, voor élke clue met een ontkende vorm`, () => {
    const oracle = oracleFor(fixture);
    const sets = oracle.mutantSolutionSets(puzzle);
    const known = [...sets.get("origineel") ?? []];
    assert.equal(known.length, 1);
    let flipped = 0;
    for (const ref of allRefs(puzzle)) {
      const clue = clueAt(puzzle, ref);
      if (clue.type === "R-KILL-1" || !hasNegatedForm(clue)) {
        continue;
      }
      flipped++;
      const found = sets.get(`omdraaien:${refKey(ref)}`);
      assert.ok(found !== undefined, refKey(ref));
      assert.ok(!found.includes(known[0] as string), `${refKey(ref)}: de bekende oplossing is nog een oplossing`);
    }
    assert.ok(flipped >= 3, `slechts ${flipped} omgedraaide clues`);
  });

  test(`V-UNIQUE: golden ${name}: met één clue weggelaten blijft de bekende oplossing voor het orakel een oplossing, voor élke clue; de nodige clue geeft er meer dan één`, () => {
    const oracle = oracleFor(fixture);
    const sets = oracle.mutantSolutionSets(puzzle);
    const known = (sets.get("origineel") ?? [])[0] as string;
    let needed = 0;
    for (const ref of allRefs(puzzle)) {
      if (clueAt(puzzle, ref).type === "R-KILL-1") {
        continue;
      }
      const found = sets.get(`weglaten:${refKey(ref)}`);
      assert.ok(found?.includes(known), `${refKey(ref)}: de bekende oplossing blijft niet over`);
      if ((found?.length ?? 0) >= 2) {
        needed++;
      }
    }
    assert.ok(needed >= 1, "geen enkele clue is nodig");
    const neededSet = sets.get(`weglaten:${refKey(golden.neededClue)}`);
    assert.ok((neededSet?.length ?? 0) >= 2);
  });

  test(`ALG: golden ${name}: de twee wegen van het orakel (per mutant opnieuw, of in één ronde over alle mutanten) geven dezelfde oplossingen`, () => {
    const oracle = oracleFor(fixture);
    const sets = oracle.mutantSolutionSets(puzzle);
    for (const ref of allRefs(puzzle)) {
      const clue = clueAt(puzzle, ref);
      if (clue.type === "R-KILL-1") {
        continue;
      }
      assert.equal(oracle.solutions(rawWithout(puzzle, ref)).length, sets.get(`weglaten:${refKey(ref)}`)?.length, `weglaten ${refKey(ref)}`);
      if (hasNegatedForm(clue)) {
        assert.equal(oracle.solutions(rawFlipped(puzzle, ref)).length, sets.get(`omdraaien:${refKey(ref)}`)?.length, `omdraaien ${refKey(ref)}`);
      }
    }
  });

  test(`V-CLUE-INFORMATIVE: golden ${name}: het orakel vindt een toegevoegde "stond niet naast een X" voor een objecttype X dat niet op het bord staat nietszeggend`, () => {
    const oracle = oracleFor(fixture);
    const { puzzle: mutant, added } = withMeaninglessClue(fixture);
    const uninformative = oracle.uninformative(mutant).map(refKey);
    assert.deepEqual(uninformative, [refKey(added)]);
    // De oplossing verandert er niet van.
    assert.deepEqual(
      oracle.solutions(mutant).map((found) => placementsKey(found.placements)),
      [placementsKey(solution.placements)],
    );
  });
}
