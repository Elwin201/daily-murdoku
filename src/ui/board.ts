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

/** De sleutel van een cel in een verzameling of een tabel: "r,c", 0-gebaseerd zoals in het formaat. */
export function cellKey([row, col]: Cell): string {
  return `${row},${col}`;
}

/** Ligt de cel op een bord van `size × size`? */
function isOnBoard([row, col]: Cell, size: number): boolean {
  return Number.isInteger(row) && Number.isInteger(col) && row >= 0 && row < size && col >= 0 && col < size;
}

/** Het objecttype op elke cel die een object heeft, met `cellKey` als sleutel (R-OBJ-0, R-OBJ-3). */
function objectTypesByCell(puzzle: Puzzle): Map<string, ObjectType> {
  const types = new Map<string, ObjectType>();
  for (const object of puzzle.objects) {
    if (!isObjectType(object.type)) {
      throw new Error(`het objecttype ${JSON.stringify(object.type)} staat niet in de catalogus (R-OBJ-CAT)`);
    }
    for (const cell of object.cells) {
      types.set(cellKey(cell), object.type);
    }
  }
  return types;
}

/** UI-CHIP: het fiche van elke persoon die volgens de speltoestand op het bord staat, met `cellKey` als sleutel. */
function chipsByCell(puzzle: Puzzle, state: PlayState | undefined): Map<string, { person: Person; cell: Cell; chip: string }> {
  const chips = new Map<string, { person: Person; cell: Cell; chip: string }>();
  if (state === undefined) return chips;
  // Hetzelfde beginstuk als in het dossier: het hangt af van alle namen van de puzzel.
  const labels = chipLabels(puzzle.persons.map((person) => person.name));
  puzzle.persons.forEach((person, index) => {
    const cell = state.placements.get(person.name);
    if (cell !== undefined) {
      chips.set(cellKey(cell), { person, cell, chip: renderChip(person, labels[index] ?? person.name) });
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
 * - UI-DIM: staat een persoon op een cel, dan heeft elke andere cel in zijn rij en in zijn
 *   kolom de class `dimmed`, ongeacht haar object, en noemt haar naam "rij of kolom bezet". Ook
 *   een cel waar zelf iemand staat is gedimd als er een ander in haar rij of kolom staat. De
 *   legenda verklaart het dimmen ("Rij of kolom al bezet").
 * - UI-CROSS: een doorgestreepte cel heeft de class `crossed`, en haar naam eindigt op
 *   "doorgestreept".
 * - UI-KEYS: het bord is één tabstop (roving tabindex): cel `tabStop` heeft `tabindex="0"`,
 *   elke andere cel `tabindex="-1"`. Zonder `tabStop`, of met een cel buiten het bord, is dat
 *   [0, 0]. De pijltjestoetsen verplaatsen de tabstop in de browser (board-keys.ts, play.ts).
 *
 * De puzzel moet structureel geldig zijn (V-STRUCT). Verwijst een cel naar een kamer die niet
 * in `rooms` staat, of heeft een object een type buiten de catalogus, dan gooit de functie een
 * fout: er komt geen half bord terug. De puzzel en de toestand veranderen niet.
 */
export function renderBoard(puzzle: Puzzle, state?: PlayState, tabStop?: Cell): string {
  const size = puzzle.size;
  // UI-KEYS: de ene cel die met Tab te bereiken is. Ligt `tabStop` niet op het bord, dan [0, 0].
  const [stopRow, stopCol] = tabStop !== undefined && isOnBoard(tabStop, size) ? tabStop : [0, 0];
  const roomIndexById = new Map(puzzle.rooms.map((room, index) => [room.id, index]));
  const objectTypes = objectTypesByCell(puzzle);
  const chips = chipsByCell(puzzle, state);
  const roomIdAt = (row: number, col: number): string | undefined => puzzle.roomGrid[row]?.[col];
  const namedRooms = new Set<number>();
  // UI-DIM: hoeveel personen er in elke rij en in elke kolom staan.
  const inRow = new Array<number>(size).fill(0);
  const inCol = new Array<number>(size).fill(0);
  for (const { cell: [row, col] } of chips.values()) {
    inRow[row] = (inRow[row] ?? 0) + 1;
    inCol[col] = (inCol[col] ?? 0) + 1;
  }

  const cells: string[] = [];
  for (let row = 0; row < size; row++) {
    for (let col = 0; col < size; col++) {
      const roomId = roomIdAt(row, col);
      const roomIndex = roomId === undefined ? undefined : roomIndexById.get(roomId);
      const room = roomIndex === undefined ? undefined : puzzle.rooms[roomIndex];
      if (roomIndex === undefined || room === undefined) {
        throw new Error(`cel [${row}, ${col}] verwijst naar ${JSON.stringify(roomId)}: dat is geen kamer-id uit rooms`);
      }
      const key = cellKey([row, col]);
      const objectType = objectTypes.get(key);
      const blocked = objectType !== undefined && !isOccupiable(objectType);
      const occupant = chips.get(key);
      // UI-DIM: gedimd als er iemand op een andere cel van deze rij of deze kolom staat.
      const here = occupant === undefined ? 0 : 1;
      const dimmed = (inRow[row] ?? 0) > here || (inCol[col] ?? 0) > here;
      const crossed = state?.crossed.has(key) === true;

      // UI-ROOM: kamer i krijgt kleur i mod 8 uit het palet (besluit V62).
      const classes = ["cell", `room-color-${roomIndex % ROOM_PALETTE.length}`];
      // Een muur is de grens tussen twee buurcellen van verschillende kamers (§4.1). Objecten zijn geen muur.
      if (row > 0 && roomIdAt(row - 1, col) !== roomId) classes.push("wall-top");
      if (col > 0 && roomIdAt(row, col - 1) !== roomId) classes.push("wall-left");
      if (blocked) classes.push("blocked");
      if (dimmed) classes.push("dimmed");
      if (crossed) classes.push("crossed");

      // UI-A11Y: wat de speler aan arcering, dimmen en doorstrepen ziet, staat ook in de naam.
      // Een doorgestreepte cel is nooit blokkerend (UI-CROSS): de naam eindigt op een van beide.
      const name = [cellCoordinate([row, col]), room.name];
      if (objectType !== undefined) name.push(OBJECT_NAMES[objectType]);
      if (occupant !== undefined) name.push(occupant.person.name);
      if (dimmed) name.push("rij of kolom bezet");
      if (blocked) name.push("hier kan niemand staan");
      if (crossed) name.push("doorgestreept");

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
        `<button type="button" class="${classes.join(" ")}" data-row="${row}" data-col="${col}" aria-label="${escapeHtml(name.join(", "))}" tabindex="${row === stopRow && col === stopCol ? 0 : -1}">${content}</button>`,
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
    '<li><span class="legend-swatch legend-dimmed" aria-hidden="true"></span>Rij of kolom al bezet</li>',
    "</ul>",
    "</section>",
    "",
  ].join("\n");
}
