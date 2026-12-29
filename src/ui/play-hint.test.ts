import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { parsePuzzle, type Cell, type Puzzle } from "../model/puzzle.js";
import type { Solution } from "../model/solution.js";
import { loadGoldenFixtures } from "../verifier/golden-fixtures.js";
import { renderDailyScreen } from "./daily-screen.js";
import { prepareHint, type HintSource } from "./hint-choice.js";
import { CHECK_SOLUTION_TEXT, CLEAR_BOARD_TEXT, HINT_TEXT, PENCIL_TEXT, renderPlay } from "./play-page.js";
import {
  MESSAGE_BLOCKED,
  askHint,
  checkSolution,
  clearBoard,
  clickCell,
  dismissMessage,
  initialPlayState,
  restartPuzzle,
  showSolution,
  tickClue,
  togglePerson,
  type PlayState,
} from "./play-state.js";
import { restoreProgress, serializeProgress } from "./saved-progress.js";

/*
 * UI-HINT (besluit V87) in de speltoestand en op het speelscherm: de niveaus, de reeks met de vorige
 * hints, wat een hint niet verandert, en de knop. De scenario's komen uit issue #164. Welke hint het
 * is, test hint-choice.test.ts; de teksten, hint.test.ts.
 */

/** Een speler met een puzzel: elke stap is een klik op de pagina, en vervangt `state`. */
class Player {
  readonly puzzle: Puzzle;
  readonly solution: Solution;
  readonly source: HintSource;
  state: PlayState = initialPlayState();

  constructor(puzzle: Puzzle, solution: Solution = { formatVersion: 1, placements: {} }) {
    this.puzzle = puzzle;
    this.solution = solution;
    this.source = prepareHint(puzzle);
  }

  /** Klikt `times` keer op "Geef een hint" en geeft de laatste melding terug. */
  hint(times = 1): string {
    for (let click = 0; click < times; click++) this.state = askHint(this.puzzle, this.state, this.source);
    return this.state.message ?? "";
  }

  choose(person: string): void {
    this.state = togglePerson(this.puzzle, this.state, person);
  }

  click(cell: Cell): void {
    this.state = clickCell(this.puzzle, this.state, cell);
  }

  place(person: string, cell: Cell): void {
    if (this.state.selected !== person) this.choose(person);
    this.click(cell);
  }
}

const GOLDEN = loadGoldenFixtures();
function play(name: string): Player {
  const found = GOLDEN.find((fixture) => fixture.name === name) ?? assert.fail(name);
  return new Player(found.puzzle, found.solution);
}

/** Een speler met de gemiddelde puzzelsnapshot "preview:gemiddeld:1". */
function playSnapshot(): Player {
  const parsed = parsePuzzle(readFileSync(new URL("../../src/fixtures/snapshots/preview-gemiddeld-1.puzzle.json", import.meta.url), "utf8"));
  assert.ok(parsed.ok);
  return new Player(parsed.value);
}

const LANDHUIS = play("landhuis-6x6").puzzle;
const VILLA = play("villa-6x6").puzzle;

const LUCAS_1 = 'Hint: kijk naar de clue "Zat in een fauteuil." bij Lucas. Daarmee weet je waar Lucas stond.';
const LUCAS_2 = `${LUCAS_1} Lucas stond in rij 5.`;
const LUCAS_3 = `${LUCAS_1} Lucas stond op Rij 5, kolom 2.`;
const FEMKE_1 = 'Hint: kijk naar de clue "Zat op een kruk." bij Femke. Daarmee kan Femke nog op 2 vakken staan.';
const FEMKE_2 = `${FEMKE_1} Dat zijn: rij 1, kolom 2; rij 2, kolom 2.`;
const JOOST_1 = 'Hint: kijk naar de clue "Stond naast een piano." bij Joost. Daarmee en met de vorige hints kan Joost nog op 2 vakken staan.';
const WITH_PREVIOUS = /Daarmee en met de vorige hints/;
const TESS = /Daarmee en met de vorige hints weet je waar Tess stond\.$/;

/** feest-6x6 na negen keer "Geef een hint" en Ruben op zijn cel: de volgende hint heeft de vorige hints nodig. */
function feestWithRuben(): Player {
  const player = play("feest-6x6");
  assert.match(player.hint(9), /weet je waar Ruben stond\./);
  player.place("Ruben", [4, 4]);
  return player;
}

test("UI-HINT: de drie niveaus van een plaatshint, daarna blijft het laatste niveau staan als nieuwe melding, en er komt niemand op het bord (landhuis-6x6)", () => {
  const player = play("landhuis-6x6");
  assert.deepEqual([player.hint(), player.hint(), player.hint(), player.hint()], [LUCAS_1, LUCAS_2, LUCAS_3, LUCAS_3]);
  const third = player.state;
  player.hint();
  assert.notEqual(player.state, third, "een nieuwe melding is een nieuwe toestand");
  assert.equal(player.state.placements.size, 0);
});

test("UI-HINT: na niveau 2 van een staphint komt niveau 1 van de volgende hint, die de vorige hints noemt (feest-6x6)", () => {
  const player = play("feest-6x6");
  assert.deepEqual([player.hint(), player.hint(), player.hint()], [FEMKE_1, FEMKE_2, JOOST_1]);
});

test("UI-HINT: de moordregel met een globale clue: feest-6x6, elke hint opgevolgd tot Ruben en Tess op het bord staan (UI-GLOBAL, R-KILL-1)", () => {
  const player = play("feest-6x6");
  for (let click = 0; click < 60 && !(player.state.placements.has("Ruben") && player.state.placements.has("Tess")); click++) {
    const placed = /weet je waar (\S+) stond\.$/.exec(player.hint())?.[1];
    if (placed !== undefined) player.place(placed, player.solution.placements[placed]!);
  }
  assert.deepEqual([...player.state.placements.keys()].sort(), ["Ruben", "Tess"]);
  assert.equal(player.hint(), 'Hint: combineer de clue "Was alleen met de moordenaar." bij Eva met de clue "Er was geen lege kamer." onder Algemeen. Daarmee en met de vorige hints weet je waar Eva stond.');
});

test("UI-HINT: alleen rijen en kolommen: landhuis-6x6 met iedereen behalve Sophie op zijn cel (L-5)", () => {
  const player = play("landhuis-6x6");
  for (const [person, cell] of Object.entries(player.solution.placements)) if (person !== "Sophie") player.place(person, cell);
  assert.equal(player.hint(), "Hint: in elke rij en elke kolom staat precies één persoon. Daarmee weet je waar Sophie stond.");
});

test("UI-HINT: een fouthint zegt eerst dat er iets verkeerd is en dan wat, en blijft daarna op niveau 2 staan (fouthint)", () => {
  const person = play("landhuis-6x6");
  person.place("Henk", [0, 1]);
  assert.deepEqual([person.hint(), person.hint(), person.hint()], ["Hint: er staat iemand op een verkeerd vak.", "Hint: Henk staat op een verkeerd vak.", "Hint: Henk staat op een verkeerd vak."]);

  const cross = play("landhuis-6x6");
  cross.click([4, 1]);
  assert.deepEqual([cross.hint(), cross.hint(), cross.hint()], ["Hint: op een doorgestreept vak staat toch iemand.", ...Array<string>(2).fill("Hint: haal de doorstreping op Rij 5, kolom 2 weg. Daar staat iemand.")]);
});

test("UI-HINT: staat iedereen goed, dan wijst de hint naar de controle, ook bij nog een klik, en het bord is niet vergrendeld (keuze 3)", () => {
  const player = play("landhuis-6x6");
  player.state = showSolution(player.puzzle, player.state, player.solution);
  const text = 'Hint: iedereen staat goed. Klik op "Controleer oplossing".';
  assert.deepEqual([player.hint(), player.hint()], [text, text]);
  assert.equal(player.state.solved, false);
});

test("UI-HINT: een stap die het bord niet verandert, laat het niveau staan: kiezen, de keuze opheffen, een clue afvinken, een blokkerend object, controleren, en het verdwijnen van die melding (UI-SELECT, UI-TICK, UI-BLOCKED-CLICK, UI-CHECK, UI-MESSAGE)", () => {
  const steps: Array<[string, (player: Player) => void, string | null]> = [
    ["kiezen", (player) => player.choose("Lucas"), null],
    ["kiezen en de keuze opheffen", (player) => { player.choose("Lucas"); player.choose("Lucas"); }, null],
    ["een clue afvinken", (player) => { player.state = tickClue(player.puzzle, player.state, "Lucas", 0, true); }, LUCAS_1],
    ["een klik op een tafel", (player) => player.click([0, 4]), MESSAGE_BLOCKED],
    ["controleren", (player) => { player.state = checkSolution(player.puzzle, player.state); }, "Plaats eerst alle zes personen."],
    ["controleren, en de melding verdwijnt", (player) => { player.state = dismissMessage(checkSolution(player.puzzle, player.state)); }, null],
  ];
  for (const [name, step, message] of steps) {
    const player = play("landhuis-6x6");
    player.hint();
    step(player);
    assert.equal(player.state.message, message, name);
    assert.equal(player.hint(), LUCAS_2, name);
  }
});

test("UI-HINT: wie gekozen op zijn eigen cel wordt teruggezet, verandert het bord niet: niveau en vorige hints blijven (UI-PLACE)", () => {
  const player = feestWithRuben();
  const first = player.hint();
  assert.match(first, TESS);
  player.place("Ruben", [4, 4]);
  assert.match(player.hint(), /weet je waar Tess stond\. Tess stond in rij 3\.$/);
});

test("UI-HINT: een doorstreping erbij laat de vorige hints gelden en begint op niveau 1: preview:gemiddeld:1 na de hints van Anna en Joost (reeks, UI-CROSS)", () => {
  const player = playSnapshot();
  assert.match(player.hint(4), /Joost nog op \d+ vakken staan\. (Dat zijn|Deze vakken vallen af): /);
  player.click([2, 0]);
  assert.match(player.hint(), /Daarmee kan Emma nog op 4 vakken staan\.$/);
});

test("UI-HINT: een plaatsing erbij laat de vorige hints gelden: feest-6x6 met Ruben op zijn cel (reeks, UI-PLACE)", () => {
  assert.match(feestWithRuben().hint(), TESS);
});

/** Een bord met Ruben op zijn cel, een doorstreping op [3, 3], die niet bij de oplossing hoort, en vorige hints die nog gelden. */
function feestWithCross(): Player {
  const player = feestWithRuben();
  player.click([3, 3]);
  return player;
}

for (const [name, step] of [
  ["Ruben oppakken", (player) => player.click([4, 4])],
  ["Ruben oppakken en weer neerzetten", (player) => { player.click([4, 4]); player.click([4, 4]); }],
  ["Ruben verplaatsen", (player) => player.place("Ruben", [0, 0])],
  ["Ruben verdringen", (player) => player.place("Koen", [4, 4])],
  ["de doorstreping weghalen", (player) => player.click([3, 3])],
  ["iemand op de doorstreping zetten", (player) => player.place("Koen", [3, 3])],
  ['"Wis het bord"', (player) => { player.state = clearBoard(player.state); }],
  ['"Toon oplossing" en Tess oppakken', (player) => { player.state = showSolution(player.puzzle, player.state, player.solution); player.click(player.solution.placements.Tess!); }],
  ['"Begin opnieuw"', (player) => { player.state = restartPuzzle(); }],
  ["herladen", (player) => { player.state = restoreProgress(player.puzzle, serializeProgress(player.puzzle, player.state)); }],
] satisfies Array<[string, (player: Player) => void]>) {
  test(`UI-HINT: verdwijnt er iets goeds van het bord, dan vervallen de vorige hints: ${name} (reeks, UI-PLACE, UI-CROSS, UI-CLEAR, UI-PREVIEW, UI-RESTART, UI-SAVE)`, () => {
    assert.match(feestWithCross().hint(), WITH_PREVIOUS, "zonder deze stap gelden de vorige hints");
    const player = feestWithCross();
    step(player);
    // Een fout die de stap zelf maakte, haalt de speler eerst weg: dat geeft de vorige hints niet terug.
    for (const [person, cell] of [...player.state.placements]) {
      if (String(cell) !== String(player.solution.placements[person])) {
        player.click(cell);
        player.choose(person);
      }
    }
    // De hint is die van een nieuwe reeks op dit bord.
    const fresh = play("feest-6x6");
    fresh.state = restoreProgress(player.puzzle, serializeProgress(player.puzzle, player.state));
    assert.equal(player.hint(), fresh.hint());
    assert.doesNotMatch(player.hint(0), WITH_PREVIOUS);
  });
}

test("UI-HINT: zijn de vorige hints vervallen, dan begint er een nieuwe reeks met nieuwe vorige hints (reeks, UI-PLACE)", () => {
  const player = feestWithRuben();
  player.click([4, 4]);
  assert.deepEqual([player.hint(), player.hint(), player.hint()], [FEMKE_1, FEMKE_2, JOOST_1]);
});

test('UI-HINT: "Wis het bord" op een leeg bord laat de reeks opnieuw beginnen: de vorige hints zijn weg en de hint begint op niveau 1 (reeks, UI-CLEAR)', () => {
  const player = play("feest-6x6");
  assert.equal(player.hint(3), JOOST_1);
  player.state = clearBoard(player.state);
  assert.equal(player.hint(), FEMKE_1);
});

test('UI-HINT: "Toon oplossing (alleen preview)" laat de reeks opnieuw beginnen, ook als het bord er niet door verandert (reeks, UI-PREVIEW)', () => {
  const player = play("landhuis-6x6");
  player.state = showSolution(player.puzzle, player.state, player.solution);
  player.hint();
  player.state = showSolution(player.puzzle, player.state, player.solution);
  assert.deepEqual(player.state.hints, initialPlayState().hints);
});

for (const [name, mistake, repair] of [
  ["een doorstreping op een cel uit de oplossing, en die weghalen", (player) => player.click([1, 1]), (player) => player.click([1, 1])],
  ["Koen op een verkeerde cel, en hem oppakken", (player) => player.place("Koen", [0, 0]), (player) => { player.click([0, 0]); player.choose("Koen"); }],
  ["Koen op een verkeerde cel, en hem op zijn eigen cel zetten", (player) => player.place("Koen", [0, 0]), (player) => player.place("Koen", player.solution.placements.Koen!)],
  ["Koen op een verkeerde cel, en hem laten verdringen door wie daar hoort", (player) => player.place("Koen", player.solution.placements.Eva!), (player) => player.place("Eva", player.solution.placements.Eva!)],
  ["een doorstreping op de cel van Koen, en hem daar neerzetten", (player) => player.click(player.solution.placements.Koen!), (player) => player.place("Koen", player.solution.placements.Koen!)],
] satisfies Array<[string, (player: Player) => void, (player: Player) => void]>) {
  for (const asked of [0, 2]) {
    test(`UI-HINT: een fout herstellen kost de vorige hints niet: ${name}${asked === 0 ? "" : ", met de fouthint ertussen"} (reeks, UI-PLACE, UI-CROSS)`, () => {
      const player = feestWithRuben();
      mistake(player);
      if (asked > 0) assert.match(player.hint(asked), /verkeerd vak|haal de doorstreping/);
      repair(player);
      assert.match(player.hint(), WITH_PREVIOUS);
    });
  }
}

test("UI-HINT: verdwijnt er in één stap iets verkeerds en iets goeds, dan vervallen de vorige hints: Koen van een verkeerde cel op die van Ruben (reeks)", () => {
  const player = feestWithRuben();
  player.place("Koen", [0, 0]);
  player.place("Koen", [4, 4]);
  player.place("Ruben", [4, 4]);
  assert.doesNotMatch(player.hint(), WITH_PREVIOUS);
});

test("UI-HINT: na een verandering van het bord begint de hint weer op niveau 1, ook als het dezelfde hint is (landhuis-6x6, UI-CROSS)", () => {
  const player = play("landhuis-6x6");
  assert.equal(player.hint(2), LUCAS_2);
  player.click([3, 3]);
  assert.equal(player.hint(), LUCAS_1);
  player.click([3, 3]);
  assert.equal(player.hint(), LUCAS_1);
});

test("UI-HINT: een staphint die alleen op niveau 1 is getoond, is nog geen vorige hint: preview:gemiddeld:1 (reeks)", () => {
  const player = playSnapshot();
  const first = player.hint();
  assert.match(first, /kan Anna nog op 2 vakken staan\.$/);
  player.click([2, 0]);
  assert.equal(player.hint(), first);
});

test("UI-HINT: een hint verandert op geen enkel niveau iets aan plaatsingen, doorstrepingen, vinkjes, keuze en opslag, en geeft geen aankondiging (UI-SAVE, UI-ANNOUNCE)", () => {
  const player = play("landhuis-6x6");
  player.place("Henk", player.solution.placements.Henk!);
  player.click([3, 3]);
  player.state = tickClue(player.puzzle, player.state, "Henk", 0, true);
  player.choose("Julia");
  const before = player.state;
  const saved = serializeProgress(player.puzzle, before);
  for (let click = 0; click < 4; click++) {
    assert.match(player.hint(), /^Hint: /);
    const { placements, crossed, ticked, selected, solved, announcement } = player.state;
    assert.deepEqual({ placements, crossed, ticked, selected, solved }, { placements: before.placements, crossed: before.crossed, ticked: before.ticked, selected: "Julia", solved: false });
    assert.equal(announcement, null);
    assert.equal(serializeProgress(player.puzzle, player.state), saved);
  }
});

test("UI-HINT: op een vergrendeld bord doet om een hint vragen niets (UI-LOCK)", () => {
  for (const name of ["landhuis-6x6", "villa-6x6"]) {
    const player = play(name);
    player.hint();
    player.state = checkSolution(player.puzzle, showSolution(player.puzzle, player.state, player.solution));
    assert.equal(player.state.solved, true);
    const solved = player.state;
    assert.match(player.hint(), /^Opgelost\. /);
    assert.equal(player.state, solved);
  }
});

test('UI-HINT: bij een makkelijke en bij een gemiddelde puzzel staan de knoppen in de volgorde "Controleer oplossing", "Geef een hint", "Potlood", "Wis het bord", en daarna die van de preview, op de pagina van een testpuzzel en op die van de dag (UI-DAILY)', () => {
  assert.equal(HINT_TEXT, "Geef een hint");
  assert.equal(VILLA.difficulty, "gemiddeld");
  const preview = ['<div class="preview-tools"><button type="button" class="show-solution">x</button></div>'];
  for (const puzzle of [LANDHUIS, VILLA]) {
    for (const html of [renderPlay(puzzle), renderPlay(puzzle, preview), renderDailyScreen("Puzzel van 1 januari 2027", puzzle)]) {
      const order = [...html.matchAll(/<button type="button" class="(?:check-placement|clear-board|give-hint|toggle-pencil|show-solution)"[^>]*>([^<]*)<\/button>/g)].map((match) => match[1]);
      assert.deepEqual(order, [CHECK_SOLUTION_TEXT, HINT_TEXT, PENCIL_TEXT, CLEAR_BOARD_TEXT, ...(html.includes("preview-tools") ? ["x"] : [])]);
    }
  }
});

test('UI-HINT: bij "moeilijk" is er geen knop "Geef een hint" (D-1, D-4)', () => {
  for (const puzzle of [LANDHUIS, VILLA]) {
    const html = renderPlay({ ...puzzle, difficulty: "moeilijk" });
    assert.doesNotMatch(html, /Geef een hint|give-hint/);
    assert.match(html, /class="clear-board"/);
  }
});
