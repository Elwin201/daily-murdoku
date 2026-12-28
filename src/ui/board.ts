import { isObjectType, isOccupiable, type ObjectType } from "../model/catalog.js";
import type { Cell, Person, Puzzle } from "../model/puzzle.js";
import { ROOM_PALETTE } from "./board-css.js";
import { BOARD_VIEWS, renderBoardDrawing } from "./board-drawing.js";
import { type BoardProjection, projectBoard } from "./board-projection.js";
import { chipLabels, renderChip } from "./chip.js";
import { escapeHtml } from "./html.js";
import { objectIcon } from "./object-icons.js";
import { OBJECT_NAMES } from "./object-names.js";
import type { PlayState } from "./play-state.js";
import { SOFT_HYPHEN, breakableRoomName } from "./room-name.js";

/*
 * De plattegrond (spec §9.2): het schuine bord als HTML, met de nummers op de rand en de legenda.
 *
 * `.board` heeft van achter naar voor: de tekening van plateau, vloer, arcering, lijnen en muren
 * (board-drawing.ts, in twee beelden), de nummers, een knop per cel en de kamernamen. Een knop is
 * met `clip-path` uitgesneden in de vorm van haar cel, uit hetzelfde rekenmodel als de tekening:
 * klikvlak en getekende cel vallen samen (UI-VIEW). De stijl staat in board-css.ts.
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

/** De plaatsen op het bord in de twee beelden (`BOARD_VIEWS`): die van een smal en die van een breed bord. */
type Projections = readonly [narrow: BoardProjection, wide: BoardProjection];

/** Een getal met hoogstens drie decimalen: bij een bord van 600 pixels breed minder dan 0,01 pixel. */
const round = (value: number): number => Number(value.toFixed(3));

/**
 * Een plaats op het bord als CSS-variabelen, in procenten: `--n-…` voor een smal en `--w-…` voor een
 * breed bord. board-css.ts kiest er een van. `place` geeft de waarden per beeld.
 */
function placeStyle(projections: Projections, place: (projection: BoardProjection) => Record<string, number>): string {
  return ["n", "w"]
    .flatMap((prefix, index) => Object.entries(place(projections[index] as BoardProjection)).map(([name, value]) => `--${prefix}-${name}:${round(value)}%`))
    .join(";");
}

/**
 * UI-VIEW: hoe ver een cel doorloopt onder de cel rechts en de cel eronder, in procenten van het
 * bord: ongeveer een tiende pixel. De browser rondt elke plaats af op 1/64 pixel, dus zonder die
 * overlap kan er een spleetje tussen twee klikvlakken vallen. De latere cel ligt boven, dus de grens
 * blijft waar hij getekend is. Langs de rand van de speelvloer loopt een cel net zo ver door.
 */
const OVERLAP = 0.02;

/** Een punt in procenten van het bord. */
interface Percent {
  readonly x: number;
  readonly y: number;
}

/**
 * UI-VIEW: de vorm van cel `[row, col]`: de rechthoek eromheen (x, y, w en h, in procenten van het
 * bord) en daarbinnen de vier hoeken. De boven- en onderkant lopen horizontaal, dus van een hoek is
 * alleen de plaats langs de breedte nodig: tl, tr, br en bl, in procenten van die rechthoek.
 */
function cellShape({ cells, width, height }: BoardProjection, row: number, col: number): Record<string, number> {
  const quad = cells[row]?.[col];
  if (quad === undefined) throw new Error(`cel [${row}, ${col}] ligt niet op het bord`);
  const [tl, tr, br, bl] = quad.map(({ x, y }) => ({ x: (x / width) * 100, y: (y / height) * 100 })) as [Percent, Percent, Percent, Percent];
  const left = col === 0 ? OVERLAP : 0;
  const top = row === 0 ? OVERLAP : 0;
  const x = Math.min(tl.x, bl.x) - left;
  const y = tl.y - top;
  const w = Math.max(tr.x, br.x) + OVERLAP - x;
  const along = (value: number): number => ((value - x) / w) * 100;
  return { x, y, w, h: bl.y + OVERLAP - y, tl: along(tl.x - left), tr: along(tr.x + OVERLAP), br: along(br.x + OVERLAP), bl: along(bl.x - left) };
}

/**
 * De nummers 1 tot en met N van een as (UI-AXIS), op de houten rand. Het zijn geen
 * knoppen; de cellen noemen hun coördinaat zelf. `at` geeft de plaats van een nummer, in cellen.
 */
function axis(className: string, projections: Projections, at: (index: number, rim: number) => [x: number, y: number]): string {
  const numbers = projections[0].cells.map((_, index) => {
    const style = placeStyle(projections, (projection) => {
      const { x, y } = projection.project(...at(index, projection.rim));
      return { x: (x / projection.width) * 100, y: (y / projection.height) * 100 };
    });
    return `<span style="${style}">${index + 1}</span>`;
  });
  return `<div class="axis ${className}" aria-hidden="true">${numbers.join("")}</div>`;
}

/**
 * UI-ROOM: de zichtbare kamernaam, linksboven in cel `[row, col]`. Hij mag doorlopen over `run` cellen
 * van zijn kamer. Het vak van de naam (x, y en w) begint rechts van de schuine linkerkant van die cel.
 */
function roomLabel(name: string, projections: Projections, row: number, col: number, run: number): string {
  const style = placeStyle(projections, ({ cells, width, height }) => {
    const [first, last] = [cells[row]?.[col], cells[row]?.[col + run - 1]];
    if (first === undefined || last === undefined) throw new Error(`cel [${row}, ${col}] ligt niet op het bord`);
    // Het smalste deel van de cellen over hun bovenste helft: daar staat de naam.
    const halfway = (top: number, bottom: number): number => (top + bottom) / 2;
    const left = Math.max(first[0].x, halfway(first[0].x, first[3].x));
    const right = Math.min(last[1].x, halfway(last[1].x, last[2].x));
    return { x: (left / width) * 100, y: (first[0].y / height) * 100, w: ((right - left) / width) * 100 };
  });
  return `<span class="room-name" style="${style}">${escapeHtml(breakableRoomName(name))}</span>`;
}

/** UI-AXIS: hoe ver een nummer van de speelvloer staat, als deel van de houten rand: het midden van het hout naast de muur. */
const AXIS_AT = 0.55;

/** UI-CROSS: het kruis over een doorgestreepte cel, in een vak dat met de cel meeschaalt. */
const CROSS = '<svg class="cross" aria-hidden="true" viewBox="0 0 100 100" preserveAspectRatio="none"><path d="M27 27L73 73M73 27L27 73"/></svg>';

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
 * - UI-VIEW: de vorm van een cel staat op de knop als CSS-variabelen, voor een smal en voor een
 *   breed bord (`cellShape`).
 * - UI-AXIS: de kolomnummers in `.axis-cols` en de rijnummers in `.axis-rows`.
 * - UI-ROOM, UI-WALL: de kleur van elke kamer, de muren en de dunne lijnen staan in de tekening
 *   (`.board-drawing`). De kamernamen (`.room-name`) staan in `.room-names`, na de knoppen: zo ligt
 *   een naam boven alles en kan hij over de cellen van zijn kamer doorlopen. Een klik erop gaat
 *   naar de cel eronder. Het zijn versieringen voor een schermlezer: de cellen noemen hun kamer zelf.
 *   Een cel waarin de naam misschien op twee regels staat, heeft de class `long-name`.
 * - UI-ICON: een cel met een object bevat het icoon van zijn type (`svg` met `data-icon`).
 * - UI-BLOCK: een cel met een blokkerend object heeft de class `blocked` en is in de tekening
 *   gearceerd, en haar naam eindigt op "hier kan niemand staan". Na het bord volgt de legenda (`.legend`).
 * - UI-DIM: staat een persoon op een cel, dan heeft elke andere cel in zijn rij en in zijn
 *   kolom de class `dimmed`, ongeacht haar object, en noemt haar naam "rij of kolom bezet". Ook
 *   een cel waar zelf iemand staat is gedimd als er een ander in haar rij of kolom staat. De
 *   legenda verklaart het dimmen ("Rij of kolom al bezet").
 * - UI-CROSS: een doorgestreepte cel heeft de class `crossed` en een kruis (`svg.cross`), en haar naam eindigt op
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

  const projections: Projections = [projectBoard(size, BOARD_VIEWS[0].width), projectBoard(size, BOARD_VIEWS[1].width)];
  const blockedCells: Cell[] = [];
  const roomNames: string[] = [];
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

      const classes = ["cell"];
      if (blocked) classes.push("blocked");
      if (dimmed) classes.push("dimmed");
      if (crossed) classes.push("crossed");

      // UI-A11Y: wat de speler aan arcering, dimmen en doorstrepen ziet, staat ook in de naam.
      // Een doorgestreepte cel is nooit blokkerend (UI-CROSS): de naam eindigt op een van beide.
      const name = [cellCoordinate([row, col]), room.name];
      if (objectType !== undefined) name.push(OBJECT_NAMES[objectType]);
      if (occupant !== undefined) name.push(occupant.person.name);
      if (dimmed) name.push("rij of kolom bezet");
      if (blocked) blockedCells.push([row, col]);
      if (blocked) name.push("hier kan niemand staan");
      if (crossed) name.push("doorgestreept");

      // De cellen komen in leesvolgorde langs: in de eerste cel van een kamer staat de naam. Die mag
      // doorlopen over de cellen van dezelfde kamer rechts van deze cel, niet verder.
      if (!namedRooms.has(roomIndex)) {
        namedRooms.add(roomIndex);
        let run = 1;
        while (col + run < size && roomIdAt(row, col + run) === roomId) run++;
        roomNames.push(roomLabel(room.name, projections, row, col, run));
        if (run === 1 && breakableRoomName(room.name).includes(SOFT_HYPHEN)) classes.push("long-name");
      }

      const content = [
        objectType === undefined ? "" : objectIcon(objectType),
        occupant === undefined ? "" : occupant.chip,
        crossed ? CROSS : "",
      ].join("");
      const shape = placeStyle(projections, (projection) => cellShape(projection, row, col));
      cells.push(
        `<button type="button" class="${classes.join(" ")}" data-row="${row}" data-col="${col}" aria-label="${escapeHtml(name.join(", "))}" tabindex="${row === stopRow && col === stopCol ? 0 : -1}" style="${shape}">${content}</button>`,
      );
    }
  }

  return [
    '<section class="board-section" aria-label="Plattegrond">',
    '<div class="board-frame">',
    '<div class="board">',
    ...BOARD_VIEWS.map((view) => renderBoardDrawing(puzzle, view, ROOM_PALETTE.length, blockedCells)),
    axis("axis-cols", projections, (index, rim) => [index + 0.5, -rim * AXIS_AT]),
    axis("axis-rows", projections, (index, rim) => [-rim * AXIS_AT, index + 0.5]),
    ...cells,
    `<div class="room-names" aria-hidden="true">${roomNames.join("")}</div>`,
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
