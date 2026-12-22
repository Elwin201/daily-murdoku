import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { dailyDates } from "../daily-seed.js";
import { amsterdamDate, dailyTitle, todaysDailyDate } from "./daily-date.js";

/*
 * De datum en de titel van de puzzel van de dag in de browser (spec G-2, UI-DAILY, UI-HEAD;
 * besluit V76): de browser kiest de Amsterdamse datum van het moment waarop de pagina opent,
 * uit de datums van het venster op de startpagina.
 */

// --- UI-HEAD: de titel van een puzzel van de dag --------------------------------------------

const TITLES: Array<[date: string, title: string]> = [
  ["2027-01-01", "Puzzel van 1 januari 2027"],
  ["2026-12-21", "Puzzel van 21 december 2026"],
  ["2027-03-09", "Puzzel van 9 maart 2027"],
];

for (const [date, title] of TITLES) {
  test(`UI-HEAD: de titel van de puzzel van de dag ${date} is "${title}"`, () => {
    assert.equal(dailyTitle(date), title);
  });
}

test("UI-HEAD: de titel noemt de maand voluit met kleine letters, de dag zonder voorloopnul en het jaar in vier cijfers", () => {
  const months = ["januari", "februari", "maart", "april", "mei", "juni", "juli", "augustus", "september", "oktober", "november", "december"];
  months.forEach((month, index) => {
    const mm = String(index + 1).padStart(2, "0");
    assert.equal(dailyTitle(`2027-${mm}-05`), `Puzzel van 5 ${month} 2027`);
    assert.equal(dailyTitle(`2027-${mm}-28`), `Puzzel van 28 ${month} 2027`);
  });
  assert.equal(dailyTitle("0999-02-01"), "Puzzel van 1 februari 0999");
});

test("ALG: dailyTitle weigert een datum die geen YYYY-MM-DD met een bestaande maand is", () => {
  for (const date of ["2027-1-01", "2027-13-01", "2027-00-10", "21 december 2026", ""]) {
    assert.throws(() => dailyTitle(date), RangeError, date);
  }
});

// --- G-2: de Amsterdamse datum ---------------------------------------------------------------

const AMSTERDAM_DATES: Array<[moment: string, date: string, what: string]> = [
  ["2026-12-21T22:59:59Z", "2026-12-21", "wintertijd, een seconde voor middernacht"],
  ["2026-12-21T23:00:00Z", "2026-12-22", "wintertijd, middernacht"],
  ["2026-12-31T23:00:00Z", "2027-01-01", "de jaargrens"],
  ["2027-03-27T22:59:59Z", "2027-03-27", "de avond voor de zomertijd ingaat"],
  ["2027-03-27T23:00:00Z", "2027-03-28", "middernacht op de dag dat de zomertijd ingaat"],
  ["2027-03-28T00:59:59Z", "2027-03-28", "een seconde voor de klok vooruit gaat"],
  ["2027-03-28T22:00:00Z", "2027-03-29", "middernacht na de dag van 23 uur"],
  ["2027-06-30T21:59:59Z", "2027-06-30", "zomertijd, een seconde voor middernacht"],
  ["2027-06-30T22:00:00Z", "2027-07-01", "zomertijd, middernacht"],
  ["2027-10-31T22:59:59Z", "2027-10-31", "het eind van de dag van 25 uur"],
  ["2027-10-31T23:00:00Z", "2027-11-01", "middernacht na de dag van 25 uur"],
  ["0999-06-01T12:00:00Z", "0999-06-01", "een jaar van drie cijfers krijgt een voorloopnul"],
];

for (const [moment, date, what] of AMSTERDAM_DATES) {
  test(`G-2: amsterdamDate(${moment}) is ${date}: de lokale datum in Europe/Amsterdam (${what})`, () => {
    assert.equal(amsterdamDate(new Date(moment)), date);
  });
}

test("G-2: amsterdamDate geeft elk kwartier van een jaar, en de seconden rond middernacht en de klokwissels, dezelfde datum als dailyDates van de build en de pipeline-poort", () => {
  // src/daily-seed.ts importeert niets (de poort neemt niets van de site mee) en src/ui/ niets
  // buiten src/ui/, src/model/ en src/clues/: de browser heeft dus een eigen amsterdamDate. Deze
  // test houdt beide gelijk.
  const start = Date.parse("2026-03-27T00:00:00Z");
  const moments = Array.from({ length: 4 * 24 * 366 }, (_, index) => new Date(start + index * 15 * 60 * 1000));
  for (const [moment] of AMSTERDAM_DATES) moments.push(new Date(moment));
  for (const moment of ["2026-03-29T00:59:59Z", "2026-03-29T01:00:00Z", "2026-10-25T00:59:59Z", "2026-10-25T01:00:00Z"]) moments.push(new Date(moment));
  for (const moment of moments) assert.equal(amsterdamDate(moment), dailyDates(moment, 1)[0], moment.toISOString());
});

test("ALG: amsterdamDate weigert een ongeldig moment met een RangeError", () => {
  assert.throws(() => amsterdamDate(new Date(Number.NaN)), RangeError);
});

// --- G-2 en UI-DAILY: welke puzzel de browser kiest ------------------------------------------

/** Alle datums van `first` tot en met `last` (YYYY-MM-DD), als venster voor de tests. */
function window(first: string, last: string): string[] {
  const dates: string[] = [];
  for (let day = Date.parse(`${first}T12:00:00Z`); day <= Date.parse(`${last}T12:00:00Z`); day += 24 * 60 * 60 * 1000) {
    dates.push(new Date(day).toISOString().slice(0, 10));
  }
  return dates;
}

const WINDOW = window("2026-12-21", "2027-07-19");

const CHOICES: Array<[moment: string, date: string]> = [
  ["2026-12-21T22:59:59Z", "2026-12-21"],
  ["2026-12-21T23:00:00Z", "2026-12-22"],
  ["2027-03-28T00:59:59Z", "2027-03-28"],
  ["2027-06-30T21:59:59Z", "2027-06-30"],
  ["2027-06-30T22:00:00Z", "2027-07-01"],
];

test("ALG: het venster van deze tests loopt van 2026-12-21 tot en met 2027-07-19, zonder gaten", () => {
  assert.equal(WINDOW[0], "2026-12-21");
  assert.equal(WINDOW.at(-1), "2027-07-19");
  assert.equal(WINDOW.length, 211);
});

for (const [moment, date] of CHOICES) {
  test(`G-2: op het moment ${moment} kiest de browser de puzzel van ${date}: de Amsterdamse datum`, () => {
    assert.equal(todaysDailyDate(new Date(moment), WINDOW), date);
  });
}

for (const moment of ["2000-01-01T12:00:00Z", "2100-01-01T12:00:00Z", "2026-12-20T22:59:59Z", "2027-07-19T22:00:00Z"]) {
  test(`UI-DAILY: op het moment ${moment} valt de Amsterdamse datum buiten het venster en kiest de browser geen puzzel`, () => {
    assert.equal(todaysDailyDate(new Date(moment), WINDOW), undefined);
  });
}

test("UI-DAILY: de eerste en de laatste datum van het venster zijn te kiezen, en een gat in het venster geeft geen puzzel", () => {
  assert.equal(todaysDailyDate(new Date("2026-12-20T23:00:00Z"), WINDOW), "2026-12-21");
  assert.equal(todaysDailyDate(new Date("2027-07-19T21:59:59Z"), WINDOW), "2027-07-19");
  const withGap = WINDOW.filter((date) => date !== "2027-01-05");
  assert.equal(todaysDailyDate(new Date("2027-01-05T12:00:00Z"), withGap), undefined);
  assert.equal(todaysDailyDate(new Date("2027-01-05T12:00:00Z"), []), undefined);
});

test("G-2: de keuze hangt niet af van de tijdzone of de taal van het apparaat", () => {
  const module = new URL("./daily-date.js", import.meta.url).href;
  const script = `const { todaysDailyDate, amsterdamDate } = await import(${JSON.stringify(module)});
    const window = ${JSON.stringify(WINDOW)};
    const moments = ${JSON.stringify(CHOICES.map(([moment]) => moment))};
    console.log(JSON.stringify(moments.map((m) => [todaysDailyDate(new Date(m), window), amsterdamDate(new Date(m))])));`;
  const expected = CHOICES.map(([, date]) => [date, date]);
  for (const [TZ, LANG] of [["UTC", "C"], ["Pacific/Kiritimati", "en_US.UTF-8"], ["America/Los_Angeles", "ar_EG.UTF-8"], ["Asia/Kolkata", "hi_IN.UTF-8"]]) {
    const out = execFileSync(process.execPath, ["--input-type=module", "-e", script], { env: { ...process.env, TZ, LANG, LC_ALL: LANG }, encoding: "utf8" });
    assert.deepEqual(JSON.parse(out), expected, `${TZ} ${LANG}`);
  }
});

test("ALG: todaysDailyDate wijzigt het moment en het venster niet", () => {
  const moment = new Date("2026-12-21T10:00:00Z");
  const dates = ["2026-12-21", "2026-12-22"];
  todaysDailyDate(moment, dates);
  assert.equal(moment.toISOString(), "2026-12-21T10:00:00.000Z");
  assert.deepEqual(dates, ["2026-12-21", "2026-12-22"]);
});
