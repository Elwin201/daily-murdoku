import { isObjectType, isOccupiable, type ObjectType } from "../model/catalog.js";
import type { Cell, Person, Puzzle } from "../model/puzzle.js";
import { BOARD_VIEWS, renderBoardDrawing, woodMiddle } from "./board-drawing.js";
import { type BoardProjection, projectBoard } from "./board-projection.js";
import { cellKey } from "./cell-key.js";
import { chipLabels, renderChip } from "./chip.js";
import { escapeHtml } from "./html.js";
import { nameList, renderNotes, visibleNotes } from "./notes.js";
import { OBJECT_NAMES } from "./object-names.js";
import type { HintMark, PlayState } from "./play-state.js";
import { renderPortraits } from "./portrait.js";
import { type RoomStart, breakableRoomName, longNameCells, roomNameLines, roomStarts } from "./room-name.js";

/*
 * De plattegrond (spec §9.2): het schuine bord als HTML, met de nummers op de rand, en apart de
 * legenda.
 *
 * `.board` heeft van achter naar voor:
 *
 * 1. de tekening (board-drawing.ts, in twee beelden): plateau, vloer, vloerpatroon, arcering, dunne
 *    lijnen, muren en meubels;
 * 2. de nummers op de rand;
 * 3. per cel een knop, met daarin de dimlaag, de markering, de pion of de gezichtjes, het kruis en de focusrand;
 * 4. de kamernamen.
 *
 * Een meubel kan over twee cellen staan en is dus één tekening onder de cellen (UI-ICON). Wat per cel
 * verandert, ligt erboven in de knop van die cel: zo gaat het dimmen over het meubel heen, ook als
 * maar een van de twee cellen gedimd is (UI-DIM), en liggen pion en kruis erop (UI-CHIP, UI-CROSS).
 * Een knop is met `clip-path` uitgesneden in de vorm van haar cel, uit hetzelfde rekenmodel als de
 * tekening: klikvlak en getekende cel vallen samen (UI-VIEW). De stijl staat in board-css.ts.
 *
 * De tekening, de nummers en de kamernamen hangen alleen van de puzzel af. Tijdens het spelen tekent
 * de browser daarom alleen de cellen opnieuw (`renderCells`), en de vier regels van de legenda
 * (`renderLegend`, UI-MARK).
 *
 * Deze code draait ook in de browser: ze importeert alleen uit src/ui/ en src/model/, en
 * bouwt de HTML als tekst, zonder DOM.
 */

/** UI-COORD: hoe een cel voor de speler heet: "Rij r, kolom c", 1-gebaseerd (R-GRID-3, besluit V39). */
export function cellCoordinate([row, col]: Cell): string {
  return `Rij ${row + 1}, kolom ${col + 1}`;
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

/** UI-CHIP: de pion van elke persoon die volgens de speltoestand op het bord staat, met `cellKey` als sleutel. */
function chipsByCell(puzzle: Puzzle, state: PlayState | undefined): Map<string, { person: Person; cell: Cell; chip: string }> {
  const chips = new Map<string, { person: Person; cell: Cell; chip: string }>();
  if (state === undefined) return chips;
  // Letters en gezicht hangen af van alle personen van de puzzel, ook van wie niet op het bord staat. Zo heeft
  // iemand hier hetzelfde gezicht als op zijn kaart in het dossier (UI-PORTRAIT).
  const labels = chipLabels(puzzle.persons.map((person) => person.name));
  const portraits = renderPortraits(puzzle.persons);
  puzzle.persons.forEach((person, index) => {
    const cell = state.placements.get(person.name);
    if (cell !== undefined) {
      chips.set(cellKey(cell), { person, cell, chip: renderChip(person, labels[index] ?? person.name, portraits[index] ?? "") });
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
 * knoppen; de cellen noemen hun coördinaat zelf. `at` geeft de plaats van een nummer op het bord, in cellen:
 * midden op het hout (`woodMiddle`).
 */
function axis(className: string, projections: Projections, at: (index: number, projection: BoardProjection) => [x: number, y: number]): string {
  const numbers = projections[0].cells.map((_, index) => {
    const style = placeStyle(projections, (projection) => {
      const { x, y } = projection.project(...at(index, projection));
      return { x: (x / projection.width) * 100, y: (y / projection.height) * 100 };
    });
    return `<span style="${style}">${index + 1}</span>`;
  });
  return `<div class="axis ${className}" aria-hidden="true">${numbers.join("")}</div>`;
}

/**
 * UI-ROOM: de zichtbare kamernaam, linksboven in de eerste cel van zijn kamer. Het vak van de naam (x, y en
 * w) begint rechts van de schuine linkerkant van die cel.
 */
function roomLabel({ name, cell: [row, col], run }: RoomStart, projections: Projections): string {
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

/** UI-CROSS: het kruis over een doorgestreepte cel, in een vak dat met de cel meeschaalt. */
const CROSS = '<svg class="cross" aria-hidden="true" viewBox="0 0 100 100" preserveAspectRatio="none"><path d="M27 27L73 73M73 27L27 73"/></svg>';

/**
 * UI-MARK: het teken op een gemarkeerde cel, per beeld (`BOARD_VIEWS`): de vorm van de cel (`.mark-cell`) en daarop
 * strepen langs haar vier zijden. De hoeken komen uit `cellShape`. Elke zijde loopt van haar twee hoeken naar het
 * midden: zo begint er in elke hoek een streep en zijn de hoeken overal gelijk.
 */
function markSign(projections: Projections, row: number, col: number): string {
  const views = projections.map((projection, index) => {
    const { tl = 0, tr = 0, br = 0, bl = 0 } = cellShape(projection, row, col);
    const corners = [[tl, 0], [tr, 0], [br, 100], [bl, 100]].map(([x = 0, y = 0]) => [round(x), y] as const);
    const sides = corners.map(([x, y], corner) => {
      const [toX, toY] = corners[(corner + 1) % 4] ?? [x, y];
      const middle = `L${round((x + toX) / 2)} ${(y + toY) / 2}`;
      return `M${x} ${y}${middle}M${toX} ${toY}${middle}`;
    });
    const shape = corners.map((corner) => corner.join(" ")).join("L");
    return `<g class="view-${BOARD_VIEWS[index]?.name}"><path class="mark-cell" d="M${shape}Z"/><path d="${sides.join("")}"/></g>`;
  });
  return `<svg class="mark" aria-hidden="true" viewBox="0 0 100 100" preserveAspectRatio="none">${views.join("")}</svg>`;
}

/** UI-MARK: wat een gemarkeerde cel betekent, in haar naam en in de legenda. */
const markText = ({ person }: HintMark): string => `ier kan ${person} nog staan`;

/** Het bord in de twee beelden. */
function boardProjections(size: number): Projections {
  return [projectBoard(size, BOARD_VIEWS[0].width), projectBoard(size, BOARD_VIEWS[1].width)];
}

/**
 * De cellen van de plattegrond als HTML (`div.cells`): alles wat tijdens het spelen verandert. Zonder
 * `state` staat er niemand op het bord; met `state` staan de personen uit de speltoestand erop
 * (play-state.ts).
 *
 * - UI-BOARD: `N × N` knoppen met class `cell`, in leesvolgorde, met `data-row` en `data-col`
 *   (0-gebaseerd, zoals in het formaat). De toegankelijke naam (`aria-label`) noemt de
 *   coördinaat (UI-COORD), de kamer, het object en de persoon die er staat, voor zover die
 *   er zijn, gescheiden door ", ".
 * - UI-CHIP: een cel waar een persoon staat bevat zijn pion (`.chip`), met het gezicht van zijn kaart
 *   in het dossier (UI-PORTRAIT). De pion is een los onderdeel van de cel (chip.ts).
 * - UI-NOTE: een cel met zichtbare notities bevat hun gezichtjes (`.notes`, `renderNotes` in notes.ts), en haar naam
 *   noemt ze: "met potlood: Julia en Lotte".
 * - UI-VIEW: de vorm van een cel staat op de knop als CSS-variabelen, voor een smal en voor een
 *   breed bord (`cellShape`).
 * - UI-ICON: een cel met een object heeft de class `furnished`. Een pion staat daar iets hoger.
 * - UI-ROOM: de cel met de kamernaam heeft de class `named`, en als die naam er misschien op twee regels
 *   staat ook `long-name`. Een pion is daar kleiner.
 * - UI-BLOCK: een cel met een blokkerend object heeft de class `blocked`, en haar naam eindigt op
 *   "hier kan niemand staan".
 * - UI-DIM: staat een persoon op een cel, dan heeft elke andere cel in zijn rij en in zijn
 *   kolom de class `dimmed`, ongeacht haar object, en noemt haar naam "rij of kolom bezet". Ook
 *   een cel waar zelf iemand staat is gedimd als er een ander in haar rij of kolom staat.
 * - UI-CROSS: een doorgestreepte cel heeft de class `crossed` en een kruis (`svg.cross`), en haar naam eindigt op
 *   "doorgestreept".
 * - UI-MARK: een cel uit `mark` (`hintMark` in play-state.ts) heeft de class `marked` en een teken
 *   (`svg.mark`), en haar naam eindigt op "hier kan {X} nog staan".
 * - UI-KEYS: het bord is één tabstop (roving tabindex): cel `tabStop` heeft `tabindex="0"`,
 *   elke andere cel `tabindex="-1"`. Zonder `tabStop`, of met een cel buiten het bord, is dat
 *   [0, 0]. De pijltjestoetsen verplaatsen de tabstop in de browser (board-keys.ts, play.ts).
 *
 * De eisen aan de puzzel zijn die van `renderBoard`.
 */
export function renderCells(puzzle: Puzzle, state?: PlayState, tabStop?: Cell, mark?: HintMark): string {
  const size = puzzle.size;
  // UI-KEYS: de ene cel die met Tab te bereiken is. Ligt `tabStop` niet op het bord, dan [0, 0].
  const [stopRow, stopCol] = tabStop !== undefined && isOnBoard(tabStop, size) ? tabStop : [0, 0];
  const roomNames = new Map(puzzle.rooms.map((room) => [room.id, room.name]));
  const objectTypes = objectTypesByCell(puzzle);
  const chips = chipsByCell(puzzle, state);
  const marks = new Set(mark?.remaining.map(cellKey));
  const named = new Set(roomStarts(puzzle).map(({ cell }) => cellKey(cell)));
  const longNames = new Set(longNameCells(puzzle).map(cellKey));
  const nameLines = roomNameLines(puzzle);
  // UI-DIM: hoeveel personen er in elke rij en in elke kolom staan.
  const inRow = new Array<number>(size).fill(0);
  const inCol = new Array<number>(size).fill(0);
  for (const { cell: [row, col] } of chips.values()) {
    inRow[row] = (inRow[row] ?? 0) + 1;
    inCol[col] = (inCol[col] ?? 0) + 1;
  }

  const projections = boardProjections(size);
  const cells: string[] = [];
  for (let row = 0; row < size; row++) {
    for (let col = 0; col < size; col++) {
      const key = cellKey([row, col]);
      const objectType = objectTypes.get(key);
      const blocked = objectType !== undefined && !isOccupiable(objectType);
      const occupant = chips.get(key);
      // UI-DIM: gedimd als er iemand op een andere cel van deze rij of deze kolom staat.
      const here = occupant === undefined ? 0 : 1;
      const dimmed = (inRow[row] ?? 0) > here || (inCol[col] ?? 0) > here;
      const crossed = state?.crossed.has(key) === true;
      const noted = state === undefined ? [] : visibleNotes(puzzle, state, [row, col]);

      const classes = ["cell"];
      if (blocked) classes.push("blocked");
      if (dimmed) classes.push("dimmed");
      if (crossed) classes.push("crossed");
      if (marks.has(key)) classes.push("marked");
      if (objectType !== undefined) classes.push("furnished");
      if (named.has(key)) classes.push("named");
      if (longNames.has(key)) classes.push("long-name");

      // UI-A11Y: wat de speler aan arcering, dimmen en doorstrepen ziet, staat ook in de naam.
      // Een doorgestreepte cel is nooit blokkerend (UI-CROSS): de naam eindigt op een van beide.
      const name = [cellCoordinate([row, col]), roomNames.get(puzzle.roomGrid[row]?.[col] ?? "") ?? ""];
      if (objectType !== undefined) name.push(OBJECT_NAMES[objectType]);
      if (occupant !== undefined) name.push(occupant.person.name);
      if (noted.length > 0) name.push(`met potlood: ${nameList(noted)}`);
      if (dimmed) name.push("rij of kolom bezet");
      if (blocked) name.push("hier kan niemand staan");
      if (crossed) name.push("doorgestreept");
      if (mark !== undefined && marks.has(key)) name.push(`h${markText(mark)}`);

      const content = [marks.has(key) ? markSign(projections, row, col) : "", occupant === undefined ? "" : occupant.chip, renderNotes(puzzle.persons, noted, nameLines.get(key) ?? 0), crossed ? CROSS : ""].join("");
      const shape = placeStyle(projections, (projection) => cellShape(projection, row, col));
      cells.push(
        `<button type="button" class="${classes.join(" ")}" data-row="${row}" data-col="${col}" aria-label="${escapeHtml(name.join(", "))}" tabindex="${row === stopRow && col === stopCol ? 0 : -1}" style="${shape}">${content}</button>`,
      );
    }
  }
  return ['<div class="cells">', ...cells, "</div>"].join("\n");
}

/**
 * De legenda (`.legend`): de arcering en de muur (UI-BLOCK), het dimmen (UI-DIM) en, zolang er vakken
 * gemarkeerd zijn, de markering `mark` (UI-MARK). De stijl houdt voor die laatste regel de plaats vrij:
 * zo verspringt wat eronder staat niet.
 */
export function renderLegend(mark?: HintMark): string {
  const item = (swatch: string, text: string): string => `<li><span class="legend-swatch legend-${swatch}" aria-hidden="true"></span>${escapeHtml(text)}</li>`;
  return [
    '<ul class="legend">',
    item("blocked", "Hier kan niemand staan"),
    item("wall", "Muur tussen kamers"),
    item("dimmed", "Rij of kolom al bezet"),
    ...(mark === undefined ? [] : [item("marked", `H${markText(mark)}`)]),
    "</ul>",
  ].join("\n");
}

/**
 * De plattegrond van een puzzel als HTML (spec §9.2), met de cellen van `renderCells` in de
 * speltoestand `state`.
 *
 * - UI-AXIS: de kolomnummers in `.axis-cols` en de rijnummers in `.axis-rows`.
 * - UI-ROOM, UI-WALL, UI-BLOCK, UI-ICON: de kleur van elke kamer, de lijnen, de muren, de arcering en de
 *   meubels staan in de tekening (`.board-drawing`). De kamernamen (`.room-name`) staan in
 *   `.room-names`, na de cellen: zo ligt een naam boven alles en kan hij over de cellen van zijn kamer
 *   doorlopen. Een klik erop gaat naar de cel eronder. Het zijn versieringen voor een schermlezer: de
 *   cellen noemen hun kamer en hun object zelf.
 * - UI-BLOCK, UI-DIM, UI-MARK: de legenda (`renderLegend`) staat er niet in: het speelscherm zet haar onder
 *   de knoppen en de melding (`renderPlay` in play-page.ts).
 *
 * De puzzel moet structureel geldig zijn (V-STRUCT). Verwijst een cel naar een kamer die niet
 * in `rooms` staat, of heeft een object een type buiten de catalogus, dan gooit de functie een
 * fout: er komt geen half bord terug. De puzzel en de toestand veranderen niet.
 */
export function renderBoard(puzzle: Puzzle, state?: PlayState, tabStop?: Cell, mark?: HintMark): string {
  const size = puzzle.size;
  const projections = boardProjections(size);
  const cells = renderCells(puzzle, state, tabStop, mark);
  return [
    '<section class="board-section" aria-label="Plattegrond">',
    '<div class="board-frame">',
    '<div class="board">',
    ...BOARD_VIEWS.map((view) => renderBoardDrawing(puzzle, view)),
    axis("axis-cols", projections, (index, { rimBack }) => [index + 0.5, -woodMiddle(size, rimBack)]),
    axis("axis-rows", projections, (index, { rim }) => [-woodMiddle(size, rim), index + 0.5]),
    cells,
    `<div class="room-names" aria-hidden="true">${roomStarts(puzzle).map((start) => roomLabel(start, projections)).join("")}</div>`,
    "</div>",
    "</div>",
    "</section>",
    "",
  ].join("\n");
}
