import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { parsePuzzle, type Cell, type Puzzle } from "../model/puzzle.js";
import { loadGoldenFixtures } from "../verifier/golden-fixtures.js";
import { cellKey } from "./cell-key.js";
import type { HintBoard } from "./hint.js";
import { prepareHint, type Hint, type HintFinder, type PreviousHint } from "./hint-choice.js";

/*
 * De keuze van de hint (UI-HINT, besluit V87), tweede laag: de gelijke standen van "Keuze" (de
 * eerste `X` in de volgorde van `persons`, dan de eerste `C`), de vorige hints en "Daarmee"
 * ("alleen als de vorige hints nodig zijn"), borden in elke volgorde van plaatsen en doorstrepen,
 * en `N = 4`.
 *
 * De verwachtingen in src/fixtures/hint-choice/orakel.json komen uit een eenvoudig orakel dat
 * alleen uit de spec is geschreven (brute force over alle toewijzingen van de genoemde personen,
 * L-12 letterlijk), en dus ook geen code deelt met het gevolg van src/solver/consequence.ts. Zie de
 * README in die map. Elke rij van het orakel draait ook met de `persons` van de puzzel in een andere
 * volgorde: de handgemaakte puzzels hebben hun personen op naam gesorteerd, dus een implementatie
 * die op naam sorteert in plaats van op `persons` slaagt anders overal.
 */

type Expected =
  | { kind: "wrongPerson"; person: string }
  | { kind: "wrongCross"; cell: Cell }
  | { kind: "allPlaced" | "none" }
  | { kind: "place" | "narrow"; person: string; clues: unknown[]; remaining: Cell[]; struck: number; usesPrevious: boolean };

interface Row {
  label: string;
  fixture: string;
  /** De persoonsnamen in de volgorde waarin de puzzel ze heeft, of `null` voor de volgorde van de fixture. */
  order: string[] | null;
  place: Record<string, Cell>;
  cross: Cell[];
  prev: PreviousHint[];
  /** Eén hint, of bij een reeks elke hint na de vorige (staphint: erbij, plaatshint: persoon geplaatst). */
  expected: Expected[];
}

const ROWS: readonly Row[] = JSON.parse(
  readFileSync(new URL("../../src/fixtures/hint-choice/orakel.json", import.meta.url), "utf8"),
) as Row[];

const SNAPSHOT_FILES: Record<string, string> = { "preview:gemiddeld:1": "preview-gemiddeld-1", "snapshot:1": "snapshot-1" };

function basePuzzle(fixture: string): Puzzle {
  const snapshot = SNAPSHOT_FILES[fixture];
  if (snapshot !== undefined) {
    const parsed = parsePuzzle(readFileSync(new URL(`../../src/fixtures/snapshots/${snapshot}.puzzle.json`, import.meta.url), "utf8"));
    assert.ok(parsed.ok, fixture);
    return parsed.value;
  }
  const found = loadGoldenFixtures().find(({ name }) => name === fixture);
  assert.ok(found, fixture);
  return found.puzzle;
}

function reordered(puzzle: Puzzle, order: readonly string[] | null): Puzzle {
  if (order === null) return puzzle;
  assert.deepEqual([...order].sort(), puzzle.persons.map(({ name }) => name).sort());
  return { ...puzzle, persons: order.map((name) => puzzle.persons.find((person) => person.name === name)!) };
}

const finders = new Map<string, HintFinder>();
/** Eén keer per puzzel en volgorde voorbereiden, zoals de pagina dat doet. */
function finderFor(fixture: string, order: readonly string[] | null): HintFinder {
  const key = JSON.stringify([fixture, order]);
  let found = finders.get(key);
  if (found === undefined) {
    found = prepareHint(reordered(basePuzzle(fixture), order)).find;
    finders.set(key, found);
  }
  return found;
}

function board(placements: Record<string, Cell> = {}, crossed: readonly Cell[] = []): HintBoard {
  return { placements: new Map(Object.entries(placements)), crossed: new Set(crossed.map(cellKey)) };
}

/** Wat het orakel van een hint zegt: genoeg om elke keuze van UI-HINT te onderscheiden. */
function project(hint: Hint): Expected {
  switch (hint.kind) {
    case "place":
    case "narrow":
      return { kind: hint.kind, person: hint.person, clues: hint.clues, remaining: hint.remaining, struck: hint.struck.length, usesPrevious: hint.usesPrevious };
    default:
      return hint;
  }
}

/** Volgt de hints zoals een speler: een staphint hoort daarna bij de vorige hints, na een plaatshint staat de persoon op zijn cel. */
function check(row: Row): void {
  const find = finderFor(row.fixture, row.order);
  const placements = { ...row.place };
  const previous: PreviousHint[] = [...row.prev];
  row.expected.forEach((expected, step) => {
    const hint = find(board(placements, row.cross), previous);
    assert.deepEqual(project(hint), expected, `${row.label}, hint ${step + 1}`);
    if (hint.kind === "narrow") previous.push({ person: hint.person, remaining: hint.remaining });
    if (hint.kind === "place") placements[hint.person] = hint.remaining[0]!;
  });
}

const rowsLike = (pattern: RegExp): Row[] => {
  const rows = ROWS.filter(({ label }) => pattern.test(label));
  assert.ok(rows.length > 0, String(pattern));
  return rows;
};

test("UI-HINT: elke puzzel op een leeg bord geeft de hint van het onafhankelijke orakel, ook als `persons` een andere volgorde heeft dan op naam (keuze 4 en 5, N = 4 tot en met 6, makkelijk en gemiddeld)", () => {
  const rows = rowsLike(/^leeg bord/);
  assert.ok(rows.some(({ fixture }) => fixture === "tuinhuis-4x4"), "N = 4");
  rows.forEach(check);
});

test("UI-HINT: gelijke stand bij een plaatshint: de minste clues gaan voor een eerdere persoon, dan de eerste persoon in `persons`, dan de eerste keuze van clues (keuze 4)", () => {
  const rows = rowsLike(/^K(4|5|6|8) /);
  // K6 en K8 hebben in de omgekeerde volgorde een andere eerste persoon dan in de gewone.
  const persons = new Set(rows.filter(({ label }) => /^K6 /.test(label)).map(({ expected }) => (expected[0] as { person: string }).person));
  assert.equal(persons.size, 2, "Julia en Lotte");
  rows.forEach(check);
});

test("UI-HINT: gelijke stand bij een staphint: bij gelijke winst de minste clues, ook voor een latere persoon (keuze 5)", () => {
  const rows = rowsLike(/^K12 /);
  rows.forEach(check);
  const [first] = rows;
  assert.ok(first?.expected[0]?.kind === "narrow");
  // Henk komt vóór Julia en wint hier even veel met twee clues: de ene clue van Julia gaat voor.
  assert.equal(first.expected[0].person, "Julia");
  assert.equal(first.expected[0].clues.length, 1);
});

test("UI-HINT: willekeurige foutloze borden met een willekeurige volgorde van `persons` geven de hint van het onafhankelijke orakel (keuze 4 en 5, vaste seed)", () => {
  const rows = rowsLike(/^willekeurig/);
  assert.ok(rows.length >= 12, `${rows.length} borden`);
  rows.forEach(check);
});

test("UI-HINT: een reeks hints bouwt voort op de vorige hints, en zegt alleen dat ze nodig zijn als ze dat zijn (vorige hints, 'Daarmee')", () => {
  const rows = rowsLike(/^reeks/);
  const seen = { needed: 0, notNeeded: 0, narrow: 0, place: 0 };
  for (const row of rows) {
    check(row);
    row.expected.forEach((step, index) => {
      if (step.kind === "place" || step.kind === "narrow") {
        seen[step.kind]++;
        if (index > 0 && row.expected.slice(0, index).some(({ kind }) => kind === "narrow")) seen[step.usesPrevious ? "needed" : "notNeeded"]++;
      }
    });
    assert.equal(row.expected.at(-1)?.kind, "allPlaced", row.label);
  }
  // Zonder die telling zou de test niets bewijzen: er zijn hints die de vorige nodig hebben én hints die ze niet nodig hebben.
  assert.ok(seen.needed >= 10 && seen.notNeeded >= 10 && seen.narrow >= 10 && seen.place >= 20, JSON.stringify(seen));
});

test("UI-HINT: de vorige hints gelden voor een persoon, en ze zijn alleen 'nodig' als de hint zonder hen meer cellen zou overlaten: feest-6x6 na Femke (nodig) en preview:gemiddeld:1 na Anna en Joost (niet nodig) (vorige hints, 'Daarmee')", () => {
  const rows = rowsLike(/^vorige hints/);
  assert.deepEqual(
    rows.map(({ expected }) => (expected[0] as { usesPrevious: boolean }).usesPrevious),
    [false, true, true],
  );
  rows.forEach(check);
});

test("UI-HINT: dezelfde vorige hints in een andere volgorde geven dezelfde hint, en een staphint herhaalt zich niet als de vorige hint zijn winst al heeft (vorige hints)", () => {
  const find = finderFor("feest-6x6", null);
  const femke: PreviousHint = { person: "Femke", remaining: [[0, 1], [1, 1]] };
  const joost: PreviousHint = { person: "Joost", remaining: [[5, 0], [5, 2]] };
  const ruben = find(board(), [femke, joost]);
  assert.deepEqual(find(board(), [joost, femke]), ruben);
  assert.ok(ruben.kind === "narrow" && ruben.person !== "Femke" && ruben.person !== "Joost" && ruben.usesPrevious);
});

test("UI-HINT: een fout op het bord gaat altijd voor, ook met vorige hints: de fouthint is dan gelijk aan die zonder vorige hints (keuze 1, vorige hints)", () => {
  const find = finderFor("feest-6x6", null);
  const femke: PreviousHint = { person: "Femke", remaining: [[0, 1], [1, 1]] };
  const joost: PreviousHint = { person: "Joost", remaining: [[5, 0], [5, 2]] };
  for (const on of [board({ Ruben: [0, 0] }), board({}, [[1, 1]]), board({ Eva: [3, 0], Koen: [0, 0] }, [[1, 1]])]) {
    const without = find(on, []);
    assert.ok(without.kind === "wrongPerson" || without.kind === "wrongCross");
    assert.deepEqual(find(on, [femke, joost]), without);
  }
});

test("UI-HINT: bij twee verkeerde plaatsingen telt de eerste in `persons`, niet de eerste die geplaatst is of op naam (keuze 1)", () => {
  const { solution } = loadGoldenFixtures().find(({ name }) => name === "landhuis-6x6")!;
  assert.ok(solution.placements.Lotte && solution.placements.Henk);
  const wrong = { Lotte: [5, 2], Henk: [0, 1] } as Record<string, Cell>;
  const order = ["Sophie", "Pieter", "Lucas", "Lotte", "Julia", "Henk"];
  const gewone = finderFor("landhuis-6x6", null);
  const omgekeerd = finderFor("landhuis-6x6", order);
  // Beide invoegvolgordes van de plaatsingen.
  for (const placements of [wrong, { Henk: wrong.Henk!, Lotte: wrong.Lotte! }]) {
    assert.deepEqual(gewone(board(placements), []), { kind: "wrongPerson", person: "Henk" });
    assert.deepEqual(omgekeerd(board(placements), []), { kind: "wrongPerson", person: "Lotte" });
  }
  // Iedereen staat op het bord, en twee zijn omgewisseld: dat is een fout, niet "controleer" (keuze 1 gaat voor keuze 3).
  const swapped = { ...solution.placements, Pieter: solution.placements.Sophie!, Sophie: solution.placements.Pieter! };
  assert.deepEqual(gewone(board(swapped), []), { kind: "wrongPerson", person: "Pieter" });
  assert.deepEqual(omgekeerd(board(swapped), []), { kind: "wrongPerson", person: "Sophie" });
});

test("UI-HINT: bij twee verkeerde doorstrepingen telt de eerste in leesvolgorde, in elke volgorde van doorstrepen, en een verkeerde plaatsing gaat voor een verkeerde doorstreping (keuze 2 en 1)", () => {
  const { solution } = loadGoldenFixtures().find(({ name }) => name === "landhuis-6x6")!;
  const find = finderFor("landhuis-6x6", null);
  const { Lotte: lotte, Lucas: lucas, Henk: henk } = solution.placements;
  assert.deepEqual([lotte, lucas, henk], [[5, 0], [4, 1], [0, 5]]);
  const cells: Cell[] = [[5, 0], [4, 1], [0, 5]];
  const permutations: Cell[][] = [[0, 1, 2], [0, 2, 1], [1, 0, 2], [1, 2, 0], [2, 0, 1], [2, 1, 0]].map((order) => order.map((i) => cells[i]!));
  for (const crossed of permutations) assert.deepEqual(find(board({}, crossed), []), { kind: "wrongCross", cell: [0, 5] }, JSON.stringify(crossed));
  // Alleen de doorstrepingen die niet bij de oplossing horen: geen fouthint, maar een gewone hint.
  assert.equal(["wrongCross", "wrongPerson"].includes(find(board({}, [[0, 0], [5, 5]]), []).kind), false);
  // Een persoon die verkeerd staat gaat voor een doorstreping die verkeerd is, wat de volgorde ook is.
  assert.deepEqual(find(board({ Henk: [0, 1] }, [[4, 1]]), []), { kind: "wrongPerson", person: "Henk" });
  assert.deepEqual(find(board({ Henk: [0, 1] }, [[0, 5], [5, 0]]), []), { kind: "wrongPerson", person: "Henk" });
});

test("UI-HINT: een goed bord met doorstrepingen die niet bij de oplossing horen geeft 'controleren', en met één persoon minder een plaatshint (keuze 3 en 4)", () => {
  const { solution } = loadGoldenFixtures().find(({ name }) => name === "landhuis-6x6")!;
  const find = finderFor("landhuis-6x6", null);
  assert.deepEqual(find(board(solution.placements, [[0, 0], [2, 2], [5, 5]]), []), { kind: "allPlaced" });
  const { Sophie, ...others } = solution.placements;
  const hint = find(board(others, [[0, 0], [2, 2], [5, 5]]), []);
  assert.ok(hint.kind === "place" && hint.clues.length === 0 && hint.person === "Sophie");
  assert.deepEqual(hint.remaining, [Sophie]);
});
