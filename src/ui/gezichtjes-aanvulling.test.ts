import { test } from "node:test";
import assert from "node:assert/strict";
import type { Cell, Puzzle } from "../model/puzzle.js";
import { loadGoldenFixtures } from "../verifier/golden-fixtures.js";
import { renderBoard } from "./board.js";
import { noteKey } from "./notes.js";
import { initialPlayState, type PlayState } from "./play-state.js";
import { choosePortraits, renderFaces, renderPortraits } from "./portrait.js";
import { longNameCells, roomNameLines } from "./room-name.js";

/*
 * Aanvulling op board-notities.test.ts, portrait-gezichtje.test.ts en room-name.test.ts voor story #206 (spec UI-NOTE,
 * UI-PORTRAIT, UI-BOARD, UI-ROOM; besluit V90): de gezichtjes en de naam van een cel bij elke golden fixture, het
 * aantal rijen en "+{n}" als er notities uit beeld zijn, en de randen van de plaats van de kamernaam.
 */

const FIXTURES = loadGoldenFixtures();
const FIXTURE = (name: string): Puzzle => FIXTURES.find((found) => found.name === name)?.puzzle ?? assert.fail(`geen ${name}`);
const LANDHUIS = FIXTURE("landhuis-6x6");

function noted(notes: Record<string, readonly string[]>, rest: Partial<PlayState> = {}): PlayState {
  const keys = Object.entries(notes).flatMap(([cell, names]) => names.map((name) => noteKey(name, cell.split(",").map(Number) as [number, number])));
  return { ...initialPlayState(), notes: new Set(keys), ...rest };
}

/** Wat `renderBoard` van de cel `[row, col]` laat zien. */
function look(puzzle: Puzzle, state: PlayState, [row, col]: Cell): { name: string; faces: string[]; victims: string[]; more: string[]; rows: string } {
  const html = renderBoard(puzzle, state);
  const found = new RegExp(`<button type="button" class="[^"]*" data-row="${row}" data-col="${col}" aria-label="([^"]*)"[^>]*>(.*?)</button>`).exec(html) ?? assert.fail(`geen cel [${row}, ${col}]`);
  const [, name = "", content = ""] = found;
  const spans = [...content.matchAll(/<span class="(note[^"]*)"(?: data-person="([^"]*)")?>/g)];
  return {
    name,
    faces: spans.filter(([, all = ""]) => !all.includes("note-more")).map(([, , person = ""]) => person),
    victims: spans.filter(([, all = ""]) => all.includes("note-victim")).map(([, , person = ""]) => person),
    more: [...content.matchAll(/<span class="note note-more">([^<]*)<\/span>/g)].map(([, text = ""]) => text),
    rows: /--rows:(\d)/.exec(content)?.[1] ?? "",
  };
}

/** De vormen van een tekening met hun vulling. */
const shapes = (svg: string): string[] => [...svg.matchAll(/<path d="([^"]*)" fill="(#[^"]*)"[^>]*\/>/g)].map(([, d, fill]) => `${d} ${fill}`);

test("UI-PORTRAIT: bij elke golden fixture is elk gezichtje een uitsnede van het portret van dezelfde persoon, verschilt het van elk ander, en heeft alleen een man een baard (UI-NOTE)", () => {
  assert.ok(FIXTURES.length >= 5);
  for (const { name, puzzle } of FIXTURES) {
    const { persons } = puzzle;
    const [faces, portraits, parts] = [renderFaces(persons), renderPortraits(persons), choosePortraits(persons)];
    assert.equal(faces.length, persons.length, name);
    faces.forEach((face, index) => {
      const own = parts[index] ?? assert.fail();
      const inPortrait = shapes(portraits[index] ?? "");
      assert.ok(shapes(face).length >= 2, `${name}: ${persons[index]?.name}`);
      for (const shape of shapes(face)) assert.ok(inPortrait.includes(shape), `${name}: ${persons[index]?.name}: ${shape}`);
      assert.ok(face.includes(`fill="${own.background}"`) && face.includes(`fill="${own.skin}"`), name);
      if (persons[index]?.gender === "v") assert.equal(own.beard, "none", `${name}: ${persons[index]?.name}`);
    });
    // Geen twee personen hetzelfde kapsel of hoofddeksel of dezelfde achtergrondkleur, en dus geen twee dezelfde gezichtjes.
    assert.equal(new Set(faces).size, persons.length, name);
    assert.equal(new Set(parts.map(({ hairstyle }) => hairstyle)).size, persons.length, name);
    assert.equal(new Set(parts.map(({ background }) => background)).size, persons.length, name);
  }
});

test("UI-NOTE: bij elke golden fixture heeft alleen het gezichtje van het slachtoffer de rand van het slachtoffer, wie het ook is, en blijft het gezichtje van een persoon gelijk als zijn rol verandert", () => {
  for (const { name, puzzle } of FIXTURES) {
    const names = puzzle.persons.map((person) => person.name);
    const victim = puzzle.persons.find(({ role }) => role === "victim")?.name ?? assert.fail();
    // Een cel zonder object en zonder kamernaam die op twee regels kan staan: daar staan alle gezichtjes.
    const long = new Set(longNameCells(puzzle).map(String));
    const free = puzzle.roomGrid.flatMap((row, r) => row.map((_, c): Cell => [r, c])).find((cell) => !long.has(String(cell)) && !puzzle.objects.some(({ cells }) => cells.some(([or, oc]) => or === cell[0] && oc === cell[1]))) ?? assert.fail(name);
    const here = look(puzzle, noted({ [free.join(",")]: [...names].reverse() }), free);
    assert.deepEqual(here.faces, names, name);
    assert.deepEqual(here.victims, [victim], name);
    assert.equal(here.name.endsWith(`met potlood: ${names.slice(0, -1).join(", ")} en ${names.at(-1)}`), true, here.name);
    // Een andere rol geeft hetzelfde gezichtje: de tekening volgt niet uit de rol.
    const swapped = puzzle.persons.map((person, index) => ({ ...person, role: index === 0 ? ("victim" as const) : ("suspect" as const) }));
    assert.deepEqual(renderFaces(swapped), renderFaces(puzzle.persons), name);
  }
});

test("UI-NOTE: het aantal rijen en \"+{n}\" volgen uit de zichtbare notities: een notitie die uit beeld is, telt niet mee en staat ook niet in de naam van de cel", () => {
  const names = LANDHUIS.persons.map(({ name }) => name);
  // [2, 3] is de Hal, met een naam die in één keer past: vier zichtbare notities zijn twee rijen, drie zijn er één.
  const at = (hidden: number): ReturnType<typeof look> => look(LANDHUIS, noted({ "2,3": names.slice(0, 4) }, { placements: new Map(names.slice(0, hidden).map((name, index) => [name, [4 + (index % 2), index] as Cell])) }), [2, 3]);
  assert.deepEqual([at(0).rows, at(0).faces.length], ["2", 4]);
  assert.deepEqual([at(1).rows, at(1).faces], ["1", names.slice(1, 4)]);
  assert.equal(at(1).name.endsWith(`met potlood: ${names.slice(1, 3).join(", ")} en ${names[3]}`), true, at(1).name);
  assert.deepEqual(at(3).faces, names.slice(3, 4));

  // Waar de kamernaam op twee regels kan staan: vier zichtbare notities zijn twee gezichtjes en "+2", drie zijn drie gezichtjes.
  const long: Puzzle = {
    ...LANDHUIS,
    rooms: [...LANDHUIS.rooms, { id: "biljart", name: "Biljartkamer" }],
    roomGrid: LANDHUIS.roomGrid.map((row, r) => row.map((id, c) => (r === 2 && c === 2 ? "biljart" : id))),
  };
  const withHidden = (count: number, hidden: number): ReturnType<typeof look> =>
    look(long, noted({ "2,2": names.slice(0, count) }, { placements: new Map(names.slice(0, hidden).map((name, index) => [name, [4 + (index % 2), index] as Cell])) }), [2, 2]);
  assert.deepEqual([withHidden(5, 0).faces, withHidden(5, 0).more], [names.slice(0, 2), ["+3"]]);
  assert.deepEqual([withHidden(5, 1).faces, withHidden(5, 1).more], [names.slice(1, 3), ["+2"]]);
  assert.deepEqual([withHidden(5, 2).faces, withHidden(5, 2).more], [names.slice(2, 5), []]);
  assert.equal(withHidden(5, 2).rows, "1");
});

test("UI-BOARD: de naam van een cel met zes notities noemt ze alle zes in de volgorde van persons, met een komma en één \"en\"", () => {
  const names = LANDHUIS.persons.map(({ name }) => name);
  const state = noted({ "2,3": [...names].reverse() });
  assert.equal(look(LANDHUIS, state, [2, 3]).name, `Rij 3, kolom 4, Hal, met potlood: ${names.slice(0, 5).join(", ")} en ${names[5]}`);
  // Met een object en een gedimde cel: eerst het object, dan het potlood, dan het dimmen.
  const dimmed = noted({ "1,1": names }, { placements: new Map([["Henk", [1, 4]]]) });
  const bank = look(LANDHUIS, dimmed, [1, 1]);
  const others = names.filter((name) => name !== "Henk");
  assert.equal(bank.name, `Rij 2, kolom 2, Woonkamer, bank, met potlood: ${others.slice(0, -1).join(", ")} en ${others.at(-1)}, rij of kolom bezet`);
});

// --- De plaats van de kamernaam -------------------------------------------------------------------------------------

/** Een puzzel met alleen een rooster van kamer-id's; de kamers heten naar hun id. */
function grid(roomGrid: string[][]): Puzzle {
  const ids = [...new Set(roomGrid.flat())];
  return { rooms: ids.map((id) => ({ id, name: id })), roomGrid } as unknown as Puzzle;
}

test("UI-ROOM: een naam met een breekplek staat op twee regels in de eerste cel van zijn kamer als rechts daarvan de rand van het bord of een andere kamer ligt, en anders op één regel; een naam zonder breekplek altijd op één", () => {
  const lines = (roomGrid: string[][]): Array<[string, number]> => [...roomNameLines(grid(roomGrid))].sort(([a], [b]) => a.localeCompare(b));
  // Rand van het bord rechts, en een kamer van één cel met een andere kamer rechts.
  assert.deepEqual(lines([["Hal", "Logeerkamer"], ["Hal", "Logeerkamer"]]), [["0,0", 1], ["0,1", 2]]);
  assert.deepEqual(lines([["Biljartkamer", "Hal"], ["Biljartkamer", "Hal"]]), [["0,0", 2], ["0,1", 1]]);
  // Zonder breekplek (Hal, Bar, Keuken, Atelier) nooit twee regels, ook niet aan de rand; ook niet met een kamer rechts.
  assert.deepEqual(lines([["Bar", "Keuken"], ["Atelier", "Serre"]]).map(([, count]) => count), [1, 1, 1, 1]);
  // De eerste cel in leesvolgorde, niet de eerste cel van een rij: de kamer begint op [0, 2], en [1, 0] heeft er geen naam.
  assert.deepEqual(lines([["Hal", "Hal", "Bibliotheek"], ["Bibliotheek", "Bibliotheek", "Bibliotheek"]]), [["0,0", 1], ["0,2", 2]]);
  // Loopt de naam over de volgende cel van zijn kamer, dan staat hij daar ook op één regel.
  assert.deepEqual(lines([["Logeerkamer", "Logeerkamer", "Hal"]]), [["0,0", 1], ["0,1", 1], ["0,2", 1]]);
  // Een kamer die onder haar eerste cel doorloopt, maar rechts niets heeft: twee regels.
  assert.deepEqual(lines([["Hal", "Wijnkelder"], ["Hal", "Wijnkelder"]]), [["0,0", 1], ["0,1", 2]]);
});
