import { test } from "node:test";
import assert from "node:assert/strict";
import type { Cell, Puzzle } from "../model/puzzle.js";
import { loadGoldenFixtures } from "../verifier/golden-fixtures.js";
import { BOARD_CSS } from "./board-css.js";
import { renderBoard, renderLegend } from "./board.js";
import { NO_NEW_HINT } from "./hint.js";
import { prepareHint, type HintSource } from "./hint-choice.js";
import {
  askHint,
  checkSolution,
  clearBoard,
  clickCell,
  dismissMessage,
  hintMark,
  initialPlayState,
  restartPuzzle,
  showSolution,
  tickClue,
  togglePerson,
  type HintMark,
  type PlayState,
} from "./play-state.js";
import { restoreProgress, serializeProgress } from "./saved-progress.js";

/*
 * UI-MARK (besluit V87): welke cellen gemarkeerd zijn bij welke hint, en hoe dat in de HTML van het
 * bord en de legenda staat. De scenario's komen uit issue #166. Hoe een markering eruitziet, en wat
 * een klik doet, test e2e/hint-markering.spec.ts.
 */

const FIXTURES = new Map(loadGoldenFixtures().map((fixture) => [fixture.name, fixture]));

function fixture(name: string) {
  const found = FIXTURES.get(name);
  assert.ok(found, `geen golden fixture ${name}`);
  return found;
}

const LANDHUIS = fixture("landhuis-6x6").puzzle;
const FEEST = fixture("feest-6x6").puzzle;

/** De toestand na `times` klikken op "Geef een hint". */
function hinted(puzzle: Puzzle, times: number, state: PlayState = initialPlayState()): PlayState {
  const source = prepareHint(puzzle);
  let next = state;
  for (let click = 0; click < times; click++) next = askHint(puzzle, next, source);
  return next;
}

/** De gemarkeerde cellen op het bord, als "r,c" in leesvolgorde: aan de class, het teken en de naam moet hetzelfde te zien zijn. */
function markedCells(puzzle: Puzzle, state: PlayState): { cells: string[]; names: string[]; legend: string[] } {
  const mark = hintMark(state) ?? undefined;
  const html = renderBoard(puzzle, state, undefined, mark);
  const cells = [...html.matchAll(/<button type="button" class="(cell[^"]*)" data-row="(\d+)" data-col="(\d+)" aria-label="([^"]*)"[^>]*>([\s\S]*?)<\/button>/g)].map(
    ([, classes = "", row, col, name = "", content = ""]) => {
      const marked = classes.split(" ").includes("marked");
      assert.equal(content.includes('class="mark"'), marked, `[${row}, ${col}]: teken`);
      assert.equal(/hier kan \S+ nog staan/.test(name), marked, `[${row}, ${col}]: ${name}`);
      return { marked, key: `${row},${col}`, name };
    },
  );
  assert.equal(cells.length, puzzle.size * puzzle.size);
  const legend = [...(/<ul class="legend">([\s\S]*?)<\/ul>/.exec(renderLegend(mark))?.[1] ?? "").matchAll(/<\/span>([^<]*)<\/li>/g)].map((match) => match[1] ?? "");
  const marked = cells.filter((cell) => cell.marked);
  return { cells: marked.map(({ key }) => key), names: marked.map(({ name }) => name), legend };
}

const LEGEND = ["Hier kan niemand staan", "Muur tussen kamers", "Rij of kolom al bezet"];
const NOTHING = { cells: [], names: [], legend: LEGEND };

test('UI-MARK: op een leeg bord van feest-6x6 markeert niveau 2 van de staphint precies [0, 1] en [1, 1]; hun naam eindigt op "hier kan Femke nog staan" en de legenda zegt dat ook (UI-HINT, UI-BLOCK)', () => {
  assert.deepEqual(markedCells(FEEST, hinted(FEEST, 1)), NOTHING);
  assert.deepEqual(markedCells(FEEST, hinted(FEEST, 2)), {
    cells: ["0,1", "1,1"],
    names: ["Rij 1, kolom 2, Bar, kruk, hier kan Femke nog staan", "Rij 2, kolom 2, Bar, kruk, hier kan Femke nog staan"],
    legend: [...LEGEND, "Hier kan Femke nog staan"],
  });
});

test("UI-MARK: op een leeg bord van landhuis-6x6 markeert de plaatshint alleen op niveau 3, en dan alleen [4, 1]; ook als dat niveau opnieuw getoond wordt (UI-HINT)", () => {
  assert.deepEqual(markedCells(LANDHUIS, hinted(LANDHUIS, 1)), NOTHING);
  assert.deepEqual(markedCells(LANDHUIS, hinted(LANDHUIS, 2)), NOTHING);
  for (const times of [3, 4]) {
    const { cells, legend } = markedCells(LANDHUIS, hinted(LANDHUIS, times));
    assert.deepEqual(cells, ["4,1"], `${times} klikken`);
    assert.deepEqual(legend, [...LEGEND, "Hier kan Lucas nog staan"]);
  }
});

/** De vakken in een lijst van UI-HINT: "rij 1, kolom 2, 3 en 5; rij 4, kolom 6". */
function listedCells(list: string): string[] {
  return list.split("; ").flatMap((part) => {
    const [, row = "", columns = ""] = /^rij (\d+), kolom (.+)$/.exec(part) ?? [];
    return columns.split(/, | en /).map((column) => `${Number(row) - 1},${Number(column) - 1}`);
  });
}

test("UI-MARK: bij elke hint van elke golden fixture, tot de puzzel vol is, volgen de gemarkeerde vakken uit de melding: het genoemde aantal en de genoemde vakken, en niets bij elke andere hint (UI-HINT)", () => {
  const seen = { narrow: 0, place: 0, nothing: 0 };
  for (const { name, puzzle } of FIXTURES.values()) {
    const source = prepareHint(puzzle);
    let state = initialPlayState();
    while (state.placements.size < puzzle.persons.length) {
      state = askHint(puzzle, state, source);
      const message = state.message ?? "";
      const { cells, legend } = markedCells(puzzle, state);
      const where = `${name}: ${message}`;
      const narrow = /kan (\S+) nog op (\d+) vakken staan\. Dat zijn: (.*)\.$/.exec(message);
      const place = /weet je waar (\S+) stond\. \S+ stond op Rij (\d+), kolom (\d+)\.$/.exec(message);
      if (narrow !== null) {
        const [, person, count, list = ""] = narrow;
        assert.equal(cells.length, Number(count), where);
        assert.deepEqual(legend, [...LEGEND, `Hier kan ${person} nog staan`], where);
        assert.deepEqual(cells, listedCells(list), where);
        seen.narrow++;
      } else if (place !== null) {
        const [, person = "", row, col] = place;
        const cell: Cell = [Number(row) - 1, Number(col) - 1];
        assert.deepEqual(cells, [`${cell[0]},${cell[1]}`], where);
        assert.deepEqual(legend, [...LEGEND, `Hier kan ${person} nog staan`], where);
        seen.place++;
        state = clickCell(puzzle, togglePerson(puzzle, state, person), cell);
        assert.deepEqual(markedCells(puzzle, state), NOTHING, `${where} Daarna plaatst de speler ${person}.`);
      } else {
        assert.deepEqual(markedCells(puzzle, state), NOTHING, where);
        seen.nothing++;
        // Bij `moeilijk` (atelier-6x6) komt er nooit een andere hint.
        if (message === NO_NEW_HINT) break;
      }
    }
    // Iedereen staat goed: ook die hint markeert niets.
    assert.deepEqual(markedCells(puzzle, askHint(puzzle, state, source)), NOTHING, name);
  }
  for (const [kind, count] of Object.entries(seen)) assert.ok(count > 0, `geen hint van de soort ${kind}`);
});

test("UI-MARK: noemt niveau 2 de vakken die wegvallen, dan zijn toch de vakken gemarkeerd die overblijven (UI-HINT)", () => {
  // Geen golden fixture geeft zo'n hint; e2e/hint-markering.spec.ts doet het met preview:4.
  const [struck, ...remaining]: Cell[] = [[0, 1], [1, 1], [2, 2]];
  assert.ok(struck);
  const source: HintSource = { find: () => ({ kind: "narrow", person: "Femke", clues: [], remaining, struck: [struck], usesPrevious: false }), isWrong: () => false };
  const state = askHint(FEEST, askHint(FEEST, initialPlayState(), source), source);
  assert.match(state.message ?? "", /Deze vakken vallen af: rij 1, kolom 2\.$/);
  assert.deepEqual(markedCells(FEEST, state).cells, ["1,1", "2,2"]);
});

test("UI-MARK: een fouthint markeert op geen enkel niveau iets, ook niet als er al vakken gemarkeerd waren (UI-HINT)", () => {
  const wrongPerson = clickCell(LANDHUIS, togglePerson(LANDHUIS, hinted(LANDHUIS, 3), "Henk"), [0, 1]);
  const wrongCross = clickCell(LANDHUIS, hinted(LANDHUIS, 3), [4, 1]);
  for (const [state, texts] of [
    [wrongPerson, ["Hint: er staat iemand op een verkeerd vak.", "Hint: Henk staat op een verkeerd vak."]],
    [wrongCross, ["Hint: op een doorgestreept vak staat toch iemand.", "Hint: haal de doorstreping op Rij 5, kolom 2 weg. Daar staat iemand."]],
  ] as const) {
    texts.forEach((text, index) => {
      const next = hinted(LANDHUIS, index + 1, state);
      assert.equal(next.message, text);
      assert.deepEqual(markedCells(LANDHUIS, next), NOTHING, text);
    });
  }
});

test("UI-MARK: elke stap die de melding laat verdwijnen of vervangt, haalt de markering weg: ook kiezen, een blokkerend object en de controle, waarna de hint zelf nog onthouden is (UI-MESSAGE)", () => {
  const marked = hinted(LANDHUIS, 3);
  const chosen = hinted(LANDHUIS, 3, togglePerson(LANDHUIS, initialPlayState(), "Henk"));
  for (const state of [marked, chosen]) assert.deepEqual(markedCells(LANDHUIS, state).cells, ["4,1"]);
  const steps: Array<[string, PlayState]> = [
    ["kiezen", togglePerson(LANDHUIS, marked, "Henk")],
    ["de keuze opheffen", togglePerson(LANDHUIS, chosen, "Henk")],
    ["plaatsen", clickCell(LANDHUIS, chosen, [4, 1])],
    ["doorstrepen", clickCell(LANDHUIS, marked, [3, 3])],
    ["een blokkerend object", clickCell(LANDHUIS, marked, [0, 4])],
    ["een blokkerend object met iemand gekozen", clickCell(LANDHUIS, chosen, [0, 4])],
    ["Controleer oplossing", checkSolution(LANDHUIS, marked)],
    ["Wis het bord", clearBoard(marked)],
    ["Toon oplossing", showSolution(LANDHUIS, marked, fixture("landhuis-6x6").solution)],
    ["Begin opnieuw", restartPuzzle()],
    ["herladen", restoreProgress(LANDHUIS, serializeProgress(LANDHUIS, marked))],
  ];
  for (const [what, state] of steps) assert.deepEqual(markedCells(LANDHUIS, state), NOTHING, what);
  // De volgende hint begint op niveau 1: de vakken van de vorige staphint zijn dan niet meer gemarkeerd.
  assert.deepEqual(markedCells(FEEST, hinted(FEEST, 3)), NOTHING);
});

test("UI-MARK: een clue afvinken en het verlopen van de vaste duur laten dezelfde vakken gemarkeerd (UI-TICK, UI-MESSAGE)", () => {
  const marked = hinted(FEEST, 2);
  const before = markedCells(FEEST, marked);
  const ticked = tickClue(FEEST, marked, "Femke", 0, true);
  assert.deepEqual(markedCells(FEEST, ticked), before);
  assert.deepEqual(markedCells(FEEST, dismissMessage(ticked)), before);
});

test("UI-MARK: een markering is geen doorstreping en geen plaatsing: er wordt niets van bewaard, en een klik op een gemarkeerd vak doet wat hij anders ook doet (UI-SAVE, UI-CROSS, UI-PLACE)", () => {
  const marked = hinted(FEEST, 2);
  assert.equal(serializeProgress(FEEST, marked), serializeProgress(FEEST, initialPlayState()));
  const [clicked, plain] = [clickCell(FEEST, marked, [1, 1]), clickCell(FEEST, initialPlayState(), [1, 1])];
  assert.deepEqual([...clicked.crossed], ["1,1"]);
  assert.deepEqual({ ...clicked, hints: plain.hints }, plain);
  const chosen = hinted(FEEST, 2, togglePerson(FEEST, initialPlayState(), "Femke"));
  assert.deepEqual([...clickCell(FEEST, chosen, [1, 1]).placements], [["Femke", [1, 1]]]);
});

test("UI-MARK: het teken ligt in de cel na het dimmen en vóór de pion, is versiering voor een schermlezer, en laat klikken door (UI-CHIP, UI-A11Y)", () => {
  const state = { ...initialPlayState(), placements: new Map<string, Cell>([["Femke", [1, 1]]]) };
  const html = renderBoard(FEEST, state, undefined, { person: "Femke", remaining: [[1, 1]] });
  assert.match(html, /<svg class="mark" aria-hidden="true"(?:(?!<\/button>).)*<\/svg><span class="chip"/);
  assert.match(BOARD_CSS, /\.mark\{[^}]*pointer-events:none/);
});

test("UI-MARK: de naam van de persoon staat veilig in de HTML van de cel en de legenda (ALG)", () => {
  const mark: HintMark = { person: '<b>"', remaining: [[0, 0]] };
  const html = renderBoard(FEEST, undefined, undefined, mark) + renderLegend(mark);
  assert.doesNotMatch(html, /<b>/);
  assert.equal(html.match(/ier kan &lt;b&gt;&quot; nog staan/g)?.length, 2);
});
