import type { Cell, Puzzle } from "../model/puzzle.js";
import type { Solution } from "../model/solution.js";
import { puzzleFromMap, suspect, victim } from "./small-puzzles-fixture.js";

/*
 * Handgemaakte puzzels voor de tests van de denkstappen (spec §6.2, S-4). Alleen voor tests.
 * Bij elke puzzel staat met de hand uitgewerkt welke cellen de denkstappen overlaten; de
 * tests in deduce.test.ts leggen die uitkomst vast.
 *
 * In de redeneringen betekent "stap met één clue" een denkstap met clues waarin R-PLACE
 * alleen geldt tussen de genoemde personen van die clue, en "rijstap" of "kolomstap" een
 * denkstap met één rij of kolom.
 */

/** Alle cellen van de rijen `rows` en de kolommen `cols`, op rij en daarna kolom. */
export function block(rows: number[], cols: number[]): Cell[] {
  return rows.flatMap((r) => cols.map((c): Cell => [r, c]));
}

/**
 * Een 3×3-puzzel met een piano op [1,1] en per verdachte alleen een C-ROOM-clue. Personen:
 * Anna (v), Bas (m), Iris (v, slachtoffer).
 *
 *        c0 c1 c2
 *   r0    K  K  B
 *   r1    K  K* B        * = piano (blokkerend, R-OBJ-1)
 *   r2    H  H  H
 *
 * Clues: Bas "was in de keuken", Anna "was in de hal".
 *
 * Met de hand, met k = 1:
 * - Bas staat in de keuken: [0,0], [0,1] of [1,0]. Anna staat in de hal, dus in rij 2; rij 2
 *   valt af voor Bas en Iris (rijstap).
 * - De moordregel: in de bar kan niemand bij Iris staan, dus Iris staat in de keuken.
 * - Kolomstap met kolom 2: alleen Anna heeft daar nog een cel, dus Anna staat op [2,2].
 * Bas en Iris houden elk [0,0], [0,1] en [1,0].
 */
export function pianoPuzzle(): Puzzle {
  return puzzleFromMap(
    ["KKB", "KKB", "HHH"],
    [
      suspect("Anna", "v", [{ type: "C-ROOM", room: "hal" }]),
      victim("Iris", "v"),
      suspect("Bas", "m", [{ type: "C-ROOM", room: "keuken" }]),
    ],
    [],
    [{ type: "piano", cells: [[1, 1]] }],
  );
}

/** De mogelijke cellen van `pianoPuzzle` na de denkstappen met k = 1, per persoonsnaam. */
export const PIANO_CANDIDATES_K1: Record<string, Cell[]> = {
  Anna: [[2, 2]],
  Bas: [
    [0, 0],
    [0, 1],
    [1, 0],
  ],
  Iris: [
    [0, 0],
    [0, 1],
    [1, 0],
  ],
};

/*
 * De vier kwadranten (4×4), zoals in small-puzzles-fixture.ts:
 *
 *        c0 c1 c2 c3
 *   r0    K  K  B  B
 *   r1    K  K  B  B
 *   r2    H  H  G  G
 *   r3    H  H  G  G
 */
const QUADRANTS = ["KKBB", "KKBB", "HHGG", "HHGG"];

/**
 * De moordregel als één clue (het voorbeeld met k = 1 uit §6.2). Personen: Anna (v), Bas (m),
 * Daan (m), Iris (v, slachtoffer), op de vier kwadranten.
 *
 * Clues: Anna "stond precies twee rijen onder Iris"; Daan "stond precies twee kolommen rechts
 * van Iris"; Bas "was niet in de hal".
 *
 * Met de hand, met k = 1:
 * - De clue van Anna: Iris staat in rij 0 of 1, Anna in rij 2 of 3.
 * - De clue van Daan: Iris staat in kolom 0 of 1, Daan in kolom 2 of 3.
 * - Iris kan dus alleen nog in de keuken staan. Anna (rij 2 en 3) en Daan (kolom 2 en 3)
 *   hebben geen cel in de keuken; Bas wel, en daarnaast in de bar en de garage.
 * - De moordregel alleen: bij Iris in de keuken staat precies één ander. Dat kan alleen Bas
 *   zijn, dus de cellen van Bas buiten de keuken vallen weg.
 * Geen rij of kolom is daarna nog van één persoon, en geen clue streept nog iets weg.
 */
export function killStepPuzzle(): Puzzle {
  return puzzleFromMap(QUADRANTS, [
    suspect("Anna", "v", [{ type: "C-OFFSET", direction: "onder", person: "Iris", k: 2 }]),
    suspect("Bas", "m", [{ type: "C-ROOM", room: "hal", negated: true }]),
    suspect("Daan", "m", [{ type: "C-OFFSET", direction: "rechts", person: "Iris", k: 2 }]),
    victim("Iris", "v"),
  ]);
}

/** De mogelijke cellen van `killStepPuzzle` na de denkstappen met k = 1, per persoonsnaam. */
export const KILL_STEP_CANDIDATES: Record<string, Cell[]> = {
  Anna: block([2, 3], [0, 1, 2, 3]),
  Bas: block([0, 1], [0, 1]),
  Daan: block([0, 1, 2, 3], [2, 3]),
  Iris: block([0, 1], [0, 1]),
};

/**
 * Een globale clue als één denkstap: op de vier kwadranten staan Anna in rij 0, Bas in rij 1
 * en Daan in rij 2 (elk een eigen C-ROW-clue), en globaal "niemand was in de garage".
 *
 * Met de hand, met k = 1: de garage is [2,2], [2,3], [3,2] en [3,3]. De globale clue streept
 * die cellen bij iedereen weg. Anna, Bas en Daan staan elk in één rij, dus de rijen 0, 1 en 2
 * vallen af voor Iris (rijstappen): Iris houdt [3,0] en [3,1], Daan [2,0] en [2,1].
 */
export function emptyGaragePuzzle(): Puzzle {
  return puzzleFromMap(
    QUADRANTS,
    [
      suspect("Bas", "m", [{ type: "C-ROW", k: 1 }]),
      victim("Iris", "v"),
      suspect("Anna", "v", [{ type: "C-ROW", k: 0 }]),
      suspect("Daan", "m", [{ type: "C-ROW", k: 2 }]),
    ],
    [{ type: "G-EMPTY-ROOM", room: "garage" }],
  );
}

/**
 * De twee soorten rij- en kolomstappen, op de vier kwadranten. Personen: Anna (v), Bas (m),
 * Daan (m), Iris (v, slachtoffer).
 *
 * Clues: Anna "stond in de vierde kolom"; Bas "stond onder Iris" en "stond niet in de onderste
 * rij"; Daan "stond niet in de onderste rij".
 *
 * Met de hand, met k = 1:
 * - Stappen met één clue: Anna staat in kolom 3. Bas en Daan staan niet in rij 3. Bas stond
 *   onder Iris: Bas niet in rij 0, Iris niet in rij 3 en ook niet in rij 2 (Bas staat hooguit
 *   in rij 2). Niemand staat daarmee in één rij: Bas in rij 1 of 2, Daan in rij 0, 1 of 2,
 *   Iris in rij 0 of 1.
 * - Rijstap met rij 3: alleen Anna heeft nog een cel in rij 3, dus haar cellen buiten rij 3
 *   vallen weg. Anna staat op [3,3]. Geen clue kan dat: de enige clue van Anna gaat over haar
 *   kolom, en in de moordregel leest niemand meer dan haar kamer (de bar of de garage, en
 *   beide blijven mogelijk).
 * - Kolomstap met kolom 3: alle cellen van Anna liggen in kolom 3, dus kolom 3 valt af voor
 *   Bas, Daan en Iris.
 * Daarna streept niets meer iets weg: de rijen 0, 1 en 2 en de kolommen 0, 1 en 2 zijn elk
 * nog van minstens twee personen.
 */
export function lineStepPuzzle(): Puzzle {
  return puzzleFromMap(QUADRANTS, [
    suspect("Anna", "v", [{ type: "C-COL", k: 3 }]),
    suspect("Bas", "m", [
      { type: "C-DIR", direction: "onder", person: "Iris" },
      { type: "C-ROW", k: 3, negated: true },
    ]),
    suspect("Daan", "m", [{ type: "C-ROW", k: 3, negated: true }]),
    victim("Iris", "v"),
  ]);
}

/** De mogelijke cellen van `lineStepPuzzle` na de denkstappen met k = 1, per persoonsnaam. */
export const LINE_STEP_CANDIDATES: Record<string, Cell[]> = {
  Anna: [[3, 3]],
  Bas: block([1, 2], [0, 1, 2]),
  Daan: block([0, 1, 2], [0, 1, 2]),
  Iris: block([0, 1], [0, 1, 2]),
};

/**
 * Twee rijen combineren voor een derde persoon is geen denkstap met k = 2 (besluit V37). Een
 * 5×5-puzzel met personen Anna (v), Bas (m), Cees (m), Daan (m) en Iris (v, slachtoffer).
 *
 *        c0 c1 c2 c3 c4
 *   r0    K  K  Ks K  K        s = stoel (bezetbaar)
 *   r1    K  K  Ks K  K
 *   r2    B  B  Hs H  H
 *   r3    B  B  H  H  H
 *   r4    B  B  H  H  H
 *
 * Clues: Anna "was in de keuken"; Bas "was in de keuken"; Cees "zat op een stoel"; Daan "was
 * niet in de keuken".
 *
 * Met de hand:
 * - Stappen met één clue: Anna en Bas staan elk in rij 0 of 1, Cees op [0,2], [1,2] of [2,2],
 *   Daan in rij 2, 3 of 4. De moordregel: Anna en Bas staan allebei in de keuken, dus Iris
 *   niet (dan stonden er drie); Iris staat in rij 2, 3 of 4.
 * - Kolomstap met kolom 2: alle cellen van Cees liggen erin, dus kolom 2 valt af voor de rest.
 * - Geen rij is van één persoon: rij 0 en 1 zijn van Anna, Bas en Cees, rij 2 van Cees, Daan
 *   en Iris, rij 3 en 4 van Daan en Iris.
 * - Met k = 2 blijft Cees op [0,2] en [1,2] mogelijk. Geen clue noemt Cees samen met Anna of
 *   Bas, dus in geen stap met twee clues geldt R-PLACE tussen Cees en allebei: naast Cees in
 *   rij 0 past Anna in rij 1 (clues van Anna en Cees), en Bas telt dan niet mee. De moordregel
 *   legt Daan en Iris niet op een rij vast: zij kunnen samen in de bar of samen in de hal
 *   staan, in elk tweetal van de rijen 2, 3 en 4.
 * - Met k = 3 noemen de clues van Anna, Bas en Cees hen alle drie: Anna en Bas vullen samen
 *   rij 0 en 1, dus Cees staat op [2,2]. Daarna valt rij 2 af voor Daan en Iris (rijstap).
 *   Cees staat nu in de hal. De moordregel: met Daan ook in de hal stond Iris daar met z'n
 *   drieën, of alleen in de bar. Daan staat dus in de bar; Iris kan in de bar (bij Daan) of in
 *   de hal (bij Cees) staan.
 */
export function twoRowsPuzzle(): Puzzle {
  return puzzleFromMap(
    ["KKKKK", "KKKKK", "BBHHH", "BBHHH", "BBHHH"],
    [
      suspect("Anna", "v", [{ type: "C-ROOM", room: "keuken" }]),
      suspect("Bas", "m", [{ type: "C-ROOM", room: "keuken" }]),
      suspect("Cees", "m", [{ type: "C-ON", object: "chair" }]),
      suspect("Daan", "m", [{ type: "C-ROOM", room: "keuken", negated: true }]),
      victim("Iris", "v"),
    ],
    [],
    [
      { type: "chair", cells: [[0, 2]] },
      { type: "chair", cells: [[1, 2]] },
      { type: "chair", cells: [[2, 2]] },
    ],
  );
}

/**
 * Precies twee clues tegelijk: een 3×3-puzzel met één oplossing, moordenaar Bas.
 *
 *        c0 c1 c2
 *   r0    K  K  B
 *   r1    K  K  B
 *   r2    H  H  B
 *
 * Clues: Bas "bovenste rij" en "eerste kolom"; Anna "was alleen".
 *
 * Met de hand, met k = 1:
 * - Bas staat op [0,0] (twee stappen met één clue). Rij 0 en kolom 0 vallen af voor Anna en
 *   Iris (rij- en kolomstap): beiden houden [1,1], [1,2], [2,1] en [2,2].
 * - "Anna was alleen": Bas staat in de keuken, dus Anna niet. [1,1] valt af voor Anna.
 * - De moordregel alleen streept niets weg bij Iris. In de keuken staat zij met Bas; in de bar
 *   of de hal kan Anna bij haar staan, want R-PLACE geldt in die stap niet tussen Iris en
 *   Anna, en dat Anna alleen was, is een andere clue.
 * Met k = 1 blijft het dus steken: Anna heeft drie cellen, Iris vier.
 *
 * Met k = 2, de moordregel en "Anna was alleen" samen: Anna staat niet bij Iris, dus de ene
 * ander bij Iris is Bas. Iris staat in de keuken, op [1,1]. Tussen Anna en Iris geldt nu
 * R-PLACE: Anna niet in rij 1 of kolom 1 en niet in de keuken, dus op [2,2].
 */
export function twoCluesPuzzle(): Puzzle {
  return puzzleFromMap(
    ["KKB", "KKB", "HHB"],
    [
      suspect("Anna", "v", [{ type: "C-ALONE" }]),
      victim("Iris", "v"),
      suspect("Bas", "m", [
        { type: "C-ROW", k: 0 },
        { type: "C-COL", k: 0 },
      ]),
    ],
  );
}

/** De mogelijke cellen van `twoCluesPuzzle` na de denkstappen met k = 1, per persoonsnaam. */
export const TWO_CLUES_CANDIDATES_K1: Record<string, Cell[]> = {
  Anna: [
    [1, 2],
    [2, 1],
    [2, 2],
  ],
  Bas: [[0, 0]],
  Iris: block([1, 2], [1, 2]),
};

/** De enige oplossing van `twoCluesPuzzle`; de moordenaar is Bas. */
export const TWO_CLUES_SOLUTION: Solution = {
  formatVersion: 1,
  placements: { Anna: [2, 2], Iris: [1, 1], Bas: [0, 0] },
};

/**
 * Precies drie clues tegelijk: een 3×3-puzzel met één oplossing, moordenaar Bas. De puzzel
 * heeft drie clues en drie personen, dus een denkstap met k = 3 ziet de hele puzzel.
 *
 *        c0 c1 c2
 *   r0    K  K  B
 *   r1    K  H  B
 *   r2    H  H  B
 *
 * Clues: Bas "bovenste rij"; Anna "was alleen".
 *
 * De oplossing, met de hand: Anna was alleen, dus de ene ander bij Iris is Bas. Bas staat in
 * rij 0. Op [0,0] is de enige andere cel van de keuken buiten rij 0 [1,0], in zijn eigen
 * kolom. Op [0,2] liggen de andere cellen van de bar in zijn eigen kolom. Dus Bas [0,1], Iris
 * [1,0], en voor Anna blijft [2,2]: alleen in de bar.
 *
 * Met de hand, met k = 2:
 * - Bas staat in rij 0; rij 0 valt af voor Anna en Iris (rijstap).
 * - De moordregel en "Anna was alleen": de ene ander bij Iris is Bas, dus Iris staat in de
 *   keuken of de bar: [1,0], [1,2] of [2,2]. Tussen Bas en Iris geldt in deze stap geen
 *   R-PLACE, dus Bas op [0,2] steunt Iris op [1,2] en [2,2]. Anna op [1,2] valt af: Bas staat
 *   dan in de keuken, Iris dus op [1,0], in de rij van Anna.
 * - De moordregel en de clue van Bas: nu geldt R-PLACE tussen Bas en Iris, maar niet dat Anna
 *   alleen was. Iris in de bar kan met Anna op [2,2] bij haar.
 * - De clues van Anna en Bas samen zeggen niets over Iris.
 * Elke stap met twee clues mist dus de derde: met k = 2 blijft het steken.
 */
export function threeCluesPuzzle(): Puzzle {
  return puzzleFromMap(
    ["KKB", "KHB", "HHB"],
    [
      suspect("Anna", "v", [{ type: "C-ALONE" }]),
      victim("Iris", "v"),
      suspect("Bas", "m", [{ type: "C-ROW", k: 0 }]),
    ],
  );
}

/** De mogelijke cellen van `threeCluesPuzzle` na de denkstappen met k = 2, per persoonsnaam. */
export const THREE_CLUES_CANDIDATES_K2: Record<string, Cell[]> = {
  Anna: [
    [1, 0],
    [1, 1],
    [2, 0],
    [2, 1],
    [2, 2],
  ],
  Bas: block([0], [0, 1, 2]),
  Iris: [
    [1, 0],
    [1, 2],
    [2, 2],
  ],
};

/** De enige oplossing van `threeCluesPuzzle`; de moordenaar is Bas. */
export const THREE_CLUES_SOLUTION: Solution = {
  formatVersion: 1,
  placements: { Anna: [2, 2], Iris: [1, 0], Bas: [0, 1] },
};

/**
 * Precies vier clues tegelijk: een 4×4-puzzel op de vier kwadranten met één oplossing,
 * moordenaar Bas. Personen: Anna (v), Bas (m), Daan (m), Iris (v, slachtoffer).
 *
 * Clues: Anna "stond precies één rij onder Bas" en "stond precies één kolom rechts van Iris";
 * Bas "was niet alleen met Anna"; Daan "stond niet in de bovenste rij".
 *
 * De oplossing, met de hand. Anna staat onder Bas en Daan niet in rij 0, dus in rij 0 staat Bas
 * of Iris.
 * - Bas in rij 0: Anna staat in rij 1, dus Iris staat met Daan in de onderste helft, in één
 *   kamer (R-KILL-1). In de hal staat Iris in kolom 0 met Daan in kolom 1, de kolom van Anna; of
 *   Iris in kolom 1, dan Anna in kolom 2 en Bas in kolom 3: Bas is alleen met Anna in de bar. In
 *   de garage is de kolom rechts van Iris die van Daan, of er is er geen.
 * - Iris in rij 0, Bas en Anna in de rijen 2 en 3, Daan in rij 1: Daan staat dan bij Iris. Op
 *   dezelfde manier blijft alleen over: Iris in kolom 1, Daan in 0, Anna in 2 en Bas in 3, en dan
 *   is Bas alleen met Anna in de garage.
 * - Iris in rij 0, Bas in rij 1, Anna in rij 2, Daan in rij 3: Bas staat bij Iris. Alleen Iris in
 *   kolom 1, Bas in 0 en Anna in 2 kan, en Daan in kolom 3: Bas is dan niet alleen met Anna.
 *
 * Met k = 3 blijft het steken: er is een stap nodig met allebei de clues van Anna, die van Daan
 * en de moordregel samen. Pas dan staan alle vier de personen in verschillende rijen en kolommen.
 */
export function fourCluesPuzzle(): Puzzle {
  return puzzleFromMap(QUADRANTS, [
    suspect("Anna", "v", [
      { type: "C-OFFSET", direction: "onder", person: "Bas", k: 1 },
      { type: "C-OFFSET", direction: "rechts", person: "Iris", k: 1 },
    ]),
    suspect("Bas", "m", [{ type: "C-ALONE-WITH", person: "Anna", negated: true }]),
    suspect("Daan", "m", [{ type: "C-ROW", k: 0, negated: true }]),
    victim("Iris", "v"),
  ]);
}

/** De enige oplossing van `fourCluesPuzzle`; de moordenaar is Bas. */
export const FOUR_CLUES_SOLUTION: Solution = {
  formatVersion: 1,
  placements: { Anna: [2, 2], Bas: [1, 0], Daan: [3, 3], Iris: [0, 1] },
};

/**
 * Precies twee oplossingen: `twoCluesPuzzle` zonder "Bas stond in de eerste kolom".
 *
 * Met de hand: Anna was alleen, dus de ene ander bij Iris is Bas, in rij 0. Bas [0,0] met Iris
 * [1,1] (de keuken) en Bas [0,1] met Iris [1,0] (de keuken); Bas [0,2] kan niet, want de
 * andere cellen van de bar liggen in zijn kolom. Anna staat beide keren op [2,2].
 */
export function twoSolutionsPuzzle(): Puzzle {
  return puzzleFromMap(
    ["KKB", "KKB", "HHB"],
    [
      suspect("Anna", "v", [{ type: "C-ALONE" }]),
      victim("Iris", "v"),
      suspect("Bas", "m", [{ type: "C-ROW", k: 0 }]),
    ],
  );
}

/**
 * Een drukke 6×6-puzzel voor de snelheid van de denkstappen: zonder objecten, met zes kamers
 * en vijftien clues die allemaal over andere personen of over kamers gaan, plus de moordregel.
 *
 *        c0 c1 c2 c3 c4 c5
 *   r0    K  K  K  B  B  B
 *   r1    K  K  K  B  B  B
 *   r2    H  H  S  S  W  W
 *   r3    H  H  S  S  W  W
 *   r4    G  G  G  G  W  W
 *   r5    G  G  G  G  W  W
 *
 * Elke clue is waar in `BUSY_SOLUTION`: Anna [0,1] alleen in de keuken, Bas [1,4] alleen in de
 * bar, Daan [2,3] en Iris [3,2] samen in de serre, Emma [4,5] alleen in de werkkamer en Tim
 * [5,0] alleen in de garage. De moordenaar is Daan.
 */
export function busyPuzzle(): Puzzle {
  return puzzleFromMap(
    ["KKKBBB", "KKKBBB", "HHSSWW", "HHSSWW", "GGGGWW", "GGGGWW"],
    [
      suspect("Anna", "v", [
        { type: "C-ALONE" },
        { type: "C-DIR", direction: "boven", person: "Bas" },
        { type: "C-OFFSET", direction: "rechts", person: "Tim", k: 1 },
      ]),
      suspect("Bas", "m", [
        { type: "C-OFFSET", direction: "rechts", person: "Daan", k: 1 },
        { type: "C-WITH-GENDER", gender: "v", negated: true },
      ]),
      suspect("Daan", "m", [
        { type: "C-DIR", direction: "boven", person: "Iris" },
        { type: "C-WITH-GENDER", gender: "v" },
      ]),
      victim("Iris", "v"),
      suspect("Emma", "v", [
        { type: "C-ALONE-WITH", person: "Tim", negated: true },
        { type: "C-DIR", direction: "onder", person: "Daan" },
        { type: "C-OFFSET", direction: "rechts", person: "Bas", k: 1 },
      ]),
      suspect("Tim", "m", [
        { type: "C-WITH", person: "Emma", negated: true },
        { type: "C-OFFSET", direction: "onder", person: "Iris", k: 2 },
        { type: "C-ALONE" },
      ]),
    ],
    [
      { type: "G-COUNT-ROOM", room: "serre", k: 2 },
      { type: "G-COUNT-ROOM", room: "keuken", k: 1 },
    ],
  );
}

/** Een plaatsing waarin elke clue van `busyPuzzle` waar is. */
export const BUSY_SOLUTION: Solution = {
  formatVersion: 1,
  placements: { Anna: [0, 1], Bas: [1, 4], Daan: [2, 3], Iris: [3, 2], Emma: [4, 5], Tim: [5, 0] },
};

/**
 * Dezelfde puzzel met de personen, de clues per persoon en de globale clues in omgekeerde
 * volgorde. De puzzel zelf verandert niet.
 */
export function reordered(puzzle: Puzzle): Puzzle {
  const copy = structuredClone(puzzle);
  copy.persons.reverse();
  for (const person of copy.persons) {
    person.clues.reverse();
  }
  copy.globalClues.reverse();
  return copy;
}
