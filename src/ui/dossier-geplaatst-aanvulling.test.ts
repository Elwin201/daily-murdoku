import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { parsePuzzle, type Cell, type Puzzle } from "../model/puzzle.js";
import { parseSolution, type Solution } from "../model/solution.js";
import { renderDossier } from "./dossier.js";
import { prepareHint } from "./hint-choice.js";
import {
  askHint,
  checkSolution,
  clearBoard,
  clickCell,
  initialPlayState,
  restartPuzzle,
  showSolution,
  tickClue,
  togglePerson,
  type PlayState,
} from "./play-state.js";
import { restoreProgress, serializeProgress } from "./saved-progress.js";
import { seededRandom } from "./random-board-fixture.js";

/*
 * Aanvulling op src/ui/dossier-geplaatst.test.ts voor story #202 (spec UI-PLACED, besluit V89):
 * wat daar niet in staat. Verplaatsen en verdringen tegelijk, de eigen cel nog eens, de gedimde cel,
 * controle en hint, wat er bewaard wordt, ongeldige opslag, de volgorde van de kaarten, het blok
 * "Algemeen", een raster van 4 × 4, en een lange reeks willekeurige stappen met een vaste seed.
 */

function fixtureText(file: string): string {
  return readFileSync(new URL(`../../src/fixtures/golden/${file}.json`, import.meta.url), "utf8");
}

function golden(name: string): Puzzle {
  const parsed = parsePuzzle(fixtureText(`${name}.puzzle`));
  assert.ok(parsed.ok, `golden fixture ${name} is niet in te lezen`);
  return parsed.value;
}

function goldenSolution(name: string): Solution {
  const parsed = parseSolution(fixtureText(`${name}.solution`));
  assert.ok(parsed.ok, `de oplossing van ${name} is niet in te lezen`);
  return parsed.value;
}

const LANDHUIS = golden("landhuis-6x6");

function place(puzzle: Puzzle, state: PlayState, name: string, cell: Cell): PlayState {
  return clickCell(puzzle, togglePerson(puzzle, state, name), cell);
}

/** De kaarten van het dossier in de volgorde van het document: naam, of ze afgevinkt zijn, en de status. */
function cards(puzzle: Puzzle, state: PlayState | undefined): Array<{ name: string; placed: boolean; status: string; pressed: string }> {
  const html = renderDossier(puzzle, state);
  const list = /<ul class="person-cards">\n([\s\S]*?)\n<\/ul>\n(?:<div class="global-clues">|<\/section>)/.exec(html)?.[1];
  assert.ok(list, "het dossier heeft geen lijst met kaarten");
  return list.split(/\n(?=<li class="person-card")/).map((card) => ({
    name: /data-person="([^"]*)"/.exec(card)?.[1] ?? "",
    placed: card.includes("placed-mark"),
    status: /<p class="person-status">([^<]*)<\/p>/.exec(card)?.[1] ?? "",
    pressed: /aria-pressed="([^"]*)"/.exec(card)?.[1] ?? "",
  }));
}

function placedNames(puzzle: Puzzle, state: PlayState | undefined): string[] {
  return cards(puzzle, state).filter(({ placed }) => placed).map(({ name }) => name);
}

/** Het blok "Algemeen", of een lege tekst als de puzzel er geen heeft. */
function globalBlock(puzzle: Puzzle, state: PlayState | undefined): string {
  return /<div class="global-clues">[\s\S]*?<\/div>/.exec(renderDossier(puzzle, state))?.[0] ?? "";
}

test("UI-PLACED, UI-PLACE: verplaatsen en verdringen tegelijk: Henk verdringt Sophie van [1, 2], dan heeft alleen Henk het vinkje, met de nieuwe cel, en zijn oude cel is leeg", () => {
  let state = place(LANDHUIS, initialPlayState(), "Henk", [0, 5]);
  state = place(LANDHUIS, state, "Sophie", [1, 2]);
  assert.deepEqual(placedNames(LANDHUIS, state), ["Henk", "Sophie"]);
  state = place(LANDHUIS, state, "Henk", [1, 2]);
  assert.deepEqual(placedNames(LANDHUIS, state), ["Henk"]);
  const byName = new Map(cards(LANDHUIS, state).map((card) => [card.name, card]));
  assert.equal(byName.get("Henk")?.status, "Rij 2, kolom 3");
  assert.equal(byName.get("Sophie")?.status, "Nog niet geplaatst");
  assert.equal(state.placements.size, 1);
});

test("UI-PLACED, UI-PLACE: wie op zijn eigen cel wordt gezet, blijft afgevinkt en op die cel, en niemand is dan gekozen", () => {
  const placed = place(LANDHUIS, initialPlayState(), "Sophie", [1, 2]);
  const again = clickCell(LANDHUIS, togglePerson(LANDHUIS, placed, "Sophie"), [1, 2]);
  assert.deepEqual(placedNames(LANDHUIS, again), ["Sophie"]);
  assert.equal(cards(LANDHUIS, again).find(({ name }) => name === "Sophie")?.status, "Rij 2, kolom 3");
  assert.ok(cards(LANDHUIS, again).every(({ pressed }) => pressed === "false"));
});

test("UI-PLACED, UI-SELECT: kiezen en afgevinkt zijn onafhankelijk: een geplaatste én gekozen persoon is allebei, een gekozen persoon die niet staat heeft geen vinkje", () => {
  const placed = place(LANDHUIS, initialPlayState(), "Sophie", [1, 2]);
  const chosen = togglePerson(LANDHUIS, placed, "Sophie");
  assert.deepEqual(cards(LANDHUIS, chosen).filter(({ pressed }) => pressed === "true").map(({ name }) => name), ["Sophie"]);
  assert.deepEqual(placedNames(LANDHUIS, chosen), ["Sophie"]);
  assert.deepEqual(placedNames(LANDHUIS, togglePerson(LANDHUIS, chosen, "Sophie")), ["Sophie"], "de keuze opheffen laat het vinkje staan");
  const other = togglePerson(LANDHUIS, placed, "Henk");
  assert.deepEqual(cards(LANDHUIS, other).filter(({ pressed }) => pressed === "true").map(({ name }) => name), ["Henk"]);
  assert.deepEqual(placedNames(LANDHUIS, other), ["Sophie"], "Henk is gekozen maar staat niet op het bord");
});

test("UI-PLACED, UI-DIM: een persoon op een gedimde cel zetten mag en vinkt hem af, ook als het niet klopt", () => {
  const state = place(LANDHUIS, place(LANDHUIS, initialPlayState(), "Sophie", [1, 2]), "Henk", [1, 5]);
  assert.equal(state.placements.size, 2, "Henk staat in dezelfde rij als Sophie");
  assert.deepEqual(placedNames(LANDHUIS, state), ["Henk", "Sophie"]);
});

test("UI-PLACED, UI-CHECK, UI-HINT, UI-MESSAGE: de controle, een hint en een klik op een blokkerend object veranderen niemands vinkje", () => {
  const source = prepareHint(LANDHUIS);
  let state = place(LANDHUIS, place(LANDHUIS, initialPlayState(), "Sophie", [1, 2]), "Lotte", [5, 0]);
  const expected = ["Lotte", "Sophie"];
  state = checkSolution(LANDHUIS, state);
  assert.match(state.message ?? "", /^Plaats eerst alle zes personen\./);
  assert.deepEqual(placedNames(LANDHUIS, state), expected);
  for (let asked = 0; asked < 3; asked++) {
    state = askHint(LANDHUIS, state, source);
    assert.deepEqual(placedNames(LANDHUIS, state), expected, `hint ${asked + 1}`);
  }
  state = clickCell(LANDHUIS, togglePerson(LANDHUIS, state, "Henk"), [0, 4]);
  assert.equal(state.message, "Op dit object kan niemand staan.");
  assert.deepEqual(placedNames(LANDHUIS, state), expected);
  state = tickClue(LANDHUIS, state, "Sophie", 0, true);
  assert.deepEqual(placedNames(LANDHUIS, state), expected);
});

test("UI-PLACED, UI-SAVE: plaatsen verandert in de bewaarde gegevens alleen de plaatsingen: een vinkje van een kaart heeft geen eigen veld, en twee wegen naar dezelfde plaatsing bewaren hetzelfde", () => {
  const direct = place(LANDHUIS, initialPlayState(), "Henk", [2, 2]);
  // Henk gaat eerst naar [1, 2], Sophie verdringt hem niet maar komt op [2, 2], en dan verdringt Henk haar daar.
  const roundabout = place(LANDHUIS, place(LANDHUIS, place(LANDHUIS, initialPlayState(), "Henk", [1, 2]), "Sophie", [2, 2]), "Henk", [2, 2]);
  assert.deepEqual(placedNames(LANDHUIS, roundabout), ["Henk"]);
  assert.equal(serializeProgress(LANDHUIS, roundabout), serializeProgress(LANDHUIS, direct));
  // Los van de plaatsingen is alles wat bewaard wordt gelijk aan dat van een leeg bord: er is dus geen veld voor het vinkje.
  const withoutPlacements = (state: PlayState): object => ({ ...(JSON.parse(serializeProgress(LANDHUIS, state)) as object), placements: null });
  assert.deepEqual(withoutPlacements(direct), withoutPlacements(initialPlayState()));
});

test("UI-PLACED, UI-SAVE: bewaarde voortgang terugnemen geeft dezelfde vinkjes en statussen, bij een deel en bij iedereen, ook na 'opgelost'", () => {
  const partial = place(LANDHUIS, place(LANDHUIS, initialPlayState(), "Sophie", [1, 2]), "Pieter", [3, 4]);
  assert.deepEqual(cards(LANDHUIS, restoreProgress(LANDHUIS, serializeProgress(LANDHUIS, partial))), cards(LANDHUIS, partial));
  const solved = checkSolution(LANDHUIS, showSolution(LANDHUIS, initialPlayState(), goldenSolution("landhuis-6x6")));
  assert.equal(solved.solved, true);
  const restored = restoreProgress(LANDHUIS, serializeProgress(LANDHUIS, solved));
  assert.deepEqual(cards(LANDHUIS, restored), cards(LANDHUIS, solved));
  assert.equal(placedNames(LANDHUIS, restored).length, 6);
});

test("UI-PLACED, UI-SAVE: ongeldige opslag geeft een leeg bord zonder één vinkje, ook als de rest van de plaatsingen goed is", () => {
  const good = JSON.parse(serializeProgress(LANDHUIS, place(LANDHUIS, place(LANDHUIS, initialPlayState(), "Sophie", [1, 2]), "Pieter", [3, 4]))) as { placements: Record<string, Cell> };
  const broken: Array<[string, Record<string, Cell>]> = [
    ["op een blokkerend object", { ...good.placements, Henk: [0, 4] }],
    ["twee personen op één cel", { ...good.placements, Henk: [1, 2] }],
    ["onbekende persoon", { ...good.placements, Nemand: [4, 4] }],
    ["buiten het bord", { ...good.placements, Henk: [6, 0] }],
  ];
  for (const [what, placements] of broken) {
    const restored = restoreProgress(LANDHUIS, JSON.stringify({ ...good, placements }));
    assert.deepEqual(placedNames(LANDHUIS, restored), [], what);
    assert.equal(restored.placements.size, 0, what);
  }
});

test("UI-PLACED, UI-GLOBAL, UI-DOSSIER: het blok 'Algemeen' blijft zoals het was, ook als iedereen op het bord staat", () => {
  const feest = golden("feest-6x6");
  const empty = globalBlock(feest, undefined);
  assert.match(empty, /Algemeen/);
  const solved = showSolution(feest, initialPlayState(), goldenSolution("feest-6x6"));
  assert.equal(placedNames(feest, solved).length, 6);
  assert.equal(globalBlock(feest, solved), empty);
  assert.doesNotMatch(empty, /placed-mark/);
});

test("UI-PLACED, UI-DOSSIER: de kaarten blijven in de volgorde van persons, ook als het slachtoffer als laatste staat en de personen in omgekeerde volgorde worden gezet", () => {
  const atelier = golden("atelier-6x6");
  const names = atelier.persons.map(({ name }) => name);
  const solution = goldenSolution("atelier-6x6");
  let state = initialPlayState();
  for (const name of [...names].reverse()) {
    state = place(atelier, state, name, solution.placements[name] as Cell);
    assert.deepEqual(cards(atelier, state).map(({ name: shown }) => shown), names);
  }
  assert.equal(placedNames(atelier, state).length, names.length);
});

test("UI-PLACED, UI-COORD: bij een raster van 4 × 4 vinkt elke persoon af met zijn eigen 1-gebaseerde cel", () => {
  const tuinhuis = golden("tuinhuis-4x4");
  const solution = goldenSolution("tuinhuis-4x4");
  let state = initialPlayState();
  const done: string[] = [];
  for (const { name } of tuinhuis.persons) {
    const [row, col] = solution.placements[name] as Cell;
    state = place(tuinhuis, state, name, [row, col]);
    done.push(name);
    const shown = cards(tuinhuis, state);
    assert.deepEqual(shown.filter(({ placed }) => placed).map(({ name: who }) => who), tuinhuis.persons.map((person) => person.name).filter((who) => done.includes(who)));
    assert.equal(shown.find(({ name: who }) => who === name)?.status, `Rij ${row + 1}, kolom ${col + 1}`);
  }
  assert.equal(done.length, 4);
});

test("UI-PLACED: na elke stap van 300 willekeurige stappen (vaste seed) zijn de afgevinkte kaarten precies de personen met een cel, ook na bewaren en teruglezen", () => {
  for (const [seed, name] of [[202, "landhuis-6x6"], [203, "atelier-6x6"], [204, "tuinhuis-4x4"], [205, "feest-6x6"]] as const) {
    const puzzle = golden(name);
    const solution = goldenSolution(name);
    const source = prepareHint(puzzle);
    const random = seededRandom(seed);
    const pick = <T>(list: readonly T[]): T => list[Math.floor(random() * list.length)] as T;
    const people = puzzle.persons.map((person) => person.name);
    let state = initialPlayState();
    for (let step = 0; step < 300; step++) {
      const roll = random();
      let label: string;
      if (roll < 0.25) {
        const who = pick(people);
        state = togglePerson(puzzle, state, who);
        label = `kies ${who}`;
      } else if (roll < 0.8) {
        const cell: Cell = [Math.floor(random() * puzzle.size), Math.floor(random() * puzzle.size)];
        state = clickCell(puzzle, state, cell);
        label = `klik ${cell.join(",")}`;
      } else if (roll < 0.85) {
        state = askHint(puzzle, state, source);
        label = "hint";
      } else if (roll < 0.9) {
        state = checkSolution(puzzle, state);
        label = "controleer";
      } else if (roll < 0.93) {
        state = tickClue(puzzle, state, pick(people), 0, random() < 0.5);
        label = "vink";
      } else if (roll < 0.96) {
        state = clearBoard(state);
        label = "wis";
      } else if (roll < 0.98) {
        state = showSolution(puzzle, state, solution);
        label = "toon oplossing";
      } else {
        state = restartPuzzle();
        label = "begin opnieuw";
      }
      const shown = cards(puzzle, state);
      const where = `${name} stap ${step + 1} (${label})`;
      assert.deepEqual(shown.map((card) => card.name), people, `${where}: volgorde`);
      assert.deepEqual(
        shown.filter((card) => card.placed).map((card) => card.name),
        people.filter((who) => state.placements.has(who)),
        where,
      );
      assert.deepEqual(
        shown.filter((card) => card.status !== "Nog niet geplaatst").map((card) => card.name),
        shown.filter((card) => card.placed).map((card) => card.name),
        `${where}: status`,
      );
      assert.deepEqual(placedNames(puzzle, restoreProgress(puzzle, serializeProgress(puzzle, state))), placedNames(puzzle, state), `${where}: bewaren`);
    }
  }
});
