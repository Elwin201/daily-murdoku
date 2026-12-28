import type { ClueRef } from "../clues/failing-clues.js";
import { holds, holdsGlobal, holdsKillRule } from "../clues/holds.js";
import type { Clue, ClueType } from "../model/clue.js";
import type { Cell, Puzzle } from "../model/puzzle.js";
import type { Solution } from "../model/solution.js";
import { at, byteAt, intAt, type Candidates, type Strikes } from "./candidates.js";

/*
 * L-4: de denkstap met clues. Kies een aantal clues en bekijk alle plaatsingen waarin elke
 * persoon op een van zijn mogelijke cellen staat, R-PLACE geldt tussen de genoemde personen
 * van die clues (L-3) en de gekozen clues waar zijn. Een cel valt weg voor een persoon als
 * geen enkele zo'n plaatsing hem op die cel heeft.
 *
 * Of een clue waar is, komt altijd van de gedeelde clue-predicaten (`holds`, `holdsGlobal`,
 * `holdsKillRule`, S-2). Dit bestand weet alleen WAARVAN een clue afhangt (`CLUE_TRAITS`), en
 * gebruikt dat om niet alle plaatsingen te hoeven opsommen. Bij elke versnelling hieronder
 * staat waarom de uitkomst gelijk blijft aan die van de definitie.
 */

/**
 * Wat het predicaat van een clue-type leest, naast de cel van de eigenaar van de clue:
 * - `namesPerson`: de clue noemt een tweede persoon (`person`) en leest ook diens cel (L-3);
 * - `counts`: de clue telt personen in een kamer, en leest daarvoor van ALLE andere personen
 *   in welke kamer ze staan (en verder niets van hen): in de kamer van de eigenaar
 *   (`ownerRoom`), in de kamer die de clue noemt (`clueRoom`) of in elke kamer (`everyRoom`);
 * - `byGender`: bij het tellen doen alleen personen met het geslacht van de clue mee.
 *
 * Een clue zonder `counts` leest alleen de cellen van zijn genoemde personen. Een clue met
 * `counts` hangt van de anderen alleen af via het AANTAL (getelde) personen in de kamer waar
 * hij naar kijkt: wie het zijn en op welke cel ze daar staan, maakt niet uit.
 */
interface ClueTraits {
  namesPerson: boolean;
  counts: "none" | "ownerRoom" | "clueRoom" | "everyRoom";
  byGender: boolean;
}

const OWN_CELL = { namesPerson: false, counts: "none", byGender: false } as const satisfies ClueTraits;
const TWO_CELLS = { namesPerson: true, counts: "none", byGender: false } as const satisfies ClueTraits;

/**
 * De eigenschappen per clue-type (§4.2), van de solver zelf: hij deelt ze niet met de verifier
 * (S-2). `satisfies Record<ClueType, …>`: komt er een clue-type bij, dan faalt de typecheck tot
 * het hier staat. De solver leest de drie eigenschappen alleen uit deze tabel: via
 * `namesPerson`, `countsByGender` en `countsInClueRoom` hieronder, en via `traits.counts`.
 */
export const CLUE_TRAITS = {
  "C-ROOM": OWN_CELL,
  "C-ON": OWN_CELL,
  "C-BESIDE": OWN_CELL,
  "C-ROW": OWN_CELL,
  "C-COL": OWN_CELL,
  "C-ROOM-CORNER": OWN_CELL,
  "C-WITH": TWO_CELLS,
  "C-DIR": TWO_CELLS,
  "C-OFFSET": TWO_CELLS,
  "C-ALONE": { namesPerson: false, counts: "ownerRoom", byGender: false },
  "C-ALONE-WITH": { namesPerson: true, counts: "ownerRoom", byGender: false },
  "C-WITH-GENDER": { namesPerson: false, counts: "ownerRoom", byGender: true },
  "R-KILL-1": { namesPerson: false, counts: "ownerRoom", byGender: false },
  "G-COUNT-ROOM": { namesPerson: false, counts: "clueRoom", byGender: false },
  "G-EMPTY-ROOM": { namesPerson: false, counts: "clueRoom", byGender: false },
  "G-NO-EMPTY": { namesPerson: false, counts: "everyRoom", byGender: false },
} as const satisfies Record<ClueType, ClueTraits>;

/** De clue-typen waarbij de eigenschap `Trait` in `CLUE_TRAITS` de waarde `Value` heeft. */
type TypeWith<Trait extends keyof ClueTraits, Value extends ClueTraits[Trait]> = {
  [Type in ClueType]: (typeof CLUE_TRAITS)[Type][Trait] extends Value ? Type : never;
}[ClueType];

/*
 * Wat de solver uit `CLUE_TRAITS` afleidt als hij een clue klaarzet. Het type achter elk
 * antwoord komt uit dezelfde tabel: staat daar `namesPerson: true` bij een clue-type zonder
 * parameter `person`, `byGender: true` bij een type zonder `gender` of `counts: "clueRoom"`
 * bij een type zonder `room`, dan faalt de typecheck waar die parameter wordt gelezen. Daarom
 * `Clue & { type: … }` en niet `Extract`: `Extract` laat een type dat zijn vorm met een ander
 * deelt (C-ALONE met C-ROOM-CORNER) stil vallen, zodat de fout niet opvalt. De omgekeerde fout
 * (`false` bij een type met `person` of `gender`, of een andere `counts` dan `"clueRoom"` bij een
 * globaal type met `room`) vangt clue-step.test.ts.
 */

/** Noemt `clue` volgens `CLUE_TRAITS` een tweede persoon (L-3)? */
function namesPerson(clue: Clue): clue is Clue & { type: TypeWith<"namesPerson", true> } {
  return CLUE_TRAITS[clue.type].namesPerson;
}

/** Telt `clue` volgens `CLUE_TRAITS` alleen personen met het geslacht van de clue? */
function countsByGender(clue: Clue): clue is Clue & { type: TypeWith<"byGender", true> } {
  return CLUE_TRAITS[clue.type].byGender;
}

/** Telt `clue` volgens `CLUE_TRAITS` in de kamer die hij noemt? */
function countsInClueRoom(clue: Clue): clue is Clue & { type: TypeWith<"counts", "clueRoom"> } {
  return CLUE_TRAITS[clue.type].counts === "clueRoom";
}

/** Eén clue van de puzzel, klaargezet voor de denkstappen. */
interface PreparedClue {
  ref: ClueRef;
  traits: ClueTraits;
  /** De persoon bij wie de clue hoort; −1 bij een globale clue. */
  owner: number;
  /** De persoon die de clue noemt (`person`); −1 als hij niemand noemt. */
  other: number;
  /** L-3: de genoemde personen. */
  named: number[];
  /** Bij `clueRoom`: de kamer die de clue noemt; anders −1. */
  room: number;
  /** Bij `byGender`: welke personen het geslacht van de clue hebben. */
  counted: (person: number) => boolean;
  /** Het gedeelde predicaat van deze clue op een plaatsing. */
  holds: (solution: Solution) => boolean;
  /** De waarheidstabel over de cel van de eigenaar (en die van `other`), pas gevuld bij gebruik. */
  table: Uint8Array | undefined;
  /** De al opgevraagde uitkomsten van een tellende clue, per telling. */
  truth: Map<number | string, boolean>;
  /** De al opgevraagde antwoorden van `canHold` van een clue die in één kamer telt: 0 is onbekend, 1 onwaar, 2 waar. */
  reachable: Uint8Array;
}

/** Een controle tussen twee genoemde personen in de zoektocht: de tabel van een clue over twee cellen. */
interface PairCheck {
  /** De plek (in de lijst van genoemde personen) van de ander. */
  partner: number;
  table: Uint8Array;
  /** Is de persoon met deze controle de eigenaar van de clue (en de ander dus `other`)? */
  isOwner: boolean;
}

/**
 * Wat de tellende clues toelaten bij één verdeling van de genoemde personen over de kamers:
 * of er een verdeling van de overige personen bestaat waarbij ze allemaal waar zijn, en per
 * overige persoon in welke kamers hij dan kan staan.
 */
interface RoomPart {
  feasible: boolean;
  roomOk: Uint8Array[];
}

/** De onthouden uitkomsten van `roomPartOf`: per verdeling van de genoemde personen over de kamers, en per telling. */
interface KnownParts {
  byRooms: Map<number | string, RoomPart>;
  byCounts: Map<string, RoomPart>;
}

/** Maakt van een rij kleine getallen één sleutel voor een Map: een getal als dat past, anders tekst. */
function keyMaker(base: number, length: number): (values: ArrayLike<number>) => number | string {
  if (base ** length <= Number.MAX_SAFE_INTEGER) {
    return (values) => {
      let key = 0;
      for (let i = 0; i < length; i++) {
        key = key * base + at(values, i);
      }
      return key;
    };
  }
  return (values) => Array.prototype.join.call(values, ",");
}

/** De denkstappen met clues (L-4) op de stand `candidates` van één puzzel. */
export class ClueSteps {
  /** Alle clues in de volgorde van de puzzel: per persoon zijn clues, daarna de globale clues (L-2). */
  readonly clues: readonly PreparedClue[];

  private readonly names: string[];
  /** Per kamer een cel in die kamer (R-ROOM-5) en een cel erbuiten (R-ROOM-4). */
  private readonly cellInside: Cell[];
  private readonly cellOutside: Cell[];
  /** Per sleutel van `partsFor` de onthouden uitkomsten van `roomPartOf`. */
  private readonly knownParts = new Map<string, KnownParts>();

  constructor(
    puzzle: Puzzle,
    readonly candidates: Candidates,
  ) {
    this.names = puzzle.persons.map((person) => person.name);
    const personIndex = new Map(this.names.map((name, index) => [name, index]));
    const roomIndex = new Map(puzzle.rooms.map((room, index) => [room.id, index]));
    const everyone = (): boolean => true;

    /** Zet een clue klaar: wie hij noemt, waar hij telt en wie hij meetelt, komt uit `CLUE_TRAITS`. */
    const prepare = (clue: Clue, ref: ClueRef, owner: number, clueHolds: PreparedClue["holds"]): PreparedClue => {
      const other = namesPerson(clue) ? (personIndex.get(clue.person) ?? -1) : -1;
      return {
        ref,
        traits: CLUE_TRAITS[clue.type],
        owner,
        other,
        // L-3: de eigenaar (een globale clue heeft er geen) en de persoon die de clue noemt.
        named: [owner, other].filter((person) => person >= 0),
        room: countsInClueRoom(clue) ? (roomIndex.get(clue.room) ?? -1) : -1,
        counted: countsByGender(clue) ? (candidate) => puzzle.persons[candidate]?.gender === clue.gender : everyone,
        holds: clueHolds,
        table: undefined,
        truth: new Map(),
        reachable: new Uint8Array(CLUE_TRAITS[clue.type].counts === "none" ? 0 : puzzle.rooms.length * (this.names.length + 1) ** 2 * 3),
      };
    };

    const clues: PreparedClue[] = [];
    puzzle.persons.forEach((person, owner) => {
      person.clues.forEach((clue, index) => {
        clues.push(
          prepare(
            clue,
            { scope: "person", person: person.name, index },
            owner,
            // De moordregel is de clue van het slachtoffer (R-CLUE-0, L-2).
            clue.type === "R-KILL-1"
              ? (solution) => holdsKillRule(puzzle, solution)
              : (solution) => holds(clue, person.name, puzzle, solution),
          ),
        );
      });
    });
    puzzle.globalClues.forEach((clue, index) => {
      clues.push(prepare(clue, { scope: "global", index }, -1, (solution) => holdsGlobal(clue, puzzle, solution)));
    });
    this.clues = clues;

    const { roomOf, cells, roomCount } = candidates;
    this.cellInside = [];
    this.cellOutside = [];
    for (let room = 0; room < roomCount; room++) {
      this.cellInside.push(at(cells, roomOf.indexOf(room)));
      this.cellOutside.push(at(cells, roomOf.findIndex((other) => other !== room)));
    }
  }

  /**
   * De waarheidstabel van een clue zonder `counts`, één keer per puzzel gevuld met het
   * gedeelde predicaat: per cel van de eigenaar, of per paar (cel van de eigenaar, cel van
   * `other`) op plek `eigenaar * N² + ander`.
   *
   * Zelfde uitkomst: zo'n clue leest alleen de cellen van zijn genoemde personen
   * (`CLUE_TRAITS`), dus het predicaat op een plaatsing met alleen die personen is zijn
   * waarde in elke plaatsing waarin zij op die cellen staan.
   */
  private tableOf(clue: PreparedClue): Uint8Array {
    if (clue.table !== undefined) {
      return clue.table;
    }
    const { cells, cellCount } = this.candidates;
    const owner = at(this.names, clue.owner);
    let table: Uint8Array;
    if (clue.other < 0) {
      table = new Uint8Array(cellCount);
      for (let cell = 0; cell < cellCount; cell++) {
        table[cell] = clue.holds({ formatVersion: 1, placements: { [owner]: at(cells, cell) } }) ? 1 : 0;
      }
    } else {
      const other = at(this.names, clue.other);
      table = new Uint8Array(cellCount * cellCount);
      for (let a = 0; a < cellCount; a++) {
        for (let b = 0; b < cellCount; b++) {
          // Twee genoemde personen staan nooit op dezelfde cel (R-PLACE-3); dat paar blijft 0.
          if (a !== b) {
            const placements = { [owner]: at(cells, a), [other]: at(cells, b) };
            table[a * cellCount + b] = clue.holds({ formatVersion: 1, placements }) ? 1 : 0;
          }
        }
      }
    }
    clue.table = table;
    return table;
  }

  /**
   * Is een clue die in één kamer telt (`ownerRoom` of `clueRoom`) waar als er `count` getelde
   * personen (de eigenaar niet meegerekend) in die kamer staan, en `other` daar wel of niet
   * bij is? Het antwoord komt van het gedeelde predicaat op één voorbeeldplaatsing met precies
   * die telling, en wordt onthouden.
   *
   * Zelfde uitkomst: volgens `CLUE_TRAITS` hangt de clue alleen af van de kamer waar hij naar
   * kijkt, het aantal getelde personen daarin en of `other` erbij is. Elke plaatsing met
   * dezelfde telling geeft dus hetzelfde antwoord als het voorbeeld.
   */
  private countTruth(clue: PreparedClue, room: number, count: number, otherInside: boolean): boolean {
    const key = (room * (this.names.length + 1) + count) * 2 + (otherInside ? 1 : 0);
    const known = clue.truth.get(key);
    if (known !== undefined) {
      return known;
    }
    const inside = new Set<number>(otherInside ? [clue.other] : []);
    for (let person = 0; person < this.names.length && inside.size < count; person++) {
      if (person !== clue.owner && person !== clue.other && clue.counted(person)) {
        inside.add(person);
      }
    }
    if (inside.size !== count) {
      throw new Error(`geen plaatsing met ${count} getelde personen in kamer ${room}`);
    }
    const placements = Object.fromEntries(
      this.names.map((name, person) => [
        name,
        person === clue.owner || inside.has(person) ? at(this.cellInside, room) : at(this.cellOutside, room),
      ]),
    );
    const truth = clue.holds({ formatVersion: 1, placements });
    clue.truth.set(key, truth);
    return truth;
  }

  /**
   * Kan een clue die in één kamer telt nog waar worden, als er al `count` getelde personen (de
   * eigenaar niet meegerekend) in die kamer staan en er nog `open` getelde personen een kamer
   * krijgen? `other` staat al binnen (`inside` 1) of buiten (0), of krijgt nog een kamer (2). Zo
   * niet, dan is de clue bij elke telling die nog kan ontstaan onwaar (`countTruth`).
   */
  private canHold(clue: PreparedClue, room: number, count: number, open: number, inside: 0 | 1 | 2): boolean {
    const base = this.names.length + 1;
    const key = ((room * base + count) * base + open) * 3 + inside;
    const answer = byteAt(clue.reachable, key);
    let known = answer === 2;
    if (answer === 0) {
      for (const otherInside of inside === 2 ? [false, true] : [inside === 1]) {
        // De `other` die nog een kamer krijgt, telt binnen altijd mee en buiten nooit.
        const least = count + (inside === 2 && otherInside ? 1 : 0);
        const most = count + open - (inside === 2 && !otherInside ? 1 : 0);
        for (let total = least; total <= most && !known; total++) {
          known = this.countTruth(clue, room, total, otherInside);
        }
      }
      clue.reachable[key] = known ? 2 : 1;
    }
    return known;
  }

  /**
   * Is een clue die in elke kamer telt (`everyRoom`) waar als er per kamer `counts[kamer]`
   * personen staan? Net als `countTruth`: het gedeelde predicaat op één voorbeeldplaatsing
   * met die telling, want volgens `CLUE_TRAITS` hangt de clue alleen van de tellingen af.
   */
  private everyRoomTruth(clue: PreparedClue, counts: number[]): boolean {
    const key = counts.join(",");
    const known = clue.truth.get(key);
    if (known !== undefined) {
      return known;
    }
    const rooms = counts.flatMap((count, room) => new Array<number>(count).fill(room));
    const placements = Object.fromEntries(
      this.names.map((name, person) => [name, at(this.cellInside, at(rooms, person))]),
    );
    const truth = clue.holds({ formatVersion: 1, placements });
    clue.truth.set(key, truth);
    return truth;
  }

  /**
   * L-4: wat de denkstap met de clues `combo` (nummers in `clues`, minstens één) op de
   * huidige stand wegstreept, of `undefined` als hij niets wegstreept.
   */
  strikes(combo: readonly number[]): Strikes | undefined {
    const board = this.candidates;
    const { personCount, cellCount, roomCount, roomOf, size } = board;
    const chosen = combo.map((index) => at(this.clues, index));

    // L-3: de genoemde personen van de gekozen clues; tussen hen geldt R-PLACE.
    const position = new Int32Array(personCount).fill(-1);
    for (const clue of chosen) {
      for (const person of clue.named) {
        position[person] = 0;
      }
    }
    const named: number[] = [];
    const unnamed: number[] = [];
    for (let person = 0; person < personCount; person++) {
      if (intAt(position, person) === 0) {
        position[person] = named.length;
        named.push(person);
      } else {
        unnamed.push(person);
      }
    }

    /*
     * Versnelling: een clue over alleen de eigen cel haalt vooraf de cellen van zijn eigenaar
     * weg waar hij onwaar is, en een clue over twee cellen wordt in de zoektocht gecontroleerd
     * zodra beide personen staan. Zelfde uitkomst: een plaatsing voldoet aan zo'n clue precies
     * als de tabel het zegt (`tableOf`).
     */
    const domains = named.map((person) => board.cellsOf(person));
    const checks: PairCheck[][] = named.map(() => []);
    const counting: PreparedClue[] = [];
    for (const clue of chosen) {
      if (clue.traits.counts !== "none") {
        counting.push(clue);
        continue;
      }
      const table = this.tableOf(clue);
      const owner = intAt(position, clue.owner);
      if (clue.other < 0) {
        domains[owner] = at(domains, owner).filter((cell) => byteAt(table, cell) === 1);
      } else {
        const other = intAt(position, clue.other);
        at(checks, owner).push({ partner: other, table, isOwner: true });
        at(checks, other).push({ partner: owner, table, isOwner: false });
      }
    }

    const cellAt = new Int32Array(named.length).fill(-1);
    const rowUsed = new Uint8Array(size);
    const columnUsed = new Uint8Array(size);
    const supported = named.map(() => new Uint8Array(cellCount));
    const roomOk = unnamed.map(() => new Uint8Array(roomCount));
    /** Is er minstens één plaatsing die aan alles voldoet? */
    let found = false;
    /** De vraag van de lopende zoektocht: moet deze overige persoon in deze kamer kunnen staan? */
    let wantUnnamed = -1;
    let wantRoom = -1;

    /*
     * Versnelling: de overige (niet genoemde) personen worden niet op cellen gezet. Zelfde
     * uitkomst: tussen hen en met de genoemde personen geldt R-PLACE niet (L-4), en de
     * gekozen clues lezen van hen hooguit in welke kamer ze staan (`CLUE_TRAITS`). Zonder
     * tellende clue mag een overige persoon dus op elke mogelijke cel staan; met tellende
     * clues telt alleen in welke kamers hij een mogelijke cel heeft, en vallen al zijn cellen
     * in een kamer samen weg of blijven samen staan.
     *
     * De tellende clues hangen van de genoemde personen alleen af via hun kamers. Per
     * verdeling van de genoemde personen over de kamers wordt daarom één keer uitgerekend wat
     * de tellende clues toelaten (`roomPartOf`), en dat wordt onthouden, ook voor latere denkstappen
     * (`partsFor`).
     */
    let known: KnownParts | undefined;
    /** De uitkomsten die al in `roomOk` staan. */
    const mergedParts = new Set<RoomPart>();
    const roomsKey = keyMaker(roomCount, named.length);
    const namedRooms = new Int32Array(named.length);
    const roomPart = (): RoomPart => {
      for (let i = 0; i < named.length; i++) {
        namedRooms[i] = intAt(roomOf, intAt(cellAt, i));
      }
      const key = roomsKey(namedRooms);
      known ??= this.partsFor(counting, unnamed);
      let part = known.byRooms.get(key);
      if (part === undefined) {
        part = this.roomPartOf(counting, named, namedRooms, unnamed, known.byCounts);
        known.byRooms.set(key, part);
      }
      return part;
    };

    /** Een volledige plaatsing van de genoemde personen: voldoet ze, noteer dan wat ze steunt. */
    const accept = (): boolean => {
      if (counting.length > 0) {
        const part = roomPart();
        if (!part.feasible || (wantUnnamed >= 0 && byteAt(at(part.roomOk, wantUnnamed), wantRoom) === 0)) {
          return false;
        }
        if (!mergedParts.has(part)) {
          mergedParts.add(part);
          part.roomOk.forEach((rooms, index) => {
            const total = at(roomOk, index);
            for (let room = 0; room < roomCount; room++) {
              if (byteAt(rooms, room) === 1) {
                total[room] = 1;
              }
            }
          });
        }
      }
      for (let i = 0; i < named.length; i++) {
        at(supported, i)[intAt(cellAt, i)] = 1;
      }
      found = true;
      return true;
    };

    /** Past cel `cell` voor de genoemde persoon op plek `i` bij de personen die al staan? */
    const fits = (i: number, cell: number): boolean => {
      for (const check of at(checks, i)) {
        const partnerCell = intAt(cellAt, check.partner);
        if (partnerCell >= 0) {
          const index = check.isOwner ? cell * cellCount + partnerCell : partnerCell * cellCount + cell;
          if (byteAt(check.table, index) === 0) {
            return false;
          }
        }
      }
      return true;
    };

    /** De clues die in één kamer tellen, met van de overige personen hoeveel er meetellen. */
    const countingInRoom = counting
      .filter(({ traits }) => traits.counts !== "everyRoom")
      .map((clue) => ({ clue, openUnnamed: unnamed.filter((person) => clue.counted(person)).length }));

    /*
     * Versnelling: zodra een tellende clue niet meer waar kan worden, wat de personen die nog geen
     * cel hebben ook doen, zoekt de solver niet verder. Zelfde uitkomst: `accept` keurt elke
     * plaatsing die daarna nog kan volgen toch af.
     */
    const countsPossible = (): boolean => {
      for (const { clue, openUnnamed } of countingInRoom) {
        let room = clue.room;
        if (clue.owner >= 0) {
          const ownerCell = intAt(cellAt, intAt(position, clue.owner));
          if (ownerCell < 0) {
            continue;
          }
          room = intAt(roomOf, ownerCell);
        }
        let count = 0;
        let open = openUnnamed;
        for (let i = 0; i < named.length; i++) {
          const person = at(named, i);
          if (person === clue.owner || !clue.counted(person)) {
            continue;
          }
          const cell = intAt(cellAt, i);
          if (cell < 0) {
            open++;
          } else if (intAt(roomOf, cell) === room) {
            count++;
          }
        }
        const otherCell = clue.other < 0 ? -1 : intAt(cellAt, intAt(position, clue.other));
        const inside = clue.other < 0 ? 0 : otherCell < 0 ? 2 : intAt(roomOf, otherCell) === room ? 1 : 0;
        if (!this.canHold(clue, room, count, open, inside)) {
          return false;
        }
      }
      return true;
    };

    /*
     * Versnelling: in plaats van alle plaatsingen op te sommen, zoekt de solver per cel die
     * nog geen steun heeft één plaatsing die haar steunt, en noteert bij elke gevonden
     * plaatsing de cellen van alle genoemde personen. Zelfde uitkomst: een cel blijft staan
     * precies als er een plaatsing bestaat met de persoon op die cel (L-4); de zoektocht
     * probeert, met de persoon vast op die cel, alle cellen van de andere genoemde personen
     * en slaat alleen over wat R-PLACE of een gekozen clue schendt.
     */
    let order: number[] = [];
    const place = (depth: number): boolean => {
      if (depth === order.length) {
        return accept();
      }
      const i = at(order, depth);
      for (const cell of at(domains, i)) {
        const row = board.rowOf(cell);
        const column = board.columnOf(cell);
        // R-PLACE tussen de genoemde personen: verschillende rijen en kolommen (en dus cellen).
        if (byteAt(rowUsed, row) === 1 || byteAt(columnUsed, column) === 1 || !fits(i, cell)) {
          continue;
        }
        cellAt[i] = cell;
        rowUsed[row] = 1;
        columnUsed[column] = 1;
        const done = countsPossible() && place(depth + 1);
        cellAt[i] = -1;
        rowUsed[row] = 0;
        columnUsed[column] = 0;
        if (done) {
          return true;
        }
      }
      return false;
    };
    // De personen met de minste cellen eerst: dan loopt een doodlopende tak het vroegst vast.
    const bySize = named.map((_, i) => i).sort((a, b) => at(domains, a).length - at(domains, b).length);

    // L-4: elke persoon staat op een mogelijke cel. Heeft iemand er geen, dan is er geen plaatsing.
    const someoneEmpty = board.count.includes(0);
    if (!someoneEmpty) {
      named.forEach((_, i) => {
        const domain = at(domains, i);
        order = [i, ...bySize.filter((other) => other !== i)];
        for (const cell of domain) {
          if (byteAt(at(supported, i), cell) === 0) {
            // Eén plaatsing met deze persoon vast op deze cel.
            domains[i] = [cell];
            place(0);
          }
        }
        domains[i] = domain;
      });
      order = bySize;
      if (named.length === 0) {
        place(0);
      }
      if (found && counting.length > 0) {
        unnamed.forEach((person, index) => {
          for (let room = 0; room < roomCount; room++) {
            if (board.inRoom(person, room) > 0 && byteAt(at(roomOk, index), room) === 0) {
              wantUnnamed = index;
              wantRoom = room;
              place(0);
            }
          }
        });
      }
    }

    const strikes: Strikes = [];
    let any = false;
    for (let person = 0; person < personCount; person++) {
      const i = intAt(position, person);
      const index = unnamed.indexOf(person);
      const struck = board.cellsOf(person).filter((cell) => {
        if (!found) {
          return true;
        }
        if (i >= 0) {
          return byteAt(at(supported, i), cell) === 0;
        }
        return counting.length > 0 && byteAt(at(roomOk, index), intAt(roomOf, cell)) === 0;
      });
      any ||= struck.length > 0;
      strikes.push(struck);
    }
    return any ? strikes : undefined;
  }

  /**
   * De onthouden uitkomsten van `roomPartOf` bij de tellende clues `counting` en de overige personen
   * `unnamed`, op de stand van nu.
   *
   * Zelfde uitkomst: van de stand leest `roomPartOf` alleen in welke kamers elke overige persoon nog
   * een mogelijke cel heeft, en de genoemde personen zijn alle andere. Dat staat allemaal in de
   * sleutel, dus een eerdere denkstap met dezelfde sleutel kreeg dezelfde uitkomsten.
   */
  private partsFor(counting: readonly PreparedClue[], unnamed: readonly number[]): KnownParts {
    const { roomCount } = this.candidates;
    let key = counting.map((clue) => this.clues.indexOf(clue)).join(",");
    for (const person of unnamed) {
      key += `|${person}:`;
      for (let room = 0; room < roomCount; room++) {
        key += this.candidates.inRoom(person, room) > 0 ? "1" : "0";
      }
    }
    let parts = this.knownParts.get(key);
    if (parts === undefined) {
      parts = { byRooms: new Map(), byCounts: new Map() };
      this.knownParts.set(key, parts);
    }
    return parts;
  }

  /**
   * Wat de tellende clues `counting` toelaten als de genoemde personen `named` in de kamers
   * `namedRooms` staan: bestaat er een keuze van een kamer voor elke overige persoon (uit de
   * kamers waar hij een mogelijke cel heeft) waarbij alle tellende clues waar zijn, en in
   * welke kamers kan elke overige persoon bij zo'n keuze staan?
   *
   * Versnelling: de keuzes worden niet één voor één opgesomd. De overige personen komen om
   * de beurt aan bod en na elke persoon worden alleen de verschillende TELLINGEN bewaard: per
   * tellende clue het aantal getelde personen in de kamer waar hij naar kijkt. Zelfde
   * uitkomst: twee keuzes met dezelfde tellingen zijn voor elke tellende clue gelijk
   * (`countTruth`, `everyRoomTruth`), en wat een volgende persoon aan de tellingen toevoegt,
   * hangt alleen van zijn eigen kamer af. Een kamer is voor een overige persoon goed als er
   * een bereikbare telling vóór hem is die via die kamer bij een telling komt van waaruit
   * alle clues nog waar kunnen worden.
   *
   * Versnelling: `known` onthoudt de uitkomst per telling van de genoemde personen. Zelfde
   * uitkomst: van `namedRooms` telt hieronder alleen naar welke kamers de clues kijken
   * (`watched`), wat de genoemde personen aan de tellingen bijdragen (`start`) en of de persoon
   * die een clue noemt in die kamer staat (`otherInside`). `known` hoort bij één sleutel van
   * `partsFor`: `counting`, `named`, `unnamed` en hun kamers zijn dan steeds dezelfde.
   */
  private roomPartOf(
    counting: readonly PreparedClue[],
    named: readonly number[],
    namedRooms: Int32Array,
    unnamed: readonly number[],
    known: Map<string, RoomPart>,
  ): RoomPart {
    const board = this.candidates;
    const { roomCount } = board;

    // Per tellende clue de plek van zijn telling(en), en de kamer waar hij naar kijkt.
    const first: number[] = [];
    const watched: number[] = [];
    let length = 0;
    for (const clue of counting) {
      first.push(length);
      if (clue.traits.counts === "everyRoom") {
        watched.push(-1);
        length += roomCount;
      } else {
        watched.push(clue.traits.counts === "clueRoom" ? clue.room : at(namedRooms, named.indexOf(clue.owner)));
        length += 1;
      }
    }

    /** De plekken in de telling die één hoger worden als `person` in `room` staat. */
    const slotsOf = (person: number, room: number): number[] => {
      const slots: number[] = [];
      counting.forEach((clue, index) => {
        if (clue.traits.counts === "everyRoom") {
          slots.push(at(first, index) + room);
        } else if (room === at(watched, index) && person !== clue.owner && clue.counted(person)) {
          slots.push(at(first, index));
        }
      });
      return slots;
    };

    const start = new Array<number>(length).fill(0);
    named.forEach((person, i) => {
      for (const slot of slotsOf(person, at(namedRooms, i))) {
        start[slot] = at(start, slot) + 1;
      }
    });

    const otherInside = counting.map((clue, index) => clue.other >= 0 && at(namedRooms, named.indexOf(clue.other)) === at(watched, index));
    const knownKey = `${watched}|${start}|${otherInside}`;
    const earlier = known.get(knownKey);
    if (earlier !== undefined) {
      return earlier;
    }

    // Per overige persoon zijn verschillende keuzes: kamers met hetzelfde effect vallen samen.
    const options: number[][][] = [];
    const optionOfRoom: Int32Array[] = [];
    for (const person of unnamed) {
      const personOptions: number[][] = [];
      const ofRoom = new Int32Array(roomCount).fill(-1);
      const seen = new Map<string, number>();
      for (let room = 0; room < roomCount; room++) {
        if (board.inRoom(person, room) === 0) {
          continue;
        }
        const slots = slotsOf(person, room);
        const key = slots.join(",");
        let option = seen.get(key);
        if (option === undefined) {
          option = personOptions.length;
          personOptions.push(slots);
          seen.set(key, option);
        }
        ofRoom[room] = option;
      }
      options.push(personOptions);
      optionOfRoom.push(ofRoom);
    }

    const keyOf = keyMaker(this.names.length + 1, length);
    const added = (counts: number[], slots: number[]): number[] => {
      const next = counts.slice();
      for (const slot of slots) {
        next[slot] = at(next, slot) + 1;
      }
      return next;
    };

    // Heen: de bereikbare tellingen na elke overige persoon.
    const layers: Array<Map<number | string, number[]>> = [new Map([[keyOf(start), start]])];
    for (const personOptions of options) {
      const layer = new Map<number | string, number[]>();
      for (const counts of at(layers, layers.length - 1).values()) {
        for (const slots of personOptions) {
          const next = added(counts, slots);
          layer.set(keyOf(next), next);
        }
      }
      layers.push(layer);
    }

    // De eindtellingen waarbij elke tellende clue waar is.
    let good = new Set<number | string>();
    for (const [key, counts] of at(layers, unnamed.length)) {
      const allTrue = counting.every((clue, index) => {
        const slot = at(first, index);
        if (clue.traits.counts === "everyRoom") {
          return this.everyRoomTruth(clue, counts.slice(slot, slot + roomCount));
        }
        const room = at(watched, index);
        return this.countTruth(clue, room, at(counts, slot), at(otherInside, index));
      });
      if (allTrue) {
        good.add(key);
      }
    }

    // Terug: welke keuze van elke overige persoon leidt vanaf een bereikbare telling naar een goede.
    const optionOk = options.map((personOptions) => new Uint8Array(personOptions.length));
    for (let index = unnamed.length - 1; index >= 0; index--) {
      const before = new Set<number | string>();
      const personOptions = at(options, index);
      for (const [key, counts] of at(layers, index)) {
        personOptions.forEach((slots, option) => {
          if (good.has(keyOf(added(counts, slots)))) {
            at(optionOk, index)[option] = 1;
            before.add(key);
          }
        });
      }
      good = before;
    }

    const feasible = good.has(keyOf(start));
    const roomOk = unnamed.map((_, index) => {
      const ok = new Uint8Array(roomCount);
      for (let room = 0; room < roomCount; room++) {
        const option = at(at(optionOfRoom, index), room);
        if (option >= 0 && at(at(optionOk, index), option) === 1) {
          ok[room] = 1;
        }
      }
      return ok;
    });
    const part: RoomPart = { feasible, roomOk };
    known.set(knownKey, part);
    return part;
  }
}
