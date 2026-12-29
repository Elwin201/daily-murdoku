import { test } from "node:test";
import assert from "node:assert/strict";
import type { Cell, Person, Puzzle } from "../model/puzzle.js";
import { loadGoldenFixtures } from "../verifier/golden-fixtures.js";
import { renderBoard, renderCells } from "./board.js";
import { noteKey } from "./notes.js";
import { clickCell, initialPlayState, type PlayState } from "./play-state.js";
import { renderFaces } from "./portrait.js";

/*
 * De gezichtjes van de potloodnotities op het bord (story #206; spec UI-NOTE, UI-BOARD, besluit V90):
 * welke er staan, in welke volgorde, en wat de cel dan heet. Maat en plaats in de browser meet
 * e2e/gezichtjes.spec.ts; de tekening van een gezichtje staat in portrait-gezichtje.test.ts.
 */

const LANDHUIS: Puzzle = loadGoldenFixtures().find(({ name }) => name === "landhuis-6x6")?.puzzle ?? assert.fail("geen landhuis-6x6");
const NAMES = LANDHUIS.persons.map(({ name }) => name);

/** Een speltoestand met deze notities: per cel ("r,c") de namen, in de volgorde waarin ze gezet zijn. */
function noted(notes: Record<string, readonly string[]>, rest: Partial<PlayState> = {}): PlayState {
  const keys = Object.entries(notes).flatMap(([cell, names]) => names.map((name) => noteKey(name, cell.split(",").map(Number) as [number, number])));
  return { ...initialPlayState(), notes: new Set(keys), ...rest };
}

interface NotedCell {
  name: string;
  classes: string[];
  html: string;
  /** Het vak met de gezichtjes: de openingstag, of "". */
  box: string;
  /** De namen bij de gezichtjes, in de volgorde van de HTML. */
  faces: string[];
  victims: string[];
  drawings: string[];
  more: string[];
}

function cell(html: string, [row, col]: Cell): NotedCell {
  const found = new RegExp(`<button type="button" class="([^"]*)" data-row="${row}" data-col="${col}" aria-label="([^"]*)"[^>]*>(.*?)</button>`).exec(html) ?? assert.fail(`geen cel [${row}, ${col}]`);
  const [, classes = "", name = "", content = ""] = found;
  const notes = [...content.matchAll(/<span class="(note[^"]*)"(?: data-person="([^"]*)")?>(.*?)<\/span>/g)].filter(([, all = ""]) => all.split(" ").includes("note"));
  const faces = notes.filter(([, all = ""]) => !all.includes("note-more"));
  return {
    name,
    classes: classes.split(" "),
    html: content,
    box: /<span class="notes"[^>]*>/.exec(content)?.[0] ?? "",
    faces: faces.map(([, , person = ""]) => person),
    victims: faces.filter(([, all = ""]) => all.includes("note-victim")).map(([, , person = ""]) => person),
    drawings: faces.map(([, , , drawing = ""]) => drawing),
    more: notes.filter(([, all = ""]) => all.includes("note-more")).map(([, , , text = ""]) => text),
  };
}

test("UI-NOTE: met notities van Lotte en Julia op [2, 3] van landhuis-6x6 staan daar de gezichtjes van Julia en dan Lotte, alleen dat van Lotte met de rand van het slachtoffer, zonder pion, badge of gedimde cel (UI-DIM, UI-CHIP)", () => {
  const html = renderBoard(LANDHUIS, noted({ "2,3": ["Lotte", "Julia"] }));
  const at = cell(html, [2, 3]);
  assert.deepEqual(at.faces, ["Julia", "Lotte"]);
  assert.deepEqual(at.victims, ["Lotte"]);
  assert.deepEqual(at.more, []);
  const faces = renderFaces(LANDHUIS.persons);
  assert.deepEqual(at.drawings, [faces[NAMES.indexOf("Julia")], faces[NAMES.indexOf("Lotte")]]);
  assert.doesNotMatch(html, /class="chip|dimmed" data|rij of kolom bezet/);
  // Alleen op die cel.
  assert.equal(html.split('class="notes"').length - 1, 1);
});

test("UI-BOARD: de cel noemt de notities na de kamer en het object, in de volgorde van persons, en vóór \"rij of kolom bezet\" en de markering (UI-NOTE, UI-DIM, UI-MARK, UI-A11Y)", () => {
  const notes = { "2,3": ["Lotte", "Julia"], "1,1": ["Sophie", "Henk", "Julia"], "3,4": ["Pieter"] };
  const html = renderBoard(LANDHUIS, noted(notes));
  assert.equal(cell(html, [2, 3]).name, "Rij 3, kolom 4, Hal, met potlood: Julia en Lotte");
  assert.equal(cell(html, [1, 1]).name, "Rij 2, kolom 2, Woonkamer, bank, met potlood: Henk, Julia en Sophie");
  assert.equal(cell(html, [3, 4]).name, "Rij 4, kolom 5, Serre, met potlood: Pieter");
  assert.equal(cell(html, [3, 5]).name, "Rij 4, kolom 6, Serre");
  const dimmed = renderBoard(LANDHUIS, noted(notes, { placements: new Map([["Henk", [2, 5]]]) }), undefined, { person: "Julia", remaining: [[2, 3]] });
  assert.equal(cell(dimmed, [2, 3]).name, "Rij 3, kolom 4, Hal, met potlood: Julia en Lotte, rij of kolom bezet, hier kan Julia nog staan");
  assert.deepEqual(cell(dimmed, [2, 3]).faces, ["Julia", "Lotte"]);
  assert.equal(cell(dimmed, [1, 1]).name, "Rij 2, kolom 2, Woonkamer, bank, met potlood: Julia en Sophie");
});

for (const [event, state] of [
  ["[2, 3] is doorgestreept", noted({ "2,3": ["Julia"] }, { crossed: new Set(["2,3"]) })],
  ["Henk op [2, 3] staat", noted({ "2,3": ["Julia"] }, { placements: new Map([["Henk", [2, 3]]]) })],
  ["Julia op [4, 0] staat", noted({ "2,3": ["Julia"] }, { placements: new Map([["Julia", [4, 0]]]) })],
] satisfies Array<[string, PlayState]>) {
  test(`UI-NOTE: als ${event}, toont [2, 3] geen gezichtje en noemt haar naam geen potlood`, () => {
    const html = renderBoard(LANDHUIS, state);
    assert.doesNotMatch(html, /class="note|potlood/);
    // Zonder die gebeurtenis staat het gezichtje er wel.
    assert.deepEqual(cell(renderBoard(LANDHUIS, { ...state, crossed: new Set(), placements: new Map() }), [2, 3]).faces, ["Julia"]);
  });
}

test("UI-NOTE: tot en met drie notities is er één rij, met vier tot en met zes twee; ze staan er allemaal, in de volgorde van persons", () => {
  for (let count = 1; count <= 6; count++) {
    const names = NAMES.slice(0, count);
    const at = cell(renderBoard(LANDHUIS, noted({ "2,3": [...names].reverse() })), [2, 3]);
    assert.deepEqual(at.faces, names);
    assert.deepEqual(at.more, []);
    assert.match(at.box, new RegExp(`--rows:${count <= 3 ? 1 : 2}[;"]`), `${count} notities`);
  }
});

/** landhuis-6x6 met "Biljartkamer" als kamer van één cel op [2, 2], en rechts daarvan de Hal. */
const LONG_NAME: Puzzle = {
  ...LANDHUIS,
  rooms: [...LANDHUIS.rooms, { id: "biljart", name: "Biljartkamer" }],
  roomGrid: LANDHUIS.roomGrid.map((row, r) => row.map((id, c) => (r === 2 && c === 2 ? "biljart" : id))),
};

test('UI-NOTE: waar de kamernaam op twee regels kan staan, is er één rij: met meer dan drie notities twee gezichtjes en "+{n}", en de toegankelijke naam noemt iedereen (UI-ROOM, UI-A11Y)', () => {
  for (const [count, faces, more] of [[1, 1, []], [2, 2, []], [3, 3, []], [4, 2, ["+2"]], [5, 2, ["+3"]], [6, 2, ["+4"]]] as const) {
    const names = NAMES.slice(0, count);
    const at = cell(renderBoard(LONG_NAME, noted({ "2,2": names })), [2, 2]);
    assert.ok(at.classes.includes("long-name"));
    assert.deepEqual(at.faces, names.slice(0, faces), `${count} notities`);
    assert.deepEqual(at.more, more, `${count} notities`);
    assert.match(at.box, /--rows:1[;"]/);
    for (const name of names) assert.match(at.name, new RegExp(`met potlood: .*${name}`));
  }
  assert.equal(cell(renderBoard(LONG_NAME, noted({ "2,2": NAMES.slice(0, 5) })), [2, 2]).name, "Rij 3, kolom 3, Biljartkamer, met potlood: Henk, Julia, Lotte, Lucas en Pieter");
});

test('UI-NOTE: zijn er meer dan zes personen (N > 6), dan staan er zeven of meer notities als vijf gezichtjes en "+{n}" op de zesde plaats, en noemt de naam iedereen (UI-BOARD)', () => {
  const persons: Person[] = Array.from({ length: 8 }, (_, index) => ({ name: `P${index + 1}`, gender: index % 2 === 0 ? "m" : "v", role: index === 7 ? "victim" : "suspect", clues: [] }));
  const puzzle: Puzzle = {
    ...LANDHUIS,
    size: 8,
    persons,
    rooms: [{ id: "keuken", name: "Keuken" }, { id: "biljart", name: "Biljartkamer" }],
    roomGrid: Array.from({ length: 8 }, () => ["biljart", ...Array.from({ length: 7 }, () => "keuken")]),
    objects: [],
  };
  const names = persons.map(({ name }) => name);
  const at = (count: number, on: Cell): NotedCell => cell(renderBoard(puzzle, noted({ [on.join(",")]: names.slice(0, count) })), on);
  assert.deepEqual([at(6, [4, 4]).faces, at(6, [4, 4]).more], [names.slice(0, 6), []]);
  assert.deepEqual([at(7, [4, 4]).faces, at(7, [4, 4]).more], [names.slice(0, 5), ["+2"]]);
  assert.deepEqual([at(8, [4, 4]).faces, at(8, [4, 4]).more], [names.slice(0, 5), ["+3"]]);
  assert.match(at(8, [4, 4]).name, /met potlood: P1, P2, P3, P4, P5, P6, P7 en P8$/);
  assert.deepEqual([at(8, [0, 0]).faces, at(8, [0, 0]).more], [["P1", "P2"], ["+6"]]);
});

test("UI-NOTE: de gezichtjes zijn versiering voor een schermlezer en geen eigen knop: de naam van de cel noemt ze (UI-A11Y, UI-KEYS)", () => {
  const at = cell(renderBoard(LANDHUIS, noted({ "2,3": NAMES })), [2, 3]);
  assert.match(at.box, /aria-hidden="true"/);
  assert.doesNotMatch(at.html, /tabindex|role=|<button|\sid=/);
});

test("UI-NOTE: een notitie verandert op een cel alleen het vak met de gezichtjes en de naam: vorm, klassen en tabstop blijven gelijk (UI-VIEW, UI-DIM)", () => {
  const state = noted({ "1,1": NAMES.slice(2, 5), "2,3": NAMES }, { placements: new Map([["Henk", [2, 5]]]) });
  const bare = renderCells(LANDHUIS, { ...state, notes: new Set() }, [2, 3]);
  const html = renderCells(LANDHUIS, state, [2, 3]);
  assert.notEqual(html, bare);
  const stripped = html.replace(/<span class="notes".*?<\/span>(?=<\/button>)/g, "").replace(/, met potlood: [^",]*(?:, [A-Z][a-z]+)*(?: en [A-Z][a-z]+)?/g, "");
  assert.equal(stripped, bare);
});

test("ALG: een naam met tekens uit HTML staat veilig in de naam van de cel en bij het gezichtje (UI-NOTE)", () => {
  const persons = LANDHUIS.persons.map((person, index) => (index === 0 ? { ...person, name: 'A"<b>&' } : person));
  const html = renderBoard({ ...LANDHUIS, persons }, noted({ "2,3": ['A"<b>&'] }));
  assert.match(html, /met potlood: A&quot;&lt;b&gt;&amp;"/);
  assert.match(html, /data-person="A&quot;&lt;b&gt;&amp;"/);
});

test("UI-NOTE: na een klik met het potlood staat het gezichtje op die cel, en na nog een klik is het weg (UI-PENCIL)", () => {
  const start: PlayState = { ...initialPlayState(), pencil: true, selected: "Sophie" };
  const once = clickCell(LANDHUIS, start, [4, 1]);
  assert.deepEqual(cell(renderBoard(LANDHUIS, once), [4, 1]).faces, ["Sophie"]);
  assert.equal(cell(renderBoard(LANDHUIS, once), [4, 1]).name, "Rij 5, kolom 2, Bibliotheek, fauteuil, met potlood: Sophie");
  assert.deepEqual(cell(renderBoard(LANDHUIS, clickCell(LANDHUIS, once, [4, 1])), [4, 1]).faces, []);
});
