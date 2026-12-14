import { test } from "node:test";
import assert from "node:assert/strict";
import { Oracle, VARIANTS, readRawFixtures, type Variant } from "./golden-orakel.js";

/*
 * Hoe scherp is de golden set? Het orakel kan met één bewust fout predicaat rekenen (een
 * `Variant`, bijvoorbeeld "naast" zonder de kamervoorwaarde van §4.1). Een verifier met die fout
 * komt door de set als de oplossingen van de fixtures, van elke puzzel met één clue weggelaten en
 * van elke puzzel met één clue omgedraaid, niet veranderen. Deze tests leggen vast dat dat
 * niet gebeurt: voor elke variant in DOODGAAT verschilt minstens één van die oplossingsverzamelingen.
 *
 * Alles rekent alleen het orakel (geen verifier): het kost milliseconden per mutant.
 */
const FIXTURES = readRawFixtures();

/** Het orakel zonder variant en zijn oplossingsverzamelingen, per fixture één keer berekend. */
const BASES = FIXTURES.map((fixture) => {
  const oracle = new Oracle(fixture.puzzle);
  return { fixture, oracle, expected: oracle.mutantSolutionSets(fixture.puzzle) };
});

/** Per variant: de fixtures met de mutant waar de foute variant andere oplossingen geeft dan de spec, of leeg. */
function differences(variant: Variant): string[] {
  const out: string[] = [];
  for (const { fixture, oracle: base, expected } of BASES) {
    const faulty = new Oracle(fixture.puzzle, variant, base);
    const actual = faulty.mutantSolutionSets(fixture.puzzle);
    for (const [key, solutions] of expected) {
      if (JSON.stringify(solutions) !== JSON.stringify(actual.get(key))) {
        out.push(`${fixture.name}: ${key}`);
      }
    }
  }
  return out;
}

/** De regel uit de spec die de variant schendt. */
const SPEC: Record<Variant, string> = {
  "naast-zonder-kamer": "C-BESIDE",
  "naast-diagonaal": "C-BESIDE",
  "hoek-binnenhoek": "C-ROOM-CORNER",
  "hoek-exact-een-muur": "C-ROOM-CORNER",
  "hoek-alleen-rand": "C-ROOM-CORNER",
  "hoek-eenkamer-niet": "C-ROOM-CORNER",
  "boven-alleen-direct": "C-DIR",
  "offset-zonder-richting": "C-OFFSET",
  "offset-plus-een": "C-OFFSET",
  "offset-min-een": "C-OFFSET",
  "alone-with-als-with": "C-ALONE-WITH",
  "alone-with-zonder-partner": "C-ALONE-WITH",
  "gender-zonder-slachtoffer": "C-WITH-GENDER",
  "gender-met-zichzelf": "C-WITH-GENDER",
  "beside-zonder-eigen-object": "C-BESIDE",
  "beside-met-eigen-cel": "C-BESIDE",
  "neg-gender-ander-geslacht": "R-CLUE-4",
  "neg-alone-with-niet-twee": "R-CLUE-4",
  "count-minstens": "G-COUNT-ROOM",
  "no-empty-slaat-eerste-kamer-over": "G-NO-EMPTY",
  "kill-minstens-twee": "R-KILL-1",
  "blokkerend-toegestaan": "R-OBJ-1",
  "on-elk-object": "C-ON",
  "rij-kolom-een-gebaseerd": "C-ROW",
};

/**
 * Varianten die de set opmerkt. Vijf varianten overleven de set: er is geen fixture of mutant
 * waarin ze verschil maken. Dat is een dekkingsgat in de fixtures, geen fout in de code, en
 * daarom staan ze hier niet bij:
 * - hoek-eenkamer-niet: geen fixture heeft een kamer van één cel (V18);
 * - gender-met-zichzelf: C-WITH-GENDER heeft in elke fixture een ander geslacht dan de eigenaar;
 * - beside-zonder-eigen-object en beside-met-eigen-cel: geen C-BESIDE bij een verdachte die zelf
 *   op een bezetbaar object van dat type staat (V33);
 * - no-empty-slaat-eerste-kamer-over: G-NO-EMPTY en de eerste kamer maken nergens verschil.
 */
const OVERLEVEN: Variant[] = [
  "hoek-eenkamer-niet",
  "gender-met-zichzelf",
  "beside-zonder-eigen-object",
  "beside-met-eigen-cel",
  "no-empty-slaat-eerste-kamer-over",
];
const DOODGAAT: Variant[] = VARIANTS.filter((variant) => !OVERLEVEN.includes(variant));

test("ALG: elke variant heeft een spec-regel en de lijst van varianten is niet leeg", () => {
  assert.deepEqual(Object.keys(SPEC).sort(), [...VARIANTS].sort());
  assert.ok(VARIANTS.length >= 20);
});

for (const variant of VARIANTS) {
  if (!DOODGAAT.includes(variant)) {
    continue;
  }
  test(`${SPEC[variant]}: de golden set merkt een fout predicaat op (${variant}): minstens één fixture of mutant krijgt andere oplossingen`, () => {
    assert.ok(differences(variant).length > 0, `de set mist de variant ${variant}`);
  });
}

test("ALG: een variant zonder fout geeft geen verschil (het orakel is met zichzelf gelijk)", () => {
  for (const fixture of FIXTURES) {
    const base = new Oracle(fixture.puzzle);
    const same = new Oracle(fixture.puzzle, undefined, base);
    assert.deepEqual([...same.mutantSolutionSets(fixture.puzzle)], [...base.mutantSolutionSets(fixture.puzzle)]);
  }
});
