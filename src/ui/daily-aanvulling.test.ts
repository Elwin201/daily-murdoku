import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { parsePuzzle, type Puzzle } from "../model/puzzle.js";
import { renderPage, renderPreviewStartPage } from "../site.js";
import { dailyTitle } from "./daily-date.js";
import { SITE_NAME, renderDailyScreen, renderNoDailyPuzzle, renderNoScriptScreen } from "./daily-screen.js";

/*
 * Aanvulling op daily-date.test.ts en daily-screen.test.ts voor story F6b (spec UI-DAILY,
 * UI-HEAD, UI-INDEX; besluit V76): de titels van een heel jaar, de sitenaam als gewone tekst, en
 * de lijst met testpuzzels die niet door de browsercode wordt weggehaald.
 */

function golden(name: string): Puzzle {
  const parsed = parsePuzzle(readFileSync(new URL(`../../src/fixtures/golden/${name}.puzzle.json`, import.meta.url), "utf8"));
  assert.ok(parsed.ok, `golden fixture ${name} is niet in te lezen`);
  return parsed.value;
}

const WEEKDAYS = ["maandag", "dinsdag", "woensdag", "donderdag", "vrijdag", "zaterdag", "zondag"];

test("UI-HEAD: elke dag van 2027 en 2028 (schrikkeljaar) heeft een eigen titel, zonder weekdag, met dag zonder voorloopnul en kleine maand, en de titel volgt de dag", () => {
  const titles = new Set<string>();
  const months = ["januari", "februari", "maart", "april", "mei", "juni", "juli", "augustus", "september", "oktober", "november", "december"];
  for (let day = Date.parse("2027-01-01T12:00:00Z"); day <= Date.parse("2028-12-31T12:00:00Z"); day += 24 * 60 * 60 * 1000) {
    const date = new Date(day).toISOString().slice(0, 10);
    const [year, month, dayOfMonth] = date.split("-").map(Number);
    const title = dailyTitle(date);
    assert.equal(title, `Puzzel van ${dayOfMonth} ${months[(month ?? 1) - 1]} ${year}`, date);
    for (const weekday of WEEKDAYS) assert.ok(!title.toLowerCase().includes(weekday), `${date}: ${title} noemt ${weekday}`);
    assert.ok(!titles.has(title), `${date}: titel ${title} komt twee keer voor`);
    titles.add(title);
  }
  assert.equal(titles.size, 366 + 365);
});

test("UI-DAILY: de sitenaam staat op de startpagina nooit in een link: niet op het speelscherm, niet zonder puzzel en niet zonder JavaScript (gewone tekst)", () => {
  const screens = [renderDailyScreen("Puzzel van 21 december 2026", golden("landhuis-6x6")), renderNoDailyPuzzle(), renderNoScriptScreen(), renderPage([])];
  for (const html of screens) {
    for (const link of html.matchAll(/<a\b[^>]*>([\s\S]*?)<\/a>/g)) {
      assert.ok(!(link[1] ?? "").includes(SITE_NAME), `de sitenaam staat in een link: ${link[0]}`);
    }
  }
});

test("UI-INDEX: de lijst met testpuzzels van een preview-build staat niet in het speelscherm (div.daily-screen) dat de browser vervangt, en niet in een noscript, maar als gewone HTML ernaast (ook zonder puzzel van vandaag en zonder JavaScript)", () => {
  const html = renderPreviewStartPage(["landhuis-6x6"], [], [{ date: "2026-12-21", puzzle: golden("landhuis-6x6") }]);
  const start = html.indexOf('<div class="daily-screen">');
  assert.ok(start >= 0, "geen speelscherm");
  // Het speelscherm is het eerste <div> hierna, zonder geneste divs: het sluit bij de eerste </div>.
  const end = html.indexOf("</div>", start);
  const screen = html.slice(start, end);
  assert.ok(!screen.includes("test-puzzles") && !screen.includes("testpuzzels/"), "de lijst staat in het speelscherm");
  const list = html.indexOf('<section class="test-puzzles"');
  assert.ok(list > end, "de lijst staat niet na het speelscherm");
  const before = html.slice(0, list);
  assert.equal(before.split("<noscript>").length, before.split("</noscript>").length, "de lijst staat in een noscript");
  assert.equal(before.split("<script").length, before.split("</script>").length, "de lijst staat in een script");
  assert.match(html.slice(list), /<a href="testpuzzels\/landhuis-6x6\.html">landhuis-6x6<\/a>/);
});
