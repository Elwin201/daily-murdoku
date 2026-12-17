import { isObjectType, isOccupiable, type ObjectType } from "../model/catalog.js";
import type { Cell, Person, Puzzle } from "../model/puzzle.js";
import { ROOM_PALETTE } from "./board-css.js";
import { chipLabels, renderChip } from "./chip.js";
import { escapeHtml } from "./html.js";
import { objectIcon } from "./object-icons.js";
import { OBJECT_NAMES } from "./object-names.js";
import type { PlayState } from "./play-state.js";

/*
 * De plattegrond (spec §9.2): het bord als HTML, met de nummers langs de rand en de legenda.
 * De stijl staat in board-css.ts.
 *
 * Deze code draait ook in de browser: ze importeert alleen uit src/ui/ en src/model/, en
 * bouwt de HTML als tekst, zonder DOM.
 */

/** UI-COORD: hoe een cel voor de speler heet: "Rij r, kolom c", 1-gebaseerd (R-GRID-3, besluit V39). */
export function cellCoordinate([row, col]: Cell): string {
  return `Rij ${row + 1}, kolom ${col + 1}`;
}

/** Het objecttype op elke cel die een object heeft, met "r,c" als sleutel (R-OBJ-0, R-OBJ-3). */
function objectTypesByCell(puzzle: Puzzle): Map<string, ObjectType> {
  const types = new Map<string, ObjectType>();
  for (const object of puzzle.objects) {
    if (!isObjectType(object.type)) {
      throw new Error(`het objecttype ${JSON.stringify(object.type)} staat niet in de catalogus (R-OBJ-CAT)`);
    }
    for (const [row, col] of object.cells) {
      types.set(`${row},${col}`, object.type);
    }
  }
  return types;
}

/** UI-CHIP: het fiche van elke persoon die volgens de speltoestand op het bord staat, met "r,c" als sleutel. */
function chipsByCell(puzzle: Puzzle, state: PlayState | undefined): Map<string, { person: Person; chip: string }> {
  const chips = new Map<string, { person: Person; chip: string }>();
  if (state === undefined) return chips;
  // Hetzelfde beginstuk als in het dossier: het hangt af van alle namen van de puzzel.
  const labels = chipLabels(puzzle.persons.map((person) => person.name));
  puzzle.persons.forEach((person, index) => {
    const cell = state.placements.get(person.name);
    if (cell !== undefined) {
      chips.set(`${cell[0]},${cell[1]}`, { person, chip: renderChip(person, labels[index] ?? person.name) });
    }
  });
  return chips;
}

/** De nummers 1 tot en met N van een as (UI-AXIS). Het zijn geen knoppen; de cellen noemen hun coördinaat zelf. */
function axis(className: string, size: number): string {
  const numbers = Array.from({ length: size }, (_, index) => `<span>${index + 1}</span>`).join("");
  return `<div class="axis ${className}" aria-hidden="true">${numbers}</div>`;
}

/**
 * De plattegrond van een puzzel als HTML (spec §9.2). Zonder `state` staat er niemand op het
 * bord; met `state` staan de personen uit de speltoestand erop (play-state.ts).
 *
 * - UI-BOARD: `N × N` knoppen met class `cell`, in leesvolgorde, met `data-row` en `data-col`
 *   (0-gebaseerd, zoals in het formaat). De toegankelijke naam (`aria-label`) noemt de
 *   coördinaat (UI-COORD), de kamer, het object en de persoon die er staat, voor zover die
 *   er zijn, gescheiden door ", ".
 * - UI-CHIP: een cel waar een persoon staat bevat zijn fiche (`.chip`), hetzelfde als in het
 *   dossier.
 * - UI-AXIS: de kolomnummers in `.axis-cols` en de rijnummers in `.axis-rows`.
 * - UI-ROOM: de kamernaam als `.room-name` in de eerste cel van de kamer in leesvolgorde; een
 *   cel van kamer `i` heeft de class `room-color-{i mod 8}`. `--room-run` op de naam is het
 *   aantal cellen van de kamer vanaf die cel naar rechts: zo breed mag de naam worden.
 * - UI-WALL: een cel heeft `wall-top` als de cel erboven in een andere kamer ligt en
 *   `wall-left` als de cel links ervan in een andere kamer ligt. De rand rond het bord is van
 *   `.board` zelf.
 * - UI-ICON: een cel met een object bevat het icoon van zijn type (`svg` met `data-icon`).
 * - UI-BLOCK: een cel met een blokkerend object heeft de class `blocked`, en haar naam eindigt
 *   op "hier kan niemand staan". Na het bord volgt de legenda (`.legend`).
 *
 * De puzzel moet structureel geldig zijn (V-STRUCT). Verwijst een cel naar een kamer die niet
 * in `rooms` staat, of heeft een object een type buiten de catalogus, dan gooit de functie een
 * fout: er komt geen half bord terug. De puzzel en de toestand veranderen niet.
 */
export function renderBoard(puzzle: Puzzle, state?: PlayState): string {
  const size = puzzle.size;
  const roomIndexById = new Map(puzzle.rooms.map((room, index) => [room.id, index]));
  const objectTypes = objectTypesByCell(puzzle);
  const chips = chipsByCell(puzzle, state);
  const roomIdAt = (row: number, col: number): string | undefined => puzzle.roomGrid[row]?.[col];
  const namedRooms = new Set<number>();

  const cells: string[] = [];
  for (let row = 0; row < size; row++) {
    for (let col = 0; col < size; col++) {
      const roomId = roomIdAt(row, col);
      const roomIndex = roomId === undefined ? undefined : roomIndexById.get(roomId);
      const room = roomIndex === undefined ? undefined : puzzle.rooms[roomIndex];
      if (roomIndex === undefined || room === undefined) {
        throw new Error(`cel [${row}, ${col}] verwijst naar ${JSON.stringify(roomId)}: dat is geen kamer-id uit rooms`);
      }
      const objectType = objectTypes.get(`${row},${col}`);
      const blocked = objectType !== undefined && !isOccupiable(objectType);
      const occupant = chips.get(`${row},${col}`);

      // UI-ROOM: kamer i krijgt kleur i mod 8 uit het palet (besluit V62).
      const classes = ["cell", `room-color-${roomIndex % ROOM_PALETTE.length}`];
      // Een muur is de grens tussen twee buurcellen van verschillende kamers (§4.1). Objecten zijn geen muur.
      if (row > 0 && roomIdAt(row - 1, col) !== roomId) classes.push("wall-top");
      if (col > 0 && roomIdAt(row, col - 1) !== roomId) classes.push("wall-left");
      if (blocked) classes.push("blocked");

      const name = [cellCoordinate([row, col]), room.name];
      if (objectType !== undefined) name.push(OBJECT_NAMES[objectType]);
      if (occupant !== undefined) name.push(occupant.person.name);
      if (blocked) name.push("hier kan niemand staan");

      // De cellen komen in leesvolgorde langs: de eerste cel van een kamer krijgt de naam.
      const showName = !namedRooms.has(roomIndex);
      namedRooms.add(roomIndex);

      // De naam mag doorlopen over de cellen van dezelfde kamer rechts van deze cel, niet verder.
      let run = 1;
      while (showName && col + run < size && roomIdAt(row, col + run) === roomId) run++;

      const content = [
        showName ? `<span class="room-name" style="--room-run:${run}">${escapeHtml(room.name)}</span>` : "",
        objectType === undefined ? "" : objectIcon(objectType),
        occupant === undefined ? "" : occupant.chip,
      ].join("");
      cells.push(
        `<button type="button" class="${classes.join(" ")}" data-row="${row}" data-col="${col}" aria-label="${escapeHtml(name.join(", "))}">${content}</button>`,
      );
    }
  }

  return [
    '<section class="board-section" aria-label="Plattegrond">',
    `<div class="board-frame" style="--board-size:${size}">`,
    axis("axis-cols", size),
    axis("axis-rows", size),
    `<div class="board">`,
    ...cells,
    "</div>",
    "</div>",
    '<ul class="legend">',
    '<li><span class="legend-swatch legend-blocked" aria-hidden="true"></span>Hier kan niemand staan</li>',
    '<li><span class="legend-swatch legend-wall" aria-hidden="true"></span>Muur tussen kamers</li>',
    "</ul>",
    "</section>",
    "",
  ].join("\n");
}
