import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { DAILY_DIFFICULTIES, DAILY_SEED_PREFIX, dailyDates, dailySeed, seedOfDate } from "./daily-seed.js";
import { DAILY_SEED_PREFIX as TEST_PUZZLE_PREFIX } from "./generated-test-puzzles.js";

/*
 * De seed van de puzzel van de dag (spec G-2, besluit V2): de lokale datum in Europe/Amsterdam,
 * en de reeks datums waar de pipeline-poort over loopt (spec §7, rij "Pipeline-poort").
 *
 * De verwachte datums in de tabellen hieronder komen uit de story (issue #56) en zijn met de
 * hand nagelopen: Nederland heeft wintertijd (UTC+1) tot de laatste zondag van maart
 * (2026-03-29, 01:00 UTC) en zomertijd (UTC+2) tot de laatste zondag van oktober (2026-10-25,
 * 01:00 UTC).
 */

// --- dailySeed ---------------------------------------------------------------------------

const DAY_CHANGES: Array<[moment: string, date: string, what: string]> = [
  ["2026-12-14T22:59:59Z", "2026-12-14", "wintertijd, een seconde voor middernacht"],
  ["2026-12-14T23:00:00Z", "2026-12-15", "wintertijd, middernacht"],
  ["2026-03-28T22:59:59Z", "2026-03-28", "de avond voor de zomertijd ingaat"],
  ["2026-03-28T23:00:00Z", "2026-03-29", "middernacht op de dag dat de zomertijd ingaat"],
  ["2026-03-29T01:00:00Z", "2026-03-29", "het moment dat de klok vooruit gaat"],
  ["2026-07-01T21:59:59Z", "2026-07-01", "zomertijd, een seconde voor middernacht"],
  ["2026-07-01T22:00:00Z", "2026-07-02", "zomertijd, middernacht"],
  ["2026-10-24T21:59:59Z", "2026-10-24", "de avond voor de wintertijd ingaat"],
  ["2026-10-24T22:00:00Z", "2026-10-25", "middernacht op de dag dat de wintertijd ingaat"],
  ["2026-10-25T22:59:59Z", "2026-10-25", "het eind van de dag van 25 uur"],
  ["2026-10-25T23:00:00Z", "2026-10-26", "middernacht na de dag van 25 uur"],
];

for (const [moment, date, what] of DAY_CHANGES) {
  test(`G-2: dailySeed(${moment}) is "daily-murdoku:${date}": de dag wisselt om 00:00 Amsterdamse tijd (${what})`, () => {
    assert.equal(dailySeed(new Date(moment)), `daily-murdoku:${date}`);
  });
}

test('G-2: de seed is "daily-murdoku:" plus de datum als YYYY-MM-DD, met voorloopnullen', () => {
  assert.equal(DAILY_SEED_PREFIX, "daily-murdoku:");
  assert.equal(dailySeed(new Date("2027-01-02T12:00:00Z")), "daily-murdoku:2027-01-02");
  assert.equal(seedOfDate("2027-01-02"), "daily-murdoku:2027-01-02");
  // Eén definitie van het voorvoegsel: de testpuzzels weigeren precies deze seeds (besluit V65).
  assert.equal(TEST_PUZZLE_PREFIX, DAILY_SEED_PREFIX);
});

test("G-2: dailySeed hangt niet af van de tijdzone van de machine: overal de Amsterdamse datum", () => {
  const module = new URL("./daily-seed.js", import.meta.url).href;
  const script = `const { dailySeed, dailyDates } = await import(${JSON.stringify(module)});
    const moments = ${JSON.stringify(DAY_CHANGES.map(([moment]) => moment))};
    console.log(JSON.stringify([moments.map((m) => dailySeed(new Date(m))), dailyDates(new Date("2026-10-24T22:30:00Z"), 3)]));`;
  const expected = [DAY_CHANGES.map(([, date]) => `daily-murdoku:${date}`), ["2026-10-25", "2026-10-26", "2026-10-27"]];
  // UTC (de runner van de pipeline), en tijdzones ver voor en ver achter Amsterdam.
  for (const TZ of ["UTC", "Pacific/Kiritimati", "America/Los_Angeles", "Asia/Kolkata"]) {
    const out = execFileSync(process.execPath, ["--input-type=module", "-e", script], { env: { ...process.env, TZ }, encoding: "utf8" });
    assert.deepEqual(JSON.parse(out), expected, TZ);
  }
});

test("ALG: dailySeed en dailyDates weigeren een ongeldig moment met een RangeError", () => {
  assert.throws(() => dailySeed(new Date(Number.NaN)), RangeError);
  assert.throws(() => dailyDates(new Date("geen datum"), 30), RangeError);
});

// --- dailyDates --------------------------------------------------------------------------

/** De dag na `date` (YYYY-MM-DD), uitgeschreven met de lengte van de maanden: het orakel van deze tests. */
function nextDay(date: string): string {
  const [year, month, day] = date.split("-").map(Number) as [number, number, number];
  const leap = (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;
  const lengths = [31, leap ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
  const pad = (value: number): string => String(value).padStart(2, "0");
  if (day < lengths[month - 1]!) return `${year}-${pad(month)}-${pad(day + 1)}`;
  if (month < 12) return `${year}-${pad(month + 1)}-01`;
  return `${year + 1}-01-01`;
}

test("ALG: het orakel nextDay kent maandgrenzen, de jaargrens en schrikkeljaren", () => {
  assert.equal(nextDay("2026-03-15"), "2026-03-16");
  assert.equal(nextDay("2026-04-30"), "2026-05-01");
  assert.equal(nextDay("2026-12-31"), "2027-01-01");
  assert.equal(nextDay("2027-02-28"), "2027-03-01");
  assert.equal(nextDay("2028-02-28"), "2028-02-29");
  assert.equal(nextDay("2028-02-29"), "2028-03-01");
  assert.equal(nextDay("2100-02-28"), "2100-03-01");
});

const RANGES: Array<[moment: string, first: string, last: string, what: string]> = [
  ["2026-03-15T12:00:00Z", "2026-03-15", "2026-04-13", "over het begin van de zomertijd"],
  ["2026-10-10T12:00:00Z", "2026-10-10", "2026-11-08", "over het eind van de zomertijd"],
  ["2026-12-15T12:00:00Z", "2026-12-15", "2027-01-13", "over de jaargrens"],
];

for (const [moment, first, last, what] of RANGES) {
  test(`G-2: dailyDates(${moment}, 30) geeft 30 opeenvolgende kalenderdagen van ${first} tot en met ${last}, zonder dubbele of ontbrekende dag (${what})`, () => {
    const dates = dailyDates(new Date(moment), 30);
    assert.equal(dates.length, 30);
    assert.equal(dates[0], first);
    assert.equal(dates[29], last);
    assert.equal(new Set(dates).size, 30);
    for (let index = 1; index < dates.length; index++) {
      assert.equal(dates[index], nextDay(dates[index - 1]!), `na ${dates[index - 1]}`);
    }
    for (const date of dates) assert.match(date, /^\d{4}-\d{2}-\d{2}$/);
  });
}

test("G-2: dailyDates begint bij de Amsterdamse datum van het moment, dezelfde als die van dailySeed, niet bij de UTC-datum", () => {
  for (const [moment, date] of DAY_CHANGES) {
    const dates = dailyDates(new Date(moment), 2);
    assert.deepEqual(dates, [date, nextDay(date)], moment);
    assert.equal(seedOfDate(dates[0]!), dailySeed(new Date(moment)), moment);
  }
});

test("G-2: dailyDates telt kalenderdagen, geen stappen van 24 uur: vlak na middernacht op de dag van 25 uur komt er geen dag dubbel", () => {
  // 00:30 op 2026-10-25 (zomertijd). 24 uur later is het 23:30 op dezelfde dag.
  const dates = dailyDates(new Date("2026-10-24T22:30:00Z"), 30);
  assert.deepEqual(dates.slice(0, 3), ["2026-10-25", "2026-10-26", "2026-10-27"]);
  assert.equal(new Set(dates).size, 30);
  assert.equal(dates[29], "2026-11-23");
});

test("G-2: dailyDates telt kalenderdagen, geen stappen van 24 uur: vlak voor middernacht voor de dag van 23 uur slaat er geen dag over", () => {
  // 23:30 op 2026-03-28 (wintertijd). 24 uur later is het 00:30 op 2026-03-30.
  const dates = dailyDates(new Date("2026-03-28T22:30:00Z"), 30);
  assert.deepEqual(dates.slice(0, 3), ["2026-03-28", "2026-03-29", "2026-03-30"]);
  assert.equal(dates[29], "2026-04-26");
});

test("G-2: dailyDates loopt goed over 29 februari in een schrikkeljaar en over 28 februari in een gewoon jaar", () => {
  const leap = dailyDates(new Date("2028-02-20T12:00:00Z"), 30);
  assert.deepEqual(leap.slice(8, 11), ["2028-02-28", "2028-02-29", "2028-03-01"]);
  const common = dailyDates(new Date("2027-02-20T12:00:00Z"), 30);
  assert.deepEqual(common.slice(8, 10), ["2027-02-28", "2027-03-01"]);
});

test("ALG: dailyDates geeft precies count datums, ook bij 1 en 0, en weigert een count die geen geheel getal van 0 of meer is", () => {
  const moment = new Date("2026-12-15T12:00:00Z");
  assert.deepEqual(dailyDates(moment, 1), ["2026-12-15"]);
  assert.deepEqual(dailyDates(moment, 0), []);
  assert.equal(dailyDates(moment, 365).length, 365);
  assert.equal(dailyDates(moment, 365)[364], "2027-12-14");
  for (const count of [-1, 1.5, Number.NaN, Number.POSITIVE_INFINITY]) {
    assert.throws(() => dailyDates(moment, count), RangeError, String(count));
  }
});

test("ALG: dailySeed en dailyDates wijzigen het moment niet", () => {
  const moment = new Date("2026-12-15T12:00:00Z");
  dailySeed(moment);
  dailyDates(moment, 30);
  assert.equal(moment.toISOString(), "2026-12-15T12:00:00.000Z");
});

// --- De seeds per graad (story #147, besluit V86) ----------------------------------------------

test('G-2: de seed van de gemiddelde puzzel is "daily-murdoku:gemiddeld:" plus de datum, en die van de makkelijke blijft "daily-murdoku:" plus de datum (besluit V86)', () => {
  assert.equal(seedOfDate("2027-01-05", "gemiddeld"), "daily-murdoku:gemiddeld:2027-01-05");
  assert.equal(seedOfDate("2027-01-05", "makkelijk"), "daily-murdoku:2027-01-05");
  assert.equal(seedOfDate("2027-01-05"), "daily-murdoku:2027-01-05");
  assert.deepEqual(DAILY_DIFFICULTIES, ["makkelijk", "gemiddeld"]);
});

test('G-2: twee graden gebruiken nooit dezelfde seed, ook niet over datums heen, en elke seed begint met "daily-murdoku:" (besluiten V65 en V86)', () => {
  const dates = dailyDates(new Date("2027-01-05T10:00:00Z"), 400);
  const seeds = DAILY_DIFFICULTIES.flatMap((difficulty) => dates.map((date) => seedOfDate(date, difficulty)));
  assert.equal(new Set(seeds).size, 800);
  for (const seed of seeds) assert.ok(seed.startsWith(DAILY_SEED_PREFIX), seed);
});
