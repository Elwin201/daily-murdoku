import { failingClues } from "../clues/failing-clues.js";
import { roomAt } from "../clues/geometry.js";
import { holds, holdsGlobal, holdsKillRule } from "../clues/holds.js";
import { isOccupiable } from "../model/catalog.js";
import type { Clue, ClueType } from "../model/clue.js";
import { FORMAT_VERSION } from "../model/format.js";
import type { Cell, Puzzle } from "../model/puzzle.js";
import { validateSolution, type Solution } from "../model/solution.js";

/*
 * De denkstappen van spec §6.2, als eigen implementatie van de verifier (S-4). Hij deelt
 * geen code met de deductie-solver (S-2): alleen het puzzelformaat (src/model/) en de
 * clue-predicaten (src/clues/). Zo betekent een clue hier hetzelfde als overal.
 *
 * De uitkomst volgt §6.2 precies, niet sterker en niet zwakker: de deductie-solver moet aan
 * het eind dezelfde mogelijke cellen overhouden (§7, Kruiscontrole). Waar de code sneller
 * is dan een letterlijke uitvoering, staat erbij waarom dat de uitkomst niet verandert;
 * deduce-literal.test.ts vergelijkt de uitkomst met een letterlijke uitvoering.
 */

/** De uitkomst van de denkstappen van spec §6.2 op één puzzel. */
export interface DeduceResult {
  /** Opgelost volgens §6.2. */
  solved: boolean;
  /** De mogelijke cellen aan het eind, per persoon in de volgorde van puzzle.persons, gesorteerd op rij en daarna kolom. */
  candidates: Cell[][];
  /** De plaatsing, alleen als solved. */
  solution?: Solution;
}

/**
 * Eén clue zoals een denkstap hem ziet (§6.2): een clue van een verdachte, een globale clue
 * of de moordregel R-KILL-1. Personen zijn hier hun index in `puzzle.persons`.
 */
interface StepClue {
  /**
   * De genoemde personen: bij een clue van een verdachte de verdachte zelf, plus de persoon
   * die de clue noemt; bij R-KILL-1 het slachtoffer; bij een globale clue niemand.
   */
  named: number[];
  /** Leest het predicaat de kamer van iedere persoon (`StepTraits`)? */
  readsEveryRoom: boolean;
  /** Is de clue waar in de plaatsing? */
  isTrueIn: (placement: Solution) => boolean;
}

/** Wat een denkstap van één clue-type moet weten (§6.2). */
interface StepTraits {
  /**
   * Noemt de clue naast de persoon bij wie hij staat nog een persoon: zijn parameter `person`?
   * De genoemde personen (§6.2) volgen daaruit en uit de plaats van de clue: een clue van een
   * verdachte en de moordregel noemen ook de persoon bij wie ze staan, een globale clue niet.
   */
  namesPerson: boolean;
  /**
   * Leest het predicaat de kamer van iedere persoon, omdat het telt wie er in een kamer
   * staat? Zo niet, dan leest het alleen de cellen van de genoemde personen (zie `holds`).
   */
  readsEveryRoom: boolean;
}

/**
 * De twee keuzes van `StepTraits` voor elk clue-type. `satisfies Record<ClueType, …>`: komt er
 * een clue-type bij, dan faalt de typecheck tot beide keuzes hier expliciet zijn gemaakt.
 */
export const CLUE_STEP_TRAITS = {
  "C-ROOM": { namesPerson: false, readsEveryRoom: false },
  "C-ON": { namesPerson: false, readsEveryRoom: false },
  "C-BESIDE": { namesPerson: false, readsEveryRoom: false },
  "C-ROW": { namesPerson: false, readsEveryRoom: false },
  "C-COL": { namesPerson: false, readsEveryRoom: false },
  "C-ROOM-CORNER": { namesPerson: false, readsEveryRoom: false },
  "C-ALONE": { namesPerson: false, readsEveryRoom: true },
  "C-WITH": { namesPerson: true, readsEveryRoom: false },
  "C-ALONE-WITH": { namesPerson: true, readsEveryRoom: true },
  "C-WITH-GENDER": { namesPerson: false, readsEveryRoom: true },
  "C-DIR": { namesPerson: true, readsEveryRoom: false },
  "C-OFFSET": { namesPerson: true, readsEveryRoom: false },
  "G-COUNT-ROOM": { namesPerson: false, readsEveryRoom: true },
  "G-EMPTY-ROOM": { namesPerson: false, readsEveryRoom: true },
  "G-NO-EMPTY": { namesPerson: false, readsEveryRoom: true },
  "R-KILL-1": { namesPerson: false, readsEveryRoom: true },
} as const satisfies Record<ClueType, StepTraits>;

/** De clue-typen die volgens `CLUE_STEP_TRAITS` een persoon noemen. */
type PersonNamingType = {
  [Type in ClueType]: (typeof CLUE_STEP_TRAITS)[Type]["namesPerson"] extends true ? Type : never;
}[ClueType];

/**
 * Noemt `clue` volgens `CLUE_STEP_TRAITS` een persoon? Het type erachter komt uit dezelfde
 * tabel: staat daar `namesPerson: true` bij een type zonder parameter `person`, dan faalt de
 * typecheck waar `clue.person` wordt gelezen.
 */
function namesPerson(clue: Clue): clue is Extract<Clue, { type: PersonNamingType }> {
  return CLUE_STEP_TRAITS[clue.type].namesPerson;
}

/**
 * Past de denkstappen van spec §6.2 toe tot geen denkstap nog een cel wegstreept: denkstappen
 * met hoogstens `maxClues` clues, en denkstappen met één rij of kolom. Die laatste tellen
 * niet mee voor `maxClues`.
 *
 * Gaat uit van een puzzel zonder fouten uit `puzzleFormatErrors` en `validatePuzzle`, net als
 * `holds`, en kijkt niet naar `difficulty`. `maxClues` is een geheel getal van 0 of groter;
 * anders volgt een `RangeError`. Met 0 zijn er alleen rij- en kolomstappen. Een `maxClues`
 * groter dan het aantal clues van de puzzel werkt als dat aantal.
 *
 * Heeft een persoon geen mogelijke cel meer, dan bestaat er geen plaatsing meer waarin elke
 * persoon op een mogelijke cel staat, en houdt niemand een cel over.
 */
export function deduce(puzzle: Puzzle, maxClues: number): DeduceResult {
  if (!Number.isInteger(maxClues) || maxClues < 0) {
    throw new RangeError(`maxClues moet een geheel getal van 0 of groter zijn, maar is ${maxClues}`);
  }
  const clues = stepClues(puzzle);
  // Elke keuze van clues die één denkstap mag combineren, per aantal: eerst één clue, dan twee, ...
  const choicesBySize: StepClue[][][] = [];
  for (let size = 1; size <= Math.min(maxClues, clues.length); size++) {
    choicesBySize.push(combinations(clues, size));
  }

  const candidates = initialCandidates(puzzle);
  /*
   * Volgorde (§6.2): de uitkomst is het punt waarop geen denkstap nog iets wegstreept, in
   * welke volgorde ze ook worden gezet. Daarom mogen de goedkope stappen eerst: rijen en
   * kolommen, dan één clue, dan twee, enzovoort. Zodra een ronde iets wegstreept, begint het
   * weer bij de rijen en kolommen. De lus stopt pas als geen enkele denkstap nog iets doet.
   */
  for (;;) {
    if (lineSteps(candidates, puzzle.size)) {
      continue;
    }
    let struck = false;
    for (const choices of choicesBySize) {
      for (const chosen of choices) {
        struck = clueStep(puzzle, candidates, chosen) || struck;
      }
      if (struck) {
        break;
      }
    }
    if (!struck) {
      break;
    }
  }

  const solution = solutionOf(puzzle, candidates);
  return {
    solved: solution !== undefined,
    // Eigen kopieën: het resultaat deelt geen cellen met de puzzel.
    candidates: candidates.map((cells) => cells.map(([r, c]): Cell => [r, c])),
    ...(solution !== undefined ? { solution } : {}),
  };
}

/** §6.2: in het begin zijn de mogelijke cellen alle cellen zonder blokkerend object (R-OBJ-1), op rij en daarna kolom. */
function initialCandidates(puzzle: Puzzle): Cell[][] {
  const { size } = puzzle;
  const blocked = new Set(
    puzzle.objects
      .filter((object) => !isOccupiable(object.type))
      .flatMap((object) => object.cells.map(([r, c]) => r * size + c)),
  );
  const open: Cell[] = [];
  for (let r = 0; r < size; r++) {
    for (let c = 0; c < size; c++) {
      if (!blocked.has(r * size + c)) {
        open.push([r, c]);
      }
    }
  }
  return puzzle.persons.map(() => [...open]);
}

/** §6.2: elke clue van een verdachte, elke globale clue en de moordregel R-KILL-1 telt als één clue. */
function stepClues(puzzle: Puzzle): StepClue[] {
  const indexOf = (name: string): number => puzzle.persons.findIndex((person) => person.name === name);
  /** De persoon die de clue zelf noemt, als hij er een noemt. */
  const mentioned = (clue: Clue): number[] => (namesPerson(clue) ? [indexOf(clue.person)] : []);
  const clues: StepClue[] = [];
  puzzle.persons.forEach((person, owner) => {
    for (const clue of person.clues) {
      clues.push({
        // Een clue van een verdachte noemt de verdachte zelf; de moordregel is de clue van het
        // slachtoffer (R-CLUE-0) en noemt het slachtoffer.
        named: [owner, ...mentioned(clue)],
        readsEveryRoom: CLUE_STEP_TRAITS[clue.type].readsEveryRoom,
        isTrueIn:
          clue.type === "R-KILL-1"
            ? (placement) => holdsKillRule(puzzle, placement)
            : (placement) => holds(clue, person.name, puzzle, placement),
      });
    }
  });
  for (const clue of puzzle.globalClues) {
    clues.push({
      // Een globale clue staat bij niemand.
      named: mentioned(clue),
      readsEveryRoom: CLUE_STEP_TRAITS[clue.type].readsEveryRoom,
      isTrueIn: (placement) => holdsGlobal(clue, puzzle, placement),
    });
  }
  return clues;
}

/** Elke keuze van precies `size` van de `items`, in de volgorde van de lijst. */
function combinations<T>(items: T[], size: number): T[][] {
  if (size === 0) {
    return [[]];
  }
  return items.flatMap((item, index) => combinations(items.slice(index + 1), size - 1).map((rest) => [item, ...rest]));
}

/**
 * De denkstappen met een rij of kolom (§6.2), één keer voor elke rij en elke kolom. Geeft
 * terug of er iets is weggestreept.
 */
function lineSteps(candidates: Cell[][], size: number): boolean {
  let struck = false;
  for (let line = 0; line < size; line++) {
    struck = lineStep(candidates, 0, line) || struck;
    struck = lineStep(candidates, 1, line) || struck;
  }
  return struck;
}

/**
 * §6.2, denkstap met een rij of kolom: "in deze rij (kolom) staat precies één persoon",
 * toegepast op rij (`axis` 0) of kolom (`axis` 1) nummer `line`. Hij gebruikt één rij of
 * kolom tegelijk en combineert er nooit twee.
 *
 * "Alle mogelijke cellen in de rij" is ook waar voor een persoon zonder mogelijke cellen:
 * dan valt elke rij af voor alle anderen. Alleen zo hangt de uitkomst niet af van de
 * volgorde (§6.2), want een denkstap moet geldig blijven als er later meer is weggestreept.
 */
function lineStep(candidates: Cell[][], axis: 0 | 1, line: number): boolean {
  const inLine = (cell: Cell): boolean => cell[axis] === line;
  const kept = candidates.map((cells, person) => {
    const others = candidates.filter((_, other) => other !== person);
    // "Kan geen ander dan Anna nog in rij r staan, dan vallen Anna's mogelijke cellen buiten rij r weg."
    const onlyThisPerson = others.every((otherCells) => !otherCells.some(inLine));
    // "Liggen alle mogelijke cellen van een persoon in rij r, dan valt rij r af voor alle anderen."
    const takenByOther = others.some((otherCells) => otherCells.every(inLine));
    return cells.filter((cell) => (inLine(cell) ? !takenByOther : !onlyThisPerson));
  });
  return replaceCandidates(candidates, kept);
}

/** Zet `kept` in de plaats van `candidates`; geeft terug of er daarbij een cel is weggevallen. */
function replaceCandidates(candidates: Cell[][], kept: Cell[][]): boolean {
  let struck = false;
  kept.forEach((cells, person) => {
    if (cells.length < (candidates[person]?.length ?? 0)) {
      candidates[person] = cells;
      struck = true;
    }
  });
  return struck;
}

/** Eén keuze voor een persoon in de zoektocht van een denkstap met clues. */
interface Option {
  /** De cel waarop de persoon in de plaatsing staat. */
  cell: Cell;
  /** De mogelijke cellen die steun hebben zodra een plaatsing met deze keuze aan de clues voldoet. */
  covers: Cell[];
}

/** Een persoon wiens cel de gekozen clues lezen, met zijn keuzes. */
interface Variable {
  person: number;
  name: string;
  /** Is de persoon genoemd door een gekozen clue? Dan geldt R-PLACE tussen hem en de andere genoemden. */
  named: boolean;
  options: Option[];
  /** De gekozen clues die te beoordelen zijn zodra deze persoon en alle eerdere een cel hebben. */
  checks: StepClue[];
}

/**
 * §6.2, denkstap met de clues `chosen`: een cel valt weg voor een persoon als er geen
 * plaatsing bestaat die aan de gekozen clues voldoet met die persoon in die cel. Een
 * plaatsing zet elke persoon op een mogelijke cel van zichzelf; R-PLACE (andere rij en
 * andere kolom, dus ook een andere cel) geldt alleen tussen de genoemde personen van de
 * gekozen clues. Geeft terug of er iets is weggestreept.
 *
 * Een letterlijke uitvoering loopt alle plaatsingen langs: op 6×6 tot 30⁶ per keuze van
 * clues. Deze functie zoekt per cel alleen of er een plaatsing bestaat. Vier versnellingen,
 * die de uitkomst niet veranderen:
 *
 * 1. Niet gelezen personen. Een persoon die geen gekozen clue noemt en wiens cel geen
 *    gekozen clue leest, staat in elke plaatsing vrij: R-PLACE geldt niet voor hem en geen
 *    clue hangt van zijn cel af. Bestaat er één plaatsing van de anderen die voldoet, dan
 *    heeft elke cel van hem steun; bestaat die niet, dan geen enkele. Hij doet dus niet mee
 *    in de zoektocht.
 * 2. Niet genoemd maar wel gelezen. De predicaten die de cel lezen van een persoon die ze
 *    niet noemen (`readsEveryRoom` in `CLUE_STEP_TRAITS`: C-ALONE, C-ALONE-WITH,
 *    C-WITH-GENDER, de globale clues en R-KILL-1), kijken alleen in welke kamer hij staat, en
 *    R-PLACE geldt niet voor hem. Twee plaatsingen die alleen verschillen in zijn cel binnen
 *    dezelfde kamer, voldoen dus allebei of geen van beide. Eén cel per kamer is genoeg, en
 *    de steun geldt voor al zijn cellen in die kamer.
 * 3. Vroeg beoordelen. Een clue wordt beoordeeld zodra alle personen staan wier cel zijn
 *    predicaat leest; wat daarna wordt geplaatst, verandert zijn waarde niet. Is hij onwaar,
 *    dan voldoet geen plaatsing die zo begint.
 * 4. Stoppen bij steun. Eén plaatsing die voldoet, steunt de cel van iedere persoon die erin
 *    staat. Voor een cel met steun wordt niet verder gezocht.
 */
function clueStep(puzzle: Puzzle, candidates: Cell[][], chosen: StepClue[]): boolean {
  /*
   * De plaatsing waarin gezocht wordt. Elke persoon heeft er vanaf het begin een eigen
   * sleutel in (Object.fromEntries: ook een naam als "__proto__" wordt een eigen sleutel);
   * de zoektocht overschrijft de cel van wie meedoet. De cel van een persoon die niet
   * meedoet, leest geen gekozen clue (1).
   */
  const start: Array<[name: string, cell: Cell]> = [];
  puzzle.persons.forEach((person, index) => {
    const first = candidates[index]?.[0];
    if (first !== undefined) {
      start.push([person.name, first]);
    }
  });
  // Heeft een persoon geen mogelijke cel, dan bestaat er geen plaatsing: alles valt weg.
  if (start.length < puzzle.persons.length) {
    return replaceCandidates(
      candidates,
      candidates.map(() => []),
    );
  }
  const placement: Solution = { formatVersion: FORMAT_VERSION, placements: Object.fromEntries(start) };

  const named = new Set(chosen.flatMap((clue) => clue.named));
  const readsEveryRoom = chosen.some((clue) => clue.readsEveryRoom);
  const variables: Variable[] = [];
  // De genoemde personen eerst, zodat een clue over alleen hen vroeg te beoordelen is (3).
  puzzle.persons.forEach((person, index) => {
    if (named.has(index)) {
      const options = (candidates[index] ?? []).map((cell): Option => ({ cell, covers: [cell] }));
      variables.push({ person: index, name: person.name, named: true, options, checks: [] });
    }
  });
  if (readsEveryRoom) {
    puzzle.persons.forEach((person, index) => {
      if (!named.has(index)) {
        // Eén keuze per kamer (2): de eerste cel in die kamer staat voor al zijn cellen daar.
        const byRoom = new Map<string | undefined, Option>();
        for (const cell of candidates[index] ?? []) {
          const room = roomAt(puzzle, cell);
          const option = byRoom.get(room);
          if (option === undefined) {
            byRoom.set(room, { cell, covers: [cell] });
          } else {
            option.covers.push(cell);
          }
        }
        variables.push({ person: index, name: person.name, named: false, options: [...byRoom.values()], checks: [] });
      }
    });
  }
  for (const clue of chosen) {
    // De laatste persoon wiens cel het predicaat leest (3): iedereen, of alleen de genoemden.
    const reads = variables.map((variable) => clue.readsEveryRoom || clue.named.includes(variable.person));
    variables[reads.lastIndexOf(true)]?.checks.push(clue);
  }

  const usedRows = new Set<number>();
  const usedCols = new Set<number>();
  const picked: Option[] = [];

  /**
   * Bestaat er een plaatsing die aan de gekozen clues voldoet, met de personen vóór `depth`
   * zoals ze al staan en met de persoon op `fixedDepth` op `fixedOption`? Zo ja, dan staat
   * ze daarna in `picked`.
   */
  const search = (depth: number, fixedDepth: number, fixedOption: Option): boolean => {
    const variable = variables[depth];
    if (variable === undefined) {
      return true;
    }
    for (const option of depth === fixedDepth ? [fixedOption] : variable.options) {
      const [r, c] = option.cell;
      // R-PLACE alleen tussen de genoemde personen: een andere rij en een andere kolom.
      if (variable.named && (usedRows.has(r) || usedCols.has(c))) {
        continue;
      }
      placement.placements[variable.name] = option.cell;
      picked[depth] = option;
      if (variable.named) {
        usedRows.add(r);
        usedCols.add(c);
      }
      const found =
        variable.checks.every((clue) => clue.isTrueIn(placement)) && search(depth + 1, fixedDepth, fixedOption);
      if (variable.named) {
        usedRows.delete(r);
        usedCols.delete(c);
      }
      if (found) {
        return true;
      }
    }
    return false;
  };

  // De keuzes waarvoor een plaatsing is gevonden (4).
  const supported = new Set<Option>();
  variables.forEach((variable, depth) => {
    for (const option of variable.options) {
      if (!supported.has(option) && search(0, depth, option)) {
        for (const pick of picked) {
          supported.add(pick);
        }
      }
    }
  });

  const kept = candidates.map((cells) => (supported.size > 0 ? cells : []));
  for (const variable of variables) {
    kept[variable.person] = variable.options.filter((option) => supported.has(option)).flatMap((option) => option.covers);
  }
  return replaceCandidates(candidates, kept.map(sortCells));
}

/** De cellen op rij en daarna kolom. */
function sortCells(cells: Cell[]): Cell[] {
  return [...cells].sort(([r1, c1], [r2, c2]) => r1 - r2 || c1 - c2);
}

/**
 * §6.2, opgelost: elke persoon heeft precies één mogelijke cel, en die plaatsing voldoet aan
 * R-PLACE, R-KILL en alle clues. Anders `undefined`.
 */
function solutionOf(puzzle: Puzzle, candidates: Cell[][]): Solution | undefined {
  const placed: Array<[name: string, cell: Cell]> = [];
  puzzle.persons.forEach((person, index) => {
    const [cell, ...rest] = candidates[index] ?? [];
    if (cell !== undefined && rest.length === 0) {
      placed.push([person.name, [cell[0], cell[1]]]);
    }
  });
  if (placed.length < puzzle.persons.length) {
    return undefined;
  }
  // Object.fromEntries: ook een naam als "__proto__" wordt een eigen sleutel.
  const solution: Solution = { formatVersion: FORMAT_VERSION, placements: Object.fromEntries(placed) };
  // validateSolution controleert R-PLACE; failingClues de clues, met de moordregel als clue van het slachtoffer.
  const holdsEverything = validateSolution(puzzle, solution).length === 0 && failingClues(puzzle, solution).length === 0;
  return holdsEverything ? solution : undefined;
}
