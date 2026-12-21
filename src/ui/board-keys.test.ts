import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { parsePuzzle, type Cell, type Puzzle } from "../model/puzzle.js";
import { renderBoard } from "./board.js";
import { ARROW_KEYS, arrowTarget } from "./board-keys.js";
import { initialPlayState } from "./play-state.js";

/*
 * UI-KEYS: het bord is één tabstop (roving tabindex), en de pijltjestoetsen verplaatsen de
 * focus tussen de cellen en stoppen aan de rand. De koppeling aan de pagina bewijzen de
 * E2E-tests (e2e/toetsenbord.spec.ts).
 */

const GOLDEN_DIR = new URL("../../src/fixtures/golden/", import.meta.url);

function golden(name: string): Puzzle {
  const parsed = parsePuzzle(readFileSync(new URL(`${name}.puzzle.json`, GOLDEN_DIR), "utf8"));
  assert.ok(parsed.ok, `golden fixture ${name} is niet in te lezen`);
  return parsed.value;
}

/** De tabindex van elke cel, met "r,c" als sleutel. */
function tabIndexes(html: string): Map<string, string | undefined> {
  const found = new Map<string, string | undefined>();
  for (const match of html.matchAll(/<button\b([^>]*)\bclass="cell\b[^"]*"([^>]*)>/g)) {
    const attrs = `${match[1] ?? ""} ${match[2] ?? ""}`;
    const row = /\bdata-row="(\d+)"/.exec(attrs)?.[1];
    const col = /\bdata-col="(\d+)"/.exec(attrs)?.[1];
    found.set(`${row},${col}`, /\btabindex="(-?\d+)"/.exec(attrs)?.[1]);
  }
  return found;
}

/** De cellen met tabindex 0: de cellen van het bord die met Tab te bereiken zijn. */
function tabStops(html: string): string[] {
  return [...tabIndexes(html)].filter(([, index]) => index === "0").map(([key]) => key);
}

test("UI-KEYS: het bord is één tabstop: zonder gegeven cel heeft alleen [0, 0] tabindex 0, elke andere cel tabindex -1", () => {
  const indexes = tabIndexes(renderBoard(golden("feest-6x6")));
  assert.equal(indexes.size, 36);
  for (const [key, index] of indexes) {
    assert.equal(index, key === "0,0" ? "0" : "-1", `cel ${key}`);
  }
});

for (const tabStop of [
  [3, 2],
  [5, 5],
  [0, 4],
] as Cell[]) {
  test(`UI-KEYS: met tabstop [${tabStop.join(", ")}] is alleen die cel met Tab te bereiken, ook met personen op het bord`, () => {
    const state = { ...initialPlayState(), placements: new Map<string, Cell>([["Femke", [1, 1]]]) };
    assert.deepEqual(tabStops(renderBoard(golden("feest-6x6"), state, tabStop)), [tabStop.join(",")]);
  });
}

test("UI-KEYS: een cel met een blokkerend object kan de tabstop zijn: de focus mag er staan (UI-BLOCKED-CLICK)", () => {
  // [2, 4] in feest-6x6 is een plant.
  assert.deepEqual(tabStops(renderBoard(golden("feest-6x6"), initialPlayState(), [2, 4])), ["2,4"]);
});

test("UI-KEYS: een tabstop buiten het bord geeft toch precies één tabstop: [0, 0]", () => {
  for (const outside of [
    [6, 0],
    [0, 6],
    [-1, 2],
    [1.5, 2],
  ] as Cell[]) {
    assert.deepEqual(tabStops(renderBoard(golden("feest-6x6"), initialPlayState(), outside)), ["0,0"], `tabstop [${outside.join(", ")}]`);
  }
});

test("UI-KEYS: ook op een bord van 4 × 4 is het bord één tabstop (R-GRID-2: geen 6 hardgecodeerd)", () => {
  const html = renderBoard(golden("tuinhuis-4x4"), undefined, [3, 3]);
  assert.equal(tabIndexes(html).size, 16);
  assert.deepEqual(tabStops(html), ["3,3"]);
});

// --- De pijltjestoetsen ---------------------------------------------------------------------------------

const EXAMPLES: Array<{ from: Cell; key: string; to: Cell }> = [
  { from: [0, 0], key: "ArrowRight", to: [0, 1] },
  { from: [0, 0], key: "ArrowDown", to: [1, 0] },
  { from: [0, 0], key: "ArrowLeft", to: [0, 0] },
  { from: [0, 0], key: "ArrowUp", to: [0, 0] },
  { from: [5, 5], key: "ArrowRight", to: [5, 5] },
  { from: [5, 5], key: "ArrowDown", to: [5, 5] },
  { from: [3, 2], key: "ArrowUp", to: [2, 2] },
  { from: [3, 2], key: "ArrowDown", to: [4, 2] },
  { from: [3, 2], key: "ArrowLeft", to: [3, 1] },
  { from: [3, 2], key: "ArrowRight", to: [3, 3] },
  { from: [5, 0], key: "ArrowLeft", to: [5, 0] },
  { from: [0, 5], key: "ArrowUp", to: [0, 5] },
];

for (const { from, key, to } of EXAMPLES) {
  test(`UI-KEYS: op een bord van 6 × 6 gaat de focus met ${key} van [${from.join(", ")}] naar [${to.join(", ")}]`, () => {
    assert.deepEqual(arrowTarget(from, key, 6), to);
  });
}

test("UI-KEYS: op een bord van 4 × 4 stopt de focus aan de rand bij [3, 3], niet pas bij 5 (R-GRID-2)", () => {
  assert.deepEqual(arrowTarget([3, 3], "ArrowRight", 4), [3, 3]);
  assert.deepEqual(arrowTarget([3, 3], "ArrowDown", 4), [3, 3]);
  assert.deepEqual(arrowTarget([2, 2], "ArrowRight", 4), [2, 3]);
  assert.deepEqual(arrowTarget([2, 2], "ArrowDown", 4), [3, 2]);
});

test("UI-KEYS: een andere toets dan een pijltje verplaatst de focus niet (Enter en spatie zijn een klik op de cel)", () => {
  for (const key of ["Enter", " ", "Tab", "Home", "End", "a", "PageDown"]) {
    assert.equal(arrowTarget([2, 2], key, 6), undefined, JSON.stringify(key));
  }
});

test("UI-KEYS: de vier pijltjestoetsen zijn precies ArrowUp, ArrowDown, ArrowLeft en ArrowRight", () => {
  assert.deepEqual([...ARROW_KEYS].sort(), ["ArrowDown", "ArrowLeft", "ArrowRight", "ArrowUp"]);
});

test("ALG: arrowTarget verandert de gegeven cel niet", () => {
  const from: Cell = [3, 2];
  arrowTarget(from, "ArrowUp", 6);
  assert.deepEqual(from, [3, 2]);
});
