import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { parsePuzzle, type Cell, type Puzzle } from "../model/puzzle.js";
import { parseSolution } from "../model/solution.js";
import { randomSource } from "../hint-oracle-fixture.js";
import { loadGoldenFixtures } from "../verifier/golden-fixtures.js";
import { cellKey } from "./cell-key.js";
import { hintText } from "./hint.js";
import { prepareHint, type Hint, type HintSource, type PreviousHint } from "./hint-choice.js";
import {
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
 * UI-HINT, "Niveaus" en "Reeks" (besluit V87): een model van wat de spec zegt over de niveaus en de
 * vorige hints, los van de code in hint-series.ts en play-state.ts, gelegd naast de speltoestand.
 * Het model kent alleen het bord, de oplossing (wat verkeerd is volgt daaruit, zoals de spec zegt
 * voor een puzzel die de denkstappen oplossen) en de keuze van de hint voor een bord en vorige hints
 * (`find`, die hint-choice.test.ts tegen het orakel legt). Elke stap van een speler gaat naar de
 * speltoestand en naar het model; bij elke klik op "Geef een hint" is de hele melding die van het
 * model. Zo is de uitkomst na een stap gelijk aan wat een vers bord met dezelfde vorige hints zegt,
 * ook voor combinaties van stappen die de scenario's van de story niet noemen.
 */

const GOLDEN = loadGoldenFixtures();

interface Subject {
  name: string;
  puzzle: Puzzle;
  solution: Record<string, Cell>;
  source: HintSource;
}

function golden(name: string): Subject {
  const found = GOLDEN.find((fixture) => fixture.name === name) ?? assert.fail(name);
  return { name, puzzle: found.puzzle, solution: found.solution.placements, source: prepareHint(found.puzzle) };
}

function snapshot(): Subject {
  const file = (name: string): string => readFileSync(new URL(`../../src/fixtures/snapshots/preview-gemiddeld-1.${name}.json`, import.meta.url), "utf8");
  const puzzle = parsePuzzle(file("puzzle"));
  const solution = parseSolution(file("solution"));
  assert.ok(puzzle.ok && solution.ok);
  return { name: "preview:gemiddeld:1", puzzle: puzzle.value, solution: solution.value.placements, source: prepareHint(puzzle.value) };
}

/** UI-HINT, "Niveaus": een fouthint en een staphint hebben twee niveaus, een plaatshint drie, de andere twee één. */
const LEVELS: Record<Hint["kind"], number> = { wrongPerson: 2, wrongCross: 2, narrow: 2, place: 3, allPlaced: 1, none: 1 };

interface Item {
  person: string | null;
  cell: Cell;
}

/** Wat de spec over de niveaus en de reeks zegt, als een model naast de speltoestand. */
class Model {
  placements = new Map<string, Cell>();
  crossed = new Set<string>();
  selected: string | null = null;
  /** De laatst getoonde hint en zijn niveau, zolang het bord sindsdien niet is veranderd. */
  shown: { hint: Hint; level: number } | null = null;
  /** De vorige hints. */
  previous: PreviousHint[] = [];
  /** Wat de tellingen van de test laten zien: dat de spec-regels ook echt voorkwamen. */
  seen = { asked: 0, usedPrevious: 0, expired: 0, keptByMistake: 0, kinds: new Set<string>(), levels: new Set<number>() };

  constructor(readonly subject: Subject) {}

  get board() {
    return { placements: new Map(this.placements), crossed: new Set(this.crossed) };
  }

  /** Is dit verkeerd? Bij een puzzel die de denkstappen oplossen: een persoon niet op zijn cel uit de oplossing, een doorstreping wel op een cel uit de oplossing (L-9). */
  private wrong({ person, cell }: Item): boolean {
    const { solution } = this.subject;
    if (person !== null) return String(solution[person]) !== String(cell);
    return Object.values(solution).some((own) => String(own) === String(cell));
  }

  private blocked(cell: Cell): boolean {
    const object = this.subject.puzzle.objects.find(({ cells }) => cells.some(([r, c]) => r === cell[0] && c === cell[1]));
    return object !== undefined && ["table", "plant", "cactus", "cabinet", "bookshelf", "tv", "piano", "fireplace", "statue", "barrel", "desk"].includes(object.type);
  }

  /** UI-HINT, "Reeks": het bord is veranderd, en `removed` is daarbij verdwenen. */
  private changed(removed: readonly Item[]): void {
    // Een staphint op niveau 2 hoort daarna bij de vorige hints.
    if (this.shown?.hint.kind === "narrow" && this.shown.level === 2) this.previous.push(this.shown.hint);
    this.shown = null;
    if (removed.some((item) => !this.wrong(item))) {
      if (this.previous.length > 0) this.seen.expired++;
      this.previous = [];
    } else if (removed.length > 0 && this.previous.length > 0) {
      this.seen.keptByMistake++;
    }
  }

  choose(person: string): void {
    this.selected = this.selected === person ? null : person;
  }

  /** UI-PLACE, UI-CROSS, UI-BLOCKED-CLICK. Geeft terug of het bord veranderde. */
  click(cell: Cell): boolean {
    if (this.blocked(cell)) return false;
    const key = cellKey(cell);
    const occupant = [...this.placements].find(([, own]) => cellKey(own) === key)?.[0];
    const removed: Item[] = [];
    if (this.selected !== null) {
      const own = this.placements.get(this.selected);
      if (own !== undefined && cellKey(own) === key) {
        this.selected = null;
        return false;
      }
      if (own !== undefined) removed.push({ person: this.selected, cell: own });
      if (occupant !== undefined) {
        this.placements.delete(occupant);
        removed.push({ person: occupant, cell });
      }
      this.placements.set(this.selected, cell);
      if (this.crossed.delete(key)) removed.push({ person: null, cell });
      this.selected = null;
    } else if (occupant !== undefined) {
      this.placements.delete(occupant);
      this.selected = occupant;
      removed.push({ person: occupant, cell });
    } else if (this.crossed.delete(key)) {
      removed.push({ person: null, cell });
    } else {
      this.crossed.add(key);
    }
    this.changed(removed);
    return true;
  }

  /** "Wis het bord", "Toon oplossing", "Begin opnieuw" en herladen: de reeks begint opnieuw. */
  reset(placements: ReadonlyMap<string, Cell> = new Map(), crossed: ReadonlySet<string> = new Set()): void {
    this.placements = new Map(placements);
    this.crossed = new Set(crossed);
    this.selected = null;
    this.shown = null;
    this.previous = [];
  }

  /** UI-HINT, "Niveaus": de melding bij een klik op "Geef een hint". */
  ask(): string {
    this.seen.asked++;
    let level = 1;
    const { shown } = this;
    if (shown !== null && shown.hint.kind === "narrow" && shown.level === 2) {
      // Na niveau 2 van een staphint komt de volgende hint; die staphint hoort nu bij de vorige hints.
      this.previous.push(shown.hint);
      this.shown = null;
    }
    if (this.shown === null) {
      this.shown = { hint: this.subject.source.find(this.board, this.previous), level };
    } else {
      level = Math.min(this.shown.level + 1, LEVELS[this.shown.hint.kind]);
      this.shown = { hint: this.shown.hint, level };
    }
    const text = hintText(this.subject.puzzle, this.shown.hint, level);
    this.seen.kinds.add(this.shown.hint.kind);
    this.seen.levels.add(level);
    if (/en met de vorige hints/.test(text)) this.seen.usedPrevious++;
    return text;
  }
}

/** De speler en het model, met elke stap op allebei. */
class Session {
  state: PlayState = initialPlayState();
  readonly model: Model;

  constructor(readonly subject: Subject) {
    this.model = new Model(subject);
  }

  private sync(): void {
    assert.deepEqual([...this.state.placements].sort(), [...this.model.placements].sort(), "plaatsingen");
    assert.deepEqual([...this.state.crossed].sort(), [...this.model.crossed].sort(), "doorstrepingen");
    assert.equal(this.state.selected, this.model.selected, "keuze");
  }

  hint(times = 1): string {
    let text = "";
    for (let click = 0; click < times; click++) {
      this.state = askHint(this.subject.puzzle, this.state, this.subject.source);
      text = this.model.ask();
      assert.equal(this.state.message, text, `klik ${click + 1} van ${times}`);
      this.sync();
    }
    return text;
  }

  choose(person: string): void {
    this.state = togglePerson(this.subject.puzzle, this.state, person);
    this.model.choose(person);
    this.sync();
  }

  click(cell: Cell): void {
    this.state = clickCell(this.subject.puzzle, this.state, cell);
    this.model.click(cell);
    this.sync();
  }

  place(person: string, cell: Cell): void {
    if (this.state.selected !== person) this.choose(person);
    this.click(cell);
  }

  tick(person: string): void {
    this.state = tickClue(this.subject.puzzle, this.state, person, 0, true);
    this.sync();
  }

  check(): void {
    this.state = checkSolution(this.subject.puzzle, this.state);
    // UI-LOCK: wie gekozen was toen het bord vergrendeld raakte, is dat niet meer (besluit V74).
    if (this.state.solved) this.model.selected = null;
    this.sync();
  }

  dismiss(): void {
    this.state = dismissMessage(this.state);
  }

  clear(): void {
    this.state = clearBoard(this.state);
    this.model.reset();
    this.sync();
  }

  restart(): void {
    this.state = restartPuzzle();
    this.model.reset();
    this.sync();
  }

  showSolution(): void {
    const { puzzle, solution } = this.subject;
    this.state = showSolution(puzzle, this.state, { formatVersion: 1, placements: solution });
    const crossed = new Set(this.model.crossed);
    for (const cell of Object.values(solution)) crossed.delete(cellKey(cell));
    this.model.reset(new Map(Object.entries(solution)), crossed);
    this.sync();
  }

  reload(): void {
    this.state = restoreProgress(this.subject.puzzle, serializeProgress(this.subject.puzzle, this.state));
    this.model.reset(this.model.placements, this.model.crossed);
    this.sync();
  }
}

/** Een speler die de hints van feest-6x6 negen keer heeft gevraagd, en Ruben op zijn cel heeft gezet. */
function feestWithRuben(): Session {
  const session = new Session(golden("feest-6x6"));
  assert.match(session.hint(9), /weet je waar Ruben stond\./);
  session.place("Ruben", [4, 4]);
  return session;
}

const FEST = golden("feest-6x6");
const [KOEN, FEMKE, TESS, EVA, RUBEN] = ["Koen", "Femke", "Tess", "Eva", "Ruben"] as const;
const OWN = (name: string): Cell => FEST.solution[name] ?? assert.fail(name);

/**
 * De matrix van wat de vorige hints laat blijven (B) of vervallen (V), per stap op een bord met
 * Ruben op zijn cel en vorige hints die nog gelden (UI-HINT, "Reeks"; UI-PLACE, UI-CROSS).
 */
const MATRIX: Array<[string, (s: Session) => void, "B" | "V"]> = [
  ["M1 de persoon van de hint goed plaatsen", (s) => s.place(TESS, OWN(TESS)), "B"],
  ["M1 een andere persoon goed plaatsen", (s) => s.place(EVA, OWN(EVA)), "B"],
  ["M2 een doorstreping op een cel die niet bij de oplossing hoort", (s) => s.click([0, 0]), "B"],
  ["M3 een foute doorstreping zetten en weer weghalen", (s) => { s.click(OWN(KOEN)); s.click(OWN(KOEN)); }, "B"],
  ["M3 een foute doorstreping, de fouthint, en haar weghalen", (s) => { s.click(OWN(KOEN)); s.hint(); s.click(OWN(KOEN)); }, "B"],
  ["M4 een goede doorstreping weghalen", (s) => { s.click([0, 0]); s.hint(); s.click([0, 0]); }, "V"],
  ["M5 Koen fout plaatsen en oppakken", (s) => { s.place(KOEN, [0, 0]); s.click([0, 0]); s.choose(KOEN); }, "B"],
  ["M5 Koen fout plaatsen, de fouthint, Koen oppakken", (s) => { s.place(KOEN, [0, 0]); s.hint(2); s.click([0, 0]); s.choose(KOEN); }, "B"],
  ["M6 Koen van een foute naar zijn goede cel verplaatsen", (s) => { s.place(KOEN, [0, 0]); s.place(KOEN, OWN(KOEN)); }, "B"],
  ["M7 Koen van een foute naar een andere foute cel verplaatsen, en oppakken", (s) => { s.place(KOEN, [0, 0]); s.place(KOEN, [0, 1]); s.click([0, 1]); s.choose(KOEN); }, "B"],
  ["M8 Koen fout op de cel van Tess, Tess verdringt hem", (s) => { s.place(KOEN, OWN(TESS)); s.place(TESS, OWN(TESS)); }, "B"],
  ["M9 Koen fout op de cel van Tess, Ruben verdringt hem vanaf zijn goede cel", (s) => { s.place(KOEN, OWN(TESS)); s.place(RUBEN, OWN(TESS)); }, "V"],
  ["M10 Ruben oppakken", (s) => s.click(OWN(RUBEN)), "V"],
  ["M11 Ruben oppakken en terugzetten", (s) => { s.click(OWN(RUBEN)); s.click(OWN(RUBEN)); }, "V"],
  ["M12 Ruben naar een foute cel verplaatsen", (s) => s.place(RUBEN, [4, 5]), "V"],
  ["M13 een goede doorstreping, en daar Koen neerzetten", (s) => { s.click([0, 0]); s.place(KOEN, [0, 0]); }, "V"],
  ["M13 idem, en Koen weer oppakken", (s) => { s.click([0, 0]); s.place(KOEN, [0, 0]); s.click([0, 0]); s.choose(KOEN); }, "V"],
  ["M14 een foute doorstreping, en daar de goede persoon neerzetten", (s) => { s.click(OWN(TESS)); s.place(TESS, OWN(TESS)); }, "B"],
  ["M15 wis het bord", (s) => s.clear(), "V"],
  ["M16 toon de oplossing", (s) => s.showSolution(), "V"],
  ["M17 begin opnieuw", (s) => s.restart(), "V"],
  ["M18 herladen", (s) => s.reload(), "V"],
  ["M19 de persoon van de hint zelf neerzetten, en Femke ernaast", (s) => { s.place(TESS, OWN(TESS)); s.place(FEMKE, OWN(FEMKE)); }, "B"],
  ["kiezen en een clue afvinken zijn geen stap op het bord", (s) => { s.choose(KOEN); s.tick(KOEN); s.choose(KOEN); }, "B"],
  ["een persoon die staat kiezen en terugzetten op zijn eigen cel", (s) => { s.choose(RUBEN); s.click(OWN(RUBEN)); }, "B"],
  ["controleren en het verdwijnen van de melding", (s) => { s.check(); s.dismiss(); }, "B"],
];

for (const [name, step, expected] of MATRIX) {
  test(`UI-HINT: ${name}: de vorige hints ${expected === "B" ? "blijven" : "vervallen"} en de volgende klik geeft de hint van het model, op niveau 1 (reeks, UI-PLACE, UI-CROSS, UI-CLEAR, UI-PREVIEW, UI-RESTART, UI-SAVE)`, () => {
    const session = feestWithRuben();
    assert.ok(session.model.previous.length >= 2, "er zijn vorige hints voor de stap");
    step(session);
    const text = session.hint();
    assert.equal(session.model.previous.length > 0, expected === "B", `model: ${session.model.previous.length} vorige hints`);
    const fresh = hintText(session.subject.puzzle, session.subject.source.find(session.model.board, expected === "B" ? session.model.previous : []), 1);
    assert.equal(text, fresh);
    // Een hint van een vers bord met dezelfde plaatsingen, zonder vorige hints: de tekst noemt ze niet.
    if (expected === "V") assert.doesNotMatch(text, /vorige hints/);
  });
}

/** De stappen van een speler die willekeurig speelt, met een voorkeur voor plaatsen op de goede cel. */
function walk(subject: Subject, seed: number, steps: number): Model {
  const random = randomSource(seed);
  const session = new Session(subject);
  const names = subject.puzzle.persons.map(({ name }) => name);
  const pick = <T>(items: readonly T[]): T => items[Math.floor(random() * items.length)] ?? assert.fail("lege lijst");
  const cells: Cell[] = Array.from({ length: subject.puzzle.size ** 2 }, (_, i): Cell => [Math.floor(i / subject.puzzle.size), i % subject.puzzle.size]);
  const own = Object.values(subject.solution);
  for (let step = 0; step < steps; step++) {
    const roll = random();
    // Is er iets dat de vorige hints laat vervallen, dan af en toe doen: iemand van zijn goede cel oppakken.
    const good = [...session.state.placements].filter(([person, cell]) => String(subject.solution[person]) === String(cell));
    if (session.model.previous.length > 0 && roll < 0.4 && good.length > 0) {
      if (session.state.selected !== null) session.choose(session.state.selected);
      session.click(pick(good)[1]);
    } else if (roll < 0.35) session.hint(1 + Math.floor(random() * 4));
    else if (roll < 0.5) {
      // Een hint opvolgen: de persoon van een plaatshint op zijn cel.
      const person = /weet je waar (\S+) stond\.$/.exec(session.state.message ?? "")?.[1];
      if (person !== undefined) session.place(person, subject.solution[person] ?? assert.fail(person));
      else session.hint();
    } else if (roll < 0.58) session.place(pick(names), pick(own));
    else if (roll < 0.64) session.place(pick(names), pick(cells));
    else if (roll < 0.74) session.click(pick(cells.filter((cell) => !own.some((other) => String(other) === String(cell)))));
    else if (roll < 0.8) session.click(pick(own));
    else if (roll < 0.84) session.click(pick(cells));
    else if (roll < 0.88) session.choose(pick(names));
    else if (roll < 0.9) session.tick(pick(names.filter((name) => (subject.puzzle.persons.find((p) => p.name === name)?.clues.length ?? 0) > 0)));
    else if (roll < 0.93) session.check();
    else if (roll < 0.95) session.dismiss();
    else if (roll < 0.96) session.reload();
    else if (roll < 0.97) session.clear();
    else if (roll < 0.98) session.showSolution();
    else session.restart();
    if (session.state.solved) session.restart();
  }
  return session.model;
}

test("UI-HINT: op een willekeurig verloop van stappen is elke hint die van het model van de spec, en de plaatsingen, doorstrepingen en keuze van de toestand zijn die van het model: feest-6x6, landhuis-6x6 en villa-6x6 met vaste seeds (niveaus, reeks)", () => {
  const seen = { asked: 0, usedPrevious: 0, expired: 0, keptByMistake: 0, kinds: new Set<string>(), levels: new Set<number>() };
  for (const [name, seeds, steps] of [["feest-6x6", 16, 220], ["landhuis-6x6", 8, 160], ["villa-6x6", 1, 70]] as const) {
    const subject = golden(name);
    for (let seed = 1; seed <= seeds; seed++) {
      const { seen: part } = walk(subject, seed * 7919, steps);
      seen.asked += part.asked;
      seen.usedPrevious += part.usedPrevious;
      seen.expired += part.expired;
      seen.keptByMistake += part.keptByMistake;
      for (const kind of part.kinds) seen.kinds.add(kind);
      for (const level of part.levels) seen.levels.add(level);
    }
  }
  // De seeds laten alles zien wat de spec onderscheidt: anders bewijst de vergelijking te weinig.
  assert.ok(seen.asked >= 250, JSON.stringify(seen.asked));
  assert.ok(seen.usedPrevious >= 5, `vorige hints nodig: ${seen.usedPrevious}`);
  assert.ok(seen.expired >= 10, `vorige hints vervallen: ${seen.expired}`);
  assert.ok(seen.keptByMistake >= 3, `vorige hints behouden bij het herstellen van een fout: ${seen.keptByMistake}`);
  assert.deepEqual([...seen.kinds].sort(), ["allPlaced", "narrow", "place", "wrongCross", "wrongPerson"]);
  assert.deepEqual([...seen.levels].sort(), [1, 2, 3]);
});

test("UI-HINT: op een willekeurig verloop van stappen is elke hint die van het model van de spec bij een gemiddelde puzzel met hints van drie clues: preview:gemiddeld:1 met een vaste seed (niveaus, reeks)", () => {
  const { seen } = walk(snapshot(), 31337, 45);
  assert.ok(seen.asked >= 12, String(seen.asked));
});
