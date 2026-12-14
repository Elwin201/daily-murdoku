import { test } from "node:test";
import assert from "node:assert/strict";
import { readFixture } from "./fixture-loader.js";
import type { ValidationError } from "./format.js";
import { parsePuzzle, serializePuzzle } from "./puzzle.js";
import { validatePuzzle } from "./validate-puzzle.js";

/*
 * Aanvullende randgevallen voor story 1b (clues in het formaat), afgeleid uit de spec en de
 * story en niet uit de implementatie. Ze vullen validate-clues.test.ts aan.
 *
 * Alle verwachte waarden staan hier hardgecodeerd, uit de spec: de objectcatalogus (R-OBJ-CAT),
 * de maxima van G-COUNT-ROOM per N (R-CLUE-8, besluit V22) en het R-CLUE-9-orakel.
 * Elke puzzel gaat via JSON-tekst en `parsePuzzle`, zodat het inlezen een slechte clue niet
 * ongemerkt kan weggooien of herstellen.
 *
 * Basis 1: valid-6x6.puzzle.json
 *   persons[0] Anna v slachtoffer, [1] Bas m, [2] Carla v, [3] Daan m, [4] Eva v, [5] Finn m.
 *   Kamers: keuken, bar, salon. Elke verdachte heeft één geldige C-clue.
 */

const ANNA = 0;
const BAS = 1;
const CARLA = 2;
const SUSPECTS = [1, 2, 3, 4, 5];

type Pair = readonly [rule: string, requirement: string];

const WF = "V-CLUE-WELLFORMED";
const PP = "V-CLUE-PER-PERSON";
const NR = "V-CLUE-NO-REVEAL";

function fixture(): any {
  const result = parsePuzzle(readFixture("valid-6x6.puzzle.json"));
  assert.ok(result.ok);
  return result.value;
}

/** Valideert via JSON-tekst en `parsePuzzle`. */
function run(puzzle: unknown): ValidationError[] {
  const parsed = parsePuzzle(JSON.stringify(puzzle));
  assert.ok(parsed.ok, `inlezen mislukt: ${JSON.stringify(parsed)}`);
  return validatePuzzle(parsed.value);
}

function pairs(errors: ValidationError[]): Pair[] {
  for (const error of errors) {
    assert.ok(error.message.length > 0);
  }
  return errors
    .map((error): Pair => [error.rule, error.requirement ?? "(geen)"])
    .sort((x, y) => x[0].localeCompare(y[0]) || x[1].localeCompare(y[1]));
}

function assertErrors(puzzle: unknown, expected: Pair[], label = ""): void {
  const sorted = [...expected].sort((x, y) => x[0].localeCompare(y[0]) || x[1].localeCompare(y[1]));
  assert.deepEqual(pairs(run(puzzle)), sorted, label);
}

/** De basis met `clue` erbij bij persoon `owner` (standaard Bas), of in globalClues. */
function withClue(clue: object, owner: number | "global" = BAS): any {
  const puzzle = fixture();
  if (owner === "global") {
    puzzle.globalClues.push(clue);
  } else {
    puzzle.persons[owner].clues.push(clue);
  }
  return puzzle;
}

/**
 * Een geldige N×N-puzzel met 2 kamers (rij 0 is "a", de rest "b"). `genders` geeft het
 * geslacht per persoon, `victim` de index van het slachtoffer. Elke verdachte heeft C-ALONE.
 */
function square(size: number, genders = "", victim = 0): any {
  return {
    formatVersion: 1,
    size,
    difficulty: "makkelijk",
    rooms: [
      { id: "a", name: "Atelier" },
      { id: "b", name: "Bibliotheek" },
    ],
    roomGrid: Array.from({ length: size }, (_, r) => Array.from({ length: size }, () => (r === 0 ? "a" : "b"))),
    objects: [],
    persons: Array.from({ length: size }, (_, index) => ({
      name: `Persoon ${index + 1}`,
      gender: genders[index] ?? (index % 2 === 0 ? "v" : "m"),
      role: index === victim ? "victim" : "suspect",
      clues: index === victim ? [{ type: "R-KILL-1" }] : [{ type: "C-ALONE" }],
    })),
    globalClues: [],
  };
}

const BLOCKING = ["table", "plant", "cactus", "cabinet", "bookshelf", "tv", "piano", "fireplace", "statue", "barrel", "desk"];
const OCCUPIABLE = ["chair", "armchair", "sofa", "stool", "bed", "rug", "puddle"];

/** Een geldige clue per C-type, gericht op Carla. Bij Bas, Daan, Eva en Finn geldig. */
const C_CLUES: Record<string, object> = {
  "C-ROOM": { type: "C-ROOM", room: "keuken" },
  "C-ON": { type: "C-ON", object: "chair" },
  "C-BESIDE": { type: "C-BESIDE", object: "plant" },
  "C-ROW": { type: "C-ROW", k: 1 },
  "C-COL": { type: "C-COL", k: 1 },
  "C-ROOM-CORNER": { type: "C-ROOM-CORNER" },
  "C-ALONE": { type: "C-ALONE" },
  "C-WITH": { type: "C-WITH", person: "Carla" },
  "C-ALONE-WITH": { type: "C-ALONE-WITH", person: "Carla" },
  "C-WITH-GENDER": { type: "C-WITH-GENDER", gender: "v" },
  "C-DIR": { type: "C-DIR", direction: "boven", person: "Carla" },
  "C-OFFSET": { type: "C-OFFSET", direction: "boven", person: "Carla", k: 1 },
};

const G_CLUES: Record<string, object> = {
  "G-COUNT-ROOM": { type: "G-COUNT-ROOM", room: "bar", k: 2 },
  "G-EMPTY-ROOM": { type: "G-EMPTY-ROOM", room: "bar" },
  "G-NO-EMPTY": { type: "G-NO-EMPTY" },
};

// ---------------------------------------------------------------------------
// R-CLUE-3, R-CLUE-6, R-OBJ-CAT: de catalogus vanuit de kant van de clues
// ---------------------------------------------------------------------------

for (const type of BLOCKING) {
  test(`R-CLUE-3: C-ON ${type} (blokkerend) is onvervulbaar, precies één fout`, () => {
    assertErrors(withClue({ type: "C-ON", object: type }), [["R-CLUE-3", WF]]);
    assertErrors(withClue({ type: "C-ON", object: type, negated: false }), [["R-CLUE-3", WF]]);
  });

  test(`R-CLUE-6: C-ON ${type} (blokkerend), ontkend, is altijd waar, precies één fout`, () => {
    assertErrors(withClue({ type: "C-ON", object: type, negated: true }), [["R-CLUE-6", WF]]);
  });

  test(`R-CLUE-3: C-BESIDE ${type} (blokkerend) is geldig, positief en ontkend`, () => {
    assertErrors(withClue({ type: "C-BESIDE", object: type }), []);
    assertErrors(withClue({ type: "C-BESIDE", object: type, negated: true }), []);
  });
}

for (const type of OCCUPIABLE) {
  test(`R-CLUE-3: C-ON ${type} (bezetbaar) is geldig, positief en ontkend`, () => {
    assertErrors(withClue({ type: "C-ON", object: type }), []);
    assertErrors(withClue({ type: "C-ON", object: type, negated: true }), []);
  });

  test(`R-CLUE-3: C-BESIDE ${type} (bezetbaar) is geldig, positief en ontkend`, () => {
    assertErrors(withClue({ type: "C-BESIDE", object: type }), []);
    assertErrors(withClue({ type: "C-BESIDE", object: type, negated: true }), []);
  });
}

test("R-CLUE-3: bijna-identifiers van objecttypen zijn onbekend, nooit R-CLUE-3 of R-CLUE-6", () => {
  const nearMisses = ["Chair", "CHAIR", "chairs", "stoel", "tafel", "bookcase", "cupboard", "", " chair", "table ", "kast"];
  for (const object of nearMisses) {
    for (const type of ["C-ON", "C-BESIDE"]) {
      for (const negated of [false, true]) {
        assertErrors(withClue({ type, object, negated }), [[WF, WF]], `${type} ${JSON.stringify(object)} negated=${negated}`);
      }
    }
  }
});

test("R-CLUE-3: de lijst van onvervulbare clues is gesloten: duplicaten en tegenstrijdigheden zijn structureel geldig", () => {
  const puzzle = fixture();
  puzzle.persons[BAS].clues.push(
    { type: "C-ROOM", room: "keuken" },
    { type: "C-ROOM", room: "keuken" },
    { type: "C-ROOM", room: "bar" },
    { type: "C-DIR", direction: "boven", person: "Carla" },
    { type: "C-DIR", direction: "onder", person: "Carla" },
    { type: "C-ROOM", room: "keuken", negated: true },
  );
  assertErrors(puzzle, []);
});

// ---------------------------------------------------------------------------
// V-CLUE-WELLFORMED: onbekende typen, kamers, personen, richtingen en geslachten
// ---------------------------------------------------------------------------

test("V-CLUE-WELLFORMED: typen met een andere schrijfwijze zijn onbekend, bij een verdachte en in globalClues", () => {
  for (const type of ["c-room", "C-Room", "", "G-NEAR", "R-KILL-2", "C-ROOM ", "C_ROOM"]) {
    assertErrors(withClue({ type }), [[WF, WF]], `verdachte, type ${JSON.stringify(type)}`);
    assertErrors(withClue({ type }, "global"), [[WF, WF]], `globaal, type ${JSON.stringify(type)}`);
  }
});

test("V-CLUE-WELLFORMED: C-ROOM en G-clues met een kamer-id die er alleen in andere hoofdletters of met witruimte is", () => {
  for (const room of ["KEUKEN", "Keuken", " keuken", "keuken ", ""]) {
    assertErrors(withClue({ type: "C-ROOM", room }), [[WF, WF]], `C-ROOM ${JSON.stringify(room)}`);
    assertErrors(withClue({ type: "C-ROOM", room, negated: true }), [[WF, WF]], `niet C-ROOM ${JSON.stringify(room)}`);
    assertErrors(withClue({ type: "G-EMPTY-ROOM", room }, "global"), [[WF, WF]], `G-EMPTY-ROOM ${JSON.stringify(room)}`);
  }
});

test("V-CLUE-WELLFORMED: C-ROOM naar elke gedeclareerde kamer, positief en ontkend, is geldig", () => {
  for (const room of ["keuken", "bar", "salon"]) {
    assertErrors(withClue({ type: "C-ROOM", room }), []);
    assertErrors(withClue({ type: "C-ROOM", room, negated: true }), []);
  }
});

test("V-CLUE-WELLFORMED: een persoon wordt hoofdlettergevoelig gevonden en alleen de naam telt", () => {
  const people = ["bas", " Bas", "Bas ", "BAS", "anna", "ANNA", ""];
  for (const person of people) {
    for (const negated of [false, true]) {
      for (const type of ["C-WITH", "C-ALONE-WITH"]) {
        // Bas verwijst naar een naam die niet bestaat; "anna" is dus niet het slachtoffer Anna.
        assertErrors(
          withClue({ type, person, negated }),
          [[WF, WF]],
          `${type} ${JSON.stringify(person)} negated=${negated}`,
        );
      }
      assertErrors(withClue({ type: "C-DIR", direction: "boven", person, negated }), [[WF, WF]], `C-DIR ${JSON.stringify(person)}`);
      assertErrors(
        withClue({ type: "C-OFFSET", direction: "boven", person, k: 1, negated }),
        [[WF, WF]],
        `C-OFFSET ${JSON.stringify(person)}`,
      );
    }
  }
});

test("V-CLUE-WELLFORMED: richtingen met een andere schrijfwijze zijn onbekend bij C-DIR en C-OFFSET", () => {
  for (const direction of ["Boven", "up", "", "boven ", "noord", "oost", "BENEDEN"]) {
    for (const negated of [false, true]) {
      assertErrors(withClue({ type: "C-DIR", direction, person: "Carla", negated }), [[WF, WF]], `C-DIR ${direction}`);
      assertErrors(
        withClue({ type: "C-OFFSET", direction, person: "Carla", k: 1, negated }),
        [[WF, WF]],
        `C-OFFSET ${direction}`,
      );
    }
  }
});

test("V-CLUE-WELLFORMED: alle vier de richtingen zijn geldig bij C-DIR en C-OFFSET, positief en ontkend", () => {
  for (const direction of ["boven", "onder", "links", "rechts"]) {
    for (const negated of [false, true]) {
      assertErrors(withClue({ type: "C-DIR", direction, person: "Carla", negated }), []);
      assertErrors(withClue({ type: "C-OFFSET", direction, person: "Carla", k: 2, negated }), []);
    }
  }
});

test("V-CLUE-WELLFORMED: een geslacht anders dan m of v is onbekend en krijgt geen R-CLUE-9 erbij", () => {
  for (const gender of ["x", "V", "M", "", "vrouw", "f"]) {
    for (const negated of [false, true]) {
      assertErrors(withClue({ type: "C-WITH-GENDER", gender, negated }), [[WF, WF]], `gender ${JSON.stringify(gender)}`);
    }
  }
});

test("V-CLUE-WELLFORMED: een onbekende kamer en een k buiten het bereik in één G-COUNT-ROOM geven twee fouten", () => {
  assertErrors(withClue({ type: "G-COUNT-ROOM", room: "garage", k: 5 }, "global"), [
    ["R-CLUE-8", WF],
    [WF, WF],
  ]);
});

test("V-CLUE-WELLFORMED: een kamer zonder cellen is een structuurfout, geen onbekende verwijzing", () => {
  const puzzle = withClue({ type: "C-ROOM", room: "leeg" });
  puzzle.rooms.push({ id: "leeg", name: "Leeg" });
  assertErrors(puzzle, [["R-ROOM-5", "V-STRUCT"]]);
});

test("V-CLUE-WELLFORMED: de ontkende vorm bestaat voor elk type behalve G-NO-EMPTY en R-KILL-1", () => {
  for (const [type, clue] of Object.entries(C_CLUES)) {
    assertErrors(withClue({ ...clue, negated: true }), [], `niet ${type}`);
  }
  for (const type of ["G-COUNT-ROOM", "G-EMPTY-ROOM"]) {
    assertErrors(withClue({ ...G_CLUES[type], negated: true }, "global"), [], `niet ${type}`);
  }
  assertErrors(withClue({ type: "G-NO-EMPTY", negated: true }, "global"), [[WF, WF]]);
  assertErrors(withClue({ type: "G-NO-EMPTY", negated: false }, "global"), []);
});

// ---------------------------------------------------------------------------
// R-CLUE-5: een clue over de eigen persoon
// ---------------------------------------------------------------------------

test("R-CLUE-5: elke clue met een persoon verwijst niet naar de eigen persoon, voor elke verdachte, richting en negatie", () => {
  for (const owner of SUSPECTS) {
    const name = fixture().persons[owner].name;
    for (const negated of [false, true]) {
      const clues: object[] = [
        { type: "C-WITH", person: name, negated },
        { type: "C-ALONE-WITH", person: name, negated },
        ...["boven", "onder", "links", "rechts"].flatMap((direction) => [
          { type: "C-DIR", direction, person: name, negated },
          { type: "C-OFFSET", direction, person: name, k: 1, negated },
        ]),
      ];
      for (const clue of clues) {
        assertErrors(withClue(clue, owner), [["R-CLUE-5", WF]], `${name}: ${JSON.stringify(clue)}`);
      }
    }
  }
});

test("R-CLUE-5: Bas en bas zijn twee personen, dus Bas die naar bas verwijst is geen verwijzing naar zichzelf", () => {
  const puzzle = fixture();
  puzzle.persons[3].name = "bas";
  puzzle.persons[BAS].clues.push({ type: "C-WITH", person: "bas" }, { type: "C-OFFSET", direction: "links", person: "bas", k: 3 });
  puzzle.persons[3].clues.push({ type: "C-ALONE-WITH", person: "Bas", negated: true }, { type: "C-DIR", direction: "boven", person: "Bas" });
  assertErrors(puzzle, []);
  // En een echte verwijzing naar zichzelf blijft een fout.
  puzzle.persons[BAS].clues.push({ type: "C-WITH", person: "Bas" });
  assertErrors(puzzle, [["R-CLUE-5", WF]]);
});

test("R-CLUE-5: een clue over zichzelf met een k buiten het bereik schendt R-CLUE-5 én R-CLUE-8 (elke regel meldt zichzelf)", () => {
  assertErrors(withClue({ type: "C-OFFSET", direction: "boven", person: "Bas", k: 0 }), [
    ["R-CLUE-5", WF],
    ["R-CLUE-8", WF],
  ]);
});

// ---------------------------------------------------------------------------
// R-CLUE-8: parameterbereik bij verschillende N, uitputtend
// ---------------------------------------------------------------------------

const SIZES = [2, 3, 4, 5, 6, 8];
/** R-CLUE-8, besluit V22: `max(2, N − 2)`, hardgecodeerd uit de spec. */
const MAX_COUNT: Record<number, number> = { 2: 2, 3: 2, 4: 2, 5: 3, 6: 4, 7: 5, 8: 6 };

test("R-CLUE-8: C-ROW en C-COL accepteren 0 ≤ k ≤ N − 1, ook ontkend, voor elke N", () => {
  for (const size of SIZES) {
    for (const type of ["C-ROW", "C-COL"]) {
      for (const negated of [false, true]) {
        for (let k = -2; k <= size + 2; k++) {
          const puzzle = square(size);
          puzzle.persons[1].clues.push({ type, k, negated });
          const valid = k >= 0 && k <= size - 1;
          assertErrors(puzzle, valid ? [] : [["R-CLUE-8", WF]], `N=${size} ${type} k=${k} negated=${negated}`);
        }
      }
    }
  }
});

test("R-CLUE-8: C-OFFSET accepteert 1 ≤ k ≤ N − 1 in elke richting, ook ontkend, voor elke N", () => {
  for (const size of SIZES) {
    for (const direction of ["boven", "onder", "links", "rechts"]) {
      for (const negated of [false, true]) {
        for (let k = -1; k <= size + 1; k++) {
          const puzzle = square(size);
          // Het slachtoffer (Persoon 1) mag in C-DIR en C-OFFSET genoemd worden.
          puzzle.persons[1].clues.push({ type: "C-OFFSET", direction, person: "Persoon 1", k, negated });
          const valid = k >= 1 && k <= size - 1;
          assertErrors(puzzle, valid ? [] : [["R-CLUE-8", WF]], `N=${size} ${direction} k=${k} negated=${negated}`);
        }
      }
    }
  }
});

test("R-CLUE-8: G-COUNT-ROOM accepteert 0 ≤ k ≤ max(2, N − 2), ook ontkend, voor elke N", () => {
  for (const size of [...SIZES, 7]) {
    const max = MAX_COUNT[size]!;
    for (const negated of [false, true]) {
      for (let k = -1; k <= max + 2; k++) {
        const puzzle = square(size);
        puzzle.globalClues.push({ type: "G-COUNT-ROOM", room: "b", k, negated });
        const valid = k >= 0 && k <= max;
        assertErrors(puzzle, valid ? [] : [["R-CLUE-8", WF]], `N=${size} k=${k} negated=${negated} (max ${max})`);
      }
    }
  }
});

test("R-CLUE-8: een k die niet binnen het bereik van het eigen type valt maar wel binnen dat van een ander type, blijft een fout", () => {
  // C-OFFSET k=0 is geldig voor C-ROW maar niet voor C-OFFSET; G-COUNT-ROOM k=5 is geldig voor C-ROW (N=6) maar niet voor G-COUNT-ROOM.
  assertErrors(withClue({ type: "C-ROW", k: 0 }), []);
  assertErrors(withClue({ type: "C-OFFSET", direction: "boven", person: "Carla", k: 0 }), [["R-CLUE-8", WF]]);
  assertErrors(withClue({ type: "C-ROW", k: 5 }), []);
  assertErrors(withClue({ type: "G-COUNT-ROOM", room: "bar", k: 5 }, "global"), [["R-CLUE-8", WF]]);
});

test("R-CLUE-8: drie slecht gevormde clues van drie verschillende typen geven drie fouten", () => {
  const puzzle = fixture();
  puzzle.persons[BAS].clues.push({ type: "C-ROW", k: 6 });
  puzzle.persons[CARLA].clues.push({ type: "C-OFFSET", direction: "onder", person: "Bas", k: 0 });
  puzzle.globalClues.push({ type: "G-COUNT-ROOM", room: "salon", k: 9 });
  assertErrors(puzzle, [
    ["R-CLUE-8", WF],
    ["R-CLUE-8", WF],
    ["R-CLUE-8", WF],
  ]);
});

// ---------------------------------------------------------------------------
// R-CLUE-0 en R-CLUE-7
// ---------------------------------------------------------------------------

test("R-CLUE-0: een verdachte met precies één, met twee en met vijf geldige clues is geldig", () => {
  assertErrors(fixture(), []);
  const puzzle = fixture();
  puzzle.persons[BAS].clues.push({ type: "C-ROW", k: 2 });
  puzzle.persons[CARLA].clues.push(...Object.values(C_CLUES).filter((clue: any) => clue.type !== "C-WITH" && clue.type !== "C-ALONE-WITH" && clue.type !== "C-DIR" && clue.type !== "C-OFFSET").slice(0, 4));
  assertErrors(puzzle, []);
});

test("R-CLUE-0: een verdachte met alleen een ontkende clue heeft een clue uit de catalogus", () => {
  const puzzle = fixture();
  puzzle.persons[BAS].clues = [{ type: "C-ROOM", room: "keuken", negated: true }];
  assertErrors(puzzle, []);
});

test("R-CLUE-0: het slachtoffer met R-KILL-1 en een expliciete negated: false is geldig", () => {
  const puzzle = fixture();
  puzzle.persons[ANNA].clues = [{ type: "R-KILL-1", negated: false }];
  assertErrors(puzzle, []);
});

test("R-CLUE-0: een globale clue telt niet mee voor de clue van een verdachte", () => {
  for (const [type, clue] of Object.entries(G_CLUES)) {
    const puzzle = withClue(clue, "global");
    puzzle.persons[BAS].clues = [];
    assertErrors(puzzle, [["R-CLUE-0", PP]], `globaal ${type}`);
  }
});

for (const [type, clue] of Object.entries(C_CLUES)) {
  test(`R-CLUE-7: ${type} naast R-KILL-1 bij het slachtoffer geeft R-CLUE-0 en R-CLUE-7`, () => {
    assertErrors(withClue(clue, ANNA), [
      ["R-CLUE-0", PP],
      ["R-CLUE-7", PP],
    ]);
  });

  test(`R-CLUE-7: ${type} in globalClues geeft precies één R-CLUE-7`, () => {
    assertErrors(withClue(clue, "global"), [["R-CLUE-7", PP]]);
    assertErrors(withClue({ ...clue, negated: true }, "global"), [["R-CLUE-7", PP]]);
  });
}

for (const [type, clue] of Object.entries(G_CLUES)) {
  test(`R-CLUE-7: ${type} bij een verdachte naast een C-clue geeft precies één R-CLUE-7`, () => {
    assertErrors(withClue(clue, BAS), [["R-CLUE-7", PP]]);
  });

  test(`R-CLUE-0: ${type} als enige clue van een verdachte geeft R-CLUE-0 en R-CLUE-7`, () => {
    const puzzle = fixture();
    puzzle.persons[BAS].clues = [clue];
    assertErrors(puzzle, [
      ["R-CLUE-0", PP],
      ["R-CLUE-7", PP],
    ]);
  });

  test(`R-CLUE-7: ${type} in globalClues is geldig`, () => {
    assertErrors(withClue(clue, "global"), []);
  });
}

test("R-CLUE-0: R-KILL-1 bij een verdachte naast een geldige clue geeft precies één R-CLUE-0", () => {
  for (const owner of SUSPECTS) {
    assertErrors(withClue({ type: "R-KILL-1" }, owner), [["R-CLUE-0", PP]]);
  }
});

test("R-CLUE-0: een persoon met meerdere schendingen krijgt hooguit één R-CLUE-0, elke verkeerd geplaatste clue wel een eigen R-CLUE-7", () => {
  const puzzle = fixture();
  puzzle.persons[ANNA].clues = [{ type: "C-ROOM", room: "keuken" }, { type: "C-ALONE" }];
  assertErrors(puzzle, [
    ["R-CLUE-0", PP],
    ["R-CLUE-7", PP],
    ["R-CLUE-7", PP],
  ]);
});

// ---------------------------------------------------------------------------
// V-CLUE-NO-REVEAL: het slachtoffer noemen
// ---------------------------------------------------------------------------

test("V-CLUE-NO-REVEAL: matrix van type, doel, richting en negatie, voor elke verdachte als eigenaar", () => {
  for (const owner of [BAS, 3, 5]) {
    for (const target of ["Anna", "Carla"]) {
      for (const negated of [false, true]) {
        const label = `${owner} -> ${target} negated=${negated}`;
        const reveals = target === "Anna";
        for (const type of ["C-WITH", "C-ALONE-WITH"]) {
          assertErrors(withClue({ type, person: target, negated }, owner), reveals ? [[NR, NR]] : [], `${type} ${label}`);
        }
        for (const direction of ["boven", "onder", "links", "rechts"]) {
          assertErrors(withClue({ type: "C-DIR", direction, person: target, negated }, owner), [], `C-DIR ${direction} ${label}`);
          for (const k of [1, 5]) {
            assertErrors(
              withClue({ type: "C-OFFSET", direction, person: target, k, negated }, owner),
              [],
              `C-OFFSET ${direction} ${k} ${label}`,
            );
          }
        }
      }
    }
  }
});

test("V-CLUE-NO-REVEAL: het slachtoffer wordt op naam herkend, niet op positie in persons", () => {
  const puzzle = fixture();
  // Het slachtoffer staat niet vooraan: wissel Anna en Finn van plaats.
  [puzzle.persons[0], puzzle.persons[5]] = [puzzle.persons[5], puzzle.persons[0]];
  puzzle.persons[1].clues.push({ type: "C-WITH", person: "Anna" });
  puzzle.persons[1].clues.push({ type: "C-ALONE-WITH", person: "Finn" });
  assertErrors(puzzle, [[NR, NR]]);
});

test("V-CLUE-NO-REVEAL: een verdachte met dezelfde naam als het slachtoffer op hoofdletters na is geen slachtoffer", () => {
  const puzzle = fixture();
  puzzle.persons[3].name = "anna";
  puzzle.persons[BAS].clues.push({ type: "C-WITH", person: "anna" }, { type: "C-ALONE-WITH", person: "anna", negated: true });
  assertErrors(puzzle, []);
  puzzle.persons[BAS].clues.push({ type: "C-WITH", person: "Anna" });
  assertErrors(puzzle, [[NR, NR]]);
});

test("V-CLUE-NO-REVEAL: een clue die wel een kamer noemt maar niet het slachtoffer is structureel geldig (de validatie kent de oplossing niet)", () => {
  assertErrors(withClue({ type: "C-ROOM", room: "keuken" }), []);
  assertErrors(withClue({ type: "C-ALONE" }), []);
  assertErrors(withClue({ type: "C-ROOM-CORNER", negated: true }), []);
});

test("V-CLUE-NO-REVEAL: twee clues die het slachtoffer noemen geven twee fouten", () => {
  const puzzle = fixture();
  puzzle.persons[BAS].clues.push({ type: "C-WITH", person: "Anna" }, { type: "C-ALONE-WITH", person: "Anna", negated: true });
  assertErrors(puzzle, [
    [NR, NR],
    [NR, NR],
  ]);
});

// ---------------------------------------------------------------------------
// R-CLUE-9: C-WITH-GENDER heeft minstens twee andere personen met dat geslacht
// ---------------------------------------------------------------------------

/** Basis 1 met geslachten per persoon (Anna, Bas, Carla, Daan, Eva, Finn) en een C-WITH-GENDER-clue bij `owner`. */
function genderPuzzle(genders: string, owner: number, gender: string, negated: boolean): any {
  const puzzle = fixture();
  [...genders].forEach((value, index) => {
    puzzle.persons[index].gender = value;
  });
  puzzle.persons[owner].clues.push({ type: "C-WITH-GENDER", gender, negated });
  return puzzle;
}

const R9: Pair[] = [["R-CLUE-9", NR]];

const genderCases: Array<{ name: string; genders: string; owner: number; gender: string; others: number }> = [
  { name: "p m, g v, alleen het slachtoffer is v", genders: "vmmmmm", owner: BAS, gender: "v", others: 1 },
  { name: "p v, g v, p en het slachtoffer zijn v", genders: "vmvmmm", owner: CARLA, gender: "v", others: 1 },
  { name: "p m, g m, alle anderen zijn v", genders: "vmvvvv", owner: BAS, gender: "m", others: 0 },
  { name: "p m, g v, niemand is v", genders: "mmmmmm", owner: BAS, gender: "v", others: 0 },
  // Geen slachtoffer, maar de clue wijst toch naar één persoon: spec R-CLUE-9 telt alleen het aantal.
  { name: "p m, g v, precies één verdachte is v en het slachtoffer is m", genders: "mmvmmm", owner: BAS, gender: "v", others: 1 },
  { name: "p v, g v, alleen p is v en het slachtoffer is m", genders: "mmvmmm", owner: CARLA, gender: "v", others: 0 },
  { name: "p m, g v, het slachtoffer en één verdachte zijn v", genders: "vmvmmm", owner: BAS, gender: "v", others: 2 },
  { name: "p m, g v, twee verdachten zijn v en het slachtoffer is m", genders: "mmvmvm", owner: BAS, gender: "v", others: 2 },
  { name: "p m, g v, het slachtoffer en twee verdachten zijn v", genders: "vmvmvm", owner: BAS, gender: "v", others: 3 },
  { name: "p v, g v, p, het slachtoffer en één verdachte zijn v", genders: "vmvmvm", owner: CARLA, gender: "v", others: 2 },
  { name: "p v, g v, p en twee verdachten zijn v en het slachtoffer is m", genders: "mmvmvv", owner: CARLA, gender: "v", others: 2 },
];

for (const { name, genders, owner, gender, others } of genderCases) {
  for (const negated of [false, true]) {
    test(`R-CLUE-9: ${name}${negated ? ", ontkend" : ""} (andere personen met g: ${others}) ${others < 2 ? "geeft R-CLUE-9" : "is geldig"}`, () => {
      assertErrors(genderPuzzle(genders, owner, gender, negated), others < 2 ? R9 : []);
    });
  }
}

test("R-CLUE-9: alleen het geslacht van het slachtoffer verschilt, en dat beslist: het slachtoffer telt mee", () => {
  // Eén verdachte (Carla) is v. Slachtoffer m: 1 andere v, fout. Slachtoffer v: 2 andere v, geldig.
  assertErrors(genderPuzzle("mmvmmm", BAS, "v", false), R9);
  assertErrors(genderPuzzle("vmvmmm", BAS, "v", false), []);
  assertErrors(genderPuzzle("mmvmmm", BAS, "v", true), R9);
  assertErrors(genderPuzzle("vmvmmm", BAS, "v", true), []);
});

test("R-CLUE-9: alleen het geslacht van p verschilt, en p zelf telt niet mee", () => {
  // Carla (v) met één andere v (Eva): 1, fout. Met een tweede andere v (Finn): 2, geldig.
  assertErrors(genderPuzzle("mmvmvm", CARLA, "v", false), R9);
  assertErrors(genderPuzzle("mmvmvv", CARLA, "v", false), []);
  // En p als m met g=m: Bas (m) met Daan m: 1 andere m, fout; met Finn ook m: 2, geldig.
  assertErrors(genderPuzzle("vmvmvv", BAS, "m", false), R9);
  assertErrors(genderPuzzle("vmvmvm", BAS, "m", false), []);
});

test("R-CLUE-9: het slachtoffer telt mee, ook als het niet vooraan in persons staat", () => {
  const puzzle = genderPuzzle("vmmmmv", BAS, "v", false);
  // Anna (v, slachtoffer) en Finn (v): 2 andere v, geldig. Wissel de plaats van Anna en Finn.
  assertErrors(puzzle, []);
  [puzzle.persons[0], puzzle.persons[5]] = [puzzle.persons[5], puzzle.persons[0]];
  assertErrors(puzzle, []);
  const failing = genderPuzzle("vmmmmm", BAS, "v", false);
  [failing.persons[0], failing.persons[5]] = [failing.persons[5], failing.persons[0]];
  assertErrors(failing, R9);
});

test("R-CLUE-9: twee C-WITH-GENDER-clues bij één verdachte, waarvan er één de regel schendt, geven één fout", () => {
  // Genders vmmmmm: voor Bas zijn er 1 andere v (fout) en 3 andere m (geldig).
  const puzzle = genderPuzzle("vmmmmm", BAS, "v", false);
  puzzle.persons[BAS].clues.push({ type: "C-WITH-GENDER", gender: "m" });
  assertErrors(puzzle, R9);
  puzzle.persons[BAS].clues.push({ type: "C-WITH-GENDER", gender: "v", negated: true });
  assertErrors(puzzle, [...R9, ...R9]);
});

test("R-CLUE-9: twee verdachten die de regel schenden geven twee fouten", () => {
  const puzzle = genderPuzzle("vmmmmm", BAS, "v", false);
  puzzle.persons[3].clues.push({ type: "C-WITH-GENDER", gender: "v", negated: true });
  assertErrors(puzzle, [...R9, ...R9]);
});

test("R-CLUE-9: andere clue-typen worden niet door de geslachtsverdeling beïnvloed", () => {
  const puzzle = fixture();
  [..."mmmmmm"].forEach((value, index) => {
    puzzle.persons[index].gender = value;
  });
  puzzle.persons[BAS].clues.push({ type: "C-ROOM", room: "keuken" }, { type: "C-WITH", person: "Carla" }, { type: "C-ALONE" });
  assertErrors(puzzle, []);
});

test("R-CLUE-9: een C-WITH-GENDER in globalClues geeft alleen R-CLUE-7, want er is geen p", () => {
  const puzzle = fixture();
  [..."mmmmmm"].forEach((value, index) => {
    puzzle.persons[index].gender = value;
  });
  puzzle.globalClues.push({ type: "C-WITH-GENDER", gender: "v" });
  assertErrors(puzzle, [["R-CLUE-7", PP]]);
});

test("R-CLUE-9: bij N = 2, 3 en 4 klopt de uitkomst voor elke geslachtsverdeling, elk slachtoffer, elke p, g en negatie", () => {
  // Orakel uit de spec: fout precies als er behalve p minder dan twee andere personen met geslacht g zijn.
  let checked = 0;
  for (const size of [2, 3, 4]) {
    for (let mask = 0; mask < 2 ** size; mask++) {
      const genders = Array.from({ length: size }, (_, i) => ((mask >> i) & 1 ? "v" : "m")).join("");
      for (let victim = 0; victim < size; victim++) {
        for (let p = 0; p < size; p++) {
          if (p === victim) continue;
          for (const g of ["m", "v"]) {
            for (const negated of [false, true]) {
              const puzzle = square(size, genders, victim);
              puzzle.persons[p].clues.push({ type: "C-WITH-GENDER", gender: g, negated });
              const others = [...genders].filter((value, index) => index !== p && value === g).length;
              assertErrors(
                puzzle,
                others < 2 ? R9 : [],
                `N=${size} genders=${genders} victim=${victim} p=${p} g=${g} negated=${negated}`,
              );
              checked++;
            }
          }
        }
      }
    }
  }
  assert.ok(checked > 400);
});

test("R-CLUE-9: bij N = 2 is elke C-WITH-GENDER een fout, want er is maar één andere persoon", () => {
  for (const genders of ["mm", "mv", "vm", "vv"]) {
    for (const g of ["m", "v"]) {
      const puzzle = square(2, genders, 0);
      puzzle.persons[1].clues.push({ type: "C-WITH-GENDER", gender: g });
      assertErrors(puzzle, R9, `genders=${genders} g=${g}`);
    }
  }
});

test("R-CLUE-9: bij N = 3 is C-WITH-GENDER alleen geldig als beide andere personen dat geslacht hebben", () => {
  // Persoon 1 is het slachtoffer, Persoon 2 de eigenaar, Persoon 3 de andere verdachte.
  assertErrors(withGenders3("vmv"), []);
  assertErrors(withGenders3("vvv"), []);
  assertErrors(withGenders3("mvv"), R9); // gezocht geslacht v: slachtoffer m, andere verdachte v
  assertErrors(withGenders3("vmm"), R9);
});

function withGenders3(genders: string): any {
  const puzzle = square(3, genders, 0);
  puzzle.persons[1].clues.push({ type: "C-WITH-GENDER", gender: "v" });
  return puzzle;
}

// ---------------------------------------------------------------------------
// Combinaties en invarianten
// ---------------------------------------------------------------------------

test("V-CLUE-WELLFORMED: drie verschillende regels bij drie verschillende personen geven drie fouten met de juiste V-eisen", () => {
  const puzzle = fixture();
  puzzle.persons[BAS].clues.push({ type: "C-WITH", person: "Bas" });
  puzzle.persons[CARLA].clues.push({ type: "C-ROW", k: 9 });
  puzzle.persons[3].clues = [];
  assertErrors(puzzle, [
    ["R-CLUE-5", WF],
    ["R-CLUE-8", WF],
    ["R-CLUE-0", PP],
  ]);
});

test("ALG: validatePuzzle verandert de puzzel niet", () => {
  const puzzle = fixture();
  puzzle.persons[BAS].clues.push({ type: "C-ON", object: "table" }, { type: "C-WITH", person: "Anna" }, { type: "C-NEAR" });
  puzzle.persons[CARLA].clues = [];
  puzzle.globalClues.push({ type: "C-ROOM", room: "garage" });
  const before = structuredClone(puzzle);
  validatePuzzle(puzzle);
  assert.deepEqual(puzzle, before);
});

/** Een puzzel met een mengsel van fouten, voor de volgorde-invarianten. */
function messy(): any {
  const puzzle = fixture();
  puzzle.persons[BAS].clues.push(
    { type: "C-ON", object: "table", negated: true },
    { type: "C-WITH", person: "Anna" },
    { type: "C-NEAR" },
  );
  puzzle.persons[CARLA].clues = [];
  puzzle.persons[3].clues.push({ type: "C-WITH-GENDER", gender: "x" }, { type: "C-OFFSET", direction: "boven", person: "Eva", k: 0 });
  puzzle.globalClues.push({ type: "C-ROOM", room: "keuken" }, { type: "G-COUNT-ROOM", room: "bar", k: 5 });
  return puzzle;
}

test("ALG: de uitkomst hangt niet af van de volgorde van personen, clues en globalClues", () => {
  const expected = pairs(run(messy()));
  assert.equal(expected.length, 8);

  const reversedPersons = messy();
  reversedPersons.persons.reverse();
  assert.deepEqual(pairs(run(reversedPersons)), expected);

  const reversedClues = messy();
  for (const person of reversedClues.persons) person.clues.reverse();
  reversedClues.globalClues.reverse();
  assert.deepEqual(pairs(run(reversedClues)), expected);

  const reorderedKeys = JSON.parse(JSON.stringify(messy()), (_key, value) =>
    value !== null && typeof value === "object" && !Array.isArray(value)
      ? Object.fromEntries(Object.entries(value).reverse())
      : value,
  );
  assert.deepEqual(pairs(run(reorderedKeys)), expected);
});

test("R-CLUE-9: de uitkomst blijft gelijk als persons omgekeerd staat, voor een geldige en een ongeldige geslachtsclue", () => {
  const cases: Array<[string, Pair[]]> = [
    ["vmvmmm", []],
    ["vmmmmm", R9],
  ];
  for (const [genders, expected] of cases) {
    const puzzle = genderPuzzle(genders, BAS, "v", false);
    puzzle.persons.reverse();
    assertErrors(puzzle, expected);
  }
});

// ---------------------------------------------------------------------------
// G-4, R-CLUE-2: serialisatie van clues
// ---------------------------------------------------------------------------

test("R-CLUE-2: falsy parameters (k = 0, negated: false, lege globalClues) blijven na serialisatie bestaan", () => {
  const puzzle = fixture();
  puzzle.persons[BAS].clues = [
    { type: "C-ROW", k: 0 },
    { type: "C-COL", k: 0, negated: false },
    { type: "C-ROOM-CORNER", negated: false },
  ];
  puzzle.globalClues = [{ type: "G-COUNT-ROOM", room: "bar", k: 0 }];
  const text = serializePuzzle(puzzle);
  const raw = JSON.parse(text);
  assert.deepEqual(raw.persons[BAS].clues, [
    { type: "C-ROW", k: 0 },
    { type: "C-COL", k: 0, negated: false },
    { type: "C-ROOM-CORNER", negated: false },
  ]);
  assert.deepEqual(raw.globalClues, [{ type: "G-COUNT-ROOM", room: "bar", k: 0 }]);

  const again = parsePuzzle(text);
  assert.ok(again.ok);
  assert.deepEqual(again.value, puzzle);
  assert.deepEqual(validatePuzzle(again.value), []);

  const empty = fixture();
  assert.deepEqual(empty.globalClues, []);
  const emptyAgain = parsePuzzle(serializePuzzle(empty));
  assert.ok(emptyAgain.ok);
  assert.deepEqual(emptyAgain.value.globalClues, []);
});

test("R-CLUE-2: een weggelaten negated en negated: false betekenen hetzelfde, negated: true is de ontkende vorm", () => {
  assertErrors(withClue({ type: "C-ON", object: "table" }), [["R-CLUE-3", WF]]);
  assertErrors(withClue({ type: "C-ON", object: "table", negated: false }), [["R-CLUE-3", WF]]);
  assertErrors(withClue({ type: "C-ON", object: "table", negated: true }), [["R-CLUE-6", WF]]);
});

test("R-CLUE-2: een ongeldige clue overleeft serialisatie met dezelfde fouten (het inlezen herstelt of verwijdert niets)", () => {
  const bad: object[] = [
    { type: "C-NEAR" },
    { type: "C-ROOM", room: "garage" },
    { type: "C-ON", object: "table", negated: true },
    { type: "C-ON", object: "table" },
    { type: "C-WITH", person: "Bas" },
    { type: "C-ROW", k: 6, negated: true },
    { type: "C-ROW", k: 0.5 },
    { type: "C-WITH", person: "Anna", negated: true },
    { type: "C-WITH-GENDER", gender: "x" },
    { type: "G-NO-EMPTY", negated: true },
  ];
  for (const clue of bad) {
    const puzzle = withClue(clue);
    const before = pairs(validatePuzzle(puzzle));
    assert.ok(before.length >= 1, JSON.stringify(clue));
    const parsed = parsePuzzle(serializePuzzle(puzzle));
    assert.ok(parsed.ok);
    assert.deepEqual(pairs(validatePuzzle(parsed.value)), before, JSON.stringify(clue));
  }
});

test("R-CLUE-2: namen met bijzondere tekens in een clue overleven serialisatie", () => {
  const puzzle = fixture();
  puzzle.persons[3].name = "Zoë \"de\" Jong";
  puzzle.persons[BAS].clues.push({ type: "C-WITH", person: "Zoë \"de\" Jong" });
  assertErrors(puzzle, []);
  const parsed = parsePuzzle(serializePuzzle(puzzle));
  assert.ok(parsed.ok);
  assert.deepEqual(parsed.value, puzzle);
});

// ---------------------------------------------------------------------------
// R-OBJ-CAT: de catalogus-identifiers die clues accepteren komen overeen met de spec
// ---------------------------------------------------------------------------

test("R-OBJ-CAT: alle 18 identifiers uit de spec worden door een clue geaccepteerd", () => {
  assert.equal(BLOCKING.length + OCCUPIABLE.length, 18);
  for (const object of [...BLOCKING, ...OCCUPIABLE]) {
    assertErrors(withClue({ type: "C-BESIDE", object }), [], object);
  }
});
