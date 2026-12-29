import { test } from "node:test";
import assert from "node:assert/strict";
import type { Cell, Puzzle } from "../model/puzzle.js";
import type { Solution } from "../model/solution.js";
import { generate } from "../publish/generate.js";
import { loadGoldenFixtures } from "../verifier/golden-fixtures.js";
import { renderBoard, renderLegend } from "./board.js";
import { isHint, NO_NEW_HINT } from "./hint.js";
import { prepareHint, type HintSource } from "./hint-choice.js";
import {
  askHint,
  checkSolution,
  clickCell,
  dismissMessage,
  hintMark,
  initialPlayState,
  isBlocked,
  tickClue,
  togglePerson,
  type PlayState,
} from "./play-state.js";

/*
 * UI-MARK (besluit V87), aanvulling op play-mark.test.ts: die toetst de hints van een speler die elke plaatshint volgt en verder
 * niets doet. Hier loopt een speler met een vaste seed een hele puzzel door zoals een mens doet: hij plaatst soms een persoon
 * die de hint nog niet noemde, streept vakken door, zet iemand verkeerd neer of streept een goed vak door en herstelt dat,
 * kiest iemand, vinkt een clue af, klikt op een blokkerend object en controleert te vroeg. Bij elke hint gelden de eigenschappen van
 * UI-MARK op het bord zoals het dan staat, en een onderbreking die het bord niet verandert (UI-HINT, "Niveaus") verandert de hint en de
 * markering niet.
 */

/** Twee gegenereerde testpuzzels waarvan een staphint de vakken noemt die afvallen (UI-MARK: dan zijn toch de overblijvende vakken gemarkeerd). De golden fixtures hebben zo'n hint niet. */
function generated(): Case[] {
  return ["preview:4", "preview:8"].map((seed) => {
    const { puzzle, solution } = generate(seed, "makkelijk");
    return { name: seed, puzzle, solution };
  });
}

/** Een puzzel met zijn oplossing. */
interface Case {
  name: string;
  puzzle: Puzzle;
  solution: Solution;
}

/** Een puzzel die de denkstappen van zijn graad niet oplossen (atelier-6x6) krijgt alleen "Er is geen nieuwe hint." en komt niet op de site. */
const FIXTURES: Case[] = loadGoldenFixtures().filter(({ puzzle }) => askHint(puzzle, initialPlayState(), prepareHint(puzzle)).message !== NO_NEW_HINT);

/** Een kleine vaste generator (mulberry32), zodat elke wandeling te herhalen is. */
function random(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let value = state;
    value = Math.imul(value ^ (value >>> 15), value | 1);
    value ^= value + Math.imul(value ^ (value >>> 7), value | 61);
    return ((value ^ (value >>> 14)) >>> 0) / 4294967296;
  };
}

const key = ([row, col]: Cell): string => `${row},${col}`;
const LEGEND = ["Hier kan niemand staan", "Muur tussen kamers", "Rij of kolom al bezet"];

interface Marked {
  cells: string[];
  legend: string[];
}

/** De gemarkeerde cellen in de HTML van het bord, uit de class, het teken én de naam, die het eens moeten zijn; en de legenda. */
function marked(puzzle: Puzzle, state: PlayState): Marked {
  const mark = hintMark(state) ?? undefined;
  const html = renderBoard(puzzle, state, undefined, mark);
  const cells = [...html.matchAll(/<button type="button" class="(cell[^"]*)" data-row="(\d+)" data-col="(\d+)" aria-label="([^"]*)"[^>]*>([\s\S]*?)<\/button>/g)].flatMap(
    ([, classes = "", row, col, name = "", content = ""]) => {
      const byClass = classes.split(" ").includes("marked");
      assert.equal(content.includes('class="mark"'), byClass, `[${row}, ${col}]: teken`);
      assert.equal(/hier kan \S+ nog staan/.test(name), byClass, `[${row}, ${col}]: ${name}`);
      return byClass ? [`${row},${col}`] : [];
    },
  );
  const legend = [...(/<ul class="legend">([\s\S]*?)<\/ul>/.exec(renderLegend(mark))?.[1] ?? "").matchAll(/<\/span>([^<]*)<\/li>/g)].map((match) => match[1] ?? "");
  return { cells, legend };
}

/** De vakken in een lijst van UI-HINT: "rij 1, kolom 2, 3 en 5; rij 4, kolom 6". */
function listed(list: string): string[] {
  return list.split("; ").flatMap((part) => {
    const [, row = "", columns = ""] = /^rij (\d+), kolom (.+)$/.exec(part) ?? [];
    return columns.split(/, | en /).map((column) => `${Number(row) - 1},${Number(column) - 1}`);
  });
}

/** UI-HINT, "Bordstand": de open vakken voor een persoon die niet op het bord staat: vrij, niet doorgestreept, niet gedimd. */
function openCells(puzzle: Puzzle, state: PlayState): string[] {
  const taken = [...state.placements.values()];
  const result: string[] = [];
  for (let row = 0; row < puzzle.size; row++) {
    for (let col = 0; col < puzzle.size; col++) {
      const cell: Cell = [row, col];
      const free = !isBlocked(puzzle, cell) && !state.crossed.has(key(cell)) && taken.every(([r, c]) => r !== row && c !== col);
      if (free) result.push(key(cell));
    }
  }
  return result;
}

const sorted = (cells: readonly string[]): string[] => [...cells].sort();

type Seen = Record<string, number>;

const bump = (seen: Seen, kind: string): void => {
  seen[kind] = (seen[kind] ?? 0) + 1;
};

/** De eigenschappen van UI-MARK voor de hint die nu de melding is. */
function checkMark(fixture: Case, state: PlayState, seen: Seen): void {
  const { puzzle, solution } = fixture;
  const message = state.message ?? "";
  const where = `${fixture.name}: ${message}`;
  const { cells, legend } = marked(puzzle, state);
  const solutionOf = (person: string): string => key(solution.placements[person] as Cell);
  const open = openCells(puzzle, state);
  const narrow = /kan (\S+) nog op (\d+) vakken staan\. (Dat zijn|Deze vakken vallen af): (.*)\.$/.exec(message);
  const place = /weet je waar (\S+) stond\. \S+ stond op Rij (\d+), kolom (\d+)\.$/.exec(message);
  if (narrow !== null) {
    const [, person = "", count = "", form, list = ""] = narrow;
    assert.equal(state.placements.has(person), false, `${where}: ${person} staat op het bord`);
    assert.equal(cells.length, Number(count), `${where}: aantal`);
    assert.deepEqual(legend, [...LEGEND, `Hier kan ${person} nog staan`], where);
    for (const cell of cells) assert.ok(open.includes(cell), `${where}: ${cell} is geen open vak`);
    assert.ok(cells.includes(solutionOf(person)), `${where}: de cel van ${person} in de oplossing is niet gemarkeerd`);
    if (form === "Dat zijn") {
      assert.deepEqual(cells, listed(list), where);
    } else {
      const named = listed(list);
      assert.deepEqual(
        cells.filter((cell) => named.includes(cell)),
        [],
        `${where}: een genoemd vak is gemarkeerd`,
      );
      assert.equal(named.includes(solutionOf(person)), false, `${where}: de cel van ${person} in de oplossing valt af`);
      // Zonder vorige hints is het bord de hele stand van de hint: wat wegvalt en wat overblijft zijn samen de open vakken.
      if (state.hints.previous.length === 0) assert.deepEqual(sorted([...named, ...cells]), sorted(open), `${where}: open vakken`);
      else for (const cell of named) assert.ok(open.includes(cell), `${where}: ${cell} is geen open vak`);
    }
    bump(seen, state.hints.previous.length > 0 ? "staphint met vorige hints" : "staphint");
    if (/de clue .*, de clue .* en de clue /.test(message)) bump(seen, "staphint met drie clues");
    if (form === "Deze vakken vallen af") bump(seen, "staphint die de afvallende vakken noemt");
  } else if (place !== null) {
    const [, person = "", row = "", col = ""] = place;
    assert.equal(state.placements.has(person), false, `${where}: ${person} staat op het bord`);
    assert.deepEqual(cells, [`${Number(row) - 1},${Number(col) - 1}`], where);
    assert.equal(cells[0], solutionOf(person), `${where}: niet de cel van de oplossing`);
    assert.ok(open.includes(cells[0] as string), `${where}: geen open vak`);
    assert.deepEqual(legend, [...LEGEND, `Hier kan ${person} nog staan`], where);
    bump(seen, "plaatshint");
    if (/de clue .*, de clue .* en de clue /.test(message)) bump(seen, "plaatshint met drie clues");
  } else {
    assert.deepEqual({ cells, legend }, { cells: [], legend: LEGEND }, where);
    const kind = /verkeerd vak\.$/.test(message) ? "fouthint persoon" : /doorgestreept|doorstreping/.test(message) ? "fouthint doorstreping" : /iedereen staat goed/.test(message) ? "iedereen staat goed" : "niets te markeren";
    bump(seen, kind);
  }
}

/** Een onderbreking die het bord niet verandert (UI-HINT, "Niveaus"): kiezen, een clue afvinken, de controle, een blokkerend object, het verlopen van de melding. */
function interruptions(fixture: Case, state: PlayState): Array<[string, PlayState, boolean]> {
  const { puzzle } = fixture;
  const person = puzzle.persons[0]?.name as string;
  const withClue = puzzle.persons.find(({ clues }) => clues.length > 0)?.name as string;
  const blocked = puzzle.objects.flatMap(({ cells }) => cells).find((cell) => isBlocked(puzzle, cell));
  const steps: Array<[string, PlayState, boolean]> = [
    ["kiezen", togglePerson(puzzle, state, person), false],
    ["kiezen en opheffen", togglePerson(puzzle, togglePerson(puzzle, state, person), person), false],
    ["een clue afvinken", tickClue(puzzle, state, withClue, 0, true), true],
    ["het verlopen van de melding", dismissMessage(state), true],
  ];
  if (blocked !== undefined) steps.push(["een klik op een blokkerend object", clickCell(puzzle, state, blocked), false]);
  if (state.placements.size < puzzle.persons.length && state.selected === null) steps.push(["Controleer oplossing", checkSolution(puzzle, state), false]);
  return steps;
}

/** Eén wandeling van een speler over een hele puzzel, tot "Opgelost.". */
function walk(fixture: Case, source: HintSource, seed: number, seen: Seen): void {
  const { puzzle, solution } = fixture;
  const next = random(seed);
  const names = puzzle.persons.map(({ name }) => name);
  const solutionCell = (person: string): Cell => solution.placements[person] as Cell;
  const pick = <T>(items: readonly T[]): T => items[Math.floor(next() * items.length)] as T;
  const place = (state: PlayState, person: string, cell: Cell): PlayState => clickCell(puzzle, togglePerson(puzzle, state, person), cell);
  const allCells: Cell[] = Array.from({ length: puzzle.size * puzzle.size }, (_, index) => [Math.floor(index / puzzle.size), index % puzzle.size]);
  let state = initialPlayState();
  // Elke wandeling begint gericht, zodat fouthint en staphint niet van de seed afhangen: de speler streept een vak uit de
  // oplossing door, de hint meldt dat en noemt het vak, de speler herstelt het en klikt door naar het laatste niveau van een hint.
  const crossed = solutionCell(pick(names));
  state = clickCell(puzzle, state, crossed);
  for (const text of [/^Hint: op een doorgestreept vak staat toch iemand\.$/, new RegExp(`^Hint: haal de doorstreping op Rij ${crossed[0] + 1}, kolom ${crossed[1] + 1} weg\\.`)]) {
    state = askHint(puzzle, state, source);
    assert.match(state.message ?? "", text, `${fixture.name}, seed ${seed}`);
    checkMark(fixture, state, seen);
  }
  state = clickCell(puzzle, state, crossed);
  for (let click = 0; click < 3 && hintMark(state) === null; click++) {
    state = askHint(puzzle, state, source);
    checkMark(fixture, state, seen);
  }
  assert.notEqual(hintMark(state), null, `${fixture.name}, seed ${seed}: geen markering`);

  for (let step = 0; step < 600 && !state.solved; step++) {
    const roll = next();
    if (roll < 0.55) {
      // Een onderbreking die niets verandert, geeft dezelfde hint als geen onderbreking.
      const plain = askHint(puzzle, state, source);
      if (next() < 0.5) {
        const [what, other] = pick(interruptions(fixture, state));
        const after = askHint(puzzle, other, source);
        assert.equal(after.message, plain.message, `${fixture.name}, seed ${seed}: hint na ${what}`);
        assert.deepEqual(hintMark(after), hintMark(plain), `${fixture.name}, seed ${seed}: markering na ${what}`);
        assert.deepEqual(marked(puzzle, after), marked(puzzle, plain), `${fixture.name}, seed ${seed}: bord na ${what}`);
      }
      state = plain;
      checkMark(fixture, state, seen);
      // Zolang de hint de melding is, staat zijn markering er (een clue afvinken, het verlopen van de melding); een stap die de melding vervangt of weghaalt, haalt de markering weg.
      for (const [what, other, keeps] of hintMark(state) !== null ? interruptions(fixture, state) : []) {
        assert.deepEqual(marked(puzzle, other), keeps ? marked(puzzle, state) : { cells: [], legend: LEGEND }, `${fixture.name}, seed ${seed}: bord na ${what}`);
      }
      const message = state.message ?? "";
      const placeAt = /stond op Rij (\d+), kolom (\d+)\.$/.exec(message);
      const wrongPerson = /^Hint: (\S+) staat op een verkeerd vak\.$/.exec(message);
      const wrongCross = /^Hint: haal de doorstreping op Rij (\d+), kolom (\d+) weg\./.exec(message);
      const narrowed = hintMark(state);
      if (narrowed !== null && placeAt === null && next() < 0.6) {
        // Een speler die de markering gebruikt, streept de vakken door waar de persoon niet kan staan.
        for (const cell of narrowed.remaining) if (key(cell) !== key(solutionCell(narrowed.person))) state = clickCell(puzzle, state, cell);
      } else if (placeAt !== null && next() < 0.7) {
        state = place(state, /weet je waar (\S+) stond/.exec(message)?.[1] as string, [Number(placeAt[1]) - 1, Number(placeAt[2]) - 1]);
      } else if (wrongPerson !== null) {
        const person = wrongPerson[1] as string;
        const from = state.placements.get(person) as Cell;
        state = clickCell(puzzle, state, from);
        assert.equal(state.selected, person);
        assert.deepEqual(marked(puzzle, state), { cells: [], legend: LEGEND });
        if (next() < 0.6) state = clickCell(puzzle, state, solutionCell(person));
        else state = togglePerson(puzzle, state, person);
      } else if (wrongCross !== null) {
        state = clickCell(puzzle, state, [Number(wrongCross[1]) - 1, Number(wrongCross[2]) - 1]);
      } else if (/iedereen staat goed/.test(message)) {
        state = checkSolution(puzzle, state);
        assert.match(state.message ?? "", /^Opgelost\./, `${fixture.name}: ${state.message}`);
        assert.equal(state.solved, true);
      }
    } else if (roll < 0.7) {
      const unplaced = names.filter((name) => !state.placements.has(name));
      const person = unplaced.length > 0 ? pick(unplaced) : undefined;
      if (person !== undefined) state = place(state, person, solutionCell(person));
    } else if (roll < 0.8) {
      // Een vak doorstrepen mag, ook een goed vak: de hint zegt het bij de volgende klik.
      const free = allCells.filter((cell) => !isBlocked(puzzle, cell) && ![...state.placements.values()].some(([r, c]) => r === cell[0] && c === cell[1]));
      if (state.selected === null && free.length > 0) state = clickCell(puzzle, state, pick(free));
    } else if (roll < 0.87) {
      const unplaced = names.filter((name) => !state.placements.has(name));
      const taken = [...state.placements.values()];
      const open = allCells.filter((cell) => !isBlocked(puzzle, cell) && taken.every(([r, c]) => r !== cell[0] && c !== cell[1]));
      if (unplaced.length > 0 && open.length > 0) state = place(state, pick(unplaced), pick(open));
    } else if (roll < 0.92) {
      state = tickClue(puzzle, state, pick(puzzle.persons.filter(({ clues }) => clues.length > 0)).name, 0, next() < 0.5);
    } else if (roll < 0.96) {
      state = dismissMessage(state);
    } else {
      const blocked = allCells.find((cell) => isBlocked(puzzle, cell));
      if (blocked !== undefined && state.selected === null) state = clickCell(puzzle, state, blocked);
    }
    // Wat de melding ook is, zonder hint is er niets gemarkeerd.
    if (!isHint(state.message)) assert.deepEqual(marked(puzzle, state), { cells: [], legend: LEGEND }, `${fixture.name}, seed ${seed}, stap ${step}: ${state.message}`);
  }

  // De speler komt altijd bij het einde: na wat er ook gebeurd is, volgt hij de hints tot "Opgelost.".
  for (let guard = 0; guard < 200 && !state.solved; guard++) {
    if (state.selected !== null) state = togglePerson(puzzle, state, state.selected);
    state = askHint(puzzle, state, source);
    checkMark(fixture, state, seen);
    const message = state.message ?? "";
    const placeAt = /stond op Rij (\d+), kolom (\d+)\.$/.exec(message);
    const wrongPerson = /^Hint: (\S+) staat op een verkeerd vak\.$/.exec(message);
    const wrongCross = /^Hint: haal de doorstreping op Rij (\d+), kolom (\d+) weg\./.exec(message);
    if (placeAt !== null) state = place(state, /weet je waar (\S+) stond/.exec(message)?.[1] as string, [Number(placeAt[1]) - 1, Number(placeAt[2]) - 1]);
    else if (wrongPerson !== null) state = clickCell(puzzle, clickCell(puzzle, state, state.placements.get(wrongPerson[1] as string) as Cell), solutionCell(wrongPerson[1] as string));
    else if (wrongCross !== null) state = clickCell(puzzle, state, [Number(wrongCross[1]) - 1, Number(wrongCross[2]) - 1]);
    else if (/iedereen staat goed/.test(message)) state = checkSolution(puzzle, state);
  }
  assert.equal(state.solved, true, `${fixture.name}, seed ${seed}: niet opgelost`);
  assert.match(state.message ?? "", /^Opgelost\./);
  assert.deepEqual(marked(puzzle, state), { cells: [], legend: LEGEND }, "na Opgelost.");
}

const SEEDS = Array.from({ length: 10 }, (_, index) => 1000 + index);

test("UI-MARK: bij elke hint op het bord van een speler die verkeerd plaatst, doorstreept, onderbreekt en herstelt, tot \"Opgelost.\", zijn precies de vakken gemarkeerd die de melding bedoelt, en dat zijn open vakken met de cel van de oplossing (UI-HINT)", () => {
  const seen: Seen = {};
  for (const fixture of FIXTURES) {
    const source = prepareHint(fixture.puzzle);
    for (const seed of SEEDS) walk(fixture, source, seed, seen);
  }
  // De wandelingen komen langs elke soort hint, ook die waarbij de vorige hints meetellen, drie clues en de afvallende vakken in de tekst.
  for (const kind of [
    "plaatshint",
    "staphint",
    "fouthint persoon",
    "fouthint doorstreping",
    "iedereen staat goed",
    "niets te markeren",
  ]) {
    assert.ok((seen[kind] ?? 0) > 0, `geen hint van de soort "${kind}": ${JSON.stringify(seen)}`);
  }
});

test("UI-MARK: een speler die elke plaatshint volgt tot \"Opgelost.\" ziet bij gemiddelde puzzels (drie clues in een stap) en bij gegenereerde testpuzzels (een staphint die de vakken noemt die afvallen) precies de vakken van de melding gemarkeerd (UI-HINT, D-6)", () => {
  const seen: Seen = {};
  for (const fixture of [...FIXTURES, ...generated()]) {
    const { puzzle } = fixture;
    const source = prepareHint(puzzle);
    let state = initialPlayState();
    for (let hints = 0; !state.solved; hints++) {
      assert.ok(hints < 100, `${fixture.name}: niet opgelost`);
      state = askHint(puzzle, state, source);
      checkMark(fixture, state, seen);
      const placeAt = /weet je waar (\S+) stond\. .* stond op Rij (\d+), kolom (\d+)\.$/.exec(state.message ?? "");
      if (placeAt !== null) state = clickCell(puzzle, togglePerson(puzzle, state, placeAt[1] as string), [Number(placeAt[2]) - 1, Number(placeAt[3]) - 1]);
      if (/iedereen staat goed/.test(state.message ?? "")) state = checkSolution(puzzle, state);
    }
  }
  for (const kind of ["staphint met drie clues", "plaatshint met drie clues", "staphint die de afvallende vakken noemt", "staphint met vorige hints"]) {
    assert.ok((seen[kind] ?? 0) > 0, `geen hint van de soort "${kind}": ${JSON.stringify(seen)}`);
  }
});

test("UI-MARK: op een vergrendeld bord geeft een klik op \"Geef een hint\" niets, ook geen markering (UI-LOCK, UI-HINT)", () => {
  for (const fixture of FIXTURES) {
    const { puzzle, solution } = fixture;
    const source = prepareHint(puzzle);
    let state = initialPlayState();
    for (const { name } of puzzle.persons) state = clickCell(puzzle, togglePerson(puzzle, state, name), solution.placements[name] as Cell);
    state = checkSolution(puzzle, state);
    assert.equal(state.solved, true);
    const hinted = askHint(puzzle, state, source);
    assert.deepEqual(hinted, state, fixture.name);
    assert.deepEqual(marked(puzzle, hinted), { cells: [], legend: LEGEND }, fixture.name);
  }
});

test("UI-MARK: kiezen en weer opheffen tussen twee klikken brengt de markering op hetzelfde niveau terug: de plaatshint blijft op niveau 3, een staphint gaat naar de volgende hint (UI-HINT, Niveaus)", () => {
  const landhuis = FIXTURES.find(({ name }) => name === "landhuis-6x6") as Case;
  const feest = FIXTURES.find(({ name }) => name === "feest-6x6") as Case;
  for (const fixture of [landhuis, feest]) {
    const { puzzle } = fixture;
    const person = puzzle.persons[0]?.name as string;
    const source = prepareHint(puzzle);
    const plain: string[][] = [];
    const interrupted: string[][] = [];
    let state = initialPlayState();
    let other = initialPlayState();
    for (let click = 0; click < 4; click++) {
      state = askHint(puzzle, state, source);
      other = askHint(puzzle, other, source);
      plain.push(marked(puzzle, state).cells);
      interrupted.push(marked(puzzle, other).cells);
      other = togglePerson(puzzle, togglePerson(puzzle, other, person), person);
      assert.deepEqual(marked(puzzle, other).cells, [], `${fixture.name}: na kiezen en opheffen is de markering weg`);
    }
    assert.deepEqual(interrupted, plain, fixture.name);
    assert.ok(plain.some((cells) => cells.length > 0), fixture.name);
  }
});
