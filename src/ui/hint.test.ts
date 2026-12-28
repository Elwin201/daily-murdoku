import { test } from "node:test";
import assert from "node:assert/strict";
import type { ClueRef } from "../clues/failing-clues.js";
import type { Cell, Difficulty } from "../model/puzzle.js";
import { board, follow, subjectOf } from "../hint-oracle-fixture.js";
import { loadGoldenFixtures } from "../verifier/golden-fixtures.js";
import { renderDossier } from "./dossier.js";
import { NO_NEW_HINT, hintK, hintLevels, hintText, isHint } from "./hint.js";
import type { Hint } from "./hint-choice.js";
import { escapeHtml } from "./html.js";

/*
 * De teksten en het aantal niveaus van de hint (UI-HINT, besluit V87), zonder DOM: elke rij van de
 * twee teksttabellen, letterlijk. Welke hint het is, test hint-choice.test.ts; de niveaus en de reeks
 * in de speltoestand test play-hint.test.ts.
 */

const GOLDEN = loadGoldenFixtures();
function golden(name: string): (typeof GOLDEN)[number] {
  return GOLDEN.find((fixture) => fixture.name === name) ?? assert.fail(name);
}
const { puzzle: LANDHUIS } = golden("landhuis-6x6");
const { puzzle: FEEST } = golden("feest-6x6");
const { puzzle: VILLA } = golden("villa-6x6");

const clueOf = (person: string, index = 0): ClueRef => ({ scope: "person", person, index });
const GLOBAL: ClueRef = { scope: "global", index: 0 };

interface Deduction {
  person?: string;
  clues?: ClueRef[];
  remaining?: Cell[];
  struck?: Cell[];
  usesPrevious?: boolean;
}

function place({ person = "Lucas", clues = [clueOf("Lucas")], remaining = [[4, 1]], struck = [], usesPrevious = false }: Deduction = {}): Hint {
  return { kind: "place", person, clues, remaining, struck, usesPrevious };
}

function narrow({ person = "Lucas", clues = [clueOf("Lucas")], remaining = [[0, 1], [1, 1]], struck = [[2, 2], [3, 3]], usesPrevious = false }: Deduction = {}): Hint {
  return { kind: "narrow", person, clues, remaining, struck, usesPrevious };
}

const LUCAS = 'Hint: kijk naar de clue "Zat in een fauteuil." bij Lucas.';

test("UI-HINT: een plaatshint heeft drie niveaus: wie, welke rij en welk vak (tabel, UI-COORD)", () => {
  const hint = place();
  assert.equal(hintLevels(hint), 3);
  assert.deepEqual([1, 2, 3].map((level) => hintText(LANDHUIS, hint, level)), [
    `${LUCAS} Daarmee weet je waar Lucas stond.`,
    `${LUCAS} Daarmee weet je waar Lucas stond. Lucas stond in rij 5.`,
    `${LUCAS} Daarmee weet je waar Lucas stond. Lucas stond op Rij 5, kolom 2.`,
  ]);
});

test("UI-HINT: een staphint heeft twee niveaus: hoeveel vakken, en dan welke overblijven als dat er niet meer zijn dan er wegvallen (tabel)", () => {
  // Evenveel overblijvende als wegvallende vakken: dan noemt niveau 2 de vakken die overblijven.
  const hint = narrow();
  assert.equal(hintLevels(hint), 2);
  const first = `${LUCAS} Daarmee kan Lucas nog op 2 vakken staan.`;
  assert.deepEqual([1, 2].map((level) => hintText(LANDHUIS, hint, level)), [first, `${first} Dat zijn: rij 1, kolom 2; rij 2, kolom 2.`]);
});

test("UI-HINT: vallen er minder vakken weg dan er overblijven, dan noemt niveau 2 van een staphint de vakken die wegvallen (tabel)", () => {
  const hint = narrow({ remaining: [[0, 1], [1, 1], [5, 5]], struck: [[0, 0], [0, 4]] });
  assert.equal(hintText(LANDHUIS, hint, 2), `${LUCAS} Daarmee kan Lucas nog op 3 vakken staan. Deze vakken vallen af: rij 1, kolom 1 en 5.`);
});

test("UI-HINT: een lijst met vakken staat per rij bij elkaar, met een puntkomma tussen de rijen, komma's tussen de kolommen en \"en\" voor de laatste (tabel)", () => {
  const listed = (remaining: Cell[]): string => /Dat zijn: (.*)$/.exec(hintText(LANDHUIS, narrow({ remaining, struck: remaining }), 2))?.[1] ?? "";
  assert.equal(listed([[0, 1], [0, 2], [0, 4], [3, 5]]), "rij 1, kolom 2, 3 en 5; rij 4, kolom 6.");
  assert.equal(listed([[2, 0], [2, 5]]), "rij 3, kolom 1 en 6.");
  assert.equal(listed([[0, 0], [1, 0], [5, 0], [5, 1], [5, 2], [5, 3]]), "rij 1, kolom 1; rij 2, kolom 1; rij 6, kolom 1, 2, 3 en 4.");
});

test('UI-HINT: zijn de vorige hints nodig, dan staat er "Daarmee en met de vorige hints", bij een plaatshint en bij een staphint, op elk niveau (tabel)', () => {
  for (const level of [1, 2, 3]) assert.match(hintText(LANDHUIS, place({ usesPrevious: true }), level), /bij Lucas\. Daarmee en met de vorige hints weet je waar Lucas stond\./);
  for (const level of [1, 2]) assert.match(hintText(LANDHUIS, narrow({ usesPrevious: true }), level), /bij Lucas\. Daarmee en met de vorige hints kan Lucas nog op 2 vakken staan\./);
});

test("UI-HINT: een fouthint heeft twee niveaus: eerst dat er iets verkeerd is, dan wat (tabel, UI-COORD)", () => {
  const person: Hint = { kind: "wrongPerson", person: "Henk" };
  const cross: Hint = { kind: "wrongCross", cell: [4, 1] };
  assert.deepEqual([hintLevels(person), hintLevels(cross)], [2, 2]);
  assert.equal(hintText(LANDHUIS, person, 1), "Hint: er staat iemand op een verkeerd vak.");
  assert.equal(hintText(LANDHUIS, person, 2), "Hint: Henk staat op een verkeerd vak.");
  assert.equal(hintText(LANDHUIS, cross, 1), "Hint: op een doorgestreept vak staat toch iemand.");
  assert.equal(hintText(LANDHUIS, cross, 2), "Hint: haal de doorstreping op Rij 5, kolom 2 weg. Daar staat iemand.");
});

test("UI-HINT: staat iedereen op het bord, of is er geen hint, dan is er één niveau (tabel)", () => {
  assert.deepEqual([hintLevels({ kind: "allPlaced" }), hintLevels({ kind: "none" })], [1, 1]);
  assert.equal(hintText(LANDHUIS, { kind: "allPlaced" }, 1), 'Hint: iedereen staat goed. Klik op "Controleer oplossing".');
  assert.equal(hintText(LANDHUIS, { kind: "none" }, 1), "Er is geen nieuwe hint.");
  assert.equal(NO_NEW_HINT, "Er is geen nieuwe hint.");
});

test('UI-HINT: de bron zonder clue, met één, twee en drie clues; een globale clue staat "onder Algemeen" en de moordregel bij het slachtoffer (tabel van de bron, T-1, UI-GLOBAL, R-CLUE-0)', () => {
  const source = (puzzle: typeof VILLA, clues: ClueRef[]): string => /^Hint: (.*)\. Daarmee weet je waar Lucas stond\.$/.exec(hintText(puzzle, place({ clues }), 1))?.[1] ?? "";
  const anna = 'de clue "Was alleen met de moordenaar." bij Anna';
  const sem = 'de clue "Stond niet in een hoek van de kamer." bij Sem';
  const general = 'de clue "Er was iemand in het Washok." onder Algemeen';
  assert.equal(source(VILLA, []), "in elke rij en elke kolom staat precies één persoon");
  assert.equal(source(VILLA, [clueOf("Anna")]), `kijk naar ${anna}`);
  assert.equal(source(VILLA, [GLOBAL]), `kijk naar ${general}`);
  assert.equal(source(VILLA, [clueOf("Anna"), GLOBAL]), `combineer ${anna} met ${general}`);
  assert.equal(source(VILLA, [clueOf("Anna"), clueOf("Sem"), GLOBAL]), `combineer ${anna}, ${sem} en ${general}`);
  assert.equal(source(FEEST, [clueOf("Eva"), GLOBAL]), 'combineer de clue "Was alleen met de moordenaar." bij Eva met de clue "Er was geen lege kamer." onder Algemeen');
});

test("UI-HINT: een niveau dat de hint niet heeft, meer dan drie clues of een clue die de puzzel niet heeft, geeft een fout in plaats van een verzonnen tekst", () => {
  for (const level of [0, 4, 1.5]) assert.throws(() => hintText(LANDHUIS, place(), level), /niveau/, String(level));
  assert.throws(() => hintText(LANDHUIS, narrow(), 3), /niveau/);
  assert.throws(() => hintText(LANDHUIS, { kind: "none" }, 2), /niveau/);
  assert.throws(() => hintText(LANDHUIS, place({ clues: [GLOBAL, GLOBAL, GLOBAL, GLOBAL] }), 1), /4/);
  assert.throws(() => hintText(LANDHUIS, place({ clues: [{ scope: "global", index: 99 }] }), 1), /99/);
  assert.throws(() => hintText(LANDHUIS, place({ clues: [clueOf("Niemand")] }), 1), /Niemand/);
});

test("UI-HINT: in elke reeks van de puzzels uit de repo staat elke geciteerde zin letterlijk in het dossier, onder de genoemde persoon of onder Algemeen, en noemen de clues zich in de volgorde van de puzzel (UI-DOSSIER, UI-GLOBAL)", () => {
  let quoted = 0;
  for (const { name, puzzle, solution } of GOLDEN) {
    // Een stuk van het dossier per kaart, en een voor "Algemeen".
    const parts = renderDossier(puzzle).split(/(?=<li class="person-card)|(?=<div class="global-clues)/);
    const order = [...puzzle.persons.map((person) => person.name), "Algemeen"];
    for (const { hint } of follow(subjectOf(name, puzzle, solution.placements), board())) {
      const text = hintText(puzzle, hint, 1);
      const owners = [...text.matchAll(/de clue "([^"]+)" (?:bij (\S+?)|onder (Algemeen))(?=[ .,])/g)].map((match) => {
        const owner = match[2] ?? match[3] ?? "";
        const part = parts.find((candidate) => candidate.includes(owner === "Algemeen" ? 'class="global-clues"' : `data-person="${owner}"`));
        assert.ok(part?.includes(escapeHtml(match[1] ?? "")), `${name}: ${text}`);
        quoted++;
        return order.indexOf(owner);
      });
      assert.deepEqual(owners, [...owners].sort((a, b) => a - b), `${name}: ${text}`);
      if ("clues" in hint) assert.equal(owners.length, hint.clues.length, text);
    }
  }
  assert.ok(quoted >= 40, `${quoted} zinnen`);
});

test("UI-HINT: alleen makkelijk en gemiddeld hebben een k voor de hint (D-3, D-4, D-6)", () => {
  assert.equal(hintK("makkelijk"), 2);
  assert.equal(hintK("gemiddeld"), 3);
  for (const difficulty of ["moeilijk", "Gemiddeld", "", "constructor", undefined]) {
    assert.equal(hintK(difficulty as Difficulty), undefined, String(difficulty));
  }
});

test("UI-HINT: isHint herkent precies de teksten van de hint, niet de andere meldingen (UI-MESSAGE)", () => {
  const hints: Hint[] = [place(), narrow(), { kind: "wrongPerson", person: "Henk" }, { kind: "wrongCross", cell: [4, 1] }, { kind: "allPlaced" }, { kind: "none" }];
  for (const hint of hints) {
    for (let level = 1; level <= hintLevels(hint); level++) assert.ok(isHint(hintText(LANDHUIS, hint, level)), `${hint.kind} ${level}`);
  }
  for (const other of [null, "Op dit object kan niemand staan.", "Plaats eerst alle zes personen.", "Dat klopt nog niet. Loop de clues nog eens na.", "Opgelost. Bas stond als enige met Eva in de Hal: Bas is de moordenaar."]) {
    assert.equal(isHint(other), false, String(other));
  }
});
