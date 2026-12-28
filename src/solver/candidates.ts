import { isOccupiable } from "../model/catalog.js";
import type { Cell, Puzzle } from "../model/puzzle.js";

/**
 * Leest een plek waarvan de aanroeper weet dat ze bestaat (een index die uit dezelfde lijst
 * of uit de afmetingen van het bord komt). `noUncheckedIndexedAccess` kan dat niet zien.
 */
export function at<T>(items: ArrayLike<T>, index: number): T {
  return items[index] as T;
}

/**
 * Wat één denkstap wegstreept: per persoon, in de volgorde van `puzzle.persons`, de
 * celnummers oplopend (dus op rij en dan kolom). Een persoon die niets verliest, heeft een
 * lege lijst.
 */
export type Strikes = number[][];

/**
 * L-1: de mogelijke cellen per persoon. Een cel `[r, c]` heeft het nummer `r * N + c`; een
 * persoon is zijn index in `puzzle.persons` en een kamer haar index in `puzzle.rooms`.
 *
 * Naast de cellen zelf houdt de stand tellingen bij (per persoon het aantal mogelijke cellen
 * in elke rij, kolom en kamer) en twee versienummers, waarmee de solver ziet of een denkstap
 * die eerder niets wegstreepte opnieuw bekeken moet worden.
 */
export class Candidates {
  readonly size: number;
  readonly cellCount: number;
  readonly personCount: number;
  readonly roomCount: number;
  /** Per celnummer de kamer van die cel. */
  readonly roomOf: Int32Array;
  /** Per celnummer de cel als `[r, c]`. Alleen om te lezen: het resultaat krijgt kopieën. */
  readonly cells: readonly Cell[];
  /** Per persoon het aantal mogelijke cellen. */
  readonly count: Int32Array;
  /** Per persoon een teller die bij elke weggestreepte cel van die persoon oploopt. */
  readonly version: Int32Array;
  /** Loopt op zodra iemand in een kamer zijn laatste mogelijke cel verliest. */
  roomsVersion = 0;

  private readonly possible: Uint8Array[];
  private readonly rows: Int32Array[];
  private readonly columns: Int32Array[];
  private readonly rooms: Int32Array[];

  /** L-1: in het begin zijn de mogelijke cellen alle cellen zonder blokkerend object (R-OBJ-1). */
  constructor(puzzle: Puzzle) {
    const size = puzzle.size;
    this.size = size;
    this.cellCount = size * size;
    this.personCount = puzzle.persons.length;
    this.roomCount = puzzle.rooms.length;

    const roomIndex = new Map(puzzle.rooms.map((room, index) => [room.id, index]));
    const cells: Cell[] = [];
    this.roomOf = new Int32Array(this.cellCount);
    puzzle.roomGrid.forEach((row, r) => {
      row.forEach((roomId, c) => {
        this.roomOf[r * size + c] = roomIndex.get(roomId) ?? 0;
        cells[r * size + c] = [r, c];
      });
    });
    this.cells = cells;

    const blocked = new Set<number>();
    for (const object of puzzle.objects) {
      if (!isOccupiable(object.type)) {
        for (const [r, c] of object.cells) {
          blocked.add(r * size + c);
        }
      }
    }
    const start = cells.map((_, cell) => cell).filter((cell) => !blocked.has(cell));

    this.count = new Int32Array(this.personCount);
    this.version = new Int32Array(this.personCount);
    this.possible = puzzle.persons.map(() => new Uint8Array(this.cellCount));
    this.rows = puzzle.persons.map(() => new Int32Array(size));
    this.columns = puzzle.persons.map(() => new Int32Array(size));
    this.rooms = puzzle.persons.map(() => new Int32Array(this.roomCount));
    this.reset(puzzle.persons.map(() => start));
  }

  /**
   * Zet de stand op precies de celnummers van `state`, per persoon; een nummer dat vaker
   * voorkomt, telt één keer. De versienummers lopen hier niet op: vergelijk ze alleen tussen
   * standen van na dezelfde `reset`.
   */
  reset(state: readonly (readonly number[])[]): void {
    state.forEach((cells, person) => {
      const possible = at(this.possible, person).fill(0);
      const rows = at(this.rows, person).fill(0);
      const columns = at(this.columns, person).fill(0);
      const rooms = at(this.rooms, person).fill(0);
      let count = 0;
      for (const cell of cells) {
        if (at(possible, cell) === 1) {
          continue;
        }
        possible[cell] = 1;
        count++;
        const row = this.rowOf(cell);
        const column = this.columnOf(cell);
        const room = at(this.roomOf, cell);
        rows[row] = at(rows, row) + 1;
        columns[column] = at(columns, column) + 1;
        rooms[room] = at(rooms, room) + 1;
      }
      this.count[person] = count;
    });
  }

  rowOf(cell: number): number {
    return Math.floor(cell / this.size);
  }

  columnOf(cell: number): number {
    return cell % this.size;
  }

  has(person: number, cell: number): boolean {
    return at(at(this.possible, person), cell) === 1;
  }

  /** De mogelijke cellen van een persoon als celnummers, oplopend. */
  cellsOf(person: number): number[] {
    const possible = at(this.possible, person);
    const cells: number[] = [];
    for (let cell = 0; cell < this.cellCount; cell++) {
      if (at(possible, cell) === 1) {
        cells.push(cell);
      }
    }
    return cells;
  }

  /** Het aantal mogelijke cellen van een persoon in een rij. */
  inRow(person: number, row: number): number {
    return at(at(this.rows, person), row);
  }

  /** Het aantal mogelijke cellen van een persoon in een kolom. */
  inColumn(person: number, column: number): number {
    return at(at(this.columns, person), column);
  }

  /** Het aantal mogelijke cellen van een persoon in een kamer. */
  inRoom(person: number, room: number): number {
    return at(at(this.rooms, person), room);
  }

  /** Streept een mogelijke cel van een persoon weg. */
  strike(person: number, cell: number): void {
    const possible = at(this.possible, person);
    if (at(possible, cell) === 0) {
      throw new Error(`cel ${cell} is voor persoon ${person} al weggestreept`);
    }
    possible[cell] = 0;
    this.count[person] = at(this.count, person) - 1;
    this.version[person] = at(this.version, person) + 1;
    const rows = at(this.rows, person);
    const columns = at(this.columns, person);
    const rooms = at(this.rooms, person);
    const row = this.rowOf(cell);
    const column = this.columnOf(cell);
    const room = at(this.roomOf, cell);
    rows[row] = at(rows, row) - 1;
    columns[column] = at(columns, column) - 1;
    rooms[room] = at(rooms, room) - 1;
    if (at(rooms, room) === 0) {
      this.roomsVersion++;
    }
  }

  /** Streept alles weg wat een denkstap wegstreept. */
  apply(strikes: Strikes): void {
    strikes.forEach((cells, person) => {
      for (const cell of cells) {
        this.strike(person, cell);
      }
    });
  }
}
