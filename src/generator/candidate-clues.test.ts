import { test } from "node:test";
import assert from "node:assert/strict";
import { holds, holdsGlobal } from "../clues/holds.js";
import { OBJECT_CATALOG, isOccupiable, type ObjectType } from "../model/catalog.js";
import { CLUE_PARAMETERS, DIRECTIONS, type ClueType, type GlobalClue, type SuspectClue } from "../model/clue.js";
import type { Puzzle } from "../model/puzzle.js";
import { validateSolution, type Solution } from "../model/solution.js";
import { validatePuzzle } from "../model/validate-puzzle.js";
import { loadGoldenFixtures, type GoldenFixture } from "../verifier/golden-fixtures.js";
import { verifyPuzzle } from "../verifier/verify.js";
import { CANDIDATE_CLUE_TYPES, candidateClues, type CandidateClueType, type CandidateClues } from "./candidate-clues.js";

/*
 * De kandidaatclues van de generator (story 6b): bij een bord met oplossing precies de clues
 * die hij mag gebruiken. De generator rekent V-CLUE-INFORMATIVE zelf uit (S-2); deze tests
 * gebruiken de structurele validatie, de clue-predicaten en de onafhankelijke verifier als
 * orakel. Alleen testbestanden mogen de verifier aanroepen.
 */

const GOLDEN = loadGoldenFixtures();

function golden(name: string): GoldenFixture {
  const found = GOLDEN.find((fixture) => fixture.name === name);
  assert.ok(found !== undefined, `geen golden fixture ${name}`);
  return found;
}

/** Het bord van een puzzel: dezelfde puzzel zonder de clues van de verdachten en zonder globale clues. */
function bareBoard(puzzle: Puzzle): Puzzle {
  const board = structuredClone(puzzle);
  for (const person of board.persons) {
    if (person.role === "suspect") {
      person.clues = [];
    }
  }
  board.globalClues = [];
  return board;
}

type AnyClue = SuspectClue | GlobalClue;

/** Eén vaste schrijfwijze per clue, om lijsten als verzameling te vergelijken. Een ontbrekende `negated` is `false` (T-9). */
function key(clue: AnyClue): string {
  const fields: Record<string, unknown> = { ...clue };
  return JSON.stringify([
    clue.type,
    fields.negated === true,
    fields.room,
    fields.object,
    fields.k,
    fields.person,
    fields.gender,
    fields.direction,
  ].map((value) => value ?? null));
}

function keys(clues: readonly AnyClue[]): string[] {
  return clues.map(key).sort();
}

function cluesOf(candidates: CandidateClues, person: string): SuspectClue[] {
  const entry = candidates.suspects.find((suspect) => suspect.person === person);
  assert.ok(entry !== undefined, `geen kandidaten voor ${person}`);
  return entry.clues;
}

function allSuspectClues(candidates: CandidateClues): SuspectClue[] {
  return candidates.suspects.flatMap((suspect) => suspect.clues);
}

/** De C-ON-kandidaten van alle verdachten samen. */
function onClues(candidates: CandidateClues): Array<Extract<SuspectClue, { object: ObjectType }>> {
  return allSuspectClues(candidates).flatMap((clue) => (clue.type === "C-ON" ? [clue] : []));
}

function range(from: number, to: number): number[] {
  return Array.from({ length: to - from + 1 }, (_, index) => from + index);
}

const OBJECT_TYPES = Object.keys(OBJECT_CATALOG) as ObjectType[];

/*
 * De opsomming van deze test, los van die van de generator: elke vorm uit §4.2, positief en
 * ontkend, ook de vormen die niet mogen. Elke persoon wordt genoemd, dus ook de eigen persoon
 * (R-CLUE-5) en het slachtoffer (§4.2); elk objecttype, dus ook de blokkerende bij C-ON
 * (R-CLUE-3, R-CLUE-6); en `k` loopt aan beide kanten één voorbij elk bereik (R-CLUE-8).
 */
function suspectUniverse(puzzle: Puzzle): SuspectClue[] {
  const names = puzzle.persons.map((person) => person.name);
  const ks = range(-1, puzzle.size);
  const positive: SuspectClue[] = [
    ...puzzle.rooms.map((room): SuspectClue => ({ type: "C-ROOM", room: room.id })),
    ...OBJECT_TYPES.flatMap((object): SuspectClue[] => [
      { type: "C-ON", object },
      { type: "C-BESIDE", object },
    ]),
    ...ks.flatMap((k): SuspectClue[] => [
      { type: "C-ROW", k },
      { type: "C-COL", k },
    ]),
    { type: "C-ROOM-CORNER" },
    { type: "C-ALONE" },
    ...names.flatMap((person): SuspectClue[] => [
      { type: "C-WITH", person },
      { type: "C-ALONE-WITH", person },
    ]),
    { type: "C-WITH-GENDER", gender: "m" },
    { type: "C-WITH-GENDER", gender: "v" },
    ...DIRECTIONS.flatMap((direction) =>
      names.flatMap((person): SuspectClue[] => [
        { type: "C-DIR", direction, person },
        ...ks.map((k): SuspectClue => ({ type: "C-OFFSET", direction, person, k })),
      ]),
    ),
  ];
  return positive.flatMap((clue) => [clue, { ...clue, negated: true }]);
}

function globalUniverse(puzzle: Puzzle): GlobalClue[] {
  const ks = range(-1, puzzle.size);
  const negatable: GlobalClue[] = [
    ...puzzle.rooms.flatMap((room) => ks.map((k): GlobalClue => ({ type: "G-COUNT-ROOM", room: room.id, k }))),
    ...puzzle.rooms.map((room): GlobalClue => ({ type: "G-EMPTY-ROOM", room: room.id })),
  ];
  // G-NO-EMPTY heeft geen ontkende vorm (§4.2); de ontkende staat er toch bij, als vorm die niet mag.
  const noEmptyNegated = { type: "G-NO-EMPTY", negated: true } as GlobalClue;
  return [...negatable.flatMap((clue) => [clue, { ...clue, negated: true }]), { type: "G-NO-EMPTY" }, noEmptyNegated];
}

/** `puzzle` met `clue` erbij: achteraan bij de verdachte `owner`, of achteraan bij de globale clues. */
function withClue(puzzle: Puzzle, clue: AnyClue, owner?: string): Puzzle {
  const copy = structuredClone(puzzle);
  if (owner === undefined) {
    copy.globalClues.push(clue as GlobalClue);
  } else {
    const person = copy.persons.find((candidate) => candidate.name === owner);
    assert.ok(person !== undefined);
    person.clues.push(clue as SuspectClue);
  }
  return copy;
}

/**
 * Het orakel: de clues die volgens de structurele validatie, de predicaten en de verifier
 * mogen. `fixture.puzzle` is een geldige puzzel, dus elke validatiefout na het toevoegen van
 * één clue komt van die clue.
 * 1. Goedgevormd en verraadt niets (V-CLUE-WELLFORMED, V-CLUE-NO-REVEAL): `validatePuzzle`.
 * 2. Waar in de oplossing (R-CLUE-1): `holds` en `holdsGlobal`.
 * 3. Informatief (V-CLUE-INFORMATIVE): `verifyPuzzle` op het bord met al die clues tegelijk.
 *    Met `gemiddeld` zet de verifier geen denkstappen (S-4); `uninformativeClues` hangt niet
 *    van de graad of van de andere clues af.
 * 4. Geen G-COUNT-ROOM met `k = 0` (G-6).
 */
function oracle({ puzzle, solution }: GoldenFixture): { suspects: Map<string, SuspectClue[]>; globalClues: GlobalClue[] } {
  const isValid = (clue: AnyClue, owner?: string): boolean => validatePuzzle(withClue(puzzle, clue, owner)).length === 0;
  const probe = bareBoard(puzzle);
  probe.difficulty = "gemiddeld";
  for (const person of probe.persons) {
    if (person.role === "suspect") {
      person.clues = suspectUniverse(puzzle).filter(
        (clue) => isValid(clue, person.name) && holds(clue, person.name, puzzle, solution),
      );
    }
  }
  probe.globalClues = globalUniverse(puzzle).filter((clue) => isValid(clue) && holdsGlobal(clue, puzzle, solution));

  const verdict = verifyPuzzle(probe);
  assert.deepEqual(verdict.errors, []);
  const isInformative = (index: number, owner?: string): boolean =>
    !verdict.uninformativeClues.some((ref) =>
      ref.scope === "global" ? owner === undefined && ref.index === index : ref.person === owner && ref.index === index,
    );
  return {
    suspects: new Map(
      probe.persons
        .filter((person) => person.role === "suspect")
        .map((person) => [
          person.name,
          (person.clues as SuspectClue[]).filter((_, index) => isInformative(index, person.name)),
        ]),
    ),
    globalClues: probe.globalClues.filter(
      (clue, index) => isInformative(index) && !(clue.type === "G-COUNT-ROOM" && clue.k === 0),
    ),
  };
}

// --- Precies de toegestane clues ---

for (const fixture of GOLDEN) {
  test(`V-CLUE-INFORMATIVE: ${fixture.name}: de kandidaten zijn precies de clues uit §4.2 die volgens validatePuzzle goedgevormd zijn en niets verraden (V-CLUE-WELLFORMED, V-CLUE-NO-REVEAL), waar zijn in de oplossing (R-CLUE-1), volgens de verifier informatief zijn en geen G-COUNT-ROOM met k = 0 zijn (G-6)`, () => {
    const expected = oracle(fixture);
    const actual = candidateClues(bareBoard(fixture.puzzle), fixture.solution);

    assert.deepEqual(
      actual.suspects.map((suspect) => suspect.person),
      [...expected.suspects.keys()],
    );
    for (const [person, clues] of expected.suspects) {
      // Het orakel laat iets over en gooit iets weg: anders bewijst de vergelijking niets.
      assert.ok(clues.length > 0);
      assert.deepEqual(keys(cluesOf(actual, person)), keys(clues), `kandidaten van ${person}`);
    }
    assert.deepEqual(keys(actual.globalClues), keys(expected.globalClues));
  });

  test(`V-CLUE-WELLFORMED: ${fixture.name}: het bord met alle kandidaten als clues komt zonder fouten door de verifier, en V-CLUE-TRUE en V-CLUE-INFORMATIVE staan bij passed`, () => {
    const candidates = candidateClues(bareBoard(fixture.puzzle), fixture.solution);
    const puzzle = bareBoard(fixture.puzzle);
    puzzle.difficulty = "gemiddeld";
    for (const person of puzzle.persons) {
      if (person.role === "suspect") {
        person.clues = cluesOf(candidates, person.name);
      }
    }
    puzzle.globalClues = candidates.globalClues;

    const verdict = verifyPuzzle(puzzle);
    assert.deepEqual(verdict.errors, []);
    assert.deepEqual(verdict.uninformativeClues, []);
    assert.deepEqual(verdict.solution?.placements, fixture.solution.placements);
    for (const requirement of ["V-CLUE-WELLFORMED", "V-CLUE-NO-REVEAL", "V-CLUE-TRUE", "V-CLUE-INFORMATIVE"] as const) {
      assert.ok(verdict.passed.includes(requirement), requirement);
    }
  });
}

/*
 * Met de hand, zonder verifier. Bas (m, verdachte) en Iris (v, slachtoffer) op een 2×2-bord:
 *
 *        c0 c1
 *   r0    K  K
 *   r1    K  B
 *
 * R-PLACE laat vier plaatsingen toe. In twee daarvan staat iemand op [1,1], alleen in de bar,
 * en dat mag niet van R-KILL-1. Er blijven er twee over: de oplossing (Bas [1,0], Iris [0,1])
 * en haar spiegelbeeld (Bas [0,1], Iris [1,0]). Een clue die waar is in de oplossing, is dus
 * informatief precies als hij onwaar is in het spiegelbeeld.
 *
 * - Rij, kolom en richting wisselen in het spiegelbeeld: informatief.
 * - "Was in de Keuken" is in beide waar: niet informatief, al ligt er een cel van de bar op
 *   het bord waar Bas volgens R-PLACE alleen wel kan staan. Hetzelfde geldt voor "niet in de
 *   bar", "in een hoek" (elke cel van een 2×2 is een hoek), "niet alleen" en alle ontkende
 *   C-ON en C-BESIDE (er zijn geen objecten).
 * - C-WITH en C-ALONE-WITH: de enige ander is het slachtoffer (§4.2). C-WITH-GENDER: er is
 *   maar één ander (R-CLUE-9). C-OFFSET heeft alleen k = 1 (R-CLUE-8).
 * - Globaal: in beide plaatsingen staan er twee in de keuken en niemand in de bar. Elke
 *   globale clue is dus in beide waar of in beide onwaar: geen kandidaten.
 */
function mirrorBoard(): { puzzle: Puzzle; solution: Solution } {
  return {
    puzzle: {
      formatVersion: 1,
      size: 2,
      difficulty: "makkelijk",
      rooms: [
        { id: "keuken", name: "Keuken" },
        { id: "bar", name: "Bar" },
      ],
      roomGrid: [
        ["keuken", "keuken"],
        ["keuken", "bar"],
      ],
      objects: [],
      persons: [
        { name: "Iris", gender: "v", role: "victim", clues: [{ type: "R-KILL-1" }] },
        { name: "Bas", gender: "m", role: "suspect", clues: [] },
      ],
      globalClues: [],
    },
    solution: { formatVersion: 1, placements: { Bas: [1, 0], Iris: [0, 1] } },
  };
}

test("V-CLUE-INFORMATIVE: op het 2×2-bord met twee plaatsingen die aan R-PLACE en R-KILL voldoen, zijn de kandidaten precies de ware clues die in de andere plaatsing onwaar zijn, in de volgorde van §4.2", () => {
  const { puzzle, solution } = mirrorBoard();
  assert.deepEqual(validateSolution(puzzle, solution), []);
  assert.deepEqual(candidateClues(puzzle, solution), {
    suspects: [
      {
        person: "Bas",
        clues: [
          { type: "C-ROW", k: 0, negated: true },
          { type: "C-ROW", k: 1 },
          { type: "C-COL", k: 0 },
          { type: "C-COL", k: 1, negated: true },
          { type: "C-DIR", direction: "boven", person: "Iris", negated: true },
          { type: "C-DIR", direction: "onder", person: "Iris" },
          { type: "C-DIR", direction: "links", person: "Iris" },
          { type: "C-DIR", direction: "rechts", person: "Iris", negated: true },
          { type: "C-OFFSET", direction: "boven", person: "Iris", k: 1, negated: true },
          { type: "C-OFFSET", direction: "onder", person: "Iris", k: 1 },
          { type: "C-OFFSET", direction: "links", person: "Iris", k: 1 },
          { type: "C-OFFSET", direction: "rechts", person: "Iris", k: 1, negated: true },
        ],
      },
    ],
    globalClues: [],
  });
});

/*
 * Met de hand, zonder verifier: clues over wie er samen in een kamer staan. Vier personen op
 * een 4×4-bord met twee kamers van twee rijen:
 *
 *        c0 c1 c2 c3
 *   r0    K  K  K  K
 *   r1    K  K  K  K
 *   r2    B  B  B  B
 *   r3    B  B  B  B
 *
 * In elke rij staat één persoon (R-PLACE-1), dus in elke plaatsing staan er precies twee in de
 * keuken en twee in de bar. R-KILL-1 is daarmee altijd waar: alle 4! × 4! plaatsingen volgens
 * R-PLACE zijn geldig, en elk tweetal kan een kamer delen.
 *
 * Oplossing: Anna en Bas in de keuken, Eva en Daan (het slachtoffer) in de bar.
 * - "Was samen met een man" is waar voor Anna (Bas). Staat Anna met Eva in een kamer, dan is
 *   het onwaar: informatief. Dat ene tweetal moet er wel bij zitten: in de plaatsingen met
 *   Anna bij Bas of bij Daan is de clue waar.
 * - "Was samen met een vrouw" mag bij Anna niet: behalve Anna is er één vrouw (R-CLUE-9).
 * - "Was niet alleen" is altijd waar: geen kandidaat. C-WITH en C-ALONE-WITH noemen Daan niet.
 * - Globaal: elke kamer heeft altijd precies twee personen. Elke globale clue is dus altijd
 *   waar of altijd onwaar, ook "er was geen lege kamer": geen kandidaten.
 */
function twoHalvesBoard(): { puzzle: Puzzle; solution: Solution } {
  const keuken = ["keuken", "keuken", "keuken", "keuken"];
  const bar = ["bar", "bar", "bar", "bar"];
  return {
    puzzle: {
      formatVersion: 1,
      size: 4,
      difficulty: "makkelijk",
      rooms: [
        { id: "keuken", name: "Keuken" },
        { id: "bar", name: "Bar" },
      ],
      roomGrid: [keuken, [...keuken], bar, [...bar]],
      objects: [],
      persons: [
        { name: "Anna", gender: "v", role: "suspect", clues: [] },
        { name: "Bas", gender: "m", role: "suspect", clues: [] },
        { name: "Eva", gender: "v", role: "suspect", clues: [] },
        { name: "Daan", gender: "m", role: "victim", clues: [{ type: "R-KILL-1" }] },
      ],
      globalClues: [],
    },
    solution: { formatVersion: 1, placements: { Anna: [0, 0], Bas: [1, 1], Eva: [2, 2], Daan: [3, 3] } },
  };
}

test("V-CLUE-INFORMATIVE: op het 4×4-bord met twee kamers van twee rijen zijn de kandidaten over kamergenoten precies de ware clues die onwaar zijn als Anna met Eva in een kamer staat, en is geen globale clue een kandidaat", () => {
  const { puzzle, solution } = twoHalvesBoard();
  assert.deepEqual(validateSolution(puzzle, solution), []);
  const candidates = candidateClues(puzzle, solution);
  const aboutRoommates: ClueType[] = ["C-ALONE", "C-WITH", "C-ALONE-WITH", "C-WITH-GENDER"];
  assert.deepEqual(
    cluesOf(candidates, "Anna").filter((clue) => aboutRoommates.includes(clue.type)),
    [
      { type: "C-WITH", person: "Bas" },
      { type: "C-WITH", person: "Eva", negated: true },
      { type: "C-ALONE-WITH", person: "Bas" },
      { type: "C-ALONE-WITH", person: "Eva", negated: true },
      { type: "C-WITH-GENDER", gender: "m" },
    ],
  );
  // "Er was geen lege kamer" is waar in de oplossing, maar ook in elke andere plaatsing.
  assert.equal(holdsGlobal({ type: "G-NO-EMPTY" }, puzzle, solution), true);
  assert.deepEqual(candidates.globalClues, []);
});

// --- Een clue die op dit bord altijd waar is (valkuil a) ---

test("V-CLUE-INFORMATIVE: op landhuis-6x6, een bord zonder plant, is 'stond niet naast een plant' bij geen enkele verdachte een kandidaat, en de verifier meldt die clue als niet-informatief", () => {
  const { puzzle, solution } = golden("landhuis-6x6");
  assert.ok(!puzzle.objects.some((object) => object.type === "plant"));
  const notBesidePlant: SuspectClue = { type: "C-BESIDE", object: "plant", negated: true };
  const notBesideTable: SuspectClue = { type: "C-BESIDE", object: "table", negated: true };

  const candidates = candidateClues(bareBoard(puzzle), solution);
  assert.equal(candidates.suspects.length, 5);
  for (const { person, clues } of candidates.suspects) {
    // De clue is waar in de oplossing: hij valt af omdat hij niets zegt, niet omdat hij onwaar is.
    assert.equal(holds(notBesidePlant, person, puzzle, solution), true);
    assert.ok(!keys(clues).includes(key(notBesidePlant)), person);
  }
  // Er staat wel een tafel: wie er niet naast stond, kan die clue krijgen.
  assert.ok(keys(cluesOf(candidates, "Julia")).includes(key(notBesideTable)));

  const henk = puzzle.persons.find((person) => person.name === "Henk");
  assert.ok(henk !== undefined);
  const verdict = verifyPuzzle(withClue(puzzle, notBesidePlant, "Henk"));
  assert.deepEqual(verdict.uninformativeClues, [{ scope: "person", person: "Henk", index: henk.clues.length }]);
});

// --- Vormen die nooit mogen ---

test("R-CLUE-3: geen kandidaat is C-ON met een blokkerend objecttype; C-ON met een bezetbaar type komt wel voor", () => {
  for (const { name, puzzle, solution } of GOLDEN) {
    const on = onClues(candidateClues(bareBoard(puzzle), solution));
    assert.deepEqual(
      on.filter((clue) => clue.negated !== true && !isOccupiable(clue.object)),
      [],
      name,
    );
  }
  // Lucas zat in de fauteuil van landhuis-6x6.
  const { puzzle, solution } = golden("landhuis-6x6");
  const lucas = cluesOf(candidateClues(bareBoard(puzzle), solution), "Lucas");
  assert.ok(keys(lucas).includes(key({ type: "C-ON", object: "armchair" })));
});

test("R-CLUE-6: geen kandidaat is een ontkende C-ON met een blokkerend objecttype, ook niet met de tafel die op het bord staat; een ontkende C-ON met een bezetbaar type komt wel voor", () => {
  for (const { name, puzzle, solution } of GOLDEN) {
    const on = onClues(candidateClues(bareBoard(puzzle), solution));
    assert.deepEqual(
      on.filter((clue) => clue.negated === true && !isOccupiable(clue.object)),
      [],
      name,
    );
  }
  const { puzzle, solution } = golden("landhuis-6x6");
  assert.ok(puzzle.objects.some((object) => object.type === "table"));
  const henk = cluesOf(candidateClues(bareBoard(puzzle), solution), "Henk");
  assert.ok(keys(henk).includes(key({ type: "C-ON", object: "sofa", negated: true })));
});

test("R-CLUE-5: geen kandidaat noemt de eigen persoon", () => {
  for (const { name, puzzle, solution } of GOLDEN) {
    const { suspects } = candidateClues(bareBoard(puzzle), solution);
    assert.equal(suspects.length, puzzle.size - 1, name);
    for (const { person, clues } of suspects) {
      const named = clues.flatMap((clue) => ("person" in clue ? [clue.person] : []));
      assert.ok(named.length > 0, `${name}: ${person}`);
      assert.ok(!named.includes(person), `${name}: ${person}`);
    }
  }
});

test("V-CLUE-NO-REVEAL: geen C-WITH of C-ALONE-WITH noemt het slachtoffer, ook niet ontkend; C-DIR en C-OFFSET mogen dat wel (§4.2)", () => {
  for (const { name, puzzle, solution } of GOLDEN) {
    const victim = puzzle.persons.find((person) => person.role === "victim");
    assert.ok(victim !== undefined);
    const naming = allSuspectClues(candidateClues(bareBoard(puzzle), solution)).filter(
      (clue) => "person" in clue && clue.person === victim.name,
    );
    const types = new Set(naming.map((clue) => clue.type));
    assert.deepEqual([...types].sort(), ["C-DIR", "C-OFFSET"], name);
    assert.ok(naming.some((clue) => clue.negated === true), name);
    assert.ok(naming.some((clue) => clue.negated !== true), name);
  }
});

test("R-CLUE-9: C-WITH-GENDER is alleen een kandidaat als er behalve de verdachte minstens twee personen van dat geslacht zijn: in tuinhuis-4x4 krijgt Noor geen 'vrouw' en krijgen Bram en Thijs geen 'man'", () => {
  // Bram (m), Emma (v, slachtoffer), Noor (v), Thijs (m).
  const { puzzle, solution } = golden("tuinhuis-4x4");
  const withGender = (candidates: CandidateClues, person: string): SuspectClue[] =>
    cluesOf(candidates, person).filter((clue) => clue.type === "C-WITH-GENDER");
  const candidates = candidateClues(bareBoard(puzzle), solution);

  // Behalve Bram en behalve Thijs is er één man, maar zijn er twee vrouwen (Emma en Noor).
  assert.deepEqual(withGender(candidates, "Bram"), [{ type: "C-WITH-GENDER", gender: "v" }]);
  assert.deepEqual(withGender(candidates, "Thijs"), [{ type: "C-WITH-GENDER", gender: "v", negated: true }]);
  // Behalve Noor is er één vrouw: Emma, het slachtoffer. "Niet samen met een vrouw" is waar
  // (Noor stond alleen in de hal), maar zou zeggen dat Noor de moordenaar niet is.
  // "Niet samen met een man" mag naar zijn vorm wel, maar zegt hier niets: staat Noor bij een
  // man, dan staat het slachtoffer bij de andere man, en dan blijft de keuken (rij 0) leeg.
  const notWithWoman: SuspectClue = { type: "C-WITH-GENDER", gender: "v", negated: true };
  assert.equal(holds(notWithWoman, "Noor", puzzle, solution), true);
  assert.deepEqual(
    validatePuzzle(withClue(puzzle, notWithWoman, "Noor")).map((error) => error.rule),
    ["R-CLUE-9"],
  );
  assert.deepEqual(withGender(candidates, "Noor"), []);

  // Dezelfde plattegrond en oplossing, maar Thijs is een vrouw: behalve Noor zijn er nu twee
  // vrouwen, en dezelfde clue is een kandidaat. Alleen R-CLUE-9 hield hem dus tegen.
  const twoWomen = bareBoard(puzzle);
  for (const person of twoWomen.persons) {
    if (person.name === "Thijs") {
      person.gender = "v";
    }
  }
  assert.deepEqual(withGender(candidateClues(twoWomen, solution), "Noor"), [notWithWoman]);
});

test("R-CLUE-8: elke k ligt binnen het bereik: C-ROW en C-COL 0 tot en met N − 1, C-OFFSET 1 tot en met N − 1, G-COUNT-ROOM hooguit max(2, N − 2), en de randen komen voor", () => {
  // In de balzaal van feest-6x6 (4×4 cellen) passen vier personen: daar komt k = 4 voor.
  const { puzzle, solution } = golden("feest-6x6");
  const candidates = candidateClues(bareBoard(puzzle), solution);
  const ksOf = (types: ClueType[], clues: readonly AnyClue[]): number[] =>
    [...new Set(clues.flatMap((clue) => (types.includes(clue.type) && "k" in clue ? [clue.k] : [])))].sort();
  assert.deepEqual(ksOf(["C-ROW"], allSuspectClues(candidates)), [0, 1, 2, 3, 4, 5]);
  assert.deepEqual(ksOf(["C-COL"], allSuspectClues(candidates)), [0, 1, 2, 3, 4, 5]);
  assert.deepEqual(ksOf(["C-OFFSET"], allSuspectClues(candidates)), [1, 2, 3, 4, 5]);
  assert.deepEqual(ksOf(["G-COUNT-ROOM"], candidates.globalClues), [1, 2, 3, 4]);
});

test("G-6: geen kandidaat is G-COUNT-ROOM met k = 0, positief of ontkend; de lege eetkamer van landhuis-6x6 geeft G-EMPTY-ROOM", () => {
  for (const { name, puzzle, solution } of GOLDEN) {
    const zero = candidateClues(bareBoard(puzzle), solution).globalClues.filter(
      (clue) => clue.type === "G-COUNT-ROOM" && clue.k === 0,
    );
    assert.deepEqual(zero, [], name);
  }
  const { puzzle, solution } = golden("landhuis-6x6");
  // De clue zelf is waar en goedgevormd: alleen G-6 houdt hem tegen.
  const countZero: GlobalClue = { type: "G-COUNT-ROOM", room: "eetkamer", k: 0 };
  assert.equal(holdsGlobal(countZero, puzzle, solution), true);
  assert.deepEqual(validatePuzzle(withClue(puzzle, countZero)), []);
  const globalClues = candidateClues(bareBoard(puzzle), solution).globalClues;
  assert.ok(keys(globalClues).includes(key({ type: "G-EMPTY-ROOM", room: "eetkamer" })));
});

test("R-CLUE-1: elke kandidaat is waar in de oplossing", () => {
  for (const { name, puzzle, solution } of GOLDEN) {
    const candidates = candidateClues(bareBoard(puzzle), solution);
    assert.equal(candidates.suspects.length, puzzle.size - 1, name);
    for (const { person, clues } of candidates.suspects) {
      assert.ok(clues.length > 0, `${name}: ${person}`);
      assert.deepEqual(
        clues.filter((clue) => !holds(clue, person, puzzle, solution)),
        [],
        `${name}: ${person}`,
      );
    }
    assert.deepEqual(
      candidates.globalClues.filter((clue) => !holdsGlobal(clue, puzzle, solution)),
      [],
      name,
    );
    assert.ok(candidates.globalClues.length > 0, name);
  }
});

test("R-CLUE-7: elke verdachte heeft een eigen lijst met alleen C-clues, in de volgorde van de puzzel; het slachtoffer heeft geen lijst en de globale lijst heeft alleen G-clues", () => {
  for (const { name, puzzle, solution } of GOLDEN) {
    const candidates = candidateClues(bareBoard(puzzle), solution);
    assert.deepEqual(
      candidates.suspects.map((suspect) => suspect.person),
      puzzle.persons.filter((person) => person.role === "suspect").map((person) => person.name),
      name,
    );
    assert.ok(allSuspectClues(candidates).every((clue) => clue.type.startsWith("C-")), name);
    assert.ok(candidates.globalClues.every((clue) => clue.type.startsWith("G-")), name);
    assert.ok(candidates.globalClues.length > 0, name);
  }
});

// --- Toegestane clue-typen (D-4) ---

test("D-4: met clueTypes = [C-ROOM, C-ROW] heeft elke kandidaat type C-ROOM of C-ROW: precies de kandidaten van die typen uit de volledige lijst, en geen globale", () => {
  const { puzzle, solution } = golden("landhuis-6x6");
  const board = bareBoard(puzzle);
  const all = candidateClues(board, solution);
  const limited = candidateClues(board, solution, { clueTypes: ["C-ROOM", "C-ROW"] });

  assert.deepEqual(limited.globalClues, []);
  assert.deepEqual(
    limited.suspects,
    all.suspects.map(({ person, clues }) => ({
      person,
      clues: clues.filter((clue) => clue.type === "C-ROOM" || clue.type === "C-ROW"),
    })),
  );
  const types = new Set(allSuspectClues(limited).map((clue) => clue.type));
  assert.deepEqual([...types].sort(), ["C-ROOM", "C-ROW"]);
});

test("D-4: met alleen een globaal type in clueTypes heeft geen verdachte kandidaten, en met een lege lijst is er geen enkele kandidaat", () => {
  const { puzzle, solution } = golden("landhuis-6x6");
  const board = bareBoard(puzzle);
  const onlyEmpty = candidateClues(board, solution, { clueTypes: ["G-EMPTY-ROOM"] });
  assert.deepEqual(allSuspectClues(onlyEmpty), []);
  assert.ok(onlyEmpty.globalClues.length > 0);
  assert.ok(onlyEmpty.globalClues.every((clue) => clue.type === "G-EMPTY-ROOM"));

  const none = candidateClues(board, solution, { clueTypes: [] });
  assert.deepEqual(allSuspectClues(none), []);
  assert.deepEqual(none.globalClues, []);
  assert.equal(none.suspects.length, 5);
});

test("D-4: zonder clueTypes doen alle clue-typen uit §4.2 mee: CANDIDATE_CLUE_TYPES is de catalogus zonder de moordregel, en de standaard geeft hetzelfde als die lijst meegeven", () => {
  // §4.2 heeft 14 rijen; C-ROW en C-COL delen een rij, dus het formaat kent 15 typen (§6.5).
  assert.equal(CANDIDATE_CLUE_TYPES.length, 15);
  assert.deepEqual(
    [...CANDIDATE_CLUE_TYPES].sort(),
    Object.keys(CLUE_PARAMETERS)
      .filter((type) => type !== "R-KILL-1")
      .sort(),
  );
  const { puzzle, solution } = golden("feest-6x6");
  const board = bareBoard(puzzle);
  assert.deepEqual(candidateClues(board, solution), candidateClues(board, solution, { clueTypes: CANDIDATE_CLUE_TYPES }));
  assert.deepEqual(candidateClues(board, solution), candidateClues(board, solution, {}));
});

test("D-3: over de golden fixtures komt elk clue-type uit §4.2 als kandidaat voor", () => {
  const types = new Set<string>();
  for (const { puzzle, solution } of GOLDEN) {
    const candidates = candidateClues(bareBoard(puzzle), solution);
    for (const clue of [...allSuspectClues(candidates), ...candidates.globalClues]) {
      types.add(clue.type);
    }
  }
  assert.deepEqual([...types].sort(), [...CANDIDATE_CLUE_TYPES].sort());
});

// --- Algemene eigenschappen ---

test("ALG: een onbekend clue-type in clueTypes geeft een RangeError die het type noemt", () => {
  const { puzzle, solution } = golden("tuinhuis-4x4");
  const clueTypes = ["C-ROOM", "C-HAT"] as unknown as CandidateClueType[];
  assert.throws(
    () => candidateClues(bareBoard(puzzle), solution, { clueTypes }),
    (error: unknown) => error instanceof RangeError && error.message.includes("C-HAT"),
  );
});

test("ALG: de moordregel R-KILL-1 in clueTypes geeft een RangeError: hij is geen kandidaat maar de vaste clue van het slachtoffer", () => {
  const { puzzle, solution } = golden("tuinhuis-4x4");
  const clueTypes = ["C-ROOM", "R-KILL-1"] as unknown as CandidateClueType[];
  assert.throws(
    () => candidateClues(bareBoard(puzzle), solution, { clueTypes }),
    (error: unknown) => error instanceof RangeError && error.message.includes("R-KILL-1"),
  );
});

test("ALG: de clues die al in de puzzel staan, tellen niet mee: het bord met en zonder clues geeft dezelfde kandidaten", () => {
  for (const { name, puzzle, solution } of GOLDEN) {
    assert.deepEqual(candidateClues(puzzle, solution), candidateClues(bareBoard(puzzle), solution), name);
  }
});

test("ALG: candidateClues wijzigt de puzzel en de oplossing niet", () => {
  const { puzzle, solution } = golden("feest-6x6");
  const puzzleBefore = structuredClone(puzzle);
  const solutionBefore = structuredClone(solution);
  candidateClues(puzzle, solution);
  assert.deepEqual(puzzle, puzzleBefore);
  assert.deepEqual(solution, solutionBefore);
});

test("ALG: twee keer aanroepen geeft twee keer dezelfde lijst in dezelfde volgorde, en geen clue staat er dubbel in", () => {
  for (const { name, puzzle, solution } of GOLDEN) {
    const first = candidateClues(puzzle, solution);
    assert.equal(JSON.stringify(candidateClues(puzzle, solution)), JSON.stringify(first), name);
    for (const { person, clues } of first.suspects) {
      assert.equal(new Set(keys(clues)).size, clues.length, `${name}: ${person}`);
    }
    assert.equal(new Set(keys(first.globalClues)).size, first.globalClues.length, name);
  }
});

test("ALG: candidateClues is snel genoeg voor 6×6: hoogstens 2 s per bord op de golden 6×6-fixtures, ook op atelier-6x6 zonder objecten, waar alle 518.400 plaatsingen volgens R-PLACE langskomen", (t) => {
  const boards = GOLDEN.filter((fixture) => fixture.puzzle.size === 6);
  assert.equal(boards.length, 3);
  assert.deepEqual(golden("atelier-6x6").puzzle.objects, []);
  for (const { name, puzzle, solution } of boards) {
    const start = performance.now();
    const candidates = candidateClues(puzzle, solution);
    const elapsed = performance.now() - start;
    const count = allSuspectClues(candidates).length + candidates.globalClues.length;
    t.diagnostic(`${name}: ${count} kandidaten in ${elapsed.toFixed(0)} ms`);
    assert.ok(elapsed <= 2_000, `${name}: candidateClues duurde ${elapsed.toFixed(0)} ms`);
  }
});

test("ALG: de volgorde van de personen in de puzzel verandert de kandidaten per verdachte niet", () => {
  const { puzzle, solution } = golden("atelier-6x6");
  const reversed = structuredClone(puzzle);
  reversed.persons.reverse();
  const expected = candidateClues(puzzle, solution);
  const actual = candidateClues(reversed, solution);
  assert.deepEqual(
    actual.suspects.map((suspect) => suspect.person),
    expected.suspects.map((suspect) => suspect.person).reverse(),
  );
  for (const { person, clues } of expected.suspects) {
    assert.deepEqual(keys(cluesOf(actual, person)), keys(clues), person);
  }
  assert.deepEqual(keys(actual.globalClues), keys(expected.globalClues));
});
