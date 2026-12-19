import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { dailyDates, dailySeed, seedOfDate } from "./daily-seed.js";

/*
 * Aanvullende randgevallen voor de seed van de puzzel van de dag (spec G-2, besluit V2) en de
 * reeks datums van de pipeline-poort (spec §7, rij "Pipeline-poort"). Het orakel is hier een
 * handgeschreven tabel (de datums zijn nagerekend met de regels van de klokverzetting: zomertijd
 * van de laatste zondag van maart 01:00 UTC tot de laatste zondag van oktober 01:00 UTC) en, voor
 * de property, een referentie met Intl. Willekeur komt uit een vaste LCG.
 */

// --- dailySeed: randen ------------------------------------------------------------------

const EDGES: Array<[moment: string, date: string, what: string]> = [
  // Milliseconderand: 23:00:00.000Z is de eerste milliseconde van de nieuwe dag.
  ["2026-12-14T22:59:59.999Z", "2026-12-14", "een milliseconde voor middernacht (winter)"],
  ["2026-12-14T23:00:00.000Z", "2026-12-15", "middernacht (winter)"],
  ["2026-07-01T21:59:59.999Z", "2026-07-01", "een milliseconde voor middernacht (zomer)"],
  ["2026-07-01T22:00:00.000Z", "2026-07-02", "middernacht (zomer)"],
  // De dag van 23 uur (zomertijd gaat in op 2026-03-29, 01:00 UTC).
  ["2026-03-29T00:59:59Z", "2026-03-29", "nog wintertijd, 01:59"],
  ["2026-03-29T21:59:59Z", "2026-03-29", "het eind van de dag van 23 uur, 23:59:59 zomertijd"],
  ["2026-03-29T22:00:00Z", "2026-03-30", "middernacht na de dag van 23 uur"],
  // De dag van 25 uur (wintertijd gaat in op 2026-10-25, 01:00 UTC).
  ["2026-10-25T00:00:00Z", "2026-10-25", "02:00 zomertijd"],
  ["2026-10-25T01:00:00Z", "2026-10-25", "het dubbele uur: 02:00 wintertijd"],
  ["2026-10-25T21:59:59Z", "2026-10-25", "22:59:59 wintertijd"],
  ["2026-10-25T22:00:00Z", "2026-10-25", "23:00 wintertijd: nog niet middernacht"],
  ["2026-10-25T22:59:59.999Z", "2026-10-25", "een milliseconde voor het eind van de dag van 25 uur"],
  // Dezelfde overgangen in 2027 (28 maart en 31 oktober).
  ["2027-03-27T22:59:59Z", "2027-03-27", "2027: de avond voor de zomertijd"],
  ["2027-03-27T23:00:00Z", "2027-03-28", "2027: middernacht op de dag van 23 uur"],
  ["2027-03-28T00:59:59Z", "2027-03-28", "2027: nog wintertijd"],
  ["2027-03-28T01:00:00Z", "2027-03-28", "2027: de klok gaat vooruit"],
  ["2027-03-28T21:59:59Z", "2027-03-28", "2027: het eind van de dag van 23 uur"],
  ["2027-03-28T22:00:00Z", "2027-03-29", "2027: middernacht na de dag van 23 uur"],
  ["2027-10-30T21:59:59Z", "2027-10-30", "2027: de avond voor de wintertijd"],
  ["2027-10-30T22:00:00Z", "2027-10-31", "2027: middernacht op de dag van 25 uur"],
  ["2027-10-31T22:59:59Z", "2027-10-31", "2027: het eind van de dag van 25 uur"],
  ["2027-10-31T23:00:00Z", "2027-11-01", "2027: middernacht na de dag van 25 uur"],
  // Jaargrens.
  ["2026-12-31T22:59:59Z", "2026-12-31", "oudejaarsavond, een seconde voor middernacht"],
  ["2026-12-31T23:00:00Z", "2027-01-01", "nieuwjaar in Amsterdam, nog oudjaar in UTC"],
  ["2027-01-01T00:00:00Z", "2027-01-01", "UTC-nieuwjaar: Amsterdam is al een uur verder"],
  // Maandgrenzen.
  ["2026-01-31T22:59:59Z", "2026-01-31", "einde januari"],
  ["2026-01-31T23:00:00Z", "2026-02-01", "begin februari"],
  ["2026-04-30T21:59:59Z", "2026-04-30", "einde april (zomertijd)"],
  ["2026-04-30T22:00:00Z", "2026-05-01", "begin mei (zomertijd)"],
  ["2026-11-30T22:59:59Z", "2026-11-30", "einde november"],
  ["2026-11-30T23:00:00Z", "2026-12-01", "begin december"],
  // Schrikkeldag en een gewoon jaar.
  ["2028-02-28T22:59:59Z", "2028-02-28", "2028: 28 februari"],
  ["2028-02-28T23:00:00Z", "2028-02-29", "2028: de schrikkeldag begint"],
  ["2028-02-29T22:59:59Z", "2028-02-29", "2028: de schrikkeldag eindigt"],
  ["2028-02-29T23:00:00Z", "2028-03-01", "2028: 1 maart"],
  ["2027-02-28T22:59:59Z", "2027-02-28", "2027: 28 februari"],
  ["2027-02-28T23:00:00Z", "2027-03-01", "2027: geen 29 februari"],
];

for (const [moment, date, what] of EDGES) {
  test(`G-2: dailySeed(${moment}) is "daily-murdoku:${date}" (${what})`, () => {
    const seed = dailySeed(new Date(moment));
    assert.equal(seed, `daily-murdoku:${date}`);
    // Opmaak: vier cijfers, twee, twee; alleen ASCII; niets achter de datum.
    assert.match(seed, /^daily-murdoku:\d{4}-\d{2}-\d{2}$/);
    assert.match(seed, /^[\x20-\x7e]+$/);
  });
}

test("G-2: dailySeed geeft in elke tijdzone en onder elke taalinstelling van de machine dezelfde seeds, ook rond de klokverzettingen", () => {
  const module = new URL("./daily-seed.js", import.meta.url).href;
  const script = `const { dailySeed } = await import(${JSON.stringify(module)});
    console.log(JSON.stringify(${JSON.stringify(EDGES.map(([moment]) => moment))}.map((m) => dailySeed(new Date(m)))));`;
  const expected = EDGES.map(([, date]) => `daily-murdoku:${date}`);
  const zones = ["UTC", "America/Los_Angeles", "Pacific/Pago_Pago", "Pacific/Kiritimati", "Australia/Lord_Howe", "Europe/Amsterdam", "Asia/Kolkata"];
  // Onder th_TH is de standaardkalender boeddhistisch (2569) en onder fa_IR Perzisch (1405);
  // onder ar_SA zijn de cijfers Arabisch-Indisch. De seed blijft Gregoriaans en met ASCII-cijfers.
  const locales = ["th_TH.UTF-8", "fa_IR.UTF-8", "ar_SA.UTF-8", "en_US.UTF-8", "nl_NL.UTF-8"];
  for (const TZ of zones) {
    for (const locale of locales) {
      const out = execFileSync(process.execPath, ["--input-type=module", "-e", script], {
        env: { ...process.env, TZ, LC_ALL: locale, LANG: locale, LANGUAGE: locale },
        encoding: "utf8",
      });
      assert.deepEqual(JSON.parse(out), expected, `${TZ} ${locale}`);
    }
  }
});

test("G-2: dailyDates geeft in elke tijdzone en onder elke taalinstelling van de machine dezelfde reeks", () => {
  const module = new URL("./daily-seed.js", import.meta.url).href;
  const starts = ["2026-03-15T12:00:00Z", "2026-10-10T12:00:00Z", "2026-12-15T12:00:00Z", "2026-03-28T22:30:00Z", "2026-10-24T22:30:00Z", "2026-12-14T23:00:00Z"];
  const script = `const { dailyDates } = await import(${JSON.stringify(module)});
    console.log(JSON.stringify(${JSON.stringify(starts)}.map((m) => dailyDates(new Date(m), 30))));`;
  const reference = JSON.parse(
    execFileSync(process.execPath, ["--input-type=module", "-e", script], { env: { ...process.env, TZ: "Europe/Amsterdam", LC_ALL: "nl_NL.UTF-8" }, encoding: "utf8" }),
  ) as string[][];
  // De referentie zelf is gecontroleerd tegen de handgeschreven reeksen hieronder.
  assert.equal(reference[0]![0], "2026-03-15");
  assert.equal(reference[0]![29], "2026-04-13");
  assert.equal(reference[2]![29], "2027-01-13");
  for (const TZ of ["UTC", "Pacific/Pago_Pago", "Pacific/Kiritimati", "Australia/Lord_Howe", "America/Los_Angeles"]) {
    for (const locale of ["th_TH.UTF-8", "fa_IR.UTF-8", "ar_SA.UTF-8"]) {
      const out = execFileSync(process.execPath, ["--input-type=module", "-e", script], {
        env: { ...process.env, TZ, LC_ALL: locale, LANG: locale, LANGUAGE: locale },
        encoding: "utf8",
      });
      assert.deepEqual(JSON.parse(out), reference, `${TZ} ${locale}`);
    }
  }
});

test("ALG: dailySeed geeft nooit een seed met een onzinnige datum: een ongeldig moment is een fout", () => {
  for (const bad of [new Date(Number.NaN), new Date("2026-13-45"), new Date(Number.POSITIVE_INFINITY)]) {
    assert.throws(() => dailySeed(bad), RangeError);
  }
});

test("ALG: dailySeed en dailyDates zijn puur: dezelfde invoer geeft dezelfde uitkomst en een nieuwe array", () => {
  const moment = new Date("2026-12-15T12:00:00Z");
  assert.equal(dailySeed(moment), dailySeed(moment));
  const first = dailyDates(moment, 5);
  const second = dailyDates(moment, 5);
  assert.deepEqual(first, second);
  assert.notEqual(first, second);
  first.push("2000-01-01");
  assert.equal(dailyDates(moment, 5).length, 5);
});

// --- dailyDates: randen -----------------------------------------------------------------

const SERIES: Array<[moment: string, count: number, expected: string[], what: string]> = [
  ["2026-03-28T22:30:00Z", 3, ["2026-03-28", "2026-03-29", "2026-03-30"], "23:30 voor de dag van 23 uur: 24 uur optellen slaat 29 maart over"],
  ["2026-10-24T22:30:00Z", 3, ["2026-10-25", "2026-10-26", "2026-10-27"], "00:30 op de dag van 25 uur: 24 uur optellen geeft 25 oktober dubbel"],
  ["2027-03-27T22:30:00Z", 3, ["2027-03-27", "2027-03-28", "2027-03-29"], "2027, voorjaar"],
  ["2027-10-30T22:30:00Z", 3, ["2027-10-31", "2027-11-01", "2027-11-02"], "2027, najaar"],
  ["2026-12-14T23:00:00Z", 3, ["2026-12-15", "2026-12-16", "2026-12-17"], "start precies om Amsterdamse middernacht, nog 14 december in UTC"],
  ["2026-12-14T22:59:59Z", 2, ["2026-12-14", "2026-12-15"], "start een seconde voor Amsterdamse middernacht"],
  ["2026-12-30T12:00:00Z", 3, ["2026-12-30", "2026-12-31", "2027-01-01"], "de reeks rolt het jaar door"],
  ["2026-12-31T23:30:00Z", 3, ["2027-01-01", "2027-01-02", "2027-01-03"], "start na de jaargrens in Amsterdam, voor die in UTC"],
  ["2028-02-28T12:00:00Z", 3, ["2028-02-28", "2028-02-29", "2028-03-01"], "schrikkeljaar"],
  ["2027-02-27T12:00:00Z", 3, ["2027-02-27", "2027-02-28", "2027-03-01"], "gewoon jaar"],
  ["2026-04-29T12:00:00Z", 3, ["2026-04-29", "2026-04-30", "2026-05-01"], "30 dagen in april"],
  ["2026-01-30T12:00:00Z", 3, ["2026-01-30", "2026-01-31", "2026-02-01"], "31 dagen in januari"],
  ["2100-02-27T12:00:00Z", 3, ["2100-02-27", "2100-02-28", "2100-03-01"], "2100 is geen schrikkeljaar"],
];

for (const [moment, count, expected, what] of SERIES) {
  test(`G-2: dailyDates(${moment}, ${count}) is ${expected.join(", ")} (${what})`, () => {
    assert.deepEqual(dailyDates(new Date(moment), count), expected);
  });
}

test("G-2: dailyDates(2026-03-28T23:30:00Z, 30) loopt van 2026-03-29 tot en met 2026-04-27", () => {
  const dates = dailyDates(new Date("2026-03-28T23:30:00Z"), 30);
  assert.equal(dates[0], "2026-03-29");
  assert.equal(dates[29], "2026-04-27");
});

test("G-2: een reeks van 30 over de schrikkeldag van 2028 heeft 2028-02-29 precies één keer en loopt van 2028-02-20 tot en met 2028-03-20", () => {
  const dates = dailyDates(new Date("2028-02-20T12:00:00Z"), 30);
  assert.equal(dates[0], "2028-02-20");
  assert.equal(dates[29], "2028-03-20");
  assert.equal(dates.filter((date) => date === "2028-02-29").length, 1);
  assert.equal(dates.length, 30);
});

test("G-2: de drie reeksen uit de story zijn volledig: 30 opeenvolgende datums, letterlijk uitgeschreven", () => {
  const expected: Array<[string, string[]]> = [
    [
      "2026-03-15T12:00:00Z",
      [
        ..."15 16 17 18 19 20 21 22 23 24 25 26 27 28 29 30 31".split(" ").map((day) => `2026-03-${day}`),
        ..."01 02 03 04 05 06 07 08 09 10 11 12 13".split(" ").map((day) => `2026-04-${day}`),
      ],
    ],
    [
      "2026-10-10T12:00:00Z",
      [
        ..."10 11 12 13 14 15 16 17 18 19 20 21 22 23 24 25 26 27 28 29 30 31".split(" ").map((day) => `2026-10-${day}`),
        ..."01 02 03 04 05 06 07 08".split(" ").map((day) => `2026-11-${day}`),
      ],
    ],
    [
      "2026-12-15T12:00:00Z",
      [
        ..."15 16 17 18 19 20 21 22 23 24 25 26 27 28 29 30 31".split(" ").map((day) => `2026-12-${day}`),
        ..."01 02 03 04 05 06 07 08 09 10 11 12 13".split(" ").map((day) => `2027-01-${day}`),
      ],
    ],
  ];
  for (const [moment, dates] of expected) {
    assert.equal(dates.length, 30, moment);
    assert.deepEqual(dailyDates(new Date(moment), 30), dates, moment);
  }
});

test("ALG: dailyDates(x, n) is een voorvoegsel van dailyDates(x, n + 1), en count 0, 1 en 31 geven precies zoveel datums", () => {
  const moment = new Date("2026-03-28T22:30:00Z");
  const all = dailyDates(moment, 31);
  assert.equal(all.length, 31);
  for (let count = 0; count <= 31; count++) assert.deepEqual(dailyDates(moment, count), all.slice(0, count), String(count));
  assert.deepEqual(dailyDates(moment, 0), []);
  assert.deepEqual(dailyDates(moment, 1), ["2026-03-28"]);
});

test("G-2: elke datum uit dailyDates is een bestaande kalenderdatum, en dailySeed van het middaguur van die dag in Amsterdam geeft zijn seed", () => {
  const offset = (date: string): string => {
    // Zomertijd (+02:00) van 2026-03-29 tot 2026-10-25, en van 2027-03-28 tot 2027-10-31; de middag
    // van de dag zelf valt altijd netjes in één regime.
    const summer = (date >= "2026-03-29" && date < "2026-10-25") || (date >= "2027-03-28" && date < "2027-10-31");
    return summer ? "+02:00" : "+01:00";
  };
  const dates = [...dailyDates(new Date("2026-03-20T12:00:00Z"), 30), ...dailyDates(new Date("2026-10-20T12:00:00Z"), 30), ...dailyDates(new Date("2027-02-20T12:00:00Z"), 30)];
  for (const date of dates) {
    assert.match(date, /^\d{4}-\d{2}-\d{2}$/);
    const parsed = new Date(`${date}T12:00:00Z`);
    assert.equal(parsed.toISOString().slice(0, 10), date, `${date} bestaat niet`);
    assert.equal(dailySeed(new Date(`${date}T12:00:00${offset(date)}`)), seedOfDate(date), date);
  }
});

// --- Property met een vaste LCG ---------------------------------------------------------

/** Een eenvoudige LCG met een vaste seed: de runs zijn reproduceerbaar. */
function lcg(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return state / 2 ** 32;
  };
}

const AMSTERDAM = new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Amsterdam", calendar: "gregory", numberingSystem: "latn", year: "numeric", month: "2-digit", day: "2-digit" });

/** Referentie: de Amsterdamse datum uit Intl, daarna kalenderdagen optellen via UTC. */
function referenceDates(instant: Date, count: number): string[] {
  const [year, month, day] = AMSTERDAM.format(instant).split("-").map(Number) as [number, number, number];
  return Array.from({ length: count }, (_, index) => new Date(Date.UTC(year, month - 1, day + index)).toISOString().slice(0, 10));
}

test("G-2: voor meer dan 2000 vaste pseudo-willekeurige momenten in 2026 tot en met 2030, ook rond elke klokverzetting, komt dailySeed en dailyDates overeen met de Intl-referentie en loopt de reeks dag voor dag op", () => {
  const next = lcg(20261219);
  const from = Date.UTC(2026, 0, 1);
  const to = Date.UTC(2030, 11, 31);
  const instants: number[] = [];
  for (let index = 0; index < 2000; index++) instants.push(Math.floor(from + next() * (to - from)));
  // Alle klokverzettingen van 2026 tot en met 2030 (laatste zondag van maart en oktober, 01:00 UTC), plus en min 3 uur, ook in uur-stappen.
  for (let year = 2026; year <= 2030; year++) {
    for (const month of [2, 9]) {
      const last = new Date(Date.UTC(year, month + 1, 0, 1));
      last.setUTCDate(last.getUTCDate() - last.getUTCDay());
      for (let hours = -3; hours <= 3; hours++) instants.push(last.getTime() + hours * 3_600_000);
    }
  }
  assert.ok(instants.length >= 2000);
  for (const ms of instants) {
    const instant = new Date(ms);
    const where = instant.toISOString();
    const reference = referenceDates(instant, 30);
    assert.equal(dailySeed(instant), `daily-murdoku:${reference[0]}`, where);
    const dates = dailyDates(instant, 30);
    assert.deepEqual(dates, reference, where);
    assert.equal(new Set(dates).size, 30, where);
    for (let index = 1; index < dates.length; index++) {
      const gap = (Date.parse(`${dates[index]}T00:00:00Z`) - Date.parse(`${dates[index - 1]}T00:00:00Z`)) / 86_400_000;
      assert.equal(gap, 1, `${where}: ${dates[index - 1]} -> ${dates[index]}`);
    }
  }
});
